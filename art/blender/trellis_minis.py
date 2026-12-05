"""Assemble T5-B field kits on the existing midboss and companion rigs."""

import importlib
import json
from pathlib import Path
import sys

import bpy
import numpy as np
from mathutils import Vector as V
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
from army_atlas import TILE as LEVY_TILES
from boss_mesh import attach
from hero_mesh import Surface
from mini_mesh import WIDTH, hound, mortar, soldier
from army_mesh import simplify
from mini_motion import animate
from trellis_breaker import atlas, tile_uv
from trellis_mini_bake import bake
from trellis_breaker_checks import inspect
from trellis_hero import bind, cross_center, place_box, place_limb, reflect

ART = Path(__file__).resolve().parents[1]
SWATCHES = {
    'hide': ((70, 59, 51), .84, .025),
    'rope': ((116, 87, 62), .88, 0),
    'iron': ((105, 104, 101), .66, .26),
    'band': ((112, 62, 48), .83, .04),
}
HOUNDMASTER_SWATCHES = dict(SWATCHES, iron=((143,136,121),.89,0))
DOG_SWATCHES = {
    'fur': ((109, 106, 104), .89, 0),
    'soot': ((61, 58, 56), .84, 0),
    'iron': ((109, 109, 106), .63, .20),
    'hide': ((64, 48, 38), .85, 0),
}
MORTAR_SWATCHES = {
    'wood': ((176, 131, 91), .85, 0),
    'soot': ((45, 44, 43), .91, 0),
    'iron': ((126, 124, 121), .60, .28),
    'hide': ((107, 87, 68), .83, 0),
}
def bind_surface(name, source, keep, replacements, rig, material, signal):
    """Copy selected classic surfaces, retaining their joint weights and UV detail."""
    faces, uv, weights, slots, points = [], [], [], [], []
    reindex = {}
    loop = 0
    atlas_tiles = {tile: replacements.get(kind, 'hide') for kind, tile in LEVY_TILES.items()}
    for face, slot in zip(source.f, source.slots):
        corner_uv = np.asarray(source.uv[loop:loop+len(face)])
        loop += len(face)
        names = set().union(*(source.weights[index] for index in face))
        if not keep(names):
            continue
        for index in face:
            if index not in reindex:
                reindex[index] = len(points)
                points.append(source.v[index])
                weights.append(source.weights[index])
        tile = np.floor(corner_uv[0]*4).astype(int)
        swatch = atlas_tiles[tile[0]+4*tile[1]]
        faces.append([reindex[index] for index in face])
        uv.extend(tile_uv(corner_uv*4-tile, replacements['slots'][swatch]))
        slots.append(slot)
    ob = bind(name, points, faces, uv, rig, material, weights)
    if any(slots):
        ob.data.materials.append(signal)
        ob.data.polygons.foreach_set('material_index', slots)
    joint = set().union(*weights)
    if len(joint) == 1:
        ob['joint'] = joint.pop()
    return ob


class Kit:
    def __init__(self, kind, rig, bones, sources):
        self.kind, self.rig, self.bones, self.sources = kind, rig, bones, sources
        swatches = {'hound': DOG_SWATCHES, 'houndmaster':HOUNDMASTER_SWATCHES,
                    'mortar': MORTAR_SWATCHES}.get(kind, SWATCHES)
        self.material, self.signal = atlas(sources, swatches, 'Trellis field kit', 'T5B-'+kind)
        self.signal.name = 'Field signal'
        self.tiles = {name: i for i, name in enumerate(sources)}
        self.slots = {name: i+12 for i, name in enumerate(swatches)}
        self.parts = {}

    def part(self, name, part, points, joint, mirror=False, glow=None):
        _, faces, uv, _, _ = self.sources[part]
        if mirror:
            points, faces, uv = reflect(points, faces, uv)
        ob = bind(name, points.tolist(), faces.tolist(), tile_uv(uv, self.tiles[part]),
                  self.rig, self.material, joint)
        if glow is not None:
            ob.data.materials.append(self.signal)
            ob.data.polygons.foreach_set('material_index', np.asarray(glow, np.int32))
        self.parts[name] = ob
        return ob

    def points(self, name):
        return self.sources[name][0]

    def box(self, name, center, size, joint, part=None):
        part = part or name
        return self.part(name, part, place_box(self.points(part), center, size), joint)

    def fitting(self, name, shell, joint, swatch, glow=False):
        uv = tile_uv(.018 + .964*np.asarray(shell.uv), self.slots[swatch])
        self.parts[name] = bind(name, shell.v, shell.f, uv, self.rig,
                                self.signal if glow else self.material, joint)

    def ball(self, joint, radius, swatch='hide', segments=(8,4)):
        shell = Surface()
        shell.oval(self.bones[joint][0], radius, joint, swatch, *segments)
        self.fitting('ball_'+joint, shell, joint, swatch)

    def classic(self, name, source, keep, **palette):
        palette['slots'] = self.slots
        obj = bind_surface(name, source, keep, palette, self.rig, self.material, self.signal)
        self.parts[name] = obj
        return obj


def human(kit, classic, extra, height):
    kind, bones = kit.kind, kit.bones
    scale = height/1.724
    breadth = WIDTH[kind]
    wide = kind in ('mace', 'tower')
    feather = kind == 'tower'
    head_height = .48 if feather else .263
    kit.box('head', (0, -.035*scale, (1.44+head_height*.5)*scale),
            (.245*breadth*scale, .265*scale, head_height*scale), 'head')
    hood = Surface()
    hood.oval((0,-.035*scale,1.567*scale),
              (.108*breadth*scale,.112*scale,.119*scale),'head','hide',8,3)
    kit.fitting('hood_lining',hood,'head','hide')
    kit.box('chest', (0, .007*scale, 1.224*scale),
            (.453*breadth*scale, (.367 if kind=='houndmaster' else .316)*scale, .506*scale), 'chest')
    for joint,radii,swatch in (
        ('neck',(.093,.099,.124),'band'), ('head',(.092,.096,.101),'band'),
        ('spine',(.169*breadth,.136,.116),'hide'),
    ):
        kit.ball(joint,tuple(scale*x for x in radii),swatch,(6,4))

    lining = Surface()
    body = ((.987,.164,.120),(1.115,.174,.135),(1.296,.200,.146),
            (1.406,.163,.119),(1.454,.076,.080))
    lining.loft([(0,.006*scale,z*scale,x*breadth*scale,y*scale) for z,x,y in body],
                'chest','hide',10)
    kit.fitting('chest_lining',lining,'chest','hide')

    shell = Surface()
    shell.loft([(0, .011*scale, z*scale, x*breadth*scale, y*scale) for z,x,y in
                ((.886,.170,.144),(.915,.195,.159),(.978,.196,.161),(1.016,.174,.143))],
               'pelvis', 'hide', 14)
    kit.fitting('waist', shell, 'pelvis', 'hide')
    for part, stem, dims in (
        ('upperarm','arm', (.212 if wide else .161, .195 if wide else .162, .82,.10)),
        ('forearm','fore', (.139,.145,.86,.13)),
        ('hand','hand', (.124,.118,.78,.25)),
        ('thigh','leg', (.178,.183,.88,.10)),
        ('shin','shin', (.144,.149,.87,.08)),
    ):
        w, d, top, bottom = dims
        start, end, _ = bones[stem+'r']
        points = place_limb(kit.points(part), start, end, w*scale, d*scale, top, bottom)
        for side in ('r', 'l'):
            joint = stem+side
            kit.part(part+'_'+side, part, points, joint, side=='l')
            a,b,_ = bones[joint]
            inner = Surface()
            radius = min(w,d)*scale*.40
            inner.tube([a.lerp(b,t) for t in (.02,.45,.98)],
                       [radius, radius*.98, radius*.81],joint,'hide',6)
            kit.fitting(part+'_lining_'+side,inner,joint,'hide')
    boot = place_box(kit.points('foot'), (0, 0, .093*scale), (.174*scale,.306*scale,.176*scale))
    boot[:, :2] += np.asarray(bones['footr'][0][:2])-cross_center(boot, .153*scale)
    for side in ('r', 'l'):
        foot = 'foot'+side
        kit.part('foot_'+side, 'foot', boot, foot, side=='l')
        inner = Surface()
        x,y,_ = bones[foot][0]
        rows = ((.016,.072,.142),(.043,.077,.145),(.100,.070,.115),(.155,.056,.070))
        inner.loft([(x,y-.062*scale,z*scale,w*scale,d*scale) for z,w,d in rows],foot,'hide',7)
        kit.fitting('boot_lining_'+side,inner,foot,'hide')
        for stem, radius in (('arm',.082),('fore',.069),('hand',.052),('leg',.102),('shin',.071),('foot',.063)):
            kit.ball(stem+side, tuple(scale*radius*x for x in (1.03,1.01,1.02)), segments=(6,4))

    length = .43 if kind in ('mace','gunner') else .276
    for i in range(2):
        joint = 'skirt'+str(i+1)
        x = (-1 if i==0 else 1)*.097*breadth*scale
        plate = place_box(kit.points('tasset'), (x,-.212*scale,(.942-length*.48)*scale),
                          (.219*breadth*scale,.043*scale,length*scale))
        plate[:,1] += .29*(plate[:,2]-.94*scale)
        kit.part('tasset_'+str(i), 'tasset', plate, joint)
    if kind == 'mace':
        kit.classic('chain', classic, lambda names: all(n.startswith('lash') or n=='toolr' for n in names),
                    edge='iron', iron='iron')
        ball = bones['ball'][0]
        # The socket overlaps the last chain link at the authored contact position.
        points = place_box(kit.points('ball'), ball, (.63,.65,.69))
        points = np.asarray(ball) + (points-np.asarray(ball))[:, [0,2,1]]*(1,1,-1)
        glow = np.linalg.norm(points[kit.sources['ball'][1]].mean(axis=1)-ball, axis=1)>.277
        kit.part('flail_head', 'ball', points, 'ball', glow=glow)
    elif kind == 'houndmaster':
        kit.classic('whip', classic, lambda names: all(n.startswith('lash') or n=='toolr' for n in names),
                    edge='iron', rope='rope')
        mantle = kit.classic('mantle',classic,lambda names: all(n.startswith('mantle') for n in names),
                            fur='iron',soot='hide')
        simplify(mantle,680)
        kit.box('pouch', (.21*scale,-.08*scale,.83*scale), (.19*scale,.16*scale,.25*scale), 'pelvis')
    elif kind == 'tower':
        kit.classic('spear', classic, lambda names: names=={'toolr'}, wood='rope', edge='iron', iron='iron')
        tower_shields(kit)
    else:
        kit.box('pack', (0,.202*scale,1.244*scale), (.318*scale,.234*scale,.510*scale), 'chest')
        goggles = Surface()
        for side in (-1,1):
            p = V((side*.043,-.146,1.601))*scale
            goggles.tube([p,p+V((0,-.025*scale,0))],[.044*scale,.037*scale],'head','iron',10)
        kit.fitting('goggle_rims',goggles,'head','iron')
        kit.classic('gunner-powder', extra['powder'], lambda _: True,
                    paint='band', iron='iron', wood='rope', rope='rope')

    checks = [
        ('neck','','chest','neck',('chest',),('ball_neck','head'),.22*scale),
        ('head','','neck','head',('ball_neck',),('ball_head','head'),.21*scale),
        ('waist','','pelvis','spine',('waist',),('chest','ball_spine'),.29*scale),
    ]
    for side in ('r','l'):
        arm, fore, hand, leg, shin, foot = (stem+side for stem in ('arm','fore','hand','leg','shin','foot'))
        upper, bracer, glove, thigh, greave, boot = (
            stem+'_'+side for stem in ('upperarm','forearm','hand','thigh','shin','foot'))
        for group, a,b, before, after, radius in (
            ('shoulder','chest',arm,('chest','ball_neck'),upper,.25),
            ('elbow',arm,fore,(upper,),bracer,.19), ('wrist',fore,hand,(bracer,),glove,.14),
            ('hip','pelvis',leg,('waist','ball_spine'),thigh,.22),
            ('knee',leg,shin,(thigh,),greave,.19), ('ankle',shin,foot,(greave,),boot,.15),
        ):
            checks.append((group,side,a,b,before,(after,'ball_'+b),radius*scale))
    return checks


def tower_shields(kit):
    p = kit.bones['shield'][0]
    stock = place_box(kit.points('shield'), p+V((0,-.232,.013)), (1.478,.214,2.04))
    faces = kit.sources['shield'][1]
    trails = [
        [(.60,.80),(.38,.58),(.45,.32),(.14,.20),(.22,-.10)],
        [(-.67,-.64),(-.42,-.39),(-.56,-.19),(-.25,-.13),(-.31,.16)],
        [(.64,-.42),(.44,-.46),(.28,-.33),(.11,-.42),(-.06,-.24)],
    ]
    for damage in range(3):
        name = 'tower-shield'+str(damage)
        points = stock.copy()
        x, _, z = (points-np.asarray(p)).T
        points[:,1] += damage*.102*np.exp(-11*((x/.74-.28)**2+(z-.23)**2))
        points[:,2] += damage*.025*x*np.clip(z+.3,0,1)
        shield = kit.part(name, 'shield', points, 'shield')
        if damage:
            front = BVHTree.FromPolygons(points.tolist(), faces.tolist(), all_triangles=True)
            cracks = Surface()
            for trail in trails[:1 if damage==1 else 3]:
                row = []
                for ax, az in trail:
                    q, *_ = front.ray_cast(p+V((ax,-1,az)), V((0,1,0)))
                    if q is not None:
                        row.append(q+V((0,-.009,0)))
                if len(row)>1:
                    cracks.tube(row, np.linspace(.017,.008,len(row)), 'shield', 'hide', 5, flat=.68)
            if cracks.f:
                key = name+'-cracks'
                kit.fitting(key, cracks, 'shield', 'hide')
                bpy.ops.object.select_all(action='DESELECT')
                shield.select_set(True)
                kit.parts.pop(key).select_set(True)
                bpy.context.view_layer.objects.active = shield
                bpy.ops.object.join()


def dog(kit, classic):
    bones = kit.bones
    kit.box('head', (0,-.751,.917), (.337,.546,.453), 'head')
    kit.box('chest', (0,.044,.674), (.429,1.52,.491), 'chest')
    kit.ball('neck', (.151,.214,.174), 'fur', (6,3))
    kit.ball('head', (.126,.136,.132), 'fur', (6,3))
    checks = [
        ('neck','','chest','neck',('chest',),('ball_neck',),.30),
        ('head','','neck','head',('ball_neck',),('head','ball_head'),.25),
    ]
    simplify(kit.classic('jaw',classic,lambda names: names=={'jaw'}, soot='soot',band='hide'),52)
    for stem, source, width, depth in (('front','upperarm',.182,.223),('rear','thigh',.198,.273)):
        points = place_limb(kit.points(source), *bones[stem+'10'][:2], width, depth, .83, .19)
        for side in range(2):
            bone = stem+str(side)
            kit.part(bone+'0', source, points, bone+'0', side==0)
            kit.ball(bone+'0', (.088,.092,.088), 'fur', (6,3))
            kit.ball(bone+'1', (.067,.069,.071), 'fur', (6,3))
            for i in (1,2):
                joint = bone+str(i)
                simplify(kit.classic(joint,classic,lambda names: names=={joint}, cloth='fur',soot='soot'),34)
            parent = 'chest' if stem=='front' else 'pelvis'
            checks.extend([
                ('hip',bone,parent,bone+'0',('chest',),(bone+'0','ball_'+bone+'0'),.27),
                ('knee',bone,bone+'0',bone+'1',(bone+'0',),(bone+'1','ball_'+bone+'1'),.16),
                ('ankle',bone,bone+'1',bone+'2',(bone+'1',),(bone+'2',),.14),
            ])
    for i in range(3):
        joint = 'tail'+str(i)
        kit.classic(joint,classic,lambda names: names=={joint}, cloth='fur')
    checks.append(('tail','','pelvis','tail0',('chest',),('tail0',),.28))
    return checks


def join(objects, name):
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    if len(objects)>1:
        bpy.ops.object.join()
    objects[0].name = name


def main():
    kind = sys.argv[-1]
    work = ART / 'out/t5b' / kind
    data = json.loads((work/'rig.json').read_text('utf8'))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = 60
    scene.frame_start = 0
    sources = bake(kind, work)
    height, clips = data['height'], data['clips']
    if kind == 'hound':
        bones, classic = hound()
    elif kind == 'mortar':
        bones, _ = mortar(False)
    else:
        bones, _, classic, extra = soldier(kind, {'height':height})
    rig, bones = attach(kind, bones, [], ())
    rig['miniTiming'] = json.dumps(clips)
    animate(rig, bones, kind, clips, height)
    kit = Kit(kind, rig, bones, sources)
    if kind == 'mortar':
        from trellis_mortar import assemble
        assemble(kit, join)
        checks = ()
    elif kind == 'hound':
        checks = dog(kit, classic)
    else:
        checks = human(kit, classic, extra, height)

    touch = getattr(importlib.import_module('trellis_'+kind+'_touch'), 'apply', None)
    if touch:
        touch(rig, kit.parts, kit.material, kit.signal)
    joints = inspect(rig, {name:ob for name,ob in kit.parts.items() if 'joint' in ob},
                     clips, checks=checks, tassets=False) if checks else None
    if joints:
        joints['maxGapMeters'] = max(row['gapMeters'] for clip in joints['byClip'].values() for row in clip.values())
    report = {'parts':{name: data[-1] for name,data in sources.items()}, 'joints':joints}
    (work/'measurements.json').write_text(json.dumps(report, indent=2), encoding='utf8')
    if joints and joints['maxGapMeters']>.005:
        raise ValueError(f"{kind} opened an equipment seam of {joints['maxGapMeters']:.5f} m")

    rig.animation_data.action = bpy.data.actions['idle']
    scene.frame_set(0)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(work/f'{kind}-assembly.blend'))
    runtime_parts = [ob for name,ob in kit.parts.items() if not name.startswith(kind+'-')]
    join(runtime_parts, kind+'-body')
    for ob in bpy.context.scene.objects:
        if ob.type=='MESH':
            ob.data.validate(clean_customdata=False)
            ob.data.update()
    bpy.ops.export_scene.gltf(filepath=str(work/f'{kind}.glb'), export_animation_mode='ACTIONS',
                             export_frame_range=False, export_anim_slide_to_zero=True, export_force_sampling=True,
                             export_extras=True, export_yup=True, export_cameras=False, export_lights=False)


if __name__ == '__main__':
    main()
