"""Compose the two T3-A proof sheets from the CPU Blender renders."""
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ART = Path(__file__).resolve().parents[1]
WORK = ART / "out" / "t3a"
OUT = ART / "previews" / "t3a"
COLORS = {"background": "#242625", "text": "#f5f0e4", "muted": "#bdc0bb", "line": "#414540",
          "accent": "#dec096"}


def font(size, bold=False):
    return ImageFont.truetype(r"C:\Windows\Fonts\malgun" + ("bd" if bold else "") + ".ttf", size)


def note(draw, xy, content, size=20, fill="text", bold=False, anchor=None):
    draw.text(xy, content, font=font(size, bold), fill=COLORS[fill], anchor=anchor)


def geometry_report(name):
    family = "terrain" if name == "battlement" else "props"
    return json.loads((ART / "trellis" / family / "budget" / f"{name}.blender.json").read_text())


def put(image, name, x, y):
    with Image.open(WORK / f"{name}.png") as tile:
        image.paste(tile, (x, y))


def comparison():
    x_left, x_right = 28, 768
    image = Image.new("RGB", (1516, 2118), COLORS["background"])
    draw = ImageDraw.Draw(image)
    note(draw, (28, 23), "기물·흉벽 모델 비교", 37, bold=True)
    note(draw, (x_left, 91), "현재 게임 모델", 25, "muted", True)
    note(draw, (x_right, 91), "TRELLIS.2 축소·베이크", 25, "accent", True)
    y = 145
    for name, label in (("barrel", "나무통"), ("crate", "상자"), ("pillar", "돌기둥 한 마디"),
                        ("battlement", "흉벽 3칸")):
        report = geometry_report(name)
        draw.line((x_left,y-8,1488,y-8),fill=COLORS["line"],width=1)
        note(draw,(x_left,y),label,23,bold=True)
        per_unit = " / 칸" if name == "battlement" else ""
        for x, key, tris in ((x_left,"current",report["baseline"]["baseline_triangles"]),
                             (x_right,"trellis",report["budget"]["triangles"])):
            note(draw,(x+720,y+3),f"{tris:,} 삼각형{per_unit}",19,"muted",anchor="ra")
            put(image,f"{name}-{key}",x,y+37)
        y += 397
    note(draw,(x_left,y-3),"흉벽 이음매 · 위에서 본 보조 시점",21,"muted",True)
    for x,key in ((x_left,"current"),(x_right,"trellis")):
        put(image,f"battlement-{key}-seam",x,y+31)
    image.save(OUT / "props-compare.png", optimize=True)


def fracture():
    report = geometry_report("barrel")["fracture"]
    pieces = report["pieces"]
    with Image.open(WORK / "barrel-exploded.png") as render:
        image = Image.new("RGB",(render.width+56,render.height+140),COLORS["background"])
        image.paste(render,(28,110))
    draw = ImageDraw.Draw(image)
    note(draw,(28,19),"TRELLIS 나무통 파쇄",35,bold=True)
    tris = sum(piece["triangles"] for piece in pieces)
    note(draw,(28,72), f"조각 {len(pieces)}개  ·  닫힌 형상 {report['closed_pieces']}개  ·  총 {tris:,} 삼각형",
         22,"muted")
    note(draw,(1328,72),"밝은 목섬유 단면 · 어두운 내벽",20,"accent",anchor="ra")
    image.save(OUT / "barrel-fracture.png", optimize=True)


if __name__ == "__main__":
    comparison()
    fracture()
