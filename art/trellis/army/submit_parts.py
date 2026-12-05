"""Submit the pilot parts at the shared queue's tail, then collect by receipt."""
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import importlib.util
import json
from pathlib import Path

import requests

HERE = Path(__file__).resolve().parent
SHARED = Path('../comfyui/trellis/trellis_queue.py')
spec = importlib.util.spec_from_file_location('trellis_queue', SHARED)
shared = importlib.util.module_from_spec(spec)
spec.loader.exec_module(shared)


def collect(record):
    with requests.Session() as session:
        session.trust_env = False
        shared.collect(session, record)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('parts', nargs='+')
    args = parser.parse_args()
    pending = []
    with requests.Session() as session, ThreadPoolExecutor(max_workers=4) as pool:
        session.trust_env = False
        for part in args.parts:
            output = HERE / 'raw' / f'{part}-dense.glb'
            receipt = output.with_suffix('.glb.comfy.json')
            if output.is_file():
                continue
            if receipt.is_file():
                record = json.loads(receipt.read_text('utf8'))
                print('Resume', part, record['prompt_id'], flush=True)
            else:
                record = shared.submit(session, argparse.Namespace(
                    input=HERE / 'images' / f'{part}.png', output=output,
                    project='ccta', precision='bf16', mesh='dense'))
            pending.append(pool.submit(collect, record))
        for result in as_completed(pending):
            result.result()


if __name__ == '__main__':
    main()
