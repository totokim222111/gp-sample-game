"""Shared field-kit swatches. RGB is weathered scan colour, G/B pack roughness/metal.

Every swatch is a pure function of the tile UV, so the normal bake (161 samples per tile)
and the 512 px albedo agree. Relief stays below about 40 cycles per tile. Finer weave and
pores live only in albedo and roughness, where mipmaps can average them.
"""
import numpy as np
from math import tau

SWATCHES = [
    ('cloth',(104,99,88),.90,0), ('iron',(132,130,124),.52,.80),
    ('hide',(84,60,45),.68,0), ('band',(118,54,42),.86,0),
    ('bone',(180,166,132),.62,0), ('mail',(128,128,124),.50,.75),
    ('wood',(128,97,66),.76,0), ('edge',(168,170,164),.34,.90),
    ('skin',(130,98,80),.58,0), ('soot',(64,60,54),.92,0),
    ('rope',(138,123,95),.86,0), ('glaze',(134,82,52),.34,.04),
    ('paint',(112,56,44),.68,.05), ('vellum',(168,148,112),.70,0),
    ('fur',(90,75,62),.94,0), ('net',(128,108,80),.86,0),
]
TILE = {s[0]: i for i,s in enumerate(SWATCHES)}
SCAN = {'band':'cloth','fur':'cloth','soot':'cloth','paint':'wood','edge':'iron','mail':'iron'}

def _seed(kind,salt=0):
    return sum((i+1)*ord(c) for i,c in enumerate(kind))*31+salt

def vnoise(u,v,f,seed):
    g=np.random.default_rng(seed).random((f+2,f+2))
    x=np.clip(u,0,1)*f;y=np.clip(v,0,1)*f
    i=np.minimum(np.floor(x).astype(int),f);j=np.minimum(np.floor(y).astype(int),f)
    fx=x-i;fy=y-j;sx=fx*fx*(3-2*fx);sy=fy*fy*(3-2*fy)
    a=g[j,i];b=g[j,i+1];c=g[j+1,i];d=g[j+1,i+1]
    return a+(b-a)*sx+(c-a)*sy+(a-b-c+d)*sx*sy

def fbm(u,v,f,seed,octaves=4,gain=.5):
    total=0.;amp=1.;norm=0.
    for o in range(octaves):
        total=total+amp*vnoise(u,v,f*2**o,seed+o*977);norm+=amp;amp*=gain
    return total/norm

def ridge(u,v,f,seed):
    return 1-np.abs(2*vnoise(u,v,f,seed)-1)

def relief(kind,u,v):
    """Height in metres for the normal bake and a broad value multiplier."""
    s=_seed(kind)
    soft=fbm(u,v,3,s,3)-.5
    mid=fbm(u,v,9,s+1,3)-.5
    if kind in ('cloth','band','soot'):
        # Slack folds from low-frequency noise, never parallel stripes.
        drape=fbm(u*.7+.3*soft,v*1.6,3,s+2,3)-.5
        return .0026*drape+.0007*mid,.90+.42*drape+.16*mid
    if kind=='fur':
        strand=fbm(np.clip(u*3.,0,1),v*.6,6,s+3,3)-.5
        clump=ridge(u,v,9,s+4)
        return .0022*strand+.0012*clump,.82+.30*strand+.22*clump
    if kind=='mail':
        row=np.floor(v*18)
        ring=np.sqrt((((u*21+.5*row)%1-.5)*1.1)**2+(((v*18)%1-.5)*1.4)**2)
        raised=np.exp(-((ring-.44)/.11)**2)
        return .004*raised+.0006*mid,.58+.50*raised+.18*mid
    if kind=='rope':
        twist=np.cos(tau*(13*u-5*v))
        return .003*twist,.88+.13*twist+.16*mid
    if kind in ('wood','paint'):
        warp=.35*soft+.12*mid
        line=np.sin(tau*(19*v+2.2*warp))
        knot=np.maximum(0,ridge(u*.6,v,4,s+5)-.82)*4
        return .0014*line-.0012*knot,.94+.10*line+.20*mid-.25*knot
    if kind=='bone':
        crack=np.maximum(0,ridge(u,v,13,s+6)-.965)*28*(fbm(u,v,3,s+12,2)>.5)
        return .0008*mid-.0004*crack,.96+.14*mid-.10*crack
    if kind in ('edge','iron'):
        pitting=np.maximum(0,fbm(u,v,28,s+7,2)-.6)*2.5
        bevel=np.exp(-((np.minimum(v,1-v)-.052)/.023)**2)
        seam=np.minimum(v,1-v)-.12
        stud=np.sqrt((((u*6+.5)%1-.5)/6)**2+seam**2)
        rivet=np.exp(-(stud/.025)**2);socket=np.exp(-((stud-.031)/.009)**2)
        dent=fbm(u,v,5,s+8,2)-.5
        return (.004*rivet-.0015*socket+.0016*bevel-.0012*pitting+.0012*dent,
                .92+.24*rivet-.20*socket+.18*bevel-.22*pitting+.14*mid)
    if kind=='hide':
        seam=np.minimum(u,1-u)-.105
        slit=np.exp(-(seam/.02)**2)
        stitch=np.exp(-((seam-.019*np.sin(tau*15*v))/.014)**2)*np.maximum(0,np.cos(tau*15*v))
        grain=ridge(u,v,34,s+9)
        crease=np.maximum(0,ridge(np.clip(u+.3*soft,0,1),v,5,s+10)-.86)*6
        return (-.002*slit+.003*stitch+.0005*grain-.0010*crease,
                .90-.20*slit+.36*stitch+.10*grain-.20*crease+.22*mid)
    if kind=='net':
        twist=np.sin(tau*(47*u+17*v));return .001*twist,.97+.13*twist
    if kind=='skin':
        return .0004*mid,.97+.10*soft+.06*mid
    if kind=='glaze':
        drip=fbm(u,v*.5,4,s+11,3)-.5
        return .0006*drip,.92+.30*drip+.10*mid
    return .0008*mid+.001*soft,.96+.12*mid+.10*soft

def swatch(i,kind,rgb,rough,metal,u,v,scan=1.):
    """sRGB albedo (H,W,3) and ORM (H,W,3) for one tile."""
    s=_seed(kind,5)
    _,value=relief(kind,u,v)
    big=fbm(u,v,2,s,2)
    stain=np.clip((fbm(u,v,5,s+1,4)-.56)*4.,0,1)
    fine=fbm(u,v,48,s+2,2)-.5
    grit=np.random.default_rng(i+817).normal(0,.018,u.shape)
    value=value*(.90+.20*big)-.16*stain+.10*fine+grit
    tint=np.ones(u.shape+(3,))
    wear=np.zeros(u.shape)
    if kind in ('cloth','band','soot'):
        # Plain weave below the bake resolution, with crossed slubs.
        weave=np.sin(tau*96*u)*np.sin(tau*96*v)
        slub=np.maximum(0,vnoise(u,v,40,s+3)-.7)*2.4
        value=value+.07*weave-.10*slub
        tint=tint+stain[...,None]*np.array([.04,.0,-.05])
    if kind=='skin':
        flush=fbm(u,v,4,s+4,3)
        tint=tint+(flush[...,None]-.5)*np.array([.10,-.02,-.05])
        value=value+.05*fine
    if kind=='hide':
        scuff=np.clip((fbm(u,v,12,s+5,3)-.62)*5,0,1)
        value=value+.22*scuff;wear=scuff
        tint=tint+scuff[...,None]*np.array([.05,.03,.0])
    if kind in ('iron','edge','mail'):
        rust=np.clip((fbm(u,v,6,s+6,4)-.58)*3.5,0,1)*(.55 if kind=='edge' else 1.)
        # Dark, desaturated iron oxide rather than orange paint.
        tint=tint*(1-rust[...,None])+rust[...,None]*np.array([.86,.70,.58])
        value=value*(1-.30*rust)
        scratch=np.exp(-(np.sin(tau*(3*u-1.7*v+.05*np.sin(12*v)))/.05)**2)*np.maximum(0,np.cos(17*u+11*v))
        value=value+.18*scratch*(1-rust)
        wear=scratch-rust
    if kind in ('wood','paint'):
        tint=tint+(big[...,None]-.5)*np.array([.06,.03,0.])
    color=np.clip(value[...,None]*tint*np.array(rgb)/255*(.55+.45*scan),0,1)
    rough_map=np.clip(rough+.16*(big-.5)+.10*stain-.18*np.clip(wear,0,1)+.12*np.clip(-wear,0,1)+.05*fine,.05,1)
    metal_map=np.clip(metal*(1-.7*np.clip(-wear,0,1)),0,1)*np.ones(u.shape)
    occlusion=np.clip(.96-.25*stain,0,1)
    return color,np.stack([occlusion,rough_map,metal_map],axis=-1)

def build():
    import bpy
    from hero_atlas import image, sculpt_bake, OUT
    size=512
    v,u=(np.mgrid[:size,:size]+.5)/size
    color=np.ones((2048,2048,4),np.float32)
    orm=color.copy()
    scans={}
    for kind in ('cloth','wood','iron'):
        im=bpy.data.images.load(str(OUT.parent/'sources'/(kind+'-color.jpg')))
        im.scale(size,size)
        pixels=np.zeros(size*size*4,np.float32)
        im.pixels.foreach_get(pixels)
        scan=pixels.reshape(size,size,4)[:,:,:3]
        scans[kind]=np.clip(scan / np.maximum(.04,np.mean(scan,axis=(0,1))),.48,1.65)
        bpy.data.images.remove(im)
    for i,(kind,rgb,rough,metal) in enumerate(SWATCHES):
        y,x=divmod(i,4)
        sl=np.s_[y*size:(y+1)*size,x*size:(x+1)*size,:3]
        scan=scans.get(SCAN.get(kind,kind),1.)
        if kind in ('iron','edge','mail'):scan=scan.mean(axis=-1,keepdims=True)
        c,o=swatch(i,kind,rgb,rough,metal,u,v,scan)
        color[sl]=c;orm[sl]=o
        if kind=='net':
            # Eight crossed diamonds around one folded sheet. Gaps stay open in silhouette.
            dist=np.minimum(abs((u*14+v*5+.5)%1-.5),abs((u*14-v*5+.5)%1-.5))
            color[y*size:(y+1)*size,x*size:(x+1)*size,3]=np.clip((.082-dist)*80+.5,0,1)
    albedo=image('Army-color',color,True)
    pbr=image('Army-ORM',orm[::2,::2])
    normal=sculpt_bake(SWATCHES,relief,'Army-normal',2048)
    mat=bpy.data.materials.new('Ash levy');mat.use_nodes=True
    nodes=mat.node_tree.nodes;link=mat.node_tree.links.new
    bs=nodes['Principled BSDF']
    def texture(im):
        node=nodes.new('ShaderNodeTexImage');node.image=im
        return node.outputs[0]
    dye=nodes.new('ShaderNodeTexImage');dye.image=albedo
    link(dye.outputs['Color'],bs.inputs['Base Color'])
    clip=nodes.new('ShaderNodeMath');clip.operation='GREATER_THAN';clip.inputs[1].default_value=.47
    link(dye.outputs['Alpha'],clip.inputs[0]);link(clip.outputs[0],bs.inputs['Alpha'])
    bump=nodes.new('ShaderNodeNormalMap');link(texture(normal),bump.inputs['Color']);link(bump.outputs[0],bs.inputs['Normal'])
    split=nodes.new('ShaderNodeSeparateColor');link(texture(pbr),split.inputs[0])
    link(split.outputs[1],bs.inputs['Roughness']);link(split.outputs[2],bs.inputs['Metallic'])
    return mat
