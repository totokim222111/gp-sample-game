"""Assemble the medium lancer on the existing combat rig, then export it."""
import json
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Euler, Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
from hero_atlas import INDEX, SWATCHES, image, relief
from hero_mesh import Surface, build as classic_geometry
from hero_motion import animate
from trellis_hero_bake import ART, PARTS, RAW, TILE, WORK, cached_part, raw_file

V = Vector
F = V((0, -1, 0))
LEGACY = ('skin', 'scale', 'leather', 'steel', 'scarf', 'linen', 'silver', 'bronze', 'wood', 'blade', 'glove', 'sole')
PANEL_DIRECTIONS = {'front': (0, -1), 'back': (0, 1), 'l': (1, 0), 'r': (-1, 0)}


def uv_swatch(uv, kind):
    index = LEGACY.index(kind)
    tile = 13 + index // 4
    corner = np.array((tile % 4, tile // 4)) * .25
    sub = np.array((index % 2, index // 2 % 2)) * .125
    return corner + sub + .125 * np.asarray(uv)


def atlas(parts):
    maps = np.ones((3, 2048, 2048, 4), np.float32)
    for index, (_, _, _, data, _) in enumerate(parts.values()):
        x, y = (index % 4) * TILE, (index // 4) * TILE
        maps[:, y:y+TILE, x:x+TILE, :3] = data / 255
    v, u = (np.mgrid[:256, :256] + .5) / 256
    for kind in LEGACY:
        _, rgb, roughness, metal = SWATCHES[INDEX[kind]]
        if kind == 'silver':
            rgb = (143, 141, 137)
        elif kind == 'scarf':
            rgb = (105, 34, 41)
        h, pattern = relief(kind, u, v)
        dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 22
        dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 22
        normal = np.stack((-dx, -dy, np.ones_like(dx)), axis=-1)
        normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
        x, y = np.rint(uv_swatch((0, 0), kind) * 2048).astype(int)
        maps[:, y:y+256, x:x+256, :3] = (
            np.clip(pattern[:, :, None] * np.array(rgb) / 255, 0, 1), .5 + .5 * normal,
            np.stack((np.clip(.94 + .32 * (pattern - 1), .68, 1),
                      np.clip(roughness + .13 * (1 - pattern), 0, 1), metal + u * 0), axis=-1))

    textures = []
    for label, values in zip(('base-color', 'normal', 'orm'), maps):
        texture = image(f'T1B-{label}', values, label == 'base-color')
        texture.pack()
        textures.append(texture)
    material = bpy.data.materials.new('Medium field harness')
    material.use_nodes = True
    nodes = material.node_tree.nodes
    link = material.node_tree.links.new
    shader = nodes['Principled BSDF']
    color, normal, orm = [nodes.new('ShaderNodeTexImage') for _ in textures]
    for node, texture in zip((color, normal, orm), textures):
        node.image = texture
    link(color.outputs['Color'], shader.inputs['Base Color'])
    tangent = nodes.new('ShaderNodeNormalMap')
    link(normal.outputs['Color'], tangent.inputs['Color'])
    link(tangent.outputs['Normal'], shader.inputs['Normal'])
    channels = nodes.new('ShaderNodeSeparateColor')
    link(orm.outputs['Color'], channels.inputs[0])
    link(channels.outputs[1], shader.inputs['Roughness'])
    link(channels.outputs[2], shader.inputs['Metallic'])
    group = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
    group.interface.new_socket(name='Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
    output = nodes.new('ShaderNodeGroup')
    output.node_tree = group
    link(channels.outputs[0], output.inputs[0])
    blade = material.copy()
    blade.name = 'Honed edges'
    return material, blade


def bind(name, points, faces, uv, rig, material, weights):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], faces)
    mesh.update()
    mesh.polygons.foreach_set('use_smooth', [True] * len(faces))
    mesh.uv_layers.new(name='UVMap').data.foreach_set('uv', np.asarray(uv, np.float32).ravel())
    mesh.materials.append(material)
    ob = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(ob)
    ob.parent = rig
    modifier = ob.modifiers.new('Lancer weights', 'ARMATURE')
    modifier.object = rig
    if isinstance(weights, str):
        ob.vertex_groups.new(name=weights).add(list(range(len(points))), 1, 'REPLACE')
        ob['joint'] = weights
    else:
        groups = {}
        for i, values in enumerate(weights):
            for bone, weight in values.items():
                if bone not in groups:
                    groups[bone] = ob.vertex_groups.new(name=bone)
                groups[bone].add([i], weight, 'REPLACE')
    return ob


def decimate(ob, count):
    ob.data.calc_loop_triangles()
    ratio = count / len(ob.data.loop_triangles)
    if ratio < 1:
        bpy.context.view_layer.objects.active = ob
        modifier = ob.modifiers.new('Braid triangle budget', 'DECIMATE')
        modifier.ratio = ratio
        bpy.ops.object.modifier_apply(modifier=modifier.name)


def keep_legacy(ob, name, rig, material):
    points, faces, uv, weights = [], [], [], []
    used = {}
    mesh = ob.data
    for poly in mesh.polygons:
        if poly.material_index:
            continue
        coords = np.array([mesh.uv_layers.active.data[i].uv[:] for i in poly.loop_indices])
        x, y = np.floor(coords.mean(axis=0) * 4).astype(int)
        kind = SWATCHES[x + 4 * y][0]
        if name == 'scarf' and kind != 'scarf':
            continue
        group_names = {ob.vertex_groups[g.group].name for i in poly.vertices for g in mesh.vertices[i].groups}
        if name == 'braid' and not any(g.startswith('braid') for g in group_names):
            continue
        if name == 'scarf' and 'spear' in group_names:
            continue
        indices = []
        for i in poly.vertices:
            if i not in used:
                used[i] = len(points)
                points.append(mesh.vertices[i].co[:])
                weights.append({ob.vertex_groups[g.group].name: g.weight for g in mesh.vertices[i].groups})
            indices.append(used[i])
        faces.append(indices)
        uv.extend(uv_swatch(coords * 4 - (x, y), kind))
    retained = bind(name, points, faces, uv, rig, material, weights)
    if name == 'braid':
        decimate(retained, 1200)
    return retained


def add_secondary(rig, bones):
    hip = bones['pelvis'][0]
    bpy.context.view_layer.objects.active = rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    head = rig.data.edit_bones['head']
    neck = rig.data.edit_bones['neck']
    shell = rig.data.edit_bones.new('head_shell')
    shell.head = neck.head
    shell.tail = neck.head + head.tail - head.head
    shell.roll = head.roll
    shell.parent = head
    for name, (x, y) in PANEL_DIRECTIONS.items():
        origin = V((x * .152, -.026 + y * .110, hip.z + .128))
        bone = rig.data.edit_bones.new('tasset_' + name)
        bone.head, bone.tail = origin, origin + V((0, 0, -.10))
        bone.parent = rig.data.edit_bones['pelvis']
    for side in ('l', 'r'):
        original = rig.data.edit_bones['upperarm_' + side]
        bone = rig.data.edit_bones.new('pauldron_' + side)
        bone.head, bone.tail, bone.roll = original.head, original.tail, original.roll
        bone.parent = original.parent
    bpy.ops.object.mode_set(mode='OBJECT')


def bake_secondary(rig, durations, parts):
    scene = bpy.context.scene
    pose = rig.pose.bones

    def delta(name):
        bone = pose[name]
        return (bone.matrix @ bone.bone.matrix_local.inverted()).to_quaternion()

    pelvis_rest = rig.data.bones['pelvis'].head_local
    head_shell = pose['head_shell']
    head_rest = pose['head'].bone.matrix_local.inverted()
    head_point = head_shell.bone.head_local
    head_basis = head_shell.bone.matrix_local.to_quaternion()
    panels, panel_meshes, legs = {}, {}, {}
    for side, radial in PANEL_DIRECTIONS.items():
        key = 'tasset_' + side
        hinge = rig.data.bones[key].head_local
        mesh = parts[key].data
        points = np.array([(v.co - hinge)[:] for v in mesh.vertices])
        points_below_seam = points[points[:, 2] < -.056]
        axis = V((radial[1], -radial[0], 0))
        panels[key] = np.array(hinge), points_below_seam, axis
        panel_meshes[key] = points, [p.vertices[:] for p in mesh.polygons]
    for side in ('l', 'r'):
        key = 'thigh_' + side
        mesh = parts[key].data
        legs[key] = [v.co.copy() for v in mesh.vertices], [p.vertices[:] for p in mesh.polygons]

    def fit_panel(key, rotation, spheres):
        hinge, points, axis = panels[key]
        if not len(points):
            return rotation, V((0, 0, 0))
        best, clearance = rotation, -math.inf
        for turn in (0, .13, .26, .42, .59, .78, .98):
            proposal = Quaternion(axis, turn) @ rotation
            world = points @ np.array(proposal.to_matrix()).T + hinge
            distances = np.linalg.norm(world[:, None, :] - spheres[None, :, :3], axis=2) - spheres[:, 3]
            margin = distances.min()
            if margin > clearance:
                best, clearance = proposal, margin
            if margin >= .005:
                break
        if clearance >= .005:
            return best, V((0, 0, 0))
        # A little hinge travel keeps the lower lames clear at extreme roll tucks.
        outward = V((-axis.y, axis.x, .17)).normalized()
        world = points @ np.array(best.to_matrix()).T + hinge
        shift = V((0, 0, 0))
        for travel in (.012, .024, .038, .049):
            offset = outward * travel
            distance = np.linalg.norm(world[:, None, :] + np.array(offset) - spheres[None, :, :3], axis=2)
            margin = (distance - spheres[:, 3]).min()
            if margin > clearance:
                shift, clearance = offset, margin
            if margin >= .005:
                break
        return best, shift

    # Test the actual cloth and plate triangles at high flexion. Prefer small
    # corrections so the hinge remains seated on the covered belt line.
    trials = sorted(((turn, travel) for turn in (0, .16, -.16, .33, -.30, .53, -.48, .76)
                     for travel in (0, .014, .028, .046, .062)),
                    key=lambda pair: abs(pair[0]) * .046 + pair[1])
    sweeps = sorted(((yaw, travel) for yaw in (-.17, .17, -.32, .32, -.49, .49)
                      for travel in (0, .016, .034)), key=lambda pair: abs(pair[0]) * .058 + pair[1])

    def clear_panel(key, rotation, offset, leg_tree):
        hinge, _, axis = panels[key]
        points, faces = panel_meshes[key]
        outward = V((-axis.y, axis.x, .24)).normalized()
        best, least = (rotation, offset), math.inf
        for turn, travel in trials:
            angle = Quaternion(axis, turn) @ rotation
            shift = offset + outward * travel
            world = points @ np.array(angle.to_matrix()).T + hinge + np.array(shift)
            tree = BVHTree.FromPolygons(world.tolist(), faces, all_triangles=True)
            hits = len(tree.overlap(leg_tree))
            if hits < least:
                best, least = (angle, shift), hits
            if not hits:
                break
        if least and key in ('tasset_l', 'tasset_r'):
            angle, shift = best
            for yaw, travel in sweeps:
                turned = Quaternion(V((0, 0, 1)), yaw) @ angle
                translated = shift + outward * travel
                world = points @ np.array(turned.to_matrix()).T + hinge + np.array(translated)
                tree = BVHTree.FromPolygons(world.tolist(), faces, all_triangles=True)
                hits = len(tree.overlap(leg_tree))
                if hits < least:
                    best, least = (turned, translated), hits
                if not hits:
                    break
        return best

    for name, ticks in durations.items():
        rig.animation_data.action = bpy.data.actions[name]
        previous = {}
        for tick in range(ticks + 1):
            scene.frame_set(tick)
            # The head keeps its authored rotation. Its integral ball follows the
            # neck pivot exactly while the existing braid remains on its old chain.
            head_motion = pose['head'].matrix @ head_rest
            correction = pose['neck'].head - head_motion @ head_point
            head_shell.location = (head_motion.to_quaternion() @ head_basis).inverted() @ correction
            head_shell.keyframe_insert('location', frame=tick, group=head_shell.name)
            pelvis = delta('pelvis').inverted()
            hips = {}
            spheres = []
            for side in ('l', 'r'):
                thigh = pose['thigh_' + side]
                direction = pelvis @ (thigh.tail - thigh.head).normalized()
                hips[side] = direction
                hip = pelvis_rest + pelvis @ (thigh.head - pose['pelvis'].head)
                for along, radius in ((.05,.071),(.11,.071),(.17,.068),(.23,.063),(.29,.056)):
                    spheres.append((*tuple(hip + direction * along), radius))
            pitch = [math.atan2(-p.y, -p.z) for p in hips.values()]
            leg_tree = None
            if min(p.z for p in hips.values()) > -.93 or max(p.z for p in hips.values()) > -.85:
                pelvis_matrix = pose['pelvis'].matrix @ pose['pelvis'].bone.matrix_local.inverted()
                to_pelvis = pelvis_matrix.inverted()
                points, faces = [], []
                for key, (vertices, triangles) in legs.items():
                    transform = to_pelvis @ pose[key].matrix @ pose[key].bone.matrix_local.inverted()
                    faces.extend(tuple(len(points)+i for i in triangle) for triangle in triangles)
                    points.extend(transform @ v for v in vertices)
                leg_tree = BVHTree.FromPolygons(points, faces, all_triangles=True)
            front = min(1.50, max(0, max(pitch) - .16) * 1.18)
            back = min(.95, max(0, -min(pitch) - .12) * .95)
            rotations = {'tasset_front': Euler((-front, 0, 0)).to_quaternion(),
                         'tasset_back': Euler((back, 0, 0)).to_quaternion()}
            for side, sign in (('l', 1), ('r', -1)):
                direction = hips[side]
                spread = min(1.15, max(0, math.atan2(sign * direction.x, -direction.z) - .11) * 1.02)
                sweep = max(-.64, min(.78, math.atan2(-direction.y, -direction.z) * .60))
                rotations['tasset_' + side] = Euler((-sweep, -sign * spread, 0)).to_quaternion()
                arm = delta('clavicle_' + side).inverted() @ delta('upperarm_' + side)
                rotations['pauldron_' + side] = Quaternion().slerp(arm, .68)
            spheres = np.array(spheres)
            for key, rotation in rotations.items():
                pb = pose[key]
                basis = pb.bone.matrix_local.to_quaternion()
                if key in panels:
                    rotation, offset = fit_panel(key, rotation, spheres)
                    if leg_tree is not None:
                        rotation, offset = clear_panel(key, rotation, offset, leg_tree)
                    pb.location = basis.inverted() @ offset
                    pb.keyframe_insert('location', frame=tick, group=key)
                q = basis.inverted() @ rotation @ basis
                if key in previous:
                    q.make_compatible(previous[key])
                pb.rotation_mode = 'QUATERNION'
                pb.rotation_quaternion = q
                pb.keyframe_insert('rotation_quaternion', frame=tick, group=key)
                previous[key] = q


def bounds(points):
    return np.quantile(points, (.002, .998), axis=0)


def cross_center(points, level):
    local = points[np.argsort(abs(points[:, 2] - level))[:max(8, len(points) // 14)], :2]
    return np.quantile(local, (.07, .93), axis=0).mean(axis=0)


def place_box(points, center, size):
    low, high = bounds(points)
    return (points - (low + high) / 2) * (np.asarray(size) / (high - low)) + np.asarray(center)


def place_limb(points, start, end, width, depth, proximal, distal):
    low, high = bounds(points)
    top, bottom = low[2] + (high[2] - low[2]) * np.array((proximal, distal))
    close, far = cross_center(points, top), cross_center(points, bottom)
    progress = (top - points[:, 2]) / (top - bottom)
    centers = close + progress[:, None] * (far - close)
    span = end - start
    axis = span.normalized()
    forward = (F - axis * F.dot(axis)).normalized()
    right = forward.cross(axis).normalized()
    lateral = (points[:, :2] - centers) * (np.array((width, depth)) / (high - low)[:2])
    return (np.asarray(start) + np.outer(progress, span) + np.outer(lateral[:, 0], right)
            - np.outer(lateral[:, 1], forward))


def reflect(points, faces, uv):
    return points * (-1, 1, 1), faces[:, ::-1], uv[:, ::-1]


def make_parts(parts, rig, bones, grip, materials):
    material, blade = materials
    objects = {}

    def make(name, source, points, owner, keep=None, mirrored=False, mat=material):
        _, faces, uv, _, _ = parts[source]
        if mirrored:
            points, faces, uv = reflect(points, faces, uv)
        if keep is not None:
            faces, uv = faces[keep], uv[keep]
        index = list(parts).index(source)
        uv = (uv + (index % 4, index // 4)) / 4
        ids, inverse = np.unique(faces, return_inverse=True)
        ob = bind(name, points[ids].tolist(), inverse.reshape(-1, 3).tolist(), uv, rig, mat, owner)
        objects[name] = ob
        return ob

    neck = bones['neck'][0]
    head = place_box(parts['head'][0], (0, -.038, 1.571), (.152, .202, .300))
    low, high = bounds(head)
    ball_z = low[2] + (high[2] - low[2]) * .106
    ball_xy = cross_center(head, ball_z)
    head += np.asarray(neck) - np.r_[ball_xy, ball_z]
    make('head', 'head', head, 'head_shell')
    for name, center, size, owner in (
        ('chest', (0, -.036, 1.320), (.371, .249, .312), 'chest'),
        ('abdomen', (0, -.045, 1.120), (.312, .237, .308), 'spine1'),
    ):
        make(name, name, place_box(parts[name][0], center, size), owner)

    pelvis = place_box(parts['pelvis'][0], (0, -.027, .896), (.434, .319, .312))
    waist_faces = parts['pelvis'][1]
    centers = pelvis[waist_faces].mean(axis=1)
    moving = centers[:, 2] < 1.009
    sector = np.argmax(np.array([(centers[:, 0] / .195 * x + (centers[:, 1] + .027) / .145 * y)
                                for x, y in PANEL_DIRECTIONS.values()]), axis=0)
    make('pelvis', 'pelvis', pelvis, 'pelvis', ~moving)
    for i, side in enumerate(PANEL_DIRECTIONS):
        make('tasset_' + side, 'pelvis', pelvis, 'tasset_' + side, moving & (sector == i))

    for side, sign, size, offset in (('l', 1, (.215, .189, .214), (.055, -.004, -.016)),
                                     ('r', -1, (.142, .150, .141), (-.032, -.003, .000))):
        part = 'shoulder_' + side
        center = bones['upperarm_' + side][0] + V(offset)
        make(part, part, place_box(parts[part][0], center, size), 'pauldron_' + side)

    limbs = {'upperarm': (.127, .135, .85, .085), 'forearm': (.116, .136, .86, .095),
             'thigh': (.142, .161, .85, .11), 'shin': (.130, .148, .89, .08)}
    for name, fit in limbs.items():
        start, end, _ = bones[name + '_r']
        points = place_limb(parts[name][0], start, end, *fit)
        make(name + '_r', name, points, name + '_r')
        make(name + '_l', name, points, name + '_l', mirrored=True)
    for name, size, offset, ball_level in (
        ('hand', (.091, .096, .135), (0, 0, 0), .87),
        ('foot', (.128, .241, .108), (0, 0, 0), .66),
    ):
        start, end, _ = bones[name + '_r']
        source = parts[name][0]
        if name == 'hand':
            end = V(grip)
            points = place_limb(source, start, end, size[0], size[1], ball_level, .23)
        else:
            # TRELLIS produced the boots in profile, with the toe toward -X.
            rotated = source[:, [1, 0, 2]] * (-1, 1, 1)
            points = place_box(rotated, V((0, 0, 0)), size)
            low, high = bounds(points)
            height = low[2] + (high[2] - low[2]) * ball_level
            points += np.asarray(start + V(offset)) - np.r_[cross_center(points, height), height]
        make(name + '_r', name, points, name + '_r')
        make(name + '_l', name, points, name + '_l', mirrored=True)

    source = parts['spearhead'][0]
    low, high = bounds(source)
    fraction = (source[:, 2] - low[2]) / (source[:, 2].max() - low[2])
    # The leaf starts about one third of the way along the reconstruction.
    along = .85 + (fraction - .34) * .45 / .66
    x, z = (source[:, :2] - cross_center(source, low[2] + (high[2] - low[2]) * .32)).T
    x *= .104 / (high[0] - low[0]); z *= .073 / (high[1] - low[1])
    for side, sign in (('front', 1), ('back', -1)):
        points = np.asarray(grip) + np.column_stack((x, -sign * along, z))
        if sign == -1:
            # Double reflection preserves face winding and the blade's tangent-space bake.
            points[:, 0] = 2 * grip.x - points[:, 0]
        make('spearhead_' + side, 'spearhead', points, 'spear', mat=blade)
    return objects


def procedural(rig, bones, grip, material):
    class AtlasSurface(Surface):
        def face(self, indices, uv, kind, slot=0):
            self.f.append(indices)
            self.slots.append(0)
            self.uv.extend(uv_swatch(uv, kind))

    objects = {}
    for name, radius, kind in (
        ('neck', (.049, .050, .060), 'skin'), ('spine1', (.139, .105, .083), 'leather'),
        ('spine2', (.127, .102, .129), 'leather'), ('pelvis', (.144, .102, .110), 'linen'),
        ('upperarm', (.054, .055, .055), 'leather'), ('forearm', (.045, .045, .045), 'leather'),
        ('hand', (.030, .031, .032), 'skin'), ('thigh', (.070, .067, .072), 'linen'),
        ('shin', (.056, .056, .056), 'linen'), ('foot', (.042, .044, .044), 'leather'),
    ):
        names = [name] if name in bones else [name + '_l', name + '_r']
        for owner in names:
            surface = AtlasSurface()
            point = bones[owner][0]
            surface.oval(point, radius, owner, kind, n=6, m=4)
            objects['socket_' + owner] = bind('socket_' + owner, surface.v, surface.f, surface.uv, rig, material, owner)

    for name, center, radius, kind in (
        ('cuirass_lining', (0,-.023,1.318), (.174,.108,.127), 'leather'),
        ('collar_lining', (0,-.004,1.427), (.079,.066,.028), 'scarf'),
    ):
        lining = AtlasSurface()
        lining.oval(center, radius, 'chest', kind, n=10, m=5)
        objects[name] = bind(name, lining.v, lining.f, lining.uv, rig, material, 'chest')

    shaft = AtlasSurface()

    def band(offsets, radii, kind, count=12):
        shaft.tube([grip + F * t for t in offsets], radii, 'spear', kind, n=count)

    band((-.89, -.33, .33, .89), (.015, .017, .017, .015), 'wood')
    band((-.30, -.288, .288, .30), (.018, .020, .020, .018), 'glove')
    for t in (-.83, -.66, -.30, .30, .66, .83):
        band((t - .009, t + .009), (.022, .022), 'steel')
    objects['shaft'] = bind('shaft', shaft.v, shaft.f, shaft.uv, rig, material, 'spear')
    return objects


def aura_landmarks(rig, parts):
    targets = {'head': [(0, 1, .5)], 'chest': [(-.9, .4, .1), (.9, .4, .1)],
               'shoulder_l': [(1, .4, .3)], 'shoulder_r': [(-1, .4, .3)],
               'forearm_l': [(1, .5, 0)], 'forearm_r': [(-1, .5, 0)],
               'tasset_l': [(1, .4, -.7)], 'tasset_r': [(-1, .4, -.7)]}
    anchors = []
    bpy.context.view_layer.update()
    for name, directions in targets.items():
        ob = parts[name]
        owner = ob['joint']
        rest = rig.data.bones[owner].matrix_local.inverted()
        points = np.array([tuple(ob.matrix_world @ vertex.co) for vertex in ob.data.vertices])
        center = points.mean(axis=0)
        size = np.maximum(.01, np.ptp(points, axis=0))
        for direction in directions:
            target = center + size * np.array(direction) * .43
            surface = V(points[np.argmin(((points - target) ** 2).sum(axis=1))])
            local = rest @ surface
            anchors.append({'bone': owner, 'point': list(local)})
    rig['auraSurface'] = json.dumps(anchors)


def merge_for_export(rig):
    bpy.ops.object.select_all(action='DESELECT')
    pieces = [ob for ob in rig.children if ob.type == 'MESH' and ob.name != 'Flask']
    for ob in pieces:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = pieces[0]
    bpy.ops.object.join()
    body = bpy.context.object
    body.name = 'Border Lancer'
    return body


def main():
    import hero_checks
    from trellis_hero_checks import inspect, render_studio
    from trellis_hero_touch import apply

    bpy.ops.wm.read_factory_settings(use_empty=True)
    missing = [str(raw_file(n)) for n in PARTS if not raw_file(n).exists()]
    if missing:
        raise FileNotFoundError('Missing dense reconstructions:\n' + '\n'.join(missing))
    parts = {name: cached_part(name) for name in PARTS}
    data = json.loads((WORK / 'timing.json').read_text('utf8'))
    scene = bpy.context.scene
    scene.render.fps = 60
    scene.frame_start = 0
    material, blade = atlas(parts)
    legacy_hair = bpy.data.materials.new('Legacy strand cards')
    legacy_blade = bpy.data.materials.new('Legacy blade')
    rig, bones, grip = classic_geometry([material, legacy_hair, legacy_blade])
    classic = bpy.data.objects['Border Lancer']
    keep_legacy(classic, 'braid', rig, material)
    keep_legacy(classic, 'scarf', rig, material)
    bpy.data.objects.remove(classic, do_unlink=True)
    flask = bpy.data.objects['Flask']
    uv = flask.data.uv_layers.active.data
    for loop in uv:
        index = np.floor(np.array(loop.uv) * 4).astype(int)
        kind = SWATCHES[index[0] + 4 * index[1]][0]
        loop.uv = uv_swatch(np.array(loop.uv) * 4 - index, kind)
    flask.data.materials.clear()
    flask.data.materials.append(material)
    durations = animate(rig, bones, grip, data)
    add_secondary(rig, bones)
    objects = make_parts(parts, rig, bones, grip, (material, blade))
    objects.update(procedural(rig, bones, grip, material))
    bake_secondary(rig, durations, objects)
    rig.animation_data.action = None
    for bone in rig.pose.bones:
        bone.matrix_basis = Matrix.Identity(4)
    scene.frame_set(0)
    rig['moveTiming'] = json.dumps(data['moves'])
    scene['motionTicks'] = json.dumps(durations)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(WORK / 'hero-assembly.blend'))
    apply(rig, {ob.name: ob for ob in rig.children if ob.type == 'MESH'}, material, blade)
    aura_landmarks(rig, objects)
    hero_checks.DEST = WORK
    hero_checks.measure(rig, durations, data)
    metrics = inspect(rig, objects, durations)
    report_file = RAW / 'measurements.json'
    report = json.loads(report_file.read_text('utf8')) if report_file.exists() else {}
    report['t1b'] = {'parts': {name: {**part[-1],
                                    'retries': len(list(RAW.glob(f't1b-{name}-r*-dense.glb.comfy.json')))}
                               for name, part in parts.items()}, 'joints': metrics}
    report_file.write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if '--studio' in args:
        render_studio(rig, metrics)
    rig.animation_data.action = bpy.data.actions['idle']
    scene.frame_set(0)
    merge_for_export(rig)
    bpy.ops.export_scene.gltf(filepath=str(WORK / 'hero.glb'), export_animation_mode='ACTIONS',
                             export_frame_range=False, export_anim_slide_to_zero=True, export_force_sampling=True,
                             export_extras=True, export_materials='EXPORT', export_yup=True,
                             export_cameras=False, export_lights=False)


if __name__ == '__main__':
    if '--part' in sys.argv:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        for name in sys.argv[sys.argv.index('--part') + 1:]:
            cached_part(name)
    else:
        main()
