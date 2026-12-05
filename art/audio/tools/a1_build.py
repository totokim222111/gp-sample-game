"""Select A1 clips, encode the foley pack and update only the sfx manifest entries."""
import argparse
import json
import shutil
from collections import Counter
from statistics import median

import audiolib as al
from a1_design import AUDIO, GROUPS, SFX, VOICES
from a1_process import QA, WORK, read, write

PUB = AUDIO.parents[1] / 'public/assets/audio'
AUD = AUDIO / 'audition'
KBPS = 80
SR = 32000


def encode_sfx(candidate, name):
    path = WORK / 'sfx-mp3' / f"{candidate['id']}.mp3"
    wav = AUDIO / candidate['wav']
    if not path.exists() or path.stat().st_mtime < wav.stat().st_mtime:
        al.to_mp3(wav, path, KBPS, sr=SR)
    channels, sr = al.decode(path, sr=SR)
    x = channels[:, 0]
    duration = len(x) / sr
    _, lo, hi = SFX[name]
    loudness = al.lufs(x, sr)
    peak = al.sample_peak_db(x)
    true_peak = al.true_peak_db(x)
    onset = al.sample_peak_db(x[:round(0.010 * sr)])
    tail = al.sample_peak_db(x[-round(0.010 * sr):])
    failures = []
    if not lo <= duration <= hi:
        failures.append('encoded duration outside range')
    if channels.shape[1] != 1 or true_peak >= 0:
        failures.append('encoded channels or clipping')
    if onset > -48:
        failures.append('encoded first 10 ms not quiet')
    if tail > -42:
        failures.append('encoded tail fade incomplete')
    if (duration < 0.4 and abs(peak + 3) > 1.5) or (duration >= 0.4 and abs(loudness + 16) > 3):
        failures.append('encoded level off target')
    return dict(id=candidate['id'], file=path.relative_to(AUDIO).as_posix(), duration=round(duration, 4),
                lufs=round(loudness, 2), samplePeak=round(peak, 2), truePeak=round(true_peak, 2),
                onsetPeak=round(onset, 2), tailPeak=round(tail, 2), flags=failures)


def apply_effects(manifest, entries):
    manifest['cues'] = {key: val for key, val in manifest['cues'].items() if not key.startswith('sfx-')}
    manifest['cues'].update(entries)


def effects(publish):
    takes = read(QA / 'a1-sfx-takes.json', {})
    result, entries = {}, {}
    for name, (_, lo, hi) in SFX.items():
        group = [take for take in takes.values() if take['name'] == name]
        source_clips = [clip for take in group for clip in take['clips']]
        encoded = [encode_sfx(clip, name) for clip in source_clips if not clip['flags']]
        clean = sorted((c for c in encoded if not c['flags']),
                       key=lambda c: (abs(c['duration'] - (lo + hi) / 2), c['id']))
        selected = []
        seen_takes = set()
        for clip in clean:
            take = clip['id'].rsplit('-', 1)[0]
            if take not in seen_takes and len(selected) < 3:
                selected.append(clip)
                seen_takes.add(take)
        selected.extend([c for c in clean if c not in selected][:3 - len(selected)])
        failures = Counter(flag for clip in source_clips + encoded for flag in clip['flags'])
        result[name] = dict(takes=len(group), regions=len(source_clips), passed=len(clean), selected=[],
                            failures=dict(failures), legalDuration=[lo, hi], encodes=encoded)
        for pos, clip in enumerate(selected, 1):
            dest = f'sfx/{name}-{pos}.mp3'
            item = {**clip, 'file': dest, 'bytes': (AUDIO / clip['file']).stat().st_size}
            result[name]['selected'].append(item)
            if publish:
                output = PUB / dest
                output.parent.mkdir(parents=True, exist_ok=True)
                temp = output.with_suffix('.mp3.part')
                shutil.copyfile(AUDIO / clip['file'], temp)
                temp.replace(output)
        if selected:
            clips = result[name]['selected']
            entries['sfx-' + name] = dict(category='effects', gain=1.0, files=[c['file'] for c in clips],
                                          duration=[c['duration'] for c in clips], lufs=[c['lufs'] for c in clips],
                                          truePeak=[c['truePeak'] for c in clips])
    write(QA / 'a1-sfx.json', result)
    if publish:
        manifest_path = PUB / 'manifest.json'
        manifest = read(manifest_path, {})
        apply_effects(manifest, entries)
        write(manifest_path, manifest)
        used = {clip['file'] for effect in result.values() for clip in effect['selected']}
        for name in SFX:
            for path in (PUB / 'sfx').glob(f'{name}-[123].mp3'):
                if path.relative_to(PUB).as_posix() not in used:
                    path.unlink()
    return result


def voices():
    takes = read(QA / 'a1-voice-takes.json', {})
    output = {}
    for letter in VOICES:
        output[letter] = {}
        for group, (label, texts, _, _) in GROUPS.items():
            group_takes = [take for take in takes.values() if take['candidate'] == letter and take['group'] == group]
            clips = [c for take in group_takes for c in take['clips'] if c['wav']]
            items = []
            for index, text in enumerate(texts):
                ranked = sorted((c for c in clips if c['item'] == index),
                                key=lambda c: ('pass', 'conditional', 'fail').index(c['status']))
                if not ranked:
                    items.append(dict(text=text, status='fail', flags=['no clean matched segment']))
                    continue
                choice = ranked[0].copy()
                wav = AUDIO / choice['wav']
                mp3 = AUD / 'clips' / f"{choice['id']}.mp3"
                if not mp3.exists() or mp3.stat().st_mtime < wav.stat().st_mtime:
                    al.to_mp3(wav, mp3, 64, sr=SR)
                decoded, sr = al.decode(mp3, sr=SR)
                choice['truePeak'] = round(al.true_peak_db(decoded), 2)
                if choice['truePeak'] >= 0 or (group == 'light' and len(decoded) / sr >= 0.5):
                    choice['flags'].append('encoded clipping or light attack duration')
                    choice['status'] = 'fail'
                else:
                    choice['file'] = mp3.relative_to(AUD).as_posix()
                items.append(choice)
            pitches = [c['f0Hz'] for c in items if c.get('f0Hz') is not None]
            output[letter][group] = dict(label=label, takes=len(group_takes), items=items,
                                         f0Hz=round(median(pitches), 1) if pitches else None)
    write(QA / 'a1-voice.json', output)
    return output


def report(sfx, voice):
    sfx_header = ['| 효과음 | 테이크 | 검사 구간 | 통과 | 적용 | 길이 s / 레벨 LUFS 또는 dBFS | 탈락 사유별 수 |',
                  '|---|---:|---:|---:|---:|---|---|']
    lines = ['# A1 오디오 검수', '', *sfx_header]
    for name, row in sfx.items():
        levels = ', '.join(f"{c['duration']:.3f} / {c['samplePeak']:.1f} dBFS" if c['duration'] < 0.4
                           else f"{c['duration']:.3f} / {c['lufs']:.1f} LUFS" for c in row['selected'])
        reasons = ', '.join(f'{key} {val}' for key, val in row['failures'].items())
        status = str(len(row['selected'])) if row['selected'] else '0 · 합성음'
        lines.append(f"| {name} | {row['takes']} | {row['regions']} | {row['passed']} | {status} | {levels or '—'} | {reasons or '—'} |")
    clips = [clip for row in sfx.values() for clip in row['selected']]
    lines += ['', f"게임 적용 {sum(bool(row['selected']) for row in sfx.values())}/{len(sfx)}종, {len(clips)}개, {sum(c['bytes'] for c in clips):,} B.", '',
              '| 후보 | 묶음 | 통과 | 조건부 | 실패 | 중앙 F0 Hz | 받아쓰기 및 실패 사유 |',
              '|---|---|---:|---:|---:|---:|---|']
    for letter, groups in voice.items():
        for row in groups.values():
            totals = Counter(c['status'] for c in row['items'])
            notes = ' · '.join(f"{c['text']} → {c.get('heard') or '∅'}" + (f" ({', '.join(c['flags'])})" if c['flags'] else '') for c in row['items'])
            lines.append(f"| {letter} | {row['label']} | {totals['pass']} | {totals['conditional']} | {totals['fail']} | {row['f0Hz'] or '—'} | {notes} |")
    receipts = [read(path, {}) for path in (AUDIO / 'jobs/receipts').glob('a1-*.json')]
    durations = [r['execution_seconds'] for r in receipts if 'execution_seconds' in r]
    lines += ['', f'ComfyUI 영수증 {len(receipts)}개, 실행 완료 시간 기록 {len(durations)}개, 실행 합계 {sum(durations):.3f}초. 큐 대기 시간은 제외했고 서버 실행 시간에는 모델 로드와 저장이 포함된다.']
    (QA / 'a1-report.md').write_text('\n'.join(lines) + '\n', encoding='utf8')
    print(lines[1 + len(sfx_header) + len(sfx) + 2], lines[-1], flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--publish', action='store_true', help='update only the effect cues and MP3s')
    args = parser.parse_args()
    report(effects(args.publish), voices())


if __name__ == '__main__':
    main()
