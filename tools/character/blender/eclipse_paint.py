"""Paints one texture set for the whole suit, texel by texel, from positions in the rest pose.

Each texel knows its place on the body, its plate's edge distance and its occlusion, so borders,
engraving, scratches, bright worn edges and glowing cracks follow the armour instead of tiling.
"""
import numpy as np
from eclipse_armor import CLOTH, CRIMSON, GLOW, HORN, LEATHER, MAIL, STEEL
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


def wound(p):
    g = np.zeros(len(p), F)
    for c, r, s in WOUNDS:
        g = np.maximum(g, s * np.clip(1.15 - length(p - v(*c)) / r, 0, 1))
    x, y = np.abs(p[:, 0] - 10.0), p[:, 1]                          # the sword bleeds along its fuller
    vein = np.clip(1.05 - x / 0.040, 0, 1) * ss(0.20, 0.32, y) * ss(1.46, 1.05, y) * (0.80 + 0.25 * np.sin(y * 13))
    return np.where(p[:, 0] > 5, vein, g).astype(F)


def paint(p, n, kind, edge, orn, ao):
    """Texel attributes -> (albedo, roughness, metalness, height in metres, emission 0..1)."""
    N = len(p)
    big, mid, fine = par(lambda q: fbm(q * 9, 3, 2), p), par(lambda q: fbm(q * 38, 3, 7), p), par(lambda q: vnoise(q * 420, 3), p)
    alb, ro, me, h, em = np.zeros((N, 3), F), np.full(N, 0.6, F), np.zeros(N, F), np.zeros(N, F), np.zeros(N, F)
    dirt = np.clip(0.55 * ss(0.95, 0.55, ao) + 0.55 * ss(0.05, 0.6, mid * 0.6 + big * 0.6) - 0.05, 0, 1)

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
    ham = par(lambda x: vnoise(x * 75, 11), q)
    nick = ss(0.45, 0.75, par(lambda x: vnoise(x * 110, 12), q)) * ss(0.010, 0.001, e)
    H = 0.0011 * rim - 0.0009 * line + 0.0005 * scroll - 0.00042 * scr + 0.00022 * ham + 0.0007 * mid[m] - 0.0010 * nick
    worn = np.clip(ss(0.0050, 0.0008, e) * (0.65 + 0.7 * mid[m]) + 0.55 * rim * ss(-0.1, 0.5, mid[m]) + 0.75 * scr + 0.35 * scroll, 0, 1)
    d = np.clip(dirt[m] + 0.8 * line * 0.7 + 0.35 * band * (1 - scroll / np.maximum(band, 1e-3)), 0, 1)
    c = np.array([0.120, 0.122, 0.140], F) * (1 + 0.35 * big[m] + 0.25 * mid[m])[:, None]
    c = c * (1 - worn[:, None]) + np.array([0.52, 0.50, 0.49], F) * worn[:, None]
    c = c * (1 - 0.75 * d[:, None]) + np.array([0.040, 0.026, 0.020], F) * 0.75 * d[:, None]
    alb[m], h[m] = c, H
    ro[m] = np.clip(0.40 + 0.10 * mid[m] + 0.05 * fine[m] - 0.13 * worn + 0.38 * d, 0.2, 0.95)
    me[m] = 1 - 0.65 * d

    # ---- cracks: black burnt lips with light inside
    g = wound(p) * np.isin(kind, (STEEL,))
    s = np.nonzero(g > 0.02)[0]
    if len(s):
        q = p[s] + 0.010 * np.stack([vnoise(p[s] * 45, i) for i in (90, 91, 92)], 1) + 0.0035 * np.stack([vnoise(p[s] * 150, i) for i in (93, 94, 95)], 1)
        b1, _ = cells(q * 17, 3)
        b2, _ = cells(q * 41, 4)
        gg = g[s]
        w1, w2 = 0.075 * gg ** 0.8, 0.085 * np.clip(gg - 0.42, 0, 1)
        k = np.maximum(ss(1.0, 0.45, b1 / np.maximum(w1, 1e-4)), 0.8 * ss(1.0, 0.4, b2 / np.maximum(w2, 1e-4)))
        lip = np.maximum(ss(3.4, 1.0, b1 / np.maximum(w1, 1e-4)), ss(3.0, 1.0, b2 / np.maximum(w2, 1e-4)))
        em[s] = k * ss(0.02, 0.25, gg)
        alb[s] *= (1 - 0.80 * lip)[:, None]
        ro[s] = ro[s] + (0.85 - ro[s]) * lip
        me[s] *= 1 - 0.7 * lip
        h[s] -= 0.0022 * k + 0.0004 * lip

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
    alb[m] = np.array([0.050, 0.034, 0.026], F) * (0.75 + 0.35 * tone + 0.9 * wear - 0.45 * cr)[:, None] + 0.10 * stitch[:, None]
    ro[m], h[m] = 0.62 + 0.14 * cr - 0.12 * wear, -0.0003 * cr + 0.0004 * mid[m] + 0.0005 * stitch
    for K, base in ((CLOTH, (0.026, 0.023, 0.028)), (CRIMSON, (0.150, 0.010, 0.014))):
        m = kind == K
        q = p[m]
        a = np.arctan2(q[:, 0], -q[:, 1]) * 0.18
        weave = np.sin(a * 2600) * np.sin(q[:, 2] * 2600)
        thread = par(lambda x: vnoise(np.stack([x[:, 0] * 300, x[:, 0] * 0, x[:, 1] * 9], 1), 15), np.stack([a, q[:, 2]], 1))
        fray = ss(0.030, 0.0, edge[m])
        mud = ss(0.75, 0.42, q[:, 2] + 0.10 * big[m])
        cc = np.array(base, F) * (1 + 0.35 * thread + 0.55 * big[m] + 0.15 * weave)[:, None] * (1 - 0.45 * fray)[:, None]
        alb[m] = cc * (1 - 0.6 * mud[:, None]) + np.array([0.030, 0.022, 0.017], F) * 0.6 * mud[:, None]
        ro[m], h[m] = 0.93, 0.00016 * weave + 0.0006 * thread + 0.0010 * mid[m]
    m = kind == HORN
    q = p[m]
    r = np.sin((q @ v(0.35, 0.62, 0.70)) * 520 + 3 * mid[m])
    alb[m] = np.array([0.062, 0.052, 0.054], F) * (1 + 0.45 * r + 0.5 * mid[m])[:, None]
    ro[m], h[m] = 0.44 - 0.10 * r, 0.0006 * r + 0.0008 * mid[m]
    m = kind == GLOW
    em[m], alb[m] = 1, 0.02
    shade = (0.25 + 0.75 * ao)[:, None]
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


def maps(uv, tri, parts, off, n):
    """uv per triangle corner; tri into the concatenated rest vertices. Returns images, bottom row first."""
    T, K, B = raster(uv, n)
    P = np.concatenate([q.rest for q in parts])
    N = np.concatenate([q.n if q.n is not None else np.zeros_like(q.p) for q in parts])
    A = np.concatenate([q.c for q in parts])[:, 0]
    at = lambda a: np.einsum('ij,ij...->i...', B, a[tri[K]])
    p, nn, ao = at(P).astype(F), at(N).astype(F), at(A).astype(F)
    who = np.searchsorted(off, tri[K, 0], side='right') - 1
    kind, orn, edge = np.array([q.kind for q in parts])[who], np.array([q.orn for q in parts], F)[who], np.full(len(p), 0.05, F)
    for i, q in enumerate(parts):
        if q.mask is None:
            continue
        s = who == i
        if s.any():
            edge[s] = np.clip(-par(q.mask, p[s] * (v(-1, 1, 1) if q.flip else 1)), 0, 0.2)
    alb, ro, me, h, em = paint(p, nn, kind, edge, orn, ao)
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
    k = np.stack([-dx, -dy, np.ones_like(dx)], 1).clip(-1.6, 1.6)
    k /= length(k)[:, None]
    hot = em[:, None] * np.array([1.0, 0.055, 0.045], F) + np.clip(em - 0.75, 0, 1)[:, None] * np.array([0, 0.75, 0.45], F)
    return {'color': img(srgb(alb)), 'orm': img(np.stack([0.35 + 0.65 * ao, ro, me], 1), 1.0), 'normal': img(k * 0.5 + 0.5, 0.5), 'glow': img(srgb(hot))}, float(np.median(mpt)), float(have.mean())
