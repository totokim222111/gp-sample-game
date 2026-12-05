"""Make a seamless loop MP3 from a raw H3 music take and measure loop points on the decoded MP3.

python musicloop.py <raw.flac> <out.mp3> [--min-len 40] [--target -20] [--stinger]

Layout of the output file:  [pre-roll][loop body with baked crossfade][post-roll]
loopStart = end of pre-roll, loopEnd = end of body. The body's last XF seconds are crossfaded into the
material that precedes loopStart, so the jump loopEnd -> loopStart is continuous. Because both loop
points sit inside the file with padding on both sides, a constant decoder offset (MP3 encoder delay that a
browser might not trim) shifts both points equally and the loop stays seamless.
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

import audiolib as al

XF = 0.45
PRE = 1.0
POST = 1.0


def feats(mono, sr):
    import librosa
    y = mono.astype(np.float32)
    mel = librosa.power_to_db(librosa.feature.melspectrogram(y=y, sr=sr, n_mels=64, hop_length=512), ref=np.max)
    chroma = librosa.feature.chroma_stft(y=y, sr=sr, hop_length=512)
    rms = librosa.feature.rms(y=y, hop_length=512)[0]
    return mel, chroma, rms, 512


def window_sim(mel, chroma, fa, fb, w):
    def vec(f):
        m = mel[:, f - w // 4: f + w].flatten(); c = chroma[:, f - w // 4: f + w].flatten()
        return m, c
    ma, ca = vec(fa); mb, cb = vec(fb)
    if len(ma) != len(mb) or len(ma) == 0:
        return -1
    ma = ma - ma.mean(); mb = mb - mb.mean()
    sm = float(ma @ mb / (np.linalg.norm(ma) * np.linalg.norm(mb) + 1e-9))
    sc = float(ca @ cb / (np.linalg.norm(ca) * np.linalg.norm(cb) + 1e-9))
    return 0.6 * sm + 0.4 * sc


def find_loop(x, sr, min_len):
    import librosa
    mono = x.mean(axis=1)
    mel, chroma, rms, hop = feats(mono, sr)
    tempo, beats = librosa.beat.beat_track(y=mono.astype(np.float32), sr=sr, hop_length=hop, units="frames")
    bt = librosa.frames_to_time(beats, sr=sr, hop_length=hop)
    dur = len(mono) / sr
    if len(bt) < dur / 1.5:  # sparse beat tracking: extend a steady grid at the detected tempo from the first beat
        period = 60.0 / float(np.atleast_1d(tempo)[0])
        start = bt[0] if len(bt) else 0.0
        bt = np.concatenate([np.arange(start, -1e-9, -period)[::-1][:-1], np.arange(start, dur, period)])
    w = int(1.5 * sr / hop)
    best = None
    for i, a in enumerate(bt):
        if a < PRE + XF + 0.2 or a > dur * 0.4:
            continue
        for j in range(i + 1, len(bt)):
            b = bt[j]
            if b - a < min_len or b > dur - POST - 0.3:
                continue
            fa, fb = int(a * sr / hop), int(b * sr / hop)
            s = window_sim(mel, chroma, fa, fb, w)
            ra, rb = rms[fa:fa + w].mean(), rms[fb:fb + w].mean()
            s -= 0.5 * abs(np.log((ra + 1e-6) / (rb + 1e-6)))
            if (j - i) % 4 == 0:
                s += 0.05
            s += 0.002 * (b - a)  # mild preference for longer loops
            if best is None or s > best[0]:
                best = (s, a, b, j - i)
    return best, float(np.atleast_1d(tempo)[0])


def build(x, sr, a, b):
    ia, ib = int(round(a * sr)), int(round(b * sr))
    L = ib - ia
    n = int(XF * sr)
    body = x[ia:ib].copy()
    t = np.linspace(0, np.pi / 2, n)
    wout, win = np.cos(t) ** 2, np.sin(t) ** 2  # sum = 1 (correlated material)
    tail = x[ib - n:ib] * wout[:, None] + x[ia - n:ia] * win[:, None]
    body[-n:] = tail
    pre = x[ia - int(PRE * sr):ia]
    post = x[ia:ia + int(POST * sr)]
    return np.concatenate([pre, body, post]), len(pre) / sr, (len(pre) + L) / sr


def offset_of(src, dec, sr):
    n = min(len(src), len(dec), int(4 * sr))
    a = src[:n].mean(axis=1); b = dec[:n].mean(axis=1)
    c = np.correlate(b[:n], a[: n - 4000], mode="valid")
    return (int(np.argmax(c))) / sr


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("raw"); ap.add_argument("out")
    ap.add_argument("--min-len", type=float, default=40)
    ap.add_argument("--target", type=float, default=-20)
    ap.add_argument("--stinger", action="store_true")
    ap.add_argument("--kbps", type=int, default=128)
    a = ap.parse_args()
    x, sr = sf.read(a.raw, dtype="float64", always_2d=True)
    if x.shape[1] == 1:
        x = np.repeat(x, 2, axis=1)
    out = Path(a.out)
    wav = out.with_suffix(".wav")
    tmpdir = Path(__file__).resolve().parents[1] / "work" / "music"
    tmpdir.mkdir(parents=True, exist_ok=True)
    wav = tmpdir / (out.stem + ".wav")
    info = {"raw": str(a.raw), "sr": sr}
    if a.stinger:
        y = al.trim(x, sr, rel_db=-50, pre=0.01, post=0.3)
        y = al.fade(y, sr, 0.005, min(0.8, len(y) / sr * 0.25))
        y, lim = al.normalize(y, sr, a.target + 2)
        al.write_wav(wav, y, sr)
        al.to_mp3(wav, out, a.kbps, mono=False)
        info.update(al.measure(out), limited=lim)
    else:
        best, tempo = find_loop(x, sr, a.min_len)
        if best is None:
            print(json.dumps({"error": "no loop found"})); sys.exit(2)
        score, la, lb, nbeats = best
        y, ls, le = build(x, sr, la, lb)
        body = y[int(ls * sr):int(le * sr)]
        g = 10 ** ((a.target - al.lufs(body, sr)) / 20)
        y = y * g
        tp = al.true_peak_db(y)
        lim = False
        if tp > -1.5:
            y, lim = al.normalize(y, sr, al.lufs(y, sr), tp_ceiling=-1.5)
        al.write_wav(wav, y, sr)
        al.to_mp3(wav, out, a.kbps, mono=False)
        dec, dsr = al.decode(out)
        src = al.load(wav, mono=False)[0]
        import librosa
        src44 = np.stack([librosa.resample(src[:, c].astype(np.float32), orig_sr=sr, target_sr=dsr) for c in range(2)], axis=1)
        off = offset_of(src44, dec, dsr)
        info.update(al.measure(out), limited=lim, tempo=round(tempo, 1), loopScore=round(score, 3), loopBeats=nbeats,
                    rawLoop=[round(la, 3), round(lb, 3)], decoderOffset=round(off, 4),
                    loopStart=round(ls + off, 4), loopEnd=round(le + off, 4))
        # seam check on decoded audio: spectrum just before loopEnd vs just before loopStart (should match)
        m = dec.mean(axis=1)
        def spec(t):
            i = int(t * dsr); seg = m[i - 4096:i]
            return np.abs(np.fft.rfft(seg * np.hanning(len(seg))))
        s1, s2 = spec(info["loopEnd"]), spec(info["loopStart"])
        info["seamSpectralCos"] = round(float(s1 @ s2 / (np.linalg.norm(s1) * np.linalg.norm(s2) + 1e-9)), 3)
        info["bodyLufs"] = round(al.lufs(dec[int(info["loopStart"] * dsr):int(info["loopEnd"] * dsr)], dsr), 1)
    print(json.dumps(info))


if __name__ == "__main__":
    main()
