"""The fallen knight's armour: angular layered plate, horned crown helm, ragged cloth.

Built on the shared anatomy fields, but every plate keeps its own surface and cut functions so
eclipse_paint.py can engrave borders, wear edges and open cracks exactly where the plate ends.
"""
from contextlib import contextmanager

import numpy as np
import outfit
import rigging
from meshkit import Part, boundary_loops, decimate, ellipse, smooth_closed, spline, tris_of, tube
from sdf import F, box, capsule, chain, compact, ellipsoid, gradient, length, occlusion, project, sculpt, smax, smin, smoothstep as ss, v, vnoise

STEEL, MAIL, LEATHER, CLOTH, CRIMSON, HORN, GLOW, CHAR = range(8)


DETAIL = 0.36                                                     # share of the authored triangle budget


def garment(P, outer, mask, lo, hi, h, tris, thick=0.004, mat='armor', color=(1, 1, 1), hem=0.010, weights=None, ao_reach=0.045):
    """meshkit.garment without piping. The turned-in edge remembers the rim vertex it hangs from
    (`src`), so it can borrow that texel instead of wasting texture space on hidden strips."""
    p, f = sculpt(outer, lo, hi, h)
    p, f, _ = compact(p, f, (mask(p)[f] < 0).any(1))
    b = mask(p) > 0
    for _ in range(4):
        q = p[b]
        p[b] = project(outer, q - gradient(mask, q) * mask(q)[:, None].clip(-0.012, 0.012), 1)
    for l in boundary_loops(f):
        p[l] = smooth_closed(p[l], 3)
    p, t = decimate(p, f, int(tris * DETAIL))
    n = gradient(outer, p)
    base = len(p)
    P2, N2, T2, S2 = [p], [n], [t], [np.arange(base)]
    for l in boundary_loops(t):
        inn = -gradient(mask, p[l])
        inn = inn - n[l] * np.einsum('ij,ij->i', inn, n[l])[:, None]
        inn = inn / np.maximum(length(inn)[:, None], 1e-6)
        r1 = p[l] - n[l] * thick
        r2 = r1 + inn * hem - n[l] * thick * 0.4
        k = len(l)
        P2 += [p[l], r1, r1, r2]
        N2 += [-inn, -inn, -n[l], -n[l]]
        S2 += [l] * 4
        i = np.arange(k)
        j = (i + 1) % k
        for a in (0, 2):
            A, B = base + a * k, base + (a + 1) * k
            T2 += [np.stack([A + j, A + i, B + i], 1), np.stack([A + j, B + i, B + j], 1)]
        base += 4 * k
    p, n = np.concatenate(P2), np.concatenate(N2)
    q = Part(p, np.concatenate(T2), mat, color, n=n)
    q.src = np.concatenate(S2)
    q.w = (weights or (lambda x: rigging.body_weights(P, x)))(p)
    q.shade(0.42 + 0.58 * occlusion(outer, p + n * 0.002, n, ao_reach))
    return [q]


def fold(p):
    q = p.copy()
    q[:, 0] = np.abs(q[:, 0])
    return q


def tag(parts, kind, mask=None, orn=0.0, name=''):
    for q in parts:
        q.kind, q.mask, q.orn, q.flip, q.label = kind, mask, orn, False, name
    return parts


def plate(P, f, m, lo, hi, tris, h=0.0046, kind=STEEL, w=None, thick=0.005, orn=0.0, hem=0.010, name=''):
    return tag(garment(P, f, m, lo, hi, h, tris, thick, 'armor', (1, 1, 1), hem, weights=w, ao_reach=0.045), kind, m, orn, name)


def rod(path, sec, up, scale, kind, w, name=''):
    q = tube(np.asarray(path, F), sec, up, 'armor', (1, 1, 1), scale=np.asarray(scale, F))
    q.w = w(q.p) if callable(w) else rigging.rigid(len(q.p), w)
    return tag([q], kind, None, 0, name)


def both(parts):
    out = list(parts)
    for q in parts:
        m = q.mirrored()
        m.kind, m.mask, m.orn, m.flip, m.label = q.kind, q.mask, q.orn, True, q.label
        out.append(m)
    return out


def spike(base, tip, bend, r, flat, kind, w, up=(0, 1, 0), n=16, name=''):
    """A thorn that swells just above its root and curves to a point."""
    b, t = np.asarray(base, F), np.asarray(tip, F)
    a = spline([b, (b + t) / 2 + np.asarray(bend, F), t], n)
    s = np.interp(np.linspace(0, 1, n), [0, 0.12, 0.5, 0.85, 1], [1.0, 1.05, 0.72, 0.28, 0.02])
    return rod(a, ellipse(r, r * flat, 8, 0.75), up, s[:, None] * np.ones((1, 2)), kind, w, name)


# ------------------------------------------------------------------------------- torso
def cuirass(P):
    def f(p):
        x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
        d = P.torso(p) - 0.030
        d = smin(d, ellipsoid(fold(p), (0.076, -0.094, 1.335), (0.092, 0.050, 0.078)), 0.03)        # fuller chest
        bow = 0.151 - 0.42 * np.maximum(1.27 - z, 0) - 0.30 * np.maximum(z - 1.385, 0)
        d = smax(d, x * 0.36 - y * 0.933 - bow, 0.010)                                              # two planes meeting in a keel
        d = smax(d, x * 0.80 - y * 0.42 + 0.42 * (z - 1.36) - 0.186, 0.010)                         # bevel towards the armpit
        d = smax(d, x * 0.45 + y * 0.893 - 0.146, 0.012)                                            # back planes
        step = 0.0045 * ss(0.0015, -0.0015, z - 1.262 - 0.52 * x) * (y < 0.02)                      # the lower breast is let in behind the upper
        return d + step

    def m(p):
        x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
        neck = z - 1.452 + 0.55 * np.maximum(0.088 - x, 0) * (y < 0) + 0.15 * np.maximum(0.09 - x, 0) * (y >= 0)
        low = 1.142 - z - 0.42 * np.maximum(0.10 - x, 0) * (y < 0) + 0.10 * x
        arm = np.where(z > 1.27, x - 0.171 + 0.55 * np.maximum(z - 1.36, 0), -1.0)
        return np.maximum(np.maximum(neck, low), arm)
    out = plate(P, f, m, (-0.25, -0.24, 1.06), (0.25, 0.20, 1.50), 6800, 0.0050, orn=1.0, name='cuirass')
    for k in range(4):                                                                              # belly lames, each tucked under the one above
        zt, zb = 1.172 - 0.036 * k, 1.112 - 0.036 * k
        g = lambda p, k=k: smax(P.torso(p) - 0.0215 + 0.0014 * k - 0.004 * ss(zt_(k), zb_(k), p[:, 2]), np.abs(p[:, 0]) * 0.36 - p[:, 1] * 0.933 - 0.107 + 0.0015 * k, 0.012)
        zt_, zb_ = (lambda k: 1.172 - 0.036 * k), (lambda k: 1.112 - 0.036 * k)
        mk = lambda p, zt=zt, zb=zb: np.maximum(p[:, 2] - zt, zb - p[:, 2] - 0.26 * np.maximum(0.10 - np.abs(p[:, 0]), 0) * np.sign(-p[:, 1]))
        out += plate(P, g, mk, (-0.22, -0.20, 0.94), (0.22, 0.19, 1.24), 1150, 0.0052, name='lame')
    return out


def gorget(P):
    out = []
    bone = lambda p: _mix(p, 'chest', 'neck', ss(1.46, 1.56, p[:, 2]) * 0.55)
    base = lambda p: smin(P.torso(p) - 0.040, capsule(p, (0, 0.000, 1.42), (0, 0.004, 1.56), 0.094, 0.086), 0.03)
    m = lambda p: np.maximum(p[:, 2] - 1.502 - 0.14 * p[:, 1], 1.424 - p[:, 2] - 0.55 * np.maximum(0.075 - np.abs(p[:, 0]), 0) * (p[:, 1] < 0) - 0.06 * (p[:, 1] > 0.02))
    out += plate(P, base, m, (-0.20, -0.22, 1.34), (0.20, 0.20, 1.55), 1900, 0.0050, w=lambda p: rigging.rigid(len(p), 'chest'), orn=0.6, name='gorget')

    def flare(p):                                                                                    # tall split collar, open at the throat
        q = p - v(0, 0.004, 0)
        z = p[:, 2]
        r = 0.088 + 0.26 * np.maximum(z - 1.50, 0)
        a = np.abs(np.arctan2(q[:, 0], -q[:, 1]))
        facet = np.cos((a % (np.pi / 5)) - np.pi / 10) / np.cos(np.pi / 10)
        return np.hypot(q[:, 0], q[:, 1] * 0.94) * facet - r

    def fm(p):
        a = np.abs(np.arctan2(p[:, 0], -p[:, 1]))
        top = 1.548 + 0.034 * ss(0.5, 1.5, a) + 0.012 * np.cos(a * 10)
        return np.maximum(np.maximum(p[:, 2] - top, 1.470 - p[:, 2]), (0.30 - a) * 0.09)
    out += plate(P, flare, fm, (-0.16, -0.16, 1.45), (0.16, 0.16, 1.62), 1500, 0.0046, w=lambda p: rigging.rigid(len(p), 'chest'), name='collar')
    out += tag(garment(P, lambda p: capsule(p, (0, 0.000, 1.42), (0, 0.004, 1.62), 0.078, 0.070) - 0.0016 * np.sin(p[:, 2] * 520), lambda p: np.maximum(p[:, 2] - 1.625, 1.45 - p[:, 2]), (-0.11, -0.11, 1.43), (0.11, 0.11, 1.65), 0.0055, 500, 0.004, 'armor', (1, 1, 1), weights=bone), MAIL)
    return out


def _mix(p, a, b, t):
    w = np.zeros((len(p), len(rigging.BONES)), F)
    w[:, rigging.ID[a]], w[:, rigging.ID[b]] = 1 - t, t
    return w


# ------------------------------------------------------------------------------ shoulders
def pauldron(P, big):
    """big: the left guard, taller and thorned; the right one is trimmed for the sword arm."""
    S, d, up = P.S, P.arm_dir, P.hand_out
    R = np.stack([d, v(0, 1, 0), up], 1)
    k = 1.0 if big else 0.90
    out = []
    share = lambda u: (lambda p: _mix(p, 'chest', 'upperL', np.full(len(p), u)))
    lames = 5 if big else 4
    for i in range(lames):
        c = S + d * (0.002 + 0.036 * i) * k + up * (0.030 - 0.007 * i) * k
        r = np.array([0.088, 0.112 - 0.0065 * i, 0.088 - 0.0045 * i]) * k

        def f(p, c=c, r=r, i=i):
            q = (p - c) @ R
            y = np.abs(q[:, 1])
            e = ellipsoid(q, (0, 0, 0), r)
            e = smax(e, y * 0.50 + q[:, 2] * 0.866 - r[2] * 0.915, 0.006)                           # roof planes: a hard ridge over the shoulder
            e = smax(e, q[:, 0] * 0.55 + q[:, 2] * 0.62 + y * 0.30 - r[2] * 0.93, 0.008)
            return e

        def m(p, c=c, i=i):
            q = (p - c) @ R
            y = np.abs(q[:, 1])
            low = -(q[:, 2] + 0.022 - 0.12 * y)
            end = q[:, 0] - (0.050 if i else 0.046) * k + 0.34 * y - 0.022
            back = -(q[:, 0] + (0.086 * k if i == 0 else 0.010))
            return np.maximum(np.maximum(low, end), back)
        out += plate(P, f, m, c - 0.15, c + 0.15, 1500 if i == 0 else 760, 0.0050, w=share((0.72, 0.92, 1, 1, 1)[i]), orn=1.0 if i == 0 else 0.0, thick=0.0055, name='pauldron')
    # standing guard beside the neck
    c = S - d * 0.030 * k + up * 0.052 * k
    ys = np.linspace(-0.088, 0.092, 22) * k
    path = np.stack([c + d * (-0.030 * (1 - (y / 0.1) ** 2)) + v(0, 1, 0) * y + up * (0.046 - 3.2 * y * y) for y in ys])
    hgt = np.interp(np.linspace(0, 1, 22), [0, 0.25, 0.55, 0.85, 1], [0.15, 0.8, 1.15, 0.9, 0.1]) * (1.0 if big else 0.55)
    lean = (up * 0.93 - d * 0.36)
    out += rod(path + lean * (0.030 * hgt)[:, None], ellipse(0.0042, 0.040, 10, 0.8), lean, np.stack([np.ones(22), hgt], 1), STEEL, share(0.60), 'guard')
    if big:
        for i, (a, l) in enumerate(((0.010, 0.108), (0.052, 0.080), (0.092, 0.056))):
            b = S + d * a + up * (0.100 - 0.012 * i)
            out += spike(b - up * 0.012, b + (up * 0.90 + d * 0.30) * l + v(0, 0.030, 0), up * 0.010 - d * 0.004 - v(0, 0.010, 0), 0.0135 - 0.002 * i, 0.72, HORN, share((0.72, 0.92, 1)[i]), name='thorn')
    return out


# ---------------------------------------------------------------------------------- arms
def arms(P, big):
    S, E, d, o = P.S, P.E, P.arm_dir, P.hand_out
    out = []
    lim = lambda c, e=0.17: (c - v(e, 0.11, e), c + v(e, 0.11, e))
    for a, b in ((0.150, 0.215), (0.198, 0.252)):
        f = lambda p, a=a, b=b: smax(P.arm(p) - 0.0165 - 0.004 * ss(a, b, (p - S) @ d), np.abs((p - S) @ P.hand_fwd) * 0.6 + ((p - S) @ o) * 0.8 - 0.058, 0.006)
        m = lambda p, a=a, b=b: np.maximum(a - (p - S) @ d, (p - S) @ d - b - 0.010 + 0.18 * np.abs((p - S) @ P.hand_fwd))
        out += plate(P, f, m, *lim(S + d * 0.2), 620, 0.0050, name='rerebrace')
    # elbow: pointed cop with a side wing
    cop = lambda p: smax(ellipsoid(p, E + o * 0.010 + v(0, 0.010, 0), (0.060, 0.056, 0.060)), 0.62 * np.abs((p - E) @ d) + 0.785 * ((p - E) @ (o * 0.6 + v(0, 0.8, 0))) - 0.049, 0.006)
    out += plate(P, cop, lambda p: 0.004 - (p - E) @ (o * 0.55 + v(0, 0.83, 0)), E - 0.10, E + 0.10, 620, name='couter')
    ax = o * 0.60 + v(0, 0.80, 0)
    out += spike(E + ax * 0.040, E + ax * (0.108 if big else 0.080) - d * 0.030, o * 0.004, 0.0125, 0.7, STEEL, lambda p: rigging.body_weights(P, np.tile(E, (len(p), 1))), up=d, name='elbow')

    def vam(p):
        q = p - E
        u, a, b = q @ d, np.abs(q @ P.hand_fwd), q @ o
        e = P.arm(p) - 0.0165 - 0.012 * ss(0.11, 0.03, u) - 0.007 * ss(0.20, 0.25, u)
        e = smax(e, a * 0.72 + b * 0.70 - 0.054 - 0.012 * ss(0.12, 0.03, u), 0.005)
        return smax(e, a * 0.72 - b * 0.70 - 0.052 - 0.010 * ss(0.12, 0.03, u), 0.006)
    vm = lambda p: np.maximum(0.036 - (p - E) @ d - 0.35 * np.maximum((p - E) @ o, 0), (p - E) @ d - 0.246 + 0.10 * np.abs((p - E) @ P.hand_fwd))
    out += plate(P, vam, vm, *lim((E + P.W) / 2, 0.18), 1700, 0.0046, orn=1.0, name='vambrace')
    # overlapping blade along the forearm
    v2 = lambda p: vam(p) - 0.0058
    m2 = lambda p: np.maximum(np.maximum(0.056 - (p - E) @ d, (p - E) @ d - 0.205), np.abs((p - E) @ P.hand_fwd) - 0.034 + 0.135 * ((p - E) @ d - 0.05) + 9 * ((p - E) @ o < 0.0))
    out += plate(P, v2, m2, *lim((E + P.W) / 2, 0.18), 520, 0.0046, name='armblade')
    if big:
        for u, l in ((0.080, 0.060), (0.125, 0.048), (0.168, 0.036)):
            b = E + d * u + o * 0.050
            out += spike(b - o * 0.006, b + o * l * 0.75 - d * l * 0.75, o * 0.004, 0.0085, 0.55, STEEL, lambda p: rigging.body_weights(P, p), up=P.hand_fwd, name='fin')
    return out


# ---------------------------------------------------------------------------------- legs
def legs(P):
    x, out = P.J['thighL'][0], []

    def cuisse(p):
        e = P.leg(p) - 0.0145 - 0.005 * ss(0.66, 0.58, p[:, 2])
        return smax(e, np.abs(p[:, 0] - x - 0.004) * 0.62 - p[:, 1] * 0.785 - 0.083 - 0.10 * np.maximum(p[:, 2] - 0.60, 0), 0.006)
    m = lambda p: np.maximum(np.maximum(0.572 - p[:, 2] + 0.22 * np.abs(p[:, 0] - x), p[:, 2] - 0.835), np.maximum(p[:, 1] - 0.036, 0.020 - p[:, 0]))
    out += plate(P, cuisse, m, (0.0, -0.18, 0.53), (0.26, 0.11, 0.87), 1500, 0.0050, name='cuisse')
    kn = lambda p: smax(ellipsoid(p, (x, -0.030, 0.508), (0.064, 0.062, 0.078)), np.abs(p[:, 0] - x) * 0.66 - (p[:, 1] + 0.03) * 0.75 - 0.045, 0.004)
    out += plate(P, kn, lambda p: p[:, 1] + 0.022 + 0.30 * np.abs(p[:, 2] - 0.508), (0.0, -0.12, 0.40), (0.19, 0.04, 0.61), 820, orn=0.5, name='poleyn')
    out += spike((x, -0.084, 0.512), (x, -0.128, 0.545), (0, -0.004, -0.004), 0.0125, 0.8, STEEL, lambda p: rigging.body_weights(P, np.tile(v(x, 0, 0.505), (len(p), 1))), up=(1, 0, 0), name='knee')
    for s, z in ((1, 0.452),):
        f = lambda p: P.leg(p) - 0.0150
        out += plate(P, f, lambda p: np.maximum(np.abs(p[:, 2] - 0.452) - 0.022 + 0.15 * np.abs(p[:, 0] - x), p[:, 1] - 0.0), (0.0, -0.14, 0.40), (0.19, 0.05, 0.50), 300, name='lame')

    def toe(p):
        q = p.copy()
        q[:, 0] = np.abs(q[:, 0])
        q[:, 1] *= -1
        d = chain(q, [(x, -0.056, 0.048), (x + 0.003, 0.040, 0.050), (x + 0.006, 0.120, 0.036), (x + 0.005, 0.208, 0.016)], [0.044, 0.0460, 0.0420, 0.0120], 0.02)
        d = smin(d, capsule(q, (x, -0.022, 0.10), (x, 0.052, 0.078), 0.050, 0.036), 0.03)
        d = smax(d, np.abs(q[:, 0] - x - 0.004) * 0.66 + q[:, 2] * 0.75 + 0.25 * (q[:, 1] - 0.05) - 0.067, 0.005)
        return smax(d, 0.003 - q[:, 2], 0.006)
    out += plate(P, toe, lambda p: p[:, 2] - 0.118, (0.0, -0.24, -0.01), (0.19, 0.13, 0.15), 1500, 0.0048, kind=LEATHER, name='boot')
    for k in range(5):
        y0 = -0.052 - k * 0.030
        g = lambda p, k=k: toe(p) - 0.0075 + k * 0.0007 - 0.0035 * ss(y0_(k) + 0.02, y0_(k) - 0.02, p[:, 1])
        y0_ = lambda k: -0.052 - k * 0.030
        mk = lambda p, y0=y0, k=k: np.maximum((np.abs(p[:, 1] - y0) - 0.022 if k < 4 else np.maximum(p[:, 1] - y0 - 0.022, -0.26 - p[:, 1])), 0.010 - p[:, 2])
        out += plate(P, g, mk, (0.0, -0.26, 0.0), (0.19, 0.03, 0.15), 380 if k < 4 else 600, 0.0050, w=lambda p: rigging.rigid(len(p), 'footL'), name='sabaton')

    def greave(p):
        z = p[:, 2]
        e = smin(P.leg(p) - 0.0150, capsule(p, (x, -0.004, 0.10), (x, -0.004, 0.14), 0.056, 0.050), 0.02) - 0.006 * ss(0.16, 0.10, z)
        return smax(smax(e, np.abs(p[:, 0] - x) * 0.70 - p[:, 1] * 0.714 - 0.0455 - 0.055 * np.maximum(z - 0.20, 0), 0.005), np.abs(p[:, 0] - x) * 0.70 + p[:, 1] * 0.714 - 0.070, 0.010)
    gm = lambda p: np.maximum(0.092 - p[:, 2] + 0.45 * np.maximum(-p[:, 1] - 0.02, 0), p[:, 2] - 0.448 - 0.35 * np.maximum(-p[:, 1], 0) + 0.45 * np.maximum(p[:, 1], 0))
    out += plate(P, greave, gm, (0.0, -0.17, 0.06), (0.20, 0.12, 0.50), 2100, 0.0048, orn=1.0, name='greave')
    return out


# -------------------------------------------------------------------------- hips and cloth
def hip_angle(p):
    return np.abs(np.arctan2(p[:, 0], -(p[:, 1] - 0.004)))


def cone(p):
    """The volume cloth and tassets hang from: clears both thighs."""
    z = p[:, 2]
    r = np.interp(z, [0.20, 0.60, 0.90, 1.00, 1.10], [0.285, 0.232, 0.186, 0.168, 0.150]).astype(F)
    return (np.hypot(p[:, 0] / 1.10, p[:, 1] - 0.004) - r) * 0.92


def hips(P):
    out, wf = [], lambda p: outfit.skirt_weights(P, p)
    for ac, top, bot, half, up in ((0.62, 1.035, 0.735, 0.074, 0.0), (1.50, 1.040, 0.760, 0.084, 0.0045), (2.42, 1.035, 0.790, 0.080, 0.0)):
        for k in range(3):                                                                          # three lames per hanging guard
            zt = top - (top - bot) * (k / 3.0) + (0.022 if k else 0)
            zb = top - (top - bot) * ((k + 1) / 3.0)

            def f(p, ac=ac, k=k, up=up, zt=zt, zb=zb):
                s = np.abs(hip_angle(p) - ac) * 0.19
                e = cone(p) - 0.016 - up + 0.0028 * k - 0.007 * ss(zt, zb, p[:, 2])
                return e + 0.42 * s * ss(0.0, 0.02, s) - 0.010                                       # folded along its middle

            def m(p, ac=ac, half=half, k=k, zt=zt, zb=zb):
                s = np.abs(hip_angle(p) - ac) * 0.19
                w = half * (1 - 0.10 * k)
                return np.maximum(np.maximum(s - w, p[:, 2] - zt), zb - p[:, 2] + (0.50 if k == 2 else 0.22) * (s - w * 0.45))
            out += both(plate(P, f, m, (-0.004, -0.30, zb - 0.07), (0.32, 0.30, zt + 0.02), 520, 0.0056, w=wf, orn=0.8 if k == 2 else 0.0, name='tasset'))

    def rag(p, z0, seed, amp):
        a = np.arctan2(p[:, 0], -p[:, 1])
        c = np.stack([np.cos(a), np.sin(a), 0 * a], 1)
        return z0 + amp * vnoise(c * 3.1, seed) + amp * 0.55 * np.abs(vnoise(c * 11, seed + 1)) + 0.022 * vnoise(c * 34 + p * 3, seed + 2)

    def cloth(p, off, seed):
        a = np.arctan2(p[:, 0], -p[:, 1])
        s = ss(1.02, 0.60, p[:, 2])
        return cone(p) - off - s * (0.017 * np.sin(a * 11 + seed + 0.8 * np.sin(p[:, 2] * 7)) + 0.007 * np.sin(a * 23 + 1.7 * seed))
    for off, z0, seed, kind, amp in ((-0.012, 0.42, 5, CLOTH, 0.13), (0.002, 0.60, 21, CRIMSON, 0.12)):
        slit = lambda p, seed=seed: 0.030 * ss(0.92, 0.45, p[:, 2]) + 0.012 - np.abs(hip_angle(p) - (1.05 if seed == 5 else 0.55)) * 0.2
        m = lambda p, z0=z0, seed=seed, amp=amp, slit=slit: np.maximum(np.maximum(p[:, 2] - 1.055, rag(p, z0, seed, amp) - p[:, 2]), np.where(p[:, 2] < 0.93, slit(p), -1))
        out += plate(P, lambda p, off=off, seed=seed: cloth(p, off, seed), m, (-0.36, -0.36, 0.18), (0.36, 0.36, 1.08), 4200, 0.0078, kind=kind, w=wf, thick=0.003, hem=0.004, name='skirt')
    # belts
    for z, tilt, r, hgt in ((1.052, 0.0, 0.0, 0.021), (1.018, 0.10, 0.006, 0.014)):
        a = np.linspace(0, 2 * np.pi, 72, endpoint=False)
        ring = np.stack([np.sin(a) * 0.176, -np.cos(a) * 0.158 + 0.004, z + tilt * np.sin(a) * 0.17], 1) * v(1, 1, 1)
        ring[:, :2] *= 1 + r / 0.16
        q = tube(ring, ellipse(0.0036, hgt, 10, 0.5), (0, 0, 1), 'armor', (1, 1, 1), closed=True)
        q.w = rigging.body_weights(P, q.p, legs=False)
        out += tag([q], LEATHER)
    bk = lambda p: box(p, (0, -0.166, 1.050), (0.044, 0.014, 0.034), 0.004)
    bk2 = lambda p: smax(bk(p), (np.abs(p[:, 0]) * 0.55 + np.abs(p[:, 2] - 1.050) * 0.62 - p[:, 1] * 0.56 - 0.127), 0.002)
    out += plate(P, bk2, lambda p: np.full(len(p), -1.0), (-0.07, -0.20, 1.0), (0.07, -0.13, 1.10), 420, 0.0036, w=lambda p: rigging.body_weights(P, p, legs=False), name='buckle')
    return out


def mantle(P):
    """Torn cowl round the neck and over the shoulders: it hides the join of helm, plate and cape."""
    def ang(p):
        a = np.arctan2(p[:, 0], -p[:, 1])
        return a, np.stack([np.cos(a), np.sin(a), 0 * a], 1)

    def f(p):
        a, c = ang(p)
        r = np.hypot(p[:, 0], p[:, 1])
        crease = 0.0065 * np.sin(a * 9 + 7 * vnoise(p * 8, 4) + 26 * r)
        roll = capsule(p, (0, 0.004, 1.505), (0, 0.006, 1.530), 0.112, 0.106) - 0.007 * np.sin(p[:, 2] * 210 + 2.2 * np.sin(a * 2 + 0.6) + 3 * vnoise(p * 11, 6))
        return smin(smin(P.torso(p), P.arm(p), 0.06) - 0.046 - crease, roll, 0.030)

    def m(p):
        a, c = ang(p)
        r = np.hypot(p[:, 0] * 0.80, p[:, 1])
        front = ss(1.15, 0.35, np.abs(a))
        reach = 0.158 - 0.034 * front + (0.050 - 0.036 * front) * vnoise(c * 2.6, 31) + 0.024 * np.abs(vnoise(c * 13, 32)) + 0.060 * (p[:, 1] > 0) * ss(0, 0.1, p[:, 1])
        drop = np.maximum(1.50 - p[:, 2], 0) * 0.55
        return np.maximum(r + drop - reach, 0.086 - np.hypot(p[:, 0], p[:, 1] - 0.004))
    return plate(P, f, m, (-0.30, -0.26, 1.20), (0.30, 0.28, 1.60), 5200, 0.0062, kind=CLOTH, w=lambda p: rigging.rigid(len(p), 'chest'), thick=0.004, hem=0.004, name='mantle')


# ---------------------------------------------------------------------------------- helm
def helm(P):
    out, bone = [], lambda p: rigging.rigid(len(p), 'head')
    L = lambda p: fold(P.head_local(p))

    def hull(p):
        q = L(p)
        x, f, z = q.T
        d = ellipsoid(q, (0, -0.016, 0.030), (0.0960, 0.1220, 0.1100))
        d = smin(d, ellipsoid(q, (0, 0.012, -0.050), (0.0840, 0.1020, 0.1000)), 0.03)
        d = smin(d, ellipsoid(q, (0, 0.076, -0.048), (0.054, 0.078, 0.092)), 0.045)
        d = smax(d, x * 0.76 + f * 0.65 - 0.0985 + 0.20 * np.maximum(-0.045 - z, 0), 0.004)            # prow: flat cheeks, a hard keel in front
        d = smax(d, x * 0.62 + z * 0.785 - 0.1130, 0.006)                                            # roof planes
        return smax(d, x * 0.93 - f * 0.37 - 0.0985, 0.010)

    def mask(p):
        x, f, z = L(p).T
        rim = -0.126 - 0.030 * ss(0.02, 0.13, f) + 0.030 * ss(0.0, -0.09, f) - z
        slit = 0.0072 * ss(0.074, 0.040, x) - np.abs(z + 0.0040 - 0.30 * (x - 0.012)) - 9 * (f < 0.01) - 9 * (x < 0.0085) - 9 * (x > 0.072)
        out_ = np.maximum(rim, slit)
        for i in range(4):
            cx = 0.019 + 0.0125 * i
            out_ = np.maximum(out_, np.minimum(0.0024 - np.abs(x - cx), 0.021 - 0.003 * i - np.abs(z + 0.074 - 0.004 * i)) - 9 * (f < 0.01))
        return out_
    out += plate(P, hull, mask, (-0.13, -0.20, 1.49), (0.13, 0.16, 1.86), 6800, 0.0034, w=bone, thick=0.004, hem=0.006, orn=0.7, name='helm')
    # nothing but shadow inside
    inner = lambda p: hull(p) + 0.0125
    out += tag(garment(P, inner, lambda p: 1.55 - p[:, 2], (-0.13, -0.20, 1.52), (0.13, 0.16, 1.86), 0.0070, 700, 0.003, 'armor', (0.02, 0.02, 0.02), weights=bone), CLOTH, None, 0, 'void')

    # brow plate: an overhanging V that gives the slits their glare
    brow = lambda p: hull(p) - 0.0075 - 0.0035 * ss(0.050, 0.012, L(p)[:, 2])

    def bm(p):
        x, f, z = L(p).T
        low = 0.0070 + 0.34 * (x - 0.012) - 0.030 * ss(0.016, 0.0, x) - z
        return np.maximum(np.maximum(low, z - 0.052 - 0.75 * np.maximum(0.05 - x, 0)), -0.030 - f)
    out += plate(P, brow, bm, (-0.13, -0.18, 1.62), (0.13, 0.06, 1.82), 1500, 0.0036, w=bone, thick=0.005, hem=0.005, orn=0.6, name='brow')
    # cheek guards sweeping back from the keel
    cheek = lambda p: hull(p) - 0.0060

    def cm(p):
        x, f, z = L(p).T
        return np.maximum(np.maximum(0.066 - x - 0.25 * np.maximum(-0.03 - z, 0), z + 0.012 - 0.35 * (x - 0.066)), np.maximum(-0.128 - z + 0.5 * np.maximum(0.03 - f, 0), -0.050 - f))
    out += plate(P, cheek, cm, (-0.13, -0.16, 1.53), (0.13, 0.08, 1.72), 1000, 0.0038, w=bone, thick=0.0045, hem=0.004, name='cheek')
    # embers behind the slits
    for s in (1, -1):
        a = P.head_world(np.array([(0.013, 0.1190, -0.0035), (0.030, 0.0990, 0.0014), (0.047, 0.0790, 0.0065), (0.062, 0.0600, 0.0110)], F) * v(s, 1, 1))
        out += rod(spline(a, 12), ellipse(0.0050, 0.0026, 6), (0, 0, 1), np.interp(np.linspace(0, 1, 12), [0, 0.3, 1], [0.7, 1, 0.2])[:, None], GLOW, 'head', 'eye')
    # keel along the crown
    a = np.linspace(0.62, 2.55, 24)
    c = project(hull, P.head_world(np.stack([0 * a, np.cos(a) * 0.118 - 0.014, np.sin(a) * 0.100 + 0.032], 1)), 8, 1.0, 0.03)
    out += rod(c, ellipse(0.0050, 0.013, 8, 0.8), c - P.head_world([[0, -0.014, 0.0]]), np.stack([np.ones(24), np.interp(np.linspace(0, 1, 24), [0, 0.2, 0.7, 1], [0.2, 1, 0.9, 0.1])], 1), STEEL, 'head', 'crest')
    # broken crown: blades swept back from the brow. The right rear one has snapped off
    for s in (1, -1):
        for (x, f, z), (tx, tf, tz), bend, r in (((0.072, 0.036, 0.052), (0.128, -0.120, 0.196), (0.030, -0.004, -0.006), 0.0215),
                                                 ((0.086, -0.012, 0.036), (0.150, -0.170, 0.098), (0.030, 0.000, -0.010), 0.0175),
                                                 ((0.050, 0.060, 0.074), (0.066, -0.040, 0.170), (0.012, 0.016, 0.010), 0.0140)):
            b, t = np.array([x * s, f, z]), np.array([tx * s, tf, tz])
            mid = (b + t) / 2 + np.array(bend) * v(s, 1, 1)
            n = 22
            path = P.head_world(spline([b, mid, t], n))
            sc = np.interp(np.linspace(0, 1, n), [0, 0.10, 0.5, 0.85, 1], [1.0, 1.08, 0.74, 0.30, 0.02])
            if s < 0 and r == 0.0215:                                                                # snapped: ends blunt and jagged
                path, sc = path[:12], sc[:12].copy()
                sc[-1] *= 0.55
            rib = 1 + 0.05 * np.sin(np.arange(len(path)) * 2.1)
            out += rod(path, ellipse(r, r * 0.50, 8, 0.72), (0, 0, 1), (sc * rib)[:, None], HORN, 'head', 'horn')
    return out


@contextmanager
def fewer(k):
    """Borrow a stock builder at a smaller triangle budget."""
    whole = outfit.garment
    outfit.garment = lambda P, o, m, lo, hi, h, tris, *a, **kw: whole(P, o, m, lo, hi, h, int(tris * k), *a, **kw)
    try:
        yield
    finally:
        outfit.garment = whole


FAR = 10.0                                                        # the sword is painted in its own space, far from the body


def sword(P):
    """Godslayer: a slab of black steel split down the middle by the blood it has drunk.
    Local space: +Y along the blade, X towards the edge, Z out of the flat; metres in the game."""
    out = []
    n = 92
    y = np.concatenate([np.linspace(0.105, 1.30, n - 22), np.linspace(1.312, 1.640, 22)])
    w = np.interp(y, [0.105, 0.15, 0.24, 0.30, 0.42, 1.00, 1.26, 1.34, 1.64], [0.046, 0.082, 0.066, 0.058, 0.066, 0.079, 0.094, 0.088, 0.002])
    bite = lambda at: 1 - sum(d * np.clip(1 - np.abs(y - c) / r, 0, 1) for c, r, d in at)          # a few real wounds in the edge, not a ripple
    L, R = w * bite([(0.52, 0.030, 0.20), (0.93, 0.022, 0.13), (1.17, 0.045, 0.26)]), w * bite([(0.71, 0.026, 0.16), (1.05, 0.020, 0.12), (1.40, 0.030, 0.22)])
    t = np.interp(y, [0.105, 0.30, 1.30, 1.64], [0.017, 0.0165, 0.0115, 0.0012])
    full = np.interp(y, [0.28, 0.34, 1.10, 1.24], [0, 1, 1, 0])                                   # the fuller fades out before the point
    sec = [(-1, 0, 0), (-0.70, 0.62, 0), (-0.34, 1, 0), (-0.26, 0.98, 0.52), (0.26, 0.98, 0.52), (0.34, 1, 0), (0.70, 0.62, 0), (1, 0, 0)]
    sec = sec + [(a, -b, c) for a, b, c in sec[-2:0:-1]]
    k = len(sec)
    p = np.zeros((n, k, 3), F)
    for j, (a, b, c) in enumerate(sec):
        p[:, j] = np.stack([a * np.where(a < 0, L, R), y, b * t * (1 - c * full)], 1)
    from meshkit import grid_faces, outward
    f = tris_of(grid_faces(n, k, True))
    p = p.reshape(-1, 3)
    f = outward(p, f)
    flat = p[f].reshape(-1, 3)                                                                    # faceted: ground planes keep hard edges
    q = Part(flat, np.arange(len(flat)).reshape(-1, 3), 'armor')
    out += tag([q], STEEL, lambda p: np.abs(p[:, 0] - FAR) - np.interp(p[:, 1], y, np.minimum(L, R)).astype(F), 0.0, 'sword')

    def bar(path, sec, up, sc, kind):
        q = tube(np.asarray(path, F), sec, up, 'armor', (1, 1, 1), scale=np.asarray(sc, F))
        out.extend(tag([q], kind, None, 0, 'sword'))
    s = np.linspace(0, 1, 16)
    for m in (1, -1):                                                                             # guard: two hooked talons, and parrying lugs on the blade
        bar(spline([(0.012 * m, 0.082, 0), (0.100 * m, 0.066, 0), (0.185 * m, 0.098, 0), (0.232 * m, 0.186, 0)], 16), ellipse(0.0165, 0.0215, 8, 0.7), (0, 0, 1), np.interp(s, [0, 0.35, 0.8, 1], [1.15, 0.9, 0.5, 0.04])[:, None], STEEL)
        bar(spline([(0.052 * m, 0.262, 0), (0.092 * m, 0.284, 0), (0.118 * m, 0.338, 0)], 12), ellipse(0.0070, 0.0150, 6, 0.8), (0, 0, 1), np.linspace(1, 0.05, 12)[:, None], STEEL)
        bar(spline([(0.006 * m, -0.392, 0), (0.030 * m, -0.412, 0), (0.026 * m, -0.452, 0)], 8), ellipse(0.0090, 0.0090, 6, 0.8), (0, 0, 1), np.linspace(1, 0.08, 8)[:, None], STEEL)
    a = np.linspace(0.62 * np.pi, 2.38 * np.pi, 34)                                               # the broken eclipse round a crimson core
    for z in (0.0,):
        bar(np.stack([np.cos(a) * 0.072, 0.118 + np.sin(a) * 0.072, 0 * a + z], 1), ellipse(0.0230, 0.0085, 8, 0.7), (0, 0, 1), np.interp(np.linspace(0, 1, 34), [0, 0.12, 0.88, 1], [0.35, 1, 1, 0.35])[:, None], STEEL)
    z = np.linspace(-0.030, 0.030, 9)
    bar(np.stack([0 * z, 0 * z + 0.118, z], 1), ellipse(0.024, 0.024, 12), (0, 1, 0), np.array([0.1, 0.62, 0.88, 0.98, 1, 0.98, 0.88, 0.62, 0.1])[:, None], GLOW)
    y0 = np.linspace(-0.372, 0.066, 60)
    bar(np.stack([0 * y0, y0, 0 * y0], 1), ellipse(0.0185, 0.0165, 10), (0, 0, 1), (1 + 0.055 * np.sin(y0 * 330) + 0.10 * np.cos(y0 * 9))[:, None], LEATHER)
    y1 = np.linspace(-0.366, -0.436, 9)
    bar(np.stack([0 * y1, y1, 0 * y1], 1), ellipse(0.030, 0.024, 8, 0.8), (0, 0, 1), np.array([0.6, 0.78, 0.7, 0.95, 1.1, 1.0, 0.75, 0.4, 0.05])[:, None], STEEL)
    c, res = P.W + P.arm_dir * 0.074, []
    for q in out:
        loc = q.p.copy()
        q.p = (c + loc[:, :1] * P.arm_dir + loc[:, 1:2] * P.hand_fwd + loc[:, 2:] * np.cross(P.arm_dir, P.hand_fwd)).astype(F)
        q.w = rigging.rigid(len(q.p), 'weaponL')
        m = q.mirrored()
        m.kind, m.mask, m.orn, m.flip, m.label, m.rest = q.kind, q.mask, 0.0, False, 'sword', loc + v(FAR, 0, 0)
        res.append(m)
    return res


def undersuit(P, spec):
    with fewer(0.20):
        return tag(outfit.build_suit(P, spec), MAIL)


def gauntlets(P, spec):
    with fewer(0.28):
        out = outfit.build_hands(P, spec, True)
    for q in out:
        q.kind, q.mask, q.orn, q.flip, q.label = (STEEL if q.mat == 'metal' else LEATHER), None, 0, False, 'hand'
    return out


def build(P, spec):
    left = pauldron(P, True) + arms(P, True)
    right = [q for q in both(pauldron(P, False) + arms(P, False)) if q.flip]
    parts = undersuit(P, spec) + cuirass(P) + gorget(P) + left + right + both(legs(P)) + hips(P) + mantle(P) + gauntlets(P, spec) + helm(P) + sword(P)
    for q in parts:
        q.mat, q.tag = 'armor', q.label or 'x'
        if q.w is None:
            q.w = rigging.body_weights(P, q.p)
    return parts
