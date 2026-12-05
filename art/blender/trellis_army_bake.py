"""Bake each dense part once into a tile of the levy atlas."""
from pathlib import Path
import json
import math

import bmesh
import bpy
import numpy as np
from mathutils.bvhtree import BVHTree
from army_mesh import simplify
from trellis_hero_bake import (
    barycentric, clean_low_mesh, closed_sleeve, cluster, load_dense, mesh_object, pad, unit, unwrap,
)

ART = Path(__file__).resolve().parents[1]
RAW = ART / 'trellis/army/raw'
WORK = ART / 'out/t2a'
TILE = 512

# Each mirrored limb shares its source and UV tile. LOD budgets include both copies.
LIMITS = {
    'torso': (218, 42), 'pelvis': (194, 30),
    'upperarm': (88, 22), 'forearm': (88, 22), 'hand': (76, 16),
    'thigh': (96, 22), 'shin': (112, 28), 'foot': (76, 22),
    'grunt-helm': (128, 44), 'spear': (70, 30), 'cape': (350, 52),
    'shield-helm': (138, 38), 'dagger': (88, 24), 'shield': (172, 60), 'cuirass': (148, 20),
}
TILES = {name: index for index, name in enumerate(LIMITS)}
RINGS = {'torso': (9, 12), 'cuirass': (6, 12), 'upperarm': (5, 8), 'forearm': (5, 8), 'hand': (5, 7),
         'thigh': (6, 8), 'shin': (7, 8), 'foot': (5, 7),
         'spear': (7, 5), 'dagger': (10, 4), 'grunt-helm': (8, 8), 'shield-helm': (8, 8)}


def dense_source(name):
    selection = RAW.parent / 'selection.json'
    chosen = json.loads(selection.read_text('utf8')) if selection.exists() else {}
    return RAW / f"{name}{chosen.get(name, '')}-dense.glb"


def straighten(points):
    # Infer the long axis from the central body. Keep its positive end proximal.
    covariance = np.cov(points.T)
    _, axes = np.linalg.eigh(covariance)
    z = axes[:, -1]
    z *= 1 if z[2] >= 0 else -1
    forward = np.array((0, -1, 0))
    y = unit(z * np.dot(z, forward) - forward)
    x = np.cross(y, z)
    return points @ np.column_stack((x, y, z))


def remove_floor(points, faces, colors):
    # Some reconstructions include a horizontal studio plane spanning the capture cube.
    size = np.ptp(np.quantile(points, (.002, .998), axis=0), axis=0)
    if min(size[:2]) < .88 or size[2] > .66:
        return points, faces, colors
    radius = np.abs(points[:, :2]).max(axis=1)
    plane = np.median(points[radius > .28, 2])
    width = np.quantile(abs(points[radius > .28, 2] - plane), .95) + .002
    # Preserve triangles crossing the plane around the legitimate rounded end.
    faces = faces[(radius[faces] < .231).all(axis=1) &
                  ~(abs(points[faces, 2] - plane) < min(width, .012)).all(axis=1)]
    indices, inverse = np.unique(faces, return_inverse=True)
    return points[indices], inverse.reshape(-1, 3), colors[indices]


def solid_budget(ob, limit):
    if len(ob.data.polygons) <= limit:
        return
    mesh = bmesh.new()
    mesh.from_mesh(ob.data)
    remaining = set(mesh.verts)
    components = []
    while remaining:
        component = [remaining.pop()]
        for vertex in component:
            for edge in vertex.link_edges:
                neighbor = edge.other_vert(vertex)
                if neighbor in remaining:
                    remaining.remove(neighbor)
                    component.append(neighbor)
        components.append(component)
    largest = max(components, key=len)
    bmesh.ops.delete(mesh, geom=list(set(mesh.verts) - set(largest)), context='VERTS')
    mesh.to_mesh(ob.data)
    mesh.free()
    simplify(ob, math.floor(limit * .92))
    if len(ob.data.polygons) > limit + 8:
        raise ValueError(f'{ob.name}: {len(ob.data.polygons)} after cleanup; limit {limit}')


def surface_maps(name, colors, positions):
    red, green, blue = colors.T
    warm = red - blue
    value = colors.max(axis=1)
    neutral = np.clip((.12 - warm) / .085, 0, 1)
    metal = neutral * np.clip((value - .21) / .22, 0, 1)
    z = positions[:, 2]
    if name.endswith('helm'):
        metal *= np.clip((z + .01) / .12, 0, 1)
    elif name in ('spear', 'dagger'):
        metal *= np.clip((z - (.19 if name == 'spear' else -.12)) / .09, 0, 1)
    elif name == 'cape':
        metal *= .72 * np.clip((z - .14) / .16, 0, 1)
    elif name == 'shin':
        metal *= .58 * np.clip((z - .25) / .13, 0, 1)
    elif name not in ('shield', 'cuirass'):
        metal[:] = 0
    rough = .83 if name in ('torso', 'pelvis', 'thigh', 'upperarm', 'cape') else .73
    return np.column_stack((.92 + .08 * value, rough - (.30 if name == 'cuirass' else .39) * metal, .77 * metal))


def tune_albedo(name, srgb, positions, distance):
    # Match the levy palette while retaining the dense source's value and color detail.
    z = positions[:, 2]
    gray = srgb @ (.29, .58, .13)
    red = np.clip((srgb[:, 0] - srgb[:, 1] - .03) / .15, 0, 1)
    if name == 'thigh':
        value = np.clip(gray, .10, .30) * .68 + .09
        return value[:, None] * np.array((1.01, 1.00, .97))
    if name == 'torso':
        scarf = red * np.clip((z - .20) / .11, 0, 1)
        cloth = np.array((.315, .311, .278)) + (gray[:, None] - .13) * .54
        cloth -= red[:, None] * (.06, .11, .115)
        return cloth * (1 - scarf[:, None]) + np.array((.43, .195, .142)) * scarf[:, None]
    if name.endswith('helm'):
        crown = np.clip((z + .01) / .06, 0, 1)
        iron = .24 + .48 * gray
        if name == 'shield-helm':
            iron += .042
        base = srgb * .74 + (.06, .066, .066)
        return base * (1 - crown[:, None]) + (iron[:, None] * (.98, 1, .98)) * crown[:, None]
    if name == 'cuirass':
        recovered = np.clip((.15 - distance) / .11, 0, 1)
        weathered = srgb * .62 + (.079, .10, .114)
        return weathered * recovered[:, None] + (.289, .282, .263) * (1 - recovered[:, None])
    return srgb


def bake(name, low, points, faces, colors, tree):
    mesh = low.data
    lo = np.array([v.co[:] for v in mesh.vertices])
    polys = np.array([p.vertices[:] for p in mesh.polygons], dtype=np.int32)
    uv = .025 + .95 * np.array([loop.uv[:] for loop in mesh.uv_layers.active.data]).reshape(-1, 3, 2)
    tangents = np.array([loop.tangent[:] for loop in mesh.loops]).reshape(-1, 3, 3)
    signs = np.array([loop.bitangent_sign for loop in mesh.loops]).reshape(-1, 3)
    lo_normals = np.array([v.normal[:] for v in mesh.vertices])
    dense = points[faces]
    normals = np.zeros_like(points)
    cross = np.cross(dense[:, 1] - dense[:, 0], dense[:, 2] - dense[:, 0])
    for ids in faces.T:
        np.add.at(normals, ids, cross)
    normals = unit(normals)
    maps = [np.full((TILE, TILE, 3), default, np.float32) for default in
            ((.25, .21, .19), (.5, .5, 1), (1, .75, 0))]
    covered = np.zeros((TILE, TILE), bool)
    distances = []
    for index, tri in enumerate(polys):
        tex = uv[index] * TILE - .5
        minimum, maximum = np.array((np.floor(tex.min(axis=0)), np.ceil(tex.max(axis=0))), int)
        y, x = np.mgrid[minimum[1]:maximum[1]+1, minimum[0]:maximum[0]+1]
        weights = barycentric(np.stack((x, y), axis=-1), tex)
        mask = (weights >= -1e-6).all(axis=-1)
        if not mask.any():
            continue
        x, y, weights = x[mask], y[mask], weights[mask]
        positions = weights @ lo[tri]
        normal = unit(weights @ lo_normals[tri])
        tangent = weights @ tangents[index]
        tangent = unit(tangent - (tangent * normal).sum(axis=1)[:, None] * normal)
        bitangent = np.cross(normal, tangent) * np.sign(weights @ signs[index])[:, None]
        hits = [tree.find_nearest(tuple(p)) for p in positions]
        ids = np.array([hit[2] for hit in hits])
        distance = np.array([hit[3] for hit in hits])
        distances.extend(distance)
        weights = np.clip(barycentric(np.array([hit[0][:] for hit in hits]), dense[ids]), 0, 1)
        weights /= np.maximum(weights.sum(axis=1, keepdims=True), 1e-8)
        linear = np.clip((colors[faces[ids]] * weights[:, :, None]).sum(axis=1), 0, 1)
        srgb = np.where(linear <= .0031308, 12.92 * linear, 1.055 * linear ** (1 / 2.4) - .055)
        sampled = unit((normals[faces[ids]] * weights[:, :, None]).sum(axis=1))
        detail = np.stack([(sampled * axis).sum(axis=1) for axis in (tangent, bitangent, normal)], axis=1)
        confidence = np.clip((detail[:, 2] - .1) / .5, 0, 1) * np.clip((.09 - distance) / .07, 0, 1)
        detail[:, :2] *= confidence[:, None] * .77
        detail[:, 2] = np.maximum(.4, detail[:, 2])
        srgb = np.clip(tune_albedo(name, srgb, positions, distance), 0, 1)
        maps[0][y, x] = srgb
        maps[1][y, x] = .5 + .5 * unit(detail)
        maps[2][y, x] = surface_maps(name, srgb, positions)
        covered[y, x] = True
    pad(maps, covered, 9)
    return np.rint(255 * np.stack(maps)).astype(np.uint8), float(np.quantile(distances, .95))


def bake_part(name):
    source = dense_source(name)
    cache = WORK / f'{name}.npz'
    stamp = f'{source.name}:{source.stat().st_size}:{source.stat().st_mtime_ns}:{Path(__file__).stat().st_mtime_ns}'
    if cache.exists():
        with np.load(cache) as data:
            if data['stamp'].item() == stamp:
                return data['points'], data['faces'], data['uv'], data['maps'], json.loads(data['report'].item())
    points, faces, colors = load_dense(source)
    raw_count = len(faces)
    points, faces, colors = remove_floor(points, faces, colors)
    if name in ('upperarm', 'forearm', 'thigh', 'shin', 'spear', 'dagger', 'hand'):
        points = straighten(points)
    bounds = np.quantile(points, (.002, .998), axis=0)
    points = (points - bounds.mean(axis=0)) / np.ptp(bounds, axis=0).max()
    points, faces, colors = cluster(points, faces, colors, .0034)
    tree = BVHTree.FromPolygons(points.tolist(), faces.tolist(), all_triangles=True)
    if name in RINGS:
        vertices, triangles = closed_sleeve(points, *RINGS[name])
        if name == 'grunt-helm':
            # Keep the kettle helm's projecting brim at the crown-to-mask seam.
            vertices = np.asarray(vertices)
            for index, scale in ((3, .83), (4, 1.16), (5, .87)):
                ring = vertices[index*8:(index+1)*8, :2]
                center = ring.mean(axis=0)
                ring[:] = center + (ring - center) * scale
            vertices = vertices.tolist()
        reduced = mesh_object(vertices, triangles, name)
    else:
        reduced = clean_low_mesh(points, faces, name, LIMITS[name][0])
    solid_budget(reduced, LIMITS[name][0])
    unwrap(reduced, 'levy')
    mesh = reduced.data
    result = (np.array([v.co[:] for v in mesh.vertices]),
              np.array([p.vertices[:] for p in mesh.polygons]),
              np.array([corner.uv[:] for corner in mesh.uv_layers.active.data]).reshape(-1, 3, 2))
    maps, error = bake(name, reduced, points, faces, colors, tree)
    bpy.data.objects.remove(reduced, do_unlink=True)
    report = {'source': source.name, 'denseTriangles': raw_count, 'triangles': len(result[1]),
              'projectionP95': round(error, 5)}
    np.savez_compressed(cache, stamp=stamp, points=result[0], faces=result[1], uv=result[2],
                        maps=maps, report=json.dumps(report))
    print(name, report, flush=True)
    return *result, maps, report
