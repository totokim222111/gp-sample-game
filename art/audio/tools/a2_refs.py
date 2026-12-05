"""Measure and queue A2 voice references and their dependent voice takes."""
import numpy as np
import soundfile as sf

import audiolib as al
import h3
from a1_process import AUDIO, QA, RAW, clipped, headroom, measured_pitch, read, transcription, voice_matches, write
from a2_design import GROUPS, REF_LINE, VOICES, ref_job, voice_job

REF_REPORT = QA / 'a2-refs.json'


def measure(job):
    raw = RAW / f"{job['id']}.flac"
    x, sr = al.load(raw)
    heard = ' '.join(word for _, _, word in transcription(raw))
    regs = al.regions(x, sr, rel_db=-38, min_gap=0.20)
    flags = []
    if voice_matches(REF_LINE, heard) != 'pass':
        flags.append('script mismatch or additional words')
    if clipped(raw):
        flags.append('source clipping')
    if not regs or regs[0][0] == 0 or regs[-1][1] >= len(x) - round(0.01 * sr):
        flags.append('no clean source boundary')
    y = al.cut(x, sr, regs[0][0], regs[-1][1], pre=0.08, post=0.25) if regs else x
    if regs and len(y) < 5 * sr:
        y = al.cut(x, sr, regs[0][0], regs[-1][1], pre=0.20, post=0.5)
        if len(y) < 5 * sr:
            y = np.pad(y, (0, 5 * sr - len(y)))
    if not 5 <= len(y) / sr <= 7:
        flags.append('reference duration outside 5–7 s')
    f0, voiced = measured_pitch(y, sr)
    if f0 is None or f0 < 270:
        flags.append('reference under 270 Hz')
    out = None
    if not flags:
        path = AUDIO / 'work/a2/refs' / f"{job['id']}.wav"
        path.parent.mkdir(parents=True, exist_ok=True)
        sf.write(path, headroom(al.fade(y, sr, 0.01, 0.04)), sr, subtype='PCM_16')
        out = path.relative_to(AUDIO).as_posix()
    return dict(candidate=job['candidate'], take=job['take'], duration=round(len(y) / sr, 3),
                heard=heard, f0Hz=f0, voiced=voiced, flags=flags, out=out)


def existing_results(batch, results):
    for job in batch:
        jid = job['id']
        if jid in results:
            continue
        receipt = read(h3.RECEIPTS / f'{jid}.json', {})
        if (RAW / f'{jid}.flac').is_file():
            row = measure(job)
        elif receipt.get('submit_error') or receipt.get('error'):
            row = dict(candidate=job['candidate'], take=job['take'], duration=None,
                       heard='', f0Hz=None, voiced=None, flags=['ComfyUI job failed'], out=None)
        else:
            continue
        results[jid] = row
        write(REF_REPORT, results)
        print(jid, row, flush=True)


def queue_voices(results):
    for letter in VOICES:
        ref = next((row['out'] for row in results.values() if row['candidate'] == letter and row['out']), None)
        if ref is None:
            continue
        path = AUDIO / 'jobs' / f'a2-voice-{letter.lower()}.json'
        batch = [voice_job(letter, group, take, ref) for group in GROUPS for take in (1, 2)]
        if not path.exists():
            write(path, batch)
        h3.submit(read(path, []))


def main():
    results = read(REF_REPORT, {})
    for take in range(1, 5):
        selected = {row['candidate'] for row in results.values() if row['out']}
        path = AUDIO / 'jobs' / f'a2-refs-t{take}.json'
        if not path.exists():
            batch = [ref_job(letter, take) for letter in VOICES if letter not in selected]
            if not batch:
                break
            write(path, batch)
        batch = read(path, [])
        h3.submit(batch)
        h3.wait(batch)
        existing_results(batch, results)
        if any(job['id'] not in results for job in batch):
            raise RuntimeError(f'Unresolved A2 reference jobs in {path.name}')
        queue_voices(results)


if __name__ == '__main__':
    main()
