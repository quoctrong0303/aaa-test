"""Measures a concept sheet: cuts a part out, enlarges it and lays a ruler over it in body heights, the unit every modelling script uses.

    blender -b --factory-startup -P grid.py -- --src sheet.jpg --out part.png --mid 622 --ground 1152 --tall 836 --of 2576 --box y0,z0,y1,z1 [--step 0.05]

--mid, --ground and --tall say where the body middle and the ground are and how tall the figure is, in pixels of a sheet --of wide.
The ruler runs in the picture's own direction: to the right is + (towards the tail in a side view facing left, the creature's left from the front).
"""
import argparse
import os
import sys

import bpy
import numpy as np

ap = argparse.ArgumentParser()
for k in ('src', 'out', 'box'):
    ap.add_argument('--' + k, required=True)
for k in ('mid', 'ground', 'tall', 'of'):
    ap.add_argument('--' + k, type=float, required=True)
ap.add_argument('--step', type=float, default=0.05)
ap.add_argument('--px', type=int, default=1300)
a = ap.parse_args(sys.argv[sys.argv.index('--') + 1:])
im = bpy.data.images.load(os.path.abspath(a.src))
W, H = im.size
x = np.empty(W * H * 4, np.float32)
im.pixels.foreach_get(x)
x = x.reshape(H, W, 4)[::-1, :, :3]
k = W / a.of
y0, z0, y1, z1 = (float(v) for v in a.box.split(','))
s = a.px / max(y1 - y0, z1 - z0)                                  # output pixels per body height
w, h = int((y1 - y0) * s), int((z1 - z0) * s)
Y, Z = y0 + (np.arange(w) + .5) / s, z1 - (np.arange(h) + .5) / s
c, r = (a.mid + Y * a.tall) * k, (a.ground - Z * a.tall) * k
i, j = r.astype(int).clip(0, H - 1), c.astype(int).clip(0, W - 1)
o = x[i][:, j].copy()
D = {'0': '75557', '1': '26227', '2': '71747', '3': '71717', '4': '55711', '5': '74717', '6': '74757', '7': '71111', '8': '75757', '9': '75717', '-': '00700', '.': '00002'}


def text(t, px, py, q=3):
    for n, ch in enumerate(t):
        for u, d in enumerate(D[ch]):
            for v in range(3):
                if int(d) >> (2 - v) & 1:
                    o[py + u * q:py + u * q + q, px + n * 4 * q + v * q:px + n * 4 * q + v * q + q] = (1, 1, 0)


for ax, (lo, hi, L) in enumerate(((y0, y1, w), (z0, z1, h))):
    for n in range(int(np.ceil(lo / a.step)), int(hi / a.step) + 1):
        g = n * a.step
        p = int((g - lo) * s) if ax == 0 else int((hi - g) * s)
        if not 0 <= p < L:
            continue
        sl = (slice(None), slice(p, p + 1)) if ax == 0 else (slice(p, p + 1), slice(None))
        o[sl] = o[sl] * .45 + np.array((.1, .9, 1) if n % 2 else (1, .3, .8)) * .55
        t = f'{g:.2f}'
        if ax == 0 and p + 60 < w:
            text(t, p + 3, 4)
        if ax == 1 and p + 20 < h:
            text(t, 3, p + 3)
q = bpy.data.images.new('q', w, h)
q.pixels.foreach_set(np.concatenate([o, np.ones((h, w, 1), np.float32)], -1)[::-1].astype(np.float32).ravel())
q.filepath_raw, q.file_format = os.path.abspath(a.out), 'PNG'
q.save()
