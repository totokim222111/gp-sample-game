"""Prepare the designated A1/A2 references and the two A3 takes per group."""
import numpy as np
import soundfile as sf

import audiolib as al
from a1_process import AUDIO, QA, RAW, headroom, measured_pitch, read, write
from a2_design import DIRECTION, GROUPS as A2_GROUPS, VOICES as A2_VOICES
from a2_process import source_clipped
from design import SPEAKERS, auto_sec, frames_for, seed_of, speech_prompt

BATCH = AUDIO / 'jobs/a3-voice.json'
REFERENCES = {
    'B3': 'refs/a1-chatjip-b.wav',
    'C3': 'refs/a1-chatjip-c.wav',
    'B2': 'refs/a3-chatjip-b2.wav',
    'C2': 'refs/a3-chatjip-c2.wav',
}
VOICES = {
    'B3': (A2_VOICES['B2'][0], 'A1 B 참조의 밝고 결연한 중상음, 똑 떨어지는 기합'),
    'C3': (A2_VOICES['C2'][0], 'A1 C 참조의 높고 반짝이는 음색, 씩씩하고 빠른 기합'),
    'B2': (A2_VOICES['B2'][0], 'A2 B2 참조의 높고 결연한 음색, 똑 떨어지는 기합'),
    'C2': (A2_VOICES['C2'][0], 'A2 C2 참조의 높고 반짝이는 음색, 씩씩하고 빠른 기합'),
}
GROUPS = {
    **A2_GROUPS,
    'skill': ('기술·숨', ('흡!', '핫!', '타올라라!', '피가 끓어오른다!', '하아… 하아…'),
              'First and second, a short sharp voiced exhale-kiai as she dodge-rolls, quick and light. '
              'Third, a fierce rising battle shout as dark flames erupt around her, powerful and commanding but young. '
              'Fourth, an intense shout of sudden fighting spirit, gritty and determined. '
              'Fifth, tired athletic panting after an all-out sprint, light and clearly from exertion, not suggestive. '
              'Keep both pants together as the last cue, with a short pause within that cue.',
              (0.35, 0.35, 1.2, 1.6, 1.5)),
}


def prepare_reference(letter, reference):
    path = AUDIO / reference
    source = path
    gain_db = 0
    if letter.endswith('2'):
        name = f'a2-chatjip-{letter.lower()}-ref-t3'
        source = RAW / f'{name}.flac'
        source_job = next(job for job in read(AUDIO / 'jobs/a2-refs-t3.json', []) if job['id'] == name)
        gain_db = source_job['save_gain_db']
    channels, sr = al.load(source, mono=False)
    if source_clipped(channels, {'save_gain_db': gain_db}):
        raise ValueError(f'{source.name}: source clipping')
    y = channels.mean(axis=1)
    if source != path:
        regions = al.regions(y, sr, rel_db=-38, min_gap=0.20)
        start, end = regions[0][0], regions[-1][1]
        cut = al.cut(y, sr, start, end, pre=0.08, post=0.25)
        if len(cut) < 5 * sr:
            cut = al.cut(y, sr, start, end, pre=0.20, post=0.5)
        y = np.pad(cut, (0, max(0, 5 * sr - len(cut))))
        if not 5 <= len(y) / sr <= 7:
            raise ValueError(f'{source.name}: reference duration {len(y) / sr:.3f} s outside 5–7 s')
        sf.write(path, headroom(al.fade(y, sr, 0.01, 0.04)), sr, subtype='PCM_16')
    pitch, _ = measured_pitch(y, sr)
    return dict(source=source.relative_to(AUDIO).as_posix(), file=reference, duration=round(len(y) / sr, 3),
                f0Hz=pitch, peakDb=round(al.sample_peak_db(channels), 2))


def voice_job(letter, group, take):
    speaker = f'a3-chatjip-{letter.lower()}'
    SPEAKERS[speaker] = dict(desc=VOICES[letter][0], male=False)
    _, texts, acting, durations = GROUPS[group]
    jid = f'{speaker}-{group}-t{take}'
    direction = DIRECTION
    if group == 'skill':
        direction += ' The final cue is athletic breathing as scripted.'
    delivery = (f'{direction} {acting} Perform exactly {len(texts)} separate cues in written order, '
                'with 1.5 seconds of complete silence between each. Begin and end in silence. '
                'Only the written cues, with no introductions, counting, ad libs or repeats')
    seconds = max(auto_sec(''.join(texts)), sum(durations) + 1.5 * (len(texts) - 1) + 0.55)
    return dict(id=jid, candidate=letter, group=group, take=take, texts=texts, ref=REFERENCES[letter],
                frames=frames_for(seconds), seed=seed_of(jid), save_gain_db=-6,
                prompt=speech_prompt(speaker, delivery, '\n'.join(texts), True))


if __name__ == '__main__':
    refs = {letter: prepare_reference(letter, path) for letter, path in REFERENCES.items()}
    write(QA / 'a3-refs.json', refs)
    write(BATCH, [voice_job(letter, group, take) for letter in VOICES for group in GROUPS for take in (1, 2)])
    for letter, ref in refs.items():
        print(letter, ref)
