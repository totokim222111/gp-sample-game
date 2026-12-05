"""Pack the skin and weapon material sets while preserving the source PBR channels."""
from io import BytesIO

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt

from common import WORK

# All maps in a material use the same UV layout. Four-texel padding at the
# smallest authored map becomes eight texels at the full color resolution.
TILES = {
    "Body": (0, 0, 512, 512), "hair": (512, 0, 512, 512),
    "jacket PBR": (1024, 0, 512, 512), "Face": (1536, 0, 512, 512),
    "FaceMouth": (0, 512, 256, 256), "EyeIris": (256, 512, 256, 256),
    "EyeWhite": (512, 512, 256, 256), "boot_l PBR": (768, 512, 384, 384),
    "boot_l PBR.001": (1152, 512, 384, 384), "shorts PBR": (1536, 512, 512, 512),
    "halter": (0, 896, 640, 384), "stockings": (640, 896, 640, 384),
    "gloves": (1280, 1024, 256, 256), "pouch PBR": (1536, 1024, 384, 384),
    "Pouch webbing PBR": (1920, 1024, 128, 512), "Pouch buckle blue tabs": (0, 1280, 32, 32),
    "Pouch buckle": (32, 1280, 32, 32), "Cable blue": (64, 1280, 32, 32),
    "Jacket lining": (96, 1280, 32, 32), "Flask": (128, 1280, 256, 128),
}
CHANNELS = {"color": (0, 0, 0, 255), "normal": (128, 128, 255), "orm": (255, 255, 0)}


def srgb(linear):
    return np.where(linear < .0031308, linear*12.92, 1.055*linear**(1/2.4)-.055)


def image(glb, info):
    return Image.open(BytesIO(glb.image(info["index"])[1])) if info else None


def material_images(glb, mat):
    pbr = mat["pbrMetallicRoughness"]
    color = image(glb, pbr.get("baseColorTexture"))
    color_factor = np.asarray(pbr.get("baseColorFactor", [1, 1, 1, 1]))
    rgba_factor = np.r_[srgb(color_factor[:3]), color_factor[3]]
    if color is None:
        color = Image.new("RGBA", (2, 2), tuple(np.rint(rgba_factor*255).astype(int)))
    else:
        rgba = np.array(color.convert("RGBA"))
        if mat.get("alphaMode") not in ("MASK", "BLEND"):
            rgba[:, :, 3] = 255
        if mat.get("alphaCutoff", .5) != .5:
            rgba[:, :, 3] = np.rint(np.clip(rgba[:, :, 3] / 255 + .5 - mat["alphaCutoff"], 0, 1)*255)
        color = Image.fromarray(np.rint(rgba*rgba_factor).astype(np.uint8))
    normal = image(glb, mat.get("normalTexture"))
    normal = normal.convert("RGB") if normal else Image.new("RGB", (2, 2), CHANNELS["normal"])
    orm = image(glb, pbr.get("metallicRoughnessTexture"))
    rough, metal = pbr.get("roughnessFactor", 1), pbr.get("metallicFactor", 1)
    if orm:
        rgb = np.array(orm.convert("RGB"))
        rgb[:, :, 1] = np.rint(rgb[:, :, 1]*rough)
        rgb[:, :, 2] = np.rint(rgb[:, :, 2]*metal)
        if not mat.get("occlusionTexture"):
            rgb[:, :, 0] = 255
        orm = Image.fromarray(rgb)
    else:
        orm = Image.new("RGB", (2, 2), (255, round(rough*255), round(metal*255)))
    return {"color": color, "normal": normal, "orm": orm}


def extract(map_, bounds, size, repeat):
    x0, y0, x1, y1 = bounds
    if repeat > 1:
        repeated = Image.new(map_.mode, (map_.width, map_.height*repeat))
        for i in range(repeat):
            repeated.paste(map_, (0, i*map_.height))
        map_ = repeated
        y0, y1 = (y0 % 1)/repeat, ((y0 % 1) + y1 - bounds[1])/repeat
    box = (x0*map_.width, y0*map_.height, x1*map_.width, y1*map_.height)
    return map_.resize(size, Image.Resampling.BICUBIC, box)


class Atlas:
    def __init__(self, size):
        self.size = size
        self.maps = {name: Image.new("RGBA" if name == "color" else "RGB", (size, size), neutral)
                     for name, neutral in CHANNELS.items()}

    def paint(self, uv, images, tile, bounds=(0, 0, 1, 1), bake=None, repeat=1, skin_faces=None):
        x, y, w, h = tile
        pad = min(8, w//4, h//4)
        inner = (w-2*pad, h-2*pad)
        keep_skin = None
        if skin_faces is not None:
            # Retain only exposed skin texels. Remove even the unused texels
            # belonging to the original covered body pieces.
            visibility = Image.new("L", inner)
            raster = ImageDraw.Draw(visibility)
            for face in uv[skin_faces]*inner:
                raster.polygon([tuple(point) for point in face], fill=255)
            keep_skin = distance_transform_edt(~(np.asarray(visibility)>0), return_indices=True)
        for key, source in images.items():
            patch = extract(source, bounds, inner, repeat)
            if key == "normal" and bake:
                baked = Image.open(bake).convert("RGBA")
                a = np.asarray(baked)
                valid = (a[:, :, 3] > 0) & (a[:, :, :3].max(2) > 8)
                if valid.any():
                    distance, (row, col) = distance_transform_edt(~valid, return_indices=True)
                    filled = np.zeros(a.shape[:2]+(4,), dtype=np.uint8)
                    filled[:, :, :3] = a[row, col, :3]
                    filled[:, :, 3] = np.where(distance < 7, 105, 0)
                    patch.paste(Image.fromarray(filled).resize(inner, Image.Resampling.BICUBIC),
                                (0, 0), Image.fromarray(filled[:, :, 3]).resize(inner, Image.Resampling.BICUBIC))
            if keep_skin is not None:
                distance, (row, col) = keep_skin
                pixels = np.asarray(patch)[row, col].copy()
                pixels[distance>8] = CHANNELS[key]
                patch = Image.fromarray(pixels)
            padding = ((pad, pad), (pad, pad), (0, 0))
            padded = Image.fromarray(np.pad(np.asarray(patch), padding, mode="edge"))
            self.maps[key].paste(padded, (x, y))
        lo = np.asarray(bounds[:2])
        hi = np.asarray(bounds[2:])
        return (((uv-lo)/(hi-lo))*np.asarray([w-2*pad, h-2*pad])+[x+pad, y+pad])/self.size

    def save(self, name):
        for kind, map_ in self.maps.items():
            map_.save(WORK / f"{name}-{kind}.png")


def dressed_surfaces(glb, surfaces, outfit):
    atlas = Atlas(2048)
    parts = []
    skin = []
    for index, item in enumerate(surfaces):
        mat = glb.doc["materials"][item["material"]]
        name = mat["name"]
        data = dict(np.load(WORK / f"mesh-{index}.npz"))
        # Imported material primitives can reference a shared vertex buffer.
        # Compact it before computing atlas bounds or growing the game mesh.
        used, remap = np.unique(data["indices"], return_inverse=True)
        data = {key: value[used] for key, value in data.items() if key != "indices"}
        data["indices"] = remap.reshape(-1, 3)
        if name == "Body" and outfit == "light":
            skin.append((data, mat))
            parts.append((item["source"], data))
            continue
        bounds = (0, -11, 1, 1) if name == "Pouch webbing PBR" else (0, 0, 1, 1)
        tile = (0, 1440, 1024, 608) if outfit == "light" and name == "halter" else TILES[name]
        data["uv"] = atlas.paint(np.clip(data["uv"], bounds[:2], bounds[2:]), material_images(glb, mat),
                                 tile, bounds=bounds, repeat=12 if bounds[1] < 0 else 1,
                                 bake=WORK / f"normal-{index}.png" if item["baked"] else None,
                                 skin_faces=data["indices"] if name == "Body" else None)
        parts.append((item["source"], data))
    if skin:
        # Both masks share the source body map. Rasterize their union before clearing hidden texels.
        uv = np.concatenate([data["uv"] for data, _ in skin])
        offsets = np.cumsum([0, *[len(data["uv"]) for data, _ in skin]])
        faces = np.concatenate([data["indices"] + offset for (data, _), offset in zip(skin, offsets)])
        mapped = atlas.paint(np.clip(uv, 0, 1), material_images(glb, skin[0][1]), TILES["Body"], skin_faces=faces)
        for i, (data, _) in enumerate(skin):
            data["uv"] = mapped[offsets[i]:offsets[i+1]]
    return atlas, parts
