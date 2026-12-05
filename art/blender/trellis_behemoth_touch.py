"""Claude's finishing pass on the TRELLIS behemoth (2026-11-24).

The bake cools every steel pixel toward blue, so the barding reads as painted navy plate.
The concept is dark blackened iron with a warm red saddle cloth: pull blue-leaning pixels
back to a warm neutral iron, keep the red cloth and the alpha-tested fur cards untouched.
"""
import numpy as np

SIZE = 2048


def _image(prefix):
    import bpy
    for image in bpy.data.images:
        if image.name.startswith(prefix):
            return image
    raise KeyError(prefix)


def apply(rig, parts, material, signal):
    color = _image('T4C-Behemoth-color')
    rgb = np.empty(SIZE * SIZE * 4, np.float32)
    color.pixels.foreach_get(rgb)
    rgb = rgb.reshape(SIZE, SIZE, 4)

    keep = np.zeros((SIZE, SIZE), bool)
    keep[1536:, 1024:1536] = True                 # fur cards (alpha channel lives here)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    bluish = (b > r + .01) & ~keep
    luma = rgb[..., :3] @ np.array((.3, .59, .11), np.float32)
    iron = luma[..., None] * np.array((1.05, 1.0, .93), np.float32)
    mix = np.clip((b - r) * 9, .55, .85)[..., None]
    rgb[..., :3] = np.where(bluish[..., None], rgb[..., :3] + (iron - rgb[..., :3]) * mix, rgb[..., :3])
    print('[touch] neutralised pixels:', int(bluish.sum()))

    color.pixels.foreach_set(rgb.ravel())
    color.update()
    color.pack()
