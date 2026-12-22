"""Weapons, modelled along +Y (blade), X (edge), Z (flat) with the grip at the origin."""
import numpy as np
from meshkit import Part, ellipse, grid_faces, spline, sweep, tris_of, tube, outward
from sdf import F, length, v
from spec import lin


def blade(profile, fuller=0.45, n=44):
    """profile: (y, half width, half thickness, sideways offset). Hollow-ground diamond section."""
    a = spline(np.array(profile, F), n)
    sec = np.array([[-1, 0], [-0.72, 0.52], [-0.28, 1.0], [0, 1 - fuller], [0.28, 1.0], [0.72, 0.52], [1, 0], [0.72, -0.52], [0.28, -1.0], [0, fuller - 1], [-0.28, -1.0], [-0.72, -0.52]], F)
    w, t = np.maximum(a[:, 1], 0.0004), np.maximum(a[:, 2], 0.0004)
    p = np.stack([a[:, 3:4] + sec[None, :, 0] * w[:, None], np.repeat(a[:, :1], 12, 1), sec[None, :, 1] * t[:, None]], -1).reshape(-1, 3).astype(F)
    f = grid_faces(n, 12, True)
    i = np.arange(12)
    j = (i + 1) % 12
    p = np.concatenate([p, [[a[0, 3], a[0, 0], 0], [a[-1, 3], a[-1, 0], 0]]]).astype(F)
    m = n * 12
    f = np.concatenate([f, np.stack([np.full(12, m), j, i, i], 1), np.stack([np.full(12, m + 1), (n - 1) * 12 + i, (n - 1) * 12 + j, (n - 1) * 12 + j], 1)])
    t = tris_of(outward(p, f))
    return p[t].reshape(-1, 3), np.arange(len(t) * 3).reshape(-1, 3)            # faceted: every plane keeps a hard edge


def grip(y0, y1, r, o):
    n = 26
    y = np.linspace(y0, y1, n)
    path = np.stack([0 * y, y, 0 * y], 1)
    out = [tube(path, ellipse(r, r * 0.80, 12), (0, 0, 1), 'leather', lin('241a16'), scale=(1 + 0.10 * np.sin(np.linspace(0, np.pi, n)))[:, None])]
    k = int((y1 - y0) / 0.013)
    a = np.linspace(0, 2 * np.pi * k, k * 12)
    yy = np.linspace(y0 + 0.006, y1 - 0.006, len(a))
    h = np.stack([np.cos(a) * r * 1.09, yy, np.sin(a) * r * 0.89], 1)
    out.append(tube(h, ellipse(0.0030, 0.0014, 5), h * v(1, 0, 1), 'leather', lin('3c2a22')))
    return out


def ring(c, r, th, a0, a1, n, mat, col, taper=False):
    a = np.linspace(a0, a1, n)
    p = np.stack([c[0] + np.cos(a) * r, c[1] + np.sin(a) * r, np.full(n, c[2])], 1)
    return tube(p, ellipse(th, th, 8), (0, 0, 1), mat, col, scale=(np.interp(np.linspace(0, 1, n), [0, 0.2, 0.8, 1], [0.15, 1, 1, 0.15]) if taper else np.ones(n))[:, None])


def make(kind, spec):
    o = spec['outfit']
    tr, st = lin(o['trim']), lin('969ba6')
    gl = lin(o['glow']) if o['glow'] else None
    dark = lin(o['metal'])
    P = []
    if kind in ('sword', 'greatsword'):
        k = 1.0 if kind == 'sword' else 1.42
        w = 0.024 if kind == 'sword' else 0.040
        L = 0.92 * k
        gy = 0.085 if kind == 'sword' else 0.10
        P += grip(-0.115 * k * (1.0 if kind == 'sword' else 1.35), gy - 0.012, 0.0135, o)
        pb = -0.115 * k * (1.0 if kind == 'sword' else 1.35)
        P.append(tube(np.stack([np.zeros(9), pb + np.linspace(0.006, -0.050, 9), np.zeros(9)], 1), ellipse(0.020, 0.015, 10), (0, 0, 1), 'trim', tr, scale=np.array([0.62, 0.80, 0.62, 0.95, 1.12, 1.0, 0.62, 0.40, 0.08])[:, None]))
        # swept crossguard with a ring that frames the core
        for s in (1, -1):
            a = spline([(0.006 * s, gy, 0, 1.0), (0.045 * s, gy + 0.004, 0, 0.80), (0.085 * s * k ** 0.5, gy + 0.020, 0, 0.62), (0.108 * s * k ** 0.5, gy + 0.052, 0, 0.10)], 16)
            P.append(tube(a[:, :3], ellipse(0.0115, 0.0125, 8, 0.8), (0, 0, 1), 'trim', tr, scale=a[:, 3:]))
        P.append(ring((0, gy + 0.006, 0), 0.026, 0.0052, 0, 2 * np.pi, 30, 'metal', dark))
        core = np.stack([np.zeros(7), np.full(7, gy + 0.006), np.linspace(-0.014, 0.014, 7)], 1)
        P.append(tube(core, ellipse(0.0165, 0.0165, 12), (0, 1, 0), 'glow' if gl else 'metal', gl or lin('6a1420'), scale=np.array([0.2, 0.75, 0.96, 1, 0.96, 0.75, 0.2])[:, None]))
        pts = [(gy + 0.012, w * 0.86, 0.0062, 0), (gy + 0.05, w * 1.12, 0.0060, 0), (gy + 0.10, w * 0.94, 0.0056, 0), (gy + L * 0.55, w * 0.90, 0.0050, 0), (gy + L * 0.86, w * 0.92, 0.0042, 0), (gy + L * 0.94, w * 0.62, 0.0036, 0), (gy + L, 0.0006, 0.0008, 0)]
        p, f = blade(pts, 0.5)
        P.append(Part(p, f, 'blade', st))
        if gl:
            for i, y in enumerate(np.linspace(gy + 0.12, gy + L * 0.62, 8)):
                for z in (1, -1):
                    s = 0.0040 + 0.0012 * (i % 2)
                    pth = np.array([(-s, y - 0.012, 0.0034 * z), (s * (1 if i % 3 else -1), y, 0.0034 * z), (-s * (i % 2), y + 0.014, 0.0034 * z)], F)
                    P.append(tube(pth, ellipse(0.0013, 0.0009, 4), (0, 0, z), 'glow', gl))
    elif kind == 'katana':
        P += grip(-0.135, 0.075, 0.0135, o)
        P.append(tube(np.array([(0, 0.078, 0), (0, 0.081, 0), (0, 0.086, 0)], F), ellipse(0.038, 0.034, 20, 0.85), (0, 0, 1), 'trim', tr, scale=np.array([0.95, 1, 0.95])[:, None]))
        P.append(tube(np.array([(0, -0.150, 0), (0, -0.142, 0), (0, -0.132, 0)], F), ellipse(0.0155, 0.0125, 12), (0, 0, 1), 'trim', tr))
        y = np.linspace(0.086, 0.88, 9)
        c = -0.030 * ((y - 0.086) / 0.79) ** 2
        pts = [(yy, 0.0155 * (1 - 0.20 * (yy - 0.086) / 0.79), 0.0036, cc) for yy, cc in zip(y, c)] + [(0.925, 0.0085, 0.0028, -0.038), (0.955, 0.0005, 0.0006, -0.050)]
        p, f = blade(pts, -0.15)
        P.append(Part(p, f, 'blade', st))
    elif kind == 'daggers':
        P += grip(-0.060, 0.050, 0.0115, o)
        P.append(ring((0, -0.078, 0), 0.0150, 0.0036, 0, 2 * np.pi, 20, 'trim', tr))
        for s in (1, -1):
            a = spline([(0.002 * s, 0.056, 0, 1), (0.026 * s, 0.054, 0, 0.85), (0.046 * s, 0.070, 0, 0.1)], 10)
            P.append(tube(a[:, :3], ellipse(0.0070, 0.0085, 8), (0, 0, 1), 'trim', tr, scale=a[:, 3:]))
        p, f = blade([(0.058, 0.0135, 0.0042, 0), (0.12, 0.0165, 0.0040, 0.002), (0.22, 0.0140, 0.0034, 0.003), (0.29, 0.0080, 0.0026, -0.004), (0.335, 0.0004, 0.0006, -0.016)], 0.5, 26)
        P.append(Part(p, f, 'blade', st))
    elif kind == 'staff':
        y = np.linspace(-0.86, 0.80, 60)
        wob = 0.0035 * np.sin(y * 9)
        P.append(tube(np.stack([wob, y, 0.003 * np.cos(y * 7)], 1), ellipse(0.0135, 0.0125, 10), (0, 0, 1), 'leather', lin('2c1e18'), scale=(1 + 0.07 * np.sin(y * 40) * (np.abs(y) > 0.14))[:, None]))
        P += grip(-0.10, 0.10, 0.0145, o)
        for yy in (-0.80, -0.30, 0.30, 0.74):
            P.append(tube(np.stack([np.zeros(5), yy + np.linspace(-0.018, 0.018, 5), np.zeros(5)], 1), ellipse(0.0185, 0.0185, 12), (0, 0, 1), 'trim', tr, scale=np.array([0.8, 1, 0.9, 1, 0.8])[:, None]))
        P.append(ring((0, 0.900, 0), 0.092, 0.0085, -0.32 * np.pi, 1.18 * np.pi, 44, 'trim', tr, True))
        P.append(ring((0, 0.905, 0), 0.066, 0.0050, 0.10 * np.pi, 1.52 * np.pi, 36, 'metal', dark, True))
        c = np.stack([np.zeros(9), 0.905 + np.linspace(-0.044, 0.044, 9), np.zeros(9)], 1)
        P.append(tube(c, ellipse(0.026, 0.026, 6), (0, 0, 1), 'glow', gl or lin('60a0ff'), scale=np.array([0.02, 0.45, 0.8, 0.98, 1, 0.98, 0.8, 0.45, 0.02])[:, None]))
        for s in (1, -1):
            a = spline([(0, 0.79, 0, 1), (0.030 * s, 0.825, 0, 0.8), (0.040 * s, 0.862, 0, 0.5), (0.028 * s, 0.888, 0, 0.1)], 12)
            P.append(tube(a[:, :3], ellipse(0.0075, 0.0075, 7), (0, 0, 1), 'trim', tr, scale=a[:, 3:]))
    return P


def frame(P):
    """Where the left hand closes: origin, blade axis, edge axis. Mirrored for the right."""
    c = P.W + (P.arm_dir * 0.074 - P.hand_out * 0.030) * P.hand_s
    return c, P.hand_fwd, P.arm_dir


def build_weapons(P, spec):
    kind = spec['weapon']['kind']
    if kind == 'none':
        return []
    c, y, x = frame(P)
    out = []
    for q in make(kind, spec):
        z = np.cross(x, y)
        q.p = (c + q.p[:, :1] * x + q.p[:, 1:2] * y + q.p[:, 2:] * z).astype(F)
        left = q.bone('weaponL')
        out.append(left.mirrored())
        if kind == 'daggers':
            out.append(left)
    return out
