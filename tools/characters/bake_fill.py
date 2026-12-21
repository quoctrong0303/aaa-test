"""Bakes up to four orthographic concept views (front, back, left, right) onto an untextured mesh.

Each triangle takes its colour from the view that looks most squarely at it among the views that
can actually see it (a point-splat depth buffer per view rejects occluded faces), so the face is
painted only on the front and the cape only on the back. Triangles are unwelded and their UVs point
into a 2x2 atlas of the four images. Material maps (glTF metal/rough, emissive) come from colour
classes of the concept art: grey steel, bronze fittings, teal runes, everything else cloth/leather/skin.

python3 -I tools/characters/bake4.py <prefix(.pos/.idx)> <views.json> <outdir>
views.json: {"views":[{"img":..., "dir":[0,0,1], "right":[1,0,0], "mirror":false}, ...]}
"""
import sys, json, os
import numpy as np
from PIL import Image, ImageFilter

prefix, vjson, outdir = sys.argv[1:4]
P = np.fromfile(prefix + '.pos', dtype=np.float32).reshape(-1, 3).astype(np.float64)
I = np.fromfile(prefix + '.idx', dtype=np.uint32).reshape(-1, 3)
cfg = json.load(open(vjson)); base = os.path.dirname(vjson)
V = cfg['views']
T = P[I]                                   # (F,3,3)
N = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]); area = np.linalg.norm(N, axis=1)
N = N / np.maximum(area[:, None], 1e-12)
C = T.mean(axis=1)
up = np.array([0, 1.0, 0])
H0 = P[:, 1].min(); H1 = P[:, 1].max()

def silhouette_box(a):
    f = a.astype(np.float32); mx = f.max(2); mn = f.min(2)
    # character = anything not near-white; the soft grey floor shadow (light, unsaturated) is background
    m = (mn < 196) | ((mx - mn) / np.maximum(mx, 1) > 0.16)
    m = np.asarray(Image.fromarray(m.astype(np.uint8) * 255).filter(ImageFilter.MedianFilter(5))) > 0
    # background = only the light region connected to the image border; light pixels enclosed by the
    # character (eye whites, metal glints) stay foreground
    from PIL import ImageDraw
    bgimg = Image.fromarray((~m).astype(np.uint8) * 255).convert('L')
    for seed in ((0, 0), (bgimg.width - 1, 0), (0, bgimg.height - 1), (bgimg.width - 1, bgimg.height - 1)):
        if bgimg.getpixel(seed) == 255: ImageDraw.floodfill(bgimg, seed, 128)
    m = np.asarray(bgimg) != 128
    ys, xs = np.where(m)
    return m, xs.min(), xs.max(), ys.min(), ys.max()

views = []
for v in V:
    im = Image.open(os.path.join(base, v['img'])).convert('RGB')
    if v.get('mirror'): im = im.transpose(Image.FLIP_LEFT_RIGHT)
    a = np.asarray(im)
    m, x0, x1, y0, y1 = silhouette_box(a)
    d = np.array(v['dir'], float); r = np.array(v['right'], float)
    # mesh coordinates in this view: u along right, height along up
    u = P @ r
    s = (y1 - y0) / (H1 - H0)              # pixels per unit, from height
    uc = (u.max() + u.min()) / 2; xc = (x0 + x1) / 2
    def proj(Q, s=s, uc=uc, xc=xc, r=r, y1=y1):
        return xc + (Q @ r - uc) * s, y1 - (Q[..., 1] - H0) * s
    # depth buffer from dense splats (verts + centroids + edge midpoints), toward camera = +d
    pts = np.concatenate([P, C, (T[:, 0] + T[:, 1]) / 2, (T[:, 1] + T[:, 2]) / 2, (T[:, 0] + T[:, 2]) / 2])
    px, py = proj(pts); dep = pts @ d
    Hh, Ww = a.shape[:2]; sc = 0.5                        # half-res buffer
    zi = np.clip((px * sc).astype(int), 0, int(Ww * sc) - 1); zj = np.clip((py * sc).astype(int), 0, int(Hh * sc) - 1)
    zb = np.full((int(Hh * sc), int(Ww * sc)), -1e9); np.maximum.at(zb, (zj, zi), dep)
    # close pinholes: max over 3x3
    zp = np.pad(zb, 1, constant_values=-1e9)
    zb = np.max([zp[1 + dy:zp.shape[0] - 1 + dy, 1 + dx:zp.shape[1] - 1 + dx] for dy in (-1, 0, 1) for dx in (-1, 0, 1)], axis=0)
    cx, cy = proj(C)
    ci = np.clip((cx * sc).astype(int), 0, zb.shape[1] - 1); cj = np.clip((cy * sc).astype(int), 0, zb.shape[0] - 1)
    vis = (C @ d) >= zb[cj, ci] - 0.02
    # dilate colours outward so silhouette-edge samples never pick up the white background
    rgb = a.astype(np.float32).copy()
    # the concept art's anti-aliased rim is half background: erode the mask 5px so that ring is repainted
    known = np.asarray(Image.fromarray(m.astype(np.uint8) * 255).filter(ImageFilter.MinFilter(11))) > 0
    for _ in range(90):
        acc = np.zeros_like(rgb); cnt = np.zeros(m.shape, np.float32)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            sh = np.roll(known, (dy, dx), (0, 1)); acc += np.roll(rgb, (dy, dx), (0, 1)) * sh[..., None]; cnt += sh
        grow = (~known) & (cnt > 0)
        rgb[grow] = acc[grow] / cnt[grow][:, None]; known |= grow
    # pull a 2px erosion inward too: replace the anti-aliased edge ring with interior colour
    views.append(dict(a=rgb.astype(np.uint8), proj=proj, d=d, vis=vis, m=m, W=Ww, H=Hh))
    print(v['img'], 'box', x0, x1, y0, y1, 'visible faces', int(vis.sum()))

F = len(I)
score = np.stack([np.where(vw['vis'], N @ vw['d'], (N @ vw['d']) - 2.0) for vw in views], axis=1)
pick = score.argmax(axis=1)
print('faces per view', np.bincount(pick, minlength=len(views)).tolist())

# atlas 2x2
W, H = views[0]['W'], views[0]['H']
atlas = np.zeros((2 * H, 2 * W, 3), np.uint8)
offs = [(0, 0), (W, 0), (0, H), (W, H)]
for k, vw in enumerate(views):
    ox, oy = offs[k]; atlas[oy:oy + H, ox:ox + W] = vw['a']
UV = np.zeros((F, 3, 2))
for k, vw in enumerate(views):
    sel = pick == k
    x, y = vw['proj'](T[sel])
    ox, oy = offs[k]
    UV[sel, :, 0] = (np.clip(x, 0, W - 1) + ox) / (2 * W)
    UV[sel, :, 1] = (np.clip(y, 0, H - 1) + oy) / (2 * H)

# Faces that no view sees squarely (the flanks, with only front and back art) would take a smear: the
# view's pixels stretched along the grazing direction. Give each such face the UV patch of the nearest
# face that a view does see squarely, so it carries that surface's material instead of a streak.
q = np.array([N[f] @ views[pick[f]]['d'] for f in range(F)])
seen = np.array([views[pick[f]]['vis'][f] for f in range(F)])
good = q > 0.3; poor = ~good
gi = np.where(good)[0]; Cg = C[gi]
src = np.empty(int(poor.sum()), int); pidx = np.where(poor)[0]
for s0 in (range(0, len(pidx), 400) if '--dry' not in sys.argv else []):
    blk = C[pidx[s0:s0 + 400]]
    d2 = ((blk[:, None, :] - Cg[None, :, :]) ** 2).sum(2)
    # prefer a neighbour facing the same way round the body (flank -> flank's edge, not the chest)
    d2 += 0.004 * (1 - (N[pidx[s0:s0 + 400]] @ N[gi].T))
    src[s0:s0 + 400] = gi[d2.argmin(1)]
UV[pidx] = UV[src]
print('flank faces refilled', len(pidx), 'of', F)

# material maps from colour classes
A = atlas.astype(np.float32) / 255
mx = A.max(2); mn = A.min(2); sat = (mx - mn) / np.maximum(mx, 1e-4); val = mx
R, G, B = A[..., 0], A[..., 1], A[..., 2]
hue = np.zeros_like(mx); dlt = np.maximum(mx - mn, 1e-5)
hue = np.where(mx == R, ((G - B) / dlt) % 6, np.where(mx == G, (B - R) / dlt + 2, (R - G) / dlt + 4)) * 60
steel = ((sat < 0.16) & (val > 0.42)) | ((hue > 195) & (hue < 232) & (sat < 0.45) & (val > 0.17) & (val < 0.62))
bronze = (hue > 16) & (hue < 40) & (sat > 0.42) & (val > 0.32) & (val < 0.76)
teal = (hue > 150) & (hue < 195) & (sat > 0.35) & (val > 0.45)
rough = np.full(mx.shape, 0.82, np.float32); metal = np.zeros(mx.shape, np.float32)
rough[steel] = 0.34; metal[steel] = 1.0
rough[bronze] = 0.42; metal[bronze] = 0.9
rough[teal] = 0.5
mr = np.zeros(A.shape, np.uint8); mr[..., 0] = 255; mr[..., 1] = (rough * 255).astype(np.uint8); mr[..., 2] = (metal * 255).astype(np.uint8)
em = np.zeros(A.shape, np.uint8); em[teal] = atlas[teal]
emI = Image.fromarray(em).filter(ImageFilter.GaussianBlur(1.2))
mrI = Image.fromarray(mr).filter(ImageFilter.GaussianBlur(1.0))
print('steel %.3f bronze %.3f teal %.4f' % (steel.mean(), bronze.mean(), teal.mean()))

os.makedirs(outdir, exist_ok=True)
Image.fromarray(atlas).save(os.path.join(outdir, 'atlas_base.jpg'), quality=92)
mrI.save(os.path.join(outdir, 'atlas_mr.jpg'), quality=90)
emI.save(os.path.join(outdir, 'atlas_emissive.png'))
# unwelded geometry
pos = T.reshape(-1, 3).astype(np.float32); uv = UV.reshape(-1, 2).astype(np.float32)
pos.tofile(os.path.join(outdir, 'bake.pos')); uv.tofile(os.path.join(outdir, 'bake.uv'))
np.save(os.path.join(outdir, 'pick.npy'), pick)
print('wrote', outdir, 'verts', len(pos))
