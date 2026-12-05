"""Cut the baked meshes with G2 cells while preserving their exterior UVs."""
from math import cos, pi, sin, tau

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

from fracture import CORE, cut, pillars, separate, surface, write
from geometry import Geometry
from t3a_blender import ART, activate, copy, coords, destroy, extent, fit, material, recenter, tris
import t3a_blender as pilot
from t3b_blender import WORK, geom_groups, join

V = Vector


def cut_materials(mats):
    stone = mats["pillar-core"]
    clay = material("clay-cut", (.76,.41,.24), .91)
    clay["span"] = .54
    nodes, links = clay.node_tree.nodes, clay.node_tree.links.new
    shader = nodes["Principled BSDF"]
    soil = nodes.new("ShaderNodeTexImage")
    soil.image = bpy.data.images.load(str(ART/"sources/soil-color.jpg"), check_existing=True)
    links(soil.outputs[0], shader.inputs["Base Color"])
    soil_normal = nodes.new("ShaderNodeTexImage")
    soil_normal.image = bpy.data.images.load(str(ART/"sources/soil-normal.jpg"), check_existing=True)
    soil_normal.image.colorspace_settings.name = "Non-Color"
    bump = nodes.new("ShaderNodeNormalMap")
    bump.inputs["Strength"].default_value = .30
    links(soil_normal.outputs[0], bump.inputs["Color"])
    links(bump.outputs[0], shader.inputs["Normal"])
    wood = material("t3b-fresh-wood-fibers", (.34,.19,.082), .88)
    wood["span"] = .24
    # Store end-grain and long torn fibers in a real image so the GLB keeps the cut finish.
    edge = 256
    y, x = np.mgrid[0:edge,0:edge].astype(np.float32) / edge * tau
    rng = np.random.default_rng(883)
    grain = (.26 * np.sin(x*68 + .42*np.sin(y*2+x*3))
             + .20 * np.cos(x*17 + np.sin(y))
             + .13 * np.sin(x*9-y*2) + .25 * rng.random((edge,edge)))
    color = np.ones((edge,edge,4), dtype=np.float32)
    color[:,:,:3] = (.41 + grain[:,:,None] * .18) * np.array((1.,.62,.33))
    image = bpy.data.images.new("T3-B torn oak fibers", edge, edge, alpha=False)
    image.pixels.foreach_set(color.ravel())
    image.update()
    image.pack()
    tex = wood.node_tree.nodes.new("ShaderNodeTexImage")
    tex.image = image
    wood.node_tree.links.new(tex.outputs[0], wood.node_tree.nodes["Principled BSDF"].inputs["Base Color"])
    return wood, stone, clay


def closed_mesh(obj, orient=False):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-5)
    bmesh.ops.dissolve_degenerate(bm, edges=list(bm.edges), dist=1e-6)
    loose = [v for v in bm.verts if not v.link_faces]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
    if orient:
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()


def boolean(obj, tool, operation="INTERSECT"):
    activate(obj)
    mod = obj.modifiers.new(operation, "BOOLEAN")
    mod.solver = "EXACT"
    mod.operation = operation
    mod.material_mode = "TRANSFER"
    mod.use_hole_tolerant = True
    mod.object = tool
    bpy.ops.object.modifier_apply(modifier=mod.name)


def cap_uv(obj, cap):
    uv = obj.data.uv_layers["Surface"].data
    for face in obj.data.polygons:
        if obj.data.materials[face.material_index] != cap:
            continue
        face.use_smooth = False
        face_normal = face.normal
        span = cap.get("span", 1.)
        axes = [i for i in range(3) if i != max(range(3), key=lambda i: abs(face_normal[i]))]
        if cap.name == "t3b-fresh-wood-fibers":
            grain = V((0,0,1))
            along = grain - face_normal * grain.dot(face_normal)
            if along.length < .2:
                along = V((0,1,0))
            along.normalize()
            across = along.cross(face_normal).normalized()
        for index in face.loop_indices:
            p = obj.data.vertices[obj.data.loops[index].vertex_index].co
            uv[index].uv = ((p.dot(across)/span, p.dot(along)/span)
                            if cap.name == "t3b-fresh-wood-fibers"
                            else tuple(p[i]/span for i in axes))


def box_faces(lo, hi, cap):
    points = [V((x,y,z)) for z in (lo[2],hi[2])
              for x,y in ((lo[0],lo[1]),(hi[0],lo[1]),(hi[0],hi[1]),(lo[0],hi[1]))]
    indices = [(3,2,1,0),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7),(4,5,6,7)]
    return [([points[i] for i in face],cap,CORE,False) for face in indices]


def cutter(bounds, planes, cap):
    lo, hi = bounds
    margin = max(hi-lo)
    faces = box_faces(lo-margin, hi+margin, cap)
    for normal, limit in planes:
        faces = cut(faces, normal, limit, cap)
    # Keep the boolean cutter planar. Texture and wood wedge geometry supply cut relief.
    g = Geometry("G2 clipping volume")
    surface(g, [(pts,m,t,False) for pts,m,t,_ in faces])
    obj = write(g)
    closed_mesh(obj, orient=True)
    return obj


def clipped(source, name, planes, cap, minimum=0, sequential=False):
    points = coords(source)
    values = [points @ np.array(normal) - limit for normal, limit in planes]
    if any(np.min(row) >= -1e-5 for row in values):
        return None
    obj = copy(source, name)
    cuts = [plane for plane, row in zip(planes, values) if np.max(row) > 1e-5]
    if cuts:
        for subset in ([[plane] for plane in cuts] if sequential else [cuts]):
            tool = cutter(extent(source), subset, cap)
            boolean(obj, tool)
            destroy(tool)
            closed_mesh(obj)
            if not tris(obj):
                break
        if tris(obj):
            cap_uv(obj, cap)
    if tris(obj) <= minimum:
        destroy(obj)
        return None
    return obj


def hollow(mesh, kind, inner):
    g = Geometry("Internal wall")
    lo, hi = extent(mesh)
    x, y, height = hi-lo
    if kind == "crate":
        g.box((0,0,height*.49),(x*.83,y*.83,height*.858),inner)
    elif kind == "barrel":
        profile = [(.271,.080),(.334,.18),(.380,.44),(.379,.67),(.335,.89),(.289,.969)]
        g.lathe((0,0,0),profile,inner,48)
    elif kind == "jar":
        # Follow the reconstructed body at each height and leave the lip open.
        points = coords(mesh)
        radii = np.linalg.norm(points[:,:2], axis=1)
        profile = []
        for fraction in (.053,.11,.19,.29,.40,.53,.64,.73,.82,.90,.96,.996,1.12):
            ring = radii[(np.abs(points[:,2] / height-fraction)<.032) & (radii > .064)]
            radius = float(np.median(ring)) if len(ring) > 3 else (profile[-1][0]+.032 if profile else .20)
            profile.append((max(.075, radius-.041), fraction*height))
        g.lathe((0,0,0),profile,inner,40)
    tool = g.finish()
    before = tris(mesh)
    boolean(mesh, tool, "DIFFERENCE")
    destroy(tool)
    closed_mesh(mesh)
    if not tris(mesh):
        raise RuntimeError(f"{kind} cavity removed the complete {before}-triangle stock")


def wood_wedge(mesh, wedge, mat):
    """A radial slice with slim, lengthwise bends where adjacent staves split."""
    lo, hi = extent(mesh)
    zmin, zmax = lo[2]-.12, hi[2]+.12
    g = Geometry("Split stave cutting volume")
    points = []
    n = 9
    for j in range(n):
        t = j / (n-1)
        z = zmin + (zmax-zmin)*t
        first, last = (wedge+i for i in (0,1))

        def split(index):
            return tau*(index%8)/8+.041 + .028*sin(t*8+index%8) + .016*sin(t*18+index%8*2.)

        a, b = split(first)+.003, split(last)-.003
        if b < a:
            b += tau
        points.extend([(0,0,z)] + [(1.5*cos(alpha),1.5*sin(alpha),z)
                                    for alpha in (a,(a+b)/2,b)])
    faces = [(3,2,1,0),tuple(range((n-1)*4,n*4))]
    for j in range(n-1):
        for k in range(4):
            a, b = j*4+k, j*4+(k+1)%4
            faces += [(a,b,b+4),(a,b+4,a+4)]
    g.surface(points, faces, mat)
    return g.finish()


def seeds(kind, lo, hi):
    # The G2 inventories are stable. Seeds follow the panels, spokes and radial body splits.
    if kind == "crate":
        sites = [(x,y,z) for z in (.20,.60) for x,y in
                 ((.48,.13),(-.16,.48),(-.48,-.13),(.16,-.48))]
        sites += [(x,0,.96) for x in (-.31,0,.31)]
    elif kind == "rock":
        sites = [(.29*cos(tau*i/4+.3*j),.29*sin(tau*i/4+.3*j),z)
                 for j,z in enumerate((.23,.66)) for i in range(4)]
    else:  # cart
        sites = [(x,y,.22) for x in (-.47,.47) for y in (-.23,.22)]
        sites += [(x,y,.71) for x in (-.43,.43) for y in (-.26,.26)]
        sites += [(x,y,z) for x,y,z in ((-.15,-.4,.61),(.17,.4,.59),(-.16,.08,.37),(.16,-.08,.45))]
    center = (hi+lo)*.5
    return [V((center[0]+x*(hi[0]-lo[0]),center[1]+y*(hi[1]-lo[1]),lo[2]+z*(hi[2]-lo[2])))
            for x,y,z in sites]


def fence_planes(index, height):
    # Isolate two footed posts, then split each pair of rails and the brace.
    x = V((1.,0,0))
    if index < 2:
        return [(x*(-1 if index else 1),-.356)]
    row, col = divmod(index-2,3)
    edges = (-.354,-.119,.118,.354)
    z = V((.041,-.08,1.))
    sign = 1 if not row else -1
    return [(-x,-edges[col]-.002),(x,edges[col+1]-.002),(z*sign,height*.51*sign-.004)]


def prop_fracture(low, kind, mats):
    wood, stone, clay = cut_materials(mats)
    cap = {"jar":clay, "rock":stone}.get(kind, wood)
    solid = copy(low,"Closed stock")
    solid.hide_render = False
    closed_mesh(solid, orient=True)
    if kind in ("crate","barrel","jar"):
        internal = material(f"t3b-{kind}-interior",
                            {"crate":(.10,.063,.037),"barrel":(.095,.061,.032),
                             "jar":(.22,.088,.049)}[kind], .92)
        hollow(solid, kind, internal)
    result = []
    lo, hi = extent(low)
    count = {"crate":11,"barrel":8,"jar":10,"rock":8,"fence":8,"cart":12}[kind]
    centers = None if kind in ("barrel","jar","fence") else seeds(kind,lo,hi)
    for index in range(count):
        name = f"shard-{kind}-{index}"
        if kind == "barrel":
            tool = wood_wedge(solid,index,cap)
            obj = copy(solid,name)
            boolean(obj,tool)
            destroy(tool)
            closed_mesh(obj)
            cap_uv(obj,cap)
        elif kind == "jar":
            a = tau*(index%5)/5
            b = a+tau/5
            vertical = 1 if index < 5 else -1
            planes = [(V((sin(a),-cos(a),.041)),-.002),(V((-sin(b),cos(b),-.041)),-.002),
                      (vertical*V((.065,-.042,1)), vertical*(hi[2]*.52)-.004)]
            obj = clipped(solid,name,planes,cap,4)
        elif kind == "fence":
            obj = clipped(solid,name,fence_planes(index,float(hi[2])),cap,4,sequential=True)
        else:
            a = centers[index]
            planes = [((b-a).normalized(), (b-a).normalized().dot((a+b)*.5)-.003)
                      for j,b in enumerate(centers) if j != index]
            obj = clipped(solid,name,planes,cap,4)
        if obj is None or tris(obj) < 4:
            raise RuntimeError(f"No solid fragment for {name}")
        obj.data.name = name
        recenter(obj)
        result.append(obj)
    destroy(solid)
    return result


def pillar_models(course, current, course_groups, straps, mats):
    stone = mats["pillar-core"]
    iron = mats["iron"]
    stock = []
    for index, group in enumerate(course_groups):
        points = np.array([p for face, *_ in group for p in face])
        piece = copy(course, f"Course {index}")
        piece.hide_render = False
        fit(piece,points.min(axis=0),points.max(axis=0))
        # Mirror and rotate alternate courses so neighboring weather marks don't line up.
        lo, hi = extent(piece)
        center = V((lo+hi)*.5)
        piece.data.transform(Matrix.Translation(center) @ Matrix.Rotation((index%4)*pi/2,4,"Z")
                             @ Matrix.Translation(-center))
        fit(piece, lo, hi)
        color = piece.data.color_attributes.new(name="Weather",type="BYTE_COLOR",domain="CORNER")
        color.data.foreach_set("color",np.ones(len(color.data)*4,dtype=np.float32))
        stock.append(piece)

    fixed = geom_groups(straps,"G2 bolted straps")
    intact = join([copy(ob,ob.name) for ob in stock]+[copy(fixed,fixed.name)], "pillar")
    old_stages, old_chunks, old_carry = pillars({"pillar":current},mats)
    bent_groups = [g for g in separate(old_stages[1]) if g[0][1] == iron and max(g[0][2])>.2]
    bent = geom_groups(bent_groups, "G2 bent straps")
    bent_groups = separate(bent)
    for ob in old_stages+old_chunks+old_carry:
        destroy(ob)

    stages = []
    for heavily, label, metal in ((False,"pillar-cracked",fixed),(True,"pillar-damaged",bent)):
        pieces = []
        for i, source in enumerate(stock):
            lo, hi = extent(source)
            center_z = (lo[2]+hi[2])*.5
            if i == 4:
                plans = [(V((-.60,-1.,-.54)), (.37 if heavily else .88)-.54*center_z),
                         (V((.91,.72,.38)), .92+.38*center_z)]
            elif i in (3,5):
                vec, limit = ((-.94,.75,.36),.76) if i == 3 else ((.88,-.83,.58),.80)
                plans = [(V(vec),limit+vec[2]*center_z)]
            else:
                plans = []
            if i in (3, 5):
                axis = V((1.,.32, -.79 if i==3 else .73))
                center = -.10+axis.z*center_z
                width = .065 if heavily else .042
                for sign in (-1,1):
                    split = clipped(source,label,plans+[(axis*sign,center*sign-width)],stone,4)
                    if split:
                        split.data.transform(Matrix.Translation(V((.018*sign,0,.028*sign))))
                        pieces.append(split)
            else:
                pieces.append(clipped(source,label,plans,stone,4) if plans else copy(source,label))
        stages.append(join(pieces+[copy(metal,metal.name)],label))

    boundary = [(V(axis),h) for axis,h in [
        ((.09,-.15,1),1.03),((-.43,.26,1),2.14),((.31,.41,1),3.13),((.46,-.39,1),4.20)]]
    collapsed = []
    for i in range(5):
        name = "pillar-stump" if not i else f"shard-pillar-{i-1}"
        planes = boundary[i:i+1]
        if i:
            normal,h = boundary[i-1]
            planes = planes + [(-normal,-h)]
        pieces = [p for source in stock if (p := clipped(source,name,planes,stone,4)) is not None]
        fittings = []
        for group in bent_groups:
            faces = group
            for axis, limit in planes:
                faces = cut(faces,axis,limit,iron)
            if faces:
                fittings.append(faces)
        if fittings:
            pieces.append(geom_groups(fittings,"Straps on rubble"))
        ob = join(pieces,name)
        if i:
            recenter(ob)
        collapsed.append(ob)
    carry = []
    for i,index in enumerate((1,3)):
        model = copy(collapsed[index],f"carry-pillar-{i}")
        model.data.name = model.name
        model.location = (0,0,0)
        model.data.transform(Matrix.Rotation(1.31,4,"Y") @ Matrix.Rotation(.38,4,"Z"))
        fit(model,np.array((-.65,-.5,0)),np.array((.65,.5,.98)))
        carry.append(model)
    for ob in (*stock,fixed,bent):
        destroy(ob)
    stages.append(collapsed[0])
    for ob in (intact,*stages,*collapsed[1:],*carry):
        ob.hide_render = False
    return intact, stages, collapsed[1:], carry


def render_pillar(scene, intact, stages, chunks, carry, mats):
    pilot.WORK = WORK
    g = Geometry("Courtyard paving")
    g.box((0,0,-.04),(36,36,.08),mats["floor"],tint=(.62,.64,.68))
    floor = g.finish()
    all_parts = [intact,*stages,*chunks,*carry]
    scene.cycles.samples = 24
    for idx, shown in enumerate(([intact],[stages[0]],[stages[1]],[stages[2],*chunks,*carry])):
        for ob in all_parts:
            ob.hide_render = ob not in shown
        if idx < 3:
            pilot.render(scene,f"pillar-stage-{idx}",(0,0,2.62),(-2.8,-13,3.645),66,450,650)
            continue
        initial = [(ob,ob.location.copy()) for ob in (*chunks,*carry)]
        for i, ob in enumerate(chunks):
            ob.location = ((-1.8,-.55,.86,2.16)[i],(.88,1.68,2.56,3.52)[i],(.56,.60,.72,.61)[i])
            ob.rotation_euler = (.81+i*.27,.29*(-1)**i,.35*i)
        for i, ob in enumerate(carry):
            ob.location = (-1.28+i*2.07,-2.11,0)
        pilot.render(scene,"pillar-stage-3",(0,.6,.44),(-4.9,-8.9,4.36),47,590,650)
        for ob in carry:
            ob.hide_render = True
        for i, ob in enumerate(chunks):
            ob.location = (.48*i,.21*i,1.43+i*.82)
            ob.rotation_euler = (.16*i, .18+i*.31, -.13*i)
        pilot.render(scene,"pillar-collapse",(1.,0,2.30),(-3.35,-11.3,3.645),42,1020,590)
        for ob, location in initial:
            ob.location = location
            ob.rotation_euler = (0,0,0)
    intact.hide_render = False
    destroy(floor)
