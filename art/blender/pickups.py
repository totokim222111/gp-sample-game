from math import pi, sin, cos, tau
from mathutils import Matrix
from geometry import Geometry


def pickups(m, material):
    models = []
    glass = material('bottle-glass', (.51,.74,.70), .19, alpha=.30)
    cork = material('bottle-cork', (.26,.135,.061), .92)
    brass = material('bottle-brass', (.45,.32,.14), .34, .62)
    cloth = m['cloth']
    for i in range(4):
        long = i%2
        radii = [(.105,.042),(.151,.068),(.171,.11),(.166,.203),(.130,.25),(.062,.302),(.052,.40)] if not long else [
            (.078,.042),(.106,.061),(.110,.097),(.109,.285),(.091,.348),(.055,.389),(.047,.521)]
        hue = (.61,.047,.064) if i<2 else (.85,.43,.034)
        liquid = material(f'elixir-{i}', hue, .22, emission=.24)
        g = Geometry(f'potion-{i}')
        g.lathe((0,0,0),[(r*.82,z+.008) for r,z in radii[:-2]]+[(.069,radii[-3][1]+.006)],liquid,20)
        top = radii[-1][1]
        g.lathe((0,0,0),radii+[(.071,top-.037),(.075,top-.01),(.069,top),(.047,top+.002),(.043,top-.032)],glass,22)
        g.lathe((0,0,top-.026),[(.04,0),(.050,.042),(.046,.061)],cork,12)
        g.lathe((0,0,top-.068),[(.053,0),(.057,.006),(.057,.021)],brass,14)
        if long:
            g.box((0,-.108,.23),(.090,.018,.121),brass)
            g.lathe((0,-.126,.235),[(.031,0),(.032,.004)],cork,12,rot=Matrix.Rotation(pi/2,3,'X'))
            for x,z in [(0,.246),(.01,.222)]:
                g.beam((0,-.135,.229),(x,-.135,z),.004,brass,sides=4)
        models.append(g.finish())
    for name in ('spear','armor','accessory'):
        g = Geometry('loot-'+name)
        wide = .28 if name=='armor' else .22
        g.lathe((0,0,0),[(wide*.74,.047),(wide,.085),(wide*1.03,.16),(wide*.86,.245),(wide*.59,.276)],cloth,12,
                (.53,.44,.35),flutes=.015)
        for x in [-.49*wide,.49*wide]:
            for i in range(10):
                a,b = tau*i/10,tau*(i+1)/10
                g.beam((x,.195*cos(a),.154+.127*sin(a)),(x,.195*cos(b),.154+.127*sin(b)),.012,brass,sides=4)
        if name=='spear':
            g.beam((-.48,.07,.16),(.38,-.065,.34),.022,m['wood'],(.88,.75,.64),6)
            coords = [(.34,-.064,.34),(.43,-.12,.308),(.67,-.094,.41),(.46,-.025,.395),(.46,-.079,.38)]
            g.surface(coords,[(0,1,4),(1,2,4),(2,3,4),(3,0,4),(3,2,1,0)],m['iron'],(.82,.82,.80))
        elif name=='armor':
            g.lathe((0,0,.238),[(.21,0),(.202,.038),(.16,.07),(.088,.08)],m['iron'],12,(.65,.67,.67),
                    rot=Matrix.Rotation(.23,3,'X'))
            g.lathe((0,0,.30),[(.066,0),(.046,.04),(.028,.047)],brass,8)
        else:
            for i in range(16):
                a,b = tau*i/16,tau*(i+1)/16
                g.beam((.085*cos(a),.085*sin(a),.286),(.085*cos(b),.085*sin(b),.286),.018,brass,sides=6)
        models.append(g.finish())
    return models
