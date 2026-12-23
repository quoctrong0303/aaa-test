"""Cuts a figure out of a concept image with a plain background, so no third-party background remover is needed.

    blender -b --factory-startup -P cutout.py -- --src sheet.jpg --out front.png [--box x0,y0,x1,y1]   (fractions, from the top left)
"""
import argparse
import os
import sys

import bpy
import numpy as np

ap = argparse.ArgumentParser()
ap.add_argument('--src', required=True)
ap.add_argument('--out', required=True)
ap.add_argument('--box', default='0,0,1,1')
ap.add_argument('--floor', action='store_true', help='the sheet has a ground line: drop anything only a few pixels tall')
ap.add_argument('--size', type=int, default=1024)
a = ap.parse_args(sys.argv[sys.argv.index('--') + 1:])
im = bpy.data.images.load(os.path.abspath(a.src))
W, H = im.size
x = np.empty(W * H * 4, np.float32)
im.pixels.foreach_get(x)
x = x.reshape(H, W, 4)[::-1, :, :3]
b = [float(k) for k in a.box.split(',')]
x = x[int(b[1] * H):int(b[3] * H), int(b[0] * W):int(b[2] * W)]
h, w = x.shape[:2]


def blur(m, r):
    k = np.ones(2 * r + 1, np.float32) / (2 * r + 1)
    for ax in (0, 1):
        m = np.apply_along_axis(lambda v: np.convolve(np.pad(v, r, mode='edge'), k, 'valid'), ax, m)
    return m


# the background is what can be reached from the border through small colour steps: follow its slow gradient, stop at the outline
edge = np.concatenate([x[:4].reshape(-1, 3), x[-4:].reshape(-1, 3), x[:, :4].reshape(-1, 3), x[:, -4:].reshape(-1, 3)])
ref = np.median(edge, 0)
tone = x.mean(-1, keepdims=True)
chroma = np.abs((x - tone) - (ref - ref.mean())).max(-1)
step = np.zeros((h, w), np.float32)
for ax in (0, 1):
    d = np.abs(np.diff(x, axis=ax)).max(-1)
    step[tuple(slice(1, None) if i == ax else slice(None) for i in (0, 1))] = np.maximum(step[tuple(slice(1, None) if i == ax else slice(None) for i in (0, 1))], d)
free = (step < 0.055) & (chroma < 0.055) & (np.abs(tone[..., 0] - ref.mean()) < 0.22)
bg = np.zeros((h, w), bool)
bg[0], bg[-1], bg[:, 0], bg[:, -1] = free[0], free[-1], free[:, 0], free[:, -1]
for _ in range(400):                                             # sweeps in four directions reach every corner quickly
    n = bg.sum()
    for ax, o in ((0, 1), (0, -1), (1, 1), (1, -1)):
        f, g = (np.moveaxis(k, ax, 0)[::o] for k in (free, bg))
        run = np.zeros(g.shape[1], bool)
        for i in range(len(g)):
            run = (run | g[i]) & f[i]
            g[i] |= run
    if bg.sum() == n:
        break
# holes between arm and body: background-coloured islands that are not reachable from the border
flat = (np.abs(x - ref).max(-1) < 0.045) & (blur(step, 3) < 0.02)
fg = blur((~bg & ~flat).astype(np.float32), 1) > 0.5
if a.floor:
    k = max(3, h // 160)
    tall = np.lib.stride_tricks.sliding_window_view(np.pad(fg, ((k, k), (0, 0))), 2 * k + 1, 0).all(-1)
    tall = np.lib.stride_tricks.sliding_window_view(np.pad(tall, ((k, k), (0, 0))), 2 * k + 1, 0).any(-1)
    low = np.arange(h)[:, None] > np.nonzero(fg.any(1))[0][-1] - h // 25     # only down by the feet, so fingers and hair stay whole
    fg &= tall | ~low
lab, best, size = fg.copy(), None, 0                              # the figure is the largest connected shape; bits of the neighbouring view go
for _ in range(12):
    if lab.sum() <= size:
        break
    seed = np.zeros_like(lab)
    seed.flat[np.argmax(blur(lab.astype(np.float32), 6) * lab)] = True
    for _ in range(400):
        n = seed.sum()
        for ax, o in ((0, 1), (0, -1), (1, 1), (1, -1)):
            f, g = (np.moveaxis(k, ax, 0)[::o] for k in (lab, seed))
            run = np.zeros(g.shape[1], bool)
            for i in range(len(g)):
                run = (run | g[i]) & f[i]
                g[i] |= run
        if seed.sum() == n:
            break
    if seed.sum() > size:
        best, size = seed.copy(), seed.sum()
    lab &= ~seed
fg = best
rows, cols = np.nonzero(fg.any(1))[0], np.nonzero(fg.any(0))[0]
y0, y1, x0, x1 = rows[0], rows[-1] + 1, cols[0], cols[-1] + 1
alpha = np.clip((blur(fg.astype(np.float32), 1) - 0.35) / 0.5, 0, 1)
p = np.concatenate([x * (alpha[..., None] > 0), alpha[..., None]], -1)[y0:y1, x0:x1]
s = int(max(p.shape[:2]) * 1.06)
q = np.zeros((s, s, 4), np.float32)
oy, ox = (s - p.shape[0]) // 2, (s - p.shape[1]) // 2
q[oy:oy + p.shape[0], ox:ox + p.shape[1]] = p
o = bpy.data.images.new('o', s, s, alpha=True)
o.pixels.foreach_set(q[::-1].ravel())
o.scale(a.size, a.size)
o.filepath_raw, o.file_format = os.path.abspath(a.out), "PNG"
o.save()
print('@@{"cutout": [%d, %d], "filled": %.3f}' % (p.shape[1], p.shape[0], float(fg.mean())))
