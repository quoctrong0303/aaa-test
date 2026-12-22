"""Mesh building blocks shared by every part: parts, sweeps, grids, garment shells."""
import bpy
import numpy as np
from sdf import F, gradient, project, sculpt, compact, length, occlusion, smoothstep
import rigging


class Part:
    """Vertices, faces (tris or quads), linear vertex colour, weights and optional UVs/normals."""

    def __init__(self, p, f, mat, color=(1, 1, 1), w=None, uv=None, n=None, morphs=None):
        self.p, self.f, self.mat, self.w, self.uv, self.n = np.asarray(p, F), np.asarray(f, np.int64), mat, w, uv, n
        c = np.asarray(color, F)
        self.c = np.tile(c, (len(self.p), 1)) if c.ndim == 1 else c
        self.morphs = morphs or {}
        self.tag = ''                                            # the component this belongs to

    def bone(self, name):
        self.w = rigging.rigid(len(self.p), name)
        return self

    def mirrored(self):
        s = np.array([-1, 1, 1], F)
        return Part(self.p * s, self.f[:, ::-1], self.mat, self.c.copy(), None if self.w is None else self.w[:, rigging.SWAP], None if self.uv is None else self.uv.copy(), None if self.n is None else self.n * s, {k: d * s for k, d in self.morphs.items()})

    def shade(self, k):
        self.c = self.c * np.asarray(k, F).reshape(-1, 1)
        return self


def vertex_normals(p, f):
    if f.shape[1] == 3:
        fn = np.cross(p[f[:, 1]] - p[f[:, 0]], p[f[:, 2]] - p[f[:, 0]])
    else:
        fn = np.cross(p[f[:, 2]] - p[f[:, 0]], p[f[:, 3]] - p[f[:, 1]])
    n = np.zeros_like(p)
    for i in range(f.shape[1]):
        np.add.at(n, f[:, i], fn)
    return n / np.maximum(length(n)[:, None], 1e-12)


def raw_mesh(p, f):
    me = bpy.data.meshes.new('m')
    n = f.shape[1]
    me.vertices.add(len(p))
    me.vertices.foreach_set('co', np.asarray(p, F).ravel())
    me.loops.add(f.size)
    me.loops.foreach_set('vertex_index', f.ravel().astype(np.int32))
    me.polygons.add(len(f))
    me.polygons.foreach_set('loop_start', np.arange(0, f.size, n, dtype=np.int32))
    me.update(calc_edges=True)
    return me


def triangles(me):
    me.calc_loop_triangles()
    t = np.empty(len(me.loop_triangles) * 3, np.int32)
    me.loop_triangles.foreach_get('vertices', t)
    p = np.empty(len(me.vertices) * 3, F)
    me.vertices.foreach_get('co', p)
    return p.reshape(-1, 3), t.reshape(-1, 3).astype(np.int64)


def decimate(p, f, tris):
    """Curvature-aware reduction with Blender's collapse decimator."""
    have = len(f) * (f.shape[1] - 2)
    me = raw_mesh(p, f)
    if have <= tris:
        out = triangles(me)
        bpy.data.meshes.remove(me)
        return out
    ob = bpy.data.objects.new('t', me)
    bpy.context.scene.collection.objects.link(ob)
    m = ob.modifiers.new('d', 'DECIMATE')
    m.ratio = tris / have
    m.use_collapse_triangulate = True
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    out = triangles(ev.to_mesh())
    ev.to_mesh_clear()
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(me)
    return out


def boundary_loops(f):
    e = np.concatenate([np.stack([f[:, i], f[:, (i + 1) % f.shape[1]]], 1) for i in range(f.shape[1])])
    n = f.max() + 1
    key, rev = e[:, 0] * n + e[:, 1], e[:, 1] * n + e[:, 0]
    b = e[~np.isin(key, rev)]
    nxt = {}
    for a, c in b.tolist():
        nxt.setdefault(a, []).append(c)
    loops = []
    while nxt:
        s = next(iter(nxt))
        l, c = [s], s
        while c in nxt:
            d = nxt[c].pop()
            if not nxt[c]:
                del nxt[c]
            if d == s:
                break
            l.append(d)
            c = d
        if len(l) > 5:
            loops.append(np.array(l))
    return loops


def smooth_closed(a, it):
    for _ in range(it):
        a = a * 0.5 + (np.roll(a, 1, 0) + np.roll(a, -1, 0)) * 0.25
    return a


def resample(p, step=None, n=None, closed=False):
    p = np.asarray(p, F)
    if closed:
        p = np.concatenate([p, p[:1]])
    d = np.concatenate([[0], np.cumsum(length(np.diff(p, axis=0)))])
    n = n or max(3, int(np.ceil(d[-1] / step)) + (0 if closed else 1))
    t = np.linspace(0, d[-1], n, endpoint=not closed)
    return np.stack([np.interp(t, d, p[:, i]) for i in range(p.shape[1])], 1).astype(F)


def spline(pts, n):
    """Catmull-Rom through control points of any dimension."""
    P = np.asarray(pts, F)
    P = np.concatenate([[2 * P[0] - P[1]], P, [2 * P[-1] - P[-2]]])
    t = np.linspace(0, len(P) - 3 - 1e-5, n)
    i = t.astype(int)
    f = (t - i)[:, None]
    a, b, c, d = P[i], P[i + 1], P[i + 2], P[i + 3]
    return (0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f ** 2 + (3 * b - a - 3 * c + d) * f ** 3)).astype(F)


def ellipse(w, h, k=8, power=1.0):
    a = np.linspace(0, 2 * np.pi, k, endpoint=False)
    c, s = np.cos(a), np.sin(a)
    return np.stack([np.sign(c) * np.abs(c) ** power * w, np.sign(s) * np.abs(s) ** power * h], 1).astype(F)


def grid_faces(r, c, wrap_c=False, wrap_r=False):
    R = np.arange(r if wrap_r else r - 1)
    C = np.arange(c if wrap_c else c - 1)
    a, b = np.meshgrid(R, C, indexing='ij')
    a, b = a.ravel(), b.ravel()
    a1, b1 = (a + 1) % r, (b + 1) % c
    return np.stack([a * c + b, a * c + b1, a1 * c + b1, a1 * c + b], 1)


def frames(path, up, closed=False):
    t = np.roll(path, -1, 0) - np.roll(path, 1, 0) if closed else np.gradient(path, axis=0)
    t = t / np.maximum(length(t)[:, None], 1e-9)
    n = np.broadcast_to(np.asarray(up, F), path.shape)
    n = n - t * np.einsum('ij,ij->i', n, t)[:, None]
    n = n / np.maximum(length(n)[:, None], 1e-9)
    return t, n, np.cross(t, n)


def sweep(path, section, up, scale=None, closed=False, caps=True, twist=None):
    """Sweep a cross-section (side, up) along a path. Returns verts, quads."""
    path = np.asarray(path, F)
    t, n, s = frames(path, up, closed)
    r, k = len(path), len(section)
    sc = np.ones((r, 2), F) if scale is None else np.asarray(scale, F).reshape(r, -1) * np.ones((1, 2), F)
    if twist is not None:
        c, q = np.cos(twist)[:, None], np.sin(twist)[:, None]
        s, n = s * c + n * q, n * c - s * q
    p = path[:, None] + s[:, None] * (section[None, :, :1] * sc[:, None, :1]) + n[:, None] * (section[None, :, 1:] * sc[:, None, 1:])
    f = grid_faces(r, k, True, closed)
    p = p.reshape(-1, 3)
    if caps and not closed:
        m = len(p)
        p = np.concatenate([p, path[:1], path[-1:]])
        i = np.arange(k)
        j = (i + 1) % k
        f = np.concatenate([f, np.stack([np.full(k, m), j, i, i], 1)[:, [0, 1, 2, 2]], np.stack([np.full(k, m + 1), (r - 1) * k + i, (r - 1) * k + j, (r - 1) * k + j], 1)])
    return orient(p, f, path if closed else path), f


def orient(p, f, _):
    return p


def tris_of(f):
    """Split quads, dropping the degenerate halves used for caps."""
    if f.shape[1] == 3:
        return f
    t = np.concatenate([f[:, [0, 1, 2]], f[:, [0, 2, 3]]])
    return t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]


def outward(p, f, centre=None):
    """Flip winding if the closed mesh is inside out (signed volume)."""
    t = tris_of(f)
    q = p - p.mean(0)
    vol = np.einsum('ij,ij->', q[t[:, 0]], np.cross(q[t[:, 1]], q[t[:, 2]]))
    return f if vol >= 0 else f[:, ::-1]


def tube(path, section, up, mat, color, **k):
    p, f = sweep(path, section, up, **k)
    f = tris_of(outward(p, f))
    return Part(p, f, mat, color)


def thicken(p, f, t):
    """Closed slab from an open sheet; p is the outer side."""
    n = vertex_normals(p, f)
    m = len(p)
    q = np.concatenate([p, p - n * t])
    g = [tris_of(f), tris_of(f)[:, ::-1] + m]
    for l in boundary_loops(f):
        a, b = l, np.roll(l, -1)
        g += [np.stack([b, a, a + m], 1), np.stack([b, a + m, b + m], 1)]
    return q, np.concatenate(g)


def garment(P, outer, mask, lo, hi, h, tris, thick=0.004, mat='cloth', color=(1, 1, 1), hem=0.014, trim=None, ao=None, weights=None, ao_reach=0.05):
    """Sculpt a layer of clothing or plate: mesh `outer`, cut it along mask == 0, turn the edges
    in so the layer has real thickness, and optionally run piping along every edge."""
    p, f = sculpt(outer, lo, hi, h)
    m = mask(p)
    keep = (m[f] < 0).any(1)
    p, f, _ = compact(p, f, keep)
    m = mask(p)
    b = m > 0
    for _ in range(4):
        q = p[b]
        q = q - gradient(mask, q) * mask(q)[:, None].clip(-0.012, 0.012)
        p[b] = project(outer, q, 1)
    loops = boundary_loops(f)
    for l in loops:
        p[l] = smooth_closed(p[l], 5)
    p, t = decimate(p, f, tris)
    loops = boundary_loops(t)
    n = gradient(outer, p)
    parts = []
    base = len(p)
    P2, N2, T2 = [p], [n], [t]
    for l in loops:
        inn = -gradient(mask, p[l])
        inn = inn - n[l] * np.einsum('ij,ij->i', inn, n[l])[:, None]
        inn = inn / np.maximum(length(inn)[:, None], 1e-6)
        r0 = p[l]
        r1 = p[l] - n[l] * thick
        r2 = r1 + inn * hem - n[l] * thick * 0.4
        edge = -inn
        k = len(l)
        P2 += [r0, r1, r1, r2]
        N2 += [edge, edge, -n[l], -n[l]]
        i = np.arange(k)
        j = (i + 1) % k
        for a in (0, 2):
            A, B = base + a * k, base + (a + 1) * k
            T2 += [np.stack([A + j, A + i, B + i], 1), np.stack([A + j, B + i, B + j], 1)]
        base += 4 * k
        if trim:
            path = resample(smooth_closed(p[l], 3), step=trim.get('step', 0.011), closed=True)
            path = project(outer, path, 2)
            up = gradient(outer, path)
            sec = ellipse(trim['w'], trim['t'], 6, 0.8)
            tp = tube(path + up * trim['t'] * 0.25, sec, up, trim['mat'], trim['color'], closed=True)
            tp.w = (weights or (lambda x: rigging.body_weights(P, x)))(tp.p)
            parts.append(tp)
    p, n, t = np.concatenate(P2), np.concatenate(N2), np.concatenate(T2)
    part = Part(p, t, mat, color, n=n)
    part.w = (weights or (lambda x: rigging.body_weights(P, x)))(p)
    part.shade(0.42 + 0.58 * occlusion(ao or outer, p + n * 0.002, n, ao_reach))
    return [part] + parts


def push_out(f, p, clear, it=4):
    for _ in range(it):
        d = f(p)
        b = d < clear
        if not b.any():
            break
        p[b] += gradient(f, p[b]) * (clear - d[b])[:, None]
    return p


def surface_path(f, pts, n, lift=0.0):
    """Curve drawn on a surface: spline the control points, then drop it on to f == 0."""
    q = project(f, spline(pts, n), 6, 1.0, 0.05)
    g = gradient(f, q)
    return q + g * lift, g
