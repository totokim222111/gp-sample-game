"""Make two periodic scan-based paving sets. All arrays are in image (top-down) coordinates."""
from pathlib import Path
import numpy as np
from PIL import Image

def make_paving(base: Path):
    out=base/'out'
    n=1536
    y,x=(np.mgrid[:n,:n].astype('float32')+.5)/n
    rng=np.random.default_rng(2419)
    def load(name,channel):
        return np.asarray(Image.open(base/'sources'/f'{name}-{channel}.jpg').convert('RGB'))
    def sample(image,u,v):
        h,w=image.shape[:2]
        return image[(v*h).astype('int32')%h,(u*w).astype('int32')%w].astype('float32')
    def save(name,ch,image):
        Image.fromarray(np.uint8(np.clip(image,0,255))).save(out/f'{name}-{ch}.jpg',quality=91)
    # Periodic Voronoi patches use different quarters of the photographed pavement.
    first=np.full(x.shape,1e4,dtype='float32');second=first.copy()
    one=np.zeros(x.shape,dtype='int16');two=one.copy()
    charts=[]
    for j in range(4):
        for i in range(4):
            u=(i+rng.uniform(.22,.78))/4;v=(j+rng.uniform(.22,.78))/4
            dx=(x-u+.5)%1-.5;dy=(y-v+.5)%1-.5;dist=dx*dx+dy*dy
            swap=dist<first
            second=np.where(swap,first,np.minimum(second,dist))
            two=np.where(swap,one,np.where(dist<=second,len(charts),two))
            first=np.minimum(first,dist);one=np.where(swap,len(charts),one)
            charts.append((u,v,rng.uniform(3.28,3.93),rng.integers(0,4)*np.pi/2,rng.random(),rng.random()))
    def coords(index):
        cx,cy,scale,a,ou,ov=np.array(charts,dtype='float32')[index].transpose(2,0,1)
        dx=((x-cx+.5)%1-.5)*12/scale;dy=((y-cy+.5)%1-.5)*12/scale
        return (dx*np.cos(a)-dy*np.sin(a)+ou)%1,(dx*np.sin(a)+dy*np.cos(a)+ov)%1,a
    u1,v1,a1=coords(one);u2,v2,a2=coords(two)
    blend=np.clip(.5-(np.sqrt(second)-np.sqrt(first))*63,0,.5)[:,:,None]
    for ch in ('color','normal','rough'):
        image=load('floor',ch)
        l=sample(image,u1,v1);r=sample(image,u2,v2)
        if ch=='normal':
            for pixels,a in [(l,a1),(r,a2)]:
                nx=pixels[:,:,0]-128;ny=pixels[:,:,1]-128
                pixels[:,:,0]=128+nx*np.cos(a)-ny*np.sin(a)
                pixels[:,:,1]=128+nx*np.sin(a)+ny*np.cos(a)
        save('paving',ch,l+(r-l)*blend)
    # Reclaimed flagstones: irregular courses, worn edges and the exposed faces
    # of the Rock Surface scan. Mortar and height follow the very same joints.
    field=np.zeros_like(x,dtype='int16')
    edge=np.ones_like(x)
    localX=np.zeros_like(x);localY=np.zeros_like(x)
    phase=np.sin(39*2*np.pi*x+5*np.sin(9*2*np.pi*y))+.53*np.sin(87*2*np.pi*y+np.cos(57*2*np.pi*x))
    rows=np.r_[0,np.cumsum(rng.uniform(.76,1.2,10))];rows/=rows[-1]
    yf=(y+.0014*np.sin(8*np.pi*x)+.0008*phase)%1
    for j in range(10):
        bounds=np.r_[0,np.cumsum(rng.uniform(.68,1.46,rng.integers(6,10)))]
        bounds/=bounds[-1]
        xf=(x+.47*j+.0019*np.sin(12*np.pi*y)+.0011*phase)%1
        col=np.searchsorted(bounds,xf,side='right')-1
        row=(yf>=rows[j])&(yf<rows[j+1])
        field[row]=j*12+col[row]
        localX[row]=((xf-bounds[col])/(bounds[col+1]-bounds[col]))[row]
        localY[row]=((yf-rows[j])/(rows[j+1]-rows[j]))[row]
        edge[row]=np.minimum.reduce([xf-bounds[col],bounds[col+1]-xf,yf-rows[j],rows[j+1]-yf])[row]
    chips=rng.random(130).astype('float32')[field]
    corner=np.minimum(localX,1-localX)*.093+np.minimum(localY,1-localY)*.061
    edge=np.minimum(edge,corner-.012*np.maximum(0,chips-.38)-.0011*phase)
    gap=np.clip((edge-.0011)/.0038,0,1)
    bevel=np.clip(edge/.009,0,1)
    offsets=rng.random((130,3)).astype('float32')[field]
    u=(x*2.65+offsets[:,:,0])%1;v=(y*2.65+offsets[:,:,1])%1
    rock=sample(load('stone','color'),u,v)
    tone=(rock/(rock.reshape(-1,3).mean(axis=0)))*[151,145,134]
    tone*=((.90+.20*offsets[:,:,2])*(.82+.18*bevel))[:,:,None]
    fracture=np.abs(localY-(.48*localX+.22+.052*np.sin(19*localX+chips*15)+.011*phase))
    crack=(chips>.79)*np.clip(1-fracture/.011,0,1)*np.clip((.92-localX)*5,0,1)
    tone*=1-.28*crack[:,:,None]
    grit=sample(load('soil','color'),x*2.3,y*2.3)*.54+[42,39,32]
    save('flags','color',grit+(tone-grit)*gap[:,:,None])
    normal=sample(load('stone','normal'),u,v)*.56+np.array([128,128,255])*.44
    dy,dx=np.gradient(bevel)
    normal[:,:,0]-=dx*165;normal[:,:,1]+=dy*165
    save('flags','normal',normal)
    rough=sample(load('stone','rough'),u,v)*.67+53
    save('flags','rough',rough+(214-rough)*(1-gap[:,:,None]))
