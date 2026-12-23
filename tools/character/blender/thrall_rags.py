"""The ashen thrall, modelled after his concept sheet (front, left side, back).

A burnt temple guard: brass burial mask with a broken sun, soot-black hood, rusted breastplate, one pauldron,
wrapped limbs, bare feet. Ten of him walk at once, so the budget is a third of a hero's. Units are the anatomy's.
"""
import os

import numpy as np

import eclipse_armor as A
import knight_armor
import outfit
import rigging
import sera_dress
import thrall_mask as face
from eclipse_armor import BRASS, CLOTH, CRIMSON, GLOW, HORN, LEATHER, SKIN, STEEL, WRAP, _mix, both, fewer, fold, plate, rod, tag
from meshkit import ellipse, spline, tube
from sdf import F, capsule, ellipsoid, length, par, project, smax, smin, smoothstep as ss, v, vnoise

SPEC = {
    'seed': 9, 'body': {'sex': 'male', 'height': 1.80, 'muscle': 0.30, 'age': 'adult'},
    'proportions': {'arm_length': 0.97, 'arm_girth': 0.99, 'leg_girth': 0.91, 'hands': 1.08, 'feet': 1.06, 'shoulders': 0.88, 'chest': 0.99, 'waist': 0.86},
    'face': {'eye_open': 1, 'eye_tilt': 0.05, 'mouth': 1, 'lips': 1, 'ears': 'human', 'skin': '5f5555', 'eyes': 'ff5a14'}, 'hair': {'style': 'none', 'color': '000000'},
    'outfit': {'kind': 'coat', 'armor': False, 'main': '262c3a', 'accent': '8a5f60', 'metal': '5a585a', 'trim': '8a6a30', 'leather': '4a3020', 'glow': 'ff5a14', 'cape': False}, 'weapon': {'kind': 'none'},
}
at = lambda z, zs, vs: np.interp(z, zs, vs).astype(F)
ELBOW, ARM, OUT = v(0.198, 0, 1.425), v(np.cos(np.radians(50)), 0, -np.sin(np.radians(50))), v(np.sin(np.radians(50)), 0, np.cos(np.radians(50)))
HIP = 0.092


def bandage(p):
    """Overlapping linen strips round the forearms and shins: (how far this spot stands out 0..1, dark line under a strip 0..1)."""
    q = fold(p)
    arm = (q[:, 2] > 0.70)
    r = q - ELBOW
    u = np.where(arm, r @ ARM, 1.2 - q[:, 2])
    a = np.where(arm, np.arctan2(r @ OUT, -r[:, 1]), np.arctan2(q[:, 0] - HIP, -q[:, 1]))
    side = np.where(p[:, 0] > 0, 0.0, 1.7)
    hi, line = np.zeros(len(p), F), np.zeros(len(p), F)
    for i, (pitch, tilt, turn, up) in enumerate(((0.034, 0.42, 0.4, 0.80), (0.071, -0.60, 2.2, 1.0))):    # one family of strips crosses over the other
        t = u / pitch + tilt * np.sin(a + turn + side) + 0.10 * np.sin(u * 60 + i)
        s = t - np.floor(t)
        w = 1.0 if i == 0 else 0.46
        on = s < w
        k = np.where(on, up * (0.55 + 0.45 * s / w), 0)
        over = k > hi
        edge = np.maximum(ss(0.10, 0.0, s), ss(w - 0.07 if i else 2, w if i else 3, s)) * (on if i else 1)
        line = np.where(over, edge, line * ~on)
        hi = np.maximum(hi, k)
    return hi.astype(F), line.astype(F)


def strokes(xz, lines):
    """Distance measure to hand-drawn tapering strokes: 1 on the line, 0 at its edge, negative outside."""
    k = np.full(len(xz), -9.0, F)
    for *pts, wd in lines:
        run, total = 0.0, sum(np.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(pts, pts[1:]))
        for a, b in zip(pts, pts[1:]):
            a, b = np.array(a, F), np.array(b, F)
            L = float(np.hypot(*(b - a)))
            t = np.clip(((xz - a) @ (b - a)) / L ** 2, 0, 1)
            k = np.maximum(k, 1 - length(xz - a - t[:, None] * (b - a)) / np.maximum(wd * (1 - 0.85 * (run + t * L) / total), 4e-4))
            run += L
    return k


EMBER = (((-0.360, 1.190), (-0.374, 1.160), (-0.368, 1.130), (-0.392, 1.085), 0.0030), ((-0.374, 1.160), (-0.392, 1.140), (-0.396, 1.120), 0.0020), ((0.372, 1.200), (0.386, 1.165), (0.380, 1.130), (0.404, 1.090), 0.0030), ((0.386, 1.165), (0.366, 1.140), 0.0020),
         ((-0.262, 1.415), (-0.274, 1.385), (-0.268, 1.360), (-0.285, 1.330), 0.0032), ((-0.290, 1.300), (-0.305, 1.270), (-0.300, 1.250), 0.0022), ((0.575, 0.985), (0.592, 0.950), (0.586, 0.925), (0.610, 0.890), 0.0026), ((-0.580, 0.975), (-0.592, 0.940), (-0.612, 0.900), 0.0026), ((0.592, 0.950), (0.618, 0.935), 0.0018))
PLATE_CRACKS = (((0.100, 1.405), (0.070, 1.372), (0.050, 1.362), 0.0014), ((-0.120, 1.225), (-0.085, 1.200), (-0.070, 1.170), 0.0014), ((-0.020, 1.225), (0.020, 1.185), (0.045, 1.172), 0.0014))


def _cells(q):
    from eclipse_paint import cells
    return cells(q, 90)


def own(p, n, kind, edge, orn, ao, mid, big, fine, dirt, alb, ro, me, h, em):
    """The thrall's own paint: skin, linen, brass, rust and the engraved sun."""
    m = kind == SKIN
    q = p[m]
    vein = ss(0.55, 0.95, 1 - np.abs(par(lambda x: vnoise(x * v(38, 38, 11), 71), q)) * 3)
    c = np.array([0.076, 0.065, 0.062], F) * (1 + 0.42 * big[m] + 0.38 * mid[m] - 0.16 * vein)[:, None]
    r = fold(q) - v(0.198, 0, 1.425)
    u, ang = r @ ARM, np.arctan2(r @ OUT, -r[:, 1])
    on = (u > 0.0) & (length(r - u[:, None] * ARM) < 0.10) & (q[:, 2] > 0.6)
    twist = ang + u * 3.0
    fib = par(lambda x: vnoise(x, 84) + 0.5 * vnoise(x * v(2.3, 2.3, 1.7), 85), np.stack([np.cos(twist) * 3.2, np.sin(twist) * 3.2, u * 7], 1).astype(F))
    groove = ss(0.34, 0.0, np.abs(fib)) * np.where(on, 1.0, 0.0)
    c = c * (1.22 - 0.62 * groove + 0.30 * np.clip(fib, 0, 1) * on)[:, None]
    in_mask = (q[:, 2] > 1.50) & (q[:, 1] < -0.03)
    c = np.where(in_mask[:, None], c * np.array([0.30, 0.25, 0.26], F) * (1 + 1.6 * ss(0.2, 0.7, vnoise(q * v(150, 60, 45), 86)))[:, None], c)
    c = c * (1 - 0.80 * dirt[m])[:, None]
    k = 0.12 + strokes(q[:, [0, 2]] + 0.0035 * np.stack([vnoise(q * 90, i) for i in (72, 73)], 1), EMBER)
    k = np.where((q[:, 1] < 0.035) & (n[m][:, 1] < -0.25), k, -9)                                     # on what faces the front, never wrapped round an edge
    hot, lip = ss(0.0, 0.6, k), ss(-1.6, 0.0, k)
    alb[m], ro[m], h[m], em[m] = c * (1 - 0.7 * lip[:, None]), 0.78 + 0.08 * mid[m], 0.0008 * mid[m] + 0.0005 * vein - 0.0016 * hot - 0.0016 * groove, 0.95 * hot

    m = kind == WRAP
    q = p[m]
    up, line = bandage(q)
    weave = np.sin((q[:, 0] + q[:, 1]) * 1500) * np.sin(q[:, 2] * 1500)
    stain = ss(-0.05, 0.55, big[m] + 0.6 * mid[m])
    c = np.array([0.185, 0.150, 0.112], F) * (0.72 + 0.34 * up + 0.05 * weave + 0.25 * mid[m])[:, None]
    c = c * (1 - 0.42 * stain)[:, None] * (1 - 0.82 * line)[:, None]
    alb[m], ro[m], h[m] = c, 0.94, 0.0010 * up - 0.0012 * line + 0.0001 * weave

    m = kind == BRASS
    q = p[m]
    worn = np.clip(ss(0.0040, 0.0006, edge[m]) * (0.7 + 0.6 * mid[m]) + 0.35 * ss(0.10, 0.55, mid[m]), 0, 1)
    c = np.array([0.290, 0.202, 0.092], F) * (1 + 0.30 * big[m] + 0.22 * mid[m])[:, None]
    c = c * (1 - 0.50 * ss(-0.10, 0.45, big[m] + 0.6 * mid[m]))[:, None] * (1 - np.array([0.0, 0.10, 0.25], F) * ss(0.0, 0.5, mid[m] - 0.4 * big[m])[:, None])   # tarnish, browner in patches
    c = c * (1 - 0.70 * dirt[m])[:, None] + np.array([0.045, 0.026, 0.010], F) * 0.7 * dirt[m][:, None]
    c = c * (1 - 0.6 * worn[:, None]) + np.array([0.70, 0.51, 0.23], F) * 0.6 * worn[:, None]
    k = strokes(q[:, [0, 2]] + 0.0018 * np.stack([vnoise(q * 160, i) for i in (74, 75)], 1) * 0.6, face.CRACKS)
    k = np.where((q[:, 1] < -0.02) & (orn[m] > 0.5), k, -9)
    crack = ss(-0.3, 0.3, k)
    ink = 0.55 * ss(-0.5, 0.5, np.where(orn[m] > 0.5, strokes(q[:, [0, 2]], face.INK), -9))            # the sheet's drawn shadows: brow, nose, mouth, cheek
    c = c * (1 - ink[:, None] * np.array([0.80, 0.90, 1.0], F))
    alb[m], ro[m], me[m], h[m] = c * (1 - 0.92 * crack[:, None]), np.clip(0.53 + 0.18 * mid[m] + 0.30 * dirt[m] - 0.08 * worn, 0.2, 1), 0.88 * (1 - 0.45 * dirt[m]) * (1 - crack), 0.0005 * mid[m] - 0.0012 * crack

    m = kind == HORN                                                 # only the dark behind the eyes
    em[m] = 0.95 * face.ember(p[m])

    m = kind == STEEL                                                # rust eats in from the edges and the hollows
    q = p[m]
    blot = par(lambda x: vnoise(x * 17, 76) + 0.55 * vnoise(x * 46, 77) + 0.30 * vnoise(x * 120, 78), q)
    r = ss(0.10, 0.55, blot + 0.30 * ss(0.030, 0.0, edge[m]) + 0.25 * dirt[m] - 0.02)
    rc = np.array([0.120, 0.050, 0.025], F) * (0.70 + 0.55 * mid[m] + 0.45 * fine[m])[:, None]
    alb[m] = alb[m] * (1 - 0.82 * r[:, None]) + rc * 0.82 * r[:, None]
    ro[m], me[m], h[m] = ro[m] + (0.90 - ro[m]) * 0.8 * r, me[m] * (1 - 0.75 * r), h[m] - 0.0004 * r + 0.0004 * r * fine[m]
    s = np.nonzero((kind == STEEL) & (p[:, 1] < -0.05) & (np.abs(p[:, 0]) < 0.15) & (p[:, 2] > 1.09) & (p[:, 2] < 1.42) & (orn > 0.5))[0]
    x, z = p[s, 0], p[s, 2] - 1.272
    rr, a = np.hypot(x, z), np.arctan2(x, z)
    step = np.pi / 6
    i = np.round(a / step)
    lateral = rr * (a - i * step) - 0.0050 * np.sin((rr - 0.046) * 95) * ss(0.046, 0.060, rr)
    reach = np.where(i.astype(int) % 2 == 0, 0.118, 0.092)
    w = 0.0098 * np.clip((reach - rr) / (reach - 0.048), 0, 1)
    ray = ss(0.0032, 0.0014, np.abs(np.abs(lateral) - w)) * (rr > 0.049) * (rr < reach)
    ring = np.maximum(ss(0.0034, 0.0016, np.abs(rr - 0.047)), ss(0.0019, 0.0010, np.abs(rr - 0.039)))
    cut = np.maximum(ray, ring) * (0.75 + 0.4 * mid[s])
    crack = ss(-0.3, 0.3, strokes(p[s][:, [0, 2]] + 0.002 * np.stack([vnoise(p[s] * 120, i) for i in (79, 80)], 1), PLATE_CRACKS))
    cut = np.clip(np.maximum(cut, crack), 0, 1) * (em[s] < 0.05)
    alb[s] = alb[s] * (1 - 0.92 * cut[:, None]) + np.array([0.040, 0.018, 0.010], F) * 0.8 * cut[:, None]
    ro[s], me[s], h[s] = ro[s] + (0.9 - ro[s]) * cut, me[s] * (1 - 0.7 * cut), h[s] - 0.0016 * cut

    m = (kind == STEEL) & (p[:, 2] > 1.05)                            # dents hammered in from outside: a dark floor, a bright lower lip
    q = p[m]
    cb, tone = _cells(q * 15 + 0.12 * np.stack([vnoise(q * 40, i) for i in (87, 88, 89)], 1))
    pit = ss(0.62, 0.95, tone) * ss(0.05, 0.40, cb)
    alb[m] = alb[m] * (1 - 0.38 * pit)[:, None]
    h[m] = h[m] - 0.0024 * pit
    m = np.isin(kind, (CLOTH, CRIMSON)) & (p[:, 2] < 1.12)              # brown filth, worst low down, and threads pulled bare
    q = p[m]
    a = np.arctan2(q[:, 0], -q[:, 1]) * 0.18
    st = ss(0.05, 0.50, vnoise(q * v(13, 13, 7), 91) + 0.45 * vnoise(q * v(60, 60, 22), 92) + 0.55 * ss(0.95, 0.45, q[:, 2]) - 0.22)
    bare = ss(0.35, 0.75, vnoise(np.stack([a * 420, 0 * a, q[:, 2] * 16], 1).astype(F), 93)) * ss(0.95, 0.60, q[:, 2])
    st = st * np.where(kind[m] == CLOTH, 0.30, 0.50)
    alb[m] = alb[m] * (1 - st[:, None]) + np.array([0.060, 0.034, 0.021], F) * st[:, None]
    alb[m] = alb[m] * (1 + 0.55 * bare[:, None])
    h[m] = h[m] + 0.0007 * bare

    m = kind == CLOTH                                                # the hood is soot, the rags below the belt faded blue; torn knees show the skin
    q = p[m]
    soot = q[:, 2] > 1.13
    alb[m] = np.where(soot[:, None], np.array([0.030, 0.026, 0.024], F) * (1 + 0.4 * big[m] + 0.5 * mid[m])[:, None], alb[m])
    s = np.nonzero(m & (p[:, 2] < 0.66) & (p[:, 1] < 0))[0]
    q = p[s]
    for cx, cz, rx, rz, hotk in ((0.098, 0.500, 0.026, 0.040, 1.0), (-0.082, 0.610, 0.010, 0.024, 1.0), (-0.100, 0.455, 0.013, 0.016, 0.8)):
        d = np.hypot((q[:, 0] - cx) / rx, (q[:, 2] - cz) / rz) + 0.35 * vnoise(q * 90, 81)
        hole, rim = ss(1.0, 0.85, d), ss(1.5, 1.05, d)
        big_ = rx > 0.02
        alb[s] = alb[s] * (1 - 0.55 * rim[:, None])
        alb[s] = alb[s] * (1 - hole[:, None]) + (np.array([0.080, 0.062, 0.060], F) if big_ else np.array([0.02, 0.012, 0.01], F)) * hole[:, None]
        g = np.hypot((q[:, 0] - cx - (0.010 if big_ else 0)) / (rx * 0.20), (q[:, 2] - cz + (0.008 if big_ else 0)) / (rz * 0.5)) + 0.4 * vnoise(q * 200, 82)
        em[s] = np.maximum(em[s], 0.65 * hotk * ss(1.0, 0.4, g))
        h[s] -= 0.0025 * hole


LOOK = {
    'plate': (0.092, 0.088, 0.086), 'worn': (0.40, 0.38, 0.36), 'dirt': (0.060, 0.030, 0.016), 'rough': 0.43, 'grime': 0.95, 'scratch': 0.55, 'thread': 0.60, 'grain': 0.5, 'cloud': 0.9, 'form': 1.0, 'ink': 0.80, 'rust': 0.0, 'lamp': 0.85,
    'cloth': (0.0145, 0.0185, 0.031), 'crimson': (0.118, 0.062, 0.058), 'leather': (0.078, 0.042, 0.026), 'horn': (0.006, 0.005, 0.005), 'horn_ring': 0.0,
    'hot': (1.0, 0.20, 0.025), 'core': (0.0, 0.55, 0.20), 'wounds': (), 'mud': (0.058, 0.032, 0.020), 'mudline': (0.60, 0.33), 'mudk': 0.38, 'hem': None, 'trim': None, 'weave': 1.4, 'hemline': (0.72, 0.45),
    'scars': (((0.030, 1.268), (0.052, 1.292), (0.078, 1.312), 0.0052), ((0.044, 1.284), (0.034, 1.300), 0.0024), ((0.056, 1.124), (0.064, 1.160), (0.074, 1.190), 0.0048), ((0.062, 1.150), (0.050, 1.166), 0.0022)),
    'own': own,
}
RES = {'mask': 2.6, 'halo': 1.2, 'hood': 1.0, 'cowl': 0.9, 'cuirass': 1.45, 'pauldron': 1.1, 'lame': 1.0, 'rivet': 0.5, 'hand': 1.0, 'skin': 1.0, 'wrap': 1.05, 'cloth': 0.75, 'panel': 0.9, 'belt': 0.9, 'flesh': 1.4, 'iron': 0.6}
bone = lambda b: (lambda p: rigging.rigid(len(p), b))


# ------------------------------------------------------------------------------- head
def hood(P):
    L = lambda p: fold(P.head_local(p))
    wt = lambda p: _mix(p, 'head', 'chest', 0.85 * ss(-0.110, -0.185, P.head_local(p)[:, 2]))

    def f(p):
        q = L(p)
        x, y, z = q.T
        d = ellipsoid(q, (0, -0.022, 0.018), (0.089, 0.118, 0.103))
        d = smin(d, ellipsoid(q, (0, -0.028, -0.095), (0.093, 0.104, 0.100)), 0.050)
        d = smin(d, capsule(q, (0, -0.030, -0.13), (0, -0.030, -0.21), 0.080, 0.092), 0.04)
        sag = 0.0050 * np.sin((z + 0.7 * np.abs(y + 0.06)) * 62 + 3.0 * vnoise(p * 9, 4)) * ss(0.05, -0.10, z) + 0.0024 * np.sin(np.arctan2(x, y) * 9 + z * 30) * ss(0.0, -0.10, z)
        return d - sag

    def m(p):
        x, y, z = L(p).T
        arch = (1 - np.hypot(x / np.where(z > -0.02, 0.086, at(z, [-0.20, -0.114, -0.02], [0.056, 0.080, 0.086])), np.maximum(z + 0.02, 0) / 0.121)) * 0.08
        lip = y - at(z, [-0.19, -0.115, -0.071, -0.013, 0.045, 0.080, 0.103, 0.13], [0.000, 0.014, 0.000, 0.004, 0.015, 0.030, 0.052, 0.12])
        return np.maximum(np.maximum(np.where(y > -0.03, arch, -1), lip), -0.200 - z)
    out = plate(P, f, m, (-0.17, -0.15, 1.46), (0.17, 0.20, 1.84), 3600, 0.0062, kind=CLOTH, w=wt, thick=0.008, hem=0.026, name='hood')
    a = np.radians(np.linspace(-112, 112, 15))                                                         # the strap that holds the sun
    ring = project(lambda p: f(p) - 0.002, np.stack([np.sin(a) * 0.10, np.cos(a) * 0.12 + 0.022, 1.697 + 0 * a], 1).astype(F), 8, 1.0, 0.03) * v(1, 1, 0) + v(0, 0, 1.697)
    return out + rod(ring, ellipse(0.0030, 0.0110, 6, 0.5), (0, 0, 1), np.ones((15, 1)), LEATHER, bone('head'), 'belt')


def mask(P):
    head = bone('head')
    lim = ((-0.09, -0.125, 1.535), (0.09, 0.03, 1.80))
    out = plate(P, face.surface(), face.cut, *lim, 12500, 0.0021, kind=BRASS, w=head, thick=0.004, orn=1.0, hem=0.004, name='mask')
    near = lambda p: np.maximum(np.maximum(face.outline(p) + 0.003, -0.009 - face.missing(p)), p[:, 0] + 0.012)
    out += plate(P, lambda p: face.surface(0.0075)(p) - 0.0016 * np.sin((p[:, 0] * 0.8 + p[:, 2] * 0.35) * 900 + 3 * vnoise(p * 60, 83)), near, *lim, 1500, 0.0042, kind=SKIN, w=head, name='flesh')       # burnt flesh in the breaks
    out += plate(P, face.surface(0.0085), lambda p: np.maximum(-0.017 - face.eyes(p), face.outline(p) + 0.003), *lim, 700, 0.0048, kind=HORN, w=head, name='flesh')                                                                              # the dark he looks out of
    return out


def halo(P):
    """The sun he guarded: a brass ring with flame rays, snapped at the upper left."""
    c, r, out = v(0, -0.004, 1.697), 0.121, []
    pt = lambda a, k: c + v(np.sin(a), 0, np.cos(a)) * k
    for a0, a1 in ((np.radians(-112), np.radians(9)), (np.radians(26), np.radians(112))):
        a = np.linspace(a0, a1, 15 if a0 < 0 and a1 < 1 else 11)
        k = np.ones(len(a))
        k[[0, -1]] = 0.72
        out += rod(np.array([pt(x, r) for x in a]), ellipse(0.0092, 0.0070, 6, 0.6), (0, 1, 0), k[:, None], BRASS, bone('head'), 'halo')
    for deg, l, w in ((-90, 0.082, 0.0125), (-62, 0.056, 0.0115), (-32, 0.054, 0.0115), (0, 0.088, 0.0130), (31, 0.030, 0.0125), (60, 0.054, 0.0115), (90, 0.082, 0.0125)):
        a = np.radians(deg)
        n, side = v(np.sin(a), 0, np.cos(a)), v(np.cos(a), 0, -np.sin(a))
        t = np.linspace(0, 1, 7)
        long = abs(deg) == 90
        kink = np.interp(t, [0, 0.34, 0.62, 1], [0, 0.0085, -0.0050, 0.0060]) * (0 if long else 1) * (-1 if deg > 0 else 1)
        path = np.array([c + n * (r - 0.002 + l * x) + side * b for x, b in zip(t, kink)])
        if not long:
            for j, g in ((1, 0.020), (-1, 0.013)):
                q0 = c + n * (r + 0.001) + side * j * 0.004
                out += rod(np.array([q0, q0 + side * j * g * 0.55 + n * 0.007, q0 + side * j * g + n * 0.018]), ellipse(0.0068, 0.0050, 5, 0.6), (0, 1, 0), np.array([[1.0], [0.62], [0.05]]), BRASS, bone('head'), 'halo')
        s = np.interp(t, [0, 0.15, 0.5, 1], [0.8, 1.0, 0.55, 0.04]) if l > 0.04 else np.interp(t, [0, 0.3, 1], [0.9, 1.0, 0.45])
        out += rod(path, ellipse(w, 0.0058, 4, 1.0), (0, 1, 0), s[:, None], BRASS, bone('head'), 'halo')
    for deg in (-76, -47, -16, 45, 75):                                                                # little thorns inside the ring
        a = np.radians(deg)
        out += rod(np.array([pt(a, r - 0.004), pt(a, r - 0.013), pt(a, r - 0.022)]), ellipse(0.0060, 0.0045, 5), (0, 1, 0), np.array([[1.0], [0.6], [0.05]]), BRASS, bone('head'), 'halo')
    return out


# ------------------------------------------------------------------------------- body
def limb(P, p):
    """A starved arm: the joints are wider than what lies between them."""
    q = fold(p)
    d, o, b = P.arm_dir, P.hand_out, v(0, 1, 0)
    e = P.arm(p)
    e = smin(e, capsule(q, P.E - d * 0.045 + o * 0.016 - b * 0.012, P.E + d * 0.085 + o * 0.012 - b * 0.010, 0.024, 0.027), 0.014)       # the muscle that crosses the elbow
    e = smin(e, ellipsoid(q, P.E + b * 0.032 - d * 0.004, (0.0165, 0.0155, 0.0190)), 0.012)                                                  # point of the elbow
    for k in (1, -1):
        e = smin(e, ellipsoid(q, P.E + o * 0.031 * k + b * 0.006, (0.0130, 0.0140, 0.0150)), 0.012)
    e = smax(e, -capsule(q, P.S + d * 0.120 + o * 0.052 + b * 0.012, P.S + d * 0.215 + o * 0.046 + b * 0.012, 0.012, 0.010), 0.020)       # hollow between the upper arm's two muscles
    return smin(e, ellipsoid(q, P.W - d * 0.006 + o * 0.0150 + b * 0.0145, (0.0100, 0.0100, 0.0110)), 0.008)                                 # wrist bone


def bony_hands(P):
    """Longer, thinner fingers with daylight between them. The finger joints of the skeleton move along."""
    d, fwd, o, s = P.arm_dir, P.hand_fwd, P.hand_out, P.hand_s
    for (name, (pts, r)), bend, fan in zip(list(P.fingers.items()), (0.20, 0.25, 0.30, 0.34, 0.10), (0.16, 0.03, -0.09, -0.22, 0.0)):
        new, ang = [pts[0] + fwd * fan * 0.012], 0.10
        for a, b in zip(pts, pts[1:]):
            L = float(length((b - a)[None])[0])
            if name == 'thumb':
                t = (b - a) / L
            else:
                ang += bend
                t = d * np.cos(ang) - o * np.sin(ang) + fwd * fan
                t = t / np.linalg.norm(t)
            new.append(new[-1] + t * L * (1.06 if name == 'thumb' else 1.15))
        P.fingers[name] = (np.array(new, F), r * 0.80)
        for i in range(3):
            P.J[f'{name}{i + 1}L'] = new[i].astype(F)
            P.J[f'{name}{i + 1}R'] = (new[i] * v(-1, 1, 1)).astype(F)
    plain = P.hand

    def hand(p, grow=0.0):
        q = fold(p)
        e = plain(p)
        for n, (pts, r) in P.fingers.items():
            for i in ((1, 2) if n == 'thumb' else (0, 1, 2)):
                e = smin(e, ellipsoid(q, pts[i] + o * r * 0.30, (r * 1.26,) * 3), 0.004)
            if n != 'thumb':                                              # cords on the back of the hand
                e = smin(e, capsule(q, P.W + d * 0.018 * s + o * 0.0135 * s + fwd * ((pts[0] - P.W) @ fwd) * 0.35, pts[0] + o * 0.0050, 0.0034, 0.0048), 0.006)
        return e - grow
    P.hand = hand


def skin(P):
    S, d = P.S, P.arm_dir
    um = lambda p: (fold(p) - S) @ d
    rad = lambda p: length((fold(p) - S) - um(p)[:, None] * d)

    def f(p):
        q = fold(p)
        r = q - S
        u, a = r @ d, np.arctan2(r @ P.hand_out, -r[:, 1])
        lean = 0.0060 * (np.abs(np.sin(a * 2.5 + u * 9 + 0.8 * np.sin(u * 22))) ** 0.7 - 0.62) * ss(0.02, 0.09, u) * ss(0.36, 0.30, u) * (rad(p) < 0.09)   # sinew under dried skin: soft backs, sharp grooves
        rib = 0.0024 * np.sin(p[:, 2] * 170) * (rad(p) > 0.09) * ss(0.02, 0.08, np.abs(p[:, 0]))
        return smin(P.torso(p), limb(P, p) + 0.002, 0.030) - lean - rib
    m = lambda p: np.maximum(np.maximum(np.where(rad(p) < 0.13, um(p) - 0.365, -1), p[:, 2] - 1.50), 1.035 - p[:, 2])
    m0 = m
    m = lambda p: np.maximum(m0(p), np.minimum(np.minimum(0.118 - np.abs(p[:, 0]), p[:, 2] - 1.175), 1.40 - p[:, 2]))      # nothing under the breastplate
    out = plate(P, f, m, (-0.46, -0.18, 1.0), (0.46, 0.18, 1.54), 9500, 0.0062, kind=SKIN, name='skin')
    with fewer(0.40):
        for q in outfit.build_hands(P, SPEC, False):
            q.kind, q.mask, q.orn, q.flip, q.label = SKIN, None, 0.0, False, 'hand'
            q.c = q.c / np.maximum(q.c.max(0), 1e-3)                                                      # keep the shading, not the stock skin colour
            out.append(q)
    c = S + d * 0.43
    w = lambda p: limb(P, p) - 0.0050 - 0.0050 * bandage(p)[0]
    cut = lambda p: np.maximum(0.338 + 0.010 * np.sin(np.arctan2(p[:, 1], (p - S) @ P.hand_out) * 2 + 1) - (p - S) @ d, (p - S) @ d - 0.528)
    out += both(plate(P, w, cut, c - 0.14, c + 0.14, 1500, 0.0052, kind=WRAP, thick=0.004, name='wrap'))
    return out


def legs(P):
    x = P.J['thighL'][0]

    def trousers(p):
        z, a = p[:, 2], np.arctan2(p[:, 0] - x, -p[:, 1])
        g = at(z, [0.34, 0.42, 0.52, 0.66, 0.90, 1.05], [0.022, 0.022, 0.015, 0.014, 0.010, 0.006])
        folds = 0.0070 * np.sin(z * 58 + 1.6 * np.sin(a + 0.6) + 2.4 * vnoise(p * 8, 63)) * (0.35 + 0.65 * ss(0.62, 0.44, z)) + 0.0045 * np.sin(a * 5 + z * 9)
        d = P.leg(p) - g - folds
        return smax(d, 0.011 - p[:, 0], 0.012)

    def m(p):
        a = np.arctan2(p[:, 0] - x, -p[:, 1])
        c = np.stack([np.cos(a), np.sin(a), 0 * a], 1)
        hem = 0.352 + 0.020 * vnoise(c * 2.4, 64) + 0.045 * np.abs(vnoise(c * 5.5, 65)) - 0.012
        return np.maximum(np.maximum(hem - p[:, 2], p[:, 2] - 1.02), -0.004 - p[:, 0])
    out = plate(P, trousers, m, (-0.02, -0.16, 0.28), (0.24, 0.16, 1.05), 3000, 0.0070, kind=CLOTH, thick=0.005, name='cloth')
    shin = lambda p: P.leg(p) + 0.0085 * ss(0.36, 0.16, p[:, 2]) - 0.0065 - 0.0055 * bandage(p)[0]
    out += plate(P, shin, lambda p: np.maximum(0.112 + 0.10 * np.maximum(-p[:, 1], 0) - p[:, 2], p[:, 2] - 0.44), (0.0, -0.11, 0.08), (0.19, 0.11, 0.47), 1700, 0.0054, kind=WRAP, thick=0.004, name='wrap')

    def foot(p):
        q = p * v(1, -1, 1)
        at_ = lambda dx, y, z: (x + dx, y, z)
        d = capsule(q, at_(0, -0.044, 0.036), at_(0, -0.034, 0.052), 0.0310, 0.0270)                          # heel
        d = smin(d, capsule(q, at_(0, -0.012, 0.185), at_(0, -0.010, 0.080), 0.0320, 0.0300), 0.020)             # ankle
        d = smin(d, capsule(q, at_(-0.004, 0.000, 0.078), at_(-0.006, 0.098, 0.034), 0.0290, 0.0205), 0.024)       # instep
        d = smin(d, capsule(q, at_(0.012, -0.020, 0.030), at_(0.028, 0.092, 0.020), 0.0230, 0.0165), 0.022)        # outer edge
        d = smin(d, capsule(q, at_(-0.022, 0.122, 0.023), at_(0.036, 0.098, 0.017), 0.0180, 0.0135), 0.016)        # ball
        for dx, tx, y0, y1, r in ((-0.023, -0.025, 0.138, 0.196, 0.0122), (-0.001, 0.002, 0.140, 0.204, 0.0080), (0.0145, 0.0205, 0.132, 0.193, 0.0076), (0.0290, 0.0375, 0.120, 0.176, 0.0072), (0.0405, 0.0525, 0.106, 0.156, 0.0070)):
            mid = at_((dx + tx) / 2, (y0 + y1) / 2, 0.0215)
            toe = smin(capsule(q, at_(dx, y0, 0.0195), mid, r * 0.90, r * 1.08), capsule(q, mid, at_(tx, y1, 0.0105), r * 0.92, r * 1.05), 0.002)
            d = smin(d, toe, 0.0035)
            d = smin(d, capsule(q, at_(dx * 0.45, 0.028, 0.076), at_(dx, y0 - 0.004, 0.0275 if dx > -0.02 else 0.034), 0.0030, 0.0046), 0.007)     # cords
        for dx, y, z in ((-0.030, -0.006, 0.092), (0.030, -0.014, 0.082)):
            d = smin(d, ellipsoid(q, at_(dx, y, z), (0.0110, 0.0130, 0.0140)), 0.010)
        return smax(d, 0.003 - q[:, 2], 0.004)
    lim = ((0.0, -0.24, -0.01), (0.19, 0.12, 0.19))
    out += plate(P, foot, lambda p: p[:, 2] - 0.165, *lim, 6800, 0.0031, kind=SKIN, name='skin')
    for y0, tilt in ((-0.062, 0.25), (-0.092, -0.30)):
        out += plate(P, lambda p: foot(p) - 0.0045, lambda p, y0=y0, tilt=tilt: np.abs(p[:, 1] - y0 + tilt * (p[:, 0] - x) - 0.35 * (p[:, 2] - 0.06)) - 0.0145, *lim, 420, 0.0054, kind=WRAP, w=bone('footL'), thick=0.003, name='wrap')
    return both(out)


def cuirass(P):
    def f(p):
        q = fold(p)
        x, y, z = q[:, 0], p[:, 1], p[:, 2]
        d = P.torso(p) - 0.026
        d = smin(d, ellipsoid(q, (0.060, -0.058, 1.300), (0.108, 0.064, 0.130)), 0.05)
        d = smax(d, x * 0.30 - y * 0.954 - 0.139 + 0.10 * np.maximum(1.24 - z, 0), 0.006)                # keel down the middle
        d = smax(d, x * 0.97 - 0.15 * (z - 1.20) - 0.170, 0.012)
        flare = 0.010 * ss(1.165, 1.120, z + 0.30 * x)
        return smax(d, x * 0.22 + y * 0.975 - 0.172, 0.008) - flare

    def m(p):
        x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
        front = 1.098 + np.interp(x, [0, 0.050, 0.10, 0.16], [0, 0.024, 0.044, 0.060])
        back = 1.120 + np.interp(x, [0, 0.10, 0.16], [0.0, 0.018, 0.032])
        chip = np.maximum(0.010 - np.hypot(p[:, 0] + 0.095, (z - 1.142) * 1.3), 0.009 - np.hypot(p[:, 0] - 0.118, z - 1.158)) - 9 * (y > 0)
        arm = np.where(z > 1.22, x - 0.176 + 0.62 * np.maximum(z - 1.32, 0), -1.0)
        return np.maximum(np.maximum(np.maximum(z - 1.470, np.where(y < 0, front, back) - z), arm), chip)
    out = plate(P, f, m, (-0.24, -0.22, 1.06), (0.24, 0.20, 1.50), 4600, 0.0056, w=bone('chest'), thick=0.007, orn=0.6, name='cuirass')
    for s in (1, -1):                                                                                 # buckled at the ribs
        for z in (1.245, 1.190):
            c = project(lambda p: f(p) - 0.003, np.array([(s * 0.17, y, z) for y in np.linspace(-0.045, 0.040, 5)], F), 8, 1.0, 0.03)
            out += rod(c, ellipse(0.0036, 0.0100, 6, 0.5), (0, 0, 1), np.ones((5, 1)), LEATHER, bone('chest'), 'belt')
            out += rod(c[[1, 2]] + v(s * 0.003, 0, 0), ellipse(0.0050, 0.0130, 4, 0.5), (0, 0, 1), np.ones((2, 1)), STEEL, bone('chest'), 'iron')
    return out


# ------------------------------------------------------------------------------- below the belt
SKIRT = ([0.55, 0.70, 0.90, 1.00, 1.12], [0.218, 0.206, 0.184, 0.162, 0.142], [0.140, 0.136, 0.126, 0.114, 0.100], [0.012, 0.010, 0.006, 0.004, 0.0])


def rags(P):
    wf = lambda p: outfit.skirt_weights(P, p)
    ang = lambda p: np.arctan2(p[:, 0], -p[:, 1])
    ring = lambda p: np.stack([np.cos(ang(p)), np.sin(ang(p)), 0 * p[:, 0]], 1)
    holes = lambda p, pts: np.max([r - np.hypot(p[:, 0] - x, (p[:, 2] - z) * 0.6) - 9 * (p[:, 1] * s > 0) for x, z, r, s in pts], 0)

    def side(p):
        a, z = ang(p), p[:, 2]
        g = ss(1.02, 0.72, z)
        return sera_dress.cone(p, *SKIRT) - g * (0.0100 * np.sin(a * 8 + 0.7 * np.sin(z * 7)) + 0.0042 * np.sin(a * 19 + 3 * z))

    def sm(p):
        c = ring(p)
        low = 0.655 + 0.028 * vnoise(c * 2.6, 66) + 0.120 * np.abs(vnoise(c * 6.5, 67)) + 0.012 * vnoise(c * 30, 68) - 0.020
        gap = np.where(p[:, 1] < 0, 0.045, 0.040) - np.abs(p[:, 0])
        return np.maximum(np.maximum(np.maximum(low - p[:, 2], p[:, 2] - 1.05), gap), holes(p, ((-0.165, 0.765, 0.010, 1), (0.175, 0.79, 0.008, 1), (0.15, 0.80, 0.010, -1))))
    lim = ((-0.30, -0.24, 0.36), (0.30, 0.24, 1.14))
    out = plate(P, side, sm, *lim, 4200, 0.0085, kind=CLOTH, w=wf, thick=0.004, hem=0.008, name='cloth')

    def cloth(p):
        z, x = p[:, 2], p[:, 0]
        g = ss(1.03, 0.75, z)
        flat = sera_dress.cone(p, SKIRT[0], SKIRT[1], SKIRT[2], SKIRT[3])
        return flat - 0.011 - g * (0.0085 * np.sin(x * 82 + 1.0 * np.sin(z * 8) + 0.6) + 0.0035 * np.sin(x * 190 + 5 * z))

    def cm(p):
        x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
        t = p[:, 0] + (y > 0) * 3.0
        width = np.where(y < 0, at(z, [0.42, 0.60, 0.80, 1.05], [0.074, 0.090, 0.093, 0.080]), at(z, [0.42, 0.62, 0.85, 1.05], [0.075, 0.118, 0.112, 0.090]))
        q = np.stack([t * 1.0, 0 * t, 0 * t], 1)
        low = 0.405 + 1.05 * np.maximum(x - 0.010, 0) + 0.085 * np.abs(vnoise(q * 34, 69)) + 0.014 * vnoise(q * 150, 70) - 0.030
        return np.maximum(np.maximum(x - width - 0.006 * vnoise(p * 45, 60), low - z), np.maximum(z - 1.05, holes(p, ((0.066, 0.655, 0.011, 1), (0.060, 0.70, 0.006, 1), (-0.085, 0.70, 0.010, -1), (0.070, 0.72, 0.007, -1)))))
    out += plate(P, cloth, cm, *lim, 4600, 0.0074, kind=CRIMSON, w=wf, thick=0.004, hem=0.008, name='panel')
    sash = lambda p: sera_dress.cone(p, [1.0, 1.05, 1.11, 1.14], [0.156, 0.151, 0.148, 0.153], [0.114, 0.110, 0.107, 0.111], [0, 0, 0, 0]) - 0.0040 * np.sin((p[:, 2] + 0.05 * np.sin(ang(p) * 2 + 1)) * 130) - 0.0030 * np.sin(ang(p) * 13)
    out += plate(P, sash, lambda p: np.maximum(1.015 - p[:, 2], p[:, 2] - 1.112 - 0.010 * np.sin(ang(p) * 5)), (-0.22, -0.18, 0.99), (0.22, 0.18, 1.16), 1300, 0.0070, kind=CRIMSON, w=lambda p: rigging.body_weights(P, p, legs=False), thick=0.006, name='panel')
    return out


def belt(P):
    hips = bone('hips')
    out = []
    a = np.linspace(0, 2 * np.pi, 34, endpoint=False)
    rx, ry = 0.173, 0.132
    spot = lambda t, r=0.0: v(np.sin(t) * (rx + r), -np.cos(t) * (ry + r), 0)

    def loop(r, half, z):
        q = tube(np.stack([np.sin(a) * (rx + r), -np.cos(a) * (ry + r), z(a)], 1), ellipse(0.0050, half, 6, 0.45), (0, 0, 1), 'armor', (1, 1, 1), closed=True)
        q.w = rigging.rigid(len(q.p), 'hips')
        out.extend(tag([q], LEATHER, None, 0, 'belt'))
    loop(-0.004, 0.0275, lambda t: 1.040 - 0.016 * np.sin(t))
    loop(0.007, 0.0250, lambda t: 0.990 + 0.032 * np.sin(t + 2.6))
    b = spot(-0.13, 0.010) + v(0, 0, 1.040)                                                             # square iron buckle
    k = v(0.029, 0, 0), v(0, 0, 0.034)
    out += rod([b - k[0] + k[1], b + k[0] + k[1], b + k[0] - k[1], b - k[0] - k[1], b - k[0] + k[1]], ellipse(0.0055, 0.0055, 5), (0, 1, 0), np.ones((5, 1)), STEEL, hips, 'iron')
    out += rod([b, b + v(0.026, -0.003, 0)], ellipse(0.0032, 0.0032, 4), (0, 1, 0), np.ones((2, 1)), STEEL, hips, 'iron')
    wf = lambda p: outfit.skirt_weights(P, p)
    z = np.linspace(1.050, 0.800, 8)                                                                    # the loose end, with an iron tip
    y = np.interp(z, SKIRT[0], SKIRT[2])
    e = np.stack([0 * z + 0.080, -y * 0.94 - 0.022, z], 1)
    out += rod(e, ellipse(0.0042, 0.0215, 6, 0.5), (1, 0, 0), np.ones((8, 1)), LEATHER, wf, 'belt')
    out += rod([e[-1] + v(0, 0, 0.012), e[-1] - v(0, 0, 0.006), e[-1] - v(0, 0, 0.030)], ellipse(0.0058, 0.0235, 6, 0.6), (1, 0, 0), np.array([[1.0], [1.0], [0.2]]), STEEL, wf, 'iron')

    def link(c, r, w, n, up, tall=1.0, w_=hips):
        t = np.linspace(0, 2 * np.pi, n, endpoint=False)
        side = np.cross(up, v(0, 0, 1))
        q = tube((c + np.cos(t)[:, None] * side * r + np.sin(t)[:, None] * v(0, 0, 1) * r * tall).astype(F), ellipse(w, w, 5), up, 'armor', (1, 1, 1), closed=True)
        q.w = w_(q.p)
        out.extend(tag([q], STEEL, None, 0, 'iron'))
    c = spot(-1.02, 0.022)                                                                              # the shackle he once locked, on his right
    n = c / np.linalg.norm(c)
    link(c + v(0, 0, 0.898), 0.053, 0.0085, 16, n)
    link(c + v(0, 0, 0.972), 0.020, 0.0050, 9, n)
    out += rod([c - n * 0.008 + v(0, 0, 1.055), c + n * 0.003 + v(0, 0, 1.02), c - n * 0.002 + v(0, 0, 0.985)], ellipse(0.0040, 0.0135, 5, 0.5), np.cross(n, v(0, 0, 1)), np.ones((3, 1)), LEATHER, hips, 'belt')
    for i, t in enumerate(np.linspace(0, 1, 7)):                                                        # a short chain on his left
        g = 0.92 + 0.40 * t
        c = spot(g, 0.024 + 0.012 * np.sin(np.pi * t)) + v(0, 0, 0.975 - 0.135 * np.sin(np.pi * min(t * 0.62, 1)))
        n = v(np.sin(g), -np.cos(g), 0)
        link(c, 0.0100, 0.0032, 7, n if i % 2 else np.cross(n, v(0, 0, 1)) * 0.8 + n * 0.6, 1.5)
    return out


def stance(P, parts):
    """He stands as on the sheet: arms hanging, feet apart and turned out, the head thrust forward. The rest pose keeps this."""
    B, J = rigging.BONES, P.J
    M, T, new = np.tile(np.eye(3), (len(B), 1, 1)), np.zeros((len(B), 3)), {}
    ry = lambda d: np.array([[np.cos(d), 0, np.sin(d)], [0, 1, 0], [-np.sin(d), 0, np.cos(d)]])
    rz = lambda d: np.array([[np.cos(d), -np.sin(d), 0], [np.sin(d), np.cos(d), 0], [0, 0, 1]])
    for s, k in (('L', 1), ('R', -1)):
        for names, pivot, R in ((['upper', 'fore', 'hand', 'weapon'] + [f + str(i) for f in rigging.FINGERS for i in (1, 2, 3)], 'upper', ry(k * np.radians(19))), (['thigh', 'shin'], 'thigh', ry(-k * np.radians(4.6)))):
            o = np.asarray(J[pivot + s], float)
            for n in names:
                i = rigging.ID[n + s]
                M[i], T[i] = R, o - R @ o
                new[n + s] = (R @ (np.asarray(J[n + s], float) - o) + o).astype(F) if n + s in J else None
        o, i = np.asarray(J['foot' + s], float), rigging.ID['foot' + s]
        to = M[rigging.ID['shin' + s]] @ o + T[rigging.ID['shin' + s]]
        to[2] = o[2]
        M[i], new['foot' + s] = rz(k * 0.30), to.astype(F)
        T[i] = to - M[i] @ o
    for n, u in (('head', 1.0), ('neck', 0.35), ('chest', -0.25)):
        T[rigging.ID[n]] = np.array([0, -0.074, -0.022 * (u > 0)]) * u
    for q in parts:                                                     # a rounded upper back
        q.p = q.p + v(0, 0.026, 0) * (ss(-0.02, 0.09, q.p[:, 1]) * ss(1.12, 1.36, q.p[:, 2]) * ss(1.62, 1.50, q.p[:, 2]) * (q.label not in ('hood', 'halo', 'mask', 'flesh')))[:, None]
    for q in parts:
        w = q.w / np.maximum(q.w.sum(1, keepdims=True), 1e-6)
        m = np.einsum('vb,bij->vij', w, M)
        q.p = (np.einsum('vij,vj->vi', m, q.p) + w @ T).astype(F)
        if q.n is not None:
            n = np.einsum('vij,vj->vi', m, q.n)
            q.n = (n / np.maximum(length(n)[:, None], 1e-9)).astype(F)
    i = rigging.ID['handL']
    P.fingers = {f: ((np.asarray(pts) @ M[i].T + T[i]).astype(F), r) for f, (pts, r) in P.fingers.items()}
    J.update({k: x for k, x in new.items() if x is not None})


def build(P, spec):
    A.DETAIL, A.HEMS = 0.24, (0,)
    bony_hands(P)
    if os.environ.get('THRALL_ONLY') == 'head':                         # quick looks at the face
        parts = hood(P) + mask(P) + halo(P)
        for q in parts:
            q.mat, q.tag = 'armor', q.label
        return parts
    parts = hood(P) + mask(P) + halo(P) + cuirass(P) + belt(P) + knight_armor.pauldron(P, False)
    A.HEMS = ()                                                         # skin and rags are single sheets, seen from both sides
    parts += skin(P) + legs(P) + rags(P) + knight_armor.cowl(P, 0.030, 0.040, 9000, CLOTH)
    for q in parts:
        if q.label in ('pauldron', 'lame', 'guard', 'rivet'):               # the one piece of armour that breaks his outline
            q.rest, c = q.p.copy(), P.S - v(0.02, 0, 0.02)
            q.p = ((q.p - c) * 1.17 + c).astype(F)
    for q in parts:
        q.mat, q.tag = 'armor', q.label or 'x'
        if q.w is None:
            q.w = rigging.body_weights(P, q.p)
    return parts
