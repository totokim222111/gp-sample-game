"""Build the Gate Breaker's rigid armor, bake the tassets and export its skin."""
import json
import math
from pathlib import Path
import sys

import bpy
import numpy as np
from mathutils import Quaternion, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
from army_atlas import relief
from boss_mesh import human
from boss_motion import animate
from hero_atlas import image
from hero_mesh import Surface
from trellis_breaker_bake import LIMITS, TILE, WORK, bake_part
from trellis_hero import bind, bounds, cross_center, place_box, place_limb, reflect
import trellis_breaker_touch

V = Vector
FORWARD = V((0, -1, 0))
SWATCHES = {
    'wood': ((104, 75, 53), .78, 0),
    'hide': ((63, 46, 38), .84, 0),
    'edge': ((112, 113, 105), .48, .66),
    'vellum': ((140, 128, 109), .81, 0),
}
PANELS = ('front', 'l', 'back', 'r')
RADIAL = (V((0, -1, 0)), V((1, 0, 0)), V((0, 1, 0)), V((-1, 0, 0)))


def tile_uv(uv, index):
    return (np.asarray(uv) + (index % 4, index // 4)) / 4


def atlas(parts, swatches=SWATCHES, material_name='Gate Breaker plate', prefix='Breaker'):
    maps = np.ones((3, 2048, 2048, 4), np.float32)
    for i, (_, _, _, packed, _) in enumerate(parts.values()):
        x, y = (i % 4) * TILE, (i // 4) * TILE
        maps[:, y:y+TILE, x:x+TILE, :3] = packed / 255
    v, u = (np.mgrid[:TILE, :TILE] + .5) / TILE
    for i, (name, (color, rough, metal)) in enumerate(swatches.items()):
        height, value = relief(name, u, v)
        dy, dx = np.gradient(height)
        normal = np.stack((-dx * TILE, -dy * TILE, np.ones_like(dx)), axis=-1)
        normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
        maps[:, 3*TILE:, i*TILE:(i+1)*TILE, :3] = (
            np.clip(value[:, :, None] * np.asarray(color) / 255, 0, 1),
            .5 + .5 * normal, np.stack((.96 + 0*u, rough + 0*u, metal + 0*u), axis=-1),
        )
    material = bpy.data.materials.new(material_name)
    material.use_nodes = True
    nodes = material.node_tree.nodes
    link = material.node_tree.links.new
    shader = nodes['Principled BSDF']
    textures = []
    for i, label in enumerate(('color', 'normal', 'ORM')):
        texture = image(f'{prefix}-{label}', maps[i], i == 0)
        texture.pack()
        tex_node = nodes.new('ShaderNodeTexImage')
        tex_node.image = texture
        textures.append(tex_node.outputs['Color'])
    link(textures[0], shader.inputs['Base Color'])
    normal = nodes.new('ShaderNodeNormalMap')
    link(textures[1], normal.inputs['Color'])
    link(normal.outputs['Normal'], shader.inputs['Normal'])
    split = nodes.new('ShaderNodeSeparateColor')
    link(textures[2], split.inputs[0])
    link(split.outputs[1], shader.inputs['Roughness'])
    link(split.outputs[2], shader.inputs['Metallic'])
    signal = material.copy()
    signal.name = 'Signal'
    return material, signal


def add_tassets(rig):
    bpy.context.view_layer.objects.active = rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    for name, radial in zip(PANELS, RADIAL):
        offset = V((radial.x * .50, radial.y * .38, 0))
        bone = rig.data.edit_bones.new('tasset_' + name)
        bone.head = V((0, 0, 2.49)) + offset
        bone.tail = bone.head + V((0, 0, -.32))
        bone.parent = rig.data.edit_bones['pelvis']
    bpy.ops.object.mode_set(mode='OBJECT')


def bake_tassets(rig, clips, parts):
    scene = bpy.context.scene
    pose = rig.pose.bones
    pan = {}
    legs = {}
    for name in PANELS:
        key = 'tasset_' + name
        mesh = parts[key].data
        hinge = np.array(pose[key].bone.head_local)
        points = np.array([v.co[:] for v in mesh.vertices]) - hinge
        faces = np.array([p.vertices[:] for p in mesh.polygons])
        lower = faces[points[faces, 2].mean(axis=1) < -.09]
        pan[name] = hinge, points, lower.tolist()
    for side in ('l', 'r'):
        mesh = parts['thigh_' + side].data
        legs[side] = np.array([v.co[:] for v in mesh.vertices]), [p.vertices[:] for p in mesh.polygons]
    trials = sorted(((turn, travel) for turn in (0, .17, .35, .58, .84)
                     for travel in (0, .042, .090, .15, .23)), key=lambda pair: sum((pair[0] * .23, pair[1])))

    for clip, timing in clips.items():
        rig.animation_data.action = bpy.data.actions[clip]
        previous = {}
        for tick in range(timing['ticks'] + 1):
            scene.frame_set(tick)
            pelvis = (pose['pelvis'].matrix @ pose['pelvis'].bone.matrix_local.inverted()).inverted()
            directions = {}
            trees = {}
            for side in ('l', 'r'):
                thigh = pose['leg' + side]
                directions[side] = (pelvis.to_3x3() @ (thigh.tail - thigh.head)).normalized()
                points, faces = legs[side]
                transform = np.array(pelvis @ thigh.matrix @ thigh.bone.matrix_local.inverted())
                trees[side] = BVHTree.FromPolygons(
                    (points @ transform[:3, :3].T + transform[:3, 3]).tolist(), faces, all_triangles=True)
            for name, radial in zip(PANELS, RADIAL):
                pb = pose['tasset_' + name]
                relevant = [directions[name]] if name in directions else directions.values()
                angle = max(math.atan2(radial.dot(d), -d.z) for d in relevant)
                lift = min(1.31, max(0, angle - (.11 if name in directions else .24)) * 1.36)
                axis = V((radial.y, -radial.x, 0))
                hinge, points, faces = pan[name]
                trees_near = [trees[name]] if name in trees else trees.values()
                best = (math.inf, lift, 0.0)
                for turn, travel in trials:
                    candidate = min(1.58, lift + turn)
                    offset = .11 * math.sin(candidate) + travel
                    q = Quaternion(axis, candidate)
                    posed = points @ np.array(q.to_matrix()).T + hinge + np.array(radial) * offset
                    plate = BVHTree.FromPolygons(posed.tolist(), faces, all_triangles=True)
                    hits = sum(len(plate.overlap(tree)) for tree in trees_near)
                    if hits < best[0]:
                        best = hits, candidate, offset
                    if hits == 0:
                        break
                _, lift, offset = best
                basis = pb.bone.matrix_local.to_quaternion()
                rotation = basis.inverted() @ Quaternion(axis, lift) @ basis
                if name in previous:
                    rotation.make_compatible(previous[name])
                pb.rotation_mode = 'QUATERNION'
                pb.rotation_quaternion = rotation
                pb.keyframe_insert('rotation_quaternion', frame=tick, group=pb.name)
                pb.location = basis.inverted() @ (radial * offset)
                pb.keyframe_insert('location', frame=tick, group=pb.name)
                previous[name] = rotation


def fit_foot(points, joint):
    low, high = bounds(points)
    ankle = cross_center(points, low[2] + .82 * (high[2] - low[2]))
    sole = points[points[:, 2] < low[2] + .26 * (high[2] - low[2]), :2]
    _, axes = np.linalg.eigh(np.cov(sole.T))
    forward = axes[:, -1]
    if (sole.mean(axis=0) - ankle) @ forward < 0:
        forward *= -1
    right = np.array((-forward[1], forward[0]))
    points = points @ np.array([(*right, 0), (*-forward, 0), (0, 0, 1)]).T
    points = place_box(points, V((0, 0, .178)), (.47, .84, .346))
    center = cross_center(points, .258)
    points[:, :2] += np.array(joint[:2]) - center
    return points


def assemble(source, rig, bones, material, signal):
    parts = {}

    def put(name, kind, points, owner, mirrored=False, mask=None, signal_mask=None):
        _, faces, uv, _, _ = source[kind]
        if mirrored:
            points, faces, uv = reflect(points, faces, uv)
        if mask is not None:
            faces, uv = faces[mask], uv[mask]
        ids, inverse = np.unique(faces, return_inverse=True)
        ob = bind(name, points[ids].tolist(), inverse.reshape(-1, 3).tolist(),
                  tile_uv(uv, list(source).index(kind)), rig, material, owner)
        ob.modifiers[0].name = 'Breaker skeleton'
        parts[name] = ob
        if signal_mask is not None:
            ob.data.materials.append(signal)
            ob.data.polygons.foreach_set('material_index', np.asarray(signal_mask, np.int32))

    neck = np.asarray(bones['neck'][0])
    head = place_box(source['head'][0], (0, 0, 0), (.69, .70, .91))
    lo, hi = bounds(head)
    center_z = lo[2] + (hi[2] - lo[2]) * .19
    head += neck - np.r_[cross_center(head, center_z), center_z]
    faces = source['head'][1]
    center = head[faces].mean(axis=1)
    # The front visor can share the weapon's existing warning signal.
    eye = (abs(center[:, 2] - 4.17) < .029) & (center[:, 1] < -.30) & (abs(center[:, 0]) < .24)
    put('head', 'head', head, 'head', signal_mask=eye)

    for name, center, size, owner in (
        ('chest', (0, -.045, 3.43), (1.55, 1.02, 1.02), 'chest'),
        ('abdomen', (0, .015, 2.91), (1.12, .88, .79), 'spine'),
    ):
        put(name, name, place_box(source[name][0], center, size), owner)
    pelvis = place_box(source['pelvis'][0], (0, .015, 2.28), (1.49, 1.12, .92))
    triangles = pelvis[source['pelvis'][1]]
    centers = triangles.mean(axis=1)
    mobile = centers[:, 2] < 2.48
    # The volume repair can span the hollow underside with long triangles.
    # Keep the individual plate walls when cutting that skirt into rigid panels.
    longest = np.linalg.norm(triangles - np.roll(triangles, 1, axis=1), axis=2).max(axis=1)
    plate_wall = longest < .36
    sector = np.argmax(centers[:, :2] @ np.array([radial[:2] for radial in RADIAL]).T /
                       np.array([.78, 1, .78, 1]), axis=1)
    put('pelvis', 'pelvis', pelvis, 'pelvis', mask=~mobile)
    for i, name in enumerate(PANELS):
        key = 'tasset_' + name
        put(key, 'pelvis', pelvis, key, mask=mobile & plate_wall & (sector == i))

    shoulder = bones['armr'][0] + V((-.096, .014, .063))
    points = place_box(source['shoulder'][0], shoulder, (.67, .69, .59))
    for side in ('r', 'l'):
        put('shoulder_' + side, 'shoulder', points, 'arm' + side, mirrored=side == 'l')
    limbs = {
        'upperarm': ('arm', .48, .48, .84, .13), 'forearm': ('fore', .42, .47, .84, .13),
        'thigh': ('leg', .47, .51, .85, .08), 'shin': ('shin', .43, .49, .87, .08),
    }
    for name, (bone, *fit) in limbs.items():
        start, end, _ = bones[bone + 'r']
        points = place_limb(source[name][0], start, end, *fit)
        for side in ('r', 'l'):
            put(name + '_' + side, name, points, bone + side, mirrored=side == 'l')
    for side in ('r', 'l'):
        # Both legacy hands sit on the same shaft line in each two-handed pose.
        grip = bones['toolr'][0]
        wrist = bones['handr'][0]
        hand = place_limb(source['hand'][0], wrist, grip, .44, .45, .86, .30)
        put('hand_' + side, 'hand', hand, 'hand' + side, mirrored=side == 'l')
        foot = fit_foot(source['foot'][0], bones['footr'][0])
        put('foot_' + side, 'foot', foot, 'foot' + side, mirrored=side == 'l')

    points = source['maul'][0][:, [0, 2, 1]] * (1, -1, 1)
    grip, tip = np.asarray(bones['toolr'][0]), np.asarray(bones['tipr'][0])
    points = place_box(points, (grip + tip) / 2 + np.array((0, -.55, 0)), (1.14, 1.14, .98))
    points[:, 1] += tip[1] - points[:, 1].min()
    front = points[source['maul'][1]].mean(axis=1)[:, 1] < tip[1] + .16
    put('maul', 'maul', points, 'toolr', signal_mask=front)
    return parts


class AtlasSurface(Surface):
    def face(self, indices, uv, kind, slot=0):
        self.f.append(indices)
        self.slots.append(slot)
        self.uv.extend(tile_uv(.018 + .964 * np.asarray(uv), 12 + list(SWATCHES).index(kind)))


def fittings(parts, rig, bones, material):
    def add(name, shell, owner):
        parts[name] = bind(name, shell.v, shell.f, shell.uv, rig, material, owner)
        parts[name].modifiers[0].name = 'Breaker skeleton'

    for name, radius in (
        ('neck', (.25, .24, .24)), ('spine', (.50, .35, .29)), ('chest', (.50, .35, .31)),
        ('arm', (.198, .198, .198)), ('fore', (.205, .205, .205)), ('hand', (.166, .166, .166)),
        ('leg', (.235, .23, .24)), ('shin', (.204, .204, .204)), ('foot', (.161, .161, .161)),
    ):
        for owner in (name,) if name in bones else (name + 'r', name + 'l'):
            shell = AtlasSurface()
            shell.oval(bones[owner][0], radius, owner, 'hide', 10, 6)
            add('ball_' + owner, shell, owner)
    core = AtlasSurface()
    core.oval(V((0, .024, 2.25)), (.495, .378, .404), 'pelvis', 'hide', 16, 8)
    add('waist_lining', core, 'pelvis')
    shaft = AtlasSurface()
    grip = bones['toolr'][0]

    def tube(distances, radii, kind, n):
        shaft.tube([grip + FORWARD * t for t in distances], radii, 'toolr', kind, n)

    tube((-.65, -.60, -.56, 2.46, 2.99, 3.26), (.002, .11, .14, .152, .153, .093), 'wood', 18)
    for distance in (-.59, -.15, .29, .76, 1.88, 2.15):
        tube((distance, distance + .02, distance + .10, distance + .12),
             (.151, .161, .164, .153), 'hide' if distance < 1 else 'edge', 14)
    add('shaft', shaft, 'toolr')
    rock = AtlasSurface()
    p = bones['pillar'][0]
    rock.tube([p + V((0, 0, z)) for z in (-1.0, -.94, .8, 1.1)],
              [.32, .40, .42, .32], 'pillar', 'vellum', 9)
    add('pillar', rock, 'pillar')


def export(rig, parts, work=WORK, name='breaker', mesh_name='Gate Breaker armor'):
    scene = bpy.context.scene
    rig.animation_data.action = bpy.data.actions['idle']
    scene.frame_set(0)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(work / f'{name}-assembly.blend'))
    bpy.ops.object.select_all(action='DESELECT')
    pieces = list(parts.values())
    for ob in pieces:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = pieces[0]
    bpy.ops.object.join()
    bpy.context.object.name = mesh_name
    bpy.ops.export_scene.gltf(filepath=str(work / f'{name}.glb'), export_animation_mode='ACTIONS',
                             export_frame_range=False, export_anim_slide_to_zero=True, export_force_sampling=True,
                             export_extras=True, export_yup=True, export_cameras=False, export_lights=False)


def main():
    settings = json.loads((WORK / 'rig.json').read_text('utf8'))
    clips = settings['clips']
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = 60
    scene.frame_start = 0
    sources = {name: bake_part(name) for name in LIMITS}
    material, signal = atlas(sources)
    rig, bones = human('breaker', (material, signal), settings['height'])
    for mesh in list(rig.children):
        bpy.data.objects.remove(mesh, do_unlink=True)
    add_tassets(rig)
    animate(rig, bones, 'breaker', clips)
    rig['bossTiming'] = json.dumps(clips)
    pieces = assemble(sources, rig, bones, material, signal)
    fittings(pieces, rig, bones, material)
    bake_tassets(rig, clips, pieces)
    touch = getattr(trellis_breaker_touch, 'apply', None)
    if touch:
        touch(rig, pieces, material, signal)
    from trellis_breaker_checks import inspect, render
    review = inspect(rig, pieces, clips)
    report = {'parts': {name: data[-1] for name, data in sources.items()}, 'joints': review}
    (WORK / 'measurements.json').write_text(json.dumps(report, indent=2), encoding='utf8')
    if '--studio' in sys.argv:
        render(rig, pieces, review)
        for ob in tuple(scene.objects):
            if ob.type in ('LIGHT', 'CAMERA'):
                bpy.data.objects.remove(ob, do_unlink=True)
    export(rig, pieces)


if __name__ == '__main__':
    main()
