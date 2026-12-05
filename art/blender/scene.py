import bpy, sys, json, math
from pathlib import Path
from mathutils import Vector
BASE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(BASE/'blender'))
from fortress import build_court
from geometry import Geometry
from props import build_props
from trellis_props import load_models, load_props

OUT=BASE/'out'
PRE=BASE/'previews'/'g1b'
PRE.mkdir(exist_ok=True)
lighting=json.loads((BASE/'sun.json').read_text())
sx,sy,sz=lighting['direction']
task=sys.argv[sys.argv.index('--')+1]
data=json.loads((BASE/'world.json').read_text())
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
scene.render.engine='CYCLES'
prefs=bpy.context.preferences.addons['cycles'].preferences
for backend in ['OPTIX','CUDA']:
    try:
        prefs.compute_device_type=backend
        prefs.get_devices()
        gpu=[d for d in prefs.devices if d.type==backend]
        if gpu:
            for dev in prefs.devices: dev.use=dev in gpu
            print('Cycles',backend,[d.name for d in gpu],flush=True)
            break
    except TypeError: pass
else: raise RuntimeError('Cycles requires an OptiX or CUDA GPU')
scene.cycles.device='GPU'
scene.cycles.samples=24
scene.cycles.seed=817
scene.cycles.use_denoising=True
scene.cycles.max_bounces=4
scene.cycles.transparent_max_bounces=64
scene.world=bpy.data.worlds.new('Clouds at dusk')
scene.world.use_nodes=True
bg=scene.world.node_tree.nodes.get('Background')
sky=scene.world.node_tree.nodes.new('ShaderNodeTexEnvironment')
sky.image=bpy.data.images.load(str(BASE/'sources'/'sky-sky.hdr'))
# The sky seen by the camera can be bright at the horizon while the shaded
# courtyard receives cool diffuse skylight. Keep these physically distinct.
import numpy as np
image=sky.image
width,height=image.size
rgba=np.empty(width*height*4,dtype=np.float32);image.pixels.foreach_get(rgba)
rgba=rgba.reshape(height,width,4)
v,u=np.mgrid[:height,:width]
lon=(.5-(u+.5)/width)*2*math.pi
lat=((v+.5)/height-.5)*math.pi
dot=np.clip(np.cos(lat)*(sx*np.cos(lon)-sz*np.sin(lon))+sy*np.sin(lat),-1,1)
angular=np.arccos(dot)
halo=.78*np.exp(-(angular/.29)**2)+2.9*np.exp(-(angular/.074)**2)+12*np.exp(-(angular/.014)**4)
rgba[:,:,:3]=rgba[:,:,:3]*[.77,.85,1.02]+halo[:,:,None]*[1.,.43,.14]
image.pixels.foreach_set(rgba.ravel());image.update()
if task=='court':
    image.filepath_raw=str(OUT/'dusk.hdr');image.file_format='HDR';image.save()
nodes=scene.world.node_tree.nodes;link=scene.world.node_tree.links.new
path=nodes.new('ShaderNodeLightPath')
mix=nodes.new('ShaderNodeMixRGB')
mix.inputs[1].default_value=(.21,.30,.47,1)
link(path.outputs['Is Camera Ray'],mix.inputs[0]);link(sky.outputs['Color'],mix.inputs[2])
link(mix.outputs[0],bg.inputs['Color'])
bg.inputs['Strength'].default_value=.77

def light(name,kind,location,color,power,size):
    lamp=bpy.data.lights.new(name,kind)
    o=bpy.data.objects.new(name,lamp)
    scene.collection.objects.link(o)
    o.location=location
    lamp.energy=power;lamp.color=color
    if kind=='SUN':
        o.rotation_euler=(-Vector(location)).to_track_quat('-Z','Y').to_euler()
        lamp.angle=math.radians(size)
    else: lamp.shadow_soft_size=size
sun=light('Late sun','SUN',(sx,-sz,sy),lighting['linearColor'],lighting['strength'],.78)
def material(name,source=None,span=2,rough=.83,metal=0,color=(1,1,1),normal=.7):
    mat=bpy.data.materials.new(name);mat.use_nodes=True;mat['span']=span
    nodes=mat.node_tree.nodes;link=mat.node_tree.links.new
    bs=nodes['Principled BSDF']
    bs.inputs['Roughness'].default_value=rough
    bs.inputs['Metallic'].default_value=metal
    bs.inputs['Base Color'].default_value=(*color,1)
    if source:
        for channel in ['color','rough','normal']:
            path=(OUT if source=='ground' else BASE/'sources')/f'{source}-{channel}.jpg'
            if source=='flax':
                path=(OUT/'flax-color.jpg') if channel=='color' else BASE/'sources'/f'cloth-{channel}.jpg'
            tex=nodes.new('ShaderNodeTexImage')
            tex.image=bpy.data.images.load(str(path),check_existing=True)
            uv=nodes.get('Primary UV') or nodes.new('ShaderNodeUVMap')
            uv.name='Primary UV';uv.uv_map='Surface'
            link(uv.outputs['UV'],tex.inputs['Vector'])
            if channel=='color':
                vertex=nodes.new('ShaderNodeVertexColor');vertex.layer_name='Weather'
                mult=nodes.new('ShaderNodeMixRGB');mult.blend_type='MULTIPLY';mult.inputs[0].default_value=1
                link(tex.outputs[0],mult.inputs[1]);link(vertex.outputs[0],mult.inputs[2]);link(mult.outputs[0],bs.inputs['Base Color'])
            else:
                tex.image.colorspace_settings.name='Non-Color'
                if channel=='rough':link(tex.outputs[0],bs.inputs['Roughness'])
                else:
                    bump=nodes.new('ShaderNodeNormalMap');bump.uv_map='Surface';bump.inputs[0].default_value=normal
                    link(tex.outputs[0],bump.inputs['Color']);link(bump.outputs[0],bs.inputs['Normal'])
    mat.diffuse_color=(*color,1)
    return mat
m={}
for name,source,span in [('wall','wall',3.5),('trim','stone',1.8),('soil','soil',2.7),('wood','wood',1.75),('cloth','cloth',1.4),('iron','iron',1.2),('roof','wood',1.3)]:
    m[name]=material(name,source,span,metal=.58 if name=='iron' else 0)
m['clay']=material('clay','soil',3.5,normal=.16)
clay=m['clay'].node_tree
base_color=clay.nodes['Principled BSDF'].inputs['Base Color']
clay.links.remove(base_color.links[0])
base_color.default_value=(.285,.112,.052,1)
# The fired body uses the soil microrelief without pebbles in its glaze.
for node in list(clay.nodes):
    if node.type=='MIX_RGB':clay.nodes.remove(node)
m['ridge']=material('ridge','stone',4.3)
ridge_bs=m['ridge'].node_tree.nodes['Principled BSDF']
ridge_bs.inputs['Emission Color'].default_value=(.079,.101,.132,1)
ridge_bs.inputs['Emission Strength'].default_value=.65
m['sack']=material('sacking','flax',.87,normal=.31)
m['water']=material('water',rough=.105,metal=.29,color=(.105,.115,.12))
m['ground']=material('ground','ground',104,normal=.61)

def select(objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:o.select_set(True)
    bpy.context.view_layer.objects.active=objs[0]

def export(objs,name):
    # glTF exports COLOR_0 separately and multiplies it in the PBR shader.
    for mat in m.values():
        nodes=mat.node_tree.nodes
        mix=next((n for n in nodes if n.type=='MIX_RGB'),None)
        if mix:mat.node_tree.links.new(mix.inputs[1].links[0].from_socket,nodes['Principled BSDF'].inputs['Base Color'])
    select(objs)
    bpy.ops.export_scene.gltf(filepath=str(OUT/(name+'.glb')),use_selection=True,export_texcoords=True,
                              export_vertex_color='ACTIVE',export_materials='EXPORT',export_yup=True,export_cameras=False,export_lights=False)

def camera(name,pos,target):
    cam=bpy.data.cameras.new(name)
    o=bpy.data.objects.new(name,cam);scene.collection.objects.link(o)
    o.location=pos;o.rotation_euler=(Vector(target)-Vector(pos)).to_track_quat('-Z','Y').to_euler()
    cam.clip_end=280
    scene.camera=o
    return cam

def render(file,w,h,fmt='PNG'):
    scene.render.resolution_percentage=100
    scene.render.resolution_x=w;scene.render.resolution_y=h
    scene.render.image_settings.file_format=fmt
    scene.render.filepath=str(file)
    bpy.ops.render.render(write_still=True)

def bake(objs,name,resolution,pack=True):
    select(objs)
    # Pack a shared UV1 atlas across multiple objects; UV0 is kept for the scans.
    for obj in objs:
        uv=obj.data.uv_layers.new(name='Irradiance')
        obj.data.uv_layers.active=uv
    if pack:
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=math.radians(72),island_margin=.00045,area_weight=.6,scale_to_bounds=True)
        bpy.ops.object.mode_set(mode='OBJECT')
    atlas=bpy.data.images.new('Diffuse irradiance',resolution,resolution,alpha=False,float_buffer=True)
    # Diffuse-only white surfaces avoid tinting the irradiance twice.
    bake_mat=bpy.data.materials.new('White receiver');bake_mat.use_nodes=True
    bs=bake_mat.node_tree.nodes['Principled BSDF']
    bs.inputs['Base Color'].default_value=(1,1,1,1)
    bs.inputs['Roughness'].default_value=1
    tex=bake_mat.node_tree.nodes.new('ShaderNodeTexImage');tex.image=atlas
    bake_mat.node_tree.nodes.active=tex
    slots=[(s,s.material) for o in objs for s in o.material_slots]
    for s,_ in slots:s.material=bake_mat
    scene.cycles.samples=64;scene.cycles.diffuse_bounces=1;scene.render.bake.margin=8
    scene.render.bake.margin_type='EXTEND'
    bpy.ops.object.bake(type='DIFFUSE',pass_filter={'DIRECT','INDIRECT'},uv_layer='Irradiance')
    scene.view_settings.view_transform='Standard'
    scene.render.image_settings.file_format='PNG'
    scene.render.image_settings.color_depth='16'
    scene.view_settings.exposure=-math.log2(lighting['atlasScale'])
    atlas.save_render(str(OUT/(name+'.png')),scene=scene)
    scene.view_settings.exposure=0
    scene.render.image_settings.color_depth='8'
    scene.view_settings.view_transform='AgX'
    for s,mat in slots:s.material=mat
    for o in objs:
        o.data.uv_layers.active_index=0
        o.data.uv_layers[0].active_render=True

def bake_stores(obj):
    # Sub-texel straps, splinters and stone chips need independent corner samples.
    # Cycles writes the same diffuse pass directly into their corners.
    select([obj])
    attributes=obj.data.color_attributes
    weather=attributes['Weather']
    original=np.empty(len(weather.data)*4,dtype='float32')
    weather.data.foreach_get('color',original)
    lighting=attributes.new(name='Corner irradiance',type='FLOAT_COLOR',domain='CORNER')
    attributes.active_color=lighting
    receiver=bpy.data.materials.new('Vertex receiver');receiver.use_nodes=True
    bs=receiver.node_tree.nodes['Principled BSDF']
    bs.inputs['Base Color'].default_value=(1,1,1,1);bs.inputs['Roughness'].default_value=1
    slots=[(slot,slot.material) for slot in obj.material_slots]
    for slot,_ in slots:slot.material=receiver
    bpy.ops.object.bake(type='DIFFUSE',target='VERTEX_COLORS',pass_filter={'DIRECT','INDIRECT'})
    values=np.empty_like(original)
    lighting.data.foreach_get('color',values)
    value=values.reshape(-1,4)[:,:3]
    print('Store corner irradiance percentiles',np.percentile(value,[10,50,90]),flush=True)
    original.reshape(-1,4)[:,:3]*=np.clip(value,[.095,.13,.18],4)/4
    attributes.remove(lighting)
    weather=attributes['Weather']
    weather.data.foreach_set('color',original)
    attributes.active_color=weather
    for slot,mat in slots:slot.material=mat

if task=='props':
    props=load_props(data,build_props(data,m),m['iron'])
    shared=Geometry('Shared prop materials')
    for mat in (m['trim'],m['clay']):
        shared.surface([(0,0,0),(1,0,0),(0,0,1)],[(0,1,2)],mat)
    export([*props.values(),shared.finish()],'props')
else:
    court,lights=build_court(data,m,trellis_decor=True)
    decor_materials={}
    decor=[obj for name in ('scaffold','stable') for obj in load_models('terrain',name,decor_materials)]
    for i,p in enumerate(lights):light('Brazier','POINT',p,(1,.253,.057),1600,.38)
    for x in [-3,1,4]:
        light('Burning gate','POINT',(x,-46.9,2.35),(1,.213,.04),7300,1.15)
    if task=='court':
        from sun_depth import render_depth
        bpy.context.view_layer.update()
        render_depth([court[0],court[3],court[4],*decor],lighting['direction'],OUT/'sun-depth.png')
        court[2].hide_render=True
        bake([court[0]],'irradiance',2048)
        bake([court[1]],'ground-light',1024,False)
        court[2].hide_render=False
    props=load_props(data,build_props(data,m),m['iron'])
    for obj in props.values():obj.hide_render=True
    for p in data['pillars']:
        obj=props['pillar'].copy();scene.collection.objects.link(obj);obj.hide_render=False
        obj.location=(p['x'],-p['z'],0)
        index=data['pillars'].index(p)
        crown='standard' if index in (1,7) else 'firecup' if index in (3,8) else None
        if crown:
            cap=props[crown].copy();scene.collection.objects.link(cap);cap.hide_render=False
            cap.location=obj.location
    for p in data['slots']:
        obj=props[p['skin']].copy();scene.collection.objects.link(obj);obj.hide_render=False
        obj.location=(p['x'],-p['z'],0)
    # Small sources of incandescence also appear in the reflected panorama.
    from fire import build_fire
    build_fire(lights)
    if task=='court':
        cam=camera('Courtyard probe',(0,0,1.7),(0,-1,1.7));cam.type='PANO';cam.panorama_type='EQUIRECTANGULAR'
        render(OUT/'courtyard-probe.hdr',768,384,'HDR')
        bake_stores(court[4])
        export([*court,*decor],'court')
    elif task=='preview':
        for name,pos,target,lens in [
            ('blender-high-courtyard',(36,42,32),(0,-10,3),24),
            ('blender-breached-gate',(-14,-10,5.7),(-1,-48,8.1),27),
            ('blender-game-height',(3,7,4.4),(-2,-15,.9),25),
        ]:
            camera(name,pos,target).lens=lens
            render(PRE/(name+'.png'),1440,810)
        for obj in list(scene.objects):
            if obj.type=='MESH' and obj not in props.values() and obj.name!='Flagstones':obj.hide_render=True
        for name,(x,y) in {'pillar':(-3,1.4),'cart':(-.5,1.1),'fence':(1.45,1.3),'fragment':(3.05,1),'crate':(-1.4,-.55),'barrel':(.05,-.59),'jar':(1.25,-.6),'rock':(2.6,-.64)}.items():
            props[name].hide_render=False;props[name].location=(x,y,0)
        camera('Intact props',(4.1,-13.0,4.5),(-.1,.35,2.26)).lens=40
        render(PRE/'blender-intact-props.png',1440,810)
