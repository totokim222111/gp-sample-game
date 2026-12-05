"""Fitted field equipment and articulated weapons using the levy atlas."""
from math import cos, sin, pi, tau
import random
import numpy as np
from army_mesh import Kit, gloves
from hero_source import anatomy
from boss_mesh import Shell, V

WIDTH = dict(armored=1.29, mace=1.21, houndmaster=.93, tower=1.17, gunner=.85)


class Gear(Shell):
    plate = Kit.plate


def soldier(kind, data):
    vertices, faces, joints, native = anatomy('male.target.gz')
    j = {n: V(p) for n, p in joints.items()}
    h = data['height']/1.724
    plate = kind in ('armored', 'tower')
    kit, skin = Gear(), Gear()
    bones = {}

    def bone(n, a, b, parent=None):
        bones[n] = (V(a), V(b), parent)

    for n, a, b, parent in [('pelvis','pelvis','spine-4',None), ('spine','spine-4','spine-2','pelvis'),
                             ('chest','spine-2','neck','spine'), ('neck','neck','head','chest'),
                             ('head','head','head-2','neck')]:
        bone(n, j[a], j[b], parent)
    for side in ('r','l'):
        for n,a,b,p in [('collar','clavicle','shoulder','chest'),('arm','shoulder','elbow','collar'+side),
                        ('fore','elbow','hand','arm'+side),('hand','hand','finger-3-1','fore'+side),
                        ('leg','upper-leg','knee','pelvis'),('shin','knee','ankle','leg'+side),
                        ('foot','ankle','toe-2-1','shin'+side)]:
            bone(n+side,j[side+'-'+a],j[side+'-'+b],p)
        p = bones['hand'+side][1]
        bone('tool'+side,p,p+V((0,-.1,0)),'hand'+side)
    for i in range(4):
        x = (i-1.5)*.091
        bone('skirt'+str(i),(x,-.16,.97),(x,-.20,.57),'pelvis')
        bone('mantle'+str(i),(x,.105,1.38),(x,.28,.94),'chest')

    def fit(p):
        x,y,z=p
        return V((x*WIDTH[kind],y*(1.14 if plate else .98),z))*h

    used = {}
    for f, uv in zip(faces,native):
        x,y,z=vertices[list(f)].mean(axis=0)
        if z>1.46 or z<.17 or (abs(x)>.403 and z<1.12) or (.95<z<1.35 and abs(x)<.168):
            continue
        ids=[]
        for k in f:
            if k not in used:
                p=V(vertices[k]);side='l' if p.x>0 else 'r'
                if abs(p.x)>.235 and p.z>.91: names=['collar'+side,'arm'+side,'fore'+side,'hand'+side]
                elif p.z<.93: names=['pelvis','leg'+side,'shin'+side,'foot'+side]
                else: names=['pelvis','spine','chest','neck','collar'+side]
                distances=[]
                for n in names:
                    a,b,_=bones[n];d=b-a
                    distances.append(((p-a-d*max(0,min(1,(p-a).dot(d)/d.length_squared))).length,n))
                (a,n),(b,m)=sorted(distances)[:2]
                w=.5*max(0,1-(b-a)/.044)
                used[k]=skin.vert(fit(p),{n:1-w,m:w} if w else n)
            ids.append(used[k])
        skin.face(ids,uv,'mail' if plate and z>1 else 'cloth' if abs(x)>.23 and z>1 else 'soot')

    kit.loft([(0,.014,z,x,y) for z,x,y in [(.86,.179,.132),(1.01,.175,.141),(1.20,.194,.15),
             (1.34,.23,.151),(1.41,.186,.121),(1.45,.087,.084)]],'chest','mail' if plate else 'hide',20)
    kit.loft([(0,0,z,x,y) for z,x,y in [(.922,.188,.159),(.939,.194,.163),(.984,.191,.157),(.995,.181,.151)]],
             'pelvis','band',20)
    kit.oval((0,-.166,.958),(.043,.016,.040),'pelvis','bone',10,5)
    if plate:
        for i in range(4):
            z=1.00+i*.094;w=.181+i*.019
            angles=np.linspace(-pi+.08,-.08,16)
            kit.panel([[(w*f*cos(a),(.152+.007*i)*f*sin(a)-.011,z+dz+.034*cos(a*2))
                        for a in angles] for dz,f in [(0,1.015),(.014,1.038),(.071,1.02),(.12,.92)]],
                      'chest','iron')
            for a in (-2.66,-.48):
                kit.oval((w*cos(a),(.16+.007*i)*sin(a)-.016,z+.055),(.013,.012,.014),'chest','edge',8,4)
        for side in (-1,1):
            for i in range(2):
                kit.link((side*(.145-.018*i),-.139,1.37-.042*i),.020,'chest','bone',i*pi/2)
    for i in range(4):
        x=(i-1.5)*.100
        if plate:
            rows=[[(x*(1+.18*t)+d*(.061-.014*t),-.15-.065*t+.30*x*x,.929-t*(.22+.027*(i%2))+.047*abs(d))
                   for d in (-1,0,1)] for t in (0,.17,.73,1)]
        else:
            rows=[[(x*(1+.23*t)+d*.053,-.155-.074*t+.36*x*x-.018*cos(3*t+i+d),
                    .958-t*(.45 if kind in ('mace','gunner') else .25)+.026*t*sin(i*3+d))
                   for d in (-1,0,1)] for t in np.linspace(0,1,6)]
        kit.panel(rows,'skirt'+str(i),'iron' if plate else 'hide')
    for side,s in [('l',1),('r',-1)]:
        sh,el,wr=[j[side+'-'+n] for n in ('shoulder','elbow','hand')]
        knee,ank=[j[side+'-'+n] for n in ('knee','ankle')]
        if plate or kind=='mace':
            for i in range(3 if plate else 1):
                p=sh.lerp(el,.09+.19*i)+V((s*.026,0,.032))
                kit.oval(p,(.116-.016*i,.131-.015*i,.080-.009*i),'arm'+side,'iron',14,7)
                kit.oval(p+V((s*.079,-.072,.021)),(.016,.015,.015),'arm'+side,'edge',8,4)
        kit.tube([el.lerp(wr,t) for t in [.11,.20,.75,.92]],[.059,.067,.052,.041],
                 'fore'+side,'iron' if plate else 'hide',12)
        if kind=='mace':
            for i in range(7):
                p=el.lerp(wr,.16+i*.10)
                kit.link(p+V((0,-.045,.017)),.026,'fore'+side,'edge',i*pi/2)
        kit.tube([ank.lerp(knee,t) for t in (.03,.21,.79,.94)],[.059,.073,.085,.070],
                 'shin'+side,'iron' if plate else 'hide',12)
        if plate:
            kit.oval(knee+V((0,-.050,0)),(.087,.056,.105),'shin'+side,'iron',14,7)
            kit.tube([ank+V((0,-.05,.04)),knee+V((0,-.073,-.08))],[.019,.023],'shin'+side,'edge',8)
            if kind=='armored':
                hip=j[side+'-upper-leg']
                for at in (.19,.41,.62):
                    p=knee.lerp(hip,at)
                    kit.panel([[(p.x+.093*d,p.y-.079-.038*(1-d*d),p.z+z+.018*abs(d))
                                for d in (-1,-.64,0,.64,1)] for z in (-.053,-.038,.036,.058)],
                              'leg'+side,'iron')
        kit.loft([(ank.x,-.085,.008,.08,.143),(ank.x,-.09,.03,.083,.148),(ank.x,-.078,.073,.079,.134),
                  (ank.x,-.031,.153,.067,.087)],'foot'+side,'iron' if kind=='armored' else 'hide',16)
    glove_start=len(kit.v)
    gloves(kit,bones)
    for side,sign in [('l',1),('r',-1)]:
        p=bones['tool'+side][0]
        for i in range(4):
            y=(i-1.5)*.021
            bone('finger'+str(i)+side,p+V((sign*.033,y,.008)),p+V((sign*.018,y,-.028)),'hand'+side)
        bone('thumb'+side,p+V((sign*.010,-.018,.021)),p+V((-sign*.027,-.042,.014)),'hand'+side)
        for i in range(glove_start,len(kit.v)):
            if 'hand'+side not in kit.weights[i]:continue
            x,y,z=V(kit.v[i])-p
            if y<-.026 and sign*x<.008 and z>-.017:
                kit.weights[i]={'hand'+side:.19,'thumb'+side:.81}
            elif z<-.005 or (sign*x>.029 and abs(y)<.046):
                digit=max(0,min(3,round(y/.021+1.5)))
                w=float(np.clip((.016-z)/.036,.12,.89))
                kit.weights[i]={'hand'+side:1-w,'finger'+str(digit)+side:w}
    hood=kind in ('houndmaster','gunner')
    kit.loft([(0,-.030,z,x,y) for z,x,y in [(1.44,.092,.095),(1.50,.108,.118),(1.59,.112,.117),
             (1.67,.096,.101),(1.714,.050,.065),(1.724,.003,.003)]],'head','soot' if hood else 'iron',24)
    kit.loft([(0,-.025,1.402,.102,.094),(0,-.029,1.455,.104,.105),(0,-.032,1.497,.098,.101)],
             'neck','band',18)
    if kind=='gunner':
        for s in (-1,1):
            p=V((s*.052,-.142,1.587))
            kit.tube([p,p+V((0,-.031,0))],[.049,.047],'head','edge',14)
            kit.oval(p+V((0,-.033,0)),(.040,.013,.040),'head','soot',14,6)
            kit.oval(p+V((-.009,-.045,.009)),(.018,.003,.019),'head','glaze',9,4)
    else:
        kit.plate([(-.104,-.112,1.535),(-.064,-.160,1.608),(0,-.170,1.598),(.064,-.16,1.608),
                   (.104,-.112,1.535),(.059,-.13,1.472),(0,-.151,1.461),(-.059,-.13,1.472)],
                  'head','bone' if kind=='houndmaster' else 'edge' if kind=='tower' else 'iron')
        for s in (-1,1):
            kit.tube([(s*.013,-.171,1.584),(s*.052,-.165,1.591),(s*.091,-.138,1.58)],
                     [.008,.011,.002],'head','soot',8)
            kit.signal=True
            kit.oval((s*.046,-.174,1.587),(.012,.003,.004),'head','edge',8,4)
            kit.signal=False
    if kind=='tower':
        for jn in range(13):
            t=jn/12;p=V((0,.051+.32*t,1.68+.26*sin(t*pi*.88)))
            kit.tube([p,p+V((.008,.025,.065-.06*t)),p+V((.012,.075,.13-.116*t))],
                     [.027,.019,.001],'head','band' if jn%3 else 'soot',6,flat=.55)
    if kind=='houndmaster':
        rng=random.Random(9)
        for i in range(4):
            a=pi*(i+.5)/4
            rows=[[(cos(a+d)*(.196+.092*t),.034+sin(a+d)*(.13+.12*t),
                    1.405-t*(.617+.103*sin(i*1.4))+.044*t**4*cos(d*12+i))
                   for d in np.linspace(-.43,.43,7)] for t in np.linspace(0,1,9)]
            kit.panel(rows,'mantle'+str(i),'fur')
            for row in rows[:6]:
                for x,y,z in row[::2]:
                    drop=rng.uniform(.06,.14)
                    kit.tube([(x,y,z),(x*1.10,y+.034,z-.026),(x*1.18,y+.056,z-drop)],
                             [.038,.025,.002],'mantle'+str(i),'fur' if rng.random()<.62 else 'soot',5)
        kit.oval((.202,-.062,.85),(.102,.090,.143),'pelvis','hide',16,8)
        for i in range(3):
            kit.oval((.160+i*.043,-.123,.917+i*.010),(.034,.025,.035),'pelvis','band',8,6)
    if kind=='gunner':
        kit.oval((0,.138,1.167),(.173,.109,.257),'chest','cloth',16,8)
        for i in range(5):
            p=V((-.128+i*.063,.228,1.05));q=p+V((-.12+i*.059,.033,.35+(i%2)*.12))
            kit.tube([p,q],[.015,.019],'chest','wood',8)
            kit.tube([q+V((-.042,0,0)),q+V((.038,0,0))],[.034,.025],'chest','iron',8)
        for s in (-1,1):
            p=[(s*.141,.09,1.412),(s*.152,-.100,1.369),(s*.099,-.153,1.23),(s*.068,-.16,1.012)]
            kit.tube(p,[.027,.037,.029,.025],'chest','hide',8,flat=.36)
    if kind=='mace':
        for s in (-1,1):
            points=[(s*.131,-.079,1.391),(s*.143,-.158,1.339),(s*.134,-.191,1.19),(s*.079,-.181,.990)]
            kit.tube(points,[.025,.024,.022,.020],'chest','hide',8,flat=.45)
            for x,y,z in points[1:]:
                kit.oval((x,y-.019,z),(.014,.010,.013),'chest','edge',8,4)
    kit.v=[fit(v) for v in kit.v]
    bones={n:(fit(a),fit(b),parent) for n,(a,b,parent) in bones.items()}
    grip=bones['toolr'][0]
    F=V((0,-1,0))

    def swing_tip(name, p, parent):
        bones[name]=(p,p+V((0,0,.05)),parent)

    def shaft(a,b,r,joint):
        kit.tube([a,a.lerp(b,.09),a.lerp(b,.76),b],[r*.8,r,r*.86,r*.76],joint,'wood',12)
        for t in (.10,.34,.63,.84):
            p=a.lerp(b,t)
            kit.tube([p,p+F*.065],[r*1.25,r*1.26],joint,'hide' if t<.5 else 'iron',12)

    extra={}
    if kind=='armored':
        shaft(grip-F*.46,grip+F*1.42,.060,'toolr')
        p=grip+F*1.34
        for side in (-1,1):
            q=V((side,0,0))
            kit.tube([p+q*d for d in [.00,.13,.38,.47]],[.185,.207,.229,.172],'toolr','iron',8)
            kit.signal=True
            kit.tube([p+q*d for d in [.39,.465,.492]],[.218,.213,.161],'toolr','edge',8)
            kit.signal=False
            kit.tube([p+q*d for d in [.492,.501,.502]],[.161,.148,.001],'toolr','iron',8)
        swing_tip('contact',p+F*.219,'toolr')
    if kind in ('mace','houndmaster'):
        flail=kind=='mace'
        count=12 if flail else 10
        kit.tube([grip-F*.17,grip+F*.24],[.055,.046],'toolr','hide',12)
        kit.tube([grip+F*.18,grip+F*.25],[.051,.048],'toolr','edge',12)
        for i in range(count):
            n='lash'+str(i);length=.38 if flail else .57
            a=grip+F*(.23+i*length);b=a+F*length
            bones[n]=(a,b,'toolr')
            if flail:
                for k in range(2):
                    p=a.lerp(b,(k+.5)/2)
                    arc=[p+F*(.065*cos(t))+V((.047*sin(t),0,0) if k==0 else (0,0,.047*sin(t)))
                         for t in np.linspace(0,tau,9)]
                    kit.tube(arc,[.014]*len(arc),n,'iron',5)
            else:
                r=.022-i*.0017
                kit.tube([a-F*.012,a.lerp(b,.50),b+F*.012],[r+.002,r,r-.001],n,'rope',6)
        if flail:
            n='ball';a=b+F*.22
            bones[n]=(a,a+F*.18,'toolr')
            kit.oval(a,(.246,.246,.246),n,'iron',16,8)
            kit.signal=True
            for k in range(12):
                q=V((cos(k*2.4)*.77,sin(k*2.4)*.77,(k-5.5)/7)).normalized()
                kit.tube([a+q*.218,a+q*.269,a+q*.370],[.066,.050,.003],n,'edge',7)
            kit.signal=False
            swing_tip('contact',a,n)
        else:
            swing_tip('contact',b,'lash'+str(count-1))
    if kind=='tower':
        shaft(grip-F*.42,grip+F*1.48,.041,'toolr')
        kit.signal=True
        p=grip+F*1.42
        kit.tube([p,p+F*.16,p+F*.49],[.058,.112,.001],'toolr','edge',4,flat=.55)
        kit.signal=False
        swing_tip('contact',p+F*.49,'toolr')
        p=bones['tooll'][0]
        bones['shield']=(p,p+V((0,0,.32)),'tooll')
        for damage in range(3):
            extra['shield'+str(damage)]=tower_shield(p,damage)
    if kind=='gunner':
        p=grip+F*.12
        bones['powder']=(p,p+F*.12,'toolr')
        extra['powder']=powder(p)
    return bones,skin,kit,extra


def tower_shield(p,damage):
    gear=Gear()
    rows=[]
    for j,(z,w) in enumerate([(-.99,.37),(-.87,.66),(-.40,.73),(.19,.74),(.66,.74),(.93,.62),(1.02,.43)]):
        row=[]
        for x in np.linspace(-1,1,9):
            dent=damage*.098*np.exp(-11*((x-.28)**2+(z-.23)**2))
            row.append(p+V((x*w,-.14-.20*(1-x*x)+dent,z+(damage*.027*x if j>3 else 0))))
        rows.append(row)
    gear.panel(rows,'shield','iron')
    gear.panel([[v+V((0,.062,0)) for v in row[::-1]] for row in rows],'shield','wood')
    for rim in [rows[0],rows[-1],*[list(edge) for edge in zip(*rows)][::8]]:
        gear.tube(rim,[.040]*len(rim),'shield','edge',8)
        for q in rim[::2]:
            gear.oval(q+V((0,-.037,0)),(.032,.022,.032),'shield','bone',8,4)
    for s in (-1,1):
        gear.tube([p+V((0,-.366,.40)),p+V((s*.24,-.326,.17)),p+V((0,-.372,-.37))],
                  [.061,.058,.035],'shield','band',8,flat=.55)
        gear.tube([p+V((s*.26,-.23,z)) for z in (-.19,-.05,.05,.19)],
                  [.028,.049,.049,.029],'shield','hide',8)
    for i,trail in enumerate([
        [(.62,.81),(.38,.58),(.45,.32),(.14,.20),(.22,-.10)],
        [(-.69,-.64),(-.42,-.39),(-.56,-.19),(-.25,-.13),(-.31,.16)],
        [(.64,-.42),(.44,-.46),(.28,-.33),(.11,-.42),(-.06,-.24)],
    ][:0 if not damage else 1 if damage==1 else 3]):
        points=[]
        for x,z in trail:
            dent=damage*.098*np.exp(-11*((x/.74-.28)**2+(z-.23)**2))
            points.append(p+V((x,-.148-.20*(1-(x/.74)**2)+dent,z)))
        gear.tube(points,[.016,.025,.022,.017,.004],'shield','soot',6,flat=.67)
    return gear


def powder(p):
    g=Gear()
    g.tube([p+V((0,-.04,z)) for z in (-.24,-.18,.04,.26,.29)],[.19,.24,.26,.23,.18],'powder','paint',14)
    for z in (-.18,.19):
        g.tube([p+V((0,-.04,z)),p+V((0,-.04,z+.055))],[.246,.247],'powder','iron',14)
    g.tube([p+V((0,-.04,.265)),p+V((0,-.04,.292))],[.18,.152],'powder','wood',14)
    g.tube([p+V((0,-.04,.28)),p+V((.03,-.054,.36)),p+V((.071,-.079,.38))],[.024,.018,.006],'powder','rope',6)
    return g


def hound():
    g=Gear();bones={}
    def bone(n,a,b,parent=None):bones[n]=(V(a),V(b),parent)
    bone('pelvis',(0,.45,.65),(0,.10,.68))
    bone('chest',(0,.10,.68),(0,-.40,.76),'pelvis')
    bone('neck',(0,-.40,.76),(0,-.66,.90),'chest')
    bone('head',(0,-.66,.90),(0,-.90,.78),'neck')
    bone('jaw',(0,-.69,.78),(0,-.92,.72),'head')
    sections=[(-.70,.715,.094,.101),(-.54,.749,.145,.150),(-.34,.683,.211,.207),(-.12,.652,.210,.225),
              (.10,.661,.152,.176),(.31,.688,.124,.117),(.51,.665,.157,.157),(.71,.621,.155,.142),(.85,.621,.062,.07)]
    def bind(p):
        y=p[1]
        if y<-.44:return {'neck':min(1,(-y-.44)/.26),'chest':max(0,1-(-y-.44)/.26)}
        t=max(0,min(1,(y+.12)/.55))
        return {'chest':1-t,'pelvis':t}
    g.rings([[(w*cos(a),y,z+h*sin(a)) for a in np.linspace(tau,0,13)[:-1]] for y,z,w,h in sections],bind,'cloth')
    g.tube([(0,-.56,.79),(0,-.73,.861),(0,-.84,.827),(0,-1.016,.771)], [.137,.157,.118,.071],'head','cloth',12,flat=.83)
    g.tube([(0,-.69,.785),(0,-.82,.759),(0,-.997,.730)],[.101,.083,.048],'jaw','soot',10,flat=.46)
    g.oval((0,-1.006,.784),(.070,.047,.039),'head','soot',12,5)
    g.tube([(0,-.77,.751),(0,-.94,.724),(0,-1.004,.707)],[.028,.026,.005],'jaw','band',8,flat=.34)
    g.tube([(0,-.45,.765),(0,-.55,.799)],[.167,.159],'neck','hide',14)
    for i in range(8):
        a=tau*i/8;q=V((cos(a),0,sin(a)));p=V((0,-.49,.783))+q*.155
        g.tube([p,p+q*.066],[.021,.001],'neck','edge',6)
    for i,s in enumerate((-1,1)):
        bone('ear'+str(i),(s*.102,-.662,.93),(s*.176,-.634,1.10),'head')
        g.tube([(s*.097,-.66,.920),(s*.157,-.652,1.044),(s*.190,-.626,1.145)],
               [.065,.05,.002],'ear'+str(i),'soot',8,flat=.46)
        g.signal=True
        g.oval((s*.120,-.824,.858),(.017,.024,.017),'head','bone',8,4)
        g.signal=False
        for rear in (False,True):
            n=('rear' if rear else 'front')+str(i)
            y=.57 if rear else -.37
            points=[(s*.132,y,.595),(s*.155,y+(-.15 if rear else .11),.362),
                    (s*.154,y+(.081 if rear else .037),.128),(s*.157,y-.026,.049)]
            parent='pelvis' if rear else 'chest'
            for k in range(3):
                bone(n+str(k),points[k],points[k+1],parent if not k else n+str(k-1))
            for k,rs in enumerate([(.114,.094,.059) if rear else (.100,.091,.054),(.061,.049,.027),(.039,.029,.042)]):
                a,b=map(V,points[k:k+2])
                g.tube([a,a.lerp(b,.39),b],rs,n+str(k),'cloth' if k<2 else 'soot',10,flat=.88)
            g.oval(V(points[-1])+V((0,-.032,-.01)),(.056,.101,.035),n+'2','soot',9,4)
    pts=[V(p) for p in [(0,.699,.692),(0,.946,.670),(.044,1.18,.576),(.095,1.35,.52)]]
    for k in range(3):
        n='tail'+str(k)
        bone(n,pts[k],pts[k+1],'pelvis' if not k else 'tail'+str(k-1))
        g.tube(pts[k:k+2],[.055-k*.013,.047-k*.016],n,'cloth',8)
    return bones,g


def mortar(broken):
    g=Gear()
    bones={'pelvis':(V((0,0,0)),V((0,0,.2)),None),
           'tube':(V((0,.17,.51)),V((0,-.38,1.10)),'pelvis')}
    for i in range(5):
        x=(i-2)*.218
        shift=.13*cos(i*2.2) if broken else 0
        corners=[(-.086,.129),(-.103,.142),(-.099,.182),(-.081,.194),
                 (.081,.194),(.104,.181),(.104,.142),(.090,.128)]
        rings=[[(x+dx,y+shift,z+(.008*cos(i) if broken else 0)) for dx,z in corners]
               for y in (-.535,-.518,.485,.510)]
        g.rings(rings,'pelvis','wood')
        for end in (rings[0],rings[-1][::-1]):
            g.face([g.vert(p,'pelvis') for p in end],
                   [(.5+(p[0]-x)*4,(p[2]-.12)*12) for p in end],'wood')
        for y in (-.40,.39):
            g.oval((x,y+shift,.194),(.025,.025,.019),'pelvis','edge',8,4)
    for s in (-1,1):
        x=s*.42
        g.tube([(x,.50,.084),(x,-.51,.11)],[.125,.119],'pelvis','wood',6,flat=.75)
        g.tube([(x,.29,.185),(x,.03,.51),(x,-.27,.21)],[.081,.089,.096],'pelvis','iron',7)
    start=bones['tube'][0];d=(bones['tube'][1]-start).normalized()
    if broken:d=V((.74,-.64,.073)).normalized();start=V((-.30,.12,.24))
    def at(t):return start+d*t
    across=d.cross(V((1,0,0))).normalized()
    side=across.cross(d).normalized()
    def bore(profile,kind):
        # Retain the same radial basis around the lip and down the bore.
        g.rings([[at(t)+radius*(side*cos(a)+across*sin(a)) for a in np.linspace(0,tau,21)[:-1]]
                 for t,radius in profile],'tube',kind)
    span=.57 if broken else .84
    g.tube([at(-.14),at(0),at(.22),at(span-.12),at(span)],[.191,.255,.222,.230,.267],
           'tube','iron',20)
    for t in (.09,span-.095):
        g.tube([at(t),at(t+.065)],[.265,.272],'tube','edge',20)
    g.signal=not broken
    bore([(span-.026,.269),(span+.015,.279),(span+.031,.264),(span+.027,.182)],'edge')
    g.signal=False
    bore([(span+.027,.182),(span-.065,.179),(span-.279,.168),(span-.300,.001)],'soot')
    if broken:
        for i in range(4):
            a=.47+i*1.34
            p=at(span-.11)+V((.2*cos(a),.235*sin(a),.06*cos(a)))
            g.tube([p,p+d*(.28-.038*i)],[.058,.002],'tube','edge',6)
    return bones,g
