"""Original, deterministic FX masks. Rows: smoke, fire, accents, ground."""
import sys
from pathlib import Path

import bpy
import numpy as np

n = 128
axis = np.linspace(-1, 1, n, dtype=np.float32)
x, y = np.meshgrid(axis, axis)
r = np.hypot(x, y)
angle = np.arctan2(y, x)
atlas = np.zeros((4*n, 8*n, 4), dtype=np.float32)
rng = np.random.default_rng(614)
lobes = rng.uniform(-1, 1, (23, 4))


def sat(v):
    return np.clip(v, 0, 1)


def cloud(u, v):
    total = np.zeros_like(u)
    for dx, dy, radius, power in lobes:
        total += (.30+.13*power)*np.exp(-(10+6*radius)*((u-dx*.59)**2+(v-dy*.55)**2))
    return total


def noise(u, v, t=0):
    return (.52+.21*np.sin(u*9.3+v*13.9+t)*np.cos(v*8.1-u*11.2)
            +.14*np.sin(u*21.1-v*18.9-t)*np.cos(v*27+u*11.7)+.08*np.sin(u*52.1+v*41))


def tile(i, alpha, shade=1):
    col, row = i % 8, i // 8
    a = atlas[row*n:(row+1)*n, col*n:(col+1)*n]
    a[:, :, :3] = np.asarray(sat(shade))[..., None]
    a[:, :, 3] = sat(alpha)*sat((.985-np.maximum(abs(x), abs(y)))*21)


for i in range(8):
    t = i/7
    ox = x+.09*np.sin(y*6+t*2)
    oy = y-.09*np.sin(x*5+t*3)
    billow = cloud(ox/(.73+.26*t), oy/(.73+.26*t))
    tile(i, (1-np.exp(-billow*1.45))*sat((1-r)*3.2)*(.43+.81*noise(ox,oy,t*5)), .48+.52*noise(ox,oy,t*3))
    phase = 2*np.pi*i/8
    h = (y+1)/2
    bend = h*(.31*np.sin(h*7-phase)+.13*np.sin(h*16+phase))
    width = (.60-.47*h)*sat(h*11)
    tongue = 1-abs(x-bend)/np.maximum(.03, width)
    fork = 1-abs(x-bend-.31*h*np.sin(h*5+phase))/(.05+.19*(1-h))
    tip = .83+.11*np.sin(phase+.7)
    rag = noise(x*1.6, y*1.08, phase)
    flame = sat((np.maximum(tongue, fork-.22)+(rag-.5)*.82)*3.2)
    flame *= sat(h*28)*sat((tip-h)*7)
    heat = sat((tongue*.81+.29-(h*.93)+(rag-.47)*.6)*1.38)
    tile(8+i, flame, heat)

spark = np.exp(-abs(y+.033*np.sin(x*8))*28) * sat((x+1)*.53)**2 * sat((1-x)*5)
tile(16, spark+np.exp(-((x-.58)**2*70+y*y*133))*.82, .65+.35*sat((x+1)/2))
burst = np.exp(-r*r*93)
for a, extent, width in [(0.06,.96,.042),(1.57,.77,.056),(.76,.56,.028),(2.38,.52,.022)]:
    lateral = abs(np.sin(angle-a))*r
    along = abs(np.cos(angle-a))*r
    blade = sat(1-lateral/(width*np.maximum(.10,1-along/extent)))
    burst = np.maximum(burst, blade*sat(1-along/extent)**.66)
tile(17, burst, .80+.20*np.exp(-r*4))
tile(18, np.exp(-((r-(.74+.065*np.sin(angle*7)+.036*np.cos(angle*13)))*9)**2)*noise(x,y)*1.65)
mesh = np.maximum.reduce([np.exp(-abs(np.sin((x+y)*26))*18), np.exp(-abs(np.sin((x-y)*26))*18),
                          np.exp(-abs(r-.91)*62)])
tile(19, mesh*sat((1-r)*22),.48+.52*noise(x*4,y*4))
tile(20, sat((.66-abs(x+.26*y))*19)*sat((.63-abs(y))*16)*sat((.83-abs(x+.57*y))*18), .39+.60*noise(x*2,y))
u = x + .13*np.sin(8*y+2*x) + .05*np.sin(18*y-6*x)
v = y + .12*np.sin(8*x-3*y) + .06*np.sin(15*x+9*y)
billow = cloud(u, v)
ball = sat((1-np.hypot(u,v))*4.5 + billow*.37 - 1.15)
tile(21, ball, sat(.22+billow*.61-r*.58+.16*np.sin(10*u-6*v)))
tile(22, np.exp(-y*y*29)*sat(1-abs(x))**.9*(.45+.55*noise(x*3,y)), .58+.42*noise(x,y))
tile(23, np.exp(-r*r*4.8)*sat((1-r)*6), .89+.11*noise(x,y))

scorch = sat((1-r)*2.45)*noise(x*1.5,y*1.5)**1.36
tile(24, scorch, .41+.59*noise(x,y))
tile(25, sat((1-r)*3.7)*sat((noise(x*.8,y*.8)-.12)*2.25), .33+.66*noise(x*1.7,y*1.7))
crack = np.zeros_like(x)
chalk = np.zeros_like(x)
for i, a in enumerate(np.linspace(0, np.pi*2, 9, endpoint=False)):
    bend = a+.105*np.sin(r*23+a)+.053*np.sin(r*52)
    d = abs(np.sin(angle-bend))*r
    end = .63+.33*np.sin(i*4.3)**2
    reach = sat((end-r)*18)*sat(np.cos(angle-a)*3)
    width = .003+.012*sat(1-r)**1.4
    crack = np.maximum(crack, np.exp(-(d/width)**2)*reach)
    chalk = np.maximum(chalk, np.exp(-(d/(width*2.8))**2)*reach)
    branch = bend + .82*np.maximum(0, r-.28)
    twig = np.exp(-(abs(np.sin(angle-branch))*r/.0045)**2)
    crack = np.maximum(crack, twig*reach*sat((r-.30)*15)*sat((end-.09-r)*17))
tile(26, crack*.98+chalk*.42+scorch*.06, sat((chalk-crack)*1.9))
tile(27, sat((1-r)*3.5)*noise(x*1.2,y*1.3)*1.6)
tile(28, np.exp(-x*x*3.6)*sat(1-abs(y))**1.65*(.35+.65*noise(x*2,y*4)))
tile(29, sat((1-r)*2.8)*noise(x*1.65,y*1.65)*1.45)
tile(30, np.exp(-((r-.83-.06*np.sin(angle*11))*12)**2)*noise(x*2,y*2)*1.48)
tile(31, np.exp(-r*r*4)*sat((1-r)*5))

image = bpy.data.images.new('G6 Effects', width=8*n, height=4*n, alpha=True)
image.colorspace_settings.name = 'Non-Color'
image.pixels.foreach_set(atlas.reshape(-1))
image.file_format = 'PNG'
image.filepath_raw = str(Path(sys.argv[-1]).resolve())
image.save()
