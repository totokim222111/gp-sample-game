"""Fit the armored Behemoth to its existing quadruped skeleton."""
import json
from math import cos, pi, sin, tau
from pathlib import Path
import sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
from boss_beast import animal
from boss_motion import animate
from army_atlas import relief
from hero_mesh import Surface
from trellis_behemoth_bake import WORK, bake_parts
from trellis_breaker import atlas, export, tile_uv
from trellis_hero import bind, bounds, cross_center, place_box, place_limb, reflect
import trellis_behemoth_touch

V = Vector
STEEL, CARDS, TRIM = 13, 14, 15
HORN = np.array(((.48, -2.15, 2.05), (.78, -2.27, 2.01), (1.01, -2.50, 2.05),
                 (1.14, -2.80, 2.18), (1.16, -3.09, 2.43), (1.09, -3.31, 2.69), (.99, -3.42, 2.91)))


def atlas_materials(sources):
    n = 512
    v, u = (np.mgrid[:n, :n] + .5) / n
    grain = .92 + .043 * np.sin(124 * u + 20 * np.cos(15 * v)) * np.sin(87 * v + 31 * u)
    grain += .024 * np.sin(605 * u + 795 * v)
    lanes = np.minimum((u * 4).astype(int), 3)
    trim = np.array(((93, 48, 43), (49, 59, 62), (91, 63, 44), (181, 103, 50)))[lanes]
    fibers = .80 + .13 * np.sin(240 * u + 5 * np.sin(13 * v)) + .05 * np.sin(1300 * u + 40 * v)
    # Keep transparent texels dark. This gives the strand edges color at lower mips.
    alpha = np.zeros((n, n), np.float32)
    rng = np.random.default_rng(6842)
    for root in np.linspace(.09, .91, 52):
        length = rng.uniform(.58, .98) - .30 * (abs(root - .52) / .48) ** 1.4
        tip = .53 + (root - .53) * rng.uniform(.1, .48)
        t = np.minimum(1, v / length)
        curve = root + (tip - root) * t ** 1.4 + .04 * np.sin(t * pi)
        width = rng.uniform(.013, .033) * (1.02 - t) ** .62
        strand = np.exp(-((u - curve) / width) ** 2) * (v < length)
        alpha = np.maximum(alpha, strand)

    def packed(color, tone, roughness, metal, normals=None):
        rgb = np.clip(color * tone[:, :, None], 0, 255)
        neutral = np.broadcast_to((128, 128, 255), rgb.shape) if normals is None else normals
        orm = np.broadcast_to((244, roughness, metal), rgb.shape)
        return None, None, None, np.stack((rgb, neutral, orm)).astype(np.uint8), None

    height, worn = relief('iron', u, v)
    dy, dx = np.gradient(height)
    normal = np.stack((-dx * n, -dy * n, np.ones_like(dx)), axis=-1)
    normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
    armor_tiles = {}
    for name, (points, faces, uv, maps, report) in sources.items():
        if name != 'horn':
            maps = maps.copy()
            color = maps[0] / 255
            red, green, blue = np.moveaxis(color, -1, 0)
            steel = np.clip((.12 - (red - blue)) / .11, 0, 1) * np.clip((.09 - (red - green)) / .10, 0, 1)
            color *= 1 + steel[:, :, None] * np.array((-.09, -.01, .11))
            maps[0] = np.rint(np.clip(color, 0, 1) * 255).astype(np.uint8)
            maps[2, :, :, 2] = np.rint(maps[2, :, :, 2] * .83).astype(np.uint8)
        armor_tiles[name] = points, faces, uv, maps, report
    material, signal = atlas({
        **armor_tiles,
        'steel': packed(np.array((72, 79, 87)), grain * worn, 148, 86, (normal * .5 + .5) * 255),
        'cards': packed(np.array((64, 58, 54)), fibers, 209, 0),
        'trim': packed(trim, grain, 207, 0),
    }, {}, 'Behemoth plate and harness', 'T4C-Behemoth')
    fur = material.copy()
    fur.name = 'Behemoth fur cards'
    texture = bpy.data.images['T4C-Behemoth-color']
    values = np.empty(2048 * 2048 * 4, np.float32)
    texture.pixels.foreach_get(values)
    values.reshape(2048, 2048, 4)[1536:, 1024:1536, 3] = alpha
    texture.pixels.foreach_set(values)
    texture.pack()
    nodes = fur.node_tree.nodes
    color = next(n for n in nodes if n.type == 'TEX_IMAGE' and n.image == texture)
    cutoff = nodes.new('ShaderNodeMath')
    cutoff.operation = 'GREATER_THAN'
    cutoff.inputs[1].default_value = .35
    fur.node_tree.links.new(color.outputs['Alpha'], cutoff.inputs[0])
    fur.node_tree.links.new(cutoff.outputs[0], nodes['Principled BSDF'].inputs['Alpha'])
    return material, signal, fur


def fit_horn(points):
    # Use the dense surface's radial profile with the old attack silhouette
    # and exact tip location. The width at the two ends identifies the socket.
    axis = np.linalg.eigh(np.cov(points.T))[1][:, -1]
    along = points @ axis
    low, high = along.min(), along.max()
    span = high - low
    end_sets = (points[along < low + .14 * span], points[along > high - .14 * span])
    if np.var(end_sets[0], axis=0).sum() < np.var(end_sets[1], axis=0).sum():
        along *= -1
        axis *= -1
        low, high = -high, -low
    t = (along - low) / (high - low)
    right = np.cross(axis, (0, 0, 1))
    right /= np.linalg.norm(right)
    up = np.cross(right, axis)
    centers, sampled = [], []
    for level in np.linspace(0, 1, 21):
        region = np.argsort(abs(t - level))[:max(8, len(t) // 22)]
        centers.append(np.quantile(points[region], (.10, .90), axis=0).mean(axis=0))
        sampled.append(float(np.mean(t[region])))
    center = np.column_stack([np.interp(t, sampled, c) for c in np.array(centers).T])
    radial = (points - center) @ np.array((right, up)).T
    root_radius = np.quantile(np.linalg.norm(radial[t < .25], axis=1), .94)
    radial *= .247 / root_radius
    length = np.r_[0, np.cumsum(np.linalg.norm(np.diff(HORN, axis=0), axis=1))]
    stations = length / length[-1]
    spine = np.column_stack([np.interp(t, stations, p) for p in HORN.T])
    tangents = np.gradient(HORN, axis=0)
    tangent = np.column_stack([np.interp(t, stations, a) for a in tangents.T])
    side = np.cross(tangent, (0, 0, 1))
    side /= np.linalg.norm(side, axis=1)[:, None]
    vertical = np.cross(side, tangent)
    vertical /= np.linalg.norm(vertical, axis=1)[:, None]
    feather = np.clip((1 - t) / .06, 0, 1)
    return spine + feather[:, None] * (side * radial[:, :1] + vertical * radial[:, 1:])


def attach_surface(name, surface, rig, material, weights, tile):
    uv = tile_uv(.025 + .95 * np.asarray(surface.uv), tile)
    return bind(name, surface.v, surface.f, uv, rig, material, weights)


def sockets(rig, bones, material):
    parts = {}

    def ball(joint, sizes):
        shell = Surface()
        shell.oval(bones[joint][0], sizes, joint, 'hide', 12, 4)
        name = 'ball_' + joint
        parts[name] = attach_surface(name, shell, rig, material, joint, STEEL)

    for joint, radii in (
        ('head', (.62, .32, .50)), ('neck', (.83, .54, .75)),
        ('chest', (.95, .64, .86)), ('spine', (.89, .61, .74)), ('tail0', (.22, .21, .21)),
    ):
        ball(joint, radii)
    for side in ('l', 'r'):
        for end in ('front', 'rear'):
            suffix = end + side
            fore = end == 'front'
            ball('upper' + suffix, (.36, .43, .37) if fore else (.35, .43, .34))
            ball('lower' + suffix, (.285, .30, .289) if fore else (.261, .283, .269))
            ball('ankle' + suffix, (.209, .215, .215))
            ball('hoof' + suffix, (.165, .17, .159))
    return parts


def bridges(rig, bones, material):
    parts = {}
    angles = np.linspace(0, tau, 20, endpoint=False)[::-1]
    for name, bone, profile in (
        ('head_lining', 'head', ((-2.59, 1.54, .08, .08), (-2.45, 1.60, .32, .22),
                                 (-2.25, 1.72, .50, .30), (-2.04, 1.83, .55, .37),
                                 (-1.84, 1.87, .52, .40), (-1.76, 1.89, .01, .01))),
        ('neck_lining', 'neck', ((-2.27, 1.77, .01, .01), (-2.13, 1.81, .49, .34),
                                 (-1.92, 1.86, .60, .43), (-1.73, 1.92, .67, .49),
                                 (-1.44, 1.99, .72, .60), (-1.22, 2.03, .01, .01))),
    ):
        shell = Surface()
        rows = [[(w * cos(a), y, z + h * sin(a)) for a in angles] for y, z, w, h in profile]
        shell.rings(rows, bone, 'iron')
        parts[name] = attach_surface(name, shell, rig, material, bone, STEEL)
    jaw = Surface()
    jaw.oval((0, -2.65, 1.31), (.268, .305, .105), 'jaw', 'iron', 14, 5)
    parts['mandible'] = attach_surface('mandible', jaw, rig, material, 'jaw', STEEL)

    for name, bone, center, ranges in (
        ('neck_lames', 'neck', (0, -1.48, 2.00), ((.74, .66), (.83, .75))),
        ('front_lames', 'chest', (0, -.43, 2.01), ((1.012, 1.05), (1.055, .99))),
        ('rear_lames', 'spine', (0, .94, 1.84), ((.893, .80), (.932, .79))),
    ):
        shell = Surface()
        for i, (w, h) in enumerate(ranges):
            rows = []
            for j, (y, lift) in enumerate(((-.29, -.055), (-.22, .018), (.015, .038), (.095, -.04))):
                row = []
                for a in np.linspace(-.38, pi + .38, 27)[::-1]:
                    scallop = .062 * cos(a * 6) if j > 1 else 0
                    row.append((center[0] + (w + lift) * cos(a),
                                center[1] + i * .19 + y + scallop + .07 * sin(a),
                                center[2] + (h + lift) * sin(a)))
                rows.append(row)
            shell.rings(rows, bone, 'iron', closed=False)
        parts[name] = attach_surface(name, shell, rig, material, bone, STEEL)

    for side in ('l', 'r'):
        for end in ('front', 'rear'):
            name = end + side
            bone = 'ankle' + name
            p, q, _ = bones[bone]
            shell = Surface()
            delta = p - q
            points = [q + delta * t for t in (-.13, -.04, .21, .27, .48, .63, .83)]
            shell.tube(points, [.156, .184, .173, .197, .180, .152, .128], bone, 'iron', 14, flat=1.02)
            part = 'pastern_' + name
            parts[part] = attach_surface(part, shell, rig, material, bone, STEEL)
    return parts


def assemble(sources, rig, bones, material, signal):
    parts = {}
    tiles = {name: i for i, name in enumerate(sources)}

    def put(name, kind, points, joint, mirror=False):
        _, faces, uv, _, _ = sources[kind]
        if mirror:
            points, faces, uv = reflect(points, faces, uv)
        parts[name] = bind(name, points.tolist(), faces.tolist(), tile_uv(uv, tiles[kind]), rig, material, joint)

    for name, center, size, joint in (
        ('head', (0, -2.42, 1.825), (1.37, 1.32, 1.24), 'head'),
        ('neck', (0, -1.60, 1.98), (1.68, 1.20, 1.60), 'neck'),
        ('chest', (0, -.85, 2.06), (2.18, 1.93, 2.13), 'chest'),
        ('barrel', (0, .46, 1.93), (2.06, 2.03, 1.92), 'spine'),
        ('rump', (0, 1.92, 1.82), (1.85, 2.08, 1.72), 'pelvis'),
    ):
        put(name, name, place_box(sources[name][0], center, size), joint)

    for kind, joint, width, depth, top, bottom in (
        ('foreupper', 'upperfront', .93, 1.00, .84, .12),
        ('forelower', 'lowerfront', .65, .70, .86, .09),
        ('hindupper', 'upperrear', .88, 1.00, .83, .13),
        ('hindlower', 'lowerrear', .61, .65, .87, .09),
    ):
        start, end, _ = bones[joint + 'l']
        points = place_limb(sources[kind][0], start, end, width, depth, top, bottom)
        for side in ('l', 'r'):
            put(kind + '_' + side, kind, points, joint + side, side == 'r')

    for kind, joint, size in (
        ('forefoot', 'hooffront', (.49, .60, .40)),
        ('hindfoot', 'hoofrear', (.46, .54, .43)),
    ):
        pivot = bones[joint + 'l'][0]
        points = place_box(sources[kind][0], (*pivot[:2], size[2] / 2 + .025), size)
        points[:, :2] += np.array(pivot[:2]) - cross_center(points, .34)
        for side in ('l', 'r'):
            put(kind + '_' + side, kind, points, joint + side, side == 'r')

    horn = fit_horn(sources['horn'][0])
    for side in ('l', 'r'):
        put('horn_' + side, 'horn', horn, 'head', side == 'r')
    root, next_tail, _ = bones['tail0']
    points = place_limb(sources['tail'][0], root, root.lerp(next_tail, .86), .33, .36, .88, .08)
    put('tail_root', 'tail', points, 'tail0')

    # The emissive eyes use the same Signal slot as the other two bosses.
    ob = parts['head']
    vertices = [v.co for v in ob.data.vertices]
    tree = BVHTree.FromPolygons(vertices, [p.vertices[:] for p in ob.data.polygons])
    for side, sign in (('l', 1), ('r', -1)):
        hit, _, _, _ = tree.ray_cast(V((sign * 1.5, -2.651, 1.77)), V((-sign, 0, 0)))
        if hit is None:
            raise ValueError('Head does not cover the eye line')
        eye = Surface()
        eye.oval(hit + V((sign * .003, 0, 0)), (.015, .068, .026), 'head', 'paint', 10, 4)
        uv = np.asarray(eye.uv) * (.170, .85) + (.785, .07)
        parts['eye_' + side] = bind('eye_' + side, eye.v, eye.f, tile_uv(uv, TRIM), rig, signal, 'head')
    return parts | sockets(rig, bones, material) | bridges(rig, bones, material)


def accessories(rig, bones, material, fur, parts):
    supports = {}
    for i in range(2):
        joint = 'standard' + str(i)
        p, top, _ = bones[joint]
        s = i * 2 - 1
        for item in ('pole', 'flag'):
            panel = Surface()
            if item == 'pole':
                panel.tube([p, top], [.042, .035], joint, 'wood', 10)
                band = 2
            else:
                rows = [[top + V((.08 * sin(6 * t + v) + s * .12 * t, .88 * t,
                                  -v * (.44 - .17 * t) - .18 * t - .13 * t**7 * (.5 + .5 * cos(15 * v))))
                         for v in np.linspace(0, 1, 6)] for t in np.linspace(0, 1, 11)]
                panel.rings(rows, joint, 'band', closed=False)
                band = i
            name = item + '_' + str(i)
            uv = np.asarray(panel.uv) * (.185, .94) + (.25 * band + .032, .03)
            supports[name] = bind(name, panel.v, panel.f, tile_uv(uv, TRIM), rig, material, joint)

    tail_skin = Surface()
    for i in range(4):
        joint = 'tail' + str(i)
        a, b, _ = bones[joint]
        if i == 0:
            a = a.lerp(b, .48)
        radius = .100 - i * .014
        points = [a.lerp(b, t) for t in (0, .30, .68, 1)]

        def weights(point):
            t = (point - a).dot(b - a) / (b - a).length_squared
            share = .5 * min(1, max(0, (t - .44) / .56))
            return {joint: 1 - share, 'tail' + str(min(i + 1, 3)): share} if i < 3 else {'tail3': 1}

        tail_skin.tube(points, (radius, radius * .97, radius * .89, radius * .86), weights, 'hide', 12)
    uv = np.asarray(tail_skin.uv) * (.185, .94) + (.53, .03)
    supports['tail_hide'] = bind('tail_hide', tail_skin.v, tail_skin.f, tile_uv(uv, TRIM), rig,
                                 fur, tail_skin.weights)

    cards = Surface()
    rng = np.random.default_rng(815)

    def ribbon(root, tip, across, width, start_weights, end_weights):
        rows = []
        for t in (0, .35, .70, 1):
            center = root.lerp(tip, t) + V((0, 0, sin(t * pi) * .075))
            weights = {n: (1 - t) * start_weights.get(n, 0) + t * end_weights.get(n, 0)
                       for n in start_weights.keys() | end_weights.keys()}
            rows.append([cards.vert(center + across * side * width * (1 - .25 * t), weights) for side in (-1, 1)])
        for i in range(3):
            a, b = rows[i]
            c, d = rows[i + 1]
            cards.f.append([a, b, d, c])
            cards.uv.extend([(0, i / 3), (1, i / 3), (1, (i + 1) / 3), (0, (i + 1) / 3)])

    trees = {}
    for name in ('neck', 'chest', 'barrel'):
        mesh = parts[name].data
        trees[name] = BVHTree.FromPolygons([v.co for v in mesh.vertices], [p.vertices[:] for p in mesh.polygons])
    for i in range(111):
        y = -1.78 + (i % 28) * .082 + rng.uniform(-.033, .033)
        x = rng.uniform(-.59, .59) * (.60 + .39 * sin((y + 1.8) / 2.32 * pi))
        hits = [(tree.ray_cast(V((x, y, 4.2)), V((0, 0, -1)))[0], joint)
                for joint, tree in trees.items()]
        surface_hits = [(point, name) for point, name in hits if point is not None]
        if not surface_hits:
            continue
        hit, name = max(surface_hits, key=lambda h: h[0].z)
        joint = 'spine' if name == 'barrel' else name
        ruff = ('ruffl' if x > 0 else 'ruffr') + str(i % 2)
        motion = .51 if y < -1.08 else .20
        root = hit - V((0, 0, .047))
        tip = root + V((x * .36, rng.uniform(.19, .35), rng.uniform(.17, .36)))
        axis = (tip - root).normalized()
        tangent = axis.cross(V((1, 0, 0))).normalized()
        arc = rng.uniform(0, tau)
        across = tangent * cos(arc) + axis.cross(tangent) * sin(arc)
        ribbon(root, tip, across, rng.uniform(.074, .139),
               {joint: 1}, {joint: 1 - motion, ruff: motion})

    a, tip, _ = bones['tail3']
    axis = (tip - a).normalized()
    cross = axis.cross(V((0, 1, 0))).normalized()
    binormal = axis.cross(cross)
    for i in range(22):
        angle = i * tau / 22
        radius = cross * cos(angle) + binormal * sin(angle)
        root = a.lerp(tip, rng.uniform(.02, .45)) + radius * .045
        end = tip + axis * rng.uniform(.16, .27) + radius * rng.uniform(.024, .08)
        ribbon(root, end, axis.cross(radius), .082, {'tail2': .27, 'tail3': .73}, {'tail3': 1})
    supports['fur_cards'] = attach_surface('fur_cards', cards, rig, fur, cards.weights, CARDS)
    return supports


def main():
    from trellis_behemoth_checks import inspect_behemoth, render

    settings = json.loads((WORK / 'clip-timing.json').read_text('utf8'))
    clips = settings['clips']
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = 60
    scene.frame_start = 0
    sources = bake_parts()
    material, signal, fur = atlas_materials(sources)
    rig, bones = animal((material, signal))
    for mesh in list(rig.children):
        bpy.data.objects.remove(mesh, do_unlink=True)
    animate(rig, bones, 'behemoth', clips)
    rig['bossTiming'] = json.dumps(clips)
    rigid = assemble(sources, rig, bones, material, signal)
    secondary = accessories(rig, bones, material, fur, rigid)
    parts = rigid | secondary
    touch = getattr(trellis_behemoth_touch, 'apply', None)
    if touch:
        touch(rig, parts, material, signal)
    review = inspect_behemoth(rig, {name: parts[name] for name in rigid}, clips)
    body_length = max(v.co.y for v in parts['rump'].data.vertices) - min(v.co.y for v in parts['head'].data.vertices)
    report = {'parts': {name: data[-1] for name, data in sources.items()}, 'joints': review,
              'restBodyLengthMeters': round(body_length, 3),
              'secondaryTriangles': {name: sum(len(p.vertices) - 2 for p in ob.data.polygons)
                                     for name, ob in secondary.items()}}
    (WORK / 'measurements.json').write_text(json.dumps(report, indent=2), encoding='utf8')
    if review['maxGapMeters'] > .010:
        raise ValueError(f"An exposed armor seam opened {review['maxGapMeters']:.5f} m")
    if '--studio' in sys.argv:
        render(rig, parts, review)
        for ob in tuple(scene.objects):
            if ob.type in ('LIGHT', 'CAMERA'):
                bpy.data.objects.remove(ob, do_unlink=True)
    export(rig, parts, WORK, 'behemoth', 'Behemoth armor and harness')


if __name__ == '__main__':
    main()
