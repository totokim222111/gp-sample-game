"""Rebuild T3-B GLBs from the already collected dense originals."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import sys

from t3b_verify import ASSETS, verify

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
WORK = ROOT / "art" / "out" / "t3b"
NAMES = ASSETS["props"] + ASSETS["terrain"]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--blender", default=os.environ.get("BLENDER_BIN") or shutil.which("blender")
                        or "blender")
    parser.add_argument("--asset", choices=NAMES, action="append")
    parser.add_argument("--threads", type=int, default=8)
    parser.add_argument("--no-preview", action="store_true")
    args = parser.parse_args()
    env = dict(os.environ)
    for directory, variables in {
        "temp":("TEMP","TMP","TMPDIR"), "config":("BLENDER_USER_CONFIG",),
        "extensions":("BLENDER_USER_EXTENSIONS",),
    }.items():
        path = WORK/directory
        path.mkdir(parents=True,exist_ok=True)
        for var in variables:
            env[var] = str(path)
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    for name in args.asset or NAMES:
        command = [args.blender,"-b","--factory-startup","-t",str(args.threads),"--python-exit-code","1",
                   "-P",str(HERE/"t3b_blender.py"),"--",name]
        if args.no_preview:
            command.append("--no-preview")
        subprocess.run(command,cwd=ROOT,env=env,check=True)
    if args.asset is None or set(args.asset)==set(NAMES):
        verify()
        if not args.no_preview:
            subprocess.run([sys.executable,str(HERE/"t3b_sheets.py")],cwd=ROOT,env=env,check=True)


if __name__ == "__main__":
    main()
