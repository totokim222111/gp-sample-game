"""Fetch only the locked CC0 asset data. This script never imports downloaded content."""
import hashlib
import io
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import Request, urlopen
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parent
DEST = ROOT / "sources"


def download(entry):
    dest = DEST / entry["file"]
    def digest(data):
        return hashlib.sha256(data).hexdigest()
    if dest.exists() and digest(dest.read_bytes()) == entry["sha256"]:
        return
    with urlopen(Request(entry["url"], headers={"User-Agent": "CourtyardLancer-Art/1"}), timeout=90) as response:
        data = response.read()
    if "member" in entry:
        data = ZipFile(io.BytesIO(data)).read(entry["member"])
    if digest(data) != entry["sha256"]:
        raise ValueError(f"Source checksum mismatch for {dest.name}")
    dest.write_bytes(data)


if __name__ == "__main__":
    DEST.mkdir(exist_ok=True)
    with ThreadPoolExecutor(6) as pool:
        for manifest in ["sources.json", "hero-sources.json", "army-sources.json"]:
            list(pool.map(download, json.loads((ROOT / manifest).read_text())))
