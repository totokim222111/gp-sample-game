"""Make the four T1-B review sheets from measured shots."""
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps

ART = Path(__file__).resolve().parents[1]
WORK = ART / 'out/t1b'
DEST = ART / 'previews/t1b'
DEST.mkdir(parents=True, exist_ok=True)
BG, INK, SUBTLE = '#171c20', '#edf0ee', '#b2bec4'


def font(size, bold=False):
    names = ('C:/Windows/Fonts/malgunbd.ttf', '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc') if bold else (
        'C:/Windows/Fonts/malgun.ttf', '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc')
    return ImageFont.truetype(next((p for p in names if Path(p).exists()), 'DejaVuSans.ttf'), size)


def put(canvas, path, xy, size=None):
    with Image.open(path) as image:
        shot = image.convert('RGB')
        if size:
            shot = ImageOps.fit(shot, size, Image.Resampling.LANCZOS)
        canvas.paste(shot, xy)


def turnaround():
    model = json.loads((WORK / 'model.json').read_text('utf8'))
    width, height, pad = 2388, 821, 22
    sheet = Image.new('RGB', (width, height), BG)
    draw = ImageDraw.Draw(sheet)
    draw.text((pad, 17), '주인공 설정화와 조립 모델', font=font(33, True), fill=INK)
    draw.text((width-pad, 28), f'{model["triangles"]:,} 삼각형 · 2048² 아틀라스', anchor='ra', font=font(21), fill=SUBTLE)
    put(sheet, ART / 'trellis/hero/images/concept-medium.png', (pad, 74), (614, 674))
    draw.text((pad, 758), '중간형 설정화', font=font(21), fill=SUBTLE)
    for i, (name, label) in enumerate((('front','정면'),('side','옆'),('back','뒤'),('three-quarter','3/4'))):
        x = 659 + i * 426
        put(sheet, WORK / f'studio/{name}.png', (x,74))
        draw.text((x,758), label, font=font(21), fill=INK)
    sheet.save(DEST / 'turnaround.png')


def joints():
    data = json.loads((ART / 'trellis/hero/raw/measurements.json').read_text('utf8'))['t1b']['joints']
    labels = {'neck':'목','waist':'허리','shoulder':'어깨','elbow':'팔꿈치','wrist':'손목','hip':'고관절','knee':'무릎','ankle':'발목'}
    sheet = Image.new('RGB', (1798, 942), BG)
    draw = ImageDraw.Draw(sheet)
    draw.text((14, 13), '관절별 최대 굽힘', font=font(31, True), fill=INK)
    for i, (name, label) in enumerate(labels.items()):
        side, row = max(data[name].items(), key=lambda pair: pair[1]['bendDegrees'])
        x, y = 14 + (i % 4) * 448, 65 + (i // 4) * 431
        direction = {'l':' 왼쪽','r':' 오른쪽'}.get(side,'')
        gap = row['gapMeters'] * 1000
        put(sheet, WORK / f'studio/{name}.png', (x,y))
        draw.text((x,y+365), f'{label}{direction}  {row["bendDegrees"]:.1f}°', font=font(22,True), fill=INK)
        draw.text((x,y+394), f'{row["clip"]} · {row["tick"]}틱 · 틈 {gap:.1f} mm', font=font(18), fill=SUBTLE)
    sheet.save(DEST / 'joints.png')


def gameplay():
    data = json.loads((WORK / 'captures.json').read_text('utf8'))
    labels = {'idle':'대기','light4':'평타 4타','heavy2':'강2 회전','heavy3':'강3 8자','fury':'퓨리','roll':'구르기'}
    sheet = Image.new('RGB', (5808, 2292), BG)
    draw = ImageDraw.Draw(sheet)
    for i, (name, label) in enumerate(labels.items()):
        x, y = 12 + (i % 3) * 1932, 9 + (i // 3) * 1143
        draw.text((x+16,y+3), f'{label} · {data[name]["tick"]:g}틱', font=font(29, True), fill=INK)
        put(sheet, WORK / f'game/{name}.png', (x,y+49))
    sheet.save(DEST / 'game-actions.png')
    put_crowd = WORK / 'game/crowd.png'
    with Image.open(put_crowd) as image:
        image.save(DEST / 'game-crowd.png')


turnaround()
joints()
gameplay()
