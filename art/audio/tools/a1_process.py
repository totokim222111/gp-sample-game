"""Cut and measure A1 references, combat voice and foley from collected H3 takes."""
import argparse
import json
import time

import numpy as np
import soundfile as sf

import analyze
import audiolib as al
import process_voice as pv
from a1_design import AUDIO, GROUPS, REF_LINE, SFX, VOICES, registered

QA = AUDIO / 'qa'
WORK = AUDIO / 'work' / 'a1'
RAW = AUDIO / 'raw'
INTERJECTIONS = {
    '핫': {'하', '합', '앗', '하트', '하앗'},
    '얍': {'야', '약', '얏', '얍', '이얍'},
    '하앗': {'하', '핫', '하아', '하악', '하트', '하아앗'},
    '에잇': {'에이', '에이트', '에이드', '엣', '잇'},
    '하아앗': {'하앗', '하아', '하악', '하아악', '하트', '하아트', '핫'},
    '에에잇': {'에잇', '에이', '에이트', '에이드', '에에이'},
    '윽': {'읏', '웃', '읍', '으', '으윽', '억', '욱', '유욱'},
    '큿': {'큭', '킷', '큿', '끄', '크', '킥', '크윽', '키트'},
    '아악': {'악', '아앗', '아크', '아하크', '아아악', '으악', '아아크', '아야악'},
    '꺄아악': {'까악', '캬악', '꺄악', '꺄아', '꺄', '캬아악', '카아아그', '쾌야악', '껴아아'},
}
KATAKANA_CRIES = {'ハット': '핫', 'ヤップ': '얍', 'エイト': '에잇'}


def read(path, default):
    return json.loads(path.read_text(encoding='utf8')) if path.exists() else default


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix('.tmp')
    temp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding='utf8')
    temp.replace(path)


def jobs(*patterns):
    return [job for pattern in patterns for file in sorted((AUDIO / 'jobs').glob(pattern))
            for job in read(file, [])]


def headroom(x):
    return x * 10 ** (min(0, -6 - al.true_peak_db(x)) / 20)


def clipped(path):
    x, _ = al.load(path, mono=False)
    return bool(np.max(np.abs(x)) >= 1 - 1 / 32768)


def measured_pitch(x, sr):
    hz, ratio = al.f0_median(x, sr)
    return (round(hz, 1) if hz else None), round(ratio, 3)


def references(items, previous):
    for job in items:
        jid, letter = job['id'], job['candidate']
        raw = RAW / f'{jid}.flac'
        if jid in previous or not raw.exists():
            continue
        x, sr = al.load(raw)
        words = pv.take_words(raw)
        heard = ' '.join(w[2] for w in words)
        regs = al.regions(x, sr, rel_db=-38, min_gap=0.2)
        flags = []
        if pv.hangul(heard) != pv.hangul(REF_LINE):
            flags.append('script mismatch or additional words')
        if clipped(raw):
            flags.append('source clipping')
        if not regs or regs[0][0] == 0 or regs[-1][1] >= len(x) - int(0.01 * sr):
            flags.append('no clean source boundary')
        y = al.cut(x, sr, regs[0][0], regs[-1][1], pre=0.08, post=0.25) if regs else x
        if len(y) < 5 * sr:
            # Retain the existing quiet source before padding a fully bounded utterance.
            y = al.cut(x, sr, regs[0][0], regs[-1][1], pre=0.20, post=0.5) if regs else x
            if len(y) < 5 * sr and regs:
                y = np.pad(y, (0, 5 * sr - len(y)))
        if not 5 <= len(y) / sr <= 7:
            flags.append('reference duration outside 5–7 s')
        hz, _ = measured_pitch(y, sr)
        y = headroom(al.fade(y, sr, 0.01, 0.04))
        out = AUDIO / f'refs/a1-chatjip-{letter.lower()}.wav'
        if not flags:
            out.parent.mkdir(parents=True, exist_ok=True)
            sf.write(out, y, sr, subtype='PCM_16')
        previous[jid] = dict(candidate=letter, duration=round(len(y) / sr, 3), heard=heard,
                             f0Hz=hz, flags=flags, out=out.relative_to(AUDIO).as_posix() if not flags else None)
        print(jid, previous[jid], flush=True)
        write(QA / 'a1-refs.json', previous)


def transcription(path, *, language='ko', min_silence=None):
    # The same cached local Whisper as the previous production stages. For foley also allow
    # language detection, so foreign words aren't silently filtered by a Korean language hint.
    if analyze._model is None:
        from faster_whisper import WhisperModel
        analyze._model = WhisperModel('dropbox-dash/faster-whisper-large-v3-turbo', device='cpu',
                                      compute_type='int8', local_files_only=True, cpu_threads=8)
    options = dict(language=language, beam_size=1, temperature=0, word_timestamps=True,
                   condition_on_previous_text=False)
    if min_silence is not None:
        options.update(vad_filter=True, vad_parameters=dict(min_silence_duration_ms=min_silence))
    segs, _ = analyze._model.transcribe(str(path), **options)
    return [[w.start, w.end, w.word.strip()] for seg in segs for w in (seg.words or [])]


def heard_during(words, a, b, sr):
    return ' '.join(word for start, end, word in words if a / sr <= (start + end) / 2 <= b / sr)


def region_words(words, regs, sr):
    assigned = [[] for _ in regs]
    for start, end, word in words:
        overlap = [min(end, b / sr) - max(start, a / sr) for a, b in regs]
        if overlap and max(overlap) > 0:
            assigned[int(np.argmax(overlap))].append(word)
    return [' '.join(parts) for parts in assigned]


def has_words(text):
    return any(ch.isalnum() for ch in text)


def bounds(x, sr, a, b, before, after, *, pre=0.035, post=0.070, quiet_db=-32):
    """Measure the source on both sides, before fades can conceal a cut edge."""
    a0, b0 = max(before, a - round(pre * sr)), min(after, b + round(post * sr))
    peak = np.max(np.abs(x[a:b]))
    win = max(1, round(0.008 * sr))
    quiet = peak * 10 ** (quiet_db / 20)
    start = a - a0 >= win and np.max(np.abs(x[a0:a0 + win])) < quiet
    end = b0 - b >= win and np.max(np.abs(x[b0 - win:b0])) < quiet
    return a0, b0, bool(start), bool(end)


def neighbors(regs, index, n):
    a, b = regs[index]
    before = (regs[index - 1][1] + a) // 2 if index else 0
    after = (b + regs[index + 1][0]) // 2 if index + 1 < len(regs) else n
    return before, after


def whistle_tones(y, sr):
    size, hop = 2048, 1024
    freqs = np.fft.rfftfreq(size, 1 / sr)
    band = (freqs >= 1200) & (freqs <= 4200)
    signal_peak = np.max(np.abs(y))
    peaks = []
    for i in range(0, len(y) - size + 1, hop):
        frame = y[i:i + size]
        if np.max(np.abs(frame)) < signal_peak * 0.10:
            continue
        power = np.abs(np.fft.rfft(frame * np.hanning(size))) ** 2
        if np.sum(power[band]) >= 0.5 * np.sum(power):
            peaks.append(freqs[band][int(np.argmax(power[band]))])
    if len(peaks) < 6:
        return []
    third = len(peaks) // 3
    return [round(np.median(peaks[:third])), round(np.median(peaks[-third:]))]


def foley(job, raw, words=None):
    x, sr = al.load(raw)
    name = job['name']
    _, lo, hi = SFX[name]
    if words is None:
        words = transcription(raw, language=None, min_silence=180)
    channels, _ = al.load(raw, mono=False)
    cuts = []
    # Find the quiet boundary at several envelope levels. A second pass at a higher
    # floor can resolve two transients that were joined by weak background noise.
    for level in (-37, -33, -30, -27, -24, -21):
        regs = al.regions(x, sr, rel_db=level, min_gap=0.22, min_len=0.055)
        for i, (a, b) in enumerate(regs):
            before, after = neighbors(regs, i, len(x))
            a0, b0, starts_quiet, ends_quiet = bounds(x, sr, a, b, before, after,
                                                      pre=0.025, post=0.022, quiet_db=-25)
            max_end = a0 + round(hi * sr)
            shortened = False
            if name in {'fuse', 'awaken', 'beastRoar'} and starts_quiet and b0 > max_end:
                # Retain the attack and the following sustained texture, then give it a game-length fade.
                length = hi - 0.1 if name == 'beastRoar' else (lo + hi) / 2
                b0 = a0 + round(length * sr)
                ends_quiet, shortened = False, True
            elif max_end < b0:
                # A short fade can trim an already-decaying tail without losing the attack or body.
                tail = x[max_end - round(0.02 * sr):b0]
                if al.sample_peak_db(tail) <= al.sample_peak_db(x[a0:max_end]) - 20:
                    b0, ends_quiet = max_end, False
                    shortened = True
            heard = heard_during(words, a0, b0, sr)
            y = x[a0:b0]
            flags = []
            if has_words(heard):
                flags.append('Whisper words')
            if not lo <= len(y) / sr <= hi:
                flags.append('duration outside range')
            source_peak = al.sample_peak_db(channels[a0:b0])
            if source_peak >= -0.0003:
                flags.append('source clipping')
            if not starts_quiet:
                flags.append('onset has no quiet margin')
            tones = whistle_tones(y, sr) if name == 'houndWhistle' and not flags else None
            if tones is not None and (not tones or max(tones) / min(tones) < 1.06):
                flags.append('whistle lacks two high-band tones')
            cuts.append(dict(span=(a0, b0), duration=len(y) / sr, heard=heard, flags=flags,
                             sourcePeak=round(source_peak, 2), startsQuiet=starts_quiet, tailQuiet=ends_quiet,
                             shortenedTail=shortened,
                             **({'tonesHz': tones} if tones else {})))
    unique = []
    for cut in sorted(cuts, key=lambda c: (len(c['flags']), abs(c['duration'] - (lo + hi) / 2))):
        a, b = cut['span']
        if any(min(b, d) - max(a, c) > 0.5 * min(b - a, d - c) for c, d in (old['span'] for old in unique)):
            continue
        unique.append(cut)
    found = []
    for i, cut in enumerate(sorted(unique, key=lambda c: c['span']), 1):
        a0, b0 = cut.pop('span')
        flags = cut['flags']
        y = x[a0:b0]
        clip_id = f"{job['id']}-{i}"
        wav = WORK / 'sfx' / f'{clip_id}.wav'
        if not flags:
            y = y.copy()
            # Fade low-level lead-in and decay and retain measured quiet at the decoded edges.
            y[:round(0.012 * sr)] = 0
            end_fade = 0.11 if cut['shortenedTail'] else 0.07
            y = al.fade(y, sr, 0.014, min(end_fade, len(y) / sr / 4))
            if len(y) < 0.4 * sr:
                y *= 10 ** ((-3 - al.sample_peak_db(y)) / 20)
            else:
                y, _ = al.normalize(y, sr, -16, tp_ceiling=-2)
            al.write_wav(wav, y, sr)
        found.append(dict(**cut, id=clip_id, wav=wav.relative_to(AUDIO).as_posix() if not flags else None,
                          sourceSpan=[round(a0 / sr, 3), round(b0 / sr, 3)]))
    return dict(name=name, expected=job['segments'], regions=len(unique), words=words, clips=found)


def voice_matches(text, heard):
    t, h = pv.hangul(text), pv.hangul(heard)
    transcribed = ''.join(ch for ch in heard if ch.isalpha())
    foreign = any(ch.isascii() and ch.isalnum() for ch in heard) or bool(h and transcribed != h)
    if t == h and not foreign:
        return 'pass'
    if t == '으윽여기까지' and h.endswith('여기까지') and not foreign:
        start = h.removesuffix('여기까지')
        if not start or (len(start) <= 2 and all(ch in '으윽읏읍우억흐허크큭그' for ch in start)):
            return 'conditional'
    # Short grunts are often absent from Whisper or written with a different vowel/coda.
    if t in INTERJECTIONS and not foreign and (not h or h in INTERJECTIONS[t]):
        if not h and transcribed:
            mapped = KATAKANA_CRIES.get(transcribed)
            if mapped != t and mapped not in INTERJECTIONS[t]:
                return 'fail'
        return 'conditional'
    return 'fail'


def voice(job, raw, words=None):
    jid, group, letter, texts = (job[key] for key in ('id', 'group', 'candidate', 'texts'))
    x, sr = al.load(raw)
    x = pv.clean(x, sr, 'chatjip')
    if words is None:
        words = transcription(raw)
    regs = al.regions(x, sr, rel_db=-37, min_gap=0.18 if group == 'hurt' else 0.36, min_len=0.08)
    # A defeat line can contain a deliberate pause after the opening grunt.
    if group == 'hurt':
        transcript = region_words(words, regs, sr)
        for i in range(1, len(regs)):
            a, b = regs[i]
            prev_a, prev_b = regs[i - 1]
            previous = pv.hangul(transcript[i - 1])
            expected_pause = (a - prev_b) / sr < 0.9
            opening = previous in {'으', '으윽', '으크', '으흐', '으그'}
            if pv.hangul(transcript[i]) == '여기까지' and opening and expected_pause:
                regs[i - 1:i + 1] = [(prev_a, b)]
                break
    found = []
    regions = []
    original, _ = al.load(raw, mono=False)
    for i, ((a, b), heard) in enumerate(zip(regs, region_words(words, regs, sr))):
        before, after = neighbors(regs, i, len(x))
        margin = dict(pre=0.022, post=0.032) if group == 'light' else {}
        a0, b0, starts_quiet, ends_quiet = bounds(x, sr, a, b, before, after, **margin)
        regions.append((a0, b0, heard, starts_quiet, ends_quiet))
    # Ordered alignment. Reward exact transcripts first, then distinct, clean grunt regions.
    from functools import lru_cache

    @lru_cache(None)
    def align(item, region):
        if item == len(texts) or region == len(regions):
            return 0, ()
        options = [align(item + 1, region), align(item, region + 1)]
        a, b, heard, quiet_a, quiet_b = regions[region]
        match = voice_matches(texts[item], heard)
        duration = (b - a) / sr
        short = group == 'light' or (group == 'hurt' and item < 2)
        if match != 'fail' and (not short or duration < 0.5):
            if texts[item].startswith('으윽…') and pv.hangul(heard) == '여기까지':
                # Require the actual preceding effort in the clip if Whisper omits it.
                pieces = al.regions(x[a:b], sr, rel_db=-32, min_gap=0.12, min_len=0.055)
                if len(pieces) < 2:
                    return max(options, key=lambda option: option[0])
            score, pairs = align(item + 1, region + 1)
            weight = (40 if match == 'pass' else 8 if heard else 4) + int(quiet_a) + int(quiet_b)
            options.append((score + weight, ((item, region),) + pairs))
        return max(options, key=lambda option: option[0])

    for item, region in align(0, 0)[1]:
        a, b, heard, starts_quiet, ends_quiet = regions[region]
        clip_id = f'{jid}-{item + 1}'
        y = x[a:b]
        flags = []
        if np.max(np.abs(original[a:b])) >= 1 - 1 / 32768:
            flags.append('source clipping')
        if not starts_quiet or not ends_quiet:
            flags.append('source starts or ends mid-sound')
        hz, voiced = measured_pitch(y, sr)
        if letter == 'A' and hz and not registered()['f0RangeHz'][0] <= hz <= registered()['f0RangeHz'][1]:
            flags.append('outside registered pitch range')
        status = 'fail' if flags else voice_matches(texts[item], heard)
        wav = WORK / 'voice' / f'{clip_id}.wav'
        # Keep bounded pitch outliers available for audition, with the failed check visible.
        if not any(flag != 'outside registered pitch range' for flag in flags):
            al.write_wav(wav, headroom(al.fade(y, sr, 0.004, 0.04)), sr)
        found.append(dict(id=clip_id, item=item, text=texts[item], heard=heard, status=status,
                          f0Hz=hz, voiced=voiced, duration=round(len(y) / sr, 4), flags=flags,
                          wav=wav.relative_to(AUDIO).as_posix() if wav.exists() else None))
    return dict(candidate=letter, group=group, regions=len(regs), expected=texts, words=words,
                regionTranscripts=[r[2] for r in regions], clips=found)


def process(stage, items, refresh=False):
    path = QA / f'a1-{stage}-takes.json'
    previous = read(path, {})
    for job in items:
        jid = job['id']
        raw = RAW / f'{jid}.flac'
        if (jid in previous and not refresh) or not raw.exists():
            continue
        inspect = voice if stage == 'voice' else foley
        result = inspect(job, raw, previous.get(jid, {}).get('words'))
        previous[jid] = result
        write(path, previous)
        print(jid, result['regions'], [(c.get('text'), c['heard'], c['duration'], c['flags']) for c in result['clips']], flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('stage', choices=['refs', 'voice', 'sfx'])
    parser.add_argument('--refresh', action='store_true', help='recheck previously measured takes')
    parser.add_argument('--watch', action='store_true', help='measure as h3.py collects the submitted takes')
    args = parser.parse_args()
    while True:
        items = jobs(f'a1-{args.stage}*.json')
        if args.stage == 'refs':
            references(items, read(QA / 'a1-refs.json', {}))
        else:
            process(args.stage, items, args.refresh)
        pending = []
        if args.watch:
            for job in items:
                jid = job['id']
                receipt = read(AUDIO / 'jobs' / 'receipts' / f'{jid}.json', {})
                if receipt and not (receipt.get('submit_error') or receipt.get('error') or (RAW / f'{jid}.flac').exists()):
                    pending.append(jid)
        if not pending:
            break
        args.refresh = False
        time.sleep(10)


if __name__ == '__main__':
    main()
