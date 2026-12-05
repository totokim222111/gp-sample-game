"""Export A2 audition manifests and verify their MP3 paths and format."""
import argparse
from collections import Counter
from pathlib import PurePosixPath
from statistics import median
import subprocess

import audiolib as al
import h3
from a1_design import SFX as A1_SFX
from a1_process import AUDIO, QA, read, write
from a2_design import GROUPS, VOICES
from a2_process import CRY_LENGTHS, WORK

AUD = AUDIO / 'audition'
OUT_SR = 32000
STATUSES = ('pass', 'conditional', 'fail')


def encode(wav, target, kbps):
    src = AUDIO / wav
    if not target.exists() or target.stat().st_mtime < src.stat().st_mtime:
        temp = target.with_suffix('.part.mp3')
        al.to_mp3(src, temp, kbps, sr=OUT_SR)
        temp.replace(target)
    return al.decode(target, sr=OUT_SR)


def encode_sfx(clip, lo, hi):
    mp3 = WORK / 'sfx-mp3' / f"{clip['id']}.mp3"
    decoded, sr = encode(clip['wav'], mp3, 80)
    x = decoded[:, 0]
    duration = len(x) / sr
    lufs = al.lufs(x, sr)
    peak = al.sample_peak_db(x)
    true_peak = al.true_peak_db(x)
    onset = al.sample_peak_db(x[:round(0.010 * sr)])
    tail = al.sample_peak_db(x[-round(0.010 * sr):])
    flags = []
    if not lo <= duration <= hi:
        flags.append('encoded duration outside range')
    if decoded.shape[1] != 1 or true_peak >= 0:
        flags.append('encoded channels or clipping')
    if onset > -48:
        flags.append('encoded first 10 ms not quiet')
    if tail > -42:
        flags.append('encoded tail fade incomplete')
    if (duration < 0.4 and abs(peak + 3) > 1.5) or (duration >= 0.4 and abs(lufs + 16) > 3):
        flags.append('encoded level off target')
    return dict(id=clip['id'], path=mp3, duration=round(duration, 4), lufs=round(lufs, 2),
                truePeak=round(true_peak, 2), flags=flags, trimmed=clip['trimmed'])


def effects():
    source = read(QA / 'a2-sfx-takes.json', {})
    output = {}
    for name, (_, lo, hi) in A1_SFX.items():
        takes = [take for take in source.values() if take['name'] == name]
        clips = [clip for take in takes for clip in take['clips']]
        encodes = [encode_sfx(clip, lo, hi) for clip in clips if not clip['flags']]
        clean = sorted((clip for clip in encodes if not clip['flags']),
                       key=lambda c: (c['trimmed'], abs(c['duration'] - (lo + hi) / 2), c['id']))
        best = {}
        for clip in clean:
            best.setdefault(clip['id'].rsplit('-', 1)[0], clip)
        selected = list(best.values())
        selected.extend([clip for clip in clean if clip not in selected][:4 - len(selected)])
        candidates = []
        for clip in selected:
            mp3 = AUD / 'clips' / f"{clip['id']}.mp3"
            if not mp3.exists() or mp3.stat().st_mtime < clip['path'].stat().st_mtime:
                temp = mp3.with_suffix('.part.mp3')
                temp.write_bytes(clip['path'].read_bytes())
                temp.replace(mp3)
            candidates.append(dict(id=clip['id'], file=mp3.relative_to(AUD).as_posix(), duration=clip['duration'],
                                   lufs=clip['lufs'], truePeak=clip['truePeak'], flags=clip['flags'],
                                   trimmed=clip['trimmed']))
        failures = Counter(flag for clip in clips + encodes for flag in clip['flags'])
        output[name] = dict(takes=len(takes), regions=len(clips), passed=len(clean), legalDuration=[lo, hi],
                            failures=dict(failures), candidates=candidates)
    write(QA / 'a2-sfx.json', output)
    return output


def pitch_mid(items):
    pitches = [item['f0Hz'] for item in items if item['f0Hz'] is not None]
    return round(median(pitches), 1) if pitches else None


def voices():
    source = read(QA / 'a2-voice-takes.json', {})
    refs = read(QA / 'a2-refs.json', {})
    output, meta = {}, {}
    for letter, (description, summary) in VOICES.items():
        attempts = [row for row in refs.values() if row['candidate'] == letter]
        accepted = next((row for row in attempts if row['out']), None)
        measured = [row['f0Hz'] for row in attempts if row['f0Hz'] is not None]
        meta[letter] = dict(description=description, summary=summary,
                            refF0Hz=accepted['f0Hz'] if accepted else (max(measured) if measured else None))
        output[letter] = {}
        for group, (label, texts, _, _) in GROUPS.items():
            takes = [take for take in source.values() if take['candidate'] == letter and take['group'] == group]
            clips = [clip for take in takes for clip in take['clips']]
            items = []
            for item, text in enumerate(texts):
                cry = CRY_LENGTHS[group][item]
                ranked = sorted((clip for clip in clips if clip['item'] == item),
                                key=lambda c: (STATUSES.index(c['status']),
                                               -(c['voiced'] or 0) if cry else 0, len(c['flags']), c['id']))
                result = None
                for clip in ranked:
                    filename = None
                    flags = clip['flags'].copy()
                    status = clip['status']
                    if clip['wav']:
                        mp3 = AUD / 'clips' / f"{clip['id']}.mp3"
                        decoded, _ = encode(clip['wav'], mp3, 96)
                        if decoded.shape[1] == 1 and al.true_peak_db(decoded) < 0:
                            filename = mp3.relative_to(AUD).as_posix()
                        else:
                            flags.append('encoded channels or clipping')
                            status = 'fail'
                    row = {field: clip[field] for field in ('id', 'item', 'text', 'heard', 'f0Hz', 'voiced', 'duration')}
                    row.update(status=status, flags=flags, file=filename)
                    if result is None or filename:
                        result = row
                    if filename:
                        break
                if result is None:
                    flag = 'no clean matched segment' if accepted else 'no eligible reference'
                    result = dict(id=f'a2-chatjip-{letter.lower()}-{group}-missing-{item + 1}', item=item,
                                  text=text, heard='', status='fail', f0Hz=None, voiced=None, duration=None,
                                  flags=[flag], file=None)
                items.append(result)
            output[letter][group] = dict(label=label, takes=len(takes), items=items, f0Hz=pitch_mid(items))
    write(QA / 'a2-voice-meta.json', meta)
    write(QA / 'a2-voice.json', output)
    return output, meta


def verify(voice, sfx):
    categories = {
        'voice': [item for column in voice.values() for group in column.values() for item in group['items']],
        'sfx': [item for entry in sfx.values() for item in entry['candidates']],
    }
    paths = set()
    counts = {}
    for category, items in categories.items():
        counts[category] = 0
        for item in items:
            if not item['file']:
                assert category == 'voice' and item['status'] == 'fail', item
                continue
            rel = PurePosixPath(item['file'])
            assert rel.parts == ('clips', f"{item['id']}.mp3") and item['id'].startswith('a2-'), item
            path = AUD / rel
            assert path.is_file() and path not in paths, path
            probe = subprocess.check_output([
                'ffprobe', '-v', 'error', '-select_streams', 'a:0', '-show_entries',
                'stream=codec_name,channels,bit_rate', '-of', 'csv=p=0', str(path)
            ], text=True).strip().split(',')
            assert probe[:2] == ['mp3', '1'], (path, probe)
            assert (int(probe[2]) == 96000 if category == 'voice' else int(probe[2]) <= 96000), (path, probe)
            paths.add(path)
            counts[category] += 1
    assert tuple(voice) == tuple(VOICES) and tuple(sfx) == tuple(A1_SFX)
    for groups in voice.values():
        assert tuple(groups) == tuple(GROUPS)
        for group, row in groups.items():
            assert [item['text'] for item in row['items']] == list(GROUPS[group][1])
            for item in row['items']:
                if CRY_LENGTHS[group][item['item']] and item['file']:
                    assert item['voiced'] >= 0.5, item
                    assert item['f0Hz'] >= 280 or 'cry pitch below 280 Hz' in item['flags'], item
    for name, entry in sfx.items():
        assert len(entry['candidates']) <= 4
        lo, hi = A1_SFX[name][1:]
        assert entry['legalDuration'] == [lo, hi]
        assert all(lo <= c['duration'] <= hi and not c['flags'] for c in entry['candidates']), name
    return counts


def report(voice, meta, sfx, counts):
    refs = read(QA / 'a2-refs.json', {})
    receipt_rows = [read(p, {}) for p in h3.RECEIPTS.glob('a2-*.json')]
    timings = [r['execution_seconds'] for r in receipt_rows if 'execution_seconds' in r]
    lines = ['# A2 오디오 검수', '',
             '| 후보 | 참조 Hz | 평타 1 | 평타 2 | 강공 | 피격 | 대사 | 기합·비명 중앙 Hz |',
             '|---|---:|---:|---:|---:|---:|---:|---:|']
    for letter, groups in voice.items():
        counts_by_group = [Counter(item['status'] for item in row['items']) for row in groups.values()]
        statuses = ['/'.join(str(counts[s]) for s in STATUSES) for counts in counts_by_group]
        efforts = [item for group, row in groups.items() for item in row['items']
                   if CRY_LENGTHS[group][item['item']] and item['file']]
        accepted = any(row['candidate'] == letter and row['out'] for row in refs.values())
        ref = f"{meta[letter]['refF0Hz'] or '—'}" + ('' if accepted else ' 미채택')
        lines.append(f"| {letter} | {ref} | " + ' | '.join(statuses) + f" | {pitch_mid(efforts) or '—'} |")
    lines += ['', '묶음별 수치는 통과 / 조건부 / 실패 순서다.', '',
              '| 효과음 | 테이크 | 검사 구간 | 통과 | 선택지 | 60 ms 페이드 컷 |',
              '|---|---:|---:|---:|---:|---:|']
    for name, row in sfx.items():
        candidates = row['candidates']
        lines.append(f"| {name} | {row['takes']} | {row['regions']} | {row['passed']} | "
                     f"{len(candidates)} | {sum(c['trimmed'] for c in candidates)} |")
    summary = [f"MP3 경로 {sum(counts.values())}개 확인. 목소리 {counts['voice']}개, 효과음 {counts['sfx']}개.",
               f"ComfyUI 작업 {len(receipt_rows)}개, 성공 시간 기록 {len(timings)}개, 실행 합계 {sum(timings):.3f}초.",
               f"참조 채택 {sum(bool(row['out']) for row in refs.values())}/{len(VOICES)}개.",
               f"효과음 선택지 확보 {sum(bool(row['candidates']) for row in sfx.values())}/{len(sfx)}종."]
    lines += ['', *summary]
    ineligible = [letter for letter in VOICES
                  if not any(row['candidate'] == letter and row['out'] for row in refs.values())]
    if ineligible:
        lines.extend(['', f"참조 미채택 후보 {', '.join(ineligible)}의 참조 Hz는 시도 중 최고 측정값이다.",
                      '해당 후보는 2단계 미실행으로 각 대사 항목에 실패를 기록했다.',
                      '참조별 받아쓰기와 실패 사유는 [a2-refs.json](a2-refs.json)에 있다.'])
    (QA / 'a2-report.md').write_text('\n'.join(lines) + '\n', encoding='utf8')
    print(*summary, sep='\n', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--verify-only', action='store_true')
    args = parser.parse_args()
    if args.verify_only:
        print(verify(read(QA / 'a2-voice.json', {}), read(QA / 'a2-sfx.json', {})))
        return
    voice, meta = voices()
    sfx = effects()
    report(voice, meta, sfx, verify(voice, sfx))


if __name__ == '__main__':
    main()
