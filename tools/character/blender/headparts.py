"""Head, eyes, lashes, brows and hair."""
import numpy as np
import rigging
from meshkit import Part, compact, decimate, ellipse, garment, push_out, resample, spline, surface_path, sweep, tris_of, tube
from sdf import Baked, F, chain, capsule, ellipsoid, fbm, gradient, length, occlusion, project, sculpt, smin, smoothstep as ss, v, vnoise
from spec import lin, tint


def gauss(q, c, r):
    return np.exp(-(((q - v(*c)) / v(*(np.ones(3) * r))) ** 2).sum(1))


def frown_shift(q):
    """Brow movement, shared by the skin and the brow hairs lying on it."""
    g = gauss(q, (0.018, 0.080, 0.021), (0.017, 0.02, 0.011))
    return np.stack([-g * 0.0026, g * 0.0010, -g * 0.0064], 1)


def build_head(P, spec, quality):
    p, f = sculpt(P.head, (-0.105, -0.130, 1.452), (0.105, 0.135, 1.815), 0.0021)
    q = P.head_local(p)
    aq = np.abs(q * v(1, 0, 0)) + q * v(0, 1, 1)
    r = length(aq - v(*P.eye))
    wall = np.abs(r - (P.eye_r - 0.0006)) < 0.0007           # inside of the socket, hidden by the eyeball
    p, f, _ = compact(p, f, ~wall[f].all(1))
    p, t = decimate(p, f, int(15000 * quality))
    n = gradient(P.head, p, 0.0009)
    q = P.head_local(p)
    aq = np.stack([np.abs(q[:, 0]), q[:, 1], q[:, 2]], 1)
    x, fw, z = aq.T
    face = P.face
    skin = np.array(lin(face['skin']), F)
    c = np.tile(skin, (len(p), 1))

    def mix(k, col):
        nonlocal c
        k = np.clip(k, 0, 1)[:, None]
        c = c * (1 - k) + np.array(col, F) * k
    fem = P.female
    flush = skin * v(1.12, 0.62, 0.58)
    mix(gauss(aq, (0.043, 0.066, -0.028), (0.020, 0.03, 0.013)) * (0.55 if fem else 0.35), flush)
    mix(gauss(aq, (0, 0.106, -0.038), (0.012, 0.012, 0.010)) * 0.40, flush)
    mix(ss(0.070, 0.082, x) * ss(0.04, 0.0, np.abs(z + 0.008)) * 0.45, flush)
    # lips, painted from the same profile the sculpt uses
    m, fu = face['mouth'], face['lips']
    lw, mz = 0.0222 * m, P.mouth_z
    tt = np.clip(x / lw, 0, 1.2)
    tp = np.clip(1 - tt ** 2.4, 0, 1)
    cup = 0.0010 * np.exp(-((x - 0.006) / 0.0045) ** 2) - 0.0007 * np.exp(-(x / 0.003) ** 2)
    edge = np.minimum((mz + 0.0066 * fu * tp + cup) - z, z - (mz - 0.0102 * fu * tp))
    lip = ss(-0.0004, 0.0010, edge) * ss(0.93, 0.80, tt) * (fw > 0.05)
    mix(lip * (0.80 if fem else 0.45), skin * v(0.80, 0.34, 0.34) if fem else skin * v(0.82, 0.50, 0.46))
    mix(np.exp(-((z - mz + 0.0004) / 0.0011) ** 2) * ss(0.96, 0.84, tt) * (fw > 0.05) * 0.75, skin * v(0.30, 0.10, 0.10))
    # eye make-up: dark lash line, soft shadow in the socket
    er = length(aq - v(*P.eye))
    op = P.lid_opening(aq)
    onlid = ss(0.0195, 0.0172, er) * (fw > P.eye[1] - 0.002)
    up = z > P.eye[2] + (x - P.eye[0]) * P.eye_tilt
    mix(ss(0.0019, 0.0006, op) * onlid * np.where(up, 0.92, 0.42), skin * v(0.10, 0.05, 0.05))
    mix(ss(0.0095, 0.001, op) * onlid * np.where(up, 0.40, 0.15), skin * v(0.55, 0.32, 0.32))
    if not fem:                                                # beard shadow
        mix(ss(-0.045, -0.075, z) * ss(0.0, 0.03, fw) * (1 - lip) * 0.28, skin * v(0.45, 0.42, 0.42))
    part = Part(p, t, 'skin', c, n=n)
    part.shade(0.50 + 0.50 * occlusion(P.head, p + n * 0.001, n, 0.034))
    part.w = rigging.body_weights(P, p)

    # expressions as real vertex morphs
    def to_world(d):
        return np.stack([d[:, 0] * np.sign(q[:, 0] + 1e-9), -d[:, 1], d[:, 2]], 1)
    e = aq - v(*P.eye)
    ex = np.clip(e[:, 0] / P.eye_w, -1.1, 1.1)
    lidtop = e[:, 0] * P.eye_tilt + P.lid_up * np.clip(1 - np.abs(ex + 0.08) ** 2.3, 0, 1)
    lidbot = e[:, 0] * P.eye_tilt - P.lid_dn * np.clip(1 - np.abs(ex - 0.12) ** 2.4, 0, 1)
    # the lid unrolls: what is at the crease stays, the rim travels all the way down
    k = ss(0.0105, 0.0, e[:, 2] - lidtop) * ss(-0.0006, 0.0012, e[:, 2] - (lidtop + lidbot) / 2) * ss(0.0265, 0.0190, er) * ss(0.0, 0.004, e[:, 1])
    e2 = e.copy()
    e2[:, 2] -= (lidtop - lidbot + 0.0008) * k
    rr = np.maximum(er, P.eye_r + 0.0024 * ss(0.05, 0.5, k))    # clears the cornea even where triangles cut the corner
    e2[:, 1] = np.sqrt(np.maximum(rr ** 2 - e2[:, 0] ** 2 - e2[:, 2] ** 2, 0))
    blink = np.where((k > 0.001)[:, None], e2 - e, 0)
    g = gauss(aq, (lw, 0.080, mz), (0.013, 0.02, 0.011))
    smile = np.stack([g * 0.0050, -g * 0.0018, g * 0.0066], 1) + gauss(aq, (0.040, 0.066, -0.036), 0.016)[:, None] * v(0.0006, 0.0026, 0.0036)
    frown = frown_shift(aq) + gauss(aq, (lw, 0.080, mz), (0.012, 0.02, 0.010))[:, None] * v(0.0004, 0, -0.0036)
    part.morphs = {'blink': to_world(blink), 'smile': to_world(smile), 'frown': to_world(frown)}
    return part


def build_eyes(P):
    out = []
    n, m = 14, 28
    for s in (-1, 1):
        a = np.linspace(0, np.pi * 0.62, n)
        b = np.linspace(0, 2 * np.pi, m, endpoint=False)
        A, B = np.meshgrid(a, b, indexing='ij')
        d = np.stack([np.sin(A) * np.cos(B), np.cos(A), np.sin(A) * np.sin(B)], -1).reshape(-1, 3)
        bulge = 1 + 0.045 * np.exp(-(A.ravel() / 0.34) ** 4)      # cornea
        q = v(P.eye[0] * s, P.eye[1], P.eye[2]) + d * (P.eye_r * bulge)[:, None]
        from meshkit import grid_faces, vertex_normals
        f = grid_faces(n, m, True)
        p = P.head_world(q)
        t = tris_of(f)
        c = P.head_world([[P.eye[0] * s, P.eye[1], P.eye[2]]])[0]
        fn = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]])
        flip = np.einsum('ij,ij->i', fn, p[t[:, 0]] + p[t[:, 1]] + p[t[:, 2]] - 3 * c) < 0
        t[flip] = t[flip][:, ::-1]
        t = t[length(fn) > 1e-12]
        uv = 0.5 + 0.5 * np.stack([np.sin(A) * np.cos(B), np.sin(A) * np.sin(B)], -1).reshape(-1, 2) * np.where(A.ravel() > np.pi / 2, 1.0, 1)[:, None]
        h = q[:, 2] - P.eye[2]
        part = Part(p, t, 'eye', uv=uv.astype(F), n=(p - c) / length(p - c)[:, None])
        part.shade(1 - 0.55 * ss(0.001, 0.0085, h))              # shadow of the upper lid
        out.append(part.bone('head'))
    return out


def build_lashes_brows(P, spec):
    out = []
    hair = np.array(lin(tint(spec['hair']['color'], 0.40, 0.7)), F)
    e = v(*P.eye)
    parts = []
    rng = np.random.default_rng(spec['seed'])
    # upper lashes: a fan of tapered blades rooted on the lid edge
    fem = P.female
    for i, t in enumerate(np.linspace(-0.80, 1.02, 30 if fem else 16)):
        x = t * P.eye_w
        zt = x * P.eye_tilt + P.lid_up * max(1 - abs(t + 0.08) ** 2.3, -0.05) + 0.0004
        y = np.sqrt(max((P.eye_r + 0.0013) ** 2 - x * x - zt * zt, 1e-7))
        root = e + v(x, y, zt)
        L = (0.0036 + 0.0040 * ss(-0.3, 1.0, t)) * rng.uniform(0.85, 1.1) * (1 if fem else 0.55)
        d = v(0.15 + 0.75 * t, 1.0 - 0.35 * abs(t), 0.10)
        d = d / np.linalg.norm(d)
        pts = [root, root + d * L * 0.55 + v(0, 0, L * 0.05), root + d * L * 0.95 + v(0, 0, L * 0.30)]
        path = spline(pts, 4)
        p, f = sweep(path, ellipse(0.00070, 0.00026, 4), (0, 0, 1), scale=np.linspace(1, 0.12, 4)[:, None])
        zb = x * P.eye_tilt - P.lid_dn * max(1 - abs(t - 0.12) ** 2.4, -0.05)
        yb = np.sqrt(max((P.eye_r + 0.0026) ** 2 - x * x - zb * zb, 1e-7))
        s = np.linalg.norm(p - root, axis=1, keepdims=True) / L
        shut = np.tile(v(0, yb - y, zb - zt), (len(p), 1)) + s * v(0, 0, -0.45 * L)      # closed lashes point down
        parts.append((p, tris_of(f), v(0.012, 0.009, 0.010), shut.astype(F)))
    # brows: short overlapping hairs following the ridge
    sk = lambda q: P.head(P.head_world(q), ears=False)
    NB, guides = 84, []
    for i in range(NB):
        t = i / (NB - 1)
        cx = 0.0125 + 0.036 * t
        cz = 0.0195 + 0.0072 * np.sin(np.clip(t * 1.25, 0, 1) * np.pi * 0.62) - 0.0062 * max(t - 0.62, 0) / 0.38 + (0.001 if fem else -0.002)
        w = (0.0030 if fem else 0.0042) * (1 - 0.62 * t) * (0.7 + 0.3 * ss(0, 0.12, t))
        zz = cz + rng.uniform(-1, 1) * w * 0.8
        L = rng.uniform(0.0070, 0.0100)
        an = 0.55 * (1 - ss(0.0, 0.30, t)) + 0.14 - 0.35 * t + rng.uniform(-0.12, 0.12)
        d = v(np.cos(an), 0, np.sin(an) * (1 if zz < cz + 0.001 else 0.5))
        q = np.array([v(cx, 0.085, zz) + d * L * k for k in (0, 0.5, 1)], F)
        guides.append(q)
    laid = project(sk, np.concatenate(guides), 6, 1.0, 0.03).reshape(-1, 3, 3)
    for q in laid:
        q[1, 1] += 0.0006
        q[:, 1] += 0.0003
        p, f = sweep(q, ellipse(0.00062, 0.00036, 4), (0, 1, 0.2), scale=np.array([[0.7], [1], [0.15]]))
        parts.append((p, tris_of(f), hair * rng.uniform(0.75, 1.15), None))
    n = 0
    P_, T_, C_, B_, G_ = [], [], [], [], []
    for p, t, c, shut in parts:
        P_.append(p), T_.append(t + n), C_.append(np.tile(c, (len(p), 1)))
        B_.append(np.zeros_like(p) if shut is None else shut), G_.append(frown_shift(p) if shut is None else np.zeros_like(p))
        n += len(p)
    p, t, c = np.concatenate(P_), np.concatenate(T_), np.concatenate(C_)
    shut, knit = np.concatenate(B_), np.concatenate(G_)
    for s in (1, -1):
        q = p * v(s, 1, 1)
        w = P.head_world(q)
        tt = t if s < 0 else t[:, ::-1]
        turn = v(s, -1, 1)                                       # head frame to world, forward is -Y
        out.append(Part(w, tt, 'lash', c, morphs={'blink': shut * turn, 'smile': np.zeros_like(p), 'frown': knit * turn}).bone('head'))
    return out


# ------------------------------------------------------------------------------- hair
def hair_weights(P, p, tail):
    w = rigging.rigid(len(p), 'head')
    if tail:
        z = p[:, 2]
        a, b = ss(1.56, 1.42, z), ss(1.38, 1.22, z)
        w *= 0
        w[:, rigging.ID['head']] = 1 - a
        w[:, rigging.ID['hair1']] = a * (1 - b)
        w[:, rigging.ID['hair2']] = a * b
    return w


def hairline(P):
    """< 0 where the scalp carries hair, in world space."""
    def f(p):
        q = P.head_local(p)
        x, fw, z = np.abs(q[:, 0]), q[:, 1], q[:, 2]
        front = 0.066 - 0.95 * np.maximum(x - 0.034, 0) + 0.004 * np.cos(x * 90)   # forehead with temples
        side = 0.004 - 1.9 * np.maximum(-fw - 0.004, 0)                           # round the ear to the nape
        lim = np.where(fw > 0.028, front, np.where(fw > 0.004, side + (front - side) * (fw - 0.004) / 0.024, side))
        return (np.maximum(lim, -0.088) - z) * 0.6
    return f


def build_hair(P, spec, body_f):
    H = spec['hair']
    if H['style'] == 'bald':
        return []
    style = H['style']
    rng = np.random.default_rng(spec['seed'] + 7)
    base = np.array(lin(H['color']), F)
    root_c, tip_c = np.array(lin(tint(H['color'], 0.62)), F), np.array(lin(tint(H['color'], 1.12)), F)
    skull = Baked(lambda p: P.head(p, ears=False), (-0.15, -0.17, 1.50), (0.15, 0.20, 1.86), 0.0045)
    solid = Baked(lambda p: smin(P.hair_hull(p), body_f(p) - 0.010, 0.055), (-0.40, -0.30, 0.95), (0.40, 0.36, 1.90), 0.0095)
    tail = style in ('long', 'ponytail')
    hw = lambda p: hair_weights(P, p, tail)
    line = hairline(P)
    vol = {'long': 0.010, 'bob': 0.012, 'short': 0.009, 'ponytail': 0.006}[style]
    cap = garment(P, lambda p: skull(p) - vol * (0.12 + 0.88 * ss(0, 0.045, -line(p))), line, (-0.10, -0.12, 1.54), (0.10, 0.135, 1.83), 0.0042, 3600, thick=0.002, mat='hair', color=root_c, hem=0.004, weights=hw)[0]
    q = cap.p - P.O
    cap.uv = np.stack([np.arctan2(q[:, 0], q[:, 1]) * 2.2, q[:, 2] * 6], 1).astype(F)
    out = [cap]

    def scalp(az, el):
        """Point on the scalp from azimuth (0 = front, + = character's left) and elevation."""
        d = np.stack([np.sin(az) * np.cos(el), -np.cos(az) * np.cos(el), np.sin(el)], -1).astype(F)
        c = P.O + v(0, 0.012, 0.028)
        r = np.full(len(d), 0.12, F)
        for _ in range(12):
            r -= skull(c + d * r[:, None])
        return c + d * r[:, None]

    clumps = []        # (path K×3, up K×3, width, thickness, shade, taper)

    def grow(roots, dirs, lens, clear, steps=16, gravity=1.0, stiff=0.7, curl=0.0, wid=0.02, th=0.006, target=None):
        """March strands over the head and shoulders: momentum, gravity, collision."""
        k = len(roots)
        lens, clear = np.broadcast_to(lens, k).astype(F), np.broadcast_to(clear, k).astype(F)
        wid = np.broadcast_to(wid, k) * rng.uniform(0.8, 1.2, k)
        p = roots + gradient(skull, roots) * (vol * 0.5)
        g0 = gradient(solid, p, 0.006)
        d = dirs - g0 * np.einsum('ij,ij->i', dirs, g0)[:, None] * 0.9      # comb along the scalp, not away from it
        d = d / length(d)[:, None]
        ph = rng.uniform(0, 6.28, k)
        path = [p]
        st = lens / steps
        for i in range(steps):
            g = np.tile(v(0, 0, -1) * gravity, (k, 1))
            s = solid(p)
            nn = gradient(solid, p, 0.008)
            touch = ss(0.030, 0.008, s - clear)[:, None]
            g = g - nn * np.minimum(np.einsum('ij,ij->i', g, nn), 0)[:, None] * touch    # slide over the head
            d = d * stiff + g * (1 - stiff) - nn * (0.10 * (1 - touch)) * (s < 0.09)[:, None]
            if target is not None:
                d = d + target(p, i / steps)
            d = d / np.maximum(length(d)[:, None], 1e-6)
            sw = np.cos(ph + i * 0.75) * curl
            side = np.cross(d, v(0, 0, 1))
            d = d + side * sw[:, None]
            d = d / np.maximum(length(d)[:, None], 1e-6)
            q = p + d * st[:, None]
            lift = clear * (0.6 + 0.4 * min(1, i / 3))
            for _ in range(3):
                s = solid(q)
                b = s < lift
                if not b.any():
                    break
                q[b] += gradient(solid, q[b], 0.008) * (lift[b] - s[b])[:, None]
            d = q - p
            d = d / np.maximum(length(d)[:, None], 1e-6)
            p = q
            path.append(p)
        path = np.stack(path, 1)
        for i in range(k):
            a = path[i]
            for _ in range(3):
                a[1:-1] = a[1:-1] * 0.5 + (a[:-2] + a[2:]) * 0.25
            clumps.append((a, wid[i], th * rng.uniform(0.8, 1.25), rng.uniform(0.80, 1.14)))

    def frame_face(p, _):
        """Keeps front locks to the sides of the face instead of over the eyes."""
        q = P.head_local(p)
        k = ss(0.0, 0.03, q[:, 1]) * ss(0.045, 0.015, q[:, 2]) * ss(0.080, 0.060, np.abs(q[:, 0])) * ss(-0.14, -0.10, q[:, 2])
        return np.stack([np.sign(q[:, 0]) * k * 0.9, k * 0.15, 0 * k], 1).astype(F)

    down = lambda n: np.tile(v(0, 0, -1), (n, 1))
    PART = 0.30                                    # parting sits off centre, on the character's left
    # a soft edge: fine hairs rooted on the hairline and combed back over it
    short = style == 'short'
    n = 90 if short else 60
    az = np.sort(rng.uniform(-1.35, 1.35, n))
    lo, hi = np.full(n, 0.0), np.full(n, 1.3)
    for _ in range(14):
        m = (lo + hi) / 2
        inside = line(scalp(az, m)) < 0
        lo, hi = np.where(inside, lo, m), np.where(inside, m, hi)
    r = scalp(az, hi + (rng.uniform(0.0, 0.05, n) if style == 'ponytail' else rng.uniform(-0.045, 0.03, n)))
    sd = np.where(az > 0.30, 1.0, -1.0) if style in ('long', 'bob') else np.sin(az)
    d = np.stack([sd * (0.55 if style in ('long', 'bob') else 0.35) + rng.uniform(-0.5, 0.5, n) * (0.2 if style == 'ponytail' else 1), np.full(n, 0.75), np.full(n, 0.9)], 1).astype(F)
    grow(r, d, rng.uniform(0.022, 0.048, n), 0.0015, 8, 0.45, 0.85, 0.05, rng.uniform(0.005, 0.012, n), 0.0018)
    if style in ('long', 'bob'):
        L = 0.56 if style == 'long' else 0.0
        for row, (el, n, clear, wid) in enumerate(((-0.10, 19, 0.003, 0.034), (0.22, 21, 0.007, 0.035), (0.58, 21, 0.011, 0.036), (0.95, 17, 0.015, 0.034), (1.22, 13, 0.014, 0.033))):
            az = np.linspace(0.40 * np.pi, 1.60 * np.pi, n) + rng.uniform(-0.06, 0.06, n)
            if row >= 2:
                az = np.linspace(0.30 * np.pi, 1.70 * np.pi, n) + rng.uniform(-0.06, 0.06, n)
            r = scalp(az, np.full(n, el) + rng.uniform(-0.05, 0.05, n))
            back = 0.5 - 0.5 * np.cos(az)                                       # 1 at the back
            ln = (r[:, 2] - (1.545 if style == 'bob' else 1.60)) + L * (0.55 + 0.45 * back) + rng.uniform(-0.04, 0.04, n) + 0.03
            d = np.stack([np.sin(az), -np.cos(az), np.full(n, -0.6)], 1).astype(F)
            grow(r, d, np.maximum(ln, 0.05), clear + rng.uniform(0, 0.004, n), 18, 1, 0.55, 0.035 if style == 'long' else 0.02, wid, 0.0065)
        # face-framing locks fall from the parting on both sides
        for sgn, a0, a1, n in ((1, PART + 0.05, 1.05, 9), (-1, PART - 0.05, -1.05, 12)):
            az = np.linspace(a0, a1, n)
            r = scalp(az, np.linspace(1.02, 0.62, n) + rng.uniform(-0.03, 0.03, n))
            d = np.stack([np.full(n, 1.15 * sgn), np.linspace(-0.55, -0.15, n), np.full(n, 0.10)], 1).astype(F)
            ln = np.linspace(0.20, 0.30, n) if style == 'bob' else np.linspace(0.25, 0.46, n)
            grow(r, d, ln + rng.uniform(-0.03, 0.03, n), np.linspace(0.018, 0.011, n), 18, 1, 0.66, 0.035, 0.026, 0.0055, target=frame_face)
        n = 13                                     # fringe across the forehead
        az = np.linspace(PART - 0.10, -0.62, n)
        r = scalp(az, np.linspace(0.96, 0.84, n))
        d = np.stack([np.linspace(-0.25, -0.95, n), np.full(n, -1.0), np.full(n, 0.25)], 1).astype(F)
        grow(r, d, np.linspace(0.088, 0.125, n) + rng.uniform(-0.012, 0.012, n), 0.010, 12, 1, 0.72, 0.03, 0.0185, 0.0045)
        n = 8
        r = scalp(np.linspace(PART + 0.02, 0.86, n), np.linspace(0.96, 0.82, n))
        d = np.stack([np.linspace(0.45, 0.95, n), np.full(n, -0.9), np.full(n, 0.2)], 1).astype(F)
        grow(r, d, np.linspace(0.100, 0.135, n), 0.010, 12, 1, 0.72, 0.03, 0.0180, 0.0045)
    elif style == 'short':
        for el, n, ln, clear in ((-0.12, 26, 0.034, 0.002), (0.10, 30, 0.040, 0.003), (0.32, 32, 0.048, 0.005), (0.55, 32, 0.056, 0.007), (0.78, 28, 0.064, 0.009), (1.00, 24, 0.070, 0.012), (1.22, 16, 0.074, 0.014), (1.45, 8, 0.074, 0.016)):
            lo = 0.45 if el < 0.4 else 0.16
            az = np.linspace(lo * np.pi, (2 - lo) * np.pi, n) + rng.uniform(-0.10, 0.10, n)
            r = scalp(az, np.full(n, el) + rng.uniform(-0.09, 0.09, n))
            d = np.stack([np.sin(az) * 0.6 - 0.15 * (el > 0.7), -np.cos(az) * 0.4 + 0.45, np.full(n, 0.10 if el > 0.5 else -0.7)], 1).astype(F)
            d += rng.normal(0, 0.10, d.shape)
            grow(r, d, ln * rng.uniform(0.7, 1.3, n), clear, 9, 1.0, 0.60, 0.03, rng.uniform(0.013, 0.023, n), 0.0036)
        n = 26                                     # swept fringe: roots staggered over two rows
        az = np.linspace(0.70, -0.80, n) + rng.uniform(-0.05, 0.05, n)
        r = scalp(az, 0.86 + 0.10 * (np.arange(n) % 2) + rng.uniform(-0.05, 0.05, n))
        d = np.stack([np.linspace(0.1, -0.95, n), np.full(n, -0.65), np.full(n, 0.85)], 1).astype(F)
        d += rng.normal(0, 0.12, d.shape)
        grow(r, d, rng.uniform(0.060, 0.100, n), 0.010, 11, 1, 0.74, 0.03, rng.uniform(0.013, 0.021, n), 0.0040)
    else:                                           # ponytail: everything is combed to one tie
        tie = P.O + v(0, 0.112, 0.066)
        for el, n in ((-0.15, 15), (0.12, 19), (0.42, 19), (0.72, 17), (1.02, 13), (1.30, 7)):
            az = np.linspace(0.12 * np.pi if el > 0.5 else 0.42 * np.pi, (2 - (0.12 if el > 0.5 else 0.42)) * np.pi, n)
            r = scalp(az, np.full(n, el))
            for i in range(n):
                t = np.linspace(0, 1, 13, dtype=F)[:, None]
                a = r[i] * (1 - t) + tie * t + v(0, 0, 0.012) * np.sin(t * np.pi)
                a = push_out(solid, a, 0.007 + 0.006 * max(el, 0), 5)
                clumps.append((a, 0.022, 0.0055, rng.uniform(0.82, 1.12)))
        # the tail: locks packed around one hanging curve, full below the tie and gathered at the end
        n, m = 34, 20
        a = np.linspace(0, 2 * np.pi, 24, endpoint=False)
        core = spline([tie, tie + v(0, 0.045, 0.012), tie + v(0, 0.085, -0.035), tie + v(0, 0.092, -0.16), tie + v(0, 0.078, -0.33), tie + v(0, 0.082, -0.50)], m)
        t = np.linspace(0, 1, m)
        for i in range(n):
            ring_, th_ = (0.45, 0.5) if i % 3 == 0 else (1.0, 0.0)
            an = i * 2.39996
            end = rng.uniform(0.80, 1.0)
            u = np.linspace(0, end, m)
            c0 = np.stack([np.interp(u, t, core[:, k]) for k in range(3)], 1)
            rad = np.interp(u, [0, 0.10, 0.32, 0.62, 1], [0.010, 0.024, 0.040, 0.034, 0.010]) * ring_
            tan = np.gradient(c0, axis=0)
            tan /= length(tan)[:, None]
            nrm = np.cross(tan, v(1, 0, 0))
            tw = an + 0.5 * u + 0.15 * np.sin(u * 7 + an)
            q = c0 + (np.cos(tw)[:, None] * v(1, 0, 0) + np.sin(tw)[:, None] * nrm) * rad[:, None]
            q = push_out(solid, q.astype(F), 0.010, 5)
            clumps.append((q, rng.uniform(0.020, 0.030), 0.0075, rng.uniform(0.80, 1.14)))
        n = 6
        r = scalp(np.concatenate([np.linspace(0.25, 0.75, 3), -np.linspace(0.15, 0.8, 3)]), np.full(n, 0.82))
        d = np.stack([np.array([0.6, 0.8, 1, -0.6, -0.8, -1.0]), np.full(n, -0.9), np.full(n, 0.2)], 1).astype(F)
        grow(r, d, rng.uniform(0.13, 0.21, n), 0.012, 13, 1, 0.75, 0.05, 0.0115, 0.004)
        ring = np.stack([np.cos(a), 0 * a, np.sin(a)], 1).astype(F) * 0.021 + tie + v(0, 0.004, 0)
        band = tube(ring, ellipse(0.004, 0.0085, 6), ring - tie, 'trim', lin(spec['outfit']['trim']), closed=True)
        out.append(band.bone('head'))

    P_, T_, C_, U_, n0 = [], [], [], [], 0
    sec = np.array([[-1, -0.1], [-0.55, 0.62], [0, 1.0], [0.55, 0.62], [1, -0.1], [0, -0.45]], F)
    for a, wd, th, shade in clumps:
        k = len(a)
        t = np.linspace(0, 1, k)
        up = gradient(solid, a, 0.006)
        up[1:-1] = (up[:-2] + up[1:-1] * 2 + up[2:]) / 4
        w = np.interp(t, [0, 0.15, 0.45, 0.8, 1], [0.55, 0.95, 1.0, 0.62, 0.05])
        p, f = sweep(a, sec * v(wd / 2, th), up, scale=np.stack([w, np.interp(t, [0, 0.2, 0.8, 1], [0.6, 1, 0.7, 0.08])], 1), twist=np.sin(t * 5 + shade * 40) * 0.16)
        f = tris_of(f)
        L = np.concatenate([[0], np.cumsum(length(np.diff(a, axis=0)))])
        u = np.tile(np.linspace(0, 1, 6), k) * wd * 14 + shade * 7.3
        vv = np.repeat(L, 6) * 3.0
        uv = np.concatenate([np.stack([u, vv], 1), [[u[:6].mean(), -0.02], [u[:6].mean(), L[-1] * 3 + 0.02]]])
        c = root_c + (base - root_c) * ss(0, 0.35, t)[:, None]
        c = (c + (tip_c - base) * ss(0.55, 1, t)[:, None]) * shade
        c = np.repeat(c, 6, 0) * np.tile(np.array([0.72, 0.95, 1.08, 0.95, 0.72, 0.5]), k)[:, None]
        c = np.concatenate([c, root_c[None], (tip_c * shade)[None]])
        # keep winding outward: compare with the ridge direction
        fn = np.cross(p[f[:, 1]] - p[f[:, 0]], p[f[:, 2]] - p[f[:, 0]])
        ctr = np.concatenate([np.repeat(a, 6, 0), a[:1], a[-1:]])
        if np.einsum('ij,ij->', fn, p[f[:, 0]] - ctr[f[:, 0]]) < 0:
            f = f[:, ::-1]
        P_.append(p), T_.append(f + n0), C_.append(c), U_.append(uv)
        n0 += len(p)
    p, c = np.concatenate(P_), np.concatenate(C_)
    h = Part(p, np.concatenate(T_), 'hair', c, uv=np.concatenate(U_).astype(F))
    h.shade(0.55 + 0.45 * ss(-0.002, 0.020, skull(p)))        # strands near the scalp sit in shadow
    h.w = hw(p)
    out.append(h)
    return out


def build_headgear(P, spec):
    o, out = spec['outfit'], []
    metal, trim = lin(o['metal']), lin(o['trim'])
    wear = (spec.get('headwear') or {}).get('kind')
    if wear in ('closed_helmet', 'open_helmet'):
        return build_helmet(P, spec)
    if wear == 'hood':
        return build_hood(P, spec)
    if o['horns']:
        for s in (1, -1):
            pts = [(0.052, 0.045, 0.075, 0.0165), (0.082, 0.040, 0.108, 0.0150), (0.112, 0.010, 0.142, 0.0115), (0.118, -0.028, 0.186, 0.0070), (0.098, -0.050, 0.226, 0.0012)]
            a = spline(pts, 30)
            ridge = 1 + 0.10 * np.sin(np.linspace(0, 46, 30)) * np.linspace(1, 0.1, 30)
            t = tube(P.head_world(a[:, :3] * v(s, 1, 1)), ellipse(1, 0.86, 10), (0, 1, 0), 'metal', lin('2a2226'), scale=(a[:, 3] * ridge)[:, None])
            out.append(t.bone('head'))
    if o['crown']:
        sk = lambda p: P.head(p, ears=False) - 0.016
        a = np.linspace(0, 2 * np.pi, 64, endpoint=False)
        q = np.stack([np.sin(a) * 0.09, np.cos(a) * 0.11, 0.060 - 0.012 * np.cos(a) * -1], 1)
        ring = project(sk, P.head_world(q), 6, 1.0, 0.05)
        up = gradient(sk, ring)
        out.append(tube(ring, ellipse(0.0062, 0.0026, 8, 0.6), up, 'trim', trim, closed=True).bone('head'))
        for i, h in ((0, 0.052), (4, 0.034), (60, 0.034), (8, 0.024), (56, 0.024)):
            path = np.array([ring[i] - v(0, 0, 0.004), ring[i] + v(0, 0, h * 0.5) + up[i] * 0.004, ring[i] + v(0, 0, h) + up[i] * 0.002])
            out.append(tube(spline(path, 6), ellipse(0.0058, 0.0024, 6), up[i], 'trim', trim, scale=np.array([1, 1.15, 1, 0.7, 0.4, 0.05])[:, None]).bone('head'))
        gem = tube(np.array([ring[0] + up[0] * 0.001, ring[0] + up[0] * 0.007]), ellipse(0.006, 0.008, 8), (0, 0, 1), 'glow' if o['glow'] else 'trim', lin(o['glow'] or 'b01828'))
        out.append(gem.bone('head'))
    if P.female and P.face['ears'] == 'human':                 # drop earrings
        for s in (1, -1):
            b = P.head_world([[0.0755 * s, -0.002, -0.046]])[0]
            path = np.array([b + v(0, 0, 0.004), b, b - v(0, 0, 0.012), b - v(0, 0, 0.026)])
            out.append(tube(spline(path, 8), ellipse(0.0024, 0.0016, 6), (0, -1, 0), 'trim', trim, scale=np.array([0.3, 0.35, 0.3, 0.3, 0.8, 1.2, 0.7, 0.05])[:, None]).bone('head'))
    return out


# ------------------------------------------------------------------------ helmets and hoods
def build_helmet(P, spec):
    """Plate helmet over a smooth head volume. closed: eye slit and breaths; open: the face stays free."""
    o, H = spec['outfit'], spec['headwear']
    metal, tr = lin(o['metal']), dict(w=0.0042, t=0.0030, mat='trim', color=lin(o['trim']))
    closed, out = H['kind'] == 'closed_helmet', []
    ez = P.eye_z

    def hull(p):
        q = P.head_local(p)
        aq = np.stack([np.abs(q[:, 0]), q[:, 1], q[:, 2]], 1)
        d = ellipsoid(aq, (0, -0.014, 0.034), (0.0940, 0.1180, 0.1010))
        d = smin(d, ellipsoid(aq, (0, 0.012, -0.040), (0.0860, 0.0980, 0.0980)), 0.04)
        if closed:                                               # the visor comes to a keel in front
            d = smin(d, ellipsoid(aq, (0, 0.070, -0.040), (0.042, 0.066, 0.076)), 0.045)
        keel = 0.0060 * np.exp(-(q[:, 0] / 0.010) ** 2) * (1 if closed else ss(0.02, 0.06, q[:, 2]))
        brow = 0.0040 * np.exp(-((q[:, 2] - 0.024 - 0.25 * aq[:, 0]) / 0.006) ** 2) * (q[:, 1] > 0)
        return d - keel - brow

    def mask(p):
        q = P.head_local(p)
        x, f, z = np.abs(q[:, 0]), q[:, 1], q[:, 2]
        rim = -0.112 + 0.30 * np.maximum(-f, 0) * 0 - 0.020 * ss(0.03, 0.10, f) - z       # below the jaw, dipping at the front
        if closed:
            slit = 0.0068 - np.abs(z - 0.002 - 0.22 * np.maximum(x - 0.012, 0)) - 0.004 * ss(0.045, 0.062, x) - 9 * (f < 0.02) - 9 * (x < 0.006)
            holes = np.full(len(p), -9.0)
            for i in range(4):
                for j in range(2):
                    cx, cz = 0.020 + 0.011 * i, -0.052 - 0.014 * j - 0.004 * i
                    holes = np.maximum(holes, 0.0030 - np.hypot(x - cx, z - cz) - 9 * (f < 0.03))
            return np.maximum(np.maximum(rim, slit), holes)
        face = np.minimum(0.052 - 0.10 * np.maximum(-z - 0.03, 0) - x, 0.030 + 0.25 * x - z) - 9 * (f < 0.0)
        return np.maximum(rim, face)
    bone = lambda p: rigging.rigid(len(p), 'head')
    out += garment(P, hull, mask, (-0.125, -0.175, 1.52), (0.125, 0.150, 1.84), 0.0036, 6500, 0.004, 'metal', metal, 0.006, trim=tr, weights=bone)
    # padded collar: closes the gap between gorget and helmet
    r0, r1 = (0.071, 0.064) if P.female else (0.084, 0.077)
    collar = lambda p: capsule(p, (0, -0.004, 1.42), (0, 0.000, 1.60), r0, r1) - 0.0022 * np.sin(p[:, 2] * 420)
    out += garment(P, collar, lambda p: np.maximum(p[:, 2] - 1.605, 1.440 - p[:, 2]), (-0.12, -0.12, 1.41), (0.12, 0.12, 1.63), 0.0052, 1500, 0.004, 'leather', lin(tint(o['leather'], 0.45)))
    if closed and H.get('eye_glow') and o['glow']:
        for sx in (1, -1):
            pts = P.head_world(np.array([(0.016, 0.10, 0.002), (0.030, 0.10, 0.004), (0.046, 0.09, 0.008)], F) * v(sx, 1, 1))
            q, up = surface_path(hull, pts, 10, -0.0015)
            out.append(tube(q, ellipse(0.0052, 0.0030, 8), up, 'glow', lin(o['glow']), scale=np.interp(np.linspace(0, 1, 10), [0, 0.5, 1], [0.4, 1, 0.2])[:, None]).bone('head'))
    # comb along the crown
    crest = float(H.get('crest', 0.5))
    if crest > 0.05:
        a = np.linspace(0.42, 2.75, 26)
        pts = P.head_world(np.stack([0 * a, np.cos(a) * 0.11 - 0.014, np.sin(a) * 0.10 + 0.034], 1))
        pts = project(hull, pts, 8, 1.0, 0.03)
        up = gradient(hull, pts)
        s = np.linspace(0, 1, 26)
        t = tube(pts + up * 0.003, ellipse(0.0042, 0.030 * crest + 0.004, 8), up, 'metal', metal, scale=np.stack([np.ones(26), np.interp(s, [0, 0.35, 0.8, 1], [0.15, 1, 0.75, 0.1])], 1))
        out.append(t.bone('head'))
    if H.get('asymmetric'):                                      # one swept horn and a riveted cheek plate, character's left only
        a = spline([(0.088, 0.020, 0.052, 0.0170), (0.128, 0.004, 0.082, 0.0145), (0.150, -0.036, 0.132, 0.0100), (0.140, -0.070, 0.196, 0.0015)], 28)
        ridge = 1 + 0.08 * np.sin(np.linspace(0, 50, 28)) * np.linspace(1, 0.1, 28)
        out.append(tube(P.head_world(a[:, :3]), ellipse(1, 0.84, 10), (0, 1, 0), 'metal', lin(tint(o['metal'], 0.6)), scale=(a[:, 3] * ridge)[:, None]).bone('head'))
        plate = lambda p: hull(p) - 0.0055

        def pm(p):
            q = P.head_local(p)
            return np.maximum(np.maximum(0.034 - q[:, 0], np.abs(q[:, 1] - 0.018) - 0.040 + 0.25 * np.maximum(q[:, 2] + 0.02, 0)), np.maximum(q[:, 2] + 0.022, -0.100 - q[:, 2]))
        out += garment(P, plate, pm, (-0.01, -0.13, 1.56), (0.125, 0.07, 1.70), 0.0040, 900, 0.004, 'metal', lin(tint(o['metal'], 1.2)), 0.004, trim=tr, weights=bone)
    return out


def hood_field(P):
    def f(p):
        q = P.head_local(p)
        aq = np.stack([np.abs(q[:, 0]), q[:, 1], q[:, 2]], 1)
        d = ellipsoid(aq, (0, -0.012, 0.030), (0.1130, 0.1300, 0.1180))
        d = smin(d, ellipsoid(aq, (0, -0.105, 0.062), (0.052, 0.090, 0.058)), 0.06)      # peak falling back
        d = smin(d, capsule(aq, (0, -0.010, -0.06), (0, -0.014, -0.17), 0.108, 0.128), 0.05)
        d = smin(d, P.torso(p) - 0.040, 0.05)
        a = np.arctan2(q[:, 0], q[:, 1])
        w = ss(-0.02, -0.14, q[:, 2])
        return d - 0.0050 * w * np.sin(a * 9 + 1.3 * np.sin(q[:, 2] * 30)) - 0.0030 * np.sin(q[:, 2] * 60 + 5 * np.abs(q[:, 0]) * 10) * ss(0.02, -0.08, q[:, 1])
    return f


def build_hood(P, spec):
    o = spec['outfit']
    f = hood_field(P)
    tr = dict(w=0.0046, t=0.0030, mat='trim', color=lin(o['trim']))

    def mask(p):
        q = P.head_local(p)
        x, z = np.abs(q[:, 0]), q[:, 2]
        face = np.minimum(np.minimum(0.071 - 0.9 * np.maximum(z - 0.045, 0) - 0.35 * np.maximum(-z - 0.06, 0), 0.098 - z), z + 0.150) - x * 0
        face = np.minimum(face - x, np.minimum(0.098 - z, z + 0.150)) - 9 * (q[:, 1] < 0.0)
        hem = 1.352 + 0.10 * np.abs(p[:, 0]) - 0.05 * (p[:, 1] < 0) - p[:, 2]
        arms = np.abs(p[:, 0]) - 0.215
        return np.maximum(np.maximum(face, hem), arms)

    def w(p):
        z = p[:, 2]
        k = ss(1.42, 1.56, z)
        out = rigging.rigid(len(p), 'chest') * (1 - k)[:, None]
        return out + rigging.rigid(len(p), 'head') * k[:, None]
    return garment(P, f, mask, (-0.26, -0.24, 1.26), (0.26, 0.24, 1.86), 0.0060, 7000, 0.004, 'cloth', lin(o['accent'] if spec['headwear'].get('accent') else o['main']), 0.022, trim=tr, weights=w)


def tuck(parts, field, zlo):
    """Hair under a hood stays under it."""
    for q in parts:
        for _ in range(3):
            d = field(q.p)
            b = (d > -0.009) & (q.p[:, 2] > zlo)
            if not b.any():
                break
            q.p[b] -= gradient(field, q.p[b], 0.003) * (d[b] + 0.009)[:, None]
    return parts
