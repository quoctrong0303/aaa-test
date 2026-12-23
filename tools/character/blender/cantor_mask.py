"""The cantor's porcelain face, traced from the concept sheet the way thrall_mask.py is.

Every number is a pixel of the sheet: columns from the middle of the face (front view) or behind the brow
(side view), rows from the top. The sheet's face is long but full: from the eyes to the jaw the outline draws in
evenly and stays convex. Nothing is carved out of the cheeks; a hollow there reads as starvation in the game's
hard light even when it is shallow.
"""
import numpy as np

from sdf import F, smoothstep as ss, v

K, EYE, ROW = 0.0034, 1.6845, 107.0                                # units per pixel, height of the eye line, and its row
FRONT = 0.0925                                                     # how far the brow stands before the middle of the head
row = lambda z: ROW + (EYE - z) / K
xz = lambda c, r: (c * K, EYE - (r - ROW) * K)
at = lambda r, t: np.interp(r, *t).astype(F)


def soften(rs, vs, s=1.3):
    """The measured points joined by a smooth curve: straight pieces show as bands on glaze."""
    x = np.arange(60, 160, 0.1)
    y = np.interp(np.arange(40, 180, 0.1), rs, vs)
    k = np.exp(-0.5 * (np.arange(-20, 20.05, 0.1) / s) ** 2)
    return x, np.convolve(y, k / k.sum(), 'valid')[:len(x)]


HALF = soften([70, 71.5, 73, 76, 80, 86, 93, 100, 107, 113, 118, 123, 128, 133, 137, 140, 142, 143.6, 144.9], [0, 6, 9.5, 14, 17.6, 20.4, 22.0, 22.6, 22.6, 22.1, 21.4, 20.2, 18.8, 17.0, 14.9, 12.4, 9.9, 7.0, 3], 0.6)      # outline
BASE = soften([70, 74, 78, 84, 90, 96, 101, 106, 111, 116, 121, 126, 131, 136, 140, 143, 145, 147], [12, 7.5, 5, 2.6, 1.2, 0.3, 0, 1.0, 1.9, 2.4, 2.7, 2.8, 3.4, 4.0, 3.5, 4.4, 6.6, 11])                                      # the middle of the face behind the brow, without nose and lips
RIM = soften([70, 74, 78, 84, 92, 100, 107, 118, 126, 132, 137, 141, 145], [14, 17, 19.5, 22, 24, 25, 25, 24.5, 23, 21, 18.5, 15.5, 12], 2)                                                                                 # and its edge under hood and hair
NOSE = soften([102, 105, 108, 111, 115, 118, 119.8, 121.0, 122.2, 123.4], [0, 0.5, 1.2, 2.3, 4.3, 6.0, 6.9, 6.4, 2.6, 0], 0.35)                                                                                              # the ridge before that
BROW = ([0, 3, 5.5, 9, 13, 17, 20], [99.0, 98.4, 98.6, 99.8, 102.0, 104.0, 106.0])                                                                                                                                           # column -> row of the brow's lower edge
EYE_X, EYE_W, LIP, LIP_W = 11.3, 6.7, 128.0, 8.0

INK = (0.016, 0.015, 0.017)
line = lambda pts, w: (tuple(xz(*q) for q in pts), w * K, INK, 0.0)
STROKES = (line([(-7.4, 86), (-7.2, 90), (-7.6, 93), (-6.0, 94.5)], 0.36), line([(-7.6, 93), (-10.5, 96.5), (-16, 100.5), (-21, 104.5)], 0.25), line([(5.6, 84), (8.6, 89), (12.0, 94), (15.8, 99)], 0.25), line([(8.6, 89), (10.8, 90.2)], 0.22),
           line([(-10.8, 111), (-12.8, 115), (-15.0, 120.5), (-12.4, 125), (-11.6, 128), (-12.4, 134)], 0.32), line([(10.8, 111), (13.2, 114.5), (14.4, 119), (12.0, 125.5), (12.4, 130), (13.0, 134)], 0.32),
           line([(-4.4, 135.3), (0, 135.9), (4.4, 135.3)], 0.22))


def depth(p):
    """How far forward the porcelain stands at this place."""
    x, r = np.abs(p[:, 0]) / K, row(p[:, 2])
    half, rim, base = at(r, HALF), at(r, RIM), at(r, BASE)
    t = np.clip(x / np.maximum(half, 0.5), 0, 0.992)
    d = -rim + (rim - base) * (1 - t ** 2.15) ** 0.54                # round like an egg, a little flatter before
    brow = at(x, BROW)
    lid = np.hypot((x - EYE_X) / 10.0, (r - 106.5) / 6.6)
    d -= 2.0 * ss(-1.2, 1.4, r - brow) * ss(1.12, 0.55, lid) * ss(2.5, 5.5, x)      # the eyes lie back under the brow
    d += 0.9 * ss(2.8, 0.2, np.abs(r - brow + 1.9)) * ss(19, 13, x) * ss(1.0, 3.5, x)
    d += 1.2 * np.sqrt(np.clip(1 - ((x - EYE_X) / 8.2) ** 2 - ((r - 107) / 4.6) ** 2, 0, 1))                                                             # and are full under their lids
    w = at(r, ([104, 112, 120], [2.0, 2.7, 3.5]))
    d += at(r - 0.9 + 0.075 * np.minimum(x, 6) ** 2, NOSE) * ss(w + 2.6, 0.1 * w, x)
    d += 2.4 * ss(1.25, 0.0, np.hypot((x - 4.0) / 2.6, (r - 120.7) / 2.4))                                                        # wings of the nose
    d += 1.5 * ss(1.0, 0.0, np.hypot((x - 13.0) / 9.5, (r - 116.5) / 8.0))                                                                            # full cheeks, high and low
    d += 0.9 * ss(1.0, 0.0, np.hypot((x - 12.5) / 6.5, (r - 128.0) / 8.0))
    m = x / LIP_W
    top, low = lips(x)
    d += 1.5 * ss(-4.6, -0.5, r - top) * ss(0.6, -0.3, r - top) * np.clip(1 - m ** 2.4, 0, 1)
    d += 1.9 * ss(-0.4, 0.8, r - low) * ss(4.2, 2.0, r - low) * np.clip(1 - (x / 6.8) ** 2.4, 0, 1)
    d -= 0.7 * ss(1.4, 0.0, np.abs(r - 135.7)) * ss(6.2, 3.0, x)
    d += 1.5 * ss(1.05, 0.0, np.hypot(x / 9.0, (r - 140.2) / 5.0))                                                                                      # chin
    return (d * K + FRONT).astype(F)


def lips(x):
    m = np.clip(x / LIP_W, 0, 1.3)
    return LIP + 3.7 * m ** 2.1, 130.9 + 1.7 * m ** 2


def surface(p):
    e = 0.0007
    d = depth(p)
    gx, gz = (depth(p + v(e, 0, 0)) - d) / e, (depth(p + v(0, 0, e)) - d) / e
    return ((-p[:, 1] - d) / np.sqrt(1 + np.minimum(gx ** 2 + gz ** 2, 40))).astype(F)


def eyes(p):
    """Positive in the two openings: almonds whose outer corners fall."""
    x, r = np.abs(p[:, 0]) / K, row(p[:, 2])
    t = np.clip((x - EYE_X) / EYE_W, -1.4, 1.4)
    c = 107.0 + 0.35 * t
    return (np.minimum(r - c + 2.6 * (1 - np.abs(t + 0.05) ** 2.9), c + 2.5 * (1 - np.abs(t - 0.03) ** 2.6) - r) * K).astype(F)


def mouth(p):
    x, r = np.abs(p[:, 0]) / K, row(p[:, 2])
    top, low = lips(x)
    return (np.minimum(np.minimum(r - top, low - r), 0.95 * LIP_W - x) * K).astype(F)


def cut(p):
    r = row(p[:, 2])
    out = (np.abs(p[:, 0]) / K - 0.968 * at(r, HALF)) * K * 0.9
    return np.maximum(np.maximum(out, np.maximum(70.8 - r, r - 143.7) * K), np.maximum(eyes(p), mouth(p)))


def hem(p):
    """The turned-in edge: short at the lips and the chin, where the porcelain curves away under it."""
    r = row(p[:, 2])
    return 0.0004 + 0.0046 * ss(124, 121, r)
