import json
from pathlib import Path
import sys
import bpy

ART=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ART/'blender'))
from boss_mesh import attach
from mini_mesh import soldier, hound, mortar
from mini_motion import animate
from army_mesh import simplify

OUT=ART/'out'
data=json.loads((OUT/'mini-timing.json').read_text())
if sys.argv[-1]=='studio':
    from mini_studio import render
    render(ART,data)
    sys.exit(0)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene;sc.render.fps=60;sc.frame_start=0

def field_material():
    mat=bpy.data.materials.new('Field kit');mat.use_nodes=True
    nodes=mat.node_tree.nodes;link=mat.node_tree.links.new
    bs=nodes['Principled BSDF']
    def image(n,raw=False):
        tex=nodes.new('ShaderNodeTexImage')
        tex.image=bpy.data.images.load(str(OUT/('Army-'+n+'.png')))
        if raw:tex.image.colorspace_settings.name='Non-Color'
        tex.image.pack()
        return tex.outputs['Color']
    link(image('color'),bs.inputs['Base Color'])
    normal=nodes.new('ShaderNodeNormalMap');link(image('normal',True),normal.inputs['Color'])
    link(normal.outputs[0],bs.inputs['Normal'])
    orm=nodes.new('ShaderNodeSeparateColor');link(image('ORM',True),orm.inputs[0])
    link(orm.outputs[1],bs.inputs['Roughness']);link(orm.outputs[2],bs.inputs['Metallic'])
    return mat

mat=field_material();signal=mat.copy();signal.name='Field signal'
palette=[mat,signal]
contacts={}
for kind,spec in data.items():
    extra={}
    if kind=='hound':
        bones,kit=hound();shells=[(kit,1988)]
    elif kind=='mortar':
        bones,kit=mortar(False);shells=[(kit,1540)]
        extra['wreck']=mortar(True)[1]
    else:
        bones,skin,kit,extra=soldier(kind,spec)
        shells=[(skin,1330),(kit,5100 if kind=='tower' else 6260)]
    rig,bones=attach(kind,bones,shells,palette)
    for i,ob in enumerate(rig.children):ob.name=kind+('-body' if len(shells)==1 or i==0 else '-gear')
    for name,mesh in extra.items():
        ob=mesh.object(kind+'-'+name,palette);simplify(ob,1240)
        ob.parent=rig
        ob.modifiers.new('Skeleton','ARMATURE').object=rig
    rig['miniTiming']=json.dumps(spec['clips'])
    animate(rig,bones,kind,spec['clips'],spec['height'])
    if 'contact' in bones:
        contacts[kind]={}
        for action in list(bpy.data.actions):
            name=action.name
            if name not in spec['clips'] or not (c:=spec['clips'][name])['wind']:continue
            rig.animation_data.action=action
            ticks=[c['wind']]
            if name=='spins':ticks=[c['wind']+k for k in range(c['active']) if k<c['strike'] or k>=c['strike']+c['gap']]
            if name=='lodge':ticks+=[c['wind']+45]
            points=[]
            for t in ticks:
                sc.frame_set(t)
                x,y,z=rig.pose.bones['contact'].head
                points.append([t,round(x,3),round(-y,3),round(z,3)])
                if name in ('lodge','pull','whip','rageWhip','spins'):
                    area=c['area']
                    valid=abs((x*x+y*y)**.5-area['reach'])<.18 if name=='spins' else (
                        area['reach']-.24<=-y<=area['reach'] and abs(x)<=area['width']/2)
                    if not valid:raise ValueError(f'{kind}/{name} missed on {t}: {x}, {-y}, {z}')
            contacts[kind][name]=points
    for action in list(bpy.data.actions):
        if action.name not in spec['clips']:continue
        name=action.name
        action.name=kind+'/'+name
        if name!='idle':
            track=rig.animation_data.nla_tracks.new()
            track.name=action.name
            track.strips.new(action.name,0,action)
            track.mute=True
    rig.animation_data.action=bpy.data.actions[kind+'/idle']
    sc.frame_set(0)

(ART/'previews'/'g5b'/'contacts.json').write_text(json.dumps(contacts,indent=2))
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'minis.blend'))
bpy.ops.export_scene.gltf(filepath=str(OUT/'minis.glb'),export_animation_mode='ACTIONS',
    export_merge_animation='NONE',export_frame_range=False,export_anim_slide_to_zero=True,
    export_force_sampling=True,export_extras=True,export_yup=True)
