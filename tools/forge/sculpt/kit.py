"""Shapes for creatures modelled in code. Every point is [x, y, z] in body heights read off the sheet with grid.py:
x to the creature's left, y from the body middle to the tail, z up from the ground.

Flesh is one signed distance field (Loft, ellipsoids, smooth unions), so shoulders and hips melt together. Hard parts and wing skin
are separate closed shells (tube, sheet). A shell names the bones that may move it; the rig stage reads that.
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.join(HERE, '..'), os.path.join(HERE, '..', '..', 'character', 'blender')]
import attach  # noqa: E402
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from eclipse_paint import grow, raster  # noqa: E402
from meshkit import decimate, tris_of  # noqa: E402
from sdf import F, length, par, sculpt, smin, smoothstep  # noqa: E402,F401

rgb = lambda h: np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)], F)


class Loft:
    """A body part with an elliptic section that follows both of its drawn outlines.

    Loft.pair([(edge a, edge b, half width)...], x): the edges are [y, z] on the side view, matched across the part.
    Loft([(x, y, z, half width, half depth)...]): centre line and radii, for limbs.
    """

    def __init__(self, st, n=40, cap=1.0):
        q = attach.spline(np.array(st, float), n)
        self.c, self.w, self.h = q[:, :3].astype(F), np.maximum(q[:, 3], 5e-4).astype(F), np.maximum(q[:, 4], 5e-4).astype(F)
        t = np.gradient(self.c, axis=0)
        self.t = (t / length(t)[:, None]).astype(F)
        s = np.array([1, 0, 0], F) - self.t * self.t[:, :1]
        self.s = (s / length(s)[:, None]).astype(F)
        self.o = np.cross(self.t, self.s)
        self.run = np.concatenate([[0], np.cumsum(length(np.diff(self.c, axis=0)))]).astype(F)
        self.cap = cap
        self.r = float(max(self.w.max(), self.h.max()))
        self.lo, self.hi = self.c.min(0), self.c.max(0)

    @classmethod
    def pair(cls, st, x=0.0, **k):
        x = x if callable(x) else (lambda y, x=x: x)
        return cls([(x((a[0] + b[0]) / 2), (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, w, np.hypot(a[0] - b[0], a[1] - b[1]) / 2) for a, b, w in st], **k)

    def at(self, p):
        """Nearest place on the centre line: local offsets (side, out, along), radii, distance run."""
        a, b = self.c[:-1], self.c[1:]
        ab = b - a
        q = p[:, None] - a[None]
        t = np.clip((q * ab).sum(-1) / (ab * ab).sum(-1), 0, 1)
        e = q - t[..., None] * ab
        i = (e * e).sum(-1).argmin(1)
        r = np.arange(len(p))
        t, e = t[r, i][:, None], e[r, i]
        mix = lambda v: v[i] * (1 - t.reshape(-1, *[1] * (v.ndim - 1))) + v[i + 1] * t.reshape(-1, *[1] * (v.ndim - 1))
        S, O, T = mix(self.s), mix(self.o), mix(self.t)
        return np.stack([(e * S).sum(1), (e * O).sum(1), (e * T).sum(1)], 1), mix(self.w), mix(self.h), mix(self.run)

    def __call__(self, p):
        # far from the part a bound is enough, and much cheaper
        m = np.maximum(np.maximum(self.lo - p, p - self.hi), 0)
        d = length(m) - self.r
        near = d < 0.035
        if near.any():
            q, w, h, _ = self.at(p[near])
            R = np.stack([w, h, np.minimum(w, h) * self.cap], 1)
            k0, k1 = length(q / R), length(q / (R * R))
            d = d.astype(F)
            d[near] = k0 * (k0 - 1) / np.maximum(k1, 1e-5)
        return d


def egg(p, c, r, tilt=0.0):
    """Ellipsoid; tilt turns it in the side view."""
    q = p - np.array(c, F)
    if tilt:
        k, s = np.cos(tilt), np.sin(tilt)
        q = np.stack([q[:, 0], q[:, 1] * k + q[:, 2] * s, -q[:, 1] * s + q[:, 2] * k], 1)
    r = np.array(r, F)
    k0, k1 = length(q / r), length(q / (r * r))
    return k0 * (k0 - 1) / np.maximum(k1, 1e-5)


def both(p):
    q = p.copy()
    q[:, 0] = np.abs(q[:, 0])
    return q


def march(f, p, d, reach=0.6):
    """Walk from p along d until the skin is met."""
    p, d = np.array(p, F).reshape(-1, 3), np.array(d, F).reshape(-1, 3)
    d = d / length(d)[:, None]
    t = np.zeros(len(p), F)
    for _ in range(70):
        s = f(p + d * t[:, None])
        t = np.minimum(t + s * 0.8, reach)
    return p + d * t[:, None]


class Model:
    def __init__(self):
        self.P, self.T, self.C, self.K, self.parts, self.n = [], [], [], [], [{'bone': '', 'foot': [0, 0, 0]}], 0

    def add(self, p, t, color, kind=0, bones=None, foot=None, part=True, keep=0.0, metal=0.0):
        """kind is free for the painter. bones: one name moves the shell rigidly; several share it by distance; None follows the skin at the foot.
        keep: how much of its own paint a shell holds against the sheet's (1 for eyes)."""
        t = tris_of(np.asarray(t)) if np.asarray(t).shape[1] == 4 else np.asarray(t)
        side = 'L' if (foot if foot is not None else p[0])[0] >= 0 else 'R'      # a star in a bone name stands for the side the shell is on
        bones = bones.replace('*', side) if isinstance(bones, str) else [b.replace('*', side) for b in bones] if bones else bones
        i = 0
        if part:
            i = len(self.parts)
            self.parts.append({'foot': [float(v) for v in (foot if foot is not None else p[0])], 'bone': bones if isinstance(bones, str) else '', **({'bones': bones} if isinstance(bones, (list, tuple)) else {}), **({'keep': keep} if keep else {}), **({'metal': metal} if metal else {})})
        self.P.append(np.asarray(p, F))
        self.T.append(t + self.n)
        self.C.append(np.tile(rgb(color), (len(p), 1)) if isinstance(color, str) else np.asarray(color, F))
        self.K.append(np.tile(np.array([i, kind], F), (len(p), 1)))
        self.n += len(p)

    def spike(self, path, radius, color, kind=1, bones=None, mirror=True, n=9, m=8, ridge=0.04, keep=0.0, metal=0.0, **k):
        if 'up' not in k:                                         # a section needs a direction that is not the path's own
            d = np.abs(np.array(path[-1], float) - path[0])
            k['up'] = tuple(np.eye(3)[[0, 2, 1][int(np.argmin(d[[0, 2, 1]]))]])
        for s in ((1, -1) if mirror else (1,)):
            p, t, _ = attach.tube(path, radius, n=n, m=m, ridge=ridge, **k)
            b = bones + ('L' if s > 0 else 'R') if isinstance(bones, str) and bones.endswith('*') else bones
            b = b.replace('*', '') if isinstance(b, str) else b
            self.add(p * [s, 1, 1], t if s > 0 else t[:, ::-1], color, kind, b, np.array(path[0]) * [s, 1, 1], keep=keep, metal=metal)

    def sheet(self, G, color, kind, bones, thick=0.0022, mirror=True):
        """A closed thin skin over the grid of points G (rows, columns, 3). color: one, or one a grid point."""
        r, c = G.shape[:2]
        color = color if isinstance(color, str) else np.concatenate([color.reshape(-1, 3)] * 2)
        n = np.cross(np.gradient(G, axis=0), np.gradient(G, axis=1))
        n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-9)
        i, j = np.meshgrid(np.arange(r - 1), np.arange(c - 1), indexing='ij')
        a = (i * c + j).ravel()
        q = np.stack([a, a + c, a + c + 1, a + 1], 1)               # faces look the way n points
        rim = np.concatenate([np.arange(c), np.arange(1, r) * c + c - 1, (r - 1) * c + np.arange(c - 2, -1, -1), np.arange(r - 2, 0, -1) * c])
        nx = np.roll(rim, -1)
        A, B = (G + n * thick).reshape(-1, 3), (G - n * thick).reshape(-1, 3)
        f = np.concatenate([q, q[:, ::-1] + r * c, np.stack([rim, nx, nx + r * c, rim + r * c], 1)])
        t = np.concatenate([f[:, [0, 1, 2]], f[:, [0, 2, 3]]])
        P = np.concatenate([A, B])
        N = np.cross(P[t[:, 1]] - P[t[:, 0]], P[t[:, 2]] - P[t[:, 0]])
        t = t[np.linalg.norm(N, axis=1) > 1e-10]
        for s in ((1, -1) if mirror else (1,)):
            b = [x.replace('*', 'L' if s > 0 else 'R') for x in bones]
            self.add(P * [s, 1, 1], t if s > 0 else t[:, ::-1], color, kind, b, G[0, 0] * [s, 1, 1])

    def write(self, out, paint, tex=2048, name='creature'):
        """Unwrap, paint each texel with paint(position, normal, base colour, kind) and save the GLB with its part list."""
        p, t, c, k = (np.concatenate(x) for x in (self.P, self.T, self.C, self.K))
        for o in list(bpy.data.objects):
            bpy.data.objects.remove(o)
        me = bpy.data.meshes.new(name)
        me.from_pydata(p.tolist(), [], t.tolist())
        me.polygons.foreach_set('use_smooth', np.ones(len(t), bool))
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        bpy.context.view_layer.objects.active = ob
        ob.select_set(True)
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=np.radians(62), island_margin=0.0012, area_weight=0.6, correct_aspect=False, scale_to_bounds=False)
        bpy.ops.object.mode_set(mode='OBJECT')
        uv = np.empty(len(me.loops) * 2, F)
        me.uv_layers[0].data.foreach_get('uv', uv)
        uv = uv.reshape(-1, 3, 2)
        TX, TK, TB = raster(uv, tex)
        at = lambda v: np.einsum('ij,ijk->ik', TB, v[t[TK]])
        fn = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]])
        N = np.zeros_like(p, dtype=np.float64)
        for i in range(3):
            np.add.at(N, t[:, i], fn)
        Q = at(N)
        Q /= np.maximum(np.linalg.norm(Q, axis=1, keepdims=True), 1e-12)
        col = np.clip(paint(at(p).astype(F), Q.astype(F), at(c).astype(F), k[t[TK, 0], 1].astype(int)), 0, 1)
        im, have = np.zeros((tex * tex, 3), F), np.zeros(tex * tex, bool)
        im[TX], have[TX] = col, True
        im = grow(im.reshape(tex, tex, 3), have.reshape(tex, tex))
        i = bpy.data.images.new('paint', tex, tex)
        i.pixels.foreach_set(np.concatenate([im, np.ones((tex, tex, 1), F)], -1).astype(F).ravel())
        i.update()
        i.pack()
        m = bpy.data.materials.new(name)
        b = next(q for q in m.node_tree.nodes if q.type == 'BSDF_PRINCIPLED')
        q = m.node_tree.nodes.new('ShaderNodeTexImage')
        q.image = i
        m.node_tree.links.new(q.outputs[0], b.inputs['Base Color'])
        b.inputs['Roughness'].default_value = 0.7
        me.materials.append(m)
        me.attributes.new('_part', 'FLOAT', 'POINT').data.foreach_set('value', k[:, 0])
        bpy.ops.export_scene.gltf(filepath=os.path.abspath(out), export_format='GLB', export_yup=True, export_attributes=True, export_image_format='JPEG', export_jpeg_quality=92)
        json.dump(self.parts, open(os.path.splitext(out)[0] + '-parts.json', 'w'))
        lo, hi = p.min(0), p.max(0)
        print('@@' + json.dumps({'triangles': len(t), 'parts': len(self.parts) - 1, 'texels': len(TX), 'from': [round(float(v), 3) for v in lo], 'to': [round(float(v), 3) for v in hi]}), flush=True)
