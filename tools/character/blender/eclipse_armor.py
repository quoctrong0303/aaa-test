"""What the armoured characters share: plate and cloth builders, limb armour, gauntlets, the Godslayer.

Built on the shared anatomy fields, but every plate keeps its own surface and cut functions so
eclipse_paint.py can engrave borders, wear edges and open cracks exactly where the plate ends.
knight_armor.py and azrael_armor.py put the suits together.
"""
from contextlib import contextmanager

import numpy as np
import outfit
import rigging
from meshkit import Part, boundary_loops, decimate, ellipse, smooth_closed, spline, tris_of, tube
from sdf import F, capsule, chain, compact, ellipsoid, gradient, length, occlusion, project, sculpt, smax, smin, smoothstep as ss, v

STEEL, MAIL, LEATHER, CLOTH, CRIMSON, HORN, GLOW, CHAR, PORCELAIN, SKIN, WRAP, BRASS, BURNT, BONE, LINEN = range(15)


HEMS = (0, 2)                                                     # rings of the turned-in edge; fewer for characters that appear in crowds
DETAIL = 0.36                                                     # share of the authored triangle budget


CRUMBS = False                                                    # set to drop scraps that a ragged mask cuts loose from the cloth


def _held(n, f):
    """Faces that belong to a piece of some size, not to a scrap in the air."""
    c = np.arange(n)
    while True:
        k = c.copy()
        lo = c[f].min(1)
        for i in range(3):
            np.minimum.at(k, f[:, i], lo)
        k = k[k]
        if (k == c).all():
            break
        c = k
    size = np.bincount(c[f[:, 0]], minlength=n)
    return size[c[f[:, 0]]] > 0.04 * size.max()


def garment(P, outer, mask, lo, hi, h, tris, thick=0.004, mat='armor', color=(1, 1, 1), hem=0.010, weights=None, ao_reach=0.045):
    """meshkit.garment without piping. The turned-in edge remembers the rim vertex it hangs from
    (`src`), so it can borrow that texel instead of wasting texture space on hidden strips."""
    p, f = sculpt(outer, lo, hi, h)
    p, f, _ = compact(p, f, (mask(p)[f] < 0).any(1))
    if CRUMBS:
        p, f, _ = compact(p, f, _held(len(p), f))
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
    for l in boundary_loops(t) if HEMS else ():
        inn = -gradient(mask, p[l])
        inn = inn - n[l] * np.einsum('ij,ij->i', inn, n[l])[:, None]
        inn = inn / np.maximum(length(inn)[:, None], 1e-6)
        r1 = p[l] - n[l] * thick
        r2 = r1 + inn * (hem(p[l])[:, None] if callable(hem) else hem) - n[l] * thick * 0.4             # `hem` may narrow with the cloth
        k = len(l)
        rings = 2 * len(HEMS)
        P2 += [p[l], r1, r1, r2][:rings]
        N2 += [-inn, -inn, -n[l], -n[l]][:rings]
        S2 += [l] * rings
        i = np.arange(k)
        j = (i + 1) % k
        for a in HEMS:
            A, B = base + a * k, base + (a + 1) * k
            T2 += [np.stack([A + j, A + i, B + i], 1), np.stack([A + j, B + i, B + j], 1)]
        base += rings * k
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
        if hasattr(q, 'pat'):                                       # cloth (drape.py) brings its pattern along
            s = np.array([-1, 1, 1], F)
            m.pat, m.flat, m.cutout = q.pat, q.flat * s[:2], q.cutout
            for k in ('rest', 'p0', 'n0'):
                setattr(m, k, getattr(q, k) * s)
            m.fine = (q.fine[0] * s, q.fine[1] * s, q.fine[2])
        out.append(m)
    return out


def spike(base, tip, bend, r, flat, kind, w, up=(0, 1, 0), n=16, name=''):
    """A thorn that swells just above its root and curves to a point."""
    b, t = np.asarray(base, F), np.asarray(tip, F)
    a = spline([b, (b + t) / 2 + np.asarray(bend, F), t], n)
    s = np.interp(np.linspace(0, 1, n), [0, 0.12, 0.5, 0.85, 1], [1.0, 1.05, 0.72, 0.28, 0.02])
    return rod(a, ellipse(r, r * flat, 8, 0.75), up, s[:, None] * np.ones((1, 2)), kind, w, name)


def _mix(p, a, b, t):
    w = np.zeros((len(p), len(rigging.BONES)), F)
    w[:, rigging.ID[a]], w[:, rigging.ID[b]] = 1 - t, t
    return w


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


def hip_angle(p):
    return np.abs(np.arctan2(p[:, 0], -(p[:, 1] - 0.004)))


def cone(p):
    """The volume cloth and tassets hang from: clears both thighs."""
    z = p[:, 2]
    r = np.interp(z, [0.20, 0.60, 0.90, 1.00, 1.10], [0.285, 0.232, 0.186, 0.168, 0.150]).astype(F)
    return (np.hypot(p[:, 0] / 1.10, p[:, 1] - 0.004) - r) * 0.92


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
