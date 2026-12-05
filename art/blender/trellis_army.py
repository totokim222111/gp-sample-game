"""Assemble the TRELLIS levy pilot on the unchanged 21-joint army rig."""
from pathlib import Path
import json
import math
import sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
from army_mesh import skeleton, simplify
from army_motion import Poses, clips
from hero_source import anatomy
from trellis_army_bake import ART, LIMITS, TILE, TILES, WORK, bake_part, dense_source
from trellis_hero_bake import mesh_object
from trellis_hero_checks import probe

V = Vector
KINDS = ('grunt', 'shield')
ASSETS = ART.parent / 'public/assets'
NEUTRAL = ((.25, .21, .19), (.5, .5, 1), (1, .75, 0))
LIMBS = {
    # Total width/depth, then material overlap beyond the center of each joint.
    'upperarm': ('arm', .145, .148, .064, .038),
    'forearm': ('fore', .110, .111, .043, .025),
    'hand': ('hand', .104, .105, .029, .034),
    'thigh': ('leg', .183, .198, .069, .044),
    'shin': ('shin', .137, .143, .050, .034),
}
JOINTS = {
    'shoulder': ('torso', 'upperarm', 'chest', 'arm', .145),
    'elbow': ('upperarm', 'forearm', 'arm', 'fore', .09),
    'wrist': ('forearm', 'hand', 'fore', 'hand', .070),
    'hip': ('pelvis', 'thigh', 'hips', 'leg', .13),
    'knee': ('thigh', 'shin', 'leg', 'shin', .105),
    'ankle': ('shin', 'foot', 'shin', 'foot', .082),
}


def atlas(parts):
    material = bpy.data.materials.new('Trellis levy atlas')
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    bsdf = nodes.get('Principled BSDF')
    textures = []
    for index, (name, default) in enumerate(zip(('color', 'normal', 'orm'), NEUTRAL)):
        rgba = np.ones((2048, 2048, 4), np.float32)
        rgba[:, :, :3] = default
        for part, asset in parts.items():
            tile = TILES[part]
            y, x = tile // 4 * TILE, tile % 4 * TILE
            rgba[y:y+TILE, x:x+TILE, :3] = asset[3][index] / 255
        image = bpy.data.images.new(f'Levy-{name}', 2048, 2048, alpha=False)
        image.colorspace_settings.name = 'sRGB' if index == 0 else 'Non-Color'
        image.pixels.foreach_set(rgba.ravel())
        image.filepath_raw = str(WORK / f'{image.name}.png')
        image.file_format = 'PNG'
        image.save()
        image.pack()
        node = nodes.new('ShaderNodeTexImage')
        node.image = image
        textures.append(node)
    color, normal, orm = textures
    links.new(color.outputs['Color'], bsdf.inputs['Base Color'])
    tangent = nodes.new('ShaderNodeNormalMap')
    links.new(normal.outputs['Color'], tangent.inputs['Color'])
    links.new(tangent.outputs[0], bsdf.inputs['Normal'])
    channels = nodes.new('ShaderNodeSeparateColor')
    links.new(orm.outputs['Color'], channels.inputs[0])
    links.new(channels.outputs['Green'], bsdf.inputs['Roughness'])
    links.new(channels.outputs['Blue'], bsdf.inputs['Metallic'])
    group = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
    group.interface.new_socket(name='Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
    output = nodes.new('ShaderNodeGroup')
    output.node_tree = group
    links.new(channels.outputs['Red'], output.inputs[0])
    return material


def canonical(points):
    lo, hi = np.quantile(points, (.005, .995), axis=0)
    return (points - (lo + hi) / 2) / np.maximum(hi - lo, 1e-5)


def limb(points, a, b, width, depth, overlap_a, overlap_b, side, preferred_y=(0, 1, 0)):
    points = canonical(points)
    z = points[:, 2] + .5
    # Put the centers of the rounded sections on the same rest axis as the pivots.
    ends = [np.median(points[mask, :2], axis=0) for mask in (z < .19, z > .81)]
    xy = points[:, :2] - (ends[0] + z[:, None] * (ends[1] - ends[0]))
    axis = (a - b).normalized()
    y = V(preferred_y)
    y = (y - y.dot(axis) * axis).normalized()
    x = y.cross(axis)
    axial = z * ((a - b).length + overlap_a + overlap_b) - overlap_b
    return (np.asarray(b) + axial[:, None] * np.asarray(axis) +
            xy[:, :1] * width * side * np.asarray(x) + xy[:, 1:2] * depth * np.asarray(y))


def box(points, center, dimensions, turn=0):
    points = canonical(points) * dimensions
    if turn:
        s, c = math.sin(turn), math.cos(turn)
        points[:, :2] = points[:, :2] @ np.array(((c, s), (-s, c)))
    return points + np.asarray(center)


def place(name, points, bones, side):
    if name in LIMBS:
        joint, width, depth, top, bottom = LIMBS[name]
        a, b, _ = bones[joint+side]
        return joint+side, limb(points, a, b, width, depth, top, bottom, -1 if side == 'l' else 1)
    if name == 'foot':
        a = bones['foot'+side][0]
        # The toe stays on the bind-space -Y side and the sole on the original floor.
        result = box(points, (a.x, a.y-.061, .085), (.119, .255, .150))
        result[:, 2] = np.maximum(.009, result[:, 2])
        return 'foot'+side, result
    if name in ('spear', 'dagger'):
        grip = bones['toolr'][0]
        forward = V((0, -1, 0 if name == 'spear' else .3)).normalized()
        rear, reach, width, thickness = (.28, .66, .105, .053) if name == 'spear' else (.12, .62, .094, .053)
        q = canonical(points)
        cross = np.array((1, 0, 0))
        up = np.array(V((1, 0, 0)).cross(forward) * -1)
        qz = np.clip(q[:, 2] + .5, 0, 1)
        return 'toolr', (np.asarray(grip) + (qz * (rear + reach) - rear)[:, None] * np.array(forward) +
                         q[:, :1] * width * cross - q[:, 1:2] * thickness * up)
    if name == 'shield':
        grip = bones['tooll'][0]
        return 'tooll', box(points, grip + V((0, -.155, -.021)), (.84, .255, 1.02), .19)
    dimensions = {
        'torso': ('chest', (0, -.009, 1.233), (.465, .325, .501), .14),
        'pelvis': ('hips', (0, .005, .943), (.413, .290, .303), .10),
        'grunt-helm': ('head', (0, -.035, 1.618), (.312, .282, .349), .20),
        'shield-helm': ('head', (0, -.030, 1.615), (.287, .274, .341), .12),
        'cape': ('mantle', (-.025, .209, 1.138), (.428, .193, .548), math.pi + .12),
        'cuirass': ('chest', (0, -.018, 1.250), (.485, .356, .464), .10),
    }
    joint, center, size, turn = dimensions[name]
    result = box(points, center, size, turn)
    if name == 'cape':
        result[:, 1] -= .052 * np.clip((result[:, 2] - 1.17) / .23, 0, 1)
    return joint, result


def compact_lod(ob, limit):
    simplify(ob, limit)
    mesh = ob.data
    if len(mesh.polygons) <= limit:
        return
    # Collapse residual small loops while keeping corner UVs on the surviving triangles.
    # This handles the torn cape's boundaries where Blender's collapse modifier stalls.
    points = np.array([v.co[:] for v in mesh.vertices])
    faces = np.array([p.vertices[:] for p in mesh.polygons])
    corner_uvs = {layer.name: np.array([corner.uv[:] for corner in layer.data]).reshape(-1, 3, 2)
                  for layer in mesh.uv_layers}
    scaled = (points - points.min(0)) / np.maximum(np.ptp(points, axis=0), .0001)
    for cells in np.arange(32, .5, -.25):
        _, inverse = np.unique(np.round(scaled * cells).astype(int), axis=0, return_inverse=True)
        joined = inverse[faces]
        triangles = np.flatnonzero((joined[:, 0] != joined[:, 1]) & (joined[:, 1] != joined[:, 2]) &
                                   (joined[:, 2] != joined[:, 0]))
        _, unique = np.unique(np.sort(joined[triangles], axis=1), axis=0, return_index=True)
        selected = triangles[unique]
        if 4 <= len(selected) <= limit:
            counts = np.bincount(inverse)
            averaged = np.column_stack([np.bincount(inverse, weights=axis) / counts for axis in points.T])
            used, remap = np.unique(joined[selected], return_inverse=True)
            material = mesh.materials[0]
            mesh.clear_geometry()
            mesh.from_pydata(averaged[used].tolist(), [], remap.reshape(-1, 3).tolist())
            mesh.update()
            mesh.polygons.foreach_set('use_smooth', [True] * len(selected))
            if not mesh.materials:
                mesh.materials.append(material)
            for name, uv in corner_uvs.items():
                layer = mesh.uv_layers.get(name) or mesh.uv_layers.new(name=name)
                layer.data.foreach_set('uv', uv[selected].astype(np.float32).ravel())
            mesh.uv_layers.active_index = 0
            return
    raise ValueError(f'Could not simplify {ob.name} to {limit} triangles')


def build_piece(rig, material, part, asset, bones, side, lod):
    name = part + ('.' + side if side else '')
    points, faces, uv, _, _ = asset
    joint, points = place(part, points, bones, side)
    if side == 'l' and part in LIMBS:
        faces = faces[:, ::-1]
        uv = uv[:, ::-1]
    ob = mesh_object(points.tolist(), faces.tolist(), name)
    uv = .025 + .95 * uv
    tile = TILES[part]
    uv = (uv + (tile % 4, tile // 4)) / 4
    mesh = ob.data
    mesh.materials.append(material)
    mesh.polygons.foreach_set('use_smooth', [True] * len(faces))
    mesh.uv_layers.new(name='UVMap').data.foreach_set('uv', uv.astype(np.float32).ravel())
    signal = np.zeros((len(faces), 3, 2), dtype=np.float32)
    if part in ('spear', 'dagger'):
        local_y = points[faces, 1] - bones[joint][0].y
        signal[:, :, 0] = np.clip((-local_y - .24) / .32, 0, 1) * .92
    if part == 'shield':
        local = points[faces] - np.asarray(bones[joint][0])
        boss = (local[:, :, 1] < -.20) & (np.linalg.norm(local[:, :, [0, 2]], axis=-1) < .20)
        signal[:, :, 0] = boss * .75
    mesh.uv_layers.new(name='Signal').data.foreach_set('uv', signal.ravel())
    mesh.uv_layers.active_index = 0
    if lod == 'far':
        compact_lod(ob, LIMITS[part][1])
    ob.parent = rig
    arm = ob.modifiers.new('Levy skeleton', 'ARMATURE')
    arm.object = rig
    ob.vertex_groups.new(name=joint).add(list(range(len(ob.data.vertices))), 1, 'REPLACE')
    return name, ob


def assemble(kind, lod, rig, material, parts, bones):
    common = ('torso', 'pelvis')
    equipment = ('grunt-helm', 'spear', 'cape') if kind == 'grunt' else ('shield-helm', 'dagger', 'shield', 'cuirass')
    plan = [(name, '') for name in (*common, *equipment)]
    plan += [(name, side) for name in (*LIMBS, 'foot') for side in ('r', 'l')]
    pieces = dict(build_piece(rig, material, name, parts[name], bones, side, lod) for name, side in plan)
    return pieces


def local_surface(piece, matrix, center, radius):
    points = [matrix @ v.co for v in piece.data.vertices]
    near = [(p - center).length < radius for p in points]
    faces = [f.vertices[:] for f in piece.data.polygons if any(near[i] for i in f.vertices)]
    vertices = [points[i] for i in sorted({i for f in faces for i in f})]
    tree = BVHTree.FromPolygons(points, faces, all_triangles=True)
    return vertices, tree


def inspect(kind, pieces, poses, bones, timing):
    joints = [(name, a+'.'+s if a in LIMBS else a, b+'.'+s, pa+s if pa+s in bones else pa, pb+s, r)
              for name, (a, b, pa, pb, r) in JOINTS.items() for s in ('r', 'l')]
    helm = kind + '-helm'
    joints.extend((('neck', 'torso', helm, 'chest', 'head', .15),
                   ('waist', 'pelvis', 'torso', 'hips', 'chest', .19)))
    durations, attacks = clips(kind, timing)
    maximum = {}
    samples = 0
    for clip, duration in durations.items():
        for tick in range(duration + 1):
            mats = poses.sample(kind, clip, tick, duration, attacks)
            samples += 1
            for group, a, b, pa, pb, radius in joints:
                qa, qb = (mats[n].to_quaternion() for n in (pa, pb))
                angle = qa.rotation_difference(qb).angle
                angle = min(angle, math.tau - angle)
                key = a + '/' + b
                if key not in maximum or angle > maximum[key][0]:
                    maximum[key] = angle, clip, tick
    checks = {}
    for group, a, b, pa, pb, radius in joints:
        key = a + '/' + b
        angle, clip, tick = maximum[key]
        mats = poses.sample(kind, clip, tick, durations[clip], attacks)
        if group == 'neck':
            center = mats[pb] @ bones['neck'][0]
        elif group == 'waist':
            center = mats[pb] @ V((0, .01, 1.075))
        else:
            center = mats[pb] @ bones[pb][0]
        first, second = (local_surface(pieces[name], mats[joint], center, radius)
                         for name, joint in ((a, pa), (b, pb)))
        checks[key] = {'clip': clip, 'tick': tick, 'bendDegrees': round(math.degrees(angle), 2),
                       **probe(first, second, center, radius)}
    return {'integerTickSamples': samples, 'worstBends': checks}


def join(pieces, name, lod):
    bpy.ops.object.select_all(action='DESELECT')
    for ob in pieces.values():
        ob.select_set(True)
    ob = pieces['torso']
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.join()
    ob.name = ob.data.name = name
    ob.data.validate(clean_customdata=False)
    ob.data.calc_loop_triangles()
    count = len(ob.data.loop_triangles)
    if count > (2000 if lod == 'near' else 480):
        raise ValueError(f'{name} exceeds its LOD budget: {count}')
    for v in ob.data.vertices:
        if len(v.groups) != 1 or v.groups[0].weight < .9999:
            raise ValueError(f'{name} contains a non-rigid vertex')
    return ob, count


def run():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    WORK.mkdir(exist_ok=True, parents=True)
    parts = {}
    for name in LIMITS:
        if dense_source(name).exists():
            parts[name] = bake_part(name)
    if '--bake-only' in sys.argv:
        return
    if parts.keys() != LIMITS.keys():
        raise FileNotFoundError(f'Missing dense parts: {LIMITS.keys() - parts.keys()}')
    _, _, landmarks, _ = anatomy('male.target.gz')
    rig, raw, bones = skeleton(landmarks)
    expected = json.loads((ASSETS / 'army.json').read_text(encoding='utf8'))
    if list(bones) != expected['bones']:
        raise ValueError('The new meshes must use the shipped palette order')
    timing = json.loads((ART / 'out/army-timing.json').read_text(encoding='utf8'))
    poses = Poses(rig, raw, timing)
    material = atlas(parts)
    reports = {'parts': {n: a[-1] for n, a in parts.items()}, 'models': {}}
    exported = []
    archives = []
    for kind in KINDS:
        report = reports['models'][kind] = {'triangles': []}
        for lod in ('near', 'far'):
            pieces = assemble(kind, lod, rig, material, parts, bones)
            if lod == 'near':
                report['joints'] = inspect(kind, pieces, poses, bones, timing)
                for name, piece in pieces.items():
                    copy = piece.copy()
                    copy.data = piece.data.copy()
                    copy.name = f'{kind}/{name}'
                    archives.append(copy)
            ob, count = join(pieces, kind+'_'+lod, lod)
            report['triangles'].append(count)
            exported.append(ob)
    for bone in rig.pose.bones:
        bone.matrix_basis.identity()
    bpy.context.view_layer.update()
    bpy.ops.object.select_all(action='DESELECT')
    for ob in [rig, *exported]:
        ob.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(WORK / 'army-trellis.glb'), use_selection=True,
                              export_animations=False, export_yup=True, export_all_influences=False,
                              export_def_bones=False, export_rest_position_armature=True)
    for kind in KINDS:
        collection = bpy.data.collections.new(kind + ' rigid parts')
        bpy.context.scene.collection.children.link(collection)
        collection.hide_viewport = collection.hide_render = True
        for copy in archives:
            if copy.name.startswith(kind+'/'):
                collection.objects.link(copy)
    for ob in exported:
        if ob.name != 'grunt_near':
            ob.hide_set(True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(WORK / 'army-assembly.blend'))
    (WORK / 'assembly.json').write_text(json.dumps(reports, indent=2)+'\n', encoding='utf8')
    print({name: report['triangles'] for name, report in reports['models'].items()}, flush=True)


if __name__ == '__main__':
    run()
