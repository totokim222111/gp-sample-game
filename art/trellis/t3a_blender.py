"""Build T3-A budget meshes and comparison renders in Blender background mode."""
import json
from math import cos, pi, radians, sin, tan, tau
from pathlib import Path
from random import Random
import sys
from time import perf_counter

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

ART = Path(__file__).resolve().parents[1]
WORK = ART / "out" / "t3a"
sys.path.insert(0, str(ART / "blender"))
from battlements import ramparts
from fracture import cut, separate, surface, write
from geometry import Geometry
from props import build_props

V = Vector


def activate(ob, *sources):
    bpy.ops.object.select_all(action="DESELECT")
    for source in (ob, *sources):
        source.select_set(True)
    bpy.context.view_layer.objects.active = ob


def destroy(ob):
    mesh = ob.data
    bpy.data.objects.remove(ob, do_unlink=True)
    if mesh.users == 0 and isinstance(mesh, bpy.types.Mesh):
        bpy.data.meshes.remove(mesh)


def coords(ob):
    vertices = np.empty(len(ob.data.vertices) * 3, dtype=np.float32)
    ob.data.vertices.foreach_get("co", vertices)
    return vertices.reshape(-1, 3)


def extent(ob):
    points = coords(ob)
    return points.min(axis=0), points.max(axis=0)


def tris(ob):
    ob.data.calc_loop_triangles()
    return len(ob.data.loop_triangles)


def mesh_stats(ob):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    pending = set(bm.verts)
    components = 0
    while pending:
        components += 1
        todo = [pending.pop()]
        while todo:
            v = todo.pop()
            for e in v.link_edges:
                other = e.other_vert(v)
                if other in pending:
                    pending.remove(other)
                    todo.append(other)
    stats = {"triangles": tris(ob), "components": components,
             "boundary_edges": sum(e.is_boundary for e in bm.edges),
             "non_manifold_edges": sum(not e.is_manifold for e in bm.edges),
             "material_faces": {m.name: sum(p.material_index == i for p in bm.faces)
                                for i, m in enumerate(ob.data.materials)}}
    bm.free()
    return stats


def material(name, color, roughness):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    shader = m.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Roughness"].default_value = roughness
    return m


def scans():
    result = {}
    for name, scan, span in (("wood", "wood", 1.75), ("iron", "iron", 1.2),
                             ("trim", "stone", 1.8), ("wall", "wall", 3.5),
                             ("floor", "floor", 2.7), ("cloth", "cloth", 1.4)):
        m = result[name] = material(name, (1,1,1), .83)
        m["span"] = span
        nodes, link = m.node_tree.nodes, m.node_tree.links.new
        shader = nodes["Principled BSDF"]
        shader.inputs["Metallic"].default_value = .58 if name == "iron" else 0
        uv = nodes.new("ShaderNodeUVMap")
        uv.uv_map = "Surface"
        tint = nodes.new("ShaderNodeVertexColor")
        tint.layer_name = "Weather"
        mix = nodes.new("ShaderNodeMixRGB")
        mix.blend_type = "MULTIPLY"
        mix.inputs[0].default_value = 1
        link(tint.outputs["Color"], mix.inputs[2])
        link(mix.outputs[0], shader.inputs["Base Color"])
        for channel in ("color", "normal", "rough"):
            tex = nodes.new("ShaderNodeTexImage")
            tex.image = bpy.data.images.load(str(ART / "sources" / f"{scan}-{channel}.jpg"),
                                             check_existing=True)
            link(uv.outputs["UV"], tex.inputs["Vector"])
            if channel == "color":
                link(tex.outputs[0], mix.inputs[1])
            elif channel == "rough":
                tex.image.colorspace_settings.name = "Non-Color"
                link(tex.outputs[0], shader.inputs["Roughness"])
            else:
                tex.image.colorspace_settings.name = "Non-Color"
                bump = nodes.new("ShaderNodeNormalMap")
                bump.uv_map = "Surface"
                bump.inputs["Strength"].default_value = .7
                link(tex.outputs[0], bump.inputs["Color"])
                link(bump.outputs[0], shader.inputs["Normal"])
    result["clay"] = material("clay", (.285,.112,.052), .83)
    result["sack"] = result["cloth"]
    return result


def baseline(name, data, mats):
    if name == "battlement":
        # Capture the six coping / merlon boxes from the first unbreached curtain bay.
        g = Geometry("Current battlement bay")

        class Crown:
            def box(self, center, dims, mat, angle=0, tint=(1,1,1), lean=0):
                x, y, z = center
                width = (data["radius"] + 2.8) * tan(pi / 16) / 3
                bay_center = -2.5 * width
                if angle == 0 and z >= 8.52 and abs(y - bay_center) < width / 2:
                    g.box((y - bay_center, x - (data["radius"] + 2.8 + 1.4), z - 8.375),
                                (dims[1], dims[0], dims[2]), mat, 0, tint, lean)

            def __getattr__(self, name):
                return lambda *args, **kwargs: None

        ramparts(Geometry("Unused curtain"), Crown(), mats, Random(53071), data["radius"],
                 lambda a, d, z, s=0: (d*cos(a)-s*sin(a), d*sin(a)+s*cos(a), z))
        result = g.finish()
        assert len(result.data.vertices) == 192, len(result.data.vertices)
        return result

    models = build_props(data, mats)
    if name == "pillar":
        # Second shaft course (first strapped course) in the actual G1 mesh.
        geom = Geometry("Current strapped pillar course")
        for group in separate(models["pillar"]):
            mean_z = sum(p.z for polygon, *_ in group for p in polygon)
            mean_z /= sum(len(polygon) for polygon, *_ in group)
            if 1.15 < mean_z < 1.99:
                for points, mat, tint, _ in group:
                    geom.surface(points, [tuple(range(len(points)))], mat, tint)
        result = geom.finish()
        ob_min, ob_max = extent(result)
        result.data.transform(Matrix.Translation(V((-(ob_min[0] + ob_max[0]) / 2,
                                                     -(ob_min[1] + ob_max[1]) / 2, -ob_min[2]))))
    else:
        result = models.pop(name)
    for ob in models.values():
        destroy(ob)
    return result


def import_mesh(path, name):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(path), merge_vertices=False)
    ob, = [o for o in bpy.data.objects if o not in before and o.type == "MESH"]
    transform = ob.matrix_world.copy()
    ob.parent = None
    ob.matrix_world = Matrix.Identity(4)
    ob.data.transform(transform)
    ob.name = name
    return ob


def fit(ob, low, high):
    lo, hi = extent(ob)
    scale = (high - low) / (hi - lo)
    ob.data.transform(Matrix.Translation(V(low - lo * scale)) @ Matrix.Diagonal((*scale, 1)))


def filter_components(ob, keep_fraction=.015):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    pending = set(bm.verts)
    groups = []
    while pending:
        todo = [pending.pop()]
        group = []
        while todo:
            v = todo.pop()
            group.append(v)
            for e in v.link_edges:
                other = e.other_vert(v)
                if other in pending:
                    pending.remove(other)
                    todo.append(other)
        groups.append(group)
    largest = max(map(len, groups))
    tiny = [v for group in groups if len(group) < largest * keep_fraction for v in group]
    if tiny:
        bmesh.ops.delete(bm, geom=tiny, context="VERTS")
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()


def normal_surface(source, name, voxel_size=None):
    envelope = bpy.data.objects.new(f"{name} reconstructed normal source", source.data.copy())
    bpy.context.collection.objects.link(envelope)
    # Dense output can have almost balanced opposing windings. Restore a single
    # volume while keeping a high-resolution projection surface for the normal bake.
    envelope.data.remesh_voxel_size = voxel_size or {"crate": .010, "battlement": .022}.get(name, .007)
    envelope.data.use_remesh_preserve_volume = True
    activate(envelope)
    bpy.ops.object.voxel_remesh()
    filter_components(envelope)
    for p in envelope.data.polygons:
        p.use_smooth = True
    return envelope


def simplify(envelope, source, name, budget, official_low, official_high):
    low = bpy.data.objects.new(f"{name} budget", envelope.data.copy())
    bpy.context.collection.objects.link(low)
    if name == "battlement":
        make_battlement(low, source, official_low, official_high)
    else:
        reduce(low, budget)
        fit(low, official_low, official_high)
    assert 0 < tris(low) <= budget, (name, tris(low), budget)
    low.data.materials.clear()
    for attribute in list(low.data.color_attributes):
        low.data.color_attributes.remove(attribute)
    for uv in list(low.data.uv_layers):
        low.data.uv_layers.remove(uv)
    low.data.uv_layers.new(name="Surface")
    for face in low.data.polygons:
        face.use_smooth = name == "barrel"
    if name != "barrel":
        # Keep the plane-to-plane break and allow the normal bake to carry smaller relief.
        bm = bmesh.new()
        bm.from_mesh(low.data)
        for face in bm.faces:
            face.smooth = True
        for e in bm.edges:
            e.smooth = e.is_manifold and e.calc_face_angle(0) < radians(38)
        bm.to_mesh(low.data)
        bm.free()
    activate(low)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=radians(65), island_margin=.028)
    bpy.ops.object.mode_set(mode="OBJECT")
    return low


def reduce(ob, target):
    activate(ob)
    modifier = ob.modifiers.new("Triangle budget", "DECIMATE")
    modifier.use_collapse_triangulate = True
    modifier.ratio = min(1, target / tris(ob))
    bpy.ops.object.modifier_apply(modifier=modifier.name)


def make_battlement(ob, source, ob_min, ob_max):
    """Retopologize the generated masonry over the exact flat bay interfaces."""
    # The voxel candidate left tunnels across the ledge of the thin cap. Measure
    # both masonry tiers on the TRELLIS mesh and use closed chamfered hulls.
    height = float(ob_max[2])
    slab_top = .315
    samples = coords(source)[::4]
    body = samples[(samples[:,2] > .35*height) & (samples[:,2] < .66*height)]
    cap = samples[(samples[:,2] > .965*height) & (samples[:,2] <= height)]
    geometry = Geometry("Closed merlon profile")
    temporary = material("Masonry profile", (.16,.13,.10), .88)
    for positions, z0, z1 in ((body,slab_top-.006,height-.14),
                               (cap,height-.15,height)):
        lo, hi = np.quantile(positions[:,:2], [.008,.992], axis=0)
        size = hi-lo
        center = (hi+lo)/2
        geometry.box((*center,(z0+z1)/2),(*size,z1-z0),temporary)
    merlon = geometry.finish()

    # The old coping overlaps by 30 mm. Clip both ends to the 3.169 m repeat
    # pitch and give both cuts the same rectangular contact perimeter.
    end_min, end_max = ob_min[0] + .015, ob_max[0] - .015
    points = [(x,y,z) for z in (0,slab_top) for x,y in
              ((end_min,ob_min[1]),(end_max,ob_min[1]),
               (end_max,ob_max[1]),(end_min,ob_max[1]))]
    mesh = bpy.data.meshes.new("Planar coping, square ends")
    mesh.from_pydata(points, [], [(3,2,1,0),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7),(4,5,6,7)])
    mesh.update()
    old = ob.data
    ob.data = mesh
    bpy.data.meshes.remove(old)
    activate(ob, merlon)
    bpy.ops.object.join()


def socket_math(nodes, link, op, a, b):
    node = nodes.new("ShaderNodeMath")
    node.operation = op
    for i, value in enumerate((a, b)):
        if isinstance(value, (float, int)):
            node.inputs[i].default_value = value
        else:
            link(value, node.inputs[i])
    return node.outputs[0]


def source_shader(ob, name, height, width):
    layer = ob.data.color_attributes.active_color or ob.data.color_attributes[0]
    mat = material("TRELLIS vertex colors", (.2,.2,.2), .82)
    ob.data.materials.clear()
    ob.data.materials.append(mat)
    shader = mat.node_tree.nodes["Principled BSDF"]
    nodes, link = mat.node_tree.nodes, mat.node_tree.links.new

    def math(op, a, b):
        return socket_math(nodes, link, op, a, b)

    attr = nodes.new("ShaderNodeVertexColor")
    attr.layer_name = layer.name
    base = attr.outputs["Color"]
    channels = nodes.new("ShaderNodeSeparateColor")
    link(base, channels.inputs[0])
    # Low red/green contrast helps exclude wood and stone from the iron bands.
    warm = math("DIVIDE", channels.outputs[0], math("MAXIMUM", channels.outputs[1], .014))
    pos = nodes.new("ShaderNodeSeparateXYZ")
    link(nodes.new("ShaderNodeTexCoord").outputs["Object"], pos.inputs[0])
    z = math("DIVIDE", pos.outputs["Z"], height)
    if name in ("barrel", "pillar"):
        centers = (.062, .292, .731, .919) if name == "barrel" else (.52,)
        half = .033 if name == "barrel" else .06
        bands = 0.
        for center in centers:
            dist = math("ABSOLUTE", math("SUBTRACT", z, center), 0.)
            soft_band = math("MINIMUM", 1., math("MAXIMUM", 0., math("MULTIPLY",
                             math("SUBTRACT", half+.008, dist), 120.)))
            bands = math("MAXIMUM", bands, soft_band)
        rust_mask = math("LESS_THAN", warm, 2.2 if name == "barrel" else 2.75)
        bands = math("MULTIPLY", bands, rust_mask)
        metal = math("MULTIPLY", bands, .57)
        rough = math("SUBTRACT", .84, math("MULTIPLY", bands, .27))
    elif name == "crate":
        edge = math("GREATER_THAN", math("ABSOLUTE", pos.outputs["X"], 0.), width * .32)
        neutral = math("LESS_THAN", warm, 1.38)
        dark = math("LESS_THAN", channels.outputs[0], .16)
        nail_zone = math("MULTIPLY", edge, math("MULTIPLY", neutral, dark))
        metal = math("MULTIPLY", nail_zone, .47)
        rough = math("SUBTRACT", .85, math("MULTIPLY", nail_zone, .24))
    else:
        metal, rough = 0., math("SUBTRACT", .94, math("MULTIPLY", channels.outputs[0], .28))

    if name == "battlement":
        # Normalize the two tile ends' albedo before sampling their seam texels.
        x = math("ABSOLUTE", pos.outputs["X"], 0.)
        alpha = math("MINIMUM", 1, math("MAXIMUM", 0, math("MULTIPLY",
                     math("SUBTRACT", x, width * .489), 1 / (width * .005))))
        mix = nodes.new("ShaderNodeMixRGB")
        link(alpha, mix.inputs[0])
        link(base, mix.inputs[1])
        mix.inputs[2].default_value = (.106,.079,.052,1)
        base = mix.outputs[0]

    orm = nodes.new("ShaderNodeCombineColor")
    orm.inputs[0].default_value = 1
    for i, value in ((1,rough), (2,metal)):
        if isinstance(value, float):
            orm.inputs[i].default_value = value
        else:
            link(value, orm.inputs[i])
    link(base, shader.inputs["Base Color"])
    return mat, base, orm.outputs[0]


def get_pixels(image):
    rgba = np.empty(image.size[0] * image.size[1] * 4, dtype=np.float32)
    image.pixels.foreach_get(rgba)
    return rgba.reshape(image.size[1], image.size[0], 4)


def bake(scene, source, envelope, low, name, height, width):
    high, albedo, packed = source_shader(source, name, height, width)
    m = material(f"{name} baked PBR", (.2,.2,.2), .8)
    low.data.materials.append(m)
    hi_nodes, hi_link = high.node_tree.nodes, high.node_tree.links.new
    emit = hi_nodes.new("ShaderNodeEmission")
    output = hi_nodes.get("Material Output")
    nodes, link = m.node_tree.nodes, m.node_tree.links.new
    settings = scene.render.bake
    settings.margin = 14
    settings.margin_type = "EXTEND"
    settings.cage_extrusion = .055 if name != "battlement" else .10
    settings.max_ray_distance = .14 if name != "battlement" else .26
    settings.use_selected_to_active = True
    scene.cycles.samples = 4
    size = 1024
    textures = {}

    def bake_image(label, bake_type, srgb=False, selected=True, high_source=source):
        image = bpy.data.images.new(f"{name}-{label}", size, size, alpha=False)
        image.colorspace_settings.name = "sRGB" if srgb else "Non-Color"
        tex = nodes.new("ShaderNodeTexImage")
        tex.name = label
        tex.image = image
        textures[label] = tex
        nodes.active = tex
        settings.use_selected_to_active = selected
        activate(low, *([high_source] if selected else []))
        bpy.ops.object.bake(type=bake_type)
        return image

    normal = bake_image("normal", "NORMAL", high_source=envelope)
    envelope.hide_render = True
    envelope.hide_set(True)
    hi_link(emit.outputs[0], output.inputs["Surface"])
    hi_link(albedo, emit.inputs[0])
    base = bake_image("base-color", "EMIT", srgb=True)
    hi_link(packed, emit.inputs[0])
    orm = bake_image("orm", "EMIT")
    source.hide_render = True
    source.hide_set(True)
    scene.cycles.samples = 12
    occ = bake_image("occlusion sample", "AO", selected=False)
    image_orm = get_pixels(orm)
    image_occ = get_pixels(occ)
    image_normal = get_pixels(normal)
    image_base = get_pixels(base)
    surface_uv = image_occ[:,:,0] > .003
    projected = image_orm[:,:,0] > .5
    missing = surface_uv & ~projected
    # Extend neighboring valid projections across misses; never reuse neutral metal outside an island.
    filled = projected.copy()
    for _ in range(28):
        if np.all(filled[missing]):
            break
        next_filled = filled.copy()
        for dy, dx in ((0,1),(0,-1),(1,0),(-1,0)):
            copy = missing & ~next_filled & np.roll(filled,(dy,dx),axis=(0,1))
            for rgba in (image_orm,image_base,image_normal):
                rgba[copy] = np.roll(rgba,(dy,dx),axis=(0,1))[copy]
            next_filled |= copy
        filled = next_filled
    unresolved = missing & ~filled
    image_base[unresolved,:3] = (.15,.115,.08) if name in ("battlement","pillar") else (.10,.069,.049)
    image_orm[unresolved,1:3] = (.87,0)
    image_orm[:,:,0] = np.where(surface_uv, image_occ[:,:,0], 1)
    reverse = (image_normal[:,:,2] < .5) & filled
    xy = (image_normal[:,:,:2] * 2 - 1) * .72
    xy[reverse | ~filled] = 0
    image_normal[:,:,:2] = .5 + .5 * xy
    image_normal[:,:,2] = .5 + .5 * np.sqrt(np.clip(1 - (xy**2).sum(axis=2),0,1))
    for image, pixels in ((base,image_base),(orm,image_orm),(normal,image_normal)):
        image.pixels.foreach_set(pixels.ravel())
        image.update()
        image.pack()
    nodes.remove(textures["occlusion sample"])
    bpy.data.images.remove(occ)
    shader = nodes["Principled BSDF"]
    link(textures["base-color"].outputs[0], shader.inputs["Base Color"])
    nrm = nodes.new("ShaderNodeNormalMap")
    link(textures["normal"].outputs[0], nrm.inputs["Color"])
    link(nrm.outputs[0], shader.inputs["Normal"])
    channels = nodes.new("ShaderNodeSeparateColor")
    link(textures["orm"].outputs[0], channels.inputs[0])
    link(channels.outputs["Green"], shader.inputs["Roughness"])
    link(channels.outputs["Blue"], shader.inputs["Metallic"])
    group = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
    group.interface.new_socket(name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    node = nodes.new("ShaderNodeGroup")
    node.node_tree = group
    link(channels.outputs["Red"], node.inputs["Occlusion"])
    return {"texture_size": size, "projection_missed_texels": int(missing.sum()),
            "projection_unresolved_texels": int(unresolved.sum()),
            "reversed_normal_texels": int(reverse.sum()),
            "projected_texels": int(projected.sum())}
def export(path, *objects):
    activate(*objects)
    bpy.ops.export_scene.gltf(filepath=str(path), use_selection=True, export_yup=True,
                             export_vertex_color="NONE")


def scene_setup():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 4
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"
    scene.world = bpy.data.worlds.new("Dusk courtyard")
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (.21,.30,.47,1)
    bg.inputs["Strength"].default_value = .77
    sun = json.loads((ART / "sun.json").read_text())
    sx, sy, sz = sun["direction"]
    lamp = bpy.data.lights.new("Courtyard sun", "SUN")
    lamp.energy = sun["strength"]
    lamp.color = sun["linearColor"]
    lamp.angle = radians(.78)
    ob = bpy.data.objects.new(lamp.name, lamp)
    scene.collection.objects.link(ob)
    ob.rotation_euler = (-V((sx,-sz,sy))).to_track_quat("-Z","Y").to_euler()
    camera = bpy.data.objects.new("Courtyard view", bpy.data.cameras.new("Courtyard view"))
    scene.collection.objects.link(camera)
    scene.camera = camera
    return scene


def render(scene, basename, target, position, lens, width=720, height=340):
    camera = scene.camera
    camera.location = position
    camera.rotation_euler = (V(target) - camera.location).to_track_quat("-Z","Y").to_euler()
    camera.data.lens = lens
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.filepath = str(WORK / f"{basename}.png")
    bpy.ops.render.render(write_still=True)


def copy(ob, name):
    result = ob.copy()
    result.data = ob.data.copy()
    result.name = name
    bpy.context.collection.objects.link(result)
    return result


def compare(scene, name, current, low, mats, data):
    width = (data["radius"] + 2.8) * tan(pi/16) / 3
    terrain = name == "battlement"
    if terrain:
        wall = Geometry("Curtain below the coping")
        wall.box((0,0,-4.2),(3 * width + 1.2,2.76,8.55),mats["wall"],tint=(.72,.69,.63))
        wall.finish()
    else:
        g = Geometry("Courtyard paving")
        g.box((0,0,-.04),(25,25,.08),mats["floor"],tint=(.62,.64,.68))
        g.finish()
    for role, original, inactive in (("current",current,low),("trellis",low,current)):
        original.hide_render = False
        inactive.hide_render = True
        instances = []
        if terrain:
            for offset in (-width, width):
                inst = bpy.data.objects.new(original.name + " neighboring bay", original.data)
                scene.collection.objects.link(inst)
                inst.location.x = offset
                instances.append(inst)
            render(scene, f"{name}-{role}", (0,0,.11), (-6.1,-21.,3.645-8.375), 73)
            render(scene, f"{name}-{role}-seam", (0,0,.38), (-2.4,-7.8,5.2), 27, 720, 334)
        else:
            height = float(extent(original)[1][2])
            render(scene, f"{name}-{role}", (0,0,height*.46), (-2.2,-7.9,3.645),
                   {"barrel":78,"crate":82,"pillar":76}[name])
        for inst in instances:
            bpy.data.objects.remove(inst, do_unlink=True)
    low.hide_render = False
    current.hide_render = True


def boolean(target, tool, operation):
    activate(target)
    modifier = target.modifiers.new(operation, "BOOLEAN")
    modifier.operation = operation
    modifier.solver = "EXACT"
    modifier.material_mode = "TRANSFER"
    modifier.object = tool
    bpy.ops.object.modifier_apply(modifier=modifier.name)


def recenter(ob):
    lo, hi = extent(ob)
    center = V((lo+hi)/2)
    ob.data.transform(Matrix.Translation(-center))
    ob.location = center


def fracture_barrel(scene, low, mats, out):
    cavity_mat = material("Inside oak", (.10,.065,.034), .89)
    cut_mat = material("Exposed oak fibers", (.34,.196,.087), .83)
    cut_mat["span"] = .45
    nodes, link = cut_mat.node_tree.nodes, cut_mat.node_tree.links.new
    coord = nodes.new("ShaderNodeTexCoord")
    grain = nodes.new("ShaderNodeVectorMath")
    grain.operation = "MULTIPLY"
    grain.inputs[1].default_value = (95,95,5)
    link(coord.outputs["Object"], grain.inputs[0])
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 4
    link(grain.outputs[0], noise.inputs["Vector"])
    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = .18
    ramp.color_ramp.elements[0].color = (.095,.050,.023,1)
    ramp.color_ramp.elements[1].position = .82
    ramp.color_ramp.elements[1].color = (.40,.28,.142,1)
    link(noise.outputs["Fac"], ramp.inputs[0])
    link(ramp.outputs[0], nodes["Principled BSDF"].inputs["Base Color"])

    hollow = copy(low, "TRELLIS closed shell")
    g = Geometry("G2 nominal stave cavity")
    # G2's tapered profile, offset inward to leave staves and both lid faces.
    profile = [(.271,.080),(.334,.18),(.380,.44),(.379,.67),(.335,.89),(.289,.969)]
    g.lathe((0,0,0),profile,cavity_mat,48)
    inside = g.finish()
    boolean(hollow, inside, "DIFFERENCE")
    destroy(inside)
    if not any(p.material_index > 0 for p in hollow.data.polygons):
        raise RuntimeError("The barrel cavity did not generate internal wall faces.")

    # Use the G2 plane clip and cap triangulation to build eight radial cutting solids.
    limits = [(-.9,-.9,-.08),(.9,-.9,-.08),(.9,.9,-.08),(-.9,.9,-.08),
              (-.9,-.9,1.13),(.9,-.9,1.13),(.9,.9,1.13),(-.9,.9,1.13)]
    points = [V(p) for p in limits]
    faces = [(3,2,1,0),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7),(4,5,6,7)]
    solid = [([points[i] for i in face],cut_mat,(1,1,1),False) for face in faces]
    stats, pieces = [], []
    for i in range(8):
        start = tau*i/8 + .041
        stop = tau*(i+1)/8 + .041
        # Deterministic narrow clearance along the split to avoid coplanar boolean faces.
        a = V((sin(start),-cos(start),.012 * (-1)**i)).normalized()
        b = V((-sin(stop),cos(stop),-.012 * (-1)**(i+1))).normalized()
        cell = cut(cut(solid,a,-.003,cut_mat),b,-.003,cut_mat)
        geom = Geometry(f"Cutter {i+1}")
        # Cuts need flat polygons for the exact boolean. G2 surface adds fracture
        # variation after the geometry check, through the cut material here.
        surface(geom, [(pts,mat,tint,False) for pts,mat,tint,_ in cell])
        tool = write(geom)
        bm = bmesh.new()
        bm.from_mesh(tool.data)
        bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-5)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        bm.to_mesh(tool.data)
        bm.free()
        shard = copy(hollow, f"shard-barrel-{i}")
        boolean(shard,tool,"INTERSECT")
        destroy(tool)
        # The inherited smooth exterior may cross a material boundary. Keep cuts flat.
        for poly in shard.data.polygons:
            if shard.data.materials[poly.material_index] == cut_mat:
                poly.use_smooth = False
        recenter(shard)
        stats.append({"name":shard.name, **mesh_stats(shard)})
        pieces.append(shard)
    destroy(hollow)
    export(out / "barrel-fracture.glb", *pieces)
    low.hide_render = True
    scene.cycles.samples = 36
    for i, shard in enumerate(pieces):
        angle = tau*(i+.5)/8 + .041
        radial = V((cos(angle),sin(angle),0))
        shard.location += radial * .51
        shard.location.z += .035 + .037*(i%3)
        shard.rotation_euler.z = (-1)**i * .15
        axis = V((-radial.y,radial.x,0))
        shard.rotation_euler.x += axis.x*.20
        shard.rotation_euler.y += axis.y*.20
    render(scene, "barrel-exploded", (0,0,.55), (-2,-4.65,3.645), 65, 1300, 850)
    return {"pieces": stats, "closed_pieces": sum(not p["non_manifold_edges"] for p in stats),
            "cut_material": cut_mat.name, "inside_material": cavity_mat.name}


def main():
    name, = sys.argv[sys.argv.index("--")+1:]
    start = perf_counter()
    scene = scene_setup()
    data = json.loads((ART / "world.json").read_text())
    mats = scans()
    current = baseline(name, data, mats)
    official_low, official_high = extent(current)
    budget = tris(current)
    print(name, "baseline", budget, official_low, official_high, flush=True)
    folder = ART / "trellis" / ("terrain" if name == "battlement" else "props")
    out = folder / "budget"
    source = import_mesh(folder / "raw" / f"{name}.glb", f"{name} dense")
    official: dict = {"baseline_triangles":budget,"bounds_m":[official_low.tolist(),official_high.tolist()]}
    if name == "crate":
        source.data.transform(Matrix.Rotation(-pi/2, 4, "Z"))
    fit(source, official_low, official_high)
    if name == "battlement":
        # Normalize the generated deck thickness before cutting at the merlon base.
        points = coords(source)
        z = points[:,2].copy()
        split = .2 * float(official_high[2])
        points[:,2] = np.interp(z, [0,split,official_high[2]], [0,.286,official_high[2]])
        source.data.vertices.foreach_set("co", points.ravel())
        source.data.update()
    envelope = normal_surface(source, name)
    if name == "barrel":
        # Seal the barrel before cutting a controlled cavity with the G2 stave profile.
        blank = normal_surface(source, name, voxel_size=.012)
        low = simplify(blank, source, name, budget, official_low, official_high)
        destroy(blank)
    else:
        low = simplify(envelope, source, name, budget, official_low, official_high)
    print(name, "reduced", tris(low), flush=True)
    t = perf_counter()
    stats = mesh_stats(low)
    stats["normal_source_triangles"] = tris(envelope)
    stats.update(bake(scene, source, envelope, low, name, float(official_high[2]-official_low[2]),
                      float(official_high[0]-official_low[0])))
    stats["bake_seconds"] = round(perf_counter()-t,2)
    export(out / f"{name}.glb", low)
    destroy(source)
    destroy(envelope)
    print(name, "baked / exported", stats, flush=True)
    report = {"baseline":official,"budget":stats, "process_seconds":round(perf_counter()-start,2)}
    if name == "battlement":
        pitch = (data["radius"] + 2.8) * tan(pi/16) / 3
        arr = coords(low)
        a = arr[np.isclose(arr[:,0],-pitch/2)]
        b = arr[np.isclose(arr[:,0],pitch/2)]
        offset = float(np.ptp(arr[:,0]))-pitch
        report["seam"] = {"pitch_m":pitch, "bounds_overlap_m":round(offset,6),
                          "left_end_yz":a[:,1:].tolist(),"right_end_yz":b[:,1:].tolist()}
    (out / f"{name}.blender.json").write_text(json.dumps(report,indent=2)+"\n", encoding="utf-8")
    scene.cycles.samples = 24
    compare(scene, name, current, low, mats, data)
    if name == "barrel":
        report["fracture"] = fracture_barrel(scene, low, mats, out)
        (out / f"{name}.blender.json").write_text(json.dumps(report,indent=2)+"\n", encoding="utf-8")
    print(name, "finished", round(perf_counter()-start,2), flush=True)


if __name__ == "__main__":
    main()









