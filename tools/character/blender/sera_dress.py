"""Sera, keeper of the last lantern, modelled after her concept sheet (front, left side, back).

Midnight-blue wool over a scorched ball gown, a hood, a short capelet and the porcelain mask she wore
to the last waltz. Built with the plate and cloth helpers of eclipse_armor.py. Units are the anatomy's.
"""
import numpy as np

import outfit
import rigging
from eclipse_armor import CLOTH, CRIMSON, HORN, LEATHER, PORCELAIN, STEEL, _mix, both, fewer, fold, plate, rod, tag
from meshkit import ellipse, spline, tube
from sdf import F, box, capsule, chain, ellipsoid, gradient, length, project, smax, smin, smoothstep as ss, v, vnoise

SPEC = {
    'seed': 5, 'body': {'sex': 'female', 'height': 1.68, 'muscle': 0.35, 'age': 'adult'},
    'proportions': {'hands': 1.24, 'feet': 1.12},
    'face': {'eye_open': 1.0, 'eye_tilt': 0.10, 'mouth': 1, 'lips': 1.0, 'ears': 'human', 'skin': 'cf9a7e', 'eyes': '222222'}, 'hair': {'style': 'none', 'color': '000000'},
    'outfit': {'kind': 'coat', 'armor': False, 'main': '1c2538', 'accent': '8a5f60', 'metal': '8a6a30', 'trim': '8a6a30', 'leather': '4a3020', 'glow': 'ffa548', 'cape': False}, 'weapon': {'kind': 'none'},
}


def curl(x, z, r, turns, a0, s=1):
    """A little scroll for the gilding, as (x, z) points."""
    t = np.linspace(0, 1, 30)
    a = a0 + s * t * turns * 2 * np.pi
    return tuple((float(x + r * (1 - 0.8 * k) * np.cos(q)), float(z + r * (1 - 0.8 * k) * np.sin(q))) for k, q in zip(t, a))


INK, GILT = (0.030, 0.026, 0.024), (0.62, 0.40, 0.13)
LOOK = {
    'plate': (0.27, 0.180, 0.085), 'worn': (0.56, 0.42, 0.23), 'dirt': (0.050, 0.030, 0.014), 'rough': 0.42, 'grime': 0.8, 'scratch': 0.1, 'cloud': 0.5, 'rust': 0.0,
    'cloth': (0.0250, 0.0330, 0.0530), 'crimson': (0.250, 0.128, 0.120), 'horn': (0.032, 0.0125, 0.0070), 'horn_ring': 0.0, 'leather': (0.080, 0.040, 0.025), 'trim': None, 'hem': (0.46, 0.31, 0.12),
    'thread': 0.45, 'grain': 0.65, 'form': 0.90, 'ink': 0.70, 'weave': 0.6, 'band': (0.0070, 0.0270), 'cord': (0.0065, 0.0165), 'hemline': (0.355, 0.255), 'mud': (0.020, 0.012, 0.007), 'mudline': (0.68, 0.33), 'mudk': 0.85, 'wounds': (),
    # on the mask, seen from the front: (points, half width, colour, metalness)
    'strokes': ((((0.028, 1.762), (0.022, 1.744), (0.016, 1.727), (-0.004, 1.714), (-0.020, 1.698)), 0.0009, INK, 0.0), (((-0.018, 1.666), (-0.024, 1.654), (-0.044, 1.647), (-0.048, 1.627), (-0.054, 1.612), (-0.057, 1.590)), 0.0009, INK, 0.0),
                (((-0.044, 1.647), (-0.058, 1.643)), 0.0006, INK, 0.0), (((0.016, 1.727), (0.007, 1.733)), 0.0006, INK, 0.0),
                (curl(0.0465, 1.723, 0.0115, 2.1, 0.2), 0.0013, GILT, 1.0), (((0.056, 1.717), (0.066, 1.700), (0.0705, 1.680), (0.069, 1.667)), 0.0012, GILT, 1.0),
                (curl(0.0610, 1.656, 0.0125, 2.1, 0.8, -1), 0.0013, GILT, 1.0), (((0.066, 1.645), (0.066, 1.628), (0.060, 1.612), (0.059, 1.598)), 0.0011, GILT, 1.0), (((0.036, 1.728), (0.026, 1.724), (0.020, 1.715)), 0.0009, GILT, 1.0)),
}
RES = {'mask': 3.0, 'hood': 1.1, 'capelet': 1.0, 'coat': 0.9, 'skirt': 0.75, 'gown': 0.7, 'boot': 0.8, 'hand': 0.9, 'hair': 1.0, 'brass': 1.5, 'inside': 0.3}
at = lambda z, zs, vs: np.interp(z, zs, vs).astype(F)


# ------------------------------------------------------------------------------- head
def hood(P):
    L = lambda p: fold(P.head_local(p))
    wt = lambda p: _mix(p, 'head', 'chest', 0.85 * ss(-0.100, -0.175, P.head_local(p)[:, 2]))

    def f(p):
        q = L(p)
        x, y, z = q.T
        d = ellipsoid(q, (0, -0.020, 0.030), (0.118, 0.138, 0.131))
        d = smin(d, ellipsoid(q, (0, -0.030, -0.085), (0.158, 0.132, 0.105)), 0.110)
        d = smin(d, ellipsoid(q, (0, -0.120, 0.030), (0.080, 0.078, 0.100)), 0.050)                  # the point of the hood sags behind
        d = smin(d, capsule(q, (0, -0.030, -0.13), (0, -0.030, -0.19), 0.105, 0.100), 0.03)
        seam = 0.0025 * np.exp(-(x / 0.004) ** 2) * (y < 0.05)
        sag = 0.0030 * np.sin((z + 0.9 * np.abs(y + 0.08)) * 70 + 3.0 * vnoise(p * 9, 4)) * ss(0.02, -0.08, y) + 0.0045 * np.sin(np.arctan2(x, y) * 13 + z * 22) * ss(0.02, -0.10, z)
        return d - seam - sag

    def m(p):
        x, y, z = L(p).T
        arch = (1 - np.hypot(x / np.where(z > -0.02, 0.092, at(z, [-0.20, -0.114, -0.02], [0.066, 0.096, 0.092])), np.maximum(z + 0.02, 0) / 0.108)) * 0.09
        lip = y - at(z, [-0.19, -0.114, -0.004, 0.090, 0.13], [-0.030, 0.006, 0.062, 0.104, 0.20])       # seen from the side the opening leans back to the jaw
        return np.maximum(np.maximum(np.where(y > -0.03, arch, -1), lip), -0.186 - z)
    out = plate(P, f, m, (-0.20, -0.16, 1.49), (0.20, 0.26, 1.88), 4200, 0.0062, kind=CLOTH, w=wt, thick=0.010, orn=0.18, hem=0.030, name='hood')
    # what the hood hides: her hair, and darkness behind the mask
    out += plate(P, lambda p: P.hair_hull(p) - 0.004, lambda p: np.maximum(-0.13 - L(p)[:, 2], L(p)[:, 1] - 0.020), (-0.13, -0.12, 1.53), (0.13, 0.15, 1.84), 900, 0.0075, kind=HORN, w=lambda p: rigging.rigid(len(p), 'head'), name='hair')
    return out


def mask(P):
    bone = lambda p: rigging.rigid(len(p), 'head')
    L = lambda p: fold(P.head_local(p))

    def shell(p):                                                                                     # a face as a potter would model it: an egg, a fine nose, a closed mouth
        q = L(p)
        x, y, z = q.T
        d = ellipsoid(q, (0, 0.000, -0.012), (0.0870, 0.0930, 0.1270))
        d = smin(d, ellipsoid(q, (0, 0.066, -0.112), (0.020, 0.018, 0.018)), 0.020)                    # chin
        d = smin(d, ellipsoid(q, (0.044, 0.058, -0.044), (0.030, 0.022, 0.034)), 0.030)                # cheekbones
        k = smax(d, 0.019 - ellipsoid(q, (0.0410, 0.102, 0.003), (0.0290, 0.0200, 0.0170)) - 0.019, 0.012)
        k = smin(k, chain(q, [(0.0140, 0.0860, 0.0225), (0.0340, 0.0800, 0.0300), (0.0560, 0.0660, 0.0235)], [0.0040, 0.0042, 0.0030], 0.004), 0.014)  # brows
        n = capsule(q, (0, 0.0870, 0.014), (0, 0.1045, -0.044), 0.0040, 0.0050)
        n = smin(n, ellipsoid(q, (0, 0.1040, -0.0500), (0.0070, 0.0075, 0.0062)), 0.006)
        n = smin(n, ellipsoid(q, (0.0088, 0.0945, -0.0520), (0.0048, 0.0085, 0.0048)), 0.006)
        k = smin(k, n, 0.010)
        t = np.clip(x / 0.0225, 0, 1.2)
        bow = 0.0016 * np.exp(-((x - 0.008) / 0.006) ** 2) - 0.0014 * np.exp(-(x / 0.004) ** 2)
        up = ellipsoid(np.stack([x, y + 0.012 * t ** 2, z - bow], 1), (0, 0.0862, -0.0835), (0.0225, 0.0070, 0.0040))
        lo = ellipsoid(np.stack([x, y + 0.012 * t ** 2, z], 1), (0, 0.0860, -0.0925), (0.0185, 0.0074, 0.0052))
        return smin(smin(k, up, 0.0035), lo, 0.0035)

    def eye(p):
        x, y, z = L(p).T
        t = np.clip((x - 0.0410) / 0.0240, -1.3, 1.3)
        c = 0.0010 + 0.02 * (x - 0.0410)
        return np.minimum(c + 0.0108 * (1 - np.abs(t + 0.10) ** 2.2) - z, z - c + 0.0088 * (1 - np.abs(t - 0.10) ** 2.2))

    def m(p):
        x, y, z = L(p).T
        rim = (np.hypot(x / 0.0860, (z + 0.012) / np.where(z > -0.012, 0.114, 0.132)) - 1) * 0.08
        return np.maximum(np.maximum(rim, 0.012 - y), eye(p))
    out = plate(P, shell, m, (-0.12, -0.14, 1.52), (0.12, 0.02, 1.83), 8000, 0.0024, kind=PORCELAIN, w=bone, thick=0.004, hem=0.005, name='mask')
    dark = lambda p: P.head(p, ears=False) + 0.006
    out += plate(P, dark, lambda p: np.maximum(np.abs(L(p)[:, 2]) - 0.026, 0.02 - L(p)[:, 1]), (-0.10, -0.13, 1.64), (0.10, -0.01, 1.73), 260, 0.0060, kind=PORCELAIN, w=bone, orn=1.0, name='inside')
    return out


def hair(P):
    out = []
    w = lambda p: _mix(p, 'head', 'chest', ss(1.56, 1.42, p[:, 2]))
    for s in (1, -1):
        for i, (dx, dy, dz, r) in enumerate(((0, 0, 0, 0.0180), (0.017, 0.006, 0.050, 0.0150), (-0.016, 0.004, 0.030, 0.0155), (0.007, -0.007, 0.020, 0.0135), (-0.008, -0.006, 0.065, 0.0140), (0.024, 0.010, 0.085, 0.0110), (0.012, -0.012, 0.075, 0.0100), (-0.020, -0.004, 0.090, 0.0095), (0.030, 0.002, 0.045, 0.0095))):
            wave = lambda t: 0.0125 * np.sin(t * 9 + i * 2.1)
            path = spline(np.array([(s * (0.082 + dx * 0.2), -0.010, 1.655), (s * (0.088 + dx * 0.6), -0.046 + dy, 1.580), (s * (0.090 + dx + wave(0.3)), -0.100 + dy, 1.480), (s * (0.104 + dx * 1.1 + wave(0.55)), -0.142 + dy, 1.405), (s * (0.101 + dx * 1.2 + wave(0.8)), -0.163 + dy, 1.340 + dz * 0.5), (s * (0.112 + dx * 0.8 + wave(1.0)), -0.168 + dy, 1.285 + dz)], F), 22)
            k = np.interp(np.linspace(0, 1, 22), [0, 0.2, 0.6, 0.85, 1], [0.7, 1, 0.95, 0.5, 0.03])
            out += rod(path, ellipse(r * 0.80, r * 0.62, 7), (0, -1, 0.2), k[:, None], HORN, w, 'hair')
    return out


# ------------------------------------------------------------------------------- wool
def torso(P):
    def f(p):
        return smin(P.torso(p) - 0.013 - 0.020 * np.exp(-((p[:, 2] - 1.10) / 0.09) ** 2), P.arm(p) - 0.0215 - 0.004 * ss(0.30, 0.42, (fold(p) - P.S) @ P.arm_dir), 0.035) - 1.5 * outfit.cloth_folds(P, p)

    def m(p):
        q = fold(p)
        u = (q - P.S) @ P.arm_dir
        return np.maximum(np.maximum(u - 0.455, p[:, 2] - 1.500), np.where(q[:, 0] < 0.22, 1.040 - p[:, 2], -1))
    out = plate(P, f, m, (-0.56, -0.19, 0.99), (0.56, 0.19, 1.53), 6400, 0.0072, kind=CLOTH, thick=0.005, name='coat')
    collar = lambda p: capsule(p, (0, 0.006, 1.46), (0, 0.000, 1.60), 0.066, 0.060) - 0.004 * ss(1.54, 1.60, p[:, 2])
    out += plate(P, collar, lambda p: np.maximum(np.maximum(p[:, 2] - 1.565 - 0.10 * p[:, 1], 1.455 - p[:, 2]), 0.004 + 0.30 * np.maximum(p[:, 2] - 1.50, 0) - np.abs(p[:, 0]) - 9 * (p[:, 1] > 0)), (-0.10, -0.10, 1.44), (0.10, 0.11, 1.60), 900, 0.0052, kind=CLOTH,
                 w=lambda p: _mix(p, 'chest', 'neck', 0.6 * ss(1.48, 1.56, p[:, 2])), thick=0.006, orn=0.5, name='coat')
    d, o, S = P.arm_dir, P.hand_out, P.S                                                                # turned-back cuffs, notched behind

    def cuff(p):
        q = p - S
        r = q - (q @ d)[:, None] * d
        a = np.arctan2(r @ o, r @ P.hand_fwd)
        return smax(P.arm(p) - 0.030, length(r) - 0.072, -0.02 * 0 + 0.012) - 0.0025 * np.sin(a * 5 + 1)
    um = lambda p: (p - S) @ d
    c = S + d * 0.468
    fit = lambda p: length((p - S) - um(p)[:, None] * d) - at(um(p), [0.40, 0.45, 0.53], [0.070, 0.067, 0.062]) - 0.0020 * np.sin(np.arctan2((p - S) @ o, (p - S) @ P.hand_fwd) * 5 + 1)
    out += both(plate(P, fit, lambda p: np.maximum(0.418 + 0.045 * np.maximum(1 - np.abs(np.arctan2((p - S) @ o, -((p - S) @ P.hand_fwd))) / 0.45, 0) - um(p), um(p) - 0.522), c - 0.13, c + 0.13, 900, 0.0060, kind=CLOTH, thick=0.012, orn=0.5, hem=0.020, name='coat'))
    ring = lambda p: length((p - S) - um(p)[:, None] * d) - at(um(p), [0.40, 0.428], [0.050, 0.069])      # the fold that closes its upper end
    out += both(plate(P, ring, lambda p: np.maximum(0.398 - um(p), um(p) - 0.414), c - 0.13, c + 0.13, 300, 0.0060, kind=CLOTH, name='coat'))
    return out


def cone(p, zs, rx, ry, cy):
    z = p[:, 2]
    a, b = at(z, zs, rx), at(z, zs, ry)
    k = np.hypot(p[:, 0] / a, (p[:, 1] - at(z, zs, cy)) / b)
    return (k - 1) * np.minimum(a, b) * 0.92


CAPE = ([1.19, 1.271, 1.376, 1.431, 1.486, 1.53], [0.352, 0.332, 0.262, 0.215, 0.137, 0.092], [0.196, 0.188, 0.152, 0.128, 0.105, 0.085], [0.058, 0.056, 0.046, 0.042, 0.030, 0.020])


def capelet(P):
    th = lambda p: np.arctan2(p[:, 0], -(p[:, 1] - 0.03))

    def f(p):
        a = th(p)
        g = ss(1.46, 1.24, p[:, 2])
        d = smin(cone(p, *CAPE), P.arm(p) - 0.029, 0.07)
        d = smin(d, P.torso(p) - 0.026, 0.02)
        return d - g * (0.0110 * np.sin(a * 11 + 0.8 * np.sin(p[:, 2] * 9)) + 0.0035 * np.sin(a * 25 + 1.3))

    def m(p):
        x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
        hem = np.sqrt(0.66 * x * x + 0.42 * (y - 0.02) ** 2 + (z - 1.53) ** 2) - 0.345
        front = np.where(y < 0.02, 0.012 + 0.315 * np.maximum(1.442 - z, 0) - x, -1)
        return np.maximum(np.maximum(hem, front), z - 1.520)

    def w(p):
        r = rigging.rigid(len(p), 'chest')
        u = 0.62 * ss(0.12, 0.34, np.abs(p[:, 0]))
        r[:, rigging.ID['chest']] = 1 - u
        for n, s in (('L', 1), ('R', -1)):
            r[:, rigging.ID['upper' + n]] = u * (p[:, 0] * s > 0)
        return r
    out = plate(P, f, m, (-0.46, -0.24, 1.14), (0.46, 0.34, 1.54), 6200, 0.0068, kind=CLOTH, w=w, thick=0.008, orn=1.0, hem=0.020, name='capelet')
    # the brass sun at her throat
    c = project(f, np.array([(0, -0.10, 1.440)], F), 10, 1.0, 0.03)[0] - v(0, 0.012, 0)
    chest = lambda p: rigging.rigid(len(p), 'chest')
    z = np.linspace(0.006, -0.016, 6)
    out += rod(np.stack([0 * z, c[1] + z, 0 * z + c[2]], 1), ellipse(0.031, 0.031, 18), (0, 0, 1), np.array([[1.0], [1.02], [1.0], [0.90], [0.66], [0.04]]), STEEL, chest, 'brass')
    for i in range(12):
        a = i * np.pi / 6
        n = v(np.cos(a), 0, np.sin(a))
        out += rod([c + n * 0.022, c + n * 0.033 - v(0, 0.005, 0), c + n * (0.0430 if i % 2 else 0.0385)], ellipse(0.0070, 0.0040, 5), (0, -1, 0), np.array([[1.0], [0.9], [0.2]]), STEEL, chest, 'brass')
    return out


SKIRT = ([0.30, 0.358, 0.605, 0.743, 0.880, 1.032, 1.09], [0.318, 0.308, 0.256, 0.232, 0.202, 0.168, 0.158], [0.254, 0.247, 0.212, 0.186, 0.160, 0.124, 0.112], [0.069, 0.067, 0.054, 0.042, 0.022, 0.004, 0.0])
GOWN = ([0.19, 0.220, 0.300, 0.358, 0.605, 0.880, 1.03], [0.292, 0.280, 0.262, 0.262, 0.208, 0.160, 0.135], [0.245, 0.236, 0.216, 0.214, 0.164, 0.118, 0.096], [0.066, 0.066, 0.066, 0.064, 0.052, 0.022, 0.004])


def skirts(P):
    wf = lambda p: outfit.skirt_weights(P, p)
    th = lambda p: np.arctan2(p[:, 0], -(p[:, 1] - 0.05))

    def coat(p):
        a, z = th(p), p[:, 2]
        g = ss(1.02, 0.55, z)
        gather = 0.0030 * np.sin(a * 40) * ss(0.90, 1.03, z)
        return cone(p, *SKIRT) - g * (0.0150 * np.sin(a * 9 + 0.6 * np.sin(z * 6) + 0.9) + 0.0060 * np.sin(a * 21 + 2 * z)) - gather

    def cm(p):
        x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
        front = np.where(y < 0.02, at(z, [0.33, 0.70, 1.02], [0.127, 0.055, 0.004]) - x, -1)
        back = np.where((y > 0.02) & (z < 0.757), 0.040 * (0.757 - z) / 0.42 - x, -1)
        return np.maximum(np.maximum(z - 1.085, 0.345 - z + 0.006 * np.sin(th(p) * 5)), np.maximum(front, back))
    lim = ((-0.40, -0.24, 0.15), (0.40, 0.38, 1.10))
    out = plate(P, coat, cm, *lim, 6400, 0.0085, kind=CLOTH, w=wf, thick=0.007, orn=0.4, hem=0.016, name='skirt')

    def gown(p):
        a, z = th(p), p[:, 2]
        g = ss(1.02, 0.80, z)
        return cone(p, *GOWN) - g * (0.0095 * np.sin(a * 28 + 1.2 * np.sin(a * 5)) + 0.004 * np.sin(a * 11 + 5 * z)) - 0.010 * ss(0.33, 0.24, z) * np.sin(a * 19 + 1)

    def gm(p):
        a = th(p)
        c = np.stack([np.cos(a), np.sin(a), 0 * a], 1)
        low = 0.222 + 0.016 * vnoise(c * 6, 3) + 0.034 * np.abs(vnoise(c * 17, 4)) + 0.010 * vnoise(c * 50, 5)
        return np.maximum(low - p[:, 2], p[:, 2] - 1.030)
    out += plate(P, gown, gm, *lim, 5200, 0.0085, kind=CRIMSON, w=wf, thick=0.004, hem=0.010, name='gown')
    return out


# ------------------------------------------------------------------------------- leather and brass
def boots(P):
    x = P.J['thighL'][0]
    f0 = outfit.boot_field(P, False)
    f = lambda p: f0(p) - 0.007
    lo, hi = (0.0, -0.225, -0.01), (0.19, 0.12, 0.42)
    out = plate(P, f, lambda p: p[:, 2] - 0.375, lo, hi, 2000, 0.0058, kind=LEATHER, thick=0.004, name='boot')
    sole = lambda p: smax(smax(f0(p) - 0.0150, p[:, 2] - 0.021 - 0.014 * ss(0.0, 0.015, p[:, 1]), 0.002), 0.001 - p[:, 2], 0.002)
    out += plate(P, sole, lambda p: np.full(len(p), -0.05, F), lo, (0.19, 0.12, 0.06), 500, 0.0055, kind=LEATHER, name='boot')
    cap = lambda p: np.maximum(p[:, 1] + 0.118 + 0.4 * (p[:, 0] - x) ** 2 / 0.03, 0.018 - p[:, 2])
    out += plate(P, lambda p: f(p) - 0.0022, cap, lo, (0.19, 0.0, 0.10), 320, 0.0050, kind=LEATHER, name='boot')
    bw = lambda p: rigging.body_weights(P, p)
    rows = [(-0.092, 0.098), (-0.076, 0.120), (-0.062, 0.145), (-0.056, 0.172), (-0.054, 0.200), (-0.054, 0.228), (-0.054, 0.256), (-0.054, 0.284)]
    for (y0, z0), (y1, z1) in zip(rows, rows[1:]):                                                       # laces, crossed
        for s in (1, -1):
            q = project(f, np.array([(x + s * 0.017 * k, y0 + (y1 - y0) * (1 - k) / 2, z0 + (z1 - z0) * (1 - k) / 2) for k in (1, 0.5, 0, -0.5, -1)], F), 6, 1.0, 0.03)
            out += rod(q + gradient(f, q) * 0.0012, ellipse(0.0036, 0.0028, 5), (0, -1, 0.3), np.ones((5, 1)), HORN, bw, 'boot')
    return both(out)


def belt(P):
    bw = lambda p: rigging.body_weights(P, p, legs=False)
    hip = lambda p: rigging.rigid(len(p), 'hips')
    out = []
    a = np.linspace(0, 2 * np.pi, 52, endpoint=False)

    def loop(r, sec, z):
        q = tube(np.stack([np.sin(a) * (0.157 + r), -np.cos(a) * (0.121 + r) - 0.001, z(a)], 1), sec, (0, 0, 1), 'armor', (1, 1, 1), closed=True)
        q.w = bw(q.p)
        out.extend(tag([q], LEATHER, None, 0, 'belt'))
    loop(0.004, ellipse(0.0050, 0.0225, 6, 0.45), lambda a: 0 * a + 1.090)
    loop(0.012, ellipse(0.0048, 0.0185, 6, 0.45), lambda a: 1.052 - 0.042 * np.sin(a + 0.15))             # the second one hangs to her left hip
    y0 = -0.136
    t = np.linspace(0, 2 * np.pi, 20, endpoint=False)
    q = tube(np.stack([np.cos(t) * 0.030, 0 * t + y0, 1.088 + np.sin(t) * 0.030], 1), ellipse(0.0050, 0.0050, 6), (0, 1, 0), 'armor', (1, 1, 1), closed=True)
    q.w = bw(q.p)
    out += tag([q], STEEL, None, 0, 'brass')
    out += rod([(-0.028, y0, 1.088), (0, y0 - 0.006, 1.088), (0.032, y0 - 0.003, 1.088)], ellipse(0.0034, 0.0034, 6), (0, 1, 0), np.array([[1.0], [1.0], [0.7]]), STEEL, bw, 'brass')
    wf = lambda p: outfit.skirt_weights(P, p)
    z = np.linspace(1.070, 0.965, 7)                                                                     # its loose end
    out += rod(np.stack([0 * z + 0.062, -at(z, [0.96, 1.07], [0.150, 0.140]), z], 1), ellipse(0.0034, 0.0130, 6, 0.5), (1, 0, 0), np.array([[1.0]] * 6 + [[0.55]]), LEATHER, wf, 'belt')
    out += rod([(0.062, -0.152, 0.985), (0.062, -0.154, 0.968), (0.062, -0.154, 0.950)], ellipse(0.0046, 0.0145, 6, 0.6), (1, 0, 0), np.array([[1.0], [0.95], [0.15]]), STEEL, wf, 'brass')

    # pouch, facing half forwards
    g = 0.98
    n, s, u = v(np.sin(g), -np.cos(g), 0), v(np.cos(g), np.sin(g), 0), v(0, 0, 1)
    c = v(0.184, -0.103, 0.978)
    R = np.stack([s, n, u], 1)
    loc = lambda p: (p - c) @ R

    def bag(p):
        q = loc(p)
        return box(q, v(0, 0, 0), v(0.057, 0.030, 0.062), 0.013) - 0.004 * ss(0.02, -0.05, q[:, 2])
    lim = (c - 0.10, c + 0.10)
    solid = lambda p: np.full(len(p), -0.05, F)
    out += plate(P, bag, solid, *lim, 700, 0.0060, kind=LEATHER, w=hip, name='belt')
    flap = lambda p: np.maximum(np.maximum(-0.004 - loc(p)[:, 2] + 0.35 * np.abs(loc(p)[:, 0]) - 0.012, -0.010 - loc(p)[:, 1]), np.abs(loc(p)[:, 0]) - 0.072)
    out += plate(P, lambda p: bag(p) - 0.0045, flap, *lim, 620, 0.0055, kind=LEATHER, w=hip, thick=0.004, name='belt')
    out += rod([c + n * 0.033 + u * 0.020, c + n * 0.038 - u * 0.008, c + n * 0.036 - u * 0.038], ellipse(0.0028, 0.0085, 6, 0.5), s, np.ones((3, 1)), LEATHER, hip, 'belt')
    out += rod([c + n * 0.037 - u * 0.010, c + n * 0.044 - u * 0.010], ellipse(0.0095, 0.0080, 8), u, np.array([[1.0], [0.6]]), STEEL, hip, 'brass')
    for k in (-0.026, 0.026):
        out += rod([c + s * k + u * 0.105 + n * -0.020, c + s * k + u * 0.080 - n * 0.004, c + s * k + u * 0.050 + n * 0.004], ellipse(0.0030, 0.0085, 6, 0.5), s, np.ones((3, 1)), LEATHER, hip, 'belt')

    # the little brass oil flask
    b = v(0.108, -0.182, 0.905)
    z = np.array([-0.032, -0.029, -0.020, -0.006, 0.010, 0.022, 0.029, 0.034, 0.046, 0.050, 0.054, 0.060])
    r = np.array([0.10, 0.45, 0.82, 1.0, 0.92, 0.66, 0.38, 0.26, 0.24, 0.36, 0.36, 0.05])
    out += rod(b + z[:, None] * u, ellipse(0.031, 0.031, 14), (0, 1, 0), r[:, None], STEEL, wf, 'brass')
    out += rod([b + u * 0.056, b + u * 0.085 + v(0, 0.012, 0), b + u * 0.125 + v(0, 0.030, 0)], ellipse(0.0030, 0.0030, 5), (1, 0, 0), np.ones((3, 1)), LEATHER, wf, 'belt')

    coat = lambda p: P.torso(p) - 0.013 - 0.020 * np.exp(-((p[:, 2] - 1.10) / 0.09) ** 2) - 1.5 * outfit.cloth_folds(P, p)
    for i in range(8):                                                                                   # buttons down the front
        q = np.array([(0, -0.14, 1.398 - 0.0375 * i)], F)
        for _ in range(8):
            q = project(coat, q, 2, 1.0, 0.03) * v(0, 1, 0) + v(0, 0, 1.398 - 0.0375 * i)
        k = gradient(coat, q)[0]
        out += rod([q[0] - k * 0.002, q[0] + k * 0.0045, q[0] + k * 0.0070], ellipse(0.0100, 0.0100, 9), u, np.array([[1.0], [0.95], [0.45]]), STEEL, lambda p: rigging.body_weights(P, p), 'brass')
    return out


def hands(P):
    with fewer(0.40):
        out = [q for q in outfit.build_hands(P, SPEC, True) if q.mat != 'metal']
    return tag(out, LEATHER, None, 0, 'hand')


def build(P, spec, only=None):
    makers = {'hood': lambda: hood(P), 'mask': lambda: mask(P), 'hair': lambda: hair(P), 'coat': lambda: torso(P), 'capelet': lambda: capelet(P), 'skirts': lambda: skirts(P), 'boots': lambda: boots(P), 'belt': lambda: belt(P), 'hands': lambda: hands(P)}
    parts = [q for k, f in makers.items() if not only or k in only for q in f()]
    for q in parts:
        q.mat, q.tag = 'armor', q.label or 'x'
        if q.w is None:
            q.w = rigging.body_weights(P, q.p)
        if q.tag == 'boot':                                                                            # toes turned out
            q.rest, s = q.p.copy(), np.sign(q.p[:, 0].mean())
            c, t, x = np.cos(0.26), np.sin(0.26) * s, v(P.J['footL'][0] * s, 0, 0)
            k = q.p - x
            q.p, q.n = (np.stack([k[:, 0] * c - k[:, 1] * t, k[:, 1] * c + k[:, 0] * t, k[:, 2]], 1) + x).astype(F), None
    return parts
