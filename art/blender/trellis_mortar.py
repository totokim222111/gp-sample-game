"""Fit the mortar recoil axis and clip the baked shell with G2 fracture volumes."""

from pathlib import Path
import sys

import bpy
import numpy as np
from mathutils import Vector as V

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'trellis'))
from t3b_fracture import boolean, cap_uv, clipped, closed_mesh, recenter
from hero_mesh import Surface
from trellis_breaker import tile_uv
from trellis_hero import place_box


def cut_atlas(obj, cap, material, slot, keep_signal=False):
    """Keep the exterior bake and give fresh-cut faces their own atlas region."""
    loops = obj.data.uv_layers['Surface'].data
    for face in obj.data.polygons:
        if obj.data.materials[face.material_index] != cap:
            continue
        for index in face.loop_indices:
            uv = .034 + .932*np.mod(np.asarray(loops[index].uv),1.)
            loops[index].uv = tile_uv(uv, slot)
        face.material_index = 0
    if keep_signal:
        if cap.name in obj.data.materials:
            obj.data.materials.pop(index=obj.data.materials.find(cap.name))
    else:
        obj.data.materials.clear()
        obj.data.materials.append(material)


def bore(barrel, origin, axis, kit):
    # Retain the baked mouth ring, and guarantee a deep readable bore at game distance.
    stock = kit.material.copy()
    stock.name = 'T5B bore cut'
    stock['span'] = .49
    barrel.data.uv_layers.active.name = 'Surface'
    closed_mesh(barrel, orient=True)
    bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=.166, depth=.54,
                                       location=origin+axis*.686)
    tool = bpy.context.object
    tool.rotation_mode = 'QUATERNION'
    tool.rotation_quaternion = V((0,0,1)).rotation_difference(axis)
    tool.data.materials.append(stock)
    boolean(barrel, tool, 'DIFFERENCE')
    bpy.data.objects.remove(tool, do_unlink=True)
    closed_mesh(barrel)
    cap_uv(barrel, stock)
    cut_atlas(barrel, stock, kit.material, kit.slots['soot'], keep_signal=True)
    bpy.data.materials.remove(stock)
    # Boolean interpolation and cap vertices still belong to the existing recoil bone.
    group = barrel.vertex_groups['tube']
    group.add(list(range(len(barrel.data.vertices))), 1., 'REPLACE')


def fracture(wreck, meshes, sites, kit, swatch, start, join):
    stock = kit.material.copy()
    stock.name = f'Fresh mortar {swatch}'
    stock['span'] = .24
    count = 0
    for mesh in meshes:
        mesh.data.uv_layers.active.name = 'Surface'
        closed_mesh(mesh, orient=True)
    for i,a in enumerate(sites):
        planes = []
        for j,b in enumerate(sites):
            if i==j:
                continue
            normal = (b-a).normalized()
            planes.append((normal, normal.dot((a+b)*.5)-.002))
        name = f'shard-mortar-{start+i}'
        pieces = [part for source in meshes if
                  (part := clipped(source, name+' stock', planes, stock, minimum=4)) is not None]
        if not pieces:
            raise ValueError(f'G2 clipping produced no solid {name}')
        for part in pieces:
            part.modifiers.clear()
            part.vertex_groups.clear()
            part.parent = wreck
            cut_atlas(part, stock, kit.material, kit.slots[swatch])
        join(pieces, name)
        shard = pieces[0]
        recenter(shard)
        shard['fracturePivot'] = list(shard.location)
        shard.data.calc_loop_triangles()
        count += len(shard.data.loop_triangles)
    bpy.data.materials.remove(stock)
    return count


def assemble(kit, join):
    origin,end,_ = kit.bones['tube']
    axis = (end-origin).normalized()
    rotate = np.asarray(V((0,0,1)).rotation_difference(axis).to_matrix())
    aligned = place_box(kit.points('barrel'), (0,0,.336), (.538,.544,.996))
    centroids = aligned[kit.sources['barrel'][1]].mean(axis=1)
    glow = (centroids[:,2]>.73) & (np.linalg.norm(centroids[:,:2],axis=1)>.137)
    barrel = kit.part('tube', 'barrel', aligned @ rotate.T + np.asarray(origin), 'tube', glow=glow)
    base = kit.box('base', (0,0,.278), (1.09,1.026,.447), 'pelvis')
    # Close the joints between the reconstructed runners with a low oak deck.
    # The deck uses the same intact and fractured stock.
    planks = Surface()
    for i in range(5):
        x = (i-2)*.216
        points = [(x+a,y,z) for z in (.085,.193) for a,y in
                  ((-.104,-.509),(.104,-.509),(.104,.507),(-.104,.507))]
        vertices = [planks.vert(p,'pelvis') for p in points]
        for face in ((3,2,1,0),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7),(4,5,6,7)):
            planks.face([vertices[j] for j in face],[(0,0),(1,0),(1,1),(0,1)],'wood')
    kit.fitting('deck',planks,'pelvis','wood')
    deck = kit.parts.pop('deck')
    bore(barrel, origin, axis, kit)
    wreck = bpy.data.objects.new('mortar-wreck', None)
    bpy.context.collection.objects.link(wreck)
    wreck.parent = kit.rig
    kit.parts[wreck.name] = wreck
    base_sites = [V(v) for v in ((-.40,.07,.19),(.10,-.13,.24),(.37,.15,.27))]
    tube_sites = [origin+axis*t+V((x,0,0)) for x,t in ((-.17,.03),(.145,.41),(-.10,.72))]
    count = fracture(wreck, (base,deck), base_sites, kit, 'wood', 0, join)
    count += fracture(wreck, (barrel,), tube_sites, kit, 'iron', 3, join)
    join([base,deck],'base')
    wreck['fractureTriangles'] = count
