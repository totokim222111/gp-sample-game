"""Compose the three T3-B review PNGs from the Blender renders."""
import json

from PIL import Image, ImageDraw, ImageOps

from t3a_sheets import ART, COLORS, note

WORK = ART / "out" / "t3b"
OUT = ART / "previews" / "t3b"


def put(sheet, cut, x, y, size=None):
    with Image.open(WORK / f"{cut}.png") as tile:
        if size:
            tile = ImageOps.fit(tile, size, Image.Resampling.LANCZOS)
        sheet.paste(tile, (x,y))


def compare(title, file, items, tile, columns):
    tw, th = tile
    margin, gutter, split, row = 30, 38, 10, th+82
    group = tw*2+split
    groups = (len(items)+columns-1)//columns
    sheet = Image.new("RGB",(2*margin+columns*group+(columns-1)*gutter, 102+groups*row), COLORS["background"])
    draw = ImageDraw.Draw(sheet)
    note(draw,(margin,19),title,39,bold=True)
    for index,(key,label) in enumerate(items):
        with (ART/"trellis"/("terrain" if file=="decor" else "props")/"t3b"/f"{key}.json").open(
            encoding="utf-8"
        ) as stream:
            data = json.load(stream)
        col, line = index%columns, index//columns
        x, y = margin+col*(group+gutter),91+line*row
        draw.line((x,y-4,x+group,y-4),fill=COLORS["line"],width=1)
        note(draw,(x,y+4),label,25,bold=True)
        for i,(role,label,count) in enumerate((("current","현재",data["old_triangles"]),
                                              ("trellis","TRELLIS",data["new_triangles"]))):
            left = x+i*(tw+split)
            note(draw,(left,y+42),label,17,"muted" if not i else "accent",True)
            note(draw,(left+tw,y+42),f"{count:,} 삼각형",17,"muted",anchor="ra")
            put(sheet,f"{key}-{role}",left,y+67,tile)
    sheet.save(OUT/f"{file}.png",optimize=True)


def pillars():
    sheet = Image.new("RGB",(1454,1339),COLORS["background"])
    draw = ImageDraw.Draw(sheet)
    note(draw,(28,19),"돌기둥 파손 단계",38,bold=True)
    labels = ["멀쩡함","금감","파손"]
    for i,label in enumerate(labels):
        x = 28+i*474
        note(draw,(x,79),f"{i+1}  {label}",22,bold=True)
        put(sheet,f"pillar-stage-{i}",x,114,(450,617))
    note(draw,(28,746),"4  밑동 · 덩어리 · 들어 쓰는 토막",22,bold=True)
    note(draw,(558,746),"무너지는 중",22,bold=True)
    put(sheet,"pillar-stage-3",28,783,(506,528))
    put(sheet,"pillar-collapse",558,783,(868,528))
    sheet.save(OUT/"pillar-stages.png",optimize=True)


def main():
    OUT.mkdir(parents=True,exist_ok=True)
    compare("기물 8종 비교","props",
            [("crate","상자"),("barrel","나무통"),("jar","항아리"),("rock","바위"),
             ("fragment","석재 조각"),("pillar","돌기둥"),("fence","울타리"),("cart","수레")],
            (537,300),2)
    pillars()
    compare("장식물 4종 비교","decor",
            [("scaffold","비계"),("awning","차양"),("stable","불탄 마구간"),("ruin","원경 폐가")],
            (640,390),1)


if __name__ == "__main__":
    main()
