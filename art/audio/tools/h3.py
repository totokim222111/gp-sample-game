"""MiniMax H3 job runner for ccta audio (shared ComfyUI FIFO etiquette).

Usage:
  python h3.py submit <jobs.json> [--only id1,id2]   # submit every job without a receipt, once, at queue end
  python h3.py wait   <jobs.json> [--only ...]       # wait on our own prompt_ids, download FLACs into art/audio/raw/
  python h3.py status <jobs.json>

A job is {id, prompt, frames, seed, ref (optional path to reference wav), ctx (optional context-window frames)}.
Receipts (art/audio/jobs/receipts/<id>.json) are written BEFORE the POST with a client-chosen prompt_id,
so a lost HTTP response never leads to a second submission. Never resubmit a job that has a receipt.
"""
import argparse
import hashlib
import json
import sys
import time
import uuid
from pathlib import Path

import requests

BASE = "http://127.0.0.1:8188"
AUDIO = Path(__file__).resolve().parents[1]
RECEIPTS = AUDIO / "jobs" / "receipts"
RAW = AUDIO / "raw"
PROJECT = "ccta"
UNET = "DasiwaMinimaxH3_dasiwaHybridV4Turbo_int8.safetensors"


def node(kind, **inputs):
    return {"class_type": kind, "inputs": inputs}


def graph(job, prefix, ref_name=None):
    g = {
        "1": node("UNETLoader", unet_name=UNET, weight_dtype="default"),
        "2": node("MiniMaxH3SigmaShift", model=["1", 0], shift_video=12, shift_audio=3),
        "3": node("CLIPLoader", clip_name="qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors", type="minimax", device="default"),
        "4": node("VAELoader", vae_name="minimax_h3_video_vae_fp16.safetensors"),
        "5": node("VAELoader", vae_name="minimax_h3_audio_vae_fp32.safetensors"),
        "8": node("RandomNoise", noise_seed=int(job["seed"])),
        "9": node("KSamplerSelect", sampler_name="euler"),
        "13": node("SaveAudio", filename_prefix=prefix),
    }
    model = ["2", 0]
    if job.get("ctx"):
        g["16"] = node("MiniMaxH3ContextWindows", model=["2", 0], context_length=job["ctx"],
                       context_overlap=job.get("ctx_overlap", 107), fuse_method="pyramid",
                       freenoise=True, split_conds_to_windows=False)
        model = ["16", 0]
    if ref_name:
        g["14"] = node("LoadAudio", audio=ref_name)
        g["6"] = node("MiniMaxH3ReferenceToVideo", clip=["3", 0], audio_vae=["5", 0], prompt=job["prompt"],
                      width=32, height=32, length=job["frames"], ref_image_size="match",
                      **{"ref_audios.ref_audio_0": ["14", 0]})
    else:
        g["6"] = node("MiniMaxH3ImageToVideo", clip=["3", 0], vae=["4", 0], prompt=job["prompt"],
                      width=32, height=32, length=job["frames"])
    g["7"] = node("BasicGuider", model=model, conditioning=["6", 0])
    g["10"] = node("BasicScheduler", model=model, scheduler="simple", steps=8, denoise=1)
    g["11"] = node("SamplerCustomAdvanced", noise=["8", 0], guider=["7", 0], sampler=["9", 0],
                   sigmas=["10", 0], latent_image=["6", 1])
    g["15"] = node("LTXVSeparateAVLatent", av_latent=["11", 0])
    g["12"] = node("VAEDecodeAudio", samples=["15", 1], vae=["5", 0])
    g["13"]["inputs"]["audio"] = ["12", 0]
    if "save_gain_db" in job:
        g["17"] = node("AudioAdjustVolume", audio=["12", 0], volume=job["save_gain_db"])
        g["13"]["inputs"]["audio"] = ["17", 0]
    return g


def upload_ref(path):
    path = Path(path)
    if not path.is_absolute():
        path = AUDIO / path
    digest = hashlib.sha256(path.read_bytes()).hexdigest()[:12]
    name = f"ccta-ref-{path.stem}-{digest}.wav"
    with path.open("rb") as f:
        r = requests.post(BASE + "/upload/image", files={"image": (name, f, "audio/wav")},
                          data={"type": "input", "subfolder": "ccta", "overwrite": "true"}, timeout=60)
    r.raise_for_status()
    j = r.json()
    return (j.get("subfolder", "") + "/" + j["name"]).lstrip("/"), digest


def load(jobs_path, only):
    jobs = json.loads(Path(jobs_path).read_text(encoding="utf8"))
    if only:
        keep = set(only.split(","))
        jobs = [j for j in jobs if j["id"] in keep]
    return jobs


def submit(jobs):
    RECEIPTS.mkdir(parents=True, exist_ok=True)
    ref_cache = {}
    for job in jobs:
        rec = RECEIPTS / (job["id"] + ".json")
        if rec.exists():
            continue
        ref_name = None
        if job.get("ref"):
            if job["ref"] not in ref_cache:
                ref_cache[job["ref"]] = upload_ref(job["ref"])
            ref_name, ref_digest = ref_cache[job["ref"]]
        uid = str(uuid.uuid4())
        prefix = f"{PROJECT}/audio/{job['id']}-{uid[:8]}"
        receipt = {"id": job["id"], "prompt_id": uid, "client_id": uid, "prefix": prefix, "job": job,
                   "ref_uploaded": ref_name, "submitted": time.strftime("%Y-%m-%dT%H:%M:%S")}
        with rec.open("x", encoding="utf8") as f:
            json.dump(receipt, f, ensure_ascii=False, indent=1)
        r = requests.post(BASE + "/prompt", json={"prompt_id": uid, "client_id": uid,
                                                  "prompt": graph(job, prefix, ref_name)}, timeout=60)
        if r.status_code != 200:
            receipt["submit_error"] = r.text[:2000]
            rec.write_text(json.dumps(receipt, ensure_ascii=False, indent=1), encoding="utf8")
            print("SUBMIT FAILED", job["id"], r.text[:400], flush=True)
            continue
        receipt["prompt_id"] = r.json()["prompt_id"]
        rec.write_text(json.dumps(receipt, ensure_ascii=False, indent=1), encoding="utf8")
        print("submitted", job["id"], receipt["prompt_id"], flush=True)


def wait(jobs, timeout_s=6 * 3600):
    RAW.mkdir(parents=True, exist_ok=True)
    pending = []
    for job in jobs:
        rec = RECEIPTS / (job["id"] + ".json")
        if not rec.exists():
            print("no receipt", job["id"]); continue
        receipt = json.loads(rec.read_text(encoding="utf8"))
        if receipt.get("submit_error"):
            print("skip (submit error)", job["id"]); continue
        if (RAW / (job["id"] + ".flac")).exists():
            continue
        pending.append((rec, receipt))
    t0 = time.time()
    while pending and time.time() - t0 < timeout_s:
        still = []
        for rec, receipt in pending:
            try:
                res = requests.get(BASE + "/history/" + receipt["prompt_id"], timeout=20).json().get(receipt["prompt_id"])
            except requests.RequestException:
                still.append((rec, receipt)); continue
            if not res:
                still.append((rec, receipt)); continue
            if res["status"]["status_str"] != "success":
                receipt["error"] = str(res["status"]["messages"][-1])[:1500]
                rec.write_text(json.dumps(receipt, ensure_ascii=False, indent=1), encoding="utf8")
                print("FAILED", receipt["id"], receipt["error"][:300], flush=True)
                continue
            out = res["outputs"]["13"]["audio"][0]
            data = requests.get(BASE + "/view", params=out, timeout=120)
            data.raise_for_status()
            target = RAW / (receipt["id"] + ".flac")
            temp = target.with_suffix('.flac.part')
            temp.write_bytes(data.content)
            receipt["sha256"] = hashlib.sha256(data.content).hexdigest()
            receipt["done"] = time.strftime("%Y-%m-%dT%H:%M:%S")
            stamps = {event: entry.get('timestamp') for event, entry in res['status']['messages']}
            if stamps.get('execution_start') is not None and stamps.get('execution_success') is not None:
                receipt['execution_seconds'] = (stamps['execution_success'] - stamps['execution_start']) / 1000
            rec.write_text(json.dumps(receipt, ensure_ascii=False, indent=1), encoding="utf8")
            temp.replace(target)
            print("done", receipt["id"], flush=True)
        pending = still
        if pending:
            time.sleep(6)
    print("remaining", len(pending))


def status(jobs):
    for job in jobs:
        rec = RECEIPTS / (job["id"] + ".json")
        raw = RAW / (job["id"] + ".flac")
        print(job["id"], "raw" if raw.exists() else ("receipt" if rec.exists() else "-"))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["submit", "wait", "status"])
    ap.add_argument("jobs")
    ap.add_argument("--only")
    a = ap.parse_args()
    js = load(a.jobs, a.only)
    {"submit": submit, "wait": wait, "status": status}[a.cmd](js)
