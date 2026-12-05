"""Extract TRELLIS inputs from concept sheets and collect each queue receipt."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from importlib.util import module_from_spec, spec_from_file_location
import hashlib
import json
from pathlib import Path
from types import SimpleNamespace

import cv2
import numpy as np
from PIL import Image
import requests


ROOT = Path(__file__).resolve().parent
QUEUE = Path('../comfyui/trellis/trellis_queue.py')
spec = spec_from_file_location('ccta_queue', QUEUE)
queue = module_from_spec(spec)
spec.loader.exec_module(queue)


def isolate(image, box, opacity):
    rgba = np.array(image.crop(tuple(box)).convert('RGBA'))
    alpha = rgba[..., 3]
    core = (alpha >= opacity).astype(np.uint8)
    _, labels, stats, _ = cv2.connectedComponentsWithStats(core)
    if len(stats) < 2:
        raise ValueError(f'No opaque subject in {box}')
    main = labels == (1 + stats[1:, cv2.CC_STAT_AREA].argmax())
    main = cv2.morphologyEx(main.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    edge = cv2.dilate(main, np.ones((3, 3), np.uint8))
    rgba[..., 3] = np.where(main, 255, np.where(edge, np.clip((alpha.astype(float)-opacity+18)*11, 0, 220), 0))
    cutout = Image.fromarray(rgba)
    return cutout.crop(cutout.getchannel('A').getbbox())


def inputs(kind, revised=False):
    folder = ROOT / kind
    spec = json.loads((folder / 'inputs.json').read_text('utf8'))
    image = Image.open(folder / 'images/concept.png')
    for part, box in spec['boxes'].items():
        suffix = ''
        original = folder / f'raw/t5b-{part}-dense.glb'
        if revised and not original.exists():
            # Use a tighter opacity matte for the revised input and turn slender
            # castings sideways so the reconstruction sees one isolated part.
            suffix = '-r1'
        elif revised:
            continue
        path = folder / f'images/{part}{suffix}.png'
        cutout = isolate(image, box, spec.get('opacity',203)+(10 if suffix else 0))
        turn = -90 if suffix and kind!='hound' and part in ('forearm','shin','thigh') else 0
        if turn:
            cutout = cutout.rotate(turn, expand=True)
        cutout.save(path)
        receipt = original.with_suffix('.glb.comfy.json')
        if suffix and receipt.exists():
            old_hash = json.loads(receipt.read_text('utf8'))['input_sha256']
            if hashlib.sha256(queue.prepare_image(path)).hexdigest()==old_hash:
                cutout.rotate(4, Image.Resampling.BICUBIC, expand=True).save(path)
        yield path, folder / f'raw/t5b-{part}{suffix}-dense.glb'


def collect(task, resume_only=False):
    path, output = task
    receipt = output.with_suffix('.glb.comfy.json')
    if output.exists():
        if not receipt.exists():
            raise ValueError(f'Missing queue receipt for {output}')
        return
    if resume_only and not receipt.exists():
        return
    with requests.Session() as session:
        session.trust_env = False
        if receipt.exists():
            record = json.loads(receipt.read_text('utf8'))
        else:
            record = queue.submit(session, SimpleNamespace(input=path,output=output,project='ccta',
                                                           mesh='dense',precision='bf16'))
        queue.collect(session, record)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('kinds', nargs='+')
    parser.add_argument('--submit', action='store_true')
    parser.add_argument('--revised', action='store_true')
    parser.add_argument('--resume', action='store_true')
    args = parser.parse_args()
    tasks = [task for kind in args.kinds for task in inputs(kind,args.revised)]
    errors = []
    if args.submit or args.resume:
        # Each worker waits for one receipt. A small window limits local RAM
        # and polling load while keeping new submissions at the normal tail.
        with ThreadPoolExecutor(max_workers=4) as pool:
            jobs = {pool.submit(collect, task, args.resume):task for task in tasks}
            for job, (_, output) in jobs.items():
                try:
                    job.result()
                except Exception as error:
                    errors.append((output.name,str(error)))
                    print(output.name,error,flush=True)
    if errors:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
