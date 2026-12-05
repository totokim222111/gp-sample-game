"""Reuse the jacket's compressed animation keys without a second quantization."""
from copy import deepcopy
from pathlib import Path
import sys

from common import Glb, write_glb

MESHOPT = "EXT_meshopt_compression"


def motion_views(doc):
    return {doc["accessors"][sampler[key]]["bufferView"]
            for clip in doc["animations"] for sampler in clip["samplers"] for key in ("input", "output")}


def copy_motions(jacket, light, path):
    source = jacket.doc
    dest = light.doc
    data = bytearray(light.binary)
    views = {}
    accessors = {}
    nodes = {node["name"]: i for i, node in enumerate(dest["nodes"])}
    used = motion_views(source)
    other_accessors = [skin["inverseBindMatrices"] for skin in source["skins"]]
    for mesh in source["meshes"]:
        for primitive in mesh["primitives"]:
            other_accessors.extend([primitive["indices"], *primitive["attributes"].values()])
    if used.intersection(source["accessors"][i]["bufferView"] for i in other_accessors):
        raise ValueError("Animation data must have its own buffer views")

    for index in sorted(used):
        view = deepcopy(source["bufferViews"][index])
        compressed = view["extensions"][MESHOPT]
        if compressed["buffer"] != 0 or view["buffer"] != 1:
            raise ValueError("Unexpected animation buffer layout")
        offset = compressed["byteOffset"]
        data.extend(bytes(-len(data) % 4))
        compressed["byteOffset"] = len(data)
        data.extend(jacket.binary[offset:offset + compressed["byteLength"]])
        fallback = dest["buffers"][1]
        view["byteOffset"] = (fallback["byteLength"] + 3) & ~3
        fallback["byteLength"] = view["byteOffset"] + view["byteLength"]
        views[index] = len(dest["bufferViews"])
        dest["bufferViews"].append(view)

    def copy_accessor(index):
        if index not in accessors:
            accessor = deepcopy(source["accessors"][index])
            accessor["bufferView"] = views[accessor["bufferView"]]
            accessors[index] = len(dest["accessors"])
            dest["accessors"].append(accessor)
        return accessors[index]

    dest["animations"] = deepcopy(source["animations"])
    for clip in dest["animations"]:
        for sampler in clip["samplers"]:
            sampler["input"] = copy_accessor(sampler["input"])
            sampler["output"] = copy_accessor(sampler["output"])
        for channel in clip["channels"]:
            target = channel["target"]
            target["node"] = nodes[source["nodes"][target["node"]]["name"]]
    jacket_root = next(node for node in source["nodes"] if node["name"] == "Chatjip")
    dest["nodes"][nodes["Chatjip"]]["extras"]["moveTiming"] = jacket_root["extras"]["moveTiming"]
    dest["buffers"][0]["byteLength"] = len(data)
    write_glb(path, dest, data)


if __name__ == "__main__":
    copy_motions(Glb(sys.argv[1]), Glb(sys.argv[2]), Path(sys.argv[3]))
