"""Pick variants, encode shippable MP3s, measure them and write public/assets/audio/manifest.json.

python build.py
Reads art/audio/qa/voice-candidates.json (from process_voice.py) and art/audio/qa/music.json (from make_music.py).
"""
import hashlib
import json
import shutil
from pathlib import Path

import numpy as np

import audiolib as al
import process_voice as pv
from a1_build import apply_effects

AUDIO = Path(__file__).resolve().parents[1]
ROOT = AUDIO.parents[1]
PUB = ROOT / "public" / "assets" / "audio"
QA = AUDIO / "qa"

GAIN = {"hero": 0.9, "raider": 0.55, "mini": 0.8, "boss": 0.95, "music": 0.5, "stinger": 0.75}
CUE_GAIN = {"raider-warcry": 0.6, "raider-death": 0.5, "hero-roll": 0.6, "hero-pant": 0.6, "hero-light": 0.75,
            "hero-whirl": 0.7, "hero-fury": 1.0, "boss-behemoth-roar": 1.0, "mini-houndmaster-whistle": 0.7}
DEFAULT_COUNT = {"attack": 2}


def category(cue):
    return cue.split("-")[0]


def count_for(cue):
    if cue in pv.COUNT:
        return pv.COUNT[cue]
    if cue.startswith("boss-behemoth-"):
        return {"roar": 3, "charge": 2, "hurt": 2, "death": 1}[cue.split("-")[-1]]
    if cue.endswith("-attack"):
        return 3 if cue.startswith("boss-") else 2
    return 1


def melvec(path):
    import librosa
    x, sr = al.load(path)
    m = librosa.power_to_db(librosa.feature.melspectrogram(y=x.astype(np.float32), sr=sr, n_mels=40)).mean(axis=1)
    return m - m.mean()


def main():
    cands = json.loads((QA / "voice-candidates.json").read_text(encoding="utf8"))
    vdir = PUB / "voice"
    if vdir.exists():
        shutil.rmtree(vdir)
    vdir.mkdir(parents=True)
    manifest = {"version": 1, "generated": "2026-12-02", "engine": "MiniMax H3 (local ComfyUI), provisional voices pending owner approval",
                "cues": {}}
    qa_rows = []
    for cue in sorted(cands):
        lst = cands[cue]
        good = [c for c in lst if not c["flags"]]
        bad = [c for c in lst if c["flags"] and "excluded by review" not in c["flags"]]
        n = count_for(cue)
        pick = (good + bad)[:n]
        if not pick:
            continue
        files, durs, louds, texts, suspect, tps = [], [], [], [], [], []
        for i, c in enumerate(pick, 1):
            name = f"{cue}.mp3" if n == 1 else f"{cue}-{i}.mp3"
            mp3 = vdir / name
            al.to_mp3(AUDIO / c["wav"], mp3, pv.KBPS, mono=True, sr=pv.OUT_SR)
            m = al.measure(mp3)
            files.append("voice/" + name); durs.append(m["duration"]); louds.append(m["lufs"]); tps.append(m["truePeak"])
            texts.append(c.get("text"))
            suspect.append(bool(c["flags"]))
            qa_rows.append(dict(file="voice/" + name, cue=cue, candidate=c["id"], **m, flags=c["flags"],
                                stt=c.get("stt"), sttScore=c.get("sttScore"), sha=hashlib.sha256(mp3.read_bytes()).hexdigest()[:12]))
        # variants differ?
        if len(files) > 1:
            vs = [melvec(PUB / f) for f in files]
            sims = [float(vs[i] @ vs[j] / (np.linalg.norm(vs[i]) * np.linalg.norm(vs[j]) + 1e-9))
                    for i in range(len(vs)) for j in range(i + 1, len(vs))]
            maxsim = round(max(sims), 3)
        else:
            maxsim = None
        entry = {"category": category(cue), "files": files, "gain": CUE_GAIN.get(cue, GAIN[category(cue)]),
                 "duration": durs, "lufs": louds, "truePeak": tps, "text": texts}
        if any(suspect):
            entry["suspect"] = suspect
        if len(pick) < n:
            entry["short"] = f"{len(pick)} of {n} variants"
        manifest["cues"][cue] = entry
        for r in qa_rows:
            if r["cue"] == cue:
                r["variantMaxSimilarity"] = maxsim
    mq = QA / "music.json"
    if mq.exists():
        music = json.loads(mq.read_text(encoding="utf8"))
        for cue, ent in music.items():
            manifest["cues"][cue] = ent
            for f, inf in zip(ent["files"], ent.get("info", [])):
                qa_rows.append(dict(file=f, cue=cue, **{k: inf.get(k) for k in ("duration", "lufs", "truePeak", "samplePeak", "longestSilence")}))
            ent.pop("info", None)
    manifest_path = PUB / "manifest.json"
    if manifest_path.exists():
        previous = json.loads(manifest_path.read_text(encoding="utf8"))
        apply_effects(manifest, {key: cue for key, cue in previous["cues"].items() if key.startswith("sfx-")})
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf8")
    (QA / "qa-table.json").write_text(json.dumps(qa_rows, ensure_ascii=False, indent=1), encoding="utf8")
    tot_v = sum(p.stat().st_size for p in (PUB / "voice").glob("*.mp3"))
    tot_m = sum(p.stat().st_size for p in (PUB / "music").glob("*.mp3")) if (PUB / "music").exists() else 0
    print(f"cues {len(manifest['cues'])}  voice files {len(list((PUB / 'voice').glob('*.mp3')))}  voice MB {tot_v / 1e6:.2f}  music MB {tot_m / 1e6:.2f}")


if __name__ == "__main__":
    main()
