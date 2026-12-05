"""Apply the user's picks (qa/picks-*.json) to the game: trim effect variants, swap hero voice clips.

python tools/apply_picks.py qa/picks-2026-12-05.json
- sfx: keeps only the picked variants of each `sfx-<name>` cue (files renumbered 1..n), "synth" removes the cue so
  the game falls back to the oscillator blip, "redo" leaves the cue as it is (still waiting for a new take).
- voice: rebuilds the listed `hero-*` cues from the picked takes (work/a1/voice/<id>.wav), normalised like
  process_voice.py (-18 LUFS, true peak <= -1.5 dBTP), 64 kbps mono 32 kHz.
"""
import json
import sys
from pathlib import Path

import audiolib as al
import process_voice as pv

AUDIO = Path(__file__).resolve().parents[1]
PUB = AUDIO.parents[1] / 'public/assets/audio'
WORK = AUDIO / 'work/picks'


def main(path):
    picks = json.loads(Path(path).read_text(encoding='utf8'))
    manifest_path = PUB / 'manifest.json'
    manifest = json.loads(manifest_path.read_text(encoding='utf8'))
    cues = manifest['cues']
    report = []
    # Every effect take from every round, by id, with a stable source file (public copies get renumbered).
    sfx_takes = {}
    for round_ in ('a1', 'a2', 'a3'):
        path = AUDIO / f'qa/{round_}-sfx.json'
        if not path.exists():
            continue
        for name, entry in json.loads(path.read_text(encoding='utf8')).items():
            for take in entry.get('selected', []) + entry.get('candidates', []):
                src = (AUDIO / 'work/a1/sfx-mp3' / f"{take['id']}.mp3") if round_ == 'a1' else (AUDIO / 'audition' / take['file'])
                sfx_takes[take['id']] = {**take, 'src': src}

    for name, choice in picks['sfx'].items():
        key = 'sfx-' + name
        if choice == 'redo':
            report.append(f'{key}: 그대로(다시 뽑는 중)')
            continue
        old = cues.get(key)
        old_files = list(old['files']) if old else []
        if choice == 'synth':
            cues.pop(key, None)
            for f in old_files:
                (PUB / f).unlink(missing_ok=True)
            report.append(f'{key}: 제거 → 합성음')
            continue
        chosen = [sfx_takes[i] for i in choice]
        blobs = [s['src'].read_bytes() for s in chosen]
        for f in old_files:
            (PUB / f).unlink(missing_ok=True)
        files = []
        for n, (s, blob) in enumerate(zip(chosen, blobs), 1):
            rel = f'sfx/{name}-{n}.mp3'
            (PUB / rel).write_bytes(blob)
            files.append(rel)
        cues[key] = {**(old or {'category': 'effects', 'gain': 1.0}), 'files': files,
                     'duration': [s['duration'] for s in chosen], 'lufs': [s['lufs'] for s in chosen],
                     'truePeak': [s['truePeak'] for s in chosen]}
        report.append(f'{key}: {len(old_files)} → {len(files)}')

    items = {}
    for round_ in ('a1', 'a2', 'a3'):
        path = AUDIO / f'qa/{round_}-voice.json'
        if not path.exists():
            continue
        for groups in json.loads(path.read_text(encoding='utf8')).values():
            for g in groups.values():
                for it in g['items']:
                    if it.get('id') and it.get('file'):
                        items[it['id']] = {**it, 'wav': it.get('wav') or f"work/{round_}/voice/{it['id']}.wav"}
    WORK.mkdir(parents=True, exist_ok=True)
    for cue, ids in picks['voice'].items():
        old = cues.get(cue, {'category': 'hero', 'gain': 0.9, 'files': []})
        for f in old['files']:
            (PUB / f).unlink(missing_ok=True)
        files, durations, louds, peaks, texts = [], [], [], [], []
        for n, clip_id in enumerate(ids, 1):
            x, sr = al.load(AUDIO / items[clip_id]['wav'])
            y, _ = al.normalize(x, sr, pv.TARGET)
            y = al.fade(y, sr)
            wav = WORK / f'{cue}-{n}.wav'
            al.write_wav(wav, y, sr)
            rel = f'voice/{cue}-{n}.mp3'
            al.to_mp3(wav, PUB / rel, pv.KBPS, mono=True, sr=pv.OUT_SR)
            m = al.measure(PUB / rel)
            files.append(rel)
            durations.append(m['duration'])
            louds.append(m['lufs'])
            peaks.append(m['truePeak'])
            texts.append(items[clip_id]['text'])
        cues[cue] = {**old, 'files': files, 'duration': durations, 'lufs': louds, 'truePeak': peaks, 'text': texts,
                     'source': ids}
        report.append(f'{cue}: {len(files)}개 ← {", ".join(ids)}')

    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print('\n'.join(report))


if __name__ == '__main__':
    main(sys.argv[1])
