"""Orthographic static shadow depth for dynamic receivers, in game world axes."""
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import struct, zlib

def render_depth(objects, sun, path):
    toward = Vector(sun).normalized()
    right = Vector((toward.z, 0, -toward.x)).normalized()
    up = right.cross(toward).normalized()
    def game_to_blender(v):
        return Vector((v.x, -v.z, v.y))
    direction, u, v = [game_to_blender(axis) for axis in (toward, right, up)]
    vertices, faces = [], []
    for obj in objects:
        offset=len(vertices)
        faces.extend([offset+i for i in p.vertices] for p in obj.data.polygons)
        vertices.extend(obj.matrix_world @ p.co for p in obj.data.vertices)
    bvh = BVHTree.FromPolygons(vertices,faces)
    width, height = 768, 384
    pixels = bytearray()
    for j in range(height):
        pixels.append(0)
        origin = direction * 160 + v * ((.5 - (j+.5)/height) * 72)
        for i in range(width):
            _, _, hit, distance = bvh.ray_cast(origin + u * (((i+.5)/width-.5)*144), -direction, 320)
            depth = round((1-distance/320)*65535) if hit is not None else 0
            pixels.extend((depth >> 8, depth & 255, 0))
    def chunk(tag, data):
        return struct.pack('>I',len(data))+tag+data+struct.pack('>I',zlib.crc32(tag+data))
    path.write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>2I5B',width,height,8,2,0,0,0))
                     +chunk(b'IDAT',zlib.compress(pixels,9))+chunk(b'IEND',b''))
