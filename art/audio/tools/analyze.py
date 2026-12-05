"""Analyse raw H3 takes: duration, sound regions, f0 median, voiced ratio, Whisper transcript (local, CPU).
python analyze.py <jobs.json> [--out report.json] [--no-stt]
"""
import argparse
import json
from pathlib import Path

import numpy as np

import audiolib as al

AUDIO = Path(__file__).resolve().parents[1]
_model = None


def stt(path):
    global _model
    if _model is None:
        from faster_whisper import WhisperModel
        _model = WhisperModel("dropbox-dash/faster-whisper-large-v3-turbo", device="cpu", compute_type="int8", local_files_only=True, cpu_threads=8)
    segs, _ = _model.transcribe(str(path), language="ko", beam_size=1, vad_filter=False, condition_on_previous_text=False)
    return " ".join(s.text.strip() for s in segs).strip()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("jobs")
    ap.add_argument("--out")
    ap.add_argument("--no-stt", action="store_true")
    ap.add_argument("--only")
    a = ap.parse_args()
    jobs = json.loads(Path(a.jobs).read_text(encoding="utf8"))
    if a.only:
        jobs = [j for j in jobs if j["id"] in a.only.split(",")]
    rep = {}
    for j in jobs:
        p = AUDIO / "raw" / (j["id"] + ".flac")
        if not p.exists():
            continue
        x, sr = al.load(p)
        regs = al.regions(x, sr)
        r = dict(sr=sr, dur=round(len(x) / sr, 2), peak=round(al.sample_peak_db(x), 1),
                 regions=[(round(s / sr, 2), round(e / sr, 2)) for s, e in regs])
        try:
            f0, vr = al.f0_median(x, sr)
            r["f0"] = round(f0, 1) if f0 else None
            r["voiced"] = round(vr, 2)
        except Exception as e:  # noqa
            r["f0err"] = str(e)[:100]
        if not a.no_stt:
            r["stt"] = stt(p)
        rep[j["id"]] = r
        print(j["id"], json.dumps(r, ensure_ascii=False), flush=True)
    if a.out:
        Path(a.out).write_text(json.dumps(rep, ensure_ascii=False, indent=1), encoding="utf8")


if __name__ == "__main__":
    main()
