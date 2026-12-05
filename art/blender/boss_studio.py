"""Orthographic turnarounds and a single camera exposure of all four figures."""
import bpy
import numpy as np
from mathutils import Vector
V=Vector


def render(art):
    out=art/'out';dest=art/'previews'/'g5a'
    sc=bpy.context.scene;sc.render.engine='CYCLES';sc.cycles.samples=12;sc.cycles.max_bounces=3;sc.cycles.use_denoising=True
    pref=bpy.context.preferences.addons['cycles'].preferences
    for backend in ('OPTIX','CUDA'):
        try:
            pref.compute_device_type=backend;pref.get_devices()
            if any(d.type==backend for d in pref.devices):
                for d in pref.devices:d.use=d.type==backend
                sc.cycles.device='GPU';break
        except TypeError:pass
    sc.world=bpy.data.worlds.new('Overcast slate');sc.world.use_nodes=True
    sc.world.node_tree.nodes['Background'].inputs[0].default_value=(.42,.49,.60,1)
    sc.world.node_tree.nodes['Background'].inputs[1].default_value=.7
    for direction,color,e in [((-.7,-1,1.17),(1,.82,.66),3.15),((.60,.92,.74),(.65,.80,1),3.8)]:
        light=bpy.data.lights.new('Sky','SUN');light.color=color;light.energy=e;light.angle=.32
        ob=bpy.data.objects.new('Sky',light);sc.collection.objects.link(ob)
        ob.rotation_euler=(-V(direction)).to_track_quat('-Z','Y').to_euler()
    cam=bpy.data.cameras.new('Portrait');eye=bpy.data.objects.new('Portrait',cam);sc.collection.objects.link(eye)
    sc.camera=eye;cam.type='ORTHO'
    sc.render.resolution_percentage=100;sc.render.image_settings.color_mode='RGB'
    groups={}
    def shot(name,direction,center,span,w,h):
        direction=V(direction).normalized()
        eye.location=V(center)+direction*28
        eye.rotation_euler=(-direction).to_track_quat('-Z','Y').to_euler()
        cam.ortho_scale=span
        sc.render.resolution_x=w;sc.render.resolution_y=h
        sc.render.filepath=str(dest/(name+'.png'))
        bpy.ops.render.render(write_still=True)
    def load(kind,file):
        with bpy.data.libraries.load(str(out/(file+'.blend'))) as (src,dst):
            dst.objects=[n for n in src.objects if kind!='hero' or n in ('Lancer','Border Lancer')]
            dst.actions=['idle']
        obs=dst.objects
        for ob in obs:sc.collection.objects.link(ob)
        rig=next(o for o in obs if o.type=='ARMATURE')
        rig.animation_data_create();rig.animation_data.action=dst.actions[0]
        sc.frame_set(12);bpy.context.view_layer.update()
        return rig,obs
    def points(obs):
        deps=bpy.context.evaluated_depsgraph_get()
        return np.asarray([tuple(ob.matrix_world@v.co) for ob in obs if ob.type=='MESH' for v in ob.evaluated_get(deps).data.vertices])
    for kind in ('breaker','stalker','behemoth','hero'):
        rig,obs=load(kind,kind)
        groups[kind]=(rig,obs)
        if kind!='hero':
            xyz=points(obs)
            for name,d in [('front',(0,-1,.07)),('side',(1,0,.07)),('rear',(0,1,.07)),('quarter',(.57,-1,.23))]:
                rotation=(-V(d)).to_track_quat('-Z','Y')
                right=np.asarray(rotation@V((1,0,0)));up=np.asarray(rotation@V((0,1,0)))
                center=(xyz.max(axis=0)+xyz.min(axis=0))/2
                proj=(xyz-center)@np.stack([right,up],axis=1)
                center+=right*np.mean([proj[:,0].min(),proj[:,0].max()])+up*np.mean([proj[:,1].min(),proj[:,1].max()])
                shot(kind+'-'+name,d,center,max(np.ptp(proj[:,0]),np.ptp(proj[:,1]))*1.15,860,860)
            head=rig.pose.bones['head'].head
            tip=rig.pose.bones['hornl' if kind=='behemoth' else 'tipr'].head
            shot(kind+'-mask',(.35,-1,.17),head+V((0,-.12,.07)),{'stalker':.72,'breaker':1.35,'behemoth':2.65}[kind],960,800)
            shot(kind+'-weapon',(.76,-.73,.24),tip.lerp(head,.16),{'stalker':1.85,'breaker':2.50,'behemoth':2.30}[kind],960,800)
        for ob in obs:ob.hide_render=True
    direction=V((.40,-1,.10));right=(-direction).to_track_quat('-Z','Y')@V((1,0,0))
    cursor=0
    for rig,obs in [groups[k] for k in ('hero','stalker','breaker','behemoth')]:
        for ob in obs:ob.hide_render=False
        xyz=points(obs);projected=xyz@np.asarray(right)
        rig.location+=right*(cursor-projected.min())
        cursor+=np.ptp(projected)+.44
    xyz=np.vstack([points(obs) for _,obs in groups.values()])
    up=(-direction).to_track_quat('-Z','Y')@V((0,1,0))
    h=xyz@np.asarray(up)
    center=right*(cursor*.5-.22)+up*((h.min()+h.max())*.5)
    shot('scale',direction,center,max(cursor,np.ptp(h)*2200/840)*1.10,2200,840)
