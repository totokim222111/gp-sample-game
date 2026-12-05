"""Fail closed on dressed-content provenance, morph targets, and shipping budgets."""
import argparse
from hashlib import sha256
import gzip
from pathlib import Path
import struct

from common import DIST, Glb, HIDDEN, MANIFEST, OUTFITS, forbidden


def measure(glb):
    d = glb.doc
    triangles = sum(d["accessors"][p.get("indices",p["attributes"]["POSITION"])]["count"]//3
                    for m in d["meshes"] for p in m["primitives"])
    morphs = sum(len(p.get("targets", [])) for m in d["meshes"] for p in m["primitives"])
    images = [glb.view(i["bufferView"]) for i in d.get("images", [])]
    dims = [struct.unpack_from("<II", im, 20) if im[:12] == b"\xabKTX 20\xbb\r\n\x1a\n" else None for im in images]
    return {"triangles":triangles, "materials":len(d["materials"]), "morphs":morphs,
            "maps":dims, "texture_bytes":sum(map(len,images))}


def animation_ticks(doc):
    accessors = doc["accessors"]
    return {clip["name"]:round(60*max(accessors[s["input"]]["max"][0] for s in clip["samplers"]))
            for clip in doc["animations"]
            if all(isinstance(s.get("input"),int) and isinstance(s.get("output"),int) and
                   0 <= s["input"] < len(accessors) and 0 <= s["output"] < len(accessors)
                   for s in clip["samplers"])}


def motion_keys(glb):
    doc = glb.doc
    hashes = {}

    def key(index):
        accessor = doc["accessors"][index]
        view = accessor["bufferView"]
        if view not in hashes:
            packed = doc["bufferViews"][view]["extensions"]["EXT_meshopt_compression"]
            offset = packed["byteOffset"]
            hashes[view] = sha256(glb.binary[offset:offset+packed["byteLength"]]).digest()
        return hashes[view], {k: v for k, v in accessor.items() if k != "bufferView"}

    for clip in doc["animations"]:
        yield clip["name"], [
            (doc["nodes"][channel["target"]["node"]]["name"], channel["target"]["path"],
             sampler.get("interpolation", "LINEAR"), key(sampler["input"]), key(sampler["output"]))
            for channel in clip["channels"] for sampler in [clip["samplers"][channel["sampler"]]]
        ]


def check(path, legacy, outfit, jacket):
    glb = Glb(path)
    d = glb.doc
    report = measure(glb)
    original = Glb(DIST/"chatjip_pbr.glb")
    bytes_ = path.read_bytes()
    raw = len(bytes_)
    packed = len(gzip.compress(bytes_, compresslevel=9, mtime=0))
    old = legacy.read_bytes()
    old_raw, old_packed = len(old), len(gzip.compress(old, compresslevel=9, mtime=0))
    expected = {name for name in original.meshes() if not forbidden(name, outfit)}
    nodes = {x["name"] for x in d["nodes"]}
    names = nodes | {x["name"] for x in d["meshes"]}
    provenance = set().union(*(n.get("extras",{}).get("visibleParts",[]) for n in d["nodes"]))
    found = {name for name in names | provenance if forbidden(name, outfit)}
    leaked = [i.get("name","") for i in d["images"] if forbidden(i.get("name",""), outfit)]
    errors = []
    skin_mesh = "Skin_Body__exposed_Body__jacket" in glb.meshes()
    if found or leaked or expected != provenance or skin_mesh != (outfit == "light"):
        errors.append(f"Dressed content mismatch: {sorted(found)}, images {leaked}, expected difference {sorted(expected ^ provenance)}")
    if (report["morphs"] or any("weights" in n or "targetNames" in n.get("extras",{}) for n in d["nodes"]+d["meshes"])
            or any(ch["target"]["path"] == "weights" for a in d["animations"] for ch in a["channels"])):
        errors.append("Expected zero morph targets and no residual morph controls")
    ticks = animation_ticks(d)
    baseline = Glb(jacket if outfit == "light" else legacy)
    if len(ticks) != len(d["animations"]) or ticks != animation_ticks(baseline.doc):
        errors.append("Missing, invalid, or wrongly timed combat animation")
    if outfit == "light" and list(motion_keys(glb)) != list(motion_keys(baseline)):
        errors.append("Light outfit animation keys differ from jacket")
    jacket_stats = measure(baseline) if outfit == "light" else report
    triangle_limit = 32_000 if outfit == "light" else 24_000
    if report["triangles"] > triangle_limit or report["materials"] != 2:
        errors.append("Geometry or material budget exceeded")
    if len(report["maps"]) != 6 or any(not dim or max(dim)>2048 for dim in report["maps"]):
        errors.append("Expected six KTX2 maps at no more than 2048px")
    if outfit == "light":
        if raw > 2_600_000:
            errors.append("Light outfit GLB exceeds 2.6 MB")
        if report["maps"] != jacket_stats["maps"]:
            errors.append("Light outfit texture dimensions differ from jacket")
    elif raw > 3_500_000 or (min(raw,packed) > min(old_raw,old_packed)):
        errors.append("Download budget exceeded")
    source_stats = measure(original)
    source_joints = [original.doc["nodes"][i]["name"] for i in original.doc["skins"][0]["joints"]]
    spring_joints = list(MANIFEST["spring"]["rotationLimitsDeg"])
    hair = original.meshes()["hair"]["primitives"]
    hair_modes = {original.doc["materials"][p["material"]].get("alphaMode","OPAQUE") for p in hair}
    lines = [
        f"Outfit: {outfit}",
        f"Content boundary: {'FAIL' if found or leaked or provenance!=expected or report['morphs'] or skin_mesh != (outfit == 'light') else 'PASS'}",
        f"Manifest sections excluded: {', '.join(sorted(HIDDEN[outfit]))}",
        f"Visible source parts: {', '.join(sorted(provenance))}",
        f"Triangles: {report['triangles']:,} / {int(triangle_limit):,} (source: {source_stats['triangles']:,})",
        f"Materials: {report['materials']} / 2",
        f"KTX2 maps: {report['maps']}, {report['texture_bytes']:,} bytes (source: {source_stats['texture_bytes']:,} bytes)",
        f"Morph targets: {report['morphs']}",
        f"GLB: {raw:,} bytes (legacy: {old_raw:,})",
        f"Gzip level 9: {packed:,} bytes (legacy: {old_packed:,})",
        f"Valid clips: {len(ticks)} / {len(d['animations'])}",
        f"Source hair material modes: {', '.join(sorted(hair_modes))}",
        f"Source spring joints: {', '.join(spring_joints)}",
        f"Source skeleton ({len(source_joints)}): {', '.join(source_joints)}",
        f"Asset validation: {'FAIL' if errors else 'PASS'}",
        *errors,
    ]
    return "\n".join(lines)+"\n", errors


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("path", type=Path, nargs="?")
    parser.add_argument("--outfit", choices=OUTFITS)
    parser.add_argument("--jacket", type=Path, default=Path("public/assets/hero.glb"))
    parser.add_argument("--legacy", type=Path, default=Path("public/assets/hero-lancer.glb"))
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    if args.path or args.outfit:
        outfit = args.outfit or ("light" if args.path.name == "hero-light.glb" else "jacket")
        path = args.path or (args.jacket if outfit == "jacket" else args.jacket.with_name("hero-light.glb"))
        report, errors = check(path, args.legacy, outfit, args.jacket)
    else:
        jacket_report, jacket_errors = check(args.jacket, args.legacy, "jacket", args.jacket)
        light_report, light_errors = check(args.jacket.with_name("hero-light.glb"), args.legacy, "light", args.jacket)
        report, errors = jacket_report + "\n" + light_report, jacket_errors + light_errors
    print(report, end="")
    if args.report:
        args.report.write_text(report, encoding="utf-8")
    raise SystemExit(bool(errors))
