"""The Ashen Cantor, modelled after its approved concept sheet (front, sides, back).

A chorister of the fallen sun who still sings: porcelain mask, broken silver halo, a two-tiered midnight mantle,
bell sleeves, embroidered stole, and a robe that tears into ribbons over empty air (the sheet's boots are left out,
because it floats). Every number was read off the sheet: sheet units x 0.952 are the anatomy's units.
"""
import numpy as np

import eclipse_armor as A
import outfit
import rigging
from eclipse_armor import CLOTH, CRIMSON, GLOW, HORN, LEATHER, LINEN, PORCELAIN, SKIN, STEEL, _mix, both, fewer, fold, plate, rod, tag
from meshkit import ellipse, spline
from sdf import F, box, capsule, chain, ellipsoid, length, project, smax, smin, smoothstep as ss, v, vnoise
from sera_dress import cone

SPEC = {
    'seed': 11, 'body': {'sex': 'male', 'height': 1.86, 'muscle': 0.15, 'age': 'adult'},
    'proportions': {'head': 0.92, 'arm_length': 1.02, 'arm_girth': 0.86, 'hands': 1.06, 'shoulders': 0.88, 'chest': 0.95, 'waist': 0.95, 'hips': 1.0, 'leg_length': 1.04},
    'face': {'eye_open': 1, 'eye_tilt': 0, 'mouth': 1, 'lips': 1, 'ears': 'human', 'skin': '8a8582', 'eyes': '222222'}, 'hair': {'style': 'none', 'color': '000000'},
    'outfit': {'kind': 'coat', 'armor': False, 'main': '2c3350', 'accent': '77757c', 'metal': '8a8a90', 'trim': '8a8a90', 'leather': '3a2e28', 'glow': '8fb4ff', 'cape': False}, 'weapon': {'kind': 'none'},
}
at = lambda z, zs, vs: np.interp(z, zs, vs).astype(F)
EYE = 1.6845                                                      # height of the eye line; the sheet's face is drawn 1.2 times smaller than this head
face = lambda *pts: tuple(((x + 0.007) * 1.2, EYE + (z - 1.743) * 1.2) for x, z in pts)
MOUTH = -0.081
INK = (0.022, 0.021, 0.026)
SILVER = np.array([0.40, 0.40, 0.45], F)


_reach = lambda p: np.sqrt(0.66 * p[:, 0] ** 2 + 0.42 * (p[:, 1] - 0.02) ** 2 + (p[:, 2] - 1.53) ** 2)


def _ragged(p, k):
    a = np.arctan2(p[:, 0], -(p[:, 1] - 0.02))
    c = np.stack([np.cos(a), np.sin(a), 0 * a], 1)
    return k * (0.0040 * vnoise(c * 34, 5) + 0.0030 * vnoise(c * 90, 6))


def hem_top(p):
    return _reach(p) - 0.283 - 0.030 * ss(0.0, 0.14, p[:, 1]) * ss(0.24, 0.04, np.abs(p[:, 0])) + _ragged(p, 1)


def hem_low(p):
    return _reach(p) - 0.390 - 0.070 * ss(-0.02, 0.10, p[:, 1]) * np.clip(1 - np.abs(p[:, 0]) / 0.27, 0, 1) + _ragged(p, 1.6)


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


def own(p, n, kind, edge, orn, ao, mid, big, fine, dirt, alb, ro, me, h, em):
    m = np.nonzero((kind == CLOTH) & (orn > 0.7))[0]                 # mantle: a pale fringe, and suns and scrolls in silver thread above it
    if len(m):
        q = p[m]
        e = -np.where(orn[m] > 0.97, hem_top(q), hem_low(q)).clip(-0.2, 0)
        hair = 0.6 + 0.4 * np.sin((np.abs(q[:, 0]) * 1.0 + q[:, 1]) * 1500 + 5 * mid[m])
        fr = np.maximum(ss(0.0135, 0.0110, e), 0.55 * ss(0.0060, 0.0045, edge[m]) * (q[:, 2] < 1.44))
        c = alb[m] * (1 - fr[:, None]) + np.array([0.170, 0.165, 0.178], F) * (hair * (1 + 0.5 * mid[m]) * fr)[:, None]
        s = np.arctan2(np.abs(q[:, 0]), -(q[:, 1] - 0.03)) * 0.27 + 0.02
        cell = 0.092
        i = np.floor(s / cell)
        x, y = (s / cell - i - 0.5) * cell, e - np.where(orn[m] > 0.97, 0.047, 0.036)
        k = _sun(x, y, 0.0045, 0.0250, 8, 0.0022)
        flip = np.where(i % 2 == 0, 1, -1)
        for sx in (-1, 1):
            k = np.maximum(k, _spiral((x - sx * 0.030) * sx, (y + 0.006) * flip, 0.0105, 1.6, 0.0017))
            k = np.maximum(k, _spiral((x - sx * 0.043) * -sx, (y - 0.004) * flip, 0.0070, 1.3, 0.0015))
        k = np.maximum(k, ss(0.0017, 0.0008, np.abs(y + 0.0205 + 0.0025 * np.sin(s * 2 * np.pi / cell * 2))) * 0.8)
        k = k * np.where(orn[m] > 0.97, 1.0, 0.75) * ss(0.55, -0.15, big[m] + 0.6 * mid[m])
        alb[m] = c * (1 - 0.92 * k[:, None]) + SILVER * (0.92 * k)[:, None]
        me[m], ro[m] = 0.55 * k, 0.93 - 0.42 * k
        h[m] += 0.0008 * k + 0.0008 * fr * hair
    m = np.nonzero((kind == CRIMSON) & (orn > 0.5))[0]               # stole: a sun between two scrolled panels
    if len(m):
        q, e = p[m], edge[m]
        x, z = np.abs(q[:, 0]) - 0.083, q[:, 2]
        k = _sun(x, z - 0.700, 0.0105, 0.0330, 16, 0.0024)
        for z0, s in ((0.768, 1), (0.632, -1)):
            for sx in (-1, 1):
                k = np.maximum(k, _spiral((x - sx * 0.0125) * sx, (z - z0) * s, 0.0110, 1.7, 0.0018))
                k = np.maximum(k, _spiral((x - sx * 0.0100) * -sx, (z - z0 - s * 0.0235) * s, 0.0080, 1.5, 0.0016))
            k = np.maximum(k, ss(0.0018, 0.0008, np.abs(x)) * (np.abs(z - z0 - s * 0.012) < 0.035))
        for z0 in (0.880, 0.985, 1.090, 1.195):
            k = np.maximum(k, 0.75 * _sun(x, z - z0, 0.0050, 0.0190, 8, 0.0021))
        k = np.maximum(k, ss(0.0052, 0.0060, e) * ss(0.0085, 0.0077, e))
        k = k * ss(0.60, -0.10, big[m] + 0.6 * mid[m])
        alb[m] = alb[m] * (0.82 - 0.05 * k)[:, None] * (1 - k[:, None]) + SILVER * k[:, None]
        me[m], ro[m] = 0.55 * k, 0.93 - 0.42 * k
        h[m] += 0.0008 * k
    m = kind == SKIN                                                 # dead grey hands, dark in the creases
    if m.any():
        q = p[m]
        cr = np.abs(vnoise(q * 170, 24)) + 0.6 * np.abs(vnoise(q * 420, 25))
        alb[m] = np.array([0.215, 0.195, 0.180], F) * (1 + 0.45 * mid[m] - 0.55 * ss(0.22, 0.0, cr))[:, None] * (1 - 0.5 * dirt[m])[:, None]
        ro[m], h[m] = 0.80, 0.0004 * cr


LOOK = {
    'porcelain': (0.46, 0.45, 0.435),
    'plate': (0.200, 0.200, 0.215), 'worn': (0.58, 0.58, 0.62), 'dirt': (0.030, 0.028, 0.030), 'rough': 0.40, 'grime': 0.9, 'scratch': 0.35, 'cloud': 0.7, 'rust': 0.0,
    'cloth': (0.0235, 0.0300, 0.0610), 'crimson': (0.110, 0.108, 0.123), 'horn': (0.150, 0.142, 0.182), 'horn_ring': 0.0, 'leather': (0.052, 0.040, 0.033), 'trim': None, 'hem': None,
    'thread': 0.45, 'grain': 0.65, 'form': 0.85, 'ink': 0.65, 'weave': 0.6, 'band': (0.0, 0.0105), 'cord': (0.0065, 0.0165), 'hemline': None, 'mud': (0.031, 0.031, 0.041), 'mudline': (0.36, -0.06), 'mudk': 0.70, 'wounds': (), 'cracked': (),
    'hot': (0.20, 0.38, 1.0), 'core': (0.55, 0.45, 0), 'own': own,
    'strokes': ((face((-0.025, 1.806), (-0.027, 1.784), (-0.020, 1.776)), 0.0013, INK, 0.0), (face((-0.027, 1.783), (-0.036, 1.770), (-0.056, 1.757)), 0.0010, INK, 0.0),
                (face((0.007, 1.806), (0.018, 1.786), (0.037, 1.765)), 0.0010, INK, 0.0), (face((0.018, 1.786), (0.026, 1.783)), 0.0007, INK, 0.0),
                (face((-0.034, 1.737), (-0.040, 1.721), (-0.044, 1.707), (-0.039, 1.692), (-0.039, 1.664)), 0.0014, INK, 0.0), (face((0.019, 1.737), (0.028, 1.722), (0.031, 1.708), (0.025, 1.692), (0.025, 1.664)), 0.0014, INK, 0.0)),
}
RES = {'mask': 2.6, 'hood': 0.9, 'mantle': 1.35, 'robe': 0.55, 'under': 0.42, 'stole': 1.6, 'sleeve': 0.55, 'ribbon': 0.42, 'halo': 1.2, 'hand': 1.0, 'wrap': 1.0, 'hair': 0.9, 'cord': 0.9, 'book': 1.3, 'silver': 1.3, 'sword': 0.8, 'inside': 0.4, 'glow': 0.4}

LOD = 7500                                                        # triangles of the mesh for a distance


# ------------------------------------------------------------------------------- head
def hood(P):
    L = lambda p: fold(P.head_local(p))
    wt = lambda p: _mix(p, 'head', 'chest', 0.90 * ss(-0.090, -0.165, P.head_local(p)[:, 2]))

    def f(p):
        q = L(p)
        x, y, z = q.T
        d = ellipsoid(q, (0, -0.022, 0.030), (0.106, 0.134, 0.134))
        d = smin(d, ellipsoid(q, (0, 0.010, 0.120), (0.052, 0.088, 0.050)), 0.055)                    # it comes to a soft point
        d = smin(d, ellipsoid(q, (0, -0.026, -0.098), (0.160, 0.128, 0.098)), 0.105)
        seam = 0.0025 * np.exp(-(x / 0.004) ** 2) * (y < 0.03)
        drape = 0.0045 * np.sin((z + 1.1 * np.abs(y + 0.04)) * 62 + 3.0 * vnoise(p * 9, 4)) * ss(0.04, -0.08, y) + 0.0055 * np.sin(np.arctan2(x, y) * 11 + z * 26) * ss(0.02, -0.12, z)
        d = d - seam - drape
        return np.where(p[:, 2] < 1.60, smin(d, mantle_field(p, 0.023, 0.4), 0.022), d)

    def m(p):
        x, y, z = L(p).T
        w = at(z, [-0.245, -0.195, -0.150, -0.105, -0.060, 0.010], [0.001, 0.052, 0.094, 0.099, 0.096, 0.083])       # drawn together under the brooch
        arch = (1 - np.hypot(x / w, np.maximum(z - 0.010, 0) / 0.118)) * 0.08
        lip = y - at(z, [-0.114, -0.004, 0.100, 0.14], [0.030, 0.066, 0.112, 0.20])
        low = at(x, [0, 0.03, 0.135, 0.20], [-0.268, -0.250, -0.166, -0.140]) * ss(-0.05, 0.02, y) + -0.150 * ss(0.02, -0.05, y)
        return np.maximum(np.maximum(np.where(y > -0.03, arch, -1), np.where(z > -0.10, lip, -1)), low - z)
    return plate(P, f, m, (-0.23, -0.22, 1.39), (0.23, 0.26, 1.90), 6400, 0.0062, kind=CRIMSON, w=wt, thick=0.011, hem=0.030, name='hood')


def mask(P):
    bone = lambda p: rigging.rigid(len(p), 'head')
    L = lambda p: fold(P.head_local(p))

    def shell(p):                                                                                     # long and hollow-cheeked, the brows drawn up in the middle
        q = L(p)
        x, y, z = q.T
        d = ellipsoid(q, (0, -0.002, 0.004), (0.0790, 0.0930, 0.1220))
        d = smin(d, ellipsoid(q, (0, 0.036, -0.092), (0.040, 0.044, 0.046)), 0.042)                    # jaw
        d = smin(d, ellipsoid(q, (0, 0.066, -0.122), (0.017, 0.017, 0.016)), 0.018)                    # chin
        d = smin(d, ellipsoid(q, (0.047, 0.055, -0.030), (0.024, 0.021, 0.022)), 0.022)                # cheekbones
        d = smax(d, -ellipsoid(q, (0.0560, 0.076, -0.072), (0.016, 0.020, 0.032)), 0.026)              # the hollow under them
        k = smax(d, -ellipsoid(q, (0.0370, 0.103, 0.002), (0.0260, 0.0200, 0.0170)), 0.012)
        k = smin(k, chain(q, [(0.0110, 0.0880, 0.0330), (0.0320, 0.0830, 0.0270), (0.0580, 0.0660, 0.0090)], [0.0042, 0.0042, 0.0028], 0.004), 0.013)  # brows
        n = capsule(q, (0, 0.0880, 0.022), (0, 0.1055, -0.040), 0.0042, 0.0050)
        n = smin(n, ellipsoid(q, (0, 0.1050, -0.0465), (0.0066, 0.0074, 0.0060)), 0.005)
        n = smin(n, ellipsoid(q, (0.0085, 0.0955, -0.0485), (0.0046, 0.0080, 0.0046)), 0.005)
        k = smin(k, n, 0.009)
        t = np.clip(x / 0.0250, 0, 1.2)
        sag = 0.0105 * t ** 2                                                                         # corners of the mouth fall
        bow = np.stack([x, y + 0.012 * t ** 2, z + sag], 1)
        up = ellipsoid(bow, (0, 0.0850, MOUTH + 0.0105), (0.0250, 0.0068, 0.0042))
        lo = ellipsoid(bow, (0, 0.0835, MOUTH - 0.0125), (0.0205, 0.0074, 0.0052))
        return smin(smin(k, up, 0.0035), lo, 0.0040)

    def eye(p):
        x, y, z = L(p).T
        t = np.clip((x - 0.0365) / 0.0220, -1.3, 1.3)
        c = 0.0010 - 0.13 * (x - 0.0365)
        return np.minimum(c + 0.0092 * (1 - np.abs(t + 0.15) ** 2.4) - z, z - c + 0.0082 * (1 - np.abs(t - 0.05) ** 2.2))

    def mouth(p):
        x, y, z = L(p).T
        t = np.clip(x / 0.0225, 0, 1.4)
        c = MOUTH - 0.0095 * t ** 2
        return np.where(y > 0.03, np.minimum(c + 0.0062 * (1 - t ** 2.2) - z, z - c + 0.0076 * (1 - t ** 2)), -1)

    def m(p):
        x, y, z = L(p).T
        rim = (np.hypot(x / np.where(z > -0.02, 0.078, at(z, [-0.14, -0.10, -0.02], [0.045, 0.062, 0.078])), z / np.where(z > 0, 0.120, 0.150)) - 1) * 0.07
        return np.maximum(np.maximum(np.maximum(rim, 0.016 - y), eye(p)), mouth(p))
    out = plate(P, shell, m, (-0.12, -0.15, 1.51), (0.12, 0.02, 1.83), 10500, 0.0023, kind=PORCELAIN, w=bone, thick=0.004, hem=0.005, name='mask')
    egg = lambda p: ellipsoid(L(p), (0, -0.012, -0.022), (0.066, 0.080, 0.112))
    out += plate(P, egg, lambda p: np.maximum(0.018 - L(p)[:, 1], np.abs(L(p)[:, 2] + 0.038) - 0.068), (-0.10, -0.13, 1.54), (0.10, 0.0, 1.76), 620, 0.0060, kind=PORCELAIN, w=bone, orn=1.0, name='inside')
    return out


def hair(P):
    out, rng = [], np.random.default_rng(3)
    w = lambda p: _mix(p, 'head', 'chest', 0.9 * ss(1.60, 1.50, p[:, 2]))
    for s in (1, -1):
        for i in range(7):
            k = i / 6
            a, b = 0.063 + 0.026 * k, rng.uniform(-0.006, 0.006)
            wave = 0.006 * np.sin(np.arange(5) * 1.9 + i * 1.3 + s)
            path = spline(np.array([(s * (a - 0.004), -0.048 + 0.030 * k, 1.715), (s * (a + 0.006 + wave[1]), -0.066 + 0.030 * k, 1.645), (s * (a + 0.010 + wave[2]), -0.080 + 0.024 * k, 1.580),
                                    (s * (a - 0.006 + wave[3]), -0.098 + 0.016 * k + b, 1.522), (s * (a * 0.62 + b), -0.116 + 0.010 * k, 1.478 + 0.020 * rng.random())], F), 12)
            t = np.interp(np.linspace(0, 1, 12), [0, 0.15, 0.6, 0.85, 1], [0.6, 1, 0.95, 0.55, 0.05])
            r = rng.uniform(0.0085, 0.0125)
            out += rod(path, ellipse(r, r * 0.62, 6), (0, -1, 0.2), t[:, None], HORN, w, 'hair')
    return out


def halo(P):
    """A sun of tarnished silver behind the head. The left side was struck off; the pieces still hang where they belong."""
    c, r, out = v(0, 0.128, EYE + 0.032), 0.212, []
    lean = lambda q: q - v(0, 0.24, 0) * (q[..., 2:] - c[2])
    pt = lambda a, k: lean(c + v(np.sin(a), 0, np.cos(a)) * k)
    bone = lambda p: rigging.rigid(len(p), 'head')
    for a0, a1, n in ((-124, 57, 34), (99, 123, 7)):
        a = np.radians(np.linspace(a0, a1, n))
        k = 1 + 0.05 * np.sin(np.arange(n) * 2.3)
        k[[0, -1]] = 0.80
        out += rod(np.array([pt(x, r) for x in a]), ellipse(0.0150, 0.0048, 8, 0.45), (0, 1, 0), k[:, None], STEEL, bone, 'halo')
        inner = np.array([pt(x, r - 0.0135) - v(0, 0.002, 0) for x in a])
        out += rod(inner, ellipse(0.0024, 0.0066, 5), (0, 1, 0), np.ones((n, 1)), STEEL, bone, 'halo')
    for deg, l, w in ((0, 0.096, 0.0105), (-22, 0.052, 0.0080), (22, 0.052, 0.0080), (-45, 0.070, 0.0092), (45, 0.070, 0.0092), (-67, 0.046, 0.0078), (-90, 0.094, 0.0105), (-106, 0.044, 0.0078), (-121, 0.068, 0.0088), (105, 0.044, 0.0078), (120, 0.066, 0.0088)):
        a, t = np.radians(deg), np.linspace(0, 1, 5)
        path = np.array([pt(a, r + 0.008 + l * x) for x in t])
        s = np.interp(t, [0, 0.12, 0.6, 1], [0.9, 1.0, 0.42, 0.03])
        out += rod(path, ellipse(w, 0.0050, 4), (0, 1, 0), s[:, None], STEEL, bone, 'halo')
    for deg, k, l in ((72, r + 0.018, 0.034), (86, r + 0.034, 0.044), (81, r - 0.006, 0.020)):              # splinters
        a = np.radians(deg)
        q, d = pt(a, k), v(np.sin(a + 0.5), 0.1, np.cos(a + 0.5))
        out += rod(np.array([q - d * l * 0.4, q, q + d * l * 0.6]), ellipse(0.0085, 0.0042, 4), (0, 1, 0), np.array([[0.15], [1.0], [0.04]]), STEEL, bone, 'halo')
    return out


# ------------------------------------------------------------------------------- mantle, sleeves, arms
CAPE = ([1.05, 1.22, 1.314, 1.352, 1.428, 1.476, 1.53], [0.322, 0.311, 0.288, 0.268, 0.218, 0.176, 0.105], [0.176, 0.170, 0.160, 0.152, 0.136, 0.118, 0.088], [0.030, 0.026, 0.022, 0.020, 0.018, 0.018, 0.018])


def mantle(P):
    def surf(p, lift, seed):
        a = np.arctan2(p[:, 0], -(p[:, 1] - 0.02))
        g = ss(1.47, 1.22, p[:, 2])
        d = smin(cone(p, *CAPE), P.arm(p) - 0.024, 0.060)
        d = smin(d, P.torso(p) - 0.022, 0.02)
        return d - lift - g * (0.0120 * np.sin(a * 9 + seed + 0.9 * np.sin(p[:, 2] * 9 + seed)) + 0.0040 * np.sin(a * 23 + 1.3 * seed))
    global mantle_field
    mantle_field = surf

    def w(p, most=0.62):
        r, u = rigging.rigid(len(p), 'chest'), most * ss(0.11, 0.32, np.abs(p[:, 0]))
        r[:, rigging.ID['chest']] = 1 - u
        for n, s in (('L', 1), ('R', -1)):
            r[:, rigging.ID['upper' + n]] = u * (p[:, 0] * s > 0)
        return r
    top = lambda p: surf(p, 0.016, 0.4)

    def m_top(p):
        x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
        front = np.where(y < 0.02, 0.006 + 0.13 * np.maximum(1.425 - z, 0) - x, -1)
        return np.maximum(np.maximum(hem_top(p), front), z - 1.530)
    low = lambda p: surf(p, 0.0, 2.1)

    def m_low(p):
        x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
        front = np.where(y < 0.02, 0.100 - x, -1)
        return np.maximum(np.maximum(hem_low(p), front), z - 1.425)
    out = plate(P, top, m_top, (-0.46, -0.26, 1.16), (0.46, 0.34, 1.56), 8600, 0.0066, kind=CLOTH, w=w, thick=0.008, orn=1.0, hem=0.020, name='mantle')
    out += plate(P, low, m_low, (-0.50, -0.26, 1.02), (0.50, 0.34, 1.45), 6400, 0.0072, kind=CLOTH, w=lambda p: w(p, 0.70), thick=0.006, orn=0.9, hem=0.016, name='mantle')

    # the brooch that closes hood and mantle
    chest = lambda p: rigging.rigid(len(p), 'chest')
    c = project(top, np.array([(0, -0.13, 1.418)], F), 14, 1.0, 0.03)[0] * v(0, 1, 1) - v(0, 0.012, 0)
    z = np.linspace(0.008, -0.016, 7)
    out += rod(np.stack([0 * z, c[1] + z, 0 * z + c[2]], 1), ellipse(0.0270, 0.0270, 16), (0, 0, 1), np.array([[1.0], [1.03], [1.0], [0.88], [0.84], [0.60], [0.05]]), STEEL, chest, 'silver')
    for i in range(10):
        a = i * np.pi / 5
        k = v(np.cos(a), 0, np.sin(a))
        out += rod([c + k * 0.0235, c + k * 0.030 - v(0, 0.004, 0), c + k * 0.0365], ellipse(0.0068, 0.0040, 5), (0, -1, 0), np.array([[1.0], [0.9], [0.2]]), STEEL, chest, 'silver')
    # the light that sings, on two fine chains
    o = v(0, c[1] - 0.004, 1.212)
    for s in (1, -1):
        out += rod(spline(np.array([c + v(s * 0.012, 0, -0.018), v(s * 0.024, c[1] - 0.004, 1.30), o + v(s * 0.019, 0, 0.022)], F), 10), ellipse(0.0021, 0.0021, 4), (0, 1, 0), 1 + 0.35 * (np.arange(10) % 2)[:, None], STEEL, chest, 'silver')
    t = np.linspace(-1, 1, 9)
    out += rod(o + t[:, None] * v(0, 0, 0.0270), ellipse(0.0245, 0.0245, 12), (0, 1, 0), np.sqrt(np.maximum(1 - t ** 2, 0.002))[:, None], GLOW, chest, 'glow')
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
        rag = 0.014 * np.abs(vnoise(p * 34, 3)) + 0.007 * vnoise(p * 80, 4)
        return np.maximum(0.075 - u, u - 0.415 - 0.40 * np.maximum(a, 0) + rag)

    def w(p):
        u, a = np.clip((p - S) @ d, 0.02, 0.47), (p - S) @ H
        r = rigging.body_weights(P, (S + u[:, None] * d).astype(F))
        k = ss(0.030, 0.150, a) * ss(0.12, 0.28, u)                                                   # the hanging part has a bone of its own, which the game turns towards the ground
        r *= (1 - k)[:, None]
        r[:, rigging.ID['cape1']] += k
        return r
    c = S + d * 0.32 + H * 0.10
    out = both(plate(P, f, m, c - 0.36, c + 0.36, 6400, 0.0080, kind=CRIMSON, w=w, thick=0.0025, hem=0.014, name='sleeve'))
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

    def robe(p):
        a, z = th(p), p[:, 2]
        g = ss(1.04, 0.60, z)
        return cone(p, *ROBE) - g * (0.0125 * np.sin(a * 7 + 1.5 * np.sin(a * 2 + 0.6) + 0.8 * np.sin(z * 4 + a)) + 0.0042 * np.sin(a * 16 + 2.2 * np.sin(a * 3 + 1.0) + 3 * z)) - 0.0028 * np.sin(a * 34) * ss(0.90, 1.03, z)

    def rm(p):
        x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
        front = np.where(y < 0.02, at(z, [0.10, 0.55, 1.10], [0.074, 0.070, 0.064]) - x, -1)
        return np.maximum(np.maximum(z - 1.175, front), torn(th(p), z, 10, (-0.07, 0.09), (0.12, 0.30), 5, 0.062) + 0.004 * vnoise(p * 40, 7))
    out = plate(P, robe, rm, *lim, 9800, 0.0082, kind=CRIMSON, w=wf, thick=0.0022, hem=0.012, name='robe')

    def under(p):
        a, z = th(p), p[:, 2]
        return cone(p, *UNDER) - ss(1.0, 0.7, z) * (0.0080 * np.sin(a * 17 + 1.1 * np.sin(a * 4)) + 0.0035 * np.sin(a * 9 + 5 * z))
    um = lambda p: np.maximum(p[:, 2] - 1.10, torn(th(p), p[:, 2], 10, (0.06, 0.18), (0.20, 0.33), 9, 0.042) + 0.004 * vnoise(p * 40, 8))
    out += plate(P, under, um, *lim, 5200, 0.0085, kind=CLOTH, w=wf, thick=0.0022, hem=0.010, name='under')
    void = ([0.16, 0.40, 0.70], [0.015, 0.085, 0.125], [0.012, 0.070, 0.100], [0.050, 0.025, 0.012])
    out += plate(P, lambda p: cone(p, *void), lambda p: np.maximum(p[:, 2] - 0.70, 0.19 - p[:, 2]), *lim, 500, 0.0120, kind=PORCELAIN, w=wf, orn=1.0, name='inside')

    def body(p):
        return smin(P.torso(p) - 0.013, P.arm(p) - 0.014, 0.035) - 1.2 * outfit.cloth_folds(P, p)
    bm = lambda p: np.maximum(np.maximum(((fold(p) - P.S) @ P.arm_dir) - 0.13, p[:, 2] - 1.500), np.where(np.abs(p[:, 0]) < 0.22, 1.040 - p[:, 2], -1))
    out += plate(P, body, bm, (-0.36, -0.19, 1.00), (0.36, 0.19, 1.53), 3600, 0.0080, kind=CLOTH, thick=0.005, name='under')
    neck = lambda p: capsule(p, (0, 0.006, 1.46), (0, 0.000, 1.60), 0.066, 0.058) - 0.0030 * np.sin(p[:, 2] * 210 + 6 * p[:, 0])
    out += plate(P, neck, lambda p: np.maximum(p[:, 2] - 1.585 - 0.10 * p[:, 1], 1.455 - p[:, 2]), (-0.10, -0.10, 1.44), (0.10, 0.11, 1.61), 900, 0.0058, kind=CLOTH, w=lambda p: _mix(p, 'chest', 'neck', 0.7 * ss(1.47, 1.56, p[:, 2])), thick=0.006, name='under')

    # the stole, lying on robe and chest
    lie = lambda p: smin(np.where(p[:, 2] < 1.19, cone(p, *ROBE), 0.05) - 0.021, P.torso(p) - 0.034, 0.05)
    sm = lambda p: np.maximum(np.maximum(np.abs(np.abs(p[:, 0]) - at(p[:, 2], [0.53, 0.80, 1.30], [0.089, 0.083, 0.080])) - at(p[:, 2], [0.53, 1.30], [0.0430, 0.0380]), 0.522 + 0.42 * np.abs(np.abs(p[:, 0]) - 0.060) - p[:, 2]), np.maximum(p[:, 2] - 1.315, p[:, 1] + 0.02))
    out += plate(P, lie, sm, (-0.16, -0.24, 0.50), (0.16, 0.0, 1.33), 4200, 0.0062, kind=CRIMSON, w=wf, thick=0.0030, orn=1.0, hem=0.008, name='stole')
    for s in (1, -1):
        for x, z in ((0.056, 0.520), (0.122, 0.546)):                                                  # a little bell at each corner
            q = project(lie, np.array([(s * x, -0.16, z)], F), 12, 1.0, 0.03)[0]
            q = v(s * x, q[1], z)
            t = np.array([0.008, 0.000, -0.010, -0.016, -0.026, -0.034, -0.036])
            out += rod(q + t[:, None] * v(0, 0, 1), ellipse(0.0125, 0.0125, 8), (0, 1, 0), np.array([[0.12], [0.25], [0.40], [0.72], [0.86], [1.0], [0.5]]), STEEL, wf, 'silver')
    return out


def ribbons(P):
    wf = lambda p: cloth_w(P, p)
    out = []
    lanes = [((0.040, 0.150, 1.150), (0.058, 0.168, 0.86), (0.100, 0.205, 0.52), (0.150, 0.262, 0.24), (0.142, 0.318, 0.02)), ((0.088, 0.142, 1.165), (0.145, 0.166, 0.82), (0.232, 0.200, 0.50), (0.282, 0.248, 0.32), (0.272, 0.305, 0.13)),
             ((0.126, 0.110, 1.180), (0.205, 0.130, 0.80), (0.305, 0.150, 0.52), (0.340, 0.188, 0.38), (0.322, 0.235, 0.24)), ((0.170, 0.060, 0.60), (0.222, 0.092, 0.34), (0.262, 0.150, 0.12), (0.330, 0.250, 0.00), (0.420, 0.350, -0.02))]
    rng = np.random.default_rng(12)
    for s in (1, -1):
        for i, lane in enumerate(lanes):
            j = rng.uniform(-0.022, 0.022, (5, 3)) * np.array([0, 0.3, 0.7, 1, 1.4])[:, None]
            path = spline(((np.array(lane) + j) * v(s, 1, 1)).astype(F), 20)
            t = np.linspace(0, 1, 20)
            k = np.interp(t, [0, 0.15, 0.6, 0.85, 1], [0.70, 1.0, 0.95, 0.55, 0.03]) * (1 + 0.10 * np.sin(t * 17 + i * 2 + s))
            b = (0.028, 0.026, 0.022, 0.030)[i]
            out += rod(path, np.array([(0.0007, b), (0.0016, 0), (0.0007, -b), (-0.0007, -b), (-0.0016, 0), (-0.0007, b)], F), (1, 0.35 * s, 0), np.stack([np.ones(20), k], 1), CRIMSON, wf, 'ribbon')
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
    g, c = 0.52, v(0.172, -0.128, 0.945)
    n, s = v(np.sin(g), -np.cos(g), 0), v(np.cos(g), np.sin(g), 0)
    u = v(0, 0, 1) + s * 0.10
    u = u / np.linalg.norm(u)
    s = np.cross(u, n) * np.sign(np.cross(u, n) @ s)
    R = np.stack([s, n, u], 1)
    loc = lambda p: (p - c) @ R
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
        out += rod(spline(np.array([W(x, 0.0, 0.070), W(x * 0.9, -0.004, 0.090), W(x * 0.8, -0.010, 0.112)], F), 6), ellipse(0.0030, 0.0055, 5), s, np.ones((6, 1)), LEATHER, hold, 'cord')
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
        l = q.p.copy()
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
    A.DETAIL = 0.225
    makers = {'mantle': mantle, 'hood': hood, 'mask': mask, 'hair': hair, 'halo': halo, 'sleeves': sleeves, 'arms': arms, 'robes': robes, 'ribbons': ribbons, 'belt': belt, 'staff': staff}
    parts = [q for k, f in makers.items() if not only or k in only for q in f(P)]
    for q in parts:
        q.mat, q.tag = 'armor', q.label or 'x'
        if q.label in ('silver', 'halo', 'sword') and q.mask is None:
            q.mask = lambda p: np.full(len(p), -0.0045, F)
        if q.w is None:
            q.w = rigging.body_weights(P, q.p)
    return parts
