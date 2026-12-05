"""One HM08 body, one 21-joint bind pose and two indexed meshes per loadout."""
import math
import bpy
import numpy as np
from math import cos,sin,pi
from mathutils import Vector
from hero_source import anatomy
from hero_mesh import Surface
from army_atlas import TILE

V=Vector
KINDS=('grunt','thrower','shield','charger','powder','net','drummer','berserker','oil','pike')
# Stature and shoulder/limb breadth, applied to the complete deformed figure.
# Unarmoured stature is measured to the crown, excluding the helmet and horns.
STATURE=dict(grunt=1.79,thrower=1.78,shield=1.82,charger=1.84,powder=1.75,
             net=1.78,drummer=1.81,berserker=1.85,oil=1.76,pike=1.83)
BREADTH=(.94,.88,1.03,1.08,.74,.86,.99,1.15,.91,1.)
CROWN=1.46+(1.713-1.46)*.86
BUILD={k:(w,STATURE[k]/CROWN) for k,w in zip(KINDS,BREADTH)}

def proportion(p,head=False):
    x,y,z=p
    # Raise the knee and hip while fitting the same neckline. The sole stays planted.
    lift=.064*max(0,min(z/.94,(1.46-z)/.52))
    if head:return V((x*.80,(y+.022)*.83-.022,1.46+(z-1.46)*.86))
    return V((x,y,z+lift))

class Kit(Surface):
    def __init__(self):
        super().__init__()
        self.signal=[];self.light=0.;self.chart=None

    def rings(self,rows,b,kind,slot=0,closed=True):
        # Cut long strips into swatch-sized UV islands at existing edges.
        # UV seams preserve the same geometry, material, and instancing batch.
        grid=np.asarray(rows,dtype=float)
        edges=grid.shape[1] if closed else grid.shape[1]-1
        across=np.roll(grid,-1,axis=1)-grid if closed else np.diff(grid,axis=1)
        width=np.linalg.norm(across,axis=2).sum(axis=1).max()
        height=np.linalg.norm(np.diff(grid,axis=0),axis=2).mean(axis=1).sum()
        def cuts(count,metres):
            times=min(count,max(1,round(metres/.35)))
            return tuple(round(i*count/times)/count for i in range(times+1))
        self.chart=(cuts(edges,width),cuts(len(rows)-1,height)) if kind!='net' else None
        super().rings(rows,b,kind,slot,closed)
        self.chart=None

    def object(self,name,mats):
        self.v=[proportion(p,'head' in w) for p,w in zip(self.v,self.weights)]
        ob=super().object(name,mats)
        # A second UV set stores a constant corner mask on sockets and striking edges.
        uv=ob.data.uv_layers.new(name='Signal')
        uv.data.foreach_set('uv',np.array(self.signal,np.float32).ravel())
        ob.data.uv_layers.active_index=0
        return ob

    def face(self,indices,uv,kind,slot=0):
        self.f.append(indices);self.slots.append(0)
        self.signal.extend([((max(0.,v-.63)/.37 if self.light<0 else self.light),0.) for u,v in uv])
        if self.chart:
            anchors=[]
            for axis,cuts in enumerate(self.chart):
                middle=sum(p[axis] for p in uv)/len(uv)
                anchors.append(next((a,b-a) for a,b in zip(cuts,cuts[1:]) if a<=middle<=b))
            (x0,dx),(y0,dy)=anchors
            uv=[((u-x0)/dx,(v-y0)/dy) for u,v in uv]
        x=TILE[kind]%4;y=TILE[kind]//4
        self.uv.extend([((x+.018+.964*u)/4,(y+.018+.964*v)/4) for u,v in uv])

    def plate(self,outline,b,kind,thick=.014):
        front=[self.vert(p,b) for p in outline]
        back=[self.vert(V(p)+V((0,thick,0)),b) for p in outline]
        pts=np.array(outline)
        uv=(pts[:,[0,2]]-pts[:,[0,2]].min(axis=0))/np.maximum(np.ptp(pts[:,[0,2]],axis=0),.01)
        self.face(front,uv,kind);self.face(back[::-1],uv[::-1],kind)
        for i in range(len(front)):
            j=(i+1)%len(front)
            self.face([front[i],back[i],back[j],front[j]],[(0,0),(0,1),(1,1),(1,0)],kind)

def skeleton(j):
    bones={}
    def add(n,a,b,parent=None):bones[n]=(V(a),V(b),parent)
    add('hips',j['pelvis'],j['spine-2'])
    add('chest',j['spine-2'],j['neck'],'hips')
    add('neck',j['neck'],j['head'],'chest')
    add('head',j['head'],j['head-2'],'neck')
    add('mantle',(0,.14,1.38),(0,.18,.88),'chest')
    for s in ('r','l'):
        def limb(n,a,b,parent):add(n+s,j[s+'-'+a],j[s+'-'+b],parent)
        limb('collar','clavicle','shoulder','chest')
        limb('arm','shoulder','elbow','collar'+s);limb('fore','elbow','hand','arm'+s)
        limb('hand','hand','finger-3-1','fore'+s)
        p=V(j[s+'-finger-3-1']);add('tool'+s,p,p+V((0,-.13,0)),'hand'+s)
        limb('leg','upper-leg','knee','hips');limb('shin','knee','ankle','leg'+s)
        limb('foot','ankle','toe-2-1','shin'+s)
    arm=bpy.data.armatures.new('Levy skeleton')
    rig=bpy.data.objects.new('Levy',arm);bpy.context.collection.objects.link(rig)
    bpy.context.view_layer.objects.active=rig;rig.select_set(True);bpy.ops.object.mode_set(mode='EDIT')
    for n,(a,b,parent) in bones.items():
        eb=arm.edit_bones.new(n);eb.head=proportion(a);eb.tail=proportion(b)
        if parent:eb.parent=arm.edit_bones[parent]
    bpy.ops.object.mode_set(mode='OBJECT')
    return rig,bones,{n:(proportion(a),proportion(b),parent) for n,(a,b,parent) in bones.items()}

def simplify(ob,limit):
    mesh=ob.data;mesh.calc_loop_triangles()
    if len(mesh.loop_triangles)<=limit:return
    bpy.context.view_layer.objects.active=ob
    mod=ob.modifiers.new('Budget','DECIMATE');mod.ratio=limit/len(mesh.loop_triangles);mod.use_collapse_triangulate=True
    bpy.ops.object.modifier_apply(modifier=mod.name)

def body(vertices,faces,bones,mat,bare):
    skin=Kit();used={}
    for f in faces:
        p=vertices[list(f)].mean(axis=0);x,y,z=p
        # Head, hands and feet are fully enclosed. Keep the anatomical shoulders, arms and legs.
        if z>1.46 or z<.32 or (abs(x)>.41 and z<1.10) or (.83<z<1.02 and abs(x)<.19):continue
        if not bare and 1.01<z<1.32 and abs(x)<.175:continue
        ids=[];uv=[]
        for k in f:
            px,py,pz=vertices[k];s='l' if px>0 else 'r'
            if k not in used:
                choices=['hips','chest','neck','collar'+s,'arm'+s,'fore'+s] if pz>.92 else ['hips','leg'+s,'shin'+s]
                distance=[]
                for n in choices:
                    a,b,_=bones[n];d=b-a
                    delta=V(vertices[k])-a
                    distance.append(((delta-d*max(0,min(1,delta.dot(d)/d.length_squared))).length,n))
                (d1,n1),(d2,n2)=sorted(distance)[:2]
                w=.5*max(0,1-(d2-d1)/.055)
                used[k]=skin.vert(vertices[k],{n1:1-w,n2:w} if w else n1)
            ids.append(used[k]);uv.append((.5+px*.82,.02+.54*pz))
        skin.face(ids,uv,'skin' if z>1.02 and (bare or abs(x)>.235) else 'soot')
    ob=skin.object('HM08 male', [mat]);simplify(ob,660 if bare else 515)
    return ob

def garment(k,kind,b):
    def shell(rows,joint,material,n=12):k.loft([(0,y,z,xr,yr) for z,xr,yr,y in rows],joint,material,n)
    bare=kind=='berserker'
    if not bare:
        shell([(1.01,.175,.133,.008),(1.16,.192,.14,.012),(1.32,.224,.15,.003),(1.41,.188,.12,.006),(1.45,.097,.092,0)],'chest','mail' if kind in ('shield','pike','charger') else 'cloth')
    shell([(.77,.197,.149,.016),(.88,.188,.143,.009),(1.02,.170,.129,0),(1.09,.166,.124,0)],'hips','fur' if bare else 'cloth')
    # Overlapping lames at the hips. Keep the front split open for a long stride.
    for i in range(8):
        a=2*pi*i/8
        rows=[]
        low=.752+.041*cos(i*2.4)
        for z,rx,ry,w in [(low,.210,.159,.24),(.88,.195,.151,.34),(.965,.177,.147,.33)]:
            rows.append([(rx*cos(a+d*w),ry*sin(a+d*w),z+.019*(1-abs(d))) for d in (-1,0,1)])
        k.rings(rows,'hips','hide' if i%3 else 'iron',closed=False)
    shell([(.94,.187,.146,0),(.954,.187,.146,0),(1.005,.177,.14,0)],'hips','band')
    shell([(1.004,.179,.141,0),(1.042,.174,.136,0)],'hips','hide')
    shell([(1.398,.164,.126,0),(1.456,.12,.095,0),(1.48,.09,.087,0)],'neck','fur' if bare else 'band')
    # Split, irregular wool mantle, deeper folds towards the torn selvedge.
    if kind in ('grunt','pike','net','berserker','thrower'):
        rows=[]
        for z,rx,ry in [(1.435,.135,.106),(1.354,.254,.151),(1.21,.252,.18),(.81,.232,.24)]:
            row=[]
            for i in range(13):
                a=pi*(-.12+1.24*i/12);fold=1+.08*cos(i*pi*.79)
                hem=(.08*sin(i*2.1)+.06*cos(a)) if z<1 else 0
                row.append((rx*cos(a)*fold,ry*sin(a)*fold+.028,z+hem))
            rows.append(row)
        k.rings(rows,lambda p:'mantle' if p[2]<1.34 else 'chest','fur' if bare else 'cloth',closed=False)
    # Crossbody baldric and two bone teeth at the buckle.
    k.rings([[(-.194,-.094,1.386),(-.148,-.127,1.405)],[(-.112,-.15,1.30),(-.065,-.16,1.318)],
             [(.018,-.158,1.146),(.065,-.15,1.16)],[(.110,-.139,1.009),(.153,-.113,1.027)]],
            'chest','hide',closed=False)
    k.plate([(-.097,-.166,1.306),(-.063,-.168,1.327),(-.037,-.167,1.295),(-.073,-.168,1.268)],'chest','edge')
    for x in (-.045,.003):
        k.tube([(x,-.153,1.014),(x+.009,-.151,.946),(x+.02,-.145,.917)],[.018,.016,.002],'hips','bone',5)
    for s,side in [('l',1),('r',-1)]:
        ankle=b['foot'+s][0];knee=b['shin'+s][0];elbow=b['fore'+s][0];hand=b['hand'+s][0]
        k.loft([(ankle.x,ankle.y-.052,.014,.054,.131),(ankle.x,ankle.y-.056,.038,.057,.14),
                (ankle.x,ankle.y-.056,.067,.054,.129),(ankle.x,ankle.y-.023,.108,.046,.083),
                (ankle.x,ankle.y,.161,.043,.055)],'foot'+s,'hide',9)
        k.tube([ankle,ankle.lerp(knee,.22),ankle.lerp(knee,.50)+V((0,.012,0)),
                ankle.lerp(knee,.68)+V((side*.005,.014,0)),ankle.lerp(knee,.87),knee],
               [.043,.047,.066,.073,.055,.055],'shin'+s,'hide',9,flat=1.12)
        for t,radius in [(.25,.050),(.71,.073)]:
            k.tube([ankle.lerp(knee,t),ankle.lerp(knee,t+.07)],
                   [radius,radius+.003],'shin'+s,'band' if t>.7 else 'hide',8,flat=1.17)
        k.oval(knee+V((0,-.024,.003)),(.052,.049,.066),'shin'+s,'iron' if kind in ('shield','pike') else 'soot',7,4)
        k.oval(elbow+V((side*.004,.008,0)),(.046,.052,.051),'arm'+s,'skin',8,4)
        k.tube([elbow.lerp(hand,.025),elbow.lerp(hand,.09),elbow.lerp(hand,.22),
                elbow.lerp(hand,.39)+V((side*.005,.003,0)),elbow.lerp(hand,.72),hand,hand.lerp(elbow,-.02)],
               [.039,.051,.056,.053,.041,.032,.027],'fore'+s,
                'iron' if kind in ('charger','pike','shield') else 'hide',8,flat=.90)
        k.tube([elbow.lerp(hand,.68),elbow.lerp(hand,.78)],[.047,.043],'fore'+s,'band',8,flat=.94)
        if kind in ('shield','charger','berserker') or (s=='l' and kind=='grunt'):
            shoulder=b['arm'+s][0]+V((side*.022,0,-.013))
            for z,rx,ry in [(-.057,.09,.092),(-.018,.105,.106)]:
                k.loft([(shoulder.x+side*.018,shoulder.y,shoulder.z+z-.028,rx,ry),
                        (shoulder.x,shoulder.y,shoulder.z+z+.012,rx*1.04,ry*1.03),
                        (shoulder.x-side*.026,shoulder.y,shoulder.z+z+.069,rx*.48,ry*.56)],
                        'arm'+s,'iron' if not bare else 'fur',9)
        else:
            upper=b['arm'+s][0]
            k.tube([upper,upper.lerp(elbow,.21),upper.lerp(elbow,.43),upper.lerp(elbow,.54)],
                   [.060,.079,.064,.059],'arm'+s,'cloth',9,flat=.9)
    # Continuous dark coif behind separate brow and cheek plates.
    k.oval((0,-.027,1.565),(.127,.121,.166),'head','soot',12,5)
    hood=kind in ('net','thrower','oil','powder')
    shell([(1.596,.143,.143,-.027),(1.658,.137,.139,-.021),(1.718,.104,.105,-.005),
           (1.753,.044,.049,.014),(1.76,.008,.009,.022)],'head','cloth' if hood else 'iron')
    if kind in ('grunt','pike'):
        shell([(1.601,.188,.177,-.025),(1.618,.185,.172,-.025),(1.653,.13,.128,-.023)],'head','iron')
    shell([(1.491,.088,.102,-.03),(1.521,.12,.141,-.031),(1.563,.131,.142,-.033),
           (1.578,.121,.139,-.035)],'head','cloth' if hood else 'hide')
    for d in (-1,1):
        k.plate([(d*.019,-.177,1.604),(d*.114,-.133,1.614),(d*.108,-.141,1.598),(d*.026,-.175,1.585)],
                'head','hide' if hood else 'iron')
        k.tube([(d*.043,-.164,1.576),(d*.102,-.131,1.558),(d*.115,-.105,1.537)],
               [.015,.017,.011],'head','cloth' if hood else 'iron',5)
    k.light=1.
    for d in (-1,1):
        k.plate([(d*.031,-.172,1.584),(d*.102,-.149,1.60),(d*.097,-.151,1.59),(d*.035,-.174,1.576)],
                'head','soot',.003)
    k.light=0.
    if not hood:
        for d in (-1,1):
            k.plate([(d*.112,-.115,1.611),(d*.136,-.075,1.60),(d*.123,-.103,1.484),(d*.079,-.155,1.52)],'head','iron')
        k.plate([(-.022,-.169,1.627),(.022,-.169,1.627),(.016,-.179,1.561),(0,-.179,1.54),(-.016,-.179,1.561)],'head','bone' if bare else 'edge')
    if kind in ('charger','berserker'):
        k.light=-1. if kind=='charger' else 0.
        for d in (-1,1):
            k.tube([(d*.097,0,1.665),(d*.189,.006,1.692),(d*.264,.021,1.732),(d*.31,.008,1.829)],
                   [.049,.043,.028,.003],'head','bone',7)
        k.light=0.

def gloves(k,b):
    # A metacarpal pad, four bent digits around the shaft, and an opposed thumb.
    for s,side in [('l',1),('r',-1)]:
        joint='hand'+s;p=b['tool'+s][0];wrist=b[joint][0]
        k.tube([wrist,wrist.lerp(p,.53)+V((side*.009,0,0)),p+V((side*.026,.001,.012)),
                p+V((side*.027,-.001,.005))],[.030,.038,.034,.017],joint,'hide',8,flat=.78)
        # Dorsal leather rolls across the knuckles and hides the terminal cuff.
        k.oval(p+V((side*.022,0,.012)),(.021,.044,.023),joint,'hide',8,4)
        for i in range(4):
            y=(i-1.5)*.021
            size=(.010,.0115,.011,.009)[i];short=abs(i-1)*.003
            pts=[(side*.032,y,.021-short),(side*.038,y,-.006),(side*.022,y-.002,-.030+short),
                 (-side*.007,y-.002,-.029+short),(-side*.014,y,-.018+short)]
            k.tube([p+V(v) for v in pts],[size*1.12,size,size*.92,size*.85,.0035],joint,'hide',5)
        k.tube([p+V((side*.016,-.018,.022)),p+V((-.014*side,-.048,.029)),
                p+V((-.031*side,-.038,.006)),p+V((-.025*side,-.016,-.006))],
               [.018,.015,.012,.007],joint,'hide',6)

def equipment(k,kind,b,rules):
    r=b['toolr'][0];l=b['tooll'][0]
    def weapon(p,direction,length,joint='toolr',rear=.24):
        d=V(direction).normalized()
        a=p-d*rear;tip=a+d*length
        start=a+d*.04;end=tip-d*.30
        sections=max(1,math.ceil((end-start).length/.34))
        shaft=[start.lerp(end,i/sections) for i in range(sections+1)]
        k.tube([a,*shaft,tip-d*.24],[.021,*[.025-.004*i/sections for i in range(sections+1)],.024],joint,'wood',7)
        k.light=.92 if joint.startswith('tool') else 0.
        k.tube([tip-d*.31,tip-d*.25,tip-d*.18,tip],[.031,.030,.054,.0015],joint,'edge',6,flat=.56)
        k.light=0.
        k.tube([p-d*.12,p+d*.12],[.028,.028],joint,'hide',7)
        return tip
    def vessel(p,profile,joint,material,n=12):
        k.loft([(p.x,p.y,p.z+z,rx,ry) for z,rx,ry in profile],joint,material,n)
    if kind in ('grunt','pike','thrower'):
        length=rules['attacks'][0]['area']['reach'] if kind=='pike' else .94 if kind=='grunt' else 1.25
        tip=weapon(r,(0,-1,0),length,rear=.94 if kind=='pike' else .28)
        if kind=='thrower':
            for i in range(3):
                weapon(V((.018+i*.069,.158,1.17)),(.24+i*.07,.10,1),.94+i*.08,'chest',.44)
            k.oval((.19,-.015,.897),(.108,.103,.128),'hips','hide',9,4)
        return ('toolr',tip)
    if kind=='shield':
        # Bowed board with iron binding around both ends, projecting boss and a bone chevron.
        arc=math.radians(next(t['angle'] for t in rules['traits'] if t['kind']=='frontGuard')/2)
        def board(z,w,y):
            radius=w/sin(arc)
            return [l+V((radius*sin(t*arc),-.18+radius*(1-cos(t*arc))+y,z)) for t in (-1,-.66,-.33,0,.33,.66,1)]
        rows=[board(-.53,.18,0),board(-.41,.39,0),board(.33,.42,0),board(.48,.34,0)]
        k.rings(rows,'tooll','wood',closed=False)
        for z,w in [(-.4,.39),(.28,.42),(.455,.35)]:
            k.rings([board(z,w,-.014),board(z+.046,w,-.014)],'tooll','iron',closed=False)
        k.light=.75
        k.oval(l+V((0,-.205,.024)),(.136,.086,.143),'tooll','iron',10,4)
        k.light=0.
        for d in [-1,1]:
            k.tube([l+V((d*.277,-.111,.21)),l+V((d*.17,-.17,.114)),l+V((d*.074,-.202,.076))],[.016,.036,.013],'tooll','bone',5)
        weapon(r,(0,-1,.3),.74,rear=.12)
        return ('tooll',l+V((0,-.29,.024)))
    if kind=='powder':
        p=V((0,.26,1.16))
        vessel(p,[(-.39,.16,.15),(-.34,.212,.196),(.02,.243,.228),(.32,.207,.193),(.36,.179,.164),(.36,.005,.005)],'chest','paint')
        for z,rad in [(-.26,.222),(.02,.248),(.253,.22)]:
            vessel(p,[(z,rad,rad*.94),(z+.044,rad,rad*.94)],'chest','iron')
        k.light=1.
        k.tube([p+V((.03,0,.35)),p+V((.105,.04,.48)),p+V((.17,.035,.46))],[.021,.016,.012],'chest','rope',6)
        k.tube([r,r+V((0,-.13,.07)),r+V((-.02,-.2,.045))],[.019,.014,.012],'toolr','rope',6)
        k.light=0.
    if kind=='net':
        p=l+V((0,0,.01))
        rows=[]
        for i,(z,rx,ry) in enumerate([(-.21,.112,.094),(-.09,.186,.121),(.068,.226,.152),(.21,.183,.114),(.29,.088,.063)]):
            rows.append([p+V((rx*cos(a)+.014*sin(a*3+i),ry*sin(a),z+.021*cos(2*a+i*.4)))
                         for a in (2*pi*j/12 for j in range(12))])
        k.rings(rows,'tooll','net')
        k.light=.85
        for i in range(6):
            a=2*pi*i/6
            k.oval(rows[0][i*2],(.018,.017,.025),'tooll','iron',6,3)
        k.light=0.
    if kind=='drummer':
        p=V((0,-.258,.96))
        vessel(p,[(-.201,.233,.21),(-.16,.27,.248),(.06,.305,.269),(.19,.29,.26)],'hips','paint')
        vessel(p,[(.184,.30,.268),(.208,.30,.268),(.215,.003,.003)],'hips','vellum')
        for i in range(12):
            a=2*pi*i/12;c=a+pi/12
            k.tube([p+V((.294*cos(a),.267*sin(a),.19)),p+V((.25*cos(c),.227*sin(c),-.17))],[.012,.012],'hips','rope',4)
        for s,grip in [('r',r),('l',l)]:
            tip=grip+V((0,-.27,.02))
            k.tube([grip,tip],[.017,.021],'tool'+s,'wood',6);k.oval(tip,(.041,.045,.04),'tool'+s,'vellum',7,3)
        k.tube([(.11,.19,.82),(.11,.19,2.19)],[.027,.02],'chest','wood',7)
        k.plate([(.105,.19,2.17),(.44,.24,2.12),(.421,.23,1.67),(.32,.21,1.78),(.26,.2,1.65),(.106,.19,1.78)],'chest','band')
    if kind=='berserker':
        for s,p in [('r',r),('l',l)]:
            d=1 if s=='l' else -1
            k.tube([p+V((0,.12,0)),p+V((0,-.68,.04))],[.03,.036],'tool'+s,'wood',8)
            blade=[(-.045,-.48,.04),(.10,-.46,.11),(.234,-.39,.12),(.24,-.56,.10),(.20,-.72,.08),(.114,-.78,.06),(.087,-.65,.045),(-.05,-.64,.04)]
            rows=[[p+V((x*d,y,z+h)) for x,y,z in blade] for h in (-.022,.022)]
            k.light=1.;k.rings(rows,'tool'+s,'edge');k.light=0.;ids=[k.vert(v,'tool'+s) for v in rows[1]]
            k.face(ids,[(.5+x,.5+y*.5) for x,y,z in blade],'iron')
        return ('toolr',r+V((-.20,-.72,.08)))
    if kind=='oil':
        for p,j,scale in [(r,'toolr',1),(V((.18,.026,.90)),'hips',.57),(V((-.18,.056,.88)),'hips',.52)]:
            profile=[(-.17,.072),(-.12,.153),(.018,.197),(.13,.167),(.196,.071),(.238,.066),(.25,.083),(.272,.078),(.278,.045)]
            vessel(p,[(z*scale,rad*scale,rad*scale) for z,rad in profile],j,'glaze')
            k.light=1. if j=='toolr' else 0.
            vessel(p,[(.181*scale,.092*scale,.092*scale),(.20*scale,.075*scale,.075*scale)],j,'rope')
            k.light=0.
    return ('tooll',l) if kind=='net' else ('toolr',r)

