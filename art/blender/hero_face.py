"""Fitted face sculpt and spatial skin pigmentation on the native head UVs."""
import numpy as np
from hero_source import anatomy

def sculpt(vertices):
    x,y,z=vertices.T.copy()
    front=np.clip((-y-.07)/.05,0,1)
    def patch(cx,cz,rx,rz):
        return front*np.exp(-((abs(x)-cx)/rx)**2-((z-cz)/rz)**2)
    # Close the lip aperture continuously, keeping the Cupid's bow and corners.
    seam=1.526+.0018*(abs(x)/.026)**2
    # Clamp the corner offset outside the mouth so distant vertices stay fixed.
    mouth=front*np.exp(-(x/.030)**4-((z-1.527)/.027)**4)
    dz=-.0098*np.tanh((z-seam)/.0102)*mouth
    vertices[:,2]+=dz+.0018*patch(.024,1.528,.010,.011)
    vertices[:,1]+=.0038*patch(.01,1.534,.023,.014)
    vertices[:,1]-=.0050*patch(0,1.583,.008,.026)+.0042*patch(0,1.561,.009,.009)
    vertices[:,1]+=.0024*patch(.030,1.602,.022,.012)
    vertices[:,1]-=.0034*patch(.034,1.615,.025,.005)+.0033*patch(.047,1.575,.020,.011)
    lidpos=np.clip((abs(x)-.0165)/.0295,0,1)
    fold=1.6047+.0041*np.sin(np.pi*lidpos)+.001*lidpos
    vertices[:,1]+=.00115*front*np.exp(-((z-fold)/.0019)**2)*np.sin(np.pi*lidpos)
    vertices[:,0]*=1-.075*patch(.034,1.508,.044,.027)
    vertices[:,0]*=1+.036*patch(.048,1.575,.025,.018)

def face_space(size):
    """Rasterize the anatomical position per texel for local pigment and crease AO."""
    vertices,faces,_,uvs=anatomy()
    xyz=np.zeros((size,size,3))
    for ids,uv in zip(faces,uvs):
        uv=np.asarray(uv)
        if vertices[ids[0],2]<1.46 or np.any(uv.min(axis=0)<[.62,.22]) or np.any(uv.max(axis=0)>[1,.78]):continue
        uv=((uv-[.62,.22])/[.38,.56]*.976+.012)*size-.5
        for i in range(1,len(ids)-1):
            tri=[0,i,i+1];a,b,c=uv[tri]
            lo=np.maximum(0,np.floor(uv[tri].min(axis=0)).astype(int))
            hi=np.minimum(size-1,np.ceil(uv[tri].max(axis=0)).astype(int))
            xx,yy=np.meshgrid(np.arange(lo[0],hi[0]+1),np.arange(lo[1],hi[1]+1))
            u=b-a;v=c-a;det=u[0]*v[1]-u[1]*v[0]
            if abs(det)<1.e-9:continue
            k=((xx-a[0])*v[1]-(yy-a[1])*v[0])/det
            l=(u[0]*(yy-a[1])-u[1]*(xx-a[0]))/det
            mask=(k>=-.01)&(l>=-.01)&(k+l<=1.01)
            p,q,r=vertices[np.asarray(ids)[tri]]
            xyz[yy[mask],xx[mask]]=p+k[mask,None]*(q-p)+l[mask,None]*(r-p)
    return xyz.transpose(2,0,1)

def pigment(rgb,orm,noise):
    size=rgb.shape[0];x,y,z=face_space(size);ax=abs(x)
    def patch(cx,cz,rx,rz):
        return np.exp(-((ax-cx)/rx)**2-((z-cz)/rz)**2)
    cheek=patch(.045,1.570,.027,.017)
    nose=patch(0,1.559,.016,.011)
    ear=patch(.078,1.568,.012,.034)
    brow=patch(.032,1.608,.021,.005)
    lid=patch(.032,1.604,.019,.007)
    inner=patch(.014,1.595,.006,.009)
    nostril=patch(.009,1.553,.004,.0028)
    lip=patch(.006,1.529,.023,.010)
    blood=np.clip(.74*cheek+.70*nose+.92*ear+.37*inner,0,1)
    rgb*=1+blood[:,:,None]*np.array([.060,-.105,-.102])
    rgb*=1+lip[:,:,None]*np.array([.065,-.13,-.085])
    eyelid_t=np.clip((ax-.0165)/.0295,0,1)
    crease=1.6047+.0041*np.sin(np.pi*eyelid_t)+.001*eyelid_t
    crease_ao=np.exp(-((z-crease)/.00145)**2)*np.sin(np.pi*eyelid_t)
    shade=np.clip(.17*crease_ao+.24*lid+.13*brow+.16*inner+.29*nostril,0,.60)
    rgb*=1-shade[:,:,None]*np.array([.68,.86,.97])
    # A healed diagonal cut above her anatomical left brow has a pale raised edge.
    cut=np.exp(-((x-(.031+.43*(z-1.618)))/.00118)**2-((z-1.622)/.0068)**4)
    rgb+=cut[:,:,None]*np.array([.115,.080,.063])
    rng=np.random.default_rng(554)
    freckles=rng.random(x.shape)>.994
    rgb*=1-(freckles*(cheek+.40*nose)*.18)[:,:,None]
    orm[:,:,0]*=1-.44*shade
    orm[:,:,1]=np.clip(orm[:,:,1]+.12*cheek-.14*nose-.12*lip+.055*ear+noise*2,.28,.83)

