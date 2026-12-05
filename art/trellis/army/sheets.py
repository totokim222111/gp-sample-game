"""Label equal-size crops from the game renderer."""
from pathlib import Path
import json

from PIL import Image, ImageDraw, ImageFont

ART = Path(__file__).resolve().parents[2]
WORK = ART / 'out/t2a'
FONT = 'C:/Windows/Fonts/malgun.ttf'
LABELS = {'grunt': '졸개', 'shield': '방패병'}
VIEWS = {'front': '정면', 'quarter': '3/4', 'rear': '뒤'}
WIDTH, HEIGHT, SIDE, HEADER = 295, 510, 158, 75

atlas = json.loads((WORK / 'atlas.json').read_text('utf8'))
classic = json.loads((ART / 'previews/g4b/model.json').read_text('utf8'))
sheet = Image.new('RGB', (SIDE + WIDTH * 6 + 24, HEADER + (HEIGHT + 20) * 2), '#20282b')
draw = ImageDraw.Draw(sheet)
heading = ImageFont.truetype(FONT, 27)
label = ImageFont.truetype(FONT, 19)
small = ImageFont.truetype(FONT, 15)
for view_index, text in enumerate(VIEWS.values()):
    x = SIDE + 2 * WIDTH * view_index
    draw.text((x, 10), text, font=heading, fill='#f1e9da')
    for delta, title in enumerate(('기존', 'TRELLIS')):
        draw.text((x + delta*WIDTH, 44), title, font=label, fill='#c4cbc8')

for row, kind in enumerate(LABELS):
    y = HEADER + row * (HEIGHT + 20)
    draw.text((22, y + 11), LABELS[kind], font=heading, fill='#f1e9da')
    draw.text((22, y + 54), f"기존 {classic['triangles'][kind][0]:,}", font=small, fill='#d1d5d3')
    draw.text((22, y + 79), f"TRELLIS {atlas['meshes'][kind+'_near']:,}", font=small, fill='#d1d5d3')
    draw.text((22, y + 104), '삼각형 / 근거리', font=small, fill='#a4aeaa')
    for col, view in enumerate(VIEWS):
        for delta, variant in enumerate(('classic','trellis')):
            image = Image.open(WORK / f'views/{kind}-{variant}-{view}.png').convert('RGB')
            image = image.resize((WIDTH-10, HEIGHT), Image.Resampling.LANCZOS)
            sheet.paste(image, (SIDE+(col*2+delta)*WIDTH, y))

sheet.save(ART / 'previews/t2a/soldiers.png', optimize=True)
