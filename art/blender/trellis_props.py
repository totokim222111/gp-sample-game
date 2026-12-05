from pathlib import Path

import bpy


T3B = Path(__file__).resolve().parents[1] / 'trellis'


def load_models(category, name, materials):
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=str(T3B / category / 't3b' / f'{name}.glb'))
    models = [obj for obj in bpy.context.scene.objects if obj not in before]
    if not models or any(obj.type != 'MESH' or obj.parent for obj in models):
        raise ValueError(f'Expected standalone mesh nodes in {name}.glb')
    for obj in models:
        for slot in obj.material_slots:
            material = slot.material
            key = material.name.split('.')[0]
            slot.material = materials.setdefault(key, material)
    return models


def load_props(data, procedural, iron):
    materials = {'iron': iron}
    for name in (*data['props'], 'pillar-course'):
        asset, = load_models('props', name, materials)
        if name in procedural:
            old = procedural[name]
            mesh = old.data
            bpy.data.objects.remove(old, do_unlink=True)
            bpy.data.meshes.remove(mesh)
            asset.name = asset.data.name = name
        procedural[name] = asset
    return procedural
