"""Assemble the fully dressed character, spear, flask and all combat clips."""
from copy import deepcopy
import json
from pathlib import Path
import sys

import numpy as np

from common import Asset, DIST, Glb, MANIFEST, ROOT, WORK, forbidden
from atlas import Atlas, TILES, dressed_surfaces, material_images
from motions import Skeleton, fable, hand_geometry, motions, times_for

sys.path.insert(0, str(ROOT / "art/blender"))
from chatjip_touch import finish


def merge(parts):
    offset, indices = 0, []
    for part in parts:
        indices.append(part["indices"]+offset)
        offset += len(part["POSITION"])
    data = {name: np.concatenate([p[name] for p in parts]) for name in parts[0] if name != "indices"}
    data["indices"] = np.concatenate(indices).ravel()
    return data


def accessor_mesh(asset, name, data, material):
    # Reuse coincident render vertices after Blender returns separate face corners.
    fields = (("POSITION", "POSITION", "VEC3"), ("NORMAL", "NORMAL", "VEC3"), ("uv", "TEXCOORD_0", "VEC2"))
    keys = [np.round(data[key], 6) for key, _, _ in fields]
    bind = "JOINTS_0" in data
    if bind:
        keys.extend((data["JOINTS_0"], np.rint(data["WEIGHTS_0"]*65535)))
    _, unique, remap = np.unique(np.column_stack(keys), axis=0, return_index=True, return_inverse=True)
    attrs = {semantic: asset.array(data[key][unique].astype("<f4"), kind, key == "POSITION")
             for key, semantic, kind in fields}
    if bind:
        weights = data["WEIGHTS_0"][unique]
        quantized = np.floor(weights*255).astype(np.int16)
        delta = 255-quantized.sum(axis=1)
        quantized[np.arange(len(weights)), weights.argmax(axis=1)] += delta
        attrs["WEIGHTS_0"] = asset.array(quantized.astype("u1"), "VEC4", normalized=True)
        attrs["JOINTS_0"] = asset.array(data["JOINTS_0"][unique].astype("u1"), "VEC4")
    dtype = "<u2" if len(unique) < 65536 else "<u4"
    primitive = {"attributes": attrs, "material": material,
                 "indices": asset.array(remap[data["indices"]].ravel().astype(dtype), "SCALAR")}
    index = len(asset.doc["meshes"])
    asset.doc["meshes"].append({"name": name, "primitives": [primitive]})
    return index


def legacy_piece(legacy, primitive, joint, rigid=True):
    glb = legacy.glb
    attrs = primitive["attributes"]
    indices = glb.array(primitive["indices"]).reshape(-1, 3)
    slots = glb.array(attrs["JOINTS_0"])[:, 0]
    if rigid:
        indices = indices[np.all(slots[indices] == legacy.joints.index(joint), axis=1)]
    if not len(indices):
        return None
    unique, remap = np.unique(indices, return_inverse=True)
    data = {name: glb.array(attrs[key])[unique].copy() for name, key in
            [("POSITION", "POSITION"), ("NORMAL", "NORMAL"), ("uv", "TEXCOORD_0")]}
    inverse = legacy.inverse_bind_matrices()[legacy.joints.index(joint)]
    data["POSITION"] = data["POSITION"] @ inverse[:3,:3].T + inverse[:3,3]
    data["NORMAL"] = data["NORMAL"] @ inverse[:3,:3].T
    data["indices"] = remap.reshape(-1, 3)
    return data


def gear(legacy, target, outfit):
    spear = legacy.names["spear"]
    source = legacy.glb
    atlas = Atlas(512)
    weapon = []
    blade_name = "Honed edges"
    for mesh in source.meshes().values():
        for primitive in mesh["primitives"]:
            data = legacy_piece(legacy, primitive, spear)
            if data is None:
                continue
            mat = source.doc["materials"][primitive["material"]]
            blade = mat["name"] == blade_name
            bounds = (0, 0, .135, .26) if blade else (.37, 0, .88, .26)
            tile = (272, 0, 240, 512) if blade else (0, 0, 272, 256)
            data["uv"] = atlas.paint(data["uv"], material_images(source, mat), tile, bounds=bounds)
            weapon.append(data)
    flask = source.meshes()["Flask"]["primitives"][0]
    hand = legacy.names["hand_l"]
    bottle = legacy_piece(legacy, flask, hand, rigid=False)
    _, target_basis, palm, _ = hand_geometry(target, "L")
    across = legacy.rest_rotation[hand].T @ (legacy.rest_position[legacy.names["thumb1_l"]]
                                            -legacy.rest_position[legacy.names["fingers1_l"]])
    across[1] = 0
    across /= np.linalg.norm(across)
    axis = np.array([0,1,0])
    frame = target_basis @ np.column_stack((axis, across, np.cross(axis,across))).T
    bottle["POSITION"] = bottle["POSITION"] @ frame.T
    bottle["POSITION"] += palm - bottle["POSITION"].mean(0)
    bottle["NORMAL"] = bottle["NORMAL"] @ frame.T
    bottle["uv"] = outfit.paint(bottle["uv"], material_images(source, source.doc["materials"][flask["material"]]),
                               TILES["Flask"], bounds=(.247, 0, .755, .128))
    atlas.save("spear")
    outfit.save("chatjip")
    return merge(weapon), bottle


def add_materials(asset):
    doc = asset.doc
    doc["images"], doc["textures"] = [], []
    doc["samplers"] = [{"wrapS":33071, "wrapT":33071, "magFilter":9729, "minFilter":9987}]
    materials = []
    for prefix, name in (("chatjip","Chatjip outfit"), ("spear","Honed edges")):
        tex = {}
        for kind in ("color","normal","orm"):
            label = prefix+"-"+kind
            i = len(doc["images"])
            doc["images"].append({"name":label, "bufferView":asset.view((WORK/(label+".png")).read_bytes()),
                                  "mimeType":"image/png"})
            doc["textures"].append({"source":i, "sampler":0, "name":label})
            tex[kind] = {"index": i}
        mat = {"name":name, "doubleSided":True, "normalTexture":tex["normal"], "occlusionTexture":tex["orm"],
               "pbrMetallicRoughness":{"baseColorTexture":tex["color"], "metallicRoughnessTexture":tex["orm"]}}
        if prefix == "chatjip":
            mat.update(alphaMode="MASK", alphaCutoff=.5)
        if prefix == "spear":
            mat["extras"] = {"bladeMinU": 272/512}
        materials.append(mat)
    doc["materials"] = materials


def skeleton(asset, target, timing, part_names):
    doc = asset.doc
    # Reduce vestigial dress-up controls and retain the source bind matrices for
    # all weighted joints. Bust controls are folded into the upper chest.
    keep = [i for i in target.joints if "_Bust" not in target.nodes[i]["name"]]
    remap = {node:index for index,node in enumerate(keep)}
    upper = target.names["J_Bip_C_UpperChest"]
    joints = np.array([remap.get(i, remap[upper]) for i in target.joints], dtype=np.uint8)
    for old in keep:
        n = deepcopy(target.nodes[old])
        n.pop("children", None)
        n.pop("extras", None)
        n.pop("scale", None)
        doc["nodes"].append(n)
    for old in keep:
        if target.parents.get(old) in remap:
            doc["nodes"][remap[target.parents[old]]].setdefault("children", []).append(remap[old])
    bind = target.inverse_bind_matrices()[[target.joints.index(i) for i in keep]].transpose(0,2,1).astype("<f4")
    spear = len(keep)
    front, back = spear+1, spear+2
    doc["nodes"] += [{"name":"spear","children":[front,back]}, {"name":"tipFront","translation":[0,1.3,0]},
                     {"name":"tipBack","translation":[0,-1.3,0]}]
    bind = np.concatenate((bind, np.repeat(np.eye(4, dtype="<f4")[None],3,axis=0)))
    doc["skins"] = [{"joints":list(range(spear+3)), "inverseBindMatrices":asset.array(bind,"MAT4")}]
    root_index = len(doc["nodes"])
    scheme = {"hands":["J_Bip_L_Middle1","J_Bip_R_Middle1"],
              "lower":[target.nodes[i]["name"] for i in keep if any(part in target.nodes[i]["name"]
                       for part in ("UpperLeg","LowerLeg","_Foot","_ToeBase"))],
              "blood":["J_Bip_C_Neck","J_Bip_C_Head"],
              "awaken":["J_Bip_C_Neck","J_Bip_C_Head"],
              "fabric":[{"bone":name,"weight":.23 if name.endswith("_1") else .10}
                        for name in MANIFEST["spring"]["rotationLimitsDeg"]]}
    aura = []
    for bone, off in [
        ("J_Bip_C_Head",(0,.10,-.09)), ("J_Bip_C_UpperChest",(-.12,0,-.08)),
        ("J_Bip_C_UpperChest",(.12,0,-.08)), ("J_Bip_L_Shoulder",(.09,-.03,-.06)),
        ("J_Bip_R_Shoulder",(-.09,-.03,-.06)), ("J_Bip_L_LowerArm",(.09,-.12,-.03)),
        ("J_Bip_R_LowerArm",(-.09,-.12,-.03)), ("J_Bip_C_Hips",(.15,-.06,-.11)),
        ("J_Bip_C_Hips",(-.15,-.06,-.11)),
    ]:
        j = target.names[bone]
        aura.append({"bone":bone, "point":(target.rest_rotation[j].T@off).tolist()})
    doc["nodes"].append({"name":"Chatjip", "children":[remap[target.names["Root"]],spear],
                         "extras":{"moveTiming":json.dumps(timing["moves"], separators=(",", ":")),
                                   "heroRig":scheme, "auraSurface":json.dumps(aura,separators=(",",":")),
                                   "visibleParts":part_names}})
    doc["scenes"] = [{"nodes":[root_index]}]
    return joints, remap, spear, root_index


def append_node(asset, parent, name, mesh, skin=None):
    nodes = asset.doc["nodes"]
    node = {"name":name,"mesh":mesh}
    if skin is not None:
        node["skin"] = skin
    nodes[parent].setdefault("children", []).append(len(nodes))
    nodes.append(node)


def animation(asset, target, remap, spear, name, data):
    t, r, p, w = data
    out = {"name":name,"samplers":[],"channels":[]}
    times = asset.array(np.arange(len(t), dtype="<f4")/60, "SCALAR", bounds=True)

    def track(node, prop, values, kind):
        if np.allclose(values, values[0], atol=1e-7):
            sample_times = asset.array(np.array([0,(len(t)-1)/60], dtype="<f4"), "SCALAR", bounds=True)
            values = values[[0,-1]]
        else:
            sample_times = times
        i = len(out["samplers"])
        out["samplers"].append({"input":sample_times, "output":asset.array(values.astype("<f4"),kind)})
        out["channels"].append({"sampler":i, "target":{"node":node,"path":prop}})

    for old, new in remap.items():
        if not np.allclose(t[:,old], target.translation[old], atol=1e-6):
            track(new,"translation",t[:,old],"VEC3")
        if not np.allclose(r[:,old], target.local_rest[old], atol=1e-6):
            track(new,"rotation",fable.quaternions(r[:,old]),"VEC4")
    track(spear,"translation",p,"VEC3")
    track(spear,"rotation",fable.quaternions(w),"VEC4")
    asset.doc["animations"].append(out)


def main(legacy_path, outfit_name):
    dressed = Glb(DIST / "chatjip_pbr.glb")
    legacy = Skeleton(Glb(legacy_path))
    target = Skeleton(dressed)
    timing = json.loads((WORK / "timing.json").read_text(encoding="utf-8"))
    surfaces = json.loads((WORK / "surfaces.json").read_text(encoding="utf-8"))
    atlas, parts = dressed_surfaces(dressed, surfaces, outfit_name)
    assert all(not forbidden(name, outfit_name) for name, _ in parts)
    pole, flask = gear(legacy, target, atlas)
    asset = Asset()
    joint_slots, remap, spear, root = skeleton(asset, target, timing, sorted(set(name for name, _ in parts)))
    if outfit_name == "light":
        # Keep both skin masks in one quantization volume to keep their seam coincident.
        batches = {
            "Chatjip outfit": [p for name, p in parts if not name.startswith("Body__")],
            "Skin_Body__exposed_Body__jacket": [p for name, p in parts if name.startswith("Body__")],
        }
    else:
        batches = {"Chatjip outfit": [p for _, p in parts]}
    for name, batch in batches.items():
        body = merge(batch)
        body["JOINTS_0"] = joint_slots[body["JOINTS_0"]]
        append_node(asset, root, name, accessor_mesh(asset, name, body, 0), 0)
    append_node(asset, spear, "Double-ended spear", accessor_mesh(asset, "Double-ended spear", pole, 1))
    hand = remap[target.names["J_Bip_L_Hand"]]
    append_node(asset, hand, "Flask", accessor_mesh(asset, "Flask", flask, 0))
    add_materials(asset)
    if outfit_name == "jacket":
        clip_data, motion_report = motions(legacy, target, times_for(legacy.glb))
        (WORK / "motion-report.json").write_text(json.dumps(motion_report, indent=2), encoding="utf-8")
        for name, clip in clip_data.items():
            animation(asset, target, remap, spear, name, clip)
    finish(asset)
    asset.write(WORK / "chatjip-raw.glb")


if __name__ == "__main__":
    main(Path(sys.argv[1]), sys.argv[2] if len(sys.argv) > 2 else "jacket")
