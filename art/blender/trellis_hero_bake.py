"""Reduce dense TRELLIS surfaces and bake their vertex colors and normals."""
from pathlib import Path
import json
import struct

import bmesh
import bpy
import numpy as np
from mathutils.bvhtree import BVHTree


ART = Path(__file__).resolve().parents[1]
RAW = ART / 'trellis/hero/raw'
WORK = ART / 'out/t1b'
# Source mesh targets. Bilateral parts and blade ends reuse their UV islands.
PARTS = {
    'head': 1750, 'chest': 1150, 'abdomen': 530, 'pelvis': 1150,
    'shoulder_l': 650, 'shoulder_r': 390, 'upperarm': 340, 'forearm': 560,
    'hand': 420, 'thigh': 340, 'shin': 510, 'foot': 360, 'spearhead': 480,
}
TILE = 512
SLEEVE_GRID = {'upperarm': (14, 12), 'forearm': (20, 14)}


def raw_file(name):
    # A retry is selected explicitly only after reviewing the reconstruction.
    selection = RAW.parent / 'selection.json'
    chosen = json.loads(selection.read_text('utf8')) if selection.exists() else {}
    return RAW / f"t1b-{name}{chosen.get(name, '')}-dense.glb"


def load_dense(path):
    with path.open('rb') as file:
        magic, version, size, length, chunk = struct.unpack('<4sIIII', file.read(20))
        if (magic, version, size, chunk) != (b'glTF', 2, path.stat().st_size, 0x4E4F534A):
            raise ValueError(f'Invalid dense GLB: {path}')
        gltf = json.loads(file.read(length))
        binary_length, chunk = struct.unpack('<II', file.read(8))
        if chunk != 0x004E4942:
            raise ValueError(f'Missing binary chunk: {path}')
        binary = file.read(binary_length)

    def accessor(index):
        info = gltf['accessors'][index]
        view = gltf['bufferViews'][info['bufferView']]
        dtype = np.dtype({5126: '<f4', 5125: '<u4', 5123: '<u2', 5121: 'u1'}[info['componentType']])
        width = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4}[info['type']]
        array = np.ndarray((info['count'], width), buffer=binary, dtype=dtype,
                           offset=view.get('byteOffset', 0) + info.get('byteOffset', 0),
                           strides=(view.get('byteStride', width * dtype.itemsize), dtype.itemsize))
        return array / np.iinfo(dtype).max if info.get('normalized') else array

    part, = gltf['meshes'][0]['primitives']
    points = accessor(part['attributes']['POSITION'])[:, [0, 2, 1]]
    points[:, 1] *= -1  # Blender: +Z up, -Y forward.
    colors = accessor(part['attributes']['COLOR_0'])[:, :3]
    return points, accessor(part['indices']).reshape(-1, 3), colors


def cluster(points, faces, colors, cell):
    # Use a sub-texel source grid to collapse redundant dense triangles before BVH construction.
    grid = ((points - points.min(axis=0)) / cell).astype(np.int64)
    grid = grid[:, 0] | grid[:, 1] << 20 | grid[:, 2] << 40
    _, inverse, counts = np.unique(grid, return_inverse=True, return_counts=True)

    def average(values):
        return np.column_stack([np.bincount(inverse, weights=channel) / counts for channel in values.T])

    faces = inverse[faces]
    faces = faces[(faces[:, 0] != faces[:, 1]) & (faces[:, 1] != faces[:, 2]) & (faces[:, 2] != faces[:, 0])]
    _, keep = np.unique(np.sort(faces, axis=1), axis=0, return_index=True)
    return average(points), faces[np.sort(keep)], average(colors)


def orient(name, points, colors):
    sample = points[::max(1, len(points) // 32000)]
    span = np.ptp(np.quantile(sample, (.02, .98), axis=0), axis=0)
    long_axis = int(np.argmax(span))
    if name in ('upperarm', 'forearm', 'thigh', 'shin') and span[long_axis] > span[2] * 1.22:
        order, rotation = ((2, 1, 0), (-1, 1, 1)) if long_axis == 0 else ((0, 2, 1), (1, -1, 1))
        points = points[:, order] * rotation
        sample = sample[:, order] * rotation
        limits = np.quantile(sample[:, 2], (.20, .80))
        ends = [sample[sample[:, 2] < limits[0]], sample[sample[:, 2] > limits[1]]]
        widths = [np.prod(np.ptp(np.quantile(end[:, :2], (.08, .92), axis=0), axis=0)) for end in ends]
        if widths[0] > widths[1] * 1.08:
            points *= (1, -1, -1)
    if name in ('forearm', 'shin'):
        # The neutral metal face establishes forward on reconstructed bracers and greaves.
        light = colors.mean(axis=1)
        neutral = (colors[:, 0] - colors[:, 2]) < .07
        plate = neutral & (light > np.quantile(light, .82))
        if plate.any() and points[plate, 1].mean() > .02:
            points = points * (-1, -1, 1)
    return points


def closed_sleeve(points, rows, sides):
    # The selected dense sleeve can contain a cracked inner/back wall. Fit closed
    # transverse loops to its section contours and keep that dense wall for baking.
    low, high = np.quantile(points, (.004, .996), axis=0)
    length = high[2] - low[2]
    levels = np.linspace(low[2] + .024 * length, high[2] - .026 * length, rows)
    directions = np.column_stack((np.cos(np.arange(sides) * 2*np.pi/sides),
                                  np.sin(np.arange(sides) * 2*np.pi/sides)))
    rings = []
    for z in levels:
        section = points[abs(points[:, 2] - z) < length * .045, :2]
        if len(section) < 12:
            section = points[np.argsort(abs(points[:, 2] - z))[:400], :2]
        a, b = np.quantile(section, (.09, .91), axis=0)
        center = (a + b) / 2
        radii = np.maximum((b - a) * .56, (high - low)[:2] * .18)
        normalized = (section - center) / radii
        radial = np.linalg.norm(normalized, axis=1)
        samples = unit(normalized) @ directions.T
        contour = []
        for direction in samples.T:
            close = radial[direction > .83]
            contour.append(float(np.clip(np.quantile(close, .69), .84, 1.28)) if len(close) > 6 else 1.)
        contour = (np.roll(contour, 1) + 2*np.array(contour) + np.roll(contour, -1)) / 4
        rings.append(np.column_stack((center + directions * radii * contour[:, None], np.full(sides, z))))
    rings = np.asarray(rings)
    rings[1:-1, :, :2] = (rings[:-2, :, :2] + rings[1:-1, :, :2] * 2 + rings[2:, :, :2]) / 4
    result = rings.reshape(-1, 3).tolist()
    result += [(*rings[0, :, :2].mean(axis=0), low[2]), (*rings[-1, :, :2].mean(axis=0), high[2])]
    faces = []
    for row in range(rows - 1):
        for i in range(sides):
            a, b = row*sides+i, row*sides+(i+1)%sides
            faces.extend(((a, b, a+sides), (b, b+sides, a+sides)))
    for i in range(sides):
        a, b = i, (i+1)%sides
        faces.append((b, a, rows*sides))
        faces.append(((rows-1)*sides+a, (rows-1)*sides+b, rows*sides+1))
    return result, faces


def mesh_object(points, faces, name):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], faces)
    mesh.update()
    ob = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    return ob


def clean_low_mesh(points, faces, name, target):
    if name in SLEEVE_GRID:
        rows, sides = SLEEVE_GRID[name]
        sleeve_points, sleeve_faces = closed_sleeve(points, rows, sides)
        return mesh_object(sleeve_points, sleeve_faces, name)
    ob = mesh_object(points.tolist(), faces.tolist(), name)

    remesh = ob.modifiers.new('Seal dense surface', 'REMESH')
    remesh.mode = 'VOXEL'
    remesh.voxel_size = {'head': .011, 'spearhead': .011, 'abdomen': .023}.get(name, .014)
    remesh.use_smooth_shade = True
    bpy.ops.object.modifier_apply(modifier=remesh.name)

    bm = bmesh.new()
    bm.from_mesh(ob.data)
    components = []
    unseen = set(bm.verts)
    while unseen:
        vertex = unseen.pop()
        component = [vertex]
        for v in component:
            for edge in v.link_edges:
                other = edge.other_vert(v)
                if other in unseen:
                    unseen.remove(other)
                    component.append(other)
        components.append(component)
    largest = max(map(len, components))
    threshold = largest * (.012 if name in ('pelvis', 'spearhead') else .04)
    bmesh.ops.delete(bm, geom=[v for part in components if len(part) < threshold for v in part], context='VERTS')
    bmesh.ops.triangulate(bm, faces=list(bm.faces))
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(ob.data)
    bm.free()

    decimate = ob.modifiers.new('Triangle budget', 'DECIMATE')
    decimate.ratio = min(1, target / len(ob.data.polygons))
    bpy.ops.object.modifier_apply(modifier=decimate.name)
    return ob


def unwrap(ob, name):
    for polygon in ob.data.polygons:
        polygon.use_smooth = True
    if name in SLEEVE_GRID:
        rows, sides = SLEEVE_GRID[name]
        mesh = ob.data
        uv = mesh.uv_layers.new().data
        bottom, top = [v.co.z for v in mesh.vertices[-2:]]
        side_limit = rows * sides
        for polygon in mesh.polygons:
            ids = polygon.vertices[:]
            angles = {i: (i % sides) / sides for i in ids if i < side_limit}
            if max(angles.values()) - min(angles.values()) > .5:
                angles = {i: a + int(a < .5) for i, a in angles.items()}
            cap = sum(angles.values()) / len(angles)
            for index, i in zip(polygon.loop_indices, ids):
                height = (mesh.vertices[i].co.z - bottom) / (top - bottom)
                uv[index].uv = (angles.get(i, cap), height)
    else:
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=np.deg2rad(74), island_margin=.012, area_weight=.5)
        bpy.ops.object.mode_set(mode='OBJECT')
    ob.data.calc_tangents()


def unit(vectors):
    return vectors / np.maximum(1e-9, np.linalg.norm(vectors, axis=-1, keepdims=True))


def barycentric(points, triangles):
    a, b, c = np.moveaxis(triangles, -2, 0)
    b, c, points = b - a, c - a, points - a
    bb, bc, cc = (b * b).sum(-1), (b * c).sum(-1), (c * c).sum(-1)
    pb, pc = (points * b).sum(-1), (points * c).sum(-1)
    determinant = np.maximum(1e-18, bb * cc - bc * bc)
    v = (cc * pb - bc * pc) / determinant
    w = (bb * pc - bc * pb) / determinant
    return np.stack((1 - v - w, v, w), axis=-1)


def orm(name, srgb, coords):
    maximum = srgb.max(axis=1)
    red, green, blue = srgb.T
    warm = red - blue
    neutral = np.clip((.086 - warm) / .055, 0, 1)
    dark = np.clip((maximum - .19) / .19, 0, 1)
    metal = neutral * dark
    if name in ('head', 'hand', 'upperarm', 'thigh', 'foot'):
        metal *= 0
    if name == 'spearhead':
        # The low-saturation leaf and amber collar are metal. Crimson tassels are cloth.
        metal = np.maximum(metal, np.clip((green - blue - .015) / .09, 0, 1) * dark)
        metal *= 1 - np.clip((red - green - .07) / .12, 0, 1)
    if name == 'pelvis':
        # Small amber buckles/rivets on the upper belt.
        metal = np.maximum(metal, .72 * (coords[:, 2] > .17) * (warm > .1) * (maximum > .5))
    rough = {'head': .54, 'hand': .57, 'thigh': .89, 'foot': .73,
             'upperarm': .74, 'spearhead': .77}.get(name, .72)
    rough = rough * (1 - metal) + (.29 if name == 'spearhead' else .38) * metal
    return np.column_stack((.94 + .06 * maximum, rough, metal * .89))


def pad(maps, occupied, distance=8):
    for _ in range(distance):
        previous = occupied.copy()
        for shift, axis in ((1, 0), (-1, 0), (1, 1), (-1, 1)):
            near = np.roll(previous, shift, axis=axis)
            if axis == 0:
                near[0 if shift > 0 else -1] = False
            else:
                near[:, 0 if shift > 0 else -1] = False
            rows, cols = np.where(near & ~occupied)
            occupied[rows, cols] = True
            for image in maps:
                image[rows, cols] = image[rows - shift * (axis == 0), cols - shift * (axis == 1)]


def bake_part(name, target):
    path = raw_file(name)
    points, faces, colors = load_dense(path)
    points = orient(name, points, colors)
    source_count = len(faces)
    bounds = np.array([np.quantile(points, .001, axis=0), np.quantile(points, .999, axis=0)])
    points = (points - bounds.mean(axis=0)) / np.ptp(bounds, axis=0).max()
    points, faces, colors = cluster(points, faces, colors, .0036)
    tree = BVHTree.FromPolygons(points.tolist(), faces.tolist(), all_triangles=True)
    triangles = points[faces]
    cross = np.cross(triangles[:, 1] - triangles[:, 0], triangles[:, 2] - triangles[:, 0])
    normals = np.zeros_like(points)
    for ids in faces.T:
        np.add.at(normals, ids, cross)
    normals = unit(normals)
    low = clean_low_mesh(points, faces, name, target)
    unwrap(low, name)
    mesh = low.data
    lo_points = np.array([tuple(v.co) for v in mesh.vertices])
    lo_faces = np.array([p.vertices[:] for p in mesh.polygons], np.int32)
    uv = np.array([tuple(x.uv) for x in mesh.uv_layers.active.data]).reshape(-1, 3, 2)
    uv = .024 + .952 * uv
    tangents = np.array([tuple(loop.tangent) for loop in mesh.loops]).reshape(-1, 3, 3)
    bitangent_sign = np.array([loop.bitangent_sign for loop in mesh.loops]).reshape(-1, 3)
    lo_normals = np.array([tuple(v.normal) for v in mesh.vertices])
    maps = [np.full((TILE, TILE, 3), color, np.float32) for color in
            ((.24, .20, .19), (.5, .5, 1), (1, .75, 0))]
    occupied = np.zeros((TILE, TILE), bool)
    distances = []

    for index, face in enumerate(lo_faces):
        tex = uv[index] * TILE - .5
        (x0, y0), (x1, y1) = np.array([np.floor(tex.min(axis=0)), np.ceil(tex.max(axis=0))], int)
        y, x = np.mgrid[y0:y1+1, x0:x1+1]
        weights = barycentric(np.stack((x, y), axis=-1), tex)
        mask = (weights >= -1e-6).all(axis=-1)
        if not mask.any():
            continue
        x, y, weights = x[mask], y[mask], weights[mask]
        positions = weights @ lo_points[face]
        normal = unit(weights @ lo_normals[face])
        tangent = weights @ tangents[index]
        tangent = unit(tangent - (tangent * normal).sum(axis=1)[:, None] * normal)
        bitangent = np.cross(normal, tangent) * np.sign(weights @ bitangent_sign[index])[:, None]
        hits = [tree.find_nearest(tuple(position)) for position in positions]
        ids = np.array([h[2] for h in hits], int)
        distance = np.array([h[3] for h in hits])
        distances.extend(distance)
        weights = np.clip(barycentric(np.array([tuple(h[0]) for h in hits]), triangles[ids]), 0, 1)
        weights /= weights.sum(axis=1, keepdims=True)
        color = (colors[faces[ids]] * weights[:, :, None]).sum(axis=1)
        color = np.clip(color, 0, 1)
        srgb = np.where(color <= .0031308, color * 12.92, 1.055 * color ** (1 / 2.4) - .055)
        if name in ('upperarm', 'forearm'):
            fallback = np.array((.31, .24, .20))
            source_weight = np.clip((.085 - distance) / .068, .0, 1.)[:, None]
            srgb = srgb * source_weight + fallback * (1 - source_weight)
        sampled = unit((normals[faces[ids]] * weights[:, :, None]).sum(axis=1))
        tangent_normal = np.stack([(sampled * axis).sum(axis=1) for axis in (tangent, bitangent, normal)], axis=1)
        # A noisy back-facing source sample cannot flip the shading of the repaired surface.
        confidence = np.clip((tangent_normal[:, 2] - .10) / .45, 0, 1) * np.clip((.060 - distance) / .044, 0, 1)
        tangent_normal[:, :2] *= confidence[:, None] * .88
        tangent_normal[:, 2] = np.maximum(.36, tangent_normal[:, 2])
        maps[0][y, x] = srgb
        maps[1][y, x] = .5 + unit(tangent_normal) * .5
        maps[2][y, x] = orm(name, srgb, positions)
        occupied[y, x] = True

    count = int(occupied.sum())
    pad(maps, occupied)
    measurement = {'source': path.name, 'rawTriangles': source_count, 'rawBytes': path.stat().st_size,
                   'sourceBounds': bounds.tolist(), 'projectionTriangles': len(faces),
                   'triangles': len(lo_faces), 'texturePixels': count,
                   'nearestDistanceP95': float(np.quantile(distances, .95))}
    bpy.data.objects.remove(low, do_unlink=True)
    return lo_points, lo_faces, uv, np.rint(255 * np.stack(maps)).astype(np.uint8), measurement


def cached_part(name):
    WORK.mkdir(parents=True, exist_ok=True)
    cache = WORK / f'{name}.npz'
    path = raw_file(name)
    source = path.stat()
    recipe = Path(__file__).stat()
    stamp = f'{path.name}:{source.st_size}:{source.st_mtime_ns}:{recipe.st_mtime_ns}:{bpy.app.version_string}'
    if cache.exists():
        with np.load(cache) as data:
            if data['stamp'].item() == stamp:
                return data['points'], data['faces'], data['uv'], data['maps'], json.loads(data['report'].item())
    points, faces, uv, maps, report = bake_part(name, PARTS[name])
    np.savez_compressed(cache, stamp=stamp, points=points, faces=faces, uv=uv, maps=maps, report=json.dumps(report))
    print(f'{name}: {report}', flush=True)
    return points, faces, uv, maps, report
