"""Claude's finishing pass on the TRELLIS hound (2026-11-24).

The bake came back as a pale, blotchy white wolf that reads as a ghost in the courtyard.
These are war dogs in leather harness: pull the pale fur down to a dark, warm grey-brown
while leaving the saturated leather and studs alone.
"""
import bpy
import numpy as np


def _image(prefix, *words):
    for image in bpy.data.images:
        name = image.name.lower()
        if image.name.startswith(prefix) and any(w in name for w in words):
            return image
    raise KeyError(prefix)


def apply(rig, parts, material, signal):
    image = _image('T5B-hound', 'color')
    size = image.size[0]
    px = np.empty(size * size * 4, np.float32)
    image.pixels.foreach_get(px)
    px = px.reshape(size, size, 4)
    rgb = px[..., :3]
    spread = rgb.max(axis=-1) - rgb.min(axis=-1)
    luma = rgb @ np.array((.3, .59, .11), np.float32)
    fur = (spread < .12) & (luma > .22)
    dark = luma[..., None] * np.array((.62, .55, .48), np.float32) + .02
    rgb[fur] = rgb[fur] + (dark[fur] - rgb[fur]) * .8
    px[..., :3] = np.clip(rgb, 0, 1)
    image.pixels.foreach_set(px.ravel())
    image.update()
    image.pack()
    print('[touch] hound fur pixels:', int(fur.sum()))
