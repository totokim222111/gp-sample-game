"""Turnarounds and contact frames using the same actions as the game."""
import bpy
from mathutils import Vector as V


def render(art, data):
    bpy.ops.wm.open_mainfile(filepath=str(art/'out'/'minis.blend'))
    scene=bpy.context.scene
    dest=art/'out'/'g5b-frames'
    dest.mkdir(exist_ok=True)
    scene.render.engine='CYCLES'
    scene.cycles.samples=12
    scene.cycles.max_bounces=3
    scene.cycles.use_denoising=True
    pref=bpy.context.preferences.addons['cycles'].preferences
    for backend in ('OPTIX','CUDA'):
        try:
            pref.compute_device_type=backend;pref.get_devices()
            if any(d.type==backend for d in pref.devices):
                for d in pref.devices:d.use=d.type==backend
                scene.cycles.device='GPU';break
        except TypeError:pass
    scene.world=bpy.data.worlds.new('Overcast');scene.world.use_nodes=True
    bg=scene.world.node_tree.nodes['Background']
    bg.inputs[0].default_value=(.36,.44,.57,1)
    bg.inputs[1].default_value=.57
    for direction,color,energy in [((-.65,-1,1.45),(1,.84,.68),3.0),
                                   ((.82,.9,.70),(.58,.75,1),3.9),((.85,-.50,.45),(.76,.83,1),.65)]:
        light=bpy.data.lights.new('Daylight','SUN');light.color=color;light.energy=energy;light.angle=.37
        ob=bpy.data.objects.new('Daylight',light);scene.collection.objects.link(ob)
        ob.rotation_euler=(-V(direction)).to_track_quat('-Z','Y').to_euler()
    bpy.ops.mesh.primitive_plane_add(size=200, location=(0,0,-.014))
    floor=bpy.context.object;floor.name='Charcoal backdrop'
    matte=bpy.data.materials.new('Charcoal');matte.diffuse_color=(.032,.047,.063,1)
    floor.data.materials.append(matte)
    cam=bpy.data.cameras.new('Orthographic');eye=bpy.data.objects.new('Orthographic',cam)
    scene.collection.objects.link(eye);scene.camera=eye;cam.type='ORTHO'
    scene.render.resolution_percentage=100;scene.render.image_settings.color_mode='RGB'
    rigs={kind:bpy.data.objects[kind] for kind in data}
    for rig in rigs.values():
        for child in rig.children:child['studioDefault']=not any(child.name.endswith(t) for t in ('-shield1','-shield2','-wreck','-powder'))

    def select(kinds):
        for kind,rig in rigs.items():
            rig.location=(0,0,0)
            rig.rotation_euler=(0,0,0)
            rig.animation_data.action=bpy.data.actions[kind+'/idle']
            for child in rig.children:child.hide_render=kind not in kinds or not child['studioDefault']
        scene.frame_set(0)

    def shot(name,direction,center,span,w,h):
        direction=V(direction).normalized()
        eye.location=V(center)+direction*24
        eye.rotation_euler=(-direction).to_track_quat('-Z','Y').to_euler()
        cam.ortho_scale=span
        scene.render.resolution_x=w;scene.render.resolution_y=h
        scene.render.filepath=str(dest/(name+'.png'))
        bpy.ops.render.render(write_still=True)

    humans=('armored','mace','houndmaster','tower','gunner')
    select(data)
    for kind,x in zip(humans,(-5.35,-2.76,-.22,2.72,5.37)):rigs[kind].location.x=x
    rigs['hound'].location=(.82,-.66,0);rigs['hound'].rotation_euler.z=.68
    rigs['mortar'].location=(6.31,-.48,0);rigs['mortar'].rotation_euler.z=-.37
    shot('lineup-front',(0,-1,.075),(.15,0,1.43),15.5,1900,510)
    black=bpy.data.materials.new('Silhouette')
    black.use_nodes=True
    nodes=black.node_tree.nodes;nodes.clear()
    emission=nodes.new('ShaderNodeEmission');emission.inputs[0].default_value=(.003,.006,.009,1)
    link=black.node_tree.links;link.new(emission.outputs[0],nodes.new('ShaderNodeOutputMaterial').inputs['Surface'])
    scene.view_layers[0].material_override=black
    floor.hide_render=True
    bg.inputs[0].default_value=(.74,.82,1,1)
    shot('lineup-silhouette',(0,-1,.075),(.15,0,1.43),15.5,1900,510)
    scene.view_layers[0].material_override=None
    bg.inputs[0].default_value=(.36,.44,.57,1)
    floor.hide_render=False
    for kind in humans:
        select((kind,'hound' if kind=='houndmaster' else 'mortar' if kind=='gunner' else kind))
        rigs['hound'].location=(.80,-.58,0);rigs['hound'].rotation_euler.z=.63
        rigs['mortar'].location=(1.21,-.13,0);rigs['mortar'].rotation_euler.z=-.33
        shot(kind+'-quarter',(.59,-1,.20),(-.23 if kind=='armored' else .23,0,data[kind]['height']*.55),
             3.62 if kind!='gunner' else 3.25,850,850)
    patterns={
        'armored':('slam',('wind',-5,0,19),(.65,-1,.31),(0,-.73,1.49),5.35),
        'mace':('spins',('wind',1,16,'second'),(.64,-1,.74),(0,-.94,1.30),11.2),
        'houndmaster':('whip',('wind',-4,0,15),(.92,-.71,.70),(0,-2.7,.84),8.75),
        'tower':('shieldSlam',('wind',-4,0,23),(.82,-1,.45),(0,-.56,1.35),5.45),
        'gunner':('salvo',(0,15,30,60),(.96,-1,.46),(.78,0,.92),4.17),
    }
    for kind,(clip,offsets,angle,center,span) in patterns.items():
        select((kind,'mortar' if kind=='gunner' else kind))
        rigs[kind].animation_data.action=bpy.data.actions[kind+'/'+clip]
        c=data[kind]['clips'][clip]
        for i,offset in enumerate(offsets):
            tick=round(c['wind']*.60) if offset=='wind' else c['wind']+c['strike']+c['gap']+4 if offset=='second' else c['wind']+offset
            if kind=='gunner':
                rigs['mortar'].location.x=1.7
                # Three muzzle departures at the live salvo interval.
                mortar=rigs['mortar']
                tube=mortar.pose.bones['tube']
                mortar.animation_data.action=bpy.data.actions['mortar/recoil' if tick%30==0 else 'mortar/idle']
                scene.frame_set(0)
                pose=tube.matrix_basis.copy()
                mortar.animation_data.action=None
                scene.frame_set(tick)
                tube.matrix_basis=pose
                bpy.context.view_layer.update()
            else:
                scene.frame_set(tick)
            shot(kind+'-contact-'+str(i),angle,center,span,585,380)
    select(())
    for kind in ('behemoth','breaker'):
        for version,file in [('before',art/'out'/'g5b-before'/(kind+'.blend')),('after',art/'out'/(kind+'.blend'))]:
            if not file.is_file():continue
            with bpy.data.libraries.load(str(file)) as (src,dst):
                dst.objects=list(src.objects)
                dst.actions=['idle']
            for ob in dst.objects:scene.collection.objects.link(ob)
            if version=='before':
                materials={m for ob in dst.objects if ob.type=='MESH' for m in ob.data.materials}
                for material in materials:
                    for node in material.node_tree.nodes:
                        if node.type!='TEX_IMAGE' or not node.image:continue
                        archived=file.parent/(node.image.filepath.replace('\\','/').split('/')[-1])
                        if archived.is_file():
                            raw=node.image.colorspace_settings.name
                            node.image=bpy.data.images.load(str(archived),check_existing=True)
                            node.image.colorspace_settings.name=raw
            rig=next(ob for ob in dst.objects if ob.type=='ARMATURE')
            rig.animation_data_create();rig.animation_data.action=dst.actions[0]
            scene.frame_set(12)
            if kind=='behemoth':
                shot(kind+'-'+version+'-front',(0,-1,.10),(0,-2.32,1.99),3.55,860,530)
                shot(kind+'-'+version+'-side',(1,-.08,.09),(0,-1.60,1.98),4.48,860,530)
            else:
                shot(kind+'-'+version,(.42,-1,.14),(-.04,-.34,3.20),3.48,920,690)
            for ob in dst.objects:bpy.data.objects.remove(ob,do_unlink=True)
