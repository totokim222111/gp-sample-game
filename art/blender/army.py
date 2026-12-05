"""Produce the GLB and its tick-indexed half-float affine palette in one bind space."""
import sys,json,math
from pathlib import Path
import bpy
import numpy as np
from mathutils import Matrix,Vector
ART=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ART/'blender'))
from army_mesh import KINDS,BUILD,Kit,skeleton,body,garment,equipment,simplify,gloves,proportion,STATURE
from army_motion import Poses,clips,CONVERT,STRIDES
from army_atlas import build as atlas,SWATCHES
from mathutils.bvhtree import BVHTree
from hero_source import anatomy
OUT=ART/'out'
DEST=ART/'previews'/'g4b'
DEST.mkdir(exist_ok=True,parents=True)
DATA=json.loads((OUT/'army-timing.json').read_text())

HARD={'iron','edge','wood','paint','vellum'}
def _hemisphere(n=48):
    # Cosine-weighted Fibonacci hemisphere, fixed for reproducible bakes.
    out=[]
    for i in range(n):
        r=math.sqrt((i+.5)/n);a=i*2.399963229728653
        out.append(Vector((r*math.cos(a),r*math.sin(a),math.sqrt(max(0.,1-r*r)))))
    return out
RAYS=_hemisphere()
def finish_surface(ob,reach=.30):
    """Bake rest-pose ambient occlusion into Signal.y and keep hard edges on armour only."""
    me=ob.data
    verts=[v.co.copy() for v in me.vertices]
    tree=BVHTree.FromPolygons(verts,[tuple(p.vertices) for p in me.polygons],epsilon=0.)
    occlusion=[0.]*len(verts)
    for vi,v in enumerate(me.vertices):
        n=v.normal.normalized()
        if n.length<.5:continue
        t=(Vector((0,0,1)) if abs(n.z)<.9 else Vector((1,0,0))).cross(n).normalized();b=n.cross(t)
        origin=verts[vi]+n*.004;hit=0.
        for d in RAYS:
            w=t*d.x+b*d.y+n*d.z
            loc,_,_,dist=tree.ray_cast(origin,w,reach)
            if loc is not None:hit+=1-.6*(dist/reach)
            elif w.z<-.05:
                # The paving below the soles occludes low rays as well.
                ground=origin.z/-w.z
                if ground<reach*1.6:hit+=.85*(1-ground/(reach*1.6))
        occlusion[vi]=min(1.,hit/len(RAYS))
    signal=me.uv_layers['Signal'];uv=me.uv_layers[0]
    for loop in me.loops:
        signal.data[loop.index].uv[1]=occlusion[loop.vertex_index]
    # Hard edges only where both faces use a rigid swatch (plates, rims, boards, vessels).
    hard=[]
    for p in me.polygons:
        cu=sum(uv.data[l].uv[0] for l in p.loop_indices)/p.loop_total
        cv=sum(uv.data[l].uv[1] for l in p.loop_indices)/p.loop_total
        tile=min(3,int(cv*4))*4+min(3,int(cu*4))
        hard.append(SWATCHES[tile][0] in HARD)
    faces={}
    for p in me.polygons:
        for k in p.edge_keys:faces.setdefault(k,[]).append(p.index)
    limit=math.cos(math.radians(58))
    for e in me.edges:
        f=faces.get(e.key,[])
        e.use_edge_sharp=len(f)==2 and hard[f[0]] and hard[f[1]] and             me.polygons[f[0]].normal.dot(me.polygons[f[1]].normal)<limit

def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mat=atlas()
    v,f,j,_=anatomy('male.target.gz')
    rig,rest,bones=skeleton(j);poses=Poses(rig,bones,DATA)
    base={bare:body(v,f,rest,mat,bare) for bare in (False,True)}
    manifest={'bones':list(bones),'models':{},'width':len(bones)*3}
    manifest['grips']=[list(CONVERT@bones[n][0]) for n in ('toolr','tooll')]
    palette=[];checks={};plant={}
    for kind in KINDS:
        kit=Kit();garment(kit,kind,rest)
        tipBone,tip=equipment(kit,kind,rest,DATA['enemies'][kind])
        tip=proportion(tip)
        ob=kit.object(kind,[mat])
        src=base[kind=='berserker']
        human=src.copy();human.data=src.data.copy();bpy.context.collection.objects.link(human)
        bpy.ops.object.select_all(action='DESELECT')
        ob.select_set(True);human.select_set(True);bpy.context.view_layer.objects.active=ob;bpy.ops.object.join()
        handKit=Kit();gloves(handKit,rest)
        hands=handKit.object('Articulated gloves',[mat]);simplify(hands,280)
        hands.data.calc_loop_triangles()
        simplify(ob,1994-len(hands.data.loop_triangles))
        bpy.ops.object.select_all(action='DESELECT')
        ob.select_set(True);hands.select_set(True);bpy.context.view_layer.objects.active=ob;bpy.ops.object.join()
        far=ob.copy();far.data=ob.data.copy();bpy.context.collection.objects.link(far);simplify(far,720)
        model={'scale':BUILD[kind],'clips':{},'triangles':[]};manifest['models'][kind]=model
        for mesh,lod in [(ob,'near'),(far,'far')]:
            mesh.name=kind+'_'+lod;mesh.data.name=mesh.name
            mesh.data.validate()
            finish_surface(mesh)
            mesh.data.calc_loop_triangles();model['triangles'].append(len(mesh.data.loop_triangles))
            mod=mesh.modifiers.new('Levy skeleton','ARMATURE');mod.object=rig;mesh.parent=rig
        model['stature']=STATURE[kind]
        model['tools']={}
        if kind in ('grunt','pike','thrower','berserker','shield'):
            for n in (('toolr','tooll') if kind=='berserker' else ('toolr',)):
                grip=bones[n][0];idx=ob.vertex_groups[n].index
                pt=np.array([list(v.co-grip) for mesh in [ob,far] for v in mesh.data.vertices
                             if any(g.group==idx and g.weight>.99 for g in v.groups)])
                model['tools'][n]=[max(.01,-pt[:,1].min()),max(.01,pt[:,1].max()),np.hypot(pt[:,0],pt[:,2]).max()+.008]
        durations,attacks=clips(kind,DATA)
        checks[kind]={};plant[kind]={}
        for name,total in durations.items():
            # Store exact rows for contact windows and short reactions.
            step=1 if name in attacks or total<20 else 2 if name in ('walk','run','formation','scatter','retreat','scramble','rageRun') else 3
            samples=math.ceil(total/step)
            entry={'row':len(palette),'ticks':total,'samples':samples}
            if name in STRIDES:entry['stride']=abs(STRIDES[name])
            if name in attacks:entry['phases']=attacks[name]
            model['clips'][name]=entry
            contacts=[];rigid_rows=[]
            anchors={};slip=0
            for i in range(samples+1):
                k=i*total/samples
                mats=poses.sample(kind,name,k,total,attacks)
                stride=STRIDES.get(name)
                if stride is not None:
                    support=.48 if name in ('walk','formation','retreat') else .36
                    for limb,offset in [('r',0),('l',.5)]:
                        phase=k/total-offset
                        if not 0<=phase<support:continue
                        joint='foot'+limb
                        sole=mats[joint]@bones[joint][1]+Vector((0,-phase*stride,0))
                        anchors.setdefault(limb,sole)
                        slip=max(slip,(sole-anchors[limb]).length*BUILD[kind][0])
                palette.append([np.array(CONVERT@mats[n]@CONVERT.inverted())[:3] for n in bones])
                if name.startswith('death'):
                    # Rapier already supplies the rigid fall. Bake the articulated collapse without it.
                    local=CONVERT@poses.rigid_fall.inverted()
                    rigid_rows.append([np.array(local@mats[n]@CONVERT.inverted())[:3] for n in bones])
                if name in attacks and attacks[name][0]<=k<sum(attacks[name][:2]):
                    joint,point=(('toolr',bones['toolr'][0]) if name=='jab' else (tipBone,tip))
                    if name in ('second','rageSecond'):
                        point=point.copy();point.x=-point.x;joint='tooll'
                    p=mats[joint]@point;w,h=BUILD[kind]
                    contacts.append([round(k),round(p.x*w,4),round(-p.y*w,4),round(p.z*h,4)])
            if rigid_rows:
                entry['rigidRow']=len(palette);palette.extend(rigid_rows)
            if anchors:
                plant[kind][name]=round(slip,6)
                if slip>.008:raise ValueError(f'{kind}/{name} foot drift {slip} m')
            if contacts:
                checks[kind][name]=contacts
                a=DATA['ranged']['cowerAttack'] if name=='jab' else DATA['enemies'][kind]['attacks'][0]
                if not a.get('zone') and not a.get('ignite'):
                    area=a['area']
                    for _,x,z,height in contacts:
                        inside=(abs(x)<=area['width']/2 and 0<z<=area['reach']+.05) if area['shape']=='box' else (
                            math.hypot(x,z)<=area['reach'] and abs(math.atan2(x,z))<=math.radians(area['angle']/2))
                        if not inside:raise ValueError(f'{kind}/{name} misses {area} at {x},{z}')
    for ob in base.values():bpy.data.objects.remove(ob,do_unlink=True)
    for pb in rig.pose.bones:pb.matrix_basis=Matrix.Identity(4)
    bpy.context.view_layer.update()
    raw=np.array(palette,dtype='<f2')
    if not np.isfinite(raw).all():raise ValueError('Non-finite joint palette')
    manifest['rows']=len(raw);raw.tofile(OUT/'army.f16')
    (OUT/'army.json').write_text(json.dumps(manifest,separators=(',',':')))
    (DEST/'contact-travel.json').write_text(json.dumps(checks,indent=2))
    (DEST/'foot-plant.json').write_text(json.dumps(plant,indent=2))
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'army.blend'))
    bpy.ops.export_scene.gltf(filepath=str(OUT/'army.glb'),export_animations=False,export_yup=True,export_all_influences=False,
                              export_def_bones=False,export_rest_position_armature=True,export_materials='EXPORT')
if '--studio' in sys.argv:
    bpy.ops.wm.open_mainfile(filepath=str(OUT/'army.blend'))
    from army_preview import render
    render(DATA)
else:build()

