"""Axial hide sections share vertices across shoulder, neck and rump."""
from math import sin, cos, pi, tau
import random
import numpy as np
from boss_mesh import Shell, attach, V


def animal(mats):
    m=Shell();bones={}
    def bone(n,a,b,parent=None):
        bones[n]=(V(a),V(b),parent)
    bone('pelvis',(0,1.28,1.65),(0,.52,1.86))
    bone('spine',(0,.52,1.86),(0,-.45,2.01),'pelvis')
    bone('chest',(0,-.45,2.01),(0,-1.32,2.09),'spine')
    bone('neck',(0,-1.32,2.09),(0,-1.96,1.89),'chest')
    bone('head',(0,-1.96,1.89),(0,-2.76,1.48),'neck')
    bone('muzzle',(0,-3.02,1.49),(0,-3.18,1.49),'head')
    bone('jaw',(0,-2.07,1.65),(0,-2.77,1.26),'head')
    # y, height of centreline, half breadth, upper and lower radius
    sections=np.array([[-2.99,1.46,.21,.13,.105],[-2.90,1.48,.35,.20,.17],[-2.64,1.59,.48,.32,.28],
        [-2.38,1.77,.54,.48,.48],[-2.12,1.90,.68,.56,.52],[-1.90,1.98,.71,.60,.61],
        [-1.62,2.02,.77,.75,.82],[-1.3,2.04,.93,1.00,.99],[-.88,2.02,1.09,1.13,1.02],
        [-.42,2.03,1.08,1.03,1.02],[.13,1.96,1.01,.83,.93],[.79,1.83,.86,.75,.80],
        [1.34,1.81,.90,.79,.81],[1.82,1.79,.91,.77,.75],[2.24,1.72,.77,.66,.63],
        [2.62,1.65,.48,.53,.47],[2.87,1.61,.20,.27,.22],[3.,1.60,.009,.01,.01]])
    anchors=[-2.43,-1.64,-.87,.32,1.47]
    names=['head','neck','chest','spine','pelvis']
    def bind(p):
        y=p[1]
        ix=np.searchsorted(anchors,y)
        if ix==0 or ix==5:return names[0 if ix==0 else 4]
        t=(y-anchors[ix-1])/(anchors[ix]-anchors[ix-1])
        return {names[ix-1]:1-t,names[ix]:t}
    rows=[]
    for y in np.linspace(-2.99,3,85):
        z,w,h,depth=[np.interp(y,sections[:,0],col) for col in sections.T[1:]]
        row=[]
        for a in np.linspace(0,tau,49)[:-1]:
            muscle=.035*cos(3*a+2*y)*sin(pi*(y+2.99)/5.99)
            creases=sum(np.exp(-((y-b-.08*cos(a))/.022)**2) for b in (-1.84,-1.68,-1.49))
            fold=.035*creases*max(0,.75-sin(a))
            row.append(((w*(1+muscle)-fold)*cos(a),y,z+((h if sin(a)>0 else depth)-fold)*sin(a)))
        rows.append(row)
    m.rings([row[::-1] for row in rows],bind,'fur')
    # The axial UV is longitudinal. Belly/dorsum share the same height ramp across the seam.
    row,col=divmod(14,4)
    for i,(u,v) in enumerate(m.uv):
        angle=(47/48-(u*4-col-.015)/.97)*tau
        length=(v*4-row-.015)/.97
        m.uv[i]=((col+.015+.97*length)/4,(row+.015+.97*(.5+.5*sin(angle)))/4)
    m.oval((0,-2.941,1.475),(.315,.126,.121),'head','paint',30,10)
    def armor(y,a,offset):
        z,w,h,depth=[np.interp(y,sections[:,0],col) for col in sections.T[1:]]
        return V(((w+offset)*cos(a),y,z+(h+offset)*sin(a)))

    m.oval((0,-2.63,1.285),(.362,.337,.151),'jaw','skin',28,10)
    for side,s in [('l',1),('r',-1)]:
        for front,y in [(True,-1.04),(False,1.68)]:
            n=('front' if front else 'rear')+side
            pts=[V((s*.66,y,2.02)),V((s*.73,y+(.13 if front else -.37),1.25)),
                 V((s*.73,y+( .25 if front else .24),.66)),V((s*.76,y+(.07 if front else .13),.26)),V((s*.76,y-.11,.065))]
            par='chest' if front else 'pelvis'
            for i,part in enumerate(['upper','lower','ankle','hoof']):
                bone(part+n,pts[i],pts[i+1],par);par=part+n
            legrows=[];weights=[]
            for i,(rad,end) in enumerate([(.47,.30),(.32,.20),(.21,.15)]):
                for t in [0,.25,.55,.78,1]:
                    if i and not t:continue
                    p=pts[i].lerp(pts[i+1],t)
                    r=rad*(1-t)+end*t+.036*sin(t*pi)
                    legrows.append((p.x,p.y,p.z,r,r*(1.38 if i==0 else 1.13)))
                    weights.append(['upper','lower','ankle'][i]+n)
            def legbind(p):
                return weights[min(range(len(legrows)),key=lambda i:abs(legrows[i][2]-p[2]))]
            m.loft(legrows,legbind,'net',24)
            for i in range(2):
                p=pts[1].lerp(pts[2],.03+i*.087)
                arc=[p+V((.30*cos(a),-.012+.31*sin(a),.034*cos(a+s*.5))) for a in np.linspace(pi*1.08,pi*1.91,15)]
                m.tube(arc,[.029*sin(pi*j/14)+.002 for j in range(15)],'lower'+n,'net',6)
            p=pts[3]
            for q in [-1,1]:
                m.loft([(p.x+.10*q,p.y-.095,.025,.113,.252),(p.x+.09*q,p.y-.092,.11,.121,.24),
                        (p.x+.077*q,p.y-.035,.25,.10,.19),(p.x+.065*q,p.y,.30,.087,.144)],'hoof'+n,'soot',20)
            for i in range(2):
                p=pts[1].lerp(pts[2],.21+i*.25)
                m.loft([(p.x,p.y,p.z,.287-i*.035,.293-i*.036),(p.x,p.y,p.z+.09,.292-i*.035,.302-i*.036)],'lower'+n,'iron' if front else 'hide',18)
        horn=[V((s*.48,-2.15,2.05)),V((s*.78,-2.27,2.01)),V((s*1.01,-2.50,2.05)),V((s*1.14,-2.8,2.18)),
              V((s*1.16,-3.09,2.43)),V((s*1.09,-3.31,2.69)),V((s*.99,-3.42,2.91))]
        m.tube(horn,[.257,.229,.18,.133,.088,.045,.002],'head','glaze',28)
        bone('horn'+side,horn[-1],horn[-1]+V((0,0,.08)),'head')
        m.oval((s*.476,-2.571,1.756),(.062,.103,.059),'head','soot',18,8)
        m.oval((s*.515,-2.592,1.761),(.029,.043,.027),'head','paint',14,8)
        m.signal=True;m.oval((s*.541,-2.605,1.763),(.008,.022,.014),'head','wood',12,7);m.signal=False
        m.tube([(s*.407,-2.723,1.729),(s*.501,-2.615,1.816),(s*.538,-2.496,1.831),(s*.528,-2.372,1.825)],
               [.028,.057,.064,.019],'head','skin',14,flat=.80)
        m.oval((s*.196,-3.051,1.511),(.093,.018,.038),'head','soot',20,8)
        m.tube([(s*.087,-3.036,1.51),(s*.13,-3.056,1.547),(s*.221,-3.053,1.553),(s*.274,-3.019,1.52)],
               [.015,.022,.028,.014],'head','paint',10)
        lip=[(s*.035,-2.982,1.369),(s*.205,-2.951,1.361),(s*.346,-2.821,1.386),(s*.385,-2.656,1.414),(s*.408,-2.488,1.437)]
        m.tube(lip,[.022,.038,.049,.049,.012],'head','paint',12)
        m.tube([(x*.95,y+.014,z-.076) for x,y,z in lip],[.015,.026,.032,.030,.008],'jaw','skin',12)
        bone('ear'+side,(s*.52,-1.99,2.21),(s*1.03,-1.79,2.38),'head')
        m.tube([(s*.52,-1.99,2.21),(s*.83,-1.89,2.34),(s*.96,-1.85,2.35),(s*1.06,-1.79,2.29)],
               [.121,.159,.107,.008],'ear'+side,'skin',14,flat=.38)
        m.tube([(s*.64,-2.030,2.25),(s*.84,-1.966,2.35),(s*.97,-1.91,2.33),(s*1.045,-1.815,2.29)],
               [.057,.095,.065,.004],'ear'+side,'rope',12,flat=.33)
        for i in range(4):
            y=-1.48+i*.25
            rows=[]
            for t in [0,.09,.60,1]:
                row=[]
                for a in np.linspace(-1,1,12):
                    point=armor(y+a*.206+.13*t,1.26-t*1.30+.09*a*a,.072+.047*sin(pi*t))
                    point.x*=s
                    row.append(point)
                rows.append(row)
            m.panel(rows,'chest','iron')
            m.tube(rows[-1],[.026]*len(rows[-1]),'chest','edge',8)
            for ii in (2,9):
                p=rows[2][ii]+V((s*.035,0,.012))
                m.oval(p,(.04,.037,.041),'chest','edge',10,5)
        for i in range(21):
            t=i/20
            m.link((s*(.91+.15*sin(t*pi)),-.97+2.68*t,2.29-.50*sin(t*pi)),.095,'spine' if t>.44 else 'chest','edge',pi*.5+(i%2)*1.13)
        # Curved raised brand lies against the flank.
        outline=[(1.25,1.98),(1.47,2.19),(1.66,2.01),(1.45,1.84),(1.32,1.94)]
        m.tube([(s*.891,y,z) for y,z in outline],[.010,.035,.034,.031,.008],'pelvis','vellum',8)
        for k in range(3):
            m.tube([armor(.52+.13*k+.28*t,.02+.27*t+.033*k,.019)*V((s,1,1)) for t in np.linspace(0,1,7)],
                   [.005,.014,.023,.020,.018,.011,.004],'spine','vellum',6)
        m.tube([(s*.3,-2.83,1.28),(s*.30,-2.85,1.13),(s*.32,-2.84,1.03)],[.012,.009,.015],'jaw','edge',8)
    for i in range(4):
        y=-2.71+.23*i;z=1.83+i*.18;w=.25+i*.095
        rows=[[armor(y+t*.235,pi/2+d*(.80+.16*t),.061+.029*(1-abs(d))) for d in np.linspace(-1,1,17)] for t in [0,.12,.8,1]]
        m.panel(rows,'head','iron')
        m.tube(rows[0],[.016]*17,'head','edge',8)
    for side,s in [('r',-1),('l',1)]:
        for end,y in [('front',-1.04),('rear',1.68)]:
            n=end+side;p=bones['hoof'+n][0]
            bone('dew'+n,p+V((0,.12,.11)),p+V((0,.17,-.05)),'ankle'+n)
            m.tube([p+V((0,.11,.13)),p+V((0,.17,.04)),p+V((0,.17,-.05))],[.075,.059,.015],'dew'+n,'bone',10)
        for i in range(2):
            n='ruff'+side+str(i)
            start=V((s*(.61+i*.075),-1.92+i*.29,2.26+i*.15))
            bone(n,start,start+V((s*.11,.07,-.57)),'neck')
            for k in range(12):
                p=start+V((s*.045*sin(k*3),.035*k,.12*sin(k*2.3)))
                m.tube([p,p+V((s*.08,.055,-.23)),p+V((s*.10,.14,-.42-.13*cos(k)))],[.115,.084,.006],n,'rope',8,flat=.61)
    rng=random.Random(613)
    # A shaggy pelt underlies the loose tips, filling the shoulder silhouette.
    rows=[]
    for t in np.linspace(0,1,34):
        y=-1.82+2.49*t
        spread=.91*sin(pi*t)**.55
        row=[]
        for u in np.linspace(-1,1,23):
            a=pi/2+u*spread
            height=sin(pi*t)**.72*(1-abs(u)**2)
            fuzz=(.095+.029*sin(13*u+31*t)+.019*cos(53*t-17*u))*height
            row.append(armor(y+.034*sin(19*t+8*u),a,-.018+fuzz))
        rows.append(row)
    m.panel(rows,bind,'rope')
    for i in range(119):
        y=rng.uniform(-1.71,.55);a=rng.uniform(.90,2.25)
        p=armor(y,a,-.025);s=cos(a)
        height=rng.uniform(.14,.31)
        bend=rng.uniform(.13,.30)
        m.tube([p,p+V((s*.076,.072,height*.67)),p+V((s*.14,bend*.72,height)),
                p+V((s*.20,bend,height*.83))],
               [rng.uniform(.054,.086),.068,.027,.001],bind(p),'rope',7,flat=.72)
    m.loft([(0,.8,2.44,.68,.92),(0,.77,2.69,.70,.86),(0,.77,2.77,.54,.68),(0,.77,2.79,.002,.002)],'spine','hide',28)
    for i in range(2):
        s=2*i-1
        p=V((s*.48,.96,2.67));top=p+V((s*.18,.20,1.33-i*.24))
        bone('standard'+str(i),p,top,'spine')
        m.tube([p,top],[.042,.035],'standard'+str(i),'wood',12)
        rows=[]
        for t in np.linspace(0,1,14):
            rows.append([top+V((.08*sin(6*t+v)+s*.12*t,.88*t,-v*(.44-.17*t)-.18*t-.13*t**7*(.5+.5*cos(15*v)))) for v in np.linspace(0,1,8)])
        m.panel(rows,'standard'+str(i),'band' if i==0 else 'cloth')
    pts=[V((0,2.47,1.98)),V((0,2.79,1.60)),V((0,2.94,1.12)),V((.08,2.89,.73)),V((.18,2.75,.57))]
    for i in range(4):
        bone('tail'+str(i),pts[i],pts[i+1],'pelvis' if i==0 else 'tail'+str(i-1))
        m.tube(pts[i:i+2],[.105-i*.012,.091-i*.012],'tail'+str(i),'fur',14)
    m.oval(pts[-1],(.085,.095,.15),'tail3','soot',16,8)
    return attach('behemoth',bones,[(m,29400)],mats)
