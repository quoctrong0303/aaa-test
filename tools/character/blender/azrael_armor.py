"""Azrael, the Fallen Sun God: a gilded idol cracked open by its own light.

Same method as eclipse_armor.py (its helpers are reused). One motif, the feather blade, builds the
shoulders, crown, halo, war skirt and sword guard; the left side of him is burnt and broken.
"""
import eclipse_armor as A
import numpy as np
import outfit
import rigging
from eclipse_armor import CHAR, CLOTH, CRIMSON, GLOW, HORN, LEATHER, STEEL, hip_angle, plate, rod, tag
from meshkit import Part, ellipse, frames, grid_faces, outward, spline, tris_of, tube
from sdf import F, box, capsule, ellipsoid, gradient, length, par, project, smax, smin, smoothstep as ss, v, vnoise

SPEC = {
    'seed': 9, 'body': {'sex': 'male', 'height': 1.90, 'muscle': 1.0, 'age': 'adult'},
    'proportions': {'head': 0.94, 'neck': 0.96, 'shoulders': 1.30, 'chest': 1.20, 'waist': 0.92, 'hips': 1.10, 'torso_length': 1.06, 'arm_length': 1.10, 'arm_girth': 1.20, 'hands': 1.32, 'leg_length': 1.13, 'leg_girth': 1.16, 'feet': 1.12},
    'face': {'eye_open': 1.0, 'eye_tilt': 0.10, 'mouth': 1, 'lips': 1.1, 'ears': 'human', 'skin': 'cf9a7e', 'eyes': 'ffaa33'}, 'hair': {'style': 'none', 'color': '000000'},
    'outfit': {'kind': 'armor', 'armor': True, 'main': '1a181c', 'accent': '6d1220', 'metal': 'b08030', 'trim': 'b08030', 'leather': '3a2820', 'glow': 'ffa030', 'cape': True}, 'weapon': {'kind': 'none'},
}

LOOK = {
    'plate': (0.400, 0.225, 0.062), 'worn': (0.900, 0.640, 0.270), 'dirt': (0.030, 0.018, 0.011), 'rough': 0.30, 'grime': 1.2, 'cracks': (11, 25, 0.85),
    'cloth': (0.020, 0.013, 0.015), 'crimson': (0.085, 0.012, 0.014), 'horn': (0.105, 0.062, 0.030), 'horn_metal': 0.85, 'trim': (0.42, 0.24, 0.07),
    'hot': (1.0, 0.27, 0.030), 'core': (0, 0.30, 0.10), 'vein': (0.046, 0.30, 0.46, 1.95, 1.50), 'blade': (0.46, 0.36, 0.22), 'burn': True,
    'wounds': (((0.0, -0.165, 1.335), 0.128, 1.0), ((0.230, -0.02, 1.455), 0.130, 0.9), ((0.300, 0.0, 1.310), 0.105, 0.9), ((0.385, 0.0, 1.205), 0.110, 0.9), ((0.465, 0.0, 1.110), 0.110, 1.0),
               ((0.545, -0.02, 1.000), 0.110, 0.9), ((0.050, -0.090, 1.700), 0.062, 0.9), ((0.050, 0.140, 1.340), 0.120, 0.7), ((-0.095, -0.080, 0.330), 0.120, 0.75), ((0.100, -0.090, 0.560), 0.090, 0.5), ((0.080, 0.170, 1.980), 0.150, 0.7)),
}


def both(parts):
    out = A.both(parts)
    for a, b in zip(parts, out[len(parts):]):
        if hasattr(a, 'edge'):
            b.edge, b.barb = a.edge, a.barb
    return out


def feather(path, normal, width, thick=0.005, kind=STEEL, w='chest', name='feather', prof=None, n=10):
    """A ridged blade along `path`; `normal` faces out of its front. Its three faces share no
    vertices, which keeps the ridge and the edges sharp, and it is engraved with barbs."""
    path = spline(np.asarray(path, F), n) if len(path) < n else np.asarray(path, F)
    n = len(path)
    s = np.linspace(0, 1, n)
    a, b = prof or ([0, 0.10, 0.32, 0.70, 1], [0.55, 0.88, 1.0, 0.66, 0.004])
    r = np.interp(s, a, b).astype(F) * width
    _, up, side = frames(path, normal)
    run = np.concatenate([[0], np.cumsum(length(np.diff(path, axis=0)))])
    rim = lambda k: path + side * (r * k)[:, None]
    crest = path + up * (thick * np.minimum(r / width + 0.25, 1))[:, None]
    p, f, e, g = [], [], [], []
    for x, y, ex, ey in ((rim(1), crest, 0, 1), (crest, rim(-1), 1, 0), (rim(-1) - up * 0.001, rim(1) - up * 0.001, 0, 0)):
        o = len(p) * 2 * n
        q = np.stack([x, y], 1).reshape(-1, 3)
        i = np.arange(n - 1) * 2
        t = np.concatenate([np.stack([i, i + 1, i + 3], 1), np.stack([i, i + 3, i + 2], 1)])
        want = up[n // 3] if ex or ey else -up[n // 3]
        k = t[len(t) // 6]
        if np.cross(q[k[1]] - q[k[0]], q[k[2]] - q[k[0]]) @ want < 0:
            t = t[:, ::-1]
        p.append(q)
        f.append(t + o)
        e.append(np.stack([r * ex, r * ey], 1).ravel())
        g.append(np.stack([run + 0.9 * r * ex, run + 0.9 * r * ey], 1).ravel())
    q = Part(np.concatenate(p).astype(F), np.concatenate(f), 'armor')
    q.w = w(q.p) if callable(w) else rigging.rigid(len(q.p), w)
    q = tag([q], kind, None, 0, name)[0]
    q.edge, q.barb = np.concatenate(e).astype(F), np.concatenate(g).astype(F)
    return [q]


SPEAR = ([0, 0.10, 0.28, 1], [0.40, 0.80, 1.0, 0.004])


def leaf(root, d, l, normal, width, bend=(0, 0, 0), **k):
    root, d = np.asarray(root, F), np.asarray(d, F)
    d = d / np.linalg.norm(d)
    return feather([root, root + d * l * 0.5 + np.asarray(bend, F), root + d * l], normal, width, **k)


def front(f, x, z, lift=0.0, sign=-1):
    """The point where a ray from the front (or the back) meets the surface f."""
    x, z = np.atleast_1d(np.asarray(x, F)), np.atleast_1d(np.asarray(z, F))
    y = np.linspace(0.30, 0, 300).astype(F) * sign
    g = np.stack(np.broadcast_arrays(x[:, None], y[None], z[:, None]), -1).reshape(-1, 3)
    d = par(f, g).reshape(len(x), -1) < 0
    return np.stack([x, y[np.argmax(d, 1)] + lift * sign, z], 1).astype(F)


RES = {'mask': 2.6, 'skull': 1.3, 'helm': 1.5, 'crown': 1.3, 'band': 1.5, 'cuirass': 1.35, 'collar': 1.1, 'buckle': 1.4, 'skirt': 0.6, 'x': 0.75, 'boot': 0.7, 'hand': 0.9}  # share of the texture sheet
SUN = 1.335                                                       # height of the heart


# ------------------------------------------------------------------------------- torso
def cuirass(P):
    def f(p):
        q = A.fold(p)
        x, y, z = q.T
        d = P.torso(p) - 0.028
        d = smin(d, ellipsoid(q, (0.082, -0.098, 1.345), (0.094, 0.052, 0.076)), 0.016)              # an idol's chest, not a man's
        d = smin(d, ellipsoid(q, (0.112, -0.045, 1.215), (0.040, 0.066, 0.070)), 0.03)
        for i, (cz, r) in enumerate(((1.232, 0.030), (1.180, 0.029), (1.128, 0.029))):
            d = smin(d, ellipsoid(q, (0.036 - 0.001 * i, -0.112 + 0.006 * i, cz), (0.040, 0.032, r + 0.002)), 0.011)
        return d

    def hole(p):
        a = np.arctan2(p[:, 0], p[:, 2] - SUN)
        r = 0.036 + 0.017 * np.abs(((a * 8 / (2 * np.pi)) % 1) - 0.5) * 2 + 0.005 * vnoise(p * 60, 3)
        return np.where(p[:, 1] < 0, r - np.hypot(p[:, 0], p[:, 2] - SUN), -1)

    def m(p):
        x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
        low = 1.050 - z
        arm = np.where(z > 1.27, x - 0.174 + 0.55 * np.maximum(z - 1.36, 0), -1.0)
        return np.maximum(np.maximum(np.maximum(z - 1.462, low), arm), hole(p))
    out = plate(P, f, m, (-0.26, -0.25, 0.98), (0.26, 0.21, 1.50), 9500, 0.0048, orn=0.8, thick=0.007, name='cuirass')
    w = lambda p: rigging.rigid(len(p), 'chest')
    core = front(P.torso, 0.0, SUN)[0]
    a = np.linspace(-1, 1, 11)
    c = np.sqrt(np.maximum(1 - a * a, 0.004)) * 0.030
    out += rod(core + np.stack([0 * a, a * 0.016 - 0.010, 0 * a], 1), ellipse(1, 1, 14), (0, 0, 1), c[:, None], GLOW, 'chest', 'core')
    for i in range(16):                                                                              # the sun he was, beaten into the plate
        t = 2 * np.pi * (i + 0.5) / 16
        l = (0.052, 0.088)[i % 2] * (1.12 if np.cos(t) < 0 else 0.92)
        r = np.linspace(0.056, 0.056 + l, 8)
        path = front(f, np.sin(t) * r, SUN + np.cos(t) * r, 0.0035)
        out += feather(path, (0, -1, 0), 0.0110 if i % 2 else 0.0085, 0.0055, STEEL if i % 2 else HORN, w, 'ray', SPEAR, 8)
    return out


def collar(P):
    """Three rings of feathers lying on the shoulders."""
    out = []
    base = lambda p: smin(smin(P.torso(p), P.arm(p), 0.06) - 0.030, capsule(p, (0, 0.0, 1.45), (0, 0.004, 1.52), 0.088, 0.080), 0.03)
    for k, (r0, r1, off, n, wd) in enumerate(((0.110, 0.186, 0.004, 26, 0.0250), (0.092, 0.152, 0.010, 22, 0.0215), (0.076, 0.120, 0.016, 18, 0.0190))):
        a = (2 * np.pi * (np.arange(n) + 0.5 * (k % 2)) / n)[:, None]
        r = r0 + (r1 + np.where(np.cos(a) < -0.3, 0.016, 0) - r0) * np.linspace(0, 1, 7)
        q = np.stack([np.sin(a) * r * 1.16, -np.cos(a) * r, np.interp(r, [0.07, 0.12, 0.19], [1.55, 1.50, 1.42])], -1).reshape(-1, 3)
        q = project(base, q.astype(F), 8, 1.0, 0.03)
        g = gradient(base, q)
        q, g = q.reshape(n, 7, 3), g.reshape(n, 7, 3)
        for i in range(n):
            nm = g[i].mean(0) / np.linalg.norm(g[i].mean(0))
            out += feather(q[i] + nm * (off + np.linspace(0, 0.006, 7)[:, None]), nm, wd, 0.0045, HORN if k == 1 else STEEL, 'chest', 'collar', ([0, 0.4, 0.75, 1], [0.8, 1, 0.8, 0.05]), 7)
    ring = np.linspace(0, 2 * np.pi, 40, endpoint=False)
    q = project(base, np.stack([np.sin(ring) * 0.080, -np.cos(ring) * 0.074, 0 * ring + 1.525], 1).astype(F), 8, 1.0, 0.03)
    q = tube(q * v(1.04, 1.04, 1), ellipse(0.0075, 0.0110, 8), (0, 0, 1), 'armor', (1, 1, 1), closed=True)
    q.w = rigging.rigid(len(q.p), 'chest')
    out += tag([q], STEEL, None, 0, 'band')
    throat = lambda p: smin(P.torso(p) - 0.004, capsule(p, (0, 0.006, 1.42), (0, 0.010, 1.66), 0.066, 0.058), 0.03)
    out += plate(P, throat, lambda p: np.maximum(1.440 - p[:, 2], np.maximum(p[:, 2] - 1.640, np.hypot(p[:, 0], p[:, 1]) - 0.13)), (-0.16, -0.16, 1.40), (0.16, 0.16, 1.68), 1700, 0.0055, kind=CHAR, w=lambda p: A._mix(p, 'chest', 'neck', ss(1.46, 1.56, p[:, 2]) * 0.55), name='throat')
    return out


# ------------------------------------------------------------------------------ shoulders
def shoulder(P, whole):
    """A folded wing over each arm. On the left (whole=False) the fire took half of it.
    It hangs from the body, not from the arm: the arm twists too much to carry anything one-sided."""
    X, Y, Z = np.eye(3, dtype=F)
    C, out = P.S + v(0.026, 0, 0.032), []
    share = lambda u: (lambda p: A._mix(p, 'chest', 'upperL', np.full(len(p), u)))
    for i in range(4):
        c = C + X * (0.004 + 0.024 * i) - Z * 0.036 * i
        r = np.array([0.108 - 0.002 * i, 0.142 - 0.006 * i, 0.108])

        def f(p, c=c, r=r):
            q = p - c
            return smax(ellipsoid(q, (0, 0, 0), r), np.abs(q[:, 1]) * 0.45 + q[:, 2] * 0.70 + q[:, 0] * 0.55 - r[2] * 1.02, 0.010)

        def m(p, c=c, i=i):
            q = p - c
            y = np.abs(q[:, 1])
            return np.maximum(-(q[:, 2] + 0.030 - 0.16 * y), -(q[:, 0] + (0.060 if i == 0 else 0.0)))
        out += plate(P, f, m, c - 0.17, c + 0.17, 1700 if i == 0 else 900, 0.0054, w=share((0.22, 0.32, 0.45, 0.60)[i]), orn=1.0 if i == 0 else 0.0, thick=0.006, name='pauldron')
    rng = np.random.default_rng(5 if whole else 6)
    lost = () if whole else (1, 4)
    for row, (x, z, ln, wd, dx, dz, n, sh) in enumerate(((0.030, 0.096, 0.370, 0.044, 0.72, 0.70, 6, 0.18), (0.078, 0.072, 0.320, 0.042, 0.96, 0.24, 7, 0.26), (0.104, 0.024, 0.250, 0.038, 0.84, -0.50, 7, 0.42))):
        for i in range(n):
            t = i / (n - 1) * 2 - 1                                                                  # -1 front .. 1 back
            dr = X * dx + Z * dz + Y * (0.50 * t + 0.12)
            dr = dr / np.linalg.norm(dr)
            root = C + X * (x - 0.030 * t * t) + Z * (z - 0.012 * t * t) + Y * 0.112 * t - dr * 0.022
            l = ln * (0.72 + 0.28 * np.cos((t - 0.45) * 1.3)) * rng.uniform(0.94, 1.05)
            nm = np.cross(Y, dr)
            nm = nm if nm @ (Z + X * 0.4) > 0 else -nm                                               # their faces look up
            broken = row < 2 and i in lost
            out += leaf(root, dr, l * (0.42 if broken else 1), nm, wd, nm * 0.012, kind=HORN if (i + row) % 3 == 1 else STEEL, w=share(sh), prof=([0, 0.2, 0.8, 1], [0.5, 0.9, 1.0, 0.75]) if broken else None)
    return out


def arms(P, whole):
    E, d, o, Y = P.E, P.arm_dir, P.hand_out, v(0, 1, 0)
    out = [q for q in A.arms(P, False) if q.label not in ('elbow', 'armblade')]
    S = P.S
    g = lambda p: P.arm(p) - 0.0200
    out += plate(P, g, lambda p: np.abs((p - S) @ d - 0.120) - 0.052, S + d * 0.12 - 0.17, S + d * 0.12 + 0.17, 900, 0.0054, orn=0.6, name='rerebrace')
    w = lambda p: rigging.body_weights(P, np.tile(E + d * 0.12, (len(p), 1)))
    for i, (u, l, y) in enumerate(((0.200, 0.250, 0.018), (0.168, 0.205, 0.004), (0.136, 0.160, -0.010))):   # swept back over the elbow
        if not whole and i == 0:
            continue
        out += leaf(E + d * u + o * (0.040 + 0.004 * i) + Y * y, -d * 0.93 + o * (0.36 + 0.13 * i) + Y * 0.10, l, o, 0.021, o * 0.012, w=w, thick=0.006, kind=HORN if i == 1 else STEEL)
    return out


# ---------------------------------------------------------------------------------- legs
def legs(P):
    x, out = P.J['thighL'][0], [q for q in A.legs(P) if q.label != 'knee']
    kn = lambda p: rigging.body_weights(P, np.tile(v(x, 0, 0.515), (len(p), 1)))
    for i, t in enumerate((-1.0, -0.5, 0, 0.5, 1.0)):                                                # a rising sun on the knee
        out += leaf((x + np.sin(t) * 0.020, -0.094 + 0.016 * abs(t), 0.510 + np.cos(t) * 0.018), (np.sin(t), 0.02 + 0.30 * abs(t), np.cos(t)), 0.112 - 0.030 * abs(t), (0, -1, 0.1), 0.0125, (0, -0.004, 0), w=kn, n=8, kind=HORN if i % 2 else STEEL)
    out += leaf((x, -0.075, 0.440), (0, -0.13, -1), 0.300, (0, -1, 0), 0.020, (0, -0.004, 0), w=lambda p: rigging.body_weights(P, p), thick=0.010, n=14)
    an = lambda p: rigging.body_weights(P, np.tile(v(x, 0, 0.17), (len(p), 1)))
    for i, (l, h) in enumerate(((0.200, 0.62), (0.160, 0.24), (0.120, -0.10))):                      # winged heels
        out += leaf((x + 0.052, 0.006 + 0.006 * i, 0.150 - 0.018 * i), (0.36, 0.86, h), l, (1, -0.3, 0), 0.018, (0.006, 0, 0.006), w=an, n=8, kind=HORN if i == 1 else STEEL)
    return out


# -------------------------------------------------------------------------- hips and cloth
def hips(P):
    out, wf = [], lambda p: outfit.skirt_weights(P, p)

    def hang(a, z0, l, off, wd, kind):
        z = np.linspace(z0, z0 - l, 14)
        r = np.interp(z, [0.20, 0.60, 0.90, 1.00, 1.10], [0.285, 0.232, 0.186, 0.168, 0.150]) + off + 0.020 * np.linspace(0, 1, 14) ** 2
        n = v(np.sin(a), -np.cos(a), 0.12)
        return feather(np.stack([np.sin(a) * r * 1.10, -np.cos(a) * r + 0.004, z], 1), n, wd, 0.0075, kind, wf, 'tasset', ([0, 0.1, 0.70, 0.88, 1], [0.78, 0.90, 1.0, 0.62, 0.01]), 14)
    for s in (1, -1):
        for i in range(6):
            out += hang(s * (0.56 + 0.40 * i), 1.030, 0.400 - 0.012 * abs(i - 2), 0.010, 0.046, HORN if i % 2 else STEEL)
        for i in range(6):
            out += hang(s * (0.40 + 0.40 * i), 1.045, 0.255, 0.022, 0.043, STEEL)
        for i in range(6):
            out += hang(s * (0.56 + 0.40 * i), 1.052, 0.130, 0.032, 0.036, HORN if i % 2 else STEEL)

    def rag(p, z0, seed, amp):
        a = np.arctan2(p[:, 0], -p[:, 1])
        c = np.stack([np.cos(a), np.sin(a), 0 * a], 1)
        return z0 + amp * vnoise(c * 3.1, seed) + amp * 0.55 * np.abs(vnoise(c * 11, seed + 1)) + 0.018 * vnoise(c * 34 + p * 3, seed + 2)

    def cloth(p, off, seed):
        a = np.arctan2(p[:, 0], -p[:, 1])
        s = ss(1.02, 0.60, p[:, 2])
        return A.cone(p) - off - s * (0.018 * np.sin(a * 10 + seed + 0.8 * np.sin(p[:, 2] * 6)) + 0.007 * np.sin(a * 23 + 1.7 * seed))
    inner = lambda p: np.maximum(np.maximum(p[:, 2] - 1.050, rag(p, 0.30, 5, 0.11) - p[:, 2]), np.where(p[:, 2] < 0.93, (1.62 + 0.12 * ss(0.9, 0.4, p[:, 2]) - hip_angle(p)) * 0.2, -1))
    out += plate(P, lambda p: cloth(p, -0.014, 5), inner, (-0.36, -0.36, 0.10), (0.36, 0.36, 1.08), 4400, 0.0080, kind=CLOTH, w=wf, thick=0.003, hem=0.004, name='skirt')

    def panel(p):                                                                                     # tabard in front, a train behind
        a = hip_angle(p)
        side = np.where(a < 1.5, a - 0.40 + 0.10 * ss(0.9, 0.3, p[:, 2]), 2.62 - a) * 0.21
        return np.maximum(np.maximum(p[:, 2] - 1.055, side), rag(p, 0.33, 21, 0.09) - p[:, 2])
    out += plate(P, lambda p: cloth(p, 0.004, 5), panel, (-0.36, -0.36, 0.12), (0.36, 0.36, 1.08), 3400, 0.0078, kind=CRIMSON, w=wf, thick=0.004, hem=0.005, name='tabard')
    a = np.linspace(0, 2 * np.pi, 64, endpoint=False)
    bw = lambda p: rigging.body_weights(P, p, legs=False)
    for z, r, h in ((1.060, 0.004, 0.020), (1.088, -0.004, 0.009), (1.034, 0.006, 0.009)):
        q = tube(np.stack([np.sin(a) * (0.176 + r), -np.cos(a) * (0.160 + r) + 0.002, 0 * a + z], 1), ellipse(0.0060, h, 8, 0.6), (0, 0, 1), 'armor', (1, 1, 1), closed=True)
        q.w = bw(q.p)
        out += tag([q], HORN if h > 0.01 else STEEL)
    c = v(0, -0.172, 1.058)
    t = np.linspace(0, 1, 7)
    out += rod(c + np.stack([0 * t, 0.008 - 0.020 * t, 0 * t], 1), ellipse(0.040, 0.040, 20), (0, 0, 1), np.interp(t, [0, 0.5, 0.8, 1], [1, 1, 0.86, 0.60])[:, None], STEEL, bw, 'buckle')
    out += rod(c + np.stack([0 * t, -0.008 - 0.012 * t, 0 * t], 1), ellipse(0.019, 0.019, 12), (0, 0, 1), np.sqrt(np.maximum(1 - t * t, 0.01))[:, None], GLOW, bw, 'buckle')
    for i in range(12):
        t = 2 * np.pi * i / 12
        out += leaf(c + v(np.sin(t), 0.02, np.cos(t)) * 0.034, (np.sin(t), 0.10, np.cos(t)), 0.050 if i % 2 else 0.032, (0, -1, 0), 0.0085, w=bw, n=6, name='buckle')
    return out


# ---------------------------------------------------------------------------------- head
def head(P):
    out, bone = [], lambda p: rigging.rigid(len(p), 'head')
    skull = lambda p: P.head(p, ears=False)

    def brk(p):                                                                                       # > 0 where the left brow and cheek have fallen away
        x, f, z = P.head_local(p).T
        jag = 0.010 * vnoise(p * 55, 8) + 0.005 * vnoise(p * 140, 9)
        return np.minimum(np.minimum(x - 0.010 - 0.30 * (z - 0.02) + jag, z + 0.040 - 0.35 * x + jag), 0.075 - z)

    def face(p):
        c = P.head_world([[0, -0.02, 0.0]])                                                           # the same face one size up: an offset would swell the lips
        return skull(c + (p - c) / 1.085) * 1.085

    def eye(p):
        q = P.head_local(p)
        q[:, 0] = np.abs(q[:, 0])
        return np.minimum(0.0022 - P.lid_opening(q / 1.085 - v(0, 0.0016, 0)), 0.024 - np.hypot(q[:, 0] - P.eye[0], q[:, 2] - P.eye[2])) - 9 * (q[:, 1] < 0.02)

    def fm(p):
        x, f, z = P.head_local(p).T
        rim = np.maximum(-0.119 - z, 0.012 - f + 0.35 * np.maximum(z, 0) - 0.55 * np.maximum(-0.03 - z, 0))
        return np.maximum(np.maximum(np.maximum(rim, z - 0.082), brk(p)), eye(p))
    out += plate(P, face, fm, (-0.11, -0.15, 1.54), (0.11, 0.07, 1.80), 9000, 0.0028, w=bone, thick=0.0045, hem=0.004, name='mask')
    out += plate(P, lambda p: skull(p) + 0.002, lambda p: 1.560 - p[:, 2], (-0.10, -0.13, 1.54), (0.10, 0.14, 1.82), 3000, 0.0048, w=bone, kind=CHAR, name='skull')
    for s in (1, -1):
        a = np.linspace(-1, 1, 9)
        c = P.head_world(np.array([P.eye * v(s, 1, 1)], F) - v(0, 0.0005, 0))[0]
        out += rod(c + np.stack([a * 0.0135, 0 * a, a * s * 0.0], 1), ellipse(1, 1, 10), (0, 0, 1), (np.sqrt(np.maximum(1 - a * a, 0.004)) * 0.0138)[:, None], GLOW, 'head', 'eye')

    def helm(p):
        q = A.fold(P.head_local(p))
        d = ellipsoid(q, (0, -0.022, 0.032), (0.0930, 0.1130, 0.0990))
        return smin(d, ellipsoid(q, (0, -0.045, -0.050), (0.0800, 0.0800, 0.0900)), 0.04)

    def hm(p):
        x, f, z = P.head_local(p).T
        x = np.abs(x)
        brow = np.where(f > 0.0, 0.056 + 0.20 * np.maximum(0.05 - x, 0) - z, -1)
        return np.maximum(np.maximum(brow, -0.112 - z), np.where(z < 0.060, f - 0.008 + 0.25 * np.maximum(-z, 0), -1))
    out += plate(P, helm, hm, (-0.12, -0.13, 1.54), (0.12, 0.17, 1.84), 3600, 0.0042, w=bone, thick=0.005, orn=0.8, name='helm')

    a = np.linspace(-2.5, 2.5, 46)                                                                    # brow band
    band = lambda a, z, r=0.0: np.stack([np.sin(a) * (0.0935 + r), np.cos(a) * (0.1135 + r) - 0.020, z - 0.030 * (1 - np.cos(a)) / 2], 1)
    out += rod(P.head_world(band(a, 0.066, 0.002)), ellipse(0.0050, 0.0125, 8, 0.6), (0, 0, 1), np.ones((46, 1)), STEEL, 'head', 'band')
    for i in range(15):                                                                               # crown of rays, three of them gone with the brow
        t = (i - 7) * 0.262
        root = P.head_world(band(np.array([t]), 0.066, 0.004))[0]
        out_ = v(np.sin(t), -np.cos(t), 0)
        l = (0.225 if i == 7 else 0.185 - 0.006 * abs(i - 7)) if i % 2 else 0.110
        snapped = i in (9, 11)
        out += leaf(root, out_ * (0.22 + 0.10 * (i % 2)) + v(0, 0.06, 1), l * (0.36 if snapped else 1), out_, 0.0165 if i % 2 else 0.0115, out_ * 0.006, w='head', n=8, name='crown', kind=STEEL if i % 2 else HORN,
                    prof=([0, 0.3, 1], [0.8, 1, 0.8]) if snapped else ([0, 0.2, 0.55, 1], [0.7, 1, 0.72, 0.01]))
    return out


def halo(P):
    """The sun he carried. It stands behind his head and no longer closes."""
    out, c, G = [], v(0, 0.165, 1.740), 0.55
    at = lambda a, r, y=0.0: c + np.stack([np.sin(a) * r, 0 * a + y, np.cos(a) * r], 1)
    bone = 'chest'
    a = np.linspace(G + 0.42, 2 * np.pi - G + 0.42, 72)                                              # the gap opens over his burnt shoulder
    end = np.interp(np.linspace(0, 1, 72), [0, 0.02, 0.98, 1], [0.45, 1, 1, 0.45])[:, None]
    up = at(a, 1.0) - c
    out += rod(at(a, 0.262), ellipse(0.0085, 0.0210, 8, 0.65), up, end, STEEL, bone, 'halo')
    out += rod(at(a, 0.231, -0.003), ellipse(0.0040, 0.0050, 6), up, end, GLOW, bone, 'halo')
    b = np.linspace(G + 0.62, 2 * np.pi - G + 0.30, 60)
    out += rod(at(b, 0.208), ellipse(0.0060, 0.0085, 6, 0.7), at(b, 1.0) - c, np.ones((60, 1)), HORN, bone, 'halo')
    for i in range(24):
        t = 2 * np.pi * i / 24
        g = (t - 0.42 + np.pi) % (2 * np.pi) - np.pi
        if abs(g) < G + 0.04:
            continue
        low = np.cos(t) < -0.80                                                                       # behind the shoulders: hidden, keep it short
        l = 0.05 if low else (0.175 if i % 2 == 0 else 0.095) + (0.055 if i % 6 == 0 else 0)
        n = v(np.sin(t), 0, np.cos(t))
        out += leaf(c + n * 0.278, n + v(0, 0.10, 0), l, (0, -1, 0), 0.0230 if i % 2 == 0 else 0.0150, w=bone, thick=0.009, n=8, prof=SPEAR, name='halo', kind=STEEL if i % 2 == 0 else HORN)
    for t, r, l in ((0.18, 0.300, 0.11), (0.50, 0.325, 0.15), (0.80, 0.292, 0.09)):                   # splinters still hanging in the gap
        q = np.linspace(t - 0.09, t + 0.09, 6)
        out += rod(at(q, r - 0.020, 0.010), ellipse(0.0085, 0.0190, 6, 0.65), at(q, 1.0) - c, np.array([0.3, 0.9, 1, 1, 0.8, 0.2])[:, None], STEEL, bone, 'halo')
        n = v(np.sin(t + 0.10), 0, np.cos(t + 0.10))
        out += leaf(c + n * (r + 0.030), n, l, (0, -1, 0), 0.0170, w=bone, n=6, name='halo')
    for s in (1, -1):                                                                                 # what holds it to his back
        out += rod(spline([(s * 0.050, 0.120, 1.400), (s * 0.110, 0.185, 1.500), (s * 0.135, 0.168, 1.580)], 10), ellipse(0.0100, 0.0070, 6), (0, 1, 0), np.linspace(1.2, 0.7, 10)[:, None], HORN, bone, 'halo')
    return out


# --------------------------------------------------------------------------------- sword
def sword(P):
    """Dawnbreaker: a ray of the sun forged into a slab, split by the light it still holds."""
    out = []
    y = np.concatenate([np.linspace(0.250, 1.74, 70), np.linspace(1.752, 2.120, 22)])
    n = len(y)
    w = np.interp(y, [0.25, 0.34, 0.46, 0.62, 0.90, 1.40, 1.70, 1.80, 2.12], [0.062, 0.078, 0.116, 0.088, 0.092, 0.112, 0.128, 0.116, 0.002])
    bite = lambda at: 1 - sum(d * np.clip(1 - np.abs(y - c) / r, 0, 1) for c, r, d in at)
    L, R = w * bite([(0.74, 0.030, 0.18), (1.22, 0.050, 0.28), (1.58, 0.022, 0.12)]), w * bite([(0.98, 0.026, 0.15), (1.45, 0.030, 0.16), (1.86, 0.040, 0.26)])
    t = np.interp(y, [0.25, 0.46, 1.70, 2.12], [0.024, 0.024, 0.0155, 0.0015])
    full = np.interp(y, [0.34, 0.44, 1.52, 1.70], [0, 1, 1, 0])
    sec = [(-1, 0, 0), (-0.72, 0.55, 0), (-0.34, 1, 0), (-0.27, 0.98, 0.50), (0.27, 0.98, 0.50), (0.34, 1, 0), (0.72, 0.55, 0), (1, 0, 0)]
    sec = sec + [(a, -b, c) for a, b, c in sec[-2:0:-1]]
    k = len(sec)
    p = np.zeros((n, k, 3), F)
    for j, (a, b, c) in enumerate(sec):
        p[:, j] = np.stack([a * np.where(a < 0, L, R), y, b * t * (1 - c * full)], 1)
    f = tris_of(grid_faces(n, k, True))
    p = p.reshape(-1, 3)
    flat = p[outward(p, f)].reshape(-1, 3)
    q = Part(flat, np.arange(len(flat)).reshape(-1, 3), 'armor')
    out += tag([q], STEEL, lambda p: np.abs(p[:, 0] - A.FAR) - np.interp(p[:, 1], y, np.minimum(L, R)).astype(F), 0.0, 'sword')

    def bar(path, sec, up, sc, kind):
        q = tube(np.asarray(path, F), sec, up, 'armor', (1, 1, 1), scale=np.asarray(sc, F))
        out.extend(tag([q], kind, None, 0, 'sword'))

    def ray(*a, **kw):
        q = leaf(*a, w='chest', **kw)
        q[0].label = 'sword'
        out.extend(q)
    c = v(0, 0.200, 0)
    a = np.linspace(0, 2 * np.pi, 40)
    bar(c + np.stack([np.cos(a), np.sin(a), 0 * a], 1) * 0.098, ellipse(0.0200, 0.0110, 8, 0.7), (0, 0, 1), np.ones((40, 1)), STEEL)
    z = np.linspace(-1, 1, 11)
    bar(c + np.stack([0 * z, 0 * z, z * 0.040], 1), ellipse(0.046, 0.046, 16), (0, 1, 0), np.sqrt(np.maximum(1 - z * z, 0.004))[:, None], GLOW)
    for s in (1, -1):                                                                                 # wings for a guard, laid along the blade
        for i, (g, l) in enumerate(((0.45, 0.260), (0.80, 0.235), (1.16, 0.200), (1.52, 0.150))):
            n = v(np.sin(g) * s, np.cos(g), 0)
            for z in (1, -1):
                ray(c + n * 0.092 + v(0, 0, z * 0.004), n, l, (0, 0, z), 0.026, v(s * 0.010, -0.006, 0), n=8, thick=0.013, kind=HORN if i % 2 else STEEL)
        n = v(s * 0.80, -0.60, 0)
        ray(c + n * 0.096, n, 0.075, (0, 0, 1), 0.016, n=6, thick=0.010)
    y0 = np.linspace(-0.420, 0.100, 60)
    bar(np.stack([0 * y0, y0, 0 * y0], 1), ellipse(0.0230, 0.0210, 10), (0, 0, 1), (1 + 0.055 * np.sin(y0 * 260) + 0.08 * np.cos(y0 * 8))[:, None], LEATHER)
    y1 = np.linspace(-0.410, -0.500, 9)
    bar(np.stack([0 * y1, y1, 0 * y1], 1), ellipse(0.036, 0.030, 10, 0.8), (0, 0, 1), np.array([0.7, 0.85, 0.75, 1.0, 1.15, 1.05, 0.8, 0.45, 0.05])[:, None], STEEL)
    for i in range(6):
        g = 2 * np.pi * i / 6
        n = v(np.sin(g), 0, np.cos(g))
        ray(v(0, -0.440, 0) + n * 0.030, n * 0.6 + v(0, -0.8, 0), 0.070, n, 0.012, n=6)
    o, res = P.W + P.arm_dir * 0.074, []
    for q in out:
        loc = q.p.copy()
        q.p = (o + loc[:, :1] * P.arm_dir + loc[:, 1:2] * P.hand_fwd + loc[:, 2:] * np.cross(P.arm_dir, P.hand_fwd)).astype(F)
        q.w = rigging.rigid(len(q.p), 'weaponL')
        m = q.mirrored()
        m.kind, m.mask, m.orn, m.flip, m.label, m.rest = q.kind, q.mask, 0.0, False, 'sword', loc + v(A.FAR, 0, 0)
        if hasattr(q, 'edge'):
            m.edge, m.barb = q.edge, q.barb
        res.append(m)
    return res


def undersuit(P, spec):
    with A.fewer(0.20):
        return tag(outfit.build_suit(P, spec), CHAR)                                                  # there is no man inside, only cinder


def build(P, spec):
    A.DETAIL = 0.30
    left = shoulder(P, False) + arms(P, False)
    right = [q for q in both(shoulder(P, True) + arms(P, True)) if q.flip]
    parts = undersuit(P, spec) + cuirass(P) + collar(P) + left + right + both(legs(P)) + hips(P) + A.gauntlets(P, spec) + head(P) + halo(P) + sword(P)
    for q in parts:
        q.mat, q.tag = 'armor', q.label or 'x'
        if q.kind == STEEL and q.label in ('cuisse', 'rerebrace', 'couter', 'lame'):
            q.kind = HORN                                             # bronze between the gilded plates
        if q.w is None:
            q.w = rigging.body_weights(P, q.p)
    return parts
