"""Compose the Stalker turnaround, joint maxima and three in-game frames."""
import json

from trellis_breaker_sheets import ART, MUTED, DETAIL, board, panel

WORK = ART / 'out/t4b'
STUDIO = WORK / 'studio'
DEST = ART / 'previews/t4b'


def turnaround(model):
    previous, current = model['classic']['triangles'], model['trellis']['triangles']
    canvas, draw = board(f'쌍검 추적자  ·  기존 {previous:,} → 새 모델 {current:,} 삼각형', 2552, 1140)
    panel(canvas, draw, ART / 'trellis/stalker/images/concept.png', (24, 80), (480, 1008), '설정화')
    views = [('front', '정면'), ('side', '옆면'), ('rear', '뒷면'), ('quarter', '3/4')]
    for i, (view, label) in enumerate(views):
        x = 535 + i * 500
        panel(canvas, draw, ART / f'previews/g5a/stalker-{view}.png', (x, 80), (480, 480), f'기존 · {label}')
        panel(canvas, draw, STUDIO / f'{view}.png', (x, 608), (480, 480), f'새 모델 · {label}')
    canvas.save(DEST / 'turnaround.png')


def joints(report):
    canvas, draw = board(f'관절 최대 굽힘  ·  {report["frames"]:,}개 자세 검사', 2240, 1340)
    draw.text((860, 31), '이음이 보이도록 주변 부품 일부 숨김', fill=MUTED, font=DETAIL)
    rows = [
        ('neck', '목'), ('waist_upper', '허리 위'), ('waist_lower', '허리 아래'),
        ('shoulder_r', '오른쪽 어깨'), ('shoulder_l', '왼쪽 어깨'),
        ('elbow_r', '오른쪽 팔꿈치'), ('elbow_l', '왼쪽 팔꿈치'),
        ('wrist_r', '오른쪽 손목'), ('wrist_l', '왼쪽 손목'),
        ('hip_r', '오른쪽 골반'), ('hip_l', '왼쪽 골반'),
        ('knee_r', '오른쪽 무릎'), ('knee_l', '왼쪽 무릎'),
        ('ankle_r', '오른쪽 발목'), ('ankle_l', '왼쪽 발목'),
    ]
    for i, (key, label) in enumerate(rows):
        record = report['maxima'][key]
        detail = f'{record["clip"]} {record["tick"]}틱  ·  {record["bendDegrees"]:.1f}°'
        panel(canvas, draw, STUDIO / f'{key}.png', (24 + i % 5 * 442, 76 + i // 5 * 417),
              (424, 344), label, detail)
    canvas.save(DEST / 'joints.png')


def game():
    canvas, draw = board('성문 앞 결투  ·  1080p', 1968, 3463)
    cells = [('idle', '주인공과 마주 선 대기'), ('cuts', '3연 베기'),
             ('pass', '스쳐 베기 · 슈퍼아머 윤곽')]
    for i, (key, label) in enumerate(cells):
        panel(canvas, draw, WORK / 'game' / f'{key}.png', (24, 76 + i * 1123), (1920, 1080), label)
    canvas.save(DEST / 'game.png')


if __name__ == '__main__':
    DEST.mkdir(exist_ok=True, parents=True)
    turnaround(json.loads((WORK / 'model.json').read_text(encoding='utf8')))
    joints(json.loads((WORK / 'measurements.json').read_text(encoding='utf8'))['joints'])
    game()
