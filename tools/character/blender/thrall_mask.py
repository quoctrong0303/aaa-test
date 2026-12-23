"""The thrall's burial mask, traced from the concept sheet.

The head was cut from the sheet at a known scale and overlaid with a grid. Every number below is a pixel of that
picture: columns from the nose (front view) or from the brow (side view), rows from the top. One surface
`depth(x, z)` carries the measured profile, the measured outline and the features between them.
"""
import numpy as np

from sdf import F, length, smoothstep as ss, v, vnoise

K = 0.2902 / 1000                                                 # anatomy units per pixel of the enlarged picture
ROW0 = 1.8136                                                     # height of row 0 before the head is thrust forward
row = lambda z: (ROW0 - z) / K
xz = lambda c, r: ((c - 410) * K, ROW0 - r * K)
line = lambda pts, w: (*[xz(*q) for q in pts], w * K)
SOFT = np.arange(-60, 1061)


def soften(rs, vs, s=13):
    """The measured points joined by a smooth curve: straight pieces show as bands on polished metal."""
    y = np.interp(np.arange(-120, 1121), rs, vs)
    k = np.exp(-0.5 * (np.arange(-60, 61) / s) ** 2)
    return SOFT, np.convolve(y, k / k.sum(), 'valid')


at = lambda r, rs, vs: np.interp(r, rs, vs).astype(F)

HALF = ([95, 120, 160, 200, 300, 400, 500, 530, 560, 600, 700, 800, 860, 900, 925], [60, 130, 190, 230, 258, 270, 278, 281, 274, 254, 226, 186, 146, 96, 30])        # outline
BASE = ([95, 130, 160, 200, 250, 300, 400, 440, 470, 500, 540, 600, 650, 700, 740, 775, 800, 830, 880, 915, 930], [165, 118, 78, 43, 25, 16, 3, 0, 14, 38, 42, 48, 52, 56, 66, 80, 84, 108, 122, 150, 172])   # how far the middle of the face lies behind the brow, without nose and lips
RIM = ([95, 150, 200, 300, 400, 500, 600, 700, 800, 850, 900, 930], [170, 218, 248, 293, 316, 331, 343, 346, 336, 288, 218, 178])                                      # and its edge under the hood
NOSE = ([455, 480, 500, 540, 580, 620, 650, 680, 692, 706], [0, 8, 14, 20, 32, 40, 50, 60, 46, 0])                                                                         # the ridge above that
BROW = ([20, 38, 70, 130, 190, 235, 262], [560, 485, 432, 408, 420, 462, 500])                                                                                         # column -> row of the brow's lower edge
HOLLOW = ([548, 570, 600, 640, 700, 760, 830, 885], [290, 268, 238, 188, 166, 158, 128, 92])                                                                              # row -> column where the cheek breaks inwards
BASE, RIM, HOLLOW, HALF = soften(*BASE), soften(*RIM, 22), soften(*HOLLOW), soften(*HALF, 7)
BROW, NOSE = soften(*BROW, 9), soften(*NOSE, 5)

BROKEN = (((120, 40), (352, 40), (352, 100), (358, 195), (328, 215), (332, 283), (287, 283), (242, 238), (207, 278), (186, 235), (120, 300)),
          ((60, 560), (165, 590), (205, 625), (245, 597), (285, 633), (318, 630), (292, 672), (303, 705), (290, 748), (315, 800), (322, 822), (300, 803), (282, 832), (262, 868), (60, 920)))
CRACKS = (line([(287, 283), (306, 370), (298, 402), (297, 468)], 4.5), line([(332, 283), (357, 330), (354, 356)], 3.5), line([(560, 130), (558, 200), (545, 280), (490, 310), (448, 362)], 4.0), line([(524, 366), (516, 404)], 3.0),
          line([(268, 528), (250, 560), (245, 602)], 6.0), line([(540, 556), (562, 600), (576, 636), (588, 662)], 4.0), line([(318, 630), (290, 612), (255, 606)], 3.0))
INK = [line([(410 + s * (c - 410), r) for c, r in pts], w) for s in (1, -1) for pts, w in (
    (((436, 560), (440, 490), (468, 442), (520, 412), (580, 412), (628, 436), (654, 474)), 7.0), (((452, 600), (470, 640), (476, 668), (452, 690)), 5.0), (((410, 700), (438, 692), (462, 676)), 6.0),
    (((410, 768), (450, 764), (480, 774), (503, 780)), 7.0), (((684, 548), (640, 590), (598, 640), (578, 700), (570, 760), (540, 830), (500, 885)), 5.0), (((380, 806), (410, 810), (440, 806)), 4.0))]


def depth(p):
    """How far forward the brass stands at this place, in the head's units."""
    x, r = np.abs(p[:, 0]) / K, row(p[:, 2])
    half, rim = at(r, *HALF), at(r, *RIM)
    t = np.clip(x / half, 0, 0.992)
    d = -rim + (rim - at(r, *BASE)) * (1 - t ** at(r, [150, 350, 600, 850], [2.1, 2.7, 2.5, 2.2])) ** 0.60
    brow = at(x, *BROW)                                             # the eyes lie in a hollow with a hard upper edge
    d -= 30 * ss(-5, 16, r - brow) * ss(600, 515, r) * ss(268, 225, x) * ss(16, 40, x)
    d += 7 * ss(26, 4, np.abs(r - brow + 14)) * ss(270, 220, x) * ss(30, 70, x)
    e = np.hypot((x - 136) / 104, (r - 500) / 56)                    # the ball of the eye under its lids
    d += 19 * np.sqrt(np.clip(1 - e * e, 0, 1))
    d += at(r, *NOSE) * ss(at(r, [480, 600, 670], [36, 48, 62]), at(r, [480, 600, 670], [12, 14, 17]), x)
    w = np.hypot((x - 45) / 24, (r - 662) / 27)
    d += 24 * ss(1.15, 0.35, w) * ss(700, 688, r)
    d += 11 * ss(1.0, 0.0, np.hypot((x - 175) / 95, (r - 575) / 45))   # cheekbone, then the hollow below it
    d -= 24 * ss(-9, 13, x - at(r, *HOLLOW)) * ss(545, 585, r) * ss(900, 850, r)
    d -= 9 * ss(195, 222, x) * ss(205, 250, r) * ss(430, 390, r)       # temples
    m = np.clip(x / 95, 0, 1.4)                                      # the mouth: closed, its corners drawn down
    seam = 768 - 4 * np.sin(np.pi * np.clip(m, 0, 1)) + 13 * m ** 3
    lip = np.clip(1 - m ** 2.2, 0, 1)
    d += 13 * ss(-32 * lip - 4, -12 * lip - 1, r - seam) * ss(4, -3, r - seam) * lip ** 0.6
    d += 13 * ss(-2, 7, r - seam) * ss(40, 24, r - seam) * np.clip(1 - (x / 74) ** 2.4, 0, 1)
    d -= 15 * np.exp(-((r - seam) / 5.0) ** 2) * ss(1.14, 0.95, m)
    d += 9 * ss(1.0, 0.55, np.hypot(x / 78, (r - 866) / 42))           # chin
    return (d * K + 0.093).astype(F)


def surface(back=0.0):
    def f(p):
        e = 0.0007
        d = depth(p)
        gx, gz = (depth(p + v(e, 0, 0)) - d) / e, (depth(p + v(0, 0, e)) - d) / e
        return ((-p[:, 1] - d + back) / np.sqrt(1 + np.minimum(gx ** 2 + gz ** 2, 40))).astype(F)
    return f


def inside(p, poly):
    """Signed distance to a drawn outline, positive within it."""
    q = np.stack([p[:, 0], p[:, 2]], 1)
    P = np.array([xz(*c) for c in poly], F)
    d, odd = np.full(len(q), 9.0, F), np.zeros(len(q), bool)
    for a, b in zip(P, np.roll(P, -1, 0)):
        t = np.clip(((q - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1)
        d = np.minimum(d, length(q - a - t[:, None] * (b - a)))
        odd ^= ((a[1] > q[:, 1]) != (b[1] > q[:, 1])) & (q[:, 0] < (b[0] - a[0]) * (q[:, 1] - a[1]) / (b[1] - a[1] + 1e-12) + a[0])
    return np.where(odd, d, -d)


def missing(p):
    return np.maximum(inside(p, BROKEN[0]), inside(p, BROKEN[1]))


def eyes(p):
    """Positive in the two slits: a flat lower lid, the outer corner a little higher than the inner."""
    x, r = np.abs(p[:, 0]) / K, row(p[:, 2])
    t = np.clip((x - 135) / 74, -1.4, 1.4)
    c = 503 - 9 * t
    up, dn = 33 * (1 - np.abs(t) ** 2.0), 25 * (1 - np.abs(t - 0.08) ** 2.3)
    return (np.minimum(r - c + up, c + dn - r) * K).astype(F)


def outline(p):
    return (np.abs(p[:, 0]) / K - 0.985 * at(row(p[:, 2]), *HALF)) * K * 0.9


def cut(p):
    r = row(p[:, 2])
    return np.maximum(np.maximum(outline(p), np.maximum(97 - r, r - 923) * K), np.maximum(eyes(p), missing(p)))


def ember(p):
    """The light in the eyes: a small hot iris in a black socket."""
    x, r = np.abs(p[:, 0]) / K, row(p[:, 2])
    return ss(26, 3, np.hypot(x - 131, (r - 496) * 1.25))
