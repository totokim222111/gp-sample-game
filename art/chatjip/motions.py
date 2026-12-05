"""Retarget CC0 motion and preserve the authored double-ended spear arcs."""
from pathlib import Path

import numpy as np
from scipy.spatial.transform import Rotation, Slerp
from scipy.ndimage import gaussian_filter1d

import retarget_motion as fable

from common import Glb, WORK

# The read-only Fable solver is numpy based. Its command-line initialization
# also loads bpy for writing .blend files, which the game export does not use.
fable.np = np
fable.Rotation = Rotation
Skeleton = fable.Skeleton

PUBLIC = {
    "idle": (1, "Idle_Loop", True), "walk": (1, "Walk_Loop", True),
    "dash": (1, "Sprint_Loop", True), "exhaust": (1, "Walk_Formal_Loop", True),
    "carry": (2, "Walk_Carry_Loop", True), "carryIdle": (1, "Idle_Loop", True),
    "roll": (1, "Roll", False), "flinch": (1, "Hit_Chest", False),
    "down": (2, "Hit_Knockback", False), "getUp": (2, "LayToIdle", False),
    "airborne": (1, "Jump_Loop", False), "death": (1, "Death01", False),
    "lift": (1, "PickUp_Table", False), "drink": (2, "Consume", False),
    "recover": (2, "Melee_Hook_Rec", False), "toss": (2, "OverhandThrow", False),
    "blood": (1, "Spell_Simple_Shoot", False), "awaken": (1, "Spell_Simple_Enter", False),
}
PROP = {"lift", "carry", "carryIdle", "slam", "toss"}
ONE_HAND = {"drink", "blood", "awaken"}
LOCOMOTION = {"walk": 6, "dash": 10, "exhaust": 3, "carry": 4.2}
AXIS = np.array([0., 1., 0.])


def unit(v):
    return v / max(np.linalg.norm(v), 1e-12)


def rot_between(a, b):
    dot = np.clip(a @ b, -1, 1)
    axis = np.cross(a, b)
    if dot < -.99999:
        axis = np.cross(a, [0, 0, 1] if abs(a[2]) < .9 else [0, 1, 0])
    return Rotation.from_rotvec(unit(axis)*np.arccos(dot)).as_matrix()


def times_for(glb):
    return {a["name"]: round(60*max(glb.doc["accessors"][s["input"]]["max"][0] for s in a["samplers"]))
            for a in glb.doc["animations"]}


def legacy_sample(source, name, ticks):
    times = np.arange(ticks+1)/60
    local_t = np.repeat(source.translation[None], len(times), axis=0)
    local_q = np.repeat(source.rotation[None], len(times), axis=0)
    air = next(a for a in source.glb.doc["animations"] if a["name"] == name)
    for channel in air["channels"]:
        node, prop = channel["target"]["node"], channel["target"]["path"]
        sampler = air["samplers"][channel["sampler"]]
        keys = source.glb.array(sampler["input"]).ravel()
        data = source.glb.array(sampler["output"])
        if prop == "rotation":
            if len(keys) == 1:
                local_q[:, node] = data[0]
            elif sampler.get("interpolation") == "STEP":
                local_q[:, node] = data[np.searchsorted(keys, times, side="right").clip(1, len(keys))-1]
            else:
                local_q[:, node] = Slerp(keys, Rotation.from_quat(data))(times.clip(keys[0], keys[-1])).as_quat()
        elif prop == "translation":
            local_t[:, node] = np.column_stack([np.interp(times, keys, c) for c in data.T])
    shape = (*local_q.shape[:2], 3, 3)
    return source.forward(local_t, Rotation.from_quat(local_q.reshape(-1, 4)).as_matrix().reshape(shape))


def public_sample(library, target, name, spec, ticks, reference):
    version, original, loop = spec
    old_name = {"dash": "sprint", "exhaust": "walk", "carry": "walk"}.get(name, name)
    clip = fable.retarget(library, target, (old_name, name, original, version, loop), reference)
    times = np.linspace(0, clip.times[-1], ticks+1)
    out_t = np.zeros((len(times), len(target.nodes), 3))
    out_r = np.zeros((*out_t.shape[:2], 3, 3))
    for i in target.order:
        out_t[:, i] = np.column_stack([np.interp(times, clip.times, c) for c in clip.local_t[:, i].T])
        out_r[:, i] = Slerp(clip.times, Rotation.from_matrix(clip.local_r[:, i]))(times).as_matrix()
    if loop:
        out_r[-1] = out_r[0]
        out_t[-1] = out_t[0]
    return out_t, out_r, clip.feet


def attack_body(source, target, pos, rot):
    mapping = {f"J_Bip_C_{dest}": old for dest, old in
               zip(("Hips", "Spine", "Chest", "UpperChest", "Neck", "Head"),
                   ("pelvis", "spine1", "spine2", "chest", "neck", "head"))}
    for side in ("L", "R"):
        for dest, old in zip(("Shoulder", "UpperArm", "LowerArm", "Hand", "UpperLeg", "LowerLeg", "Foot", "ToeBase"),
                             ("clavicle", "upperarm", "forearm", "hand", "thigh", "shin", "foot", "toe")):
            mapping[f"J_Bip_{side}_{dest}"] = f"{old}_{side.lower()}"
    out_t = np.repeat(target.translation[None], len(pos), axis=0)
    out_w = np.repeat(target.rest_rotation[None], len(pos), axis=0)
    hip, source_hip = (skel.names[name] for skel, name in ((target, "J_Bip_C_Hips"), (source, "pelvis")))
    out_t[:, hip] += (pos[:, source_hip]-source.rest_position[source_hip]) * np.array([.94, .85, .94])
    for i in target.order:
        parent = target.parents.get(i)
        name = target.nodes[i]["name"]
        if name in mapping:
            j = source.names[mapping[name]]
            out_w[:, i] = rot[:, j] @ source.rest_rotation[j].T @ target.rest_rotation[i]
        elif parent is not None:
            out_w[:, i] = out_w[:, parent] @ target.local_rest[i]
    return out_t, fable.local_rotations(target, out_w)


def fk_frame(skel, t, r):
    p, w = skel.forward(t[None], r[None])
    return p[0], w[0]


def limb(target, t, r, p, w, a, b, c, goal, pole, final=None):
    """Aim two actual-length links at a world-space position and preserve roll."""
    start = p[a]
    line = unit(goal-start)
    upper, lower = np.linalg.norm(t[b]), np.linalg.norm(t[c])
    distance = np.clip(np.linalg.norm(goal-start), abs(upper-lower)+.002, upper+lower-.001)
    along = (upper**2-lower**2+distance**2)/(2*distance)
    elbow_dir = unit(pole-line*(pole@line))
    elbow = start+line*along+elbow_dir*np.sqrt(max(0, upper**2-along**2))
    endpoint = start+line*distance
    ua = rot_between(unit(p[b]-start), unit(elbow-start)) @ w[a]
    la = rot_between(unit(p[c]-p[b]), unit(endpoint-elbow)) @ w[b]
    r[a] = w[target.parents[a]].T @ ua
    r[b] = ua.T @ la
    r[c] = la.T @ (w[c] if final is None else final)
    return endpoint, elbow


def ids(target, side, *names):
    return tuple(target.names[f"J_Bip_{side}_{name}"] for name in names)


def hand_geometry(target, side):
    a, b, hand, mid, index, little = ids(target, side, "UpperArm", "LowerArm", "Hand", "Middle1", "Index1", "Little1")
    p, w = target.rest_position, target.rest_rotation
    forward = unit(p[mid]-p[hand])
    width = p[index]-p[little]
    width = unit(width-forward*(width@forward))
    normal = np.cross(forward, width)
    thumb, = ids(target, side, "Thumb1")
    # Choose the palm side once from the thumb pad and the original hand roll.
    palm = normal * (1 if (p[thumb]-p[hand])@normal >= 0 else -1)
    offset = w[hand].T @ ((p[mid]-p[hand])*.87 + palm*.015)
    return (a,b,hand), w[hand].T @ np.column_stack((forward, width, normal)), offset, palm


def curl(target, r, side, palm):
    for finger in ("Index", "Middle", "Ring", "Little"):
        for j, angle in enumerate((52, 74, 49), start=1):
            i, = ids(target, side, f"{finger}{j}")
            end, = ids(target, side, f"{finger}{min(j+1,3)}")
            p, w = target.rest_position, target.rest_rotation
            direction = unit(p[end]-p[i]) if j < 3 else unit(p[i]-p[target.parents[i]])
            axis = w[i].T @ unit(np.cross(direction, palm))
            r[i] = target.local_rest[i] @ Rotation.from_rotvec(np.radians(angle)*axis).as_matrix()
    i, end = ids(target, side, "Thumb1", "Thumb2")
    axis = target.rest_rotation[i].T @ unit(np.cross(target.rest_position[end]-target.rest_position[i], palm))
    r[i] = target.local_rest[i] @ Rotation.from_rotvec(np.radians(23)*axis).as_matrix()


def align_grips(target, t, r, origin, rot, slides, sides, hip):
    p, w = fk_frame(target, t, r)
    axis = rot @ AXIS
    requested = origin.copy()
    original_slides = np.array(slides, dtype=float)
    slides = original_slides.copy()
    frames = []
    for side, slide in zip(sides, slides):
        (a,b,c), basis, offset, palm = hand_geometry(target, side)
        # Elbows stay on their own side of the torso. Start the grip around the
        # shaft on the same side as the shoulder, then refine using the IK bend.
        approach = origin+slide*axis-p[a]
        outward = w[hip] @ np.array([.90 if side == "L" else -.90, -.58, -.31])
        authored = unit(.64*unit(p[b]-p[a])+.36*unit(outward))
        approach -= axis*(approach@axis)
        approach += .09*(authored-axis*(authored@axis))
        forward = unit(approach)
        width = axis * (1 if side == "L" else -1)
        reach = np.linalg.norm(t[b])+np.linalg.norm(t[c])-.006
        frames.append((side, a,b,c, basis, offset, palm, slide, width, authored, reach, forward))

    def desired_frame(forward, width, basis):
        width = unit(width-forward*(width@forward))
        return np.column_stack((forward, width, np.cross(forward, width))) @ basis.T

    errors, bends = [], []
    for iteration in range(5):
        grips = []
        for row, (side,a,b,c,basis,offset,palm,_,width,authored,reach,forward) in enumerate(frames):
            slide = slides[row]
            desired = desired_frame(forward, width, basis)
            grips.append((desired, slide*axis-desired@offset))
        for _ in range(12):
            limits = []
            for row, ((_, a, *_tail, reach, _), (desired, _)) in enumerate(zip(frames, grips)):
                relative = p[a]+desired@frames[row][5]-origin
                middle = relative@axis
                radial = relative-middle*axis
                length = np.linalg.norm(radial)
                if length > reach:
                    origin += radial*(1-reach/length)
                half = np.sqrt(max(.000001, reach**2-length**2))
                limits.append((max(-1.08,middle-half), min(1.08,middle+half)))
            for row, (low, high) in enumerate(limits):
                slides[row] = np.clip(original_slides[row], min(low,high), max(low,high))
            if len(limits) == 2:
                sign = 1 if original_slides[0] >= original_slides[1] else -1
                deficit = max(0., .18-sign*(slides[0]-slides[1]))
                if deficit:
                    l0, h0 = limits[0]
                    l1, h1 = limits[1]
                    available0 = max(0, h0-slides[0] if sign == 1 else slides[0]-l0)
                    available1 = max(0, slides[1]-l1 if sign == 1 else h1-slides[1])
                    left = np.clip(deficit*.5, max(0,deficit-available1), available0)
                    slides[0] += sign*left
                    slides[1] -= sign*min(available1,max(0,deficit-left))
        grips = [(desired, slide*axis-desired@frame[5]) for (desired,_),slide,frame in zip(grips,slides,frames)]
        # At the limits of an oblique hold, fit the shared shaft to both reach
        # spheres. Most poses need no correction beyond sliding on the shaft.
        for _ in range(18):
            for (_,a,*_tail,reach,_), (_,grip) in zip(frames,grips):
                delta = origin+grip-p[a]
                if np.linalg.norm(delta)>reach:
                    origin = p[a]-grip+unit(delta)*reach
        next_frames = []
        for row, (frame, (desired, grip)) in enumerate(zip(frames, grips)):
            side,a,b,c,basis,offset,palm,_,width,authored,reach,forward = frame
            slide = slides[row]
            line = unit(origin+grip-p[a])
            preferred = -(forward-line*(line@forward))
            pole = unit(.49*authored + .51*preferred/max(.28,np.linalg.norm(preferred)))
            endpoint, elbow = limb(target, t, r, p, w, a,b,c, origin+grip, pole, desired)
            actual = unit(endpoint-elbow)
            if iteration == 4:
                errors.append(np.linalg.norm(endpoint+desired@offset-origin-slide*axis)*1000)
                bends.append(np.degrees(np.arccos(np.clip(actual@forward, -1, 1))))
                curl(target, r, side, palm)
            projected = unit(actual-axis*(actual@axis))
            # A cylindrical shaft can cross the palm obliquely. Tilt the grip
            # toward the forearm by at most 25 degrees to avoid locked wrists.
            natural = unit(.58*projected+.42*actual)
            next_frames.append((*frame[:-1], unit(.25*forward+.75*natural)))
        frames = next_frames
    return origin, max(errors, default=0), max(bends, default=0), np.linalg.norm(origin-requested)*1000

def plant_gait(target, t, r, speed):
    p, world = target.forward(t, r)
    boots = [fable.skin_points((p, world), patch) for patch in fable.target_soles(target)]
    frames = len(t)-1
    hip = target.names["J_Bip_C_Hips"]
    for side, points in zip(("L","R"), boots):
        a,b,c = ids(target, side, "UpperLeg","LowerLeg","Foot")
        bottom = points[:-1,:,1].min(axis=1)
        stance = bottom < bottom.min()+.027
        runs = fable.contact_runs(stance, True)
        offsets = np.zeros((frames,3))
        weights = np.zeros(frames)
        for run in runs:
            if len(run) < 3:
                continue
            # Keep the strongest ground-contact portion of a stance. The
            # heels and toes can still articulate at either end.
            extent = min(len(run), max(3,round(.40*frames)))
            first = (len(run)-extent)//2
            run = np.asarray(run[first:first+extent])
            relative = np.arange(len(run))-((len(run)-1)/2)
            centers = points[run].mean(axis=1)
            slide = centers[:,2]+relative*speed/60
            offsets[run,2] = np.clip(np.median(slide)-slide,-.38,.38)
            offsets[run,1] = .004-bottom[run]
            offsets[run,0] = np.median(centers[:,0])-centers[:,0]
            weights[run] = 1
        if not weights.any():
            continue
        # Extend the correction into the adjacent swing for a smooth release.
        smoothed = gaussian_filter1d(offsets, .9, axis=0, mode="wrap")
        strength = gaussian_filter1d(weights, .9, mode="wrap")
        offsets = smoothed/np.maximum(.1,strength[:,None])
        offsets *= np.minimum(1, strength[:,None]*1.6)
        for frame, delta in enumerate(offsets):
            pole = unit(p[frame,b]-p[frame,a]) + .35*(world[frame,hip]@np.array([0,0,1]))
            limb(target,t[frame],r[frame],p[frame],world[frame],a,b,c,p[frame,c]+delta,pole)
    r[-1] = r[0]


def measure_slip(target, t, r, speed):
    boots = [fable.skin_points(target.forward(t, r), patch) for patch in fable.target_soles(target)]
    slips = []
    for points in boots:
        height = points[:, :, 1].min(axis=1)
        # Compare the same bind-pose sole sample through each stance.
        centers = points.mean(axis=1)
        centers[:, 2] += np.arange(len(t))*speed/60
        for run in fable.contact_runs(height < height.min()+.025, False):
            if len(run) >= 3:
                slips.append(float(np.ptp(centers[run, 2])*1000))
    return slips


def motions(source, target, timing):
    libraries = {i: Skeleton(Glb(path)) for i,path in fable.library_files(
        Path("../motion-sources/quaternius")).items()}
    references = {i: fable.posture_reference(lib, "Idle_Loop" if i == 1 else "Idle_No_Loop") for i,lib in libraries.items()}
    hip = target.names["J_Bip_C_Hips"]
    old_hip, old_weapon = (source.names[n] for n in ("pelvis", "spear"))
    anchors = [source.names[f"fingers1_{side}"] for side in ("l", "r")]
    result, report = {}, {}
    for name, ticks in timing.items():
        src_p, src_r = legacy_sample(source, name, ticks)
        spec = PUBLIC.get(name)
        if spec:
            t, r, feet = public_sample(libraries[spec[0]], target, name, spec, ticks, references[spec[0]])
        else:
            t, r = attack_body(source, target, src_p, src_r)
            feet = None
        before_slip = None
        if name in LOCOMOTION:
            before_slip = measure_slip(target, t, r, LOCOMOTION[name])
            plant_gait(target, t, r, LOCOMOTION[name])
        pos, world = target.forward(t, r)
        rot = src_r[:, old_weapon].copy()
        origin = src_p[:, old_weapon].copy()
        if spec:
            # The mocap torso supplies pitch and roll (especially for falls).
            # Compare movement in game axes, since the two hips use different bind frames.
            target_delta = world[:, hip] @ target.rest_rotation[hip].T
            source_delta = src_r[:, old_hip] @ source.rest_rotation[old_hip].T
            delta = target_delta @ source_delta.transpose(0, 2, 1)
            origin = pos[:, hip] + np.einsum("fij,fj->fi", delta, origin-src_p[:, old_hip])
            rot = delta @ rot
            if name in {"roll","down","getUp","death"}:
                for i, direction in enumerate(rot @ AXIS):
                    if origin[i,1] < 1.3*abs(direction[1])+.08:
                        origin[i,1] = max(origin[i,1], .17)
                        leveled = direction.copy()
                        limit = (origin[i,1]-.055)/1.3
                        leveled[1] = np.clip(leveled[1], -limit, limit)
                        leveled = unit(leveled)
                        rot[i] = rot_between(direction, leveled) @ rot[i]
        contact, angles, shifts = [], [], []
        for frame in range(ticks+1):
            if name not in PROP:
                old_axis = src_r[frame, old_weapon]@AXIS
                slides = (src_p[frame, anchors]-src_p[frame, old_weapon]) @ old_axis
                if spec and name not in ONE_HAND:
                    center = float(np.mean(slides))
                    slides = np.array([center+.15, center-.15])
                sides = ("L", "R")
                if name in ONE_HAND:
                    sides, slides = ("R",), slides[1:]
                origin[frame], error, angle, shift = align_grips(
                    target, t[frame], r[frame], origin[frame], rot[frame], slides, sides, hip)
                contact.append(error)
                angles.append(angle)
                shifts.append(shift)
            if name in {"lift","carry","carryIdle","slam"}:
                p, w = fk_frame(target, t[frame], r[frame])
                reference = src_p[frame, anchors]-src_p[frame, old_hip]
                if name == "carry":
                    reference = np.array([[.25,.73,.18],[-.25,.73,.18]])
                for side, anchor in zip(("L", "R"), reference):
                    a,b,c = ids(target, side, "UpperArm", "LowerArm", "Hand")
                    palm = hand_geometry(target, side)[2]
                    final = w[c]
                    goal = p[hip]+anchor-final@palm
                    limb(target, t[frame], r[frame], p, w, a,b,c, goal, p[b]-p[a], final)
        if spec and spec[2]:
            t[-1], r[-1], origin[-1], rot[-1] = t[0], r[0], origin[0], rot[0]
        target.derive(t, r)
        result[name] = (t, r, origin, rot)
        report[name] = {"ticks": ticks, "public": list(spec) if spec else None,
                        "grip_max_mm": max(contact, default=None), "wrist_p95_deg": float(np.percentile(angles,95)) if angles else None,
                        "wrist_max_deg": max(angles,default=None), "spear_shift_max_mm": max(shifts,default=None),
                        "boot_contact": feet, "sagittal_slip_before_mm": before_slip,
                        "sagittal_slip_mm": measure_slip(target, t, r, LOCOMOTION[name]) if name in LOCOMOTION else None}
        print(name, ticks, report[name]["grip_max_mm"], report[name]["wrist_p95_deg"], flush=True)
    return result, report
