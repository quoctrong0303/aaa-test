"""The Ashen Cantor, modelled after its approved concept sheet (front, sides, back).

A chorister of the fallen sun who still sings: porcelain mask, broken silver halo, a two-tiered midnight mantle,
bell sleeves, embroidered stole, and a robe that tears into ribbons over empty air (the sheet's boots are left out,
because it floats). Every number was read off the sheet: sheet units x 0.952 are the anatomy's units.
"""
import numpy as np

import cantor_mask as face
import drape as D
import eclipse_armor as A
import outfit
import rigging
from eclipse_armor import CLOTH, CRIMSON, GLOW, HORN, LEATHER, LINEN, PORCELAIN, SKIN, STEEL, _mix, both, fewer, fold, plate, rod, tag
from eclipse_paint import MORE
from meshkit import ellipse, spline
from sdf import F, box, capsule, chain, ellipsoid, gradient, length, project, smax, smin, smoothstep as ss, v, vnoise
from sera_dress import cone

SPEC = {
    'seed': 11, 'body': {'sex': 'male', 'height': 1.97, 'muscle': 0.15, 'age': 'adult'},
    'proportions': {'head': 0.92, 'arm_length': 1.02, 'arm_girth': 0.86, 'hands': 1.06, 'shoulders': 0.88, 'chest': 0.95, 'waist': 0.95, 'hips': 1.0, 'leg_length': 1.04},
    'face': {'eye_open': 1, 'eye_tilt': 0, 'mouth': 1, 'lips': 1, 'ears': 'human', 'skin': '8a8582', 'eyes': '222222'}, 'hair': {'style': 'none', 'color': '000000'},
    'outfit': {'kind': 'coat', 'armor': False, 'main': '2c3350', 'accent': '77757c', 'metal': '8a8a90', 'trim': '8a8a90', 'leather': '3a2e28', 'glow': '8fb4ff', 'cape': False}, 'weapon': {'kind': 'none'},
}
at = lambda z, zs, vs: np.interp(z, zs, vs).astype(F)
EYE = face.EYE                                                    # height of the eye line
SILVER = np.array([0.40, 0.40, 0.45], F)
LIGHT = np.array([0, -0.150, 1.196], F)                            # where the song shines from the breast


_reach = lambda p: np.sqrt(0.66 * p[:, 0] ** 2 + 0.42 * (p[:, 1] - 0.02) ** 2 + (p[:, 2] - 1.53) ** 2)


def _ragged(p, k):
    a = np.arctan2(p[:, 0], -(p[:, 1] - 0.02))
    c = np.stack([np.cos(a), np.sin(a), 0 * a], 1)
    return k * (0.0040 * vnoise(c * 34, 5) + 0.0034 * vnoise(c * 90, 6) + 0.0030 * vnoise(c * 170, 7))


def hem_top(p):
    return _reach(p) - 0.306 - 0.034 * ss(0.0, 0.14, p[:, 1]) * ss(0.24, 0.04, np.abs(p[:, 0])) + _ragged(p, 1)


def hem_low(p):
    return _reach(p) - 0.402 - 0.066 * ss(-0.02, 0.10, p[:, 1]) * np.clip(1 - np.abs(p[:, 0]) / 0.27, 0, 1) + _ragged(p, 1.6)


# ------------------------------------------------------------------------------- paint
def _spiral(x, y, r0, turns, w):
    """1 on a scroll that winds in from radius r0."""
    r, t = np.hypot(x, y), np.arctan2(y, x) / (2 * np.pi)
    d = np.full(len(x), 1.0, F)
    for k in range(int(turns) + 1):
        u = t + k
        d = np.where((u >= 0) & (u <= turns), np.minimum(d, np.abs(r - r0 * (1 - 0.82 * u / turns))), d)
    return ss(w, w * 0.45, d)


def _sun(x, y, disc, reach, n, w):
    r, t = np.hypot(x, y), np.arctan2(x, y)
    a = np.abs((t * n / (2 * np.pi) + 0.5) % 1 - 0.5) * 2 * np.pi / n * r
    long = np.where(np.round(t * n / (2 * np.pi)).astype(int) % 2 == 0, reach, reach * 0.68)
    ray = ss(w, w * 0.4, a / np.maximum(1 - r / long, 0.05)) * (r < long) * (r > disc * 1.35)
    return np.maximum(ss(disc, disc * 0.85, r), ray)


def _line(x, y, a, b, w):
    """1 on the stitch from a to b."""
    a, d = np.array(a, F), np.array(b, F) - np.array(a, F)
    t = np.clip(((x - a[0]) * d[0] + (y - a[1]) * d[1]) / float(d @ d), 0, 1)
    return ss(w, w * 0.5, np.hypot(x - a[0] - t * d[0], y - a[1] - t * d[1]))


def _frost(x, y, h, w=0.0013, lean=0.0):
    """A flower of frost as on the sheet: five twigs fanning out from the root, each forked and budded."""
    k = np.zeros(len(x), F)
    for a, l in ((0.0, 1.0), (0.62, 0.86), (-0.62, 0.86), (1.18, 0.74), (-1.18, 0.74)):
        a = a + lean
        dx, dy = np.sin(a), np.cos(a)
        tip = (dx * l * h, dy * l * h)
        k = np.maximum(k, _line(x, y, (0, 0), tip, w))
        for t, q, b in ((0.52, 0.30, 0.75), (0.52, 0.30, -0.75), (0.78, 0.17, 0.8), (0.78, 0.17, -0.8)):
            o = (tip[0] * t, tip[1] * t)
            e = (o[0] + np.sin(a + b) * q * l * h, o[1] + np.cos(a + b) * q * l * h)
            k = np.maximum(k, 0.9 * _line(x, y, o, e, w * 0.85))
        k = np.maximum(k, ss(w * 1.7, w * 0.9, np.hypot(x - tip[0], y - tip[1])))
    return k


_t = np.linspace(0, np.pi, 200)                                   # length along the hem, so that every flower is as wide as the next
_s = np.concatenate([[0], np.cumsum(np.hypot(np.diff(np.sin(_t) * 0.262), np.diff(np.cos(_t) * 0.165)))]).astype(F)


def own(p, n, kind, edge, orn, ao, mid, big, fine, dirt, alb, ro, me, h, em):
    m = np.nonzero((kind == CLOTH) & (orn > 0.7))[0]                 # mantle: a pale lace edge, and above it flowers of frost on a running vine, in silver thread
    if len(m):
        q = p[m]
        up = orn[m] > 0.97
        e = -np.where(up, hem_top(q), hem_low(q)).clip(-0.2, 0)
        s = np.interp(np.arctan2(np.abs(q[:, 0]) / 0.262, -(q[:, 1] - 0.02) / 0.165), _t, _s)
        lace = 0.0110 + 0.0022 * np.abs(np.sin(s * 330))
        hair = 0.62 + 0.38 * np.abs(np.sin(s * 330)) ** 0.5
        fr = np.maximum(ss(lace + 0.0012, lace, e), 0.75 * ss(0.0062, 0.0048, edge[m]) * (q[:, 2] < 1.44))
        c = alb[m] * (1 - fr[:, None]) + np.array([0.185, 0.182, 0.205], F) * (hair * (1 + 0.4 * mid[m]) * fr)[:, None]
        cell = 0.088
        size = np.where(up, 1.0, 0.82)
        y = e - np.where(up, 0.0225, 0.0200)
        wave = 0.0042 * np.sin(s * 2 * np.pi / cell)
        k = 0.95 * ss(0.0014, 0.0007, np.abs(y - wave) / (1 + (0.0042 * 2 * np.pi / cell * np.cos(s * 2 * np.pi / cell)) ** 2) ** 0.5)   # the running branch
        for off, h0, lean in ((0.25, 0.031, 0.10), (0.75, 0.020, -0.22)):       # a great flower on each crest, a small one in each hollow
            x = s - (np.round(s / cell - off) + off) * cell
            k = np.maximum(k, _frost(x / size, (y - 0.0042 * np.sin(off * 2 * np.pi)) / size, h0, 0.0012, lean))
        for off, b in ((0.02, 1), (0.48, -1), (0.55, 1), (0.95, -1)):             # and a leaf or two between
            x = (s - (np.round(s / cell - off) + off) * cell) * b
            k = np.maximum(k, _line(x, y - wave, (0, 0), (0.0065, 0.0070), 0.0013))
            k = np.maximum(k, ss(0.0021, 0.0012, np.hypot(x - 0.0065, y - wave - 0.0070)))
        k = k * ss(0.95, 0.10, big[m] + 0.7 * mid[m]) * (1 - fr) * (0.86 + 0.14 * np.sin(s * 5200))
        alb[m] = c * (1 - 0.92 * k[:, None]) + SILVER * (0.92 * k)[:, None]
        me[m], ro[m] = 0.55 * k, 0.93 - 0.42 * k
        h[m] += 0.0008 * k + 0.0009 * fr * hair
    m = np.nonzero((kind == CRIMSON) & (np.abs(orn - 0.30) < 0.05))[0]   # hood: a paler, worn band where the lining turns over
    if len(m):
        q, c, d = p[m], hood_lip(p[m]), 0.002
        e = -c / np.sqrt(sum(((hood_lip(q + v(*(d * (i == a) for i in range(3)))) - c) / d) ** 2 for a in range(3))).clip(0.3, None)
        b = ss(0.0190, 0.0175, e)
        st = ss(0.0010, 0.0004, np.abs(e - 0.0160)) * (np.sin((p[m, 2] + p[m, 1]) * 900) > -0.2)
        alb[m] = alb[m] * (1 + b * (0.75 + 0.5 * mid[m]) - 0.55 * st)[:, None]
        h[m] += 0.0010 * b - 0.0006 * st
    ridge, pat, cut = MORE['ridge'], MORE['pat'], MORE['cut']
    m = np.nonzero(MORE['fine'])[0]                                  # woven wool: rubbed pale along the crests, dark and dusty in the folds
    if len(m):
        k = ridge[m]
        alb[m] *= (1 + 0.14 * np.maximum(k, 0) * (1 + 0.8 * mid[m]) + 0.36 * np.minimum(k, 0))[:, None]
        ro[m] = np.minimum(ro[m], 0.90 - 0.10 * np.maximum(k, 0) + 0.05 * mid[m])
    m = np.nonzero((kind == CRIMSON) & (np.abs(orn - 0.05) < 0.02))[0]    # ribbons: frayed along both edges and at the end
    if len(m):
        q, x, t = p[m], np.abs(pat[m, 0]), pat[m, 1]
        e = 1 - x - 0.16 * np.abs(vnoise(q * 60, 31)) - 0.12 * np.abs(vnoise(q * 210, 32)) * (0.4 + t)
        end = 1 - t - 0.05 * np.abs(vnoise(q * np.array([260, 260, 12], F), 33)) - 0.03 * np.abs(vnoise(q * 45, 34))
        cut[m] = (e < 0) | (end < 0)
        alb[m] *= (1 + 0.35 * ss(0.22, 0.02, np.minimum(e, end * 6)) - 0.30 * ss(0.75, 0.0, x) * ss(0.2, -0.3, big[m]))[:, None]
    m = np.nonzero(kind == HORN)[0]                                  # hair: every lock is many strands, which part towards the tip
    if len(m):
        x, t, o = pat[m, 0], pat[m, 1], orn[m]
        layer = np.minimum(np.floor(o / 0.25 + 1e-3), 2)
        salt = o * 977.0
        n_ = np.array([8.0, 6.0, 4.0], F)[layer.astype(int)]
        a = x * n_ + 0.8 * np.sin(t * 6 + salt) * t + 0.35 * np.sin(t * 17 + salt * 1.7 + x * 3)
        k = np.floor(a)
        hx = lambda z: np.mod(np.sin(k * 12.9898 + salt * 78.233 + z) * 43758.5453, 1).astype(F)
        c = np.abs(a - k - 0.5) * 2
        far_ = np.array([0.74, 0.62, 0.50], F)[layer.astype(int)] + 0.36 * hx(1.0)
        thick = np.interp(layer, [0, 1, 2], [1.35, 1.12, 1.0]) * ss(far_, far_ - 0.42, t) * ss(-0.01, 0.05, t + 0.05 * hx(3.0))
        cut[m] = (c > thick) | ((np.abs(x) > 0.86) & (hx(5.0) < 0.5))
        tone = (0.62 + 0.75 * hx(2.0)) * np.interp(layer, [0, 1, 2], [0.52, 0.95, 1.25]) * (0.72 + 0.42 * (1 - c ** 2)) * (0.80 + 0.35 * t)
        alb[m] = (np.array(LOOK['horn'], F) * tone[:, None]) * (1 + 0.12 * (hx(7.0) - 0.5)[:, None] * np.array([1, 0, -1], F)) * (1 - 0.35 * dirt[m])[:, None]
        ro[m], me[m], h[m] = 0.50 + 0.12 * hx(4.0), 0.0, 0.0012 * np.sqrt(np.maximum(1 - c ** 2, 0))
    m = np.nonzero((kind == LEATHER) & (length(p - BOOK) < 0.12))[0]   # book: a double frame and a sun pressed into the lid
    if len(m):
        q = book_loc(p[m])
        x, z = q[:, 0], q[:, 2]
        e = np.minimum(0.050 - np.abs(x), 0.072 - np.abs(z))
        k = np.maximum(ss(0.0011, 0.0005, np.abs(e - 0.0085)), 0.8 * ss(0.0009, 0.0004, np.abs(e - 0.0125)))
        k = np.maximum(k, _sun(x, z * 0.82, 0.0165, 0.0270, 12, 0.0016)) * (np.abs(q[:, 1]) > 0.016)
        alb[m] = alb[m] * (1 - 0.35 * k)[:, None] + np.array([0.26, 0.25, 0.27], F) * (0.55 * k * ss(0.5, -0.3, mid[m]))[:, None]
        me[m], h[m] = np.maximum(me[m], 0.4 * k), h[m] - 0.0009 * k
    m = np.nonzero((kind == LINEN) & (orn > 0.5))[0]                 # rope: two strands laid round each other
    if len(m):
        q = p[m]
        belt = (q[:, 2] > 1.018) & (q[:, 2] < 1.072) & (np.abs(q[:, 0]) > 0.024)
        a = np.where(belt, np.arctan2(q[:, 0], -(q[:, 1] - 0.018)) * 0.15 + q[:, 2] * 0.7, q[:, 2] + q[:, 0] * 0.7)
        t = np.sin(a * 2 * np.pi / 0.0115)
        alb[m] = np.array([0.165, 0.148, 0.128], F) * ((0.62 + 0.38 * ss(-0.9, 0.5, t)) * (1 + 0.25 * mid[m]) * (1 - 0.4 * dirt[m]))[:, None]
        ro[m], h[m] = 0.92, 0.0012 * ss(-0.9, 0.6, t)
    m = np.nonzero((kind == CRIMSON) & (orn > 0.5))[0]               # stole: a sun between two scrolled panels
    if len(m):
        q, e = p[m], edge[m]
        x, z = np.abs(q[:, 0]) - 0.083, q[:, 2]
        k = _sun(x, z - 0.700, 0.0105, 0.0330, 16, 0.0024)
        for z0, s in ((0.762, 1), (0.638, -1)):
            for sx in (-1, 1):
                k = np.maximum(k, _spiral((x - sx * 0.0125) * sx, (z - z0) * s, 0.0110, 1.7, 0.0018))
                k = np.maximum(k, _spiral((x - sx * 0.0100) * -sx, (z - z0 - s * 0.0235) * s, 0.0080, 1.5, 0.0016))
            k = np.maximum(k, ss(0.0018, 0.0008, np.abs(x)) * (np.abs(z - z0 - s * 0.012) < 0.035))
        k = np.maximum(k, _frost(x, z - 0.812, 0.052, 0.0019))
        for a, b in ((0.0052, 0.0072), (0.0092, 0.0103)):
            k = np.maximum(k, 0.8 * ss(a, a + 0.0006, e) * ss(b + 0.0006, b, e))
        k = k * ss(0.60, -0.10, big[m] + 0.6 * mid[m])
        alb[m] = alb[m] * (0.82 - 0.05 * k)[:, None] * (1 - k[:, None]) + SILVER * k[:, None]
        me[m], ro[m] = 0.55 * k, 0.93 - 0.42 * k
        h[m] += 0.0008 * k
    m = np.nonzero(((kind == CLOTH) | (kind == CRIMSON)) & (np.abs(p[:, 0]) < 0.12) & (np.abs(p[:, 2] - LIGHT[2]) < 0.14) & (p[:, 1] < 0))[0]   # the song's light on the cloth around it
    if len(m):
        em[m] = np.maximum(em[m], 0.30 * np.exp(-(length(p[m] - LIGHT) / 0.052) ** 2))
    m = kind == SKIN                                                 # dead grey hands, dark in the creases
    if m.any():
        q = p[m]
        cr = np.abs(vnoise(q * 170, 24)) + 0.6 * np.abs(vnoise(q * 420, 25))
        alb[m] = np.array([0.108, 0.090, 0.082], F) * (1 + 0.45 * mid[m] - 0.60 * ss(0.22, 0.0, cr))[:, None] * (1 - 0.5 * dirt[m])[:, None]
        ro[m], h[m] = 0.80, 0.0004 * cr


LOOK = {
    'porcelain': (0.46, 0.45, 0.435),
    'plate': (0.200, 0.200, 0.215), 'worn': (0.58, 0.58, 0.62), 'dirt': (0.030, 0.028, 0.030), 'rough': 0.40, 'grime': 0.9, 'scratch': 0.35, 'cloud': 0.7, 'rust': 0.30,
    'cloth': (0.0295, 0.0335, 0.0520), 'crimson': (0.110, 0.108, 0.123), 'horn': (0.112, 0.106, 0.140), 'horn_ring': 0.0, 'leather': (0.052, 0.040, 0.033), 'trim': None, 'hem': None,
    'thread': 0.22, 'grain': 0.65, 'form': 0.28, 'ink': 0.65, 'weave': 0.6, 'band': (0.0, 0.0105), 'cord': (0.0065, 0.0165), 'hemline': None, 'mud': (0.031, 0.031, 0.041), 'mudline': (0.36, -0.06), 'mudk': 0.70, 'wounds': (), 'cracked': (),
    'hot': (0.16, 0.33, 1.0), 'core': (1.6, 1.5, 0), 'own': own,
    'strokes': face.STROKES,
}
RES = {'mask': 2.6, 'hood': 1.0, 'mantle': 1.75, 'robe': 0.55, 'under': 0.42, 'stole': 1.6, 'sleeve': 0.55, 'ribbon': 0.42, 'halo': 1.6, 'hand': 1.0, 'wrap': 1.0, 'hair': 0.9, 'cord': 1.5, 'book': 1.3, 'silver': 1.3, 'sword': 0.8, 'inside': 0.4, 'glow': 0.4}

BAKE = True                                                       # shade the figure by itself: hood on mantle, mantle on robe, every fold (eclipse_knight.occlusion)
LOD = 13000                                                       # triangles of the mesh for a distance, which low quality also shows close by
KEEP = {'inside': 1.0, 'glow': 1.0, 'seam': 0.3, 'sleeve': 0.35}  # what the thinning spares: the black behind his eyes, his light, the borders of the painted patches, and see mask()


# ------------------------------------------------------------------------------- head
def hood_shape(P):
    """Its smooth surface, and the edge that frames the face (> 0 where there is no cloth)."""
    L = lambda p: fold(P.head_local(p))

    def f(p):
        q = L(p)
        d = ellipsoid(q, (0, -0.022, 0.030), (0.106, 0.134, 0.134))
        d = smin(d, ellipsoid(q, (0, 0.010, 0.120), (0.052, 0.088, 0.050)), 0.055)                    # it comes to a soft point
        return smin(d, ellipsoid(q, (0, -0.026, -0.112), (0.166, 0.136, 0.110)), 0.105)

    def m(p):
        x, y, z = L(p).T
        w = at(z, [-0.245, -0.195, -0.150, -0.105, -0.060, 0.010], [0.001, 0.052, 0.094, 0.099, 0.096, 0.083])       # drawn together under the brooch
        arch = (1 - np.hypot(x / w, np.maximum(z - 0.010, 0) / 0.090)) * 0.08
        lip = y - at(z, [-0.24, -0.17, -0.13, -0.09, -0.004, 0.100, 0.14], [0.40, 0.20, 0.105, 0.056, 0.066, 0.112, 0.20])
        return np.maximum(np.where(y > -0.03, arch, -1), lip)
    low = lambda p: -0.150 + 0.012 * ss(0.05, -0.08, L(p)[:, 1]) - L(p)[:, 2]
    return f, m, low


def hood_grid(P, n, m):
    """Threads from the crown to the shoulders, columns from one edge of the opening round the back to the other. Seen from inside the head."""
    f, edge, low = hood_shape(P)
    c, r = v(0, 0.0, EYE - 0.035), np.arange(0.03, 0.42, 0.003)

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
    return D.resample(Q, m)


resample_path = lambda q, n: D.resample([q], n)[0]


def hood(P):
    global hood_lip
    _, hood_lip, _ = hood_shape(P)
    wt = lambda r, p: _mix(p, 'head', 'chest', 0.90 * ss(-0.090, -0.165, P.head_local(p)[:, 2]))
    S, C = hung(P)
    inside = lambda p: np.full(len(p), -0.05, F)
    G = C['hood'].copy()
    k = int(np.argmax(length(S['hood'][0] - S['hood'][-1]) > 0.010))                                  # above the arch the two edges are one seam
    G[[0, -1], :k + 1] = (G[:1, :k + 1] + G[-1:, :k + 1]) / 2
    out = tag([D.sew(G, S['hood'], 58, 24, inside, wt)], CRIMSON, lambda p: hood_lip(p), 0.30, 'hood')
    out[0].flat, out[0].cutout = None, False
    # its two ends run down to the brooch, flat on the mantle
    M = C['top'].reshape(-1, 3)
    M = M[M[:, 1] < 0]
    z, ends = np.linspace(-0.118, -0.262, 13), []
    x = at(z, [-0.262, -0.245, -0.195, -0.150, -0.118], [0.010, 0.016, 0.060, 0.098, 0.103])
    for s in (1, -1):
        base = np.stack([s * x, 0 * x, z + P.O[2]], 1)
        lie = np.array([M[np.argsort((M[:, 0] - q[0]) ** 2 + (M[:, 2] - q[2]) ** 2)[:4], 1].min() for q in base]) - 0.009
        base[:, 1] = np.convolve(np.pad(lie, 2, mode='edge'), np.ones(5) / 5, 'valid')
        rim_end = G[0 if s > 0 else -1, -1]
        base[0] = 0.5 * base[0] + 0.5 * rim_end
        path = resample_path(base, 16)
        out_ = np.array([s * 0.86, 0.30, 0.42])
        wide = np.interp(np.linspace(0, 1, 16), [0, 0.3, 0.8, 1], [0.030, 0.044, 0.036, 0.016])
        q = D.strip(path + out_ * (wide / 2)[:, None], np.tile(out_ * s, (16, 1)), wide, -0.05)
        q.w, q.cutout = wt(q.p, q.p), False
        out += tag([q], CRIMSON, None, 0.0, 'hood')
        ends.append(path)
    # the edge is turned over a cord, and frayed
    rim = np.concatenate([ends[0][:0:-1], G[0, :k:-1], (G[:1, k] + G[-1:, k]) / 2, G[-1, k + 1:], ends[1][1:]])
    rim = rim[np.concatenate([[True], length(np.diff(rim, axis=0)) > 1e-3])]
    rim = D.resample([rim], 76)[0]
    w = lambda p: _mix(p, 'head', 'chest', 0.90 * ss(-0.090, -0.165, P.head_local(p)[:, 2]))
    out += rod(rim.astype(F), ellipse(0.0072, 0.0062, 6), (0, 1, 0), (1 + 0.10 * np.sin(np.arange(76) * 2.3) + 0.06 * np.sin(np.arange(76) * 5.1))[:, None], CRIMSON, w, 'trim')
    return out


def mask(P):
    bone = lambda p: rigging.rigid(len(p), 'head')
    L = lambda p: fold(P.head_local(p))
    out = plate(P, face.surface, face.cut, (-0.10, -0.13, 1.54), (0.10, 0.0, 1.82), 10500, 0.0023, kind=PORCELAIN, w=bone, thick=0.004, hem=face.hem, name='mask')
    for q in out:                                                 # thinned for a distance, he keeps the edges of his eyes and mouth
        q.hold = np.where(np.maximum(face.eyes(q.p), face.mouth(q.p)) > -1.6 * face.K, 1.0, 0.25)
    egg = lambda p: ellipsoid(L(p), (0, -0.012, -0.022), (0.066, 0.080, 0.112))
    out += plate(P, egg, lambda p: np.maximum(0.018 - L(p)[:, 1], np.abs(L(p)[:, 2] + 0.038) - 0.068), (-0.10, -0.13, 1.54), (0.10, 0.0, 1.76), 620, 0.0060, kind=PORCELAIN, w=bone, orn=1.0, name='inside')
    return out


def hair(P):
    """Wavy locks: they lie along the cheeks from the eyes down, cover the corner of the jaw, and spread on the breast. Broad dark ones below, narrow ones above; the painter splits them into strands."""
    out, rng, under = [], np.random.default_rng(3), hood_shape(P)[0]
    w = lambda p: _mix(p, 'head', 'chest', 0.9 * ss(1.60, 1.50, p[:, 2]))
    for s in (1, -1):
        for layer, count, broad in ((0, 7, (0.024, 0.030)), (1, 11, (0.014, 0.020)), (2, 9, (0.007, 0.012))):
            for i in range(count):
                k = (i + 0.5 * (layer == 1)) / (count - 0.5)
                r = np.linspace(97 + 6 * k, 178 - 24 * k - rng.uniform(0, 14), 14)
                u = np.linspace(0, 1, 14)
                turn = rng.uniform(0, 6.28)
                wave = (0.4 + 1.9 * u) * np.sin(u * rng.uniform(8.5, 12.5) + turn)
                near = np.interp(r, [97, 104, 112, 121, 131, 141, 155, 176], [23.6, 23.4, 22.6, 21.0, 19.2, 17.6, 15.4, 10.4])
                wide = np.interp(r, [97, 104, 112, 121, 131, 141, 155, 176], [24.5, 26.5, 29.0, 31.0, 32.0, 31.0, 27.0, 18.0])
                x, z = (near + (wide - near) * k + wave) * face.K, face.EYE - (r - face.ROW) * face.K
                y = 0.044 - 0.026 * k + 0.0035 * layer + np.interp(r, [97, 121, 145, 176], [0, 0.018, 0.046, 0.066]) + 0.005 * np.cos(u * 11 + turn)
                on = face.depth(np.stack([x, 0 * x, z], 1).astype(F))
                y = np.where((x < 22 * face.K) & (r < 143), np.maximum(y, on + 0.004), y)
                path = np.stack([s * x, -y, z], 1)
                face_out = np.array([0.35 * s, -1.0, 0]) + np.array([0.5, 0, 0]) * rng.uniform(-1, 1)
                q = D.strip(path, np.cross(np.gradient(path, axis=0), face_out) * -1, rng.uniform(*broad) * np.interp(u, [0, 0.12, 0.7, 1], [0.75, 1, 1, 0.7]), 0.16)
                for _ in range(3):                                                             # it stays under the hood
                    d = under(q.p) + 0.014
                    q.p = (q.p - gradient(under, q.p) * np.maximum(d, 0)[:, None] * (q.p[:, 2] > 1.545)[:, None]).astype(F)
                q.w = w(q.p)
                out += tag([q], HORN, None, 0.25 * layer + rng.uniform(0, 0.2), 'hair')
    return out


def halo(P):
    """A sun of tarnished silver behind the head. The left side was struck off; the pieces still hang where they belong."""
    c, r, out = v(0, 0.128, EYE + 0.034), 0.228, []
    lean = lambda q: q - v(0, 0.24, 0) * (q[..., 2:] - c[2])
    pt = lambda a, k: lean(c + v(np.sin(a), 0, np.cos(a)) * k)
    bone = lambda p: rigging.rigid(len(p), 'head')
    for a0, a1, n in ((-124, 57, 34), (99, 123, 7)):
        a = np.radians(np.linspace(a0, a1, n))
        k = 1 + 0.05 * np.sin(np.arange(n) * 2.3)
        k[[0, -1]] = 0.80
        out += rod(np.array([pt(x, r) for x in a]), ellipse(0.0172, 0.0050, 8, 0.45), (0, 1, 0), k[:, None], STEEL, bone, 'halo')
        inner = np.array([pt(x, r - 0.0155) - v(0, 0.002, 0) for x in a])
        out += rod(inner, ellipse(0.0024, 0.0066, 5), (0, 1, 0), np.ones((n, 1)), STEEL, bone, 'halo')
    for deg, l, w in ((0, 0.096, 0.0105), (-22, 0.052, 0.0080), (22, 0.052, 0.0080), (-45, 0.070, 0.0092), (45, 0.070, 0.0092), (-67, 0.046, 0.0078), (-90, 0.094, 0.0105), (-106, 0.044, 0.0078), (-121, 0.068, 0.0088), (105, 0.044, 0.0078), (120, 0.066, 0.0088)):
        a, t = np.radians(deg), np.linspace(0, 1, 5)
        path = np.array([pt(a, r + 0.008 + l * x) for x in t])
        s = np.interp(t, [0, 0.12, 0.6, 1], [0.9, 1.0, 0.42, 0.03])
        out += rod(path, ellipse(w, 0.0050, 4), (0, 1, 0), s[:, None], STEEL, bone, 'halo')
    for deg, k, l in ((72, r + 0.018, 0.034), (86, r + 0.034, 0.044), (81, r - 0.006, 0.020)):              # splinters
        a = np.radians(deg)
        q, d = pt(a, k), v(np.sin(a + 0.5), 0.1, np.cos(a + 0.5))
        out += rod(np.array([q - d * l * 0.4, q, q + d * l * 0.6]), ellipse(0.0085, 0.0042, 4), (0, 1, 0), np.array([[0.15], [1.0], [0.04]]), STEEL, lambda p: rigging.rigid(len(p), 'hair1'), 'halo')
    return out


# ------------------------------------------------------------------------------- cut, hung and fallen (drape.py)
FOLD, WOOL = 0.013, 60.0                                          # depth of the folds of either mantle, and how stiff they are
TOP0, LOW0, ROBE0 = 0.030, 0.42, 0.40                             # how far from the front each cloth begins, in radians
_hung = {}


def hung(P, only=None):
    """Every garment of cloth: the surfaces they start on, and how they have fallen, each over the ones below it."""
    from meshkit import sculpt
    S, C = _hung.setdefault(id(P), ({}, {}))
    want = lambda k: k not in C and (only is None or k in only)
    ang = lambda a0, n: np.linspace(a0, 2 * np.pi - a0, n)
    if not S:
        z = np.linspace(1.545, 1.02, 90)
        for k, a0, lift, hem in (('top', TOP0, 0.018, hem_top), ('low', LOW0, 0.002, hem_low)):
            a = ang(a0, 161)
            r = D.envelope(lambda p: smin(smin(cone(p, *CAPE), P.arm(p) - 0.024, 0.060), P.torso(p) - 0.022, 0.02) - lift, a, z)
            Q = D.ring(a, r, z)
            if k == 'low':
                Q = Q[:, 11:]
            ends = [min(np.argmax(np.append(hem(q.astype(F)) > 0.016, True)) + 1, len(q)) for q in Q]
            S[k] = D.resample([q[:e] for q, e in zip(Q, ends)], 37)
        a, z = ang(ROBE0, 193), np.linspace(1.175, -0.085, 64)
        S['robe'] = D.ring(a, D.envelope(lambda p: cone(p, *ROBE), a, z), z)
        a, z = np.linspace(-np.pi + 0.02, np.pi - 0.02, 145), np.linspace(1.105, 0.050, 52)
        S['under'] = D.ring(a, D.envelope(lambda p: cone(p, *UNDER), a, z), z)
        S['sleeve'], S['hood'] = sleeve_grid(P, 96, 40), hood_grid(P, 89, 61)
        z = np.linspace(1.330, 0.505, 80)
        c, h = STOLE(z)
        y = np.arange(-0.30, 0.0, 0.002)
        for k, s in (('stoleL', 1), ('stoleR', -1)):
            Q = np.empty((13, 80, 3))
            for i, u in enumerate(np.linspace(-1, 1, 13)):
                x = c + s * h * u * 1.02                                                              # always from right to left, so that the cloth faces outwards
                q = np.stack([np.repeat(x, len(y)), np.tile(y, 80), np.repeat(z, len(y))], 1).astype(F)
                f = np.minimum(np.where(q[:, 2] < 1.19, cone(q, *ROBE), 0.05) - 0.030, P.torso(q) - 0.030).reshape(80, -1) <= 0
                Q[i] = np.stack([s * x, y[np.argmax(f, 1)], z], 1)
            Q[..., 1] = np.minimum.accumulate(Q[..., 1].min(0)[::1])[None] * 0.5 + Q[..., 1] * 0.5
            S[k] = Q
    trunk = sculpt(lambda p: smin(P.torso(p) - 0.006, P.arm(p) - 0.008, 0.02), (-0.70, -0.24, 0.80), (0.70, 0.24, 1.64), 0.014)
    tri = lambda q: (q[0], np.concatenate([q[1][:, [0, 1, 2]], q[1][:, [0, 2, 3]]]) if q[1].shape[1] == 4 else q[1])
    form = lambda f, k: tri(sculpt(lambda p: np.maximum(cone(p, *f) + k, p[:, 2] - 1.03), (-0.36, -0.26, -0.14), (0.36, 0.34, 1.06), 0.018))
    trunk = tri(trunk)
    row = lambda k, zs, vs: np.interp(-S[k][..., 2].mean(0), -np.array(zs, float), vs)
    if want('under'):
        R = D.ripple(S['under'], [(row('under', [1.04, 0.80, 0.10], [0.001, 0.007, 0.011]), 15)], seed=4)
        C['under'] = D.fall(R, R, ss(0.97, 1.03, R[..., 2]), [form(UNDER, 0.004)], frames=45, bend=0.4, name='under')
    if want('robe'):
        R = D.ripple(S['robe'], [(row('robe', [1.06, 0.95, 0.70], [0.0030, 0.0045, 0.0]), 34), (row('robe', [1.02, 0.80, 0.40, -0.05], [0.0, 0.010, 0.019, 0.023]), 14)], seed=2)
        C['robe'] = D.fall(R, R, ss(1.00, 1.05, R[..., 2]), [form(ROBE, 0.012)], frames=50, bend=0.4, name='robe')
    if want('sleeve'):
        d, H = P.arm_dir, sleeve_axes(P)[0]
        u = (S['sleeve'] - P.S) @ d
        R = D.ripple(S['sleeve'], [(ss(0.18, 0.40, u.mean(0)) * 0.020, 9)], closed=True, seed=6)
        C['sleeve'] = D.fall(R, R, ss(0.20, 0.13, u), [trunk], closed=True, down=H, frames=45, bend=4.0, name='sleeve')
    for k in ('stoleL', 'stoleR'):
        if want(k):
            R = S[k].copy()
            C[k] = D.fall(R, R, ss(1.16, 1.24, R[..., 2]), [trunk, D.solid(C['robe'])], frames=45, bend=6.0, mass=0.4, name=k)
    if want('low'):
        t = np.linspace(0, 1, S['low'].shape[1])
        R = D.ripple(S['low'], [(FOLD * ss(0.25, 1.0, t), 9)], seed=8)
        arm = D.solid(C['sleeve'], True)
        arms_ = [arm, (arm[0] * np.array([-1, 1, 1], F), arm[1][:, ::-1])]
        C['low'] = D.fall(D.lift(R, 0.018 * ss(0.15, 0.6, t)), R, ss(1.36, 1.41, S['low'][..., 2]), [trunk, D.solid(C['robe']), D.solid(C['stoleL']), D.solid(C['stoleR'])] + arms_, frames=45, bend=WOOL, mass=0.4, name='low')
    if want('top'):
        t = np.linspace(0, 1, S['top'].shape[1])
        R = D.ripple(S['top'], [(FOLD * ss(0.30, 1.0, t), 10)], seed=9)
        q = S['top']
        held = np.maximum(ss(1.42, 1.46, q[..., 2]), ss(0.05, 0.02, np.abs(q[..., 0])) * (q[..., 1] < 0) * ss(1.38, 1.40, q[..., 2]))
        C['top'] = D.fall(D.lift(R, 0.030 * ss(0.15, 0.6, t)), R, held, [trunk, D.solid(C['low']), D.solid(C['stoleL']), D.solid(C['stoleR'])], frames=45, bend=WOOL, mass=0.4, name='top')
    if want('hood'):
        t = np.linspace(0, 1, 61)
        R = D.ripple(S['hood'], [(0.0075 * ss(0.35, 0.75, t), 9)], seed=5)
        edge = np.minimum(np.arange(89), np.arange(89)[::-1])[:, None]
        held = np.maximum(ss(5.0, 1.0, edge), 0.9 * ss(0.32, 0.10, t)[None])
        skull = tri(sculpt(lambda p: hood_shape(P)[0](p) + 0.026, (-0.26, -0.24, 1.42), (0.26, 0.28, 1.92), 0.012))
        C['hood'] = D.fall(D.lift(R, 0.020 * ss(0.5, 1.0, t)), R, held, [skull, D.solid(C['top'])], frames=50, bend=12.0, mass=0.45, name='hood')
    return S, C


STOLE = lambda z: (at(z, [0.53, 0.80, 1.30], [0.089, 0.083, 0.080]), at(z, [0.53, 1.30], [0.0430, 0.0380]))   # middle and half width of either end


def sleeve_axes(P):
    """The way a sleeve hangs from the arm, and across: this side of the arm points at the ground once the elbow is bent."""
    H = v(0, 1, 0) - P.hand_out
    H = H / np.linalg.norm(H)
    return H, np.cross(P.arm_dir, H)


SLEEVE = ([0.05, 0.14, 0.24, 0.32, 0.40, 0.48, 0.56], [0.060, 0.064, 0.112, 0.190, 0.262, 0.322, 0.350], [0.056, 0.055, 0.058, 0.064, 0.072, 0.080, 0.084], [0.056, 0.054, 0.052, 0.050, 0.050, 0.050, 0.050])


def sleeve_grid(P, n, m):
    """Rings round the arm, from the shoulder to the hem; the hanging side reaches further along the arm."""
    (H, N), d = sleeve_axes(P), P.arm_dir
    t, a = np.linspace(0, 1, m), np.pi - np.arange(n) * 2 * np.pi / n
    out = np.empty((n, m, 3))
    for i, x in enumerate(a):
        u = np.linspace(0.075, 0.44, m)
        for _ in range(12):                                                                            # the hem depends on how deep it hangs there
            lo, w, hi = (np.interp(u, SLEEVE[0], k) for k in SLEEVE[1:])
            y = (lo - hi) / 2 + (lo + hi) / 2 * np.cos(x)
            u = 0.075 + t * (0.440 + 0.125 * max(y[-1], 0) - 0.075)
        out[i] = P.S + u[:, None] * d + y[:, None] * H + (w * np.sin(x))[:, None] * N
    return out


# ------------------------------------------------------------------------------- mantle, sleeves, arms
CAPE = ([1.05, 1.22, 1.314, 1.352, 1.428, 1.476, 1.53], [0.322, 0.311, 0.288, 0.268, 0.218, 0.176, 0.105], [0.176, 0.170, 0.160, 0.152, 0.136, 0.118, 0.088], [0.030, 0.026, 0.022, 0.020, 0.018, 0.018, 0.018])


def mantle(P):
    def surf(p, lift, seed):
        a = np.arctan2(p[:, 0], -(p[:, 1] - 0.02))
        g = ss(1.47, 1.22, p[:, 2])
        d = smin(cone(p, *CAPE), P.arm(p) - 0.024, 0.060)
        d = smin(d, P.torso(p) - 0.022, 0.02)
        q = np.hypot(p[:, 0], p[:, 2] - 1.418)
        d = d - 0.0042 * np.exp(-(q / 0.115) ** 2) * ss(0.020, 0.055, q) * ss(1.432, 1.405, p[:, 2]) * (p[:, 1] < 0) * np.sin(np.arctan2(p[:, 0], 1.418 - p[:, 2]) * 9 + 0.6)
        return d - lift - g * (0.0120 * np.sin(a * 9 + seed + 0.9 * np.sin(p[:, 2] * 9 + seed)) + 0.0040 * np.sin(a * 23 + 1.3 * seed))

    def w(p, most=0.62):
        r, u = rigging.rigid(len(p), 'chest'), most * ss(0.11, 0.32, np.abs(p[:, 0]))
        r[:, rigging.ID['chest']] = 1 - u
        for n, s in (('L', 1), ('R', -1)):
            r[:, rigging.ID['upper' + n]] = u * (p[:, 0] * s > 0)
        return r
    top = lambda p: surf(p, 0.016, 0.4)
    S, C = hung(P)
    turn = lambda p: np.arctan2(np.abs(p[:, 0]), -(p[:, 1] - 0.02))
    side = lambda p, a: (a - turn(p)) * np.hypot(p[:, 0], p[:, 1] - 0.02)                               # > 0 beyond the front edge
    m_top = lambda p: np.maximum(np.maximum(hem_top(p), side(p, TOP0 + 0.004)), np.where(p[:, 1] < 0.02, 1.25 * np.maximum(p[:, 2] - 1.418, 0) - np.abs(p[:, 0]), p[:, 2] - 1.545))
    m_low = lambda p: np.maximum(np.maximum(hem_low(p), side(p, LOW0 + 0.004)), p[:, 2] - 1.480)
    out = tag([D.sew(C['top'], S['top'], 120, 12, m_top, lambda r, p: w(r))], CLOTH, m_top, 1.0, 'mantle')
    out += tag([D.sew(C['low'], S['low'], 108, 12, m_low, lambda r, p: w(r, 0.70))], CLOTH, m_low, 0.9, 'mantle')

    # the brooch that closes hood and mantle
    chest = lambda p: rigging.rigid(len(p), 'chest')
    near = np.concatenate([C[k].reshape(-1, 3) for k in ('top', 'hood')])
    near = near[(np.abs(near[:, 0]) < 0.030) & (np.abs(near[:, 2] - 1.418) < 0.024) & (near[:, 1] < 0)]
    c = v(0, near[:, 1].min() - 0.006, 1.418)
    z = np.array([0.010, -0.002, -0.0045, -0.0050, -0.0095, -0.0145, -0.0175, -0.0185])
    out += rod(np.stack([0 * z, c[1] + z, 0 * z + c[2]], 1), ellipse(0.0245, 0.0290, 20), (0, 0, 1), np.array([[1.0], [1.12], [1.08], [0.84], [0.80], [0.60], [0.32], [0.03]]), STEEL, chest, 'silver')
    for i in range(14):
        a = (i + 0.5) * np.pi / 7
        k = c + v(np.cos(a) * 0.0290, 0, np.sin(a) * 0.0250)
        big = 1.45 if abs(np.sin(a)) < 0.25 else 1.0
        out += rod(k + np.array([0.004, -0.004, -0.0068, -0.0080])[:, None] * v(0, big, 0), ellipse(0.0040 * big, 0.0040 * big, 6), (0, 0, 1), np.array([[1.0], [1.0], [0.72], [0.1]]), STEEL, chest, 'silver')
    # the light that sings: a small flame before the breast, held by nothing (the game adds its glow)
    t = np.linspace(-1, 1, 9)
    LIGHT[1] = project(lambda p: smin(P.torso(p) - 0.014, cone(p, *UNDER), 0.03), np.array([(0, -0.16, LIGHT[2])], F), 14, 1.0, 0.03)[0, 1] - 0.024
    out += rod(LIGHT + np.stack([0 * t, 0 * t, 0.021 * t + 0.004 * (t + 1)], 1), ellipse(0.0100, 0.0100, 8), (0, 1, 0), (np.sqrt(np.maximum(1 - t ** 2, 0.002)) * (1 - 0.35 * t))[:, None], GLOW, chest, 'glow')
    return out


def sleeves(P):
    S, d = P.S, P.arm_dir
    H = v(0, 1, 0) - P.hand_out
    H = H / np.linalg.norm(H)                                      # this side of the arm points at the ground once the elbow is bent
    N = np.cross(d, H)
    U = [0.05, 0.14, 0.24, 0.32, 0.40, 0.48, 0.56]

    def f(p):
        q = p - S
        u, a, b = q @ d, q @ H, q @ N
        lo, w, hi = at(u, U, [0.060, 0.064, 0.090, 0.145, 0.220, 0.300, 0.350]), at(u, U, [0.056, 0.055, 0.055, 0.058, 0.064, 0.070, 0.072]), at(u, U, [0.056, 0.054, 0.052, 0.050, 0.050, 0.050, 0.050])
        A_, c = (lo + hi) / 2, (lo - hi) / 2
        g = ss(0.18, 0.40, u)
        wave = 0.0085 * np.sin(a * 42 + u * 10 + np.sign(b) * 0.9) + 0.0040 * np.sin(a * 95 + 2 * np.sign(b))
        return (np.hypot((a - c) / A_, b / w) - 1) * w * 0.95 - g * wave * ss(0.0, 0.02, np.abs(b))


    def m(p):
        q = p - S
        u, a = q @ d, q @ H
        rag = 0.030 * np.abs(vnoise(p * 34, 3)) + 0.010 * vnoise(p * 95, 4)
        return np.maximum(0.075 - u, u - 0.415 - 0.125 * np.maximum(a, 0) + rag + 0.006 * vnoise(p * 260, 5))

    def w(p):
        u, a = np.clip((p - S) @ d, 0.02, 0.47), (p - S) @ H
        r = rigging.body_weights(P, (S + u[:, None] * d).astype(F))
        k = ss(0.030, 0.150, a) * ss(0.12, 0.28, u)                                                   # the hanging part has a bone of its own, which the game turns towards the ground
        r *= (1 - k)[:, None]
        r[:, rigging.ID['cape1']] += k
        return r
    G, C = hung(P)
    out = both(tag([D.sew(C['sleeve'], G['sleeve'], 64, 14, m, lambda r, p: w(r), closed=True)], CRIMSON, m, 0.20, 'sleeve'))
    for q in out:
        if q.p[:, 0].mean() < 0:                                                                       # cape1 carries the left sleeve, cape2 the right one
            q.w[:, [rigging.ID['cape1'], rigging.ID['cape2']]] = q.w[:, [rigging.ID['cape2'], rigging.ID['cape1']]]
    return out


def arms(P):
    S, d = P.S, P.arm_dir
    um = lambda p: (p - S) @ d
    turn = lambda p: np.arctan2((p - S) @ P.hand_out, (p - S) @ P.hand_fwd)
    f = lambda p: P.arm(p) - 0.0045 - 0.0030 * np.abs(np.sin(um(p) * np.pi / 0.026 + 0.5 * turn(p) + 0.8 * vnoise(p * 22, 6)))
    c = S + d * 0.44
    out = both(plate(P, f, lambda p: np.maximum(0.315 - um(p), um(p) - 0.552 - 0.010 * vnoise(p * 30, 9)), c - 0.17, c + 0.17, 2000, 0.0054, kind=LINEN, thick=0.004, name='wrap'))
    with fewer(0.28):
        for q in outfit.build_hands(P, SPEC, False):
            q.kind, q.mask, q.orn, q.flip, q.label = SKIN, None, 0.0, False, 'hand'
            q.c = q.c / np.maximum(q.c.max(0), 1e-3)
            out.append(q)
    return out


# ------------------------------------------------------------------------------- robes
ROBE = ([-0.08, 0.02, 0.12, 0.29, 0.57, 0.76, 0.95, 1.05, 1.20], [0.200, 0.228, 0.240, 0.232, 0.206, 0.186, 0.163, 0.147, 0.146], [0.150, 0.168, 0.174, 0.162, 0.145, 0.133, 0.124, 0.119, 0.112], [0.090, 0.072, 0.056, 0.036, 0.027, 0.024, 0.022, 0.018, 0.010])
UNDER = ([0.02, 0.12, 0.30, 0.57, 0.80, 1.00, 1.10], [0.110, 0.140, 0.168, 0.172, 0.160, 0.142, 0.136], [0.100, 0.128, 0.146, 0.142, 0.128, 0.116, 0.110], [0.050, 0.040, 0.020, 0.008, 0.008, 0.008, 0.006])


def cloth_w(P, p):
    """Below the belt the robe hangs from the hips and leans with the legs nobody sees, so it folds when the cantor kneels."""
    w = rigging.body_weights(P, p, legs=False)
    z, H = p[:, 2], w[:, rigging.ID['hips']].copy()
    k = ss(0.98, 0.55, z) * 0.70
    k = k + np.maximum(ss(1.0, 0.875, z) * 0.95 - k, 0) * ss(0.11, 0.02, p[:, 1])
    s, shin = ss(-0.10, 0.10, p[:, 0]), ss(0.62, 0.30, z) * 0.85
    w[:, rigging.ID['hips']] = H * (1 - k)
    for n, m in (('L', s), ('R', 1 - s)):
        w[:, rigging.ID['thigh' + n]] += H * k * m * (1 - shin)
        w[:, rigging.ID['shin' + n]] += H * k * m * shin
    return w


def torn(a, z, n, tip, cut, seed, half):
    """> 0 outside a hem that is torn into n tapering strips: `tip` is how low each one reaches, `cut` where the tears begin."""
    rng = np.random.default_rng(seed)
    lo, hi = rng.uniform(*tip, n), rng.uniform(*cut, n)
    t = (a / (2 * np.pi) % 1) * n + 0.22 * np.sin(a * 3 + seed)
    i = np.floor(t).astype(int) % n
    x = np.abs(t - np.floor(t) - 0.5) * 2
    top = np.where(t - np.floor(t) < 0.5, hi[i], hi[(i + 1) % n])                                      # neighbours share the height of the tear between them
    u = np.clip((z - lo[i]) / (top - lo[i]), -0.4, 1.25)
    return (x - np.sign(u) * np.abs(u) ** 0.62) * half


def robes(P):
    wf = lambda p: cloth_w(P, p)
    th = lambda p: np.arctan2(p[:, 0], -(p[:, 1] - 0.03))
    lim = ((-0.36, -0.26, -0.12), (0.36, 0.34, 1.22))
    S, C = hung(P)
    rm = lambda p: np.maximum(np.maximum(p[:, 2] - 1.170, (ROBE0 + 0.01 - np.abs(np.arctan2(p[:, 0], -(p[:, 1] - 0.02)))) * 0.2), torn(th(p), p[:, 2], 10, (-0.07, 0.09), (0.12, 0.30), 5, 0.062) + 0.004 * vnoise(p * 40, 7) + 0.005 * vnoise(p * np.array([260, 260, 22], F), 8))
    out = tag([D.sew(C['robe'], S['robe'], 144, 20, rm, lambda r, p: wf(p))], CRIMSON, rm, 0.0, 'robe')
    um = lambda p: np.maximum(p[:, 2] - 1.10, torn(th(p), p[:, 2], 10, (0.06, 0.18), (0.20, 0.33), 9, 0.042) + 0.004 * vnoise(p * 40, 8) + 0.005 * vnoise(p * np.array([260, 260, 22], F), 9))
    out += tag([D.sew(C['under'], S['under'], 72, 12, um, lambda r, p: wf(p))], CLOTH, um, 0.0, 'under')
    void = ([0.16, 0.40, 0.70], [0.015, 0.085, 0.125], [0.012, 0.070, 0.100], [0.050, 0.025, 0.012])
    out += plate(P, lambda p: cone(p, *void), lambda p: np.maximum(p[:, 2] - 0.70, 0.19 - p[:, 2]), *lim, 500, 0.0120, kind=PORCELAIN, w=wf, orn=1.0, name='inside')

    def body(p):
        return smin(P.torso(p) - 0.013, P.arm(p) - 0.014, 0.035) - 1.2 * outfit.cloth_folds(P, p)
    bm = lambda p: np.maximum(np.maximum(np.where(np.abs(p[:, 0]) < 0.17, -1, ((fold(p) - P.S) @ P.arm_dir) - 0.13), p[:, 2] - 1.500), np.where(np.abs(p[:, 0]) < 0.22, 1.040 - p[:, 2], -1))
    out += plate(P, body, bm, (-0.36, -0.19, 1.00), (0.36, 0.19, 1.53), 3600, 0.0080, kind=CLOTH, thick=0.005, name='under')
    neck = lambda p: capsule(p, (0, 0.006, 1.46), (0, 0.000, 1.60), 0.066, 0.058) - 0.0030 * np.sin(p[:, 2] * 210 + 6 * p[:, 0])
    out += plate(P, neck, lambda p: np.maximum(p[:, 2] - 1.585 - 0.10 * p[:, 1], 1.455 - p[:, 2]), (-0.10, -0.10, 1.44), (0.10, 0.11, 1.61), 900, 0.0058, kind=CLOTH, w=lambda p: _mix(p, 'chest', 'neck', 0.7 * ss(1.47, 1.56, p[:, 2])), thick=0.006, name='under')

    # the stole, lying on robe and chest
    def sm(p):
        x, z = np.abs(p[:, 0]), p[:, 2]
        return np.maximum(np.abs(x - STOLE(z)[0]) - STOLE(z)[1], 0.522 + 0.42 * np.abs(x - 0.060) - z)
    for k in ('stoleL', 'stoleR'):
        out += tag([D.sew(C[k], S[k], 6, 26, sm, lambda r, p: wf(p))], CRIMSON, sm, 1.0, 'stole')
    for s in (1, -1):
        for x, z in ((0.056, 0.520), (0.122, 0.546)):                                                  # a little bell at each corner
            k = 'stoleL' if s > 0 else 'stoleR'                                                       # wherever that corner has come to lie
            q = C[k].reshape(-1, 3)[length(S[k].reshape(-1, 3) - np.array([s * x, S[k][3, -1, 1], z])).argmin()].astype(F)
            t = np.array([0.008, 0.000, -0.010, -0.016, -0.026, -0.034, -0.036])
            out += rod(q + t[:, None] * v(0, 0, 1), ellipse(0.0125, 0.0125, 8), (0, 1, 0), np.array([[0.12], [0.25], [0.40], [0.72], [0.86], [1.0], [0.5]]), STEEL, wf, 'silver')
    return out


def ribbons(P):
    """Long strips torn from the robe, that float behind it."""
    wf = lambda p: cloth_w(P, p)
    out = []
    lanes = [((0.040, 0.150, 1.120), (0.058, 0.168, 0.86), (0.100, 0.205, 0.52), (0.150, 0.262, 0.24), (0.142, 0.318, 0.02)), ((0.088, 0.142, 1.120), (0.145, 0.166, 0.82), (0.232, 0.200, 0.50), (0.282, 0.248, 0.32), (0.272, 0.305, 0.13)),
             ((0.126, 0.110, 1.120), (0.205, 0.130, 0.80), (0.305, 0.150, 0.52), (0.340, 0.188, 0.38), (0.322, 0.235, 0.24)), ((0.170, 0.060, 0.60), (0.222, 0.092, 0.34), (0.262, 0.150, 0.12), (0.330, 0.250, 0.00), (0.420, 0.350, -0.02))]
    rng = np.random.default_rng(12)
    for s in (1, -1):
        for i, lane in enumerate(lanes):
            j = rng.uniform(-0.022, 0.022, (5, 3)) * np.array([0, 0.3, 0.7, 1, 1.4])[:, None]
            path = spline(((np.array(lane) + j) * v(s, 1, 1)).astype(F), 26)
            t = np.linspace(0, 1, 26)
            k = np.interp(t, [0, 0.15, 0.6, 0.85, 1], [0.70, 1.0, 0.95, 0.62, 0.25]) * (1 + 0.10 * np.sin(t * 17 + i * 2 + s))
            roll = 0.55 * np.sin(t * rng.uniform(4, 7) + rng.uniform(0, 6.28)) * t                     # it turns a little in the air
            a = np.array([1.0, 0.35 * s, 0])[None] * np.cos(roll)[:, None] + np.array([-0.35 * s, 1.0, 0.0])[None] * np.sin(roll)[:, None]
            q = D.strip(path, a, 2 * (0.028, 0.026, 0.022, 0.030)[i] * k, 0.10 * np.sin(rng.uniform(0, 6.28)))
            q.w = wf(q.p)
            out += tag([q], CRIMSON, None, 0.05, 'ribbon')
    return out


def belt(P):
    wf = lambda p: cloth_w(P, p)
    out, a = [], np.linspace(0, 2 * np.pi, 49)
    for k, (z0, r, tilt) in enumerate(((1.052, 0.011, 0.006), (1.036, 0.012, -0.010))):
        n = 1 + 0.16 * np.sin(np.arange(49) * 2.6 + k)
        x = at(z0, ROBE[0], ROBE[1]) + r
        y = at(z0, ROBE[0], ROBE[2]) + r
        out += rod(np.stack([np.sin(a) * x, -np.cos(a) * y + 0.018, z0 + tilt * np.sin(a + 0.6)], 1), ellipse(0.0062, 0.0062, 5), (0, 0, 1), n[:, None], LINEN, wf, 'cord')
    y0 = -(at(1.045, ROBE[0], ROBE[2]) + 0.012 - 0.018)
    for q in (((-0.016, y0, 1.058), (0.004, y0 - 0.012, 1.046), (0.018, y0, 1.030)), ((0.016, y0, 1.060), (-0.004, y0 - 0.013, 1.044), (-0.018, y0, 1.030))):
        out += rod(spline(np.array(q, F), 7), ellipse(0.0072, 0.0072, 6), (0, 1, 0), np.ones((7, 1)), LINEN, wf, 'cord')
    for x, z1 in ((-0.020, 0.905), (0.014, 0.885)):
        z = np.linspace(1.035, z1, 14)
        out += rod(np.stack([x + 0.004 * np.sin(z * 40), y0 - 0.006 - 0.05 * (1.035 - z), z], 1), ellipse(0.0050, 0.0050, 5), (0, 1, 0), (1 + 0.18 * np.sin(np.arange(14) * 2.6))[:, None], LINEN, wf, 'cord')
        q = v(x + 0.004 * np.sin(z1 * 40), y0 - 0.006 - 0.05 * (1.035 - z1), z1)
        out += rod(q + np.array([0.004, -0.004, -0.010, -0.030, -0.044])[:, None] * v(0, 0, 1), ellipse(0.0105, 0.0105, 7), (0, 1, 0), np.array([[0.4], [1.0], [0.72], [0.95], [0.60]]), LINEN, wf, 'cord')

    # the hymn book on its left hip
    g = 0.80
    n, s = v(np.sin(g), -np.cos(g), 0), v(np.cos(g), np.sin(g), 0)
    side = lambda z: project(lambda p: cone(p, *ROBE), np.array([v(0, 0.03, z) + n * 0.17], F), 16, 1.0, 0.03)[0]      # where the robe is, there
    c = side(0.945) + n * 0.0275
    global BOOK
    BOOK = c
    u = v(0, 0, 1) + s * 0.10
    u = u / np.linalg.norm(u)
    s = np.cross(u, n) * np.sign(np.cross(u, n) @ s)
    R = np.stack([s, n, u], 1)
    loc = lambda p: (p - c) @ R
    global book_loc
    book_loc = loc
    hold = lambda p: cloth_w(P, np.tile(c + v(0, 0, 0.03), (len(p), 1)).astype(F))
    lim, solid = (c - 0.12, c + 0.12), lambda p: np.full(len(p), -0.05, F)

    def cover(p):
        q = loc(p)
        d = box(q, v(0, 0, 0), v(0.050, 0.0225, 0.072), 0.004)
        return smax(d, -box(q, v(0.012, 0, 0), v(0.050, 0.0160, 0.090), 0.002), 0.002) - 0.0012 * ss(0.006, 0.004, np.abs(np.abs(q[:, 0]) - 0.036)) * (np.abs(q[:, 2]) < 0.06) * (np.abs(q[:, 1]) > 0.018)
    out += plate(P, cover, solid, *lim, 1900, 0.0042, kind=LEATHER, w=hold, name='book')
    out += plate(P, lambda p: box(loc(p), v(0.002, 0, 0), v(0.044, 0.0165, 0.067), 0.002), solid, *lim, 300, 0.0070, kind=LINEN, w=hold, name='book')
    W = lambda x, y, z: c + R @ np.array([x, y, z], F)
    for x in (-0.043, 0.043):
        for z in (-0.064, 0.064):                                                                      # silver corners and a sun on the lid
            out += rod(np.array([W(x, 0.020, z), W(x, 0.0258, z)]), ellipse(0.0085, 0.0085, 4), u, np.array([[1.0], [0.7]]), STEEL, hold, 'silver')
    out += rod(np.array([W(0, 0.020, 0), W(0, 0.0262, 0), W(0, 0.0285, 0)]), ellipse(0.0125, 0.0165, 8), u, np.array([[1.0], [0.8], [0.3]]), STEEL, hold, 'silver')
    out += rod(np.array([W(0.048, 0.022, 0), W(0.0545, 0.010, 0), W(0.0545, -0.010, 0), W(0.048, -0.022, 0)]), ellipse(0.0022, 0.0080, 5), u, np.ones((4, 1)), STEEL, hold, 'silver')
    for x in (-0.030, 0.026):
        top = side(1.045) + s * x * 0.8 + n * 0.017
        out += rod(spline(np.array([W(x, 0.0, 0.070), (W(x * 0.9, -0.002, 0.084) + top) / 2 + n * 0.004, top, top - n * 0.012 + v(0, 0, 0.006)], F), 8), ellipse(0.0030, 0.0055, 5), s, np.ones((8, 1)), LEATHER, hold, 'cord')
    return out


# ------------------------------------------------------------------------------- the bell staff
FAR = 10.0


def staff(P):
    """What it conducts with: a broken halo on a pole, two bells, and the cold light its bolts leave from (0.84 m above the fist, as the game expects)."""
    from meshkit import outward
    out = []

    def bar(path, sec, up, sc, kind):
        out.extend(rod(np.asarray(path, F), sec, up, np.asarray(sc, F), kind, 'weaponR', 'sword'))
    y = np.array([-0.80, -0.76, -0.70, -0.69, -0.45, -0.20, -0.12, 0.12, 0.16, 0.40, 0.56, 0.585, 0.60, 0.64, 0.655, 0.68, 0.715])
    r = np.array([0.05, 0.60, 1.05, 0.80, 0.84, 0.82, 0.86, 0.86, 0.82, 0.80, 0.78, 1.35, 1.45, 1.10, 1.70, 1.50, 0.70])
    bar(np.stack([0 * y, y, 0 * y], 1), ellipse(0.0135, 0.0135, 8), (0, 0, 1), r[:, None], STEEL)
    g = np.linspace(-0.13, 0.13, 27)
    bar(np.stack([0 * g, g, 0 * g], 1), ellipse(0.0150, 0.0150, 7), (0, 0, 1), (1 + 0.07 * np.sin(np.arange(27) * 2.4))[:, None], LEATHER)
    c, R = np.array([0, 0.840, 0]), 0.122
    pt = lambda a, k: c + np.array([np.sin(a), np.cos(a), 0]) * k
    for a0, a1, n in ((-180, 38, 30), (74, 180, 16)):                                                   # it lacks the same piece as the halo
        a = np.radians(np.linspace(a0, a1, n))
        k = np.ones(n)
        k[-1 if a1 < 100 else 0] = 0.62
        bar([pt(x, R) for x in a], ellipse(0.0100, 0.0062, 6, 0.6), (0, 0, 1), k[:, None], STEEL)
    for deg, l in ((0, 0.105), (-30, 0.050), (-60, 0.062), (-90, 0.080), (-122, 0.046), (92, 0.072), (122, 0.046), (30, 0.044)):
        a, t = np.radians(deg), np.linspace(0, 1, 4)
        bar([pt(a, R + 0.004 + l * x) for x in t], ellipse(0.0085, 0.0055, 4), (0, 0, 1), np.interp(t, [0, 0.2, 1], [0.9, 1.0, 0.04])[:, None], STEEL)
    t = np.linspace(-1, 1, 7)
    bar([c + np.array([0, x * 0.058, 0]) for x in t], ellipse(0.0300, 0.0300, 6), (0, 0, 1), np.interp(np.abs(t), [0, 0.35, 1], [1, 0.86, 0.03])[:, None], GLOW)
    for a in (0, 120, 240):                                                                            # claws round the light
        q = np.array([np.sin(np.radians(a)), 0, np.cos(np.radians(a))])
        bar(spline(np.array([(0, 0.712, 0), np.array([0, 0.752, 0]) + q * 0.034, np.array([0, 0.800, 0]) + q * 0.040, np.array([0, 0.842, 0]) + q * 0.031], F), 7), ellipse(0.0052, 0.0052, 5), (0, 1, 0.1), np.linspace(1, 0.15, 7)[:, None], STEEL)
    for s in (1, -1):
        x = s * 0.078
        bar([(x, 0.752, 0), (x, 0.728, 0)], ellipse(0.0022, 0.0022, 4), (0, 0, 1), np.ones((2, 1)), STEEL)
        b = np.array([0.730, 0.722, 0.712, 0.700, 0.684, 0.672, 0.668, 0.672])
        bar(np.stack([0 * b + x, b, 0 * b], 1), ellipse(0.0270, 0.0270, 10), (0, 0, 1), np.array([0.10, 0.36, 0.55, 0.64, 0.74, 1.0, 1.02, 0.80])[:, None], STEEL)
        bar([(x, 0.690, 0), (x, 0.664, 0), (x, 0.654, 0)], ellipse(0.0070, 0.0070, 5), (0, 0, 1), np.array([[0.4], [1.0], [0.4]]), STEEL)
    for s, l in ((1, 0.30), (-1, 0.21)):                                                                # torn strips tied under the crown
        t = np.linspace(0, 1, 12)
        bar(np.stack([s * (0.016 + 0.030 * t + 0.010 * np.sin(t * 7)), 0.600 - l * t, 0.010 * np.sin(t * 9 + s)], 1), ellipse(0.0022, 0.0170, 5), (1, 0, 0.4), np.stack([np.ones(12), np.interp(t, [0, 0.2, 0.8, 1], [0.5, 1, 0.7, 0.05])], 1), CRIMSON)
    w = v(-1, 1, 1)
    o, d = P.W * w + P.arm_dir * w * 0.074, P.arm_dir * w
    for q in out:
        l = q.p / P.k
        q.p = (o + l[:, :1] * d + l[:, 1:2] * P.hand_fwd + l[:, 2:] * np.cross(d, P.hand_fwd)).astype(F)
        q.f = outward(q.p, A.tris_of(q.f))
        q.rest, q.n = (l + v(FAR, 0, 0)).astype(F), None
        q.w = rigging.rigid(len(l), 'weaponR')
    return out


def stance(P, parts):
    """Sloping shoulders and hanging arms, as on the sheet: the arms sit lower and closer than on the standard body."""
    B, J = rigging.BONES, P.J
    M, T, new = np.tile(np.eye(3), (len(B), 1, 1)), np.zeros((len(B), 3)), {}
    for s, k in (('L', 1), ('R', -1)):
        t, o = k * np.radians(9), np.asarray(J['upper' + s], float)
        R = np.array([[np.cos(t), 0, np.sin(t)], [0, 1, 0], [-np.sin(t), 0, np.cos(t)]])
        for n in [q + s for q in ['upper', 'fore', 'hand', 'weapon'] + [f + str(i) for f in rigging.FINGERS for i in (1, 2, 3)]] + ['cape1' if s == 'L' else 'cape2']:
            i = rigging.ID[n]
            M[i], T[i] = R, o - R @ o + np.array([-0.016 * k, 0.004, -0.044])
            if n in J and n[:4] != 'cape':
                new[n] = (R @ np.asarray(J[n], float) + T[i]).astype(F)
    for q in parts:
        w = q.w / np.maximum(q.w.sum(1, keepdims=True), 1e-6)
        m = np.einsum('vb,bij->vij', w, M)
        q.p = (np.einsum('vij,vj->vi', m, q.p) + w @ T).astype(F)
        if q.n is not None:
            n = np.einsum('vij,vj->vi', m, q.n)
            q.n = (n / np.maximum(length(n)[:, None], 1e-9)).astype(F)
    i = rigging.ID['handL']
    P.fingers = {f: ((np.asarray(pts) @ M[i].T + T[i]).astype(F), r) for f, (pts, r) in P.fingers.items()}
    J.update(new)


def build(P, spec, only=None):
    A.DETAIL, A.CRUMBS = 0.225, True
    makers = {'mantle': mantle, 'hood': hood, 'mask': mask, 'hair': hair, 'halo': halo, 'sleeves': sleeves, 'arms': arms, 'robes': robes, 'ribbons': ribbons, 'belt': belt, 'staff': staff}
    parts = [q for k, f in makers.items() if not only or k in only for q in f(P)]
    for q in parts:
        q.mat, q.tag = 'armor', q.label or 'x'
        if q.label == 'cord' and q.kind == LINEN:
            q.orn = 1.0
        if q.label in ('silver', 'halo', 'sword') and q.mask is None:
            q.mask = lambda p: np.full(len(p), -0.0045, F)
        if q.w is None:
            q.w = rigging.body_weights(P, q.p)
    return parts
