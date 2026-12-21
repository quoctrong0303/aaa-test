"""Automatic skin weights for the realistic executioner (see executioner_real_rig.json); same method as skin.py.

Weights fall off with distance to each bone's segment (1/d^4, top 4 kept), gated by body region so
an arm never pulls the torso and one leg never pulls the other. The crimson cloth below the chest
(read from the baked base colour) belongs to the cape chain, so it lags behind the body as cloth;
the sword (a thin flat slab beside the left leg) is welded rigidly to the left hand.

python3 -I tools/characters/skin.py <dump prefix> <rig.json> <out prefix>
"""
import sys, json
import numpy as np
from PIL import Image
pre, rigf, out = sys.argv[1:4]
P = np.fromfile(pre + '.pos', np.float32).reshape(-1, 3).astype(np.float64)
UV = np.fromfile(pre + '.uv', np.float32).reshape(-1, 2)
img = np.asarray(Image.open(pre + '.base.jpg').convert('RGB')).astype(np.float32) / 255
rig = json.load(open(rigf)); B = rig['bones']; names = [b[0] for b in B]; bi = {n: i for i, n in enumerate(names)}
head = np.array([b[2] for b in B], float)
kids = {}
for i, b in enumerate(B):
    if b[1] is not None: kids.setdefault(b[1], []).append(i)
tail = np.zeros_like(head)
for i, n in enumerate(names):
    if n in rig['tails']: tail[i] = rig['tails'][n]
    else:
        ch = [c for c in kids.get(n, []) if not names[c].startswith(('upperarm', 'thigh', 'cape'))] or kids.get(n, [])
        tail[i] = head[ch[0]]
x, y, z = P[:, 0], P[:, 1], P[:, 2]
# cloth colour per vertex
h_, w_ = img.shape[:2]
c = img[np.clip((UV[:, 1] * h_).astype(int), 0, h_ - 1), np.clip((UV[:, 0] * w_).astype(int), 0, w_ - 1)]
mx = c.max(1); mn = c.min(1); sat = (mx - mn) / np.maximum(mx, 1e-4)
crimson = (c[:, 0] >= c[:, 1] * 1.6) & (c[:, 0] > c[:, 2] * 1.25) & (sat > 0.4) & (mx > 0.18)
teal = (c[:, 1] > c[:, 0] * 1.3) & (c[:, 2] > c[:, 0] * 1.2) & (mx > 0.3)
I = np.fromfile(pre + '.idx', np.uint32).reshape(-1, 3)
# vertices split at UV seams share a position: weld them so both sides get identical weights
key = np.round(P * 1e5).astype(np.int64)
_, uid, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); inv = inv.ravel()
nU = len(uid)
def per_unique_mean(v):
    acc = np.zeros(nU); np.add.at(acc, inv, v.astype(float)); cnt = np.bincount(inv, minlength=nU); return acc / cnt
# unique-vertex adjacency (edges of every triangle)
E = np.concatenate([inv[I[:, [0, 1]]], inv[I[:, [1, 2]]], inv[I[:, [2, 0]]]])
E = np.concatenate([E, E[:, ::-1]])
def smooth(v, it):
    deg = np.bincount(E[:, 0], minlength=nU).astype(float)
    for _ in range(it):
        acc = np.zeros_like(v); np.add.at(acc, E[:, 0], v[E[:, 1]]); v = 0.5 * v + 0.5 * acc / np.maximum(deg, 1)[:, None] if v.ndim == 2 else 0.5 * v + 0.5 * acc / np.maximum(deg, 1)
    return v
# cloth = crimson or its rune embroidery, closed over the surface so glyphs and hems count as cape
cloth_u = smooth(per_unique_mean(crimson | teal), 6) > 0.35
cloth = cloth_u[inv]

def segdist(i):
    a, b = head[i], tail[i]; ab = b - a; t = np.clip(((P - a) @ ab) / max(ab @ ab, 1e-9), 0, 1)
    return np.linalg.norm(P - (a + t[:, None] * ab), axis=1)
D = np.stack([segdist(i) for i in range(len(names))], 1)
allow = np.ones_like(D, bool)
allow[:, bi['root']] = False
def gate(prefix, mask):
    for n in names:
        if n.startswith(prefix): allow[~mask, bi[n]] = False
gate('upperarm_L', x > 0.055); gate('forearm_L', x > 0.075); gate('hand_L', x > 0.08)
gate('upperarm_R', x < -0.055); gate('forearm_R', x < -0.075); gate('hand_R', x < -0.08)
gate('thigh_L', (x > -0.005) & (y < -0.17)); gate('shin_L', (x > 0.005) & (y < -0.33)); gate('foot_L', (x > 0.005) & (y < -0.53))
gate('thigh_R', (x < 0.005) & (y < -0.17)); gate('shin_R', (x < -0.005) & (y < -0.33)); gate('foot_R', (x < -0.005) & (y < -0.53))
gate('head', y > -0.01); gate('neck', (y > -0.06) & (y < 0.08))
cape = cloth & (y < -0.02) & (z < -0.045)
gate('cape', cape)
# cape cloth: body bones may not take it, except the chest at its top edge
# side and front flaps of the cloak hang from the torso, never from the legs or arms
for n in ['thigh_L', 'thigh_R', 'shin_L', 'shin_R', 'foot_L', 'foot_R', 'upperarm_L', 'upperarm_R', 'forearm_L', 'forearm_R', 'hand_L', 'hand_R']:
    allow[cloth & (y < 0.02), bi[n]] = False
for n in ['hips', 'spine', 'thigh_L', 'thigh_R', 'shin_L', 'shin_R', 'upperarm_L', 'upperarm_R', 'forearm_L', 'forearm_R']:
    allow[cape & (y < -0.06), bi[n]] = False
W = np.where(allow, 1.0 / (D ** 4 + 1e-7), 0.0)
# hood, hair and face are one rigid head above the neck
hd = y > 0.05; W[hd] = 0; W[hd, bi['head']] = 1
blend = (y > 0.0) & (y <= 0.05)
k = ((y[blend] - 0.0) / 0.05)[:, None]
W[blend] = W[blend] / np.maximum(W[blend].sum(1, keepdims=True), 1e-12) * (1 - k); W[blend, bi['head']] += k[:, 0]
# sword: thin slab at x > 0.235 beside the leg, plus the grip in the fist
sword = np.zeros(len(P), bool)  # no sword in this mesh: the dao is a separate model in the hand
# normalise, weld across seams and diffuse a little over the surface (rigid parts excluded)
W = W / np.maximum(W.sum(1, keepdims=True), 1e-12)
Wu = np.zeros((nU, W.shape[1])); np.add.at(Wu, inv, W); Wu /= np.bincount(inv, minlength=nU)[:, None]
rigid_u = per_unique_mean(sword | (y > 0.06)) > 0.5
# the image-to-3D surface fuses cloak, arms and legs into one sheet: instead of tearing the sheet where
# neighbouring vertices follow different bones, diffuse the weights over the surface (Laplacian, rigid
# head held) so every edge stretches a little instead of one edge stretching a lot
deg = np.bincount(E[:, 0], minlength=nU).astype(float)
for _ in range(14):
    acc = np.zeros_like(Wu); np.add.at(acc, E[:, 0], Wu[E[:, 1]])
    nw = 0.5 * Wu + 0.5 * acc / np.maximum(deg, 1)[:, None]
    Wu = np.where(rigid_u[:, None], Wu, nw)
W = Wu[inv]
# keep 4 largest
order = np.argsort(-W, 1)[:, :4]
Wt = np.take_along_axis(W, order, 1); Wt = Wt / np.maximum(Wt.sum(1, keepdims=True), 1e-12)
Wt[Wt < 0.01] = 0; Wt = Wt / Wt.sum(1, keepdims=True)
# Image-to-3D fuses parts that are separate in the concept (sword to cloak hem, fingers to cloak):
# a triangle whose corners follow different bones is such a web, and tears into a sheet when the
# parts move apart. Drop triangles whose corner weight vectors differ by more than 0.9 (L1).
Wfull = np.zeros_like(W); np.put_along_axis(Wfull, order, Wt, 1)
d01 = np.abs(Wfull[I[:, 0]] - Wfull[I[:, 1]]).sum(1); d12 = np.abs(Wfull[I[:, 1]] - Wfull[I[:, 2]]).sum(1); d20 = np.abs(Wfull[I[:, 2]] - Wfull[I[:, 0]]).sum(1)
web = np.maximum(np.maximum(d01, d12), d20) > 1.5
keepT = I[~web]
# drop the confetti that web removal leaves behind: islands under 40 triangles (position-welded)
iu = inv[keepT]; par = np.arange(nU)
def find(a):
    while par[a] != a: par[a] = par[par[a]]; a = par[a]
    return a
for t in iu:
    ra, rb, rc = find(t[0]), find(t[1]), find(t[2]); par[rb] = ra; par[find(rc)] = ra
roots = np.array([find(t[0]) for t in iu]); cnt = np.bincount(roots, minlength=nU)
keepT = keepT[cnt[roots] >= 40]
print('islands dropped tris', int((cnt[roots] < 40).sum()))
keepT.astype(np.uint32).tofile(out + '.idx')
print('web triangles dropped', int(web.sum()), 'of', len(I))
order.astype(np.uint16).tofile(out + '.joints'); Wt.astype(np.float32).tofile(out + '.weights')
json.dump({'names': names, 'parents': [b[1] for b in B], 'heads': head.tolist()}, open(out + '.bones.json', 'w'))
dom = order[:, 0]
print('cape verts', int(cape.sum()), 'sword verts', int(sword.sum()), 'head', int(hd.sum()))
print({names[i]: int((dom == i).sum()) for i in range(len(names))})
