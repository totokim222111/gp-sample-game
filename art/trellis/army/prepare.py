"""Extract individual reconstruction inputs from the two ImageGen sheets."""
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

IMAGES = Path(__file__).parent / 'images'
SHEETS = {
    'body': ('', 'torso', 'pelvis', 'upperarm', 'forearm', 'hand', 'thigh', 'shin', 'foot', ''),
    'equipment': ('', 'grunt-helm', 'spear', 'cape', '', '',
                  'shield-helm', 'dagger', 'shield', 'cuirass'),
}
ROTATIONS = {'upperarm': 34, 'forearm': 15, 'hand': -35}


def extract(sheet, name, position):
    slot, row = position % 5, position // 5
    x = round(sheet.width * slot / 5)
    box = (x + 5, row * 512 + 4, round(sheet.width * (slot + 1) / 5) - 5, (row + 1) * 512 - 4)
    crop = np.asarray(sheet.crop(box)).copy()
    if name in SHEETS['body']:
        # The body sheet came back on a light studio grid. Extract the object silhouette.
        foreground = np.uint8(crop[:, :, :3].min(axis=2) < 208) * 255
        foreground = cv2.morphologyEx(foreground, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    else:
        foreground = np.uint8(crop[:, :, 3] >= 112) * 255
    contours, _ = cv2.findContours(foreground, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    opaque = np.zeros(foreground.shape, np.uint8)
    cv2.drawContours(opaque, [max(contours, key=cv2.contourArea)], 0, 255, cv2.FILLED)
    crop[:, :, 3] = opaque
    part = Image.fromarray(crop)
    if name in ROTATIONS:
        part = part.rotate(ROTATIONS[name], Image.Resampling.BICUBIC, expand=True)
    part.crop(part.getbbox()).save(IMAGES / f'{name}.png')


if __name__ == '__main__':
    for name, parts in SHEETS.items():
        with Image.open(IMAGES / f'concept-{name}.png') as image:
            for index, part in enumerate(parts):
                if part:
                    extract(image, part, index)
