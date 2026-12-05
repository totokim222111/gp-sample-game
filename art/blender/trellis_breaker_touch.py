"""Claude's finishing pass on the TRELLIS gate breaker (2026-11-24).

- forearms came back as pale bare skin: repaint them as dark oiled leather and iron vambraces
- pauldrons balloon past the silhouette: shrink about the shoulder joint
- steel reads as dull brown under dusk light: brighter, less metallic so it catches ambient
"""
import numpy as np

SIZE = 2048


def _image(material, prefix):
    for node in material.node_tree.nodes:
        if node.type == 'TEX_IMAGE' and node.image and node.image.name.startswith(prefix):
            return node.image
    raise KeyError(prefix)


def _pixels(image):
    return np.array(image.pixels[:], np.float32).reshape(SIZE, SIZE, 4)


def _store(image, values):
    image.pixels.foreach_set(values.ravel())
    image.update()
    image.save()
    image.pack()


def _uv_mask(ob):
    """Rasterise an object's UV triangles into a pixel mask (no neighbouring islands)."""
    mesh = ob.data
    uv = mesh.uv_layers.active.data
    mask = np.zeros((SIZE, SIZE), bool)
    mesh.calc_loop_triangles()
    for tri in mesh.loop_triangles:
        pts = np.array([uv[i].uv[:] for i in tri.loops]) * SIZE
        lo = np.floor(pts.min(axis=0)).astype(int) - 1
        hi = np.ceil(pts.max(axis=0)).astype(int) + 1
        lo = np.clip(lo, 0, SIZE - 1); hi = np.clip(hi, 0, SIZE)
        if (hi <= lo).any():
            continue
        ys, xs = np.mgrid[lo[1]:hi[1], lo[0]:hi[0]] + .5
        a, b, c = pts
        d = (b[1]-c[1])*(a[0]-c[0]) + (c[0]-b[0])*(a[1]-c[1])
        if abs(d) < 1e-9:
            continue
        w0 = ((b[1]-c[1])*(xs-c[0]) + (c[0]-b[0])*(ys-c[1])) / d
        w1 = ((c[1]-a[1])*(xs-c[0]) + (a[0]-c[0])*(ys-c[1])) / d
        inside = (w0 >= -.02) & (w1 >= -.02) & (1 - w0 - w1 >= -.02)
        mask[lo[1]:hi[1], lo[0]:hi[0]] |= inside
    return mask


def _scale_about(ob, pivot, factor):
    local = ob.matrix_world.inverted() @ pivot
    for vertex in ob.data.vertices:
        vertex.co = local + (vertex.co - local) * factor


def _bone_head(rig, *names):
    for name in names:
        if name in rig.data.bones:
            return rig.matrix_world @ rig.data.bones[name].head_local
    return None


def apply(rig, parts, material, signal):
    print('[touch] pieces:', sorted(parts))

    # Pauldrons: pull them in about the shoulder joint.
    for name, ob in parts.items():
        if name.startswith('shoulder'):
            side = 'l' if name.endswith('l') else 'r'
            pivot = _bone_head(rig, 'arm_' + side, 'arm' + side, 'arm.' + side)
            if pivot is not None:
                _scale_about(ob, pivot, .9)

    color = _image(material, 'Breaker-color')
    orm = _image(material, 'Breaker-ORM')
    rgb = _pixels(color)
    mro = _pixels(orm)

    # Forearms (and their elbow balls): pale skin -> dark leather with iron plates.
    fore = np.zeros((SIZE, SIZE), bool)
    for name, ob in parts.items():
        if 'fore' in name and ob.type == 'MESH' and ob.data.uv_layers:
            fore |= _uv_mask(ob)
    if fore.any():
        region = rgb[fore, :3]
        luma = region @ np.array((.3, .59, .11), np.float32)
        bright = luma > .62                       # former highlights become worn iron
        leather = np.array((.36, .27, .21), np.float32)
        iron = np.array((.47, .47, .46), np.float32)
        tone = np.where(bright[:, None], iron, leather)
        rgb[fore, :3] = np.clip(tone * (.55 + .65 * luma[:, None]), 0, 1)
        mro[fore, 2] = np.where(bright, .75, .05)
        mro[fore, 1] = np.where(bright, .45, .72)
        print('[touch] forearm pixels:', int(fore.sum()))

    # Steel everywhere on the body tiles: brighter, a little less metallic.
    body = np.zeros((SIZE, SIZE), bool)
    body[:3 * 512, :] = True                      # tiles 0..11 live in the first three rows
    steel = body & (mro[..., 2] > .45) & ~fore
    rgb[steel, :3] = np.clip(rgb[steel, :3] * 1.14 + .02, 0, 1)
    mro[body & ~fore, 2] *= .75

    _store(color, rgb)
    _store(orm, mro)
