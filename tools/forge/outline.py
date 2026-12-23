"""Lays a render's outline over the concept's and prints where they differ.

blender -b --factory-startup -P tools/forge/outline.py -- concept.png render.png out.png
Both pictures are scaled so that crown and soles meet. Red: only the concept. Blue: only the model. Grey: both.
"""
import sys

import bpy
import numpy as np


def load(path):
    im = bpy.data.images.load(path)
    w, h = im.size
    a = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(a)
    return a.reshape(h, w, 4)[::-1]


def figure(a):
    if a[..., 3].min() < 0.5:
        m = a[..., 3] > 0.5
    else:
        m = np.abs(a[..., :3] - np.median(np.concatenate([a[:8].reshape(-1, 4), a[:, :8].reshape(-1, 4)])[:, :3], 0)).max(-1) > 0.07
    r, c = np.nonzero(m.sum(1) > 2)[0], np.nonzero(m.sum(0) > 2)[0]
    return m[r[0]:r[-1] + 1, c[0]:c[-1] + 1]


def fit(m, h=900):
    k = h / m.shape[0]
    w = int(m.shape[1] * k)
    m = m[(np.arange(h) / k).astype(int)][:, (np.arange(w) / k).astype(int)]
    out = np.zeros((h, 700), bool)
    low = m[int(h * 0.10):int(h * 0.30)]                             # centre on the head and neck
    c = int(np.median(np.nonzero(low)[1]))
    x0 = 350 - c
    a, b = max(0, x0), min(700, x0 + w)
    out[:, a:b] = m[:, a - x0:b - x0]
    return out


src, ren, dst = sys.argv[sys.argv.index('--') + 1:]
A, B = fit(figure(load(src))), fit(figure(load(ren)))
print('@@ overlap', round(float((A & B).sum() / (A | B).sum()), 3))
spans = lambda r: [(int(s), int(e)) for s, e in zip(*(np.nonzero(np.diff(np.pad(r, 1).astype(int)) == d)[0] - 350 for d in (1, -1))) if e - s > 5]
for y in range(20, 900, 40):
    print('@@', y, 'concept', spans(A[y]), 'model', spans(B[y]))
o = np.ones((900, 700, 4), np.float32)
o[A & B] = (.6, .6, .6, 1)
o[A & ~B] = (.9, .1, .1, 1)
o[B & ~A] = (.1, .2, .9, 1)
im = bpy.data.images.new('o', 700, 900)
im.pixels.foreach_set(o[::-1].ravel())
im.filepath_raw, im.file_format = dst, 'PNG'
im.save()
