from math import sin,cos,pi,tau
from mathutils import Matrix,Vector
from random import Random
from geometry import Geometry

def build_props(data,m):
    models={}
    for kind,(width,height,depth) in data['props'].items():
        rng=Random(947)
        g=Geometry(kind)
        wood,iron,rock=m['wood'],m['iron'],m['trim']
        def shade():
            v=rng.uniform(.48,.85)
            return (v,v*.88,v*.74)
        if kind=='crate':
            for j in range(5):
                for side in [-1,1]:
                    g.box(((j-2)*.199,side*.452,.438),(.193,.072,.836),wood,tint=shade())
                    g.box((side*.48,(j-2)*.177,.438),(.072,.173,.836),wood,tint=shade())
                g.box(((j-2)*.198,0,.87),(.194,.89,.06),wood,tint=shade())
            for y in [-.48,.48]:
                for x in [-.43,.43]:
                    g.box((x,y,.45),(.15,.08,.89),wood,tint=shade())
                    for z in [.13,.76]:
                        g.lathe((x,y*1.09,z),[(.025,0),(.022,.02)],iron,8,rot=Matrix.Rotation(pi/2,3,'X'))
                g.beam((-.43,y,.09),(.43,y,.81),.085,wood,shade(),4)
        elif kind=='barrel':
            profile=[(.35,.01),(.391,.09),(.441,.36),(.454,.57),(.432,.80),(.371,1.02)]
            for i in range(22):
                angles=[tau*(i+.025)/22,tau*(i+.975)/22]
                pts=[(r*cos(a),r*sin(a),z) for r,z in profile for a in angles]
                g.surface(pts,[(j,j+1,j+3,j+2) for j in range(0,len(pts)-2,2)],wood,shade())
            for z,r in [(.095,.398),(.29,.439),(.747,.448),(.954,.397)]:
                g.lathe((0,0,z),[(r,0),(r+.007,.013),(r-.004,.057)],iron,32,(.63,.57,.48))
            g.lathe((0,0,1.007),[(.367,0),(.368,.025)],wood,24,shade())
            for x in [-.22,-.07,.08,.23]:
                length=2*(.356**2-x*x)**.5
                g.box((x,0,1.034),(.008,length,.006),wood,tint=(.18,.14,.10))
            g.lathe((.18,.09,1.032),[(.047,0),(.043,.012)],wood,14)
        elif kind=='jar':
            g.lathe((0,0,0),[(.22,0),(.27,.04),(.29,.12),(.39,.23),(.46,.43),(.47,.59),(.43,.74),(.32,.85),(.18,.90),(.17,.97),(.207,.98),(.211,1.018),(.182,1.031),(.148,1.015),(.14,.93)],m['clay'],48)
            g.lathe((0,0,.927),[(.14,0),(.14,.002)],iron,24,(.09,.06,.04))
            for side in [-1,1]:
                last=None
                for j in range(13):
                    a=pi*j/12
                    p=(side*(.21+.235*sin(a)+.09*j/12),0,.91-.26*j/12+.065*sin(a))
                    if last:g.beam(last,p,.036,m['clay'])
                    last=p
        elif kind=='fence':
            for x in [-.44,.43]:
                g.box((x,0,.44),(.17,.2,.88),wood,lean=x*.11,tint=shade())
                g.box((x,0,.062),(.21,.56,.105),wood,tint=shade())
            for z in [.29,.67]:
                g.box((0,.11,z),(1.08,.083,.14),wood,tint=shade(),lean=.06)
            g.beam((-.47,-.12,.12),(.48,-.12,.79),.056,wood,shade(),5)
        elif kind=='cart':
            for j in range(5):
                g.box(((j-2)*.165,0,.40),(.158,.91,.08),wood,tint=shade())
            for side in [-1,1]:
                for z in [.51,.67,.83]:
                    g.box((side*.4,0,z),(.065,.89,.126),wood,tint=shade())
                    g.box((0,side*.43,z),(.81,.058,.124),wood,tint=shade())
                for y in [-.39,.39]:
                    g.box((side*.43,y,.66),(.08,.07,.58),wood,tint=shade())
                hub=Vector((side*.49,0,.34))
                for j in range(16):
                    a=tau*j/16;b=tau*(j+1)/16
                    def rim(t,r):
                        return hub+Vector((0,cos(t)*r,sin(t)*r))
                    g.beam(rim(a,.30),rim(b,.30),.04,wood,shade())
                    g.beam(rim(a,.336),rim(b,.336),.016,iron)
                    if j%2==0:g.beam(hub,rim(a,.29),.023,wood,shade())
                g.beam((side*.34,.19,.34),(side*.34,.73,.25),.045,wood)
            g.beam((-.56,0,.34),(.56,0,.34),.075,iron)
        elif kind=='rock':
            layers=[(-.02,.33),(.12,.51),(.43,.55),(.71,.41),(.88,.21)]
            pts=[(cos(tau*i/11+.22*j)*r*rng.uniform(.86,1.13),sin(tau*i/11+.22*j)*r*rng.uniform(.86,1.13),z+rng.uniform(-.055,.055)) for j,(z,r) in enumerate(layers) for i in range(11)]
            faces=[tuple(reversed(range(11))),tuple(range(44,55))]
            for j in range(4):
                for i in range(11):
                    a=j*11+i;b=j*11+(i+1)%11
                    faces.extend([(a,b,b+11),(a,b+11,a+11)])
            g.surface(pts,faces,rock,(.60,.58,.51))
        elif kind=='fragment':
            g.lathe((0,0,.45),[(.39,-.61),(.46,-.55),(.46,-.38),(.41,-.34),(.43,.47),(.32,.60)],rock,8,(.70,.68,.59),Matrix.Rotation(1.42,3,'Y'),phase=pi/8)
        elif kind=='pillar':
            # Squared quarry courses with broken arrises, straps and hammered studs.
            for j,(z,h,w) in enumerate([(0,.62,1.98),(.61,.54,1.76),(1.15,.84,1.49),
                (1.99,.78,1.51),(2.77,.87,1.48),(3.64,.80,1.45),(4.43,.28,1.64),(4.70,.54,1.94)]):
                tint=shade() if j==0 else (.74-j*.013,.74-j*.016,.68-j*.015)
                c=w*.16
                ring=[(-w/2+c,-w/2),(w/2-c,-w/2),(w/2,-w/2+c),(w/2,w/2-c),(w/2-c,w/2),(-w/2+c,w/2),(-w/2,w/2-c),(-w/2,-w/2+c)]
                pts=[(x*scale+rng.uniform(-.025,.025),y*scale+rng.uniform(-.025,.025),z+hh+rng.uniform(-.012,.012)) for hh,scale in [(.012,.94),(.078,1),(h-.096,1),(h-.017,.93)] for x,y in ring]
                faces=[(k*8+t,k*8+(t+1)%8,(k+1)*8+(t+1)%8,(k+1)*8+t) for k in range(3) for t in range(8)]+[tuple(range(24,32))]
                g.surface(pts,faces,rock,tint)
                if j in (2,4,5):
                    for sign in (-1,1):
                        y=sign*(w*.5+.023);zz=z+h*.55
                        g.box((0,y,zz),(w*.74,.075,.128),iron,tint=(.48,.43,.36))
                        g.box((y,0,zz),(.075,w*.74,.128),iron,tint=(.48,.43,.36))
                        for x in (-w*.24,w*.24):
                            g.lathe((x,y+sign*.042,zz),[(.037,0),(.048,.025),(.031,.036)],iron,6,rot=Matrix.Rotation(-sign*pi/2,3,'X'))
                        for side in (-1,1):
                            g.beam((side*w*.36,y,zz),(side*(w*.5+.02),sign*w*.36,zz),.078,iron,sides=4)
                if j in (2,4):
                    y=-w/2-.028
                    seam=[(-.17,y,z+h-.07),(-.11,y,z+h*.73),(-.22,y,z+h*.5),(-.16,y,z+h*.28)]
                    for n in range(3):g.beam(seam[n],seam[n+1],.015,iron,(.13,.115,.10),4)
        obj=g.finish()
        coords=[v.co for v in obj.data.vertices]
        lo=Vector(tuple(min(c[k] for c in coords) for k in range(3)))
        hi=Vector(tuple(max(c[k] for c in coords) for k in range(3)))
        mid=(lo+hi)/2
        for v in obj.data.vertices:
            for k,n in enumerate([width,depth,height]):
                v.co[k]=(v.co[k]-(lo[k] if k==2 else mid[k]))*n/(hi[k]-lo[k])
        models[kind]=obj
    g=Geometry('standard')
    g.lathe((0,0,5.23),[(.21,0),(.15,.12),(.084,.16),(.06,1.91)],m['wood'],10)
    g.beam((-.12,0,6.92),(1.02,0,6.92),.049,m['iron'])
    for i in range(10):
        x0=i*.095;x1=x0+.096
        def flag(x,j):
            return (x,.14*sin(x*8+j*.75)*j,6.91-j*(.94+.21*sin(5*x)+.12*sin(x*29)))
        for j in range(4):
            pts=[flag(x0,j/4),flag(x1,j/4),flag(x1,(j+1)/4),flag(x0,(j+1)/4)]
            g.surface(pts,[(0,1,2,3)],m['cloth'],(.82,.54,.39) if j==2 else (.49,.28,.19))
    models['standard']=g.finish()
    g=Geometry('firecup')
    g.lathe((0,0,5.22),[(.26,0),(.32,.11),(.29,.18),(.52,.57),(.54,.65),(.48,.65),(.25,.26)],m['iron'],12,(.48,.40,.32))
    for i in range(6):
        a=tau*i/6
        g.beam((.11*cos(a),.11*sin(a),5.64),(.39*cos(a),.39*sin(a),6.10+(i%3)*.09),.085,m['wood'],(.17,.12,.08),5)
    models['firecup']=g.finish()
    return models
