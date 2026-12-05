"""Measurement and processing helpers (numpy/scipy/soundfile + ffmpeg). No network."""
import json
import subprocess
import tempfile
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import lfilter, resample_poly

FFMPEG = "ffmpeg"


def load(path, mono=True):
    x, sr = sf.read(str(path), dtype="float64", always_2d=True)
    if mono:
        x = x.mean(axis=1)
    return x, sr


def _kweight(x, sr):
    # BS.1770 K-weighting (same RBJ-derived design pyloudnorm uses)
    def shelf(G, Q, fc):
        A = 10 ** (G / 40.0); w0 = 2 * np.pi * fc / sr; alpha = np.sin(w0) / (2 * Q)
        b = [A * ((A + 1) + (A - 1) * np.cos(w0) + 2 * np.sqrt(A) * alpha), -2 * A * ((A - 1) + (A + 1) * np.cos(w0)),
             A * ((A + 1) + (A - 1) * np.cos(w0) - 2 * np.sqrt(A) * alpha)]
        a = [(A + 1) - (A - 1) * np.cos(w0) + 2 * np.sqrt(A) * alpha, 2 * ((A - 1) - (A + 1) * np.cos(w0)),
             (A + 1) - (A - 1) * np.cos(w0) - 2 * np.sqrt(A) * alpha]
        return np.array(b) / a[0], np.array(a) / a[0]

    def hp(Q, fc):
        w0 = 2 * np.pi * fc / sr; alpha = np.sin(w0) / (2 * Q)
        b = [(1 + np.cos(w0)) / 2, -(1 + np.cos(w0)), (1 + np.cos(w0)) / 2]
        a = [1 + alpha, -2 * np.cos(w0), 1 - alpha]
        return np.array(b) / a[0], np.array(a) / a[0]

    b1, a1 = shelf(4.0, 1 / np.sqrt(2), 1500.0)
    b2, a2 = hp(0.5, 38.0)
    return lfilter(b2, a2, lfilter(b1, a1, x, axis=0), axis=0)


def lufs(x, sr):
    """Integrated loudness (BS.1770-4 gating). x: (n,) or (n,ch)."""
    if x.ndim == 1:
        x = x[:, None]
    y = _kweight(x, sr)
    blk = int(0.4 * sr); hop = int(0.1 * sr)
    if len(y) < blk:
        z = [np.mean(y ** 2, axis=0)]
    else:
        z = [np.mean(y[i:i + blk] ** 2, axis=0) for i in range(0, len(y) - blk + 1, hop)]
    z = np.array(z).sum(axis=1)
    l = -0.691 + 10 * np.log10(z + 1e-12)
    keep = l > -70
    if not keep.any():
        return -70.0
    rel = -0.691 + 10 * np.log10(z[keep].mean()) - 10
    keep2 = keep & (l > rel)
    return float(-0.691 + 10 * np.log10(z[keep2].mean() + 1e-12))


def true_peak_db(x):
    y = resample_poly(x, 4, 1, axis=0)
    return float(20 * np.log10(np.max(np.abs(y)) + 1e-12))


def sample_peak_db(x):
    return float(20 * np.log10(np.max(np.abs(x)) + 1e-12))


def env_db(x, sr, win=0.01):
    n = int(win * sr)
    m = len(x) // n
    if m == 0:
        return np.array([-120.0]), n
    r = np.sqrt(np.mean(x[:m * n].reshape(m, n) ** 2, axis=1))
    return 20 * np.log10(r + 1e-9), n


def regions(x, sr, rel_db=-32.0, min_gap=0.14, min_len=0.06):
    """Return list of (start, end) sample regions of sound separated by silences >= min_gap."""
    e, n = env_db(x, sr)
    thr = e.max() + rel_db
    on = e > thr
    segs = []
    i = 0
    while i < len(on):
        if on[i]:
            j = i
            while j < len(on) and on[j]:
                j += 1
            segs.append([i, j])
            i = j
        else:
            i += 1
    merged = []
    for s in segs:
        if merged and (s[0] - merged[-1][1]) * n / sr < min_gap:
            merged[-1][1] = s[1]
        else:
            merged.append(s)
    out = [(a * n, b * n) for a, b in merged if (b - a) * n / sr >= min_len]
    return out


def longest_silence(x, sr, rel_db=-45.0):
    e, n = env_db(x, sr)
    thr = e.max() + rel_db
    best = cur = 0
    for v in e:
        cur = cur + 1 if v < thr else 0
        best = max(best, cur)
    return best * n / sr


def cut(x, sr, a, b, pre=0.03, post=0.09):
    a = max(0, int(a - pre * sr)); b = min(len(x), int(b + post * sr))
    return x[a:b].copy()


def fade(x, sr, fin=0.005, fout=0.03):
    x = x.copy()
    ni = min(len(x) // 4, int(fin * sr)); no = min(len(x) // 3, int(fout * sr))
    if ni > 0:
        x[:ni] *= np.linspace(0, 1, ni) if x.ndim == 1 else np.linspace(0, 1, ni)[:, None]
    if no > 0:
        ramp = np.cos(np.linspace(0, np.pi / 2, no)) ** 2
        x[-no:] *= ramp if x.ndim == 1 else ramp[:, None]
    return x


def trim(x, sr, rel_db=-42.0, pre=0.03, post=0.12):
    e, n = env_db(x if x.ndim == 1 else x.mean(axis=1), sr)
    idx = np.where(e > e.max() + rel_db)[0]
    if len(idx) == 0:
        return x
    a = max(0, idx[0] * n - int(pre * sr)); b = min(len(x), (idx[-1] + 1) * n + int(post * sr))
    return x[a:b]


def normalize(x, sr, target, tp_ceiling=-1.5):
    """Gain to target LUFS; then a gentle look-ahead-free soft clip limiter only if true peak exceeds the ceiling."""
    l = lufs(x, sr)
    g = 10 ** ((target - l) / 20)
    y = x * g
    tp = true_peak_db(y)
    limited = False
    if tp > tp_ceiling:
        # soft-knee limiter: tanh above knee, keeps transients musical; iterate to meet ceiling
        ceil = 10 ** (tp_ceiling / 20)
        for _ in range(6):
            knee = ceil * 0.7
            a = np.abs(y)
            over = a > knee
            y = np.where(over, np.sign(y) * (knee + (ceil - knee) * np.tanh((a - knee) / (ceil - knee))), y)
            tp = true_peak_db(y)
            limited = True
            if tp <= tp_ceiling + 0.05:
                break
            y = y * 10 ** ((tp_ceiling - tp - 0.1) / 20)
            tp = true_peak_db(y)
            if tp <= tp_ceiling:
                break
    return y, limited


def f0_median(x, sr):
    import librosa
    y = librosa.resample(x.astype(np.float32), orig_sr=sr, target_sr=16000)
    f0, vflag, _ = librosa.pyin(y, fmin=60, fmax=700, sr=16000, frame_length=1024)
    f = f0[vflag & ~np.isnan(f0)]
    return (float(np.median(f)) if len(f) else None), float(len(f) / max(1, len(f0)))


def write_wav(path, x, sr):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(path), x, sr, subtype="PCM_24")


def to_mp3(wav, mp3, kbps, mono=True, sr=44100):
    Path(mp3).parent.mkdir(parents=True, exist_ok=True)
    cmd = [FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-i", str(wav), "-ac", "1" if mono else "2", "-ar", str(sr),
           "-c:a", "libmp3lame", "-b:a", f"{kbps}k", "-write_xing", "1", str(mp3)]
    subprocess.run(cmd, check=True)


def decode(path, sr=44100):
    with tempfile.TemporaryDirectory() as td:
        w = Path(td) / "d.wav"
        subprocess.run([FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-i", str(path), "-ar", str(sr), str(w)], check=True)
        x, s = sf.read(str(w), dtype="float64", always_2d=True)
    return x, s


def measure(path):
    x, sr = decode(path)
    m = x.mean(axis=1)
    return dict(duration=round(len(x) / sr, 3), lufs=round(lufs(x, sr), 1), truePeak=round(true_peak_db(x), 2),
                samplePeak=round(sample_peak_db(x), 2), longestSilence=round(longest_silence(m, sr), 2))
