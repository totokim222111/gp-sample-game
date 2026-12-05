"""Single source of truth for ccta voice design, cue takes and music prompts.

python design.py  -> writes art/audio/voice-design.json and art/audio/jobs/<stage>.json
Stages:
  stage1  : voice auditions / reference lines (text-only H3), beast and music tests
  stage2  : production cues (H3 with the provisional reference of each speaker)
  music   : music beds and stingers
"""
import hashlib
import json
import math
from pathlib import Path

AUDIO = Path(__file__).resolve().parents[1]

# ---------------------------------------------------------------- speakers
SPEAKERS = {
    # hero candidates (new character, NOT registered; owner must approve)
    "hero-a": dict(name="창술사 후보 A (낮고 단단함)", male=False, desc=(
        "a young Korean woman warrior in her early twenties, a lancer in a grounded dark medieval war drama. "
        "Controlled low-to-mid female register, steady chest-supported breath, firm and determined, clipped hard consonants. "
        "Noticeably young but serious and resolute; not cute, not squeaky, no anime brightness")),
    "hero-b": dict(name="창술사 후보 B (허스키하고 거침)", male=False, desc=(
        "a young Korean woman spear fighter around twenty-two in a gritty dark fantasy film dub. "
        "Low mezzo-soprano with a slight husky grain, breathy effort sounds, fierce and stubborn, short powerful attacks from the gut. "
        "Young and strong, never cute or high-pitched")),
    "hero-c": dict(name="창술사 후보 C (차갑고 맑음)", male=False, desc=(
        "a young Korean woman lancer around twenty in a serious historical action drama. "
        "Cool, clear alto with crisp edges, calm and cold resolve, sharp exhalations and tight focused shouts. "
        "Youthful timbre, restrained emotion, no cuteness, no squeals")),
    "raider-1": dict(name="약탈병 1 (거친 바리톤)", male=True, desc=(
        "a rough Korean male raider soldier in his thirties, gruff baritone, coarse and aggressive, barking from the chest on a medieval battlefield")),
    "raider-2": dict(name="약탈병 2 (날카로운 테너)", male=True, desc=(
        "a wiry young Korean male bandit foot soldier in his early twenties, raspy higher tenor, nervy and wild, shrill yelps and snarls")),
    "raider-3": dict(name="약탈병 3 (쉰 베이스)", male=True, desc=(
        "a hulking Korean male veteran raider in his forties, very deep hoarse bass, slow heavy grunts, gravelly throat")),
    "armored": dict(name="철갑병", male=True, desc=(
        "a massive Korean male heavy-armored soldier speaking from inside a closed iron helmet, deep slow booming bass-baritone, "
        "muffled and resonant, emotionless and implacable")),
    "mace": dict(name="철퇴병", male=True, desc=(
        "a brutal Korean male flail-wielding brute in his thirties, thick gravelly baritone, wild and savage, mean laughing growls, heavy breathing")),
    "houndmaster": dict(name="사냥개 조련사", male=True, desc=(
        "a lean Korean male houndmaster in his thirties, sharp nasal mid tenor, quick cruel commanding barks, sneering")),
    "tower": dict(name="탑방패 대장", male=True, desc=(
        "a disciplined Korean male shield-wall captain in his forties, strong commanding baritone, clipped military orders, loud parade-ground authority")),
    "gunner": dict(name="포격 기술자", male=True, desc=(
        "a twitchy Korean male siege gunner in his thirties, dry raspy tenor, quick excitable speech, manic cackling energy")),
    "breaker": dict(name="성문 파쇄자", male=True, desc=(
        "a gigantic Korean male brute warlord, an enormous gate-smashing giant, extremely deep slow rumbling bass, heavy chest resonance, "
        "each word dragged out and crushing, growling breath")),
    "stalker": dict(name="쌍검 추적자", male=True, desc=(
        "a cold masked Korean male duelist in his thirties, quiet low tenor slightly muffled behind a cloth mask, calm, icy and minimal, "
        "speaks softly with lethal precision, sharp short exhalations when striking")),
}

# reference lines: spoken 5-7 s, become the provisional reference of each speaker
REF_LINES = {
    "hero": ("아직 안 쓰러져. 한 놈도 이 문은 못 지나간다. 길을 열어라!",
             "low, firm and steady for the first two sentences, then a strong commanding shout on the last one"),
    "raider-1": ("저 창잡이 하나 때문에 성문을 못 넘는다고? 다 같이 밀어붙여!",
                 "scornful and angry, ending in a loud barked order"),
    "raider-2": ("히히, 저기 있다! 먼저 잡는 놈이 저 창을 갖는 거다!",
                 "excited, greedy and shrill, laughing at the start"),
    "raider-3": ("서두르지 마라. 지쳐 쓰러질 때까지 둘러싸고 기다린다.",
                 "slow, low and menacing, almost growled"),
    "armored": ("이 길은 막혔다. 한 걸음도, 더는, 지나갈 수 없다.",
                "slow, flat and booming, heavy pauses between phrases"),
    "mace": ("흐하하! 머리통부터 으깨 주마! 도망쳐 봐라, 꼬마야!",
             "savage laugh first, then a gleeful threatening roar"),
    "houndmaster": ("냄새를 맡았다, 얘들아. 오늘 사냥감은 저 창잡이다.",
                    "sneering, quick and cruel, hissing the last word"),
    "tower": ("방패 세워! 대열 유지! 한 발씩, 천천히 밀어라!",
              "loud clipped military commands, steady rhythm"),
    "gunner": ("포 장전 완료! 거리 좋고, 바람 좋고, 크흐흐, 발사 준비!",
               "fast, manic and gleeful, a short cackle in the middle"),
    "breaker": ("작은 것. 성문도, 너도, 똑같이 부서진다.",
                "extremely slow and deep, every word dragged out and crushing"),
    "stalker": ("늦었군. 소리 내지 마라. 금방 끝난다.",
                "quiet, cold and unhurried, almost a murmur, no emotion"),
}

# ---------------------------------------------------------------- production cues
# (cue id, speaker, takes:[(korean text, delivery, n expected segments, seconds or None)], words?)
# n>1 means a packed take: several separated efforts in one generation, sliced at silences later.
GAP = "with a clear one-second silence between each one"
HERO = [
    ("hero-light", [("핫!  하앗!  흡!  야압!", f"four separate short sharp spear-thrust exertion grunts from the gut, light and quick, each a little different, {GAP}", 4, 6.0),
                    ("하!  츠앗!  흣!  핫!", f"four separate short light attack exhalations, quick and controlled, each different, {GAP}", 4, 6.0)], False),
    ("hero-smash", [("하아앗!  타앗!", f"two separate strong heavy kiai shouts with full body weight, powerful and sharp, {GAP}", 2, 5.05),
                    ("이야아앗!  흐읍, 하아!", f"two separate strong heavy-strike kiai shouts, forceful, {GAP}", 2, 5.05)], False),
    ("hero-whirl", [("하아아아아아아앗!", "one long sustained battle yell held steadily for about two seconds while spinning a spear, steady pitch, no break", 1, 5.05),
                    ("우아아아아아아아!", "one long sustained fierce yell held for about two seconds, even intensity, like a continuous spinning attack", 1, 5.05)], False),
    ("hero-fury", [("하아아아앗!", "the single biggest, most explosive charging battle shout, full power, raw and fierce", 1, 5.05),
                   ("비켜어어어!", "one explosive furious charging scream, maximum power, raw", 1, 5.05),
                   ("끝이다아아!", "one huge furious all-out shout, maximum intensity", 1, 5.05)], True),
    ("hero-roll", [("흡!  후읍!", f"two separate quick sharp breaths taken while rolling on the ground, short and breathy, no voice tone, {GAP}", 2, 5.05)], False),
    ("hero-hurt", [("윽!  큭!  아윽!  읏!", f"four separate short pained grunts from being struck, gritted teeth, each different, {GAP}", 4, 6.0)], False),
    ("hero-down", [("크아악!  으아윽!", f"two separate pained cries of being knocked to the ground, heavy impact, {GAP}", 2, 5.05)], False),
    ("hero-death", [("아... 아직... 은...", "a weak dying breath with a fading voice, trailing off into silence", 1, 5.05),
                    ("크윽... 하아...", "a final pained groan fading into a last exhale, collapsing", 1, 5.05)], True),
    ("hero-awaken", [("타올라라!", "a fierce low roar of awakening dark power, intense and commanding, rising at the end", 1, 5.05),
                     ("전부 태워 버린다!", "a burning, furious declaration as black flames erupt, intense and powerful", 1, 5.05)], True),
    ("hero-blood", [("그르르르으으...", "one low feral growl through clenched teeth, dangerous and controlled, rising slightly", 1, 5.05)], False),
    ("hero-victory", [("끝났다.", "quiet, out of breath but firm, a calm victory after a hard fight", 1, 5.05),
                      ("다음은 누구냐.", "low, tired, defiant, daring the next enemy", 1, 5.05)], True),
    ("hero-pant", [("하아... 하아... 하아...", "exhausted heavy panting, completely out of breath, no words", 1, 5.05),
                   ("허억... 허억... 후우...", "exhausted ragged breathing after running out of stamina, no words", 1, 5.05)], False),
    ("hero-line", [("길을 열어라!", "a sharp commanding battle shout", 1, 5.05),
                   ("아직 안 쓰러져!", "gritted teeth, defiant, refusing to fall", 1, 5.05),
                   ("덤벼!", "a fierce one-word challenge, loud", 1, 5.05),
                   ("여기서 끝낸다!", "determined, strong, ending the fight", 1, 5.05),
                   ("한 놈도 못 지나간다!", "a fierce vow shouted at a horde", 1, 5.05),
                   ("더 와 봐!", "taunting, breathless but fierce", 1, 5.05)], True),
]

RAIDER = [
    ("raider-attack", [("raider-1", "흐압!  으랴!", f"two separate rough attack grunts swinging an axe, {GAP}", 2, 5.05),
                       ("raider-2", "이얍!  캬앗!", f"two separate shrill quick attack yells, {GAP}", 2, 5.05),
                       ("raider-3", "흐읍!  우웁!", f"two separate deep heavy attack grunts, {GAP}", 2, 5.05)], False),
    ("raider-hurt", [("raider-1", "윽!  커억!", f"two separate short pained grunts from being hit, {GAP}", 2, 5.05),
                     ("raider-2", "으악!  끽!", f"two separate short yelps of pain, {GAP}", 2, 5.05),
                     ("raider-3", "끄윽!  우억!", f"two separate deep pained grunts, {GAP}", 2, 5.05)], False),
    ("raider-death", [("raider-1", "크아악!  으억!  커헉!", f"three separate short death cries, cut off abruptly, not gory, {GAP}", 3, 5.5),
                      ("raider-2", "으아악!  끄악!  히익!", f"three separate short shrill death cries, cut off abruptly, {GAP}", 3, 5.5),
                      ("raider-3", "우워억!  크흑!", f"two separate deep death groans, cut off abruptly, {GAP}", 2, 5.05)], False),
    ("raider-charge", [("raider-1", "우와아아!", "one loud charging yell running forward", 1, 5.05),
                       ("raider-2", "죽여어어!", "one shrill wild charging scream", 1, 5.05),
                       ("raider-3", "우오오오!", "one deep bellowing charge yell", 1, 5.05),
                       ("raider-1", "덤벼라아!", "one loud aggressive charging shout", 1, 5.05)], True),
    ("raider-taunt", [("raider-1", "저 창잡이 잡아!", "a loud barked order to the others", 1, 5.05),
                      ("raider-2", "포위해! 포위해!", "an excited shrill shout", 1, 5.05),
                      ("raider-3", "밀어붙여!", "a deep commanding roar", 1, 5.05),
                      ("raider-1", "한꺼번에 덤벼!", "a scornful shouted order", 1, 5.05)], True),
]

MINI = {
    "armored": dict(entrance=("지나갈 수 없다.", "slow, flat, booming and implacable"),
                    attack=[("흐읍!  우웁!", f"two separate deep heavy attack grunts from inside a helmet, {GAP}", 2)],
                    hurt=("크윽!", "one short deep muffled grunt of pain"),
                    death=("크어어억...", "one deep muffled dying groan, heavy collapse")),
    "mace": dict(entrance=("으깨 주마!", "a savage gleeful roar"),
                 attack=[("흐랴아!  우랴앗!", f"two separate savage swinging yells, {GAP}", 2)],
                 hurt=("크억!", "one short angry grunt of pain"),
                 death=("크아아악!", "one loud savage death cry cut off")),
    "houndmaster": dict(entrance=("냄새를 맡았다, 얘들아.", "sneering, cruel and quick"),
                        attack=[("흣!  챠앗!", f"two separate sharp whip-crack exertions, {GAP}", 2)],
                        hurt=("윽!", "one short sharp pained hiss"),
                        death=("으아악!", "one sharp death cry cut off"),
                        command=("물어!", "one sharp loud command to attack dogs, barked")),
    "tower": dict(entrance=("방패 세워! 전진!", "loud clipped military commands"),
                  attack=[("흐압!  하압!", f"two separate disciplined forceful shield-bash grunts, {GAP}", 2)],
                  hurt=("크윽!", "one short controlled grunt of pain"),
                  death=("크흐윽...", "one strained dying groan")),
    "gunner": dict(entrance=("포 장전 완료!", "fast, manic and gleeful"),
                   attack=[("크흐흐!  이얍!", f"a short manic cackle and then a separate quick throwing yell, {GAP}", 2)],
                   hurt=("으악!", "one short shrill yelp of pain"),
                   death=("끄아악!", "one shrill death cry cut off"),
                   fire=("발사!", "one loud excited firing command")),
}

BOSS = {
    "breaker": dict(entrance=("작은 것. 부서져라.", "extremely slow and deep, crushing"),
                    attack=[("흐우우웁!  크아아!  우워!", f"three separate huge deep heavy-swing grunts, {GAP}", 3)],
                    phase=("크아아아아아!", "one enormous furious roar, deep and long, rage"),
                    stagger=("크윽!", "one deep heavy grunt as armour cracks, surprised"),
                    death=("크어어어어...", "one long deep dying groan, a giant collapsing")),
    "stalker": dict(entrance=("늦었군.", "quiet, cold, almost a murmur"),
                    attack=[("핫!  흣!  츠읍!", f"three separate very short sharp exhalations while striking with blades, {GAP}", 3)],
                    phase=("하아아앗!", "one sharp cold piercing shout, the first loud sound he makes"),
                    stagger=("큭.", "one short surprised clipped grunt"),
                    death=("이걸로... 됐다.", "a quiet final whisper, cold, fading")),
}

# ---------------------------------------------------------------- non-speech prompts
BEAST_BASE = ("a single enormous horned war beast, a six-meter armored bull-like monster with a huge chest, "
              "so its voice is extremely deep, heavy and cavernous")
BEAST = {
    "behemoth-roar": [("lets out one long, deep, terrifying roar that shakes the air, then falls silent", 3)],
    "behemoth-charge": [("snorts hard twice and then bellows one furious deep charging bellow as it starts to run", 2)],
    "behemoth-hurt": [("gives one short deep pained grunt and an angry snort", 2)],
    "behemoth-death": [("lets out one long deep dying groan that fades into heavy last breaths", 1)],
}

MUSIC = {
    "prepare": "A slow, sparse, melancholic dark medieval instrumental at dusk: low cello drone, distant solo frame drum heartbeat, "
               "a lonely bowed fiddle motif, quiet and cold, around 70 BPM. Instrumental only, no vocals, no choir.",
    "battle": "Driving dark medieval war music: pounding taiko-like war drums and frame drums in a steady 120 BPM march rhythm, "
              "aggressive low string ostinato, cello and double bass, brass stabs, relentless forward momentum. Instrumental only, no vocals, no choir.",
    "mini": "Rising-tension dark medieval battle music, 125 BPM: urgent war drums, tremolo low strings climbing, snare rolls, "
            "dissonant brass swells, building pressure. Instrumental only, no vocals, no choir.",
    "boss": "Heavy, slow, crushing dark medieval boss battle music, 90 BPM: massive deep war drums on every beat, distorted low brass, "
            "grinding cellos and double basses, ominous and weighty. Instrumental only, no vocals, no choir.",
    "duel": "Tense stripped-down dark duel music, 100 BPM: a single frame drum pulse, sparse plucked low strings, "
            "a thin high violin tremolo, lots of space, cold and dangerous. Instrumental only, no vocals, no choir.",
}
STINGERS = {
    "stinger-boss": "A short dark orchestral boss-entrance sting: one huge war drum hit, a deep low brass blast and a rising string swell, then a ringing tail. About three seconds, then silence. Instrumental only.",
    "stinger-victory": "A short triumphant but weary dark medieval victory sting: war drum roll into a bold low brass chord with strings, then a ringing tail. About four seconds, then silence. Instrumental only.",
    "stinger-defeat": "A short sorrowful defeat sting: a low descending cello phrase over a soft deep drum, fading out. About four seconds, then silence. Instrumental only.",
}


# ---------------------------------------------------------------- prompt builders
def frames_for(sec):
    sec = max(5.05, min(17.4, sec))
    return 17 * math.ceil((sec * 24 - 5) / 17) + 5


def auto_sec(text):
    return len(text.replace(" ", "")) / 5.4 + 1.0


def seed_of(key):
    return int(hashlib.sha256(key.encode()).hexdigest()[:8], 16)


def speech_prompt(sp, delivery, text, ref):
    s = SPEAKERS[sp]
    match = ""
    if ref:
        match = " Match the same speaker, voice placement" + ("" if s["male"] else " and youthful delivery") + " of <Audio 1>."
    return (f"integrated_multimodal_description: [Shot 1] One off-screen native Korean speaker (S1), {s['desc']}. "
            f"Natural Korean dramatic voice acting.{match} Speak only the new script. Delivery: {delivery}. "
            f"Speak only the dialogue in the tags, exactly once. Start promptly and finish every syllable. "
            f"Leave a brief quiet beat after the last syllable. <d>[Korean] {text} </d>\n"
            "overall_soundscape: One dry close-miked studio voice. Silence underneath, no additional voices, environmental sounds, music, or audible effects.\n"
            "non_diegetic_music: N/A")


def crowd_prompt(text, delivery):
    return ("integrated_multimodal_description: [Shot 1] Off-screen, a band of about ten rough Korean male raider soldiers shout together "
            f"at the same time as a wave of attackers arrives on a medieval battlefield. Many overlapping male voices. Delivery: {delivery}. "
            f"<d>[Korean] {text} </d>\n"
            "overall_soundscape: A dry close crowd of male voices shouting together. No weapons, no footsteps, no environmental sounds, no music.\n"
            "non_diegetic_music: N/A")


def beast_prompt(action):
    return (f"integrated_multimodal_description: [Shot 1] Off-screen, {BEAST_BASE}, {action}. No humans, no speech, no words.\n"
            "overall_soundscape: One dry close-miked enormous animal vocalisation, very low and powerful. Silence underneath, "
            "no other animals, no footsteps, no environmental sounds, no music.\n"
            "non_diegetic_music: N/A")


def whistle_prompt():
    return ("integrated_multimodal_description: [Shot 1] Off-screen, one Korean man gives a single sharp, loud two-tone finger whistle "
            "to call his hunting dogs. No speech, no words.\n"
            "overall_soundscape: One dry close-miked human whistle, short and piercing. Silence underneath, no dogs, no environmental sounds, no music.\n"
            "non_diegetic_music: N/A")


def music_prompt(desc):
    return ("integrated_multimodal_description: [Shot 1] A dark, empty, still screen. No people, no speech, no singing, no sound effects. "
            "Only the instrumental film score plays continuously from start to end.\n"
            "overall_soundscape: Silence. No environmental sounds, no voices.\n"
            f"non_diegetic_music: {desc}")


def job(jid, prompt, sec, ref=None, **kw):
    return dict(id=jid, prompt=prompt, frames=frames_for(sec) if sec <= 17.4 else 17 * math.ceil((sec * 24 - 5) / 17) + 5,
                seed=seed_of(jid), ref=ref, **kw)


# ---------------------------------------------------------------- stages
def stage1():
    out = []
    for cand in ("hero-a", "hero-b", "hero-c"):
        text, deliv = REF_LINES["hero"]
        for s in (1, 2):
            out.append(job(f"s1-{cand}-ref-{s}", speech_prompt(cand, deliv, text, False), auto_sec(text) + 0.6))
        out.append(job(f"s1-{cand}-efforts", speech_prompt(cand, f"four separate spear-fight exertion shouts, the last one the strongest, {GAP}",
                                                         "핫!  하앗!  윽!  하아아앗!", False), 6.5))
    for sp in ("raider-1", "raider-2", "raider-3", "armored", "mace", "houndmaster", "tower", "gunner", "breaker", "stalker"):
        text, deliv = REF_LINES[sp]
        out.append(job(f"s1-{sp}-ref-1", speech_prompt(sp, deliv, text, False), auto_sec(text) + 0.6))
    out.append(job("s1-behemoth-roar-test", beast_prompt(BEAST["behemoth-roar"][0][0]), 5.05))
    out.append(job("s1-music-battle-test20", music_prompt(MUSIC["battle"]), 20.0))
    out.append(job("s1-music-battle-test64", music_prompt(MUSIC["battle"]), 64.0, ctx=362, ctx_overlap=107))
    return out


def ref_path(sp):
    return f"refs/{sp}.wav"


def stage2(hero="hero-a"):
    out = []
    for cue, takes, words in HERO:
        for i, (text, deliv, n, sec) in enumerate(takes, 1):
            out.append(job(f"{cue}-t{i}", speech_prompt(hero, deliv, text, True), sec, ref=ref_path("hero"),
                           cue=cue, speaker="hero", text=text if words else None, segments=n))
    for cue, takes, words in RAIDER:
        for i, (sp, text, deliv, n, sec) in enumerate(takes, 1):
            out.append(job(f"{cue}-t{i}", speech_prompt(sp, deliv, text, True), sec, ref=ref_path(sp),
                           cue=cue, speaker=sp, text=text if words else None, segments=n))
    for i, (text, deliv) in enumerate([("우와아아아! 죽여라아!", "a loud ragged war cry rising as they charge, everyone yelling at once"),
                                       ("와아아아아아!", "a huge chaotic battle roar from many throats at once"),
                                       ("밀어붙여라아! 우와아아!", "a ragged shouted order answered by a roaring crowd")], 1):
        out.append(job(f"raider-warcry-t{i}", crowd_prompt(text, deliv), 5.05, cue="raider-warcry", speaker="crowd", text=None, segments=1))
    for k, d in MINI.items():
        cid = f"mini-{k}"
        t, dl = d["entrance"]; out.append(job(f"{cid}-entrance-t1", speech_prompt(k, dl, t, True), 5.05, ref=ref_path(k), cue=f"{cid}-entrance", speaker=k, text=t, segments=1))
        for i, (t, dl, n) in enumerate(d["attack"], 1):
            out.append(job(f"{cid}-attack-t{i}", speech_prompt(k, dl, t, True), 5.05, ref=ref_path(k), cue=f"{cid}-attack", speaker=k, text=None, segments=n))
        for key in ("hurt", "death"):
            t, dl = d[key]; out.append(job(f"{cid}-{key}-t1", speech_prompt(k, dl, t, True), 5.05, ref=ref_path(k), cue=f"{cid}-{key}", speaker=k, text=None, segments=1))
        if "command" in d:
            t, dl = d["command"]; out.append(job(f"{cid}-command-t1", speech_prompt(k, dl, t, True), 5.05, ref=ref_path(k), cue=f"{cid}-command", speaker=k, text=t, segments=1))
            out.append(job(f"{cid}-whistle-t1", whistle_prompt(), 5.05, cue=f"{cid}-whistle", speaker="whistle", text=None, segments=1))
        if "fire" in d:
            t, dl = d["fire"]; out.append(job(f"{cid}-fire-t1", speech_prompt(k, dl, t, True), 5.05, ref=ref_path(k), cue=f"{cid}-fire", speaker=k, text=t, segments=1))
    for k, d in BOSS.items():
        cid = f"boss-{k}"
        t, dl = d["entrance"]; out.append(job(f"{cid}-entrance-t1", speech_prompt(k, dl, t, True), 5.05, ref=ref_path(k), cue=f"{cid}-entrance", speaker=k, text=t, segments=1))
        for i, (t, dl, n) in enumerate(d["attack"], 1):
            out.append(job(f"{cid}-attack-t{i}", speech_prompt(k, dl, t, True), 5.5, ref=ref_path(k), cue=f"{cid}-attack", speaker=k, text=None, segments=n))
        for key in ("phase", "stagger", "death"):
            t, dl = d[key]; words = key == "death" and k == "stalker"
            out.append(job(f"{cid}-{key}-t1", speech_prompt(k, dl, t, True), 5.05, ref=ref_path(k), cue=f"{cid}-{key}", speaker=k, text=t if words else None, segments=1))
    for cue, takes in BEAST.items():
        for i, (action, n) in enumerate(takes, 1):
            out.append(job(f"boss-{cue}-t{i}", beast_prompt(action), 5.05, cue=f"boss-{cue}", speaker="beast", text=None, segments=n))
            out.append(job(f"boss-{cue}-t{i}b", beast_prompt(action), 5.05, cue=f"boss-{cue}", speaker="beast", text=None, segments=n))
    return out


def music_stage(sec=80.0):
    out = []
    for k, desc in MUSIC.items():
        cands = ("a", "b") if k in ("battle", "boss") else ("a",)
        for c in cands:
            out.append(job(f"music-{k}-{c}", music_prompt(desc), sec, ctx=362, ctx_overlap=107, cue=f"music-{k}"))
    for k, desc in STINGERS.items():
        out.append(job(f"{k}-t1", music_prompt(desc), 6.0, cue=k))
    return out


# ---------------------------------------------------------------- stage 3: packed re-takes
# H3 never makes less than 5.05 s; with a reference voice, a single short line gets the remaining time filled with
# invented speech in the reference style (seen in stage 2). Every cue below is therefore packed: several variants in
# one take, separated by long silences, then sliced. min_gap is the silence (s) that separates items.
GAP2 = "with a clear one-and-a-half-second silence between each one"
S3 = [
    # (job id, speaker, cue, text, delivery, segments, seconds, words?)
    ("s3-hero-fury-a", "hero", "hero-fury", "하아아아앗!  비켜어어어!  끝이다아아!", f"three separate explosive charging battle shouts, each the biggest possible, raw and fierce, {GAP2}", 3, 7.5, True),
    ("s3-hero-fury-b", "hero", "hero-fury", "이야아아앗!  가아아아앗!  하아아앗!", f"three separate explosive all-out charging screams at maximum power, {GAP2}", 3, 7.5, False),
    ("s3-hero-whirl-a", "hero", "hero-whirl", "하아아아아아아앗!  우아아아아아아아!", f"two separate long sustained battle yells, each held steadily for about two seconds while spinning a spear, {GAP2}", 2, 7.5, False),
    ("s3-hero-death-a", "hero", "hero-death", "크아아아악!  으으으윽...", f"two separate death sounds: first a sharp final scream, then a long weak dying groan fading out, {GAP2}", 2, 6.5, False),
    ("s3-hero-death-b", "hero", "hero-death", "아아악!  하아아...", f"two separate death sounds: a choked final cry, then a last fading exhale, {GAP2}", 2, 6.0, False),
    ("s3-hero-awaken-a", "hero", "hero-awaken", "타올라라!  전부 태워 버린다!", f"two separate fierce awakening shouts as dark power erupts, intense and commanding, {GAP2}", 2, 6.5, True),
    ("s3-hero-awaken-b", "hero", "hero-awaken", "타올라라!  전부 태워 버린다!", f"two separate low, burning, furious declarations rising in power, {GAP2}", 2, 6.5, True),
    ("s3-hero-blood-a", "hero", "hero-blood", "그르르르르르...  크르르르르르...", f"two separate low feral growls through clenched teeth, dangerous and controlled, each about two seconds, {GAP2}", 2, 7.0, False),
    ("s3-hero-victory-a", "hero", "hero-victory", "끝났다.  다음은 누구냐.", f"two separate quiet lines, out of breath but firm and defiant after a hard fight, {GAP2}", 2, 6.0, True),
    ("s3-hero-victory-b", "hero", "hero-victory", "끝났다.  다음은 누구냐.", f"two separate low tired victory lines, calm and cold, {GAP2}", 2, 6.0, True),
    ("s3-hero-pant-a", "hero", "hero-pant", "하아... 하아... 하아...  허억... 허억... 후우...", f"two separate bouts of exhausted heavy panting, completely out of breath, no words, {GAP2}", 2, 8.0, False),
    ("s3-hero-line-a", "hero", "hero-line", "길을 열어라!  아직 안 쓰러져!  덤벼!", f"three separate short battle shouts: a commanding order, a defiant refusal through gritted teeth, a loud one-word challenge, {GAP2}", 3, 8.0, True),
    ("s3-hero-line-b", "hero", "hero-line", "여기서 끝낸다!  한 놈도 못 지나간다!  더 와 봐!", f"three separate short battle shouts: determined, a fierce vow, then a breathless taunt, {GAP2}", 3, 8.5, True),
    ("s3-hero-line-c", "hero", "hero-line", "길을 열어라!  여기서 끝낸다!  덤벼!", f"three separate fierce battle shouts, {GAP2}", 3, 7.5, True),
    ("s3-raider-charge-1", "raider-1", "raider-charge", "우와아아아!  덤벼라아아!", f"two separate loud charging yells running forward, {GAP2}", 2, 6.0, False),
    ("s3-raider-charge-2", "raider-2", "raider-charge", "죽여어어어!  끼야아아아!", f"two separate shrill wild charging screams, {GAP2}", 2, 6.0, False),
    ("s3-raider-charge-3", "raider-3", "raider-charge", "우오오오오!  크아아아아!", f"two separate deep bellowing charge yells, {GAP2}", 2, 6.0, False),
    ("s3-raider-taunt-1", "raider-1", "raider-taunt", "저 창잡이 잡아!  한꺼번에 덤벼!", f"two separate loud barked orders to the other soldiers, {GAP2}", 2, 6.5, True),
    ("s3-raider-taunt-2", "raider-2", "raider-taunt", "포위해, 포위해!  저기다 저기!", f"two separate excited shrill shouts, {GAP2}", 2, 6.0, True),
    ("s3-raider-taunt-3", "raider-3", "raider-taunt", "밀어붙여!  천천히 조여라!", f"two separate deep commanding roars, {GAP2}", 2, 6.0, True),
]
MINI3 = {
    "armored": ("지나갈 수 없다.  크윽!  크어어억...", "first says the line slowly, flat and booming; then one short deep muffled grunt of pain; then one long deep dying groan", 3, ["지나갈 수 없다.", None, None], ["entrance", "hurt", "death"]),
    "mace": ("으깨 주마!  크억!  크아아아악!", "first a savage gleeful threatening roar of the line; then one short angry grunt of pain; then one loud savage death cry", 3, ["으깨 주마!", None, None], ["entrance", "hurt", "death"]),
    "houndmaster": ("냄새를 맡았다 얘들아.  물어!  윽!  으아악!", "first a sneering cruel line; then one sharp loud barked command to attack dogs; then one short pained hiss; then one sharp death cry", 4, ["냄새를 맡았다, 얘들아.", "물어!", None, None], ["entrance", "command", "hurt", "death"]),
    "tower": ("대열 맞춰 전진!  크윽!  크흐윽...", "first a loud clipped military command; then one short controlled grunt of pain; then one strained dying groan", 3, ["대열 맞춰 전진!", None, None], ["entrance", "hurt", "death"]),
    "gunner": ("포 장전 완료!  발사!  으악!  끄아악!", "first a fast manic gleeful report; then one loud excited firing command; then one short shrill yelp of pain; then one shrill death cry", 4, ["포 장전 완료!", "발사!", None, None], ["entrance", "fire", "hurt", "death"]),
}
BOSS3 = {
    "breaker": ("모조리 부숴 주마.  크아아아아아!  크윽!  크어어어어...", "first the line, extremely slow, deep and crushing; then one enormous long furious roar; then one deep heavy grunt of surprise as armour cracks; then one long deep dying groan of a collapsing giant", 4, ["모조리 부숴 주마.", None, None, None], ["entrance", "phase", "stagger", "death"]),
    "stalker": ("늦었군.  하아아앗!  큭.  이걸로 됐다.", "first a quiet cold murmur; then one sharp cold piercing shout; then one short clipped surprised grunt; then a quiet final whisper, fading", 4, ["늦었군.", None, None, "이걸로 됐다."], ["entrance", "phase", "stagger", "death"]),
}


def stage3(hero="hero-b"):
    out = []
    for jid, sp, cue, text, deliv, n, sec, words in S3:
        spk = hero if sp == "hero" else sp
        out.append(job(jid, speech_prompt(spk, deliv, text, True), sec, ref=ref_path(sp), cue=cue, speaker=sp,
                       text=text if words else None, segments=n, min_gap=0.45))
    for group, prefix in ((MINI3, "mini"), (BOSS3, "boss")):
        for k, (text, deliv, n, texts, kinds) in group.items():
            for t in ("a", "b"):
                out.append(job(f"s3-{prefix}-{k}-{t}", speech_prompt(k, deliv + f", {GAP2}", text, True), 8.0 if n == 4 else 7.0,
                               ref=ref_path(k), cue=None, multi=[f"{prefix}-{k}-{kind}" for kind in kinds], texts=texts,
                               speaker=k, segments=n, min_gap=0.45))
    return out


# ---------------------------------------------------------------- stage 4: single-type packed re-takes
# Mixed takes (line + grunt + death in one) mapped unreliably when one item was swallowed, so every remaining
# mini/boss non-verbal item and every missing line gets its own packed take of one kind.
S4 = [
    ("s4-hero-blood-a", "hero", "hero-blood", "그르르르르르...  크르르르르르...  흐르르르르...", f"three separate low animal-like growls in the throat, no words at all, teeth clenched, each about one and a half seconds, {GAP2}", 3, 8.0, False),
    ("s4-hero-blood-b", "hero", "hero-blood", "흐으으으읍...  그르르르르...", f"two separate deep feral snarling growls, no words, rising in tension, {GAP2}", 2, 6.5, False),
    ("s4-hero-hurt-a", "hero", "hero-hurt", "윽!  큭!  아윽!  읏!", f"four separate short pained grunts from being struck, gritted teeth, each different, {GAP2}", 4, 8.0, False),
    ("s4-hero-whirl-a", "hero", "hero-whirl", "하아아아아아아아아앗!  이야아아아아아아아앗!", f"two separate very long sustained battle yells, each held steadily for a full two and a half seconds without a break, {GAP2}", 2, 8.5, False),
    ("s4-raider-attack-2", "raider-2", "raider-attack", "이얍!  캬앗!  하앗!", f"three separate shrill quick attack yells, {GAP2}", 3, 6.5, False),
    ("s4-mini-gunner-entrance", "gunner", "mini-gunner-entrance", "포 장전 완료!  포 장전 완료!", f"two separate fast, manic, gleeful reports, {GAP2}", 2, 6.5, True),
    ("s4-mini-gunner-fire", "gunner", "mini-gunner-fire", "발사!  발사!  발사!", f"three separate loud excited firing commands, {GAP2}", 3, 6.5, True),
    ("s4-mini-houndmaster-command", "houndmaster", "mini-houndmaster-command", "물어!  물어!  물어!", f"three separate sharp loud barked commands to attack dogs, {GAP2}", 3, 6.5, True),
    ("s4-boss-breaker-entrance", "breaker", "boss-breaker-entrance", "모조리 부숴 주마.  모조리 부숴 주마.", f"two separate extremely slow, deep, crushing threats, {GAP2}", 2, 8.0, True),
    ("s4-boss-stalker-death", "stalker", "boss-stalker-death", "이걸로 됐다.  이걸로 됐다.", f"two separate quiet, cold, fading final whispers, {GAP2}", 2, 6.5, True),
]
for _k, _hurt, _death in (("armored", "크윽!  큭!  우윽!", "크어어어억...  크허어억..."),
                          ("mace", "크억!  컥!  크윽!", "크아아아악!  으아아아악!"),
                          ("houndmaster", "윽!  읏!  큭!", "으아악!  끄아악!"),
                          ("tower", "크윽!  윽!  큭!", "크흐윽...  크허억..."),
                          ("gunner", "으악!  아악!  윽!", "끄아악!  으아아악!"),
                          ("breaker", "크윽!  크흡!  크억!", "크어어어어어...  크허어어어..."),
                          ("stalker", "큭.  흡.  윽.", None)):
    _pre = "boss" if _k in ("breaker", "stalker") else "mini"
    _hk = "stagger" if _pre == "boss" else "hurt"
    _hd = ("three separate short deep grunts of surprise as armour cracks" if _pre == "boss" else "three separate short grunts of pain")
    S4.append((f"s4-{_pre}-{_k}-{_hk}", _k, f"{_pre}-{_k}-{_hk}", _hurt, f"{_hd}, {GAP2}", 3, 6.5, False))
    if _death:
        S4.append((f"s4-{_pre}-{_k}-death", _k, f"{_pre}-{_k}-death", _death, f"two separate dying cries, the second one long and fading, {GAP2}", 2, 7.0, False))
S4.append(("s4-boss-breaker-phase", "breaker", "boss-breaker-phase", "크아아아아아아!  우오오오오오오!", f"two separate enormous long furious roars, {GAP2}", 2, 8.0, False))
S4.append(("s4-boss-stalker-phase", "stalker", "boss-stalker-phase", "하아아앗!  하앗!", f"two separate sharp cold piercing shouts, {GAP2}", 2, 6.0, False))


def stage4(hero="hero-b"):
    out = []
    for jid, sp, cue, text, deliv, n, sec, words in S4:
        spk = hero if sp == "hero" else sp
        out.append(job(jid, speech_prompt(spk, deliv, text, True), sec, ref=ref_path(sp), cue=cue, speaker=sp,
                       text=text if words else None, segments=n, min_gap=0.45))
    return out


if __name__ == "__main__":
    import sys
    (AUDIO / "jobs").mkdir(parents=True, exist_ok=True)
    (AUDIO / "voice-design.json").write_text(json.dumps(
        {"speakers": SPEAKERS, "refLines": REF_LINES, "music": MUSIC, "stingers": STINGERS,
         "beast": BEAST_BASE, "status": "provisional - not in the voice registry; owner approval pending"},
        ensure_ascii=False, indent=1), encoding="utf8")
    hero = sys.argv[1] if len(sys.argv) > 1 else "hero-a"
    for name, js in (("stage1", stage1()), ("stage2", stage2(hero)), ("music", music_stage()), ("stage3", stage3(hero)), ("stage4", stage4(hero))):
        (AUDIO / "jobs" / f"{name}.json").write_text(json.dumps(js, ensure_ascii=False, indent=1), encoding="utf8")
        print(name, len(js))
