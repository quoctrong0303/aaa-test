"""Layered clothing, plate armour, gloves, boots and cape, all fitted to the anatomy fields."""
import numpy as np
import rigging
from meshkit import Part, ellipse, garment, grid_faces, push_out, resample, spline, surface_path, thicken, tris_of, tube, vertex_normals
from sdf import F, box, capsule, chain, ellipsoid, fbm, gradient, length, mirror, occlusion, project, smax, smin, smoothstep as ss, v, vnoise
from spec import lin, tint

FULL = ((-0.62, -0.20, 0.05), (0.62, 0.20, 1.56))
NO = 1.0


def arm_uv(P, p):
    q = mirror(p)
    r = q - P.S
    u = r @ P.arm_dir
    c = r - u[:, None] * P.arm_dir
    return u, np.arctan2(c @ P.hand_out, c @ P.hand_fwd), length(c)


def cloth_folds(P, p, amp=1.0):
    """Tension folds: they gather at elbows, armpits, waist and knees and fade in between."""
    u, a, rad = arm_uv(P, p)
    onarm = ss(0.02, 0.09, u) * ss(0.13, 0.08, rad)
    z = p[:, 2]
    n = fbm(p * v(9, 9, 6), 2, 3)
    el = np.exp(-((u - 0.285) / 0.075) ** 2) + 0.75 * np.exp(-((u - 0.50) / 0.05) ** 2) + 0.35 * np.exp(-((u - 0.10) / 0.06) ** 2)
    s = np.sin(u * 150 + a * 1.7 + n * 4.5)
    arm = onarm * el * (np.maximum(s, -0.35) + 0.3) * 0.0042
    ang = np.arctan2(p[:, 0], -p[:, 1])
    s2 = np.sin(z * 95 + ang * 2.2 + n * 5.0)
    waist = (1 - onarm) * (np.exp(-((z - 1.09) / 0.055) ** 2) + 0.4 * np.exp(-((z - 1.36) / 0.05) ** 2)) * (np.maximum(s2, -0.3) + 0.3) * 0.0034
    s3 = np.sin(z * 120 + ang * 2.6 + n * 5.5)
    knee = (np.exp(-((z - 0.50) / 0.055) ** 2) + 0.6 * np.exp(-((z - 0.86) / 0.05) ** 2)) * (np.maximum(s3, -0.3) + 0.3) * 0.0036 * (z < 0.95)
    return (arm + waist + knee + 0.0012 * n) * amp


def foot(P, p, metal=False):
    q = mirror(p)
    q[:, 1] *= -1
    x = P.J['thighL'][0]
    d = chain(q, [(x, -0.052, 0.046), (x + 0.003, 0.040, 0.046), (x + 0.007, 0.112, 0.036), (x + 0.005, 0.168, 0.031)], [0.039, 0.0415, 0.0400, 0.0285], 0.02)
    d = smin(d, capsule(q, (x, -0.022, 0.09), (x, 0.052, 0.074), 0.044, 0.031), 0.03)
    return smax(d, 0.004 - q[:, 2], 0.008)


def boot_field(P, metal):
    x0 = P.J['thighL'][0]

    def f(p):
        shank = P.leg(p) - 0.0085
        z = p[:, 2]
        n = np.sin(z * 120 + np.arctan2(np.abs(p[:, 0]) - x0, -p[:, 1]) * 2 + fbm(p * 14, 2, 9) * 4)
        shank = shank - (0.0028 * np.maximum(n, -0.2) * np.exp(-((z - 0.125) / 0.045) ** 2) if not metal else 0)
        return smin(shank, foot(P, p), 0.022)
    return f


def build_suit(P, spec):
    o = spec['outfit']
    f = lambda p: P.body(p) - 0.0035 - cloth_folds(P, p, 0.8)
    L = 0.283 + 0.255

    def mask(p):
        u, _, r = arm_uv(P, p)
        return np.maximum(np.maximum((p[:, 2] - 1.497) * 0.9, np.where(r < 0.12, u - (L - 0.012), -NO)), 0.13 - p[:, 2])
    return garment(P, f, mask, *FULL, 0.0068, 11000, 0.003, 'cloth', lin(tint(o['main'], 0.52, 0.6)), 0.006)


def build_boots(P, spec, metal):
    o, x = spec['outfit'], P.J['thighL'][0]
    top = 0.435
    f = boot_field(P, metal)
    lo, hi = (0.0, -0.235, -0.01), (0.19, 0.12, 0.50)
    mask = lambda p: p[:, 2] - top - 0.030 * np.clip(-p[:, 1] / 0.06, -1, 1)
    trim = dict(w=0.0052, t=0.0030, mat='trim', color=lin(o['trim']))
    col = lin(tint(o['leather'], 0.62))
    parts = garment(P, f, mask, lo, hi, 0.0048, 4200, 0.004, 'leather', col, trim=trim)
    # sole and heel
    def sole(p):
        q = p.copy()
        g = foot(P, p) - 0.0052
        z = p[:, 2]
        h = smax(smax(g, z - 0.0215, 0.003), 0.001 - z, 0.002)
        return h
    parts += garment(P, sole, lambda p: np.full(len(p), -NO), lo, (0.19, 0.12, 0.06), 0.0046, 900, 0.003, 'leather', lin('17120f'))
    # straps round the ankle and calf
    for z0, tilt in ((0.150, 0.22), (0.262, -0.08), (0.352, -0.06)):
        a = np.linspace(0, 2 * np.pi, 40, endpoint=False)
        ring = np.stack([x + np.cos(a) * 0.07, np.sin(a) * 0.07, z0 + np.sin(a) * 0.07 * tilt], 1)
        ring = project(f, ring, 8, 1.0, 0.03)
        up = gradient(f, ring)
        parts.append(tube(ring + up * 0.0012, ellipse(0.0088, 0.0024, 8, 0.5), up, 'leather', lin(tint(o['leather'], 0.95)), closed=True))
        parts += buckle(ring[int(40 * 0.92)], up[int(40 * 0.92)], v(0, 0, 1), 0.0125, lin(o['trim']))
    if metal:
        parts += greave(P, spec, f)
    for q in parts:
        if q.w is None:
            q.w = rigging.body_weights(P, q.p)
    return parts + [q.mirrored() for q in parts]


def greave(P, spec, under):
    o, x = spec['outfit'], P.J['thighL'][0]
    metal, tr = lin(o['metal']), dict(w=0.0046, t=0.0030, mat='trim', color=lin(o['trim']))

    def f(p):
        q = p.copy()
        ridge = 0.010 * np.exp(-((p[:, 0] - x) / 0.011) ** 2) * (p[:, 1] < 0)
        return under(p) - 0.0075 - ridge
    mask = lambda p: np.maximum(np.maximum(p[:, 1] - 0.018, 0.115 - p[:, 2] + 0.25 * np.maximum(-p[:, 1] - 0.03, 0)), p[:, 2] - 0.420)
    out = garment(P, f, mask, (0.0, -0.14, 0.08), (0.19, 0.08, 0.45), 0.0048, 1500, 0.004, 'metal', metal, trim=tr)
    kn = lambda p: ellipsoid(p, (x, -0.030, 0.505), (0.054, 0.050, 0.066)) - 0.004 * np.exp(-((p[:, 0] - x) / 0.008) ** 2)
    out += garment(P, kn, lambda p: p[:, 1] + 0.030 + 0.35 * np.abs(p[:, 2] - 0.505), (0.0, -0.10, 0.42), (0.17, 0.03, 0.59), 0.0046, 700, 0.004, 'metal', metal, trim=tr)
    for k in range(3):                                         # sabaton lames over the instep
        y0 = -0.070 - k * 0.034
        g = lambda p, k=k: foot(P, p) - 0.0075 + k * 0.0009
        m = lambda p, y0=y0: np.maximum(np.abs(p[:, 1] - y0) - 0.021, 0.022 - p[:, 2])
        out += garment(P, g, m, (0.02, -0.22, 0.01), (0.17, 0.02, 0.13), 0.0046, 420, 0.003, 'metal', metal)
    return out


def buckle(c, n, along, s, color):
    """Rectangular frame buckle with a prong."""
    n = n / np.linalg.norm(n)
    b = np.cross(along, n)
    b = b / np.linalg.norm(b)
    a = np.cross(n, b)
    t = np.linspace(0, 2 * np.pi, 16, endpoint=False)
    sq = lambda w: np.sign(np.cos(w)) * np.abs(np.cos(w)) ** 0.45
    path = c + n * 0.0045 + b[None] * (sq(t) * s * 0.82)[:, None] + a[None] * (sq(t - np.pi / 2) * s)[:, None]
    out = [tube(path.astype(F), ellipse(0.0019, 0.0019, 6), n, 'trim', color, closed=True)]
    pr = np.array([c + n * 0.006 - b * s * 0.8, c + n * 0.0075, c + n * 0.006 + b * s * 0.85], F)
    out.append(tube(pr, ellipse(0.0014, 0.0014, 5), n, 'trim', color))
    return out


def build_hands(P, spec, gloved):
    o = spec['outfit']
    c = P.W + P.arm_dir * 0.06
    lo, hi = c - 0.155, c + 0.155
    f = (lambda p: P.hand(p, 0.0012)) if gloved else P.hand
    m = lambda p: -((p - P.S) @ P.arm_dir - (0.538 - 0.030))
    col = lin(tint(o['leather'], 0.55)) if gloved else lin(spec['face']['skin'])
    parts = garment(P, f, m, lo, hi, 0.0031, 5200, 0.002, 'leather' if gloved else 'skin', col, 0.004, weights=lambda p: rigging.hand_weights(P, p), ao=P.hand, ao_reach=0.018)
    if gloved:                                                  # stitched back-of-hand plate and knuckle guards
        s = P.hand_s
        met = lin(o['metal'])
        R = np.stack([P.arm_dir, P.hand_fwd, P.hand_out], 1)
        cc = P.W + (P.arm_dir * 0.050 + P.hand_out * 0.004) * s
        def pl(p):
            return P.hand(p, 0.0042)
        def pm(p):
            q = (p - cc) @ R
            return np.maximum(np.maximum(np.abs(q[:, 0] - 0.002) - 0.030 * s, np.abs(q[:, 1] + 0.003) - (0.030 - 0.10 * (q[:, 0] - 0.03) * -1 * 0.4) * s), 0.004 - q[:, 2])
        parts += garment(P, pl, pm, lo, hi, 0.0036, 420, 0.002, 'metal', met, 0.003, weights=lambda p: rigging.rigid(len(p), 'handL'))
        for n in ('index', 'middle', 'ring', 'pinky'):
            pts, r = P.fingers[n]
            for i in (0, 1):
                a, b = pts[i], pts[i + 1]
                mid = (a * 0.45 + b * 0.55) + P.hand_out * r * 0.30
                path = np.array([mid - (b - a) * 0.30, mid + (b - a) * 0.0 + P.hand_out * r * 0.16, mid + (b - a) * 0.30], F)
                parts.append(tube(spline(path, 5), ellipse(r * 1.02, r * 0.86, 8), P.hand_out, 'metal', met, scale=np.array([0.80, 1, 1.03, 1, 0.80])[:, None]).bone(f'{n}{i + 1}L'))
    return parts + [q.mirrored() for q in parts]


def build_bracers(P, spec, plate):
    o = spec['outfit']
    tr = dict(w=0.0042, t=0.0028, mat='trim', color=lin(o['trim']))
    E, W, d = P.E, P.W, P.arm_dir
    g = lambda p: P.arm(p) - 0.013 - 0.008 * ss(0.17, 0.02, (p - E) @ d) - 0.006 * ss(0.19, 0.245, (p - E) @ d)
    f = (lambda p: g(p) - 0.0055 * np.exp(-((p - E) @ P.hand_fwd / 0.010) ** 2) * ((p - E) @ P.hand_out > 0)) if plate else g
    m = lambda p: np.maximum(0.040 - (p - E) @ d, (p - E) @ d - 0.238)
    c = (E + W) / 2
    parts = garment(P, f, m, c - v(0.15, 0.09, 0.16), c + v(0.15, 0.09, 0.16), 0.0046, 1500, 0.004, 'metal' if plate else 'leather', lin(o['metal']) if plate else lin(tint(o['leather'], 0.8)), trim=tr)
    if plate:                                                   # second lame and an elbow cop
        g2 = lambda p: f(p) - 0.0045
        m2 = lambda p: np.maximum(np.maximum(0.058 - (p - E) @ d, (p - E) @ d - 0.135), 0.004 + 0.5 * np.abs((p - E) @ P.hand_fwd) - (p - E) @ P.hand_out)
        parts += garment(P, g2, m2, c - v(0.15, 0.09, 0.16), c + v(0.15, 0.09, 0.16), 0.0046, 600, 0.003, 'metal', lin(o['metal']), trim=tr)
        cop = lambda p: ellipsoid(p, E + P.hand_out * 0.006 + v(0, 0.010, 0), (0.054, 0.050, 0.054))
        cm = lambda p: 0.006 - (p - E) @ (P.hand_out * 0.55 + v(0, 0.83, 0))
        parts += garment(P, cop, cm, E - 0.085, E + 0.085, 0.0046, 520, 0.003, 'metal', lin(o['metal']), trim=tr)
    else:                                                       # lacing
        for u in (0.075, 0.115, 0.155, 0.195):
            a = np.linspace(0, 2 * np.pi, 26, endpoint=False)
            r = E + d * u + P.hand_fwd[None] * np.cos(a)[:, None] * 0.06 + P.hand_out[None] * np.sin(a)[:, None] * 0.06
            r = project(f, r, 8, 1, 0.03)
            up = gradient(f, r)
            t = tube(r + up * 0.0008, ellipse(0.0042, 0.0018, 6, 0.6), up, 'leather', lin(tint(o['leather'], 1.25)), closed=True)
            t.w = rigging.body_weights(P, t.p)
            parts.append(t)
    return parts + [q.mirrored() for q in parts]


def build_limb_plates(P, spec):
    """Upper-arm lames and thigh plates: full armour covers the limbs, not only the joints."""
    o = spec['outfit']
    metal, tr = lin(o['metal']), dict(w=0.0038, t=0.0026, mat='trim', color=lin(o['trim']))
    S, d, parts = P.S, P.arm_dir, []
    c = S + d * 0.16
    for k, (a, b) in enumerate(((0.092, 0.150), (0.140, 0.196), (0.186, 0.244))):        # three overlapping lames
        f = lambda p, a=a, b=b, k=k: P.arm(p) - 0.0155 + 0.0015 * k - 0.0040 * ss(a, b, (p - S) @ d) - 0.003 * np.exp(-((p - S) @ P.hand_fwd / 0.010) ** 2) * ((p - S) @ P.hand_out > 0)
        m = lambda p, a=a, b=b: np.maximum(a - (p - S) @ d, (p - S) @ d - b)
        parts += garment(P, f, m, c - v(0.17, 0.10, 0.17), c + v(0.17, 0.10, 0.17), 0.0048, 620, 0.0035, 'metal', metal, trim=tr if k == 2 else None)
    x = P.J['thighL'][0]
    f = lambda p: P.leg(p) - 0.0125 - 0.007 * np.exp(-((p[:, 0] - x) / 0.012) ** 2) * (p[:, 1] < 0) - 0.004 * ss(0.66, 0.58, p[:, 2])
    m = lambda p: np.maximum(np.maximum(0.575 - p[:, 2] + 0.10 * np.abs(p[:, 0] - x), p[:, 2] - 0.800 + 0.35 * np.abs(p[:, 0] - x)), np.maximum(p[:, 1] - 0.030, 0.022 - p[:, 0]))
    parts += garment(P, f, m, (0.0, -0.17, 0.54), (0.24, 0.10, 0.84), 0.0050, 1100, 0.004, 'metal', metal, trim=tr)
    return parts + [q.mirrored() for q in parts]


def coat_field(P, wide=0.0, amp=1.0):
    def f(p):
        u, a, r = arm_uv(P, p)
        tor = P.torso(p) - 0.0155
        arm = P.arm(p) - 0.0125 - ss(0.34, 0.54, u) * (0.006 + wide)
        d = smin(tor, arm, 0.040)
        z = p[:, 2]
        nk = capsule(mirror(p), (0, 0.012, 1.45), (0, 0.016, 1.60), 0.066 if P.female else 0.079, 0.088 if P.female else 0.099)
        d = smin(d, nk, 0.022)
        return d - cloth_folds(P, p, amp)
    return f


def build_coat(P, spec, tails, wide=0.0, sleeves=True, open_w=0.052, collar=1.555):
    """Torso and sleeves are one sculpted layer; the skirt is a pleated sheet hung from the waist."""
    o = spec['outfit']
    col, tr = lin(o['main']), dict(w=0.0050, t=0.0026, mat='trim', color=lin(o['trim']))
    f = coat_field(P, wide)
    end = (0.505 if wide else 0.405) if sleeves else 0.055                # fitted sleeves tuck under the bracers

    def mask(p):
        u, _, r = arm_uv(P, p)
        z, x = p[:, 2], np.abs(p[:, 0])
        front = np.where(p[:, 1] < 0.0, open_w * (0.62 + 0.9 * ss(1.12, 1.42, z)) - x, -NO)
        cuff = np.where((r < (0.16 if sleeves else 0.098)) & (u > 0.0), u - end, -NO)
        neck = z - collar + 0.42 * np.maximum(-p[:, 1] + 0.01, 0)
        return np.maximum(np.maximum(front, cuff), np.maximum(neck, 1.045 - z))
    parts = garment(P, f, mask, (-0.62, -0.20, 1.00), (0.62, 0.20, 1.60), 0.0066, 12500, 0.005, 'cloth', col, 0.020, trim=tr)
    # skirt panels
    R, C = 26, 97
    gap = 0.34 if tails < 0.8 else 0.26
    th = np.linspace(gap, 2 * np.pi - gap, C)
    top, bot = 1.062, tails
    ring = np.stack([np.sin(th) * 0.2, -np.cos(th) * 0.2, np.full(C, top)], 1).astype(F)
    under = lambda p: P.torso(p) - 0.012
    ring = project(under, ring, 10, 1.0, 0.04)
    rad0 = np.sqrt(ring[:, 0] ** 2 + ring[:, 1] ** 2)
    S = np.linspace(0, 1, R)
    legs = lambda p: smin(P.leg(p), P.torso(p), 0.03) - 0.012
    rng = np.random.default_rng(spec['seed'] + 3)
    ph = rng.uniform(0, 6.28, 3)
    G = np.empty((R, C, 3), F)
    L = top - bot
    vent = np.exp(-((th - np.pi) / 0.07) ** 2)
    for i, s in enumerate(S):
        amp = 0.052 * L * s ** 0.8 * (1 - 0.35 * np.cos(th * 2))
        w = np.sin(th * 11 + ph[0] + 0.7 * np.sin(th * 3 + ph[1])) + 0.45 * np.sin(th * 19 + ph[2])
        flare = 0.085 * s + 0.19 * L * s ** 1.25
        r = rad0 + flare + amp * w * (1 - 0.6 * vent)
        G[i] = np.stack([np.sin(th) * r, -np.cos(th) * r * (0.94 + 0.10 * (np.cos(th) < 0)), top - L * s + 0.022 * s * np.sin(th * 11 + ph[0]) - 0.05 * s * L * (np.cos(th) < 0) * vent * -1], 1)
    p = push_out(legs, G.reshape(-1, 3), 0.006, 5)
    G = p.reshape(R, C, 3)
    for _ in range(2):
        G[1:-1] = G[1:-1] * 0.5 + (G[:-2] + G[2:]) * 0.25
    mid = C // 2                                                # centre-back vent
    for a, b in ((0, mid), (mid, C)):
        g = G[:, a:b + (1 if a == 0 else 0)].copy()
        if a == 0:
            g[8:, -1, 0] += 0.004
        else:
            g[8:, 0, 0] -= 0.004
            g[8:, 0, 1] += 0.010
        c = g.shape[1]
        fq = grid_faces(R, c)
        q = g.reshape(-1, 3)
        n = vertex_normals(q, fq)
        if np.einsum('ij,ij->', n, q * v(1, 1, 0)) < 0:
            fq = fq[:, ::-1]
        pp, tt = thicken(q, fq, 0.004)
        k = np.ones(len(pp), F)
        k[len(q):] = 0.62
        cc = np.tile(np.array(col, F), (len(pp), 1))
        cc[len(q):] = np.array(lin(tint(o['accent'], 0.75)), F)                         # lining
        part = Part(pp, tt, 'cloth', cc)
        part.w = skirt_weights(P, pp)
        crease = np.tile(np.repeat(np.linspace(1, 1, R), c), 2)
        part.shade(k * crease * (0.84 + 0.16 * occlusion(legs, pp, np.concatenate([n, n]) * np.sign(np.einsum('ij,ij->', n, q * v(1, 1, 0))), 0.10)))
        parts.append(part)
        edge = np.concatenate([g[:, 0], g[-1, 1:-1], g[::-1, -1]]) if True else None
        path = resample(edge, 0.017)
        upn = path * v(1, 1, 0)
        t = tube(path, ellipse(0.0054, 0.0036, 6, 0.8), upn, 'trim', lin(o['trim']))
        t.w = skirt_weights(P, t.p)
        parts.append(t)
    return parts


def skirt_weights(P, p):
    """Cloth below the belt follows the hips and leans towards the nearer thigh."""
    w = rigging.rigid(len(p), 'hips')
    z = p[:, 2]
    k = ss(0.98, 0.62, z) * 0.62
    snug = ss(1.0, 0.875, z) * (0.96 - 0.26 * ss(0.62, 0.35, z))       # in front it lies on the thighs, so it has to move with them
    k = k + np.maximum(snug - k, 0) * ss(0.11, 0.02, p[:, 1])
    s = ss(-0.07, 0.07, p[:, 0])
    shin = ss(0.55, 0.25, p[:, 2]) * 0.25
    w[:, rigging.ID['hips']] = 1 - k
    for n, m in (('L', s), ('R', 1 - s)):
        w[:, rigging.ID['thigh' + n]] = k * m * (1 - shin)
        w[:, rigging.ID['shin' + n]] = k * m * shin
    return w


def build_belt(P, spec, over, z=1.052, pouches=True):
    o, out = spec['outfit'], []
    f = lambda p: over(p)
    a = np.linspace(0, 2 * np.pi, 72, endpoint=False)

    def ring(z0, tilt=0.0, side=0.0):
        r = np.stack([np.sin(a) * 0.2, -np.cos(a) * 0.2, z0 + tilt * np.sin(a + side)], 1)
        r = project(f, r, 10, 1.0, 0.04)
        r = np.stack([r[:, 0], r[:, 1], z0 + tilt * np.sin(a + side)], 1).astype(F)
        u = gradient(f, r) * v(1, 1, 0)
        return r, u
    r, u = ring(z)
    out.append(tube(r + u * 0.002, ellipse(0.0215, 0.0042, 10, 0.5), u, 'leather', lin(tint(o['leather'], 0.9)), closed=True))
    for dz in (-0.0165, 0.0165):
        out.append(tube(r + u * 0.0052 + v(0, 0, dz), ellipse(0.0016, 0.0012, 5), u, 'leather', lin(tint(o['leather'], 1.5)), closed=True))
    out += buckle(r[0] + u[0] * 0.004, u[0], v(0, 0, 1), 0.027, lin(o['trim']))
    r2, u2 = ring(z - 0.050, 0.030, 0.6)
    out.append(tube(r2 + u2 * 0.026, ellipse(0.0125, 0.0034, 8, 0.5), u2, 'leather', lin(tint(o['leather'], 1.15)), closed=True))
    out += buckle(r2[5] + u2[5] * 0.027, u2[5], v(0, 0, 1), 0.0165, lin(o['trim']))
    if pouches:
        for i, sz in ((19, 1.0), (60, 0.82)):
            c, n = r2[i] + u2[i] * 0.040 - v(0, 0, 0.022), u2[i] / np.linalg.norm(u2[i])
            t = np.cross(v(0, 0, 1), n)
            R = np.stack([t, n, v(0, 0, 1)], 1)
            fb = lambda p: smin(box(p, c, v(0.033, 0.0155, 0.036) * sz, 0.011, R), box(p, c + v(0, 0, 0.018) * sz + n * 0.004, v(0.035, 0.0165, 0.019) * sz, 0.010, R), 0.003)
            out += garment(P, fb, lambda p: np.full(len(p), -NO), c - 0.062, c + 0.062, 0.0042, 520, 0.003, 'leather', lin(tint(o['leather'], 0.8)), weights=lambda p: rigging.rigid(len(p), 'hips'))
            out += buckle(c + n * 0.019 * sz + v(0, 0, 0.002), n, v(0, 0, 1), 0.008, lin(o['trim']))
    for q in out:
        q.w = rigging.rigid(len(q.p), 'hips') if q.w is None else q.w
    return out


def build_bodice(P, spec, plate):
    """Fitted under-armour: boned leather, or a ridged cuirass with a gorget and faulds."""
    o, out = spec['outfit'], []
    tr = dict(w=0.0050, t=0.0032, mat='trim', color=lin(o['trim']))
    if not plate:
        seams = lambda p: 0.0016 * np.exp(-((np.abs(np.abs(p[:, 0]) - 0.052) + 0.3 * np.abs(p[:, 2] - 1.2)) / 0.0045) ** 2) * (p[:, 1] < 0)
        f = lambda p: P.torso(p) - 0.0088 - seams(p)
        top = (lambda p: p[:, 2] - 1.345 + 1.5 * np.maximum(np.abs(np.abs(p[:, 0]) - 0.062) - 0.030, 0) * (p[:, 1] < 0) + 0.02 * (p[:, 1] > 0)) if P.female else (lambda p: p[:, 2] - 1.400 + 0.4 * np.abs(p[:, 0]))
        m = lambda p: np.maximum(top(p), 1.035 - p[:, 2])
        out += garment(P, f, m, (-0.20, -0.18, 1.0), (0.20, 0.16, 1.44), 0.0056, 3200, 0.004, 'leather', lin(tint(o['leather'], 0.75)), trim=tr)
        for z in (1.105, 1.150, 1.195, 1.240):                    # front clasps
            c = project(f, np.array([[0, -0.2, z]], F), 14, 1, 0.03)[0]
            bar = np.array([c + v(-0.028, 0.0015, 0), c + v(0, -0.004, 0), c + v(0.028, 0.0015, 0)], F)
            t = tube(spline(bar, 7), ellipse(0.0052, 0.0024, 8, 0.6), v(0, -1, 0), 'trim', lin(o['trim']))
            t.w = rigging.body_weights(P, t.p)
            out.append(t)
        return out
    metal = lin(o['metal'])

    def f(p):
        x, z = p[:, 0], p[:, 2]
        front = p[:, 1] < 0
        ridge = 0.010 * np.exp(-(x / 0.014) ** 2) * front * ss(1.06, 1.16, z)
        lines = 0.0028 * np.exp(-((z - 1.215 - 0.55 * np.abs(x)) / 0.005) ** 2) + 0.0028 * np.exp(-((z - 1.165 - 0.55 * np.abs(x)) / 0.005) ** 2)
        d = P.torso(p) - 0.0165
        if P.female:                                              # one plate, not two cups
            d = smin(d, ellipsoid(p, (0, -0.066, 1.292), (0.112, 0.066, 0.070)), 0.05)
        return d - ridge - lines * front
    m = lambda p: np.maximum(np.maximum(p[:, 2] - 1.425 + 0.30 * np.maximum(0.10 - np.abs(p[:, 0]), 0) * (p[:, 1] < 0), 1.060 - p[:, 2] + 0.20 * np.abs(p[:, 0])), (np.abs(p[:, 0]) - 0.142 + 0.35 * np.maximum(p[:, 2] - 1.36, 0)) * np.where(p[:, 2] > 1.31, 1, 0) - 0.001)
    out += garment(P, f, m, (-0.22, -0.20, 1.02), (0.22, 0.17, 1.46), 0.0056, 4600, 0.005, 'metal', metal, trim=tr)
    g = lambda p: capsule(p, (0, -0.004, 1.42), (0, -0.002, 1.56), 0.082 if P.female else 0.094, 0.070 if P.female else 0.083)
    out += garment(P, g, lambda p: np.maximum(p[:, 2] - 1.520 - 0.25 * p[:, 1], 1.432 - p[:, 2] + 0.2 * np.maximum(-p[:, 1], 0) * -1), (-0.12, -0.12, 1.40), (0.12, 0.12, 1.56), 0.0052, 900, 0.004, 'metal', metal, trim=tr)
    # faulds: overlapping hip plates
    for k in range(3):
        r = lambda p, k=k: smin(P.torso(p), P.leg(p), 0.05) - 0.020 - 0.0055 * k - 0.010 * ss(1.06 - k * 0.047, 0.985 - k * 0.047, p[:, 2])
        zt, zb = 1.075 - k * 0.047, 1.004 - k * 0.047
        mk = lambda p, zt=zt, zb=zb: np.maximum(np.maximum(p[:, 2] - zt, zb - p[:, 2] + 0.10 * np.abs(np.abs(p[:, 0]) - 0.07)), 0.010 + 0.012 * k - np.abs(p[:, 0]))
        wf = lambda p: skirt_weights(P, p)
        out += garment(P, r, mk, (-0.24, -0.20, 0.86), (0.24, 0.20, 1.10), 0.0056, 1400, 0.004, 'metal', metal, trim=tr if k == 2 else None, weights=wf)
    if o['glow']:
        q, u = surface_path(f, [(0, -0.2, 1.335), (0.0, -0.2, 1.265), (0, -0.2, 1.200)], 14, 0.0006)
        for sx in (1, -1):
            for pts in ([(0.018, -0.2, 1.335), (0.060, -0.2, 1.345), (0.105, -0.14, 1.375)], [(0.018, -0.2, 1.255), (0.058, -0.2, 1.235), (0.100, -0.13, 1.262)]):
                q, u = surface_path(f, np.array(pts, F) * v(sx, 1, 1), 14, 0.0004)
                t = tube(q, ellipse(0.0022, 0.0014, 5), u, 'glow', lin(o['glow']), scale=np.linspace(1, 0.2, 14)[:, None])
                t.w = rigging.body_weights(P, t.p)
                out.append(t)
    return out


def build_pauldrons(P, spec, sides='LR'):
    o, parts = spec['outfit'], []
    metal, tr = lin(o['metal']), dict(w=0.0048, t=0.0034, mat='trim', color=lin(o['trim']))
    S, d, up = P.S, P.arm_dir, P.hand_out
    ax = (up * 0.72 + d * 0.30)
    ax = ax / np.linalg.norm(ax)
    R = np.stack([d, v(0, 1, 0), up], 1)
    for k, (off, r, cut) in enumerate((((0.004, 0.014), (0.078, 0.092, 0.074), 0.0), ((0.038, 0.002), (0.074, 0.085, 0.070), 0.0), ((0.070, -0.006), (0.069, 0.078, 0.064), 0.0))):
        c = S + d * off[0] + up * off[1]
        g = lambda p, c=c, r=r: ellipsoid(p, c, r, R) - 0.004 * np.exp(-(p[:, 1] / 0.012) ** 2)

        def m(p, c=c, k=k):
            q = (p - c) @ R
            low = -(q[:, 2] - 0.004 + 0.10 * np.abs(q[:, 1]))
            end = q[:, 0] - 0.050 + 0.16 * np.abs(q[:, 1])
            back = -(q[:, 0] + (0.066 if k == 0 else 0.018))
            return np.maximum(np.maximum(low, end), back)
        w = lambda p: rigging.body_weights(P, p) * 0 + np.where(np.arange(len(rigging.BONES)) == rigging.ID['upperL'], 0.72, np.where(np.arange(len(rigging.BONES)) == rigging.ID['chest'], 0.28, 0)).astype(F)
        parts += garment(P, g, m, c - 0.13, c + 0.13, 0.0048, 1100 if k == 0 else 700, 0.004, 'metal', metal, trim=tr, weights=w)
        for y in (-0.052, 0, 0.052):                              # rivets
            e = c + (R @ v(0.026, y, 0.09)).astype(F)
            q = project(g, e[None], 14, 1, 0.03)[0]
            n = gradient(g, q[None])[0]
            t = tube(np.array([q - n * 0.001, q + n * 0.0022, q + n * 0.0034], F), ellipse(0.0036, 0.0036, 8), d, 'trim', lin(o['trim']), scale=np.array([1, 0.85, 0.3])[:, None])
            t.w = w(t.p)
            parts.append(t)
    # crest rising from the first plate
    c = S + d * 0.004 + up * 0.014
    g = lambda p: ellipsoid(p, c, (0.078, 0.092, 0.074), R)
    q, n = surface_path(g, [c + (R @ v(-0.030, y, 0.09)).astype(F) for y in (-0.07, 0, 0.07)], 16, 0.004)
    t = tube(q, ellipse(0.0040, 0.0100, 8), n, 'metal', metal, scale=np.stack([np.ones(16), np.interp(np.linspace(0, 1, 16), [0, 0.5, 1], [0.3, 1.5, 0.3])], 1))
    t.w = w(t.p)
    parts.append(t)
    return (parts if 'L' in sides else []) + ([q.mirrored() for q in parts] if 'R' in sides else [])


def back_relief(pts, cell=0.02):
    """How far back (+Y) the finished outfit reaches at each (x, z), as a smooth lookup."""
    q = pts[(pts[:, 1] > 0) & (np.abs(pts[:, 0]) < 0.42) & (pts[:, 2] > 0.1) & (pts[:, 2] < 1.44)]
    nx, nz = int(0.88 / cell), int(1.56 / cell)
    g = np.zeros((nx, nz), F)
    np.maximum.at(g, (((q[:, 0] + 0.44) / cell).astype(int), (q[:, 2] / cell).astype(int)), q[:, 1])
    for _ in range(2):                                            # close gaps between vertices, then smooth without sinking
        h = np.pad(g, 1, mode='edge')
        g = np.max([h[1 + i:nx + 1 + i, 1 + j:nz + 1 + j] for i in (-1, 0, 1) for j in (-1, 0, 1)], 0)
    top = g
    for _ in range(4):
        h = np.pad(g, 1, mode='edge')
        g = np.maximum(np.mean([h[1 + i:nx + 1 + i, 1 + j:nz + 1 + j] for i in (-1, 0, 1) for j in (-1, 0, 1)], 0), top)

    def at(x, z):
        a, b = np.clip((x + 0.44) / cell - 0.5, 0, nx - 1.001), np.clip(z / cell - 0.5, 0, nz - 1.001)
        i, j = a.astype(int), b.astype(int)
        a, b = a - i, b - j
        return (g[i, j] * (1 - a) + g[i + 1, j] * a) * (1 - b) + (g[i, j + 1] * (1 - a) + g[i + 1, j + 1] * a) * b
    return at


def build_cape(P, spec, over, worn):
    o = spec['outfit']
    R, C = 30, 41
    s, t = np.meshgrid(np.linspace(0, 1, R), np.linspace(-1, 1, C), indexing='ij')
    s, t = s.ravel(), t.ravel()
    ph = np.random.default_rng(spec['seed'] + 11).uniform(0, 6, 2)
    half = 0.165 + 0.20 * s
    amp = 0.034 * s ** 0.7
    fold = np.sin(t * 13 + ph[0] + s * 1.2) + 0.4 * np.sin(t * 23 + ph[1])
    x = t * half
    y = 0.085 - 0.060 * np.abs(t) ** 2 + 0.17 * s ** 1.3 + amp * fold
    z = 1.470 - 0.030 * np.abs(t) - 1.27 * s + 0.018 * fold * s
    p = push_out(over, np.stack([x, y, z], 1).astype(F), 0.010, 6)
    lim = back_relief(worn)(p[:, 0], p[:, 2]) + (0.014 + 0.020 * ss(1.15, 0.85, p[:, 2])) * ss(1.47, 1.40, p[:, 2])
    room = (lim + 0.6 * amp * (fold + 1.4) - p[:, 1]) * ss(0, 0.06, s)      # the folds stay on top of the clearance
    p[:, 1] += np.maximum(room, 0)
    y = p[:, 1].reshape(R, C)
    for i in range(1, R):                                         # cloth does not tuck back in below a ledge
        y[i] = np.maximum(y[i], y[i - 1] - 0.0025)
    for _ in range(3):
        y[1:-1] = np.maximum(y[1:-1], (y[:-2] + y[2:]) / 2)
    p[:, 1] = y.ravel()
    f = grid_faces(R, C)
    if np.einsum('ij,ij->', vertex_normals(p, f), np.tile(v(0, 1, 0), (len(p), 1))) < 0:
        f = f[:, ::-1]
    n = vertex_normals(p, f)
    q, tt = thicken(p, f, 0.004)
    c = np.tile(np.array(lin(o['accent']), F), (len(q), 1))
    c[len(p):] = np.array(lin(tint(o['main'], 0.7)), F)
    part = Part(q, tt, 'cloth', c)
    part.shade(np.concatenate([0.72 + 0.28 * np.clip(fold, -1, 1) * np.minimum(s * 3, 1)] * 2))

    def w(p):
        z = p[:, 2]
        a, b, d = ss(1.47, 1.28, z), ss(1.12, 0.92, z), ss(0.78, 0.55, z)
        w = np.zeros((len(p), len(rigging.BONES)), F)
        for bn, k in (('chest', 1 - a), ('cape1', a * (1 - b)), ('cape2', a * b * (1 - d)), ('cape3', a * b * d)):
            w[:, rigging.ID[bn]] = k
        return w
    part.w = w(q)
    out = [part]
    g = p.reshape(R, C, 3)
    path = resample(np.concatenate([g[:, 0], g[-1, 1:-1], g[::-1, -1]]), 0.02)
    e = tube(path, ellipse(0.0058, 0.0036, 6, 0.8), (0, 1, 0), 'trim', lin(o['trim']))
    e.w = w(e.p)
    out.append(e)
    for sx in (1, -1):                                            # clasps on the collar bones
        c0 = project(over, np.array([[0.115 * sx, -0.12, 1.435]], F), 12, 1, 0.04)[0]
        nn = gradient(over, c0[None])[0]
        t0 = tube(np.array([c0 - nn * 0.002, c0 + nn * 0.004, c0 + nn * 0.007], F), ellipse(0.020, 0.020, 14), (0, 0, 1), 'trim', lin(o['trim']), scale=np.array([1, 0.92, 0.5])[:, None])
        t0.w = rigging.rigid(len(t0.p), 'chest')
        out.append(t0)
    return out


def build_scarf(P, spec):
    c, out = lin(spec['outfit']['accent']), []
    a = np.linspace(0, 2 * np.pi, 48, endpoint=False)
    for k, (z, r, th) in enumerate(((1.488, 0.088, 0.021), (1.516, 0.080, 0.018))):
        path = np.stack([np.sin(a + k) * r, -np.cos(a + k) * r * 1.02 + 0.004, z + 0.014 * np.cos(a * 1 + k * 2) + 0.004 * np.sin(a * 5)], 1)
        up = path * v(1, 1, 0)
        t = tube(path, ellipse(0.026, th, 12), up, 'cloth', c, closed=True, scale=np.stack([1 + 0.12 * np.sin(a * 7 + k), 1 + 0.18 * np.sin(a * 5)], 1), twist=0.25 * np.sin(a * 3))
        t.w = rigging.body_weights(P, t.p) * 0 + 0.5 * rigging.rigid(len(t.p), 'neck') + 0.5 * rigging.rigid(len(t.p), 'chest')
        out.append(t)
    return out
