"""Masonry bays, siege stores, and the wooded escarpment outside the fighting floor."""
from math import sin, cos, exp, pi, tau, tan
from mathutils import Vector

def ramparts(g, detail, m, rng, radius, at):
    inner = radius + 2.8
    half = inner*tan(pi/16)
    wall, trim, wood, iron = (m[k] for k in ('wall','trim','wood','iron'))
    for i in range(16):
        a = tau*i/16
        def box(d,s,z,depth,width,height,mat,tint=(.8,.77,.7),tilt=0):
            detail.box(at(a,d,z,s),(depth,width,height),mat,a,tint,tilt)
        def member(d1,s1,z1,d2,s2,z2,width):
            detail.beam(at(a,d1,z1,s1),at(a,d2,z2,s2),width,wood,(.6,.49,.37),5)
        # Six bays per straight curtain. Recesses have side returns, sills and a dark rear.
        for j in range(6):
            s0=half*(j/3-1); s1=s0+half/3
            if i==12 and s0<4.8 and s1>-4.8:continue
            center=(s0+s1)/2
            breach=i in (2,7,14) and j in (2,3,4)
            h=([6.5,3.4,5.1][j-2]+rng.uniform(-.45,.45)) if breach else (9.65 if i in (7,8,9) else 8.65)
            def panel(left,right,bottom,top,d=inner):
                if right<=left or top<=bottom:return
                # Inward-facing ashlar is mapped along the wall, including diagonal curtains.
                cols=max(1,round((right-left)/.31))
                rows=max(1,round((top-bottom)/1.7))
                vertices=[];uv=[];colors=[];faces=[]
                for v in range(rows+1):
                    z=bottom+(top-bottom)*v/rows
                    for u in range(cols+1):
                        s=left+(right-left)*u/cols
                        vertices.append(at(a,d,z,s));uv.append((s/3.5+i*1.37,z/3.5))
                        damp=exp(-z*.85)*(.46+.15*sin(s*2.7+i))
                        # Rusty rain runoff beneath the outer edge of each merlon.
                        drips=0
                        for edge in (-1.29,-.18):
                            shift=s-center-edge-.048*sin(z*1.53+j)
                            drips+=exp(-(shift/.21)**2)*max(0,1-(h-z)/(2.84+.57*cos(i+j)))
                        strength=.89-.34*damp-.24*drips
                        colors.append((strength*(1-.12*damp),strength*(1-.052*drips),strength*(.94-.13*damp),1))
                        if u and v:
                            k=v*(cols+1)+u
                            faces.append((k-cols-1,k-cols-2,k-1,k))
                start=len(g.colors)
                g.surface(vertices,faces,wall,uv=uv)
                for face in faces:
                    for k in face:
                        g.colors[start]=colors[k];start+=1
            # Core set behind the visible skin for real embrasure depth.
            d=inner+.46; outside=inner+2.8
            pts=[at(a,dd,z,s*dd/inner) for z in (0,h) for dd,s in [(d,s0),(outside,s0),(outside,s1),(d,s1)]]
            g.surface(pts,[(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],wall,(.43,.43,.41))
            slit=not breach and j%3==1
            if slit:
                bot,top=h*.54,h*.54+1.32
                panel(s0,s1,0,bot); panel(s0,s1,top,h)
                panel(s0,center-.19,bot,top);panel(center+.19,s1,bot,top)
                for sign in (-1,1):
                    s=center+sign*.19
                    g.surface([at(a,dd,z,ss) for dd,ss,z in [(inner,s,bot),(inner+.44,center+sign*.08,bot+.17),(inner+.44,center+sign*.08,top-.06),(inner,s,top)]],[(0,1,2,3) if sign==1 else (3,2,1,0)],trim,(.38,.38,.34))
                box(inner+.40,center,(bot+top)/2,.08,.27,top-bot,iron,(.04,.043,.046))
                box(inner-.035,center,bot-.12,.52,.92,.24,trim)
                box(inner-.04,center,top+.13,.52,1.02,.26,trim)
            else: panel(s0,s1,0,h)
            for k in range(3):
                s=s0+(k+.5)*(s1-s0)/3
                box(inner+.04,s,.49,.84,(s1-s0)/3-.022,.98,trim,(.39,.44,.35))
                box(inner+.015,s,h+.02,.85,(s1-s0)/3-.018,.31,trim)
            box(inner+1.40,center,h-.12,2.84,s1-s0+.03,.31,trim)
            if not breach:
                box(inner+.36,center-.71,h+.68,.82,1.25,1.25,wall)
                box(inner+.36,center-.71,h+1.33,.96,1.38,.16,trim)
            else:
                for k in range(19):
                    off=rng.uniform(-1.45,1.45);dist=rng.uniform(radius+.6,inner+.4)
                    z=.16+.55*max(0,dist-radius-1)+rng.uniform(-.11,.16)
                    g.box(at(a,dist,z,center+off),(rng.uniform(.35,.93),rng.uniform(.38,.96),rng.uniform(.28,.63)),trim,a+rng.random(),(.59,.56,.49),rng.uniform(-.55,.55))
            # Stones left proud of the rougher backing in patch repairs.
            for k in range(6):
                s=center+rng.uniform(-1.19,1.19);z=rng.randrange(3,max(4,int(h/.36)-1))*.36
                box(inner+.043,s,z,.17,rng.uniform(.38,.65),.27,wall,(.74,.72,.65))
        # Battered pilaster at every polygon joint.
        seam=half
        for z,d,w,h in [(.62,2,2.05,1.24),(3.25,1.7,1.65,4.15),(5.64,1.34,1.46,.63),(7.03,1.04,1.29,2.22),(8.24,1.4,1.58,.24)]:
            box(inner-.02,seam,z,d,w,h,trim,(.65,.65,.57))
        if i%3==1:
            for j in range(16):
                s=-6+j*.53
                box(inner-.65,s,6.43,1.38,.50,.15,wood)
                if j%4==0:
                    member(inner-.04,s,4.88,inner-1.29,s,6.38,.13)
                    member(inner-1.23,s,6.43,inner-1.23,s,7.56,.085)
            member(inner-1.23,-6,7.48,inner-1.23,2.22,7.48,.077)
        # Distinct vignettes in the non-playable 2.8 m apron.
        def crate(d,s,z):
            box(d,s,z+.62,1.04,1.23,1.24,wood,(.56,.46,.34))
            for b in (-.51,.51):box(d-.55,s+b,z+.62,.085,.115,1.26,wood)
            member(d-.57,s-.51,z+.09,d-.57,s+.51,z+1.14,.077)
        def cask(d,s):
            detail.lathe(at(a,d,0,s),[(.38,0),(.50,.26),(.52,.76),(.41,1.21)],wood,14,(.67,.51,.33))
            for z,rad in [(.21,.49),(.94,.49)]:detail.lathe(at(a,d,z,s),[(rad,0),(rad+.02,.09)],iron,14)
        if i%4==0 or i in (11,13):
            s=5.6 if i==12 else -4.1
            crate(radius+1.36,s,0);crate(radius+1.6,s+1.33,0);crate(radius+1.58,s+.47,1.25)
            cask(radius+1.3,s+2.72)
        if i%4==1:
            for row in range(3):
                for k in range(5-row):
                    box(radius+1.24+row*.12,-5.0+k*.77+row*.36,.22+row*.36,.78,.82,.42,m['sack'],(.65,.56,.40),rng.uniform(-.1,.1))
            for s in (1.0,4.6):member(radius+1,s,0,radius+1,s,2.05,.12)
            member(radius+1,1,1.6,radius+1,4.6,1.6,.12)
            for k in range(6):
                s=1.3+k*.54
                member(radius+.89,s,0,radius+1.29,s+.17,2.13,.041)
                detail.lathe(at(a,radius+1.29,2.13,s+.17),[(.084,0),(.014,.37)],iron,5)
        if i in (3,6,10,13):
            # A low lean-to of flax with a sagging awning, braces and guy ropes.
            s0=.5
            for dd,z in [(radius+.79,2.63),(inner-.11,3.82)]:
                for end in (-2.13,2.13):member(dd,s0+end,0,dd,s0+end,z+.07,.096)
                member(dd,s0-2.25,z,dd,s0+2.25,z,.078)
            for k in range(10):
                def canopy(u,v):
                    return at(a,radius+.74+v*1.97,2.68+1.13*v-.28*sin(pi*v)-.16*sin(pi*u)*(1-v),s0+(u-.5)*4.66)
                for j in range(3):
                    u=k/10;v=j/3
                    pts=[canopy(u,v),canopy(u+.1,v),canopy(u+.1,v+1/3),canopy(u,v+1/3)]
                    detail.surface(pts,[(0,3,2,1)],m['sack'],(.56,.52,.42) if k%4==0 else (.69,.63,.49))
            for sign in (-1,1):
                member(radius+.79,s0+sign*2.13,2.62,radius+.35,s0+sign*3.31,.06,.021)
        if i%4==2:
            for k in range(6):
                s=-6+k*.67
                member(radius+.92,s,0,radius+1.95,s+.69,1.71,.135)
                member(radius+2.03,s,0,radius+.92,s-.35,1.59,.13)
            member(radius+1.42,-6.5,.95,radius+1.42,-2,.95,.14)
            for k in range(3):
                detail.lathe(at(a,radius+1.41,.09,2.7+k*.92),[(.57,0),(.60,.45),(.54,.85),(.21,1.16)],m['sack'],10,(.8,.61,.32))
        if i%4==3:
            # Small supply cart viewed side-on with shafts, side boards, and iron wheels.
            box(radius+1.55,-3.4,.65,1.24,2.17,.16,wood)
            for d in (radius+.96,radius+2.15):
                for z in (.84,1.11):
                    box(d,-3.4,z,.09,2.19,.23,wood)
                hub=Vector(at(a,d,.57,-3.41))
                for k in range(12):
                    def rim(k):
                        return Vector(at(a,d,.57+.52*sin(k*tau/12),-3.41+.52*cos(k*tau/12)))
                    detail.beam(rim(k),rim(k+1),.065,iron,sides=5)
                    if k%2==0:detail.beam(hub,rim(k),.043,wood,sides=4)
                member(d,-2.4,.67,d,.46,.24,.08)
    # Mottled broken arrows, fallen boards and utility gear sit below the telegraph plane.
    for k in range(89):
        a=rng.uniform(0,tau);d=44*rng.random()**.48;angle=rng.uniform(0,tau)
        x,y,_=at(a,d,0)
        if k%9==0:
            detail.lathe((x,y,-.014),[(.36,0),(.41,.023),(.32,.047),(.08,.065)],wood,10,(.48,.37,.25))
            detail.lathe((x,y,.041),[(.10,0),(.064,.048)],iron,8)
        elif k%8==0:
            detail.surface([(x,y,.018),(x+.58,y-.14,.018),(x+.83,y+.12,.021),(x+.47,y+.16,.025),(x+.08,y+.28,.02)],[(0,1,2,3,4)],m['cloth'],(.35,.26,.21))
        elif k%5==0:
            detail.box((x,y,.01),(.16,rng.uniform(.64,1.41),.05),wood,angle,(.48,.4,.30))
        elif k%3==0:
            v=Vector((cos(angle),sin(angle),0));p=Vector((x,y,.027))
            detail.beam(p,p+v*.91,.021,wood,sides=4)
            detail.beam(p+v*.91,p+v*1.09,.037,iron,sides=4)
        else:
            for j in range(3):
                detail.lathe((x+rng.uniform(-.32,.32),y+rng.uniform(-.38,.38),-.015),[(.14,0),(.10,.066),(.042,.083)],trim,5,(.58,.57,.5),phase=rng.random())
