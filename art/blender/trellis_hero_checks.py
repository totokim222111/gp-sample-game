"""Locate pose extrema, probe contact surfaces, and render reference views."""
import json
import math

import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

from trellis_hero_bake import WORK


def joints():
    yield 'neck', 'base', 'chest', 'neck', ('chest', 'scarf', 'collar_lining'), ('head', 'socket_neck'), .14
    yield 'waist', 'upper', 'spine1', 'chest', ('abdomen', 'socket_spine2'), ('chest',), .23
    yield 'waist', 'lower', 'pelvis', 'spine1', ('pelvis', 'socket_pelvis'), ('abdomen', 'socket_spine1'), .17
    for side in ('l', 'r'):
        s = '_' + side
        yield 'shoulder', side, 'chest', 'upperarm'+s, ('chest', 'cuirass_lining'), ('upperarm'+s, 'shoulder'+s, 'socket_upperarm'+s), .13
        yield 'elbow', side, 'upperarm'+s, 'forearm'+s, ('upperarm'+s,), ('forearm'+s, 'socket_forearm'+s), .10
        yield 'wrist', side, 'forearm'+s, 'hand'+s, ('forearm'+s,), ('hand'+s, 'socket_hand'+s), .07
        yield 'hip', side, 'pelvis', 'thigh'+s, ('pelvis', 'socket_pelvis'), ('thigh'+s, 'socket_thigh'+s), .15
        yield 'knee', side, 'thigh'+s, 'shin'+s, ('thigh'+s,), ('shin'+s, 'socket_shin'+s), .12
        yield 'ankle', side, 'shin'+s, 'foot'+s, ('shin'+s,), ('foot'+s, 'socket_foot'+s), .09


def evaluated(name, depsgraph):
    ob = bpy.data.objects[name].evaluated_get(depsgraph)
    mesh = ob.data
    verts = [ob.matrix_world @ v.co for v in mesh.vertices]
    mesh.calc_loop_triangles()
    faces = [p.vertices[:] for p in mesh.loop_triangles]
    return verts, faces


def surface(names, depsgraph, center, radius):
    points, triangles = [], []
    r2 = radius ** 2
    for name in names:
        vertices, faces = evaluated(name, depsgraph)
        local = [face for face in faces if any((vertices[i] - center).length_squared < r2 for i in face)]
        used = sorted(set(i for face in local for i in face))
        ids = {i: j + len(points) for j, i in enumerate(used)}
        points.extend(vertices[i] for i in used)
        triangles.extend(tuple(ids[i] for i in face) for face in local)
    return points, BVHTree.FromPolygons(points, triangles, all_triangles=True)


def probe(first, second, center, radius):
    pa, a = first
    pb, b = second
    overlaps = a.overlap(b)
    distances, depths = [], []
    for points, tree in ((pa, b), (pb, a)):
        for pos in points:
            nearest, normal, face, distance = tree.find_nearest(pos)
            if face is not None:
                distances.append(distance)
                if (nearest - pos).dot(normal) > 0 and (pos - center).length < radius:
                    depths.append(distance)
    signed_overlap = max(depths, default=0)
    gap = min(distances, default=radius) if not overlaps else 0
    return {'gapMeters': round(gap, 5), 'penetrationMeters': round(signed_overlap, 5),
            'intersectingTrianglePairs': len(overlaps)}


def inspect(rig, objects, durations):
    checks = list(joints())
    scene = bpy.context.scene
    pose = rig.pose.bones
    rest = {b.name: b.bone.matrix_local.to_quaternion().inverted() for b in pose}
    axes = {b.name: (b.tail_local - b.head_local).normalized() for b in rig.data.bones}
    extrema = {key[:2]: (-1, '', 0) for key in checks}
    frame_count, neck_error = 0, 0.0
    for clip, ticks in durations.items():
        rig.animation_data.action = bpy.data.actions[clip]
        for tick in range(ticks + 1):
            scene.frame_set(tick)
            frame_count += 1
            neck_error = max(neck_error, (pose['head_shell'].head - pose['neck'].head).length)
            delta = {name: pose[name].matrix.to_quaternion() @ rest[name]
                     for name in {n for check in checks for n in check[2:4]}}
            for group, side, proximal, distal, *_ in checks:
                angle = delta[proximal].rotation_difference(delta[distal]).angle
                if group in ('elbow', 'knee', 'wrist', 'ankle'):
                    a, b = pose[proximal], pose[distal]
                    angle = (a.tail - a.head).angle(b.tail - b.head)
                    if group in ('wrist', 'ankle'):
                        angle = abs(angle - axes[proximal].angle(axes[distal]))
                if group in ('hip', 'shoulder'):
                    b = pose[distal]
                    angle = (delta[proximal].inverted() @ (b.tail - b.head)).angle(axes[distal])
                angle = min(angle, math.tau - angle)
                if angle > extrema[group, side][0]:
                    extrema[group, side] = angle, clip, tick
    if neck_error > .00015:
        raise ValueError(f'Head ball missed the neck pivot by {neck_error:.6f} m across {frame_count} poses')
    print(f'Joint review: {frame_count} poses, neck ball pivot error {neck_error:.8f} m', flush=True)
    depsgraph = bpy.context.evaluated_depsgraph_get()
    output = {}
    for group, side, proximal, distal, surfaces_a, surfaces_b, radius in checks:
        angle, clip, tick = extrema[group, side]
        rig.animation_data.action = bpy.data.actions[clip]
        scene.frame_set(tick)
        center = pose[distal].head.copy()
        measurement = probe(surface(surfaces_a, depsgraph, center, radius),
                            surface(surfaces_b, depsgraph, center, radius), center, radius)
        if group == 'hip':
            panel = ('tasset_front', 'tasset_' + side, 'tasset_back')
            interference = probe(surface(panel, depsgraph, center, radius * 1.5),
                                 surface(('thigh_' + side,), depsgraph, center, radius * 1.5),
                                 center, radius * 1.5)
            measurement['tassetIntersectionPairs'] = interference['intersectingTrianglePairs']
        output.setdefault(group, {})[side] = {
            'clip': clip, 'tick': tick, 'bendDegrees': round(math.degrees(angle), 2),
            'joint': distal, **measurement,
        }
    scene['jointReview'] = json.dumps(output)
    print(json.dumps(output), flush=True)
    return output


def render_studio(rig, report):
    scene = bpy.context.scene
    studio = WORK / 'studio'
    studio.mkdir(exist_ok=True)
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 8
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 3
    scene.render.image_settings.file_format = 'PNG'
    scene.view_settings.view_transform = 'AgX'
    scene.world = bpy.data.worlds.new('Courtyard sky')
    scene.world.use_nodes = True
    background = scene.world.node_tree.nodes.get('Background')
    background.inputs[0].default_value = (.30, .36, .43, 1)
    background.inputs[1].default_value = .64
    cam = bpy.data.cameras.new('Review')
    eye = bpy.data.objects.new('Review', cam)
    scene.collection.objects.link(eye)
    scene.camera = eye
    cam.type = 'ORTHO'
    for name, pos, power, color, size in (
        ('Sun', (-2.8, 1.6, 4.8), 420, (1, .82, .67), 2.1),
        ('Sky', (2.5, -2.7, 3.2), 205, (.75, .87, 1), 3),
        ('Courtyard bounce', (-1.2, -3.1, 1.5), 64, (1, .93, .84), 3),
    ):
        lamp = bpy.data.lights.new(name, 'AREA')
        ob = bpy.data.objects.new(name, lamp)
        scene.collection.objects.link(ob)
        ob.location = pos
        ob.rotation_euler = (Vector((0, 0, 1)) - ob.location).to_track_quat('-Z', 'Y').to_euler()
        lamp.energy, lamp.color, lamp.size = power, color, size

    def shot(name, direction, center, width, height, span):
        center = Vector(center)
        eye.location = center + Vector(direction).normalized() * 7
        eye.rotation_euler = (center - eye.location).to_track_quat('-Z', 'Y').to_euler()
        cam.ortho_scale = span
        scene.render.resolution_x, scene.render.resolution_y = width, height
        scene.render.resolution_percentage = 100
        scene.render.filepath = str(studio / f'{name}.png')
        bpy.ops.render.render(write_still=True)

    flask = bpy.data.objects['Flask']
    weapons = [ob for ob in rig.children if ob.get('joint') == 'spear']
    for ob in (flask, *weapons):
        ob.hide_render = True
    rig.animation_data.action = None
    for bone in rig.pose.bones:
        bone.matrix_basis = Matrix.Identity(4)
    scene.frame_set(0)
    for name, direction in (('front', (0,-1,.001)), ('side', (1,0,.001)),
                            ('back', (0,1,.001)), ('three-quarter', (-.78,-1,.11))):
        shot(name, direction, (0,-.038,.876), 416, 674, 1.92)
    angles = {'neck': (-.75,-1,.14), 'waist': (-.7,-1,.12), 'shoulder': (1,-.7,.24),
              'elbow': (1,-.56,.10), 'wrist': (1,-.74,.31), 'hip': (1,-.68,.07),
              'knee': (1,-.60,.14), 'ankle': (1,-.58,.12)}
    spans = {'neck': .35, 'waist': .56, 'shoulder': .42, 'elbow': .35,
             'wrist': .28, 'hip': .53, 'knee': .39, 'ankle': .29}
    for name, measurements in report.items():
        side, chosen = max(measurements.items(), key=lambda pair: pair[1]['bendDegrees'])
        rig.animation_data.action = bpy.data.actions[chosen['clip']]
        scene.frame_set(chosen['tick'])
        center = rig.pose.bones[chosen['joint']].head
        if name == 'waist':
            center = center.lerp(rig.pose.bones['spine2'].head, .55)
        direction = Vector(angles[name])
        if side == 'r':
            direction.x *= -1
        if name in ('waist', 'hip'):
            direction = rig.pose.bones['pelvis'].matrix.to_quaternion() @ rig.data.bones['pelvis'].matrix_local.to_quaternion().inverted() @ direction
        shot(name, direction, center, 435, 358, spans[name])
    for ob in weapons:
        ob.hide_render = False
