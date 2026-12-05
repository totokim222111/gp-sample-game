"""Studio renders from the very palette shipped to the renderer. Record camera projections for overlays."""
import bpy, json, math
import numpy as np
from pathlib import Path
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view
from army_mesh import BUILD,KINDS
from army_motion import CONVERT
ART=Path(__file__).resolve().parents[1];OUT=ART/'out';DEST=ART/'previews'/'g4b'
RAW=OUT/'army-studio';RAW.mkdir(exist_ok=True)
V=Vector
def render(data):
    sc=bpy.context.scene
    meta=json.loads((OUT/'army.json').read_text())
    palette=np.fromfile(OUT/'army.f16','<f2').astype(float).reshape(meta['rows'],-1,3,4)
    base={k:bpy.data.objects[k+'_near'] for k in KINDS}
    for ob in list(sc.objects):ob.hide_render=True
    sc.render.engine='CYCLES';sc.cycles.samples=10;sc.cycles.max_bounces=3;sc.cycles.use_denoising=True
    pref=bpy.context.preferences.addons['cycles'].preferences
    for backend in ('OPTIX','CUDA'):
        try:
            pref.compute_device_type=backend;pref.get_devices()
            if any(d.type==backend for d in pref.devices):
                for d in pref.devices:d.use=d.type==backend
                sc.cycles.device='GPU';break
        except TypeError:pass
    sc.world=bpy.data.worlds.new('Slate daylight');sc.world.use_nodes=True
    sc.world.node_tree.nodes['Background'].inputs[0].default_value=(.60,.68,.79,1)
    sc.world.node_tree.nodes['Background'].inputs[1].default_value=.60
    for direction,color,energy in [((-.7,-1,1.45),(1,.82,.67),2.65),((.6,1,1),(.79,.89,1),2.85)]:
        lamp=bpy.data.lights.new('Raking daylight','SUN');lamp.energy=energy;lamp.color=color;lamp.angle=.36
        ob=bpy.data.objects.new('Raking daylight',lamp);sc.collection.objects.link(ob)
        ob.rotation_euler=(-V(direction)).to_track_quat('-Z','Y').to_euler()
    cam=bpy.data.cameras.new('Field study');eye=bpy.data.objects.new('Field study',cam)
    sc.collection.objects.link(eye);sc.camera=eye;cam.type='ORTHO'
    sc.render.film_transparent=True;sc.render.image_settings.color_mode='RGBA';sc.render.resolution_percentage=100
    atlas={}
    for kind,ob in base.items():
        vertices=np.array([v.co[:] for v in ob.data.vertices])
        # Same vertex weights and Y-up conversion as the game's vertex shader.
        gl=np.stack([vertices[:,0],vertices[:,2],-vertices[:,1],np.ones(len(vertices))],axis=1)
        weights=np.zeros((len(vertices),len(meta['bones'])))
        for v in ob.data.vertices:
            for g in v.groups:weights[v.index,meta['bones'].index(ob.vertex_groups[g.group].name)]=g.weight
        weights/=np.maximum(weights.sum(axis=1,keepdims=True),1e-8)
        atlas[kind]=(gl,weights)
    def snapshot(kind,name,tick):
        clip=meta['models'][kind]['clips'][name]
        row=clip['row']+min(clip['samples'],max(0,tick/clip['ticks']*clip['samples']))
        a=int(row);f=row-a
        mats=palette[a]*(1-f)+palette[min(len(palette)-1,a+1)]*f
        gl,w=atlas[kind]
        xyz=np.einsum('nb,bij,nj->ni',w,mats,gl,optimize=True)
        width,h=BUILD[kind];xyz*=np.array([width,h,width])
        xyz=xyz[:,[0,2,1]];xyz[:,1]*=-1
        mesh=base[kind].data.copy()
        mesh.vertices.foreach_set('co',xyz.astype(np.float32).ravel());mesh.update()
        ob=bpy.data.objects.new('Study '+kind,mesh);sc.collection.objects.link(ob)
        return ob
    def discard(ob):
        mesh=ob.data;bpy.data.objects.remove(ob,do_unlink=True);bpy.data.meshes.remove(mesh)
    def camera(direction,target,span):
        eye.location=V(target)+V(direction).normalized()*24;eye.rotation_euler=(-V(direction)).to_track_quat('-Z','Y').to_euler()
        cam.ortho_scale=span;bpy.context.view_layer.update()
        return eye.rotation_euler.to_matrix()@V((1,0,0))
    def shot(path,w,h):
        sc.render.resolution_x=w;sc.render.resolution_y=h;sc.render.filepath=str(RAW/(path+'.png'))
        bpy.ops.render.render(write_still=True)
    for direction,name in [((0,-1,.045),'front'),((0,1,.045),'rear')]:
        right=camera(direction,(0,-.05,1.03),15.4)
        copies=[]
        for i,kind in enumerate(KINDS):
            ob=snapshot(kind,'drum' if kind=='drummer' else 'idle',15)
            ob.location=right*((i-4.5)*1.38);copies.append(ob)
        shot(name,3080,560)
        for ob in copies:discard(ob)
    # All three use the same metre, camera, illumination, and floor line.
    with bpy.data.libraries.load(str(OUT/'hero.blend')) as (src,dst):
        dst.objects=['Lancer','Border Lancer'];dst.actions=['idle']
    rig,hero=dst.objects
    for obj in (rig,hero):sc.collection.objects.link(obj)
    def texel_density(obj,scale=(1.,1.,1.)):
        mesh=obj.data;mesh.calc_loop_triangles()
        uv=mesh.uv_layers[0].data;areas=[]
        for tri in mesh.loop_triangles:
            if tri.material_index:continue
            a,b,c=np.asarray([mesh.vertices[i].co[:] for i in tri.vertices])*scale
            area=np.linalg.norm(np.cross(b-a,c-a))*.5
            t,u,v=(uv[i].uv for i in tri.loops)
            mapped=abs((u.x-t.x)*(v.y-t.y)-(u.y-t.y)*(v.x-t.x))*.5
            if area>1e-6 and mapped>1e-9:areas.append((2048*math.sqrt(mapped/area)/100,area))
        areas.sort()
        half=sum(a for _,a in areas)/2;total=0
        for density,area in areas:
            total+=area
            if total>=half:return round(density,2)
    density={'hero':texel_density(hero)}
    for kind in KINDS:
        width,height=BUILD[kind];density[kind]=texel_density(base[kind],(width,width,height))
    (DEST/'texel-density.json').write_text(json.dumps({'surfaceAreaWeightedMedianPxPerCm':density},indent=2))
    rig.animation_data_create();rig.animation_data.action=dst.actions[0]
    sc.frame_set(12)
    right=camera((-.35,-1,.09),(0,-.1,1.02),5.30)
    hero.location=V((0,0,0))
    samples=[]
    for kind,offset in [('grunt',-1.50),('berserker',1.49)]:
        obj=snapshot(kind,'idle',12);obj.location=right*offset;samples.append(obj)
    shot('hero-grunt-berserker',1900,900)
    for obj in samples:discard(obj)
    bpy.data.objects.remove(hero,do_unlink=True);bpy.data.objects.remove(rig,do_unlink=True)
    notes={}
    for kind in KINDS:
        direction=(-.69,-1,.20)
        right=camera(direction,(0,-.14,1.01),2.65)
        ob=snapshot(kind,'drum' if kind=='drummer' else 'idle',12)
        # Frame the actual deformed extrema, including banners, horns and both pike ends.
        def bounds(objects,direction):
            orientation=(-V(direction)).to_track_quat('-Z','Y')
            horizontal=orientation@V((1,0,0));vertical=orientation@V((0,1,0))
            pts=[v.co for obj in objects for v in obj.data.vertices]
            xs=[p.dot(horizontal) for p in pts];ys=[p.dot(vertical) for p in pts]
            center=horizontal*((min(xs)+max(xs))/2)+vertical*((min(ys)+max(ys))/2)
            return center,max(xs)-min(xs),max(ys)-min(ys)
        center,w,h=bounds([ob],direction)
        camera(direction,center,max(w,h*760/720)*1.16)
        shot(kind,760,720);discard(ob)
        cfg=meta['models'][kind]['clips'];rows=[]
        attacks=[n for n,c in cfg.items() if 'phases' in c]
        for name in attacks:
            wind,active,rest=cfg[name]['phases']
            rows.append([(name,k) for k in (0,wind//2,wind-3,wind,wind+max(0,active-1),wind+active+rest)])
        specials=[n for n in cfg if n not in attacks and n not in ('idle','run','walk','flinch','push','deathA','deathB','flight','land')]
        other=[('walk',8),('run',6),('flinch',2),('flight',11),('deathA',34),('deathB',42)]
        if specials:
            poses=[(n,round(cfg[n]['ticks']*f)) for n in specials for f in (.26,.72)]
            rows.extend([poses[i:i+6] for i in range(0,len(poses),6)])
        rows.append(other)
        notes[kind]=[]
        for ri,row in enumerate(rows):
            direction=(-.75,-1,.29);width=2016
            copies=[snapshot(kind,name,k) for name,k in row]
            center,w,h=bounds(copies,direction)
            span=max(2.15,w+.44)
            height=math.ceil((h+.42)/span*(width/6))
            right=camera(direction,center,span*6)
            labels=[];overlays=[]
            for i,(name,k) in enumerate(row):
                ob=copies[i];delta=right*(span*(i-2.5));ob.location=delta
                labels.append([name,k])
                phases=cfg[name].get('phases')
                if not phases or not phases[0]<=k<sum(phases[:2]):continue
                a=data['ranged']['cowerAttack'] if name=='jab' else data['enemies'][kind]['attacks'][0]
                area=a['area'];reach=area['reach'];half=area['width']/2
                center=data['releases'][kind]['origin']['z'] if a.get('zone') else 0
                if area['shape']=='circle':
                    pts=[(math.cos(j*math.tau/48)*reach,center+math.sin(j*math.tau/48)*reach) for j in range(49)]
                elif area['shape']=='box':pts=[(-half,0),(-half,reach),(half,reach),(half,0),(-half,0)]
                else:
                    halfAngle=math.radians(area['angle']/2);pts=[(0,0)]+[(reach*math.sin(j*halfAngle/16),reach*math.cos(j*halfAngle/16)) for j in range(-16,17)]+[(0,0)]
                sc.render.resolution_x=width;sc.render.resolution_y=height
                def project(x,z,h=0):
                    uv=world_to_camera_view(sc,eye,delta+V((x,-z,h)))
                    return [round(uv.x*width),round((1-uv.y)*height)]
                hits=json.loads((DEST/'contact-travel.json').read_text())[kind][name]
                hit=next(h for h in hits if h[0]==k)
                overlays.append(dict(column=i,outline=[project(x,z) for x,z in pts],tip=project(hit[1],hit[2],hit[3]),
                    footprint=pts,tipXZ=hit[1:3],remote=bool(a.get('shotSpeed') or a.get('zone') or a.get('charge') or a.get('ignite'))))
            path=f'{kind}-{ri}';shot(path,width,height)
            for ob in copies:discard(ob)
            notes[kind].append(dict(file=path,labels=labels,overlays=overlays))
    (RAW/'panels.json').write_text(json.dumps(notes))

