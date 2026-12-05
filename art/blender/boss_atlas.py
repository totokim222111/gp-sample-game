"""One 2K PBR sheet per warlord, with material-specific tangent relief."""
import bpy
import numpy as np
from army_atlas import SWATCHES, relief
from hero_atlas import image, OUT


def field(rng,u,v,nx,ny):
    grid=rng.normal(0,1,(ny+1,nx+1))
    x=np.clip(u,0,.999999)*nx;y=np.clip(v,0,.999999)*ny
    i=x.astype(int);j=y.astype(int)
    x-=i;y-=j
    x=x*x*(3-2*x);y=y*y*(3-2*y)
    return (grid[j,i]*(1-x)+grid[j,i+1]*x)*(1-y)+(grid[j+1,i]*(1-x)+grid[j+1,i+1]*x)*y


def materials(kind):
    size = 512
    v, u = (np.mgrid[:size, :size]+.5)/size
    rng = np.random.default_rng({'breaker':422, 'stalker':801, 'behemoth':608}[kind])
    maps = [np.ones((2048,2048,4), np.float32) for _ in range(3)]
    scans = {}
    for source in ('iron','cloth','wood','stone'):
        im = bpy.data.images.load(str(OUT.parent/'sources'/(source+'-color.jpg')))
        im.scale(size,size)
        data = np.zeros(size*size*4, np.float32)
        im.pixels.foreach_get(data)
        a = data.reshape(size,size,4)[:,:,:3]
        scans[source] = np.clip(a/np.maximum(.025,a.mean(axis=(0,1))),.38,1.85)
        bpy.data.images.remove(im)
    for i,(name,color,rough,metal) in enumerate(SWATCHES):
        h,light = relief(name,u,v)
        broad=field(rng,u,v,8,7)
        mid=field(rng,u,v,29,24)
        fine=field(rng,u,v,168,183)
        if kind=='behemoth' and name in ('fur','rope','net','skin'):
            # Stochastic short fibres along the body, broken at several scales.
            hair=field(rng,u,v+.012*broad,62,206)
            pores=field(rng,u,v,211,202)
            dorsal=np.clip(v,0,1)**.8
            fold=np.zeros_like(u)
            if name=='fur':
                for center,width in [(.132,.003),(.158,.004),(.182,.006),(.207,.004)]:
                    line=center+.018*np.cos(v*3.7)+.006*mid
                    fold+=np.exp(-((u-line)/width)**2)*np.exp(-((v-.36)/.37)**2)
            elif name=='net':
                fold=np.maximum(0,mid-.32)**2*.21
            h=.00037*hair+.00020*pores+.00057*mid-.0026*fold
            light=(.62+.51*dorsal if name=='fur' else .96)+.085*broad+.037*hair-.11*fold
            color={'fur':(104,89,73),'rope':(66,53,43),'net':(85,72,63),'skin':(84,64,55)}[name]
            rough=.86 if name!='skin' else .73
        elif kind=='behemoth' and name in ('glaze','paint','vellum'):
            if name=='glaze':
                # Horn growth rings cross the shaft. Angular noise breaks their continuity.
                phase=v+.006*mid+.018*broad
                growth=np.maximum(0,field(rng,u,phase,8,71)-.40)**1.35
                cracks=np.exp(-((u-.31-.024*broad)/.006)**2)*np.maximum(0,.65-v)
                cracks+=np.exp(-((u-.71+.033*mid)/.007)**2)*np.maximum(0,.35-v)
                rgb=((1-v[:,:,None]**.68)*np.array([46,32,22])+v[:,:,None]**.68*np.array([190,166,124]))/255
                color=rgb*(1+.08*broad[:,:,None]-.14*growth[:,:,None]-.48*cracks[:,:,None])*255
                h=.0012*growth-.0021*cracks+.00022*fine
                light=np.ones_like(u);rough=.62-.25*v
            elif name=='paint':
                color=(60,50,47);rough=.29
                h=.00045*fine+.00082*mid;light=.89+.13*broad+.05*fine
            else:
                color=(108,64,54);rough=.73
                h=.00074*mid;light=.89+.15*broad
            metal=0
        elif name=='bone':
            h=h*.23+.0004*np.sin(17*u+9*v)
            light=.92+.19*(light-.9)+.07*u-.055*np.cos(11*v+6*u)
        if name=='soot' and kind=='stalker':color=(51,54,52)
        if name=='iron':color=(103,101,94)
        scan = scans.get({'mail':'iron','edge':'iron','hide':'cloth','band':'cloth','vellum':'stone'}.get(name,name),1.)
        phase = rng.uniform(-3,3)
        oxide = np.maximum(0,np.sin(11*u+3*v+phase)*np.cos(6*v+2*np.sin(8*u))-.17)
        if name in ('iron','edge'):
            rim=np.minimum.reduce([u,1-u,v,1-v])
            wear=np.exp(-rim/.025)*np.clip(.67+.25*mid+.21*fine,0,1)
            oxide=np.clip((broad+.28*mid-.43)*.47,0,.71)*(1-wear)
            pits=np.maximum(0,fine-1.04)
            h=.00034*mid+.00019*fine-.00061*pits
            light=.94+.095*broad+.038*mid+.44*wear-.10*pits
            scan=.78+.22*scan
        if kind=='behemoth' and name in ('fur','rope','net','skin','glaze','paint','vellum'):
            scan=1.;oxide=np.zeros_like(u)
        grit = rng.normal(0,.018,(size,size))
        rgb = np.array(color)/255*(light+grit)[:,:,None]*(.50+.50*scan)
        if name in ('iron','mail','edge'):
            rgb += oxide[:,:,None]*np.array([.18,.024,-.045])
        dy,dx = np.gradient(h,size**-1)
        normals = np.stack([-dx,-dy,np.ones_like(dx)],axis=2)
        normals /= np.linalg.norm(normals,axis=2)[:,:,None]
        row,col = divmod(i,4)
        sl = np.s_[row*size:(row+1)*size,col*size:(col+1)*size,:3]
        maps[0][sl] = np.clip(rgb,0,1)
        maps[1][sl] = normals*.5+.5
        maps[2][sl] = np.stack([.98-.2*oxide,np.clip(rough+.19*oxide-.17*(light-1)+grit,0,1),metal*(1-.72*oxide)],axis=2)
    albedo,normal,orm = [image(kind+'-'+n,p,n=='color') for n,p in zip(('color','normal','ORM'),maps)]
    mat = bpy.data.materials.new(kind+' harness')
    mat.use_nodes = True
    nodes=mat.node_tree.nodes
    link=mat.node_tree.links.new
    bs=nodes['Principled BSDF']
    def texture(im):
        tex=nodes.new('ShaderNodeTexImage')
        tex.image=im
        return tex.outputs[0]
    link(texture(albedo),bs.inputs['Base Color'])
    nm=nodes.new('ShaderNodeNormalMap')
    link(texture(normal),nm.inputs[1]);link(nm.outputs[0],bs.inputs['Normal'])
    split=nodes.new('ShaderNodeSeparateColor')
    link(texture(orm),split.inputs[0])
    link(split.outputs[1],bs.inputs['Roughness']);link(split.outputs[2],bs.inputs['Metallic'])
    signal=mat.copy();signal.name='Signal'
    return [mat,signal]
