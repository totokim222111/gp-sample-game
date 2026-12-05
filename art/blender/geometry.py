"""Metric mesh builder. Each group becomes one mesh, split only at material boundaries."""
from math import sin, cos, tau, pi
from mathutils import Vector, Matrix
import bpy

class Geometry:
    def __init__(self, name):
        self.name = name
        self.verts, self.faces, self.slots, self.colors, self.uv = [], [], [], [], []
        self.materials = []

    def surface(self, coords, faces, mat, tint=(1,1,1), uv=None):
        start = len(self.verts)
        self.verts.extend(coords)
        if mat not in self.materials:
            self.materials.append(mat)
        slot = self.materials.index(mat)
        scale = float(mat.get('span',2))
        for face in faces:
            self.faces.append([start+i for i in face])
            self.slots.append(slot)
            pts = [Vector(coords[i]) for i in face]
            n = (pts[1]-pts[0]).cross(pts[2]-pts[0])
            axis = max(range(3), key=lambda k: abs(n[k]))
            for i,p in zip(face,pts):
                self.colors.append((*tint,1))
                if uv: self.uv.append(uv[i])
                elif axis==2: self.uv.append((p.x/scale,p.y/scale))
                else: self.uv.append(((p.y if axis==0 else p.x)/scale,p.z/scale))

    def box(self, center, dims, mat, angle=0, tint=(1,1,1), lean=0):
        # A narrow chamfer on exposed corners catches the low sun.
        x,y,z=[v/2 for v in dims]
        b=min(.075,x*.16,y*.16,z*.18)
        ring=[(-x+b,-y),(x-b,-y),(x,-y+b),(x,y-b),(x-b,y),(-x+b,y),(-x,y-b),(-x,-y+b)]
        rot=Matrix.Rotation(angle,3,'Z') @ Matrix.Rotation(lean,3,'Y')
        vertices=[Vector(center)+rot@Vector((u*s,v*s,h)) for h,s in [(-z,.97),(-z+b,1),(z-b,1),(z,.97)] for u,v in ring]
        faces=[tuple(reversed(range(8))),tuple(range(24,32))]
        faces += [(r*8+i,r*8+(i+1)%8,(r+1)*8+(i+1)%8,(r+1)*8+i) for r in range(3) for i in range(8)]
        self.surface(vertices,faces,mat,tint)

    def lathe(self, center, profile, mat, sides=20, tint=(1,1,1), rot=None, phase=0, flutes=0):
        rot=rot or Matrix.Identity(3)
        verts=[Vector(center)+rot@Vector((cos(a)*(r-flutes*(i%2)),sin(a)*(r-flutes*(i%2)),h))
               for r,h in profile for i in range(sides) for a in [tau*i/sides+phase]]
        faces=[tuple(reversed(range(sides)))]
        for j in range(len(profile)-1):
            for i in range(sides):
                k=(i+1)%sides
                faces.append((j*sides+i,j*sides+k,(j+1)*sides+k,(j+1)*sides+i))
        faces.append(tuple(range(len(verts)-sides,len(verts))))
        self.surface(verts,faces,mat,tint)

    def beam(self, a,b,width,mat,tint=(1,1,1),sides=7):
        a,b=Vector(a),Vector(b)
        v=b-a
        self.lathe(a,[(width,0),(width*.94,v.length)],mat,sides,tint,v.to_track_quat('Z','Y').to_matrix())

    def finish(self):
        mesh=bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.verts,[],self.faces)
        for m in self.materials: mesh.materials.append(m)
        mesh.polygons.foreach_set('material_index',self.slots)
        uv=mesh.uv_layers.new(name='Surface')
        uv.data.foreach_set('uv',[v for pair in self.uv for v in pair])
        colors=mesh.color_attributes.new(name='Weather',type='BYTE_COLOR',domain='CORNER')
        colors.data.foreach_set('color',[v for c in self.colors for v in c])
        mesh.update()
        obj=bpy.data.objects.new(self.name,mesh)
        bpy.context.collection.objects.link(obj)
        return obj
