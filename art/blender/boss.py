import sys,json
from pathlib import Path
import bpy
ART=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ART/'blender'))
from boss_mesh import human
from boss_beast import animal
from boss_atlas import materials
from boss_motion import animate
OUT=ART/'out'
data=json.loads((OUT/'boss-timing.json').read_text())
kind=sys.argv[-1]
bpy.ops.wm.read_factory_settings(use_empty=True)
if kind=='studio':
    from boss_studio import render
    render(ART)
else:
    sc=bpy.context.scene;sc.render.fps=60;sc.frame_start=0
    mats=materials(kind)
    rig,bones=animal(mats) if kind=='behemoth' else human(kind,mats,data[kind]['height'])
    animate(rig,bones,kind,data[kind]['clips'])
    from boss_checks import verify
    verify(sc,rig,kind,data[kind],ART/'previews'/'g5a')
    rig.animation_data.action=bpy.data.actions['idle'];sc.frame_set(0)
    rig['bossTiming']=json.dumps(data[kind]['clips'])
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT/(kind+'.blend')))
    bpy.ops.export_scene.gltf(filepath=str(OUT/(kind+'.glb')),export_animation_mode='ACTIONS',
        export_frame_range=False,export_anim_slide_to_zero=True,export_force_sampling=True,
        export_extras=True,export_yup=True,export_cameras=False,export_lights=False)
