"""Turn raw H3 music takes into loop MP3s + stingers; write art/audio/qa/music.json for build.py.
python make_music.py
"""
import json
import subprocess
import sys
from pathlib import Path

import numpy as np

import audiolib as al

AUDIO = Path(__file__).resolve().parents[1]
ROOT = AUDIO.parents[1]
PUB = ROOT / "public" / "assets" / "audio" / "music"
TOOLS = Path(__file__).resolve().parent

LOOPS = {  # cue -> candidates (first = default order before scoring)
    "music-prepare": ["music-prepare-a"],
    "music-battle": ["music-battle-a", "music-battle-b"],
    "music-mini": ["music-mini-a"],
    "music-boss": ["music-boss-a", "music-boss-b"],
    "music-duel": ["music-duel-a"],
}
STINGERS = ["stinger-boss", "stinger-victory", "stinger-defeat"]
GAIN = {"music-prepare": 0.45, "music-battle": 0.5, "music-mini": 0.5, "music-boss": 0.55, "music-duel": 0.5,
        "stinger-boss": 0.8, "stinger-victory": 0.75, "stinger-defeat": 0.7}


def pulse(path):
    import librosa
    x, sr = al.load(path)
    oe = librosa.onset.onset_strength(y=x.astype(np.float32), sr=sr)
    ac = librosa.autocorrelate(oe - oe.mean()); ac = ac / ac[0]
    lag = int(np.argmax(ac[10:200]) + 10)
    S = np.abs(librosa.stft(x.astype(np.float32)))
    cen = float(np.median(librosa.feature.spectral_centroid(S=S, sr=sr)[0]))
    return round(float(ac[lag]), 3), round(cen)


def run(raw, out, *extra):
    r = subprocess.run([sys.executable, str(TOOLS / "musicloop.py"), str(raw), str(out), *extra],
                       capture_output=True, text=True, check=True)
    return json.loads(r.stdout.strip().splitlines()[-1])


def main():
    PUB.mkdir(parents=True, exist_ok=True)
    res = {}
    for cue, cands in LOOPS.items():
        infos = []
        for c in cands:
            raw = AUDIO / "raw" / (c + ".flac")
            if not raw.exists():
                continue
            out = PUB / (c + ".mp3")
            inf = run(raw, out, "--min-len", "55", "--target", "-20")
            inf["pulseStrength"], inf["centroidHz"] = pulse(raw)
            inf["file"] = "music/" + out.name
            infos.append(inf)
            print(cue, c, json.dumps(inf), flush=True)
        if not infos:
            continue
        # recommendation without ears: battle/mini prefer stronger pulse; boss prefers darker + pulse; then loop score
        if cue in ("music-boss",):
            infos.sort(key=lambda i: (-(i["pulseStrength"] - i["centroidHz"] / 2000), -i["loopScore"]))
        elif len(infos) > 1:
            infos.sort(key=lambda i: (-i["pulseStrength"], -i["loopScore"]))
        first = infos[0]
        res[cue] = {"category": "music", "files": [i["file"] for i in infos], "gain": GAIN[cue],
                    "duration": [i["duration"] for i in infos], "lufs": [i["bodyLufs"] for i in infos],
                    "truePeak": [i["truePeak"] for i in infos], "text": [None for _ in infos],
                    "loopStart": first["loopStart"], "loopEnd": first["loopEnd"],
                    "loops": [[i["loopStart"], i["loopEnd"]] for i in infos], "info": infos}
    for s in STINGERS:
        raw = AUDIO / "raw" / (s + "-t1.flac")
        if not raw.exists():
            continue
        out = PUB / (s + ".mp3")
        inf = run(raw, out, "--stinger", "--target", "-20")
        inf["file"] = "music/" + out.name
        print(s, json.dumps(inf), flush=True)
        res[s] = {"category": "stinger", "files": [inf["file"]], "gain": GAIN[s], "duration": [inf["duration"]],
                  "lufs": [inf["lufs"]], "truePeak": [inf["truePeak"]], "text": [None], "info": [inf]}
    (AUDIO / "qa").mkdir(exist_ok=True)
    (AUDIO / "qa" / "music.json").write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding="utf8")
    tot = sum(p.stat().st_size for p in PUB.glob("*.mp3"))
    print("music MB", round(tot / 1e6, 2))


if __name__ == "__main__":
    main()
