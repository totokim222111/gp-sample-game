"""Build audition/pick-data.js for the pick page (audition/pick.html) from the A1/A2 QA files.

Only the hero (지피짱) voice candidates and the sound effects are listed. Clips live in audition/clips;
A1 effect variants are copied there from public/assets/audio/sfx so the page also works from file://.
Run again whenever a round adds clips: python tools/pick_data.py
"""
import json
import shutil
from pathlib import Path

AUDIO = Path(__file__).resolve().parents[1]
ROOT = AUDIO.parents[1]
QA = AUDIO / 'qa'
OUT = AUDIO / 'audition'
CLIPS = OUT / 'clips'
SFX_PUBLIC = ROOT / 'public/assets/audio/sfx'

GROUPS = [('light', '평타 기합'), ('light2', '평타 기합 2'), ('heavy', '강공 · 퓨리'), ('hurt', '피격 · 비명'), ('skill', '구르기 · 기술 · 숨'), ('lines', '대사')]
# 2026-12-05: the user kept only the B and C tones; the other A1 voices are no longer offered.
DROPPED = {'A', 'D', 'E'}
A1_SUMMARY = {
    'A': '기존 등록 목소리(코치)로 전투 연기',
    'B': '16세 톤, 밝고 결연함',
    'C': '15세 톤, 높고 톡톡 튀는 말괄량이',
    'D': '17세 톤, 차분하지만 매서움 (낮게 나옴)',
    'E': '16세 톤, 조용하지만 끈질김, 살짝 허스키 (낮게 나옴)',
}
SFX_LABEL = {
    'swing': '창 휘두르기', 'hit': '적중', 'crit': '크리티컬', 'furyWind': '퓨리 기 모으기', 'fury': '퓨리 충격',
    'roll': '구르기', 'hurt': '주인공 피격', 'break': '상자 부서짐', 'pulse': '기운 파동', 'chargeStep': '돌격 발소리',
    'fuse': '도화선', 'explode': '폭발', 'drum': '북', 'shieldBlock': '방패 막기', 'blades': '쌍검 베기',
    'bladeReady': '칼 뽑기', 'parry': '패링', 'hoof': '짐승 발 구름', 'beastRoar': '짐승 포효', 'beastCrash': '짐승 충돌',
    'shieldBreak': '방패 깨짐', 'mortarBreak': '박격포 부서짐', 'mortarFire': '박격포 발사', 'houndWhistle': '사냥개 휘파람',
    'houndLeap': '사냥개 도약', 'blood': '혈기 해방', 'insight': '간파', 'awaken': '흑염 각성', 'loot': '아이템 획득',
}


def in_game():
    """Clip ids the game uses now, from the newest picks file (qa/picks-*.json)."""
    files = sorted(QA.glob('picks-*.json'))
    if not files:
        return set()
    picks = json.loads(files[-1].read_text(encoding='utf8'))
    ids = {i for v in picks.get('voice', {}).values() for i in v}
    ids |= {i for v in picks.get('sfx', {}).values() if isinstance(v, list) for i in v}
    return ids


def load(name):
    path = QA / name
    return json.loads(path.read_text(encoding='utf8')) if path.exists() else {}


def voice():
    candidates, clips = [], []
    meta = {'a2': load('a2-voice-meta.json'), 'a3': load('a3-voice-meta.json')}
    for round_, data in (('a1', load('a1-voice.json')), ('a2', load('a2-voice.json')), ('a3', load('a3-voice.json'))):
        for cand, groups in data.items():
            if round_ == 'a1' and cand in DROPPED:
                continue
            f0s = []
            for key, group in groups.items():
                for item in group.get('items', []):
                    if not item.get('file') or not (OUT / item['file']).exists():
                        continue
                    f0s.append(item.get('f0Hz') or 0)
                    clips.append({
                        'id': item['id'], 'cand': cand, 'round': round_, 'inGame': item['id'] in GAME, 'group': key, 'text': item['text'], 'file': item['file'],
                        'status': item.get('status', ''), 'f0': round(item.get('f0Hz') or 0),
                        'dur': round(item.get('duration') or 0, 2), 'heard': item.get('heard', ''),
                    })
            if not f0s:
                continue  # a round that produced no usable clip for this candidate
            summary = A1_SUMMARY.get(cand) if round_ == 'a1' else meta[round_].get(cand, {}).get('summary', '')
            voiced = sorted(f for f in f0s if f)
            candidates.append({'id': cand, 'round': round_, 'summary': summary or '',
                               'f0': round(voiced[len(voiced) // 2]) if voiced else 0})
    return {'groups': [{'key': k, 'label': v} for k, v in GROUPS], 'candidates': candidates, 'clips': clips}


def sfx():
    names, clips = [], []
    a1, a2 = load('a1-sfx.json'), load('a2-sfx.json')
    for name, label in SFX_LABEL.items():
        rng = (a2.get(name) or a1.get(name) or {}).get('legalDuration')
        names.append({'id': name, 'label': label, 'range': rng})
        for i, sel in enumerate((a1.get(name) or {}).get('selected', []), 1):
            # The game's public copies are renumbered once picks are applied; the encoded take is the stable source.
            src = AUDIO / 'work/a1/sfx-mp3' / f"{sel['id']}.mp3"
            dest = CLIPS / f'a1-sfx-{name}-{i}.mp3'
            if not dest.exists():
                if not src.exists():
                    continue
                shutil.copyfile(src, dest)
            clips.append({'id': sel['id'], 'name': name, 'round': 'a1', 'file': f'clips/{dest.name}',
                          'dur': round(sel.get('duration') or 0, 2), 'inGame': sel['id'] in GAME})
        for cand in (a2.get(name) or {}).get('candidates', []):
            if (OUT / cand['file']).exists():
                clips.append({'id': cand['id'], 'name': name, 'round': 'a2', 'file': cand['file'],
                              'dur': round(cand.get('duration') or 0, 2), 'inGame': False,
                              'trimmed': bool(cand.get('trimmed'))})
    return {'names': names, 'clips': clips}


GAME = set()


def main():
    global GAME
    GAME = in_game()
    CLIPS.mkdir(parents=True, exist_ok=True)
    data = {'voice': voice(), 'sfx': sfx()}
    js = '// Generated by art/audio/tools/pick_data.py. Do not edit by hand.\nwindow.PICK = ' + \
        json.dumps(data, ensure_ascii=False, indent=1) + ';\n'
    (OUT / 'pick-data.js').write_text(js, encoding='utf8')
    v, s = data['voice'], data['sfx']
    print(f"voice: {len(v['candidates'])} candidates, {len(v['clips'])} clips; sfx: {len(s['clips'])} clips over {len(s['names'])} names")


if __name__ == '__main__':
    main()
