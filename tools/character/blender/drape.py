"""Clothes that are cut, hung and left to fall.

Folds drawn with sine waves look like modelled clay: they all have one width, and none of them knows where the cloth is
held. Here a garment is a pattern, a grid of threads (columns round the body, rows from collar to hem). It starts on a
simple surface, is cut larger than that surface, and falls over whatever lies below it in Blender's cloth solver.

The game mesh takes every second or third thread of the fallen grid. What only the fine grid can show goes into the
normal map: eclipse_paint reads `fine` and `pat`. `rest` keeps the point of the starting surface, so paint, embroidery
and torn edges can be described there and stay on the cloth however it falls. `flat` is the pattern itself and becomes
the layout of the texture: one piece, no seams.
"""
import hashlib
import os

import bpy
import numpy as np

from meshkit import Part
from sdf import F, length

CACHE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '__pycache__')     # falling takes longer than the rest of the build; the same cloth is not hung twice


# ------------------------------------------------------------------------------- patterns
def envelope(f, angles, zs, c=(0.0, 0.02), far=0.62, step=0.004):
    """Outermost radius of f <= 0 round the axis c, for every angle (0 = front, growing to +x; one per thread, or one per thread and height)."""
    r = np.arange(far, 0.01, -step)
    A = np.broadcast_to(np.asarray(angles)[:, None], (len(angles), len(zs))) if np.ndim(angles) == 1 else angles
    out = np.full(A.shape, 0.02)
    for j, z in enumerate(zs):
        dx, dy = np.sin(A[:, j]), -np.cos(A[:, j])
        p = np.stack([c[0] + np.outer(dx, r), c[1] + np.outer(dy, r), np.full((len(A), len(r)), z)], 2).reshape(-1, 3).astype(F)
        d = f(p).reshape(len(A), len(r))
        k = np.argmax(d <= 0, 1)
        i = np.arange(len(A))
        a, b = d[i, np.maximum(k - 1, 0)], d[i, k]
        out[:, j] = np.where((d <= 0).any(1), r[k] + step * np.where(k > 0, b / np.minimum(b - a, -1e-6), 0), 0.02)
    return out


def ring(angles, r, zs, c=(0.0, 0.02)):
    """Points at radius r[angle, height]."""
    A = np.asarray(angles)[:, None] if np.ndim(angles) == 1 else angles
    return np.stack([c[0] + np.sin(A) * r, c[1] - np.cos(A) * r, np.broadcast_to(zs, r.shape)], 2)


def resample(P, m, at=None):
    """The same threads with m points each, evenly spaced along the thread (or at the given 0..1)."""
    out = np.empty((len(P), m, 3))
    for i, q in enumerate(P):
        s = np.concatenate([[0], np.cumsum(length(np.diff(q, axis=0)))])
        t = (np.linspace(0, 1, m) if at is None else at) * s[-1]
        out[i] = np.stack([np.interp(t, s, q[:, k]) for k in range(3)], 1)
    return out


def bell(around, down, n, closed=False):
    """True size of a cloth whose rows are around[j] long and lie down[j] below the first one: a cone, which can be laid flat."""
    around, down = np.asarray(around, float), np.asarray(down, float)
    r = around / (2 * np.pi)
    dz = np.sqrt(np.maximum(np.diff(down) ** 2 - np.diff(r) ** 2, (0.25 * np.diff(down)) ** 2))
    z = -np.concatenate([[0], np.cumsum(dz)])
    a = np.arange(n) * 2 * np.pi / (n if closed else n - 1)
    return np.stack([np.outer(np.sin(a), r), -np.outer(np.cos(a), r), np.broadcast_to(z, (n, len(r)))], 2)


def flat(P, closed=False):
    """Where each point of the grid lies on the cutting table: a sector whose rows and threads have their true mean length."""
    Q = np.concatenate([P, P[:1]]) if closed else P
    around = length((np.diff(Q, axis=0)).reshape(-1, 3)).reshape(len(Q) - 1, -1).sum(0)
    down = np.concatenate([[0], np.cumsum(length(np.diff(P, axis=1).reshape(-1, 3)).reshape(len(P), -1).mean(0))])
    k = np.polyfit(down, around, 1)
    u = np.linspace(-0.5, 0.5, len(Q))[:, None]
    if k[0] < 0.05:
        return np.stack([u * around[None], np.broadcast_to(-down, (len(Q), len(down)))], 2)
    r = np.maximum(k[1] / k[0], 0.0) + down
    return np.stack([np.sin(u * k[0]) * r, -np.cos(u * k[0]) * r], 2)


# ------------------------------------------------------------------------------- falling
def _quads(n, m, closed):
    i, j = np.meshgrid(np.arange(n if closed else n - 1), np.arange(m - 1), indexing='ij')
    a, b = (i * m + j).ravel(), (((i + 1) % n) * m + j).ravel()
    return np.stack([a, a + 1, b + 1, b], 1)


def solid(P, closed=False):
    """A fallen cloth as something the next one can lie on."""
    n, m = P.shape[:2]
    q = _quads(n, m, closed)
    return P.reshape(-1, 3).astype(F), np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])


def _object(name, p, f):
    me, k = bpy.data.meshes.new(name), f.shape[1]
    me.vertices.add(len(p))
    me.vertices.foreach_set('co', np.asarray(p, np.float32).ravel())
    me.loops.add(f.size)
    me.loops.foreach_set('vertex_index', np.asarray(f, np.int32).ravel())
    me.polygons.add(len(f))
    me.polygons.foreach_set('loop_start', np.arange(0, f.size, k, dtype=np.int32))
    me.update(calc_edges=True)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def fall(S, cut, pin, under, closed=False, down=(0, 0, -1), frames=60, gap=0.004, mass=0.30, bend=0.5, stretch=22.0, air=1.5, quality=6, own=False, name='cloth'):
    """Let the grid S fall. cut: its true size; pin: 1 where it is held (same grid); under: [(points, triangles)] to lie on."""
    n, m = S.shape[:2]
    key = hashlib.sha1()
    for a in [S, cut, pin, np.array([closed, *down, frames, gap, mass, bend, stretch, air, quality, own, 2])] + [x for u in under for x in u]:
        key.update(np.ascontiguousarray(np.round(np.asarray(a, np.float64), 5)).tobytes())
    path = os.path.join(CACHE, f'drape-{name}-{key.hexdigest()[:16]}.npy')
    if os.path.exists(path):
        return np.load(path)
    sc, made = bpy.context.scene, []
    for i, (q, g) in enumerate(under):
        o = _object(f'under{i}', q, np.asarray(g))
        o.modifiers.new('c', 'COLLISION')
        o.collision.thickness_outer, o.collision.thickness_inner, o.collision.cloth_friction = gap, 0.02, 10
        made.append(o)
    ob = _object('cloth', S.reshape(-1, 3), _quads(n, m, closed))
    made.append(ob)
    ob.shape_key_add(name='start')
    kb = ob.shape_key_add(name='cut')
    kb.data.foreach_set('co', np.asarray(cut, np.float32).ravel())
    kb.value = 0                                                    # it tells the solver the true lengths, and must not move the start
    g, w = ob.vertex_groups.new(name='pin'), np.round(np.clip(pin, 0, 1), 2).ravel()
    for k in np.unique(w[w > 0]):
        g.add(np.flatnonzero(w == k).tolist(), float(k), 'REPLACE')
    d = ob.modifiers.new('cloth', 'CLOTH')
    s, c = d.settings, d.collision_settings
    s.quality, s.mass, s.air_damping = quality, mass, air
    s.tension_stiffness = s.compression_stiffness = stretch
    s.shear_stiffness, s.bending_stiffness = stretch * 0.3, bend
    s.tension_damping = s.compression_damping = 12
    s.shear_damping, s.bending_damping = 8, 0.8
    s.vertex_group_mass, s.pin_stiffness = 'pin', 2.0
    s.rest_shape_key = kb
    c.use_collision, c.collision_quality, c.distance_min = True, 3, gap
    c.use_self_collision, c.self_distance_min = own, 0.004
    old = tuple(sc.gravity)
    sc.gravity = tuple(9.81 * x for x in down)
    d.point_cache.frame_start, d.point_cache.frame_end = 1, frames
    for k in range(1, frames + 1):
        sc.frame_set(k)
    e = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    out = np.empty(n * m * 3, np.float32)
    e.data.vertices.foreach_get('co', out)
    out = out.reshape(n, m, 3)
    sc.frame_set(1)
    sc.gravity = old
    for o in made:
        me = o.data
        bpy.data.objects.remove(o)
        bpy.data.meshes.remove(me)
    if not np.isfinite(out).all():
        raise SystemExit(f'{name} flew apart')
    os.makedirs(CACHE, exist_ok=True)
    np.save(path, out)
    return out


def grid_normals(P, closed=False, flip=False):
    Q = np.concatenate([P[-1:], P, P[:1]]) if closed else np.concatenate([2 * P[:1] - P[1:2], P, 2 * P[-1:] - P[-2:-1]])
    du = Q[2:] - Q[:-2]
    dv = np.concatenate([P[:, 1:2] - P[:, :1], P[:, 2:] - P[:, :-2], P[:, -1:] - P[:, -2:-1]], 1)
    n = np.cross(dv, du) * (-1 if flip else 1)
    return n / np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-9)


def soften(P, closed=False, k=1):
    """Take the jitter of single threads out of a fallen grid; collar and hem stay."""
    for _ in range(k):
        Q = np.concatenate([P[-1:], P, P[:1]]) if closed else np.concatenate([P[:1], P, P[-1:]])
        P = 0.5 * P + 0.25 * (Q[2:] + Q[:-2])
        P[:, 1:-1] = 0.5 * P[:, 1:-1] + 0.25 * (P[:, 2:] + P[:, :-2])
    return P


def sew(P, S, cols, rows, mask, weights, closed=False, flip=False):
    """The game mesh of a fallen grid P that started as S: cols x rows cells, without those that lie wholly outside `mask`."""
    n, m = P.shape[:2]
    iu = np.round(np.linspace(0, n if closed else n - 1, cols + 1)).astype(int)
    iv = np.round(np.linspace(0, 1, rows + 1) * (m - 1)).astype(int) if np.isscalar(rows) else np.asarray(rows)
    wrap = iu % n
    N = grid_normals(P, closed, flip)
    p, r, nn = (a[wrap][:, iv].reshape(-1, 3).astype(F) for a in (P, S, N))
    pat = np.stack(np.meshgrid(iu, iv, indexing='ij'), 2).reshape(-1, 2).astype(F)
    lay = flat(S, closed)[iu][:, iv].reshape(-1, 2).astype(F)
    out = np.asarray(mask(S.reshape(-1, 3).astype(F))).reshape(n, m) > 0
    k = len(iv)
    f = []
    for a in range(len(iu) - 1):
        col = out[np.arange(iu[a], iu[a + 1] + 1) % n]
        for b in range(k - 1):
            if not col[:, iv[b]:iv[b + 1] + 1].all():
                i = a * k + b
                q = [i, i + 1, i + k + 1, i + k]
                f.append(q[::-1] if flip else q)
    f = np.array(f)
    use = np.unique(f)
    back = np.full(len(p), -1)
    back[use] = np.arange(len(use))
    # split every cell along its shorter diagonal, so that a ridge is not sawn into teeth
    g, x = back[f], p[use]
    short = length(x[g[:, 0]] - x[g[:, 2]]) <= length(x[g[:, 1]] - x[g[:, 3]])
    t = np.concatenate([np.where(short[:, None], g[:, [0, 1, 2]], g[:, [0, 1, 3]]), np.where(short[:, None], g[:, [0, 2, 3]], g[:, [1, 2, 3]])])
    q = Part(x, t, 'armor', (1, 1, 1), n=nn[use])
    q.rest, q.pat, q.flat = r[use], pat[use], lay[use]
    q.fine = (P.astype(F), N.astype(F), closed)
    q.p0, q.n0, q.cutout = q.p.copy(), q.n.copy(), True
    q.w = weights(q.rest, q.p)
    return q


def lift(S, by, closed=False, flip=False):
    """The same cloth held `by` (per row) off its surface, clear of whatever stands out below; it is let go from there."""
    return S + grid_normals(S, closed, flip) * np.asarray(by)[None, :, None]


def ripple(S, folds, closed=False, seed=0, flip=False):
    """More cloth than the shape needs, laid in folds. folds: [(depth per row, how many)]. The folds stand outside the shape, never two alike."""
    rng, n = np.random.default_rng(seed), len(S)
    N, u = grid_normals(S, closed, flip), np.arange(n) / (n if closed else n - 1)
    out = S.copy()
    for depth, count in folds:
        turn = 2 * np.pi * u
        a = turn * count
        for k in (1, 2, 3, 5):                                       # whole numbers of waves, so that a closed cloth meets itself
            a = a + rng.uniform(0.25, 0.75) * count / 8 / k * np.sin(k * turn + rng.uniform(0, 6.28))
        size = 1 + 0.30 * np.sin(3 * turn + rng.uniform(0, 6.28)) + 0.22 * np.sin(7 * turn + rng.uniform(0, 6.28))
        out = out + N * (np.asarray(depth)[None] * (size * (1 + np.sin(a)))[:, None])[..., None]
    return out


def cowl(shape, c, n, m):
    """A hood: threads from the crown to the shoulders, columns from one edge of the opening round the back to the other, seen from c inside the head.
    shape: its smooth surface, the edge that frames the face (> 0 where there is no cloth) and the hem (> 0 below it)."""
    f, edge, low = shape
    r = np.arange(0.03, 0.42, 0.003)

    def cast(a, e):                                                 # from inside the head outwards, to where the cloth is
        d = np.stack([np.sin(a) * np.cos(e), -np.cos(a) * np.cos(e), np.sin(e)], -1)
        k = f((c + d[..., None, :] * r[:, None]).reshape(-1, 3).astype(F)).reshape(*a.shape, len(r))
        i = np.maximum(np.argmax(np.concatenate([k[..., :-1], np.ones_like(k[..., :1])], -1) > 0, -1), 1)[..., None]
        x, y = np.take_along_axis(k, i - 1, -1), np.take_along_axis(k, i, -1)
        return c + d * (r[i] - 0.003 * np.clip(y / np.maximum(y - x, 1e-6), 0, 1))
    el = np.radians(np.linspace(89.4, -64, 90))
    scan = np.linspace(0.004, 1.9, 220)
    A_, E_ = np.meshgrid(scan, el)
    open_ = edge(cast(A_, E_).reshape(-1, 3).astype(F)).reshape(A_.shape) > 0
    a0 = np.where(open_.any(1), scan[len(scan) - 1 - np.argmax(open_[:, ::-1], 1)], 0.004)
    for _ in range(3):
        a0 = np.concatenate([a0[:1], 0.25 * a0[:-2] + 0.5 * a0[1:-1] + 0.25 * a0[2:], a0[-1:]])
    u = np.linspace(0, 1, n)[:, None]
    Q = cast(a0 + u * (2 * np.pi - 2 * a0), np.broadcast_to(el, (n, len(el))))
    ends = [max(np.argmax(np.append(low(q.astype(F)) > 0.004, True)), 30) + 1 for q in Q]
    ends = np.convolve(np.pad(np.array(ends, float), 4, mode='edge'), np.ones(9) / 9, 'valid')               # an even hem
    k = np.arange(len(el))
    Q = [np.stack([np.interp(np.linspace(0, e - 1, 90), k, q[:, i]) for i in range(3)], 1) for q, e in zip(Q, ends)]
    return resample(Q, m)


def rows_with(k, rows, m):
    """Which of m threads the game mesh keeps: `rows` + 1 of them, evenly spread, with thread k among them."""
    iv = np.round(np.linspace(0, m - 1, rows + 1)).astype(int)
    iv[np.argmin(abs(iv - k))] = k
    return iv


def strip(path, across, width, sag=0.0, name=''):
    """A band or a lock of hair along `path`: three threads wide. `pat` runs -1..1 across and 0..1 along, for the painter."""
    path, width = np.asarray(path, float), np.broadcast_to(width, len(path))
    t = np.gradient(path, axis=0)
    t /= np.linalg.norm(t, axis=1, keepdims=True)
    a = np.broadcast_to(np.asarray(across, float), path.shape)
    a = a - t * (a * t).sum(1, keepdims=True)
    a = a / np.maximum(np.linalg.norm(a, axis=1, keepdims=True), 1e-9)
    n = np.cross(t, a)
    G = np.stack([path + a * (k * width / 2)[:, None] - n * (sag * abs(k) * width)[:, None] for k in (-1, 0, 1)])
    m = len(path)
    f = _quads(3, m, False)
    N = grid_normals(G).reshape(-1, 3)
    q = Part(G.reshape(-1, 3).astype(F), np.concatenate([f[:, [0, 1, 2]], f[:, [0, 2, 3]]]), 'armor', (1, 1, 1), n=N.astype(F))
    s = np.concatenate([[0], np.cumsum(length(np.diff(path, axis=0)))])
    q.pat = np.stack([np.repeat([-1.0, 0, 1], m), np.tile(s / s[-1], 3)], 1).astype(F)
    q.flat = np.stack([np.concatenate([k * width / 2 for k in (-1, 0, 1)]), np.tile(-s, 3)], 1).astype(F)
    q.cutout = True
    return q
