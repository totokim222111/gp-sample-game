"""Validate the standalone GLBs, then report real embedded texture and triangle totals."""
import hashlib
import json
import math
from pathlib import Path
import struct

HERE = Path(__file__).resolve().parent
ASSETS = {"props": ("crate","barrel","jar","rock","fragment","pillar","fence","cart"),
          "terrain": ("scaffold","awning","stable","ruin")}
COUNTS = {"crate":11,"barrel":8,"jar":10,"rock":8,"fence":8,"cart":12}
PLACEMENTS = {"scaffold":4,"awning":4,"stable":1,"ruin":2}
REUSE = {"crate","barrel","pillar"}


def glb(path):
    raw = path.read_bytes()
    magic, version, length, n, kind = struct.unpack_from("<4sIIII",raw)
    assert (magic,version,length,kind) == (b"glTF",2,len(raw),0x4E4F534A), path
    doc = json.loads(raw[20:20+n])
    binary = memoryview(raw)[28+n:]
    assert struct.unpack_from("<II",raw,20+n) == (len(binary),0x004E4942), path
    return doc, binary


def inspect(path, inventory, fracture=False):
    doc,binary = glb(path)
    models, images = {}, {}
    materials = set()
    for node in doc["nodes"]:
        if "mesh" not in node:
            continue
        name = node["name"]
        assert name not in models, name
        count = 0
        for primitive in doc["meshes"][node["mesh"]]["primitives"]:
            assert primitive.get("mode",4) == 4 and "indices" in primitive, (path,name)
            attrs = primitive["attributes"]
            required = {"POSITION","NORMAL","TEXCOORD_0"}
            if fracture:
                required.add("COLOR_0")
            assert required <= attrs.keys(), (path,name,required-attrs.keys())
            count += doc["accessors"][primitive["indices"]]["count"]//3
            position = doc["accessors"][attrs["POSITION"]]
            assert all(a<=b for a,b in zip(position["min"],position["max"])), (path,name)
            mat = doc["materials"][primitive["material"]]
            materials.add(mat["name"])
            if mat["name"].startswith("t3b-") and mat["name"].endswith("-pbr"):
                assert "normalTexture" in mat and "occlusionTexture" in mat, (path,mat)
                assert {"baseColorTexture","metallicRoughnessTexture"} <= mat["pbrMetallicRoughness"].keys()
        assert count>0, (path,name)
        models[name] = count
    assert set(models) == set(inventory), (path,sorted(models),inventory)
    for img in doc.get("images",[]):
        view = doc["bufferViews"][img["bufferView"]]
        start,size = view.get("byteOffset",0),view["byteLength"]
        data = binary[start:start+size]
        assert len(data) == size and img["mimeType"] in ("image/png","image/jpeg"), (path,img)
        images[hashlib.sha256(data).hexdigest()] = size
    return models, images, sum(doc["bufferViews"][img["bufferView"]]["byteLength"]
                               for img in doc.get("images",[])), sorted(materials)


def check_placements(path, placements, model):
    doc, _ = glb(path)
    nodes = {node["name"]: node for node in doc["nodes"]}
    for placement in placements:
        name = placement["name"]
        node = nodes[name]
        matrix = placement["matrix_blender"]
        expected = (matrix[0][3],matrix[2][3],-matrix[1][3])
        actual = node.get("translation",(0,0,0))
        assert all(abs(a-b)<.0005 for a,b in zip(actual,expected)), (name,actual,expected)
        theta = math.atan2(matrix[1][0],matrix[0][0]) / 2
        expected = (0,math.sin(theta),0,math.cos(theta))
        actual = node.get("rotation",(0,0,0,1))
        alignment = sum(a*b for a,b in zip(actual,expected))
        assert abs(abs(alignment)-1)<.0005, (name,actual,expected)
        assert model["nodes"][name] == placement["triangles"] <= placement["baseline_triangles"], name


def verify(write=True):
    report = {"models": {}, "fractures": {}, "trellis": {}}
    images = {}
    totals = {"current_triangle_count":0,"new_triangle_count":0,"placed_triangle_count":0,
              "current_placed_triangle_count":0,"fracture_triangle_count":0,"course_triangle_count":0,
              "texture_bytes":0,"glb_bytes":0}

    def load(folder, stem, inventory, fracture=False):
        path = folder / (stem+".glb")
        nodes,textures,texture_bytes,mats = inspect(path,inventory,fracture)
        images.update(textures)
        totals["texture_bytes"] += texture_bytes
        size = path.stat().st_size
        totals["glb_bytes"] += size
        return {"nodes":nodes,"texture_bytes":texture_bytes,"glb_bytes":size,"materials":mats}

    prompt_ids = set()
    for family, names in ASSETS.items():
        folder = HERE/family/"t3b"
        for name in names:
            receipt_path = HERE/family/"raw"/f"{name}.glb.comfy.json"
            receipt = json.loads(receipt_path.read_text(encoding="utf-8"))
            assert (receipt["project"],receipt["precision"],receipt["mesh"]) == ("ccta","bf16","dense")
            assert receipt["prompt_id"] not in prompt_ids
            prompt_ids.add(receipt["prompt_id"])
            raw = receipt_path.with_suffix("").with_suffix("")
            assert raw.is_file(), raw
            report["trellis"][name] = {"prompt_id":receipt["prompt_id"],"reused_t3a":name in REUSE}

            info = json.loads((folder/f"{name}.json").read_text(encoding="utf-8"))
            inventory = [name] if name not in PLACEMENTS else [f"{name}-{i}" for i in range(PLACEMENTS[name])]
            model = load(folder,name,inventory)
            model.update(info)
            report["models"][name] = model
            assert 0 < info["new_triangles"] <= info["old_triangles"], (name,info)
            assert model["nodes"][inventory[0]] == info["new_triangles"], (name,model["nodes"])
            for old,new in zip(info["baseline_bounds"],info["bounds"]):
                assert all(abs(a-b)<.0005 for a,b in zip(old,new)), (name,old,new)
            if name in PLACEMENTS:
                check_placements(folder/f"{name}.glb",info["placements"],model)
            totals["current_triangle_count"] += info["old_triangles"]
            totals["new_triangle_count"] += info["new_triangles"]
            totals["placed_triangle_count"] += sum(model["nodes"].values())
            totals["current_placed_triangle_count"] += (sum(p["baseline_triangles"] for p in info["placements"])
                                                         if name in PLACEMENTS else info["old_triangles"])

            if name in COUNTS:
                pieces = [f"shard-{name}-{i}" for i in range(COUNTS[name])]
                cut = load(folder,name+"-fracture",pieces,fracture=True)
                report["fractures"][name] = cut
                assert all(p["non_manifold_edges"]==0 for p in info["pieces"].values()), name
                totals["fracture_triangle_count"] += sum(cut["nodes"].values())
            if name == "pillar":
                stages = ["pillar-cracked","pillar-damaged","pillar-stump"]
                stages += [f"carry-pillar-{i}" for i in range(2)]
                stages += [f"shard-pillar-{i}" for i in range(4)]
                cut = load(folder,"pillar-stages",stages,fracture=True)
                report["fractures"][name] = cut
                assert all(p["non_manifold_edges"]==0 for p in info["stages"].values()), name
                totals["fracture_triangle_count"] += sum(cut["nodes"].values())
                course = load(folder,"pillar-course",["pillar-course"])
                report["pillar_course"] = course
                totals["course_triangle_count"] += course["nodes"]["pillar-course"]
    totals["unique_texture_bytes"] = sum(images.values())
    report["totals"] = totals
    if write:
        (HERE/"t3b-summary.json").write_text(json.dumps(report,indent=2)+"\n",encoding="utf-8")
    print(json.dumps(totals,indent=2))
    return report


if __name__ == "__main__":
    verify()
