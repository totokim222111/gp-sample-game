"""Stalker-specific source orientation and atlas material response."""
import json
from pathlib import Path

import numpy as np

from trellis_breaker_bake import bake_dense, material_regions, reduce, remove_floor, unit

ART = Path(__file__).resolve().parents[1]
RAW = ART / 'trellis/stalker/raw'
WORK = ART / 'out/t4b'
LIMITS = {
    'head': 3200, 'chest': 2800, 'abdomen': 1300, 'pelvis': 1700, 'shoulder': 1100,
    'upperarm': 875, 'forearm': 1100, 'hand': 1300, 'thigh': 875, 'shin': 1050,
    'foot': 1000, 'sabre': 1800,
}


def clean_source(points, faces, colors, name):
    points, faces, colors = remove_floor(points, faces, colors)
    x, y, z = points.T
    if name == 'foot':
        # The scan duplicated the tied cuff beside the boot.
        keep = ~((x > -.07) & (z > .12))
    elif name == 'abdomen':
        keep = z < .185
    elif name == 'pelvis':
        keep = (z < .237) & (abs(y) < .27)
    elif name == 'shoulder':
        # Leave the cupped plate and rolled rim. The attached strap trails
        # past the arm pivot in the scan and crosses the torso at full flex.
        keep = z > -.085
    else:
        return points, faces, colors
    used, inverse = np.unique(faces[keep[faces].all(axis=1)], return_inverse=True)
    return points[used], inverse.reshape(-1, 3), colors[used]


def orient(name, _path, points):
    if name in ('upperarm', 'forearm', 'thigh'):
        return points[:, [2, 1, 0]] * (-1, 1, 1)
    if name == 'shin':
        return points[:, [2, 0, 1]] * (-1, -1, 1)
    if name == 'hand':
        up = unit(np.array((.36, .10, -.93)))
        right = unit(np.cross((0, -1, 0), up)) * -1
        return points @ np.array((right, np.cross(up, right), up)).T
    if name == 'foot':
        return points[:, [1, 0, 2]] * (1, -1, 1)
    if name == 'sabre':
        # Straighten the grip in the scan plane before measuring the blade.
        return points @ np.array(((.926, 0, .377), (0, 1, 0), (-.377, 0, .926))).T
    return points


def regions(name, rgb):
    orm = material_regions(name, rgb)
    # Bone and charcoal should stay diffuse. Steel keeps its edge in dusk lighting.
    metal_response = {'head': 0, 'foot': .12, 'hand': .15, 'thigh': .18, 'sabre': .84}
    orm[:, 2] *= metal_response.get(name, .60)
    if name == 'sabre':
        orm[:, 1] -= .09 * orm[:, 2]
    return orm


def reduce_stalker(points, faces, name, limit):
    # The pauldron scan has an open rim. The filled shell seals it before
    # decimation. Use smaller voxels on the thin sabre edge.
    return reduce(points, faces, name, limit, unwrap_name='stalker',
                  voxel_parts=('abdomen', 'sabre'), voxel_size=.003 if name == 'sabre' else .009)


def bake_parts():
    selection = json.loads((RAW.parent / 'selection.json').read_text('utf8'))
    return {
        name: bake_dense(name, RAW / f"t4b-{name}{selection.get(name, '')}-dense.glb", WORK,
                         limit, orient, regions, reduce_stalker, __file__, clean_source)
        for name, limit in LIMITS.items()
    }
