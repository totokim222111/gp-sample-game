"""Find each clip's most flexed armor seams and inspect the posed triangles."""
import math

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

from trellis_breaker_bake import WORK
from trellis_hero_checks import probe

V = Vector


def seams():
    yield 'neck', '', 'chest', 'neck', ('chest',), ('head', 'ball_neck'), .54
    yield 'waist', 'upper', 'spine', 'chest', ('abdomen',), ('chest', 'ball_chest'), .68
    yield 'waist', 'lower', 'pelvis', 'spine', ('pelvis', 'waist_lining'), ('abdomen', 'ball_spine'), .68
    for side in ('r', 'l'):
        s = '_' + side
        yield 'shoulder', side, 'chest', 'arm' + side, ('chest',), ('shoulder' + s, 'ball_arm' + side), .60
        yield 'elbow', side, 'arm' + side, 'fore' + side, ('upperarm' + s,), ('forearm' + s, 'ball_fore' + side), .49
        yield 'wrist', side, 'fore' + side, 'hand' + side, ('forearm' + s,), ('hand' + s, 'ball_hand' + side), .37
        yield 'hip', side, 'pelvis', 'leg' + side, ('waist_lining', 'tasset' + s), ('thigh' + s, 'ball_leg' + side), .66
        yield 'knee', side, 'leg' + side, 'shin' + side, ('thigh' + s,), ('shin' + s, 'ball_shin' + side), .51
        yield 'ankle', side, 'shin' + side, 'foot' + side, ('shin' + s,), ('foot' + s, 'ball_foot' + side), .43


def inspect(rig, parts, clips, checks=None, tassets=True):
    scene = bpy.context.scene
    pose = rig.pose.bones
    rest = {b.name: b.bone.matrix_local.inverted() for b in pose}
    rotation = {n: matrix.to_quaternion() for n, matrix in rest.items()}
    checks = tuple(seams()) if checks is None else tuple(checks)
    involved = {name for check in checks for name in check[2:4]}
    axes = {n: pose[n].bone.tail_local - pose[n].bone.head_local for n in involved}
    geometry = {}
    sockets = {}
    for name, ob in parts.items():
        ob.data.calc_loop_triangles()
        coords = np.array([v.co[:] for v in ob.data.vertices])
        if name.startswith('ball_'):
            sockets[ob['joint']] = V((coords.min(axis=0) + coords.max(axis=0)) / 2)
        faces = np.array([f.vertices[:] for f in ob.data.loop_triangles])
        geometry[name] = (ob['joint'], coords, faces)
        if name.startswith('tasset_'):
            bottom = coords[faces, 2].mean(axis=1) < pose[ob['joint']].bone.head_local.z - .09
            geometry[name + '_lower'] = (ob['joint'], coords, faces[bottom])

    def measure(names, center, radius):
        points, faces = [], []
        for name in names:
            joint, coords, triangles = geometry[name]
            matrix = np.array(pose[joint].matrix @ rest[joint])
            world = coords @ matrix[:3, :3].T + matrix[:3, 3]
            nearby = ((world - center) ** 2).sum(axis=1) < radius * radius
            used, indices = np.unique(triangles[nearby[triangles].any(axis=1)], return_inverse=True)
            faces.extend((indices.reshape(-1, 3) + len(points)).tolist())
            points.extend(world[used].tolist())
        vertices = list(map(V, points))
        return vertices, BVHTree.FromPolygons(vertices, faces, all_triangles=True)

    records, overall = {}, {}
    frame_count, pivot_error = 0, 0.0
    for name, timing in clips.items():
        rig.animation_data.action = bpy.data.actions[name]
        extrema = [(-1.0, 0) for _ in checks]
        for tick in range(timing['ticks'] + 1):
            scene.frame_set(tick)
            frame_count += 1
            delta = {n: pose[n].matrix.to_quaternion() @ rotation[n] for n in involved}
            for i, (group, _, a, b, *_) in enumerate(checks):
                if group in ('elbow', 'knee', 'wrist', 'ankle'):
                    angle = (pose[a].tail - pose[a].head).angle(pose[b].tail - pose[b].head)
                    if group in ('wrist', 'ankle'):
                        angle = abs(angle - axes[a].angle(axes[b]))
                else:
                    angle = (delta[a].inverted() @ (pose[b].tail - pose[b].head)).angle(axes[b])
                if angle > extrema[i][0]:
                    extrema[i] = (angle, tick)
            for joint, center in sockets.items():
                posed = pose[joint].matrix @ rest[joint] @ center
                pivot_error = max(pivot_error, (posed - pose[joint].head).length)
        records[name] = {}
        for check, (radians, tick) in zip(checks, extrema):
            group, side, _, joint, a, b, radius = check
            key = group + ('_' + side if side else '')
            scene.frame_set(tick)
            center = pose[joint].head.copy()
            record = {'joint': joint, 'clip': name, 'tick': tick, 'bendDegrees': round(math.degrees(radians), 2),
                      **probe(measure(a, center, radius), measure(b, center, radius), center, radius)}
            if group == 'hip' and tassets:
                # Keep this separate from the intentional ball/socket contact.
                keys = ('tasset_front_lower', 'tasset_back_lower', f'tasset_{side}_lower')
                plate = measure(keys, center, radius * 1.4)
                thigh = measure(('thigh_' + side,), center, radius * 1.4)
                record['tassetIntersectionPairs'] = len(plate[1].overlap(thigh[1]))
            records[name][key] = record
            if key not in overall or record['bendDegrees'] > overall[key]['bendDegrees']:
                overall[key] = record
    print(f'{frame_count} poses; pivot error {pivot_error:.8f} m; '
          f'max seam gap {max(r["gapMeters"] for rows in records.values() for r in rows.values()):.5f} m', flush=True)
    if pivot_error > .0001:
        raise ValueError(f'Ball joint pivot error {pivot_error:.8f} m')
    return {'frames': frame_count, 'ballPivotErrorMeters': pivot_error, 'maxima': overall, 'byClip': records}


def render(rig, parts, review, work=WORK, checks=None, span_scale=1, extra_visible=None):
    scene = bpy.context.scene
    studio = work / 'studio'
    studio.mkdir(exist_ok=True)
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 10
    scene.cycles.max_bounces = 3
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = 'AgX'
    scene.world = bpy.data.worlds.new('Courtyard sky')
    scene.world.use_nodes = True
    background = scene.world.node_tree.nodes['Background']
    background.inputs['Color'].default_value = (.31, .38, .49, 1)
    background.inputs['Strength'].default_value = .64
    for name, direction, color, energy in (
        ('Late sun', (-.7, -1, 1.17), (1, .81, .63), 3.0),
        ('Open sky', (.55, .91, .88), (.68, .82, 1), 2.5),
    ):
        lamp = bpy.data.lights.new(name, 'SUN')
        lamp.color, lamp.energy, lamp.angle = color, energy, .28
        ob = bpy.data.objects.new(name, lamp)
        scene.collection.objects.link(ob)
        ob.rotation_euler = (-V(direction)).to_track_quat('-Z', 'Y').to_euler()
    camera = bpy.data.cameras.new('Review camera')
    view = bpy.data.objects.new('Review camera', camera)
    scene.collection.objects.link(view)
    scene.camera = view
    camera.type = 'ORTHO'

    def shot(name, direction, center, span, width, height):
        view.location = center + V(direction).normalized() * 16
        view.rotation_euler = (center - view.location).to_track_quat('-Z', 'Y').to_euler()
        camera.ortho_scale = span
        scene.render.resolution_x, scene.render.resolution_y = width, height
        scene.render.filepath = str(studio / f'{name}.png')
        bpy.ops.render.render(write_still=True)

    if 'pillar' in parts:
        parts['pillar'].hide_render = True
    rig.animation_data.action = bpy.data.actions['idle']
    scene.frame_set(12)
    dg = bpy.context.evaluated_depsgraph_get()
    points = []
    for ob in parts.values():
        obj = ob.evaluated_get(dg)
        if not ob.hide_render:
            points.extend((ob.matrix_world @ v.co)[:] for v in obj.data.vertices)
    points = np.array(points)
    for label, direction in (('front', (0, -1, .07)), ('side', (1, 0, .07)),
                             ('rear', (0, 1, .07)), ('quarter', (.57, -1, .23))):
        rotation = (-V(direction)).to_track_quat('-Z', 'Y')
        right = rotation @ V((1, 0, 0))
        up = rotation @ V((0, 1, 0))
        project = points @ np.array([right[:], up[:]]).T
        center = right * np.mean((project[:, 0].min(), project[:, 0].max()))
        center += up * np.mean((project[:, 1].min(), project[:, 1].max()))
        shot(label, direction, center, max(np.ptp(project, axis=0)) * 1.17, 620, 620)

    direction = {
        'neck': (.63, -1, .14), 'waist': (.65, -1, .10), 'shoulder': (1, -.72, .25),
        'elbow': (1, -.57, .10), 'wrist': (1, -.77, .23), 'hip': (1, -.68, .09),
        'knee': (1, -.58, .14), 'ankle': (1, -.57, .14),
    }
    spans = {'neck': 1.25, 'waist': 1.85, 'shoulder': 1.35, 'elbow': 1.16,
             'wrist': 1.04, 'hip': 1.73, 'knee': 1.36, 'ankle': 1.23}
    seam_parts = {group + ('_' + side if side else ''): set(a + b)
                  for group, side, _, _, a, b, _ in (seams() if checks is None else checks)}
    for label, record in review['maxima'].items():
        group, _, side = label.partition('_')
        rig.animation_data.action = bpy.data.actions[record['clip']]
        scene.frame_set(record['tick'])
        visible = seam_parts[label]
        if extra_visible is None:
            if group == 'hip':
                visible = visible | {'pelvis', 'tasset_front', 'tasset_back', 'tasset_l', 'tasset_r'}
            if group == 'wrist':
                visible = visible | {'shaft'}
            if group == 'waist':
                visible = visible | {'chest', 'abdomen', 'pelvis'}
        else:
            visible = visible | extra_visible.get(group, set())
        for name, ob in parts.items():
            ob.hide_render = name not in visible
        bearing = V(direction[group])
        if side == 'r':
            bearing.x *= -1
        if group in ('hip', 'waist', 'shoulder', 'neck'):
            pelvis = rig.pose.bones['pelvis']
            bearing = (pelvis.matrix @ pelvis.bone.matrix_local.inverted()).to_quaternion() @ bearing
        center = rig.pose.bones[record['joint']].head.copy()
        shot(label, bearing, center, spans[group] * span_scale, 435, 350)
    for ob in parts.values():
        ob.hide_render = False
