"""Measure A2 takes as FLACs arrive. The A1 audio and reports are read-only."""
import argparse
import time
from functools import lru_cache

import numpy as np

import audiolib as al
import h3
import process_voice as pv
from a1_design import SFX as A1_SFX
from a1_process import (AUDIO, QA, RAW, bounds, has_words, headroom, heard_during, jobs,
                        measured_pitch, neighbors, read, region_words, transcription,
                        voice_matches, whistle_tones, write)
from a2_design import GROUPS

WORK = AUDIO / 'work/a2'
CRY_LENGTHS = {
    'light': ((0.09, 0.5),) * 4,
    'light2': ((0.09, 0.5),) * 4,
    'heavy': ((0.35, 1.8), None, (0.35, 1.8)),
    'hurt': ((0.09, 0.5), (0.09, 0.5), (0.20, 1.6), (0.30, 2.2), None),
    'lines': (None, None),
}
MIN_VOICED = 0.5
TARGET_PITCH = 280


def source_clipped(channels, job):
    if np.max(np.abs(channels)) >= 1 - 1 / 32768:
        return True
    # H3 is rendered with headroom. A flat top at the original full-scale
    # level remains visible after that gain and can still be audible.
    ceiling = 10 ** (job['save_gain_db'] / 20)
    for polarity in (-1, 1):
        at_ceiling = np.abs(channels - polarity * ceiling) <= 2 / 32768
        if (at_ceiling[:-2] & at_ceiling[1:-1] & at_ceiling[2:]).any():
            return True
    return False


def fade_to_limit(x, sr):
    # The 60 ms envelope reaches a quiet decoded edge even if the source is
    # still dense when the allowed duration ends.
    length = round(0.060 * sr)
    x[-length:] *= np.cos(np.linspace(0, np.pi / 2, length)) ** 4
    return x


def inspect_sfx(job, raw, words=None):
    channels, sr = al.load(raw, mono=False)
    x = channels.mean(axis=1)
    name = job['name']
    _, lo, hi = A1_SFX[name]
    if words is None:
        words = transcription(raw, language=None, min_silence=180)
    cuts = []
    for level in (-37, -33, -30, -27, -24, -21):
        regs = al.regions(x, sr, rel_db=level, min_gap=0.22, min_len=0.055)
        for i, (a, b) in enumerate(regs):
            before, after = neighbors(regs, i, len(x))
            a0, natural_end, starts_quiet, ends_quiet = bounds(
                x, sr, a, b, before, after, pre=0.025, post=0.022, quiet_db=-25)
            b0 = min(natural_end, a0 + round(hi * sr))
            trimmed = b0 < natural_end
            heard = heard_during(words, a0, b0, sr)
            y = x[a0:b0]
            duration = len(y) / sr
            source_peak = al.sample_peak_db(channels[a0:b0])
            flags = []
            if has_words(heard):
                flags.append('Whisper words')
            if not lo <= duration <= hi:
                flags.append('duration outside range')
            if source_clipped(channels[a0:b0], job):
                flags.append('source clipping')
            if not starts_quiet:
                flags.append('onset has no quiet margin')
            if name == 'houndWhistle' and not flags:
                tones = whistle_tones(y, sr)
                if not tones or max(tones) / min(tones) < 1.06:
                    flags.append('whistle lacks two high-band tones')
            cuts.append(dict(span=(a0, b0), naturalEnd=natural_end, duration=duration, heard=heard,
                             flags=flags, sourcePeak=round(source_peak, 2), startsQuiet=starts_quiet,
                             tailQuiet=ends_quiet and not trimmed, trimmed=trimmed, level=level))
    unique = []
    for cut in sorted(cuts, key=lambda c: (len(c['flags']), c['level'], abs(c['duration'] - (lo + hi) / 2))):
        a, b = cut['span']
        if any(min(b, d) - max(a, c) > 0.5 * min(b - a, d - c) for c, d in (old['span'] for old in unique)):
            continue
        unique.append(cut)

    found = []
    for i, cut in enumerate(sorted(unique, key=lambda c: c['span']), 1):
        a0, b0 = cut.pop('span')
        clip_id = f"{job['id']}-{i}"
        wav = None
        if not cut['flags']:
            y = x[a0:b0].copy()
            y[:round(0.012 * sr)] = 0
            y = al.fade(y, sr, 0.014, 0 if cut['trimmed'] else min(0.07, len(y) / sr / 4))
            if cut['trimmed']:
                y = fade_to_limit(y, sr)
            if len(y) < 0.4 * sr:
                y *= 10 ** ((-3 - al.sample_peak_db(y)) / 20)
            else:
                y, _ = al.normalize(y, sr, -16, tp_ceiling=-2)
                loudness = al.lufs(y, sr)
                if loudness < -18.5:
                    # Recover available headroom on sparse, high-crest-factor
                    # effects. The MP3 still has to pass the same A1 QA limits.
                    gain_db = min(-18.5 - loudness, -0.7 - al.true_peak_db(y))
                    y *= 10 ** (max(0, gain_db) / 20)
            path = WORK / 'sfx' / f'{clip_id}.wav'
            al.write_wav(path, y, sr)
            wav = path.relative_to(AUDIO).as_posix()
        full_end = cut.pop('naturalEnd')
        found.append(dict(**cut, id=clip_id, wav=wav, sourceSpan=[round(a0 / sr, 3), round(b0 / sr, 3)],
                          untrimmedDuration=round((full_end - a0) / sr, 3)))
    return dict(name=name, expected=job['segments'], regions=len(found), words=words, clips=found)


def speech_status(text, heard, x, sr):
    status = voice_matches(text, heard)
    if text.startswith('으윽…') and pv.hangul(heard) == '여기까지':
        # Whisper sometimes omits the leading grunt. Keep the line only when the
        # audio has a bounded sound region followed by the spoken phrase.
        if len(al.regions(x, sr, rel_db=-32, min_gap=0.12, min_len=0.055)) < 2:
            return 'fail'
    return status


def unexpected_speech(text, heard):
    """Look for positive evidence of extra words, not a matching grunt transcript."""
    if voice_matches(text, heard) != 'fail':
        return False
    normalized = pv.hangul(heard)
    scripted_words = ('끝이다', '여기까지', '창끝', '맡겨', '해냈다')
    return len(normalized) >= 5 or any(word in normalized for word in scripted_words)


def inspect_voice(job, raw, words=None):
    group, texts = job['group'], job['texts']
    channels, sr = al.load(raw, mono=False)
    x = pv.clean(channels.mean(axis=1), sr, 'chatjip')
    if words is None:
        words = transcription(raw)
    regs = al.regions(x, sr, rel_db=-37, min_gap=0.20 if group == 'hurt' else 0.33, min_len=0.06)
    if group == 'hurt':
        # Preserve a scripted beat between the defeat grunt and the phrase.
        transcripts = region_words(words, regs, sr)
        for i in range(1, len(regs)):
            a, b = regs[i]
            previous = pv.hangul(transcripts[i - 1])
            if pv.hangul(transcripts[i]) == '여기까지' and previous in {'', '으', '으윽', '으크', '으흐', '으그'}:
                if (a - regs[i - 1][1]) / sr < 0.9:
                    regs[i - 1:i + 1] = [(regs[i - 1][0], b)]
                    break
    regions = []
    for i, ((a, b), heard) in enumerate(zip(regs, region_words(words, regs, sr))):
        before, after = neighbors(regs, i, len(x))
        a0, b0, starts_quiet, ends_quiet = bounds(x, sr, a, b, before, after)
        hz, voiced = measured_pitch(x[a:b], sr)
        flags = []
        if source_clipped(channels[a0:b0], job):
            flags.append('source clipping')
        if not starts_quiet:
            flags.append('source starts mid-sound')
        if not ends_quiet:
            flags.append('source ends mid-sound')
        regions.append(dict(span=(a0, b0), active=(a, b), heard=heard, f0Hz=hz, voiced=voiced,
                            duration=round((b0 - a0) / sr, 4), flags=flags))

    @lru_cache(None)
    def marks(item, region):
        text, obj = texts[item], regions[region]
        flags = obj['flags'].copy()
        cry = CRY_LENGTHS[group][item]
        status = 'pass'
        if cry:
            if unexpected_speech(text, obj['heard']):
                flags.append('unscripted speech detected')
            length = (obj['active'][1] - obj['active'][0]) / sr
            if not cry[0] <= length <= cry[1]:
                flags.append('cry duration outside range')
            if obj['voiced'] < MIN_VOICED:
                flags.append('voiced ratio below 0.5')
            if not flags and obj['f0Hz'] < TARGET_PITCH:
                flags.append('cry pitch below 280 Hz')
                status = 'conditional'
        else:
            a0, b0 = obj['span']
            status = speech_status(text, obj['heard'], x[a0:b0], sr)
            if status == 'fail':
                flags.append('script mismatch or additional words')
            elif status == 'conditional':
                flags.append('defeat grunt transcription uncertain')
        if any(f not in {'cry pitch below 280 Hz', 'defeat grunt transcription uncertain'} for f in flags):
            status = 'fail'
        return status, flags

    @lru_cache(None)
    def align(item, region):
        if item == len(texts) or region == len(regions):
            return 0, ()
        options = [align(item + 1, region), align(item, region + 1)]
        status, flags = marks(item, region)
        cry = CRY_LENGTHS[group][item]
        if status != 'fail':
            score = 26 if cry else 95
            score += int(status == 'pass') * 3
            if cry and voice_matches(texts[item], regions[region]['heard']) != 'fail' and regions[region]['heard']:
                score += 4
        elif cry and 'unscripted speech detected' not in flags:
            # Retain measurements of a plausible failed effort for the review table.
            score = 2
        elif not cry and 'script mismatch or additional words' not in flags:
            score = 30
        else:
            score = 0
        if score:
            duration = regions[region]['duration']
            closeness = abs(duration - GROUPS[group][3][item])
            order = abs(item / max(len(texts) - 1, 1) - region / max(len(regions) - 1, 1))
            tail, pairs = align(item + 1, region + 1)
            options.append((tail + score - min(closeness, 0.8) - order, ((item, region),) + pairs))
        return max(options, key=lambda option: option[0])

    found = []
    aligned = dict(align(0, 0)[1])
    # With the expected number of bounded cues, keep the failed transcript in
    # its own slot where it cannot displace a confidently aligned line.
    if len(regions) == len(texts) and all(item == region for item, region in aligned.items()):
        aligned = dict(enumerate(range(len(regions))))
    for item, region in aligned.items():
        obj = regions[region]
        status, flags = marks(item, region)
        a0, b0 = obj['span']
        clip_id = f"{job['id']}-{item + 1}"
        wav = None
        if status != 'fail':
            path = WORK / 'voice' / f'{clip_id}.wav'
            al.write_wav(path, headroom(al.fade(x[a0:b0], sr, 0.004, 0.04)), sr)
            wav = path.relative_to(AUDIO).as_posix()
        found.append(dict(id=clip_id, item=item, text=texts[item], heard=obj['heard'], status=status,
                          f0Hz=obj['f0Hz'], voiced=obj['voiced'], duration=obj['duration'], flags=flags, wav=wav))
    return dict(candidate=job['candidate'], group=group, regions=len(regs), expected=texts, words=words,
                regionTranscripts=[r['heard'] for r in regions], clips=found)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('stage', choices=['voice', 'sfx'])
    parser.add_argument('--watch', action='store_true')
    parser.add_argument('--refresh', action='store_true', help='recheck cuts using cached transcripts')
    args = parser.parse_args()
    result_path = QA / f'a2-{args.stage}-takes.json'
    previous = read(result_path, {})
    results = {} if args.refresh else previous.copy()
    inspect = inspect_sfx if args.stage == 'sfx' else inspect_voice
    while True:
        pending = []
        items = jobs(f'a2-{args.stage}*.json')
        for job in items:
            jid = job['id']
            if jid in results:
                continue
            raw = RAW / f'{jid}.flac'
            receipt = read(h3.RECEIPTS / f'{jid}.json', {})
            if raw.is_file():
                result = inspect(job, raw, previous.get(jid, {}).get('words'))
                results[jid] = result
                write(result_path, results)
                print(jid, result['regions'], [(c['heard'], c['flags']) for c in result['clips']], flush=True)
            elif not (receipt.get('submit_error') or receipt.get('error')):
                pending.append(jid)
        if not (args.watch and pending):
            break
        time.sleep(6)


if __name__ == '__main__':
    main()
