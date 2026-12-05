from math import sin,cos,pi,tau,tan,exp
from random import Random
from mathutils import Vector,Matrix
from geometry import Geometry

def build_court(data,m,*,trellis_decor=False):
    rng=Random(53071)
    wall,wood,iron,cloth,trim=m['wall'],m['wood'],m['iron'],m['cloth'],m['trim']
    g=Geometry('Curtain')
    r=data['radius']
    def shade(value):
        return (value,value*.96,value*.90)
    def at(a,d,h,side=0):
        return (d*cos(a)-side*sin(a),d*sin(a)+side*cos(a),h)
    def course(a,d,h,width,depth,height,material=wall,tint=(1,1,1)):
        g.box(at(a,d,h),(depth,width,height),material,a,tint)
    from battlements import ramparts
    from horizon import horizon
    detail=Geometry('SiegeStores')
    ramparts(g,detail,m,rng,r,at)
    # Round gate towers with dressed bands, corbel course, slit surrounds and crown.
    for side in [-1,1]:
        cx,cy=side*9.0,-49.1
        H=15.1 if side<0 else 13.2
        g.lathe((cx,cy,0),[(4.35,0),(4.35,.7),(3.85,2.9),(3.58,H-1.6),(3.92,H-.7),(3.94,H)],wall,32,shade(.79))
        for z,rad in [(2.8,3.98),(7.1,3.87),(H-1.3,3.92),(H-.38,4.13),(H,4.13)]:
            g.lathe((cx,cy,z),[(rad-.09,0),(rad,.10),(rad,.33),(rad-.06,.41)],trim,32,shade(.88))
        for j in range(14):
            a=tau*j/14
            p=(cx+3.68*cos(a),cy+3.68*sin(a),H+.8)
            g.box(p,(.82,1.05,1.28),trim,a,shade(.91))
            g.box((cx+3.66*cos(a),cy+3.66*sin(a),H-1.18),(.52,.48,.83),trim,a,shade(.81))
        for z in [4.5,9.3]:
            for j in range(6):
                a=tau*j/6+.25
                px,py=cx+3.77*cos(a),cy+3.77*sin(a)
                g.box((px,py,z),(.18,.32,1.45),iron,a,(.085,.09,.10))
                g.box((px,py,z-.78),(.39,.82,.18),trim,a)
        if side<0:
            for j in range(8):
                a=tau*j/8
                g.beam((cx+2.9*cos(a),cy+2.9*sin(a),H),(cx+2.9*cos(a),cy+2.9*sin(a),H+2.3),.15,wood)
            g.lathe((cx,cy,H+2.2),[(3.9,0),(3.96,.15),(2.88,.87),(.38,4.3),(.12,4.6)],m['roof'],12,(.52,.57,.61))
            g.beam((cx,cy,H+6.5),(cx,cy,H+8.3),.09,iron)
    # Voussoirs span the gate. Every wedge has a tapered radial bed.
    for band,depth in [(0,2.75),(1,.42)]:
        for i in range(17):
            a,b=pi*i/17+.004,pi*(i+1)/17-.004
            rin,rout=4.45,(5.44 if band==0 else 5.64)
            cy=-47.5 if band==0 else -46.1
            verts=[(cos(t)*rad,y,4.65+sin(t)*rad) for y in [cy-depth/2,cy+depth/2] for rad,t in [(rin,a),(rout,a),(rout,b),(rin,b)]]
            g.surface(verts,[(0,1,2,3),(7,6,5,4),(0,4,5,1),(1,5,6,2),(2,6,7,3),(3,7,4,0)],trim,shade(rng.uniform(.62,.94)))
    # Fill the spandrels above the stone arch, leaving the central passage open.
    for i in range(18):
        xa,xb=(i-9)*.59,(i-8)*.59
        def soffit(x): return 4.65+max(0,5.43**2-x*x)**.5
        verts=[(x,y,z) for y in [-49.0,-46.45] for x,z in [(xa,soffit(xa)),(xb,soffit(xb)),(xb,10.62),(xa,10.62)]]
        g.surface(verts,[(0,1,2,3),(7,6,5,4),(0,4,5,1),(1,5,6,2),(2,6,7,3),(3,7,4,0)],wall,shade(.77))
    g.box((0,-47.8,10.8),(11.4,3.6,.43),trim,tint=shade(.8))
    for x in range(-5,6,2):g.box((x,-46.45,11.45),(1.03,.65,1.05),wall,tint=shade(.81))
    for i in range(15):
        x=(i-7)*.54
        top=4.6+max(0,4.4**2-x*x)**.5
        length=.46+(i%4)*.16
        g.box((x,-47.8,top-length*.5),(.12,.13,length),iron,tint=shade(.33))
    # Burned stable and collapsed roof timbers beyond the threshold.
    g.box((0,-58,-.20),(22,24,.34),m['soil'],tint=shade(.52))
    # Consume the original random draws so the gate, awnings and pools keep their layout.
    if trellis_decor:
        curtain,replaced=g,Geometry('Replaced decor')
        g=replaced
    for j in range(9):
        x=rng.uniform(-7.6,6.7);y=-53-rng.random()*7;h=rng.uniform(2.2,5.9)
        g.beam((x,y,.1),(x+rng.uniform(-.9,.9),y+.35,h),.20,wood,shade(.13),6)
        g.beam((x-1.3,y+.4,.24),(x+.4,y+.8,h*.62),.16,wood,shade(.17))
        for k in range(3):
            g.box((x+rng.uniform(-1,1),y+rng.uniform(-.6,.6),.24),(.75,1.4,.48),trim,rng.random(),shade(.38),rng.uniform(-.3,.3))
    for x in [-5.6,5.6]:
        g.box((x,-55.9,1.4),(1.1,6.7,2.8),wall,tint=shade(.30))
    if trellis_decor:
        g=curtain
    for side in [-1,1]:
        for k in range(7):
            g.box((side*5.08,-47.5,(k+.5)*.67),(1.27,3.2,.65),trim,0,shade(rng.uniform(.75,.91)))
        for j in range(5):
            h=2.6+rng.random()*2.4
            x=side*(3.45+j*.24)
            g.box((x,-48.5-j*.26,h*.48),(.24,.28,h),wood,side*.46,shade(.31),side*.26)
        for z in [.75,2]:
            g.box((side*3.96,-49,z),(1.73,.43,.15),iron,side*.47,shade(.35))
    # Slender, torn strips follow a wind-bent sheet instead of a flat decal.
    def banner(x,y,z,w,h,angle=0):
        pts=[]; faces=[]
        for j in range(7):
            for i in range(13):
                u,v=i/12,j/6
                rag=(.12+.44*abs(sin(i*5.7))+(i%5==1)*.49)*v**5
                s=(u-.5)*w
                sway=(.25*sin(7*u+v*3)+v*.43)*v
                pts.append((x+s*cos(angle)-sway*sin(angle),y+s*sin(angle)+sway*cos(angle),z-h*v+rag))
                if i and j:
                    k=len(pts)-1;faces.append((k-14,k-13,k,k-1))
        for face in faces:
            u=(face[0]%13)/12;v=(face[0]//13)/6
            seam=u in (0,11/12) or (v>.15 and abs(v-.22-abs(u-.5)*.8)<.10)
            g.surface([pts[k] for k in face],[(0,1,2,3)],cloth,(1,.69,.46) if seam else (.63,.36,.26))
        g.beam((x-.61*w*cos(angle),y-.61*w*sin(angle),z+.05),(x+.61*w*cos(angle),y+.61*w*sin(angle),z+.05),.095,iron)
    for x in [-9,9]:banner(x,-45.14,11.2,1.95,4.85)
    # Timber galleries and a stepped ascent on the outside of breaches.
    for x,H in [(-9,18.6),(9,15.0)]:
        g.beam((x,-49.2,H-1),(x,-49.2,H+5),.10,wood)
        banner(x+1.16,-49.1,H+4.8,2.45,2.25)
    for index in [4,13,39,64]:
        a=index*tau/72
        if trellis_decor:
            g=replaced
        for s in [-4,0,4]:
            for d in [r+.35,r+2.4]:
                g.beam(at(a,d,0,s),at(a,d,10.15,s),.15,wood,shade(.59))
        for z in [3.5,7.45,9.5]:
            for d in [r+.4,r+2.4]:
                g.beam(at(a,d,z,-4.2),at(a,d,z,4.2),.155,wood)
            for s in [-2,2]:
                g.beam(at(a,r+.4,z-3.3,s-1.8),at(a,r+.4,z,s+1.8),.105,wood)
        for j in range(20):
            course_a=at(a,r+1.38,7.52,j*.42-4)
            g.box(course_a,(2.5,.398,.14),wood,a,shade(rng.uniform(.5,.8)))
        for j in range(15):
            g.box(at(a,r+4.1,.24+j*.47,8.3-j*.58),(2.3,.68,.28),wood,a,shade(.63))
        for s in [-1,1]:
            g.beam(at(a,r+4.1+s,0,8.5),at(a,r+4.1+s,7.1,-.2),.16,wood)
        if trellis_decor:
            g=curtain
        # Pitched linen awning with sag between ropes.
        canvas=[at(a,d,z,s) for s in [-4.5,0,4.5] for d,z in [(r+.28,9.36),(r+1.62,10.55),(r+3.0,9.05)]]
        g.surface(canvas,[(0,1,4,3),(1,2,5,4),(3,4,7,6),(4,5,8,7)],cloth,(.54,.43,.30))
        bp=at(a,r+1.03,9.3);banner(*bp,1.4,3.4,a+pi*.5)
    lights=[]
    for i in [0,9,21,31,42,50,58,68]:
        a=tau*i/72
        p=at(a,r+1.70,4.05)
        g.beam(at(a,r+2.85,2.8),p,.12,iron)
        g.lathe(p,[(.17,-.25),(.35,.18),(.38,.28),(.3,.31)],iron,12,(.51,.39,.25))
        lights.append((*p[:2],p[2]+.36))
    structure=g.finish()
    distant=Geometry('Marches')
    horizon(distant,m,at)
    ground=Geometry('Flagstones')
    ground.surface([(-52,-52,-.012),(52,-52,-.012),(52,52,-.012),(-52,52,-.012)],[(0,1,2,3)],m['ground'],uv=[(0,0),(1,0),(1,1),(0,1)])
    # Thin irregular pools occupy shallow depressions and stay below the combat decals.
    water=Geometry('Rainwater')
    for x,y,rx,ry in [(-8,-9,2.1,.74),(11,4,1.7,.65),(-19,12,2.6,.83),(5,-30,1.45,.67),(21,-17,2.2,.65)]:
        pts=[]
        for i in range(40):
            a=tau*i/40;f=.85+.14*sin(3*a)+rng.random()*.11
            pts.append((x+cos(a)*rx*f,y+sin(a)*ry*f,-.006))
        water.surface(pts,[tuple(range(len(pts)))],m['water'])
    return [structure,ground.finish(),water.finish(),distant.finish(),detail.finish()],lights
