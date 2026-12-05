"""Measure ball alignment and plate contact at every clip's joint extrema."""
import math

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

from trellis_behemoth_bake import WORK
from trellis_breaker_checks import inspect

V = Vector
VIEWS = {'side': (1, 0, .07), 'front': (0, -1, .07), 'rear': (0, 1, .07), 'quarter': (.57, -1, .23)}
POSES = {
    'rush': ('rush', 'knee_frontl'), 'stomp': ('stomp0', 'knee_frontr'),
    'kick': ('kick', 'hip_rearl'), 'bellow': ('bellow', 'neck_head'),
    'groggy': ('groggy', 'ankle_frontr'), 'death': ('death', 'hip_rearr'),
}


def seams():
    yield 'neck', 'head', 'neck', 'head', ('neck', 'neck_lames', 'neck_lining'), ('head', 'ball_head', 'head_lining'), .89
    yield 'neck', 'base', 'chest', 'neck', ('chest', 'front_lames'), ('neck', 'ball_neck', 'neck_lames', 'neck_lining'), 1.22
    yield 'waist', 'front', 'spine', 'chest', ('barrel',), ('chest', 'ball_chest', 'front_lames'), 1.27
    yield 'waist', 'rear', 'pelvis', 'spine', ('rump',), ('barrel', 'ball_spine', 'rear_lames'), 1.27
    yield 'root', 'tail', 'pelvis', 'tail0', ('rump',), ('tail_root', 'ball_tail0'), .61
    for side in ('l', 'r'):
        for end, source, torso, plate, base in (
            ('front', 'fore', 'chest', 'front_lames', 'shoulder'),
            ('rear', 'hind', 'pelvis', 'rear_lames', 'hip'),
        ):
            suffix = end + side
            upper, lower, ankle, hoof = (prefix + suffix for prefix in ('upper', 'lower', 'ankle', 'hoof'))
            thigh, shin, foot = (source + part + '_' + side for part in ('upper', 'lower', 'foot'))
            pastern = 'pastern_' + suffix
            yield base, suffix, torso, upper, ('chest' if end == 'front' else 'rump', plate), (thigh, 'ball_' + upper), .76
            yield 'knee', suffix, upper, lower, (thigh,), (shin, 'ball_' + lower), .53
            yield 'ankle', suffix, lower, ankle, (shin,), (pastern, 'ball_' + ankle), .40
            yield 'hoof', suffix, ankle, hoof, (pastern,), (foot, 'ball_' + hoof), .34


def detached_plate_overlaps(rig, parts, report):
    """Report collisions between pieces which do not share a covered seam."""
    pose = rig.pose.bones
    rest = {b.name: b.bone.matrix_local.inverted() for b in pose}
    geometry = {}
    for name, ob in parts.items():
        if name.startswith(('fore', 'hind', 'pastern_', 'horn_')) or name in ('chest', 'barrel', 'rump'):
            ob.data.calc_loop_triangles()
            geometry[name] = (ob['joint'], np.array([v.co[:] for v in ob.data.vertices]),
                              [f.vertices[:] for f in ob.data.loop_triangles])
    pairs = set()
    for end in ('fore', 'hind'):
        for part in ('lower', 'foot'):
            for other in ('upper', 'lower', 'foot'):
                pairs.add((end + part + '_l', end + other + '_r'))
                pairs.add((end + part + '_r', end + other + '_l'))
    for side in ('l', 'r'):
        for end, body, other in (('fore', 'chest', 'front'), ('hind', 'rump', 'rear')):
            pairs |= {(end + 'foot_' + side, x) for x in (body, 'barrel', end + 'upper_' + side)}
            pairs.add(('pastern_' + other + side, end + 'upper_' + side))
        pairs |= {('fore' + a + '_' + side, 'hind' + b + '_' + side)
                  for a in ('lower', 'foot') for b in ('lower', 'foot')}
        pairs.add(('horn_' + side, 'chest'))
    records = []
    scene = bpy.context.scene
    for clip, rows in report['byClip'].items():
        rig.animation_data.action = bpy.data.actions[clip]
        for tick in sorted({row['tick'] for row in rows.values()}):
            scene.frame_set(tick)
            trees = {}
            for name, (joint, points, faces) in geometry.items():
                matrix = np.array(pose[joint].matrix @ rest[joint])
                transformed = points @ matrix[:3, :3].T + matrix[:3, 3]
                trees[name] = BVHTree.FromPolygons(transformed.tolist(), faces, all_triangles=True)
            for a, b in sorted(pairs):
                contacts = trees[a].overlap(trees[b])
                if contacts:
                    records.append({'clip': clip, 'tick': tick, 'parts': [a, b], 'pairs': len(contacts)})
    return sorted(records, key=lambda record: -record['pairs'])


def inspect_behemoth(rig, parts, clips):
    report = inspect(rig, parts, clips, tuple(seams()), tassets=False)
    scene = bpy.context.scene
    nested = 0
    for clip, rows in report['byClip'].items():
        rig.animation_data.action = bpy.data.actions[clip]
        for group, side, _, joint, a, b, radius in seams():
            record = rows[group + '_' + side]
            if not record['gapMeters']:
                continue
            scene.frame_set(record['tick'])
            dg = bpy.context.evaluated_depsgraph_get()
            pivot = rig.pose.bones[joint].head

            def posed(name):
                ob = parts[name].evaluated_get(dg)
                return name, [ob.matrix_world @ vertex.co for vertex in ob.data.vertices], [p.vertices[:] for p in ob.data.polygons]

            # A ball may sit entirely under a closed armor cap. The distance
            # between those two surfaces is internal even without crossing faces.
            first = [posed(name) for name in a]
            second = [posed(name) for name in b]
            for source, target in ((first, second), (second, first)):
                trees = [BVHTree.FromPolygons(points, faces) for name, points, faces in target
                         if not (name.endswith('_lames') or name.startswith('pastern_'))]
                near = [p for _, points, _ in source for p in points if (p - pivot).length < radius]
                if any(contains(tree, pos) for tree in trees for pos in near):
                    record['nestedSkinSpacingMeters'] = record['gapMeters']
                    record['gapMeters'] = 0
                    nested += 1
                    break
    records = [r for clip in report['byClip'].values() for r in clip.values()]
    report['maxGapMeters'] = max(r['gapMeters'] for r in records)
    report['maxSeatedOverlapMeters'] = max(r['penetrationMeters'] for r in records)
    report['detachedPlateOverlaps'] = detached_plate_overlaps(rig, parts, report)
    print(f"{report['maxGapMeters']:.5f} m exposed gap, {nested} nested seats, "
          f"{len(report['detachedPlateOverlaps'])} separate plate contacts", flush=True)
    return report


def contains(tree, point):
    surface, normal, _, _ = tree.find_nearest(point)
    if surface is None or (surface - point).dot(normal) <= .001:
        return False
    direction = V((.81, .43, .35)).normalized()
    hits = 0
    while hits < 48:
        hit, _, _, _ = tree.ray_cast(point, direction)
        if hit is None:
            return bool(hits % 2)
        point = hit + direction * .00003
        hits += 1
    return False


def render(rig, parts, review):
    scene = bpy.context.scene
    studio = WORK / 'studio'
    studio.mkdir(exist_ok=True)
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 8
    scene.cycles.max_bounces = 3
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = 'AgX'
    scene.world = bpy.data.worlds.new('Courtyard sky')
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (.32, .39, .48, 1)
    bg.inputs['Strength'].default_value = .71
    for name, direction, color, energy in (
        ('Sun', (-.7, -1, 1.17), (1, .84, .68), 3.3),
        ('Sky', (.55, .91, .88), (.73, .84, 1), 3.1),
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

    def shot(name, direction, width, height, center=None, span=None):
        direction = V(direction)
        rotation = (-direction).to_track_quat('-Z', 'Y')
        if center is None:
            dg = bpy.context.evaluated_depsgraph_get()
            points = np.array([(ob.matrix_world @ v.co)[:] for ob in parts.values()
                               for v in ob.evaluated_get(dg).data.vertices])
            right, up = rotation @ V((1, 0, 0)), rotation @ V((0, 1, 0))
            projected = points @ np.asarray([right[:], up[:]]).T
            mid = (projected.min(axis=0) + projected.max(axis=0)) / 2
            center = right * mid[0] + up * mid[1]
            span = max(np.ptp(projected, axis=0) * (1, width / height)) * 1.13
        view.location = center + direction.normalized() * 21
        view.rotation_euler = rotation.to_euler()
        camera.ortho_scale = span
        scene.render.resolution_x, scene.render.resolution_y = width, height
        scene.render.filepath = str(studio / (name + '.png'))
        bpy.ops.render.render(write_still=True)

    rig.animation_data.action = bpy.data.actions['idle']
    scene.frame_set(12)
    for name, direction in VIEWS.items():
        shot(name, direction, 620, 620)
    for name, (clip, joint) in POSES.items():
        rig.animation_data.action = bpy.data.actions[clip]
        scene.frame_set(review['byClip'][clip][joint]['tick'])
        shot(name, (1, -.34, .20), 595, 346)

    for group, side, _, _, a, b, radius in seams():
        key = group + '_' + side
        row = review['maxima'][key]
        rig.animation_data.action = bpy.data.actions[row['clip']]
        scene.frame_set(row['tick'])
        visible = set(a + b)
        for name, ob in parts.items():
            ob.hide_render = name not in visible
        pelvis = rig.pose.bones['pelvis']
        rotation = (pelvis.matrix @ pelvis.bone.matrix_local.inverted()).to_quaternion()
        direction = rotation @ V((-1 if side.endswith('r') else 1, -.38, .18))
        center = rig.pose.bones[row['joint']].head.copy()
        shot(key, direction, 348, 258, center, math.ceil(radius * 22) / 10)
    for ob in parts.values():
        ob.hide_render = False
