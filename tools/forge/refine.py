"""Turns a raw generated mesh into a game surface: size, orientation, clean normals, and the concept sheet's own paint.

    blender -b --factory-startup -P refine.py -- --model raw.glb --asset asset.json --refs dir --out refined.glb [--tex 2048]

Image-to-3D services get the big forms right and the paint soft. Each sheet view is therefore registered to the model
(a smooth warp, found coarse to fine) and projected onto the surface it sees; whatever no view sees keeps the generated colour.
Ember glow, metal and fine relief are read from the finished paint. No geometry is invented here.
"""
import argparse
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, '..', 'character', 'blender')]
import attach  # noqa: E402
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from eclipse_paint import grow, raster  # noqa: E402

F, T0 = np.float32, time.time()
say = lambda *a: print(f'@@ {time.time() - T0:5.1f}s', *a, flush=True)
DEFAULT = {'paint': 1.0, 'brightness': 1.0, 'saturation': 1.0, 'contrast': 1.0, 'glow': 1.0, 'relief': 1.0, 'roughness': 0.72, 'width': 1.0, 'bend': 0.9, 'metal': []}


def pixels(im):
    x = np.empty(im.size[0] * im.size[1] * 4, F)
    im.pixels.foreach_get(x)
    return x.reshape(im.size[1], im.size[0], 4)


def soft(a, r):
    """Three box blurs: close to a Gaussian, and quick."""
    for _ in range(3):
        for ax in (0, 1):
            q = np.moveaxis(a, ax, 0)
            c = np.cumsum(np.concatenate([np.repeat(q[:1], r + 1, 0), q, np.repeat(q[-1:], r, 0)]), 0, dtype=np.float64)
            a = np.moveaxis(((c[2 * r + 1:] - c[:-2 * r - 1]) / (2 * r + 1)).astype(F), 0, ax)
    return a


def sample(im, x, y):
    h, w = im.shape[:2]
    x, y = np.clip(x, 0, w - 1.001), np.clip(y, 0, h - 1.001)
    i, j = x.astype(int), y.astype(int)
    a, b = (x - i)[..., None], (y - j)[..., None]
    return (im[j, i] * (1 - a) + im[j, i + 1] * a) * (1 - b) + (im[j + 1, i] * (1 - a) + im[j + 1, i + 1] * a) * b


def shrink(im, w, h):
    """Area average for shrinking, so thin horns survive."""
    H, W = im.shape[:2]
    k = max(1, int(min(H / h, W / w)))
    return sample(soft(im, max(1, k // 3)) if k > 1 else im, *np.meshgrid((np.arange(w) + .5) * W / w - .5, (np.arange(h) + .5) * H / h - .5))


def register(fixed, moving):
    """Where in `moving` each pixel of `fixed` belongs: symmetric demons on colour and outline, coarse to fine. Returns offsets in fractions of the picture."""
    H, W = fixed.shape[:2]
    fx = fy = None
    for k in (8, 4, 2, 1):
        w, h = max(W // k, 8), max(H // k, 8)
        a, b = shrink(fixed, w, h), shrink(moving, w, h)
        X, Y = np.meshgrid(np.arange(w, dtype=F), np.arange(h, dtype=F))
        if fx is None:
            fx, fy = np.zeros((h, w), F), np.zeros((h, w), F)
        else:
            up = lambda f, s: shrink(f[..., None], w, h)[..., 0] * s
            fx, fy = up(fx, w / fx.shape[1]), up(fy, h / fy.shape[0])
        for _ in range(70 if k > 1 else 35):
            m = sample(b, X + fx, Y + fy)
            d = a - m
            gy, gx = np.gradient((m + a) / 2, axis=(0, 1))
            n = gx ** 2 + gy ** 2 + 0.35 * d ** 2 + 1e-3
            dx, dy = (d * gx / n).sum(-1), (d * gy / n).sum(-1)
            fx, fy = fx + np.clip(dx, -1, 1), fy + np.clip(dy, -1, 1)
            fx, fy = (soft(f, max(2, w // 50)) for f in (fx, fy))
    return fx / W, fy / H


def main():
    ap = argparse.ArgumentParser()
    for k in ('model', 'asset', 'refs', 'out'):
        ap.add_argument('--' + k, required=True)
    ap.add_argument('--tex', type=int, default=2048)
    ap.add_argument('--marks', default='')
    a = ap.parse_args(sys.argv[sys.argv.index('--') + 1:])
    A = json.load(open(a.asset, encoding='utf-8'))
    K = {**DEFAULT, **A.get('refine', {})}
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    bpy.ops.import_scene.gltf(filepath=os.path.abspath(a.model))
    obs = [o for o in bpy.data.objects if o.type == 'MESH']
    if len(obs) > 1:
        bpy.context.view_layer.objects.active = obs[0]
        for o in obs:
            o.select_set(True)
        bpy.ops.object.join()
    ob = next(o for o in bpy.data.objects if o.type == 'MESH')
    me = ob.data
    me.calc_loop_triangles()
    nt, nv = len(me.loop_triangles), len(me.vertices)
    p, tri, li, uv = np.empty(nv * 3, F), np.empty(nt * 3, np.int32), np.empty(nt * 3, np.int32), np.empty(len(me.loops) * 2, F)
    me.vertices.foreach_get('co', p)
    me.loop_triangles.foreach_get('vertices', tri)
    me.loop_triangles.foreach_get('loops', li)
    me.uv_layers[0].data.foreach_get('uv', uv)
    m = np.array(ob.matrix_world)
    p = p.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3]
    tri, uv = tri.reshape(-1, 3), uv.reshape(-1, 2)[li].reshape(-1, 3, 2)
    own_, side_ = me.attributes.get('_part') or me.attributes.get('_PART'), os.path.splitext(a.model)[0] + '-parts.json'
    given = np.zeros(nv, F)                                      # a model made in code already knows its separate parts
    if own_ and os.path.exists(side_):
        own_.data.foreach_get('value', given)
    given = np.round(given).astype(np.int32)
    src = next((n.image for n in me.materials[0].node_tree.nodes if n.type == 'TEX_IMAGE'), None)
    base = pixels(src)[..., :3]
    p = p.astype(F)
    t = np.radians(A.get('turn', 0))
    p = p @ np.array([[np.cos(t), np.sin(t), 0], [-np.sin(t), np.cos(t), 0], [0, 0, 1]], F)
    lo, hi = p.min(0), p.max(0)
    s = A['height'] / (hi[2] - lo[2])
    p = (p - [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]]) * s * np.array([K['width'], 1, 1], F)
    marks = {}
    if a.marks and K['bend'] > 0:                                # bend the side view so its anatomy points land on the sheet's
        M = json.load(open(a.marks, encoding='utf-8'))
        im = pixels(bpy.data.images.load(os.path.abspath(os.path.join(a.refs, 'left.png'))))[::-1, :, 3] > 0.5
        r, c = np.nonzero(im.any(1))[0], np.nonzero(im.any(0))[0]
        S, h = im.shape[0], r[-1] + 1 - r[0]
        ks = [k for k in M['sheet'] if M['sheet'][k]['seen'] and M['model'][k]['seen'] and k not in A.get('skipMarks', [])]
        lo, hi = p.min(0), p.max(0)
        size, c0_ = (hi - lo).max() * 1.06, (lo + hi) / 2         # the framing of views.py
        src_ = np.array([[c0_[1] + (M['model'][k]['x'] / 1000 - .5) * size, c0_[2] - (M['model'][k]['y'] / 1000 - .5) * size] for k in ks])
        dst = np.array([[(M['sheet'][k]['x'] / 1000 * S - (c[0] + c[-1] + 1) / 2) / h, (r[-1] + 1 - M['sheet'][k]['y'] / 1000 * S) / h] for k in ks]) * A['height']
        for i, k in enumerate(ks):                               # paws stay on the ground
            if k in ('forepaw', 'foreheel', 'hindpaw', 'hindheel'):
                src_[i, 1] = dst[i, 1] = max(min(src_[i, 1], 0.03 * A['height']), 0)
        u = lambda q, w: (lambda d2: d2 * np.log(d2 + 1e-9))(((q[:, None] - w[None]) ** 2).sum(-1))
        n_ = len(ks)                                             # thin-plate spline with some slack, because marks are never exact
        L_ = np.zeros((n_ + 3, n_ + 3))
        L_[:n_, :n_] = u(src_, src_) + np.eye(n_) * 0.012 * A['height'] ** 2
        L_[:n_, n_:] = np.c_[np.ones(n_), src_]
        L_[n_:, :n_] = L_[:n_, n_:].T
        W_ = np.linalg.solve(L_, np.r_[dst, np.zeros((3, 2))])
        q = p[:, 1:].astype(np.float64)
        to = u(q, src_) @ W_[:n_] + np.c_[np.ones(len(q)), q] @ W_[n_:]
        d = (to - q) * K['bend']
        p[:, 1:] += d.astype(F)
        k_ = A['height'] / np.ptp(p[:, 2])
        p = ((p - [0, (p[:, 1].min() + p[:, 1].max()) / 2, p[:, 2].min()]) * k_).astype(F)
        say('bent by', len(ks), 'marks, mean', round(float(np.hypot(*(dst - src_ - (dst - src_).mean(0)).T).mean()) / A['height'], 3), 'of the height')
        marks = {k: [round(float(x), 4) for x in d_] for k, d_ in zip(ks, dst / A['height'])}
        json.dump(marks, open(os.path.join(a.refs, 'marks-on-sheet.json'), 'w'), indent=1)
    for q in A.get('tuck', []):                                  # parts to be replaced fold away inside the body: {"above": z, "y": [from, to], "into": [y, z]}
        h_ = p / A['height']
        g_ = np.clip((h_[:, 2] - q['above']) / .012, 0, 1) * (h_[:, 1] > q['y'][0]) * (h_[:, 1] < q['y'][1])
        p = (p + g_[:, None] * (np.array([0, *q['into']]) * A['height'] - p) * .97).astype(F)
    for q in A.get('sculpt', []):                                # local corrections: {"at": [y, z] or [x, y, z] as fractions, "r": [..], "scale": [..], "move": [..]}
        lo, hi = p.min(0), p.max(0)
        f = lambda v: lo + np.array(v) * (hi - lo)
        rr, both_ = np.array(q['r']) * A['height'], q.get('mirror', True)
        for sg in ((1, -1) if both_ else (1,)):
            c_ = f(q['at']) * [sg, 1, 1]
            g_ = np.clip(1.5 - 1.5 * np.sqrt((((p - c_) / rr) ** 2).sum(1)), 0, 1)       # full strength in the middle third, nothing outside r
            g_ = (g_ * g_ * (3 - 2 * g_))[:, None] * (((p[:, 0] * sg) > 0)[:, None] if both_ else 1)
            o_ = f(q.get('origin', q['at'])) * [sg, 1, 1]
            p = (p + g_ * ((p - o_) * (np.array(q.get('scale', [1, 1, 1])) - 1) + np.array(q.get('move', [0, 0, 0])) * [sg, 1, 1] * A['height'])).astype(F)
    for q in A.get('cut', []):                                   # part what the generator fused: faces inside {"y": [from, to], "z": [from, to]} go
        m_ = (p / A['height'])[tri].mean(1)
        gone = (m_[:, 1] > q['y'][0]) & (m_[:, 1] < q['y'][1]) & (m_[:, 2] > q['z'][0]) & (m_[:, 2] < q['z'][1])
        tri, uv = tri[~gone], (uv[~gone] if len(uv) == len(gone) else uv)
        nt = len(tri)
        say('cut', int(gone.sum()), 'faces')
    extra = attach.build(A.get('attach', []), p, A['height'], marks)
    part_of = np.zeros(len(p), np.int32)
    look = np.zeros((len(p), 6), F)
    if extra:                                                    # the generated paint moves into 7/8 of the sheet; the parts get the rest
        uv = uv * [0.875, 1]
        rows, cols = int(np.ceil(len(extra) / 4)), 4
        for i, x in enumerate(extra):
            cell = np.array([0.878 + (i % cols) * 0.0305, (i // cols) / rows])
            tri = np.concatenate([tri, x['t'] + len(p)])
            uv = np.concatenate([uv, (cell + x['uv'][:, ::-1] * [0.0285, 1 / rows - 0.004] + [0.0008, 0.002])[x['t']]]).astype(F)
            c_ = [int(x['color'][j:j + 2], 16) / 255 for j in (0, 2, 4)]
            look = np.concatenate([look, np.tile([*c_, x['metal'], x['rough'], 0 if not x['keep'] else 1], (len(x['p']), 1))]).astype(F)
            p, part_of = np.concatenate([p, x['p']]), np.concatenate([part_of, np.full(len(x['p']), i + 1, np.int32)])
        nt = len(tri)
    # seams split the vertices: weld by position for smooth normals, and drop floating crumbs
    _, weld = np.unique(np.c_[np.round(p / (A['height'] * 2e-5)).astype(np.int64), part_of, np.concatenate([given, np.zeros(len(p) - len(given), np.int32)])], axis=0, return_inverse=True)
    weld = weld.ravel()
    lab = np.arange(weld.max() + 1)
    e = weld[tri]
    for _ in range(200):
        low = lab[e].min(1)
        nxt = lab.copy()
        for i in range(3):
            np.minimum.at(nxt, e[:, i], low)
        nxt = nxt[nxt]
        if (nxt == lab).all():
            break
        lab = nxt
    part = lab[e[:, 0]]
    ids, cnt = np.unique(part, return_counts=True)
    keep = np.isin(part, ids[cnt >= max(24, nt * 0.002)]) | (part_of[tri[:, 0]] > 0) | (np.concatenate([given, np.zeros(len(p) - len(given), np.int32)])[tri[:, 0]] > 0)
    tri, uv, e = tri[keep], uv[keep], e[keep]
    fn = np.cross(p[tri[:, 1]] - p[tri[:, 0]], p[tri[:, 2]] - p[tri[:, 0]])
    N = np.zeros((weld.max() + 1, 3), np.float64)
    for i in range(3):
        np.add.at(N, e[:, i], fn)
    N = (N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-20))[weld].astype(F)
    say(f'{nt} triangles, {nt - len(tri)} floating ones removed')

    n = a.tex
    TX, TK, TB = raster(uv, n)
    at = lambda v: np.einsum('ij,ijk->ik', TB, v[tri[TK]])
    P, Q = at(p).astype(F), at(N)
    Q = (Q / np.maximum(np.linalg.norm(Q, axis=1, keepdims=True), 1e-9)).astype(F)
    bh, bw = base.shape[:2]
    c0 = sample(base, (TX % n + 0.5) / n * bw - 0.5, (TX // n + 0.5) / n * bh - 0.5).astype(F)
    LK = at(look).astype(F)
    own_part = part_of[tri[TK, 0]] > 0
    if extra:                                                    # parts start from their own colour, darker at the root and in the grooves
        x0 = (TX % n + 0.5) / n / 0.875
        c0 = sample(base, x0 * bw - 0.5, (TX // n + 0.5) / n * bh - 0.5).astype(F)
        wob = 0.5 + 0.5 * np.sin(P[:, 2] / A['height'] * 420 + 3 * np.sin(P[:, 0] / A['height'] * 190) + 2 * np.sin(P[:, 1] / A['height'] * 230))
        c0[own_part] = (LK[own_part, :3] * (1 + (wob[own_part, None] - 0.7) * np.where(LK[own_part, 3:4] > .5, 0.10, 0.26)))
    lo, hi = p[np.unique(tri)].min(0), p[np.unique(tri)].max(0)
    mid = (lo + hi) / 2
    say(len(TX), 'texels')

    acc, wt, fit = np.zeros_like(c0), np.zeros(len(P), F), {}
    VIEWS = {'front': ((0, -1, 0), 0, 1), 'back': ((0, 1, 0), 0, -1), 'left': ((1, 0, 0), 1, 1), 'right': ((-1, 0, 0), 1, 1)}
    for v, (d, ax, sg) in VIEWS.items():
        f = os.path.join(a.refs, ('left' if v == 'right' and not os.path.exists(os.path.join(a.refs, 'right.png')) else v) + '.png')
        if not os.path.exists(f):
            continue
        im = pixels(bpy.data.images.load(os.path.abspath(f)))
        r, c = np.nonzero((im[..., 3] > 0.5).any(1))[0], np.nonzero((im[..., 3] > 0.5).any(0))[0]
        im = im[r[0]:r[-1] + 1, c[0]:c[-1] + 1].copy()
        im[..., :3] = im[..., :3] * im[..., 3:]
        d = np.array(d, F)
        if v == 'right' and 'right.png' in f:
            sg = -1
        u = (P[:, ax] - lo[ax]) / (hi[ax] - lo[ax])
        u = u if sg > 0 else 1 - u
        w = (P[:, 2] - lo[2]) / (hi[2] - lo[2])
        gh = 320
        gw = int(np.clip(gh * (hi[ax] - lo[ax]) / (hi[2] - lo[2]), 90, 640))
        px = (w * (gh - 1) + 0.5).astype(int).clip(0, gh - 1) * gw + (u * (gw - 1) + 0.5).astype(int).clip(0, gw - 1)
        z = P @ d
        o = np.argsort(z, kind='stable')
        near = np.full(gh * gw, -9e9, F)
        near[px[o]] = z[o]
        see = np.zeros((gh * gw, 4), F)
        see[px[o], :3], see[px[o], 3] = c0[o], 1
        see = see.reshape(gh, gw, 4)
        ref = shrink(im, gw, gh)
        iou = lambda q: float(((q > .5) & (see[..., 3] > .5)).sum() / ((q > .5) | (see[..., 3] > .5)).sum())
        k = np.array([1, 1, 1, 1.6], F)                          # the outline counts most
        fx, fy = register(see * k, ref * k)
        X, Y = np.meshgrid(np.arange(gw), np.arange(gh))
        fit[v] = {'overlap_before': round(iou(ref[..., 3]), 3), 'overlap_after': round(iou(sample(ref, X + fx * gw, Y + fy * gh)[..., 3]), 3), 'mean_shift': round(float(np.hypot(fx, fy)[see[..., 3] > .5].mean()), 4)}
        off = sample(np.stack([fx, fy], -1), u * (gw - 1), w * (gh - 1))
        h, ww = im.shape[:2]
        col = sample(im, (u + off[:, 0]) * (ww - 1), (w + off[:, 1]) * (h - 1))
        face = np.clip((Q @ d - 0.25) / 0.6, 0, 1)
        own = (P - mid) @ d > -0.06 * (hi - lo) @ np.abs(d)       # the sheet greys out the far legs: only the near half is trusted
        g = face ** 2 * own * (z > near[px] - 0.012 * A['height']) * np.clip((col[:, 3] - 0.97) / 0.03, 0, 1)
        if given.any():                                          # slips of the sheet's grey background between the legs are not paint
            bare_ = col[:, :3] / np.maximum(col[:, 3:], 1e-3)
            g = g * np.clip((np.abs(bare_ - .735).max(-1) - .06) / .06, 0, 1)
        acc += col[:, :3] / np.maximum(col[:, 3:], 1e-3) * g[:, None]
        wt += g.astype(F)
        say(v, json.dumps(fit[v]))
    proj = acc / np.maximum(wt, 1e-6)[:, None]
    if given.any():                                              # a model painted in code has the sheet's colours already: keep its eyes, teeth and embers
        held = np.array([0] + [x.get('keep', 0) for x in json.load(open(side_))[1:]], F)[given[tri[TK, 0]]]
        fire = np.clip((c0[:, 0] - c0[:, 1] - .16) / .12, 0, 1) * np.clip((c0[:, 1] - c0[:, 2] - .08) / .1, 0, 1) * (c0[:, 0] > .8)
        cold = held * (1 - fire)                                  # what a shell paints itself does not take the glow of its surroundings
        brass_ = np.array([0] + [x.get('metal', 0) for x in json.load(open(side_))[1:]], F)[given[tri[TK, 0]]]
        held = np.maximum(held, .8 * fire * (given[tri[TK, 0]] > 0))      # torn rims of the wings; in the flesh the sheet's own embers are better
    cover = np.clip(wt * 2.2, 0, 1) * np.where(own_part, 0.55 * (1 - LK[:, 5]), 1)
    if given.any():
        cover = cover * (1 - held)
    both = (cover > 0.8) & ~own_part
    gain = (np.median(proj[both], 0) + 0.02) / (np.median(c0[both], 0) + 0.02) if both.sum() > 1000 and not given.any() else np.ones(3)
    alb = c0 * np.where(own_part[:, None], 1, np.clip(gain, 0.6, 1.8))
    have = np.zeros(n * n, bool)
    have[TX] = True

    def img(x, bg=0.0):
        out = np.full((n * n, x.shape[1]), bg, F)
        out[TX] = x
        return grow(out.reshape(n, n, -1), have.reshape(n, n))
    alb = alb + (proj - alb) * (cover * K['paint'])[:, None]
    g = alb.mean(-1, keepdims=True)
    alb = g + (alb - g) * K['saturation']
    alb = ((alb - 0.3) * K['contrast'] + 0.3) * K['brightness']
    alb = np.clip(alb, 0.025, 0.93)
    if A.get('bone'):                                            # pale paint takes the asset's bone colour, so nothing reaches pure white
        tint = np.array([int(A['bone'][i:i + 2], 16) / 255 for i in (0, 2, 4)], F)
        pale = np.clip((alb.min(-1) - 0.42) / 0.25, 0, 1)[:, None] * (P[:, 1] < A.get('ember_eyes', 9) * A['height'] + 0.12 * A['height'])[:, None]
        alb = alb * (1 - pale) + tint * (alb.mean(-1, keepdims=True) / 0.86) ** 1.35 * pale
        alb = np.clip(alb, 0.025, 0.90)
    def strokes(lines, wide):
        """Thin tapering lines on both flanks: points are [y, z] in body heights read off the side view. The jitter makes them crack like bark."""
        e = P / A['height'] + np.where(P[:, :1] > 0, 0, 7.3)       # each flank cracks in its own way
        jit = 0.0019 * np.stack([np.sin(e[:, 2] * 310 + 2 * np.sin(e[:, 1] * 170)) + .6 * np.sin(e[:, 2] * 730 + 1), np.sin(e[:, 1] * 290 + 2 * np.sin(e[:, 2] * 190)) + .6 * np.sin(e[:, 1] * 690)], 1)
        q, out = P[:, 1:] / A['height'] + jit, np.zeros(len(e), F)
        flank = np.clip((np.abs(Q[:, 0]) - 0.15) / 0.25, 0, 1) * ~own_part
        for L in lines:
            only = {'L': P[:, 0] > 0, 'R': P[:, 0] < 0}.get(L[0] if isinstance(L[0], str) else '', True)       # a line may name one side
            L = np.array(L[1:] if isinstance(L[0], str) else L, float)
            near_ = (q > L.min(0) - 3 * wide).all(1) & (q < L.max(0) + 3 * wide).all(1) & (flank > 0) & only
            c, run = q[near_], np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(L, axis=0), axis=1))])
            best = np.zeros(len(c))
            for i in range(len(L) - 1):
                d = L[i + 1] - L[i]
                t = np.clip((c - L[i]) @ d / (d @ d), 0, 1)
                w_ = wide * (0.25 + 0.75 * np.sin(np.pi * np.clip((run[i] + t * (run[i + 1] - run[i])) / run[-1], 0.03, 0.97)))
                best = np.maximum(best, 1 - np.linalg.norm(c - L[i] - t[:, None] * d, axis=1) / w_)
            out[near_] = np.maximum(out[near_], np.clip(best * 1.8, 0, 1))
        return out * flank
    if A.get('grooves'):                                         # rib gaps and the like: dark paint, which the relief below turns into furrows
        alb = alb * (1 - 0.62 * strokes(A['grooves'], 0.0085))[:, None]
    # embers: strongly orange paint. everything else is read by its colour, inside the zone the asset names
    ss = lambda lo_, hi_, x: np.clip((x - lo_) / (hi_ - lo_), 0, 1) ** 2 * (3 - 2 * np.clip((x - lo_) / (hi_ - lo_), 0, 1))
    R, G, B = alb.T
    hot = ss(0.12, 0.26, R - G) * ss(0.05, 0.14, G - B) * ss(0.36, 0.56, R)   # orange, not the pink of skin or the yellow of brass
    if A.get('cracks'):                                          # drawn cracks replace the detected blotches; the detector keeps the eyes
        hot = np.maximum(hot * (P[:, 1] < A.get('ember_eyes', -9) * A['height']), strokes(A['cracks'], 0.0019))
    ro, mt = np.full(len(P), K['roughness'], F), np.zeros(len(P), F)
    lum = alb.mean(-1)
    ro = np.clip(ro - 0.25 * (lum - np.median(lum)), 0.35, 0.95)
    for z in K['metal']:                                         # {"color": "8a6a2a", "tol": 0.12, "z": [0.5, 0.8], "metal": 0.9, "rough": 0.38}
        ref = np.array([int(z['color'][i:i + 2], 16) / 255 for i in (0, 2, 4)], F)
        hue = lambda c: c / np.maximum(c.sum(-1, keepdims=True), 1e-3)
        h = (P[:, 2] - lo[2]) / (hi[2] - lo[2])
        y = (P[:, 1] - lo[1]) / (hi[1] - lo[1])
        q = ss(z.get('tol', 0.06), z.get('tol', 0.06) * 0.5, np.abs(hue(alb) - hue(ref)).max(-1)) * (h > z['z'][0]) * (h < z['z'][1]) * (y > z.get('y', [0, 1])[0]) * (y < z.get('y', [0, 1])[1])
        mt, ro = np.maximum(mt, q * z.get('metal', 0.9)), ro + (z.get('rough', 0.4) - ro) * q
    mt, ro, hot = np.where(own_part, LK[:, 3], mt), np.where(own_part, LK[:, 4], ro), np.where(own_part, 0, hot)
    if given.any():
        mt = np.where(given[tri[TK, 0]] > 0, brass_, mt)
        ro = np.where(brass_ > 0, .44, ro)
    soot = np.sin(P[:, 0] * 61 + 3 * np.sin(P[:, 1] * 37)) * np.sin(P[:, 1] * 53 + 2 * np.sin(P[:, 2] * 41)) * np.sin(P[:, 2] * 47 + 2 * np.sin(P[:, 0] * 33))
    ro = np.clip(ro + 0.07 * soot, 0.25, 0.97)
    alb = alb * (1 - (own_part & (LK[:, 3] > .5)) * np.clip(0.25 * soot, 0, 0.14))[:, None]      # tarnish on brass
    halo = soft(img(hot[:, None]), 3)[..., 0].ravel()[TX]            # embers light the flesh around them
    hot = np.clip(np.maximum(hot, halo * (0.45 if A.get('cracks') else 1.6) * (K['glow'] > 0)), 0, 1) * ~own_part
    if given.any():
        hot = hot * (1 - cold)
    alb = alb + (np.array([1.0, 0.42, 0.13], F) - alb) * (hot * 0.55)[:, None]
    glow = np.clip(alb * np.array([1.25, 0.85, 0.5], F), 0, 1) * hot[:, None] * min(K['glow'], 1)
    # relief from the paint: broad light is not height, so only the fine band counts
    H = img(lum[:, None])
    H = (soft(H, 1) - soft(H, 9))[..., 0]
    gx, gy = (np.roll(H, -1, 1) - np.roll(H, 1, 1)), (np.roll(H, -1, 0) - np.roll(H, 1, 0))
    nm = np.stack([-gx, -gy, np.full_like(gx, 0.42 / max(K['relief'], 1e-3))], -1)
    nm /= np.linalg.norm(nm, axis=-1, keepdims=True)
    say('painted')

    def image(name, x, srgb):
        i = bpy.data.images.new(name, n, n, alpha=False)
        i.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'
        i.pixels.foreach_set(np.concatenate([np.clip(x, 0, 1), np.ones((n, n, 1), F)], -1).astype(F).ravel())
        i.update()
        i.pack()
        return i
    mat = bpy.data.materials.new(A['id'])
    nt_ = mat.node_tree
    b = next(q for q in nt_.nodes if q.type == 'BSDF_PRINCIPLED')

    def tex(name, x, srgb):
        q = nt_.nodes.new('ShaderNodeTexImage')
        q.image = image(name, x, srgb)
        return q.outputs[0]
    nt_.links.new(tex('color', img(alb), True), b.inputs['Base Color'])
    sp = nt_.nodes.new('ShaderNodeSeparateColor')
    nt_.links.new(tex('orm', img(np.stack([np.ones_like(ro), ro, mt], 1), 1.0), False), sp.inputs[0])
    nt_.links.new(sp.outputs[1], b.inputs['Roughness'])
    nt_.links.new(sp.outputs[2], b.inputs['Metallic'])
    q = nt_.nodes.new('ShaderNodeNormalMap')
    nt_.links.new(tex('normal', nm * 0.5 + 0.5, False), q.inputs['Color'])
    nt_.links.new(q.outputs[0], b.inputs['Normal'])
    nt_.links.new(tex('glow', img(glow), True), b.inputs['Emission Color'])
    b.inputs['Emission Strength'].default_value = 2.2 * max(K['glow'], 0.01)
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    used, inv = np.unique(tri, return_inverse=True)
    inv = inv.reshape(-1, 3)
    out = bpy.data.meshes.new(A['id'])
    out.from_pydata(p[used].tolist(), [], inv.tolist())
    out.uv_layers.new(name='UVMap').data.foreach_set('uv', uv.ravel())
    out.polygons.foreach_set('use_smooth', np.ones(len(tri), bool))
    out.normals_split_custom_set_from_vertices(N[used].tolist())
    if given.any():
        out.attributes.new('_part', 'FLOAT', 'POINT').data.foreach_set('value', given[used].astype(F))
        J_ = json.load(open(side_))[1:]
        for x in J_:
            x['foot'] = [float(v) for v in np.array(x['foot']) * A['height']]
        json.dump(J_, open(os.path.splitext(a.out)[0] + '-parts.json', 'w'))
    elif extra:
        out.attributes.new('_part', 'FLOAT', 'POINT').data.foreach_set('value', part_of[used].astype(F))
        json.dump([{'foot': [round(float(q), 4) for q in x['foot']], 'bone': x['bone']} for x in extra], open(os.path.splitext(a.out)[0] + '-parts.json', 'w'))
    out.materials.append(mat)
    o = bpy.data.objects.new(A['id'], out)
    bpy.context.scene.collection.objects.link(o)
    bpy.ops.export_scene.gltf(filepath=os.path.abspath(a.out), export_format='GLB', export_yup=True, export_attributes=True, export_image_format='JPEG', export_jpeg_quality=88)
    ember, brass = float((hot > .5).mean()), float((mt > .5).mean())
    json.dump({'triangles': len(tri), 'size': [round(float(k), 3) for k in hi - lo], 'fit': fit, 'painted_from_sheet': round(float(both.mean()), 3), 'glowing': round(ember, 4), 'metal': round(brass, 4), 'megabytes': round(os.path.getsize(a.out) / 1e6, 2)}, open(os.path.splitext(a.out)[0] + '.json', 'w'), indent=1)
    say('written', os.path.getsize(a.out) // 1000, 'kB', 'glow', round(ember, 4), 'metal', round(brass, 4), 'from the sheet', round(float(both.mean()), 2))


main()
