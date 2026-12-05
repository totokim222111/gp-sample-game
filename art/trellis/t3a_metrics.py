"""Inspect the four local TRELLIS receipts and dense-mesh axis projections."""
import json
from pathlib import Path
import struct
import sys

import numpy as np
from PIL import Image, ImageDraw
import requests

ART = Path(__file__).resolve().parents[1]
WORK = ART / "out" / "t3a"
FOLDERS = [ART / "trellis" / name / "raw" for name in ("props", "terrain")]


def read_glb(path):
    data = path.read_bytes()
    size = struct.unpack_from("<I", data, 12)[0]
    return json.loads(data[20:20 + size]), memoryview(data)[28 + size:]


def accessor(meta, binary, index):
    spec = meta["accessors"][index]
    view = meta["bufferViews"][spec["bufferView"]]
    count = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[spec["type"]]
    dtype = np.dtype({5121: "u1", 5123: "<u2", 5125: "<u4", 5126: "<f4"}[spec["componentType"]])
    return np.ndarray((spec["count"], count), dtype=dtype, buffer=binary,
                      offset=view.get("byteOffset", 0) + spec.get("byteOffset", 0),
                      strides=(view.get("byteStride", dtype.itemsize * count), dtype.itemsize))


def stats(path, grid=False):
    meta, binary = read_glb(path)
    prim = [p for mesh in meta["meshes"] for p in mesh["primitives"]]
    positions = [meta["accessors"][p["attributes"]["POSITION"]] for p in prim]
    result = {"triangles": sum(meta["accessors"][p["indices"]]["count"] // 3 for p in prim),
              "bytes": path.stat().st_size, "gltf_bounds": [positions[0]["min"], positions[0]["max"]],
              "vertex_color": "COLOR_0" in prim[0]["attributes"],
              "normal": any("normalTexture" in m for m in meta.get("materials", [])),
              "base_color": any("baseColorTexture" in m.get("pbrMetallicRoughness", {})
                                for m in meta.get("materials", [])),
              "orm": any("occlusionTexture" in m and
                         m["occlusionTexture"]["index"] == m.get("pbrMetallicRoughness", {})
                         .get("metallicRoughnessTexture", {}).get("index") for m in meta.get("materials", []))}
    if grid:
        attributes = prim[0]["attributes"]
        pts = accessor(meta, binary, attributes["POSITION"])[::3]
        cols = accessor(meta, binary, attributes["COLOR_0"])[::3, :3]
        value = cols.astype(np.float32)
        if cols.dtype.kind in "ui":
            value /= np.iinfo(cols.dtype).max
        cols = np.clip(value ** (1 / 2.2) * 255, 0, 255).astype(np.uint8)
        pts = pts[:, [0, 2, 1]].copy()
        pts[:, 1] *= -1
        middle = (pts.min(axis=0) + pts.max(axis=0)) / 2
        pts -= middle
        scale = 295 / np.ptp(pts, axis=0).max()
        out = Image.new("RGB", (1600, 830), (40, 42, 44))
        d = ImageDraw.Draw(out)
        for i, (right, up, forward, label) in enumerate([
                ((1,0,0), (0,0,1), (0,-1,0), "front -Y"),
                ((0,1,0), (0,0,1), (1,0,0), "right +X"),
                ((-1,0,0), (0,0,1), (0,1,0), "back +Y"),
                ((0,-1,0), (0,0,1), (-1,0,0), "left -X"),
                ((1,0,0), (0,1,0), (0,0,1), "top +Z"),
                ((1,0,0), (0,-1,0), (0,0,-1), "base -Z"),
                ((.94,.342,0),(-.117,.321,.94),(.321,-.883,.342),"front-right"),
                ((.94,-.342,0),(.117,.321,.94),(-.321,-.883,.342),"front-left")]):
            order = np.argsort(pts @ forward)
            xy = (np.stack([pts @ right, -(pts @ up)], axis=1) * scale + 200).astype(int)
            raster = np.zeros((400, 400, 3), np.uint8) + [40, 42, 44]
            raster = raster.astype(np.uint8)
            raster[xy[order, 1], xy[order, 0]] = cols[order]
            x, y = i % 4 * 400, i // 4 * 415
            out.paste(Image.fromarray(raster), (x, y))
            d.text((x + 12, y + 398), label, fill="white")
        out.save(WORK / f"{path.stem}-axes.png")
    return result


def main():
    with requests.Session() as session:
        session.trust_env = False
        for folder in FOLDERS:
            for receipt in sorted(folder.glob("*.glb.comfy.json")):
                record = json.loads(receipt.read_text(encoding="utf-8"))
                ident = record["prompt_id"]
                response = session.get(f"http://127.0.0.1:8188/history/{ident}", timeout=12)
                response.raise_for_status()
                history = response.json().get(ident)
                path = Path(record["output"])
                name = path.stem
                if not history:
                    print(name, "awaiting history")
                    continue
                events = dict(history["status"]["messages"])
                created = history["prompt"][3]["create_time"]
                started = events["execution_start"]["timestamp"]
                ended = events.get("execution_success", events.get("execution_error", {})).get("timestamp")
                report = {**record, "status": history["status"]["status_str"],
                          "server_submitted_ms": created, "server_started_ms": started,
                          "server_finished_ms": ended, "queue_seconds": (started - created) / 1000,
                          "run_seconds": (ended - started) / 1000 if ended else None}
                if path.exists():
                    report["raw"] = stats(path, "--axes" in sys.argv and not (WORK / f"{name}-axes.png").exists())
                elif events.get("execution_error"):
                    report["error"] = events["execution_error"]["exception_message"]
                budget = folder.parent / "budget" / path.name
                if budget.exists():
                    report["budget"] = stats(budget)
                (folder / f"{name}.metrics.json").write_text(json.dumps(report, indent=2) + "\n")
                print(name, report["status"], report["queue_seconds"], report["run_seconds"],
                      report.get("raw", {}).get("triangles"))


if __name__ == '__main__':
    main()

