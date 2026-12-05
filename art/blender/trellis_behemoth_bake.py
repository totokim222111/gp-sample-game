"""Reduce the original reconstructions and bake the Behemoth's packed maps."""
import json
from pathlib import Path

import numpy as np

from trellis_breaker_bake import bake_dense, material_regions, reduce

ART = Path(__file__).resolve().parents[1]
RAW = ART / 'trellis/behemoth/raw'
WORK = ART / 'out/t4c'
LIMITS = {
    'head': 2440, 'neck': 1320, 'chest': 2100, 'barrel': 2250, 'rump': 1620, 'tail': 480,
    'foreupper': 1080, 'forelower': 1040, 'forefoot': 820,
    'hindupper': 1080, 'hindlower': 1040, 'hindfoot': 820, 'horn': 1040,
}
AXIAL = ('head', 'neck', 'chest', 'barrel', 'rump')
LIMBS = ('foreupper', 'forelower', 'hindupper', 'hindlower', 'tail')
FEET = ('forefoot', 'hindfoot')


def orient(name, _path, points):
    sample = points[::max(1, len(points) // 18000)]
    if name in AXIAL or name in FEET:
        axis = np.linalg.eigh(np.cov(sample[:, :2].T))[1][:, -1]
        if axis[0] < 0:
            axis *= -1
        if name in FEET:
            sole = sample[sample[:, 2] < np.quantile(sample[:, 2], .18), :2]
            cuff = sample[sample[:, 2] > np.quantile(sample[:, 2], .72), :2]
            toe_to_heel = np.median(cuff, axis=0) - np.median(sole, axis=0)
            if np.linalg.norm(toe_to_heel) > .05:
                # The sole reaches ahead of the cuff. This keeps the cloven
                # tips forward even if the reconstruction is turned sideways.
                axis = toe_to_heel / np.linalg.norm(toe_to_heel)
        if name in ('head', 'neck', 'rump'):
            along = sample[:, :2] @ axis
            low, high = np.quantile(along, (.23, .77))
            ends = (sample[along < low, 2], sample[along > high, 2])
            heights = [np.ptp(np.quantile(end, (.05, .95))) for end in ends]
            if (heights[0] > heights[1]) != (name == 'rump'):
                axis *= -1
        x, y = axis
        return points @ np.array(((y, x, 0), (-x, y, 0), (0, 0, 1)))
    if name in LIMBS:
        up = np.linalg.eigh(np.cov(sample.T))[1][:, -1]
        if up[2] < 0:
            up *= -1
        # The visible couters face the single-view camera. Place that face on
        # the animal's left exterior. The rig mirrors this leg for the right.
        outside = np.array((0., -1., 0.))
        outside -= up * np.dot(outside, up)
        outside /= np.linalg.norm(outside)
        return points @ np.array((outside, np.cross(up, outside), up)).T
    return points


def regions(name, rgb):
    orm = material_regions(name, rgb)
    if name == 'horn':
        orm[:, 1:] = (.64, 0)
        return orm
    # Let tinted steel keep diffuse color in direct light and shade. Warm
    # leathers and very dark hoof keratin carry almost no metallic response.
    peak = rgb.max(axis=1)
    steel = np.clip((rgb[:, 2] - rgb[:, 0] + .048) / .11, 0, 1)
    orm[:, 2] = np.clip(.46 * orm[:, 2] + .13 * steel, 0, .46) * np.clip((peak - .10) / .20, 0, 1)
    orm[:, 1] = np.clip(orm[:, 1] + .045, .49, .86)
    return orm


def reduce_behemoth(points, faces, name, limit):
    pitch = {'horn': .0045, 'head': .0065, 'neck': .0065}
    return reduce(points, faces, name, limit, unwrap_name='behemoth',
                  voxel_parts=('horn', 'head', 'neck', 'tail', 'forefoot', 'hindupper', 'hindfoot'),
                  voxel_size=pitch.get(name, .007))


def bake_parts(names=LIMITS):
    selection_path = RAW.parent / 'selection.json'
    selection = json.loads(selection_path.read_text('utf8')) if selection_path.exists() else {}
    return {
        name: bake_dense(name, RAW / f"t4c-{name}{selection.get(name, '')}-dense.glb", WORK,
                         LIMITS[name], orient, regions, reduce_behemoth, __file__)
        for name in names
    }
