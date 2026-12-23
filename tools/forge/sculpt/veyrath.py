"""Veyrath, the Unlit Wyrm, modelled from measurements of the approved sheet (grid.py). Units are body heights, see kit.py.

    blender -b --factory-startup -P sculpt/veyrath.py -- --out raw.glb [--tex 2048] [--grid 0.0042] [--skin 34000]
"""
import argparse
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np  # noqa: E402
from mathutils.bvhtree import BVHTree  # noqa: E402
from kit import F, Loft, Model, attach, both, decimate, egg, length, march, rgb, sculpt, smin, smoothstep  # noqa: E402
from meshkit import tris_of  # noqa: E402
from sdf import Baked  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument('--out', required=True)
ap.add_argument('--tex', type=int, default=2048)
ap.add_argument('--grid', type=float, default=0.0042)
ap.add_argument('--skin', type=int, default=34000)
a = ap.parse_args(sys.argv[sys.argv.index('--') + 1:])
T0 = time.time()
say = lambda *x: print(f'@@ {time.time() - T0:5.1f}s', *x, flush=True)

SCALE, BELLY, INNER, HORN, CLAW, BRASS, RIB, MOUTH, TOOTH = '3c3e4b', '8d7f73', '574a48', 'b49a62', '75654a', '77622f', '6f5d50', '7c3a33', 'b8a47a'
SKIN_IN, SKIN_OUT, BONE, EMBER, EYE = '66443f', '3f4252', '383b47', 'ff8a22', 'ff9d3e'

# ---- the big forms: outline a, outline b, half width ---------------------------------------
NECK = Loft.pair([((-.500, .700), (-.430, .826), .050), ((-.470, .688), (-.382, .792), .056), ((-.464, .646), (-.350, .722), .061), ((-.468, .600), (-.338, .640), .064),
                  ((-.484, .548), (-.322, .588), .070), ((-.494, .488), (-.276, .556), .080), ((-.482, .430), (-.205, .530), .088)], n=44, cap=.5)
TRUNK = Loft.pair([((-.395, .500), (-.425, .292), .084), ((-.330, .540), (-.350, .256), .098), ((-.250, .545), (-.265, .246), .104), ((-.170, .505), (-.185, .264), .098),
                   ((-.090, .470), (-.100, .288), .086), ((-.010, .458), (-.020, .283), .088), ((.055, .432), (.035, .272), .084), ((.110, .388), (.070, .258), .070)], n=44, cap=.55)
bend = lambda y: float(np.interp(y, [.22, .28, .33, .40, .48, .56, .61, .65], [0, .008, .026, .066, .116, .158, .180, .192]))      # the tail sweeps to the creature's left
TAIL = Loft.pair(x=bend, st=[((.040, .438), (.000, .272), .080), ((.100, .388), (.050, .254), .068), ((.155, .338), (.100, .232), .057), ((.210, .273), (.150, .192), .049), ((.260, .215), (.200, .152), .043), ((.310, .170), (.255, .118), .036),
                  ((.360, .143), (.310, .098), .030), ((.420, .127), (.390, .083), .024), ((.490, .118), (.475, .084), .018), ((.560, .111), (.555, .090), .011), ((.610, .100), (.605, .090), .006), ((.648, .081), (.645, .077), .0016)], n=70)
ARM = Loft([(.098, -.292, .435, .046, .056), (.120, -.283, .378, .044, .057), (.130, -.255, .310, .041, .048), (.139, -.252, .255, .038, .040), (.142, -.272, .200, .032, .036), (.139, -.290, .145, .026, .028),
            (.135, -.305, .100, .0255, .026), (.133, -.312, .062, .029, .030), (.133, -.322, .036, .031, .027)], n=40)
LEG = Loft([(.092, .020, .380, .050, .078), (.106, .012, .300, .050, .069), (.115, .006, .235, .037, .052), (.113, .034, .199, .032, .036), (.110, .070, .172, .0265, .030), (.112, .080, .135, .0245, .026),
            (.115, .073, .092, .0245, .025), (.119, .066, .050, .028, .027), (.122, .054, .028, .031, .025)], n=44)
WARM = Loft([(.062, -.225, .515, .036, .040), (.100, -.185, .545, .034, .034), (.150, -.115, .575, .028, .029), (.190, -.050, .598, .025, .026), (.2, -.060, .640, .021, .024), (.208, -.095, .700, .0185, .022),
             (.222, -.135, .765, .0195, .022), (.236, -.160, .800, .025, .025), (.250, -.192, .836, .0145, .0155), (.254, -.203, .846, .011, .012)], n=46)


def toe_paths(palm, tips, z):
    out = []
    for x, y in tips:
        m = np.array([palm[0] + (x - palm[0]) * .62, palm[1] + (y - palm[1]) * .52, z + .016])
        out.append(Loft([(palm[0] + (x - palm[0]) * .25, palm[1] + (y - palm[1]) * .1, z + .006, .016, .017), (*m, .0135, .0145), (x, y, z - .004, .0125, .0125)], n=9))
    return out


FORE, HIND = [(.082, -.347), (.114, -.374), (.150, -.374), (.184, -.349)], [(.092, .010), (.121, -.008), (.150, .000), (.172, .024)]
TOES_F, TOES_H = toe_paths((.133, -.322), FORE, .026), toe_paths((.122, .050), HIND, .024)
SKULL = Loft.pair([((-.641, .754), (-.640, .720), .0125), ((-.626, .767), (-.622, .726), .0200), ((-.600, .776), (-.596, .736), .0245), ((-.575, .796), (-.570, .745), .035), ((-.545, .822), (-.540, .748), .047),
                   ((-.505, .838), (-.500, .742), .055), ((-.460, .828), (-.470, .722), .050)], n=30, cap=.7)
JAW = Loft.pair([((-.613, .692), (-.608, .677), .0120), ((-.594, .700), (-.587, .682), .0175), ((-.570, .716), (-.555, .693), .027), ((-.540, .737), (-.525, .698), .038), ((-.508, .752), (-.492, .702), .048), ((-.470, .75), (-.462, .706), .048)], n=26, cap=.7)


def face(p):
    q = both(p)
    d = SKULL(q)
    d = smin(d, egg(q, (.041, -.520, .760), (.022, .042, .026)), .018)                         # cheek
    d = smin(d, Loft([(.014, -.600, .784, .007, .006), (.032, -.584, .7885, .0105, .0080), (.0475, -.553, .7975, .012, .0095), (.054, -.530, .803, .010, .010)], n=9)(q), .008)   # brow ridge
    d = smin(d, egg(q, (.0125, -.628, .756), (.0085, .016, .009), .3), .010)                    # nostril swelling
    d = -smin(-d, egg(q, (.0195, -.637, .748), (.0045, .0085, .0060), .6), .004)
    d = -smin(-d, egg(q, (.0415, -.578, .7775), (.0125, .0150, .0068), -.45), .004)               # eye socket
    d = smin(d, egg(q, (0, -.633, .764), (.005, .009, .008), -.5), .008)                       # horn boss on the nose
    d = smin(d, Loft([(.0, -.612, .772, .004, .004), (0, -.585, .787, .006, .005), (0, -.555, .814, .007, .005)], n=7)(q), .010)      # ridge of the nose
    return d


def jaw(p):
    q = both(p)
    d = JAW(q)
    d = smin(d, egg(q, (.040, -.505, .728), (.020, .042, .030)), .02)                          # jaw muscle
    d = smin(d, Loft([(0, -.600, .680, .010, .010), (0, -.603, .664, .006, .007), (0, -.601, .652, .0012, .0015)], n=7)(q), .008)
    mouth = Loft([(0, -.625, .706, .010, .008), (0, -.590, .713, .0135, .009), (0, -.560, .731, .019, .011), (0, -.530, .752, .026, .012)], n=9)(q)
    return -smin(-d, mouth, .006)


def flesh(p):
    q = both(p)
    d = smin(NECK(q), TRUNK(q), .05)
    d = smin(d, TAIL(p), .03)
    d = smin(d, egg(q, (.100, -.296, .412), (.055, .068, .090), .15), .026)                    # shoulder blade
    d = smin(d, egg(q, (0, -.405, .368), (.082, .058, .090)), .040)                            # breast
    d = smin(d, ARM(q), .022)
    d = smin(d, egg(q, (.119, -.283, .305), (.034, .036, .048), .3), .018)                     # upper-arm muscle
    d = smin(d, egg(q, (.139, -.222, .272), (.022, .020, .026)), .018)                         # elbow
    d = smin(d, egg(q, (.133, -.322, .034), (.037, .044, .024)), .014)
    d = smin(d, egg(q, (.095, .014, .335), (.058, .074, .118), -.12), .028)                    # thigh
    d = smin(d, LEG(q), .020)
    d = smin(d, egg(q, (.117, .043, .222), (.029, .030, .034)), .016)                          # calf
    d = smin(d, egg(q, (.111, .101, .172), (.016, .012, .018)), .010)                          # hock
    d = smin(d, egg(q, (.122, .050, .029), (.035, .040, .022)), .014)
    for t in TOES_F + TOES_H:
        d = smin(d, t(q), .008)
    d = smin(d, egg(q, (.066, -.235, .515), (.050, .070, .046), .2), .030)                     # wing muscle on the back
    d = smin(d, WARM(q), .016)
    for i, y in enumerate(np.linspace(-.20, -.085, 5)):                                        # ribs
        d = smin(d, Loft([(.078, y - .012, .440, .006, .006), (.0935 - i * .002, y + .004, .375, .007, .007), (.075, y - .004, .305, .005, .005)], n=9)(q), .022)
    d = smin(d, face(p), .016)
    d = smin(d, jaw(p), .012)
    return d


HOLE = lambda p: egg(p, (0, -.470, .350), (.062, .058, .066), -.2)                            # the breast furnace
body = lambda p: -smin(-flesh(p), HOLE(p), .010)

M = Model()
v, f = sculpt(body, (-.28, -.66, -.002), (.28, .66, .875), a.grid)
v = v.astype(F)
say('skin', len(f), 'faces')
v, f = decimate(v, tris_of(f), a.skin)
M.add(v, f, SCALE, 0, part=False)
say('reduced to', len(f))
TREE = BVHTree.FromPolygons(v.tolist(), f.tolist())
_near = Baked(flesh, (0, -.60, .19), (.24, -.12, .72), .0065)                                  # quick reads of the breast and neck, before the furnace is cut
near = lambda p: _near(both(p))


def under(y, z, x=0.0):
    """The skin of the back straight below a point."""
    return np.array(TREE.ray_cast((x + 0.0005, y, z), (0, 0, -1))[0])



# ---- wings: fingers, then skin stretched between them ------------------------------------------
W0 = (.238, -.155, .798)
A_ = [W0, (.247, .040, .645), (.240, .108, .555), (.225, .145, .470)]
B_ = [W0, (.300, .100, .660), (.318, .215, .545), (.300, .280, .410)]
C_ = [(.246, -.150, .800), (.357, .116, .683), (.409, .278, .532), (.380, .414, .330)]
D_ = [(.244, -.148, .806), (.341, .126, .722), (.385, .288, .588), (.380, .380, .458)]
CLAWS = {'A': [(.214, .152, .440), (.205, .152, .413)], 'B': [(.291, .288, .375), (.275, .284, .345)], 'C': [(.368, .438, .285), (.340, .441, .235)], 'D': [(.383, .400, .432), (.370, .400, .414)]}
WING = ['wing1*', 'wing2*', 'wing3*']


def poly(P, n, corner=.10):
    """Through the joints in nearly straight bones, as a finger is, not a flowing curve."""
    P = np.array(P, float)
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    t = np.linspace(0, d[-1], 240)
    q = np.stack([np.interp(t, d, P[:, i]) for i in range(3)], 1)
    for _ in range(int(120 * corner)):
        q[1:-1] = q[1:-1] * .5 + (q[:-2] + q[2:]) * .25
    return np.stack([np.interp(np.linspace(0, d[-1], n), t, q[:, i]) for i in range(3)], 1)


for nm, P, r in (('A', A_, .0105), ('B', B_, .0115), ('C', C_, .0130), ('D', D_, .0110)):
    n = 34
    q = poly(P, n)
    d = np.linalg.norm(np.diff(q, axis=0), axis=1).cumsum()
    s = np.r_[0, d] / d[-1]
    rr = r * (1 - .32 * s)
    for J in P[1:3]:
        rr = rr + .0042 * np.exp(-(np.linalg.norm(q - np.array(J), axis=1) / .013) ** 2)       # knuckles
    rr[-3:] *= (1.12, 1.25, .95)
    M.spike(q.tolist(), rr.tolist(), BONE, 2, WING, n=n, m=8, ridge=0)
    M.spike([P[-1], *CLAWS[nm]], [.0092, .0068, .0006], CLAW, 1, WING, n=9, m=7, ridge=0)
M.spike([(.248, -.193, .842), (.280, -.224, .856), (.318, -.248, .826)], [.0125, .0092, .0006], CLAW, 1, WING, n=12, m=9)


def panel(L, R, deep, sag, tears=(), nu=15, nv=20, z=(0, 0, 0), bones=WING, end=1.0):
    """Wing skin between two bones: billows away from them and hangs in torn scallops at the free edge."""
    L, R = poly(L, 200) if len(L) > 2 else np.array(L), poly(R, 200)
    u, t = np.linspace(0, 1, nu), np.r_[np.linspace(.015, .93, nv - 3), .965, .985, 1]
    far = end - deep * np.sin(np.pi * u) ** .75
    for c, w, h in tears:
        far = far - h * np.clip(1 - np.abs(u - c) / w, 0, 1)
    G = np.zeros((nv, nu, 3))
    for j in range(nu):
        s = t * far[j]
        pick = lambda Q: np.stack([np.interp(s, np.linspace(0, 1, len(Q)), Q[:, i]) for i in range(3)], 1)
        G[:, j] = pick(L) * (1 - u[j]) + pick(R) * u[j]
    n = np.cross(np.gradient(G, axis=0), np.gradient(G, axis=1))
    n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-9)
    n *= np.sign(n[..., :1].mean() or 1)
    return G - n * (sag * np.sin(np.pi * u)[None] * np.sin(np.pi * np.minimum(t * .75, 1))[:, None])[..., None]


INNER_EDGE = [W0, (.205, -.085, .690), (.188, -.045, .600), (.120, -.075, .505), (.086, -.060, .440)]
for G, b in ((panel(INNER_EDGE, A_, .07, .010, [(.55, .06, .05), (.25, .05, .03)], nu=21), WING + ['chest']), (panel(A_, B_, .10, .012, [(.52, .07, .045)]), WING), (panel(B_, C_, .125, .012, [(.40, .07, .07), (.75, .06, .03)]), WING),
             (panel(C_, D_, .10, .004, nu=8), WING), (panel([(.205, -.178, .800), (.180, -.146, .690), (.152, -.143, .632), (.112, -.200, .562)], [(.228, -.160, .800), (.206, -.095, .700), (.180, -.075, .600), (.110, -.190, .545)], .0, .002, nu=6), WING + ['chest'])):
    c_ = np.tile(rgb(SKIN_IN), (*G.shape[:2], 1))
    if G.shape[1] > 6:                                                                         # the torn rim still smoulders
        w_ = (.45 + .55 * np.abs(np.sin(np.arange(G.shape[1]) * 1.9 + len(M.parts))))[:, None]
        c_[-4], c_[-3], c_[-2] = rgb('4a2c28'), rgb('3a201b'), rgb('4a1c10')
        w_ = (w_ > .88) * w_ * .8
        c_[-1] = rgb('ff6f1e') * w_ + rgb('4a1c10') * (1 - w_)
    M.sheet(G, c_, 3, b)
say('wings')

# ---- head furniture ------------------------------------------------------------------------
H = 'head'
R_ = lambda P: [(-x, y, z) for x, y, z in P]
MAIN = [(.044, -.535, .826), (.060, -.502, .856), (.076, -.462, .879), (.082, -.425, .893), (.078, -.398, .912), (.063, -.381, .942), (.0585, -.370, .974), (.069, -.366, 1.0)]
M.spike(MAIN, [.0235, .0215, .0185, .0170, .0150, .0115, .0075, .0008], HORN, 4, H, False, n=34, m=12, ridge=.05)
M.spike(R_([(.044, -.535, .826), (.060, -.502, .856), (.078, -.462, .879), (.088, -.436, .897), (.086, -.425, .908)]), [.0235, .0215, .0185, .0165, .0150], HORN, 4, H, False, n=22, m=12, ridge=.07)


def snapped(o, d, r, seed):
    """The end of a broken horn: a slanted, splintered rim round a hollow with dark core."""
    o, d = np.array(o, float), np.array(d, float) / np.linalg.norm(d)
    u = np.cross(d, [1, 0, 0])
    u /= np.linalg.norm(u)
    v, k = np.cross(d, u), 18
    g = np.arange(k) / k * 2 * np.pi
    jag = r * (.75 * np.cos(g - seed) + .75 + 1.0 * np.random.default_rng(int(seed * 10)).random(k) * (np.arange(k) % 2))
    P, C = [], []
    for w, z, c in ((1.0, -r * 1.2, HORN), (1.02, 0 * jag, HORN), (.93, jag, 'c9b384'), (.66, jag * .55, '7a6040'), (.42, jag * 0 - r * .2, '33261a'), (.02, jag * 0 - r * .5, '1d150e')):
        P.append(o + (np.cos(g)[:, None] * u + np.sin(g)[:, None] * v) * r * w + (np.zeros(k) + z)[:, None] * d)
        C.append(np.tile(rgb(c), (k, 1)))
    a = np.arange(k * 5)
    b = a - a % k + (a + 1) % k
    M.add(np.concatenate(P), np.stack([a, b, b + k, a + k], 1), np.concatenate(C), 4, H, keep=.85)


snapped((-.086, -.425, .905), (.05, .35, .9), .0158, 2.2)
for P, r in ((MAIN, .0265), (R_(MAIN), .0265), ([(.021, -.547, .830), (.036, -.521, .856)], .0155), ([(-.021, -.547, .830), (-.036, -.521, .856)], .0155), ([(.050, -.520, .800), (.078, -.482, .815)], .0170), ([(-.050, -.520, .800), (-.078, -.482, .815)], .0170)):
    a0, a1 = np.array(P[0]), np.array(P[1])                                                    # a rough burr where each horn leaves the skull
    d_ = (a1 - a0) / np.linalg.norm(a1 - a0)
    M.spike([a0 + d_ * .002, a0 + d_ * .008, a0 + d_ * .013, a0 + d_ * .018], [r * .92, r * 1.06, r * 1.02, r * .84], '4d4338', 1, H, False, n=7, m=14, ridge=.07, keep=.5)
UP = [(.021, -.547, .830), (.036, -.521, .856), (.0425, -.503, .879), (.035, -.488, .902), (.031, -.479, .922)]
M.spike(UP, [.0125, .0110, .0092, .0060, .0006], HORN, 4, H, False, n=20, m=9, ridge=.05)
M.spike(R_(UP[:3]) + [(-.0415, -.500, .882)], [.0125, .0110, .0092, .0088], HORN, 4, H, False, n=12, m=9, ridge=.05)
snapped((-.0415, -.500, .879), (0, .3, .95), .0098, 4.0)
for P, r in (([(.050, -.520, .800), (.078, -.482, .815), (.100, -.435, .832), (.116, -.386, .865)], .0140), ([(.050, -.518, .772), (.078, -.470, .776), (.104, -.412, .798)], .0110), ([(.046, -.514, .748), (.070, -.480, .750), (.088, -.447, .752)], .0095),
             ([(.045, -.520, .731), (.062, -.495, .729), (.075, -.470, .726)], .0080), ([(.040, -.537, .719), (.050, -.515, .716), (.058, -.494, .712)], .0060), ([(.034, -.550, .709), (.040, -.536, .706), (.045, -.523, .704)], .0045)):
    M.spike(P, [r, r * .86, r * .6, .0006] if len(P) == 4 else [r, r * .72, .0006], HORN, 4, H if P[0][2] > .74 else 'jaw', n=16, m=9)
# dark scale plates: crown, brow and cheek fringe
for P, r, fl in (([(0, -.548, .822), (0, -.545, .836), (0, -.535, .858)], .012, .5), ([(0, -.505, .838), (0, -.492, .852), (0, -.470, .873)], .017, .45), ([(0, -.578, .796), (0, -.578, .806), (0, -.573, .820)], .008, .5), ([(0, -.600, .778), (0, -.601, .787), (0, -.597, .798)], .006, .5)):
    M.spike(P, [r * .5, r, r * .7, r * .35, .0006], SCALE, 1, H, False, n=7, m=8, flat=fl, up=(1, 0, 0), ridge=0)
for P, r in (([(.030, -.560, .812), (.034, -.548, .826), (.037, -.532, .846)], .0105), ([(.044, -.548, .806), (.051, -.533, .818), (.056, -.510, .834)], .0110), ([(.052, -.530, .798), (.060, -.512, .806), (.066, -.488, .814)], .0100), ([(.052, -.528, .784), (.061, -.508, .789), (.068, -.484, .792)], .0090),
             ([(.050, -.534, .770), (.058, -.514, .772), (.064, -.492, .775)], .0080), ([(.024, -.585, .790), (.028, -.574, .800), (.031, -.560, .812)], .0075), ([(.040, -.572, .794), (.046, -.560, .800), (.050, -.545, .806)], .0060)):
    M.spike(P, [r * .3, r * 1.05, r * .95, r * .5, .0006], SCALE, 1, H, n=10, m=8, flat=.45, up=(1, .2, .5), ridge=0)
M.spike([(.0115, -.587, .690), (.0155, -.581, .674), (.018, -.576, .663)], [.0075, .0055, .0005], SCALE, 1, 'jaw', n=6, m=7)
for s in (1, -1):
    p, t, _ = attach.tube([(s * .0255, -.5700, .7768), (s * .0305, -.5765, .7772), (s * .0330, -.5800, .7774)], [.0100, .0112, .0050], n=6, m=12, flat=.56, up=(s * .10, .42, 1))
    M.add(p, t, EYE, 5, H, keep=1.0)
# # teeth: upper row on the skull, lower row on the jaw
for y, l in ((-.640, .0125), (-.630, .008), (-.618, .0165), (-.604, .007), (-.592, .0115), (-.578, .0065), (-.565, .0085)):
    q, w, h, _ = SKULL.at(np.array([[0, y, .735]], F))
    x, z = float(w[0]) * .72, float(np.interp(y, [-.640, -.622, -.596, -.570, -.540], [.722, .728, .738, .747, .750]))
    M.spike([(x, y, z + .004), (x * 1.02, y - .0005, z - l * .5), (x * .98, y + .001, z - l)], [.0040, .0030, .0004], TOOTH, 4, H, n=5, m=6, ridge=0, keep=.8)
for y, l in ((-.610, .0085), (-.602, .017), (-.588, .008), (-.574, .011), (-.560, .0075)):
    x, z = float(np.interp(y, [-.613, -.594, -.570, -.540], [.0085, .0145, .0215, .031])), float(np.interp(y, [-.613, -.594, -.570, -.540], [.690, .697, .712, .733]))
    M.spike([(x, y, z - .004), (x * 1.03, y, z + l * .5), (x, y + .001, z + l)], [.0038, .0028, .0004], TOOTH, 4, 'jaw', n=5, m=6, ridge=0, keep=.8)
M.spike([(0, -.535, .736), (0, -.562, .722), (0, -.584, .708), (0, -.603, .706)], [.012, .0105, .0075, .0015], MOUTH, 6, 'jaw', False, n=14, m=10, flat=.42, up=(0, .4, 1), ridge=0)

for P, r in (([(.0195, -.622, .768), (.0225, -.612, .7735), (.0235, -.600, .7785)], .0060), ([(.0235, -.606, .773), (.027, -.596, .7785), (.028, -.584, .7835)], .0065), ([(.044, -.556, .768), (.050, -.545, .768), (.0535, -.530, .769)], .0070), ([(.0465, -.546, .758), (.053, -.534, .757), (.0565, -.518, .757)], .0070),
             ([(.0255, -.598, .757), (.0290, -.588, .757), (.0300, -.575, .757)], .0060), ([(.0330, -.582, .762), (.0375, -.571, .762), (.0400, -.558, .762)], .0065), ([(.037, -.548, .716), (.041, -.536, .713), (.044, -.522, .712)], .0065), ([(.027, -.572, .702), (.030, -.560, .700), (.032, -.547, .699)], .0055)):
    M.spike(P, [r * .3, r * 1.1, r, r * .5, .0006], SCALE, 1, H if P[0][2] > .74 else 'jaw', n=6, m=7, flat=.42, up=(1, .15, .2), ridge=0)

# ---- spines from skull to tail tip: [tip y, tip z], each rooted on the skin below and in front of it
S = [(-.428, .852), (-.374, .829), (-.332, .791), (-.309, .741), (-.303, .691), (-.310, .645), (-.315, .615)]
RT = [(-.468, .826), (-.418, .806), (-.376, .770), (-.350, .722), (-.341, .676), (-.338, .634), (-.334, .606)]
for (y, z), (by, bz) in zip(S, RT):
    y, z = y - .006, z + .005
    m = np.array([(y + by) / 2, (z + bz) / 2]) + np.array([-(z - bz), y - by]) * -.10
    M.spike([(0, by, bz), (0, *m), (0, y, z)], [.021, .013, .0006], SCALE, 1, None, False, n=9, m=8, flat=.30, up=(1, 0, 0), ridge=0)
TIPS = [(-.255, .583), (-.215, .580), (-.175, .553), (-.137, .530), (-.100, .512), (-.066, .497), (-.030, .488), (.015, .484), (.062, .461), (.103, .430), (.143, .392), (.175, .352), (.200, .311), (.225, .273), (.248, .242), (.272, .211), (.302, .186), (.332, .163), (.365, .153),
        (.397, .142), (.431, .133), (.466, .129), (.500, .127), (.533, .123), (.563, .114)]
for i, (y, z) in enumerate(TIPS):
    k = np.interp(y, [-.26, 0, .1, .3, .56], [.8, 1, 1.1, .75, .32])
    y, z = y - .009, z + .003
    root = under(y - .030 * k, z + .1, bend(y - .030 * k))
    back = under(y - .012 * k, z + .1, bend(y - .012 * k))
    M.spike([root - [0, 0, .006 * k], (root + back) / 2 + [0, 0, .010 * k], (bend(y), y, z)], [.015 * k, .0115 * k, .0005], SCALE, 1, None, False, n=7, m=7, flat=.42, up=(1, 0, 0), ridge=0)
# ---- claws and bone spurs
for (x, y), tip in zip(FORE, [(.063, -.374, .010), (.1065, -.420, .0), (.160, -.422, .0), (.206, -.372, .006)]):
    M.spike([(x, y + .004, .027), (x + (tip[0] - x) * .45, y + (tip[1] - y) * .55, .030), tip], [.0105, .0092, .0006], CLAW, 1, 'toe*', n=9, m=8, ridge=0)
for (x, y), tip in zip(HIND, [(.082, -.028, .004), (.121, -.048, .0), (.158, -.038, .002), (.192, .000, .004)]):
    M.spike([(x, y + .004, .025), (x + (tip[0] - x) * .45, y + (tip[1] - y) * .55, .027), tip], [.0098, .0085, .0006], CLAW, 1, 'claw*', n=9, m=8, ridge=0)
for P, r in (([(.163, -.222, .252), (.180, -.200, .268), (.191, -.181, .292)], .0110), ([(.165, -.222, .218), (.183, -.200, .224), (.194, -.182, .240)], .0100), ([(.163, -.232, .188), (.177, -.214, .192), (.186, -.202, .204)], .0080), ([(.165, -.250, .235), (.180, -.236, .240), (.190, -.222, .252)], .0070)):
    M.spike(P, [r, r * .75, .0006], CLAW, 1, 'forearm*', n=9, m=8)
M.spike([(.112, .097, .163), (.112, .109, .172), (.112, .118, .187)], [.0085, .0065, .0006], CLAW, 1, 'shin*', n=8, m=8, ridge=0)

# ---- brass harness: a flat strap laid on the skin along a tilted ring, open at the breast ------------------------------------------
c0, ax = np.array([0, -.377, .487]), np.array([0, .1, .0]) * 0 + np.array([0, -.093, -.082])
ax /= np.linalg.norm(ax)
nr = np.cross([1., 0, 0], ax)


def strap(g0, g1, n, half, thick, lift, sink=0.0):
    g = np.linspace(g0, g1, n)
    d = np.cos(g)[:, None] * ax + np.sin(g)[:, None] * np.array([1., 0, 0])
    rows = []
    for o in np.linspace(-1, 1, 5):
        w = c0 + nr * o * half
        rows.append(march(near, w + d * .185, -d, .185))
    B = np.stack(rows, 1)                                                                     # n by 5 points on the skin
    for _ in range(3):
        B[1:-1] = B[1:-1] * .4 + (B[:-2] + B[2:]) * .3
    flat = np.linspace(0, 1, 5)[None, :, None]
    B = B * .35 + (B[:, :1] * (1 - flat) + B[:, -1:] * flat) * .65                               # metal is stiffer than skin
    up = d[:, None]
    top, low = B + up * (lift + thick), B + up * (lift - thick - .006)
    ring = np.concatenate([top, low[:, ::-1]], 1)                                                # closed section, 10 points
    k = ring.shape[1]
    F_ = [(i * k + j, i * k + (j + 1) % k, (i + 1) * k + (j + 1) % k, (i + 1) * k + j) for i in range(n - 1) for j in range(k)]
    T = [t for q in F_ for t in ((q[0], q[1], q[2]), (q[0], q[2], q[3]))]
    P = np.concatenate([ring.reshape(-1, 3), ring[[0, -1]].mean(1)])
    e = (n - 1) * k
    T += [(n * k, (j + 1) % k, j) for j in range(k)] + [(n * k + 1, e + j, e + (j + 1) % k) for j in range(k)]
    T = np.array(T)
    V = np.einsum('ij,ij->', P[T[:, 0]] - P[0], np.cross(P[T[:, 1]] - P[0], P[T[:, 2]] - P[0]))
    return P, T if V > 0 else T[:, ::-1], B


for s in (1, -1):
    for g0, g1, n, hw, th, lf in ((.13, np.pi, 44, .0240, .0050, .0095), (.13, .20, 4, .0275, .0070, .0115), (1.00, 1.20, 6, .0300, .0075, .0115)):
        P, T, B = strap(g0, g1, n, hw, th, lf)
        M.add(P * [s, 1, 1], T if s > 0 else T[:, ::-1], BRASS, 7, 'neck1', np.array([0, -.30, .57]), keep=.62, metal=.85)
    for g in (.42, .80, 1.36, 1.9, 2.45):
        P, T, B = strap(g, g + .02, 2, .002, .001, .006)
        o = B.mean((0, 1))
        d = o - c0
        d /= np.linalg.norm(d)
        M.spike([o + d * .008, o + d * .0185, o + d * .0205], [.0065, .0055, .0015], BRASS, 7, 'neck1', False, n=5, m=8, metal=.85) if s > 0 else M.spike((np.array([o + d * .008, o + d * .0185, o + d * .0205]) * [-1, 1, 1]).tolist(), [.0065, .0055, .0015], BRASS, 7, 'neck1', False, n=5, m=8, metal=.85)

# ---- rib plates over the furnace: drawn from the front, laid on the breast ------------------------------------------
for P, r in (([(.094, .402), (.078, .392), (.055, .376), (.034, .360), (.020, .343)], .0170), ([(.094, .366), (.076, .350), (.055, .337), (.036, .328), (.022, .320)], .0140), ([(.090, .330), (.072, .315), (.050, .302), (.028, .297)], .0128), ([(.082, .300), (.060, .283), (.036, .276), (.017, .288), (.012, .312)], .0145)):
    q = march(near, [(x, -.58, z) for x, z in P], [(0, 1, 0)] * len(P), .5) - np.array([0, .003, 0])
    M.spike(q.tolist(), [r * .9, r * 1.05, r, r * .8, r * .25][-len(P):] if len(P) > 4 else [r, r * 1.05, r * .85, r * .25], RIB, 8, 'chest', n=16, m=10, flat=.55, keep=.72, up=(0, -1, .1), ridge=.03)
say('parts', len(M.parts) - 1)

# ---- paint: what the sheet cannot show (tops, hollows, the skin behind the wings) must still look like the same animal ------------
BODY = [NECK, TRUNK, TAIL]
LIMB = [ARM, LEG, WARM]


def plates(u, v_, su, sv):
    """Overlapping scales in rows: 0 at the shadowed gap, 1 on the plate."""
    r = np.floor(u / su)
    x = v_ / sv + .5 * (r % 2)
    fx, fu = np.abs(x - np.round(x)) * 2, u / su - r
    edge = fu - (1 - fx ** 2 * .75)                                                            # pointed plates
    near = np.minimum(np.abs(edge), np.abs(edge + 1))
    return smoothstep(.02, .16, near), (np.sin(r * 12.9 + np.round(x) * 78.2) * .5 + .5)


def paint(p, n, c, kind):
    out = c.copy()
    q = both(p)
    s = kind == 0
    x = q[s]
    d = np.stack([L(p[s] if L is TAIL else x) for L in BODY + LIMB], 1)
    pick, col = d.argmin(1), np.zeros((len(x), 3), F)
    for i, L in enumerate(BODY + LIMB):
        m = pick == i
        if not m.any():
            continue
        o, w, h, run = L.at((p[s] if L is TAIL else x)[m])
        g = np.arctan2(o[:, 0] / w, o[:, 1] / h)
        su, sv = (.026, .030) if i < 3 else (.018, .020)
        sv = sv * (np.clip(w / .07, .3, 1.2) if i == 2 else 1)
        k, tone = plates(run, g * (w + h) / 2, su, sv)
        base = rgb(SCALE) * (.72 + .42 * tone[:, None]) * (.45 + .62 * k[:, None])
        if i < 3:                                                                             # broad plates along the throat and belly
            side = n[s][m][:, 1] * -np.array([1, 0, 0])[0] if i == 0 else -n[s][m][:, 2]
            under = smoothstep(.45, .62, np.maximum(side, -n[s][m][:, 2] * .9)) * (x[m][:, 1] > -.52)
            f_ = run / .034 - np.floor(run / .034)
            belly = rgb(BELLY) * (.52 + .5 * smoothstep(.0, .16, f_))[:, None] * (.74, .86, .78)[i]
            base = base * (1 - under[:, None]) + belly * under[:, None]
        else:
            inside = smoothstep(.35, .7, -n[s][m][:, 0] * np.sign(p[s][m][:, 0]))
            base = base * (1 - inside[:, None] * .6) + rgb(INNER) * inside[:, None] * .6 * (.6 + .4 * k[:, None])
        col[m] = base
    hd = smoothstep(-.475, -.50, x[:, 1]) * (x[:, 2] > .64)                                       # small scales on the face
    k, tone = plates(x[:, 1] * 1.2 + x[:, 2] * .5, x[:, 2] - x[:, 0] * 1.4, .011, .0125)
    col = col * (1 - hd[:, None]) + rgb('41424e') * ((.7 + .35 * tone) * (.55 + .5 * k))[:, None] * hd[:, None]
    gape = np.interp(x[:, 1], [-.65, -.613, -.594, -.57, -.54, -.51], [.70, .708, .717, .731, .746, .755])
    red = hd * (((n[s][:, 2] < -.45) & (x[:, 2] > gape) & (x[:, 0] < .040)) | ((n[s][:, 2] > .30) & (x[:, 2] < gape))) * (x[:, 1] < -.535) * (x[:, 2] < .756)
    col = col * (1 - red[:, None]) + rgb(MOUTH) * red[:, None] * .8
    fire = 1 - smoothstep(-.002, .007, HOLE(p[s]))
    deep = smoothstep(-.47, -.415, p[s][:, 1])
    w_ = p[s]                                                                                  # molten: bright veins between darker crusts, whitest in the middle
    melt = np.abs(np.sin(w_[:, 0] * 95 + 2.2 * np.sin(w_[:, 2] * 70)) * np.sin(w_[:, 2] * 88 + 2.0 * np.sin(w_[:, 0] * 60 + 1)))
    core = np.exp(-(((w_ - np.array([0, -.41, .362], F)) / np.array([.024, .05, .034], F)) ** 2).sum(1))
    heat = np.clip(core * .95 + .26 - .34 * melt * (1 - core), 0, 1)[:, None]
    ember = rgb('c2330a') * (1 - heat) + rgb('ffb244') * heat
    col = col * (1 - fire[:, None]) + ember * fire[:, None]
    out[s] = col
    m = kind == 3                                                                              # wing skin: warm inside, blue outside, veins, scorched rim
    z = q[m]
    inn = smoothstep(-.1, .1, -(n[m][:, 0] * np.sign(p[m][:, 0])))
    lit = smoothstep(.02, .30, np.abs(c[m] - rgb(SKIN_IN)).max(1))[:, None]
    vein = np.abs(np.sin(z[:, 1] * 38 + 3 * np.sin(z[:, 2] * 23 + z[:, 0] * 9))) ** 14
    out[m] = (rgb(SKIN_IN) * inn[:, None] + rgb(SKIN_OUT) * (1 - inn[:, None])) * (.92 + .16 * np.sin(z[:, 2] * 61 + z[:, 1] * 47) - .07 * vein)[:, None]
    out[m] = out[m] * (1 - lit) + c[m] * lit
    m = kind == 1
    out[m] *= (.90 + .08 * np.sin(p[m] @ np.array([210, 70, 60], F)))[:, None]
    m = kind == 8                                                                              # breast plates: sooty bone, scorched on the inside edge
    out[m] *= (.62 + .45 * smoothstep(.015, .075, q[m][:, 0]) + .10 * np.sin(p[m] @ np.array([90, 240, 60], F)))[:, None]
    m = kind == 4                                                                              # horn grain
    out[m] *= (.84 + .14 * np.sin(p[m] @ np.array([330, 60, 45], F) + 1.5 * np.sin(p[m][:, 2] * 40)))[:, None]
    m = kind == 7
    out[m] *= (.90 + .12 * np.sin(p[m] @ np.array([70, 60, 90], F) + 2 * np.sin(p[m][:, 0] * 50)))[:, None]
    return out


M.write(a.out, paint, a.tex, 'veyrath')
say('written')
