"""Project dense color and envelope normals into a compact glTF PBR material."""
import numpy as np
import bpy

from t3a_blender import activate, get_pixels, material, socket_math


def smoothstep(value, low, high):
    t = np.clip((value - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def source_surface(source, key, dimensions):
    layer = source.data.color_attributes.active_color or source.data.color_attributes[0]
    mat = material("Dense vertex color", (.2, .2, .2), .82)
    source.data.materials.clear()
    source.data.materials.append(mat)
    nodes, link = mat.node_tree.nodes, mat.node_tree.links.new

    def math(op, a, b=0.):
        return socket_math(nodes, link, op, a, b)

    def mix(factor, old, new):
        node = nodes.new("ShaderNodeMixRGB")
        link(factor, node.inputs[0])
        link(old, node.inputs[1])
        if isinstance(new, tuple):
            node.inputs[2].default_value = (*new, 1)
        else:
            link(new, node.inputs[2])
        return node.outputs[0]

    vertex = nodes.new("ShaderNodeVertexColor")
    vertex.layer_name = layer.name
    base = vertex.outputs["Color"]
    rgb = nodes.new("ShaderNodeSeparateColor")
    link(base, rgb.inputs[0])
    r, g, b = rgb.outputs[:3]
    warm = math("DIVIDE", r, math("MAXIMUM", g, .012))
    rough = math("SUBTRACT", .91, math("MULTIPLY", r, .25))
    metal = 0.
    if key == "barrel":
        xyz = nodes.new("ShaderNodeSeparateXYZ")
        link(nodes.new("ShaderNodeTexCoord").outputs["Object"], xyz.inputs[0])
        z = math("DIVIDE", xyz.outputs["Z"], float(dimensions[2]))
        bands = 0.
        for center, half in ((.062,.025), (.292,.028), (.731,.029), (.919,.021)):
            distance = math("ABSOLUTE", math("SUBTRACT", z, center))
            edge = math("MULTIPLY", math("SUBTRACT", half + .004, distance), 225.)
            bands = math("MAXIMUM", bands, math("MINIMUM", 1., math("MAXIMUM", 0., edge)))
        contrast = math("MINIMUM", 1., math("MAXIMUM", .20, math("MULTIPLY",
                        math("SUBTRACT", 2.35, warm), 2.2)))
        bands = math("MULTIPLY", bands, contrast)
        # Local color is retained under the dark finish, including wear and rust.
        dark = nodes.new("ShaderNodeVectorMath")
        dark.operation = "SCALE"
        link(base, dark.inputs[0])
        dark.inputs["Scale"].default_value = .37
        base = mix(bands, base, dark.outputs["Vector"])
        metal = math("MULTIPLY", bands, .88)
        rough = math("SUBTRACT", rough, math("MULTIPLY", bands, .48))
    elif key == "crate":
        # The blue/green ratio separates the cool opaque nails from oak grooves.
        neutral = math("DIVIDE", b, math("MAXIMUM", g, .006))
        dark = math("LESS_THAN", r, .17)
        xyz = nodes.new("ShaderNodeSeparateXYZ")
        link(nodes.new("ShaderNodeTexCoord").outputs["Object"], xyz.inputs[0])
        x, y, z = xyz.outputs[:3]
        corner = math("MULTIPLY", math("GREATER_THAN", math("ABSOLUTE",x), float(dimensions[0])*.36),
                      math("GREATER_THAN", math("ABSOLUTE",y), float(dimensions[1])*.40))
        relative_z = math("DIVIDE", z, float(dimensions[2]))
        fittings = math("MAXIMUM",
                        math("LESS_THAN",math("ABSOLUTE",math("SUBTRACT",relative_z,.16)),.093),
                        math("GREATER_THAN",relative_z,.74))
        nails = math("MULTIPLY", dark, math("MINIMUM", 1., math("MAXIMUM", 0.,
                     math("MULTIPLY", math("SUBTRACT", neutral, .67), 13.))))
        nails = math("MULTIPLY", nails, math("MULTIPLY",corner,fittings))
        nails = math("MULTIPLY", nails, math("LESS_THAN", warm, 1.52))
        base = mix(nails, base, (.265,.245,.213))
        metal = math("MULTIPLY", nails, .84)
        rough = math("SUBTRACT", rough, math("MULTIPLY", nails, .52))
    elif key == "jar":
        rough = math("SUBTRACT", .81, math("MULTIPLY", r, .36))

    orm = nodes.new("ShaderNodeCombineColor")
    orm.inputs[0].default_value = 1.
    for i, value in ((1, rough), (2, metal)):
        if isinstance(value, float):
            orm.inputs[i].default_value = value
        else:
            link(value, orm.inputs[i])
    emit = nodes.new("ShaderNodeEmission")
    link(emit.outputs[0], nodes["Material Output"].inputs["Surface"])
    return mat, emit.inputs["Color"], base, orm.outputs[0]


def bake(scene, source, high_normals, target, key, dimensions, size, projection):
    source_mat, emit, base_socket, orm_socket = source_surface(source, key, dimensions)
    mat = material(f"t3b-{key}-pbr", (.2,.2,.2), .82)
    target.data.materials.clear()
    target.data.materials.append(mat)
    for poly in target.data.polygons:
        poly.material_index = 0
    nodes, link = mat.node_tree.nodes, mat.node_tree.links.new
    settings = scene.render.bake
    settings.margin = max(4, size // 76)
    settings.margin_type = "EXTEND"
    settings.max_ray_distance = projection * 2.6
    settings.cage_extrusion = projection
    scene.cycles.samples = 4
    textures = {}

    def capture(label, bake_type, sender=None, color_space="Non-Color"):
        img = bpy.data.images.new(f"t3b-{key}-{label}", size, size, alpha=False)
        img.colorspace_settings.name = color_space
        tex = nodes.new("ShaderNodeTexImage")
        tex.name = label
        tex.image = img
        textures[label] = tex
        nodes.active = tex
        settings.use_selected_to_active = sender is not None
        activate(target, *([sender] if sender is not None else []))
        bpy.ops.object.bake(type=bake_type)
        return img

    normal = capture("normal", "NORMAL", high_normals)
    high_normals.hide_render = True
    high_normals.hide_set(True)
    source_mat.node_tree.links.new(base_socket, emit)
    base = capture("base-color", "EMIT", source, "sRGB")
    source_mat.node_tree.links.new(orm_socket, emit)
    orm = capture("orm", "EMIT", source)
    source.hide_render = True
    source.hide_set(True)
    scene.cycles.samples = 8
    ao = capture("ao sample", "AO")
    color, norms, packed, occ = map(get_pixels, (base, normal, orm, ao))
    valid = packed[:,:,0] > .5
    islands = occ[:,:,0] > .002
    missing = islands & ~valid
    filled = valid.copy()
    # Expand valid nearest pixels across seams and occasional projection misses.
    for _ in range(40):
        if np.all(filled[missing]):
            break
        previous = filled.copy()
        for axis, delta in ((0, 1), (0, -1), (1, 1), (1, -1)):
            take = missing & ~filled & np.roll(previous, delta, axis=axis)
            for pixels in (color, norms, packed):
                pixels[take] = np.roll(pixels, delta, axis=axis)[take]
            filled |= take
    unresolved = missing & ~filled
    if np.any(unresolved):
        samples = color[valid,:3]
        color[unresolved,:3] = np.median(samples, axis=0) if len(samples) else (.18,.14,.10)
        packed[unresolved,1:3] = (.87,0)
    packed[:,:,0] = np.where(islands, occ[:,:,0], 1.)
    reverse = (norms[:,:,2] < .5) & filled
    xy = (norms[:,:,:2] * 2 - 1) * (.48 if key in ("pillar-course", "awning") else .72)
    xy[reverse | ~filled] = 0
    norms[:,:,:2] = .5 + .5 * xy
    norms[:,:,2] = .5 + .5 * np.sqrt(np.clip(1 - (xy**2).sum(axis=2), 0, 1))
    for img, pixels in ((base,color), (normal,norms), (orm,packed)):
        img.pixels.foreach_set(pixels.ravel())
        img.update()
        img.pack()
    nodes.remove(textures["ao sample"])
    bpy.data.images.remove(ao)

    bsdf = nodes["Principled BSDF"]
    link(textures["base-color"].outputs[0], bsdf.inputs["Base Color"])
    nrm = nodes.new("ShaderNodeNormalMap")
    link(textures["normal"].outputs[0], nrm.inputs["Color"])
    link(nrm.outputs[0], bsdf.inputs["Normal"])
    channels = nodes.new("ShaderNodeSeparateColor")
    link(textures["orm"].outputs[0], channels.inputs[0])
    link(channels.outputs["Green"], bsdf.inputs["Roughness"])
    link(channels.outputs["Blue"], bsdf.inputs["Metallic"])
    output = bpy.data.node_groups.get("glTF Material Output")
    if output is None:
        output = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
        output.interface.new_socket(name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    group = nodes.new("ShaderNodeGroup")
    group.node_tree = output
    link(channels.outputs["Red"], group.inputs["Occlusion"])
    return {"texture_edge": size, "mask_texels": int((packed[:,:,2] > .48).sum()),
            "projected_texels": int(valid.sum()), "unresolved_texels": int(unresolved.sum())}
