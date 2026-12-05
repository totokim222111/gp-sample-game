"""Compose the turnaround, maximum joint bends and 1080p encounter."""
import json

from trellis_breaker_sheets import ART, DETAIL, FOREGROUND, LABEL, MUTED, board, panel

WORK = ART / 'out/t4c'
STUDIO = WORK / 'studio'
DEST = ART / 'previews/t4c'


def turnaround(model):
    classic, current = model['classic']['triangles'], model['trellis']['triangles']
    canvas, draw = board('뿔 달린 거수', 2224, 1778)
    panel(canvas, draw, ART / 'trellis/behemoth/images/concept.png', (576, 72), (1072, 488), '설정화 · 옆면과 3/4')
    draw.text((24, 609), f'기존 모델 · {classic:,} 삼각형', fill=FOREGROUND, font=LABEL)
    draw.text((24, 1185), f'TRELLIS 모델 · {current:,} 삼각형', fill=FOREGROUND, font=LABEL)
    views = [('side', '옆면'), ('front', '정면'), ('rear', '뒷면'), ('quarter', '3/4')]
    for i, (view, label) in enumerate(views):
        x = 24 + i * 548
        panel(canvas, draw, ART / f'previews/g5a/behemoth-{view}.png', (x, 643), (532, 480), label)
        panel(canvas, draw, STUDIO / f'{view}.png', (x, 1220), (532, 480), label)
    canvas.save(DEST / 'turnaround.png')


def joints(report):
    canvas, draw = board(f'최대 관절 굽힘 · {report["frames"]:,}개 자세', 2224, 2270)
    draw.text((820, 28), '이음이 보이도록 주변 갑주 일부를 숨긴 확대 컷', fill=MUTED, font=DETAIL)
    rows = [
        ('neck_head', '머리와 목'), ('neck_base', '목과 앞몸통'), ('waist_front', '앞몸통과 등허리'),
        ('waist_rear', '등허리와 엉덩이'), ('root_tail', '꼬리 뿌리'),
    ]
    for group, front, rear in (('base', '어깨', '엉덩이'), ('knee', '팔꿈치', '무릎'),
                                ('ankle', '발목', '발목'), ('hoof', '발굽', '발굽')):
        for end, place, label in (('front', '앞', front), ('rear', '뒤', rear)):
            for side, direction in (('l', '왼'), ('r', '오른')):
                kind = ('shoulder' if end == 'front' else 'hip') if group == 'base' else group
                rows.append((f'{kind}_{end}{side}', f'{direction} {place} {label}'))
    for i, (key, label) in enumerate(rows):
        position = (24 + i * 439, 77) if i < 5 else (24 + (i - 5) % 4 * 550, 392 + (i - 5) // 4 * 270)
        size = (427, 231) if i < 5 else (532, 196)
        record = report['maxima'][key]
        detail = f'{record["clip"]} {record["tick"]}틱 · {record["bendDegrees"]:.1f}°'
        panel(canvas, draw, STUDIO / f'{key}.png', position, size, label, detail)
    for i, (key, label) in enumerate((
        ('rush', '돌진'), ('stomp', '짓밟기'), ('kick', '뒷발차기'),
        ('bellow', '포효'), ('groggy', '그로기'), ('death', '사망'),
    )):
        panel(canvas, draw, STUDIO / f'{key}.png', (24 + i % 3 * 734, 1475 + i // 3 * 377), (716, 327), label)
    canvas.save(DEST / 'joints.png')


def game():
    canvas, draw = board('성문 앞의 전쟁 짐승 · 1080p', 1968, 3463)
    for i, (key, label) in enumerate((
        ('idle', '주인공과 마주 선 대기'), ('wind', '돌진 예고 · 앞발로 땅 긁기'),
        ('crash', '기둥 충돌 뒤 그로기'),
    )):
        panel(canvas, draw, WORK / 'game' / f'{key}.png', (24, 76 + i * 1123), (1920, 1080), label)
    canvas.save(DEST / 'game.png')


if __name__ == '__main__':
    DEST.mkdir(exist_ok=True, parents=True)
    turnaround(json.loads((WORK / 'model.json').read_text(encoding='utf8')))
    joints(json.loads((WORK / 'measurements.json').read_text(encoding='utf8'))['joints'])
    game()
