"""Slice, clean, normalise and encode voice takes; STT-check worded cues; write voice part of the manifest.

python process_voice.py [--jobs ../jobs/stage2.json] [--no-stt] [--cue hero-light]
Outputs: public/assets/audio/voice/<cue>-<n>.mp3, art/audio/work/voice/... candidates, art/audio/qa/voice-qa.json
"""
import argparse
import difflib
import json
import re
from pathlib import Path

import numpy as np
from scipy.signal import butter, sosfilt

import audiolib as al

AUDIO = Path(__file__).resolve().parents[1]
ROOT = AUDIO.parents[1]
PUB = ROOT / "public" / "assets" / "audio"
WORK = AUDIO / "work" / "voice"
QA = AUDIO / "qa"
TARGET = -18.0
KBPS = 64
OUT_SR = 32000

# how many variants each cue ships, and duration bounds (s)
COUNT = {
    "hero-light": 6, "hero-smash": 4, "hero-whirl": 2, "hero-fury": 3, "hero-roll": 2, "hero-hurt": 4, "hero-down": 2,
    "hero-death": 2, "hero-awaken": 2, "hero-blood": 1, "hero-victory": 2, "hero-pant": 2, "hero-line": 6,
    "raider-attack": 6, "raider-hurt": 6, "raider-death": 8, "raider-charge": 4, "raider-warcry": 3, "raider-taunt": 4,
}
BOUNDS = {
    "default": (0.12, 1.6), "hero-whirl": (1.0, 3.0), "hero-pant": (1.0, 4.6), "hero-death": (0.4, 3.0), "hero-line": (0.3, 2.2),
    "hero-awaken": (0.4, 2.5), "hero-victory": (0.4, 2.2), "hero-blood": (0.5, 2.6), "hero-fury": (0.4, 2.2),
    "raider-warcry": (1.5, 5.5), "attack": (0.12, 2.2), "stagger": (0.12, 1.6), "hurt": (0.12, 1.6), "raider-taunt": (0.4, 2.2), "raider-charge": (0.4, 2.2),
    "entrance": (0.4, 3.5), "death": (0.3, 3.0), "phase": (0.6, 3.5), "command": (0.2, 1.4), "fire": (0.2, 1.4),
    "whistle": (0.2, 2.0), "behemoth": (0.4, 5.5),
}
# per-speaker post processing (semitones). Breaker and the beast are pitched down for size.
PITCH = {"breaker": -2.0, "beast": -5.0}


# words of the reference lines; hearing them inside a non-verbal cue means the model drifted into the reference speech
REF_WORDS = ["열어라", "쓰러져", "지나가", "창잡이", "성문", "밀어붙", "둘러싸", "기다린", "걸음", "머리통", "꼬마", "냄새",
             "사냥감", "대열", "장전", "바람", "부서진", "소리내", "있다", "저기", "잡는", "얘들", "좋고", "준비", "방패"]


def bounds_for(cue):
    if cue in BOUNDS:
        return BOUNDS[cue]
    if "behemoth" in cue:
        return BOUNDS["behemoth"]
    tail = cue.split("-")[-1]
    return BOUNDS.get(tail, BOUNDS["default"])


def hangul(s):
    return re.sub(r"[^가-힣]", "", s or "")


def stt_score(text, heard):
    a, b = hangul(text), hangul(heard)
    if not a:
        return None
    return round(difflib.SequenceMatcher(None, a, b).ratio(), 2)


def clean(x, sr, speaker):
    sos = butter(4, 70 if speaker not in ("breaker", "beast", "raider-3", "armored") else 45, "highpass", fs=sr, output="sos")
    x = sosfilt(sos, x)
    if speaker in PITCH:
        import librosa
        x = librosa.effects.pitch_shift(x.astype(np.float32), sr=sr, n_steps=PITCH[speaker]).astype(np.float64)
    return x


def segments_of(x, sr, n, min_gap=0.16):
    regs = al.regions(x, sr, rel_db=-30.0, min_gap=min_gap, min_len=0.08)
    if n <= 1:
        return [(regs[0][0], regs[-1][1])] if regs else [], len(regs)
    if len(regs) > n:
        # keep the n most energetic regions, in time order
        en = [float(np.sum(x[a:b] ** 2)) for a, b in regs]
        keep = sorted(np.argsort(en)[-n:])
        regs = [regs[i] for i in keep]
    return regs, len(regs)


def synth_whistle():
    """Two-tone finger whistle (rise 1.9->2.7 kHz, short dip, high hold), breath noise, vibrato. Deterministic."""
    sr = OUT_SR
    rng = np.random.default_rng(7)
    def tone(f0, f1, dur, vib=9.0):
        t = np.arange(int(dur * sr)) / sr
        f = np.linspace(f0, f1, len(t)) * (1 + 0.006 * np.sin(2 * np.pi * vib * t))
        ph = 2 * np.pi * np.cumsum(f) / sr
        env = np.minimum(1, t / 0.025) * np.minimum(1, (dur - t) / 0.04)
        sig = np.sin(ph) + 0.12 * np.sin(2 * ph)
        noise = rng.standard_normal(len(t))
        from scipy.signal import butter as _b, sosfilt as _s
        noise = _s(_b(2, [f1 * 0.8, f1 * 1.3], "bandpass", fs=sr, output="sos"), noise) * 0.25
        return (sig + noise) * env
    y = np.concatenate([tone(1900, 2700, 0.22), np.zeros(int(0.05 * sr)), tone(2300, 2600, 0.42)])
    y, limited = al.normalize(y, sr, TARGET)
    wav = WORK / "mini-houndmaster-whistle" / "synth-whistle-1.wav"
    al.write_wav(wav, y, sr)
    return dict(id="synth-whistle-1", job="synth", cue="mini-houndmaster-whistle", speaker="synth",
                wav=str(wav.relative_to(AUDIO)).replace("\\", "/"), dur=round(len(y) / sr, 3), limited=limited,
                segmentsExpected=1, segmentsFound=1, text=None, flags=[])


def take_words(raw):
    """Whisper the whole take once (word timestamps)."""
    import analyze
    from faster_whisper import WhisperModel
    if analyze._model is None:
        analyze._model = WhisperModel("dropbox-dash/faster-whisper-large-v3-turbo", device="cpu", compute_type="int8",
                                      local_files_only=True, cpu_threads=8)
    segs, _ = analyze._model.transcribe(str(raw), language="ko", beam_size=1, word_timestamps=True, condition_on_previous_text=False)
    return [[round(w.start, 2), round(w.end, 2), w.word.strip()] for sg in segs for w in (sg.words or [])]


def plan(j, x, sr, words):
    """Map expected items of a take to sound regions. Returns [(cue, text, start, end, heard)], regions found, note."""
    cue = j["cue"]
    n = j.get("segments", 1)
    regs = al.regions(x, sr, rel_db=-30.0, min_gap=j.get("min_gap", 0.16), min_len=0.08)
    if not regs:
        return [], 0, "no sound"
    def heard_in(a, b):
        return " ".join(w[2] for w in words if a / sr - 0.15 <= (w[0] + w[1]) / 2 <= b / sr + 0.15)
    want = len(j["multi"]) if j.get("multi") else n
    if words and len(regs) < want:
        # no usable silences (continuous rumble/breath): split by gaps between transcribed words instead
        spans = []
        for w in words:
            if spans and w[0] - spans[-1][1] < 0.25:
                spans[-1][1] = w[1]
            else:
                spans.append([w[0], w[1]])
        if len(spans) > len(regs):
            regs = [(int(a * sr), min(len(x), int(b * sr))) for a, b in spans]
    if j.get("strongest"):
        r = max(regs, key=lambda r: float(np.sum(x[r[0]:r[1]] ** 2)))
        return [(cue, None, r[0], r[1], heard_in(*r))], len(regs), None
    if j.get("multi"):
        items = list(zip(j["multi"], j["texts"]))
    elif n > 1:
        tt = j.get("text")
        parts = [p for p in re.split(r"\s{2,}", tt) if p.strip()] if tt else [None] * n
        items = [(cue, p) for p in parts]
    else:
        return [(cue, j.get("text"), regs[0][0], regs[-1][1], heard_in(regs[0][0], regs[-1][1]))], len(regs), None
    if cue == "hero-pant":  # one long panting stretch: cut it into n parts at the quietest 50 ms near each n-th point
        a0, b0 = regs[0][0], regs[-1][1]
        e, hop = al.env_db(x[a0:b0], sr, 0.05)
        bounds = [a0]
        for q in range(1, n):
            lo, hi = int(len(e) * (q / n - 0.15)), int(len(e) * (q / n + 0.15))
            i = lo + int(np.argmin(e[lo:hi]))
            bounds.append(a0 + i * hop)
        bounds.append(b0)
        return [(cue, None, bounds[i], bounds[i + 1], heard_in(bounds[i], bounds[i + 1])) for i in range(n)], len(regs), None
    texts_all = [t for _, t in items if t]
    rtext = [heard_in(a, b) for a, b in regs]
    def is_filler(i):
        if len(re.findall(r"[A-Za-z]", rtext[i])) >= 3:
            return True
        if len(hangul(rtext[i])) < 5 or len(set(hangul(rtext[i]))) <= 3:  # short, or drawn-out onomatopoeia (그루루루루)
            return False
        return all(stt_score(t, rtext[i]) < 0.5 for t in texts_all) if texts_all else True
    if not texts_all:  # purely non-verbal packed take: drop filler, keep the n most energetic regions in time order
        keep = [i for i in range(len(regs)) if not is_filler(i)]
        if len(keep) > len(items):
            en = {i: float(np.sum(x[regs[i][0]:regs[i][1]] ** 2)) for i in keep}
            keep = sorted(sorted(keep, key=lambda i: -en[i])[:len(items)])
        out = [(icue, None, regs[i][0], regs[i][1], rtext[i]) for (icue, _), i in zip(items, keep)]
        note = None
        if len(keep) < len(items) or len(regs) != len(items):
            note = f"regions {len(regs)} for {len(items)} items; heard {rtext}; kept {keep}"
        return out, len(regs), note
    out, ptr_t, missing = [], 0.0, []
    def region_of(tsec):
        for r in regs:
            if r[0] / sr - 0.05 <= tsec <= r[1] / sr + 0.05:
                return r
        return None
    for icue, t in items:
        if t:
            best = None
            for i in range(len(words)):
                if words[i][0] < ptr_t - 0.05:
                    continue
                for k in range(i, min(i + 8, len(words))):
                    h = " ".join(w[2] for w in words[i:k + 1])
                    sc = stt_score(t, h)
                    if best is None or sc > best[0] + 0.02:
                        best = (sc, i, k, h)
            if best and best[0] >= 0.6:
                _, i, k, h = best
                a = words[i][0] - 0.08; b = words[k][1] + 0.15
                ra, rb = region_of((words[i][0] + words[i][1]) / 2), region_of((words[k][0] + words[k][1]) / 2)
                prev_end = words[i - 1][1] if i > 0 else 0.0
                next_start = words[k + 1][0] if k + 1 < len(words) else 1e9
                if ra and ra[0] / sr >= prev_end:
                    a = max(ra[0] / sr, words[i][0] - 0.3)
                if rb and rb[1] / sr <= next_start:
                    b = min(rb[1] / sr, words[k][1] + 0.4)
                out.append((icue, t, int(max(0, a) * sr), int(min(len(x) / sr, b) * sr), h)); ptr_t = b
            else:
                missing.append(icue + ":" + t)
        else:
            cand = [i for i in range(len(regs)) if regs[i][0] / sr >= ptr_t - 0.05 and not is_filler(i)]
            if cand:
                i = cand[0]
                out.append((icue, None, regs[i][0], regs[i][1], rtext[i])); ptr_t = regs[i][1] / sr
            else:
                missing.append(icue)
    if j.get("multi") and (missing or len(regs) != len(items)):
        # mixed take did not line up: keep only the lines matched by text, drop position-mapped grunts
        out = [o for o in out if o[1]]
    note = None
    if missing or len(regs) != len(items):
        note = f"regions {len(regs)} for {len(items)} items; heard {rtext}; missing {missing}"
    return out, len(regs), note


def concat_check(cues):
    """One Whisper pass per non-verbal cue: clips joined with 1.5 s gaps, words mapped back to clips by timestamp."""
    import analyze
    import soundfile as sf
    from faster_whisper import WhisperModel
    if analyze._model is None:
        analyze._model = WhisperModel("dropbox-dash/faster-whisper-large-v3-turbo", device="cpu", compute_type="int8",
                                      local_files_only=True, cpu_threads=8)
    for cue, lst in cues.items():
        nonverbal = [c for c in lst if not c.get("text") and c["speaker"] not in ("beast", "whistle", "crowd")]
        if not nonverbal:
            continue
        gap = np.zeros(int(1.5 * OUT_SR))
        parts, spans, t = [], [], 0.0
        for c in nonverbal:
            x, sr = al.load(AUDIO / c["wav"])
            parts += [x, gap]
            spans.append((t, t + len(x) / sr))
            t += (len(x) + len(gap)) / sr
        tmp = WORK / f"_concat-{cue}.wav"
        sf.write(str(tmp), np.concatenate(parts), OUT_SR)
        segs, _ = analyze._model.transcribe(str(tmp), language="ko", beam_size=1, word_timestamps=True,
                                            condition_on_previous_text=False)
        heard = {i: [] for i in range(len(nonverbal))}
        for sg in segs:
            for w in (sg.words or []):
                mid = (w.start + w.end) / 2
                for i, (a, b) in enumerate(spans):
                    if a - 0.3 <= mid <= b + 0.3:
                        heard[i].append(w.word.strip())
                        break
        for i, c in enumerate(nonverbal):
            c["stt"] = " ".join(heard[i])
            if len(hangul(c["stt"])) >= 9:
                c["flags"].append(f"possible spoken words in a non-verbal cue: '{c['stt']}'")
        tmp.unlink()
        print("stt", cue, [c["stt"] for c in nonverbal], flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--jobs", default=",".join(str(AUDIO / "jobs" / f) for f in ("stage2.json", "stage3.json", "stage4.json")))
    ap.add_argument("--no-stt", action="store_true")
    ap.add_argument("--cue")
    ap.add_argument("--exclude", default=str(AUDIO / "qa" / "exclude.json"), help="json list of candidate ids to drop")
    a = ap.parse_args()
    jobs = []
    for jp in a.jobs.split(","):
        jobs += json.loads(Path(jp).read_text(encoding="utf8"))
    # stage-2 single-utterance takes of these cues were filled with invented speech; stage 3 re-made them packed
    covered = set()
    for j in jobs:
        if j["id"].startswith(("s3-", "s4-")):
            covered.update(j.get("multi") or [j["cue"]])
    jobs = [j for j in jobs if j["id"].startswith(("s3-", "s4-")) or not (j.get("segments", 1) == 1 and j["cue"] in covered)]
    # beast: whole takes (the stage-2 "segments" numbers for the beast were variant counts, not regions);
    # hurt keeps only its strongest region. The stage-1 roar test is a third roar variant.
    s1 = json.loads((AUDIO / "jobs" / "stage1.json").read_text(encoding="utf8"))
    jobs += [dict(j, cue="boss-behemoth-roar", speaker="beast", text=None, segments=1) for j in s1 if j["id"] == "s1-behemoth-roar-test"]
    for j in jobs:
        if j.get("speaker") == "beast":
            j["segments"] = 1
            j["strongest"] = j["cue"] == "boss-behemoth-hurt"
    # the H3 whistle came out at ~580 Hz with several bursts (not a sharp whistle); a synthesized whistle ships instead
    jobs = [j for j in jobs if j["cue"] != "mini-houndmaster-whistle"]
    exclude = set(json.loads(Path(a.exclude).read_text(encoding="utf8"))) if Path(a.exclude).exists() else set()
    stt = None
    if not a.no_stt:
        import analyze
        stt = analyze.stt
    cache_p = QA / "take-stt.json"
    cache = json.loads(cache_p.read_text(encoding="utf8")) if cache_p.exists() else {}
    cues = {}
    for j in jobs:
        if a.cue and a.cue not in (j.get("multi") or [j["cue"]]):
            continue
        raw = AUDIO / "raw" / (j["id"] + ".flac")
        if not raw.exists():
            continue
        x, sr = al.load(raw)
        x = clean(x, sr, j["speaker"])
        words = []
        if stt and j["speaker"] not in ("beast", "crowd", "whistle"):
            if j["id"] not in cache:
                cache[j["id"]] = take_words(raw)
                cache_p.write_text(json.dumps(cache, ensure_ascii=False, indent=1), encoding="utf8")
            words = cache[j["id"]]
        picks, found, note = plan(j, x, sr, words)
        if note:
            print("NOTE", j["id"], note, flush=True)
        for k, (cue, text, s, e, heard) in enumerate(picks, 1):
            cid = f"{j['id']}-{k}"
            seg = al.cut(x, sr, s, e, pre=0.03, post=0.14 if "pant" not in cue else 0.25)
            seg = al.trim(seg, sr, rel_db=-45, pre=0.02, post=0.12)
            fo = 0.15 if cue in ("hero-whirl", "raider-warcry") or "death" in cue or "behemoth" in cue else 0.04
            seg = al.fade(seg, sr, 0.004, fo)
            y, limited = al.normalize(seg, sr, TARGET)
            if sr != OUT_SR:
                import librosa
                y = librosa.resample(y.astype(np.float32), orig_sr=sr, target_sr=OUT_SR).astype(np.float64)
            wav = WORK / cue / (cid + ".wav")
            al.write_wav(wav, y, OUT_SR)
            c = dict(id=cid, job=j["id"], cue=cue, speaker=j["speaker"], wav=str(wav.relative_to(AUDIO)).replace("\\", "/"),
                     dur=round(len(y) / OUT_SR, 3), limited=limited, regionsFound=found, text=text, stt=heard)
            lo, hi = bounds_for(cue)
            flags = []
            if not (lo <= c["dur"] <= hi):
                flags.append(f"duration {c['dur']}s outside {lo}-{hi}")
            if text and stt:
                c["sttScore"] = stt_score(text, heard)
                if c["sttScore"] < 0.75:
                    flags.append(f"STT mismatch ({c['sttScore']}): '{heard}'")
            elif stt and heard and cue != "hero-pant" and (len(hangul(heard)) >= 6 or len(set(hangul(heard))) >= 4
                                                                     or any(w in hangul(heard) for w in REF_WORDS)):
                flags.append(f"possible spoken words in a non-verbal cue: '{heard}'")
            if cid in exclude:
                flags.append("excluded by review")
            c["flags"] = flags
            cues.setdefault(cue, []).append(c)
            print(cid, c["dur"], text or "", "|", heard or "", flags, flush=True)
    if not a.cue or a.cue == "mini-houndmaster-whistle":
        cues["mini-houndmaster-whistle"] = [synth_whistle()]
    QA.mkdir(parents=True, exist_ok=True)
    prev = {}
    qp = QA / "voice-candidates.json"
    if a.cue and qp.exists():
        prev = json.loads(qp.read_text(encoding="utf8"))
    prev.update(cues)
    qp.write_text(json.dumps(prev, ensure_ascii=False, indent=1), encoding="utf8")


if __name__ == "__main__":
    main()
