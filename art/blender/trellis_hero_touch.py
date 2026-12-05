"""Project-local finishing edits applied after assembling the working .blend.

Claude's final pass on the T1-B lancer (2026-11-24):
- hands read as salmon boxing gloves: shift toward natural skin, shrink 10% about the wrist
- pauldrons balloon past the silhouette: shrink about the shoulder joint, keep left larger
- steel goes nearly black under the dusk key light: less metallic, slightly brighter base
"""
import numpy as np

BODY_TILES = 12          # atlas tiles 0..11 are body parts; 12 is the spearhead, 13+ legacy swatches
TILE = 512
SIZE = 2048


def _scale_about(ob, pivot, factor):
    local = ob.matrix_world.inverted() @ pivot
    for vertex in ob.data.vertices:
        vertex.co = local + (vertex.co - local) * factor


def _joint(rig, bone):
    return rig.matrix_world @ rig.data.bones[bone].head_local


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


def _uv_rect(ob):
    uv = np.array([loop.uv[:] for loop in ob.data.uv_layers.active.data])
    lo = np.clip(np.floor(uv.min(axis=0) * SIZE).astype(int) - 2, 0, SIZE)
    hi = np.clip(np.ceil(uv.max(axis=0) * SIZE).astype(int) + 2, 0, SIZE)
    return lo, hi


def apply(rig, parts, material, blade):
    # Shape: smaller fists, tighter pauldrons (left stays the heavy one).
    for side in ('l', 'r'):
        hand = parts.get('hand_' + side)
        if hand:
            _scale_about(hand, _joint(rig, 'hand_' + side), .9)
        shoulder = parts.get('shoulder_' + side)
        if shoulder:
            _scale_about(shoulder, _joint(rig, 'upperarm_' + side), .9 if side == 'l' else .82)

    color = _image(material, 'T1B-base-color')
    orm = _image(material, 'T1B-orm')
    rgb = _pixels(color)
    mro = _pixels(orm)

    # Hands: pull the saturated pink toward a warm, slightly weathered skin tone.
    if 'hand_r' in parts:
        (x0, y0), (x1, y1) = _uv_rect(parts['hand_r'])
        region = rgb[y0:y1, x0:x1, :3]
        luma = region @ np.array((.3, .59, .11), np.float32)
        skin = luma[..., None] * np.array((1.16, .97, .84), np.float32)
        rgb[y0:y1, x0:x1, :3] = np.clip(region + (skin - region) * .62, 0, 1)

    # Steel: keep it metal, but let the diffuse term catch the dusk ambient.
    rows = (BODY_TILES + 3) // 4 * TILE
    body = np.zeros((SIZE, SIZE), bool)
    for tile in range(BODY_TILES):
        x, y = tile % 4 * TILE, tile // 4 * TILE
        body[y:y+TILE, x:x+TILE] = True
    body[rows:] = False
    metal = mro[..., 2]
    steel = body & (metal > .45)
    rgb[steel, :3] = np.clip(rgb[steel, :3] * 1.12 + .02, 0, 1)
    mro[body, 2] = metal[body] * .7
    mro[body, 1] = np.clip(mro[body, 1] + .04, 0, 1)

    _store(color, rgb)
    _store(orm, mro)
