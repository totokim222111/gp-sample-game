"""Write the Chatjip audition and foley job definitions for h3.py."""
import argparse
import json
import re
from pathlib import Path

from design import AUDIO, SPEAKERS, auto_sec, frames_for, seed_of, speech_prompt

REGISTRY = Path('../voice/voices.json')
REF_LINE = '오늘도 창 하나로 끝까지 간다. 따라올 수 있으면 따라와.'
DIRECTION = 'athletic martial-arts effort and pain, never breathy, moaning, flirtatious or suggestive'
VOICES = {
    'A': (None, '등록 코치의 가볍고 또렷한 울림과 절제된 말투'),
    'B': ('a 16-year-old heroine in a Korean anime dub, young and bright, clear upper-mid register, spirited and determined, crisp short attacks on every yell', '밝고 결연한 중상음, 똑 떨어지는 기합'),
    'C': ('a 15-year-old heroine in a Korean anime dub, high and sparkling voice, energetic tomboyish spunk, quick sharp yells that snap off cleanly', '높고 반짝이는 음색, 씩씩하고 빠른 기합'),
    'D': ('a 17-year-old heroine in a Korean anime dub, cool and composed but noticeably young, clean mid-high register, restrained but fierce battle cries', '차분하고 맑은 중고음, 절제된 전투 함성'),
    'E': ('a 16-year-old heroine in a Korean anime dub, soft-spoken but tough, slightly husky edge on a youthful mid register, earnest gritty effort sounds', '부드럽고 약간 허스키한 중음, 악착같은 기합'),
}
GROUPS = {
    'light': ('평타 기합', ('핫!', '얍!', '하앗!', '에잇!'),
              'four short sharp kiai, each under 0.5 seconds', (0.4, 0.4, 0.45, 0.45)),
    'heavy': ('강공·퓨리', ('하아앗!', '끝이다!', '에에잇!'),
              'first a heavy smash with a longer push, second a shouted fury finisher, third a sustained whirlwind spin yell', (0.9, 0.8, 1.1)),
    'hurt': ('피격·비명', ('윽!', '큿!', '아악!', '꺄아악!', '으윽… 여기까지…'),
             'the first two are small flinches, the third a hard hit, the fourth a knockdown scream, the fifth a fading defeat', (0.3, 0.3, 0.65, 1.1, 1.8)),
    'lines': ('대사', ('창끝에 맡겨!', '해냈다!'),
              'the first line is a confident battle start, the second a bright victory', (1.35, 0.95)),
}
SFX = {
    'swing': ('a fast spear swing whoosh cutting through the air, short airy swish', 0.12, 0.35),
    'hit': ('a spear blade striking a leather-armored body, meaty thud with a short slap', 0.12, 0.4),
    'crit': ('a critical spear hit, sharp metallic shing over a heavy impact, bright ring', 0.25, 0.7),
    'furyWind': ('a weapon gathering wind, swirling air rising in pitch', 0.4, 1.0),
    'fury': ('a massive spear impact shockwave, deep boom with crunching stone debris', 0.5, 1.2),
    'roll': ('a fighter rolling on stone ground, cloth rustle and a soft body thump', 0.25, 0.6),
    'hurt': ('a heavy blow landing on a lightly armored fighter, dull punchy impact', 0.12, 0.4),
    'break': ('a wooden crate smashing apart, splintering wood crash', 0.35, 1.0),
    'pulse': ('a short magical energy pulse, soft low whump with a shimmering tail', 0.2, 0.5),
    'chargeStep': ('a heavy armored boot stomping on stone', 0.12, 0.4),
    'fuse': ('a burning fuse hissing and sputtering', 0.9, 1.6),
    'explode': ('a powder keg explosion, deep blast with rumble and falling debris', 0.8, 2.0),
    'drum': ('a single deep war drum hit', 0.3, 0.8),
    'shieldBlock': ('a weapon striking a large iron shield, heavy metallic clang', 0.2, 0.6),
    'blades': ('twin swords slashing quickly, two fast metallic swishes', 0.2, 0.5),
    'bladeReady': ('a sword drawn from its scabbard, rising metallic scrape', 0.3, 0.7),
    'parry': ('a sword parrying a spear, bright ringing metal clash', 0.3, 0.8),
    'hoof': ('a heavy beast hoof stomp on stone, deep thud', 0.12, 0.4),
    'beastRoar': ('a huge horned beast roaring, deep guttural animal roar, no human voice', 0.8, 1.8),
    'beastCrash': ('a giant beast crashing into a stone wall, heavy rubble crash', 0.5, 1.2),
    'shieldBreak': ('an iron shield shattering, metal cracking and pieces clattering', 0.4, 1.0),
    'mortarBreak': ('a stone mortar cracking apart, heavy stone crunch', 0.4, 1.0),
    'mortarFire': ('a small siege mortar firing, deep cannon thump with a hollow pop', 0.3, 0.8),
    'houndWhistle': ('a sharp two-tone finger whistle calling hounds', 0.2, 0.6),
    'houndLeap': ('a large hound leaping, claws scraping stone and a quick whoosh', 0.2, 0.5),
    'blood': ('a deep heartbeat thump with a rush of blood, visceral low pulse', 0.4, 0.8),
    'insight': ('a crisp bright chime of sudden focus, clean high bell ping', 0.3, 0.7),
    'awaken': ('dark flames igniting around a warrior, deep whooshing roar of black fire', 0.8, 1.6),
    'loot': ('picking up treasure, short bright coin and metal jingle', 0.2, 0.5),
}
SHORT_RELEASE = {
    'crit': 'The bright metal ring is hand-damped after one short ping. Keep the heavy hit underneath it.',
    'fury': 'One bass-heavy hit and a compact crumble immediately after it. Keep the room completely dead.',
    'fuse': 'Four individually isolated hiss bursts, each with a clean start, a rising sputter, and a dry stop.',
    'explode': 'One abrupt low blast per cue, with a compact handful of debris and no sustained rumble in the room.',
    'blades': 'Both short swishes fit inside one cue. No sword clash or ringing metal after the swishes.',
    'hoof': 'A single short hoof transient per cue, with no galloping, movement, or room reverb.',
    'beastRoar': 'A brief clipped animal bellow per cue that fully stops before the next onset.',
    'beastCrash': 'One initial hit with a short burst of rubble, then the debris completely stops.',
    'mortarBreak': 'A single dry low stone crack with two or three immediate small fragments, then silence.',
    'mortarFire': 'One forceful hollow thump and a brief dry decay, no blast echo or incoming sound.',
    'houndLeap': 'One brief claw scrape and air swish. No bark, steps, panting, or landing sequence.',
    'awaken': 'Separate bursts as a fire flares up and goes completely out between each ignition.',
}


def registered():
    return json.loads(REGISTRY.read_text(encoding='utf8'))['voices']['chatjip']


def registry_audio(field):
    return REGISTRY.parent.parent / registered()[field]


def voice_job(letter, group=None, take=1):
    speaker = 'a1-chatjip-' + letter.lower()
    desc = VOICES[letter][0] or registered()['description']
    SPEAKERS[speaker] = dict(desc=desc, male=False)
    if group is None:
        jid = f'{speaker}-ref-t{take}'
        delivery = ('calm and steady, evenly articulate both sentences in five to seven seconds, '
                    'with a natural pause at the full stop, no exclamation or added words')
        return dict(id=jid, candidate=letter, text=REF_LINE,
                    frames=frames_for(auto_sec(REF_LINE)), seed=seed_of(jid), save_gain_db=-6,
                    prompt=speech_prompt(speaker, f'{delivery}; {DIRECTION}', REF_LINE, False))
    _, texts, delivery, durations = GROUPS[group]
    jid = f'{speaker}-{group}-t{take}'
    ref = (str(registry_audio('referenceAudio')) if letter == 'A'
           else f'refs/a1-chatjip-{letter.lower()}.wav')
    delivery += (f'; perform exactly {len(texts)} utterances in the written order, '
                 'with 1.5 seconds of complete silence between each; quiet after the last; ' + DIRECTION)
    text = '  '.join(texts)
    seconds = max(auto_sec(text), sum(durations) + 1.5 * (len(texts) - 1) + 0.55)
    if take > 1:
        delivery += ('; begin with the first scripted utterance after a very brief silence; '
                     'treat each line as an isolated studio cue; no introductions, no interjections '
                     'other than the script, and no repetition')
        text = '\n'.join(texts)
    return dict(id=jid, candidate=letter, group=group, texts=texts, ref=ref,
                frames=frames_for(seconds), seed=seed_of(jid), save_gain_db=-6,
                prompt=speech_prompt(speaker, delivery, text, True))


def sfx_job(name, take):
    desc, lo, hi = SFX[name]
    count = 4 if take != 2 else 5
    jid = f'a1-sfx-{name}-t{take}'
    seconds = count * ((lo + hi) / 2) + (count - 1) * 1.2 + 0.55
    duration = f'Each event lasts {lo:.2f} to {hi:.2f} seconds, including its natural decay.'
    if take > 2:
        target = (lo + hi) / 2
        times = ', '.join(f'{0.30 + i * (target + 1.2):.2f}' for i in range(count))
        duration += (f' The microphone hears only one isolated {target:.2f}-second event at each onset '
                     f'({times} seconds). Absolute digital silence before, between and after events. '
                     'Keep the release short and completely stopped before the next onset.')
        if name == 'houndWhistle':
            duration += ' Two clean, tightly spaced piercing tones in the 2 to 3 kHz register: lower, then higher.'
    if take > 3:
        duration += (' Render four hard-cut identical studio setups. The prop starts at rest on each slate, '
                     'makes one brief attack with a very short dry release, and is stopped immediately. '
                     'Physical sound only. No cinematic score, sustained bed, room reverb, or overlapping tails.')
        duration += ' ' + SHORT_RELEASE.get(name, '')
    if take > 4:
        duration += (' The screen is black for the entire clip. This is an edited audio-only foley test '
                     'with literal gaps of silence between separate one-shot recordings, and no score or soundtrack.')
    prompt = (f'integrated_multimodal_description: [Shot 1] No people, nobody speaks. A dry close-miked '
              f'foley recording for a fantasy action game: {desc}, performed {count} separate times '
              f'with about 1.2 seconds of silence between each. {duration} Start and end in silence.\n'
              'overall_soundscape: Only that sound effect, dry and close, silence between hits. '
              'No voices, no breathing, no music, no ambience.\nnon_diegetic_music: N/A')
    return dict(id=jid, name=name, segments=count, frames=frames_for(seconds), seed=seed_of(jid), save_gain_db=-6, prompt=prompt)


def save_jobs(file, jobs):
    path = AUDIO / 'jobs' / f'a1-{file}.json'
    if path.exists():
        by_id = {job['id']: job for job in json.loads(path.read_text(encoding='utf8'))}
        for job in jobs:
            if not (AUDIO / 'jobs' / 'receipts' / f"{job['id']}.json").exists():
                by_id[job['id']] = job
        jobs = list(by_id.values())
    path.write_text(json.dumps(jobs, ensure_ascii=False, indent=1), encoding='utf8')
    return path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('stage', choices=['initial', 'voices', 'retry'])
    parser.add_argument('--take', type=int, default=2)
    parser.add_argument('--refs', default='', help='candidate letters, e.g. CD')
    parser.add_argument('--voice', nargs='*', default=[], help='candidate and group, e.g. A-light')
    parser.add_argument('--sfx', nargs='*', default=[])
    args = parser.parse_args()
    synth = AUDIO.parents[1] / 'src/audio/synth.ts'
    palette = re.findall(r'^  (\w+): \[', synth.read_text(encoding='utf8'), re.M)
    if set(palette) != SFX.keys():
        raise ValueError('Effect jobs and synth palette disagree')
    if args.stage == 'initial':
        save_jobs('refs', [voice_job(letter) for letter in 'BCDE'])
        save_jobs('voice-a', [voice_job('A', group) for group in GROUPS])
        save_jobs('sfx', [sfx_job(name, take) for take in (1, 2) for name in SFX])
    elif args.stage == 'voices':
        save_jobs('voice-b-e', [voice_job(letter, group) for letter in 'BCDE' for group in GROUPS
                               if (AUDIO / f'refs/a1-chatjip-{letter.lower()}.wav').is_file()])
    else:
        if args.refs:
            save_jobs(f'refs-t{args.take}', [voice_job(letter, take=args.take) for letter in args.refs])
        if args.voice:
            save_jobs(f'voice-extra-t{args.take}', [voice_job(*item.split('-'), take=args.take) for item in args.voice])
        if args.sfx:
            save_jobs(f'sfx-extra-t{args.take}', [sfx_job(name, args.take) for name in args.sfx])


if __name__ == '__main__':
    main()
