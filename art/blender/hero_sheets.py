"""Lay out Blender's unretouched pose strips with metric top-down contact checks."""
import json,math
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont

ART=Path(__file__).resolve().parents[1]
raw=ART/'out'/'contact-g3b'
dest=ART/'previews'/'g3b'
data=json.loads((ART/'out'/'hero-timing.json').read_text())
samples=json.loads((raw/'samples.json').read_text())
names=dict(idle='서기',walk='달리기',dash='대시',exhaust='탈진 걷기',carry='들고 걷기',carryIdle='들고 서기',roll='구르기',flinch='움찔',down='넘어짐',getUp='일어나기',airborne='띄워짐',death='죽음',lift='들기',drink='물약 마시기',blood='혈기 해방',awaken='흑염 각성',recover='지속기 종료',light1='평타 1',light2='평타 2',light3='평타 3',light4='평타 4',heavy1='강1 찌르기',heavy2='강2 회전 베기',heavy2_2='연속 회전 2',heavy2_3='연속 회전 3',heavy3='강3 8자 베기',heavy4='강4 선풍',dashSmash='대시 스매시',spinFinish='선풍 마무리',fury='퓨리 돌진',slam='기물 내려치기',toss='기물 던지기')
fontpath=Path('C:/Windows/Fonts/malgun.ttf')
def font(n):return ImageFont.truetype(str(fontpath),n) if fontpath.is_file() else ImageFont.load_default(size=n)
records={}
travel=json.loads((dest/'blade-travel.json').read_text())
BG='#192024'; INK='#e8e5dd'; DIM='#b7c6c7'; WARM='#f2bb82'
FRONT='#ace8ad'; BACK='#dfe7e5'

def footprint(name,m):
    reach=m['reach']
    if name.startswith('heavy2_'):reach=data['skills']['sweeps'][int(name[-1])-2]['reach']
    origin=0
    if name=='slam':origin=data['props']['slamOffset']
    if name=='toss':origin=data['tossImpact']['origin']['z']
    if name=='fury':
        reach=m['distance']/m['active'];origin=-reach
    if m['shape']=='box':
        a=m['width']/2;path=[(-a,origin),(a,origin),(a,origin+reach),(-a,origin+reach)]
    else:
        sector=m['shape']=='sector';angle=math.radians(m['angle']) if sector else math.tau
        path=[(reach*math.sin(angle*(j/64-.5)),origin+reach*math.cos(angle*(j/64-.5))) for j in range(65)]
        if sector:path.append((0,origin))
    return reach,origin,path

def dot(d,p,color,r):
    x,y=p;d.ellipse((x-r,y-r,x+r,y+r),fill=color)

def ink_pose(plate,tips,path,basis):
    origin,bx,bf,by=basis
    def xy(x,z,y=0):
        return (origin[0]+x*bx[0]+z*bf[0]+y*by[0],origin[1]+x*bx[1]+z*bf[1]+y*by[1])
    ink=Image.new('RGBA',plate.size);d=ImageDraw.Draw(ink)
    d.polygon([xy(*p) for p in path],fill=(216,150,88,16),outline=(237,172,112,144),width=2)
    for p,c in zip(tips,(FRONT,BACK)):
        d.line([xy(*p),xy(*p[:2])],fill=(213,232,218,105))
        dot(d,xy(*p),c,3)
    return Image.alpha_composite(plate.convert('RGBA'),ink).convert('RGB')

def minimap(d,seq,t,rect,path,front=False):
    l,top,w,h=rect
    track=[seq['tips'][str(k)] for k in seq['sweep']]
    axes=(0,2) if front else (0,1)
    def coords(p):return (p[axes[0]],p[axes[1]])
    pts=[coords(p) for pair in track for p in pair]+[(0,0)]
    if not front:pts.extend(path)
    xs,ys=zip(*pts);xmin,xmax=min(xs),max(xs);ymin,ymax=min(ys),max(ys)
    scale=min((w-30)/max(1,xmax-xmin),(h-18)/max(1,ymax-ymin))
    def xy(x,y):
        return (l+w/2+(x-(xmin+xmax)/2)*scale,top+h/2-(y-(ymin+ymax)/2)*scale)
    if not front:d.polygon([xy(*p) for p in path],fill='#433830',outline='#bb8868',width=2)
    dot(d,xy(0,0),'#7895a2',3)
    for end,col in enumerate((FRONT,BACK)):
        points=[xy(*coords(pair[end])) for pair in track]
        if len(points)>1:d.line(points,fill='#52755c' if end==0 else '#566367',width=1)
        upto=[xy(*coords(seq['tips'][str(k)][end])) for k in seq['sweep'] if k<=t]
        if len(upto)>1:d.line(upto,fill=col,width=2)
    pair=[xy(*coords(p)) for p in seq['tips'][str(t)]]
    d.line(pair,fill='#aeb5b4',width=2)
    for p,col in zip(pair,(FRONT,BACK)):dot(d,p,col,4)

for name,seq in samples.items():
    strip=Image.open(raw/(name+'.png')).convert('RGB')
    w,h=strip.size;col=w//7
    move=data['moves'].get('heavy2' if name.startswith('heavy2') else name)
    active=seq['active'];sweep=seq['sweep']
    out=Image.new('RGB',(w,h+112+(230 if move else 0)),BG);draw=ImageDraw.Draw(out)
    draw.text((22,7),names[name],font=font(31),fill=INK)
    draw.text((w-22,17),name+'    /    '+str(seq['duration'])+' ticks',font=font(22),fill=DIM,anchor='ra')
    if move:reach,origin,path=footprint(name,move)
    for i,t in enumerate(seq['ticks']):
        phase=('선딜' if t<move['wind'] else '판정' if t in active else '반복' if move['interval'] else '후딜') if move else ''
        if name=='toss' and t==move['wind']:phase='방출'
        crop=strip.crop((i*col,0,(i+1)*col,h))
        if move and t in sweep and name!='toss':crop=ink_pose(crop,seq['tips'][str(t)],path,seq['projection'])
        out.paste(crop,(i*col,56))
        draw.text((col*(i+.5),h+68),f'{t:02} t   {phase}',font=font(21),fill=WARM if t in active else DIM,anchor='ma')
    if move:
        draw.text((22,h+114),'판정 틱 · 위에서 본 투영',font=font(22),fill=INK)
        legend='연두  앞날     은색  뒷날     주황  판정 범위'
        if name=='toss':legend+=f"     /     {data['tossImpact']['tick']} t 기물 착지"
        if name=='fury':legend+='     /     현재 위치 기준 · 한 틱의 이동 구간'
        draw.text((w-22,h+114),legend,font=font(20),fill=DIM,anchor='ra')
        for i,t in enumerate(active):
            band=w/len(active)
            minimap(draw,seq,t,(i*band,h+148,band,153),path)
            draw.text(((i+.5)*band,h+303),str(t)+' t',font=font(17),fill=DIM,anchor='ma')
        records[name]=[]
        for t in active:
            tips=seq['tips'][str(t)]
            def inside(p):
                x,z=p[:2];z-=origin
                if move['shape']=='box':return abs(x)<=move['width']/2 and 0<=z<=reach
                return math.hypot(x,z)<=reach and (move['shape']!='sector' or abs(math.degrees(math.atan2(x,z)))<=move['angle']/2)
            valid=[inside(p) for p in tips]
            records[name].append(dict(tick=t,tips=tips,inside=valid,originForward=origin,reach=reach,impactTick=data['tossImpact']['tick'] if name=='toss' else t))
            if name not in ('slam','toss') and not any(valid):raise ValueError(f'{name} missed at {t}')
    out.save(dest/('motion-'+name+'.png'),compress_level=5)
    if name not in ('light4','heavy3','heavy4','fury'):continue
    rows=math.ceil(len(sweep)/7);ncols=min(7,len(sweep));rowh=h+244
    detail=Image.new('RGB',(ncols*col,78+rows*rowh+(168 if name=='fury' else 0)),BG);draw=ImageDraw.Draw(detail)
    draw.text((22,12),names[name]+'    /    판정 구간',font=font(34),fill=INK)
    legend='정면 · 창끝의 높이' if name=='heavy3' else '평면 · 창끝의 이동'
    metric=travel[name]
    draw.text((detail.width/2,25),f"{metric['distanceMeters']:.2f} m   /   {metric['referenceMeters']:.2f} m",font=font(22),fill=DIM,anchor='ma')
    draw.text((detail.width-22,25),legend+'      연두  앞날     은색  뒷날',font=font(21),fill=DIM,anchor='ra')
    for row in range(rows):
        strip=Image.open(raw/(name+'-active-'+str(row)+'.png')).convert('RGB')
        for i,t in enumerate(sweep[row*7:row*7+7]):
            x,y=i*col,78+row*rowh
            plate=strip.crop((x,0,x+col,h))
            plate=ink_pose(plate,seq['tips'][str(t)],path,seq['projection'])
            detail.paste(plate,(x,y))
            minimap(draw,seq,t,(x,y+h,col,179),path,front=name=='heavy3')
            label=f'{t:02} t'+('   타격' if t in active else '')
            draw.text((x+col/2,y+h+182),label,font=font(22),fill=WARM if t in active else DIM,anchor='ma')
    if name=='fury':
        y=78+rows*rowh
        draw.text((22,y+5),'월드 좌표 · 틱마다 이동한 구간과 뒷날',font=font(22),fill=INK)
        distance=move['distance']; per_tick=distance/move['active']
        def axis(z):return 48+(detail.width-96)*z/distance
        for i,t in enumerate(sweep):
            lo=i*per_tick;hi=lo+per_tick
            draw.rectangle((axis(lo)+1,y+50,axis(hi)-1,y+88),fill='#433830',outline='#bb8868')
            tip=seq['tips'][str(t)][1]
            dot(draw,(axis(hi+tip[1]),y+69),BACK,5)
            draw.text((axis((lo+hi)/2),y+99),str(t)+' t',font=font(18),fill=DIM,anchor='ma')
    detail.save(dest/('active-'+name+'.png'),compress_level=5)
(dest/'contacts.json').write_text(json.dumps(records,indent=2)+'\n')
old=Image.open(ART/'previews'/'g3'/'blender-face.png').convert('RGB')
new=Image.open(dest/'blender-face.png').convert('RGB')
comp=Image.new('RGB',(old.width+new.width,old.height+54),BG)
comp.paste(old,(0,54));comp.paste(new,(old.width,54))
d=ImageDraw.Draw(comp)
for x,title in [(20,'G3'),(old.width+20,'G3-b')]:d.text((x,9),title,font=font(26),fill=INK)
comp.save(dest/'face-comparison.png',compress_level=5)

