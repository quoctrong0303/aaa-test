"""Paints one texture set for the whole suit, texel by texel, from positions in the rest pose.

Each texel knows its place on the body, its plate's edge distance and its occlusion, so borders,
engraving, scratches, bright worn edges and glowing cracks follow the armour instead of tiling.
"""
import numpy as np
from eclipse_armor import BONE, BURNT, CHAR, CLOTH, CRIMSON, GLOW, HORN, LEATHER, MAIL, PORCELAIN, STEEL, LINEN
from sdf import F, fbm, length, par, rot, smoothstep as ss, v, vnoise


def raster(uv, n):
    """uv: (T, 3, 2). Returns texel index, triangle index and barycentrics for every covered texel."""
    q = uv * n - 0.5
    lo, hi = np.floor(q.min(1) - 0.3).astype(int), np.ceil(q.max(1) + 0.3).astype(int)
    size = (hi - lo + 1).max(1)
    a, b, c = q[:, 0], q[:, 1], q[:, 2]
    det = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (c[:, 0] - a[:, 0]) * (b[:, 1] - a[:, 1])
    det = np.where(np.abs(det) < 1e-9, 1e-9, det)
    T, K, B = [], [], []
    s0 = 0
    for s in (4, 8, 16, 32, 64, 128, 256, 512, 1024):
        ids = np.nonzero((size > s0) & (size <= s))[0]
        s0 = s
        oy, ox = np.mgrid[0:s, 0:s].reshape(2, -1)
        step = max(1, 3_000_000 // (s * s))
        for i in range(0, len(ids), step):
            t = ids[i:i + step]
            x, y = lo[t, 0][:, None] + ox, lo[t, 1][:, None] + oy
            dx, dy = x - a[t, 0][:, None], y - a[t, 1][:, None]
            u = (dx * (c[t, 1] - a[t, 1])[:, None] - dy * (c[t, 0] - a[t, 0])[:, None]) / det[t][:, None]
            w = (dy * (b[t, 0] - a[t, 0])[:, None] - dx * (b[t, 1] - a[t, 1])[:, None]) / det[t][:, None]
            e = 0.02
            ok = (u >= -e) & (w >= -e) & (u + w <= 1 + e) & (x >= 0) & (y >= 0) & (x < n) & (y < n)
            j, k = np.nonzero(ok)
            T.append(y[j, k] * n + x[j, k])
            K.append(t[j])
            B.append(np.stack([1 - u[j, k] - w[j, k], u[j, k], w[j, k]], 1).astype(F))
    T, K, B = np.concatenate(T), np.concatenate(K), np.concatenate(B)
    T, first = np.unique(T, return_index=True)
    return T, K[first], B[first]


def cells(p, seed=0):
    """Voronoi: distance to the nearest border between cells, in cell units, and a random value per cell."""
    i = np.floor(p).astype(np.int64)
    f = p - i
    d1, d2 = np.full(len(p), 9.0, F), np.full(len(p), 9.0, F)
    who = np.zeros(len(p), F)
    for a in (-1, 0, 1):
        for b in (-1, 0, 1):
            for c in (-1, 0, 1):
                n = (i[:, 0] + a) * 374761393 + (i[:, 1] + b) * 668265263 + (i[:, 2] + c) * 1440662683 + seed * 974711
                n = (n ^ (n >> 13)) * 1274126177
                n = n ^ (n >> 16)
                h = np.stack([n & 1023, (n >> 10) & 1023, (n >> 20) & 1023], 1) / 1023.0
                d = length(v(a, b, c) + h.astype(F) - f)
                near = d < d1
                d2 = np.where(near, d1, np.minimum(d2, d))
                who = np.where(near, h[:, 0], who)
                d1 = np.minimum(d1, d)
    return (d2 - d1).astype(F), who.astype(F)


# where the god's blood broke through: (centre, reach, strength); the left side took the blow
WOUNDS = (((0.055, -0.150, 1.335), 0.145, 1.0), ((0.255, -0.02, 1.455), 0.120, 0.75), ((0.44, 0.0, 1.12), 0.085, 0.65), ((0.075, 0.13, 1.34), 0.10, 0.6), ((0.098, -0.075, 0.32), 0.10, 0.6), ((0.070, -0.075, 1.70), 0.060, 0.5))


# the knight's palette; another character's armour module brings its own LOOK
LOOK = {
    'plate': (0.120, 0.122, 0.140), 'worn': (0.52, 0.50, 0.49), 'dirt': (0.040, 0.026, 0.020), 'rough': 0.40, 'grime': 1.0,
    'cloth': (0.026, 0.023, 0.028), 'crimson': (0.150, 0.010, 0.014), 'horn': (0.062, 0.052, 0.054), 'horn_metal': 0.0, 'trim': None,
    'hot': (1.0, 0.055, 0.045), 'core': (0, 0.75, 0.45), 'cracks': (17, 41, 1.0), 'vein': (0.040, 0.20, 0.32, 1.46, 1.05), 'blade': None, 'burn': False, 'wounds': WOUNDS, 'leather': (0.050, 0.034, 0.026), 'scars': (), 'horn_ring': 0.45, 'scratch': 1.0, 'thread': 1.0, 'grain': 1.0, 'cloud': 1.0, 'form': 0.0, 'ink': 0.0, 'rust': 0.0, 'own': None, 'lamp': 1.0, 'mud': (0.030, 0.022, 0.017), 'mudline': (0.75, 0.42), 'hem': None, 'weave': 1.0, 'mudk': 0.6, 'strokes': (), 'band': (0.0085, 0.0225), 'cord': (0.0090, 0.0140), 'hemline': None,
}


def wound(p):
    g = np.zeros(len(p), F)
    for c, r, s in LOOK['wounds']:
        g = np.maximum(g, s * np.clip(1.15 - length(p - v(*c)) / r, 0, 1))
    x, y = np.abs(p[:, 0] - 10.0), p[:, 1]                          # the sword bleeds along its fuller
    half, a, b, c, d = LOOK['vein']
    vein = np.clip(1.05 - x / half, 0, 1) * ss(a, b, y) * ss(c, d, y) * (0.80 + 0.25 * np.sin(y * 13))
    return np.where(p[:, 0] > 5, vein, g).astype(F)


MORE = {}                                                         # per texel, for LOOK['own']: pat (place on the pattern), band (part of a drape.strip), ridge (-1 deep in a fold .. 1 on its crest), cut (True: no cloth here)


def rubbed(mid, alb, ro):
    """Woven wool: rubbed pale along the crests of its folds, dark and dusty inside them."""
    m = np.nonzero(MORE['fine'])[0]
    k = MORE['ridge'][m]
    alb[m] *= (1 + 0.14 * np.maximum(k, 0) * (1 + 0.8 * mid[m]) + 0.36 * np.minimum(k, 0))[:, None]
    ro[m] = np.minimum(ro[m], 0.90 - 0.10 * np.maximum(k, 0) + 0.05 * mid[m])


def strands(m, orn, dirt, colour, alb, ro, me, h):
    """Locks of hair (drape.strip) at the texels m: every lock is many strands, which part towards the tip. orn: 0.25 x layer (0 broad and dark .. 2 fine) + a number of its own below 0.2."""
    if not len(m):
        return
    x, t, o = MORE['pat'][m, 0], MORE['pat'][m, 1], orn[m]
    layer = np.minimum(np.floor(o / 0.25 + 1e-3), 2)
    pick = lambda *q: np.array(q, F)[layer.astype(int)]
    salt = o * 977.0
    a = x * pick(8, 6, 4) + 0.8 * np.sin(t * 6 + salt) * t + 0.35 * np.sin(t * 17 + salt * 1.7 + x * 3)
    k = np.floor(a)
    chance = lambda z: np.mod(np.sin(k * 12.9898 + salt * 78.233 + z) * 43758.5453, 1).astype(F)
    c = np.abs(a - k - 0.5) * 2                                     # 0 in the middle of a strand, 1 between two
    end = pick(0.74, 0.62, 0.50) + 0.36 * chance(1.0)
    thick = pick(1.35, 1.12, 1.0) * ss(end, end - 0.42, t) * ss(-0.01, 0.05, t + 0.05 * chance(3.0))
    MORE['cut'][m] = (c > thick) | ((np.abs(x) > 0.86) & (chance(5.0) < 0.5))
    tone = (0.62 + 0.75 * chance(2.0)) * pick(0.52, 0.95, 1.25) * (0.72 + 0.42 * (1 - c ** 2)) * (0.80 + 0.35 * t)
    alb[m] = (np.array(colour, F) * tone[:, None]) * (1 + 0.12 * (chance(7.0) - 0.5)[:, None] * np.array([1, 0, -1], F)) * (1 - 0.35 * dirt[m])[:, None]
    ro[m], me[m], h[m] = 0.50 + 0.12 * chance(4.0), 0.0, 0.0012 * np.sqrt(np.maximum(1 - c ** 2, 0))


def bilinear(G, pat, closed):
    """Sample a grid[threads, rows, k] at pattern places."""
    n, m = G.shape[:2]
    u, w = pat[:, 0] % n if closed else pat[:, 0].clip(0, n - 1), pat[:, 1].clip(0, m - 1)
    i, j = np.floor(u).astype(int), np.minimum(np.floor(w).astype(int), m - 2)
    i = i % n if closed else np.minimum(i, n - 2)
    a, b, i1 = (u - np.floor(u) if closed else u - i)[:, None], (w - j)[:, None], (i + 1) % n
    return (G[i, j] * (1 - a) + G[i1, j] * a) * (1 - b) + (G[i, j + 1] * (1 - a) + G[i1, j + 1] * a) * b


def crests(P, N, closed):
    """How far each point of a fallen grid stands out from its surroundings, wide folds and narrow ones: -1..1."""
    out = 0
    for r in (2, 5):
        Q = P
        for _ in range(r * r):
            R = np.concatenate([Q[-1:], Q, Q[:1]]) if closed else np.concatenate([2 * Q[:1] - Q[1:2], Q, 2 * Q[-1:] - Q[-2:-1]])
            Q = 0.5 * Q + 0.25 * (R[2:] + R[:-2])
        d = ((P - Q) * N).sum(2)
        out = out + 0.5 * np.tanh(d / (0.0012 * r))
    return out[..., None].astype(F)


def cloth_detail(q, tri, B, uv):
    """What the fallen grid shows and the game mesh cannot: normals in tangent space, normals in space, crests, and the place on the pattern."""
    pat = np.einsum('ij,ijk->ik', B, q.pat[tri])
    P, N, closed = q.fine
    nf = bilinear(N, pat, closed)
    nf /= length(nf)[:, None].clip(1e-6)
    nl = np.einsum('ij,ijk->ik', B, q.n0[tri])
    nl /= length(nl)[:, None].clip(1e-6)
    a, b, c = (q.p0[tri[:, k]] for k in range(3))
    s0, s1 = uv[:, 1] - uv[:, 0], uv[:, 2] - uv[:, 0]
    x, y = np.cross(c - a, nl), np.cross(nl, b - a)                 # the gradients of u and v, as the game's shader finds them
    det = (np.cross(b - a, c - a) * nl).sum(1)[:, None]
    T, V = (x * s0[:, :1] + y * s1[:, :1]) * np.sign(det), (x * s0[:, 1:] + y * s1[:, 1:]) * np.sign(det)
    T, V = T / length(T)[:, None].clip(1e-9), V / length(V)[:, None].clip(1e-9)
    t = np.stack([(nf * T).sum(1), (nf * V).sum(1), (nf * nl).sum(1).clip(0.25, 1)], 1)
    return t / length(t)[:, None], nf, bilinear(crests(P, N, closed), pat, closed)[:, 0], pat


def paint(p, n, kind, edge, orn, ao, barb):
    """Texel attributes -> (albedo, roughness, metalness, height in metres, emission 0..1)."""
    N = len(p)
    big, mid, fine = par(lambda q: fbm(q * 9, 3, 2), p), par(lambda q: fbm(q * 38, 3, 7), p), par(lambda q: vnoise(q * 420, 3), p)
    alb, ro, me, h, em = np.zeros((N, 3), F), np.full(N, 0.6, F), np.zeros(N, F), np.zeros(N, F), np.zeros(N, F)
    dirt = np.clip(0.55 * ss(0.95, 0.55, ao) + 0.55 * LOOK['cloud'] * ss(0.05, 0.6, mid * 0.6 + big * 0.6) - 0.05, 0, 1)

    # ---- plate
    m = kind == STEEL
    q, e, o = p[m], edge[m], orn[m]
    rim = ss(0.0080, 0.0064, e)
    line = np.exp(-((e - 0.0094) / 0.0009) ** 2) + 0.7 * o * np.exp(-((e - 0.0300) / 0.0008) ** 2)
    band = o * ss(0.0112, 0.0124, e) * ss(0.0290, 0.0278, e)
    warp = np.stack([par(lambda x, s=s: fbm(x * 30, 2, s), q) for s in (40, 41, 42)], 1)
    scroll = np.sin(par(lambda x: fbm(x * 52 + 1.0, 2, 44), q + warp * 0.012) * 17)
    scroll = ss(0.05, 0.55, scroll) * band
    scr = np.zeros(len(q), F)
    for i, (ax, an) in enumerate((('x', 0.7), ('y', 1.9), ('z', 2.6), ('x', 2.4))):                  # cuts from other blades, each family its own way
        k = q @ rot(ax, an)
        r = 1 - np.abs(par(lambda x, i=i: vnoise(x * v(170, 7, 7), 60 + i), k)) * 16
        scr = np.maximum(scr, np.clip(r, 0, 1) * ss(0.30, 0.55, par(lambda x, i=i: vnoise(x * 19, 80 + i), q)))
    scr *= LOOK['scratch']
    ham = par(lambda x: vnoise(x * 75, 11), q)
    nick = ss(0.45, 0.75, par(lambda x: vnoise(x * 110, 12), q)) * ss(0.010, 0.001, e)
    H = 0.0011 * rim - 0.0009 * line + 0.0005 * scroll - 0.00042 * scr + 0.00022 * ham + 0.0007 * mid[m] - 0.0010 * nick
    worn = np.clip(ss(0.0050, 0.0008, e) * (0.65 + 0.7 * mid[m]) + 0.55 * rim * ss(-0.1, 0.5, mid[m]) + 0.75 * scr + 0.35 * scroll, 0, 1)
    d = np.clip(dirt[m] + 0.8 * line * 0.7 + 0.35 * band * (1 - scroll / np.maximum(band, 1e-3)), 0, 1) * min(LOOK['grime'], 1)
    d = np.clip(d * LOOK['grime'], 0, 1)
    tint = np.array(LOOK['plate'], F)[None]
    if LOOK['blade']:
        tint = np.where(((q[:, 0] > 5) & (q[:, 1] > 0.3))[:, None], np.array(LOOK['blade'], F), tint)
    c = tint * (1 + LOOK['cloud'] * (0.35 * big[m] + 0.25 * mid[m]))[:, None]
    if LOOK['rust']:
        c = c * (1 + LOOK['rust'] * ss(-0.05, 0.40, big[m] + 0.5 * mid[m])[:, None] * np.array([0.10, -0.32, -0.55], F))
    c = c * (1 - worn[:, None]) + np.array(LOOK['worn'], F) * worn[:, None]
    c = c * (1 - 0.75 * d[:, None]) + np.array(LOOK['dirt'], F) * 0.75 * d[:, None]
    alb[m], h[m] = c, H
    ro[m] = np.clip(LOOK['rough'] + 0.10 * mid[m] + 0.05 * fine[m] - 0.13 * worn + 0.38 * d, 0.2, 0.95)
    me[m] = 1 - 0.65 * d
    if LOOK['burn']:                                                # gilding scorched off around the wounds
        far = np.zeros(len(q), F)
        for c0, r0, s0 in LOOK['wounds']:
            far = np.maximum(far, s0 * np.clip(1.4 - length(q - v(*c0)) / (r0 * 1.25), 0, 1))
        s = ss(0.42, 0.86, far + 0.42 * big[m] + 0.30 * mid[m]) * (q[:, 0] < 5) * (1 - 0.75 * worn)
        alb[m] = alb[m] * (1 - s[:, None]) + np.array([0.017, 0.014, 0.014], F) * s[:, None]
        ro[m] = ro[m] + (0.72 - ro[m]) * s
        me[m] *= 1 - 0.5 * s
    m = kind == CHAR                                                # cinder: plates of slag over embers
    cb, tone = cells((p[m] + 0.006 * np.stack([vnoise(p[m] * 60, i) for i in (30, 31, 32)], 1)) * 46, 12)
    gap = ss(0.16, 0.0, cb)
    alb[m] = np.array([0.026, 0.021, 0.020], F) * (0.6 + 0.8 * tone + 0.5 * mid[m] - 0.6 * gap)[:, None]
    ro[m], h[m] = 0.70 - 0.15 * tone, 0.0012 * (tone - gap) + 0.0006 * mid[m]

    m = kind == BURNT                                               # skin baked to charcoal: drawn fibres, a net of dry cracks, ash on what faces up
    q = p[m]
    fib = par(lambda x: vnoise(np.where((np.abs(x[:, :1]) > 0.24) & (x[:, 2:] > 0.8), np.stack([x[:, 0] * 22 - x[:, 2] * 26, x[:, 1] * 210, (x[:, 0] + x[:, 2]) * 150], 1), x * v(190, 190, 20)), 24), q)
    cb, tone = cells(q * 62 + 0.35 * np.stack([vnoise(q * 90, i) for i in (25, 26, 27)], 1), 14)
    dry = ss(0.07, 0.0, cb) * ss(-0.25, 0.25, big[m] + 0.5 * mid[m])
    ash = ss(0.25, 0.9, n[m][:, 2] + 0.5 * mid[m]) * 0.5
    alb[m] = (np.array([0.036, 0.034, 0.037], F) * (1 + 0.30 * fib + 0.45 * mid[m] + 0.25 * tone - 0.75 * dry)[:, None]) * (1 - ash)[:, None] + np.array([0.105, 0.100, 0.098], F) * ash[:, None]
    ro[m], h[m] = np.clip(0.74 + 0.10 * fib + 0.15 * ash, 0.4, 1), 0.0007 * fib + 0.0009 * mid[m] - 0.0011 * dry
    m = kind == BONE                                                # scorched bone: ivory left on the ridges, soot in the hollows
    q = p[m]
    soot = np.clip(ss(0.95, 0.45, ao[m]) + 0.75 * ss(-0.15, 0.35, big[m] + 0.6 * mid[m]) + 0.25, 0, 1)
    fx = q * v(1, 1, 1)
    fx[:, 0] = np.abs(fx[:, 0])
    for a, b, c, r in LOOK.get('hollows', ()):                      # sockets, nose, the gape of the jaw
        soot = np.maximum(soot, 1.7 * ss(1.35, 0.75, length(fx - v(a, b, c)) / r))
    cb, _ = cells(q * 48 + 0.5 * np.stack([vnoise(q * 70, i) for i in (28, 29, 33)], 1), 16)
    split = ss(0.045, 0.0, cb) * ss(0.0, 0.3, mid[m] + 0.3)
    alb[m] = (np.array([0.300, 0.245, 0.180], F) * (1 + 0.25 * mid[m])[:, None] * (1 - np.minimum(soot, 1)[:, None]) + np.array([0.050, 0.038, 0.030], F) * np.where(soot > 1, 1.8 - soot, soot)[:, None].clip(0.08, 1)) * (1 - 0.7 * split)[:, None]
    ro[m], h[m] = 0.62 + 0.25 * np.minimum(soot, 1), 0.0005 * mid[m] - 0.0008 * split
    m = kind == LINEN                                                # old linen wound in turns
    q = p[m]
    arm = (np.abs(q[:, 0]) > 0.24) & (q[:, 2] > 0.8)
    s = np.where(arm, (np.abs(q[:, 0]) * 0.643 - q[:, 2] * 0.766) / 0.026, q[:, 2] / 0.031) + 0.25 * vnoise(q * 20, 34) + 0.9 * q[:, 1] / 0.10
    s = s - np.floor(s)
    fold_ = ss(0.12, 0.0, s) + 0.5 * ss(0.90, 1.0, s)
    weft = np.sin((q[:, 0] + q[:, 1]) * 2100) * np.sin(q[:, 2] * 2100)
    stain = np.clip(dirt[m] * 1.2 + 0.6 * ss(0.0, 0.5, big[m]), 0, 1)
    alb[m] = (np.array([0.170, 0.148, 0.120], F) * (1 + 0.12 * weft + 0.30 * mid[m] - 0.60 * fold_)[:, None]) * (1 - 0.72 * stain)[:, None]
    ro[m], h[m] = 0.95, 0.0012 * s - 0.0010 * fold_ + 0.00012 * weft

    # ---- cracks: black burnt lips with light inside
    g = wound(p) * np.isin(kind, LOOK.get('cracked', (STEEL, CHAR)))
    g = np.where(kind == CHAR, np.maximum(g * 0.8, 0.10 + 0.34 * ss(0.15, 0.5, big)), g)
    s = np.nonzero(g > 0.02)[0]
    if len(s):
        q = p[s] + 0.010 * np.stack([vnoise(p[s] * 45, i) for i in (90, 91, 92)], 1) + 0.0035 * np.stack([vnoise(p[s] * 150, i) for i in (93, 94, 95)], 1)
        c1, c2, cw = LOOK['cracks']
        b1, _ = cells(q * c1, 3)
        b2, _ = cells(q * c2, 4)
        gg = g[s]
        w1, w2 = 0.075 * cw * gg ** 0.8, 0.085 * cw * np.clip(gg - 0.42, 0, 1)
        k = np.maximum(ss(1.0, 0.45, b1 / np.maximum(w1, 1e-4)), 0.8 * ss(1.0, 0.4, b2 / np.maximum(w2, 1e-4)))
        lip = np.maximum(ss(3.4, 1.0, b1 / np.maximum(w1, 1e-4)), ss(3.0, 1.0, b2 / np.maximum(w2, 1e-4)))
        em[s] = k * ss(0.02, 0.25, gg) * np.where(kind[s] == BURNT, LOOK.get('skin_glow', 1.0), LOOK.get('coal_glow', 1.0))
        alb[s] *= (1 - 0.80 * lip)[:, None]
        ro[s] = ro[s] + (0.85 - ro[s]) * lip
        me[s] *= 1 - 0.7 * lip
        h[s] -= 0.0022 * k + 0.0004 * lip

    # ---- one great wound drawn by hand: strokes on the front of the breastplate
    if LOOK['scars']:
        s = np.nonzero((kind == STEEL) & (p[:, 1] < -0.05) & (np.abs(p[:, 0]) < 0.16) & (p[:, 2] > 1.12) & (p[:, 2] < 1.42))[0]
        q = p[s][:, [0, 2]] + 0.0042 * np.stack([vnoise(p[s] * 70, i) for i in (96, 97)], 1) + 0.0016 * np.stack([vnoise(p[s] * 230, i) for i in (98, 99)], 1)
        k = np.full(len(s), -9.0, F)
        for *pts, wd in LOOK['scars']:
            run, total = 0.0, sum(np.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(pts, pts[1:]))
            for a, b in zip(pts, pts[1:]):
                a, b = np.array(a, F), np.array(b, F)
                L = float(np.hypot(*(b - a)))
                t = np.clip(((q - a) @ (b - a)) / L ** 2, 0, 1)
                width = wd * (1 - 0.93 * (run + t * L) / total)     # each stroke thins out to nothing
                k = np.maximum(k, 1 - length(q - a - t[:, None] * (b - a)) / np.maximum(width, 5e-4))
                run += L
        hot, lip = ss(0.0, 0.55, k), ss(-1.1, 0.0, k)
        em[s] = np.maximum(em[s], 0.70 * hot)
        alb[s] *= (1 - 0.85 * lip)[:, None]
        ro[s] = ro[s] + (0.85 - ro[s]) * lip
        me[s] *= 1 - 0.7 * lip
        h[s] += 0.0012 * ss(-1.6, -0.6, k) * (1 - lip) - 0.0026 * hot - 0.0005 * lip

    # ---- mail, leather, cloth, horn
    m = kind == MAIL
    q = p[m]
    a, b = (q[:, 0] + q[:, 1]) * 620, q[:, 2] * 560
    row = np.floor(b / np.pi)
    ring = np.abs(np.sin(b)) * (0.55 + 0.45 * np.cos(a + row * np.pi))
    alb[m] = (np.array([0.105, 0.102, 0.108], F) * (0.35 + 0.95 * ring)[:, None]) * (1 - 0.5 * dirt[m])[:, None]
    ro[m], me[m], h[m] = 0.52 - 0.12 * ring, 0.85 * ring, 0.0010 * ring + 0.0006 * mid[m]
    m = kind == LEATHER
    cb, tone = cells(p[m] * 210, 9)
    cr = ss(0.12, 0.0, cb)
    stitch = np.exp(-((edge[m] - 0.006) / 0.0008) ** 2) * (np.sin(p[m] @ v(700, 700, 700)) > 0)
    wear = ss(0.15, 0.6, mid[m] + 0.4 * big[m])
    alb[m] = np.array(LOOK['leather'], F) * (0.75 + LOOK['grain'] * (0.35 * tone + 0.9 * wear - 0.45 * cr) + 0.35 * (1 - LOOK['grain']))[:, None] + 0.10 * stitch[:, None]
    ro[m], h[m] = 0.62 + 0.14 * cr - 0.12 * wear, -0.0003 * cr + 0.0004 * mid[m] + 0.0005 * stitch
    for K, base in ((CLOTH, LOOK['cloth']), (CRIMSON, LOOK['crimson'])):
        m = kind == K
        q = p[m]
        a = np.arctan2(q[:, 0], -q[:, 1]) * 0.18
        weave = np.sin(a * 2600) * np.sin(q[:, 2] * 2600)
        thread = par(lambda x: vnoise(np.stack([x[:, 0] * 300, x[:, 0] * 0, x[:, 1] * 9], 1), 15), np.stack([a, q[:, 2]], 1))
        thread *= LOOK['thread']
        fray = ss(0.030, 0.0, edge[m])
        mud = ss(*(LOOK['hemline'] if K == CRIMSON and LOOK['hemline'] else LOOK['mudline']), q[:, 2] + 0.10 * big[m])
        cc = np.array(base, F) * (1 + 0.35 * thread + 0.55 * big[m] + 0.15 * LOOK['weave'] * weave)[:, None] * (1 - 0.45 * fray)[:, None]
        alb[m] = cc * (1 - LOOK['mudk'] * mud[:, None]) + np.array(LOOK['mud'], F) * LOOK['mudk'] * mud[:, None]
        ro[m], h[m] = 0.93, 0.00016 * weave + 0.0006 * thread + 0.0010 * mid[m]
        if K == CRIMSON and LOOK['trim']:                           # gold thread along the edge, with a row of small suns
            e = edge[m]
            gold = ss(0.003, 0.004, e) * ss(0.020, 0.019, e) + ss(0.0255, 0.0265, e) * ss(0.0325, 0.0315, e)
            gold = np.clip(gold, 0, 1) * ss(0.35, -0.25, mid[m] + 0.5 * big[m])
            alb[m] = alb[m] * (1 - gold[:, None]) + np.array(LOOK['trim'], F) * gold[:, None]
            ro[m], me[m] = 0.93 - 0.45 * gold, 0.9 * gold
            h[m] += 0.0006 * gold
        if K == CLOTH and LOOK['hem']:                              # braid along the edge: a woven band (orn 1), or a thin cord
            e, o = edge[m], orn[m]
            a, b = np.where(o > 0.7, LOOK['band'][0], LOOK['cord'][0]), np.where(o > 0.7, LOOK['band'][1], LOOK['cord'][0] + (LOOK['cord'][1] - LOOK['cord'][0]) * np.minimum(o / 0.4, 1))
            gold = ss(a, a + 0.0009, e) * ss(b, b - 0.0009, e) * (o > 0) * ((q[:, 2] < 1.485) | (q[:, 2] > 1.57))
            knot = np.sin((q[:, 0] + q[:, 1]) * 420) * np.sin(q[:, 2] * 420 + (e - 0.0155) * 300)
            gold = np.clip(gold * np.where(o > 0.7, np.where((e > a + 0.0030) & (e < b - 0.0030), 0.35 + 0.65 * (knot > 0), 1.0), 0.85) * (0.85 + 0.5 * mid[m]) * (1 - 0.7 * mud), 0, 1)
            alb[m] = alb[m] * (1 - gold[:, None]) + np.array(LOOK['hem'], F) * gold[:, None]
            ro[m], me[m] = 0.93 - 0.40 * gold, 0.75 * gold
            h[m] += 0.0009 * gold
    m = kind == PORCELAIN                                           # glazed, with cracks and gilding drawn by hand; orn: the dark behind the eyes
    if m.any():
        q = p[m]
        c = np.array(LOOK.get('porcelain', (0.49, 0.445, 0.375)), F) * (1 + 0.05 * big[m] + 0.03 * mid[m])[:, None] * (1 - 0.30 * dirt[m])[:, None]
        rr, mm, hh = np.clip(0.44 + 0.30 * big[m] + 0.16 * mid[m], 0.28, 0.7), np.zeros(len(q), F), np.zeros(len(q), F)
        xz = q[:, [0, 2]] + 0.0010 * np.stack([vnoise(q * 130, i) for i in (96, 97)], 1)
        for pts, wd, col, metal in LOOK['strokes']:
            d = np.full(len(q), 1.0, F)
            for a, b in zip(pts, pts[1:]):
                a, b = np.array(a, F), np.array(b, F)
                t = np.clip(((xz - a) @ (b - a)) / max(float((b - a) @ (b - a)), 1e-9), 0, 1)
                d = np.minimum(d, length(xz - a - t[:, None] * (b - a)))
            k = ss(wd * 1.35, wd * 0.75, d) * (edge[m] > 0.0005)
            c = c * (1 - k[:, None]) + np.array(col, F) * k[:, None]
            rr, mm, hh = rr + (0.38 - rr) * k, np.maximum(mm * (1 - k), metal * k), hh + np.where(metal > 0, 0.0004, -0.0008) * k
        lip = ss(1.25, 0.85, np.hypot(q[:, 0] / 0.0230, (q[:, 2] - 1.5945) / 0.0100)) * 0.28     # a breath of colour on the lips, a shadow round the eyes
        eye = ss(2.1, 0.9, np.hypot((np.abs(q[:, 0]) - 0.0410) / 0.0255, (q[:, 2] - 1.6845) / 0.0125)) * 0.45
        c = c * (1 - lip[:, None] * np.array([0.42, 0.62, 0.62], F)) * (1 - eye[:, None])
        dark = orn[m] > 0.5
        c[dark], rr[dark] = 0.006, 1.0
        alb[m], ro[m], me[m], h[m] = c, rr, mm, hh
    m = kind == HORN
    q = p[m]
    r = np.sin((q @ v(0.35, 0.62, 0.70)) * 520 + 3 * mid[m])
    alb[m] = np.array(LOOK['horn'], F) * (1 + LOOK['horn_ring'] * r + 0.5 * mid[m] + (0 if LOOK['horn_ring'] else 0.32 * vnoise(q * v(330, 330, 9), 21)))[:, None]
    ro[m], h[m] = (0.44 if LOOK['horn_ring'] else 0.62) - 0.10 * r, 0.0006 * r * LOOK['horn_ring'] / 0.45 + 0.0008 * mid[m]
    if LOOK['horn_metal']:                                          # old bronze instead: plain, dark, bright at the edge
        w = ss(0.0045, 0.0008, edge[m]) * (0.6 + 0.6 * mid[m])
        alb[m] = np.array(LOOK['horn'], F) * (1 + 0.5 * mid[m] + 0.4 * big[m])[:, None] * (1 - 0.6 * dirt[m])[:, None] + np.array(LOOK['worn'], F) * 0.5 * np.clip(w, 0, 1)[:, None]
        ro[m], h[m], me[m] = np.clip(0.50 + 0.15 * mid[m] + 0.25 * dirt[m], 0.2, 1), 0.0007 * mid[m], LOOK['horn_metal'] * (1 - 0.5 * dirt[m])
    f = np.nonzero(barb > 0)[0]                                     # barbs along a feather blade
    if len(f):
        s = np.sin(barb[f] * 2 * np.pi / 0.0125) * ss(0.002, 0.005, edge[f])
        h[f] += 0.0009 * s
        alb[f] *= (1 + 0.24 * s)[:, None]
        ro[f] -= 0.08 * s
    if LOOK['own']:                                                 # materials only this character has
        LOOK['own'](p, n, kind, edge, orn, ao, mid, big, fine, dirt, alb, ro, me, h, em)
    m = kind == GLOW
    em[m], alb[m] = LOOK['lamp'], 0.02
    if LOOK.get('coal'):                                            # a live coal: white-orange seams between darker crusts
        cb, tone = cells((p[m] + 0.004 * np.stack([vnoise(p[m] * 90, i) for i in (35, 36, 37)], 1)) * LOOK['coal'], 18)
        em[m] = 0.22 + 0.22 * tone + 0.60 * ss(0.30, 0.02, cb)
    shade = (0.25 + 0.75 * ao)[:, None]
    if LOOK['form'] or LOOK['ink']:                                 # brushwork of the concept sheet: planes picked out by a high light, a dark line under every lip
        s = np.nonzero((p[:, 0] < 5) & (kind != GLOW))[0]
        k = np.where(np.isin(kind[s], (CLOTH, CRIMSON)), n[s] @ v(-0.80, 0, 0.30), n[s] @ v(-0.34, 0, 0.94)) + 0.10 * mid[s]
        form = np.interp(k, [-0.9, -0.35, 0.0, 0.35, 0.8], [0.42, 0.62, 1.04, 1.50, 1.75])
        line = ss(0.0030, 0.0016, edge[s]) * np.isin(kind[s], (STEEL, CLOTH, CRIMSON, LEATHER, LINEN))
        shade[s, 0] *= (1 + LOOK['form'] * (form - 1)) * (1 - LOOK['ink'] * line)
    return np.clip(alb * shade, 0.004, 0.9), np.clip(ro, 0.05, 1), np.clip(me, 0, 1), h, em


def grow(img, have, steps=10):
    """Bleed islands outwards so mipmaps never pull in the background."""
    for _ in range(steps):
        acc, cnt = np.zeros_like(img), np.zeros(have.shape, F)
        for ax, d in ((0, 1), (0, -1), (1, 1), (1, -1)):
            k = np.roll(have, d, ax)
            acc += np.roll(img, d, ax) * k[..., None]
            cnt += k
        new = ~have & (cnt > 0)
        img[new] = acc[new] / cnt[new][:, None]
        have = have | new
    return img


def srgb(a):
    a = np.clip(a, 0, 1)
    return np.where(a <= 0.0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - 0.055)


def maps(uv, tri, parts, off, n, occ=None):
    """uv per triangle corner; tri into the concatenated rest vertices. Returns images, bottom row first."""
    T, K, B = raster(uv, n)
    P = np.concatenate([q.rest for q in parts])
    N = np.concatenate([q.n if q.n is not None else np.zeros_like(q.p) for q in parts])
    A = np.concatenate([q.c for q in parts])[:, 0]
    at = lambda a: np.einsum('ij,ij...->i...', B, a[tri[K]])
    p, nn, ao = at(P).astype(F), at(N).astype(F), at(A).astype(F)
    who = np.searchsorted(off, tri[K, 0], side='right') - 1
    kind, orn, edge = np.array([q.kind for q in parts])[who], np.array([q.orn for q in parts], F)[who], np.full(len(p), 0.05, F)
    barb = np.zeros(len(p), F)
    if occ is not None:                                             # occlusion baked from the finished figure: one part shades another
        ao = np.minimum(ao, 0.12 + 0.88 * occ.ravel()[T])
    tilt = np.zeros((len(p), 2), F)
    MORE.update(pat=np.zeros((len(p), 2), F), ridge=np.zeros(len(p), F), cut=np.zeros(len(p), bool), fine=np.zeros(len(p), bool), band=np.zeros(len(p), bool))
    for i, q in enumerate(parts):
        if hasattr(q, 'pat'):
            s = np.flatnonzero(who == i)
            t = tri[K[s]] - off[i]
            if hasattr(q, 'fine'):
                ts, nn[s], MORE['ridge'][s], MORE['pat'][s] = cloth_detail(q, t, B[s], uv[K[s]])
                tilt[s], MORE['fine'][s] = ts[:, :2] / ts[:, 2:], True
            else:
                MORE['pat'][s], MORE['band'][s] = np.einsum('ij,ijk->ik', B[s], q.pat[t]), True
        if hasattr(q, 'edge'):                                      # blades carry their own edge distance per vertex
            s = who == i
            E = np.zeros(len(P), F)
            E[off[i]:off[i] + len(q.p)] = q.edge
            edge[s] = np.einsum('ij,ij->i', B[s], E[tri[K[s]]])
            E[off[i]:off[i] + len(q.p)] = q.barb
            barb[s] = np.einsum('ij,ij->i', B[s], E[tri[K[s]]]) + 1e-5
            continue
        if q.mask is None:
            continue
        s = who == i
        if s.any():
            e = par(q.mask, p[s] * (v(-1, 1, 1) if q.flip else 1))
            edge[s] = np.clip(-e, 0, 0.2)
            if getattr(q, 'cutout', False):
                MORE['cut'][s] = e > 0
    alb, ro, me, h, em = paint(p, nn, kind, edge, orn, ao, barb)
    have = np.zeros(n * n, bool)
    have[T] = True

    def img(a, bg=0.0):
        out = np.full((n * n, a.shape[1]), bg, F)
        out[T] = a
        return grow(out.reshape(n, n, -1), have.reshape(n, n))
    # tangent-space normals from the height image; metres per texel differs per triangle
    a3 = length(np.cross(P[tri[:, 1]] - P[tri[:, 0]], P[tri[:, 2]] - P[tri[:, 0]]))
    a2 = np.abs((uv[:, 1, 0] - uv[:, 0, 0]) * (uv[:, 2, 1] - uv[:, 0, 1]) - (uv[:, 2, 0] - uv[:, 0, 0]) * (uv[:, 1, 1] - uv[:, 0, 1])) * n * n
    mpt = np.sqrt(a3 / np.maximum(a2, 1e-9))[K].clip(1e-4, 0.01)
    H = img(h[:, None])[..., 0]
    dx, dy = (np.roll(H, -1, 1) - np.roll(H, 1, 1)).ravel()[T] / (2 * mpt), (np.roll(H, -1, 0) - np.roll(H, 1, 0)).ravel()[T] / (2 * mpt)
    k = np.stack([tilt[:, 0] - dx, tilt[:, 1] - dy, np.ones_like(dx)], 1).clip(-2.2, 2.2)
    k /= length(k)[:, None]
    hot = em[:, None] * np.array(LOOK['hot'], F) + np.clip(em - 0.75, 0, 1)[:, None] * np.array(LOOK['core'], F)
    return {'color': img(srgb(alb)), 'orm': img(np.stack([np.where(MORE['cut'], 0, 0.35 + 0.65 * ao), ro, me], 1), 1.0), 'normal': img(k * 0.5 + 0.5, 0.5), 'glow': img(srgb(hot))}, float(np.median(mpt)), float(have.mean())
