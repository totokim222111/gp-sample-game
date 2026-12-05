"""MPFB landmark fitting and continuous lofts in Blender metres. Forward is -Y."""
import math
import bpy
import numpy as np
from math import sin, cos, pi, tau
from mathutils import Vector
from hero_mesh import Surface
from hero_source import anatomy
from army_mesh import simplify
from army_atlas import TILE

V=Vector


class Shell(Surface):
    signal=False

    def face(self,indices,uv,kind,slot=0):
        self.f.append(indices)
        self.slots.append(int(self.signal))
        row,col=divmod(TILE[kind],4)
        self.uv.extend([((col+.015+.97*u)/4,(row+.015+.97*v)/4) for u,v in uv])

    def link(self,center,radius,b,kind,turn=0):
        p=V(center)
        right=V((cos(turn),sin(turn),0))
        path=[p+right*radius*.73*cos(t)+V((0,0,radius*sin(t))) for t in np.linspace(0,tau,15)]
        self.tube(path,[radius*.19]*len(path),b,kind,6)

    def panel(self,rows,b,kind):
        self.rings(rows,b,kind,closed=False)


def attach(kind,bones,shells,mats):
    arm=bpy.data.armatures.new(kind+' skeleton')
    rig=bpy.data.objects.new(kind,arm);bpy.context.collection.objects.link(rig)
    bpy.context.view_layer.objects.active=rig;rig.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    for name,(a,b,parent) in bones.items():
        bone=arm.edit_bones.new(name);bone.head=a;bone.tail=b
        if parent:bone.parent=arm.edit_bones[parent]
    bpy.ops.object.mode_set(mode='OBJECT')
    for mesh,limit in shells:
        ob=mesh.object(kind+' surface',mats)
        simplify(ob,limit)
        ob.parent=rig
        mod=ob.modifiers.new('Skeleton','ARMATURE');mod.object=rig
    return rig,bones


def human(kind,mats,height):
    giant=kind=='breaker'
    vertices,faces,joints,native=anatomy('male.target.gz')
    j={k:V(p) for k,p in joints.items()}
    def fit(p):
        x,y,z=p
        shoulder=np.interp(z,[0,.76,1.04,1.31,1.45,1.55],[1,1,1.14,1.43,1.43,1.06]) if giant else .82
        if abs(x)>.38 and giant:shoulder+=.23
        if giant:
            z=np.interp(z,[0,.87,1.35,1.55,1.72,2],[0,.82,1.39,1.55,1.72,2])
        else:
            z+=.085*max(0,min(z/.90,(1.49-z)/.59))
        return V((x*shoulder,y*(1.35 if giant else .87),z))*(height/1.724)
    bones={}
    def joint(n,a,b,parent=None):bones[n]=(j[a],j[b],parent)
    for n,a,b,parent in [('pelvis','pelvis','spine-4',None),('spine','spine-4','spine-2','pelvis'),
                         ('chest','spine-2','neck','spine'),('neck','neck','head','chest'),('head','head','head-2','neck')]:
        joint(n,a,b,parent)
    for side in ('r','l'):
        for n,a,b,par in [('collar','clavicle','shoulder','chest'),('arm','shoulder','elbow','collar'),
                          ('fore','elbow','hand','arm'),('hand','hand','finger-3-1','fore'),
                          ('leg','upper-leg','knee','pelvis'),('shin','knee','ankle','leg'),('foot','ankle','toe-2-1','shin')]:
            joint(n+side,side+'-'+a,side+'-'+b,par if par in ('chest','pelvis') else par+side)
        for digit in range(1,6):
            joint('digit'+str(digit)+side,side+f'-finger-{digit}-1',side+f'-finger-{digit}-4','hand'+side)
        grip=j[side+'-finger-3-1']
        bones['tool'+side]=(grip,grip+V((0,-.1,0)),'hand'+side)
    for i in range(6):
        x=(i-2.5)*.059
        bones['coat'+str(i)]=(V((x,.10,1.02)),V((x,.19,.52)),'pelvis')
    skin=Shell();kit=Shell();used={}
    for f,uv in zip(faces,native):
        x,y,z=vertices[list(f)].mean(axis=0)
        if z>1.465 or z<.134 or (.88<z<1.38 and abs(x)<.162) or (giant and abs(x)>.406):continue
        ids=[]
        for k in f:
            if k not in used:
                p=V(vertices[k]);side='l' if p.x>0 else 'r'
                if abs(p.x)>.23 and p.z>.85:
                    names=[n+side for n in ['arm','fore','hand']+['digit'+str(i) for i in range(1,6)]]
                elif p.z<.91:names=['pelvis','leg'+side,'shin'+side,'foot'+side]
                else:names=['pelvis','spine','chest','collar'+side,'arm'+side]
                near=[]
                for n in names:
                    a,b,_=bones[n];d=b-a
                    near.append(((p-a-d*max(0,min(1,(p-a).dot(d)/d.length_squared))).length,n))
                (d1,n1),(d2,n2)=sorted(near)[:2];w=.5*max(0,1-(d2-d1)/.029)
                used[k]=skin.vert(fit(p),{n1:1-w,n2:w} if w else n1)
            ids.append(used[k])
        skin.face(ids,uv,'hide' if abs(x)>.405 else 'skin' if giant and abs(x)>.215 else 'soot')
    def shell(rows,b,material):
        kit.loft([(0,y,z,rx,ry) for z,y,rx,ry in rows],b,material,32)
    shell([(.87,.005,.19,.145),(1.01,.0,.178,.14),(1.17,.0,.17,.14),(1.32,-.01,.232,.16),(1.39,.0,.21,.13),(1.445,0,.09,.085)],'chest','mail' if giant else 'soot')
    for i in range(4 if giant else 3):
        z=1.025+i*.092
        rx=.184+i*.015;ry=.144+i*.007
        for side in (-1,1):
            a0=0 if side==1 else pi
            rows=[]
            for d,flare in [(0,1.03),(.013,1.045),(.066,1),(.106,.94)]:
                rows.append([(rx*flare*cos(a0+t),-.007+ry*flare*sin(a0+t),z+d+.032*cos(t)+side*.017*sin(t)-.035*max(0,-sin(a0+t))**8) for t in np.linspace(-1.68,1.56,17)])
            kit.panel(rows,'chest','iron' if giant else 'hide')
    shell([(.939,0,.194,.15),(.956,0,.198,.151),(1.009,0,.186,.144)],'pelvis','band')
    for i in range(12):
        a=tau*i/12
        kit.oval((.196*cos(a),.152*sin(a),.981),(.009,.009,.009),'pelvis','edge',8,4)
    for i in range(12):
        a=tau*i/12
        length=(.32 if giant else .69)*(.86+.16*cos(i*3.4))
        rows=[]
        for t in [0,.13,.48,.81,1]:
            rows.append([((.183+.096*t)*cos(a+d),(.146+.092*t)*sin(a+d)+.065*t,.95-length*t+.047*t**4*cos(d*12+i)) for d in np.linspace(-.27,.27,7)])
        kit.panel(rows,'coat'+str(i%6) if sin(a)>.05 else 'leg'+('l' if cos(a)>0 else 'r'),'iron' if giant and i%2 else 'soot')
    for side,sign in [('l',1),('r',-1)]:
        sh=j[side+'-shoulder'];el=j[side+'-elbow'];wr=j[side+'-hand']
        for i in range(3):
            p=sh.lerp(el,.06+.18*i)
            kit.oval(p+V((sign*.014,0,.018)),(.114-.013*i,.118-.014*i,.084-.009*i),'arm'+side,'iron' if giant or i==0 else 'hide',18,8)
        for i in range(4):
            t=.12+i*.19
            kit.tube([el.lerp(wr,t),el.lerp(wr,t+.14)],[.061-.019*t,.059-.019*t],'fore'+side,'iron' if giant else 'band' if i==2 else 'hide',18)
        knee=j[side+'-knee'];ank=j[side+'-ankle']
        kit.tube([ank,ank.lerp(knee,.24),ank.lerp(knee,.75),knee],[.065,.071,.082,.061],'shin'+side,'hide',18)
        kit.oval(knee+V((0,-.046,0)),(.079,.055,.10),'shin'+side,'iron',18,8)
        kit.loft([(ank.x,-.093,.004,.079,.152),(ank.x,-.093,.03,.083,.153),(ank.x,-.081,.074,.079,.141),(ank.x,-.032,.15,.063,.086)],'foot'+side,'hide',24)
        for i in range(4):
            t=.24+.18*i
            kit.tube([ank.lerp(knee,t),ank.lerp(knee,t+.047)],[.077,.077],'shin'+side,'iron' if giant else 'band',16)
    # Deep eye sockets under projecting brows, hinged cheek pieces and a fluted muzzle.
    shell([(1.43,-.025,.082,.087),(1.51,-.036,.108,.109),(1.61,-.041,.112,.116),(1.683,-.036,.092,.095),(1.724,-.032,.001,.001)],'head','iron' if giant else 'soot')
    for s in (-1,1):
        mask='iron' if giant else 'bone'
        kit.panel([[(s*x,y,z) for x,y,z in row] for row in [
            [(.006,-.172,1.585),(.054,-.161,1.603),(.107,-.105,1.603)],
            [(.004,-.179,1.624),(.055,-.166,1.631),(.115,-.103,1.627)],
            [(.003,-.135,1.687),(.058,-.128,1.671),(.102,-.086,1.647)]]],'head',mask)
        if giant:
            kit.panel([[(s*x,y,z) for x,y,z in row] for row in [
                [(.010,-.159,1.473),(.062,-.133,1.503),(.096,-.095,1.513)],
                [(.012,-.179,1.55),(.067,-.152,1.561),(.109,-.111,1.574)],
                [(.014,-.17,1.582),(.064,-.149,1.581),(.107,-.109,1.598)]]],'head',mask)
        else:
            # Cut away the lower orbit. The zygomatic arch sweeps back to the hood.
            path=[(s*.018,-.176,1.583),(s*.039,-.17,1.573),(s*.063,-.154,1.575),
                  (s*.081,-.143,1.586),(s*.109,-.111,1.602)]
            kit.tube(path,[.011,.009,.010,.014,.008],'head','bone',14,flat=.77)
            kit.tube([(s*.105,-.115,1.591),(s*.074,-.146,1.564),(s*.057,-.158,1.539),(s*.04,-.162,1.485)],
                     [.016,.019,.014,.002],'head','bone',14,flat=.70)
            kit.panel([[(s*x,y,z) for x,y,z in row] for row in [
                [(.004,-.179,1.482),(.019,-.177,1.509),(.034,-.159,1.519)],
                [(.003,-.202,1.548),(.019,-.199,1.559),(.037,-.169,1.557)],
                [(.003,-.19,1.584),(.019,-.179,1.598),(.042,-.166,1.58)],
                [(.003,-.168,1.648),(.015,-.169,1.629),(.044,-.163,1.616)]]],'head','bone')
        kit.signal=True
        kit.oval((s*.047,-.155,1.594),(.021,.007,.006),'head','edge',14,5)
        kit.signal=False
        # Rolled brow and pale cheek rim interrupt the planar iron/bone shell.
        kit.tube([(s*.006,-.174,1.588),(s*.037,-.172,1.597),(s*.069,-.153,1.607),(s*.106,-.108,1.606)],
                 [.003,.005,.006,.003],'head','edge' if giant else 'bone',10)
        for x,y,z in [(.087,-.128,1.619),(.086,-.124,1.566),(.055,-.151,1.52)]:
            kit.oval((s*x,y-.004,z),(.0048,.004,.0048),'head','edge',10,6)
        for i in range(3 if giant else 0):
            x=.024+i*.023
            kit.tube([(s*x,-.166+i*.007,1.554),(s*x,-.158+i*.008,1.501+i*.006)],[.004,.003],'head','soot',7)
    shell([(1.419,0,.117,.105),(1.449,-.008,.124,.11),(1.48,-.015,.104,.099)],'neck','band')
    for i in range(2):
        s=1-2*i
        bones['toes'+str(i)]=(j[('l' if s>0 else 'r')+'-toe-2-1'],V((s*.19,-.23,.025)),'foot'+('l' if s>0 else 'r'))
        kit.oval((s*.19,-.185,.052),(.07,.062,.037),'toes'+str(i),'iron' if giant else 'hide',18,7)
    if giant:
        for i in range(21):
            t=i/20
            kit.link((-.213+.42*t,-.122-.06*sin(pi*t),1.36-.21*sin(pi*t)),.023,'chest','edge',i*pi/2)
        for i in range(5):
            start=V((-.145+i*.067,.113,1.24+.049*(i%3)))
            end=start+V((-.11+.049*i,.21,.30+.12*(i%2)))
            kit.tube([start,end],[.008,.006],'chest','wood')
            kit.tube([end.lerp(start,.19),end],[.022,.008],'chest','cloth',4)
    else:
        # Thick hood framing the bone mask, clasp and diagonal cartridge sling.
        hood=[]
        for z,rx,ry in [(1.427,.142,.136),(1.48,.127,.135),(1.59,.126,.142),(1.666,.108,.128),(1.712,.070,.087),(1.732,.004,.006)]:
            hood.append([(rx*cos(a),-.025+ry*sin(a),z+.009*cos(3*a)) for a in np.linspace(-.90,pi+.90,28)])
        kit.panel(hood,'head','soot')
        ribbon=[]
        for t in np.linspace(0,1,15):
            ribbon.append([(.093+.043*t+.016*sin(5*t)+d,-.131+.16*t,1.62-.39*t-.035*t*d/.023) for d in [-.023,0,.023]])
        kit.panel(ribbon,'head','band')
        path=[(-.15,-.098,1.40),(-.13,-.156,1.35),(-.052,-.178,1.253),(.044,-.172,1.15),(.134,-.122,1.043),(.17,-.041,1.002)]
        kit.panel([[(x-.019,y-.004,z-.009),(x+.019,y-.004,z+.009)] for x,y,z in path],'chest','hide')
        for i in range(6):
            p=V((-.112+.035*i,-.165,1.324-.036*i))
            kit.tube([p-V((.012,0,.017)),p,p+V((.018,0,.024))],[.004,.006,.003],'chest','bone',8)
        for i in range(6):
            a=pi*(i+.5)/6
            rows=[]
            for t in [0,.15,.45,.78,1]:
                rows.append([((.14+.18*t)*cos(a+d),(.12+.25*t)*sin(a+d)+.075*t,1.423-1.08*t+.07*t**4*cos(i*2+d*9)) for d in np.linspace(-.30,.30,7)])
            kit.panel(rows,'coat'+str(i),'soot')
    kit.v=[fit(v) for v in kit.v]
    bones={n:(fit(a),fit(b),par) for n,(a,b,par) in bones.items()}
    if giant:
        for side,sign in [('l',1),('r',-1)]:
            grip=bones['tool'+side][0];wrist=bones['hand'+side][0];hand='hand'+side
            kit.tube([wrist,wrist.lerp(grip,.65),grip+V((sign*.155,0,.081)),grip+V((sign*.162,0,.009))],
                     [.108,.124,.113,.066],hand,'hide',14,flat=.83)
            kit.oval(grip+V((sign*.139,0,.057)),(.082,.146,.099),hand,'iron',14,7)
            for i in range(4):
                y=(i-1.5)*.077
                path=[(sign*.149,y,.088),(sign*.194,y,-.022),(sign*.120,y,-.143),
                      (sign*.005,y-.008,-.197),(-sign*.081,y-.008,-.158),(-sign*.099,y-.016,-.123)]
                kit.tube([grip+V(p) for p in path],[.044,.041,.038,.032,.028,.022],hand,'hide',10)
                kit.oval(grip+V((sign*.180,y,-.014)),(.029,.032,.051),hand,'edge',8,5)
            kit.tube([grip+V(p) for p in [(sign*.095,-.099,.096),(.01,-.16,.159),
                     (-sign*.10,-.103,.138),(-sign*.145,-.084,.061)]],[.063,.057,.049,.029],hand,'hide',12)
    for side in (['r'] if giant else ['r','l']):
        grip=bones['tool'+side][0];bind='tool'+side
        F=V((0,-1,0))
        def at(d):return grip+F*d
        if giant:
            kit.tube([at(-.65),at(-.58),at(2.99),at(3.26)],[.11,.14,.16,.10],bind,'wood',20)
            for d in [-.59,-.15,.29,.76,1.88,2.15]:
                kit.tube([at(d),at(d+.12)],[.161,.164],bind,'hide' if d<1 else 'iron',18)
            # A salvaged gate ram with strapped octagonal striking faces.
            kit.tube([at(2.36),at(2.46),at(3.37),at(3.46)],[.35,.505,.505,.46],bind,'wood',8,flat=.85)
            for d,r,kind2 in [(2.40,.51,'iron'),(2.53,.56,'wood'),(2.89,.56,'iron'),(3.02,.55,'wood'),(3.23,.6,'edge')]:
                kit.signal=d>3.2
                kit.tube([at(d),at(d+.10),at(d+.24)],[r*.92,r,r*.98],bind,kind2,8,flat=.85)
            kit.tube([at(3.47),at(3.5)],[.588,.001],bind,'iron',8,flat=.85);kit.signal=False
        else:
            s=1 if side=='l' else -1
            kit.tube([at(-.27),at(.18)],[.047,.048],bind,'hide',14)
            kit.tube([at(.17)+V((-.17,0,.04)),at(.17),at(.17)+V((.17,0,.04))],[.022,.05,.022],bind,'bone',12)
            rows=[]
            for t in np.linspace(0,1,19):
                p=at(.19+1.88*t)+V((s*.38*t**2,0,.115*t*t))
                w=.091*(1+.32*sin(pi*t))*(1-t**7)+.002
                rows.append([p+V((0,0,-w)),p+V((.025,0,0)),p+V((0,0,w)),p-V((.025,0,0))])
            kit.rings(rows[:14],bind,'edge')
            kit.signal=True;kit.rings(rows[13:],bind,'edge');kit.signal=False
        bones['tip'+side]=(at(3.49) if giant else rows[-1][0], at(3.49 if giant else 2.07)+V((0,0,.05)),bind)
    if giant:
        p=bones['tooll'][0];bones['pillar']=(p,p+V((0,0,.2)),'tooll')
        kit.tube([p+V((0,0,z)) for z in [-1,-.94,.8,1.1]],[.32,.4,.42,.32],'pillar','vellum',9)
    return attach(kind,bones,[(skin,7600),(kit,21200)],mats)
