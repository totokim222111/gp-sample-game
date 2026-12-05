"""Reduce dense T5-B scans and bake their three field atlas maps."""

import json
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector as V

from trellis_armored import align_horizontal, orient as orient_armored
from trellis_breaker_bake import bake_dense, reduce
from trellis_hero import bounds

ART = Path(__file__).resolve().parents[1]
FORWARD = V((0,-1,0))
HUMANOID = dict(head=780, chest=1040, upperarm=342, forearm=272, hand=176,
                thigh=268, shin=272, foot=195, tasset=158)
LIMITS = {
    'mace': dict(HUMANOID, head=710, chest=650, upperarm=288, forearm=226, hand=154,
                 thigh=248, shin=236, foot=174, tasset=108, ball=490),
    'houndmaster': dict(HUMANOID, head=940, pouch=238),
    'tower': dict(HUMANOID, chest=900, shield=940),
    'gunner': dict(HUMANOID, pack=420),
    'hound': dict(head=260, chest=318, upperarm=86, thigh=86),
    'mortar': dict(barrel=620, base=730),
}


def vertical(points):
    # Straighten angled part portraits while keeping the photographed face forward.
    _, axes = np.linalg.eigh(np.cov(points[:, (0, 2)].T))
    x, z = axes[:, -1]
    if z < 0:
        x, z = -x, -z
    angle = np.clip(-np.arctan2(x, z), -.62, .62)
    return points @ np.asarray(Matrix.Rotation(float(angle), 3, 'Y')).T


def orient(kind, part, path, points):
    if part == 'foot':
        return orient_armored(part, path, points)
    if part in ('shield', 'tasset'):
        _, axes = np.linalg.eigh(np.cov(points.T))
        normal = V(axes[:, 0])
        if normal.y > 0:
            normal = -normal
        return points @ np.asarray(normal.rotation_difference(FORWARD).to_matrix()).T
    if kind == 'hound' and part in ('head', 'chest'):
        if part == 'head':
            lo, hi = bounds(points)
            muzzle = points[(points[:, 2] < lo[2] + .36*(hi[2]-lo[2]))]
            direction = np.mean(muzzle[:, :2], axis=0) - np.mean(points[:, :2], axis=0)
        else:
            _, axes = np.linalg.eigh(np.cov(points[:, :2].T))
            direction = axes[:, -1]
            if direction[0] > 0:
                direction = -direction
        return align_horizontal(points, direction, (0, -1))
    if kind == 'mortar' and part == 'barrel':
        _, axes = np.linalg.eigh(np.cov(points.T))
        axis = V(axes[:, -1])
        if axis.z < 0:
            axis = -axis
        return points @ np.asarray(axis.rotation_difference(V((0,0,1))).to_matrix()).T
    if part in ('upperarm', 'forearm', 'hand', 'shin', 'thigh'):
        if kind!='hound' and '-r1-' in path.name and part in ('forearm','shin','thigh'):
            if np.ptp(points[:,0])>np.ptp(points[:,2]):
                points = points[:,[2,1,0]] * (-1,1,1)
        return vertical(points)
    return points


def material_regions(kind, part, rgb):
    red, green, blue = rgb.T
    gray = rgb @ (.26, .60, .14)
    leather = np.clip((red - blue - .029) / .105, 0, 1)
    iron = (1 - leather) * np.clip((gray - .12) / .34, 0, 1)
    if kind == 'hound':
        iron *= 0
    return np.column_stack((.94 + .06*gray, .87 - .23*iron, .025 + .31*iron))


def reduce_part(kind, points, faces, name, limit):
    voxel = (name,) if kind!='hound' else ()
    low = reduce(points, faces, name, limit, 't5b', voxel, .0075)
    if voxel and len(low.data.polygons)>limit:
        # Dense scans can leave disjoint details whose minimum face count
        # exceeds the part budget. Seal them into the outer shell and rebake.
        bpy.data.objects.remove(low, do_unlink=True)
        low = reduce(points, faces, name, limit, 't5b', (), .0075)
    return low


def crop_gunner_floor(points, faces, colors, _):
    # This scan includes a horizontal plane below the apron. Limit the hem
    # to the footprint of the torso above that plane before voxelizing it.
    floor = np.quantile(points[:,2],.002)
    lo,hi = np.quantile(points[points[:,2]>floor+.065,:2],(.002,.998),axis=0)
    outside = ((points[:,:2]<lo-.021)|(points[:,:2]>hi+.021)).any(axis=1)
    plane = outside & (points[:,2]<floor+.061)
    kept = faces[~plane[faces].any(axis=1)]
    indices,inverse = np.unique(kept,return_inverse=True)
    return points[indices],inverse.reshape(-1,3),colors[indices]


def bake(kind, work):
    source = ART / 'trellis' / kind
    selection_path = source / 'selection.json'
    selection = json.loads(selection_path.read_text('utf8')) if selection_path.exists() else {}
    result = {}
    for part, limit in LIMITS[kind].items():
        path = source / 'raw' / f't5b-{part}{selection.get(part, "")}-dense.glb'
        if not path.exists() and part not in selection:
            path = source / 'raw' / f't5b-{part}-r1-dense.glb'
        if not path.exists():
            raise FileNotFoundError(f'{path}. Collect the recorded TRELLIS job before building.')
        points, faces, uv, maps, report = bake_dense(
            part, path, work, limit,
            lambda name, path, points: orient(kind, name, path, points),
            lambda name, rgb: material_regions(kind, name, rgb),
            lambda points, faces, name, limit: reduce_part(kind, points, faces, name, limit),
            __file__, clean=crop_gunner_floor if kind=='gunner' and part=='chest' else None,
        )
        rgb = maps[0].astype(np.float32)/255
        gray = rgb @ (.26,.60,.14)
        warmth = rgb[..., 0] - rgb[..., 2]
        neutral_iron = part=='ball' or (kind=='mortar' and part=='barrel')
        neutralize = .90 if neutral_iron else .64
        if not neutral_iron:
            neutralize *= 1-np.clip((warmth - .035)/.14, 0, 1)
            neutralize = neutralize[..., None]
        neutral = gray[..., None] * (1.014, 1., .987)
        rgb += (neutral-rgb)*neutralize
        exposure = 1.25 if part in ('chest', 'head', 'shield') else 1.18
        offset = .028
        if kind=='mortar':
            exposure, offset = 1.60, .105
        elif kind=='houndmaster' and part in ('head','chest','upperarm','tasset'):
            exposure, offset = 1.43, .053
        if kind=='hound':
            # Tame overbright reconstruction samples and hold the leather/fur
            # boundary without turning short fur into mottled bare patches.
            rgb *= (np.minimum(1., .50/np.maximum(.06,gray)))[...,None]
            exposure, offset = 1.03, .049
            maps[1] = np.rint(maps[1]*.67+np.array((128,128,255))*.33).astype(np.uint8)
        maps[0] = np.rint(np.clip(rgb*exposure+offset, 0, 1)*255).astype(np.uint8)
        result[part] = (points, faces, uv, maps, report)
    return result


