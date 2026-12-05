"""Measure triangle intersections in the dressed game mesh at extreme poses."""
import json
from pathlib import Path
import sys

import numpy as np
from mathutils import Quaternion
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import Glb, WORK


def sample(glb, name, tick):
    doc = glb.doc
    nodes = doc["nodes"]
    t = [np.asarray(n.get("translation", [0,0,0])) for n in nodes]
    q = [np.asarray(n.get("rotation", [0,0,0,1])) for n in nodes]
    clip = next(a for a in doc["animations"] if a["name"] == name)
    for channel in clip["channels"]:
        sampler = clip["samplers"][channel["sampler"]]
        times = glb.array(sampler["input"]).ravel()
        data = glb.array(sampler["output"])
        index = int(np.argmin(np.abs(times-tick/60)))
        target = channel["target"]
        (t if target["path"] == "translation" else q)[target["node"]] = data[index]
    out = np.empty((len(nodes),4,4))

    def build(i, parent):
        local = np.eye(4)
        local[:3,:3] = Quaternion((q[i][3],*q[i][:3])).to_matrix()
        local[:3,3] = t[i]
        out[i] = parent@local
        for j in nodes[i].get("children", ()):
            build(j,out[i])
    build(doc["scenes"][0]["nodes"][0], np.eye(4))
    skin = doc["skins"][0]
    bind = glb.array(skin["inverseBindMatrices"]).reshape(-1,4,4).transpose(0,2,1)
    return out[skin["joints"]] @ bind


def surface_tree(matrix, parts):
    vertices, triangles = [], []
    index = 0
    for part in parts:
        point = part["POSITION"]
        weights = part["WEIGHTS_0"]
        joints = part["JOINTS_0"]
        p = np.column_stack((point,np.ones(len(point))))
        moved = np.einsum("vjik,vk,vj->vi",matrix[joints],p,weights)[:,:3]
        vertices.extend(moved.tolist())
        triangles.extend((part["indices"]+index).tolist())
        index += len(point)
    return BVHTree.FromPolygons(vertices, triangles, all_triangles=True)


def main():
    game = Glb(WORK/"chatjip-raw.glb")
    from common import DIST
    source = Glb(DIST/"chatjip_pbr.glb")
    used = game.doc["skins"][0]["joints"]
    names = {game.doc["nodes"][i]["name"]: j for j,i in enumerate(used)}
    source_names = [source.doc["nodes"][i]["name"] for i in source.doc["skins"][0]["joints"]]
    remap = np.asarray([names.get(n,names["J_Bip_C_UpperChest"]) for n in source_names])
    metadata = json.loads((WORK/"surfaces.json").read_text(encoding="utf-8"))
    parts = {}
    mesh_qa = {}
    for i, record in enumerate(metadata):
        part = dict(np.load(WORK/f"mesh-{i}.npz"))
        part["JOINTS_0"] = remap[part["JOINTS_0"]]
        parts.setdefault(record["source"],[]).append(part)
        pos = part["POSITION"][part["indices"]]
        area = np.linalg.norm(np.cross(pos[:,1]-pos[:,0],pos[:,2]-pos[:,0]),axis=1)*.5
        normal = part["NORMAL"]
        mesh_qa[f'{record["source"]} {i}'] = {
            "triangles":len(pos), "zero_area_triangles":int(np.sum(area<1e-10)),
            "nonfinite_vertices":int((~np.isfinite(pos)).any(axis=(1,2)).sum()),
            "bad_normals":int((np.abs(np.linalg.norm(normal,axis=1)-1)>.01).sum()),
        }
    groups = {
        "hair": parts["hair"], "jacket": parts["jacket"][:1],
        "visible_body": parts["Body__exposed"]+parts["Face"],
        "shorts_stockings": parts["shorts"]+parts["stockings"],
    }
    pairs = (("hair","visible_body"),("hair","jacket"),("jacket","visible_body"),("jacket","shorts_stockings"))
    timeline = {"idle": [9], "heavy2": range(3,57,4), "roll": range(2,41,4), "down": range(3,37,4)}
    results = {}
    for clip, ticks in timeline.items():
        rows = {}
        for tick in ticks:
            matrix = sample(game,clip,tick)
            trees = {name:surface_tree(matrix,members) for name,members in groups.items()}
            rows[tick] = {a+" / "+b:len(trees[a].overlap(trees[b])) for a,b in pairs}
        results[clip] = rows
    output = {"surface_triangle_intersections":results, "reduced_mesh_qa":mesh_qa}
    (WORK/"mesh-and-pose-qa.json").write_text(json.dumps(output,indent=2),encoding="utf-8")
    for clip, rows in results.items():
        print(clip, {key:max((row[key],tick) for tick,row in rows.items())
                     for key in next(iter(rows.values()))})
    print("Mesh totals", {field:sum(row[field] for row in mesh_qa.values())
                          for field in next(iter(mesh_qa.values()))})


if __name__ == "__main__":
    main()
