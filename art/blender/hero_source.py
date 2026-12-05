"""Read the two CC0 MPFB data files. Keep OBJ helper geometry out of the export."""
import gzip
from collections import defaultdict
from pathlib import Path
import numpy as np

SOURCE = Path(__file__).resolve().parents[1] / 'sources'


def anatomy(target='young.target.gz'):
    vertices, faces, texcoords, uvfaces = [], defaultdict(list), [], []
    group = ''
    for line in (SOURCE / 'hm08.obj').read_text().splitlines():
        fields = line.split()
        if not fields:
            continue
        if fields[0] == 'v':
            vertices.append(tuple(map(float, fields[1:4])))
        elif fields[0] == 'vt':
            texcoords.append(tuple(map(float, fields[1:3])))
        elif fields[0] == 'g':
            group = fields[1]
        elif fields[0] == 'f':
            if group == 'body':
                uvfaces.append([texcoords[int(v.split('/')[1])-1] for v in fields[1:]])
            faces[group].append(tuple(int(v.split('/')[0])-1 for v in fields[1:]))
    vertices = np.array(vertices)
    for line in gzip.open(SOURCE / target, 'rt'):
        if line.startswith('#') or not line.strip():
            continue
        index, *delta = line.split()
        vertices[int(index)] += np.array(delta, dtype=float)
    vertices = vertices[:, [0, 2, 1]]
    vertices[:, 1] *= -1
    surface = vertices[np.unique(faces['body'])]
    vertices[:, 2] -= surface[:, 2].min()
    vertices *= 1.713 / np.ptp(surface[:, 2])
    joints = {k[6:]: vertices[np.unique(v)].mean(axis=0) for k,v in faces.items() if k.startswith('joint-')}
    return vertices, faces['body'], joints, uvfaces
