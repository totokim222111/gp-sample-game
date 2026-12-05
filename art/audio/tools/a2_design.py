"""Job definitions for the A2 Chatjip and 3D action sound audition."""
import argparse

from a1_design import SFX as A1_SFX, VOICES as A1_VOICES
from a1_process import read, write
from design import AUDIO, SPEAKERS, auto_sec, frames_for, seed_of, speech_prompt

REF_LINE = '좋아, 오늘도 끝까지 간다! 내 창끝을 잘 봐 둬!'
DIRECTION = ('Korean anime and game voice acting, studio quality, a young female voice actress '
             'performing a teenage heroine. Athletic martial-arts effort and pain, never breathy, '
             'moaning, flirtatious or suggestive.')
ACTRESS = ', voiced by a Korean anime and game voice actress'
VOICES = {
    'B2': (A1_VOICES['B'][0] + ACTRESS, A1_VOICES['B'][1]),
    'C2': (A1_VOICES['C'][0] + ACTRESS, A1_VOICES['C'][1]),
    'F': ('a 16-year-old heroine voiced by a Korean anime and game voice actress, bright and clear high register, cute yet strong, the classic heroine of a Korean-dubbed action anime',
          '밝고 또렷한 고음의 당찬 액션 애니 주인공'),
    'G': ('a 15-year-old heroine voiced by a Korean anime and game voice actress, sweet high sparkling voice, feisty and playful, confident little yells',
          '달콤하고 반짝이는 고음에 장난스럽고 당찬 기합'),
    'H': ('a 17-year-old heroine voiced by a Korean anime and game voice actress, clear upper-mid to high register, brave and cool swordswoman, crisp powerful battle cries',
          '맑은 중상음에서 고음까지, 침착하고 힘 있는 함성'),
    'I': ('a 14-year-old-sounding heroine voiced by a Korean anime and game voice actress, very high, lively and lovely, small but fierce shouts',
          '아주 높고 발랄한 음색에 짧고 매서운 기합'),
}
KIAI = ('Each is a short, full-voiced martial-arts kiai shouted from the diaphragm with a clear '
        'bright vowel, like an anime heroine striking with a spear. Not a breath, not a gasp, not a sigh, not whispered.')
GROUPS = {
    'light': ('평타 기합', ('핫!', '얍!', '하앗!', '에잇!'), KIAI, (0.4, 0.4, 0.45, 0.45)),
    'light2': ('평타 기합 2', ('타앗!', '세잇!', '하압!', '야아앗!'), KIAI, (0.4, 0.4, 0.45, 0.45)),
    'heavy': ('강공·퓨리', ('하아앗!', '끝이다!', '에에잇!'),
              'First, a long rising battle cry with full voice that builds power and releases on a strong shout; '
              'a kiai, not breathing or panting. Second, a shouted finisher line, fierce and triumphant. '
              'Third, a sustained full-voiced yell while spinning the spear.', (0.9, 0.8, 1.1)),
    'hurt': ('피격·비명', ('윽!', '큿!', '아악!', '꺄아악!', '으윽… 여기까지…'),
             'First and second, short voiced grunts of pain, clipped. Third, a sharp pained cry. '
             'Fourth, a loud high voiced scream of being knocked down. Fifth, defeated, weak but voiced.',
             (0.3, 0.3, 0.65, 1.1, 1.8)),
    'lines': ('대사', ('창끝에 맡겨!', '해냈다!'), 'First, confident battle start. Second, bright victory.', (1.35, 0.95)),
}
SFX_DESCRIPTIONS = {
    'swing': 'a fast spear swipe whoosh, sharp airy swoosh with a bright metallic edge',
    'hit': 'a heavy melee hit on an enemy, punchy body thump layered with a crunchy leather slap',
    'crit': 'a critical strike, sharp metallic slash shing over a heavy bass impact and a bright sparkle',
    'furyWind': 'a power charge-up, rising swirling wind with an energy shimmer',
    'fury': 'a huge finisher impact, explosive bass boom with a bright metal crack and fast-decaying debris',
    'roll': 'a quick combat dodge roll, cloth and light armor rustle with a soft body thud',
    'hurt': 'the player character getting hit, solid punchy impact with a short crunch',
    'break': 'a wooden crate smashed by a weapon, sharp splintering crack and wood debris',
    'pulse': 'a magical energy pulse, deep whump with a sparkling shimmer tail',
    'chargeStep': 'a heavy armored brute stomping, deep thud with metal rattle',
    'fuse': 'a lit bomb fuse, crackling hissing sparks',
    'explode': 'a powder keg explosion, punchy boom with crackle and falling debris',
    'drum': 'a single war drum hit, deep boomy skin drum',
    'shieldBlock': 'a weapon blocked by a big iron shield, heavy metallic clang with ring',
    'blades': 'twin blades slashing, two fast metallic swishes in quick succession',
    'bladeReady': 'a blade drawn and readied, bright metallic shing',
    'parry': 'a perfect parry, bright ringing metal clash with a sparkle',
    'hoof': 'a giant beast stomp, deep heavy thud with a ground shake',
    'beastRoar': 'a huge horned monster roar, deep guttural creature roar, no human voice',
    'beastCrash': 'a giant monster smashing into a stone wall, massive rubble crash',
    'shieldBreak': 'an iron shield shattering, metal crack and clattering shards',
    'mortarBreak': 'a stone mortar cracking apart, heavy stone crunch with debris',
    'mortarFire': 'a siege mortar shot, deep cannon thump with a hollow pop',
    'houndWhistle': 'a sharp two-tone command whistle',
    'houndLeap': 'a war hound pouncing, claws scraping stone with a quick whoosh',
    'blood': 'a blood-rage power-up, deep heartbeat thump with a visceral surge',
    'insight': 'a perfect-dodge focus cue, crisp bright chime with a soft whoosh',
    'awaken': 'a dark flame power-up, deep whooshing roar of black fire igniting',
    'loot': 'an item pickup, short bright jingle of coins and metal',
}


def ref_job(letter, take):
    speaker = f'a2-chatjip-{letter.lower()}'
    SPEAKERS[speaker] = dict(desc=VOICES[letter][0], male=False)
    jid = f'{speaker}-ref-t{take}'
    delivery = ('bright, high and energetic, smiling confidence. Keep the whole line lifted in a '
                'clear high register, including the last word. Leave a quiet beat at both ends. ' + DIRECTION)
    tts_text = REF_LINE
    seconds = auto_sec(REF_LINE)
    if take >= 3:
        tts_text = REF_LINE.replace('봐 둬', '봐둬' if take == 3 else '봐  둬')
        delivery += (' Speak at a slightly measured pace with a clear, fully articulated glide and '
                     'vowel on the very last syllable. Finish the imperative as written.')
        seconds = max(seconds, 5.6)
    if take == 4:
        delivery += (' Give the final syllable a separate, clear Korean dwo sound, opening from a '
                     'rounded w glide into an open vowel. Keep the attack bright and decisive.')
    return dict(id=jid, candidate=letter, take=take, text=REF_LINE, tts_text=tts_text, frames=frames_for(seconds),
                seed=seed_of(jid), save_gain_db=-6, prompt=speech_prompt(speaker, delivery.rstrip('.'), tts_text, False))


def voice_job(letter, group, take, ref):
    speaker = f'a2-chatjip-{letter.lower()}'
    SPEAKERS[speaker] = dict(desc=VOICES[letter][0], male=False)
    _, texts, acting, durations = GROUPS[group]
    jid = f'{speaker}-{group}-t{take}'
    delivery = (f'{DIRECTION} {acting} Perform exactly {len(texts)} separate cues in written order, '
                'with 1.5 seconds of complete silence between each. Begin and end in silence. '
                'Only the written cues, with no introductions, counting, ad libs or repeats')
    seconds = max(auto_sec(''.join(texts)), sum(durations) + 1.5 * (len(texts) - 1) + 0.55)
    return dict(id=jid, candidate=letter, group=group, take=take, texts=texts, ref=ref,
                frames=frames_for(seconds), seed=seed_of(jid), save_gain_db=-6,
                prompt=speech_prompt(speaker, delivery, '\n'.join(texts), True))


def sfx_job(name, take):
    lo, hi = A1_SFX[name][1:]
    count = 4 if take == 1 else 5
    jid = f'a2-sfx-{name}-t{take}'
    seconds = count * ((lo + hi) / 2) + (count - 1) * 1.2 + 0.55
    extra = (' The whistle has two distinct piercing tones, lower then higher, both between 2 and 3 kHz.'
             if name == 'houndWhistle' else '')
    prompt = (f'integrated_multimodal_description: [Shot 1] No people, nobody speaks. A punchy designed '
              f'sound effect for a modern 3D action game: {SFX_DESCRIPTIONS[name]}. Layered and polished '
              f'like a AAA hack-and-slash game, crisp attack, solid low end, short clean tail. Performed {count} '
              f'separate times with about 1.2 seconds of silence between each. Each cue lasts {lo:.2f} to '
              f'{hi:.2f} seconds including its decay. Start and end in silence.{extra}\n'
              'overall_soundscape: Only that game sound effect, close and dry, silence between. '
              'No voices, no breathing, no music, no ambience.\nnon_diegetic_music: N/A')
    return dict(id=jid, name=name, take=take, segments=count, frames=frames_for(seconds),
                seed=seed_of(jid), save_gain_db=-6, prompt=prompt)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('stage', choices=['initial', 'refs', 'voice'])
    parser.add_argument('--take', type=int, choices=range(1, 5), default=1)
    parser.add_argument('--candidates', nargs='+', choices=VOICES, default=list(VOICES))
    args = parser.parse_args()
    folder = AUDIO / 'jobs'
    if args.stage in {'initial', 'refs'}:
        write(folder / f'a2-refs-t{args.take}.json', [ref_job(letter, args.take) for letter in args.candidates])
    if args.stage == 'initial':
        assert A1_SFX.keys() == SFX_DESCRIPTIONS.keys()
        write(folder / 'a2-sfx.json', [sfx_job(name, take) for name in SFX_DESCRIPTIONS for take in (1, 2)])
    if args.stage == 'voice':
        refs = read(AUDIO / 'qa/a2-refs.json', {})
        for letter in args.candidates:
            ref = next((row['out'] for row in refs.values() if row['candidate'] == letter and row['out']), None)
            if ref:
                write(folder / f'a2-voice-{letter.lower()}.json',
                      [voice_job(letter, group, take, ref) for group in GROUPS for take in (1, 2)])


if __name__ == '__main__':
    main()
