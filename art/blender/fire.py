"""Procedural, softly edged cards for the point-in-time panorama and beauty renders."""
import bpy
from math import sin,cos
from random import Random
from geometry import Geometry

def cards(smoke,variant=0):
    rng=Random(62 if smoke else 194)
    size=128
    from mathutils import noise, Vector
    pixels=[]
    for j in range(size):
        v=j/(size-1)
        for i in range(size):
            u=2*i/(size-1)-1
            turbulent=.5*sin(13*u+9*v+sin(12*v))+.27*sin(21*u-17*v)+.15*cos(42*u+26*v)
            eddy=noise.noise(Vector((2.7*u,4.2*v,8.7+variant*1.77)))
            detail=noise.noise(Vector((6.3*u+eddy,9*v,variant*1.13)))
            turbulent=.76*eddy+.31*detail+.16*turbulent
            if smoke:
                radial=(u*u+((v-.5)*2)**2)**.5
                a=max(0,1-radial+.13*turbulent)**1.6*.52
                k=.085+.02*turbulent+.045*v
                pixels.extend((k*.91,k*.90,k,a))
            else:
                center=.23*sin(6*v+variant+1.3)+v*.26*eddy
                d=abs(u-center)/(1.02-.82*v)+abs(v-.32)**1.48*1.8+.51*turbulent
                a=max(0,min(1,(.92-d)*3.7))*min(1,v*10,7*(1-v),5*(1-abs(u)))
                hot=max(0,min(1,1.2-d*1.6))
                pixels.extend((1,.12+.60*hot,.016+.13*hot*hot,a))
    image=bpy.data.images.new('Ash haze' if smoke else 'Pitch flame',size,size,alpha=True)
    image.pixels.foreach_set(pixels)
    mat=bpy.data.materials.new(image.name);mat.use_nodes=True
    tree=mat.node_tree;nodes=tree.nodes;link=tree.links.new
    tex=nodes.new('ShaderNodeTexImage');tex.image=image
    trans=nodes.new('ShaderNodeBsdfTransparent')
    emission=nodes.new('ShaderNodeEmission')
    emission.inputs[1].default_value=.9 if smoke else 3
    link(tex.outputs[0],emission.inputs[0])
    mix=nodes.new('ShaderNodeMixShader');link(tex.outputs[1],mix.inputs[0]);link(trans.outputs[0],mix.inputs[1]);link(emission.outputs[0],mix.inputs[2])
    link(mix.outputs[0],nodes['Material Output'].inputs[0])
    return mat

def build_fire(lights):
    rng=Random(132)
    g=Geometry('Fire and rising ash')
    def sprite(x,y,z,w,h,mat,a):
        dx,dy=cos(a)*w/2,sin(a)*w/2
        g.surface([(x-dx,y-dy,z),(x+dx,y+dy,z),(x+dx,y+dy,z+h),(x-dx,y-dy,z+h)],[(0,1,2,3)],mat,uv=[(0,0),(1,0),(1,1),(0,1)])
    flames=[cards(False,i) for i in range(4)];smoke=cards(True)
    for x,y,z in lights:
        for a in [.2,1.7]:sprite(x,y,z-.1,.5,1.1,flames[1],a)
    for i in range(42):
        x=rng.uniform(-5,4);y=rng.uniform(-58,-50);h=rng.uniform(.85,2.9)
        sprite(x,y,.05,h*.67,h,flames[i%4],rng.uniform(-.9,.9))
    for x,y,z in [(-14,-63,9.7),(19,-70,11.7)]:
        for i in range(10):sprite(x+rng.uniform(-2.6,2.6),y+rng.uniform(-2.3,2.3),z,rng.uniform(.8,1.6),rng.uniform(1.45,2.8),flames[i%4],rng.uniform(-.75,.75))
    for x,y in [(-2,-58),(5,-56),(49,31),(-14,-63),(19,-70)]:
        for i in range(14):
            t=i/14;s=2+10*t
            sprite(x+4*t*t+rng.uniform(-.8,.8),y+rng.uniform(-2,2),2+15*t,s,s*1.13,smoke,rng.uniform(-.7,.7))
    return g.finish()
