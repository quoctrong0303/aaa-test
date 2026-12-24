"""Packs the head of the MakeHuman base mesh and the controls that shape it into human_head.npz.

    python3 human_head_pack.py <mpfb2 checkout>          (github.com/makehumancommunity/mpfb2)

Base mesh, targets and masks are released by the MakeHuman team under CC0 1.0 (LICENSE.ASSETS.md there). Only data is taken, none of the plugin's code.
"""
import glob
import gzip
import os
import sys
import numpy as np
from PIL import Image

WANT = ('head', 'eyes', 'nose', 'mouth', 'cheek', 'chin', 'forehead', 'eyebrows', 'neck', 'asym', 'expression/units/caucasian')
MACRO = [f'macrodetails/{r}-female-{a}' for r in ('caucasian', 'asian', 'african') for a in ('young', 'old')]
MACRO += [k.replace('female', 'male') for k in MACRO]


def main(root):
    data = os.path.join(root, 'src/mpfb/data')
    V, T, faces, g = [], [], {}, None
    for line in open(data + '/3dobjs/base.obj'):
        k = line.split()
        if not k:
            continue
        if k[0] == 'v':
            V.append([float(x) for x in k[1:4]])
        elif k[0] == 'vt':
            T.append([float(x) for x in k[1:3]])
        elif k[0] in 'go':
            g = k[1]
        elif k[0] == 'f':
            faces.setdefault(g, []).append([[int(y) - 1 for y in x.split('/')[:2]] for x in k[1:]])
    V, T = np.array(V), np.array(T)
    eye = V[sorted({i for f in faces['helper-l-eye'] for i, _ in f})].mean(0)
    skin = np.array([f for f in faces['body'] if len(f) == 4 and all(V[i][1] > eye[1] - 2.4 and abs(V[i][0]) < 1.4 for i, _ in f)])
    uv = np.zeros((len(V), 2))
    uv[skin[..., 0].ravel()] = T[skin[..., 1].ravel()]                                                # one value per vertex is enough to look a mask up

    def mask(name):
        a = np.asarray(Image.open(f'{data}/textures/mpfb_{name}.jpg').convert('L'), float) / 255
        n = len(a)
        return a[((1 - uv[:, 1]) * n).astype(int).clip(0, n - 1), (uv[:, 0] * n).astype(int).clip(0, n - 1)]
    inside = np.array([T[q[:, 1]][:, 1].max() < 0.16 for q in skin])                                  # the cavity of the mouth has an island of its own
    groups = {'skin': skin[~inside][..., 0], 'mouth': skin[inside][..., 0]}
    for name in ('l-eye', 'r-eye', 'l-eyelashes-1', 'l-eyelashes-2', 'r-eyelashes-1', 'r-eyelashes-2', 'upper-teeth', 'lower-teeth'):
        groups[name] = np.array([[i for i, _ in f] for f in faces['helper-' + name] if len(f) == 4])
    use = np.unique(np.concatenate([a.ravel() for a in groups.values()]))
    new = np.full(len(V), -1)
    new[use] = np.arange(len(use))
    out = {'V': V[use].astype(np.float32), 'lips': mask('lips')[use].astype(np.float16), 'ears': mask('ears')[use].astype(np.float16)}
    out.update({'f:' + k: new[a].astype(np.int32) for k, a in groups.items()})
    for k in ('l-eyelashes-1', 'l-eyelashes-2', 'r-eyelashes-1', 'r-eyelashes-2'):
        out['uv:' + k] = np.array([[T[j] for _, j in f] for f in faces['helper-' + k] if len(f) == 4], np.float32)
    names, I, D, at = [], [], [], [0]
    for path in [p for w in WANT for p in sorted(glob.glob(f'{data}/targets/{w}/*.target.gz'))] + [f'{data}/targets/{m}.target.gz' for m in MACRO]:
        i, d = [], []
        for line in gzip.open(path, 'rt'):
            k = line.split()
            if len(k) == 4 and k[0][0] != '#' and new[int(k[0])] >= 0:
                i.append(new[int(k[0])])
                d.append([float(x) for x in k[1:]])
        if i:
            names.append(os.path.relpath(path, data + '/targets').replace('.target.gz', '').replace('expression/units/caucasian', 'expression'))
            I += i
            D += d
            at.append(len(I))
    out.update(names=np.array(names), index=np.array(I, np.uint16), delta=np.array(D, np.float16), at=np.array(at, np.int32))
    here = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'human_head.npz')
    np.savez_compressed(here, **out)
    print(len(use), 'vertices', {k: len(a) for k, a in groups.items()}, len(names), 'controls', round(os.path.getsize(here) / 1e6, 2), 'MB')


main(sys.argv[1])
