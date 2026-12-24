"""Sera, keeper of the last lantern, modelled after her concept sheet (front, left side, back).

Midnight-blue wool over a scorched ball gown, a hood, a short capelet and the porcelain mask she wore
to the last waltz. Built with the plate and cloth helpers of eclipse_armor.py. Units are the anatomy's.
"""
import numpy as np

import drape as D
import outfit
import rigging
from eclipse_armor import CLOTH, CRIMSON, HORN, LEATHER, PORCELAIN, STEEL, _mix, both, fewer, fold, plate, rod, tag
from eclipse_paint import MORE, rubbed, strands
from meshkit import ellipse, sculpt, spline, tris_of, tube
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


def own(p, n, kind, edge, orn, ao, mid, big, fine, dirt, alb, ro, me, h, em):
    rubbed(mid, alb, ro)
    strands(np.nonzero(MORE['band'] & (kind == HORN))[0], orn, dirt, LOOK['horn'], alb, ro, me, h)


OFF = ('mask', 'inside')                                            # she can be shown without it: sera_face.py
BAKE = True                                                       # shade the figure by itself (eclipse_knight.occlusion)
LOOK = {
    'plate': (0.27, 0.180, 0.085), 'worn': (0.56, 0.42, 0.23), 'dirt': (0.050, 0.030, 0.014), 'rough': 0.42, 'grime': 0.8, 'scratch': 0.1, 'cloud': 0.5, 'rust': 0.0,
    'cloth': (0.0250, 0.0330, 0.0530), 'crimson': (0.250, 0.128, 0.120), 'horn': (0.032, 0.0125, 0.0070), 'horn_ring': 0.0, 'leather': (0.080, 0.040, 0.025), 'trim': None, 'hem': (0.46, 0.31, 0.12),
    'own': own, 'thread': 0.45, 'grain': 0.65, 'form': 0.40, 'ink': 0.70, 'weave': 0.6, 'band': (0.0070, 0.0270), 'cord': (0.0065, 0.0165), 'hemline': (0.355, 0.255), 'mud': (0.020, 0.012, 0.007), 'mudline': (0.68, 0.33), 'mudk': 0.85, 'wounds': (),
    # on the mask, seen from the front: (points, half width, colour, metalness)
    'strokes': ((((0.028, 1.762), (0.022, 1.744), (0.016, 1.727), (-0.004, 1.714), (-0.020, 1.698)), 0.0009, INK, 0.0), (((-0.018, 1.666), (-0.024, 1.654), (-0.044, 1.647), (-0.048, 1.627), (-0.054, 1.612), (-0.057, 1.590)), 0.0009, INK, 0.0),
                (((-0.044, 1.647), (-0.058, 1.643)), 0.0006, INK, 0.0), (((0.016, 1.727), (0.007, 1.733)), 0.0006, INK, 0.0),
                (curl(0.0465, 1.723, 0.0115, 2.1, 0.2), 0.0013, GILT, 1.0), (((0.056, 1.717), (0.066, 1.700), (0.0705, 1.680), (0.069, 1.667)), 0.0012, GILT, 1.0),
                (curl(0.0610, 1.656, 0.0125, 2.1, 0.8, -1), 0.0013, GILT, 1.0), (((0.066, 1.645), (0.066, 1.628), (0.060, 1.612), (0.059, 1.598)), 0.0011, GILT, 1.0), (((0.036, 1.728), (0.026, 1.724), (0.020, 1.715)), 0.0009, GILT, 1.0)),
}
RES = {'mask': 3.0, 'hood': 1.1, 'capelet': 1.0, 'coat': 0.9, 'skirt': 0.75, 'gown': 0.7, 'boot': 0.8, 'hand': 0.9, 'hair': 1.0, 'brass': 1.5, 'inside': 0.3}
at = lambda z, zs, vs: np.interp(z, zs, vs).astype(F)


# ------------------------------------------------------------------------------- head
def hood_shape(P):
    """Its smooth surface, the edge that frames the face (> 0 where there is no cloth) and its hem (> 0 below it)."""
    L = lambda p: fold(P.head_local(p))

    def f(p):
        q = L(p)
        d = ellipsoid(q, (0, -0.020, 0.030), (0.118, 0.138, 0.131))
        d = smin(d, ellipsoid(q, (0, -0.030, -0.085), (0.158, 0.132, 0.105)), 0.110)
        d = smin(d, ellipsoid(q, (0, -0.120, 0.030), (0.080, 0.078, 0.100)), 0.050)                  # the point of the hood sags behind
        return smin(d, capsule(q, (0, -0.030, -0.13), (0, -0.030, -0.19), 0.105, 0.100), 0.03)

    def m(p):
        x, y, z = L(p).T
        arch = (1 - np.hypot(x / np.where(z > -0.02, 0.092, at(z, [-0.20, -0.114, -0.02], [0.066, 0.096, 0.092])), np.maximum(z + 0.02, 0) / 0.108)) * 0.09
        lip = y - at(z, [-0.19, -0.114, -0.004, 0.090, 0.13], [-0.030, 0.006, 0.062, 0.104, 0.20])       # seen from the side the opening leans back to the jaw
        return np.maximum(np.where(y > -0.03, arch, -1), lip)
    return f, m, lambda p: -0.172 + 0.034 * ss(-0.10, -0.03, L(p)[:, 1]) - L(p)[:, 2]       # shorter in front, where it meets the shoulders


def hood(P):
    L = lambda p: fold(P.head_local(p))
    wt = lambda r, p: _mix(p, 'head', 'chest', 0.85 * ss(-0.100, -0.175, P.head_local(p)[:, 2]))
    S, C = hung(P)
    G = C['hood'].copy()
    k = int(np.argmax(length(S['hood'][0] - S['hood'][-1]) > 0.010))                                  # above the arch the two edges are one seam
    G[[0, -1], :k + 1] = (G[:1, :k + 1] + G[-1:, :k + 1]) / 2
    q = D.sew(G, S['hood'], 58, D.rows_with(k, 24, G.shape[1]), lambda p: np.full(len(p), -0.05, F), wt)
    out = tag([q], CLOTH, hood_shape(P)[1], 0.18, 'hood')
    q.flat, q.cutout = None, False
    rim = np.concatenate([G[0, :k:-1], (G[:1, k] + G[-1:, k]) / 2, G[-1, k + 1:]])                     # its edge, turned over
    rim = D.resample([rim[np.concatenate([[True], length(np.diff(rim, axis=0)) > 1e-3])]], 60)[0]
    out += rod(rim.astype(F), ellipse(0.0050, 0.0042, 6), (0, 1, 0), np.ones((60, 1)), CLOTH, lambda p: wt(p, p), 'hood')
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
        rim = (np.hypot(x / 0.0905, (z + 0.012) / np.where(z > -0.012, 0.114, 0.152)) - 1) * 0.08       # clear of cheeks and chin, where it would graze the shell and fray
        return np.maximum(np.maximum(rim, 0.012 - y), eye(p))
    out = plate(P, shell, m, (-0.12, -0.14, 1.52), (0.12, 0.02, 1.83), 8000, 0.0024, kind=PORCELAIN, w=bone, thick=0.004, hem=0.005, name='mask')
    dark = lambda p: P.head(p, ears=False) + 0.006
    out += plate(P, dark, lambda p: np.maximum(np.abs(L(p)[:, 2]) - 0.026, 0.02 - L(p)[:, 1]), (-0.10, -0.13, 1.64), (0.10, -0.01, 1.73), 260, 0.0060, kind=PORCELAIN, w=bone, orn=1.0, name='inside')
    return out


def hair(P):
    out, rng = [], np.random.default_rng(7)
    w = lambda p: _mix(p, 'head', 'chest', ss(1.56, 1.42, p[:, 2]))
    for s in (1, -1):
        for i, (dx, dy, dz, r) in enumerate(((0, 0, 0, 0.0180), (0.017, 0.006, 0.050, 0.0150), (-0.016, 0.004, 0.030, 0.0155), (0.007, -0.007, 0.020, 0.0135), (-0.008, -0.006, 0.065, 0.0140), (0.024, 0.010, 0.085, 0.0110), (0.012, -0.012, 0.075, 0.0100), (-0.020, -0.004, 0.090, 0.0095), (0.030, 0.002, 0.045, 0.0095))):
            wave = lambda t: 0.0125 * np.sin(t * 9 + i * 2.1)
            path = spline(np.array([(s * (0.078 + dx * 0.1), 0.006, 1.722), (s * (0.082 + dx * 0.2), -0.010, 1.655), (s * (0.088 + dx * 0.6), -0.046 + dy, 1.580), (s * (0.090 + dx + wave(0.3)), -0.100 + dy, 1.480), (s * (0.104 + dx * 1.1 + wave(0.55)), -0.142 + dy, 1.405), (s * (0.101 + dx * 1.2 + wave(0.8)), -0.163 + dy, 1.340 + dz * 0.3), (s * (0.112 + dx * 0.8 + wave(1.0)), -0.168 + dy, 1.265 + dz * 0.4)], F), 22)
            t = np.linspace(0, 1, 22)
            for layer, count, broad in ((0, 1, 3.0), (1, 2, 1.7), (2, 3, 0.85)):                           # a broad dark lock, and narrower ones over it
                for _ in range(count):
                    q = np.array(path, float)
                    q[:, 0] += s * r * (rng.uniform(-0.8, 0.8) * (layer > 0) + 0.35 * np.sin(t * rng.uniform(6, 10) + rng.uniform(0, 6)) * t)
                    q[:, 1] -= r * (0.25 + 0.35 * layer) + r * 0.3 * np.cos(t * 8 + rng.uniform(0, 6)) * t
                    out_ = np.array([0.45 * s + rng.uniform(-0.5, 0.5), -1.0, 0.0])
                    k = np.interp(t, [0, 0.12, 0.7, 1], [0.75, 1, 1, 0.7])
                    b = D.strip(q[::2], np.cross(np.gradient(q[::2], axis=0), out_) * -1, (r * broad * k)[::2], 0.18)
                    b.w = w(b.p)
                    out += tag([b], HORN, None, 0.25 * layer + rng.uniform(0, 0.2), 'hair')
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
    out += plate(P, collar, lambda p: np.maximum(np.maximum(p[:, 2] - 1.541 - 0.22 * p[:, 1], 1.455 - p[:, 2]), 0.004 + 0.55 * np.maximum(p[:, 2] - 1.50, 0) - np.abs(p[:, 0]) - 9 * (p[:, 1] > 0)), (-0.10, -0.10, 1.44), (0.10, 0.11, 1.60), 900, 0.0052, kind=CLOTH,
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


_hung = {}
CAPE0 = lambda z: 0.012 + 0.315 * np.maximum(1.442 - z, 0)          # half the gap in front, by height
COAT0 = lambda z: at(z, [0.33, 0.70, 1.02], [0.127, 0.055, 0.004])


def hung(P):
    """Capelet, coat tails and ball gown: the surfaces they start on, and how they have fallen (drape.py)."""
    if id(P) in _hung:
        return _hung[id(P)]
    S, C = {}, {}
    u = np.linspace(0, 1, 193)[:, None]
    z = np.linspace(1.535, 1.10, 80)
    a0 = np.arctan2(CAPE0(z), at(z, CAPE[0], CAPE[2]) - at(z, CAPE[0], CAPE[3]) + 0.02) - 0.03
    a0 = np.maximum(a0, 0.01)
    A = a0 + u[::1] * (2 * np.pi - 2 * a0)
    r = D.envelope(lambda p: smin(smin(cone(p, *CAPE), P.arm(p) - 0.029, 0.07), P.torso(p) - 0.026, 0.02) - 0.004, A, z)
    Q = D.ring(A, r, z)
    ends = np.array([min(np.argmax(np.append(cape_hem(q.astype(F)) > 0.014, True)) + 1, len(q)) for q in Q])
    S['capelet'] = D.resample([q[:e] for q, e in zip(Q, ends)], 37)
    z = np.linspace(1.088, 0.325, 52)
    a0 = np.maximum(np.arctan2(COAT0(z), at(z, SKIRT[0], SKIRT[2]) - at(z, SKIRT[0], SKIRT[3]) + 0.02) - 0.03, 0.01)
    A = a0 + u * (2 * np.pi - 2 * a0)
    S['skirt'] = D.ring(A, D.envelope(lambda p: cone(p, *SKIRT) - 0.004, A, z), z)
    z, A = np.linspace(1.032, 0.180, 56), np.linspace(-np.pi + 0.01, np.pi - 0.01, 225)
    S['gown'] = D.ring(A, D.envelope(lambda p: cone(p, *GOWN), A, z), z)
    tri = lambda q: (q[0], tris_of(q[1]))
    form = tri(sculpt(lambda p: np.maximum(cone(p, *GOWN) + 0.010, p[:, 2] - 1.03), (-0.40, -0.26, 0.10), (0.40, 0.40, 1.06), 0.018))
    coat = tri(sculpt(lambda p: smin(P.torso(p) - 0.016, P.arm(p) - 0.031, 0.035), (-0.70, -0.24, 0.90), (0.70, 0.24, 1.60), 0.014))
    down = lambda k, zs, vs: np.interp(-S[k][..., 2].mean(0), -np.array(zs, float), vs)
    R = D.ripple(S['gown'], [(down('gown', [1.0, 0.8, 0.5, 0.2], [0.0015, 0.0055, 0.0095, 0.0120]), 26)], seed=3)
    C['gown'] = D.fall(R, R, ss(0.93, 1.00, R[..., 2]), [form], frames=45, bend=0.35, name='gown')
    R = D.ripple(S['skirt'], [(down('skirt', [1.02, 0.8, 0.35], [0.0, 0.009, 0.0165]), 10)], seed=4)
    C['skirt'] = D.fall(D.lift(R, down('skirt', [1.02, 0.8], [0.0, 0.014])), R, ss(0.97, 1.03, R[..., 2]), [form, D.solid(C['gown'])], frames=50, bend=25.0, mass=0.45, name='skirt')
    t = np.linspace(0, 1, 37)
    R = D.ripple(S['capelet'], [(0.0125 * ss(0.3, 1.0, t), 10)], seed=5)
    C['capelet'] = D.fall(D.lift(R, 0.016 * ss(0.15, 0.6, t)), R, ss(1.43, 1.47, S['capelet'][..., 2]), [coat], frames=45, bend=50.0, mass=0.45, name='capelet')
    S['hood'] = D.cowl(hood_shape(P), v(0, 0.02, P.O[2] - 0.010), 89, 61)
    t, edge = np.linspace(0, 1, 61), np.minimum(np.arange(89), np.arange(89)[::-1])[:, None]
    R = D.ripple(S['hood'], [(0.0065 * ss(0.35, 0.80, t) * (1 - 0.7 * ss(0.80, 1.0, t)), 8)], seed=8)
    skull = tri(sculpt(lambda p: hood_shape(P)[0](p) + 0.026, (-0.26, -0.24, 1.40), (0.26, 0.32, 1.92), 0.012))
    held = np.maximum(ss(5.0, 1.0, edge), 0.9 * ss(0.32, 0.10, t)[None])
    C['hood'] = D.fall(D.lift(R, 0.020 * ss(0.5, 1.0, t)), R, held, [skull, D.solid(C['capelet'])], frames=50, bend=24.0, mass=0.45, name='hood')
    _hung[id(P)] = S, C
    return S, C


cape_hem = lambda p: np.sqrt(0.66 * p[:, 0] ** 2 + 0.42 * (p[:, 1] - 0.02) ** 2 + (p[:, 2] - 1.53) ** 2) - 0.345


def capelet(P):
    f = lambda p: smin(smin(cone(p, *CAPE), P.arm(p) - 0.029, 0.07), P.torso(p) - 0.026, 0.02)

    def m(p):
        x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
        front = np.where(y < 0.02, CAPE0(z) - x, -1)
        return np.maximum(np.maximum(cape_hem(p), front), z - 1.534)

    def w(p):
        r = rigging.rigid(len(p), 'chest')
        u = 0.90 * ss(0.10, 0.27, np.abs(p[:, 0]))                                                    # what lies on the arm goes with the arm
        r[:, rigging.ID['chest']] = 1 - u
        for n, s in (('L', 1), ('R', -1)):
            r[:, rigging.ID['upper' + n]] = u * (p[:, 0] * s > 0)
        return r
    S, C = hung(P)
    out = tag([D.sew(C['capelet'], S['capelet'], 112, 12, m, lambda r, p: w(r))], CLOTH, m, 1.0, 'capelet')
    # the brass sun at her throat
    M = C['capelet'].reshape(-1, 3)
    c = v(0, min(M[(np.abs(M[:, 0]) < 0.03) & (np.abs(M[:, 2] - 1.44) < 0.025), 1].min(), project(f, np.array([(0, -0.10, 1.440)], F), 10, 1.0, 0.03)[0, 1]) - 0.010, 1.440)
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


def hang(P, p):
    """Skirt weights; behind, the hem rides up on the calf when she runs, or her boot would come through."""
    w = outfit.skirt_weights(P, p)
    k = 0.92 * ss(0.95, 0.55, p[:, 2]) * ss(0.02, 0.10, p[:, 1])
    shin, s = 0.62 * ss(0.56, 0.34, p[:, 2]), ss(-0.07, 0.07, p[:, 0])
    k = np.maximum(k, 1 - w[:, rigging.ID['hips']])
    back = ss(0.02, 0.10, p[:, 1])[:, None]
    b = np.zeros_like(w)
    b[:, rigging.ID['hips']] = 1 - k
    for n, m in (('L', s), ('R', 1 - s)):
        b[:, rigging.ID['thigh' + n]], b[:, rigging.ID['shin' + n]] = k * m * (1 - shin), k * m * shin
    return w * (1 - back) + b * back


def skirts(P):
    wf = lambda p: hang(P, p)
    th = lambda p: np.arctan2(p[:, 0], -(p[:, 1] - 0.05))
    S, C = hung(P)

    def cm(p):
        x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
        front = np.where(y < 0.02, COAT0(z) - x, -1)
        back = np.where((y > 0.02) & (z < 0.757), 0.040 * (0.757 - z) / 0.42 - x, -1)
        return np.maximum(np.maximum(z - 1.085, 0.345 - z + 0.006 * np.sin(th(p) * 5)), np.maximum(front, back))
    out = tag([D.sew(C['skirt'], S['skirt'], 96, 17, cm, lambda r, p: wf(p))], CLOTH, cm, 0.4, 'skirt')

    def gm(p):
        a = th(p)
        c = np.stack([np.cos(a), np.sin(a), 0 * a], 1)
        low = 0.222 + 0.016 * vnoise(c * 6, 3) + 0.034 * np.abs(vnoise(c * 17, 4)) + 0.010 * vnoise(c * 50, 5)
        return np.maximum(low - p[:, 2], p[:, 2] - 1.030)
    G = C['gown'].copy()                                                                             # behind, it keeps clear of the coat that moves with it
    z, y = G[..., 2], at(G[..., 2], GOWN[0], GOWN[3])
    k = 1 - 0.050 * ss(0.33, 0.42, z) * ss(0.98, 0.85, z) * ss(-0.04, 0.06, G[..., 1])
    G[..., 0], G[..., 1] = G[..., 0] * k, y + (G[..., 1] - y) * k
    out += tag([D.sew(G, S['gown'], 112, 14, gm, lambda r, p: wf(p))], CRIMSON, gm, 0.0, 'gown')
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
