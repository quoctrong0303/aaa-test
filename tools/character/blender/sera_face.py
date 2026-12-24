"""The face behind Sera's mask: blender -b --factory-startup -P sera_face.py -- --out DIR [--tex 2048] [--shots DIR --views front,three]

Not sculpted from formulas like the masks, but shaped from a real human base head (human_head.npz, see human_head_pack.py): only
the weights in SHAPE are hers. Exports DIR/face.glb with four meshes on the character's own bones: `skin` (with brows and lashes),
`eye`, `wet` (cornea and tear line, only their shine is drawn) and `hair`. Shapes: `blink`, `talk`.
"""
import argparse
import os
import sys
import numpy as np
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import proportions
import rigging
import sera_dress
from anatomy import Plan
from eclipse_armor import _mix
from eclipse_paint import cells, grow, raster, srgb
from meshkit import Part, raw_mesh, spline
from sdf import F, fbm, length, smoothstep as ss, v, vnoise

both = lambda k, w: {k.format('l'): w, k.format('r'): w}
sides = lambda k, w: {k.format('left'): w, k.format('right'): w}
AGE, SCALE = 0.10, 1.05
SHAPE = {
    'macrodetails/caucasian-female-young': 0.75 * (1 - AGE), 'macrodetails/caucasian-female-old': 0.75 * AGE, 'macrodetails/asian-female-young': 0.25 * (1 - AGE), 'macrodetails/asian-female-old': 0.25 * AGE,
    'head/head-oval': 0.20, 'head/head-scale-horiz-decr': 0.35, **both('eyes/{}-eye-trans-out', 0.40), **both('cheek/{}-cheek-bones-incr', 0.30), **both('cheek/{}-cheek-volume-incr', 0.10), 'chin/chin-width-decr': 0.25,
    'nose/nose-point-width-decr': 0.25, 'nose/nose-width3-decr': 0.15, 'nose/nose-hump-incr': 0.18, 'mouth/mouth-lowerlip-volume-incr': 0.25, 'mouth/mouth-upperlip-volume-incr': 0.20, 'mouth/mouth-lowerlip-middle-up': 0.24, 'mouth/mouth-angles-up': 0.18,
    **both('eyes/{}-eye-corner2-up', 0.12), **both('eyes/{}-eye-bag-incr', 0.15), **sides('expression/eyebrows-{}-inner-up', 0.18), **sides('expression/eye-{}-closure', 0.04),
    'asym/asym-mouth-1-l': 0.20, 'asym/asym-nose-1-r': 0.20, 'asym/asym-brown-1-l': 0.25, 'asym/asym-jaw-1-r': 0.20,                       # no living face is the same on both sides
}
MOVES = {'blink': sides('expression/eye-{}-closure', 0.96), 'talk': {'expression/mouth-open': 0.15}}
SKIN, BROW, LASH = v(0.560, 0.385, 0.305), v(0.050, 0.026, 0.017), v(0.012, 0.008, 0.007)
say = lambda *a: print('@@', *a, flush=True)


def plan():
    """Her joints before her proportions are applied, the same as in eclipse_knight.py."""
    P = Plan(sera_dress.SPEC)
    P.J['cape1'], P.J['cape2'], P.J['cape3'], P.J['hair1'], P.J['hair2'] = v(0, 0.09, 1.45), v(0, 0.15, 1.04), v(0, 0.20, 0.68), v(0, 0.085, 1.54), v(0, 0.12, 1.32)
    P.J['weaponL'] = P.W + P.arm_dir * 0.074
    P.J['weaponR'] = P.J['weaponL'] * v(-1, 1, 1)
    return P


def unlink(ob):
    me = ob.data
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(me)


class Head:
    """The packed base head: vertices in Sera's own space for any set of control weights."""
    def __init__(self, P):
        self.d = np.load(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'human_head.npz'))
        self.id = {k: i for i, k in enumerate(self.d['names'])}
        self.P = P
        raw = self.raw(SHAPE)
        c = [self.ball(raw, s)[0] for s in 'lr']
        self.c = np.array([(c[0][0] + c[1][0]) / 2, (c[0][1] + c[1][1]) / 2, (c[0][2] + c[1][2]) / 2])

    def f(self, name):
        return self.d['f:' + name][:, ::-1]                             # `local` swaps forward and up, which would turn the skin inside out

    def raw(self, W):
        V = self.d['V'].astype(float)
        for k, w in W.items():
            i = self.id[k]
            a, b = self.d['at'][i], self.d['at'][i + 1]
            V[self.d['index'][a:b]] += w * self.d['delta'][a:b].astype(float)
        return V

    def ball(self, V, s):
        e = V[np.unique(self.f(s + '-eye'))]
        lo, hi = e.min(0), e.max(0)
        r = (hi[0] - lo[0] + hi[1] - lo[1]) / 4
        return np.array([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2] + r]), r

    def local(self, V):
        """x, forward, up from the point between the eyes, in metres; the base mesh is in decimetres with y up."""
        q = (V - self.c) * 0.1 * SCALE
        return np.stack([q[:, 0], q[:, 2] + self.P.eye[1], q[:, 1]], 1)

    def world(self, q):
        return self.P.head_world(q)


def smooth(q, f, levels=1):
    """Catmull-Clark on the limit surface. Linear in q, so it carries any three values per vertex."""
    me = raw_mesh(q.astype(np.float32), f)
    ob = bpy.data.objects.new('s', me)
    bpy.context.scene.collection.objects.link(ob)
    m = ob.modifiers.new('s', 'SUBSURF')
    m.levels = m.render_levels = levels
    m.use_limit_surface, m.quality, m.boundary_smooth = True, 4, 'PRESERVE_CORNERS'
    dg = bpy.context.evaluated_depsgraph_get()
    e = ob.evaluated_get(dg).to_mesh()
    p, g = np.empty(len(e.vertices) * 3, np.float32), np.empty(len(e.polygons) * 4, np.int32)
    e.vertices.foreach_get('co', p)
    e.loops.foreach_get('vertex_index', g)
    unlink(ob)
    return p.reshape(-1, 3).astype(float), g.reshape(-1, 4)


def normals(p, t):
    n = np.zeros_like(p)
    a = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]])
    for i in range(3):
        np.add.at(n, t[:, i], a)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


tri = lambda f: np.concatenate([f[:, [0, 1, 2]], f[:, [0, 2, 3]]])


def flatten(p, f):
    """One seamless sheet for the front of the head: eyes and mouth are holes in it."""
    me = raw_mesh(p.astype(np.float32), f)
    ob = bpy.data.objects.new('u', me)
    bpy.context.scene.collection.objects.link(ob)
    me.uv_layers.new(name='UVMap')
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.unwrap(method='MINIMUM_STRETCH', fill_holes=True, iterations=60, margin=0)
    bpy.ops.object.mode_set(mode='OBJECT')
    uv = np.empty(len(f) * 8, np.float32)
    me.uv_layers[0].data.foreach_get('uv', uv)
    unlink(ob)
    out = np.zeros((len(p), 2))
    out[f.ravel()] = uv.reshape(-1, 2)
    lo, hi = out.min(0), out.max(0)
    return (out - lo) / (hi - lo).max()


def rows(f, q, centre):
    """Orders a strip of lash quads: rows x columns of vertex ids, the first row at the lid."""
    nb, edge = {}, {}
    for a in f:
        for i in range(4):
            j, k = int(a[i]), int(a[(i + 1) % 4])
            nb.setdefault(j, set()).add(k)
            nb.setdefault(k, set()).add(j)
            e = (min(j, k), max(j, k))
            edge[e] = edge.get(e, 0) + 1
    rim = {}
    for (j, k), n in edge.items():
        if n == 1:
            rim.setdefault(j, []).append(k)
            rim.setdefault(k, []).append(j)
    corner = [k for k in nb if len(nb[k]) == 2]
    best = None
    for c in corner:
        for step in rim[c]:
            line = [c, step]
            while line[-1] not in corner:
                line.append(next(k for k in rim[line[-1]] if k != line[-2]))
            r = np.linalg.norm(q[line] - centre, axis=1).mean()
            if len(line) > 7 and (best is None or r < best[0]):
                best = (r, line)
    out, seen = [best[1]], set(best[1])
    while len(seen) < len(nb):
        nxt = [next(k for k in nb[j] if k not in seen) for j in out[-1]]
        out.append(nxt)
        seen |= set(nxt)
    g = np.array(out)
    return g if q[g[0, 0], 0] ** 2 < q[g[0, -1], 0] ** 2 else g[:, ::-1]                              # from the nose outwards


def costume(path):
    """Everything she wears but the mask, as one tree for rays; in the game's own size."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    P, T, at = [], [], 0
    for o in [o for o in bpy.data.objects if o not in before]:
        if o.type == 'MESH' and len(o.data.materials):                  # the importer adds a bare ball as bone shape
            me = o.data
            me.calc_loop_triangles()
            p, t = np.empty(len(me.vertices) * 3, np.float32), np.empty(len(me.loop_triangles) * 3, np.int32)
            me.vertices.foreach_get('co', p)
            me.loop_triangles.foreach_get('vertices', t)
            of = np.empty(len(me.loop_triangles), np.int32)
            me.loop_triangles.foreach_get('material_index', of)
            t = t.reshape(-1, 3)[~np.isin(of, [i for i, m in enumerate(me.materials) if m.name.startswith('mask')])]
            M = np.array(o.matrix_world)
            P.append(p.reshape(-1, 3) @ M[:3, :3].T + M[:3, 3])
            T.append(t + at)
            at += len(P[-1])
    for o in [o for o in bpy.data.objects if o not in before]:
        bpy.data.objects.remove(o)
    return BVHTree.FromPolygons(np.concatenate(P).tolist(), np.concatenate(T).tolist())


def sky(p, t, n, tree, rays=40, reach=0.05):
    """The share of the sky every vertex sees past its own face: hollows of the eyes, beside the nose, under the lip."""
    k = np.arange(rays) + 0.5
    z, a = np.sqrt(1 - k / rays), k * 2.399963
    d = np.stack([np.sqrt(1 - z * z) * np.cos(a), np.sqrt(1 - z * z) * np.sin(a), z], 1)                # weighted by the cosine
    out = np.zeros(len(p))
    for i in range(len(p)):
        m = n[i]
        u = np.cross(m, (1, 0, 0) if abs(m[0]) < 0.7 else (0, 1, 0))
        u /= np.linalg.norm(u)
        w = np.cross(m, u)
        o = Vector(p[i] + m * 0.0006)
        for r in d @ np.array([u, w, m]):
            hit = tree.ray_cast(o, Vector(r), reach)[3]
            out[i] += 1 if hit is None else (hit / reach) ** 0.7
    return out / rays


def close(f, q):
    """Fans over the openings at the side of the head. Returns the faces and, for every new middle point, the ring it is the mean of."""
    nxt = {}
    have = {(int(a[i]), int(a[(i + 1) % 4])) for a in f for i in range(4)}
    for a, b in have:
        if (b, a) not in have:
            nxt.setdefault(a, []).append(b)
    more, rings, seen = [], [], set()
    for start in list(nxt):
        ring, at = [], start
        while at not in seen and at in nxt and len(ring) < 200:
            seen.add(at)
            ring.append(at)
            at = nxt[at][0]
        if len(ring) < 8 or at != start or len(ring) % 2:
            continue
        m, size = q[ring].mean(0), np.ptp(q[ring], axis=0).max()
        if abs(m[0]) < 0.05 or size > 0.09:                          # eyes, mouth and the outer edge stay open
            continue
        c = len(q) + len(rings)
        rings.append(ring)
        more += [(c, ring[(i + 2) % len(ring)], ring[(i + 1) % len(ring)], ring[i]) for i in range(0, len(ring), 2)]
    return np.concatenate([f, np.array(more, f.dtype).reshape(-1, 4)]), rings


def lerp2(G, r, c):
    """Point on a grid (rows, cols, 3) at row r and column c, both 0..1."""
    a, b = r * (G.shape[0] - 1), c * (G.shape[1] - 1)
    i, j = np.minimum(a.astype(int), G.shape[0] - 2), np.minimum(b.astype(int), G.shape[1] - 2)
    s, t = (a - i)[:, None], (b - j)[:, None]
    return (G[i, j] * (1 - s) + G[i + 1, j] * s) * (1 - t) + (G[i, j + 1] * (1 - s) + G[i + 1, j + 1] * s) * t


def ribbons(path, width, side):
    """Tapering hairs: path (n, k, 3), width (n,), side (n, 3). Seen from both sides."""
    n, k = path.shape[:2]
    w = width[:, None, None] * np.linspace(1, 0.12, k)[None, :, None] / 2
    p = np.stack([path - side[:, None] * w, path + side[:, None] * w], 2).reshape(-1, 3)                # n, k, 2
    i = (np.arange(n)[:, None] * k * 2 + np.arange(k - 1)[None] * 2).ravel()
    q = np.stack([i, i + 1, i + 3, i + 2], 1)
    t = tri(q)
    return np.concatenate([p, p]), np.concatenate([t, t[:, ::-1] + len(p)])                             # points of their own for the back: Blender drops faces that share all of them


def lashes(H, states, rng):
    """Single hairs along both lids, in every state of the face."""
    out = {k: [] for k in states}
    tris, at = None, 0
    T = []
    for s, sg in (('l', 1), ('r', -1)):
        for name, n, long, fine in (('2', 78, 0.86, 0.00034), ('1', 40, 0.55, 0.00022)):                # upper, lower
            q0 = states['rest']
            g = rows(H.f(f'{s}-eyelashes-{name}'), q0, H.local(H.ball(H.raw(SHAPE), s)[0][None])[0])
            u = np.clip((np.arange(n) + rng.uniform(-0.35, 0.35, n) + 0.5) / n, 0, 1)
            u = 0.05 + 0.95 * u
            fan = u + rng.normal(0, 0.012, n) + 0.05 * (u - 0.45)                                       # they fan out, and lean on one another in small groups
            fan += 0.010 * np.sin(u * 61 + rng.uniform(0, 6))
            reach = long * (0.55 + 0.45 * ss(0.0, 0.7, u)) * rng.uniform(0.82, 1.08, n)
            wide = fine * rng.uniform(0.8, 1.2, n)
            for k, q in states.items():
                G = q[g]
                path = np.stack([lerp2(G, np.clip(reach * r, 0, 1), np.clip(u + (fan - u) * r, 0, 1)) for r in (0, 0.35, 0.7, 1.0)], 1)
                along = np.gradient(G[0], axis=0)
                side = np.stack([np.interp(u, np.linspace(0, 1, G.shape[1]), along[:, i]) for i in range(3)], 1)
                side /= np.linalg.norm(side, axis=1, keepdims=True)
                p, t = ribbons(path, wide, side)
                out[k].append(p)
            T.append(t + at)
            at += len(p)
    return {k: np.concatenate(a) for k, a in out.items()}, np.concatenate(T)


BROW_X, BROW_Z = [0.0105, 0.0190, 0.0300, 0.0415, 0.0520], [0.0168, 0.0208, 0.0232, 0.0222, 0.0160]          # beside the nose .. towards the temple, above the eye line


def brow(q):
    """(along 0..1, across -1..1) in the frame of the nearer brow."""
    x = np.abs(q[:, 0])
    t = (x - BROW_X[0]) / (BROW_X[-1] - BROW_X[0])
    mid = np.interp(x, BROW_X, BROW_Z) + 0.0008 * np.sin(q[:, 0] * 55)
    half = 0.0040 * ss(-0.10, 0.18, t) * ss(1.08, 0.45, t) + 0.0008
    return t, (q[:, 2] - mid) / half


def paint(q, n, lips, lid, inner, seat, rng):
    """Skin at the points q (local metres): linear colour, roughness, height in metres, extra occlusion."""
    x, y, z = q.T
    ax = np.abs(x)
    at = lambda c, r: np.exp(-(((q * v(1, 1, 1) - np.stack([np.sign(x) * c[0], np.full_like(x, c[1]), np.full_like(x, c[2])], 1)) / np.asarray(r, F)) ** 2).sum(1))
    c = np.tile(SKIN, (len(q), 1)).astype(F)

    def mix(k, col):
        nonlocal c
        k = np.clip(k, 0, 1)[:, None]
        c = c * (1 - k) + np.asarray(col, F) * k
    blood, pale, cool = SKIN * v(1.00, 0.62, 0.58), SKIN * v(1.08, 1.08, 1.04), SKIN * v(0.78, 0.74, 0.80)
    nose = seat['nose']
    mix(0.26 * ss(0.020, 0.060, z), SKIN * v(1.03, 1.02, 0.90))                                       # forehead: least blood
    mix(0.24 * at((0.040, 0.060, -0.030), (0.022, 0.040, 0.019)), blood)                              # cheeks
    mix(0.24 * at((0.0, nose[1], nose[2]), (0.013, 0.020, 0.012)), blood)
    mix(0.20 * at((0.013, nose[1] - 0.012, nose[2] - 0.003), (0.006, 0.012, 0.007)), blood)           # wings of the nose
    mix(0.22 * at((0.0, 0.080, -0.103), (0.018, 0.030, 0.013)), blood)                                # chin
    mix(0.20 * at((0.0, 0.090, -0.075), (0.032, 0.040, 0.020)) * (1 - lips), pale * v(0.98, 0.99, 0.98))
    eye = seat['eye']
    mix(0.42 * at((eye[0] - 0.004, eye[1], eye[2] - 0.0145), (0.017, 0.030, 0.0062)), cool)           # she sleeps little
    mix(0.13 * at((eye[0], eye[1], eye[2] + 0.0100), (0.018, 0.030, 0.0065)), SKIN * v(0.74, 0.60, 0.58))   # lids
    mix(0.40 * at((eye[0] - 0.0165, eye[1], eye[2] - 0.002), (0.005, 0.02, 0.006)), SKIN * v(0.80, 0.50, 0.46))  # inner corner
    # uneven blood under the skin, freckles over the nose, a few moles
    m1, m2 = fbm(q * 95, 3, 3), fbm(q * 330, 2, 9)
    c *= 1 + (0.055 * m1)[:, None] * v(0.35, 1.0, 1.05) + (0.045 * m2)[:, None] * v(0.5, 1.0, 1.0)
    d, who = cells(q * 420, 5)
    spot = ss(0.30, 0.62, d) * (who > 0.80) * ss(0.055, 0.020, np.hypot(ax * 0.75 - 0.012, (z + 0.022) * 1.5)) * (0.4 + 0.6 * ss(-0.2, 0.3, vnoise(q * 130, 4)))
    mix(0.30 * spot, SKIN * v(0.55, 0.38, 0.30))
    for (mx, mz), r in (((-0.0305, -0.0510), 0.00075), ((0.0470, -0.0370), 0.0006), ((0.0170, 0.0480), 0.00055)):
        mix(0.75 * ss(r * 1.35, r * 0.6, np.hypot(x - mx, z - mz)), SKIN * v(0.26, 0.16, 0.13))
    ro = 0.50 - 0.07 * at((0, nose[1], nose[2] + 0.010), (0.011, 0.03, 0.026)) - 0.05 * ss(0.022, 0.05, z) * ss(0.045, 0.01, ax) + 0.04 * m2 - 0.01 * at((eye[0], eye[1], eye[2] + 0.009), (0.018, 0.03, 0.006))
    # pores, widest beside the nose; fine crossing lines everywhere
    pore = 0.35 + 0.65 * np.maximum(at((0.016, 0.075, -0.030), (0.020, 0.040, 0.022)), at((0, nose[1], nose[2]), (0.012, 0.02, 0.02))) + 0.15 * ss(0.02, 0.05, z)
    g1, r1 = cells(q * 1050, 1)
    g2, _ = cells(q * v(1500, 1500, 1150), 2)
    h = 0.000030 * pore * ss(0.0, 0.42, g1) * (0.55 + 0.45 * r1) + 0.000012 * ss(0.0, 0.30, g2) + 0.000014 * m2
    c *= (1 - 0.10 * pore * ss(0.22, 0.0, g1))[:, None]
    # lips: softer edge than a drawing, creases across, a wet middle
    k = ss(0.30, 0.72, lips + 0.10 * m1)
    bx, bz = seat['mouth']
    line = np.exp(-((z - np.interp(x, bx, bz)) / 0.0010) ** 2) * ss(0.0000, 0.0050, np.minimum(x - bx[0], bx[-1] - x)) * (y > 0.050)
    crease = np.abs(np.sin(x * 2300 + 2.2 * vnoise(q * 420, 6) + 1.2 * vnoise(q * v(900, 200, 200), 7)))
    mix(0.74 * k, SKIN * v(0.80, 0.44, 0.45))
    c *= (1 - 0.20 * k * ss(0.35, 0.0, crease))[:, None]
    h += k * (0.000075 * np.minimum(crease * 1.8, 1) - 0.00002)
    ro -= 0.12 * k
    mix(0.70 * np.maximum(0.8 * line, inner), SKIN * v(0.20, 0.060, 0.055))
    # the rims of the lids: moist and pink inside, a shadow of lashes at the root
    mix(0.55 * ss(0.0014, 0.0004, lid), SKIN * v(0.86, 0.44, 0.40))
    up = z > eye[2] - 0.001 + 0.10 * (ax - eye[0])
    mix((0.70 * up + 0.30 * ~up) * np.exp(-((lid - 0.0016) / 0.0010) ** 2), SKIN * v(0.13, 0.085, 0.080))
    ro = np.where(lid < 0.0011, 0.26, ro)
    # brows: strokes that rise at the nose and lie down towards the temple
    t, s = brow(q)
    near = (np.abs(s) < 2.6) & (t > -0.15) & (t < 1.15) & (y > 0.02)
    if near.any():
        tn, sn, ln = t[near], s[near], length(np.stack([t[near] * 0.0415, s[near] * 0.0040], 1))
        lean = 1.25 - 1.05 * ss(0.0, 0.55, tn) - 0.35 * ss(0.5, 1.0, tn) + 0.30 * np.where(sn > 0, -1, 1) * ss(0.15, 0.6, tn)
        hair = np.zeros(near.sum(), F)
        U, W = tn * 0.0415, sn * 0.0040
        for layer in range(5):
            a = lean + (layer - 2) * 0.10
            across, along = -np.sin(a) * U + np.cos(a) * W, np.cos(a) * U + np.sin(a) * W
            i = across / 0.00036 + 0.35 * np.sin(along * 700 + layer) + layer * 0.37
            k0 = np.floor(i)
            rnd = lambda e: np.mod(np.sin(k0 * 12.9898 + layer * 37.7 + e) * 43758.5453, 1)
            j = along / 0.0075 + rnd(1) * 5
            seg, sg = np.mod(j, 1), np.floor(j)
            keep = np.mod(np.sin(k0 * 7.13 + sg * 91.7 + layer) * 9631.3, 1) < 0.62
            hair = np.maximum(hair, keep * ss(0.46, 0.12, np.abs(i - k0 - 0.5)) * ss(0.0, 0.10, seg) * ss(1.0, 0.45, seg))
        body = ss(1.35, 0.35, np.abs(sn + 0.25 * vnoise(q[near] * 500, 2))) * ss(-0.10, 0.10, tn) * ss(1.10, 0.86, tn)
        full = np.zeros(len(q), F)
        full[near] = body * (0.30 + 0.62 * hair)
        mix(full * 0.84, BROW)
        lift = np.zeros(len(q), F)
        lift[near] = body * hair
        h += 0.00012 * lift
        ro += 0.10 * full
    # roots of the hair, running back from the brow line
    hl = seat['hairline'](q)
    root = np.zeros(len(q), F)
    for layer, dens in enumerate((150, 210, 290)):
        lane = np.arctan2(x, 0.03 + np.maximum(z, -0.02)) * dens + (0.9 * layer - 0.8) * hl * 260 + 0.6 * vnoise(q * 130, 8 + layer)
        lk = np.floor(lane)
        rnd = lambda e: np.mod(np.sin(lk * 12.9898 + layer * 31.7 + e) * 43758.5453, 1)
        start = -0.0065 + 0.0125 * rnd(1) ** 0.7
        root = np.maximum(root, ss(0.50, 0.16, np.abs(lane - lk - 0.5)) * ss(start, start + 0.004, hl) * (0.45 + 0.4 * rnd(2)))
    mix(np.maximum(root, ss(-0.002, 0.012, hl + 0.002 * m1)) * 0.95, v(*sera_dress.LOOK['horn']) * 0.9)
    # soot from the lantern and the road, wiped by the hood
    soot = ss(0.05, 0.55, fbm(q * 42, 4, 12) + 0.65 * at((0.052, 0.030, -0.030), (0.020, 0.05, 0.035)) * (x > 0) + 0.25 * ss(0.030, 0.060, z) - 0.28)
    mix(0.13 * soot * (1 - k), SKIN * v(0.34, 0.27, 0.25))
    ro += 0.05 * soot
    deep = ss(0.045, -0.005, y) * ss(-0.080, -0.115, z)                                                # the sides of the neck lie in the dark under hood and hair
    c *= (1 - 0.65 * deep)[:, None]
    return c, np.where(line > 0.25, 0.9, ro).clip(0.2, 0.95), h, (1 - 0.9 * np.maximum(0.8 * line, inner)) * (1 - 0.92 * deep)


def iris(n):
    """Front view of an eyeball: the middle of the sheet looks forward, the angle from there is the radius."""
    j, i = np.mgrid[0:n, 0:n]
    x, y = ((i + 0.5) / n * 2 - 1).ravel(), ((j + 0.5) / n * 2 - 1).ravel()
    r, a = np.hypot(x, y) * 1.60, np.arctan2(y, x)                                                    # radians from the pole
    q = np.stack([x, y, np.zeros_like(x)], 1)
    c = np.tile(v(0.43, 0.390, 0.365), (n * n, 1)).astype(F)
    vein = ss(0.10, 0.0, np.abs(fbm(q * v(5, 9, 1) + 3, 4, 2))) * ss(0.42, 1.0, r)
    c = c * (1 - 0.30 * (vein * ss(-0.1, 0.4, vnoise(q * 3, 5)))[:, None] * v(0.15, 1, 1))
    c *= (1 - 0.34 * ss(0.45, 1.15, r))[:, None] * (1 - ss(0.45, 1.2, r)[:, None] * v(0.0, 0.22, 0.24))
    R, pupil = 0.402, 0.170
    k = np.clip((r - pupil) / (R - pupil), 0, 1)
    ray = np.stack([np.cos(a) * 9, np.sin(a) * 9, r * 3], 1)
    fib = 0.5 + 0.5 * fbm(ray * v(2.6, 2.6, 1), 3, 7)
    fib2 = 0.5 + 0.5 * vnoise(np.stack([np.cos(a) * 34, np.sin(a) * 34, r * 5], 1), 3)
    base = v(0.115, 0.125, 0.105) * (1 - k)[:, None] + v(0.075, 0.105, 0.115) * k[:, None]              # grey-green, amber round the pupil like a lantern
    base = base * (1 - ss(0.40, 0.02, k + 0.25 * (fib - 0.5)))[:, None] + v(0.200, 0.098, 0.030) * ss(0.40, 0.02, k + 0.25 * (fib - 0.5))[:, None]
    base *= (0.45 + 0.75 * fib + 0.45 * (fib2 - 0.4))[:, None] * (1 - 0.72 * ss(0.72, 1.0, k))[:, None] * (0.55 + 0.45 * ss(0.0, 0.16, k))[:, None]
    inside = ss(R + 0.020, R - 0.016, r)[:, None]
    c = c * (1 - inside) + base * inside
    c *= 1 - ss(pupil + 0.012, pupil - 0.010, r + 0.004 * (fib - 0.5))[:, None] * 0.97
    return c.reshape(n, n, 3)


def ball(q0, r, lids, wet):
    """Half an eyeball looking forward (or, `wet`, the clear cornea over it). Darkened where the lids shade it."""
    A, B = (28, 40) if not wet else (18, 32)
    top = 1.62 if not wet else 0.95
    a, b = np.meshgrid(np.linspace(0, 1, A) ** 1.15 * top, np.arange(B) / B * 2 * np.pi, indexing='ij')
    lift = 0.00115 * np.clip(1 - (a / 0.44) ** 2, 0, 1) ** 1.0
    if wet:
        d = r + 0.00018 + lift
    else:
        d = r - 0.0011 * ss(0.42, 0.30, a) * (0.35 + 0.65 * ss(0.05, 0.38, a))                          # the iris lies deeper than the cornea, a shallow bowl
    n = np.stack([np.sin(a) * np.cos(b), np.cos(a), np.sin(a) * np.sin(b)], -1)
    p = (q0 + n * d[..., None]).reshape(-1, 3)
    i = (np.arange(A - 1)[:, None] * B + np.arange(B)[None]).ravel()
    j = (np.arange(A - 1)[:, None] * B + (np.arange(B)[None] + 1) % B).ravel()
    f = np.stack([i, j, j + B, i + B], 1)
    uv = np.stack([0.5 + a / 1.60 * np.cos(b) / 2, 0.5 + a / 1.60 * np.sin(b) / 2], -1).reshape(-1, 2)
    gap = np.min(np.linalg.norm(p[:, None] - lids['up'][None], axis=2), axis=1)
    low = np.min(np.linalg.norm(p[:, None] - lids['low'][None], axis=2), axis=1)
    shade = (0.34 + 0.66 * ss(0.0002, 0.0048, gap)) * (0.62 + 0.38 * ss(0.0, 0.0020, low))
    under = np.interp(p[:, 0] * np.sign(q0[0]), *lids['line'])                                         # above the lid's edge there is no light at all
    shade *= ss(0.0006, -0.0006, p[:, 2] - under)
    return p, tri(f), n.reshape(-1, 3), uv, shade


def hairline(q):
    """> 0 where hair grows: a soft peak in the middle, back at the temples, down before the ears."""
    x, y, z = q.T
    ax = np.abs(x)
    edge = np.interp(ax, [0, 0.010, 0.030, 0.047, 0.058, 0.066, 0.072], [0.0665, 0.0690, 0.0670, 0.0560, 0.0380, 0.0100, -0.0150])
    return np.where((y > 0.040) | (z < -0.012), z - edge, np.maximum(z - edge, (0.026 - y) * 0.6))


def locks(H, tree, rng):
    """Hair parted in the middle, swept over the temples and down beside the cheeks, where the long strands of the costume take over."""
    out = []

    def on(p, lift):
        hit = tree.find_nearest(Vector(p))
        return np.array(hit[0]) + np.array(hit[1]) * lift
    for s in (1, -1):
        for i in range(11):
            f = i / 10
            deep = 0.058 - 0.060 * f                                                                    # how far back on the parting it starts
            w = rng.uniform(-1, 1, 6)
            low = 0.0600 + 0.024 * f
            pts = [(s * 0.0015, deep, 0.100), (s * 0.016, deep + 0.004 - 0.002 * f, low + 0.018), (s * 0.036, deep - 0.006, low + 0.006 + 0.002 * w[0]), (s * 0.055, deep - 0.026, low - 0.016 + 0.003 * w[1]),
                   (s * 0.0675, 0.018 - 0.020 * f + 0.003 * w[2], 0.020 + 0.018 * f), (s * 0.0725, 0.020 - 0.020 * f, -0.020 + 0.012 * f)]
            lift = [0.0015, 0.0045, 0.0055, 0.0060, 0.0060, 0.0055]
            pts = [on(p, l + 0.0016 * f + 0.0005 * w[5]) for p, l in zip(pts, lift)]
            pts += [np.array([s * (0.0735 + 0.003 * w[3] + 0.004 * f), 0.026 - 0.018 * f, -0.062]), np.array([s * (0.0720 + 0.005 * w[4] + 0.008 * f), 0.026 - 0.014 * f, -0.105]), np.array([s * (0.0750 + 0.008 * w[0] + 0.010 * f), 0.034 - 0.010 * f, -0.150])]
            path = spline(np.array(pts), 34)
            wide = (0.0165 - 0.0035 * f) * np.interp(np.linspace(0, 1, 34), [0, 0.10, 0.55, 1], [0.55, 1, 0.95, 0.45])
            out.append((path, wide, int(rng.integers(0, 8)), (0.04, 0.96)))
        for i in range(9):                                                                             # and a few strands that got loose in front of the cheeks
            w = rng.uniform(-1, 1, 7)
            pts = [on((s * (0.050 + 0.004 * w[0]), 0.030, 0.060), 0.0065), on((s * (0.0600 + 0.002 * w[1]), 0.040, 0.022), 0.0065 + 0.0015 * w[2]), on((s * (0.0630 + 0.002 * w[3]), 0.044 + 0.005 * w[4], -0.020), 0.0055 + 0.002 * w[2]),
                   on((s * 0.0620, 0.048 + 0.006 * w[4], -0.055), 0.0065 + 0.002 * w[5]), np.array([s * (0.0615 + 0.003 * w[5]), 0.064 + 0.005 * w[4], -0.095]), np.array([s * (0.0620 + 0.005 * w[6]), 0.096 + 0.003 * w[2], -0.135])]
            if i % 3:
                pts.append(np.array([s * (0.0630 + 0.007 * w[0]), 0.120 + 0.003 * w[2], -0.178]))
            a0 = rng.uniform(0.06, 0.70)
            out.append((spline(np.array(pts), 30), rng.uniform(0.0022, 0.0052) * np.interp(np.linspace(0, 1, 30), [0, 0.2, 0.7, 1], [0.7, 1, 0.9, 0.35]), int(rng.integers(0, 8)), (a0, a0 + 0.24)))
    return out


def lock_mesh(tree, path, wide, cell, span):
    t = np.gradient(path, axis=0)
    t /= np.linalg.norm(t, axis=1, keepdims=True)
    away = np.array([np.array(tree.find_nearest(Vector(p))[1]) for p in path])
    face = path[:, 2] < -0.03                                                                           # hanging free: turn outwards and forwards
    away[face] = np.stack([np.sign(path[face, 0]) * 0.8, np.full(face.sum(), 0.6), np.zeros(face.sum())], 1)
    for _ in range(4):
        away[1:-1] = (away[:-2] + away[1:-1] * 2 + away[2:]) / 4
    a = np.cross(t, away)
    a /= np.linalg.norm(a, axis=1, keepdims=True)
    n = np.cross(a, t)
    x = np.linspace(-1, 1, 5)
    G = path[None] + a[None] * (x[:, None] * wide[None] / 2)[..., None] - n[None] * ((x ** 2)[:, None] * wide[None] * 0.17)[..., None]
    m = len(path)
    i = (np.arange(4)[:, None] * m + np.arange(m - 1)[None]).ravel()
    f = np.stack([i, i + m, i + m + 1, i + 1], 1)
    p = G.reshape(-1, 3)
    N = normals(p, tri(f))
    if (N * np.tile(n, (5, 1))).sum() < 0:
        f, N = f[:, ::-1], -N
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    uv = np.stack([np.repeat((cell + span[0] + (span[1] - span[0]) * (x + 1) / 2) / 8, m), np.tile(s / s[-1], 5)], 1)
    return p, tri(f), N, uv


def lock_sheet(n):
    """Eight locks side by side, roots at the bottom."""
    j, i = np.mgrid[0:n, 0:n]
    u, t = ((i + 0.5) / n * 8).ravel(), ((j + 0.5) / n).ravel()
    cell = np.floor(u)
    x = (u - cell - 0.04) / 0.92 * 2 - 1
    colour, ro, h, keep = np.zeros((n * n, 3), F), np.full(n * n, 0.60, F), np.zeros(n * n, F), np.zeros(n * n, bool)
    for layer, (count, w0) in enumerate(((13, 1.25), (22, 0.92), (30, 0.70))):
        a = (x + 0.05 * np.sin(t * 7 + cell * 2.1 + layer) * t + 0.02 * np.sin(t * 23 + cell + x * 4)) * count / 2 + cell * 31 + layer * 0.4
        k = np.floor(a)
        rnd = lambda e: np.mod(np.sin(k * 12.9898 + layer * 57.1 + e) * 43758.5453, 1)
        c = np.abs(a - k - 0.5) * 2
        end = 0.70 + 0.32 * rnd(1)
        thick = w0 * (0.75 + 0.5 * rnd(2)) * ss(end, end - 0.40, t) * (1 - 0.55 * ss(0.62, 1.0, np.abs(x)) * rnd(3))
        on = c < thick
        tone = (0.55 + 0.85 * rnd(4)) * (0.62, 0.95, 1.30)[layer] * (0.55 + 0.55 * (1 - c ** 2)) * (0.62 + 0.45 * ss(0.0, 0.25, t))
        colour[on] = (v(*sera_dress.LOOK['horn']) * tone[:, None] * 0.85)[on]
        ro[on], h[on] = (0.52 + 0.14 * rnd(5))[on], (0.00012 * layer + 0.00022 * np.maximum(1 - c ** 2, 0))[on]
        keep |= on
    H = grow(h.reshape(n, n, 1), keep.reshape(n, n).copy(), 8)[..., 0]                                  # no cliff at a strand's edge: it would glitter
    mx, my = 0.0165 * 8 / n, 0.26 / n
    k = np.stack([-(np.roll(H, -1, 1) - np.roll(H, 1, 1)).ravel() / (2 * mx), -(np.roll(H, -1, 0) - np.roll(H, 1, 0)).ravel() / (2 * my), np.ones(n * n)], 1).clip(-0.55, 1)
    k[:, :2] = k[:, :2].clip(-0.55, 0.55)                                                             # steeper sides would catch the sun behind her as loose bright dots
    k /= np.linalg.norm(k, axis=1, keepdims=True)
    flat = keep.reshape(n, n)
    return {'color': srgb(grow(colour.reshape(n, n, 3), flat.copy(), 6)), 'orm': np.stack([np.where(keep, 1.0, 0.0), ro, np.zeros(n * n)], 1).reshape(n, n, 3).astype(F), 'normal': (k * 0.5 + 0.5).reshape(n, n, 3).astype(F)}


def image(name, a, colour):
    n, m = a.shape[:2]
    im = bpy.data.images.new(name, m, n, alpha=False)
    im.colorspace_settings.name = 'sRGB' if colour else 'Non-Color'
    im.pixels.foreach_set(np.concatenate([a, np.ones((n, m, 1), a.dtype)], -1).astype(np.float32).ravel())
    im.update()
    im.pack()
    return im


def material(name, maps, sss=0.0, rough=0.5, clear=False):
    m = bpy.data.materials.new(name)
    m.use_backface_culling = name != 'hair'
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Roughness'].default_value = rough
    if clear:
        b.inputs['Base Color'].default_value = (0, 0, 0, 1)

    def tex(k, colour):
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = image(name + '-' + k, maps[k], colour)
        return t.outputs[0]
    if 'color' in maps:
        nt.links.new(tex('color', True), b.inputs['Base Color'])
    if 'orm' in maps:
        s = nt.nodes.new('ShaderNodeSeparateColor')
        nt.links.new(tex('orm', False), s.inputs[0])
        nt.links.new(s.outputs[1], b.inputs['Roughness'])
        nt.links.new(s.outputs[2], b.inputs['Metallic'])
    if 'normal' in maps:
        nm = nt.nodes.new('ShaderNodeNormalMap')
        nt.links.new(tex('normal', False), nm.inputs['Color'])
        nt.links.new(nm.outputs[0], b.inputs['Normal'])
    return m


def add(name, p, t, n, uv, mat, w, arm, moves=None, shade=None):
    face = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]])
    assert name == 'skin' or np.median((face * n[t[:, 0]]).sum(1)) > 0, name + ' is inside out'
    me = raw_mesh(p.astype(np.float32), t)
    me.name = name
    me.polygons.foreach_set('use_smooth', np.ones(len(t), bool))
    if uv is not None:
        me.uv_layers.new(name='UVMap').data.foreach_set('uv', uv[t.ravel()].astype(np.float32).ravel())
    if shade is not None:
        a = me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
        a.data.foreach_set('color', np.stack([shade, shade, shade, np.ones_like(shade)], 1).astype(np.float32).ravel())
    me.normals_split_custom_set_from_vertices(n.astype(np.float32).tolist())
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    me.materials.append(mat)
    if moves:
        ob.shape_key_add(name='Basis')
        for k, q in moves.items():
            key = ob.shape_key_add(name=k, from_mix=False)
            key.data.foreach_set('co', q.astype(np.float32).ravel())
            key.value = 0.0
    rigging.bind(ob, arm, rigging.limit(w.copy()))
    return ob


def shots(folder, only, eye, top):
    sc = bpy.context.scene
    sc.render.engine, sc.cycles.samples, sc.cycles.use_denoising = 'CYCLES', 14, True
    sc.render.resolution_x, sc.render.resolution_y, sc.view_settings.view_transform = 620, 760, 'AgX'
    w = sc.world or bpy.data.worlds.new('w')
    sc.world = w
    bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs[0].default_value, bg.inputs[1].default_value = (0.42, 0.47, 0.55, 1), 0.55
    c = Vector(eye) + Vector((0, 0, -0.018))

    def light(o, size, power, col):
        l = bpy.data.lights.new('l', 'AREA')
        l.size, l.energy, l.color = size, power, col
        ob = bpy.data.objects.new('l', l)
        ob.location = c + Vector(o)
        ob.rotation_euler = (c - ob.location).to_track_quat('-Z', 'Y').to_euler()
        sc.collection.objects.link(ob)
    light((-0.9, -1.2, 0.9), 0.5, 26, (1, 0.93, 0.84))
    light((1.2, -0.6, 0.1), 0.7, 5, (0.65, 0.78, 1))
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c'))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.clip_start = 0.01
    for k, (a, d, dz, lens) in {'front': (0, 1.1, 0, 105), 'three': (-35, 1.1, 0, 105), 'side': (-88, 1.1, 0, 105), 'eyes': (-12, 0.62, 0.020, 150), 'mouth': (14, 0.62, -0.045, 150)}.items():
        if k not in only:
            continue
        a, t = np.radians(a), c + Vector((0, 0, dz))
        cam.location = t + Vector((np.sin(a) * d, -np.cos(a) * d, 0))
        cam.rotation_euler = (t - cam.location).to_track_quat('-Z', 'Y').to_euler()
        cam.data.lens = lens
        sc.render.filepath = os.path.join(folder, k + '.png')
        bpy.ops.render.render(write_still=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', required=True)
    ap.add_argument('--tex', type=int, default=2048)
    ap.add_argument('--around', default=os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../src/assets/sera.glb'))   # the costume that shades her
    ap.add_argument('--shots')
    ap.add_argument('--views', default='front,three')
    ap.add_argument('--move', default='')                              # preview with this shape at full weight
    a = ap.parse_args(sys.argv[sys.argv.index('--') + 1:])
    os.makedirs(a.out, exist_ok=True)
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    rng = np.random.default_rng(11)
    P = plan()
    H = Head(P)
    raw = {'rest': H.raw(SHAPE)}
    for k, m in MOVES.items():
        raw[k] = H.raw({**SHAPE, **{c: SHAPE.get(c, 0) + w for c, w in m.items()}})
    Q = {k: H.local(V) for k, V in raw.items()}
    rest = Q['rest']
    ears, lipmask = H.d['ears'].astype(float), H.d['lips'].astype(float)
    whole = H.f('skin')
    sk, sf = smooth(rest, whole)
    tree = BVHTree.FromPolygons(sk.tolist(), sf.tolist())
    # what the hood leaves open: the front of the head without the ears
    keep = (rest[:, 1] > -0.034) & (rest[:, 2] > -0.226) & (rest[:, 2] < 0.112) & (ears < 0.3) & (np.abs(rest[:, 0]) < np.where(rest[:, 2] < -0.165, 0.042, np.where(rest[:, 2] < -0.105, 0.060, 0.085)))
    f = np.concatenate([whole, H.f('mouth')])
    f = f[keep[f].all(1)]
    f, patch = close(f, rest)
    Q = {k: np.concatenate([q] + [q[l].mean(0)[None] for l in patch]) for k, q in Q.items()}
    lipmask = np.concatenate([lipmask, np.zeros(len(patch))])
    rest = Q['rest']
    use = np.unique(f)
    new = np.full(len(rest), -1)
    new[use] = np.arange(len(use))
    f = new[f]
    state = {k: smooth(q[use], f)[0] for k, q in Q.items()}
    g = smooth(rest[use], f)[1]
    lips = smooth(np.stack([lipmask[use]] * 3, 1), f)[0][:, 0].clip(0, 1)
    p, t = state['rest'], tri(g)
    eyes = {s: (H.local(H.ball(raw['rest'], s)[0][None])[0], H.ball(raw['rest'], s)[1] * 0.1 * SCALE) for s in 'lr'}
    ipd = eyes['l'][0][0] - eyes['r'][0][0]
    front = p[(p[:, 1] > 0.0)]
    wide = lambda z: 2 * np.abs(front[np.abs(front[:, 2] - z) < 0.003][:, 0]).max()
    mid = p[(np.abs(p[:, 0]) < 0.004) & (p[:, 1] > 0.05)]
    chin = mid[(mid[:, 2] < -0.08)][:, 2].min()
    tip = p[np.argmax(np.where(np.abs(p[:, 0]) < 0.01, p[:, 1], -1))]
    seam = rest[np.intersect1d(H.f('mouth'), H.f('skin'))]
    seam = seam[np.argsort(seam[:, 0])]
    bins = np.linspace(seam[0, 0], seam[-1, 0], 15)
    meet = np.interp(bins, *(np.array([[seam[np.abs(seam[:, 0] - b) < 0.0026][:, i].mean() for b in bins] for i in (0, 2)])))
    grids = {(s, n): rows(H.f(f'{s}-eyelashes-{n}'), rest, eyes[s][0]) for s in 'lr' for n in '12'}
    seat = {'nose': tip, 'eye': np.abs(eyes['l'][0]) * v(1, 1, 1) + v(0, 0.010, 0), 'mouth': (bins, meet), 'hairline': hairline}
    say(f'pupils {ipd * 1000 / SCALE:.0f} mm, cheeks {wide(-0.03) * 1000 / SCALE:.0f}, eyes to chin {-chin * 1000 / SCALE:.0f}, nose tip {tip.round(3).tolist()}, mouth {meet[7]:.3f}, {(bins[-1] - bins[0]) * 1000 / SCALE:.0f} mm wide')
    n = normals(p, t)
    hairs, ht = lashes(H, Q, rng)
    # skin sheet; two flat patches at the top edge give the lashes and brow hairs their colour
    uv = 0.006 + flatten(p, g) * 0.972
    N = a.tex
    T, K, B = raster(uv[t], N)
    at = lambda q: np.einsum('ij,ij...->i...', B, q[t[K]]).astype(F)
    rim = np.concatenate([np.stack([np.interp(np.linspace(0, 1, 60), np.linspace(0, 1, r.shape[1]), rest[r[0], i]) for i in range(3)], 1) for r in grids.values()])
    from mathutils.kdtree import KDTree
    kd = KDTree(len(rim))
    for i, q in enumerate(rim):
        kd.insert(q, i)
    kd.balance()
    lid = np.array([kd.find(q)[2] for q in p])
    q = at(p)
    within = np.zeros(len(rest))
    within[np.setdiff1d(H.f('mouth'), H.f('skin'))] = 1
    within = smooth(np.stack([within[use]] * 3, 1), f)[0][:, 0].clip(0, 1)
    c, ro, h, shut = paint(q, at(n), at(lips), at(lid), ss(0.45, 0.90, at(within)), seat, rng)
    have = np.zeros(N * N, bool)
    have[T] = True

    def img(x, bg=0.0):
        out = np.full((N * N, x.shape[1]), bg, F)
        out[T] = x
        return grow(out.reshape(N, N, -1), have.reshape(N, N).copy())
    a3 = np.linalg.norm(np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]]), axis=1)
    U = uv[t]
    a2 = np.abs((U[:, 1, 0] - U[:, 0, 0]) * (U[:, 2, 1] - U[:, 0, 1]) - (U[:, 2, 0] - U[:, 0, 0]) * (U[:, 1, 1] - U[:, 0, 1])) * N * N
    mpt = np.sqrt(a3 / np.maximum(a2, 1e-9))[K].clip(2e-5, 0.002)
    hh = img(h[:, None])[..., 0]
    k = np.stack([-(np.roll(hh, -1, 1) - np.roll(hh, 1, 1)).ravel()[T] / (2 * mpt), -(np.roll(hh, -1, 0) - np.roll(hh, 1, 0)).ravel()[T] / (2 * mpt), np.ones(len(T))], 1).clip(-1.2, 1.2)
    k /= np.linalg.norm(k, axis=1, keepdims=True)
    # how much of the sky each point sees: eye hollows, beside the nose, under the lip; and past the hood
    wear = costume(a.around)

    def hood(q, m, w, rays=28):
        g = Part(H.world(q), t, 'x', w=w.copy())
        own = plan()
        proportions.apply(own, sera_dress.SPEC, [g])
        return sky(g.p * own.k, None, m * v(1, -1, 1), wear, rays, 0.30)
    occ = at(sky(p, t, n, tree) * (0.25 + 0.75 * hood(p, n, rigging.rigid(len(p), 'head'))))
    maps = {'color': img(srgb(c)), 'orm': img(np.stack([0.3 + 0.7 * occ * shut, ro, np.zeros(len(T))], 1), 1.0), 'normal': img(k * 0.5 + 0.5, 0.5)}
    b0 = int(N * 0.985)
    maps['color'][b0:, :N // 2], maps['color'][b0:, N // 2:] = srgb(LASH[None].astype(F))[0], srgb((BROW * 0.72 + SKIN * 0.28)[None].astype(F))[0]
    maps['orm'][b0:], maps['normal'][b0:] = (1, 0.55, 0), (0.5, 0.5, 1)
    say(f'sky seen past the costume: {hood(p[::40], n[::40], rigging.rigid(len(p[::40]), "head")).mean():.2f}')
    say(f'painted {np.median(mpt) * 1000:.3f} mm per texel, {have.mean() * 100:.0f}% of the sheet')
    # single brow hairs over the painted ones
    m = 105
    root, tips = [], []
    for s in (1, -1):
        u, w = rng.beta(1.25, 1.5, m), rng.uniform(-0.85, 0.75, m)
        x = BROW_X[0] + u * (BROW_X[-1] - BROW_X[0])
        half = 0.0040 * ss(-0.10, 0.18, u) * ss(1.08, 0.45, u) + 0.0008
        z = np.interp(x, BROW_X, BROW_Z) + w * half
        lean = 1.25 - 1.05 * ss(0.0, 0.55, u) - 0.30 * ss(0.5, 1.0, u) - 0.25 * np.sign(w) * ss(0.15, 0.6, u) + rng.normal(0, 0.12, m)
        L = rng.uniform(0.0045, 0.0075, m) * (1 - 0.35 * u)
        root.append(np.stack([s * x, z], 1))
        tips.append(np.stack([s * (x + np.cos(lean) * L), z + np.sin(lean) * L], 1))
    root, tips = np.concatenate(root), np.concatenate(tips)
    line = []
    for r, lift in ((0, 0.0), (0.5, 0.0007), (1.0, 0.0006)):
        c2 = root + (tips - root) * r
        row = []
        for x, z in c2:
            hit = tree.ray_cast(Vector((x, 0.3, z)), Vector((0, -1, 0)))
            row.append(np.array(hit[0]) + np.array(hit[1]) * (lift + 0.0001))
        line.append(row)
    path = np.array(line).transpose(1, 0, 2)
    d = path[:, 2] - path[:, 0]
    side = np.cross(d, v(0, 1, 0))
    side /= np.linalg.norm(side, axis=1, keepdims=True)
    bp, bt = ribbons(path, np.full(len(path), 0.00022), side)
    # bones: everything on the head; the throat bends with the neck
    neck = lambda q: _mix(q, 'head', 'neck', (ss(-0.105, -0.165, q[:, 2]) * ss(0.075, 0.030, q[:, 1])).astype(F))
    W0 = np.concatenate([neck(p), rigging.rigid(len(hairs['rest']) + len(bp), 'head')])
    st = {k: np.concatenate([state[k], hairs[k], bp]) for k in Q}
    allT = np.concatenate([t, ht + len(p), bt + len(p) + len(hairs['rest'])])
    up = lambda q, c0: (lambda e: e / np.linalg.norm(e, axis=1, keepdims=True))(q - c0)
    lashn = up(hairs['rest'], v(0, 0.02, 0.0))
    allN = np.concatenate([n, lashn, up(bp, v(0, 0.0, 0.0))])
    allU = np.concatenate([uv, np.tile([0.25, 0.9935], (len(hairs['rest']), 1)), np.tile([0.75, 0.9935], (len(bp), 1))])
    E = {k: [] for k in ('p', 't', 'n', 'uv', 's')}
    G = {k: [] for k in ('p', 't', 'n', 'uv', 's')}
    for s in 'lr':
        q0, r = eyes[s]
        upper, lower = rest[grids[(s, '2')][0]], rest[grids[(s, '1')][0]]
        x = np.abs(upper[:, 0])
        o = np.argsort(x)
        fine = lambda L: np.stack([np.interp(np.linspace(0, 1, 40), np.linspace(0, 1, len(L)), L[:, i]) for i in range(3)], 1)
        lids = {'up': fine(upper), 'low': fine(lower), 'line': (x[o], upper[o, 2])}
        for bag, wet in ((E, False), (G, True)):
            pp, tt, nn, uu, ss_ = ball(q0, r, lids, wet)
            base = sum(len(x) for x in bag['p'])
            for key, val in (('p', pp), ('t', tt + base), ('n', nn), ('uv', uu), ('s', ss_)):
                bag[key].append(val)
        # the line of tears where the lower lid meets the eye
        L = fine(lower)[2:-2]
        out = up(L, q0)
        tan = np.gradient(L, axis=0)
        tan /= np.linalg.norm(tan, axis=1, keepdims=True)
        riser = np.cross(tan, out)
        riser *= np.sign(riser[:, 2:3])
        ring = []
        for ang in np.linspace(-0.2, np.pi + 0.2, 6):
            ring.append(L + out * (np.sin(ang) * 0.00042 + 0.00005) + riser * (0.00020 + np.cos(ang) * 0.00055))
        R = np.array(ring)
        m2 = R.shape[1]
        i = (np.arange(5)[:, None] * m2 + np.arange(m2 - 1)[None]).ravel()
        ff = np.stack([i, i + m2, i + m2 + 1, i + 1], 1)
        pr = R.reshape(-1, 3)
        nr = normals(pr, tri(ff))
        if (nr * np.tile(out, (6, 1))).sum() < 0:
            ff, nr = ff[:, ::-1], -nr
        base = sum(len(x) for x in G['p'])
        fade = np.tile(np.sin(np.linspace(0, np.pi, m2)) ** 0.5, 6)
        for key, val in (('p', pr), ('t', tri(ff) + base), ('n', nr), ('uv', np.zeros((len(pr), 2))), ('s', fade * 0.55)):
            G[key].append(val)
    tf = np.unique(H.f('upper-teeth'))
    id_ = np.full(len(rest), -1)
    id_[tf] = np.arange(len(tf))
    tq, tt = rest[tf] + (0, 0.0022, -0.0022), tri(id_[H.f('upper-teeth')])
    tn = normals(tq, tt)
    base = sum(len(x) for x in E['p'])
    lit = 0.05 + 0.33 * ss(0.030, 0.004, np.abs(tq[:, 0])) * ss(tq[:, 1].min(), tq[:, 1].max(), tq[:, 1])
    for key, val in (('p', tq), ('t', tt + base), ('n', tn), ('uv', np.tile([0.665, 0.5], (len(tq), 1))), ('s', lit)):
        E[key].append(val)
    say(f'teeth {tq.min(0).round(4).tolist()} .. {tq.max(0).round(4).tolist()}; lips at {seat["mouth"][1][7]:.4f}')
    E, G = ({k: np.concatenate(x) for k, x in b.items()} for b in (E, G))
    C = {k: [] for k in ('p', 't', 'n', 'uv')}
    for path, w, cell, span in locks(H, tree, rng):
        got = lock_mesh(tree, path, w, cell, span)
        base = sum(len(x) for x in C['p'])
        for key, val in zip(('p', 't', 'n', 'uv'), got):
            C[key].append(val + base if key == 't' else val)
    C = {k: np.concatenate(x) for k, x in C.items()}
    # into Sera's space, with her proportions
    head = lambda q: rigging.rigid(len(q), 'head')
    parts = {'skin:' + k: Part(H.world(q), allT, 'skin', w=W0.copy()) for k, q in st.items()}
    parts.update({'eye': Part(H.world(E['p']), E['t'], 'eye', w=head(E['p'])), 'wet': Part(H.world(G['p']), G['t'], 'wet', w=head(G['p'])),
                  'hair': Part(H.world(C['p']), C['t'], 'hair', w=_mix(C['p'], 'head', 'chest', (0.85 * ss(-0.085, -0.165, C['p'][:, 2])).astype(F)))})
    proportions.apply(P, sera_dress.SPEC, list(parts.values()))
    turn = lambda q: q * v(1, -1, 1)                                                                  # normals: forward is -y there
    flip = lambda t: t[:, ::-1]                                                                       # and that mirrors the winding
    used = set(rigging.BODY) | {l + s for s in 'LR' for l in rigging.LIMB} | {'neck', 'head', 'chest'}
    for b in list(used):
        while b:
            used.add(b)
            b = rigging.PARENT.get(b)
    arm = rigging.build_armature(P, used)
    s = parts['skin:rest']
    obs = [add('skin', s.p, flip(allT), turn(allN), allU, material('skin', maps), s.w, arm, {k: parts['skin:' + k].p for k in MOVES}),
           add('eye', parts['eye'].p, flip(E['t']), turn(E['n']), E['uv'], material('eye', {'color': srgb(iris(512))}, rough=0.55), parts['eye'].w, arm, shade=E['s']),
           add('wet', parts['wet'].p, flip(G['t']), turn(G['n']), None, material('wet', {}, rough=0.05, clear=True), parts['wet'].w, arm, shade=G['s']),
           add('hair', parts['hair'].p, flip(C['t']), turn(C['n']), C['uv'], material('hair', lock_sheet(1024)), parts['hair'].w, arm, shade=0.22 + 0.78 * hood(C['p'], C['n'], head(C['p']), 16))]
    arm.scale = (P.k,) * 3
    bpy.context.view_layer.update()
    glb = os.path.join(a.out, 'face.glb')
    bpy.ops.export_scene.gltf(filepath=glb, export_format='GLB', export_animations=False, export_yup=True, export_def_bones=False, export_image_format='JPEG', export_jpeg_quality=90, export_morph_normal=False, export_vertex_color='ACTIVE', export_all_vertex_colors=True)
    say('exported', round(os.path.getsize(glb) / 1e6, 2), 'MB', {o.name: len(o.data.polygons) for o in obs})
    if a.shots:
        os.makedirs(a.shots, exist_ok=True)
        if a.move:
            obs[0].data.shape_keys.key_blocks[a.move].value = 1.0
        preview(obs)
        shots(a.shots, a.views.split(','), np.array(H.world(v(0, 0.06, -0.02))[0]) * P.k + v(0, 0, (parts['eye'].p[:, 2].mean() - H.world(E['p'])[:, 2].mean()) * P.k), 0)


def preview(obs):
    """What only the game's shaders do: soft skin, cut hair, shaded eyes, clear cornea."""
    for o in obs:
        m = o.data.materials[0]
        nt = m.node_tree
        b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
        if o.name == 'skin':
            b.inputs['Subsurface Weight'].default_value, b.inputs['Subsurface Scale'].default_value = 0.8, 0.003
            b.inputs['Subsurface Radius'].default_value = (1, 0.35, 0.2)
        elif o.name == 'hair':
            sep = next(n for n in nt.nodes if n.type == 'SEPARATE_COLOR')
            nt.links.new(sep.outputs[0], b.inputs['Alpha'])
        elif o.name in ('eye', 'wet'):
            at = nt.nodes.new('ShaderNodeVertexColor')
            at.layer_name = 'Color'
            if o.name == 'eye':
                mix = nt.nodes.new('ShaderNodeMix')
                mix.data_type, mix.blend_type = 'RGBA', 'MULTIPLY'
                mix.inputs[0].default_value = 1
                nt.links.new(next(n for n in nt.nodes if n.type == 'TEX_IMAGE').outputs[0], mix.inputs[6])
                nt.links.new(at.outputs[0], mix.inputs[7])
                nt.links.new(mix.outputs[2], b.inputs['Base Color'])
                b.inputs['Specular IOR Level'].default_value = 0
            else:
                out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
                gl, tr, ad = nt.nodes.new('ShaderNodeBsdfGlossy'), nt.nodes.new('ShaderNodeBsdfTransparent'), nt.nodes.new('ShaderNodeMixShader')
                gl.inputs['Roughness'].default_value = 0.06
                ad.inputs[0].default_value = 0.05
                nt.links.new(tr.outputs[0], ad.inputs[1])
                nt.links.new(gl.outputs[0], ad.inputs[2])
                nt.links.new(ad.outputs[0], out.inputs[0])
                o.visible_shadow = False


main()
