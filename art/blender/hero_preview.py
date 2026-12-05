"""Studio plates and seven sampled FK poses per action, rendered in Blender."""
import bpy,bmesh,json,math
from mathutils import Vector
from pathlib import Path
from math import sin,cos,pi
ART=Path(__file__).resolve().parents[1]
DEST=ART/'previews'/'g3b'
V=Vector


def render(data):
    sc=bpy.context.scene;rig=bpy.data.objects['Lancer'];body=bpy.data.objects['Border Lancer'];flask=bpy.data.objects['Flask']
    flask.hide_render=True
    sc.render.engine='CYCLES';sc.cycles.samples=12;sc.cycles.max_bounces=4
    sc.cycles.use_denoising=True;sc.cycles.seed=817
    pref=bpy.context.preferences.addons['cycles'].preferences
    for backend in ('OPTIX','CUDA'):
        try:
            pref.compute_device_type=backend;pref.get_devices()
            if any(d.type==backend for d in pref.devices):
                for d in pref.devices:d.use=d.type==backend
                sc.cycles.device='GPU';break
        except TypeError:pass
    sc.world=bpy.data.worlds.new('Slate studio');sc.world.use_nodes=True
    bg=sc.world.node_tree.nodes.get('Background');bg.inputs[0].default_value=(.25,.29,.34,1);bg.inputs[1].default_value=.48
    def light(name,pos,power,color,size,target):
        d=bpy.data.lights.new(name,'AREA');o=bpy.data.objects.new(name,d);sc.collection.objects.link(o)
        d.energy=power;d.color=color;d.shape='DISK';d.size=size;o.location=pos
        o.rotation_euler=(V(target)-o.location).to_track_quat('-Z','Y').to_euler()
        return o
    light('Softbox',(-2.2,-3,3.8),220,(1,.85,.71),3,(0,0,1))
    light('Cool fill',(2.7,-1.4,2.7),150,(.68,.80,1),2.6,(0,0,1))
    light('Edge',(.6,2.1,3),245,(.89,.94,1),2,(0,0,1))
    bpy.ops.mesh.primitive_plane_add(size=200);floor=bpy.context.object;floor.location.z=-.012
    mat=bpy.data.materials.new('Storm slate');mat.diffuse_color=(.076,.090,.097,1);floor.data.materials.append(mat)
    cam=bpy.data.cameras.new('Inspection camera');o=bpy.data.objects.new('Inspection camera',cam);sc.collection.objects.link(o);sc.camera=o;cam.type='ORTHO'
    def camera(direction,target,span):
        target=V(target);o.location=target+V(direction).normalized()*8
        o.rotation_euler=(target-o.location).to_track_quat('-Z','Y').to_euler();cam.ortho_scale=span
    def shot(path,w,h):
        sc.render.resolution_x=w;sc.render.resolution_y=h;sc.render.resolution_percentage=100
        sc.render.image_settings.file_format='PNG';sc.render.filepath=str(path);bpy.ops.render.render(write_still=True)
    durations=json.loads(sc['motionTicks'])
    rig.animation_data.action=bpy.data.actions['idle'];sc.frame_set(0)
    for name,direction in [('front',(0,-1,.035)),('side',(1,0,.035)),('back',(0,1,.035)),('three-quarter',(-.66,-1,.13))]:
        camera(direction,(0,-.06,.86),3.1);shot(DEST/('blender-'+name+'.png'),1200,840)
    camera((-.23,-1,.05),rig.pose.bones['head'].head+V((0,-.027,.045)),.33);shot(DEST/'blender-face.png',840,840)
    deps=bpy.context.evaluated_depsgraph_get()
    def snapshot(ob):
        mesh=bpy.data.meshes.new_from_object(ob.evaluated_get(deps),depsgraph=deps)
        copy=bpy.data.objects.new('Pose study',mesh);sc.collection.objects.link(copy)
        return copy
    def discard(ob):
        mesh=ob.data;bpy.data.objects.remove(ob,do_unlink=True);bpy.data.meshes.remove(mesh)
    weapon=snapshot(body);bm=bmesh.new();bm.from_mesh(weapon.data);bm.verts.ensure_lookup_table()
    gi=body.vertex_groups['spear'].index
    bmesh.ops.delete(bm,geom=[bm.verts[v.index] for v in body.data.vertices if not any(g.group==gi and g.weight>.5 for g in v.groups)],context='VERTS')
    bm.to_mesh(weapon.data);bm.free();body.hide_render=True
    tip=rig.pose.bones['tipFront'].head.copy();back=rig.pose.bones['tipBack'].head.copy()
    d=(tip-back).normalized();camera((d.y,-d.x,.32),(tip+back)*.5,2.92)
    shot(DEST/'blender-weapon.png',1400,520);discard(weapon)
    # A wide orthographic frame places all seven poses at identical scale and angle.
    # A bank of area lights at equal intervals keeps end frames as legible as the middle.
    direction=V((-.59,-1,.29));camera(direction,(0,-.05,1.10),19.6)
    right=o.rotation_euler.to_matrix()@V((1,0,0));rig.hide_render=False
    for lamp in [ob for ob in sc.objects if ob.type=='LIGHT']:
        for f in [-22.4,-16.8,-11.2,-5.6,5.6,11.2,16.8,22.4]:
            c=lamp.copy();sc.collection.objects.link(c);c.location+=right*f
    sc.cycles.samples=6
    checks={'loopSeamMeters':{},'supportFootDriftMeters':{}}
    for name in ['walk','dash','carry','exhaust','idle','carryIdle','heavy3','heavy4']:
        rig.animation_data.action=bpy.data.actions[name]
        start=data['moves'].get(name,{}).get('wind',0)
        sc.frame_set(start)
        rest=[b.head.copy() for b in rig.pose.bones]
        sc.frame_set(durations[name])
        error=max((b.head-p).length for b,p in zip(rig.pose.bones,rest))
        checks['loopSeamMeters'][name]=error
        if error>.0002:raise ValueError(f'{name}: loop seam {error} m')
    for name,speed in [('walk',data['player']['speed']),('dash',data['player']['dashSpeed'])]:
        rig.animation_data.action=bpy.data.actions[name]
        drift=0
        for side,offset in [('l',0),('r',durations[name]//2)]:
            baseline=None
            for k in range(int(.36*durations[name])+1):
                sc.frame_set(k+offset)
                p=rig.pose.bones['toe_'+side].tail.copy();p.y-=speed*k/60
                if baseline is None:baseline=p
                drift=max(drift,(p-baseline).length)
        checks['supportFootDriftMeters'][name]=drift
        if drift>.002:raise ValueError(f'{name}: support foot slipped {drift} m')
    # Position matching at the combat system's buffered second-to-third link.
    w=data['moves']['heavy2'];joints=('pelvis','foot_l','foot_r','tipFront')
    def chain_landmarks(clip,frame):
        rig.animation_data.action=bpy.data.actions[clip];sc.frame_set(frame)
        return [rig.pose.bones[n].head.copy() for n in joints]
    final=chain_landmarks('heavy2_2',w['wind']+w['active']);initial=chain_landmarks('heavy2_3',0)
    checks['chainLinkMeters']={n:(p-q).length for n,p,q in zip(joints,final,initial)}
    if max(checks['chainLinkMeters'].values())>.002:raise ValueError('Unplanted sweep chain transition')
    (DEST/'rig-checks.json').write_text(json.dumps(checks,indent=2)+'\n')
    records={}
    detailed={'light4','heavy4','heavy3','fury'}
    from bpy_extras.object_utils import world_to_camera_view
    raw=ART/'out'/'contact-g3b';raw.mkdir(exist_ok=True)
    for name,total in durations.items():
        move=data['moves'].get('heavy2' if name.startswith('heavy2') else name)
        ticks=[round(i*total/6) for i in range(7)]
        if move:
            w,a=move['wind'],move['active']
            ticks=[0,max(1,w//2),max(1,w-1),w,w+(a-1)//2,w+a-1,total] if not move['interval'] else [0,w//2,w,w+round((total-w)*.25),w+round((total-w)*.5),w+round((total-w)*.75),total]
            if not move['interval'] and a<4:ticks=[0,w//2,w-1,w,w+a-1,w+a+move['recovery']//2,total]
            if name=='toss':ticks=[0,w//2,w-1,w,w+a,w+a+move['recovery']//2,total]
        if name=='light4':ticks=[4,8,w,w+2,w+4,30,53]
        if name=='heavy4':ticks=[3,w,w+4,w+8,w+12,w+18,total]
        rig.animation_data.action=bpy.data.actions[name]
        active=(list(range(w,w+move['active'])) if move and not move['interval'] else list(range(w,total+1,move['interval'])) if move else [])
        sweep=list(range(w,total+1)) if move and move['interval'] else active
        track={}
        for tick in sorted(set(ticks+sweep)):
            sc.frame_set(tick)
            track[tick]=[[round(float(p.x),5),round(float(-p.y),5),round(float(p.z),5)] for p in (rig.pose.bones['tipFront'].head,rig.pose.bones['tipBack'].head)]
        spacing=5.6 if move else 2.8
        col=624 if move else 320
        camera(direction,(0,-.05,1.10),7*spacing)
        def strip(frames,filename):
            copies=[]
            for i,tick in enumerate(frames):
                sc.frame_set(tick)
                for src in ([body,flask] if name=='drink' else [body]):
                    copy=snapshot(src);copy.location=right*((i-3)*spacing);copies.append(copy)
            shot(raw/(filename+'.png'),7*col,414)
            for c in copies:discard(c)
        strip(ticks,name)
        if name in detailed:
            for i in range(0,len(sweep),7):strip(sweep[i:i+7],name+'-active-'+str(i//7))
        def pixel(p):
            uv=world_to_camera_view(sc,o,V(p))
            return (uv.x*7*col-3*col,(1-uv.y)*414)
        origin=pixel((0,0,0))
        basis=[[pixel(p)[k]-origin[k] for k in range(2)] for p in [(1,0,0),(0,-1,0),(0,0,1)]]
        records[name]={'projection':[origin,*basis],'ticks':ticks,'duration':total,'active':active,'sweep':sweep,'tips':track}
    (raw/'samples.json').write_text(json.dumps(records))

