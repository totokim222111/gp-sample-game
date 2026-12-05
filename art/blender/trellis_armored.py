"""Fit dense TRELLIS equipment to the shipped Armored midboss rig."""
import json
from pathlib import Path
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector as V

sys.path.insert(0, str(Path(__file__).resolve().parent))
from boss_mesh import attach
from hero_mesh import Surface
from mini_mesh import soldier
from mini_motion import animate
from trellis_breaker import atlas, export, tile_uv
from trellis_breaker_bake import bake_dense, reduce
from trellis_breaker_checks import inspect
from trellis_hero import bind, bounds, cross_center, place_box, place_limb, reflect
import trellis_armored_touch

ART = Path(__file__).resolve().parents[1]
WORK = ART / 'out/t5a'
SOURCES = ART / 'trellis/armored'
HEIGHT = 2.30
LIMITS = {
    'head': 760, 'chest': 980, 'hammer': 650, 'upperarm': 390, 'forearm': 300,
    'hand': 220, 'thigh': 300, 'shin': 395, 'foot': 250, 'tasset': 82,
}
SWATCHES = {
    'wood': ((107, 87, 67), .79, 0),
    'hide': ((62, 57, 52), .84, .03),
    'edge': ((114, 110, 102), .56, .30),
    'cloth': ((113, 65, 56), .88, 0),
}
F = V((0, -1, 0))


def align_horizontal(points, direction, desired):
    angle = np.arctan2(desired[1], desired[0]) - np.arctan2(direction[1], direction[0])
    return points @ np.asarray(Matrix.Rotation(float(angle), 3, 'Z')).T


def orient(name, path, points):
    if name == 'hammer':
        # Estimate the long axis in the horizontal plane independently of camera yaw.
        _, vectors = np.linalg.eigh(np.cov(points[:, :2].T))
        axis = vectors[:, -1]
        if axis[0] < 0:
            axis = -axis
        return align_horizontal(points, axis, (1, 0))
    if name == 'foot':
        lo, hi = bounds(points)
        height = hi[2] - lo[2]
        ankle = np.median(points[points[:, 2] > lo[2] + height * .73, :2], axis=0)
        sole = np.median(points[points[:, 2] < lo[2] + height * .33, :2], axis=0)
        if np.linalg.norm(sole - ankle) > height * .07:
            return align_horizontal(points, sole - ankle, (0, -1))
    if name == 'hand' and '-r1-' in path.name and np.ptp(points, axis=0)[0] > np.ptp(points, axis=0)[2]:
        return points[:, [2, 1, 0]] * (1, 1, -1)
    if name == 'tasset':
        _, vectors = np.linalg.eigh(np.cov(points.T))
        normal = V(vectors[:, 0])
        if normal.y > 0:
            normal = -normal
        return points @ np.asarray(normal.rotation_difference(F).to_matrix()).T
    return points


def material_regions(name, rgb):
    red, green, blue = rgb.T
    value = rgb @ (.25, .60, .15)
    textile = np.clip((red - green - .032) / .105, 0, 1) if name == 'head' else 0
    oxide = np.clip((red - blue - .025) / .18, 0, 1)
    metal = (.21 + .20 * np.clip((value - .21) / .37, 0, 1)) * (1 - .60 * oxide) * (1 - textile)
    roughness = .60 + .21 * np.maximum(oxide, textile)
    return np.column_stack((.93 + .07 * np.clip(value * 2, 0, 1), roughness, metal))


def reduce_part(points, faces, name, limit):
    return reduce(points, faces, name, limit, 'armored', ('tasset',), .007)


def bake_parts():
    selection = json.loads((SOURCES / 'selection.json').read_text('utf8'))
    for name, limit in LIMITS.items():
        path = SOURCES / 'raw' / f't5a-{name}{selection.get(name, "")}-dense.glb'
        points, faces, uv, maps, report = bake_dense(
            name, path, WORK, limit, orient, material_regions, reduce_part, __file__,
        )
        # Lift the base color for the game's dusk light and retain restrained red
        # oxide and scarf variation. No cool tint is applied to the iron.
        rgb = maps[0].astype(np.float32) / 255
        gray = rgb @ (.25, .60, .15)
        scarf = np.clip((rgb[..., 0] - rgb[..., 1] - .035) / .10, 0, 1) if name == 'head' else 0
        blend = 1.0 if name == 'hand' else .57 * (1 - scarf)
        if not np.isscalar(blend):
            blend = blend[..., None]
        neutral = gray[..., None] * np.array((1.022, 1.0, .971))
        rgb += (neutral - rgb) * blend
        maps[0] = np.rint(np.clip(rgb * 1.19 + .024, 0, 1) * 255).astype(np.uint8)
        yield name, (points, faces, uv, maps, report)


def assemble(sources, rig, bones, material, signal):
    parts = {}
    tiles = {name: i for i, name in enumerate(sources)}
    swatches = {name: i + 12 for i, name in enumerate(SWATCHES)}

    def add(name, kind, points, joint, mirror=False, bright=None):
        _, faces, uv, _, _ = sources[kind]
        if mirror:
            points, faces, uv = reflect(points, faces, uv)
        ob = bind(name, points.tolist(), faces.tolist(), tile_uv(uv, tiles[kind]), rig, material, joint)
        if bright is not None:
            ob.data.materials.append(signal)
            ob.data.polygons.foreach_set('material_index', np.asarray(bright, np.int32))
        parts[name] = ob

    def fitting(name, joint, shell, swatch):
        uv = tile_uv(.018 + .964 * np.asarray(shell.uv), swatches[swatch])
        parts[name] = bind(name, shell.v, shell.f, uv, rig, material, joint)

    def ball(joint, radius, color='hide'):
        shell = Surface()
        shell.oval(bones[joint][0], radius, joint, color, 8, 4)
        fitting('ball_' + joint, joint, shell, color)

    add('head', 'head', place_box(sources['head'][0], (0, -.055, 2.107), (.393, .367, .407)), 'head')
    add('chest', 'chest', place_box(sources['chest'][0], (0, .007, 1.600), (.787, .528, .746)), 'chest')
    ball('head', (.139, .132, .128), 'cloth')
    ball('neck', (.185, .185, .202), 'cloth')
    ball('spine', (.286, .208, .179))

    belt = Surface()
    belt.loft([(0, .015, z, x, y) for z, x, y in
               [(1.186, .301, .218), (1.212, .341, .248), (1.295, .352, .253), (1.320, .320, .228)]],
              'pelvis', 'cloth', 14)
    fitting('sash', 'pelvis', belt, 'cloth')
    buckle = Surface()
    buckle.oval((0, -.24, 1.250), (.061, .021, .052), 'pelvis', 'edge', 10, 4)
    fitting('buckle', 'pelvis', buckle, 'edge')

    for kind, joint, fit in (
        ('upperarm', 'arm', (.388, .358, .73, .09)),
        ('forearm', 'fore', (.198, .185, .82, .09)),
        ('hand', 'hand', (.181, .178, .86, .30)),
        ('thigh', 'leg', (.297, .306, .90, .08)),
        ('shin', 'shin', (.241, .243, .78, .07)),
    ):
        start, end, _ = bones[joint + 'r']
        points = place_limb(sources[kind][0], start, end, *fit)
        for side in ('r', 'l'):
            add(kind + '_' + side, kind, points, joint + side, side == 'l')

    foot = place_box(sources['foot'][0], (0, 0, .120), (.261, .426, .228))
    foot[:, :2] += np.asarray(bones['footr'][0][:2]) - cross_center(foot, .195)
    for side in ('r', 'l'):
        add('foot_' + side, 'foot', foot, 'foot' + side, side == 'l')
        for joint, radius in (
            ('arm', (.127, .130, .132)), ('fore', (.105, .101, .105)),
            ('hand', (.079, .080, .077)), ('leg', (.153, .145, .150)),
            ('shin', (.110, .113, .119)), ('foot', (.103, .102, .108)),
        ):
            ball(joint + side, radius)

    for i in range(2):
        x = bones[f'skirt{i}'][0].x
        plate = place_box(sources['tasset'][0], (0, 0, 0), (.176, .047, .361 + .034*i))
        plate[:, 0] += x + .16 * plate[:, 2]
        plate[:, 1] += -.300 + .23 * plate[:, 2] + .23 * abs(x)
        plate[:, 2] += 1.067 - .015*i
        add(f'tasset_{i}', 'tasset', plate, f'skirt{i}')
        add(f'tasset_{3-i}', 'tasset', plate, f'skirt{3-i}', True)

    grip = bones['toolr'][0]
    hammer_center = grip + F * 1.34
    hammer = place_box(sources['hammer'][0][:, [0, 2, 1]] * (1, -1, 1),
                       hammer_center + V((0, .025, 0)), (1.004, .46, .447))
    centroids = hammer[sources['hammer'][1]].mean(axis=1) - np.asarray(hammer_center)
    bright = (abs(centroids[:, 0]) > .363) & (np.linalg.norm(centroids[:, 1:], axis=1) > .166)
    add('hammer', 'hammer', hammer, 'toolr', bright=bright)
    shaft = Surface()
    shaft.tube([grip + F * t for t in (-.46, -.34, .72, 1.37)], [.047, .059, .053, .048],
               'toolr', 'wood', 10)
    fitting('shaft', 'toolr', shaft, 'wood')
    bands = Surface()
    for t, radius in ((-.435, .055), (-.05, .069), (.13, .063), (1.13, .066)):
        bands.tube([grip + F*t, grip + F*(t+.068)], [radius, radius*.97], 'toolr', 'hide', 10)
    fitting('shaft_bands', 'toolr', bands, 'hide')
    return parts


def seams():
    yield 'neck', '', 'chest', 'neck', ('chest',), ('ball_neck', 'ball_head', 'head'), .25
    yield 'head', '', 'neck', 'head', ('ball_neck',), ('ball_head', 'head'), .23
    yield 'waist', '', 'pelvis', 'spine', ('sash',), ('ball_spine', 'chest'), .35
    for side in ('r', 'l'):
        arm, fore, hand, leg, shin, foot = (bone + side for bone in ('arm', 'fore', 'hand', 'leg', 'shin', 'foot'))
        upper, vambrace, glove, thigh, greave, boot = (
            part + '_' + side for part in ('upperarm', 'forearm', 'hand', 'thigh', 'shin', 'foot')
        )
        yield 'shoulder', side, 'chest', arm, ('chest',), (upper, 'ball_' + arm), .34
        yield 'elbow', side, arm, fore, (upper,), (vambrace, 'ball_' + fore), .24
        yield 'wrist', side, fore, hand, (vambrace,), (glove, 'ball_' + hand), .20
        yield 'hip', side, 'pelvis', leg, ('sash', 'ball_spine'), (thigh, 'ball_' + leg), .30
        yield 'knee', side, leg, shin, (thigh,), (greave, 'ball_' + shin), .26
        yield 'ankle', side, shin, foot, (greave,), (boot, 'ball_' + foot), .19


def main():
    clips = json.loads((WORK / 'clip-timing.json').read_text('utf8'))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = 60
    scene.frame_start = 0
    sources = dict(bake_parts())
    material, signal = atlas(sources, SWATCHES, 'Armored plate', 'Armored')
    signal.name = 'Field signal'
    bones, *_ = soldier('armored', {'height': HEIGHT})
    rig, bones = attach('armored', bones, [], (material, signal))
    rig['miniTiming'] = json.dumps(clips)
    animate(rig, bones, 'armored', clips, HEIGHT)
    parts = assemble(sources, rig, bones, material, signal)
    touch = getattr(trellis_armored_touch, 'apply', None)
    if touch:
        touch(rig, parts, material, signal)
    joints = inspect(rig, parts, clips, checks=seams(), tassets=False)
    joints['maxGapMeters'] = max(seam['gapMeters'] for clip in joints['byClip'].values() for seam in clip.values())
    report = {'parts': {name: data[-1] for name, data in sources.items()}, 'joints': joints}
    (WORK / 'measurements.json').write_text(json.dumps(report, indent=2), encoding='utf8')
    if joints['maxGapMeters'] > .005:
        raise ValueError(f"An armor seam opened {joints['maxGapMeters']:.5f} m")
    export(rig, parts, WORK, 'armored', 'Armored armor')


if __name__ == '__main__':
    main()
