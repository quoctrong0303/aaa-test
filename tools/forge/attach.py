"""Hard parts modelled exactly, for what image-to-3D blurs: horns, ears, spines, claws, collars, medallions.

Every part is a swept tube. Points are [x, y, z] in body heights, read off the sheet: x to the creature's left, y from the
middle of the side view towards the tail, z from the ground. A part follows the body surface at its foot when it is animated.
"""
import numpy as np

F = np.float32


def spline(p, n):
    p = np.array(p, float)
    if len(p) < 3:
        return p[0] + (p[-1] - p[0]) * np.linspace(0, 1, n)[:, None]
    q = np.concatenate([[2 * p[0] - p[1]], p, [2 * p[-1] - p[-2]]])
    t = np.linspace(0, len(p) - 1 - 1e-6, n)
    i = t.astype(int)
    u = (t - i)[:, None]
    a, b, c, d = q[i], q[i + 1], q[i + 2], q[i + 3]
    return .5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u ** 2 + (3 * b - a - 3 * c + d) * u ** 3)


def tube(path, radius, flat=1.0, up=(0, 0, 1), n=14, m=10, ridge=0.0):
    """Swept ring. flat < 1 squeezes it along `up`. Returns points, triangles and strip coordinates (along, around)."""
    path = spline(path, n)
    n = len(path)
    r = np.interp(np.linspace(0, 1, n), np.linspace(0, 1, len(radius)), radius)
    t = np.gradient(path, axis=0)
    t /= np.linalg.norm(t, axis=1, keepdims=True)
    P = []
    ref = up if callable(up) else np.array(up, float)
    for i in range(n):
        u_ = up(i) if callable(up) else ref
        side = np.cross(t[i], u_)
        side /= max(np.linalg.norm(side), 1e-6)
        nor = np.cross(side, t[i])
        a = np.linspace(0, 2 * np.pi, m + 1)
        k = r[i] * (1 + ridge * np.sin(a * 5 + i * .9) + ridge * .8 * np.sin(i * 2.3))
        P.append(path[i] + np.outer(np.cos(a) * k, side) + np.outer(np.sin(a) * k * flat, nor))
    P = np.array(P)
    g = lambda i, j: i * (m + 1) + j
    T = []
    for i in range(n - 1):
        for j in range(m):
            T += [(g(i, j), g(i, j + 1), g(i + 1, j + 1)), (g(i, j), g(i + 1, j + 1), g(i + 1, j))]
    uv = np.stack(np.meshgrid(np.linspace(0, 1, n), np.linspace(0, 1, m + 1), indexing='ij'), -1).reshape(-1, 2)
    P = P.reshape(-1, 3)
    c = len(P)                                                   # closed ends
    P = np.concatenate([P, path[[0, -1]]])
    uv = np.concatenate([uv, [[0, .5], [1, .5]]])
    for j in range(m):
        T += [(c, g(0, j + 1), g(0, j)), (c + 1, g(n - 1, j), g(n - 1, j + 1))]
    T = np.array(T)
    vol = np.einsum('ij,ij->i', P[T[:, 0]] - P[0], np.cross(P[T[:, 1]] - P[0], P[T[:, 2]] - P[0])).sum()
    return P, (T if vol > 0 else T[:, ::-1]), uv


def build(spec, p, H, marks):
    """All parts of the asset. p: body surface. Returns a list of dicts: p, t, uv, color, metal, rough, foot, bone."""
    out = []

    def add(q, path, radius, foot=None, **k):
        mirror = q.get('mirror', path[0][0] != 0)
        for s in ((1, -1) if mirror else (1,)):
            P, T, uv = tube(path, radius, **k)
            P = P * [s, 1, 1]
            out.append({'p': (P * H).astype(F), 't': T if s > 0 else T[:, ::-1], 'uv': uv, 'color': q['color'], 'metal': q.get('metal', 0), 'rough': q.get('rough', .7), 'foot': np.array(foot if foot is not None else path[0]) * [s, 1, 1] * H, 'bone': q.get('bone', ''), 'fade': q.get('fade'), 'keep': q.get('keep', False)})
    P0 = p / H
    top = lambda y: P0[(np.abs(P0[:, 1] - y) < .012) & (np.abs(P0[:, 0]) < .02)][:, 2].max(initial=.5)
    for q in spec:
        k = q['kind']
        if k == 'horn':
            add(q, q['path'], q['r'], n=q.get('n', 22), m=9, ridge=q.get('ridge', .06))
        elif k == 'ear':
            add(q, q['path'], q['r'], flat=q.get('flat', .28), up=q.get('up', (.35, -1, .2)), n=9, m=10)
        elif k == 'spines':
            for y, h in q['at']:
                z = top(y)
                add({**q, 'mirror': False}, [(0, y - .006, z - .014), (0, y, z + h * .45), (0, y + h * .55, z + h)], [h * .30, h * .20, .0012], n=7, m=7, ridge=.04)
        elif k == 'claws':
            for mk, heel in (('forepaw', 'foreheel'), ('hindpaw', 'hindheel')):
                y0 = marks[mk][0]
                s = P0[(P0[:, 2] < .045) & (np.abs(P0[:, 1] - y0) < .07) & (P0[:, 0] > .01)]
                if len(s) < 8:
                    continue
                x0, x1 = np.percentile(s[:, 0], (6, 94))
                for i in range(4):
                    x = x0 + (x1 - x0) * (i + .5) / 4
                    c = s[np.abs(s[:, 0] - x) < (x1 - x0) * .2]
                    y = c[:, 1].min() if len(c) else y0
                    add(q, [(x, y + .020, .026), (x, y - .009, .030), (x, y - .036, .004)], [.0105, .0092, .001], n=6, m=6, ridge=0)
        elif k == 'collar':                                      # flat riveted plates on a tilted ring, one of them broken off
            a, b, w = np.array(q['front']), np.array(q['back']), q['half']
            c, ax = (a + b) / 2, (b - a) / 2
            sag = np.array([0, *q.get('sag', [0, 0])])           # the sides hang lower than a flat ring, as they rest on the shoulders
            nrm = np.cross([1, 0, 0], ax / np.linalg.norm(ax))
            n = q.get('plates', 7)
            for i in range(n):
                if i in q.get('missing', []):
                    continue
                g = np.linspace(i + .04, i + .96, 9) / n * 2 * np.pi + np.pi - np.pi / n
                ring = np.array([[np.sin(x) * w, *(c + np.cos(x) * ax + np.sin(x) ** 2 * sag)[1:]] for x in g])
                mid = np.array([0, *c[1:]])
                add({**q, 'mirror': False}, ring, [q['width'] * .5] * 9, flat=.17, up=lambda j, R=ring, m_=mid: (R[j] - m_) / np.linalg.norm(R[j] - m_), n=9, m=10, foot=ring[4])
                for x in (ring[0] * .82 + ring[1] * .18, ring[-1] * .82 + ring[-2] * .18):
                    o = (x - mid) / np.linalg.norm(x - mid)
                    add({**q, 'mirror': False}, [x + o * .002, x + o * .0125], [.0065, .003], n=3, m=7, foot=ring[4])
        elif k == 'sun':                                         # a disc with rays, facing `out`
            c, o = np.array(q['at'], float), np.array(q['out'], float) / np.linalg.norm(q['out'])
            r = q['r']
            add({**q, 'mirror': False}, [c - o * .006, c + o * .005, c + o * .011], [r * .62, r * .60, r * .20], n=5, m=16, ridge=0, up=(1, 0, 0))
            e1 = np.array([1., 0, 0])
            e2 = np.cross(o, e1)
            for i in range(q.get('rays', 8)):
                g = 2 * np.pi * i / q.get('rays', 8)
                d = e1 * np.cos(g) + e2 * np.sin(g)
                add({**q, 'mirror': False}, [c + d * r * .5, c + d * r * 1.12], [r * .16, .001], flat=.6, up=o, n=4, m=6, ridge=0, foot=c)
    return out
