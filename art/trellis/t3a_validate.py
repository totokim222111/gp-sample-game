"""Validate the exported T3-A GLBs and two inspection sheets."""
import io
import json
from pathlib import Path

import numpy as np
from PIL import Image

from t3a_metrics import accessor, read_glb

ART = Path(__file__).resolve().parents[1]
TRELLIS = ART / "trellis"


def texture(meta, binary, index):
    image = meta["images"][meta["textures"][index]["source"]]
    view = meta["bufferViews"][image["bufferView"]]
    offset = view.get("byteOffset", 0)
    with Image.open(io.BytesIO(binary[offset:offset + view["byteLength"]])) as image_file:
        return np.asarray(image_file.convert("RGB"))


def verify_asset(name, family):
    folder = TRELLIS / family / "budget"
    path = folder / f"{name}.glb"
    report = json.loads((folder / f"{name}.blender.json").read_text())
    meta, binary = read_glb(path)
    assert len(meta["meshes"]) == 1 and len(meta["materials"]) == 1
    mesh = meta["meshes"][0]
    triangles = sum(meta["accessors"][p["indices"]]["count"] // 3 for p in mesh["primitives"])
    assert triangles == report["budget"]["triangles"] <= report["baseline"]["baseline_triangles"]
    mat = meta["materials"][0]
    pbr = mat["pbrMetallicRoughness"]
    orm = pbr["metallicRoughnessTexture"]["index"]
    assert orm == mat["occlusionTexture"]["index"]
    maps = {"color":pbr["baseColorTexture"]["index"], "normal":mat["normalTexture"]["index"], "orm":orm}
    maps = {label:texture(meta, binary, index) for label, index in maps.items()}
    assert all(image.shape == (1024,1024,3) for image in maps.values())
    assert len(np.unique(maps["color"].reshape(-1,3), axis=0)) > 100
    assert np.count_nonzero(maps["normal"][:,:,0] != 128) > 1000
    assert np.min(maps["orm"][:,:,0]) < 255
    assert np.std(maps["orm"][:,:,1]) > 1
    v = mesh["primitives"][0]["attributes"]["POSITION"]
    low = meta["accessors"][v]["min"]
    high = meta["accessors"][v]["max"]
    expected_low, expected_high = report["baseline"]["bounds_m"]
    if name == "battlement":
        seam = report["seam"]
        assert abs(seam["bounds_overlap_m"]) < 1e-5
        assert len(seam["left_end_yz"]) == len(seam["right_end_yz"]) == 4
        assert np.allclose(sorted(seam["left_end_yz"]), sorted(seam["right_end_yz"]), atol=1e-6)
        assert np.isclose(high[0] - low[0], seam["pitch_m"], atol=1e-5)
    else:
        assert np.allclose(low, [expected_low[0],expected_low[2],-expected_high[1]], atol=1e-6)
        assert np.allclose(high, [expected_high[0],expected_high[2],-expected_low[1]], atol=1e-6)
    print(name, triangles, f"metal max {maps['orm'][:,:,2].max()}/255", path.stat().st_size, "bytes")


def verify_fracture():
    meta, binary = read_glb(TRELLIS / "props" / "budget" / "barrel-fracture.glb")
    assert len(meta["meshes"]) == 8
    total = 0
    for mesh in meta["meshes"]:
        positions, indices, names = [], [], set()
        offset = 0
        for part in mesh["primitives"]:
            points = accessor(meta, binary, part["attributes"]["POSITION"])
            faces = accessor(meta, binary, part["indices"]).astype(np.int64).reshape(-1,3)
            positions.append(points)
            indices.append(faces + offset)
            names.add(meta["materials"][part["material"]]["name"])
            offset += len(points)
        _, vertex_map = np.unique(np.rint(np.concatenate(positions) * 1e6).astype(np.int64),
                                  axis=0, return_inverse=True)
        faces = vertex_map[np.concatenate(indices)]
        edges = np.sort(faces[:,[0,1,1,2,2,0]].reshape(-1,2),axis=1)
        _, uses = np.unique(edges, axis=0, return_counts=True)
        assert np.all(uses == 2), (mesh["name"], np.unique(uses, return_counts=True))
        assert names == {"barrel baked PBR","Inside oak","Exposed oak fibers"}
        total += len(faces)
    print("barrel-fracture", len(meta["meshes"]), "closed pieces,", total, "triangles")


if __name__ == "__main__":
    for name, family in (("barrel","props"),("crate","props"),("pillar","props"),("battlement","terrain")):
        verify_asset(name, family)
    verify_fracture()
    directory = ART / "previews" / "t3a"
    assert sorted(p.name for p in directory.iterdir()) == ["barrel-fracture.png", "props-compare.png"]
    for path in directory.iterdir():
        with Image.open(path) as img:
            print(path.name, img.size)
            img.verify()
