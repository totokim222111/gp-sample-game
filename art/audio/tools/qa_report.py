"""Summarise qa/qa-table.json and the manifest: per-category counts, loudness/peak/duration ranges, suspects."""
import json
from collections import defaultdict
from pathlib import Path

AUDIO = Path(__file__).resolve().parents[1]
ROOT = AUDIO.parents[1]
rows = json.loads((AUDIO / "qa" / "qa-table.json").read_text(encoding="utf8"))
man = json.loads((ROOT / "public/assets/audio/manifest.json").read_text(encoding="utf8"))["cues"]
cat = defaultdict(list)
for r in rows:
    cat[man[r["cue"]]["category"]].append(r)
lines = ["| 분류 | 큐 | 파일 | LUFS 범위 | 트루피크 최대 | 길이 범위(s) | 최장 무음(s) |", "|---|---|---|---|---|---|---|"]
for c in ("hero", "raider", "mini", "boss", "music", "stinger"):
    rs = cat.get(c, [])
    if not rs:
        continue
    cues = {r["cue"] for r in rs}
    L = [r["lufs"] for r in rs]; T = [r["truePeak"] for r in rs]; D = [r["duration"] for r in rs]; S = [r["longestSilence"] for r in rs]
    lines.append(f"| {c} | {len(cues)} | {len(rs)} | {min(L)} ~ {max(L)} | {max(T)} | {min(D)} ~ {max(D)} | {max(S)} |")
print("\n".join(lines))
print()
sus = [r for r in rows if r.get("flags")]
print(f"suspect files: {len(sus)}")
for r in sus:
    print(" ", r["file"], "|", "; ".join(r["flags"]))
sims = sorted({(r["cue"], r.get("variantMaxSimilarity")) for r in rows if r.get("variantMaxSimilarity")}, key=lambda x: -x[1])[:5]
print("most similar variant pairs (mel cosine, 1 = identical):", sims)
words = [r for r in rows if r.get("sttScore") is not None]
print(f"worded files: {len(words)}, STT pass(>=0.75): {sum(1 for r in words if r['sttScore'] >= 0.75)}")
for r in words:
    if r["sttScore"] < 0.9:
        print("  ", r["file"], r["sttScore"], r.get("stt"))
