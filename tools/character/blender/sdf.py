"""Implicit-surface sculpting kernel (numpy only).

Anatomy is described as signed distance fields that melt into each other, then meshed with
surface nets and projected back on to the exact surface. Points are (N, 3) float32 arrays in
Blender space: X = character's left, -Y = forward, Z = up. Metres.
"""
from concurrent.futures import ThreadPoolExecutor
import os
import numpy as np

F = np.float32
CORES = max(1, (os.cpu_count() or 2))
_pool = ThreadPoolExecutor(CORES)


def par(f, p, chunk=24_000):
    """Evaluate a field in cache-sized chunks on every core (numpy releases the GIL)."""
    if len(p) <= chunk:
        return f(p)
    return np.concatenate(list(_pool.map(f, [p[i:i + chunk] for i in range(0, len(p), chunk)])))


def v(*a):
    return np.array(a, F)


def length(a):
    return np.sqrt(np.einsum('...i,...i->...', a, a))


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# ---- primitives -------------------------------------------------------------------------
def ellipsoid(p, c, r, rot=None):
    q = p - v(*c)
    if rot is not None:
        q = q @ rot
    r = v(*r)
    k0 = length(q / r)
    k1 = length(q / (r * r))
    return k0 * (k0 - 1) / np.maximum(k1, 1e-6)


def capsule(p, a, b, ra, rb=None):
    """Capsule with linearly varying radius."""
    a, b = v(*a), v(*b)
    rb = ra if rb is None else rb
    ab = b - a
    t = np.clip(((p - a) @ ab) / max(float(ab @ ab), 1e-12), 0, 1)
    return length(p - a - t[:, None] * ab) - (ra + (rb - ra) * t)


def chain(p, pts, radii, k=0.0):
    d = None
    for i in range(len(pts) - 1):
        e = capsule(p, pts[i], pts[i + 1], radii[i], radii[i + 1])
        d = e if d is None else (smin(d, e, k) if k else np.minimum(d, e))
    return d


def box(p, c, h, r=0.0, rot=None):
    q = p - v(*c)
    if rot is not None:
        q = q @ rot
    q = np.abs(q) - (v(*h) - r)
    return length(np.maximum(q, 0)) + np.minimum(q.max(1), 0) - r


# ---- blending ---------------------------------------------------------------------------
def smin(a, b, k):
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k * 0.25


def smax(a, b, k):
    return -smin(-a, -b, k)


def carve(a, b, k):
    return smax(a, -b, k)


def mirror(p):
    q = p.copy()
    q[:, 0] = np.abs(q[:, 0])
    return q


# ---- rotations (row-vector convention: world = local @ R.T, local = world @ R) ----------
def rot(axis, ang):
    c, s = np.cos(ang), np.sin(ang)
    m = {'x': [[1, 0, 0], [0, c, -s], [0, s, c]], 'y': [[c, 0, s], [0, 1, 0], [-s, 0, c]], 'z': [[c, -s, 0], [s, c, 0], [0, 0, 1]]}[axis]
    return np.array(m, F)


# ---- noise ------------------------------------------------------------------------------
def vnoise(p, seed=0):
    """Trilinear value noise in [-1, 1]."""
    i = np.floor(p).astype(np.int64)
    f = (p - i).astype(F)
    f = f * f * (3 - 2 * f)

    def h(dx, dy, dz):
        n = (i[:, 0] + dx) * 374761393 + (i[:, 1] + dy) * 668265263 + (i[:, 2] + dz) * 2147483647 + seed * 974711
        n = (n ^ (n >> 13)) * 1274126177
        return (((n ^ (n >> 16)) & 0xffff) / 32767.5 - 1).astype(F)

    x, y, z = f[:, 0], f[:, 1], f[:, 2]
    a = h(0, 0, 0) * (1 - x) + h(1, 0, 0) * x
    b = h(0, 1, 0) * (1 - x) + h(1, 1, 0) * x
    c = h(0, 0, 1) * (1 - x) + h(1, 0, 1) * x
    d = h(0, 1, 1) * (1 - x) + h(1, 1, 1) * x
    return (a * (1 - y) + b * y) * (1 - z) + (c * (1 - y) + d * y) * z


def fbm(p, octaves=3, seed=0):
    s, a, t = 0, 0.5, 0
    for o in range(octaves):
        s = s + a * vnoise(p * (2.03 ** o), seed + o)
        t += a
        a *= 0.5
    return s / t


# ---- field queries ----------------------------------------------------------------------
def gradient(f, p, e=0.0012):
    g = np.empty_like(p)
    for i in range(3):
        d = np.zeros(3, F)
        d[i] = e
        g[:, i] = par(f, p + d) - par(f, p - d)
    return g / np.maximum(length(g)[:, None], 1e-9)


def project(f, p, steps=3, relax=0.9, limit=0.01, e=0.0008):
    """Newton steps on to f == 0; one-sided gradients reuse the value already in hand."""
    for _ in range(steps):
        d = par(f, p)
        g = np.stack([par(f, p + v(*(np.eye(3)[i] * e))) - d for i in range(3)], 1)
        g /= np.maximum(length(g)[:, None], 1e-9)
        p = p - g * (np.clip(d, -limit, limit) * relax)[:, None]
    return p


def occlusion(f, p, n, reach=0.06, steps=5):
    """Cheap ambient occlusion straight from the distance field: 1 open, 0 buried."""
    o, w = 0, 0
    for i in range(1, steps + 1):
        h = reach * (i / steps) ** 1.5
        k = 0.75 ** i
        o = o + k * np.clip((h - par(f, p + n * h)) / h, 0, 1)
        w += k
    return 1 - o / w


# ---- meshing ----------------------------------------------------------------------------
def surface_nets(f, lo, hi, h, chunk=400_000):
    """Mesh f == 0 inside the box. Returns (verts, quads) wound outwards."""
    lo, hi = np.array(lo, F), np.array(hi, F)
    n = np.ceil((hi - lo) / h).astype(int) + 1
    ax = [lo[i] + np.arange(n[i], dtype=F) * h for i in range(3)]
    # Coarse pass: only evaluate fine samples near the surface.
    D = np.full(n, 1.0, F)
    s = 4
    ci = [np.arange(0, n[i] + s, s).clip(max=n[i] - 1) for i in range(3)]
    ci = [np.unique(c) for c in ci]
    cp = np.stack(np.meshgrid(*[ax[i][ci[i]] for i in range(3)], indexing='ij'), -1).reshape(-1, 3)
    cd = par(f, cp).reshape([len(c) for c in ci])
    near = [np.clip(np.searchsorted(ci[i], np.arange(n[i])), 0, len(ci[i]) - 1) for i in range(3)]
    D[:] = cd[np.ix_(*near)]
    todo = np.argwhere(np.abs(D) < h * s * 2.0)
    for i in range(0, len(todo), chunk):
        t = todo[i:i + chunk]
        D[t[:, 0], t[:, 1], t[:, 2]] = par(f, lo + t.astype(F) * h)
    inside = D < 0
    c = [slice(None, -1), slice(1, None)]
    cnt = sum(inside[c[a], c[b], c[g]].astype(np.int8) for a in (0, 1) for b in (0, 1) for g in (0, 1))
    cells = np.argwhere((cnt > 0) & (cnt < 8))
    idx = np.full(cnt.shape, -1, np.int64)
    idx[tuple(cells.T)] = np.arange(len(cells))
    acc, num = np.zeros((len(cells), 3), F), np.zeros(len(cells), F)
    corners = [(a, b, g) for a in (0, 1) for b in (0, 1) for g in (0, 1)]
    for a in corners:
        for k in range(3):
            if a[k]:
                continue
            b = list(a)
            b[k] = 1
            da = D[tuple((cells + a).T)]
            db = D[tuple((cells + b).T)]
            m = (da < 0) != (db < 0)
            t = np.where(m, da / np.where(m, da - db, 1), 0)
            q = np.tile(np.array(a, F), (len(cells), 1))
            q[:, k] = t
            acc[m] += q[m]
            num[m] += 1
    verts = lo + (cells + acc / num[:, None]) * h
    quads = []
    for k in range(3):
        u, w = (k + 1) % 3, (k + 2) % 3
        s0, s1 = [slice(None)] * 3, [slice(None)] * 3
        s0[k], s1[k] = c[0], c[1]
        e = np.argwhere(inside[tuple(s0)] != inside[tuple(s1)])
        e = e[(e[:, u] > 0) & (e[:, w] > 0) & (e[:, u] < n[u] - 1) & (e[:, w] < n[w] - 1)]
        du, dw = np.zeros(3, int), np.zeros(3, int)
        du[u], dw[w] = 1, 1
        q = np.stack([idx[tuple((e - o).T)] for o in (du + dw, dw, 0 * du, du)], 1)
        out = inside[tuple(e.T)]
        q[~out] = q[~out][:, ::-1]
        quads.append(q)
    quads = np.concatenate(quads)
    return verts.astype(F), quads[(quads >= 0).all(1)]


def sculpt(f, lo, hi, h):
    p, q = surface_nets(f, lo, hi, h)
    return project(f, p), q


def compact(p, faces, keep):
    """Drop faces where keep is False, and the vertices nothing uses any more."""
    faces = faces[keep]
    used = np.zeros(len(p), bool)
    used[faces.ravel()] = True
    m = np.cumsum(used) - 1
    return p[used], m[faces], used


class Baked:
    """A field sampled on a grid and read back trilinearly: for loops that query it constantly."""

    def __init__(self, f, lo, hi, h):
        self.lo, self.h = np.array(lo, F), h
        self.n = np.ceil((np.array(hi) - self.lo) / h).astype(int) + 1
        g = np.stack(np.meshgrid(*[self.lo[i] + np.arange(self.n[i], dtype=F) * h for i in range(3)], indexing='ij'), -1)
        self.d = par(f, g.reshape(-1, 3)).astype(F)

    def __call__(self, p):
        q = np.clip((p - self.lo) / self.h, 0, self.n - 1.001)
        i = q.astype(np.int64)
        t = (q - i).astype(F)
        k = (i[:, 0] * self.n[1] + i[:, 1]) * self.n[2] + i[:, 2]
        a, b, d = self.n[1] * self.n[2], self.n[2], self.d
        x, y, z = t.T
        c0 = (d[k] * (1 - z) + d[k + 1] * z) * (1 - y) + (d[k + b] * (1 - z) + d[k + b + 1] * z) * y
        k = k + a
        c1 = (d[k] * (1 - z) + d[k + 1] * z) * (1 - y) + (d[k + b] * (1 - z) + d[k + b + 1] * z) * y
        return c0 * (1 - x) + c1 * x
