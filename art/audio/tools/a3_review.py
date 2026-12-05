"""Measure the A3 takes and publish one audition choice per scripted cue."""
import argparse
import subprocess
import time
from collections import Counter
from functools import lru_cache

import audiolib as al
import h3
import process_voice as pv
from a1_process import (AUDIO, QA, RAW, bounds, headroom, measured_pitch, neighbors,
                        read, region_words, transcription, voice_matches, write)
from a2_build import AUD, STATUSES, encode, pitch_mid
from a2_process import (CRY_LENGTHS as A2_CRY_LENGTHS, MIN_VOICED, TARGET_PITCH,
                        source_clipped, speech_status, unexpected_speech)
from a3_design import BATCH, GROUPS, VOICES

WORK = AUDIO / 'work/a3'
CRY_LENGTHS = {**A2_CRY_LENGTHS, 'skill': ((0.09, 0.5), (0.09, 0.5), None, None, None)}
PANT = GROUPS['skill'][1][-1]
SKILL_LINES = GROUPS['skill'][1][2:4]
CRY_SPELLINGS = {
    '타앗': {'탓', '타앗', '타'}, '세잇': {'세잇', '셋', '세이'},
    '하압': {'하압', '합'}, '야아앗': {'야앗', '야아앗', '야악'},
    '윽': {'유'}, '큿': {'큐'}, '아악': {'아'}, '꺄아악': {'캬'},
    '흡': {'흡', '읍', '흐읍'},
}
TAKES = QA / 'a3-voice-takes.json'
MANIFEST = QA / 'a3-voice.json'


def pant_words(heard):
    letters = ''.join(ch for ch in heard if ch.isalpha() or ch.isdigit())
    return all(ch in '하아허어흐으후휴헉핫' for ch in letters)


def transcribed_cry(text, heard):
    return bool(heard) and (voice_matches(text, heard) != 'fail'
                           or pv.hangul(heard) in CRY_SPELLINGS.get(pv.hangul(text), ()))


def find_regions(x, sr, group, words, level=-37):
    gap = 0.20 if group == 'hurt' else 0.33
    regs = al.regions(x, sr, rel_db=level, min_gap=gap, min_len=0.06)
    transcripts = region_words(words, regs, sr)
    if group == 'hurt':
        for i in range(1, len(regs)):
            start = regs[i - 1][0]
            a, b = regs[i]
            previous = pv.hangul(transcripts[i - 1])
            if (pv.hangul(transcripts[i]) == '여기까지' and previous in {'', '으', '으윽', '으크', '으흐', '으그'}
                    and (a - regs[i - 1][1]) / sr < 0.9):
                regs[i - 1:i + 1] = [(start, b)]
                break
    elif group == 'skill':
        dialogue_end = max((i for i, heard in enumerate(transcripts)
                            if any(pv.hangul(line) in pv.hangul(heard) for line in SKILL_LINES)), default=-1)
        first = dialogue_end + 1 if dialogue_end >= 0 else max(2, len(regs) - 2)
        for i in range(first, len(regs) - 1):
            a, b = regs[i]
            c, d = regs[i + 1]
            if (c - b < 1.10 * sr and d - a <= 3.2 * sr and b - a < 1.25 * sr
                    and pant_words(transcripts[i]) and pant_words(transcripts[i + 1])):
                regs[i:i + 2] = [(a, d)]
                break
    return regs


def inspect(job, raw, words):
    group, texts = job['group'], job['texts']
    channels, sr = al.load(raw, mono=False)
    x = pv.clean(channels.mean(axis=1), sr, 'chatjip')
    spans = find_regions(x, sr, group, words)
    regions = []
    for i, ((a, b), heard) in enumerate(zip(spans, region_words(words, spans, sr))):
        before, after = neighbors(spans, i, len(x))
        a0, b0, starts_quiet, ends_quiet = bounds(x, sr, a, b, before, after)
        if not (starts_quiet and ends_quiet):
            wider_start, wider_end, quiet_start, quiet_end = bounds(
                x, sr, a, b, before, after, pre=0.12, post=0.15)
            if not starts_quiet and quiet_start:
                a0, starts_quiet = wider_start, True
            if not ends_quiet and quiet_end:
                b0, ends_quiet = wider_end, True
        pitch, ratio = measured_pitch(x[a:b], sr)
        flags = []
        if source_clipped(channels[a0:b0], job):
            flags.append('source clipping')
        if not starts_quiet:
            flags.append('source starts mid-sound')
        if not ends_quiet:
            flags.append('source ends mid-sound')
        regions.append(dict(span=(a0, b0), active=(a, b), heard=heard, f0Hz=pitch, voiced=ratio,
                            duration=round((b0 - a0) / sr, 4), flags=flags))

    @lru_cache(None)
    def classify(item, region):
        text, obj = texts[item], regions[region]
        a, b = obj['active']
        heard = obj['heard']
        flags = obj['flags'].copy()
        cry = CRY_LENGTHS[group][item]
        if cry:
            known_line = any(pv.hangul(line) in pv.hangul(heard) for line in SKILL_LINES)
            extra = known_line or unexpected_speech(text, heard)
            match = transcribed_cry(text, heard)
            other_cry = not match and any(transcribed_cry(cue, heard) for index, cue in enumerate(texts)
                                          if index != item and CRY_LENGTHS[group][index])
            if extra:
                flags.append('unscripted speech detected')
            elif other_cry:
                flags.append('transcript matches another cue')
            if not cry[0] <= (b - a) / sr <= cry[1]:
                flags.append('cry duration outside range')
            if obj['voiced'] < MIN_VOICED or obj['f0Hz'] is None:
                flags.append('voiced ratio below 0.5')
            if flags:
                return 'fail', flags, 0 if extra or other_cry else (34 if match else 2)
            score = 26 + (16 if match else 0)
            if obj['f0Hz'] < TARGET_PITCH:
                return 'conditional', ['cry pitch below 280 Hz'], score
            return 'pass', [], score + 3

        if text == PANT:
            if not pant_words(heard):
                return 'fail', flags + ['unscripted speech detected'], 0
            pulses = al.regions(x[a:b], sr, rel_db=-21, min_gap=0.10, min_len=0.075)
            if len(pulses) < 2:
                return 'fail', flags + ['two separate exhalations not detected'], 0
            if flags:
                return 'fail', flags, 2
            syllables = pv.hangul(heard)
            # Some short spoken lines have two peaks too. Prefer the final
            # bounded sound when its rhythm fits the last scripted cue.
            order_bonus = 10 if region == len(regions) - 1 else 0
            if syllables == '하아하아' or (len(pulses) == 2 and len(syllables) <= 6):
                return 'pass', [], 32 + order_bonus
            return 'conditional', ['breathing rhythm uncertain'], 28 + order_bonus

        a0, b0 = obj['span']
        status = speech_status(text, heard, x[a0:b0], sr)
        if status == 'fail':
            return 'fail', flags + ['script mismatch or additional words'], 0
        if flags:
            return 'fail', flags, 40
        if status == 'conditional':
            return status, ['defeat grunt transcription uncertain'], 95
        return status, [], 98

    @lru_cache(None)
    def align(item, region):
        if item == len(texts) or region == len(regions):
            return 0, ()
        options = [align(item + 1, region), align(item, region + 1)]
        _, _, score = classify(item, region)
        if score:
            duration = regions[region]['duration']
            closeness = abs(duration - GROUPS[group][3][item])
            order = abs(item / max(len(texts) - 1, 1) - region / max(len(regions) - 1, 1))
            tail, pairs = align(item + 1, region + 1)
            options.append((tail + score - min(closeness, 0.8) - order, ((item, region),) + pairs))
        return max(options, key=lambda option: option[0])

    def make_clip(item, obj, status, flags):
        a0, b0 = obj['span']
        clip_id = f"{job['id']}-{item + 1}"
        wav = None
        if status != 'fail':
            path = WORK / 'voice' / f'{clip_id}.wav'
            al.write_wav(path, headroom(al.fade(x[a0:b0], sr, 0.004, 0.04)), sr)
            wav = path.relative_to(AUDIO).as_posix()
        return dict(id=clip_id, item=item, text=texts[item], heard=obj['heard'], status=status,
                    f0Hz=obj['f0Hz'], voiced=obj['voiced'], duration=obj['duration'], flags=flags, wav=wav,
                    sourceSpan=[round(a0 / sr, 3), round(b0 / sr, 3)])

    aligned = dict(align(0, 0)[1])
    if len(regions) == len(texts) and all(item == region for item, region in aligned.items()):
        aligned = dict(enumerate(range(len(texts))))
    clips = {}
    for item, region in aligned.items():
        status, flags, _ = classify(item, region)
        clips[item] = make_clip(item, regions[region], status, flags)
    if group == 'skill':
        # The quiet-to-loud range in a skill take can merge a whole spoken cue
        # into a neighboring sound at the primary envelope threshold.
        alternate = find_regions(x, sr, group, words, level=-29)
        transcripts = region_words(words, alternate, sr)
        for item in (2, 3):
            if clips.get(item, {}).get('status') == 'pass':
                continue
            for index, ((a, b), heard) in enumerate(zip(alternate, transcripts)):
                if voice_matches(texts[item], heard) != 'pass':
                    continue
                a0, b0, start_ok, end_ok = bounds(x, sr, a, b, *neighbors(alternate, index, len(x)))
                if not start_ok or not end_ok or source_clipped(channels[a0:b0], job):
                    continue
                if any((other < item and clip['sourceSpan'][1] > a0 / sr)
                       or (other > item and clip['sourceSpan'][0] < b0 / sr)
                       for other, clip in clips.items() if clip['status'] != 'fail'):
                    continue
                pitch, ratio = measured_pitch(x[a:b], sr)
                obj = dict(span=(a0, b0), heard=heard, f0Hz=pitch, voiced=ratio, duration=round((b0 - a0) / sr, 4))
                clips[item] = make_clip(item, obj, 'pass', [])
                break
    for region in regions:
        region['active'] = [round(i / sr, 3) for i in region['active']]
        region['span'] = [round(i / sr, 3) for i in region['span']]
    return dict(candidate=job['candidate'], group=group, take=job['take'], words=words, regions=regions,
                clips=[clips[item] for item in sorted(clips)])


def collect(batch, watch, refresh):
    previous = read(TAKES, {})
    results = {} if refresh else previous.copy()
    while True:
        pending = []
        for job in batch:
            jid = job['id']
            if jid in results:
                continue
            path = RAW / f'{jid}.flac'
            if path.is_file():
                words = previous[jid]['words'] if jid in previous else transcription(path)
                take = inspect(job, path, words)
                results[jid] = take
                write(TAKES, results)
                print(jid, Counter(c['status'] for c in take['clips']), flush=True)
            else:
                receipt = read(h3.RECEIPTS / f'{jid}.json', {})
                if not (receipt.get('submit_error') or receipt.get('error')):
                    pending.append(jid)
        if not watch or not pending:
            return results
        time.sleep(6)


def recheck_skill_speech(batch, results):
    """Retry missing skill lines on bounded regions when the full take ASR is unclear."""
    for candidate in VOICES:
        jobs = [j for j in batch if j['candidate'] == candidate and j['group'] == 'skill' and j['id'] in results]
        for item, text in enumerate(SKILL_LINES, 2):
            if any(c['item'] == item and c['status'] == 'pass' for j in jobs for c in results[j['id']]['clips']):
                continue
            for job in jobs:
                jid = job['id']
                take = results[jid]
                original, sr = al.load(RAW / f'{jid}.flac')
                x = pv.clean(original, sr, 'chatjip')
                for i, region in enumerate(take['regions']):
                    if region['flags'] or not (0.55 <= region['duration'] <= 2.3 and region['voiced'] >= 0.5):
                        continue
                    heard = region['heard']
                    if heard and pv.stt_score(text, heard) < 0.75:
                        continue
                    start, end = region['span']
                    clips = take['clips']
                    if any((c['item'] < item and c['sourceSpan'][1] > start)
                           or (c['item'] > item and c['sourceSpan'][0] < end)
                           for c in clips if c['status'] != 'fail'):
                        continue
                    samples = x[round(start * sr):round(end * sr)]
                    if 'standaloneHeard' not in region:
                        path = WORK / 'recheck' / f'{jid}-region{i + 1}.wav'
                        al.write_wav(path, original[round(start * sr):round(end * sr)], sr)
                        region['standaloneHeard'] = ' '.join(w[2] for w in transcription(path))
                    standalone = region['standaloneHeard']
                    if voice_matches(text, standalone) != 'pass':
                        continue
                    disagreement = heard and voice_matches(text, heard) != 'pass'
                    flags = ['standalone transcript differs from full take'] if disagreement else []
                    status = 'conditional' if flags else 'pass'
                    clip_id = f'{jid}-{item + 1}'
                    path = WORK / 'voice' / f'{clip_id}.wav'
                    al.write_wav(path, headroom(al.fade(samples, sr, 0.004, 0.04)), sr)
                    clip = dict(id=clip_id, item=item, text=text, heard=standalone, status=status, flags=flags,
                                f0Hz=region['f0Hz'], voiced=region['voiced'], duration=region['duration'],
                                wav=path.relative_to(AUDIO).as_posix(), sourceSpan=region['span'])
                    take['clips'] = sorted([c for c in clips if c['item'] != item] + [clip], key=lambda c: c['item'])
                    print(jid, 'standalone', text, status, flush=True)
                    break
            write(TAKES, results)


def publish(batch, results):
    refs = read(QA / 'a3-refs.json', {})
    meta = {c: dict(description=desc, summary=summary, refF0Hz=refs[c]['f0Hz'])
            for c, (desc, summary) in VOICES.items()}
    output = {}
    for candidate in VOICES:
        output[candidate] = {}
        for group, (label, texts, _, _) in GROUPS.items():
            takes = [results[job['id']] for job in batch if job['candidate'] == candidate
                     and job['group'] == group and job['id'] in results]
            clips = [clip for take in takes for clip in take['clips']]
            items = []
            for i, text in enumerate(texts):
                ranked = sorted((c for c in clips if c['item'] == i), key=lambda c: (
                    STATUSES.index(c['status']), -(c['voiced'] or 0) if CRY_LENGTHS[group][i] else 0,
                    len(c['flags']), c['id']))
                row = None
                for clip in ranked:
                    fields = {k: clip[k] for k in ('id', 'item', 'text', 'heard', 'f0Hz', 'voiced', 'duration')}
                    status, flags, filename = clip['status'], clip['flags'].copy(), None
                    if clip['wav']:
                        mp3 = AUD / 'clips' / f"{clip['id']}.mp3"
                        decoded, _ = encode(clip['wav'], mp3, 96)
                        if decoded.shape[1] == 1 and al.true_peak_db(decoded) < 0:
                            filename = mp3.relative_to(AUD).as_posix()
                        else:
                            flags.append('encoded channels or clipping')
                            status = 'fail'
                            mp3.unlink()
                    if row is None or filename:
                        row = dict(**fields, status=status, flags=flags, file=filename)
                    if filename:
                        break
                if row is None:
                    reason = 'no clean matched segment' if takes else 'no completed take'
                    row = dict(id=f'a3-chatjip-{candidate.lower()}-{group}-missing-{i + 1}', item=i, text=text,
                               heard='', status='fail', f0Hz=None, voiced=None, duration=None, file=None, flags=[reason])
                items.append(row)
            output[candidate][group] = dict(label=label, takes=len(takes), items=items, f0Hz=pitch_mid(items))
    write(QA / 'a3-voice-meta.json', meta)
    write(MANIFEST, output)
    return output, meta


def verify(output, meta):
    assert tuple(output) == tuple(meta) == tuple(VOICES)
    paths = set()
    for groups in output.values():
        assert tuple(groups) == tuple(GROUPS)
        for group, row in groups.items():
            assert [c['text'] for c in row['items']] == list(GROUPS[group][1])
            assert 0 <= row['takes'] <= 2
            for c in row['items']:
                if c['status'] == 'fail':
                    assert c['file'] is None and c['flags'], c
                    continue
                assert c['status'] in STATUSES and c['id'].startswith('a3-')
                assert c['file'] == f"clips/{c['id']}.mp3"
                path = AUD / c['file']
                assert path.is_file() and path not in paths, path
                paths.add(path)
                probe = subprocess.check_output([
                    'ffprobe', '-v', 'error', '-select_streams', 'a:0', '-show_entries',
                    'stream=codec_name,channels,bit_rate', '-of', 'csv=p=0', str(path)
                ], text=True).strip().split(',')
                assert probe == ['mp3', '1', '96000'], (path, probe)
                if CRY_LENGTHS[group][c['item']]:
                    assert c['voiced'] >= MIN_VOICED and (c['f0Hz'] >= TARGET_PITCH
                           or 'cry pitch below 280 Hz' in c['flags']), c
    return len(paths)


def report(output, meta, batch, paths):
    lines = ['# A3 지피짱 목소리 검수', '', '수치는 통과 / 조건부 / 실패 순서다. 항목마다 두 테이크에서 최대 한 컷을 골랐다.', '',
             '| 후보 | 참조 Hz | 평타 1 | 평타 2 | 강공 | 피격 | 대사 | 기술·숨 | 기합·비명 중앙 Hz |',
             '|---|---:|---:|---:|---:|---:|---:|---:|---:|']
    for candidate, groups in output.items():
        counts = [Counter(c['status'] for c in row['items']) for row in groups.values()]
        statuses = ['/'.join(str(count[s]) for s in STATUSES) for count in counts]
        cries = [c for group, row in groups.items() for c in row['items']
                 if c['file'] and CRY_LENGTHS[group][c['item']]]
        lines.append(f"| {candidate} | {meta[candidate]['refF0Hz']} | " + ' | '.join(statuses)
                     + f" | {pitch_mid(cries) or '—'} |")
    receipts = [read(h3.RECEIPTS / f"{j['id']}.json", {}) for j in batch]
    timings = [r['execution_seconds'] for r in receipts if 'execution_seconds' in r]
    ready = sum(row['takes'] == 2 for groups in output.values() for row in groups.values())
    failures = Counter(flag for groups in output.values() for row in groups.values() for c in row['items']
                       if c['status'] == 'fail' for flag in c['flags'])
    lines += ['', f'두 테이크 검수 완료 {ready}/{len(VOICES) * len(GROUPS)}묶음. MP3 {paths}개 경로·포맷 확인.',
              f'ComfyUI 접수 {sum(bool(r) for r in receipts)}개, 성공 시간 기록 {len(timings)}개, '
              f'서버 실행 합계 {sum(timings):.3f}초.', '', '## 실패 사유', '']
    lines += [f'- {flag} ({count})' for flag, count in failures.most_common()]
    (QA / 'a3-report.md').write_text('\n'.join(lines) + '\n', encoding='utf8')
    print('\n'.join(lines), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--watch', action='store_true')
    parser.add_argument('--refresh', action='store_true')
    parser.add_argument('--verify-only', action='store_true')
    args = parser.parse_args()
    if args.verify_only:
        print(verify(read(MANIFEST, {}), read(QA / 'a3-voice-meta.json', {})))
    else:
        batch = h3.load(BATCH, None)
        results = collect(batch, args.watch, args.refresh)
        recheck_skill_speech(batch, results)
        output, meta = publish(batch, results)
        report(output, meta, batch, verify(output, meta))
