"""The Ashen Thrall: a foot soldier burned from the inside, after its approved concept sheet.

A flared open helm over a charred skull, a breastplate torn open over the ribs and the coal behind
them, plate on his right side only, rags on his left. Units are the anatomy's; `LOD` asks
eclipse_knight.py for a second, lighter mesh for thralls seen from afar.
"""
import numpy as np

import eclipse_armor as A
import outfit
import rigging
from eclipse_armor import BONE, BURNT, CHAR, CLOTH, CRIMSON, GLOW, LEATHER, STEEL, LINEN, both, fewer, fold, garment, plate, rod, tag
from knight_armor import rivets, strap
from meshkit import ellipse, spline, tube
from sdf import F, capsule, chain, ellipsoid, gradient, length, project, smax, smin, smoothstep as ss, v, vnoise
from sera_dress import cone

SPEC = {
    'seed': 9, 'body': {'sex': 'male', 'height': 1.80, 'muscle': 0.0, 'age': 'adult'},
    'proportions': {'arm_length': 1.06, 'arm_girth': 0.90, 'leg_girth': 0.92, 'waist': 0.90, 'hands': 1.06, 'neck': 1.08},
    'face': {'eye_open': 1.0, 'eye_tilt': 0.0, 'mouth': 1, 'lips': 1.0, 'ears': 'human', 'skin': '302c2c', 'eyes': '222222'}, 'hair': {'style': 'none', 'color': '000000'},
    'outfit': {'kind': 'coat', 'armor': False, 'main': '2a2e33', 'accent': '7a5a5c', 'metal': '55565c', 'trim': '55565c', 'leather': '4a3020', 'glow': 'ff7a28', 'cape': False}, 'weapon': {'kind': 'none'},
}
LOOK = {
    'plate': (0.085, 0.086, 0.096), 'worn': (0.34, 0.33, 0.34), 'dirt': (0.034, 0.024, 0.018), 'rough': 0.46, 'grime': 1.0, 'rust': 0.7, 'scratch': 0.8,
    'cloth': (0.040, 0.047, 0.054), 'crimson': (0.135, 0.086, 0.074), 'leather': (0.062, 0.036, 0.023), 'mud': (0.022, 0.017, 0.014), 'mudline': (0.62, 0.30), 'mudk': 0.7,
    'hollows': ((0.0290, -0.074, 1.678, 0.0175), (0.0040, -0.080, 1.652, 0.0085), (0.0010, -0.082, 1.664, 0.0050), (0.0600, -0.045, 1.626, 0.0200), (0.0, -0.076, 1.6045, 0.0060)),
    'hot': (1.0, 0.20, 0.03), 'core': (0, 0.95, 0.35), 'cracks': (13, 30, 0.66), 'skin_glow': 0.42, 'coal_glow': 0.62, 'cracked': (BURNT, CHAR), 'vein': (1.0, 90, 91, 92, 93), 'lamp': 1.0, 'coal': 34, 'form': 0.55, 'ink': 0.55,
    'wounds': (((0, -0.055, 1.225), 0.150, 1.0), ((0.030, -0.045, 1.500), 0.080, 0.46), ((-0.045, 0.030, 1.500), 0.070, 0.40), ((0.285, 0, 1.320), 0.115, 0.66), ((0.400, 0, 1.180), 0.085, 0.60), ((-0.330, 0, 1.265), 0.080, 0.55),
               ((-0.105, -0.060, 1.110), 0.075, 0.55), ((0.060, 0.100, 1.130), 0.085, 0.55), ((0.100, -0.050, 0.530), 0.080, 0.50)),
}
RES = {'skull': 1.7, 'helm': 1.35, 'cuirass': 1.2, 'bone': 1.1, 'skirt': 0.75, 'boot': 0.8, 'hand': 0.85, 'cavity': 0.8, 'leg': 0.7}
LOD = 3200
FAR = 10.0
at = lambda z, zs, vs: np.interp(z, zs, vs).astype(F)
left = lambda parts: list(parts)
right = lambda parts: [q for q in both(parts) if q.flip]


def chest_w(P):
    """Steel and bone do not bend with the belly: weighted as if they all sat on the breastbone."""
    def w(p):
        q = p.copy()
        q[:, 0] *= 0.6
        q[:, 2] = np.maximum(q[:, 2], 1.262)
        return rigging.body_weights(P, q)
    return w


# ------------------------------------------------------------------------------- the burnt man
def flesh(P, p):
    """Skin drawn tight: a hollow belly, ribs and spine showing through."""
    x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
    d = P.torso(p) + 0.016 * np.exp(-((z - 1.105) / 0.060) ** 2)
    ribs = ss(1.13, 1.17, z) * ss(1.36, 1.30, z) * ss(0.045, 0.095, x)
    d = d - 0.0034 * ribs * np.sin((z + 0.55 * np.abs(y - 0.02) * (y < 0.02)) * 2 * np.pi / 0.036)
    d = d - 0.0045 * np.exp(-(x / 0.010) ** 2) * (y > 0) * (0.4 + np.sin(z * 2 * np.pi / 0.040)) * ss(1.48, 1.42, z)
    belly = ss(0.02, -0.02, y) * ss(1.00, 1.04, z) * ss(1.17, 1.12, z)
    d = d + belly * (0.0045 * np.exp(-(x / 0.007) ** 2) + 0.0030 * np.exp(-((z - 1.090) / 0.006) ** 2) * (x < 0.06))
    return smin(d, P.arm(p) + 0.0015 - 0.0012 * vnoise(fold(p) @ np.stack([P.arm_dir * 14, P.hand_fwd * 70, P.hand_out * 70], 1), 3), 0.034)


def rent(p):
    """> 0 inside the hole burned through his belly."""
    j = 0.10 * vnoise(p * 42, 5) + 0.06 * vnoise(p * 95, 6)
    return np.where(p[:, 1] < -0.02, (1 + j - np.hypot(p[:, 0] / 0.090, (p[:, 2] - 1.232) / 0.088)) * 0.085, -1)


def body(P):
    f = lambda p: flesh(P, p)

    def m(p):
        u = (fold(p) - P.S) @ P.arm_dir
        return np.maximum(np.maximum(u - 0.520, p[:, 2] - 1.585), np.maximum(np.where(np.abs(p[:, 0]) < 0.24, 1.000 - p[:, 2], -1), rent(p)))
    out = plate(P, f, m, (-0.60, -0.20, 0.95), (0.60, 0.20, 1.62), 6400, 0.0066, kind=BURNT, thick=0.003, hem=0.003, name='body')
    hollow = lambda p: -ellipsoid(p, (0, -0.030, 1.232), (0.118, 0.086, 0.112)) + 0.004 * vnoise(p * 60, 7)
    out += plate(P, hollow, lambda p: -0.088 - p[:, 1], (-0.14, -0.13, 1.10), (0.14, 0.07, 1.36), 700, 0.0070, kind=CHAR, w=chest_w(P), name='cavity')
    leg = lambda p: P.leg(p) + 0.002 - 0.0015 * vnoise(p * v(60, 60, 12), 4)
    out += both(plate(P, leg, lambda p: np.maximum(0.130 - p[:, 2], p[:, 2] - 0.850), (0.0, -0.16, 0.10), (0.24, 0.14, 0.93), 2300, 0.0070, kind=BURNT, name='leg'))
    with fewer(0.10):
        out += tag(outfit.build_hands(P, SPEC, False), BURNT, None, 0, 'hand')
    return out


def ribs(P):
    f = lambda p: P.torso(p) + 0.002
    w, out = chest_w(P), []
    rows = ((1.292, 0.014, 0.022, 1.0), (1.256, 0.016, 0.030, 1.0), (1.220, 0.034, 0.024, 0.75), (1.186, 0.056, 0.014, 0.35))
    for i, (z, x1, up, end) in enumerate(rows):
        for s in (1, -1):
            cut = 0.022 if (i, s) == (2, -1) else 0.0                                              # one of them has snapped
            q = np.array([(s * 0.110, -0.050, z + 0.012), (s * (0.096 + cut * 0.1), -0.085, z), (s * (0.060 + cut * 0.7), -0.110, z - 0.004 + up * 0.35), (s * (x1 + cut), -0.112, z + up)], F)
            q = project(f, spline(q, 9), 6, 1.0, 0.03)
            r = np.interp(np.linspace(0, 1, 9), [0, 0.5, 0.9, 1], [0.8, 1.0, 0.85, end * 0.8 + 0.15])
            out += rod(q, ellipse(0.0060, 0.0100, 6), gradient(f, q), r[:, None], BONE, w, 'bone')
    q = project(f, np.array([(0, -0.12, z) for z in np.linspace(1.375, 1.272, 7)], F), 6, 1.0, 0.03)
    out += rod(q, ellipse(0.0150, 0.0060, 6), (0, -1, 0), np.array([1, 1, 0.95, 0.9, 0.8, 0.55, 0.2])[:, None], BONE, w, 'bone')
    z = np.linspace(-1, 1, 9)
    c = v(0.002, -0.060, 1.226)
    lump = np.sqrt(np.maximum(1 - z * z, 0.01)) * (1 + 0.10 * np.sin(np.arange(9) * 2.4))
    out += rod(np.stack([0 * z + c[0], 0 * z + c[1], c[2] + z * 0.030], 1), ellipse(0.027, 0.022, 9), (0, -1, 0), lump[:, None], GLOW, w, 'ember')
    return out


# ------------------------------------------------------------------------------- skull and helm
def skull(P):
    L = lambda p: fold(P.head_local(p))

    def f(p):
        q = L(p)
        x, y, z = q.T
        d = ellipsoid(q, (0, -0.020, 0.036), (0.0735, 0.0930, 0.0810))
        d = smin(d, ellipsoid(q, (0, 0.030, 0.026), (0.055, 0.054, 0.046)), 0.025)
        d = smin(d, ellipsoid(q, (0, 0.030, -0.034), (0.050, 0.046, 0.058)), 0.020)                                                             # the block the features are cut from
        d = smin(d, ellipsoid(q, (0, 0.050, -0.052), (0.0310, 0.0350, 0.0260)), 0.014)                                                        # upper jaw
        d = smin(d, chain(q, [(0.003, 0.0830, 0.0120), (0.024, 0.0815, 0.0190), (0.050, 0.0590, 0.0120), (0.060, 0.040, 0.004)], [0.0060, 0.0080, 0.0075, 0.0060], 0.004), 0.012)   # brow
        d = smin(d, chain(q, [(0.067, -0.004, -0.018), (0.060, 0.032, -0.020), (0.046, 0.058, -0.026), (0.026, 0.074, -0.036)], [0.0050, 0.0075, 0.0100, 0.0070], 0.005), 0.014)  # cheekbone
        jaw = chain(q, [(0.056, -0.008, -0.026), (0.053, 0.000, -0.078), (0.028, 0.056, -0.103), (0, 0.073, -0.107)], [0.0085, 0.0105, 0.0130, 0.0135], 0.008)
        d = smin(d, jaw, 0.008)
        d = smax(d, -ellipsoid(q, (0.0295, 0.0840, -0.0050), (0.0200, 0.0480, 0.0175)), 0.004)                                                # orbits
        d = smax(d, -chain(q, [(0.0005, 0.0860, -0.015), (0.0055, 0.0860, -0.040)], [0.0040, 0.0105], 0), 0.002)                               # nose
        d = smax(d, -ellipsoid(q, (0.061, 0.036, -0.057), (0.0190, 0.0360, 0.0220)), 0.010)                                                  # under the cheekbone
        return smax(d, 0.0110 - length((q - v(0, 0.074, -0.0785)) * v(0.28, 0.60, 1.0)), 0.003)                                               # room for the teeth
    out = plate(P, f, lambda p: np.full(len(p), -0.05, F), (-0.11, -0.13, 1.53), (0.11, 0.14, 1.83), 15000, 0.0030, kind=BONE, w=lambda p: rigging.rigid(len(p), 'head'), name='skull')
    for z0, z1, n in ((-0.0640, -0.0785, 10), (-0.0935, -0.0795, 10)):                                   # teeth, one by one
        for a in np.linspace(-1.12, 1.12, n):
            c = P.head_world([[0.0325 * np.sin(a), 0.044 + 0.0400 * np.cos(a), z] for z in (z0, z1)])
            out += rod(c, ellipse(0.0037, 0.0030, 5, 0.7), (np.sin(a), -np.cos(a), 0), np.array([[1.0], [0.82]]), BONE, 'head', 'teeth')
    for s in (1, -1):
        c = P.head_world([[s * 0.0285, 0.0500, -0.0050]])[0]
        z = np.linspace(-1, 1, 5)
        out += rod(np.stack([0 * z + c[0], 0 * z + c[1], c[2] + z * 0.0052], 1), ellipse(0.0052, 0.0052, 6), (0, -1, 0), np.sqrt(np.maximum(1 - z * z, 0.02))[:, None], GLOW, 'head', 'ember')
    return out


def helm(P):
    bone = lambda p: rigging.rigid(len(p), 'head')
    L = lambda p: fold(P.head_local(p))

    def bowl(p):                                                                                      # a bowl that turns out into a broad tail
        x, y, z = L(p).T
        k = ss(0.030, -0.085, z)
        rx, ry = 0.0900 + 0.040 * k ** 1.5, 0.1130 + (0.020 + 0.040 * ss(0.02, -0.06, y)) * k ** 1.5
        up = np.maximum(z - 0.030, 0) / 0.1300
        d = (np.sqrt((x / rx) ** 2 + ((y + 0.014) / ry) ** 2 + up ** 2) - 1) * 0.090
        ridge = 0.0065 * np.exp(-(x / 0.0075) ** 2) * ss(0.02, 0.09, z)
        dent = 0.0050 * np.exp(-((x - 0.060) ** 2 + (y - 0.030) ** 2 + (z - 0.080) ** 2) / 0.020 ** 2) * (p[:, 0] > 0)
        return d - ridge + dent + 0.0010 * vnoise(p * 40, 2)

    def m(p):
        x, y, z = L(p).T
        low = np.where(y > -0.01, at(y, [-0.01, 0.045, 0.080], [-0.080, -0.052, 0.030]), -0.080) + 0.004 * vnoise(p * 45, 3) - z
        face = np.where(y > 0.0, (1 - np.hypot(x / 0.0790, np.maximum(z + 0.02, 0) / 0.0660)) * 0.06, -1)
        return np.maximum(low, face)
    out = plate(P, bowl, m, (-0.17, -0.17, 1.58), (0.17, 0.21, 1.88), 4200, 0.0052, w=bone, thick=0.005, hem=0.008, name='helm')
    band = lambda p: bowl(p) - 0.0030                                                                # riveted band round the bowl
    out += plate(P, band, lambda p: np.maximum(np.abs(L(p)[:, 2] - 0.034) - 0.0095, m(p)), (-0.17, -0.17, 1.68), (0.17, 0.21, 1.76), 900, 0.0050, w=bone, thick=0.003, hem=0.003, name='helm')

    def bill(p):                                                                                      # the peak over the face, folded along the middle
        x, y, z = L(p).T
        return (z - (0.050 + 0.34 * (y - 0.085) - 0.34 * x)) * 0.90

    def bm(p):
        x, y, z = L(p).T
        return np.maximum(np.maximum(y - 0.166 + 0.95 * x, 0.012 - y), 0.004 - bowl(p) - 0.006)
    out += plate(P, bill, bm, (-0.13, -0.19, 1.66), (0.13, 0.01, 1.80), 900, 0.0046, w=bone, thick=0.005, hem=0.006, name='helm')
    out += both(rivets(lambda p: band(p) - 0.0005, P.head_world(np.array([(0.090, 0.004, 0.034), (0.080, -0.070, 0.034), (0.030, -0.125, 0.034)], F)), bone))
    return out


# ------------------------------------------------------------------------------- steel
def cuirass(P):
    w = chest_w(P)

    def f(p):
        x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
        d = smin(P.torso(p) - 0.0115, ellipsoid(p, (0, 0.0, 1.300), (0.156, 0.132, 0.215)), 0.040)
        keel = 0.0070 * np.exp(-(x / 0.022) ** 2) * (y < 0) * ss(1.45, 1.38, z)
        dents = 0.0070 * np.exp(-length((p - v(0.082, -0.115, 1.345)) / 0.030) ** 2) + 0.0060 * np.exp(-length((p - v(-0.090, -0.105, 1.265)) / 0.026) ** 2) + 0.0060 * np.exp(-length((p - v(0.050, 0.125, 1.300)) / 0.034) ** 2)
        return d - keel + dents + 0.0014 * vnoise(p * 32, 8) - 0.0030 * ss(1.225, 1.195, z)

    def m(p):
        x, a, y, z = p[:, 0], np.abs(p[:, 0]), p[:, 1], p[:, 2]
        front = y < 0
        neck = z - np.where(front, 1.418 + 2.6 * np.maximum(a - 0.045, 0) ** 1.3, 1.462)
        hole = (1 - np.hypot((a - 0.226) / 0.088, (z - 1.390) / 0.130)) * 0.09
        jag = 0.012 * vnoise(p * 48, 15) + 0.009 * vnoise(p * 110, 16)
        t = np.clip(1 - np.abs(x + 0.012) / 0.092, 0, 1)
        low = np.where(front, 1.268 - 0.46 * a + 0.075 * t ** 0.65 + jag * ss(0.12, 0.08, a), 1.188 + 0.10 * a)
        return np.maximum(np.maximum(neck, hole), np.maximum(low - z, a - 0.172))
    out = plate(P, f, m, (-0.22, -0.18, 1.14), (0.22, 0.18, 1.52), 5000, 0.0056, w=w, thick=0.006, hem=0.009, orn=0.0, name='cuirass')
    g = lambda p: f(p) - 0.0030                                                                       # straps: one across the breast, two crossed behind
    up = lambda q: gradient(f, q)
    for pts in ([(-0.118, -0.045, 1.470), (-0.075, -0.115, 1.400), (0.010, -0.140, 1.310), (0.100, -0.105, 1.228), (0.150, -0.030, 1.200)],
                [(-0.118, 0.030, 1.470), (-0.060, 0.130, 1.390), (0.030, 0.140, 1.300), (0.105, 0.105, 1.225), (0.150, 0.030, 1.200)],
                [(0.118, 0.030, 1.470), (0.060, 0.130, 1.390), (-0.030, 0.140, 1.300), (-0.105, 0.105, 1.225), (-0.150, 0.030, 1.200)]):
        q = project(g, spline(np.array(pts, F), 14), 8, 1.0, 0.03)
        lift = 0.004 if pts[0][0] > 0 else 0.0
        out += rod(q + up(q) * lift, ellipse(0.0150, 0.0028, 4, 0.5), up(q), np.ones((14, 1)), LEATHER, w, 'strap')
    c = project(g, np.array([(-0.062, -0.13, 1.386)], F), 8, 1.0, 0.03)
    n = up(c)[0]
    t = np.array([0.66, 0, -0.75], F)
    t = t - n * (t @ n)
    t /= np.linalg.norm(t)
    b, c = np.cross(n, t), c[0] + n * 0.004
    k = np.array([t * 0.020 + b * 0.022, -t * 0.020 + b * 0.022, -t * 0.020 - b * 0.022, t * 0.020 - b * 0.022, t * 0.020 + b * 0.022], F)
    out += rod(c + k, ellipse(0.0032, 0.0032, 5), n, np.ones((5, 1)), STEEL, w, 'buckle')
    out += rod([c - t * 0.020, c + n * 0.003, c + t * 0.022], ellipse(0.0024, 0.0024, 5), n, np.ones((3, 1)), STEEL, w, 'buckle')
    out += rivets(lambda p: f(p) - 0.0005, [(s * x, -0.12, z) for s in (1, -1) for x, z in ((0.120, 1.440), (0.143, 1.230))], w)
    return out


def shoulder(P):
    """A cop and four lames down his sword arm, with a guard standing up beside the neck."""
    S, d, o = P.S, P.arm_dir, P.hand_out
    um = lambda p: (p - S) @ d
    out = []

    def w(share):
        def g(p):
            r = np.zeros((len(p), len(rigging.BONES)), F)
            k = share * ss(-0.03, 0.06, um(p))
            r[:, rigging.ID['chest']], r[:, rigging.ID['upperL']] = 1 - k, k
            return r
        return g
    lim = (S - v(0.14, 0.14, 0.24), S + v(0.24, 0.14, 0.15))
    cop = lambda p: smin(ellipsoid(p, S + v(0.004, 0, 0.004), (0.088, 0.096, 0.078)), P.torso(p) - 0.022, 0.02) + 0.0012 * vnoise(p * 40, 4)
    out += plate(P, cop, lambda p: np.maximum(np.maximum(um(p) - 0.052, 0.105 - p[:, 0]), 0.0 - (p - S) @ o - 0.004), *lim, 1300, 0.0056, w=w(0.55), thick=0.006, name='pauldron')
    for i in range(4):
        a = 0.036 + 0.033 * i

        def f(p, i=i, a=a):
            q = p - S
            r = np.hypot((q @ P.hand_fwd) / 1.05, q @ o - 0.002 * i)
            return r - (0.0830 - 0.0045 * i + 0.24 * (um(p) - a)) + 0.0010 * vnoise(p * 44, i)
        m = lambda p, a=a: np.maximum(np.maximum(a - um(p), um(p) - a - 0.047 + 0.12 * np.abs((p - S) @ P.hand_fwd)), 0.004 - (p - S) @ o)
        out += plate(P, f, m, *lim, 760, 0.0056, w=w(0.75 + 0.08 * i), thick=0.005, hem=0.007, name='pauldron')
    guard = lambda p: smin(length((p - v(0.128, 0, 1.50)) * v(1, 0.30, 0.0)) - 0.0, np.full(len(p), 9.0, F), 0.001) - 0.0035
    m = lambda p: np.maximum(np.maximum(1.462 - p[:, 2], p[:, 2] - 1.545 + 0.35 * np.abs(p[:, 1] - 0.03)), np.abs(p[:, 1] - 0.010) - 0.072)
    out += plate(P, guard, m, (0.09, -0.10, 1.44), (0.17, 0.12, 1.57), 420, 0.0050, w=w(0.0), thick=0.004, name='pauldron')
    out += rivets(lambda p: cop(p) - 0.0005, [S + d * 0.030 + o * 0.08 + v(0, y, 0) for y in (-0.055, 0.055)], w(0.55), 0.0052)
    return right(out)


def limbs(P):
    S, E, d, o = P.S, P.E, P.arm_dir, P.hand_out
    um = lambda p: (p - E) @ d
    side = lambda p: np.abs((p - E) @ P.hand_fwd)
    c = (E + P.W) / 2
    turn = lambda p: np.arctan2((p - E) @ o, (p - E) @ P.hand_fwd)
    bound = lambda p: P.arm(p) - 0.0050 - 0.0028 * np.abs(np.sin(um(p) * np.pi / 0.026 + 0.5 * turn(p) + 0.8 * vnoise(p * 22, 6)))
    rag = both(plate(P, bound, lambda p: np.maximum(0.052 + 0.012 * vnoise(p * 30, 9) - um(p), um(p) - 0.232), c - 0.17, c + 0.17, 1500, 0.0056, kind=LINEN, thick=0.004, name='wrap'))

    def vam(p):
        return smax(P.arm(p) - 0.0170 - 0.010 * ss(0.10, 0.02, um(p)) - 0.010 * ss(0.205, 0.250, um(p)), side(p) * 0.80 + ((p - E) @ o) * 0.60 - 0.060, 0.006)
    m = lambda p: np.maximum(np.maximum(0.018 - 0.0 - um(p) - 0.5 * np.maximum((p - E) @ o - 0.02, 0), um(p) - 0.246 + 0.2 * side(p)), 0.004 - (p - E) @ o)
    out = rag + right(plate(P, vam, m, c - 0.18, c + 0.18, 1500, 0.0052, w=lambda p: rigging.body_weights(P, np.where(um(p)[:, None] < 0.055, E + d * 0.055, p).astype(F)), thick=0.005, name='vambrace'))
    bw = lambda p: rigging.body_weights(P, p)
    under = lambda p: np.minimum(P.arm(p) - 0.0080, vam(p) + 0.004)
    for u in (0.075, 0.190):
        out += right([q for q in strap(under, E + d * u, d, -o, 0.0085, bw) if q.kind == LEATHER])

    x = P.J['thighL'][0]
    rel = lambda p: np.arctan2(p[:, 0] - x, -p[:, 1])
    shin = lambda p: P.leg(p) - 0.0050 - 0.0030 * np.abs(np.sin(p[:, 2] * np.pi / 0.031 + 0.5 * rel(p) + 0.8 * vnoise(p * 18, 2)))
    out += both(plate(P, shin, lambda p: np.maximum(0.140 - p[:, 2], p[:, 2] - 0.420 - 0.016 * vnoise(p * 26, 3)), (0.0, -0.14, 0.12), (0.20, 0.12, 0.46), 1500, 0.0064, kind=LINEN, thick=0.004, name='wrap'))
    for z in (0.385, 0.290, 0.215):
        out += both([q for q in strap(lambda p: shin(p) - 0.002, v(x, 0, z), v(0, 0.08, 1), v(1, 0.2, 0), 0.0095, bw) if q.kind == LEATHER])

    def greave(p):
        e = P.leg(p) - 0.0160 - 0.006 * ss(0.24, 0.17, p[:, 2])
        return smax(e, np.abs(p[:, 0] - x) * 0.72 - p[:, 1] * 0.69 - 0.063, 0.006)
    out += right(plate(P, greave, lambda p: np.maximum(np.maximum(0.172 - p[:, 2], p[:, 2] - 0.462), p[:, 1] - 0.006), (0.0, -0.15, 0.14), (0.20, 0.06, 0.49), 1300, 0.0056, thick=0.005, name='greave'))
    knee = lambda p: smax(ellipsoid(p, (x, -0.022, 0.510), (0.066, 0.070, 0.074)), np.abs(p[:, 0] - x) * 0.66 - (p[:, 1] + 0.03) * 0.75 - 0.047, 0.005)
    out += right(plate(P, knee, lambda p: p[:, 1] + 0.018 + 0.30 * np.abs(p[:, 2] - 0.510), (0.0, -0.13, 0.41), (0.19, 0.05, 0.61), 800, 0.0052, name='greave'))
    wing = lambda p: length((p - v(x + 0.066, -0.010, 0.505)) * v(1, 0.18, 0.10)) - 0.004
    out += right(plate(P, wing, lambda p: (np.hypot((p[:, 1] + 0.008) / 0.040, (p[:, 2] - 0.505) / 0.050) - 1) * 0.04, (x + 0.04, -0.07, 0.43), (x + 0.10, 0.05, 0.58), 260, 0.0050, w=lambda p: rigging.body_weights(P, np.tile(v(x, 0, 0.505), (len(p), 1))), name='greave'))
    return out


# ------------------------------------------------------------------------------- cloth and leather
SKIRT = ([0.30, 0.55, 0.75, 0.90, 1.00, 1.06], [0.218, 0.202, 0.188, 0.175, 0.149, 0.124], [0.182, 0.174, 0.163, 0.143, 0.111, 0.087], [0.016, 0.014, 0.012, 0.010, 0.006, 0.002])


def cloth(P):
    wf = lambda p: outfit.skirt_weights(P, p)
    th = lambda p: np.arctan2(p[:, 0], -(p[:, 1] - 0.012))
    ring = lambda a: np.stack([np.cos(a), np.sin(a), 0 * a], 1)

    def hang(p, off, seed):
        a, z = th(p), p[:, 2]
        g = ss(1.00, 0.60, z)
        return cone(p, *SKIRT) - off - g * (0.0145 * np.sin(a * 10 + seed + 0.7 * np.sin(z * 6)) + 0.0050 * np.sin(a * 23 + 1.7 * seed)) - 0.0025 * np.sin(a * 38) * ss(0.95, 1.02, z)

    def torn(p, seed, k):                                                                             # long tongues between long tears
        c = ring(th(p))
        return k * (np.abs(vnoise(c * 9, seed)) ** 0.8 + 0.55 * np.abs(vnoise(c * 27, seed + 1))) + 0.012 * vnoise(c * 70 + p * 8, seed + 2)

    def skirt(p):
        a, z = th(p), p[:, 2]
        low = at(a, [-np.pi, -2.4, -1.3, -0.5, 0.5, 1.0, 1.5, 2.4, np.pi], [0.395, 0.430, 0.500, 0.545, 0.560, 0.640, 0.540, 0.440, 0.395]) + torn(p, 21, 0.105)
        slit = np.where(a > 0, 0.012 * ss(0.80, 0.56, z) - np.abs(a - 0.98 - 0.12 * np.sin(z * 14)) * 0.19, -1)   # open over the bare knee
        hole = np.maximum(0.013 - length((p - v(0.090, 0.17, 0.560)) * v(1, 0.05, 0.60)), 0.010 - length((p - v(-0.120, 0.16, 0.620)) * v(1, 0.05, 0.55)))
        return np.maximum(np.maximum(np.maximum(z - 1.036, low - z), (0.33 - np.abs(a)) * 0.19), np.maximum(slit, hole))

    def strip(p):
        x = np.stack([p[:, 0], 0 * p[:, 0], p[:, 2] * 0.10], 1)
        low = 0.330 + 0.9 * np.maximum(-p[:, 0] - 0.010, 0) + 0.15 * np.abs(vnoise(x * 48, 3)) ** 0.8 + 0.030 * np.abs(vnoise(x * 110, 4))
        side = np.abs(p[:, 0]) - 0.068 - 0.022 * ss(1.0, 0.5, p[:, 2]) - 0.004 * vnoise(p * 34, 5) + 9 * (p[:, 1] > 0)
        return np.maximum(np.maximum(p[:, 2] - 1.032, low - p[:, 2]), side)
    lim = ((-0.27, -0.24, 0.27), (0.27, 0.25, 1.09))
    out = plate(P, lambda p: hang(p, 0.0, 4), skirt, *lim, 5600, 0.0082, kind=CLOTH, w=wf, thick=0.004, hem=0.004, name='skirt')
    front = lambda p: hang(p, 0.0135, 4) - ss(0.98, 0.70, p[:, 2]) * 0.0060 * np.sin(p[:, 0] * 105 + 0.6 * np.sin(p[:, 2] * 7))
    out += plate(P, front, strip, *lim, 2000, 0.0074, kind=CRIMSON, w=wf, thick=0.004, hem=0.004, name='skirt')
    return out


def belts(P):
    bw = lambda p: rigging.body_weights(P, p, legs=False)
    wf = lambda p: outfit.skirt_weights(P, p)
    a = np.linspace(0, 2 * np.pi, 28, endpoint=False)
    out = []

    def on(a, z, e):
        g = 1.04
        return np.stack([np.sin(a) * (at(z, *SKIRT[:2]) * g + e), -np.cos(a) * (at(z, SKIRT[0], SKIRT[2]) * g + e) + at(z, SKIRT[0], SKIRT[3]), z], 1)

    def loop(z, e, sec):
        q = tube(on(a, z, e), sec, (0, 0, 1), 'armor', (1, 1, 1), closed=True)
        q.w = bw(q.p)
        out.extend(tag([q], LEATHER, None, 0, 'belt'))
    loop(1.030 + 0.004 * np.sin(a * 2 + 1), 0.006, ellipse(0.0040, 0.0190, 6, 0.45))
    loop(0.982 - 0.034 * np.sin(a + 0.1) - 0.010 * np.sin(a) ** 2, 0.010, ellipse(0.0038, 0.0165, 6, 0.45))
    loop(0.980 + 0.036 * np.sin(a - 0.1) - 0.010 * np.sin(a) ** 2, 0.016, ellipse(0.0038, 0.0165, 6, 0.45))
    b = on(np.array([-0.06]), np.array([0.984]), 0.025)[0]
    fr = b + np.array([(-0.026, 0, -0.024), (-0.026, 0, 0.024), (0.026, 0, 0.024), (0.026, 0, -0.024), (-0.026, 0, -0.024)], F)
    for i in range(4):
        out += rod([fr[i], (fr[i] + fr[i + 1]) / 2, fr[i + 1]], ellipse(0.0042, 0.0042, 5), (0, 1, 0), np.ones((3, 1)), STEEL, bw, 'buckle')
    out += rod([b - v(0.026, 0, 0), b - v(0, 0.004, 0), b + v(0.030, 0.001, 0)], ellipse(0.0030, 0.0030, 5), (0, 1, 0), np.ones((3, 1)), STEEL, bw, 'buckle')
    for x, z1 in ((-0.082, 0.690), (0.094, 0.735)):                                                   # loose ends
        z = np.linspace(0.995, z1, 11)
        ang = np.arcsin(np.clip(x / (at(z, *SKIRT[:2]) + 0.02), -1, 1))
        q = on(ang, z, 0.018 + 0.005 * np.sin(z * 30))
        out += rod(q, ellipse(0.0140, 0.0028, 6, 0.5), (0, -1, 0), np.interp(np.linspace(0, 1, 11), [0, 0.9, 1], [1, 1, 0.45])[:, None], LEATHER, wf, 'belt')
    return out


def boots(P):
    x = P.J['thighL'][0]
    f0 = outfit.boot_field(P, False)
    f = lambda p: f0(p) - 0.0075 - 0.0070 * ss(0.120, 0.185, p[:, 2])
    lo, hi = (0.0, -0.225, -0.01), (0.20, 0.13, 0.24)
    out = plate(P, f, lambda p: p[:, 2] - 0.186 - 0.10 * p[:, 1] - 0.006 * vnoise(p * 30, 2), lo, hi, 1700, 0.0062, kind=LEATHER, thick=0.007, name='boot')
    sole = lambda p: smax(smax(f0(p) - 0.0140, p[:, 2] - 0.020, 0.002), 0.001 - p[:, 2], 0.002)
    out += plate(P, sole, lambda p: np.full(len(p), -0.05, F), lo, (0.20, 0.13, 0.05), 420, 0.0062, kind=LEATHER, name='boot')
    out += [q for q in strap(f, v(x, 0.0, 0.108), v(0, 0.55, 1), v(1, 0, 0), 0.0085, lambda p: rigging.body_weights(P, p)) if q.kind == LEATHER]
    return both(out)


def sword(P):
    """A plain issued blade, notched and burnt; hilt in his fist, point 0.98 m above it as the game expects."""
    from eclipse_armor import Part, tris_of
    from meshkit import grid_faces, outward
    y = np.concatenate([np.linspace(0.105, 0.86, 22), [0.90, 0.94, 0.98]]).astype(F)
    n = len(y)
    half = np.interp(y, [0.1, 0.30, 0.80, 0.90, 0.98], [0.0290, 0.0275, 0.0235, 0.0180, 0.0006])
    rng = np.random.default_rng(4)
    bite = lambda s: np.where(rng.random(n) < s, rng.uniform(0.10, 0.42, n), 0) * (y < 0.88) * (y > 0.16)
    L, R = half * (1 - bite(0.22)), half * (1 - bite(0.34))
    t = np.interp(y, [0.1, 0.8, 0.98], [0.0056, 0.0040, 0.0010])
    p = np.zeros((n, 6, 3), F)
    for j, (a, b) in enumerate(((1, 0), (0.42, 1), (-0.42, 1), (-1, 0), (-0.42, -1), (0.42, -1))):
        p[:, j] = np.stack([a * np.where(a < 0, L, R), y, b * t], 1)
    p = p.reshape(-1, 3)
    f = outward(p, tris_of(grid_faces(n, 6, True)))
    flat = p[f].reshape(-1, 3)
    out = tag([Part(flat, np.arange(len(flat)).reshape(-1, 3), 'armor')], STEEL, lambda p: np.abs(p[:, 0] - FAR) - np.interp(p[:, 1], y, np.minimum(L, R)).astype(F), 0.0, 'sword')

    def bar(path, sec, up, sc, kind):
        out.extend(tag([tube(np.asarray(path, F), sec, up, 'armor', (1, 1, 1), scale=np.asarray(sc, F))], kind, None, 0, 'sword'))
    s = np.linspace(-1, 1, 9)
    bar(np.stack([s * 0.105, 0.098 + 0.014 * s ** 2, 0 * s], 1), ellipse(0.0100, 0.0125, 6, 0.8), (0, 0, 1), (0.82 + 0.35 * s ** 4)[:, None], STEEL)
    g = np.linspace(-0.105, 0.088, 26)
    bar(np.stack([0 * g, g, 0 * g], 1), ellipse(0.0150, 0.0125, 7), (0, 0, 1), (1 + 0.07 * np.sin(g * 420))[:, None], LEATHER)
    g = np.linspace(-0.100, -0.150, 7)
    bar(np.stack([0 * g, g, 0 * g], 1), ellipse(0.0235, 0.0150, 8), (0, 0, 1), np.array([0.5, 0.85, 1, 1.02, 0.95, 0.7, 0.15])[:, None], STEEL)
    c = P.W * v(-1, 1, 1) + P.arm_dir * v(-1, 1, 1) * 0.074
    d = P.arm_dir * v(-1, 1, 1)
    for q in out:
        l = q.p.copy()
        q.p = (c + l[:, :1] * d + l[:, 1:2] * P.hand_fwd + l[:, 2:] * np.cross(d, P.hand_fwd)).astype(F)
        q.f = outward(q.p, q.f)
        q.rest = (l + v(FAR, 0, 0)).astype(F)
        q.w, q.n = rigging.rigid(len(l), 'weaponR'), None
    return out


def build(P, spec, only=None):
    A.DETAIL = 0.17                                                                                   # there are a dozen of them on the field
    makers = {'body': body, 'ribs': ribs, 'skull': skull, 'helm': helm, 'cuirass': cuirass, 'shoulder': shoulder, 'limbs': limbs, 'cloth': cloth, 'belts': belts, 'boots': boots, 'sword': sword}
    parts = [q for k, f in makers.items() if not only or k in only for q in f(P)]
    for q in parts:
        q.mat, q.tag = 'armor', q.label or 'x'
        if q.label in ('buckle', 'rivet') and q.mask is None:
            q.mask = lambda p: np.full(len(p), -0.0036, F)
        if q.w is None:
            q.w = rigging.body_weights(P, q.p)
        if q.tag == 'boot':
            q.rest, s = q.p.copy(), np.sign(q.p[:, 0].mean())
            c, t, x = np.cos(0.22), np.sin(0.22) * s, v(P.J['footL'][0] * s, 0, 0)
            k = q.p - x
            q.p, q.n = (np.stack([k[:, 0] * c - k[:, 1] * t, k[:, 1] * c + k[:, 0] * t, k[:, 2]], 1) + x).astype(F), None
    return parts
