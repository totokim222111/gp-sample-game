"""Reusable garment swatches, baked from sculpted relief patches onto the atlas."""
import math
from hero_face import pigment
import bpy
import numpy as np
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / 'out'
SWATCHES = [
    ('skin', (206,151,124), .60,.0), ('scale',(82,101,111),.37,.80),
    ('leather',(80,53,38),.60,.04), ('steel',(120,139,146),.32,.84),
    ('scarf',(118,33,47),.82,.0), ('linen',(51,56,58),.87,.0),
    ('silver',(115,118,117),.60,.06), ('bronze',(151,123,78),.43,.76),
    ('wood',(75,54,40),.55,.0), ('blade',(185,197,198),.22,.94),
    ('glove',(56,42,35),.62,.0), ('sole',(40,36,33),.82,.01),
    ('sclera',(171,161,149),.37,.0), ('iris',(59,69,60),.33,.0),
    ('lash',(71,62,57),.70,.0), ('face',(206,151,124),.64,.0)]
INDEX = {s[0]:i for i,s in enumerate(SWATCHES)}
TAU=math.tau


def relief(kind,u,v):
    grain = np.sin(TAU*(17*u+3*np.sin(TAU*v)))*np.sin(TAU*(13*v+np.sin(TAU*u)))
    if kind=='scale':
        row=np.floor(v*14)
        x=((u*24+row*.5)%1-.5)*2
        edge=(v*14-.29*x*x)%1
        seam=np.clip(edge/.12,0,1)*np.clip((1-edge)/.10,0,1)
        h=.010*seam*(.35+.65*edge)*(1-.25*x*x)
        return h, .69+.34*seam+.15*np.exp(-((edge-.84)/.11)**2)
    if kind in ('steel','blade','bronze'):
        edge=np.minimum(v,1-v)
        ridge=np.exp(-((edge-.065)/.022)**2)
        return .002*ridge+.0003*grain,.96+.15*ridge+.032*grain
    if kind in ('leather','glove','sole'):
        folds=np.abs(np.sin(TAU*(7*u+1.5*v+.4*np.sin(TAU*(5*v+u)))))
        pores=np.cos(2.1*grain+TAU*(13*u-11*v))
        return .0012*folds+.00065*pores,.90+.12*folds+.07*pores
    if kind in ('silver','wood'):
        lines=np.sin(TAU*(36*u+.7*np.sin(TAU*(v+u))))
        return (.00018 if kind=='silver' else .0008)*lines,.96+(.065 if kind=='silver' else .13)*lines+.019*grain
    if kind in ('scarf','linen'):
        weave=np.sin(TAU*64*u)*np.cos(TAU*62*v)
        if kind=='linen':
            diag=np.minimum(abs(np.sin(TAU*(3*u+2*v))),abs(np.sin(TAU*(3*u-2*v))))
            loft=1-np.exp(-(diag/.29)**2)
            return .0035*loft+.00035*weave,.74+.25*loft+.07*weave
        return .00045*weave,.96+.075*weave+.04*grain
    return .0002*grain,.99+.019*grain


def image(name,rgba,color=False):
    h,w=rgba.shape[:2]
    im=bpy.data.images.new(name,w,h,alpha=True)
    im.colorspace_settings.name='sRGB' if color else 'Non-Color'
    im.pixels.foreach_set(rgba.astype(np.float32).ravel())
    im.filepath_raw=str(OUT/(name+'.png')); im.file_format='PNG'; im.save()
    return im


def sculpt_bake(swatches=SWATCHES, height=relief, name='Lancer-normal', resolution=2048):
    # The receiver has one quad per UV island. Smooth normals on the dense source
    # are ray-projected by Cycles, including the overlapping rows of scale armour.
    lv,lf,hv,hf=[],[],[],[]
    n=160
    yy,xx=np.mgrid[0:n+1,0:n+1]/n
    grid=np.arange((n+1)**2).reshape(n+1,n+1)
    quads=np.stack([grid[:-1,:-1],grid[:-1,1:],grid[1:,1:],grid[1:,:-1]],axis=-1).reshape(-1,4)
    for i,(kind,*_) in enumerate(swatches):
        x,y=i%4,i//4
        z=height(kind,xx,yy)[0]
        hv.append(np.stack([x+xx,y+yy,.016+z],axis=-1).reshape(-1,3))
        hf.append(quads+i*(n+1)**2)
        lf.append(tuple(range(len(lv),len(lv)+4)))
        lv.extend([(x,y,0),(x+1,y,0),(x+1,y+1,0),(x,y+1,0)])
    def surface(name,vertices,faces):
        mesh=bpy.data.meshes.new(name);mesh.from_pydata(vertices,[],faces);mesh.update()
        ob=bpy.data.objects.new(name,mesh);bpy.context.collection.objects.link(ob)
        return ob
    high=surface('Sculpted swatches',np.concatenate(hv).tolist(),np.concatenate(hf).tolist())
    high.data.polygons.foreach_set('use_smooth',np.ones(len(high.data.polygons),dtype=bool))
    low=surface('Atlas receiver',lv,lf)
    uv=low.data.uv_layers.new()
    for loop in low.data.loops:
        x,y,_=lv[loop.vertex_index];uv.data[loop.index].uv=(x/4,y/4)
    mat=bpy.data.materials.new('Bake target');mat.use_nodes=True;low.data.materials.append(mat)
    normal=bpy.data.images.new(name,resolution,resolution,alpha=False)
    normal.colorspace_settings.name='Non-Color'
    node=mat.node_tree.nodes.new('ShaderNodeTexImage');node.image=normal;mat.node_tree.nodes.active=node
    bpy.ops.object.select_all(action='DESELECT')
    for ob in (low,high):ob.select_set(True)
    bpy.context.view_layer.objects.active=low
    sc=bpy.context.scene;sc.render.engine='CYCLES';sc.cycles.samples=1
    bpy.ops.object.bake(type='NORMAL',use_selected_to_active=True,cage_extrusion=.05,max_ray_distance=.07,margin=0)
    normal.filepath_raw=str(OUT/(name+'.png'));normal.file_format='PNG';normal.save()
    for ob in (low,high):bpy.data.objects.remove(ob,do_unlink=True)
    return normal


def build():
    size=512
    v,u=(np.mgrid[:size,:size]+.5)/size
    rgba=np.ones((2048,2048,4),np.float32);orm=rgba.copy()
    noise=np.random.default_rng(817).normal(0,.009,(size,size))
    for i,(kind,rgb,rough,metal) in enumerate(SWATCHES):
        h,b=relief(kind,u,v)
        y,x=divmod(i,4); region=np.s_[y*size:(y+1)*size,x*size:(x+1)*size,:3]
        rgba[region]=np.clip((b+noise)[:,:,None]*np.array(rgb)/255,0,1)
        if kind=='face':
            # Head islands occupy the right half of the native HM08 UV layout.
            # Copy the source masks at the same coordinates used on the fitted head.
            fu=.62+.38*(u-.012)/.976;fv=.22+.56*(v-.012)/.976
            albedo=bpy.data.images.load(str(OUT.parent/'sources'/'young_lightskinned_female_diffuse3.png'))
            albedo.colorspace_settings.name='Non-Color'
            pixels=np.empty(albedo.size[0]*albedo.size[1]*4,np.float32);albedo.pixels.foreach_get(pixels)
            ix=np.clip((fu*albedo.size[0]).astype(int),0,albedo.size[0]-1)
            iy=np.clip((fv*albedo.size[1]).astype(int),0,albedo.size[1]-1)
            source=pixels.reshape(albedo.size[1],albedo.size[0],4)[iy,ix,:3]
            rgba[region]=.84*source+.16*rgba[region]
            for mask,tint,amount in [('face',[1.025,.999,.983],.7),('eyelids',[.79,.66,.67],.60),('lips',[.95,.86,.88],.50)]:
                im=bpy.data.images.load(str(OUT.parent/'sources'/('mpfb_'+mask+'.jpg')))
                im.colorspace_settings.name='Non-Color'
                pixels=np.empty(im.size[0]*im.size[1]*4,np.float32);im.pixels.foreach_get(pixels)
                value=pixels.reshape(im.size[1],im.size[0],4)[(fv*im.size[1]).astype(int),np.clip((fu*im.size[0]).astype(int),0,im.size[0]-1),0]
                rgba[region]*=1+(np.array(tint)-1)*(amount*value[:,:,None])
        orm[region]=np.stack([np.clip(.93+.6*(b-1),.58,1),np.clip(rough+.16*(1-b)+noise,0,1),metal+u*0],axis=-1)
        if kind=='face':pigment(rgba[region],orm[region],noise)
    # Blender's byte-image pixel API writes encoded values directly.
    color=image('Lancer-color',rgba,True);data=image('Lancer-ORM',orm);normal=sculpt_bake()
    mat=bpy.data.materials.new('Field harness');mat.use_nodes=True
    nodes=mat.node_tree.nodes;link=mat.node_tree.links.new;bs=nodes['Principled BSDF']
    def tex(im):
        node=nodes.new('ShaderNodeTexImage');node.image=im;return node
    link(tex(color).outputs[0],bs.inputs['Base Color'])
    norm=nodes.new('ShaderNodeNormalMap');link(tex(normal).outputs[0],norm.inputs[1]);link(norm.outputs[0],bs.inputs['Normal'])
    channels=nodes.new('ShaderNodeSeparateColor');link(tex(data).outputs[0],channels.inputs[0])
    link(channels.outputs[1],bs.inputs['Roughness']);link(channels.outputs[2],bs.inputs['Metallic'])
    group=bpy.data.node_groups.new('glTF Material Output','ShaderNodeTree')
    group.interface.new_socket(name='Occlusion',in_out='INPUT',socket_type='NodeSocketFloat')
    oc=nodes.new('ShaderNodeGroup');oc.node_tree=group;link(channels.outputs[0],oc.inputs[0])
    # Strand cards narrow to individual tips. Gaps between small groups show the scalp cap.
    y,x=((np.arange(256)[:,None]+.5)/256,(np.arange(128)[None,:]+.5)/128)
    bend=x+.045*y*y+.012*np.sin(7*y+5*x)
    strand=(.5+.5*np.cos(TAU*(bend*27+.20*np.sin(bend*74)+.18*y)))**.62
    width=np.clip(.50*(1-y)**.52+.018,0,.5)
    wisps=np.sin(TAU*(bend*7+.27*y))*.044*y
    alpha=np.clip((width+wisps-np.abs(bend-.50))*85,0,1)*np.clip(strand*2.1-.17,0,1)
    lock=np.ones((256,128,4))
    lock[:,:,:3]=(.64+.20*y+.22*strand+.055*np.sin(TAU*(bend*6+.31*y)))[:,:,None]*np.array([.63,.65,.64])
    lock[:,:,3]=alpha
    # One alpha atlas for the locks, eyebrow hairs, and upper lashes.
    strands=np.zeros((256,256,4))
    strands[:,:192]=lock[:,np.minimum(127,np.arange(192)*128//192)]
    across=(np.arange(39)[None,:]+.5)/39
    rng=np.random.default_rng(359)
    hairs=np.zeros((256,39))
    for root in np.linspace(-.10,1.01,112)+rng.uniform(-.009,.009,112):
        length=rng.uniform(.032,.103)*(.72+.50*root)
        curve=root+length*(.38*across+.62*across**1.7)
        width=rng.uniform(.0018,.0052)*(1-.66*across)
        ink=np.exp(-((y-curve)/width)**2)
        hairs=np.maximum(hairs,ink*rng.uniform(.61,1))
    edge=np.clip(np.minimum(across,1-across)*7,0,1)**.65
    feather=np.clip(np.minimum(y,1-y)*16,0,1)**.6
    strands[:,194:233,:3]=np.array([.34,.29,.255])*(1-.32*hairs[:,:,None])
    strands[:,194:233,3]=edge*feather*(.57+.40*hairs)
    across=(np.arange(22)[None,:]+.5)/22
    lash=(.5+.5*np.cos(TAU*(y*29+across*(.20+.45*y)+.41*np.sin(y*38))))**2.5
    strands[:,234:,:3]=[.15,.11,.095]
    strands[:,234:,3]=feather*np.clip(1.5-1.3*across,0,1)*np.maximum(1-across*1.6,lash)
    hair=bpy.data.materials.new('Flyaway silver');hair.use_nodes=True;hair.use_backface_culling=False
    hb=hair.node_tree.nodes['Principled BSDF'];ht=hair.node_tree.nodes.new('ShaderNodeTexImage');ht.image=image('Lancer-strands',strands,True)
    hair.node_tree.links.new(ht.outputs['Color'],hb.inputs['Base Color']);hair.node_tree.links.new(ht.outputs['Alpha'],hb.inputs['Alpha'])
    hb.inputs['Roughness'].default_value=.49
    hb.inputs['Anisotropic'].default_value=.62
    hb.inputs['Anisotropic Rotation'].default_value=.25
    tangent=hair.node_tree.nodes.new('ShaderNodeTangent');tangent.direction_type='UV_MAP'
    hair.node_tree.links.new(tangent.outputs[0],hb.inputs['Tangent'])
    return mat,hair
