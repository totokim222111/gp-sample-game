"""Assemble the three delivery sheets from Blender and browser captures."""
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps

ART = Path(__file__).resolve().parents[1]
WORK = ART / 'out/t4a'
STUDIO = WORK / 'studio'
DEST = ART / 'previews/t4a'
BG, FOREGROUND, MUTED = '#1c1e20', '#eeeae1', '#bab9b3'
FONT = 'C:/Windows/Fonts/malgun.ttf'
TITLE = ImageFont.truetype(FONT, 36)
LABEL = ImageFont.truetype(FONT, 22)
DETAIL = ImageFont.truetype(FONT, 17)


def board(title, width, height):
    canvas = Image.new('RGB', (width, height), BG)
    draw = ImageDraw.Draw(canvas)
    draw.text((24, 16), title, fill=FOREGROUND, font=TITLE)
    return canvas, draw


def panel(canvas, draw, path, origin, size, label, detail=''):
    x, y = origin
    width, height = size
    with Image.open(path) as im:
        image = ImageOps.contain(im.convert('RGB'), size, Image.Resampling.LANCZOS)
    canvas.paste(image, (x + (width - image.width) // 2, y + (height - image.height) // 2))
    draw.text((x, y + height + 8), label, fill=FOREGROUND, font=LABEL)
    if detail:
        draw.text((x, y + height + 40), detail, fill=MUTED, font=DETAIL)


def turnaround(model):
    tris = model['trellis']['triangles']
    classic = model['classic']['triangles']
    size = (620, 620)
    canvas, draw = board(f'성문 파쇄자  ·  {tris:,} 삼각형', 1948, 1426)
    concept = ART / 'trellis/breaker/images/concept.png'
    before = ART / 'previews/g5a/breaker-quarter.png'
    cells = [(concept, '설정화'), (before, f'기존 3/4  ·  {classic:,} 삼각형'),
             (STUDIO / 'quarter.png', '새 모델 3/4'), (STUDIO / 'front.png', '정면'),
             (STUDIO / 'side.png', '옆면'), (STUDIO / 'rear.png', '뒷면')]
    for i, (path, label) in enumerate(cells):
        panel(canvas, draw, path, (24 + i % 3 * 640, 77 + i // 3 * 670), size, label)
    canvas.save(DEST / 'turnaround.png')


def joints(report):
    maxima = report['maxima']
    canvas, draw = board(f'최대 굽힘  ·  {report["frames"]:,}개 자세 검사', 2240, 1336)
    draw.text((805, 29), '이음부가 보이도록 주변 부품 일부 숨김', fill=MUTED, font=DETAIL)
    labels = [
        ('neck', '목'), ('waist_upper', '허리 위'), ('waist_lower', '허리 아래'),
        ('shoulder_r', '오른쪽 어깨'), ('shoulder_l', '왼쪽 어깨'),
        ('elbow_r', '오른쪽 팔꿈치'), ('elbow_l', '왼쪽 팔꿈치'),
        ('wrist_r', '오른쪽 손목'), ('wrist_l', '왼쪽 손목'),
        ('hip_r', '오른쪽 골반'), ('hip_l', '왼쪽 골반'),
        ('knee_r', '오른쪽 무릎'), ('knee_l', '왼쪽 무릎'),
        ('ankle_r', '오른쪽 발목'), ('ankle_l', '왼쪽 발목'),
    ]
    for i, (key, label) in enumerate(labels):
        record = maxima[key]
        detail = f'{record["clip"]} {record["tick"]}틱  ·  {record["bendDegrees"]:.1f}°'
        panel(canvas, draw, STUDIO / f'{key}.png', (24 + i % 5 * 442, 76 + i // 5 * 417),
              (424, 344), label, detail)
    canvas.save(DEST / 'joints.png')


def game():
    canvas, draw = board('성문 앞 결투  ·  1080p', 1968, 3463)
    for i, (key, label) in enumerate((('idle', '대기'), ('sweep', '횡베기'), ('fury', '퓨리  ·  슈퍼아머 파괴'))):
        panel(canvas, draw, WORK / 'game' / f'{key}.png', (24, 76 + i * 1123), (1920, 1080), label)
    canvas.save(DEST / 'game.png')


if __name__ == '__main__':
    DEST.mkdir(exist_ok=True, parents=True)
    turnaround(json.loads((WORK / 'model.json').read_text(encoding='utf8')))
    joints(json.loads((WORK / 'measurements.json').read_text(encoding='utf8'))['joints'])
    game()
