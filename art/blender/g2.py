"""Export mesh-only G2 assets; apply the G1 scans when rendering review sheets."""
import bpy, json, os, sys
from math import pi
from pathlib import Path
from mathutils import Vector

ART = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ART/'blender'))
from fracture import build_fractures, pillars
from geometry import Geometry
from pickups import pickups
from props import build_props
from trellis_props import load_models, load_props

g6_preview = '--g6-pillar-preview' in sys.argv
preview = '--preview' in sys.argv or '--pillar-preview' in sys.argv or g6_preview
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def material(name, color, rough, metal=0, alpha=1, emission=0, scan=None, span=2, relief=.25):
    m = bpy.data.materials.new(name)
    m['span'] = span
    m.use_nodes = True
    bs = m.node_tree.nodes['Principled BSDF']
    bs.inputs['Base Color'].default_value = (*color, 1)
    bs.inputs['Roughness'].default_value = rough
    bs.inputs['Metallic'].default_value = metal
    bs.inputs['Alpha'].default_value = alpha
    bs.inputs['Emission Color'].default_value = (*color, 1)
    bs.inputs['Emission Strength'].default_value = emission
    if alpha < 1:
        m.surface_render_method = 'BLENDED'
    if preview and scan:
        nodes, links = m.node_tree.nodes, m.node_tree.links
        tex = nodes.new('ShaderNodeTexImage')
        tex.image = bpy.data.images.load(str(ART/'sources'/f'{scan}-color.jpg'), check_existing=True)
        tint = nodes.new('ShaderNodeVertexColor')
        tint.layer_name = 'Weather'
        mix = nodes.new('ShaderNodeMixRGB')
        mix.blend_type = 'MULTIPLY'
        mix.inputs[0].default_value = 1
        links.new(tex.outputs['Color'], mix.inputs[1])
        links.new(tint.outputs['Color'], mix.inputs[2])
        surface = nodes.new('ShaderNodeMixRGB')
        surface.blend_type = 'MULTIPLY'
        surface.inputs[0].default_value = 1
        surface.inputs[2].default_value = (*color, 1)
        links.new(mix.outputs[0], surface.inputs[1])
        links.new(surface.outputs[0], bs.inputs['Base Color'])
        normal = nodes.new('ShaderNodeTexImage')
        normal.image = bpy.data.images.load(str(ART/'sources'/f'{scan}-normal.jpg'), check_existing=True)
        normal.image.colorspace_settings.name = 'Non-Color'
        strength = nodes.new('ShaderNodeNormalMap')
        strength.inputs['Strength'].default_value = relief
        links.new(normal.outputs[0], strength.inputs['Color'])
        links.new(strength.outputs[0], bs.inputs['Normal'])
    return m


m = {
    'wood': material('wood',(1,1,1),.82,scan='wood',span=1.75),
    'trim': material('trim',(1,1,1),.83,scan='stone',span=1.8),
    'pillar-core': material('pillar-core',(.98,.93,.85),.92,scan='stone',span=1.8,relief=.41),
    'iron': material('iron',(1,1,1),.64,.58,scan='iron',span=1.2),
    'cloth': material('cloth',(1,1,1),.91,scan='cloth',span=1.4),
    'clay': material('clay',(.285,.112,.052),.76),
    'clay-cut': material('clay-cut',(.76,.41,.24),.91,scan='soil',span=.54,relief=.30),
}
data = json.loads((ART/'world.json').read_text())
collision = '--collision' in sys.argv
if collision or g6_preview:
    intact = build_props(data, m)
    pieces = build_fractures(intact, m)
    states, chunks, carry = pillars(intact, m)
else:
    if preview:
        intact = load_props(data, build_props(data, m), m['iron'])
    # The new cut faces carry their own maps.
    for name in ('clay-cut', 'pillar-core'):
        bpy.data.materials.remove(m.pop(name))
    imported = {'iron': m['iron']}
    pieces = {kind: load_models('props', f'{kind}-fracture', imported)
              for kind in ('crate', 'barrel', 'jar', 'fence', 'cart', 'rock')}
    pillar = {obj.name: obj for obj in load_models('props', 'pillar-stages', imported)}
    states = [pillar[f'pillar-{phase}'] for phase in ('cracked', 'damaged', 'stump')]
    chunks = [pillar[f'shard-pillar-{i}'] for i in range(4)]
    carry = [pillar[f'carry-pillar-{i}'] for i in range(2)]
    for obj in [o for group in pieces.values() for o in group] + states + chunks + carry:
        colors = obj.data.color_attributes
        if not colors.active_color:
            color = colors.new(name='Weather', type='BYTE_COLOR', domain='CORNER')
            color.data.foreach_set('color', [1.] * (4 * len(color.data)))
            colors.active_color = color
drops = pickups(m, material)
if not preview:
    bpy.ops.object.select_all(action='DESELECT')
    for obj in [o for group in pieces.values() for o in group]+states+chunks+carry+drops:
        obj.select_set(True)
    filename = 'destruction-collision.glb' if collision else 'destruction.glb'
    bpy.ops.export_scene.gltf(filepath=str(ART/'out'/filename),use_selection=True,
                             export_yup=True,export_vertex_color='ACTIVE')
    sys.exit()

dest = ART/'out'/'g6' if g6_preview else ART/'previews'/('g2b' if '--pillar-preview' in sys.argv else 'g2')
dest.mkdir(exist_ok=True)
scene.render.engine = 'CYCLES'
scene.cycles.samples = 20
scene.cycles.use_denoising = True
scene.cycles.transparent_max_bounces = 12
pref = bpy.context.preferences.addons['cycles'].preferences
for backend in (() if os.environ.get('G2_PREVIEW_CPU') else ('OPTIX','CUDA')):
    try:
        pref.compute_device_type = backend
        pref.get_devices()
        for device in pref.devices:
            device.use = device.type == backend
        if any(d.use for d in pref.devices):
            scene.cycles.device = 'GPU'
            break
    except TypeError:
        pass
scene.world = bpy.data.worlds.new('Studio')
scene.world.use_nodes = True
scene.world.node_tree.nodes['Background'].inputs[0].default_value = (.29,.38,.53,1)
scene.world.node_tree.nodes['Background'].inputs[1].default_value = .70
for loc, color, power in [((-5,-8,10),(1,.77,.52),2.6),((7,4,9),(.65,.80,1),1.7)]:
    lamp = bpy.data.lights.new('Soft studio light','SUN')
    lamp.color, lamp.energy, lamp.angle = color, power, .18
    obj = bpy.data.objects.new(lamp.name,lamp)
    scene.collection.objects.link(obj)
    obj.rotation_euler = (-Vector(loc)).to_track_quat('-Z','Y').to_euler()
camera = bpy.data.objects.new('Review camera', bpy.data.cameras.new('Review camera'))
scene.collection.objects.link(camera)
camera.data.type = 'ORTHO'
scene.camera = camera
floor = Geometry('Studio floor')
floor.box((0,0,-.085),(40,40,.16),material('slate',(.125,.15,.17),.94))
floor = floor.finish()
meshes = [obj for obj in scene.objects if obj.type=='MESH' and obj!=floor]


def clear():
    for obj in meshes:
        obj.hide_render = True


def show(obj, coords, turn=(0,0,0)):
    obj.hide_render = False
    obj.location, obj.rotation_euler = coords, turn


def shot(name, target, direction, span, w, h):
    look = Vector(direction).normalized()
    camera.location = Vector(target)+look*23
    camera.rotation_euler = (-look).to_track_quat('-Z','Y').to_euler()
    camera.data.ortho_scale = span
    scene.render.resolution_x,scene.render.resolution_y = w,h
    scene.render.filepath = str(dest/(name+'.png'))
    bpy.ops.render.render(write_still=True)


if '--pillar-preview' in sys.argv or g6_preview:
    clear()
    for obj,x in zip([intact['pillar']]+states,[-4.25,-1.42,1.42,4.25]):
        show(obj,(x,0,0))
    shot('pillar-after' if g6_preview else 'pillar-stages',(0,0,2.53),(-.21,-.97,.30),12.1,1680,970)
    if g6_preview:
        flat = material('Original pillar-core',(.53,.47,.37),.94)
        for obj in states:
            for slot in obj.material_slots:
                if slot.material == m['pillar-core']:
                    slot.material = flat
        shot('pillar-before',(0,0,2.53),(-.21,-.97,.30),12.1,1680,970)
    sys.exit()

clear()
for row, (kind, group) in enumerate(pieces.items()):
    x, y = (row%3-1)*4.38, (1-row//3)*3.33
    show(intact[kind], (x-1.32,y,.025), (0,0,-.31))
    for i,obj in enumerate(group):
        dx,dy = (i%4-1.5)*.57, (i//4-1)*.65
        rot = ((i%3-1)*.43,pi/2 if kind in ['crate','barrel','fence'] else (i%3-1)*.27,i*.83)
        show(obj, (x+.58+dx,y+dy,.17), rot)
        obj.location.z -= min((obj.rotation_euler.to_matrix()@v.co).z for v in obj.data.vertices)+.15
shot('blender-fragments',(0,1.61,.15),(.03,-.84,1.11),13.3,1680,730)

clear()
for obj,x in zip([intact['pillar']]+states, [-4.65,-1.55,1.55,4.65]):
    show(obj,(x,1.55 if obj==states[-1] else 0,0))
for i,obj in enumerate(chunks):
    show(obj,(3.62+(i%2)*1.88,-1.65-(i//2)*1.67,.72),(.85+i*.33,.15,i*.58))
    obj.location.z -= min((obj.rotation_euler.to_matrix()@v.co).z for v in obj.data.vertices)+.66
shot('blender-pillar-stages',(0,-.62,2.14),(-.055,-.97,.47),15.1,1600,880)

clear()
for i,obj in enumerate(drops):
    show(obj,((i-3)*.76,0,0),(0,0,-.22))
shot('blender-pickups',(0,0,.27),(.02,-1,.49),5.85,1600,480)
