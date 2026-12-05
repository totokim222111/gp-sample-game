"""Simplify skinned surfaces in their original bind coordinates and bake tangent normals."""
import json
from pathlib import Path
import sys

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import DIST, WORK, Glb, forbidden

BUDGET = {
    "Body": 1920, "boot_l PBR": 1200, "boot_l PBR.001": 1200, "Cable blue": 120,
    "FaceMouth": 700, "EyeIris": 368, "EyeWhite": 528, "Face": 3530,
    "gloves": 550, "hair": 4100, "halter": 1550, "jacket PBR": 2100,
    "pouch PBR": 420, "Pouch webbing PBR": 100, "Pouch buckle blue tabs": 60, "Pouch buckle": 80,
    "shorts PBR": 1100, "stockings": 700,
}
BAKE = {"hair": (768, .015), "jacket PBR": (768, .016), "boot_l PBR": (384, .009),
        "boot_l PBR.001": (384, .009), "shorts PBR": (384, .009), "halter": (384, .006),
        "Body": (512, .007), "gloves": (256, .003)}


def mesh_object(name, points, faces, uv, *, per_corner=False):
    # A proper Y-up to Z-up rotation keeps winding and the tangent basis.
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points[:, [0, 2, 1]] * (1, -1, 1), [], faces.tolist())
    mesh.update()
    loops = np.empty(len(mesh.loops), np.int32)
    mesh.loops.foreach_get("vertex_index", loops)
    coords = uv.copy() if per_corner else uv[loops].copy()
    coords[:, 1] = 1 - coords[:, 1]
    mesh.uv_layers.new(name="Atlas source").data.foreach_set("uv", coords.ravel())
    mesh.polygons.foreach_set("use_smooth", np.ones(len(mesh.polygons), dtype=bool))
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def select(low, high=None):
    bpy.ops.object.select_all(action="DESELECT")
    low.select_set(True)
    if high:
        high.select_set(True)
    bpy.context.view_layer.objects.active = low


def bake(glb, material, high, low, index, size, distance):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 1
    source = bpy.data.materials.new("Source normal")
    source.use_nodes = True
    high.data.materials.append(source)
    normal = material.get("normalTexture")
    if normal:
        tex = glb.doc["textures"][normal["index"]]["source"]
        wrapped = glb.doc["images"][tex]
        path = WORK / ("source-normal-" + str(tex) + (".jpg" if wrapped["mimeType"] == "image/jpeg" else ".png"))
        path.write_bytes(glb.view(wrapped["bufferView"]))
        image = bpy.data.images.load(str(path), check_existing=True)
        image.colorspace_settings.name = "Non-Color"
        nodes = source.node_tree.nodes
        sample = nodes.new("ShaderNodeTexImage")
        sample.image = image
        bump = nodes.new("ShaderNodeNormalMap")
        bump.inputs["Strength"].default_value = normal.get("scale", 1)
        source.node_tree.links.new(sample.outputs["Color"], bump.inputs["Color"])
        shader = next(node for node in nodes if node.type == "BSDF_PRINCIPLED")
        source.node_tree.links.new(bump.outputs["Normal"], shader.inputs["Normal"])
    target = bpy.data.materials.new("Baked normal")
    target.use_nodes = True
    low.data.materials.append(target)
    node = target.node_tree.nodes.new("ShaderNodeTexImage")
    image = bpy.data.images.new(f"Normal {index}", size, size, alpha=True)
    image.colorspace_settings.name = "Non-Color"
    node.image = image
    target.node_tree.nodes.active = node
    select(low, high)
    bpy.ops.object.bake(type="NORMAL", normal_space="TANGENT", margin=6, use_selected_to_active=True,
                        cage_extrusion=distance, max_ray_distance=2 * distance)
    image.filepath_raw = str(WORK / f"normal-{index}.png")
    image.file_format = "PNG"
    image.save()
    bpy.data.images.remove(image)
    bpy.data.materials.remove(source)
    bpy.data.materials.remove(target)


def source_arrays(glb, primitive, coord):
    a = primitive["attributes"]
    arrays = {key: glb.array(a[key]) for key in ("POSITION", "NORMAL", "JOINTS_0", "WEIGHTS_0")}
    for field in ("WEIGHTS", "JOINTS"):
        if f"{field}_1" in a:
            arrays[f"{field}_0"] = np.concatenate((arrays[f"{field}_0"], glb.array(a[f"{field}_1"])), axis=1)
    arrays["uv"] = glb.array(a[f"TEXCOORD_{coord}"])
    arrays["indices"] = glb.array(primitive["indices"]).reshape(-1, 3)
    return arrays


def cutout_triangles(glb, material, corners):
    texture = material["pbrMetallicRoughness"]["baseColorTexture"]["index"]
    info, data = glb.image(texture)
    path = WORK / ("halter-cutout.jpg" if info["mimeType"] == "image/jpeg" else "halter-cutout.png")
    path.write_bytes(data)
    image = bpy.data.images.load(str(path))
    image.scale(1024, 1024)
    pixels = np.empty(1024 * 1024 * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    bpy.data.images.remove(image)
    alpha = pixels.reshape(1024, 1024, 4)[::-1, :, 3]
    # Sample the corners, midpoints, and center of each UV triangle near the cutout.
    samples = np.concatenate((corners, (corners + np.roll(corners, 1, axis=1)) * .5,
                              corners.mean(axis=1, keepdims=True)), axis=1)
    x, y = np.clip(np.floor(samples * 1024), 0, 1023).astype(np.int32).transpose(2, 0, 1)
    inside = alpha[y, x] >= material.get("alphaCutoff", .5)
    return inside.any(axis=1) & ~inside.all(axis=1)


def simplify(glb, material, arrays, index, budget, *, preserve_boundary=False):
    points, faces, uv = (arrays[key] for key in ("POSITION", "indices", "uv"))
    groups = arrays["JOINTS_0"]
    weights = arrays["WEIGHTS_0"]
    # Some Blender exports give every corner its own vertex at a normals seam.
    # Weld the geometric seams and keep each side's UV on its face corner.
    # Independent edge collapse across an unwelded seam opens gaps.
    keys = np.column_stack((np.round(points, 6), groups, np.round(weights, 5)))
    _, unique, reverse = np.unique(keys, axis=0, return_index=True, return_inverse=True)
    reduced = reverse[faces]
    valid = (reduced[:,0]!=reduced[:,1]) & (reduced[:,0]!=reduced[:,2]) & (reduced[:,1]!=reduced[:,2])
    triangles, corners_uv = reduced[valid], uv[faces[valid]]
    low = mesh_object("Reduced", points[unique], triangles, corners_uv.reshape(-1, 2), per_corner=True)
    if material["name"] in BAKE:
        high = mesh_object("Original", points, arrays["indices"], uv)
        high.data.normals_split_custom_set_from_vertices((arrays["NORMAL"][:, [0, 2, 1]] * (1, -1, 1)).tolist())
    else:
        high = None
    joint_slots = sorted(set(groups[weights > 0].tolist()))
    joint_to_group = {slot: low.vertex_groups.new(name=str(slot)) for slot in joint_slots}
    for row, vertex in enumerate(unique):
        for slot, weight in zip(groups[vertex], weights[vertex]):
            if weight > 0:
                joint_to_group[slot].add([row], float(weight), "REPLACE")
    modifier = low.modifiers.new("Silhouette collapse", "DECIMATE")
    modifier.ratio = min(1, budget / int(valid.sum()))
    modifier.use_collapse_triangulate = True
    if preserve_boundary:
        edges = np.sort(np.concatenate((triangles[:, [0, 1]], triangles[:, [1, 2]], triangles[:, [2, 0]])), axis=1)
        edges, uses = np.unique(edges, axis=0, return_counts=True)
        # The visible armhole crosses the interior of the mesh at the alpha cutout.
        cutout = triangles[cutout_triangles(glb, material, corners_uv)]
        protected = np.unique(np.concatenate((edges[uses == 1].ravel(), cutout.ravel())))
        boundary = low.vertex_groups.new(name="Garment contour")
        boundary.add(protected.tolist(), 1.0, "REPLACE")
        # With inverted weights, Decimate locks any edge touching a zero-weight vertex.
        modifier.vertex_group = boundary.name
        modifier.invert_vertex_group = True
        modifier.vertex_group_factor = 1.0
    select(low)
    bpy.ops.object.modifier_apply(modifier=modifier.name)
    if preserve_boundary:
        low.vertex_groups.remove(low.vertex_groups["Garment contour"])
    if high:
        bake(glb, material, high, low, index, *BAKE[material["name"]])
        bpy.data.objects.remove(high, do_unlink=True)
    mesh = low.data
    mesh.calc_loop_triangles()
    corners = np.array([list(tri.loops) for tri in mesh.loop_triangles], dtype=np.int32)
    used = np.unique(corners)
    remap = np.empty(len(mesh.loops), dtype=np.uint32)
    remap[used] = np.arange(len(used))
    loops = np.empty(len(mesh.loops), dtype=np.int32)
    mesh.loops.foreach_get("vertex_index", loops)
    pos = np.asarray([list(v.co) for v in mesh.vertices], dtype=np.float32)[:, [0, 2, 1]] * (1, 1, -1)
    normal = np.asarray([list(row.vector) for row in mesh.corner_normals], dtype=np.float32)[:, [0, 2, 1]] * (1, 1, -1)
    missing = np.linalg.norm(normal,axis=1)<.5
    if missing.any():
        points = pos[loops[corners]]
        face_normals = np.cross(points[:,1]-points[:,0], points[:,2]-points[:,0])
        face_normals /= np.maximum(np.linalg.norm(face_normals,axis=1,keepdims=True),1e-12)
        normal[corners[missing[corners]]] = np.repeat(face_normals,3,axis=0)[missing[corners].ravel()]
    coords = np.empty(len(mesh.loops)*2, dtype=np.float32)
    mesh.uv_layers.active.data.foreach_get("uv", coords)
    coords = coords.reshape(-1, 2)
    coords[:, 1] = 1 - coords[:, 1]
    vertex_groups = np.zeros((len(mesh.vertices), 4), np.uint8)
    vertex_weights = np.zeros((len(mesh.vertices), 4), np.float32)
    for v in mesh.vertices:
        strongest = sorted(v.groups, key=lambda g: -g.weight)[:4]
        for j, g in enumerate(strongest):
            vertex_groups[v.index, j] = joint_slots[g.group]
            vertex_weights[v.index, j] = g.weight
    weight_sum = vertex_weights.sum(1)
    if np.any(weight_sum == 0):
        raise ValueError(f"Missing skin weights in {material['name']}")
    vertex_weights /= weight_sum[:, None]
    v = loops[used]
    result = {"POSITION": pos[v], "NORMAL": normal[used], "uv": coords[used], "indices": remap[corners],
              "JOINTS_0": vertex_groups[v], "WEIGHTS_0": vertex_weights[v]}
    bpy.data.objects.remove(low, do_unlink=True)
    return result


def fit_light_layers(name, arrays):
    points = arrays["POSITION"]
    if name == "shorts PBR":
        # Give the hip shell room to bend over the retained exposed skin.
        # Fade the allowance at the leg openings and waistband.
        y = points[:, 1]
        edge = np.minimum(np.clip((y - .868)/.065, 0, 1), np.clip((1.117 - y)/.042, 0, 1))
        radial = points[:, [0, 2]] - (0, -.015)
        radial /= np.maximum(np.linalg.norm(radial, axis=1, keepdims=True), 1e-6)
        points[:, [0, 2]] += radial * (.008 * edge[:, None])
    elif name == "halter":
        # A small ease in the outer panel keeps the skinned armhole and chest
        # from crossing when the upper arm raises and the chest twists.
        y = points[:, 1]
        edge = np.minimum(np.clip((y - 1.065)/.12, 0, 1), np.clip((1.456 - y)/.09, 0, 1))
        points += arrays["NORMAL"] * (.0035 * edge[:, None])


def main(outfit):
    glb = Glb(DIST / "chatjip_pbr.glb")
    records = []
    inner = None
    for node in glb.doc["nodes"]:
        if "mesh" not in node or forbidden(node["name"], outfit):
            continue
        mesh = glb.doc["meshes"][node["mesh"]]
        for primitive in mesh["primitives"]:
            index = len(records)
            material_id = primitive["material"]
            mat = glb.doc["materials"][material_id]
            coord = mat["pbrMetallicRoughness"].get("baseColorTexture", {}).get("texCoord", 0)
            if mat["name"] == "Jacket lining":
                if inner is None:
                    raise ValueError("Expected the jacket exterior before its lining")
                np.savez(WORK / f"mesh-{index}.npz", **inner)
                records.append({"source": node["name"], "material": material_id, "baked": False,
                                "triangles": len(inner["indices"])})
                continue
            arrays = source_arrays(glb, primitive, coord)
            count = len(arrays["indices"])
            budget = BUDGET[mat["name"]]
            if outfit == "light":
                # Preserve coincident edges and original weights across the two body masks.
                budget = {"Body": count, "gloves": count, "halter": 2730 + BUDGET["jacket PBR"],
                          "shorts PBR": 2060}.get(mat["name"], budget)
                if mat["name"] in {"Body", "gloves"}:
                    order = np.argsort(-arrays["WEIGHTS_0"], axis=1, kind="stable")[:, :4]
                    for key in ("JOINTS_0", "WEIGHTS_0"):
                        arrays[key] = np.take_along_axis(arrays[key], order, axis=1)
                    arrays["WEIGHTS_0"] /= arrays["WEIGHTS_0"].sum(axis=1, keepdims=True)
            if count > budget:
                arrays = simplify(glb, mat, arrays, index, budget,
                                  preserve_boundary=outfit == "light" and mat["name"] == "halter")
            if outfit == "light":
                fit_light_layers(mat["name"], arrays)
            if mat["name"] == "jacket PBR":
                # Match the reduced shell on both sides. Collapsing an independently
                # triangulated lining punched visible patches through the exterior.
                inner = {**arrays, "POSITION": arrays["POSITION"]-arrays["NORMAL"]*.0015,
                         "NORMAL": -arrays["NORMAL"], "indices": arrays["indices"][:, ::-1]}
            np.savez(WORK / f"mesh-{index}.npz", **arrays)
            print(node["name"], mat["name"], count, "->", len(arrays["indices"]), flush=True)
            records.append({"source": node["name"], "material": material_id, "baked": count > budget and mat["name"] in BAKE,
                            "triangles": len(arrays["indices"])})
    (WORK / "surfaces.json").write_text(json.dumps(records, indent=2), encoding="utf-8")


if __name__ == "__main__":
    bpy.ops.wm.read_factory_settings(use_empty=True)
    main(sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else "jacket")
