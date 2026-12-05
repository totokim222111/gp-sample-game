"""Reduce the BF16 dense reconstructions and transfer their surfaces to atlas tiles."""
import hashlib
import json
from pathlib import Path

import bpy
import numpy as np
from mathutils.bvhtree import BVHTree

from trellis_hero_bake import barycentric, cluster, load_dense, mesh_object, pad, unit, unwrap
from trellis_army_bake import remove_floor

ART = Path(__file__).resolve().parents[1]
RAW = ART / 'trellis/breaker/raw'
WORK = ART / 'out/t4a'
TILE = 512
LIMITS = {
    'head': 3150, 'chest': 2800, 'abdomen': 970, 'pelvis': 2100, 'shoulder': 1170,
    'upperarm': 775, 'forearm': 1100, 'hand': 1200, 'thigh': 875, 'shin': 1170,
    'foot': 920, 'maul': 3100,
}


def source_file(name):
    selection = RAW.parent / 'selection.json'
    chosen = json.loads(selection.read_text('utf8')) if selection.exists() else {}
    return RAW / f"t4a-{name}{chosen.get(name, '')}-dense.glb"


def reduce(points, faces, name, limit, unwrap_name='breaker',
           voxel_parts=('abdomen', 'maul', 'shoulder'), voxel_size=.009):
    # A cleaned outer shell avoids losing one-sided plate surfaces when the
    # dense geometry has fissures or open rims. Keep the original mesh for
    # the ray projection, including its chain, pitting and panel edges.
    if name in voxel_parts:
        ob = mesh_object(points.tolist(), faces.tolist(), name)
        remesh = ob.modifiers.new('Seal the dense surface', 'REMESH')
        remesh.mode = 'VOXEL'
        remesh.voxel_size = voxel_size
        remesh.use_smooth_shade = True
        bpy.ops.object.modifier_apply(modifier=remesh.name)
    else:
        ob = outer_shell(points, name)

    # Remove small detached flecks while retaining the large castings and links.
    import bmesh
    mesh = bmesh.new()
    mesh.from_mesh(ob.data)
    unseen = set(mesh.verts)
    components = []
    while unseen:
        component = [unseen.pop()]
        for vertex in component:
            for edge in vertex.link_edges:
                neighbour = edge.other_vert(vertex)
                if neighbour in unseen:
                    unseen.remove(neighbour)
                    component.append(neighbour)
        components.append(component)
    largest = max(map(len, components))
    bmesh.ops.delete(mesh, geom=[v for c in components if len(c) < largest * .012 for v in c], context='VERTS')
    bmesh.ops.triangulate(mesh, faces=list(mesh.faces))
    bmesh.ops.recalc_face_normals(mesh, faces=list(mesh.faces))
    mesh.to_mesh(ob.data)
    mesh.free()
    decimate = ob.modifiers.new('Triangle budget', 'DECIMATE')
    decimate.ratio = min(1, limit / len(ob.data.polygons))
    bpy.ops.object.modifier_apply(modifier=decimate.name)
    unwrap(ob, unwrap_name)
    return ob


def outer_shell(points, name):
    pitch = .008 if name in ('head', 'chest', 'pelvis') else .010
    origin = points.min(axis=0) - pitch * 3
    index = np.rint((points - origin) / pitch).astype(int)
    occupied = np.zeros(tuple(index.max(axis=0) + 4), bool)
    occupied[tuple(index.T)] = True
    # Fill the interior where at least two independent scan directions agree.
    # A one-cell expansion closes small sampling holes along thin castings.
    seeds = occupied.copy()
    for axis in range(3):
        seeds |= np.roll(occupied, 1, axis) | np.roll(occupied, -1, axis)
    votes = np.zeros_like(seeds, np.uint8)
    for axis in range(3):
        forward = np.maximum.accumulate(seeds, axis=axis)
        backward = np.flip(np.maximum.accumulate(np.flip(seeds, axis=axis), axis=axis), axis=axis)
        votes += forward & backward
    solid = (votes >= 2) | occupied

    faces = []
    for axis in range(3):
        u = np.eye(3, dtype=int)[(axis + 1) % 3]
        v = np.eye(3, dtype=int)[(axis + 2) % 3]
        for sign in (1, -1):
            visible = np.argwhere(solid & ~np.roll(solid, -sign, axis))
            offset = np.eye(3, dtype=int)[axis] * sign
            corners = np.array((-u - v, u - v, u + v, -u + v)) + offset
            if sign < 0:
                corners = corners[::-1]
            faces.append(2 * visible[:, None, :] + corners)
    vertices, polys = np.unique(np.concatenate(faces).reshape(-1, 3), axis=0, return_inverse=True)
    ob = mesh_object((vertices * (.5 * pitch) + origin).tolist(), polys.reshape(-1, 4).tolist(), name)
    smooth = ob.modifiers.new('Soften the volume grid', 'SMOOTH')
    smooth.factor = .86
    smooth.iterations = 4
    bpy.ops.object.modifier_apply(modifier=smooth.name)
    return ob


def material_regions(name, rgb):
    red, green, blue = rgb.T
    value = rgb.max(axis=1)
    # Rust and warm leather lose metallic response. Preserve deep recesses and the sash.
    neutral = np.clip((.13 - (red - blue)) / .10, 0, 1)
    diffuse = np.clip((value - .16) / .23, 0, 1)
    metal = neutral * diffuse
    crimson = np.clip((red - green - .045) / .13, 0, 1)
    metal *= 1 - crimson
    warm = np.clip((red - blue) * 3.4, 0, 1)
    rough = .42 + .23 * (1 - metal) + .13 * warm
    if name in ('thigh', 'foot'):
        rough += .06 * (1 - metal)
    return np.column_stack((.87 + .13 * np.clip(value * 2, 0, 1), rough, .82 * metal))


def transfer(name, ob, points, faces, colors, regions=material_regions):
    dense = points[faces]
    tree = BVHTree.FromPolygons(points.tolist(), faces.tolist(), all_triangles=True)
    cross = np.cross(dense[:, 1] - dense[:, 0], dense[:, 2] - dense[:, 0])
    normals = np.zeros_like(points)
    for index in faces.T:
        np.add.at(normals, index, cross)
    normals = unit(normals)
    mesh = ob.data
    low = np.array([v.co[:] for v in mesh.vertices])
    triangles = np.array([p.vertices[:] for p in mesh.polygons], np.int32)
    uv = .024 + .952 * np.array([v.uv[:] for v in mesh.uv_layers.active.data]).reshape(-1, 3, 2)
    tangent = np.array([l.tangent[:] for l in mesh.loops]).reshape(-1, 3, 3)
    signs = np.array([l.bitangent_sign for l in mesh.loops]).reshape(-1, 3)
    smooth = np.array([v.normal[:] for v in mesh.vertices])
    maps = [np.full((TILE, TILE, 3), value, np.float32) for value in
            ((.26, .23, .20), (.5, .5, 1), (1, .75, 0))]
    covered = np.zeros((TILE, TILE), bool)
    errors = []
    for i, triangle in enumerate(triangles):
        tex = uv[i] * TILE - .5
        (x0, y0), (x1, y1) = np.floor(tex.min(axis=0)).astype(int), np.ceil(tex.max(axis=0)).astype(int)
        y, x = np.mgrid[y0:y1+1, x0:x1+1]
        bary = barycentric(np.stack((x, y), axis=-1), tex)
        valid = (bary >= -1e-6).all(axis=2)
        if not valid.any():
            continue
        bary = bary[valid]
        x, y = x[valid], y[valid]
        position = bary @ low[triangle]
        n = unit(bary @ smooth[triangle])
        t = bary @ tangent[i]
        t = unit(t - (t * n).sum(axis=1)[:, None] * n)
        b = np.cross(n, t) * np.sign(bary @ signs[i])[:, None]
        hits = [tree.find_nearest(tuple(v)) for v in position]
        index = np.array([hit[2] for hit in hits])
        distance = np.array([hit[3] for hit in hits])
        errors.extend(distance)
        sample = np.clip(barycentric(np.array([hit[0][:] for hit in hits]), dense[index]), 0, 1)
        sample /= np.maximum(sample.sum(axis=1, keepdims=True), 1e-8)
        linear = np.clip((colors[faces[index]] * sample[:, :, None]).sum(axis=1), 0, 1)
        srgb = np.where(linear <= .0031308, 12.92 * linear, 1.055 * linear ** (1 / 2.4) - .055)
        high_normal = unit((normals[faces[index]] * sample[:, :, None]).sum(axis=1))
        detail = np.stack([(high_normal * axis).sum(axis=1) for axis in (t, b, n)], axis=1)
        confidence = np.clip((detail[:, 2] - .12) / .45, 0, 1) * np.clip((.075 - distance) / .055, 0, 1)
        detail[:, :2] *= confidence[:, None] * .87
        detail[:, 2] = np.maximum(.38, detail[:, 2])
        maps[0][y, x] = srgb
        maps[1][y, x] = .5 + .5 * unit(detail)
        maps[2][y, x] = regions(name, srgb)
        covered[y, x] = True
    pad(maps, covered, 9)
    return low, triangles, uv, np.rint(np.stack(maps) * 255).astype(np.uint8), float(np.quantile(errors, .95))


def orient_breaker(name, path, points):
    if '-r1-' in path.name:
        # The horizontal limb inputs were reconstructed facing Blender +X.
        # Place the large proximal end up and the armor face toward -Y.
        points = points[:, [2, 0, 1]] * (-1, -1, 1)
    if name == 'hand':
        # The glove's wrist cuff slopes up to the left in the dense capture.
        up = unit(np.array((-.62, .04, .78)))
        right = unit(np.cross((0, -1, 0), up)) * -1
        points = points @ np.array((right, np.cross(up, right), up)).T
    return points


def bake_dense(name, path, work, limit, orient, regions, reduce_part=reduce, recipe_file=None,
               clean=None):
    cache = work / f'{name}.npz'
    recipe = hashlib.sha256(Path(__file__).read_bytes())
    for module in ('trellis_hero_bake.py', 'trellis_army_bake.py'):
        recipe.update(Path(__file__).with_name(module).read_bytes())
    if recipe_file is not None:
        recipe.update(Path(recipe_file).read_bytes())
    stat = path.stat()
    stamp = f'{path.name}:{stat.st_size}:{stat.st_mtime_ns}:{recipe.hexdigest()}:{bpy.app.version_string}'
    if cache.exists():
        with np.load(cache) as data:
            if data['stamp'].item() == stamp:
                return data['points'], data['faces'], data['uv'], data['maps'], json.loads(data['report'].item())
    points, faces, colors = load_dense(path)
    raw_faces = len(faces)
    if clean is None:
        points, faces, colors = remove_floor(points, faces, colors)
    else:
        points, faces, colors = clean(points, faces, colors, name)
    points = orient(name, path, points)
    bounds = np.quantile(points, (.001, .999), axis=0)
    points = (points - bounds.mean(axis=0)) / np.ptp(bounds, axis=0).max()
    points, faces, colors = cluster(points, faces, colors, .0036)
    ob = reduce_part(points, faces, name, limit)
    low, triangles, uv, maps, distance = transfer(name, ob, points, faces, colors, regions)
    bpy.data.objects.remove(ob, do_unlink=True)
    report = {'source': path.name, 'denseTriangles': raw_faces, 'triangles': len(triangles),
              'projectionP95': round(distance, 5)}
    np.savez_compressed(cache, stamp=stamp, points=low, faces=triangles, uv=uv, maps=maps, report=json.dumps(report))
    print(name, report, flush=True)
    return low, triangles, uv, maps, report


def bake_part(name):
    return bake_dense(name, source_file(name), WORK, LIMITS[name], orient_breaker, material_regions)
