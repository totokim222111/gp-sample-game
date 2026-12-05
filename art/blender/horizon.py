from math import sin,cos,pi,tau
from random import Random

def horizon(g,m,at):
    rng=Random(4018)
    # Shared terrain vertices keep the long slopes continuous. Rock shelves and
    # bands of scrub interrupt the skyline without turning it into a row of cones.
    for layer in (1,0):
        n=320; rows=8
        pts=[];faces=[];tones=[]
        def terrain(a,t):
            ridge=12.3+4.7*sin(4*a+.8)+3.3*sin(9*a+.23)+1.6*cos(22*a)+.61*sin(47*a)
            if cos(a)<-.57:ridge*=.64
            profile=(.04,.15,.30,.48,.69,.84,1.,.76)[t]
            radius=(78+layer*38)+t*3.5+2.6*sin(a*7+.37*t)+.87*cos(26*a+.45*t)
            return radius,(ridge+layer*4.5)*profile+1.2*sin(14*a+t*.69)*profile+.75*sin(53*a-t*.34)*profile-1.
        for k in range(rows):
            for i in range(n):
                a=tau*i/n;d,h=terrain(a,k)
                pts.append(at(a,d,h))
                l=.70+.14*cos(a*15-k*1.56)+.11*sin(24*a+k*.51)
                tones.append((l*.31,l*.43,l*.52) if layer else (l*.37,l*.41,l*.35))
        for k in range(rows-1):
            for i in range(n):
                a=k*n+i;b=k*n+(i+1)%n
                faces.extend([(a,a+n,b+n),(a,b+n,b)])
        start=len(g.colors)
        g.surface(pts,faces,m['ridge'])
        for face in faces:
            for idx in face:
                g.colors[start]=(*tones[idx],1);start+=1
        if layer==0:
            for i in range(1120):
                a=rng.uniform(0,tau)
                if sin(a*7)+.52*cos(a*19)+rng.uniform(-.33,.33)<-.38:continue
                row=rng.choice([3,4,5,6]);d,h=terrain(a,row)
                d+=rng.uniform(-.77,.77);tall=rng.uniform(2.4,5.3)*(1+.15*sin(18*a))
                # Irregular whorls, a visible trunk and an asymmetric leader.
                x,y,z=at(a,d,h-.12)
                pts=[(x+.08,y,z+tall)];faces=[]
                for k in range(3):
                    for side in range(6):
                        b=tau*side/6+k*.44
                        rad=tall*(.205-.046*k)*rng.uniform(.60,1.33)
                        pts.append((x+cos(b)*rad,y+sin(b)*rad,z+tall*(.11+.25*k)+rng.uniform(-.11,.11)))
                    faces.extend((0,1+k*6+side,1+k*6+(side+1)%6) for side in range(6))
                g.surface(pts,faces,m['ridge'],(.12,.21,.17))
    # Continuous outfield under the curtain and ridges, also visible in high shots and at the gate.
    points=[];faces=[]
    for row,d in enumerate([49,62,77,95,119,154]):
        for i in range(128):
            a=tau*i/128;z=-1.18+row*.27+min(2,row)*(.47*sin(6*a+row)+.38*cos(16*a))
            points.append(at(a,d,z))
            j=row*128+i;k=row*128+(i+1)%128
            if row:faces.append((j-128,j,k,k-128))
    g.surface(points,faces,m['ridge'],(.24,.29,.21))
    # Two recognizable roof trusses and stone chimneys above the burning quarter.
    for x,y,height in [(-14,-63,10.4),(19,-70,12.2)]:
        tint=(.17,.15,.13)
        # Surviving stone gables and a collapsed upper timber storey.
        for sign in (-1,1):
            g.box((x+sign*2.99,y,height*.34),(.48,6.22,height*.68),m['wall'],tint=(.37,.32,.27))
            g.surface([(x+sign*2.99,y-3,height*.67),(x+sign*2.99,y+3,height*.67),
                       (x+sign*2.99,y+.3,height+.9)],[(0,1,2)],m['wall'],(.29,.27,.23))
            for k in range(5):
                h=height*(.41+.14*(1+sin(k*4+sign)))
                g.box((x-2.65+k*1.28,y+sign*3,h*.5),(1.25,.39,h),m['wall'],tint=(.33,.31,.27))
            g.beam((x-2.96,y+sign*3,height*.45),(x+2.94,y+sign*3,height*.93),.13,m['wood'],tint)
        for dx in (-3.1,0,3.1):
            for dy in (-3,3):
                g.beam((x+dx,y+dy,0),(x+dx,y+dy,height),.19,m['wood'],tint)
                g.beam((x+dx,y+dy,height),(x+dx,y,height+2.8),.19,m['wood'],tint)
        for dy,h in [(-3,height),(0,height+2.8),(3,height)]:
            g.beam((x-3.4,y+dy,h),(x+3.4,y+dy,h),.22,m['wood'],tint)
        g.box((x+2.1,y-1,height*.55),(.94,1.12,height*1.1),m['wall'],tint=(.28,.27,.26))
        g.surface([(x-3.5,y+.1,height+2.75),(x-.48,y+.1,height+2.75),(x+1.27,y+3.45,height-.15),(x-3.5,y+3.45,height-.15)],[(0,3,2,1)],m['roof'],tint)
