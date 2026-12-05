"""Rest mesh, joint landmarks, fitted equipment and skin weights, in metres."""
import bpy
import math
import numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
from hero_atlas import INDEX
from hero_source import anatomy
from hero_face import sculpt
from math import sin,cos,pi,exp
V=Vector
UP=V((0,0,1))


class Surface:
    def __init__(self):
        self.v=[]; self.weights=[]; self.f=[]; self.uv=[]; self.slots=[]

    def vert(self,p,b):
        self.v.append(tuple(p));self.weights.append({b:1} if isinstance(b,str) else b)
        return len(self.v)-1

    def face(self,indices,uv,kind,slot=0):
        self.f.append(indices);self.slots.append(slot)
        i=INDEX.get(kind,0)
        if slot==1:
            start,end={'brow':(.761,.904),'eyelash':(.916,.994)}.get(kind,(.003,.747))
            self.uv.extend([(start+(end-start)*u,v) for u,v in uv])
            return
        self.uv.extend([((i%4+.012+.976*u)/4,(i//4+.012+.976*v)/4) for u,v in uv])

    def rings(self,rows,b,kind,slot=0,closed=True):
        n=len(rows[0]);ids=[]
        for j,row in enumerate(rows):
            ids.append([self.vert(p,b(p) if callable(b) else b) for p in row])
            if not j:continue
            for i in range(n if closed else n-1):
                k=(i+1)%n;w=n if closed else n-1
                self.face([ids[j-1][i],ids[j-1][k],ids[j][k],ids[j][i]],
                    [(i/w,(j-1)/(len(rows)-1)),((i+1)/w,(j-1)/(len(rows)-1)),((i+1)/w,j/(len(rows)-1)),(i/w,j/(len(rows)-1))],kind,slot)

    def loft(self,rows,b,kind,n=24,slot=0):
        self.rings([[(x+rx*cos(2*pi*i/n),y+ry*sin(2*pi*i/n),z) for i in range(n)] for x,y,z,rx,ry in rows],b,kind,slot)

    def tube(self,points,radii,b,kind,n=8,slot=0,flat=1):
        pts=list(map(V,points));rows=[]
        for i,(p,r) in enumerate(zip(pts,radii)):
            d=(pts[min(i+1,len(pts)-1)]-pts[max(i-1,0)]).normalized()
            side=V((1,0,0)) if abs(d.x)<.88 else V((0,1,0))
            side=(side-d*side.dot(d)).normalized();across=d.cross(side)
            rows.append([p+float(r)*(side*cos(2*pi*j/n)+flat*across*sin(2*pi*j/n)) for j in range(n)])
        self.rings(rows,b,kind,slot)

    def oval(self,p,r,b,kind,n=12,m=8):
        self.loft([(p[0],p[1],p[2]-r[2]*cos(i*pi/m),r[0]*max(.008,sin(i*pi/m)),r[1]*max(.008,sin(i*pi/m))) for i in range(m+1)],b,kind,n)

    def object(self,name,mats):
        mesh=bpy.data.meshes.new(name);mesh.from_pydata(self.v,[],self.f);mesh.update()
        ob=bpy.data.objects.new(name,mesh);bpy.context.collection.objects.link(ob)
        for mat in mats:mesh.materials.append(mat)
        uv=mesh.uv_layers.new();uv.data.foreach_set('uv',np.asarray(self.uv,np.float32).ravel())
        mesh.polygons.foreach_set('use_smooth',np.ones(len(self.f),bool));mesh.polygons.foreach_set('material_index',self.slots)
        groups={}
        for i,weights in enumerate(self.weights):
            for n,w in weights.items():
                if n not in groups:groups[n]=ob.vertex_groups.new(name=n)
                groups[n].add([i],w,'REPLACE')
        return ob


def build(mats):
    vertices,faces,j,uvfaces=anatomy()
    sculpt(vertices)
    j={k:V(v) for k,v in j.items()}
    bones={}
    def bone(name,start,end,parent=None):
        bones[name]=(V(start),V(end),parent)
    bone('pelvis',j['pelvis'],j['spine-4'])
    for n,a,b,p in [('spine1','spine-4','spine-2','pelvis'),('spine2','spine-2','spine-1','spine1'),('chest','spine-1','neck','spine2'),('neck','neck','head','chest'),('head','head','head-2','neck')]:
        bone(n,j[a],j[b],p)
    for side in ['l','r']:
        s='_'+side
        def limb(n,a,b,parent):
            bone(n+s,j[side+'-'+a],j[side+'-'+b],parent)
        limb('clavicle','clavicle','shoulder','chest');limb('upperarm','shoulder','elbow','clavicle'+s)
        limb('forearm','elbow','hand','upperarm'+s);limb('hand','hand','finger-3-1','forearm'+s)
        for finger,k in [('thumb',1),('index',2),('fingers',4)]:
            for h in range(2):
                limb(finger+str(h+1),f'finger-{k}-{h+1}',f'finger-{k}-{2 if h==0 else 4}',('hand' if not h else finger+'1')+s)
        limb('thigh','upper-leg','knee','pelvis');limb('shin','knee','ankle','thigh'+s)
        limb('foot','ankle','toe-2-1','shin'+s);limb('toe','toe-2-1','foot-2','foot'+s)
    braid=[V((-.014-.020*t,.038+.104*sin(t*pi*.66),1.609-.57*t)) for t in np.linspace(0,1,5)]
    scarf=[V((.055+.122*t,.045+.105*t,1.43-.66*t)) for t in np.linspace(0,1,5)]
    for name,pts,parent in [('braid',braid,'head'),('scarf',scarf,'chest')]:
        for i in range(4):bone(name+str(i),pts[i],pts[i+1],parent if not i else name+str(i-1))
    grip=j['r-finger-3-1']+V((.018,0,-.008));forward=V((0,-1,0))
    bone('spear',grip,grip+forward*.3,'hand_r')
    for n,d in [('tipFront',1.3),('tipBack',-1.3)]:
        bone(n,grip+forward*d,grip+forward*(d+.012),'spear')
    arm=bpy.data.armatures.new('Lancer skeleton');rig=bpy.data.objects.new('Lancer',arm);bpy.context.collection.objects.link(rig)
    bpy.context.view_layer.objects.active=rig;rig.select_set(True);bpy.ops.object.mode_set(mode='EDIT')
    for n,(a,b,parent) in bones.items():
        eb=arm.edit_bones.new(n);eb.head=a;eb.tail=b
        if parent:eb.parent=arm.edit_bones[parent]
    bpy.ops.object.mode_set(mode='OBJECT')
    skin=Surface(); kit=Surface()
    tree=BVHTree.FromPolygons(vertices.tolist(),faces)
    def front(x,z):
        p,*_=tree.ray_cast((x,-.7,z),(0,1,0))
        return p.y if p else -.14
    def weights(p):
        x,y,z=p;s='_l' if x>0 else '_r';x=abs(x)
        if z>1.48 and x<.14:return {'head':1}
        if z>1.435 and x<.09:return {'neck':1}
        if (x>.2 or (x>.135 and z>1.30)) and z>.89:
            names=[n+s for n in ['upperarm','forearm','hand','thumb1','thumb2','index1','index2','fingers1','fingers2']]
            if z>1.30:names+=['clavicle'+s,'chest']
        elif z<.93:names=['pelvis','thigh'+s,'shin'+s,'foot'+s,'toe'+s]
        else:names=['pelvis','spine1','spine2','chest','neck']
        dists=[]
        for n in names:
            a,b,_=bones[n];d=b-a
            nearest=a+d*min(.97,max(.03,(V(p)-a).dot(d)/d.length_squared))
            dists.append(((V(p)-nearest).length,n))
        near=sorted(dists)[:3];smooth=.009 if x>.35 else .028
        w=[exp(-((d-near[0][0])/smooth)**2) for d,n in near]
        return {n:v/sum(w) for v,(_,n) in zip(w,near) if v>.003}
    # The tailored harness covers the central torso and greaves cover the lower shins.
    # Retain the actual head, hands, legs and upper arms. No hidden duplicate body.
    used={}
    for f,native in zip(faces,uvfaces):
        tri=vertices[list(f)];x,y,z=tri.mean(axis=0);ax=abs(x)
        if .85<z<1.399 and ax<(.166 if z>1.3 else .19):continue
        if z<.305:continue
        typ='skin'
        if z<.88:typ='linen'
        if ax>.374 and z<1.087:typ='glove'
        if z>1.46 and all(.62<=u<=1 and .22<=v<=.78 for u,v in native):typ='face'
        uv=[];idx=[]
        for k in f:
            if k not in used:used[k]=skin.vert(vertices[k],weights(vertices[k]))
            idx.append(used[k]);px,py,pz=vertices[k]
            uv.append((.5+px*.85,.03+.54*pz))
        if typ=='face':uv=[((u-.62)/.38,(v-.22)/.56) for u,v in native]
        skin.face(idx,uv,typ)
    body=skin.object('Fitted anatomy',mats)
    bpy.context.view_layer.objects.active=body
    mod=body.modifiers.new('Silhouette reduction','DECIMATE');mod.ratio=.42
    bpy.ops.object.modifier_apply(modifier=mod.name)
    def shell(rows,kind,bind=weights,n=28):
        kit.loft([(0,y,z,rx,ry) for z,y,rx,ry in rows],bind,kind,n)
    shell([(.923,-.031,.181,.132),(.984,-.048,.167,.123),(1.06,-.065,.143,.107),(1.14,-.066,.148,.107),(1.23,-.059,.165,.128),(1.286,-.052,.177,.139),(1.34,-.039,.183,.118),(1.39,-.009,.18,.086),(1.428,-.013,.089,.063)],'scale')
    for z,y,rx,ry,width,kind in [(1.045,-.062,.153,.117,.057,'leather'),(1.019,-.057,.157,.12,.008,'bronze'),(1.071,-.06,.151,.115,.008,'bronze')]:
        shell([(z-width/2,y,rx,ry),(z+width/2,y,rx,ry)],kind)
    # Diagonal baldric follows the cuirass around both shoulder and back.
    path=[(-.115,-.062,1.407),(-.105,-.137,1.35),(-.06,-.184,1.282),(.019,-.193,1.215),(.087,-.153,1.13),(.133,-.096,1.065),(.145,-.02,1.055),(.111,.031,1.13),(.038,.070,1.22),(-.06,.080,1.32),(-.115,.039,1.395),(-.115,-.062,1.407)]
    kit.rings([[(x-.019,y,z-.009),(x+.019,y,z+.009)] for x,y,z in path],weights,'leather',closed=False)
    for x,y,z in [(-.067,-.183,1.289),(-.077,-.178,1.305),(.016,-.186,1.048)]:
        kit.tube([(x-.021,y,z-.007),(x+.021,y,z+.007)],[.004,.004],weights,'bronze',8)
    # Split leather tassets have deep notches and backed metal lames.
    for panel in range(8):
        mid=2*pi*panel/8; bind='thigh_l' if cos(mid)>0 else 'thigh_r'
        rows=[]
        for t in [0,.16,.51,.86,1]:
            row=[]
            for k in range(6):
                a=mid+(k/5-.5)*(.78-.08*t)
                row.append(((.179+.052*t)*cos(a),-.035+(.135+.025*t)*sin(a),.995-.281*t-.049*t*sin(pi*k/5)**2))
            rows.append(row)
        skirt_weights=lambda p,b=bind: {'pelvis':max(.04,min(.97,(p[2]-.69)/.3)),b:1-max(.04,min(.97,(p[2]-.69)/.3))}
        kit.rings(rows,skirt_weights,'leather',closed=False)
        for t in [.15,.36,.57]:
            plate=[]
            for dt in [0,.12,.19]:
                row=[]
                for k in range(6):
                    a=mid+(k/5-.5)*.624
                    row.append(((.187+.05*(t+dt))*cos(a),-.035+(.145+.019*(t+dt))*sin(a),.99-.281*(t+dt)-.019*sin(pi*k/5)))
                plate.append(row)
            kit.rings(plate,skirt_weights,'steel',closed=False)
    for s,side in [(1,'l'),(-1,'r')]:
        suffix='_'+side
        shoulder=j[side+'-shoulder'];elbow=j[side+'-elbow'];wrist=j[side+'-hand']
        sleeve=[shoulder.lerp(elbow,t) for t in [-.09,.08,.31,.51,.56]]
        kit.tube(sleeve,[.061,.083,.072,.061,.057],'upperarm'+suffix,'linen',18)
        kit.tube(sleeve[-2:],[.063,.058],'upperarm'+suffix,'glove',18)
        if side=='l':
            for dz,rad in [(0,.105),(.030,.098),(.060,.081)]:
                kit.loft([(s*.194,-.023,1.305+dz,rad,.096),(s*.194,-.023,1.319+dz,rad+.003,.098),(s*.187,-.018,1.367+dz,rad*.73,.076),(s*.18,-.018,1.385+dz,.018,.021)],'upperarm_l','steel')
                kit.loft([(.194,-.023,1.309+dz,rad+.002,.099),(.194,-.023,1.315+dz,rad+.004,.101)],'upperarm_l','bronze')
        a=elbow.lerp(wrist,.14);b=elbow.lerp(wrist,.87)
        kit.tube([a,a.lerp(b,.17),b],[.049,.054,.038],'forearm'+suffix,'leather',16)
        for t in [.10,.72,.92]:
            p=a.lerp(b,t);r=.056-.016*t
            kit.tube([p,p+(b-a)*.05],[r,r],'forearm'+suffix,'steel',14)
        knee=j[side+'-knee'];ank=j[side+'-ankle']
        kit.tube([ank,ank.lerp(knee,.29),ank.lerp(knee,.67),ank.lerp(knee,.93)],[.049,.059,.069,.061],'shin'+suffix,'leather',18)
        kit.oval((knee.x,knee.y-.037,knee.z-.033),(.065,.056,.084),'shin'+suffix,'steel',14)
        kit.oval((ank.x,ank.y-.034,.252),(.054,.041,.147),'shin'+suffix,'steel',14)
        for z,rad in [(.16,.062),(.33,.071)]:
            p=ank.lerp(knee,(z-ank.z)/(knee.z-ank.z))
            kit.loft([(p.x,p.y,z,rad,rad+.002),(p.x,p.y,z+.014,rad,rad+.003)],'shin'+suffix,'leather',18)
        kit.loft([(ank.x,-.096,.014,.064,.132),(ank.x,-.096,.034,.066,.132),(ank.x,-.1,.063,.063,.122),(ank.x,-.071,.101,.057,.086),(ank.x,-.043,.13,.050,.059)],'foot'+suffix,'glove',18)
        kit.loft([(ank.x,-.096,.006,.065,.134),(ank.x,-.096,.021,.067,.134)],'foot'+suffix,'sole',18)
    shell([(1.395,-.015,.13,.088),(1.417,-.018,.128,.094),(1.437,-.014,.105,.08),(1.453,-.016,.090,.072)],'scarf','chest')
    def chain(p,pts,name):
        t=min(3.999,max(0,(pts[0].z-p[2])/(pts[0].z-pts[-1].z)*4-.35));a=int(t);b=min(3,a+1)
        return {name+str(a):1} if a==b else {name+str(a):1-(t-a),name+str(b):t-a}
    # A bias-cut wrap rises around the neck before both ends fall from the nape.
    wrap=[]
    for a in np.linspace(-.2,2.28*pi,40):
        h=1.406+.036*a/(2*pi)
        wrap.append([(.101*cos(a),-.026+.076*sin(a),h-.009),
                     (.105*cos(a),-.026+.078*sin(a),h+.003),
                     (.092*cos(a),-.026+.071*sin(a),h+.022)])
    kit.rings(wrap,'chest','scarf',closed=False)
    for side,length in [(1,.64),(-1,.48)]:
        rows=[]
        for t in np.linspace(0,1,17):
            width=.042*(1-.48*t)
            p=V((side*(.032+.094*t+.020*sin(4*t)),.059+.109*sin(1.72*t),1.438-length*t))
            rows.append([p+V(((k/4-.5)*2*width,.011*sin(k*1.8+side*t*3)+.018*sin(t*pi),-.038*t**5*k/4)) for k in range(5)])
        kit.rings(rows,lambda p:chain(p,scarf,'scarf'),'scarf',closed=False)
    # Radial samples from outside meet the anatomical skull. The swept fringe
    # uses the same surface, so a missed frontal ray cannot leave a floating card.
    center=V((0,-.052,1.615))
    def hairpoint(theta,phi,margin):
        dx,dy,dz=sin(phi)*cos(theta),sin(phi)*sin(theta),cos(phi)
        ray=V((dx*.086,dy*.104,dz*.100))
        fallback=center+ray
        direction=ray.normalized()
        pos,*_=tree.ray_cast(center+direction*.25,-direction,.25)
        if pos is None or (pos-center).length<.060:pos=fallback
        return pos+direction*margin
    def hairline(a):
        return 1.79+.58*sin(a)+.13*cos(2*a)+.09*cos(a)
    cap=[]
    for t in np.linspace(.002,1,15):
        cap.append([hairpoint(a,hairline(a)*t,.0035) for a in np.arange(48)*2*pi/48])
    kit.rings(cap,'head','silver')
    def scalp_at(d,h):
        d=d.normalized()
        return hairpoint(math.atan2(d.y,d.x),math.acos(max(-1,min(1,d.z))),h)
    # Parts extend front to back. Each lock leaves a different point on the part,
    # sweeps over the skull, and overlaps the cards in the previous layer.
    for layer,count in enumerate((30,24,18)):
        for i in range(count):
            f=(i+.36*layer)/count
            a=2*pi*f
            frontness=max(0,-sin(a))
            root=V((.25+.10*sin(6*f),.78*sin(a)+.08*cos(a),.82)).normalized()
            end=hairline(a)+.07+.14*layer/2+.24*frontness*(.5-.5*cos(a))+.059*sin(i*4.7)
            dest=V((sin(end)*cos(a),sin(end)*sin(a),cos(end)))
            rows=[]
            for t in np.linspace(0,1,13):
                d=root.lerp(dest,t)
                d.x-=frontness*(.48+.13*layer)*sin(pi*t)
                d.y+=.095*cos(a)*sin(pi*t)
                tangent=dest-root+V((-frontness*(.48+.13*layer)*pi*cos(pi*t),.095*cos(a)*pi*cos(pi*t),0))
                cross=d.cross(tangent).normalized()
                width=(.14+.041*cos(i*2.7))*(1-.19*layer)*(.48+.58*sin(pi*t)**.63)*(1-.83*t**5)
                margin=.0030+.0008*layer+.0011*sin(pi*t)
                rows.append([scalp_at(d.normalized()+cross*width*k,margin+.0006*(1-k*k)) for k in (-1,0,1)])
            kit.rings(rows,'head','silver',1,False)
    for strand in range(3):
        pts=[];rs=[]
        for t in np.linspace(0,1,63):
            a=t*3.85*2*pi+strand*2*pi/3
            r=.030*(1-.70*t)
            p=V((-.014-.020*t,.04+.104*sin(t*pi*.66),1.609-.57*t))
            pts.append(p+V((1.08*r*sin(a),.62*r*sin(2*a),0)))
            rs.append(.019*(1-.73*t))
        kit.tube(pts,rs,lambda p:chain(p,braid,'braid'),'silver',7,flat=.86)
    p=braid[-1]
    for i in range(5):
        a=2*pi*i/5
        kit.tube([p+V((.006*cos(a),.006*sin(a),.014)),p+V((.010*cos(a),.010*sin(a),-.014)),p+V((.013*cos(a)-.005,.010*sin(a),-.047-.009*cos(a)))],[.007,.005,.0006],'braid3','silver',6)
    cord=[p+V((.014*cos(a),.014*sin(a),.016-.0029*a)) for a in np.linspace(0,4*pi,28)]
    kit.tube(cord,[.003]*len(cord),'braid3','leather',6)
    kit.tube([cord[-1],p+V((.021,.006,-.023)),p+V((.017,.003,-.039))],[.0038,.003,.0016],'braid3','leather',6)
    for sign in [-1,1]:
        eye=j[('l' if sign==1 else 'r')+'-eye']+V((0,.0015,0))
        kit.oval(eye,(.0153,.0154,.014),'head','sclera',18,10)
        kit.oval((eye.x,eye.y-.0141,eye.z),(.0063,.0022,.0063),'head','iris',18,8)
        kit.oval((eye.x,eye.y-.0162,eye.z),(.0028,.0011,.003),'head','lash',12,6)
        kit.oval((eye.x-.0019,eye.y-.017,eye.z+.0021),(.00105,.0006,.00105),'head','sclera',8,5)
        brows=[];lashes=[]
        for t in np.linspace(0,1,13):
            x=sign*(.013+.044*t);z=1.612+.005*sin(t*pi*.94)+.0034*t
            width=.00015+.00210*(1-t)**.56*(.54+.60*sin(pi*(.05+.90*t))**.54)
            brows.append([(x,front(x,z+dz)-.0013,z+dz) for dz in (-width,width)])
            x=sign*(.0165+.0295*t);z=eye.z+.0001+.0040*sin(pi*t)**.82+.001*t
            ey=min(front(x,z),eye.y-.0143*max(0,1-((x-eye.x)/.0155)**2)**.50)
            lashes.append([(x,ey-.0004,z-.00045),(x+sign*.0010*t,ey-.0008,z+.00065+.0006*t)])
        kit.rings(brows,'head','brow',1,False)
        kit.rings(lashes,'head','eyelash',1,False)
    def shaft(ds,rs,kind,n=12,slot=0):
        kit.tube([grip+forward*d for d in ds],rs,'spear',kind,n,slot)
    shaft([-.88,-.32,0,.32,.88],[.016,.018,.018,.018,.016],'wood')
    shaft([-.30,-.285,.285,.30],[.02,.022,.022,.02],'leather')
    for d in [-.79,-.68,-.31,-.293,.293,.31,.68,.79]:
        shaft([d-.008,d+.008],[.023,.023],'steel')
    for s in [-1,1]:
        shaft([s*.796,s*.85,s*.914],[.024,.028,.017],'bronze')
        rows=[]
        for d,w,h in [(.85,.012,.009),(.91,.039,.012),(1.006,.058,.013),(1.11,.043,.010),(1.23,.018,.005),(1.30,.0004,.0004)]:
            p=grip+forward*(s*d)
            rows.append([p+V(o) for o in [(w,0,0),(0,0,h),(-w,0,0),(0,0,-h)]])
        kit.rings(rows,'spear','blade',2)
        for i in range(9):
            a=2*pi*i/9;p=grip+forward*(s*.835)+V((.024*cos(a),0,.024*sin(a)))
            kit.tube([p,p-forward*(s*.055)+V((.009*cos(a),0,-.021)),p-forward*(s*(.115+.025*sin(a)))+V((.014*cos(a),0,-.046))],[.008,.009,.002],'spear','scarf',5)
    costume=kit.object('Harness, hair and glaive',mats)
    bpy.ops.object.select_all(action='DESELECT')
    body.select_set(True);costume.select_set(True);bpy.context.view_layer.objects.active=costume;bpy.ops.object.join()
    costume.name='Border Lancer';costume.parent=rig
    costume.data.calc_loop_triangles()
    count=len(costume.data.loop_triangles)
    if count>14500:
        dec=costume.modifiers.new('Final garment LOD','DECIMATE')
        dec.ratio=14740/count
        bpy.ops.object.modifier_apply(modifier=dec.name)
    # A flask is a separate skinned primitive so it can be revealed only while drinking.
    flask=Surface();center=j['l-finger-3-1'];x,y,z=center
    flask.loft([(x,y,z+dz,r,r*.79) for dz,r in [(-.040,.008),(-.033,.022),(-.017,.030),(.012,.030),(.023,.015),(.038,.011),(.043,.012)]],'hand_l','leather',14)
    flask.loft([(x,y,z+.037,.013,.011),(x,y,z+.047,.013,.011)],'hand_l','bronze',14)
    bottle=flask.object('Flask',mats);bottle.parent=rig
    bottle.modifiers.new('Follow the left hand','ARMATURE').object=rig
    armature=costume.modifiers.new('Deform','ARMATURE');armature.object=rig
    return rig,bones,grip
