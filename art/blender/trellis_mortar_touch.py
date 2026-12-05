"""Claude's finishing pass on the TRELLIS mortar (2026-11-24).

In the courtyard shade the mortar collapses into one black lump. Lift the wooden carriage to
a readable warm oak and the barrel to worn iron, and drop the metalness so it catches ambient.
"""
import bpy
import numpy as np


def _image(prefix, *words):
    for image in bpy.data.images:
        name = image.name.lower()
        if image.name.startswith(prefix) and any(w in name for w in words):
            return image
    return None


def _edit(image, fn):
    size = image.size[0]
    px = np.empty(size * size * 4, np.float32)
    image.pixels.foreach_get(px)
    px = px.reshape(size, size, 4)
    fn(px)
    image.pixels.foreach_set(np.clip(px, 0, 1).ravel())
    image.update()
    image.pack()


def apply(rig, parts, material, signal):
    color = _image('T5B-mortar', 'color')

    def lift(px):
        rgb = px[..., :3]
        spread = rgb.max(axis=-1) - rgb.min(axis=-1)
        wood = (spread > .05) & (rgb[..., 0] > rgb[..., 2])
        rgb[wood] = rgb[wood] * np.array((1.85, 1.65, 1.45), np.float32) + .02
        rgb[~wood] = rgb[~wood] * 1.55 + .035
        print('[touch] mortar wood pixels:', int(wood.sum()))

    _edit(color, lift)
    orm = _image('T5B-mortar', 'orm')
    if orm is not None:
        def soften(px):
            px[..., 2] *= .6
        _edit(orm, soften)
