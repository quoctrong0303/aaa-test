"""The fallen knight, modelled after his approved concept sheet (front, left side, back).

Battered grey plate over mail, a torn cowl and tabard, a horned helm with the left horn snapped.
Same method as eclipse_armor.py, whose helpers, gauntlets and sword are reused.
"""
import numpy as np

import eclipse_armor as A
import rigging
import outfit
from eclipse_armor import CLOTH, CRIMSON, GLOW, HORN, LEATHER, MAIL, STEEL, _mix, both, fold, garment, plate, rod, tag
from meshkit import ellipse, spline, tube
from sdf import F, capsule, chain, ellipsoid, gradient, length, project, smax, smin, smoothstep as ss, v, vnoise

SPEC = {
    'seed': 7, 'body': {'sex': 'male', 'height': 1.94, 'muscle': 0.95, 'age': 'adult'},
    'proportions': {'head': 0.94, 'neck': 0.78, 'shoulders': 1.14, 'chest': 1.07, 'waist': 1.12, 'hips': 0.92, 'torso_length': 1.0, 'arm_length': 1.03, 'arm_girth': 1.16, 'hands': 1.16, 'leg_length': 1.06, 'leg_girth': 1.12, 'feet': 1.10},
    'face': {'eye_open': 1, 'eye_tilt': 0.05, 'mouth': 1, 'lips': 1, 'ears': 'human', 'skin': 'cf9a7e', 'eyes': 'cc2222'}, 'hair': {'style': 'none', 'color': '000000'},
    'outfit': {'kind': 'armor', 'armor': True, 'main': '1a181c', 'accent': '6d1220', 'metal': '4a4852', 'trim': '4a4852', 'leather': '3a2820', 'glow': 'ff2020', 'cape': True}, 'weapon': {'kind': 'none'},
}

LOOK = {
    'plate': (0.094, 0.095, 0.104), 'worn': (0.44, 0.43, 0.41), 'dirt': (0.066, 0.034, 0.020), 'rough': 0.36, 'grime': 1.0, 'scratch': 0.14, 'thread': 0.35, 'grain': 0.35, 'cloud': 0.45, 'form': 0.85, 'ink': 0.80, 'rust': 0.45, 'lamp': 0.42, 'mud': (0.018, 0.011, 0.007),
    'cloth': (0.044, 0.038, 0.034), 'crimson': (0.100, 0.011, 0.011), 'horn': (0.055, 0.041, 0.031), 'leather': (0.056, 0.032, 0.021),
    'wounds': (), 'horn_ring': 0.10,
    # the blow that felled him, drawn as on the sheet: (x, z) of each stroke on the breastplate, and its half width
    'scars': (((0.048, 1.318), (0.022, 1.345), (-0.014, 1.366), 0.0042), ((0.048, 1.318), (0.066, 1.345), (0.090, 1.372), 0.0048),
              ((0.048, 1.318), (0.014, 1.268), (-0.012, 1.235), (-0.040, 1.178), 0.0050), ((0.048, 1.318), (0.078, 1.290), (0.108, 1.243), 0.0043)),
}
RES = {'helm': 1.5, 'visor': 1.5, 'face': 1.6, 'cuirass': 1.35, 'belly': 1.1, 'pauldron': 1.15, 'buckle': 1.3, 'cowl': 0.8, 'skirt': 0.65, 'x': 0.7, 'boot': 0.8, 'hand': 0.9, 'greave': 1.0}


def hip_angle(p):
    return np.abs(np.arctan2(p[:, 0], -(p[:, 1] - 0.012)))


def cone(p):
    """The volume cloth and side guards hang from: slimmer than the stock one, and set back a little."""
    r = np.interp(p[:, 2], [0.30, 0.60, 0.75, 0.90, 1.00, 1.10], [0.188, 0.169, 0.165, 0.163, 0.159, 0.150]).astype(F)
    return (np.hypot(p[:, 0] / 1.10, p[:, 1] - 0.012) - r) * 0.94


def rivets(f, pts, w, r=0.0042):
    """Small domed heads sitting on the surface f."""
    out = []
    q = project(f, np.asarray(pts, F), 10, 1.0, 0.03)
    for c, n in zip(q, gradient(f, q)):
        n = n / np.linalg.norm(n)
        up = v(0, 0, 1) if abs(n[2]) < 0.8 else v(1, 0, 0)
        out += rod(c + n * np.array([[-0.001], [0.0016], [0.0030]], F), ellipse(r, r, 6), up, np.array([[1.0], [0.85], [0.25]]), STEEL, w, 'rivet')
    return out


def strap(f, c, axis, a, half, w, lift=0.003, n=18):
    """A leather band pulled round the limb f at c, square to `axis`; `a` leads to its buckle."""
    axis = axis / np.linalg.norm(axis)
    a = a - axis * (a @ axis)
    a = a / np.linalg.norm(a)
    b = np.cross(axis, a)
    t = np.linspace(0, 2 * np.pi, n, endpoint=False)[:, None]
    ring = (c + (np.cos(t) * a + np.sin(t) * b) * 0.075).astype(F)
    g = lambda p: f(p) - lift
    for _ in range(4):                                             # slide inwards without leaving the plane
        k = gradient(g, ring)
        k = k - axis * (k @ axis)[:, None]
        ring = ring - k * (g(ring) / np.maximum(length(k), 0.4) ** 2)[:, None].clip(-0.03, 0.03)
    q = tube(ring, ellipse(0.0022, half, 4, 0.5), axis, 'armor', (1, 1, 1), closed=True)
    q.w = w(q.p)
    out = tag([q], LEATHER, None, 0, 'strap')
    m = ring[0] + a * 0.003
    k = half * 1.35
    out += rod([m - b * k + axis * k, m + b * k + axis * k, m + b * k - axis * k, m - b * k - axis * k, m - b * k + axis * k], ellipse(0.0022, 0.0022, 4), a, np.ones((5, 1)), STEEL, w, 'strap')
    return out


# ------------------------------------------------------------------------------- torso
def cuirass(P):
    side = lambda p: np.where(p[:, 1] < 0.0, 1.0, 0.0)

    def f(p):
        q = fold(p)
        x, y, z = q[:, 0], p[:, 1], p[:, 2]
        d = P.torso(p) - 0.034
        d = smin(d, ellipsoid(q, (0.074, -0.090, 1.320), (0.100, 0.062, 0.110)), 0.03)
        d = smin(d, ellipsoid(q, (0.082, 0.082, 1.330), (0.084, 0.050, 0.095)), 0.03)                 # shoulder blades
        up = x * 0.36 - y * 0.915 + 0.20 * (z - 1.290 - 0.22 * x) - 0.151                                        # upper and lower breast planes meet in a crease
        lo = x * 0.36 - y * 0.915 - 0.17 * (z - 1.290 - 0.22 * x) - 0.151
        d = smax(d, np.maximum(up, lo), 0.004)
        d = smax(d, x * 0.80 - y * 0.42 + 0.30 * (z - 1.36) - 0.199, 0.010)
        d = smax(d, x * 0.97 - 0.16 * (z - 1.20) - 0.166, 0.008)
        d = smax(d, x * 0.30 + y * 0.93 - 0.140, 0.006)                                               # a ridge down the back
        return d

    def m(p):
        x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
        neck = z - 1.462 + 0.5 * np.maximum(0.088 - x, 0) * side(p)
        front = 1.150 + np.interp(x, [0, 0.060, 0.090, 0.150, 0.200], [0, 0.046, 0.032, 0.060, 0.050])
        back = 1.176 + np.interp(x, [0, 0.050, 0.110, 0.160], [0.016, 0.0, 0.026, 0.030])
        low = np.where(y < 0, front, back) - z
        arm = np.where(z > 1.25, x - 0.166 + 0.50 * np.maximum(z - 1.36, 0), -1.0)
        return np.maximum(np.maximum(neck, low), arm)
    out = plate(P, f, m, (-0.25, -0.24, 1.10), (0.25, 0.20, 1.50), 6400, 0.0050, thick=0.007, name='cuirass')

    # the belly: a keeled plate in the middle, two ribs a side tucked behind it
    def belly(p, lift=0.0):
        x, y = np.abs(p[:, 0]), p[:, 1]
        d = P.torso(p) - 0.026 - lift
        d = smax(d, x * 0.34 - y * 0.94 - 0.131 - lift, 0.004)
        d = smax(d, x * 0.97 - 0.10 * (p[:, 2] - 1.20) - 0.158, 0.006)
        return smax(d, x * 0.30 + y * 0.95 - 0.128 - lift, 0.010)

    def mid(p):
        x, z = np.abs(p[:, 0]), p[:, 2]
        return np.maximum(np.maximum(x - 0.062 - 0.20 * (1.20 - z), z - 1.225), np.maximum(0.985 - z, 9 * (np.abs(p[:, 1]) < 0.03) - 1))
    out += plate(P, lambda p: belly(p, 0.0050), mid, (-0.20, -0.22, 0.95), (0.20, 0.19, 1.26), 1500, 0.0050, name='belly')
    for k, (zt, zb) in enumerate(((1.225, 1.112), (1.135, 1.050), (1.070, 0.985))):
        g = lambda p, k=k, zt=zt, zb=zb: belly(p, -0.0002 - 0.0010 * k + 0.003 * ss(zt, zb, p[:, 2]))
        mk = lambda p, zt=zt, zb=zb: np.maximum(np.maximum(p[:, 2] - zt - 0.20 * (np.abs(p[:, 0]) - 0.10), zb + 0.030 - 0.42 * np.maximum(np.abs(p[:, 0]) - 0.055, 0) - p[:, 2]), 0.036 - np.abs(p[:, 0]) - 0.20 * (1.20 - p[:, 2]))
        out += plate(P, g, mk, (-0.22, -0.20, 0.94), (0.22, 0.19, 1.27), 1000, 0.0052, name='belly')
    for s in (1, -1):                                                                                 # buckled at the ribs
        for z in (1.215, 1.075):
            c = project(lambda p: belly(p, 0.010), np.array([(s * 0.150, y, z) for y in np.linspace(-0.060, 0.045, 7)], F), 8, 1.0, 0.03)
            out += rod(c, ellipse(0.0030, 0.0100, 6, 0.5), (0, 0, 1), np.ones((7, 1)), LEATHER, lambda p: rigging.body_weights(P, p, legs=False), 'strap')
    return out


def cowl(P, wide=0.0, short=0.0, tris=11500, lining=MAIL):
    """The torn hood he pushed back: a thick roll at the throat, a rag down the chest, a point behind."""
    ang = lambda p: np.arctan2(p[:, 0], -p[:, 1])
    ring = lambda a: np.stack([np.cos(a), np.sin(a), 0 * a], 1)

    def f(p):
        a = ang(p)
        x, y, z = p.T
        hang = z - 0.50 * np.sqrt((x + 0.012) ** 2 + 0.0006) + 0.10 * y                              # folds sag between the shoulders
        deep = (0.70 + 0.30 * ss(-0.35, 0.35, vnoise(p * v(9, 9, 12), 7))) * (0.30 + 0.70 * ss(1.33, 1.41, z))  # no two folds alike
        folds = deep * ((0.0090 - 0.0040 * ss(0.02, 0.10, y)) * (-1 + 1.6 * np.abs(np.sin(hang * (98 - 26 * ss(0.0, 0.08, y)) + 2.6 * vnoise(p * 6, 6) + 0.8 * np.sin(a + 0.7))) ** 0.8) + 0.0022 * np.sin((z + 0.35 * x) * 190 + 3.0 * vnoise(p * 9, 8)))
        roll = capsule(np.stack([x, y, z + 0.30 * (y - 0.02)], 1), (0, 0.010, 1.445), (0, 0.018, 1.488), 0.112, 0.098)
        return smin(smin(P.torso(p), P.arm(p), 0.06) - 0.050, roll, 0.030) - folds

    def m(p):
        a = ang(p)
        r = np.hypot(p[:, 0] * 0.90, p[:, 1])
        front, back = ss(1.1, 0.0, np.abs(a - 0.10)), ss(1.9, 3.1, np.abs(a))
        c = ring(a)
        reach = 0.170 + wide * ss(0.5, 1.5, np.abs(a)) - 0.024 * ss(0.9, 0.3, np.abs(np.abs(a) - 1.60)) + (0.068 - short) * front + 0.066 * back + 0.012 * vnoise(c * 3.0, 31) + 0.022 * np.abs(vnoise(c * 11, 32)) + 0.006 * vnoise(c * 40, 33)
        rag = ss(0.030, 0.012, np.abs(p[:, 0] + 0.072 + 0.10 * (1.40 - p[:, 2])) + 0.12 * np.maximum(1.33 - p[:, 2], 0)) * (p[:, 1] < 0) * (0.150 + 0.012 * vnoise(p * 60, 34))
        drop = np.maximum(1.475 - p[:, 2], 0) * 0.80
        return np.maximum(np.maximum(r + drop - reach - rag, p[:, 2] - 1.528 - 0.34 * np.maximum(p[:, 1] + 0.06, -0.09) - 0.004 * vnoise(c * 5, 35)), 0.088 - np.hypot(p[:, 0], p[:, 1] - 0.016))
    out = plate(P, f, m, (-0.27, -0.26, 1.18), (0.27, 0.28, 1.60), tris, 0.0050, kind=CLOTH, w=lambda p: _mix(p, 'chest', 'neck', 0.25 * ss(1.47, 1.56, p[:, 2])), thick=0.005, hem=0.004, name='cowl')
    neck = lambda p: capsule(p, (0, 0.000, 1.42), (0, 0.006, 1.62), 0.080, 0.072)
    out += tag(garment(P, neck, lambda p: np.maximum(p[:, 2] - 1.625, 1.45 - p[:, 2]), (-0.11, -0.11, 1.43), (0.11, 0.11, 1.65), 0.0055, 500, 0.004, 'armor', (1, 1, 1), weights=lambda p: _mix(p, 'chest', 'neck', ss(1.46, 1.56, p[:, 2]) * 0.55)), lining)
    return out


# ------------------------------------------------------------------------------ shoulders
def pauldron(P, big):
    """A broad dome with a standing flange by the neck, lames down the arm. big: the thorned left one."""
    S, X, Y, Z = P.S, *np.eye(3, dtype=F)
    d = P.arm_dir
    share = lambda u: (lambda p: _mix(p, 'chest', 'upperL', np.full(len(p), u)))
    C = S + v(0.012, 0.0, -0.002)

    def dome(p):
        q = p - C
        y = np.abs(q[:, 1])
        e = ellipsoid(q * np.where(q[:, 2:] < 0, v(1, 1, 0.22), 1), (0, 0, 0), (0.108, 0.124, 0.108))       # a bell, not a ball
        e = smax(e, y * 0.62 + q[:, 2] * 0.62 + q[:, 0] * 0.30 - 0.103, 0.012)
        e = smax(e, q[:, 2] * 0.84 + q[:, 0] * 0.54 - 0.071, 0.022)                                   # falls away from the neck
        return e - 0.020 * ss(-0.045, -0.105, q[:, 2])                               # the skirt of the plate flares

    def m(p):
        q = p - C
        y = np.abs(q[:, 1])
        low = -(q[:, 2] + 0.104 + 0.30 * q[:, 0]) + 0.55 * np.maximum(0.108 - y, 0)       # lifted over the arm, long in front and behind
        inner = -(q[:, 0] + 0.066 + 0.10 * q[:, 2])
        return np.maximum(np.maximum(low, inner), y - 0.20)
    out = plate(P, dome, m, C - 0.16, C + 0.16, 2300, 0.0050, w=share(0.55), thick=0.007, name='pauldron')
    out += plate(P, lambda p: dome(p) - 0.0050, lambda p: np.maximum(m(p), (p - C)[:, 0] + 0.034 + 0.10 * (p - C)[:, 2]), C - 0.16, C + 0.16, 900, 0.0050, w=share(0.50), thick=0.006, name='pauldron')
    lift = lambda p: dome(p) - 0.0015
    out += rivets(lift, [C + v(x, s * y, z) for s in (1, -1) for x, y, z in ((-0.048, 0.112, -0.035), (0.050, 0.095, -0.040))], share(0.55))

    # the flange that keeps a blade off the neck
    a = np.linspace(-1.25, 1.25, 24)
    path = np.stack([-0.040 - 0.008 * np.cos(a), np.sin(a) * 0.112, np.cos(a) * 0.086 - 0.010], 1).astype(F)
    path = project(dome, C + path, 8, 1.0, 0.04)
    tall = np.interp(np.abs(a), [0, 0.30, 0.9, 1.25], [1.0, 0.86, 0.55, 0.10]) * (0.90 if big else 0.62)
    lean = v(-0.32, 0, 0.947)
    out += rod(path + lean * (0.022 * tall)[:, None], ellipse(0.0075, 0.050, 8, 0.7), lean, np.stack([np.ones(24), tall], 1), STEEL, share(0.40), 'guard')

    # lames down the upper arm, hung from the outside
    R = np.stack([d, Y, P.hand_out], 1)
    for i in range(4):
        u = 0.058 + 0.040 * i
        rr = 0.0780 - 0.0050 * i

        def f(p, u=u, rr=rr):
            q = (p - S) @ R
            e = np.hypot(q[:, 1] * 0.92, q[:, 2] - 0.004) - rr
            e = smax(e, np.abs(q[:, 1]) * 0.60 + q[:, 2] * 0.80 - rr * 0.985, 0.005)                  # keeled along the arm
            return (e - 0.18 * (q[:, 0] - u)) * 0.98

        def mk(p, u=u, i=i):
            q = (p - S) @ R
            y = np.abs(q[:, 1])
            return np.maximum(np.maximum(u - 0.030 - q[:, 0], q[:, 0] - u - 0.028 + 0.16 * y), -(q[:, 2] + 0.046 - 0.006 * i))
        c = S + d * u
        out += plate(P, f, mk, c - 0.14, c + 0.14, 640, 0.0052, w=share((0.75, 0.90, 1, 1)[i]), thick=0.006, name='lame')
    if big:
        for (x, y, z), tip, bend, r in (((0.020, 0.004, 0.066), (0.046, 0.004, 0.172), (0.034, 0, -0.016), 0.0205),
                                        ((0.014, -0.092, 0.026), (0.056, -0.040, 0.098), (0.018, -0.012, -0.014), 0.0175), ((0.076, 0.060, 0.012), (0.074, 0.030, 0.076), (0.020, 0.012, -0.016), 0.0165)):
            b = C + v(x, y, z)
            out += horn(spline([b - v(*tip) * 0.10, b + v(*tip) * 0.5 + v(*bend), b + v(*tip)], 16), r, share(0.55), 'thorn')
    return out


def horn(path, r, w, name, snapped=False, up=(0, 1, 0)):
    """A ringed horn, swollen at the root. A snapped one ends in splinters."""
    n = len(path)
    s = np.linspace(0, 1, n)
    k = np.interp(s, [0, 0.10, 0.45, 0.80, 1], [0.95, 1.0, 0.80, 0.44, 0.02]) if not snapped else np.interp(s, [0, 0.12, 0.88, 1], [0.95, 1.0, 0.72, 0.60])
    k = k * (1 + 0.012 * np.sin(np.arange(n) * 2.2))
    out = rod(path, ellipse(r, r * 0.88, 9), up, k[:, None], HORN, w, name)
    if snapped:
        t = path[-1] - path[-2]
        t = t / np.linalg.norm(t)
        a = np.cross(t, v(0, 1, 0))
        for i, (g, l) in enumerate(((0.3, 0.013), (2.2, 0.024), (3.9, 0.010), (5.2, 0.017))):
            o = (a * np.cos(g) + np.cross(t, a) * np.sin(g)) * r * 0.36
            out += rod([path[-1] + o - t * 0.004, path[-1] + o + t * l * 0.6, path[-1] + o * 1.2 + t * l], ellipse(r * 0.30, r * 0.26, 5), up, np.array([[1.0], [0.7], [0.05]]), HORN, w, name)
    return out


# ---------------------------------------------------------------------------------- arms
def arms(P, big):
    S, E, W, d, o, fw = P.S, P.E, P.W, P.arm_dir, P.hand_out, P.hand_fwd
    out, bw = [], lambda p: rigging.body_weights(P, p)
    at_e = lambda p: rigging.body_weights(P, np.tile(E, (len(p), 1)))
    out += plate(P, lambda p: P.arm(p) - 0.0125 - 0.004 * ss(0.20, 0.235, (p - S) @ d), lambda p: np.maximum(0.120 - (p - S) @ d, (p - S) @ d - 0.236), S + d * 0.18 - 0.14, S + d * 0.18 + 0.14, 900, 0.0054, w=bw, thick=0.005, name='rerebrace')
    out += strap(lambda p: P.arm(p) - 0.014, S + d * 0.214, d, fw - o * 0.6, 0.0095, bw)

    # elbow: a faceted cop behind, a wing that wraps to the front
    ax = o * 0.62 + v(0, 0.78, 0)
    ax = ax / np.linalg.norm(ax)
    ac = np.cross(d, ax)

    def cop(p):
        q = p - E
        u, b, c = q @ d, q @ ax, q @ ac
        e = ellipsoid(np.stack([u, b, c], 1), (0, 0.004, 0), (0.078, 0.076, 0.080))
        e = smax(e, np.abs(u) * 0.66 + b * 0.75 - 0.056, 0.003)
        return smax(e, np.abs(c) * 0.58 + b * 0.81 - 0.056, 0.003)

    def cm(p):
        q = p - E
        u, b, c = np.abs(q @ d), q @ ax, np.abs(q @ ac)
        return np.maximum(-b - 0.004 + 0.30 * u - 0.22 * np.maximum(c - 0.03, 0), u - 0.060 + 0.10 * c)
    out += plate(P, cop, cm, E - 0.13, E + 0.13, 1100, 0.0048, w=at_e, thick=0.006, name='couter')
    for k in (1, -1):                                                                                 # a lame above and below it
        f = lambda p, k=k: smax(P.arm(p) - 0.0165 - 0.005 * ss(0.075, 0.030, k * ((p - E) @ d)), np.abs((p - E) @ ac) * 0.6 + ((p - E) @ ax) * 0.8 - 0.056, 0.005)
        mk = lambda p, k=k: np.maximum(np.abs((p - E) @ d - k * 0.060) - 0.022 + 0.06 * np.abs((p - E) @ ac), -((p - E) @ ax) - 0.036)
        out += plate(P, f, mk, E - 0.14, E + 0.14, 460, 0.0052, name='lame')

    out += plate(P, lambda p: P.arm(p) - 0.0150, lambda p: np.maximum(np.abs((p - E) @ d) - 0.015, (p - E) @ ax - 0.03), E - 0.12, E + 0.12, 420, 0.0050, w=at_e, thick=0.005, name='couter')

    # vambrace: flat planes, flaring to a point beside the elbow, a stepped cuff
    def vam(p, lift=0.0):
        q = p - E
        u, a, b = q @ d, np.abs(q @ fw), q @ o
        e = P.arm(p) - 0.0160 - 0.026 * ss(0.120, 0.015, u) - 0.012 * ss(0.17, 0.25, u) - lift
        g = 0.024 * ss(0.120, 0.015, u) + 0.010 * ss(0.17, 0.25, u) + lift
        e = smax(e, a * 0.55 + b * 0.83 - 0.050 - g, 0.004)
        return smax(e, a * 0.90 - b * 0.42 - 0.050 - g, 0.005)
    lim = ((E + W) / 2 - 0.20, (E + W) / 2 + 0.20)
    open_ = lambda p: -((p - E) @ o) - 0.020
    out += plate(P, vam, lambda p: np.maximum(np.maximum(0.052 - (p - E) @ d - 0.62 * np.maximum((p - E) @ o - 0.010, 0), (p - E) @ d - 0.232), open_(p)), *lim, 1700, 0.0048, thick=0.006, name='vambrace')
    out += plate(P, lambda p: vam(p, 0.0050), lambda p: np.maximum(np.maximum(0.192 - (p - E) @ d + 0.10 * np.abs((p - E) @ fw), (p - E) @ d - 0.244), open_(p)), *lim, 620, 0.0048, thick=0.005, name='vambrace')
    out += plate(P, lambda p: vam(p, 0.0048), lambda p: np.maximum(np.maximum(0.058 - (p - E) @ d, (p - E) @ d - 0.182), np.abs((p - E) @ fw) - 0.036 + 0.12 * ((p - E) @ d - 0.05) + 9 * ((p - E) @ o < 0)), *lim, 520, 0.0048, name='vambrace')
    out += plate(P, lambda p: P.arm(p) - 0.0125, lambda p: np.maximum(np.maximum(0.040 - (p - E) @ d, (p - E) @ d - 0.236), (p - E) @ o + 0.002), *lim, 760, 0.0056, name='vambrace')   # its inner half
    for u in (0.118, 0.196):
        out += strap(lambda p: P.arm(p) - 0.0135, E + d * u, d, -o * 0.4 + fw, 0.0085, bw)
    out += rivets(lambda p: vam(p, 0.0045), [E + d * u + o * 0.045 + fw * s * 0.026 for u in (0.206, 0.228) for s in (1, -1)], bw, 0.0036)

    # the back of the hand
    K = W + d * 0.052 + o * 0.009
    R = np.stack([d, fw, o], 1)

    def back(p):
        q = (p - K) @ R
        return smax(ellipsoid(q, (0, 0, -0.012), (0.054, 0.050, 0.038)), np.abs(q[:, 1]) * 0.42 + q[:, 2] * 0.90 - 0.021, 0.004)
    hw = lambda p: rigging.rigid(len(p), 'handL')
    out += plate(P, back, lambda p: np.maximum(-((p - K) @ o) - 0.004, np.abs((p - K) @ d) - 0.040 + 0.25 * np.abs((p - K) @ fw)), K - 0.09, K + 0.09, 520, 0.0046, w=hw, name='handplate')
    for n, (pts, r) in P.fingers.items():                                                             # a lame over every joint of every finger
        for i in range(3):
            a, b = pts[i], pts[i + 1]
            u = (b - a) / np.linalg.norm(b - a)
            side = o - u * (o @ u)
            side = side / np.linalg.norm(side)
            c = a * 0.5 + b * 0.5 + side * r * 0.42
            h = np.linalg.norm(b - a) * 0.52
            out += rod([c - u * h, c - u * h * 0.5 + side * r * 0.22, c + u * h * 0.5 + side * r * 0.12, c + u * h * (1.0 if i < 2 else 1.25)], ellipse(r * 1.22, r * 0.95, 7, 0.75), side, np.array([[0.92], [1.06], [1.0], [0.86 if i < 2 else 0.35]]), STEEL, f'{n}{i + 1}L', 'finger')
    for s in (-0.030, -0.010, 0.010, 0.030):
        c = W + d * 0.099 + fw * s + o * 0.014
        out += rod([c - d * 0.014, c + o * 0.007, c + d * 0.016], ellipse(0.0092, 0.0075, 4), o, np.array([[0.55], [1.0], [0.35]]), STEEL, hw, 'handplate')
    return out


# ---------------------------------------------------------------------------------- legs
def legs(P):
    x, out = P.J['thighL'][0], []
    bw = lambda p: rigging.body_weights(P, p)
    at_k = lambda p: rigging.body_weights(P, np.tile(v(x, 0, 0.505), (len(p), 1)))
    ax_ = lambda p: np.abs(p[:, 0] - x)
    for i in range(6):                                                                                # chevron lames over the thigh
        zt, zb = 0.860 - 0.050 * i, 0.796 - 0.050 * i

        def f(p, zt=zt, zb=zb):
            e = P.leg(p) - 0.0135 - 0.0048 * ss(zt, zb, p[:, 2])
            return smax(e, ax_(p) * 0.58 - p[:, 1] * 0.80 - 0.087 - 0.10 * np.maximum(p[:, 2] - 0.60, 0), 0.006)
        m = lambda p, zt=zt, zb=zb: np.maximum(np.maximum(zb + 0.38 * ax_(p) - p[:, 2], p[:, 2] - zt - 0.30 * ax_(p)), np.maximum(p[:, 1] - 0.020, 0.016 - p[:, 0]))
        out += plate(P, f, m, (0.0, -0.18, zb - 0.02), (0.26, 0.09, zt + 0.06), 430, 0.0054, name='cuisse')
    for z in (0.665, 0.560):
        out += strap(lambda p: P.leg(p) - 0.008, v(x, 0, z), v(0, 0, 1), v(0.3, 1, 0), 0.0110, bw)

    def kn(p):
        q = p - v(x, -0.018, 0.488)
        a, y, z = np.abs(q[:, 0]), -q[:, 1], q[:, 2]
        e = ellipsoid(q, (0, 0, 0), (0.086, 0.086, 0.135))
        e = smax(e, a * 0.52 + y * 0.80 + np.abs(z) * np.where(z > 0, 0.38, 0.30) - 0.0850, 0.003)                           # four planes meeting in a boss
        return smax(e, a * 0.97 + y * 0.10 - 0.0800, 0.005)

    def km(p):
        q = p - v(x, -0.018, 0.488)
        a, y, z = np.abs(q[:, 0]), -q[:, 1], q[:, 2]
        return np.maximum(np.maximum(-y - 0.002, z - 0.050 + 0.30 * a), -z - 0.076 + 0.45 * a)
    out += plate(P, kn, km, (-0.02, -0.14, 0.40), (0.21, 0.06, 0.64), 1200, 0.0048, w=at_k, thick=0.006, name='poleyn')
    top = lambda p: smax(P.leg(p) - 0.0310 - 0.008 * ss(0.62, 0.56, p[:, 2]), ax_(p) * 0.52 - p[:, 1] * 0.80 - 0.0870, 0.004)
    out += plate(P, top, lambda p: np.maximum(np.maximum(0.500 - p[:, 2], p[:, 2] - 0.622 + 0.55 * ax_(p)), p[:, 1] - 0.004), (0.0, -0.16, 0.53), (0.21, 0.06, 0.66), 560, 0.0050, w=at_k, name='poleyn')
    # the wing on the outside of the knee
    y = np.linspace(-1, 1, 9)
    g = np.array([(x + 0.087 + 0.003 * abs(t), 0.004 + 0.018 * abs(t), 0.500 + 0.074 * t) for t in y], F)
    out += rod(g, ellipse(0.0080, 0.031, 6, 0.8), (0, 1, 0.0), np.stack([np.ones(9), np.array([0.10, 0.62, 0.90, 0.80, 0.62, 0.80, 0.95, 0.62, 0.05])], 1), STEEL, at_k, 'wing')
    for i in range(2):                                                                                # pointed lames down the shin
        zt, zb = 0.470 - 0.055 * i, 0.330 - 0.076 * i

        def f(p, zt=zt, zb=zb, i=i):
            return smax(P.leg(p) - 0.0225 + 0.0030 * i - 0.004 * ss(zt, zb, p[:, 2]), ax_(p) * 0.62 - p[:, 1] * 0.78 - 0.0665 + 0.0030 * i - 0.035 * np.maximum(p[:, 2] - 0.38, 0), 0.004)
        m = lambda p, zt=zt, zb=zb: np.maximum(np.maximum(zb + 1.05 * ax_(p) - p[:, 2], p[:, 2] - zt - 0.10 * ax_(p)), p[:, 1] - 0.010)
        out += plate(P, f, m, (0.0, -0.16, zb - 0.02), (0.20, 0.05, zt + 0.03), 520, 0.0050, w=bw, name='shin')

    def greave(p):
        z = p[:, 2]
        e = smin(P.leg(p) - 0.0150, capsule(p, (x, -0.004, 0.10), (x, -0.004, 0.14), 0.057, 0.050), 0.02) - 0.006 * ss(0.155, 0.095, z)
        k = 0.006 * ss(0.155, 0.095, z)
        e = smax(e, ax_(p) * 0.66 - p[:, 1] * 0.75 - 0.0470 - k - 0.055 * np.maximum(z - 0.20, 0), 0.004)
        return smax(e, ax_(p) * 0.75 + p[:, 1] * 0.66 - 0.0720 - k, 0.012)

    def gm(p):
        rim = np.maximum(0.088 - 0.022 * ss(0.0, 0.04, p[:, 1]) - p[:, 2] + 0.62 * np.maximum(-p[:, 1] - 0.01, 0), p[:, 2] - 0.446 + 0.25 * np.maximum(p[:, 1], 0))
        return np.maximum(rim, 0.0014 - np.abs(p[:, 1] - 0.016) - 9 * (p[:, 1] > 0.05))              # two shells: the seam shows at the side
    out += plate(P, greave, gm, (0.0, -0.17, 0.06), (0.20, 0.13, 0.48), 2500, 0.0048, thick=0.006, name='greave')
    cuff = lambda p: greave(p) - 0.0034
    out += plate(P, cuff, lambda p: np.maximum(p[:, 2] - 0.112 - 0.66 * np.maximum(-p[:, 1] - 0.01, 0), 0.084 - p[:, 2] + 0.62 * np.maximum(-p[:, 1] - 0.01, 0)), (0.0, -0.17, 0.06), (0.20, 0.13, 0.17), 640, 0.0050, name='greave')
    for z in (0.352, 0.180):
        c = project(lambda p: greave(p) - 0.003, np.array([(x - 0.07 + 0.012 * abs(k), k * 0.034 + 0.012, z) for k in np.linspace(-1, 1, 6)], F), 8, 1.0, 0.03)
        for m in (1, -1):
            q = c.copy()
            q[:, 0] = x + (q[:, 0] - x) * m
            out += rod(q, ellipse(0.0030, 0.0095, 6, 0.5), (0, 0, 1), np.ones((6, 1)), LEATHER, bw, 'strap')

    def toe(p):
        q = p.copy()
        q[:, 0] = np.abs(q[:, 0])
        q[:, 1] *= -1
        d = chain(q, [(x, -0.058, 0.048), (x + 0.003, 0.040, 0.050), (x + 0.006, 0.112, 0.040), (x + 0.010, 0.196, 0.022)], [0.046, 0.0470, 0.0430, 0.0150], 0.02)
        d = smin(d, capsule(q, (x, -0.022, 0.10), (x, 0.052, 0.078), 0.050, 0.036), 0.03)
        d = smax(d, np.abs(q[:, 0] - x - 0.006) * 0.62 + q[:, 2] * 0.78 + 0.27 * (q[:, 1] - 0.05) - 0.067, 0.004)
        return smax(d, 0.003 - q[:, 2], 0.006)
    foot = lambda p: rigging.rigid(len(p), 'footL')
    out += plate(P, toe, lambda p: p[:, 2] - 0.118, (0.0, -0.27, -0.01), (0.19, 0.13, 0.15), 1100, 0.0050, kind=LEATHER, name='boot')
    out += plate(P, lambda p: toe(p) - 0.0065, lambda p: np.maximum(np.maximum(0.006 - p[:, 2], 0.012 - p[:, 1]), p[:, 2] - 0.090), (0.0, -0.05, -0.01), (0.19, 0.14, 0.15), 520, 0.0052, w=foot, name='sabaton')
    for k in range(4):
        y0 = -0.040 - k * 0.034
        g = lambda p, k=k, y0=y0: toe(p) - 0.0085 + k * 0.0008 - 0.0040 * ss(y0 + 0.02, y0 - 0.02, p[:, 1])
        bow = lambda p: 0.35 * np.abs(p[:, 0] - x - 0.004)
        mk = lambda p, y0=y0, k=k: np.maximum(np.maximum(p[:, 1] - y0 - 0.026 - bow(p), (y0 - 0.020 - p[:, 1] - bow(p)) if k < 3 else -0.26 - p[:, 1]), 0.008 - p[:, 2])
        out += plate(P, g, mk, (0.0, -0.28, 0.0), (0.19, 0.04, 0.15), 420 if k < 3 else 700, 0.0050, w=foot, name='sabaton')
    return out


# -------------------------------------------------------------------------- hips and cloth
def hips(P):
    out, wf = [], lambda p: outfit.skirt_weights(P, p)
    bw = lambda p: rigging.body_weights(P, p, legs=False)
    # side guards: three broad lames, each cut to a point under the hand
    for k, (zt, zb, half) in enumerate(((0.985, 0.838, 0.158), (0.865, 0.752, 0.170), (0.780, 0.655, 0.172))):
        def f(p, zt=zt, zb=zb, k=k):
            s = np.abs(hip_angle(p) - 1.50) * 0.19
            return cone(p) - 0.024 + 0.006 - 0.0040 * k - 0.010 * ss(zt, zb, p[:, 2]) + 0.10 * s

        def m(p, zt=zt, zb=zb, half=half):
            s = np.abs(hip_angle(p) - 1.50) * 0.19
            corner = (s + 0.08 * np.maximum(p[:, 2] - zt + 0.045, 0)) - half
            return np.maximum(np.maximum(corner, p[:, 2] - zt), zb + 0.36 * s - 0.10 * np.maximum(s - 0.09, 0) - p[:, 2])
        g = plate(P, f, m, (-0.004, -0.32, zb - 0.03), (0.35, 0.32, zt + 0.02), 1150, 0.0058, w=wf, thick=0.007, name='tasset')
        g += rivets(lambda p, f=f: f(p) - 0.0012, [(np.sin(a) * 0.25, -np.cos(a) * 0.23, zb + 0.36 * abs(a - 1.5) * 0.19 + 0.026) for a in (0.82, 2.18)], wf)
        out += both(g)

    # the pointed plates under the belt, front and back
    def fauld(p):
        return smax(cone(p) - 0.024 - 0.004 * ss(0.99, 0.88, p[:, 2]), np.abs(p[:, 0]) * 0.26 + np.abs(p[:, 1] - 0.012) * 0.96 - 0.181 - 0.05 * np.maximum(0.99 - p[:, 2], 0), 0.005)

    def fm(p):
        x, back = np.abs(p[:, 0]), p[:, 1] > 0
        w = np.where(back, 0.118, 0.108 - 0.30 * np.maximum(0.96 - p[:, 2], 0))
        tip = np.where(back, 0.880, 0.892)
        return np.maximum(np.maximum(x - w, p[:, 2] - 0.990), tip + np.where(back, 0.34, 0.36) * x - p[:, 2])
    out += plate(P, fauld, fm, (-0.14, -0.26, 0.82), (0.14, 0.26, 1.01), 1200, 0.0050, w=wf, thick=0.006, name='fauld')

    low = lambda p: np.maximum(np.maximum(np.abs(p[:, 0]) - 0.088 + 0.25 * (0.90 - p[:, 2]), p[:, 2] - 0.925 - 0.2 * np.abs(p[:, 0])), np.maximum(0.822 + 0.42 * np.abs(p[:, 0]) - p[:, 2], -p[:, 1]))
    out += plate(P, lambda p: fauld(p) + 0.0060, low, (-0.14, 0.05, 0.80), (0.14, 0.26, 0.96), 620, 0.0050, w=wf, thick=0.006, name='fauld')

    ring = lambda a: np.stack([np.cos(a), np.sin(a), 0 * a], 1)
    th = lambda p: np.arctan2(p[:, 0], -p[:, 1])

    def cloth(p, off, seed):
        a = th(p)
        s = ss(1.00, 0.62, p[:, 2])
        return cone(p) - off - s * (0.017 * np.sin(a * 11 + seed + 0.7 * np.sin(p[:, 2] * 6)) + 0.006 * np.sin(a * 21 + 1.7 * seed))

    def rag(p, seed, amp):
        c = ring(th(p))
        return amp * (0.45 * vnoise(c * 4.1, seed) + 0.9 * np.abs(vnoise(c * 13, seed + 1)) + 0.30 * vnoise(c * 38 + p * 3, seed + 2))

    def shred(p, seed):                                                                              # long tongues torn upwards from the hem
        x = np.stack([p[:, 0], 0 * p[:, 0], p[:, 2] * 0.12], 1)
        return 0.155 * np.abs(vnoise(x * 46, seed)) ** 0.8 + 0.035 * np.abs(vnoise(x * 90, seed + 1)) + 0.010 * vnoise(p * 160, seed + 2)

    def apron(p):                                                                                    # pulled in under the plate, falling in long folds
        x, z = p[:, 0], p[:, 2]
        s = ss(0.95, 0.70, z)
        return cloth(p, 0.002, 5) - s * (0.0115 * np.sin(x * 118 / (0.75 + 0.6 * (1 - z)) + 0.6 * np.sin(z * 7)) + 0.0030 * np.sin(x * 230 + 5 * z))

    def tabard(p):
        a = np.abs(th(p))
        s = a * 0.20
        low = 0.335 + 1.0 * np.maximum(s - 0.008, 0) + 1.25 * shred(p, 3)
        side = np.abs(p[:, 0]) + 9 * (p[:, 1] > 0) - 0.080 - 0.006 * vnoise(p * 30, 5)
        return np.maximum(np.maximum(p[:, 2] - 0.985, low - p[:, 2]), side)

    def skirt(p):                                                                                    # from beside the tabard all the way round
        a = np.abs(th(p))
        low = np.interp(a, [0.55, 1.2, 2.2, 2.75, np.pi], [0.560, 0.555, 0.545, 0.500, 0.455]) + rag(p, 21, 0.120)
        gap = 0.62 + 0.10 * ss(0.85, 0.55, p[:, 2]) - a
        hole = np.maximum(0.011 - length((p - v(0.075, 0.24, 0.565)) * v(1, 0.05, 0.55)), 0.009 - length((p - v(-0.085, 0.24, 0.600)) * v(1, 0.05, 0.50)))
        return np.maximum(np.maximum(np.maximum(p[:, 2] - 0.985, low - p[:, 2]), gap * 0.20), hole)

    def tail(p):
        s = (np.pi - np.abs(th(p))) * 0.21
        low = 0.345 + 1.0 * np.maximum(s - 0.008, 0) + shred(p, 40)
        return np.maximum(np.maximum(p[:, 2] - 0.900, low - p[:, 2]), s - 0.095)
    box_ = ((-0.38, -0.38, 0.28), (0.38, 0.38, 1.02))
    out += plate(P, apron, tabard, *box_, 3000, 0.0070, kind=CRIMSON, w=wf, thick=0.004, hem=0.004, name='skirt')
    out += plate(P, lambda p: cloth(p, 0.000, 21), skirt, *box_, 4600, 0.0078, kind=CRIMSON, w=wf, thick=0.004, hem=0.004, name='skirt')
    out += plate(P, lambda p: cloth(p, -0.014, 9), tail, *box_, 1500, 0.0078, kind=CRIMSON, w=wf, thick=0.004, hem=0.004, name='skirt')

    # sash, belt and the second belt slung across it
    a = np.linspace(0, 2 * np.pi, 48, endpoint=False)

    def loop(z, r, sec, kind, tilt=0.0, wave=0.0, name='belt'):
        rr = 1 + r / 0.16
        q = tube(np.stack([np.sin(a) * 0.178 * rr, -np.cos(a) * 0.156 * rr + 0.004, z + tilt * np.sin(a + 0.9) + wave * np.sin(a * 7)], 1), sec, (0, 0, 1), 'armor', (1, 1, 1), closed=True)
        q.w = bw(q.p)
        return tag([q], kind, None, 0, name)
    out += loop(1.034, 0.003, ellipse(0.0070, 0.0130, 8), CRIMSON, wave=0.0050)
    out += loop(1.043, 0.000, ellipse(0.0080, 0.0080, 8), CRIMSON, wave=-0.0065)
    out += loop(1.003, 0.012, ellipse(0.0040, 0.0215, 6, 0.45), LEATHER)
    out += loop(0.982, 0.018, ellipse(0.0036, 0.0140, 6, 0.45), LEATHER, tilt=0.020)
    y0 = -0.156 * (1 + 0.012 / 0.16) - 0.001
    b = v(-0.006, y0 - 0.006, 1.003)
    w_, h_ = 0.037, 0.030
    frame = b + np.array([(-w_, 0, -h_), (-w_, 0, h_), (w_, 0, h_), (w_, 0, -h_), (-w_, 0, -h_)], F)
    for i in range(4):
        out += rod([frame[i], (frame[i] + frame[i + 1]) / 2 - v(0, 0.0015, 0), frame[i + 1]], ellipse(0.0060, 0.0072, 6, 0.7), (0, 1, 0), np.ones((3, 1)), STEEL, bw, 'buckle')
    out += rod([b + v(-w_, 0, 0), b + v(0, -0.005, 0), b + v(w_ + 0.004, -0.001, 0)], ellipse(0.0036, 0.0036, 6), (0, 1, 0), np.array([[1.0], [1.0], [0.7]]), STEEL, bw, 'buckle')
    out += rod([b + v(w_ + 0.020, 0.003, -0.026), b + v(w_ + 0.020, 0.0, 0), b + v(w_ + 0.020, 0.003, 0.026)], ellipse(0.0110, 0.0040, 6, 0.5), (0, 1, 0), np.ones((3, 1)), LEATHER, bw, 'belt')
    # the loose end of the second belt, with its steel tip
    front = lambda x, z, e: v(x, -np.sqrt(max((float(np.interp(z, [0.60, 0.90, 1.00, 1.10], [0.190, 0.178, 0.166, 0.150])) + e) ** 2 - (x / 1.10) ** 2, 1e-4)) + 0.004, z)
    q = np.array([front(0.066, z, 0.026 if z < 0.96 else 0.020) for z in np.linspace(1.000, 0.790, 14)], F)
    out += rod(q, ellipse(0.0032, 0.0165, 6, 0.5), (1, 0, 0), np.ones((14, 1)), LEATHER, wf, 'belt')
    c = q[-1]
    out += rod([c + v(0, 0, 0.026), c, c - v(0, 0, 0.018), c - v(0, 0, 0.042)], ellipse(0.0050, 0.0180, 6, 0.6), (1, 0, 0), np.array([[1.0, 1.0], [1.0, 1.0], [0.9, 0.75], [0.5, 0.04]]), STEEL, wf, 'buckle')
    for s in (1, -1):                                                                                 # tabs that carry the side guards
        for g in (0.62, 2.55):
            z = np.linspace(0.995, 0.918, 5)
            r = np.interp(z, [0.90, 1.00], [0.178, 0.164]) + 0.034
            out += rod(np.stack([s * np.sin(g) * r * 1.10, -np.cos(g) * r + 0.004, z], 1), ellipse(0.0036, 0.0120, 6, 0.5), (np.cos(g), s * np.sin(g), 0), np.array([[1.0], [1.0], [1.0], [1.0], [0.5]]), LEATHER, wf, 'belt')
    return out


# ---------------------------------------------------------------------------------- helm
def helm(P):
    out, bone = [], lambda p: rigging.rigid(len(p), 'head')
    drop, wide, tall = 0.032, 1.07, 0.84                                                              # the sheet's helm: narrower, longer in the jaw, sunk in the cowl

    def HL(p):
        q = P.head_local(p) + v(0, 0, drop)
        q[:, 0] *= wide
        q[:, 2] *= np.where(q[:, 2] < 0, tall, 1)
        return q

    def HW(q):
        q = np.array(q, F).reshape(-1, 3)
        q[:, 0] /= wide
        q[:, 2] /= np.where(q[:, 2] < 0, tall, 1)
        return P.head_world(q - v(0, 0, drop))
    L = lambda p: fold(HL(p))

    def skull(p):
        q = L(p)
        x, f, z = q.T
        d = ellipsoid(q, (0, -0.016, 0.022), (0.0960, 0.1160, 0.1250))
        d = smin(d, ellipsoid(q, (0, -0.020, -0.040), (0.0930, 0.1080, 0.1100)), 0.03)
        d = smax(d, x * 0.40 + z * 0.917 - 0.1290, 0.006)                                            # a hard ridge over the crown
        return smax(d, x * 0.93 - f * 0.37 - 0.0985, 0.012)

    def flare(p):                                                                                     # the tail of the helm turns out over the neck
        z = HL(p)[:, 2]
        return skull(p) - 0.016 * ss(-0.060, -0.105, z)

    def back(p):
        x, f, z = L(p).T
        low = -0.106 - 0.012 * ss(0.0, -0.08, f) - z
        return np.maximum(low, np.where(z < 0.036, f - 0.018 + 0.20 * np.maximum(-z, 0), -1))
    out += plate(P, flare, back, (-0.14, -0.20, 1.50), (0.14, 0.18, 1.86), 3600, 0.0042, w=bone, thick=0.006, name='helm')
    out += plate(P, lambda p: flare(p) - 0.0036, lambda p: np.maximum(back(p), HL(p)[:, 2] + 0.082), (-0.14, -0.20, 1.50), (0.14, 0.18, 1.64), 700, 0.0045, w=bone, name='helm')
    inner = lambda p: np.maximum(skull(p) + 0.012, L(p)[:, 1] - 0.070)
    out += tag(garment(P, inner, lambda p: 1.560 - p[:, 2], (-0.13, -0.20, 1.52), (0.13, 0.16, 1.86), 0.0070, 700, 0.003, 'armor', (0.02, 0.02, 0.02), weights=bone), CLOTH, None, 0, 'void')

    # faceplate: two cheeks folded along a hard keel, narrowing to the chin
    def face(p):
        x, f, z = L(p).T
        keel = 0.114 - 0.12 * np.maximum(-0.02 - z, 0) - 0.40 * np.maximum(z - 0.045, 0)
        d = (x * 0.62 + (f - keel) * 0.785)
        d = smax(d, x * 0.965 + f * 0.26 - 0.0985 + 0.20 * np.maximum(-0.040 - z, 0), 0.004)          # temples
        d = np.maximum(d, -0.02 - f)
        return smax(d, x * 0.50 + z * 0.866 - 0.128, 0.006)

    slit = lambda x, z: np.minimum(0.0100 * ss(0.084, 0.045, x) - np.abs(z + 0.0165 - 0.40 * x), 0.082 - x)

    def groove(x, z):                                                                                 # the breathing slots, bent outwards under the eyes
        d = lambda a, b: length(np.stack([x - a[0], z - a[1]], 1) - np.stack([np.clip(((x - a[0]) * (b[0] - a[0]) + (z - a[1]) * (b[1] - a[1])) / ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2), 0, 1)] * 2, 1) * v(b[0] - a[0], b[1] - a[1]))
        return 0.0052 - np.minimum(d((0.054, -0.024), (0.031, -0.044)), d((0.031, -0.044), (0.026, -0.150)))

    def fm(p):
        x, f, z = L(p).T
        chin = -0.146 + 0.74 * x
        rim = np.maximum(np.maximum(chin - z, z - 0.040), -0.004 - f)
        return np.maximum(rim, np.maximum(slit(x, z), groove(x, z)))
    lim = ((-0.13, -0.17, 1.50), (0.13, 0.05, 1.86))
    out += plate(P, face, fm, *lim, 3400, 0.0034, w=bone, thick=0.005, hem=0.006, name='face')

    # visor: an overhanging brow that rises to a point between the horns
    def visor(p):
        x, f, z = L(p).T
        return np.minimum(face(p), skull(p) + 0.002) - (0.0070 + 0.0050 * ss(0.045, 0.012, z)) * (0.20 + 0.80 * ss(0.098, 0.070, x))

    def vm(p):
        x, f, z = L(p).T
        low = -0.0165 + 0.0068 * ss(0.082, 0.040, x) + 0.40 * np.minimum(x, 0.083) - 0.030 * ss(0.083, 0.092, x) - z
        top = z - np.interp(x, [0, 0.012, 0.045, 0.080, 0.12], [0.112, 0.086, 0.062, 0.052, 0.044])
        return np.maximum(np.maximum(low, top), -0.026 - f - 0.25 * (z - 0.02))
    out += plate(P, visor, vm, *lim, 1900, 0.0036, w=bone, thick=0.006, hem=0.005, name='visor')

    def cheek(p):                                                                                     # the outer layer of each cheek, cut away beside the nose
        return face(p) - 0.0048

    def cm(p):
        x, f, z = L(p).T
        return np.maximum(np.maximum(0.0315 - 0.05 * (z + 0.044) + 1.15 * np.maximum(z + 0.044, 0) - x, z + 0.0280 - 0.40 * x), np.maximum(-0.141 + 0.74 * x - z, -0.006 - f))
    out += plate(P, cheek, cm, *lim, 1100, 0.0038, w=bone, thick=0.005, name='face')
    out += both(rivets(lambda p: visor(p) - 0.0005, HW(np.array([(0.098, -0.002, 0.018)], F)), bone))

    for s in (1, -1):                                                                                 # what is left of him, behind the slit
        a = np.array([(x, 0.0950 - 0.79 * x, -0.0165 + 0.40 * x) for x in (0.008, 0.028, 0.048, 0.068)], F)
        out += rod(HW(spline(a * v(s, 1, 1), 10)), ellipse(0.0025, 0.0025, 6), (0, 0, 1), np.interp(np.linspace(0, 1, 10), [0, 0.3, 0.7, 1], [0.7, 1, 0.8, 0.2])[:, None], GLOW, 'head', 'eye')
    a = np.linspace(0.55, 2.60, 22)                                                                   # keel of the crown
    c = project(skull, HW(np.stack([0 * a, np.cos(a) * 0.112 - 0.016, np.sin(a) * 0.120 + 0.022], 1)), 8, 1.0, 0.03)
    out += rod(c, ellipse(0.0055, 0.0085, 6, 0.8), c - HW([[0, -0.016, 0.0]]), np.stack([np.ones(22), np.interp(np.linspace(0, 1, 22), [0, 0.2, 0.7, 1], [0.3, 1, 0.9, 0.2])], 1), STEEL, 'head', 'helm')

    # horns: two great ones, the left snapped halfway, and two small ones on each side
    for s in (1, -1):
        for pts, r, whole in ((((0.048, 0.034, 0.070), (0.082, 0.020, 0.098), (0.096, -0.030, 0.145), (0.080, -0.094, 0.202), (0.093, -0.106, 0.266)), 0.0245, s < 0),
                              (((0.082, 0.000, 0.040), (0.122, 0.000, 0.070), (0.140, -0.016, 0.136)), 0.0150, True),
                              (((0.052, -0.078, 0.066), (0.076, -0.122, 0.086), (0.086, -0.152, 0.152)), 0.0155, True)):
            path = HW(spline(np.array(pts, F) * v(s, 1, 1), 24 if r > 0.02 else 13))
            out += horn(path if whole else path[:13], r, 'head', 'horn', not whole)
    return out


def build(P, spec, only=None):
    A.DETAIL = 0.31

    def suit():                                                                                       # drawn in under the breastplate, whose flat planes cut close
        out = A.undersuit(P, spec)
        for q in out:
            n = gradient(P.torso, q.p)
            q.p = q.p - (n / np.maximum(length(n), 1e-3)[:, None] * (0.014 * ss(1.06, 1.14, q.p[:, 2]) * ss(1.45, 1.40, q.p[:, 2]) * ss(0.19, 0.15, np.abs(q.p[:, 0])))[:, None]).astype(F)
        return out
    makers = {
        'suit': suit, 'cuirass': lambda: cuirass(P), 'cowl': lambda: cowl(P), 'shoulder': lambda: pauldron(P, True) + [q for q in both(pauldron(P, False)) if q.flip],
        'arms': lambda: both(arms(P, True)), 'legs': lambda: both(legs(P)), 'hips': lambda: hips(P), 'hands': lambda: A.gauntlets(P, spec), 'helm': lambda: helm(P), 'sword': lambda: A.sword(P),
    }
    parts = [q for k, f in makers.items() if not only or k in only for q in f()]
    bright = lambda p: np.full(len(p), -0.0036, F)                                                     # small fittings are worn all over
    for q in parts:
        if q.label in ('buckle', 'rivet', 'wing') and q.mask is None:
            q.mask = bright
        if q.label in ('boot', 'sabaton'):                                                             # he stands with his toes turned out
            q.rest = q.p.copy()
            s = np.sign(q.p[:, 0].mean())
            c, t = np.cos(0.24), np.sin(0.24) * s
            k = q.p - v(P.J['footL'][0] * s, 0, 0)
            q.p = (np.stack([k[:, 0] * c - k[:, 1] * t, k[:, 1] * c + k[:, 0] * t, k[:, 2]], 1) + v(P.J['footL'][0] * s, 0, 0)).astype(F)
            q.n = None
        q.mat, q.tag = 'armor', q.label or 'x'
        if q.w is None:
            q.w = rigging.body_weights(P, q.p)
    return parts
