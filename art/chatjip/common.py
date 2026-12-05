"""Read-only inputs and GLB assembly for the dressed game asset."""
import json
import os
from pathlib import Path
import sys
import struct

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[2]
WORK = Path(os.environ.get("CHATJIP_WORK", ROOT / "art/out/h2")).resolve()
FABLE = Path(os.environ.get("CHATJIP_SOURCE", "../ai_sheet_3d_fable"))
DIST = FABLE / "dist/chatjip"
sys.path[:0] = [str(FABLE / "tools/export"), str(FABLE / "tools/finish")]


MANIFEST = json.loads((DIST / "manifest.json").read_text(encoding="utf-8"))
WORN = {part["id"] for part in MANIFEST["parts"] if part["default_worn"]}
OUTFITS = {"jacket": WORN, "light": WORN - {"jacket"}}
HIDDEN = {
    outfit: {name for name, piece in MANIFEST["mask_pieces"].items() if worn.intersection(piece["hidden_by_any"])}
    for outfit, worn in OUTFITS.items()
}


def forbidden(name, outfit):
    key = name.casefold()
    masks = {item.casefold() for item in MANIFEST["mask_pieces"]}
    disallowed = HIDDEN[outfit] | (WORN - OUTFITS[outfit])
    return ("outline" in key or "bust_detail" in key or "base_pbr" in key
            or key == "body" or (key.startswith("body__") and key not in masks)
            or key in {item.casefold() for item in disallowed})


class Asset:
    def __init__(self):
        self.data = bytearray()
        self.doc = {"asset": {"version": "2.0", "generator": "ccta dressed hero"},
                    "buffers": [], "bufferViews": [], "accessors": [],
                    "nodes": [], "meshes": [], "animations": [], "scene": 0}

    def view(self, data):
        self.data.extend(bytes(-len(self.data) % 4))
        index = len(self.doc["bufferViews"])
        self.doc["bufferViews"].append({"buffer": 0, "byteOffset": len(self.data), "byteLength": len(data)})
        self.data.extend(data)
        return index

    def array(self, values, kind, bounds=False, normalized=False):
        import numpy as np
        values = np.ascontiguousarray(values)
        index = len(self.doc["accessors"])
        accessor = {"bufferView": self.view(values.tobytes()), "count": len(values), "type": kind,
                    "componentType": {"float32": 5126, "uint32": 5125, "uint16": 5123, "uint8": 5121}[values.dtype.name]}
        if bounds:
            accessor.update(min=values.reshape(len(values), -1).min(0).tolist(),
                            max=values.reshape(len(values), -1).max(0).tolist())
        if normalized:
            accessor["normalized"] = True
        self.doc["accessors"].append(accessor)
        return index

    def write(self, path):
        self.doc["buffers"] = [{"byteLength": len(self.data)}]
        write_glb(path, self.doc, self.data)



class Glb:
    def __init__(self, path):
        data = Path(path).read_bytes()
        magic, version, length, size, tag = struct.unpack_from("<4sIII4s", data)
        if (magic, version, length, tag) != (b"glTF", 2, len(data), b"JSON"):
            raise ValueError(f"Invalid GLB: {path}")
        self.doc = json.loads(data[20:20 + size])
        bin_size, tag = struct.unpack_from("<I4s", data, 20 + size)
        if tag != b"BIN\0" or 28 + size + bin_size != length:
            raise ValueError(f"Invalid BIN chunk: {path}")
        self.binary = memoryview(data)[28 + size:]

    def view(self, index):
        view = self.doc["bufferViews"][index]
        offset = view.get("byteOffset", 0)
        return self.binary[offset:offset+view["byteLength"]]

    def image(self, index):
        image = self.doc["images"][self.doc["textures"][index]["source"]]
        return image, self.view(image["bufferView"])

    def meshes(self):
        return {n["name"]: self.doc["meshes"][n["mesh"]] for n in self.doc["nodes"] if "mesh" in n}

    def array(self, index):
        import numpy as np
        row = self.doc["accessors"][index]
        view = self.doc["bufferViews"][row["bufferView"]]
        dtype = np.dtype({5121: "u1", 5123: "<u2", 5125: "<u4", 5126: "<f4"}[row["componentType"]])
        width = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[row["type"]]
        values = np.ndarray((row["count"], width), dtype=dtype, buffer=self.view(row["bufferView"]),
                            offset=row.get("byteOffset", 0), strides=(view.get("byteStride", width*dtype.itemsize), dtype.itemsize))
        return values / np.iinfo(dtype).max if row.get("normalized") else values


def write_glb(path, doc, binary):
    metadata = json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode()
    metadata += b" " * (-len(metadata) % 4)
    padding = bytes(-len(binary) % 4)
    with path.open("wb") as stream:
        stream.write(struct.pack("<4sIII4s", b"glTF", 2, 28+len(metadata)+len(binary)+len(padding), len(metadata), b"JSON"))
        stream.write(metadata)
        stream.write(struct.pack("<I4s", len(binary)+len(padding), b"BIN\0"))
        stream.write(binary)
        stream.write(padding)
