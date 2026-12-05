"""Authored fractures in the same metre scale and material palette as intact props."""
from math import atan2, cos, pi, sin, tau
from random import Random
import bpy
from mathutils import Matrix, Vector
from geometry import Geometry

V = Vector
WOOD = (.65, .49, .34)
FIBRE = (.99, .75, .47)
STONE = (.70, .69, .63)
CORE = (.94, .93, .90)
CLAY = (.63, .34, .22)


def write(mesh, centered=False):
    obj = mesh.finish()
    if centered:
        points = [v.co for v in obj.data.vertices]
        center = V([(min(p[i] for p in points) + max(p[i] for p in points)) / 2 for i in range(3)])
        obj.location = center
        for vertex in obj.data.vertices:
            vertex.co -= center
    return obj


def board(g, start, end, width, depth, mat, seed, broken=True):
    """A plank extruded through its thickness, with a split following the grain."""
    rng = Random(seed)
    a, b = V(start), V(end)
    span = (b - a).length
    axis = (b - a).normalized()
    across = (V((0, 1, 0)) if abs(axis.y) < .70 else V((1, 0, 0))).cross(axis).normalized()
    normal = across.cross(axis)
    teeth = [span + rng.uniform(-.16, .065) * min(1, span / .4) if broken else span for _ in range(6)]
    teeth[3] += .055 if broken else 0
    profile = [(-width / 2, 0)] + [(width * (i / 5 - .5), length) for i, length in enumerate(teeth)]
    profile += [(width / 2, 0)]
    points = [a + along * axis + x * across + z * normal for z in [-depth / 2, depth / 2] for x, along in profile]
    n = len(profile)
    g.surface(points, [tuple(reversed(range(n))), tuple(range(n, 2*n))], mat, WOOD)
    for i in range(n):
        j = (i + 1) % n
        g.surface(points, [(i, j, n+j, n+i)], mat, FIBRE if broken and 1 <= i <= 5 else WOOD)


def shell(g, low, high, profiles, outer, inner, tint, thickness, seed):
    """Solid radial patch with independent glaze, inner wall and exposed edges."""
    rng = Random(seed)
    n = 4
    pts = []
    for wall in (0., thickness):
        for k, (radius, z) in enumerate(profiles):
            a = low[k] if isinstance(low, list) else low
            b = high[k] if isinstance(high, list) else high
            for i in range(n+1):
                t = a + (b-a) * i/n
                height = z + ((rng.uniform(-.032, .032) if not wall else 0) if seed else 0)
                if wall:
                    height = pts[len(pts)-len(profiles)*(n+1)][2]
                pts.append(((radius-wall)*cos(t), (radius-wall)*sin(t), height))
    stride = n+1
    off = len(profiles)*stride
    for k in range(len(profiles)-1):
        for i in range(n):
            a = k*stride+i
            face = (a, a+1, a+stride+1, a+stride)
            g.surface(pts, [face], outer, tint)
            g.surface(pts, [tuple(off+x for x in reversed(face))], inner, (.64,.56,.49))
        for i in [k*stride, k*stride+n]:
            face = (i, i+stride, off+i+stride, off+i)
            g.surface(pts, [face if i%stride==0 else face[::-1]], inner, (.94,.74,.60))
    for k in (0, len(profiles)-1):
        for i in range(n):
            a = k*stride+i
            face = (a, off+a, off+a+1, a+1)
            g.surface(pts, [face if k==0 else face[::-1]], inner, (.96,.76,.59))


def cut(faces, normal, limit, mat):
    """Clip polygon faces against a plane and close the cut with a planar polygon."""
    result, cap = [], {}
    for polygon, material, tint, is_cut in faces:
        row = []
        a = polygon[-1]
        da = normal.dot(a) - limit
        for b in polygon:
            db = normal.dot(b) - limit
            if (da > 0) != (db > 0):
                p = a.lerp(b, da/(da-db))
                cap[tuple(round(x, 5) for x in p)] = p
                row.append(p)
            if db <= 0:
                row.append(b)
            a, da = b, db
        if len(row) >= 3:
            result.append((row, material, tint, is_cut))
    if len(cap) >= 3:
        pts = list(cap.values())
        center = sum(pts, V()) / len(pts)
        right = (pts[0]-center).normalized()
        up = normal.normalized().cross(right)
        pts.sort(key=lambda p: atan2((p-center).dot(up), (p-center).dot(right)))
        result.append((pts, mat, CORE, True))
    return result


def surface(g, faces, seed=817):
    rng = Random(seed)
    for points, mat, tint, fractured in faces:
        if not fractured:
            g.surface(points, [tuple(range(len(points)))], mat, tint)
            continue
        center = sum(points, V()) / len(points)
        normal = (points[1]-points[0]).cross(points[-1]-points[0]).normalized()
        center += normal * min(.045, (points[0]-center).length*.19) * rng.uniform(-1, 1)
        axis = max(range(3), key=lambda k: abs(normal[k]))
        u, v = [k for k in range(3) if k != axis]
        span = mat.get('span', 1.8)
        for i, a in enumerate(points):
            shade = rng.uniform(.89, 1)
            tri = [a, points[(i+1)%len(points)], center]
            uv = [(p[u]/span, p[v]/span) for p in tri]
            g.surface(tri, [(0,1,2)], mat, tuple(x*shade for x in tint), uv)


def separate(obj):
    """Recover individual masonry courses and iron fittings from the G1 mesh."""
    mesh = obj.data
    groups, parent = {}, list(range(len(mesh.vertices)))
    def root(i):
        while parent[i] != i:
            i = parent[i]
        return i
    for poly in mesh.polygons:
        a = root(poly.vertices[0])
        for i in poly.vertices[1:]:
            parent[root(i)] = a
    colors = mesh.color_attributes['Weather'].data
    for poly in mesh.polygons:
        groups.setdefault(root(poly.vertices[0]), []).append((
            [mesh.vertices[i].co.copy() for i in poly.vertices], mesh.materials[poly.material_index],
            tuple(colors[poly.loop_start].color[:3]), False))
    return list(groups.values())


def build_fractures(intact, m):
    result = {}
    def pieces(kind, count, make):
        result[kind] = []
        for i in range(count):
            g = Geometry(f'shard-{kind}-{i}')
            make(g, i)
            result[kind].append(write(g, True))

    wood, stone, clay, iron = (m[k] for k in ('wood', 'trim', 'clay', 'iron'))
    def crate(g, i):
        if i >= 8:
            x = (i-9)*.29
            board(g, (x,-.42,.84), (x+.035,.41,.86), .23, .052, wood, 61+i)
            return
        rot = Matrix.Rotation(pi*(i//2)/2, 3, 'Z')
        side = i%2*2-1
        for j in range(2+(i%2)):
            x = side*(.075+j*.15)
            point = rot @ V((x,-.438,.035 if i%2==0 else .85))
            tip = rot @ V((x,-.44,.57 if i%2==0 else .29))
            board(g, point, tip, .134, .066, wood, i*8+j)
    pieces('crate', 11, crate)

    def barrel(g, i):
        a, b = tau*i/8, tau*(i+1)/8
        profile = [(.353,.02),(.40,.18),(.449,.44),(.447,.67),(.406,.89),(.362,1.02)]
        shell(g, a+.017, b-.017, profile, wood, wood, WOOD, .061, i+1)
        for r,z in [(.415,.23),(.414,.85)]:
            shell(g, a-.05, b-.025, [(r,z),(r+.008,z+.026),(r-.003,z+.052)], iron, iron, (.66,.58,.49), .019, 0)
        if i%2==0:
            middle = (a+b)/2
            board(g,(.34*cos(middle),.34*sin(middle),1.015),(.06*cos(middle),.06*sin(middle),1.015),
                  .174,.033,wood,77+i)
    pieces('barrel', 8, barrel)

    def jar(g, i):
        a, b = tau*(i%5)/5, tau*(i%5+1)/5
        offsets = [.0,.09,-.11,.12,-.10,.04]
        profile = ([(.23,.025),(.29,.12),(.39,.23),(.46,.42),(.47,.53),(.465,.56)] if i<5 else
                   [(.465,.565),(.466,.62),(.43,.74),(.31,.86),(.17,.92),(.206,1.026)])
        shell(g, [a+o+.013 for o in offsets], [b+o-.013 for o in offsets], profile, clay, m['clay-cut'],
              CLAY, .047 if i<5 else .038, 23+i)
    pieces('jar', 10, jar)

    def fence(g, i):
        if i < 2:
            x = .43*(i*2-1)
            board(g, (x,0,.035), (x*.93,0,.78), .153,.145,wood,87+i)
            g.box((x,0,.07), (.195,.49,.098),wood,tint=WOOD)
        else:
            z = .29 + .38*((i-2)//2 % 2)
            x = .51*(i%2*2-1)
            start = (x,.11,z) if i<6 else (x,-.10,.45+.51*x)
            end = (-x*.18,start[1],z) if i<6 else (-x*.18,-.10,.45-.1*x)
            board(g, start, end, .13 if i<6 else .09,.075,wood,87+i)
    pieces('fence', 8, fence)

    def cart(g, i):
        if i < 4:
            x, end = .48*(i%2*2-1), tau*(i//2)/2
            hub = V((x,0,.34))
            def rim(a, r):
                return hub + V((0,cos(a)*r,sin(a)*r))
            for j in range(6):
                a,b = end+j*pi/6,end+(j+1)*pi/6
                g.beam(rim(a,.295),rim(b,.295),.042,wood,WOOD,5)
                g.beam(rim(a,.337),rim(b,.337),.012,iron,(.64,.56,.49),4)
                if j%2==0:
                    board(g,rim(a,.29),rim(a,.07),.057,.045,wood,311+j)
        elif i < 8:
            x = .35*(i%2*2-1)
            for j in range(2):
                y = .41*(i//2%2*2-1)
                board(g, (x,y,.56+.19*j), (x,-y*.27,.56+.19*j), .12,.063,wood,70+i+j)
        else:
            x = (i-10)*.151
            board(g, (x,-.39,.42), (x,.48,.42), .14,.076,wood,18+i)
    pieces('cart', 12, cart)

    rock = separate(intact['rock'])[0]
    locations = [V((.31*cos(tau*i/4+.3*j),.29*sin(tau*i/4+.3*j),z))
                 for j,z in enumerate((.21,.61)) for i in range(4)]
    def slice_rock(g, i):
        faces = rock
        a = locations[i]
        for j,b in enumerate(locations):
            if i != j:
                axis = b-a
                faces = cut(faces, axis, axis.dot((a+b)/2), stone)
        surface(g, faces, 317+i)
    pieces('rock', 8, slice_rock)
    return result


def pillars(intact, m):
    sources = separate(intact['pillar'])
    stone, iron = m['pillar-core'], m['iron']

    def stage(name, damaged):
        g = Geometry(name)
        for faces in sources:
            points = [p for f,_,_,_ in faces for p in f]
            low, high = min(p.z for p in points), max(p.z for p in points)
            if faces[0][1] == iron:
                if max(faces[0][2]) < .2:
                    continue
                def bend(p):
                    if not damaged or not 2.8 < p.z < 3.6:
                        return p
                    reach = max(0, 1-abs(p.x+.35)*1.28) if p.y < -.52 else 0
                    wrap = max(0, 1-abs(p.y+.36)*1.5) if p.x < -.55 else 0
                    return p + V((-.25*wrap, -.40*reach, -.28*reach+.21*wrap))
                x0,x1 = min(p.x for p in points),max(p.x for p in points)
                if damaged and 2.8 < low < 3.6 and max(p.y for p in points)<-.65 and x1-x0>.8:
                    y = sum(p.y for p in points)/len(points)
                    z = (low+high)*.5
                    strap = [bend(V((x,y,z))) for x in (x0,-.38,-.12,.24,x1)]
                    for a,b in zip(strap,strap[1:]):
                        g.beam(a,b,.087,iron,(.48,.43,.36),sides=4)
                    continue
                surface(g, [([bend(p) for p in f],mat,t,cap) for f,mat,t,cap in faces])
                continue
            center = (low+high)*.5
            def chip(axis, h):
                return cut(faces,V(axis),h+axis[2]*center,stone)
            if 2.7 < low < 3.5:
                # The lower part of the damaged course has lost its front corner.
                faces = chip((-.60,-1.,-.54), .37 if damaged else .88)
                faces = chip((.91,.72,.38),.92)
            elif 1.8 < low < 2.2:
                faces = chip((-.94,.75,.36),.76)
            elif 3.55 < low < 4:
                faces = chip((.88,-.83,.58),.80)
            if 1.8 < low < 2.2 or 3.55 < low < 4:
                # A diagonal slit divides the masonry. Its edges are lit cut faces.
                axis = V((1.,.32,-.79 if low < 2.2 else .73))
                h = -.10
                local = [([p-V((0,0,center)) for p in f],mat,t,cap) for f,mat,t,cap in faces]
                for side in (-1,1):
                    slit = cut(local,axis*side,h*side-(.065 if damaged else .042),stone)
                    shift = V((.018*side,0,center+.028*side))
                    surface(g,[([p+shift for p in f],mat,t,cap) for f,mat,t,cap in slit])
            else:
                surface(g, faces)
        return write(g)

    stages = [stage('pillar-cracked', False), stage('pillar-damaged', True)]
    # Four contiguous masses above the base. The asymmetric cut planes carry
    # through adjacent courses so the separations read as a single fracture.
    boundaries = [(V(axis),h) for axis,h in [
        ((.09,-.15,1),1.03), ((-.43,.26,1),2.14), ((.31,.41,1),3.13), ((.46,-.39,1),4.20)]]
    chunks = []
    for i in range(5):
        g = Geometry('pillar-stump' if not i else f'shard-pillar-{i-1}')
        for faces in sources:
            if i < 4:
                axis, h = boundaries[i]
                faces = cut(faces,axis,h,stone)
            if i:
                axis, h = boundaries[i-1]
                faces = cut(faces,-axis,-h,stone)
            surface(g,faces,81+i)
        chunks.append(write(g,bool(i)))
    carry = []
    for index in (1, 3):
        source = chunks[index]
        name = f'carry-pillar-{len(carry)}'
        obj = source.copy()
        obj.data = source.data.copy()
        obj.name = obj.data.name = name
        obj.location = (0,0,0)
        bpy.context.collection.objects.link(obj)
        rot = Matrix.Rotation(1.31,3,'Y') @ Matrix.Rotation(.38,3,'Z')
        points = [rot@v.co for v in obj.data.vertices]
        low, high = [V([fn(p[i] for p in points) for i in range(3)]) for fn in (min,max)]
        for vertex, point in zip(obj.data.vertices, points):
            vertex.co = V(((point.x-(low.x+high.x)/2)*1.30/(high.x-low.x),
                           (point.y-(low.y+high.y)/2)/(high.y-low.y),
                           (point.z-low.z)*.98/(high.z-low.z)))
        carry.append(obj)
    return stages+[chunks[0]], chunks[1:], carry
