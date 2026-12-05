import sys,json
from pathlib import Path
import bpy
ART=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ART/'blender'))
from hero_atlas import build as materials
from hero_mesh import build as geometry
from hero_motion import animate
OUT=ART/'out'
bpy.ops.wm.read_factory_settings(use_empty=True)
data=json.loads((OUT/'hero-timing.json').read_text())
scene=bpy.context.scene
scene.render.fps=60
scene.frame_start=0
if '--preview-hero' in sys.argv:
    bpy.ops.wm.open_mainfile(filepath=str(OUT/'hero.blend'))
    from hero_preview import render
    render(data)
else:
    atlas,hair=materials()
    blade=atlas.copy();blade.name='Honed edges'
    rig,bones,grip=geometry([atlas,hair,blade])
    durations=animate(rig,bones,grip,data)
    import hero_checks
    if '--classic' in sys.argv:hero_checks.DEST=OUT
    hero_checks.measure(rig,durations,data)
    scene.frame_set(0)
    scene.render.fps=60
    rig['moveTiming']=json.dumps(data['moves'])
    scene['motionTicks']=json.dumps(durations)
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'hero.blend'))
    bpy.ops.export_scene.gltf(filepath=str(OUT/'hero.glb'),export_animation_mode='ACTIONS',
        export_frame_range=False,export_anim_slide_to_zero=True,export_force_sampling=True,
        export_extras=True,export_materials='EXPORT',export_yup=True,export_cameras=False,export_lights=False)

