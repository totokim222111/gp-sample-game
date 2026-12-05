"""Survey-scale paving repairs and gate wear share one control map across renderers."""
from pathlib import Path
import numpy as np
from PIL import Image

base=Path(__file__).resolve().parents[1]
out=base/'out'
from paving import make_paving
make_paving(base)
size=2048
v,u=np.mgrid[:size,:size].astype('float32')+.5
x=(u/size-.5)*104
y=(.5-v/size)*104
def smooth(a,b,v):
    t=np.clip((v-a)/(b-a),0,1)
    return t*t*(3-2*t)
grain=np.sin(x*1.7+y*1.3)*.22+np.cos(y*2.41-x*1.17)*.13
drift=np.sin(x*.29+y*.14)+np.cos(y*.23-x*.19)*.61
lane=abs(x-1.65*np.sin(y*.068)-y*.035)
gate=(1-smooth(1.4,4.5,lane+drift*.86+grain))*smooth(9,-31,y)
r=np.hypot(x,y)
apron=smooth(39,46,r+drift*1.55+grain)
mud=np.maximum(gate*.83,apron*.95)
# Oblong repair fields cross the joint direction of the surrounding setts.
repair=smooth(-.16,.26,np.sin(x*.145+y*.066)+.72*np.cos(y*.157-x*.083)+.25*drift+grain)
wheel=abs(lane-1.09)
scorch=.15*np.exp(-((x-2.5)/2.5)**2-((y+44)/3.2)**2)
for k in (0,9,21,31,42,50,58,68):
    angle=k*np.pi/36
    scorch+=.085*np.exp(-((x-46.8*np.cos(angle))/1.13)**2-((y-46.8*np.sin(angle))/1.13)**2)
wear=np.clip(.94+.032*drift+.018*grain+.06*gate*(1-smooth(.12,.4,wheel))-scorch,.68,1.08)
Image.fromarray((np.stack([mud,repair,np.clip(wear/1.15,0,1)],2)*255).astype('uint8')).resize((1024,1024),Image.Resampling.LANCZOS).save(out/'ground-mask.png')
def sample(name,ch,u,v,span):
    directory=out if name in ('paving','flags') else base/'sources'
    tile=Image.open(directory/f'{name}-{ch}.jpg').convert('RGB')
    n=round(span*size/104)
    tile=np.asarray(tile.resize((n,n),Image.Resampling.LANCZOS))
    return tile[np.floor(-v*n/span).astype(int)%n,np.floor(u*n/span).astype(int)%n].astype('float32')
for ch in ('color','rough','normal'):
    a=sample('paving',ch,x,y,12)
    b=sample('flags',ch,.96*x+.28*y+2,-.28*x+.96*y,5.6)
    earth=sample('soil',ch,x+.16*y,y,3.6)
    if ch=='color':
        b=b*np.array([.94,.98,1.02])+3
        earth=earth*.60+np.array([89.,81.,70.])
    mix=a+(b-a)*repair[:,:,None]
    mix+= (earth-mix)*mud[:,:,None]
    if ch=='color':mix*=wear[:,:,None]
    Image.fromarray(mix.clip(0,255).astype('uint8')).save(out/f'ground-{ch}.jpg',quality=92)

cloth=np.asarray(Image.open(base/'sources'/'cloth-color.jpg').convert('L'),dtype='float32')
fiber=(cloth/np.maximum(1,np.mean(cloth)))[:,:,None]
Image.fromarray(np.clip(fiber*[173,154,117],0,255).astype('uint8')).save(out/'flax-color.jpg',quality=90)
