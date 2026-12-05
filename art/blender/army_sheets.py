"""Compose the saved studio plates and annotate contact in the sampled camera projection."""
import json
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
ART=Path(__file__).resolve().parents[1];RAW=ART/'out'/'army-studio';DEST=ART/'previews'/'g4b'
NAMES=dict(grunt='졸개',thrower='투척병',shield='방패병',charger='돌격병',powder='화약병',net='그물꾼',drummer='북잡이',berserker='광전사',oil='기름 단지병',pike='장창병')
MOTION=dict(attack='공격',jab='근접 약공격',second='두 번째 도끼',rageAttack='광폭 도끼',rageSecond='광폭 두 번째 도끼',walk='걷기',run='달리기',flinch='움찔',push='밀려남',flight='날아감',land='착지',deathA='쓰러짐 A',deathB='쓰러짐 B',recover='투척 후 회복',cower='움츠림',retreat='뒷걸음',block='막기',broken='방패 이탈',stun='충돌 기절',scramble='질주',drum='북치기',silenced='연주 중단',roar='포효',rageRun='광폭 질주',formation='대열 전진',scatter='흩어짐')
ATTACK=dict(grunt='짧은 창 찌르기',thrower='투창',shield='방패 밀치기',charger='돌진',powder='점화',net='그물 던지기',berserker='첫 번째 도끼',oil='기름 단지 던지기',pike='장창 찌르기')
meta=json.loads((ART/'out'/'army.json').read_text())
panels=json.loads((RAW/'panels.json').read_text())
BG=(56,65,68);INK='#f1e9d8';DIM='#c2c8c4';GOLD='#e5be79'
def font(n):
    path=Path('C:/Windows/Fonts/malgun.ttf')
    return ImageFont.truetype(str(path),n) if path.exists() else ImageFont.load_default(size=n)
def background(w,h):
    im=Image.new('RGB',(w,h),BG);d=ImageDraw.Draw(im)
    for y in range(h):
        weight=1-abs(y/h-.52)*1.7
        c=tuple(int(n+weight*14) for n in BG)
        d.line((0,y,w,y),fill=c)
    return im
def plate(name):
    a=Image.open(RAW/(name+'.png')).convert('RGBA');im=background(*a.size);im.paste(a,mask=a.getchannel('A'));return im
plate('hero-grunt-berserker').save(DEST/'hero-grunt-berserker.png')
for name in ('front','rear'):
    a=Image.open(RAW/(name+'.png')).convert('RGBA')
    im=background(a.width,a.height+90)
    im.paste(a,(0,0),a.getchannel('A'));d=ImageDraw.Draw(im)
    for i,k in enumerate(NAMES):
        center=a.width/2+(i-4.5)*1.38/15.4*a.width
        d.text((center,a.height+6),NAMES[k],font=font(32),anchor='mt',fill=INK)
    im.save(DEST/('lineup-'+name+'.png'))
# Give the entire pike its own space on the silhouette plate. Its tip overlaps
# adjacent soldiers in a closely spaced three-quarter lineup.
sheet=Image.new('RGB',(3250,980),(231,227,214))
draw=ImageDraw.Draw(sheet)
for i,(kind,title) in enumerate(NAMES.items()):
    mask=Image.open(RAW/(kind+'.png')).getchannel('A')
    mask=mask.crop(mask.getbbox())
    height=320*meta['models'][kind]['scale'][1]*(1.24 if kind=='drummer' else 1)
    factor=min(height/mask.height,610/mask.width)
    mask=mask.resize((round(mask.width*factor),round(mask.height*factor)),Image.Resampling.LANCZOS)
    center=(i%5)*650+325;baseline=(i//5)*490+411
    sheet.paste((19,22,23),(center-mask.width//2,baseline-mask.height,center-mask.width//2+mask.width,baseline),mask)
    draw.text((center,baseline+19),title,font=font(29),anchor='mt',fill='#202628')
sheet.save(DEST/'lineup-silhouette.png')
for kind,title in NAMES.items():
    plate(kind).save(DEST/(kind+'-three-quarter.png'))
    rows=panels[kind]
    allrows=[]
    for r in rows:
        strip=plate(r['file'])
        width,height=strip.size;col=width//6
        for o in r['overlays']:
            i=o['column'];left=i*col
            layer=Image.new('RGBA',(col,height));draw=ImageDraw.Draw(layer)
            outline=[(x-left,y) for x,y in o['outline']]
            draw.polygon(outline,fill=(217,163,79,33))
            draw.line(outline,fill=(248,191,103,211),width=3)
            x,y=o['tip'];x-=left;draw.ellipse((x-5,y-5,x+5,y+5),fill='#b9f2d8',outline='#1f3531',width=2)
            if o['remote']:
                pts=o['footprint'];xs=[0]+[x for x,z in pts];zs=[0]+[z for x,z in pts]
                s=min(66/max(.01,max(xs)-min(xs)),62/max(.01,max(zs)-min(zs)))
                def xy(p):return (col-44+(p[0]-(min(xs)+max(xs))/2)*s,80-(p[1]-min(zs))*s)
                draw.rounded_rectangle((col-87,9,col-3,92),radius=4,fill=(32,40,40,218))
                draw.line([xy(p) for p in pts],fill=GOLD,width=2)
                x,y=xy((0,0));draw.ellipse((x-3,y-3,x+3,y+3),fill='white')
            strip.paste(layer,(left,0),layer)
        tile=Image.new('RGB',(width,height+57),BG);tile.paste(strip);draw=ImageDraw.Draw(tile)
        for i,(n,t) in enumerate(r['labels']):
            phases=meta['models'][kind]['clips'][n].get('phases')
            label=ATTACK[kind] if n=='attack' else MOTION[n]
            if phases:label+=' · '+('예고' if t<phases[0] else '판정' if t<sum(phases[:2]) else '회복')
            draw.text((i*col+16,height+12),label+'  '+str(t)+'틱',font=font(20),fill=INK)
        allrows.append(tile)
    page=Image.new('RGB',(width,85+sum(r.height for r in allrows)),BG);d=ImageDraw.Draw(page)
    d.text((20,12),title,font=font(38),fill=INK)
    d.text((width-20,32),'황토색 · 지면 판정     연두색 · 무기 또는 손의 위치',font=font(20),fill=DIM,anchor='rt')
    y=85
    for r in allrows:page.paste(r,(0,y));y+=r.height
    page.save(DEST/(kind+'-motion.png'))

