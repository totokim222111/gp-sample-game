"""Build and review T3-B assets without touching the game packages."""
import argparse
import json
from math import pi, radians, tan
from pathlib import Path
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from t3a_blender import (ART, activate, copy, coords, destroy, extent, fit, import_mesh,
                         mesh_stats, normal_surface, scans, scene_setup,
                         simplify, tris)
import t3a_blender as pilot
from t3b_bake import bake, smoothstep
from t3b_decor import capture
from fracture import separate, surface
from geometry import Geometry
from props import build_props

WORK = ART / "out" / "t3b"
PROPS = ("crate", "barrel", "jar", "rock", "fragment", "pillar", "fence", "cart")
DECOR = ("scaffold", "awning", "stable", "ruin")
ALL = PROPS + DECOR


def family_path(name, folder):
    return HERE / ("terrain" if name in DECOR else "props") / folder


def export(path, *objects, fracture=False):
    if fracture:
        for obj in objects:
            attributes = obj.data.color_attributes
            if not attributes.active_color:
                color = attributes.new(name="Weather",type="BYTE_COLOR",domain="CORNER")
                color.data.foreach_set("color",np.ones(len(color.data)*4,dtype=np.float32))
                attributes.active_color = color
    activate(*objects)
    bpy.ops.export_scene.gltf(filepath=str(path), use_selection=True, export_yup=True,
                             export_vertex_color="ACTIVE" if fracture else "MATERIAL")


def join(objects, name):
    first, *rest = objects
    if rest:
        activate(first, *rest)
        bpy.ops.object.join()
    first.name = first.data.name = name
    return first


def geom_groups(groups, name):
    geometry = Geometry(name)
    for group in groups:
        surface(geometry, group)
    obj = geometry.finish()
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-6)
    bm.to_mesh(obj.data)
    bm.free()
    return obj


def pillar_groups(obj, mats):
    groups = separate(obj)
    courses = sorted((g for g in groups if g[0][1] != mats["iron"]),
                     key=lambda g: min(p.z for face, *_ in g for p in face))
    straps = [g for g in groups if g[0][1] == mats["iron"] and max(g[0][2]) > .2]
    assert len(courses) == 8
    return courses, straps


def scans_for_task():
    mats = scans()
    mats["roof"] = mats["wood"].copy()
    mats["roof"].name = "roof"
    mats["roof"]["span"] = 1.3
    mats.update(soil=mats["wall"], ground=mats["floor"],
                water=mats["floor"], ridge=mats["wall"])
    mats["pillar-core"] = mats["trim"].copy()
    mats["pillar-core"].name = "pillar-core"
    return mats


def clear_strap(source):
    points = coords(source)
    xy = points[:,:2]
    z = (points[:,2] - points[:,2].min()) / np.ptp(points[:,2])
    angles = np.arctan2(xy[:,1], xy[:,0])
    sector_count = 120
    sector = np.minimum(sector_count-1, ((angles+pi)/(2*pi)*sector_count).astype(int))
    radius = np.linalg.norm(xy, axis=1)
    layer = source.data.color_attributes.active_color or source.data.color_attributes[0]
    indices = np.arange(len(points))
    if layer.domain == "CORNER":
        indices = np.empty(len(source.data.loops), dtype=np.int32)
        source.data.loops.foreach_get("vertex_index", indices)
    data = np.empty(len(indices)*4, dtype=np.float32)
    layer.data.foreach_get("color", data)
    colors = data.reshape(-1,4)
    sample = ((z > .35) & (z < .43)) | ((z > .65) & (z < .73))
    profile, stone = [], []
    for index in range(sector_count):
        delta = np.abs(sector-index)
        nearby = (np.minimum(delta, sector_count-delta) <= 2) & sample
        profile.append(np.percentile(radius[nearby], 58))
        stone.append(np.median(colors[nearby[indices],:3], axis=0))
    weight = smoothstep(z, .38, .47) * (1 - smoothstep(z, .59, .67))
    correction = (np.take(profile, sector) - radius) * weight
    points[:,:2] *= 1 + (correction / np.maximum(radius, .01))[:,None]
    source.data.vertices.foreach_set("co", points.ravel())
    source.data.update()
    local_stone = np.asarray(stone)[sector[indices]]
    original = colors[:,:3].copy()
    detail = np.clip(original.mean(axis=1, keepdims=True) - local_stone.mean(axis=1, keepdims=True),
                     -.012, .032)
    colors[:,:3] = original * (1-weight[indices,None]) + (local_stone+detail) * weight[indices,None]
    top = smoothstep(z[indices], .86, .98)[:,None]
    top_color = np.median(colors[z[indices]>.91,:3], axis=0)
    normalized_top = top_color + np.clip(colors[:,:3] - top_color, -.025, .046) * .60
    colors[:,:3] = colors[:,:3]*(1-top) + normalized_top*top
    layer.data.foreach_set("color", np.clip(data, 0, 1))


def align(source, name):
    turns = {"crate": -pi/2, "fence": 0., "cart": 0., "scaffold": 0.,
             "stable": 0., "awning": 0., "ruin": 0., "fragment": 0.}
    if name in ("fence", "scaffold", "stable", "awning", "fragment"):
        points = coords(source)
        # The long horizontal axis follows the installed frontage.
        covariance = np.cov(points[::3,:2].T)
        _, axes = np.linalg.eigh(covariance)
        angle = np.arctan2(axes[1,1], axes[0,1])
        turns[name] += -(angle+pi/2)%pi-pi/2
    if turns.get(name, 0.):
        source.data.transform(Matrix.Rotation(turns[name],4,"Z"))


def tex_uv(obj, name):
    obj.data.materials.clear()
    for att in list(obj.data.color_attributes):
        obj.data.color_attributes.remove(att)
    for uv in list(obj.data.uv_layers):
        obj.data.uv_layers.remove(uv)
    layer = obj.data.uv_layers.new(name="Surface")
    if name == "awning":
        low, high = extent(obj)
        for loop, coord in zip(obj.data.loops, layer.data):
            p = obj.data.vertices[loop.vertex_index].co
            coord.uv = tuple(.05+.9*(p[i]-low[i])/(high[i]-low[i]) for i in (0,1))
    else:
        activate(obj)
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(angle_limit=radians(65), island_margin=.028)
        bpy.ops.object.mode_set(mode="OBJECT")


def scaffold_posts(source, bounds, wood):
    """Trace the six uprights on the dense shape and restore continuous wood cores."""
    samples = coords(source)
    lo, hi = bounds
    dimensions = hi-lo
    height = dimensions[2]
    # Initial search windows around the six separated posts on the reconstructed bay.
    normalized = ((.235,.04),(.190,.40),(.585,.18),(.573,.61),(.981,.26),(.926,.68))
    geom = Geometry("Continuous scaffold posts")
    for x, y in normalized:
        base_guess = lo[:2]+np.array((x,y))*dimensions[:2]
        nearby = np.linalg.norm(samples[:,:2]-base_guess,axis=1)<.48
        bottom = nearby & (samples[:,2]>.08*height) & (samples[:,2]<.14*height)
        assert bottom.sum()>10, (x,y)
        foot = np.median(samples[bottom,:2],axis=0)
        tube = np.linalg.norm(samples[:,:2]-foot,axis=1)<.55
        top = tube & (samples[:,2]>.81*height)
        assert top.sum()>10, (x,y)
        peak = np.median(samples[top,:2],axis=0)
        z0 = max(0.,float(np.percentile(samples[tube,2], 0.8)))
        z1 = float(np.percentile(samples[top,2], 96))
        radius = np.clip(np.percentile(np.linalg.norm(samples[bottom,:2]-foot,axis=1),77),.11,.18)
        geom.beam((*foot,z0),(*peak,z1),float(radius),wood,sides=6)
    return geom.finish()


def compare(scene, name, current, new, mats, context=None):
    pilot.WORK = WORK
    floor = Geometry("Courtyard paving")
    size = 40 if name in DECOR else 25
    floor_z = 0 if context is None else -context[1][2][3]
    floor.box((0,0,floor_z-.04),(size,size,.08),mats["floor"],tint=(.62,.64,.68))
    floor = floor.finish()
    height = float(extent(current)[1][2])
    if name in DECOR:
        lo, hi = extent(current)
        width = float(hi[0]-lo[0])
        distance = {"scaffold": 25., "awning": 19., "stable": 27., "ruin": 43.}[name]
        position = (-distance*.39,-distance,3.645 if name != "awning" else 4.2)
        lens = min(77, distance * 29 / max(width, height*1.62))
        width_px, height_px = 640, 390
    else:
        position = (-2.2,-7.9,3.645)
        lens = {"barrel":78, "crate":82, "pillar":23, "fragment":74,
                "cart":69, "fence":72}.get(name, 78)
        width_px, height_px = 537, 300
    scene.cycles.samples = 22
    for role, obj, inactive in (("current",current,new),("trellis",new,current)):
        obj.hide_render = False
        inactive.hide_render = True
        pilot.render(scene, f"{name}-{role}", (0,0,height*.46), position, lens, width_px, height_px)
    current.hide_render = True
    destroy(floor)


def run(name, no_preview=False):
    scene = scene_setup()
    data = json.loads((ART/"world.json").read_text(encoding="utf-8"))
    mats = scans_for_task()
    placements = []
    awning_context = None
    if name in DECOR:
        groups = capture(data, mats)
        placements = groups[name]
        current = placements[0][0]
        if name == "awning":
            holder, matrix = groups["scaffold"].pop(0)
            awning_context = (holder, placements[0][1])
            holder.matrix_world = placements[0][1].inverted() @ matrix
        for other_key, group in groups.items():
            if other_key != name:
                for ob, _ in group:
                    destroy(ob)
        for index, (ob, _) in enumerate(placements):
            ob.name = ob.data.name = f"Current {name} {index}"
            ob.hide_render = True
    else:
        props = build_props(data, mats)
        current = props.pop(name)
        current.name = current.data.name = f"Current {name}"
        for ob in props.values():
            destroy(ob)
    current.hide_render = True
    budget = tris(current)
    bounds = extent(current)
    work_name = name
    if name == "pillar":
        courses, straps = pillar_groups(current, mats)
        course = geom_groups([courses[2]], "Current course stone")
        lo, hi = extent(course)
        bounds = lo.copy(), hi.copy()
        bounds[0][2], bounds[1][2] = 0, hi[2]-lo[2]
        target = tris(course)
        work_name = "pillar-course"
        destroy(course)
    else:
        target = min(budget, 156) if name == "ruin" else budget

    source = import_mesh(family_path(name,"raw") / f"{name}.glb", f"{name} dense")
    align(source, name)
    fit(source, *bounds)
    if name == "pillar":
        clear_strap(source)
        fit(source, *bounds)
    dimensions = bounds[1]-bounds[0]
    edge = max(dimensions)
    voxel = min(dimensions) * (.012 if name in ("fence", "cart", "scaffold", "stable", "awning") else .008)
    voxel = max(float(edge) / 440, float(voxel))
    if name == "crate":
        voxel = .010  # T3-A removes the dense reconstruction's doubled oak surfaces.
    high = normal_surface(source, work_name, voxel_size=voxel)
    if name == "awning":
        # The game has four canvas quads. Preserve the pitch and span at that exact budget.
        low = copy(current, "T3-B canvas")
        tex_uv(low, name)
    elif name in ("barrel", "fence", "stable", "ruin"):
        spacing = {"barrel":.012, "fence":.018, "stable":.17, "ruin":.34}[name]
        blank = normal_surface(source, work_name, voxel_size=spacing)
        low = simplify(blank, source, work_name, target, *bounds)
        destroy(blank)
    elif name == "scaffold":
        support = scaffold_posts(source,bounds,mats["wood"])
        low = simplify(high, source, work_name, target-tris(support), *bounds)
        low = join([low,support], "Scaffold with timber cores")
        fit(low, *bounds)
        tex_uv(low, name)
    else:
        low = simplify(high, source, work_name, target, *bounds)
    print(f"T3-B {name}: {tris(low)} triangles, projection source {tris(high)}", flush=True)
    size = {"ruin":256, "scaffold":768, "stable":768}.get(name, 512)
    low.hide_render = False
    if awning_context:
        awning_context[0].hide_render = True
    bake_info = bake(scene, source, high, low, work_name, dimensions, size,
                     float(min(dimensions)) * (.17 if name in DECOR else .069))
    destroy(source)
    destroy(high)
    out = family_path(name, "t3b")
    out.mkdir(exist_ok=True)
    build_info = {"old_triangles": budget, "bake": bake_info}
    if name in ("scaffold","awning"):
        build_info["procedural_geometry"] = {
            "scaffold": "continuous timber cores in the six uprights",
            "awning": "four original pitched canvas quads with TRELLIS maps",
        }[name]

    if name == "pillar":
        from t3b_fracture import pillar_models, render_pillar
        low.name = low.data.name = "pillar-course"
        export(out/"pillar-course.glb", low)
        new, stages, chunks, carry = pillar_models(low, current, courses, straps, mats)
        export(out/"pillar-stages.glb", *stages, *chunks, *carry, fracture=True)
        build_info["stages"] = {ob.name: mesh_stats(ob) for ob in (*stages,*chunks,*carry)}
        if not no_preview:
            render_pillar(scene, new, stages, chunks, carry, mats)
        destroy(low)
        low = new
        for ob in (*stages,*chunks,*carry):
            destroy(ob)
    elif name in ("crate","barrel","jar","rock","fence","cart"):
        from t3b_fracture import prop_fracture
        shards = prop_fracture(low, name, mats)
        export(out/f"{name}-fracture.glb", *shards, fracture=True)
        build_info["pieces"] = {ob.name: mesh_stats(ob) for ob in shards}
        for ob in shards:
            destroy(ob)

    low.name = low.data.name = name
    if name in DECOR:
        models = []
        for index, (existing, transform) in enumerate(placements):
            placed = copy(low, f"{name}-{index}")
            fit(placed, *extent(existing))
            placed.matrix_world = transform
            models.append(placed)
        export(out/f"{name}.glb", *models)
        build_info["placements"] = [{"name": p.name, "matrix_blender": [list(row) for row in transform],
                                     "triangles": tris(p), "baseline_triangles": tris(existing)}
                                    for p, (existing,transform) in zip(models,placements)]
        for ob in models:
            destroy(ob)
    else:
        export(out/f"{name}.glb", low)
    if not no_preview:
        if awning_context:
            awning_context[0].hide_render = False
        compare(scene, name, current, low, mats, awning_context)
    build_info["new_triangles"] = tris(low)
    build_info["baseline_bounds"] = [row.tolist() for row in extent(current)]
    build_info["bounds"] = [row.tolist() for row in extent(low)]
    (out/f"{name}.json").write_text(json.dumps(build_info, indent=2)+"\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("asset", choices=ALL)
    parser.add_argument("--no-preview", action="store_true")
    args = parser.parse_args(sys.argv[sys.argv.index("--")+1:])
    WORK.mkdir(parents=True, exist_ok=True)
    run(args.asset, args.no_preview)


if __name__ == "__main__":
    main()
