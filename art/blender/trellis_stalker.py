"""Assemble the Twinblade Stalker on its existing rig and keep the animated coat."""
import json
from pathlib import Path
import sys

import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from army_atlas import TILE as CLASSIC_TILE
from boss_mesh import human
from boss_motion import animate
from hero_mesh import Surface
from trellis_breaker import atlas, export, tile_uv
from trellis_breaker_checks import inspect, render, seams
from trellis_hero import bind, bounds, cross_center, place_box, place_limb, reflect
from trellis_stalker_bake import WORK, bake_parts
import trellis_stalker_touch

V = Vector
SWATCHES = {
    'hide': ((58, 44, 39), .81, 0),
    'cloth': ((46, 45, 47), .87, 0),
    'band': ((70, 32, 29), .85, 0),
}


def keep_cloth(rig, material):
    # The kit's soot panels are the waist tails and cape. Some front tails
    # are leg-driven in the classic model, while the others use the coat bones.
    parts = {}
    for ob in list(rig.children):
        if not any(group.name.startswith('coat') for group in ob.vertex_groups):
            bpy.data.objects.remove(ob, do_unlink=True)
            continue
        mesh = ob.data
        mesh.calc_loop_triangles()
        source = mesh.uv_layers.active.data
        owners = [tuple(ob.vertex_groups[g.group].name for g in v.groups if g.weight > .999)
                  for v in mesh.vertices]
        cloth = {}
        for tri in mesh.loop_triangles:
            owner, *other = [owners[i] for i in tri.vertices]
            if len(owner) != 1 or any(o != owner for o in other):
                continue
            owner, = owner
            if not owner.startswith(('coat', 'leg')):
                continue
            uv = np.array([source[i].uv[:] for i in tri.loops]) * 4
            col, row = np.floor(uv.mean(axis=0)).astype(int)
            if col + 4 * row != CLASSIC_TILE['soot']:
                continue
            faces, coords = cloth.setdefault(owner, ([], []))
            faces.append(tri.vertices[:])
            coords.extend(uv - (col, row))
        for owner, (faces, coords) in cloth.items():
            ids, inverse = np.unique(faces, return_inverse=True)
            points = [mesh.vertices[i].co[:] for i in ids]
            uv = np.asarray(coords)
            # Pick the oxblood fabric for the central strip and inner tails.
            tile = 14 if owner in ('coat2', 'coat3') else 13
            name = 'cloth_' + owner
            parts[name] = bind(name, points, inverse.reshape(-1, 3).tolist(),
                               tile_uv(uv, tile), rig, material, owner)
        bpy.data.objects.remove(ob, do_unlink=True)
    if sum(name.startswith('cloth_coat') for name in parts) != 6:
        raise ValueError('Missing animated coat panels from the classic model')
    return parts


def fit_sabre(source, grip, tip):
    # The straight part of the scanned hilt lies along X. Place the grip first,
    # then splay the blade to meet the existing tip landmark.
    low, high = bounds(source)
    span = high[0] - low[0]
    grip_x = low[0] + .073 * span
    grip_y, grip_z = np.median(source[np.abs(source[:, 0] - grip_x) < .026, 1:], axis=0)
    source_tip = source[np.argmax(source[:, 0])]
    t = (source[:, 0] - grip_x) / (source_tip[0] - grip_x)
    curve = np.maximum(0, t) ** 2
    width = 2.46 * (source[:, 2] - grip_z - (source_tip[2] - grip_z) * curve)
    thickness = -1.45 * (source[:, 1] - grip_y - (source_tip[1] - grip_y) * curve)
    dx, dy, dz = tip - grip
    # Roll the blade face into the gameplay camera's view around the grip-tip line.
    points = np.asarray(grip) + np.column_stack((dx * curve + .89 * thickness + .46 * width,
                                                 dy * t, dz * curve - .46 * thickness + .89 * width))
    return points, t


def assemble(source, rig, bones, material, signal, cloth):
    parts = {}

    def put(name, kind, points, owner, mirror=False, mark=None):
        _, faces, uv, _, _ = source[kind]
        if mirror:
            points, faces, uv = reflect(points, faces, uv)
        ob = bind(name, points.tolist(), faces.tolist(), tile_uv(uv, list(source).index(kind)),
                  rig, material, owner)
        ob.modifiers[0].name = 'Stalker skeleton'
        parts[name] = ob
        if mark is not None:
            ob.data.materials.append(signal)
            ob.data.polygons.foreach_set('material_index', np.asarray(mark, np.int32))
        ob.data.validate(clean_customdata=False)

    head = place_box(source['head'][0], (0, -.047, 2.116), (.324, .348, .390))
    centers = head[source['head'][1]].mean(axis=1)
    eye = (abs(centers[:, 2] - 2.128) < .014) & (centers[:, 1] < -.144)
    eye &= (abs(centers[:, 0]) > .033) & (abs(centers[:, 0]) < .100)
    put('head', 'head', head, 'head', mark=eye)
    for name, center, size, owner in (
        ('chest', (0, -.004, 1.780), (.488, .319, .395), 'chest'),
        ('abdomen', (0, .024, 1.543), (.397, .305, .290), 'spine'),
        ('pelvis', (0, .017, 1.372), (.408, .309, .234), 'pelvis'),
    ):
        put(name, name, place_box(source[name][0], center, size), owner)

    shoulder = bones['armr'][0] + V((-.030, -.012, .063))
    pauldron = place_box(source['shoulder'][0], shoulder, (.240, .252, .173))
    for side in ('r', 'l'):
        put('shoulder_' + side, 'shoulder', pauldron, 'arm' + side, mirror=side == 'l')

    for name, (bone, *fit) in {
        'upperarm': ('arm', .188, .191, .87, .08),
        'forearm': ('fore', .172, .174, .86, .07),
        'thigh': ('leg', .226, .235, .89, .09),
        'shin': ('shin', .208, .216, .89, .09),
    }.items():
        start, end, _ = bones[bone + 'r']
        points = place_limb(source[name][0], start, end, *fit)
        for side in ('r', 'l'):
            put(name + '_' + side, name, points, bone + side, mirror=side == 'l')
    wrist, grip, tip = (bones[n][0] for n in ('handr', 'toolr', 'tipr'))
    hand = place_limb(source['hand'][0], wrist, grip, .156, .172, .86, .31)
    foot = place_box(source['foot'][0], (0, 0, .107), (.180, .356, .205))
    ankle = bones['footr'][0]
    foot[:, :2] += np.array(ankle[:2]) - cross_center(foot, .153)
    sabre, fraction = fit_sabre(source['sabre'][0], grip, tip)
    signal_faces = fraction[source['sabre'][1]].mean(axis=1) > .77
    for side in ('r', 'l'):
        mirror = side == 'l'
        put('hand_' + side, 'hand', hand, 'hand' + side, mirror=mirror)
        put('foot_' + side, 'foot', foot, 'foot' + side, mirror=mirror)
        put('sabre_' + side, 'sabre', sabre, 'tool' + side, mirror=mirror, mark=signal_faces)

    for name, radius in (
        ('neck', (.110, .115, .109)), ('spine', (.140, .118, .135)), ('chest', (.141, .117, .129)),
        ('arm', (.088, .084, .087)), ('fore', (.076, .076, .076)), ('hand', (.067, .067, .067)),
        ('leg', (.101, .106, .110)), ('shin', (.092, .096, .093)), ('foot', (.072, .074, .074)),
    ):
        for joint in (name,) if name in bones else (name + 'r', name + 'l'):
            shell = Surface()
            shell.oval(bones[joint][0], radius, joint, 'hide', 10, 6)
            part = 'ball_' + joint
            uv = tile_uv(.018 + .964 * np.asarray(shell.uv), 12)
            parts[part] = bind(part, shell.v, shell.f, uv, rig, material, joint)
            parts[part].modifiers[0].name = 'Stalker skeleton'
    for ob in cloth.values():
        ob.modifiers[0].name = 'Stalker skeleton'
    return parts | cloth


def stalker_seams():
    for group, side, a, b, proximal, distal, radius in seams():
        if group == 'hip':
            proximal = ('pelvis',)
        elif (group, side) == ('waist', 'lower'):
            proximal = ('pelvis',)
        yield group, side, a, b, proximal, distal, radius * .59


def main():
    settings = json.loads((WORK / 'rig.json').read_text('utf8'))
    clips = settings['clips']
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = 60
    scene.frame_start = 0
    sources = bake_parts()
    material, signal = atlas(sources, SWATCHES, 'Stalker leather and chainmail', 'Stalker')
    rig, bones = human('stalker', (material, signal), settings['height'])
    cloth = keep_cloth(rig, material)
    animate(rig, bones, 'stalker', clips)
    rig['bossTiming'] = json.dumps(clips)
    parts = assemble(sources, rig, bones, material, signal, cloth)
    touch = getattr(trellis_stalker_touch, 'apply', None)
    if touch:
        touch(rig, parts, material, signal)
    checks = tuple(stalker_seams())
    review = inspect(rig, parts, clips, checks, tassets=False)
    review['maxGapMeters'] = max(seam['gapMeters'] for clip in review['byClip'].values() for seam in clip.values())
    if review['maxGapMeters'] > .005:
        raise ValueError(f"An armor seam opened {review['maxGapMeters']:.5f} m")
    report = {'parts': {name: data[-1] for name, data in sources.items()}, 'joints': review,
              'clothTriangles': sum(len(ob.data.polygons) for ob in cloth.values()),
              'clothBones': sorted(ob['joint'] for ob in cloth.values())}
    (WORK / 'measurements.json').write_text(json.dumps(report, indent=2), encoding='utf8')
    if '--studio' in sys.argv:
        render(rig, parts, review, WORK, checks, .55, {'waist': {'chest', 'abdomen', 'pelvis'}})
        for ob in tuple(scene.objects):
            if ob.type in ('LIGHT', 'CAMERA'):
                bpy.data.objects.remove(ob, do_unlink=True)
    export(rig, parts, WORK, 'stalker', 'Twinblade Stalker')


if __name__ == '__main__':
    main()
