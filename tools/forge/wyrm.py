"""Movement for a winged dragon with fingers in the wings (Veyrath). Reads the rigged GLB, writes the clips into it. No Blender: about 25 seconds.

    python -I wyrm.py --model rigged.glb --asset asset.json --out final.glb [--only bite,walk]

What makes it look alive is not in the keys but in how the body follows them:
  * every joint of the neck, tail and wings plays the same curve a little later than the one before it, so a movement travels outwards;
  * curves pass through their keys with speed (monotone cubic) instead of stopping at each one;
  * the head holds its own line in the world while the body rolls under it;
  * planted feet are solved in three dimensions, the hock turns with the leg, and the tail lies on the ground instead of passing through it;
  * a wing beat is a full, open stroke down and a folded, wrist-first stroke up, and the body rises and sinks with it.
Angles are radians, distances body heights, x is the creature's left, -y its front. Clip timing is stored in the GLB for the fight to read.
"""
import argparse
import json
import os
import struct
import sys
from functools import lru_cache

os.environ['OPENBLAS_NUM_THREADS'] = '1'                       # tiny matrices: threads only get in each other's way

import numpy as np  # noqa: E402

ap = argparse.ArgumentParser()
for k in ('model', 'asset', 'out'):
    ap.add_argument('--' + k, required=True)
ap.add_argument('--only')
a = ap.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else None)
A = json.load(open(a.asset, encoding='utf-8'))
H, FPS = A['height'], 30
raw = open(a.model, 'rb').read()
n_ = struct.unpack('<I', raw[12:16])[0]
G, BIN = json.loads(raw[20:20 + n_]), bytearray(raw[28 + n_:])
N = G['nodes']
up_of = {c: i for i, q in enumerate(N) for c in q.get('children', [])}
C = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float)          # Blender's axes to glTF's


def qmat(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def quat(M):
    """Rotation matrices (..., 3, 3) to quaternions x y z w."""
    M = np.asarray(M)
    K = np.empty(M.shape[:-2] + (4, 4))
    m = lambda i, j: M[..., i, j]
    K[..., 0, :] = np.stack([m(0, 0) - m(1, 1) - m(2, 2), m(1, 0) + m(0, 1), m(2, 0) + m(0, 2), m(2, 1) - m(1, 2)], -1)
    K[..., 1, :] = np.stack([m(1, 0) + m(0, 1), m(1, 1) - m(0, 0) - m(2, 2), m(2, 1) + m(1, 2), m(0, 2) - m(2, 0)], -1)
    K[..., 2, :] = np.stack([m(2, 0) + m(0, 2), m(2, 1) + m(1, 2), m(2, 2) - m(0, 0) - m(1, 1), m(1, 0) - m(0, 1)], -1)
    K[..., 3, :] = np.stack([m(2, 1) - m(1, 2), m(0, 2) - m(2, 0), m(1, 0) - m(0, 1), m(0, 0) + m(1, 1) + m(2, 2)], -1)
    return np.linalg.eigh(K)[1][..., -1]


joints = G['skins'][0]['joints']
name = {i: N[i]['name'] for i in joints}
node = {v: k for k, v in name.items()}
par = {name[i]: name.get(up_of.get(i)) for i in joints}
R0, J = {}, {}
order = []


def rest(i):
    M, p = np.eye(3), np.zeros(3)
    chain = []
    while i is not None:
        chain.append(i)
        i = up_of.get(i)
    for i in chain[::-1]:
        p = p + M @ np.array(N[i].get('translation', [0, 0, 0]), float)
        M = M @ qmat(N[i].get('rotation', [0, 0, 0, 1]))
    return M, p


for i in joints:
    R0[name[i]], p_ = rest(i)
    J[name[i]] = C.T @ p_
while len(order) < len(joints):
    order += [n for n in name.values() if n not in order and (par[n] is None or par[n] in order)]
ROOT = order[0]
kid = {n: next((c for c in order if par[c] == n), None) for n in order}

rx = lambda t: np.array([[1, 0, 0], [0, np.cos(t), -np.sin(t)], [0, np.sin(t), np.cos(t)]])
ry = lambda t: np.array([[np.cos(t), 0, np.sin(t)], [0, 1, 0], [-np.sin(t), 0, np.cos(t)]])
rz = lambda t: np.array([[np.cos(t), -np.sin(t), 0], [np.sin(t), np.cos(t), 0], [0, 0, 1]])
unit = lambda v: np.asarray(v, float) / np.linalg.norm(v)
MIR = np.diag([-1., 1, 1])


def slerp(A_, B_, k):
    qa, qb = quat(A_), quat(B_)
    if qa @ qb < 0:
        qb = -qb
    w = np.arccos(np.clip(qa @ qb, -1, 1))
    q = qa * (1 - k) + qb * k if w < 1e-4 else (qa * np.sin((1 - k) * w) + qb * np.sin(k * w)) / np.sin(w)
    return qmat(q / np.linalg.norm(q))


def between(a_, b_):
    """The smallest turn that takes direction a_ to b_."""
    a_, b_ = unit(a_), unit(b_)
    v, c = np.cross(a_, b_), a_ @ b_
    K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + K + K @ K / (1 + c)


def frame(d, n):
    d = unit(d)
    n = unit(np.asarray(n, float) - d * (np.asarray(n, float) @ d))
    return np.stack([d, n, np.cross(d, n)], 1)


# ---- the wing: where each bone points when it is open, and when it is folded along the back ----------------------
NT, NN = sum(n.startswith('tail') for n in order), sum(n.startswith('neck') for n in order)
FIN = 'dcba'                                                     # from the leading edge inwards
WB = ['wing1', 'wing2'] + [f'f{f}{i}' for f in FIN for i in (1, 2)]
end = {}
for f in FIN:
    end[f'f{f}2'] = np.array(A['wing']['fingers'][f][-1]) * H
WD = {b: unit((J[kid[b + 'L']] if b not in end else end[b]) - J[b + 'L']) for b in WB}
WD['wing2'] = unit(J['fc1L'] - J['wing2L'])
OPEN = {'wing1': (.84, .30, .42), 'wing2': (.80, -.52, .26), 'fd1': (.985, .10, .10), 'fd2': (.95, .30, -.04), 'fc1': (.86, .50, .06), 'fc2': (.78, .62, -.08), 'fb1': (.52, .85, .00), 'fb2': (.44, .88, -.14), 'fa1': (.12, .99, -.04), 'fa2': (.06, .98, -.18)}
SHUT = {'wing1': (.40, .86, .32), 'wing2': (.10, -.72, .69), 'fd1': (.13, .90, -.40), 'fd2': (.10, .90, -.42), 'fc1': (.11, .92, -.37), 'fc2': (.05, .93, -.36), 'fb1': (.05, .92, -.40), 'fb2': (.01, .92, -.40), 'fa1': (.00, .88, -.47), 'fa2': (-.02, .90, -.44)}
n0 = unit(np.cross(WD['fa1'], WD['fc1']))                       # the skin's own normal, as modelled
n0 = n0 if n0[0] > 0 else -n0
TO = {}
for k, D_, nn in (('open', OPEN, (0, 0, 1)), ('shut', SHUT, (1, .1, .25))):
    for b in WB:
        TO[k, b] = between(WD[b], D_[b]) if b[0] == 'w' else frame(D_[b], nn) @ frame(WD[b], n0).T


def axis(M):
    q = quat(M)
    q = -q if q[3] < 0 else q
    s_ = np.linalg.norm(q[:3])
    return q[:3] / max(s_, 1e-9), 2 * np.arctan2(s_, q[3])


def about(ax, t):
    x, y, z = ax
    K = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    return np.eye(3) + np.sin(t) * K + (1 - np.cos(t)) * K @ K


TO = {k: axis(M) for k, M in TO.items()}
LAG = {'wing1': 0., 'wing2': .05, **{f'f{f}1': .10 + .012 * i for i, f in enumerate(FIN)}, **{f'f{f}2': .17 + .015 * i for i, f in enumerate(FIN)}}

LEG = {'F': ('upperarm', 'forearm', 'paw', 'toe'), 'H': ('thigh', 'shin', 'cannon', 'claw')}
FEET = ('FL', 'FR', 'HL', 'HR')
ang = lambda v: np.arctan2(v[2], v[1])

# one pose = these controls. pitch, sp, nk, hp > 0 raise the front; yaw, ny, hy, ty > 0 turn to its left; roll > 0 leans to its left
ZERO = dict(side=0., fw=0., up=0., pitch=0., roll=0., yaw=0., sp=0., sy=0., sr=0., nk=0., nk2=0., ny=0., hp=0., hy=0., hr=0., jaw=0.,
            tl=0., tc=0., ty=0., tw=0., s=0., el=0., sw=0., tws=0., curl=0., dl=0., ds=0., air=0.)
over = {}


def solve(c, t, feet, tag=''):
    """c(name, time) is a control, feet(k, time) = (side, forward, up, heel lift, turn). Returns the world turn of every bone and the root's place."""
    D, pos = {}, {}
    v = lambda k, d=0.: c(k, t - d)
    loc = np.array([v('side'), -v('fw'), v('up')]) * H
    D[ROOT] = rz(v('yaw')) @ ry(v('roll')) @ rx(-v('pitch'))
    pos[ROOT] = J[ROOT] + loc
    at = lambda n: pos[par[n]] + D[par[n]] @ (J[n] - J[par[n]])
    for n, d in (('spine', .02), ('chest', .05)):
        pos[n] = at(n)
        D[n] = D[ROOT if n == 'spine' else 'spine'] @ rz(v('sy', d)) @ ry(v('sr', d)) @ rx(-v('sp', d))
    # neck: the lower half and the upper half bend apart, which gives the S; it gives back most of the chest's own pitch
    P = np.arcsin(np.clip(-D['chest'][2, 1], -1, 1))             # how far the chest looks up
    q = 'chest'
    for i in range(NN):
        n, d = f'neck{i + 1}', .025 * i
        pos[n] = at(n)
        low = i < NN / 2
        D[n] = D[q] @ rx(-(v('nk' if low else 'nk2', d) / (NN / 2)) - .6 * P / NN) @ rz(v('ny', d) / NN)
        q = n
    pos['head'] = at('head')
    f = D['chest'] @ [0, -1, 0]
    D['head'] = rz(np.arctan2(f[0], -f[1]) + v('ny', .05) + v('hy', .05)) @ ry(v('hr', .05)) @ rx(-v('hp', .06))   # the head keeps its own line
    pos['jaw'] = at('jaw')
    D['jaw'] = D['head'] @ rx(max(v('jaw', .04), -.12))
    # tail: a wave running out to the tip, stopped by the ground
    q = ROOT
    for i in range(NT):
        n, d = f'tail{i + 1}', .055 * i + .03
        pos[n] = at(n)
        up_ = v('tl', d) * (.5 if i == 0 else .3 if i == 1 else .2 / (NT - 2)) + v('tc', d) / NT
        D[n] = D[q] @ rz(v('ty', d) * (.4 + .17 * i) / NT * 1.1) @ rx(up_) @ ry(v('tw', d) / NT)
        tip = np.array(A['chains']['tail'][-1]) * H if i == NT - 1 else J[f'tail{i + 2}']
        w = 1 - v('air')
        if w > 0:
            floor = (.062 - .045 * i / (NT - 1)) * H
            for _ in range(3):
                e = D[n] @ (tip - J[n])
                low = floor - (pos[n] + e)[2]
                if low <= 0:
                    break
                h = np.hypot(e[0], e[1]) or 1e-6
                ax = np.array([e[1], -e[0], 0]) / h
                th = min(low / np.linalg.norm(e), .6) * w
                K = np.array([[0, -ax[2], ax[1]], [ax[2], 0, -ax[0]], [-ax[1], ax[0], 0]])
                D[n] = (np.eye(3) + np.sin(th) * K + (1 - np.cos(th)) * K @ K) @ D[n]
        q = n
    # wings
    for s, g in (('L', 1), ('R', -1)):
        lift = 0.
        for _ in range(5):                                       # a wing that would sink into the ground lies on it
            low = 0.
            for b in WB:
                d = LAG[b]
                op, el = v('s', d) + g * v('ds', d), v('el', d) + g * v('dl', d) + lift
                ax, th = TO['open' if op > 0 else 'shut', b]
                R = about(ax, th * min(abs(op), 1.15))
                if b[0] == 'f' and b[2] == '2':                  # the finger tips bend under the air they push
                    el += v('curl', d) * .6
                R = rz(-v('sw', d)) @ ry(-el * (.8 if b == 'wing1' else 1)) @ rx(v('tws', d)) @ R
                n = b + s
                pos[n] = at(n)
                D[n] = D['chest'] @ (R if g > 0 else MIR @ R @ MIR)
                if b in end:
                    z_ = pos[n] + D[n] @ (end[b] * [g, 1, 1] - J[n])
                    low = max(low, .02 * H - z_[2])
            if low < .004 * H or v('air') > .5:
                break
            lift += low / (.85 * H)
    # legs
    air = v('air')
    for k in FEET:
        S = k[1]
        U, L, E, T = (x + S for x in LEG[k[0]])
        side, fw, up_, phi, yaw = feet(k, t)
        B = D['chest' if k[0] == 'F' else ROOT]
        pos[U] = at(U)
        ball = J[T] + np.array([side, -fw, up_]) * H
        Q = rz(yaw) @ rx(phi)
        if air > 0:                                              # in flight the paws hang from the body: fore paws gathered, hind legs trailing
            off, ph = (((.0, -.05, .17), -.9) if k[0] == 'F' else ((.0, -.30, .09), 1.25))
            b2 = pos[ROOT] + D[ROOT] @ (J[T] - J[ROOT] + np.array([off[0], -off[1], off[2]]) * H)
            ball, Q = ball * (1 - air) + b2 * air, slerp(Q, D[ROOT] @ rx(ph), air)
        ankle = ball + Q @ (J[E] - J[T])
        d = B.T @ (ankle - pos[U])
        x0 = (J[E] - J[U])[0]
        r_ = np.hypot(d[0], d[2])
        be = np.clip(np.arctan2(d[0], max(-d[2], .12 * H)) - np.arcsin(np.clip(x0 / max(r_, .12 * H), -1, 1)), -.6, .6)  # a paw drawn up under the hip must not throw the knee about
        z = -np.sqrt(max(r_ ** 2 - x0 ** 2, 1e-9))
        y = d[1]
        l1, l2 = np.linalg.norm((J[L] - J[U])[1:]), np.linalg.norm((J[E] - J[L])[1:])
        r = np.hypot(y, z)
        if (r := np.hypot(y, z)) < .52 * (l1 + l2):              # nor may the leg fold flat
            y, z = y / r * .52 * (l1 + l2), z / r * .52 * (l1 + l2)
            r = .52 * (l1 + l2)
        over[tag] = max(over.get(tag, 0), (r / (l1 + l2) - .999) * (1 - air))
        r = np.clip(r, abs(l1 - l2) * 1.02 + 1e-4, (l1 + l2) * .999)
        bend = np.sign((J[L] - J[U])[1] * (J[E] - J[U])[2] - (J[L] - J[U])[2] * (J[E] - J[U])[1])
        w0 = np.arctan2(z, y)
        a1 = w0 - bend * np.arccos(np.clip((l1 ** 2 + r ** 2 - l2 ** 2) / (2 * l1 * r), -1, 1))
        low = np.array([np.cos(w0), np.sin(w0)]) * r - np.array([np.cos(a1), np.sin(a1)]) * l1
        W = B @ ry(-be)
        D[U] = W @ rx(a1 - ang(J[L] - J[U]))
        D[L] = W @ rx(np.arctan2(low[1], low[0]) - ang(J[E] - J[L]))
        D[E] = Q
        lift = np.clip(up_ / .05, 0, 1) * (1 - air)
        D[T] = Q @ rx(-phi * (1 - air) * (1 - lift) + lift * .35 + air * .5)  # flat on the ground, hanging in the air
        for n in (L, E, T):
            pos[n] = at(n)
    return D, loc, pos


# ---- curves -----------------------------------------------------------------------------------------------------
def curve(ks):
    """Monotone cubic through [(time, value)...]: it carries speed through a key, and never overshoots what was asked."""
    x, y = np.array([k[0] for k in ks], float), np.array([k[1] for k in ks], float)
    y = y if y.ndim > 1 else y[:, None]
    if len(x) == 1:
        return lambda t: y[0] if y.shape[1] > 1 else y[0, 0]
    h, m = np.diff(x)[:, None], np.diff(y, axis=0) / np.diff(x)[:, None]
    s = np.zeros_like(y)
    if len(x) > 2:
        w1, w2 = 2 * h[1:] + h[:-1], h[1:] + 2 * h[:-1]
        ok = m[1:] * m[:-1] > 0
        with np.errstate(all='ignore'):
            s[1:-1] = np.where(ok, (w1 + w2) / (w1 / m[:-1] + w2 / m[1:]), 0)

    def f(t):
        if t <= x[0]:
            r = y[0]
        elif t >= x[-1]:
            r = y[-1]
        else:
            i = np.searchsorted(x, t) - 1
            u = (t - x[i]) / h[i]
            r = y[i] * (1 + 2 * u) * (1 - u) ** 2 + s[i] * h[i] * u * (1 - u) ** 2 + y[i + 1] * u * u * (3 - 2 * u) + s[i + 1] * h[i] * u * u * (u - 1)
        return r if y.shape[1] > 1 else float(np.asarray(r).ravel()[0])
    return f


TAU = 2 * np.pi
S_ = np.sin
ss = lambda x: np.clip(x, 0, 1) ** 2 * (3 - 2 * np.clip(x, 0, 1))
# the stance everything starts from and comes back to: low in front, neck drawn into an S, head level and forward, wings half shut
READY = {**ZERO, 'up': -.030, 'pitch': -.02, 'nk': -.42, 'nk2': .14, 'hp': -.10, 'jaw': -.08, 'tl': .10, 'tc': .25, 's': -.12, 'el': .02}


def held(table):
    """Keys of an acted clip: {control: [(t, v)...]} or a list of (t, {control: v}). Every clip starts and ends in READY."""
    rows = {}
    for t, d in table:
        for k, v in (READY if d is None else d).items():
            rows.setdefault(k, []).append((t, v))
    f = {k: curve(v) for k, v in rows.items()}
    return lru_cache(None)(lambda k, t: f[k](t) if k in f else READY[k])


PLANT = (0., 0., 0., 0., 0.)


def steps(**kw):
    """Feet of an acted clip: FL=[(t, side, forward, up, heel, turn)...]; a foot that is not named stays where it is."""
    f = {k: curve([(r[0], (*r[1:], *PLANT[len(r) - 1:])) for r in v]) for k, v in kw.items()}
    return lambda k, t: f[k](t) if k in f else PLANT


def heel(k, fw, bfw):
    """The leg turns about its hip as the body passes over the paw, and the hock turns with it."""
    return -(.55 if k[0] == 'H' else .75) * np.arctan2(fw - bfw, .40)


def gait(L, off, duty, stride, lift, wide=0., turn=0.):
    def f(k, t):
        x = (t / L + off[k]) % 1
        if x < duty:
            u = x / duty
            p, z, ph = .5 - u, 0., 0.
            if u > .72:                                          # heel off
                ph = (u - .72) * 1.5
        else:
            u = (x - duty) / (1 - duty)
            m = ss(u) + .05 * np.sin(np.pi * u) ** 3 * u         # out quickly, a little too far, and back onto the ground
            p, z = m - .5, lift * np.sin(np.pi * u ** .82) ** 1.15
            ph = .42 * (1 - u) ** 2 + .75 * np.sin(np.pi * min(u * 1.25, 1)) - .25 * u * np.sin(np.pi * u)
        g = 1 if k[1] == 'L' else -1
        fw = stride * duty * p
        if turn:                                                 # stepping round on the spot, about the point under the ribs
            b = J[{'F': 'toe', 'H': 'claw'}[k[0]] + k[1]] / H - np.array([0, -.13, 0])
            an = turn * duty * p
            q = rz(an) @ b - b
            return q[0], -q[1], z, ph * .6 - (.55 * q[1] if k[0] == 'H' else .7 * q[1]) * -1.6, an
        return -g * wide, fw, z, ph * .8 + heel(k, fw, 0), 0.
    return f


def looped(L, fn):
    at = lru_cache(None)(lambda t: fn(TAU * t / L))
    return lambda k, t: at(t).get(k, READY[k])


def idle(w):
    b, sl = S_(3 * w), S_(w)                                     # three breaths while the weight goes over and back once
    return {**READY, 'side': .012 * sl, 'roll': .016 * sl, 'up': -.032 + .006 * b, 'sp': .020 * b, 'pitch': -.02 + .006 * b, 'nk': -.42 + .035 * b, 'nk2': .14 + .05 * S_(3 * w + .9), 'hp': -.10 + .04 * S_(2 * w + .5),
            'ny': .26 * S_(w + .6) + .10 * S_(2 * w), 'hy': .10 * S_(2 * w + 1.4), 'hr': .06 * S_(w + 2), 'jaw': -.05 + .06 * S_(3 * w + .4), 'tl': .10 + .02 * b, 'tc': .25 + .10 * S_(2 * w + 1), 'ty': .75 * S_(w + .9) + .22 * S_(3 * w),
            's': -.12 + .035 * b, 'el': .02 + .045 * S_(3 * w - .5), 'curl': .05 * S_(3 * w)}


def walk(w):
    return {**READY, 'up': -.050 + .010 * S_(2 * w + 2.3), 'side': .018 * S_(w + .9), 'roll': .040 * S_(w + .9), 'pitch': -.02 + .018 * S_(2 * w + .6), 'yaw': .055 * S_(w + 2.4), 'sy': -.060 * S_(w + 2.4), 'sr': -.045 * S_(w + .4), 'sp': .022 * S_(2 * w + 1),
            'nk': -.58 + .05 * S_(2 * w + .2), 'nk2': .26 - .05 * S_(2 * w + .2), 'ny': -.05 * S_(w + 2.4), 'hp': -.12 + .025 * S_(2 * w), 'hr': .03 * S_(w), 'jaw': -.06, 'tl': .22, 'tc': .35 + .06 * S_(2 * w), 'ty': .70 * S_(w + 1.1),
            's': -.32, 'el': .02 + .035 * S_(2 * w + 1.2), 'dl': .03 * S_(w + .9)}


def run(w):                                                      # a heavy bound: hind pair drives, the back opens, the fore pair catches
    return {**READY, 'up': -.055 + .040 * S_(w - 1.9), 'pitch': .115 * S_(w + .55), 'sp': .15 * S_(w + 2.5), 'roll': .03 * S_(w + 1), 'nk': -.86 - .16 * S_(w + .55), 'nk2': .34 + .12 * S_(w + .8), 'hp': -.08 + .05 * S_(w), 'jaw': .10 + .09 * S_(w + .5),
            'tl': .42 - .22 * S_(w + .55), 'tc': .30 + .45 * S_(w + .2), 'ty': .12 * S_(w), 's': -.55 + .20 * S_(w + 2.2), 'el': .16 + .16 * S_(w + 2.2), 'curl': .15 * S_(w + 1.4)}


def turning(w):
    return {**READY, 'up': -.052 + .008 * S_(2 * w), 'yaw': .05 * S_(w), 'sy': .16 + .04 * S_(w), 'roll': .035 + .025 * S_(w + .9), 'ny': .55, 'hy': .14, 'hp': -.12, 'nk': -.50 + .03 * S_(2 * w), 'nk2': .22, 'ty': -.95 + .25 * S_(w), 'tl': .20, 'tc': .3, 's': -.22, 'el': .03 * S_(2 * w)}


def beat(w, deep=1., spread=.95, body=1.):
    """One wing beat. w = 0 is the top. Down open and pronated, up folded and led by the wrist; what the wings push, the body feels."""
    c, s = np.cos(w), S_(w)                                      # s > 0: going down
    rise = np.maximum(-s, 0)
    return {'el': deep * (.18 + .82 * c - .10 * np.cos(2 * w)), 's': spread * (1 - .46 * rise ** 1.5), 'sw': .10 * s + .16 * rise, 'tws': .34 * s, 'curl': .55 * s, 'up': body * (-.050 * S_(w + .5)), 'pitch': body * .035 * S_(w + 1.2)}


def hover(w):
    b = beat(w, 1.0)
    return {**READY, **b, 'up': b['up'] * 1.3, 'pitch': .50 + b['pitch'], 'sp': -.10 + .05 * S_(w), 'nk': -.42 - .06 * S_(w + .6), 'nk2': -.30, 'hp': -.30, 'jaw': .02, 'tl': -.25, 'tc': .9 + .25 * S_(w + .6), 'ty': .25 * S_(w / 1), 'air': 1.}


def fly(w):
    b = beat(w, .80, 1.)
    return {**READY, **b, 'pitch': .03 + b['pitch'], 'sp': -.05 + .03 * S_(w), 'nk': -1.02 + .06 * S_(w + .6), 'nk2': .28, 'hp': -.06, 'jaw': -.05, 'tl': .22, 'tc': .10 + .20 * S_(w + .4), 'ty': .10 * S_(w), 'air': 1.}


def glide(w):
    return {**READY, 's': 1.05, 'el': .17 + .025 * S_(w), 'curl': -.10 + .05 * S_(2 * w), 'tws': .05 + .02 * S_(w), 'pitch': -.03, 'up': .006 * S_(w), 'nk': -1.02, 'nk2': .26, 'hp': -.10, 'jaw': -.06, 'tl': .22, 'tc': .15 + .06 * S_(w), 'ty': .20 * S_(w + 1), 'roll': .02 * S_(w), 'air': 1.}


WOFF = {'HL': 0, 'FL': .75, 'HR': .5, 'FR': .25}                 # hind foot, then the fore foot of the same side
TRI = 1.35
ODD = {'side', 'roll', 'yaw', 'sy', 'sr', 'ny', 'hy', 'hr', 'ty', 'tw', 'dl', 'ds'}


def other(clip):
    """The same movement to the other side."""
    L, loop, c, feet, meta_ = clip
    m = {**meta_}
    if 'turn' in m:
        m['turn'] = [*m['turn'][:2], -m['turn'][2]] if isinstance(m['turn'], list) else -m['turn']

    def f(k, t):
        r = feet(k[0] + ('R' if k[1] == 'L' else 'L'), t)
        return -r[0], r[1], r[2], r[3], -r[4]
    return L, loop, lambda k, t: -c(k, t) if k in ODD else c(k, t), f, m


CLIPS = {
    'idle': (6.0, True, looped(6.0, idle), steps(), {}),
    'walk': (TRI, True, looped(TRI, walk), gait(TRI, WOFF, .64, .58, .070, .012), {'stride': .58}),
    'run': (.78, True, looped(.78, run), gait(.78, {'HL': .02, 'HR': .92, 'FL': .56, 'FR': .46}, .36, 1.02, .105, .02), {'stride': 1.02}),
    'turnL': (1.15, True, looped(1.15, turning), gait(1.15, WOFF, .62, 0, .055, turn=1.25), {'turn': 1.25}),
    'flap': (1.15, True, looped(1.15, hover), steps(), {'beat': .30}),
    'fly': (1.0, True, looped(1.0, fly), steps(), {'beat': .27}),
    'glide': (3.0, True, looped(3.0, glide), steps(), {}),
}
R_ = READY


def acted(n, L, table, feet=None, **meta):
    CLIPS[n] = (L, False, held(table), feet or steps(), meta)


# ---- blows. Order in each: the hips load, the chest follows, the limb comes last; then the weight has to be caught -----------------------
acted('bite', 1.35, [(0, None),
      (.20, dict(fw=-.035, up=-.055, sy=.04)),
      (.42, dict(fw=-.115, up=-.095, pitch=.05, sp=.05, sy=.10, roll=.03, nk=.10, nk2=.52, ny=.34, hp=-.22, hr=.16, jaw=.10, tl=.24, tc=.5, ty=.5, s=.10, el=.20)),
      (.50, dict(nk=.12, nk2=.54, jaw=.42)),
      (.62, dict(fw=.135, up=-.075, pitch=-.09, sp=-.06, sy=-.03, roll=-.02, nk=-1.22, nk2=.02, ny=-.06, hp=-.02, hr=-.06, jaw=.66, tl=.40, tc=.2, ty=-.3, s=.05, el=.30)),
      (.69, dict(fw=.165, nk=-1.30, nk2=.10, jaw=-.12)),
      (.80, dict(ny=.26, hr=.30, hp=-.12, nk2=.20, jaw=-.12)), (.93, dict(fw=.12, up=-.07, ny=-.20, hr=-.26, nk=-1.05, nk2=.30, jaw=-.12)),   # it shakes what it has caught
      (1.12, dict(fw=.02, up=-.045, pitch=-.03, ny=0, hr=0, nk=-.52, nk2=.18, s=-.05, el=.04)), (1.35, R_)],
      steps(FL=[(0,), (.44, 0, 0, 0), (.53, .01, .13, .075, .5), (.62, .015, .245, 0, -.32), (.96, .015, .245, 0, -.25), (1.08, .01, .12, .05, .35), (1.20, 0, 0, 0)],
            HR=[(0,), (.50, 0, 0, 0), (.62, 0, 0, 0, .28), (.95, 0, 0, 0, .20), (1.15, 0, 0, 0, 0)]),
      hit=[.56, .71], reach=.62)
acted('snap', .95, [(0, None),                                    # the quick second bite, from the other side
      (.24, dict(fw=-.03, up=-.06, sy=-.09, ny=-.50, nk=-.20, nk2=.42, hr=-.22, hp=-.18, jaw=.40, s=.05, el=.15, ty=-.5)),
      (.38, dict(fw=.10, up=-.07, pitch=-.06, sy=.08, ny=.22, nk=-1.16, nk2=.06, hr=.20, hp=0, jaw=.62, tl=.35, ty=.4)),
      (.45, dict(fw=.115, jaw=-.12, nk=-1.20, ny=.30)), (.62, dict(fw=.07, ny=.05, nk=-.95, nk2=.3, hr=0, jaw=-.12)), (.95, R_)],
      steps(FR=[(0,), (.22, 0, 0, 0), (.30, -.01, .09, .06, .4), (.38, -.015, .17, 0, -.22), (.62, -.015, .17, 0, -.2), (.74, 0, .08, .04, .3), (.85, 0, 0, 0)]), hit=[.33, .47], reach=.55)
acted('clawL', 1.45, [(0, None),                                   # the left fore paw, from high outside across the front
      (.26, dict(side=-.045, up=-.05, roll=-.05, sy=-.03, ny=.10)),
      (.52, dict(side=-.075, fw=-.05, up=-.025, pitch=.17, roll=-.13, sy=.17, sr=-.06, sp=.05, nk=-.55, nk2=.38, ny=-.05, hy=.12, hp=-.18, jaw=.18, tl=.10, ty=-.8, s=.30, el=.42, ds=.10, dl=.12)),
      (.60, dict(pitch=.18, sy=.18)),
      (.76, dict(side=.02, fw=.13, up=-.085, pitch=-.08, roll=.10, sy=-.17, sr=.05, sp=-.05, nk=-.62, nk2=.34, hy=-.05, hp=-.10, jaw=.45, tl=.35, ty=.9, s=.15, el=.10, ds=0, dl=0)),
      (.94, dict(side=.03, fw=.12, up=-.095, pitch=-.07, roll=.12, sy=-.22, jaw=.20)), (1.20, dict(side=.005, fw=.03, up=-.05, pitch=-.03, roll=.02, sy=-.04, ny=0, hy=0)), (1.45, R_)],
      steps(FL=[(0,), (.28, 0, 0, 0), (.42, .06, .05, .20, .5), (.56, .15, .12, .36, .1, .5), (.62, .15, .16, .37, -.2, .5), (.70, .06, .34, .20, -.55, .1), (.77, -.09, .37, .065, -.6, -.35), (.85, -.17, .27, .02, -.3, -.5), (.90, -.16, .25, 0, -.2, -.45), (1.06, -.16, .25, 0, -.2, -.45), (1.18, -.07, .11, .06, .3), (1.30, 0, 0, 0)],
            FR=[(0,), (.56, 0, 0, 0), (.80, 0, 0, 0, .15), (1.1, 0, 0, 0)], HL=[(0,), (.60, 0, 0, 0), (.70, .01, .06, .035, .3), (.80, .015, .11, 0, -.1), (1.12, .015, .11, 0, -.1), (1.24, 0, .05, .03, .2), (1.34, 0, 0, 0)]),
      hit=[.66, .82], reach=.50)
acted('tailL', 1.75, [(0, None),                                   # for prey behind its left: it looks back at it, then spins away to the right and the tail comes round into it
      (.30, dict(up=-.075, sy=.10, ny=.55, hy=.25, ty=.9, tl=.30, roll=.03)),
      (.55, dict(up=-.115, yaw=-.10, sy=.26, ny=1.05, hy=.35, hp=-.16, nk=-.35, nk2=.30, jaw=.15, ty=2.3, tl=.55, tc=.5, roll=.09, s=.10, el=.22)),
      (.64, dict(ty=2.5, up=-.12)),
      (.80, dict(yaw=.06, sy=-.10, ny=.45, ty=.2, roll=-.10, s=.45, el=.45)),
      (.98, dict(up=-.085, sy=-.24, ny=-.25, hy=0, ty=-3.0, tl=.42, tc=.35, roll=-.12, jaw=.40, s=.35, el=.35)), (1.12, dict(ty=-3.3, sy=-.20)),
      (1.40, dict(up=-.05, yaw=0, sy=-.04, ny=0, ty=-1.1, roll=-.01, s=0, el=.06, jaw=0)), (1.75, R_)],
      steps(FL=[(0,), (.60, 0, 0, 0), (.74, .02, .02, .07, .4), (.90, 0, .01, 0), (1.02, 0, .01, 0), (1.12, 0, 0, .04, .2), (1.22, 0, 0, 0)], FR=[(0,), (.66, 0, 0, 0), (.82, -.02, .02, .08, .4), (.98, 0, 0, 0)],
            HL=[(0,), (.62, 0, 0, 0), (.72, .02, 0, .04, .3), (.84, 0, 0, 0), (.92, 0, 0, 0), (1.0, 0, 0, .035, .2), (1.10, 0, 0, 0)], HR=[(0,), (.68, 0, 0, 0), (.80, -.02, 0, .045, .3), (.94, 0, 0, 0)]),
      hit=[.74, 1.08], reach=1.0, turn=[.62, 1.12, -3.2])
acted('pounce', 1.90, [(0, None),
      (.34, dict(fw=-.06, up=-.115, pitch=-.03)),
      (.58, dict(fw=-.150, up=-.185, pitch=-.07, sp=.10, nk=-.50, nk2=.42, hp=-.10, jaw=.05, tl=.35, tc=.1, ty=.3, s=-.10, el=.10)),
      (.66, dict(fw=-.150, up=-.185)),
      (.80, dict(fw=.02, up=.06, pitch=.36, sp=-.14, nk=-.85, nk2=.10, hp=-.14, jaw=.30, tl=-.20, tc=.2, s=.90, el=.80, air=.0)),
      (.94, dict(fw=.08, up=.20, pitch=.16, air=.55, s=1.0, el=.20, curl=.4)),
      (1.05, dict(fw=.10, up=.15, pitch=-.10, sp=.02, nk=-1.05, nk2=.10, jaw=.62, tl=.30, tc=.5, air=.35, el=.35, curl=0)),
      (1.18, dict(fw=.09, up=-.10, pitch=-.17, sp=.12, nk=-1.15, nk2=.20, jaw=-.10, tl=.55, tc=.3, air=0, s=.80, el=.75)),
      (1.30, dict(up=-.155, pitch=-.10, sp=.10, nk=-.95, s=.45, el=.55)), (1.55, dict(fw=.02, up=-.06, pitch=-.03, sp=.02, nk=-.55, nk2=.2, s=.05, el=.10)), (1.90, R_)],
      steps(**{k: [(0,), (.66 + d, 0, 0, 0), (.80 + d, 0, .16, .22, .3), (.96 + d, 0, .33, .28, -.6), (1.10, 0, .32, .08, -.5), (1.17 + d, 0, .28, 0, -.3), (1.46 + d, 0, .28, 0, -.3), (1.58 + d, 0, .13, .05, .3), (1.70 + d, 0, 0, 0)] for k, d in (('FL', 0), ('FR', .03))},
            **{k: [(0,), (.66 + d, 0, 0, 0), (.80 + d, 0, -.02, 0, .55), (.92 + d, 0, -.20, .16, 1.1), (1.08 + d, 0, 0, .18, .3), (1.24 + d, 0, .13, 0, -.1), (1.52 + d, 0, .13, 0, -.1), (1.64 + d, 0, .06, .04, .3), (1.76 + d, 0, 0, 0)] for k, d in (('HL', 0), ('HR', .04))}),
      hit=[.98, 1.24], reach=1.0, leap=[.70, 1.18], land=1.17)
acted('quake', 2.25, [(0, None),                                  # rears up with open wings and comes down with all it weighs
      (.30, dict(fw=-.04, up=-.10, pitch=-.05, nk=-.55)),
      (.75, dict(fw=-.115, up=.045, pitch=.60, sp=-.06, nk=-.35, nk2=-.05, hp=-.14, jaw=.40, tl=-.42, tc=.55, s=.85, el=.55)),
      (1.02, dict(fw=-.12, up=.065, pitch=.72, sp=-.08, nk=-.28, nk2=-.05, hp=-.18, jaw=.55, tl=-.52, tc=.6, s=1.0, el=.95, tws=-.1)),
      (1.12, dict(fw=-.115, up=.065, pitch=.72, el=1.0)),
      (1.32, dict(fw=.055, up=-.115, pitch=-.15, sp=.08, nk=-1.0, nk2=.30, hp=-.05, jaw=.10, tl=.55, tc=.1, s=1.0, el=-.32, tws=.3, curl=.5)),
      (1.42, dict(fw=.06, up=-.150, pitch=-.13, el=-.28, curl=0)), (1.70, dict(fw=.04, up=-.09, pitch=-.05, sp=.02, nk=-.75, tl=.25, s=.45, el=.10, tws=0)), (2.25, R_)],
      steps(FL=[(0,), (.40, 0, 0, 0, .1), (.70, .02, .10, .26, .8), (1.02, .035, .20, .60, .9), (1.14, .035, .22, .60, .6), (1.31, .02, .14, 0, -.2), (1.75, .02, .14, 0, -.2), (1.88, .01, .07, .045, .3), (2.0, 0, 0, 0)],
            FR=[(0,), (.36, 0, 0, 0, .1), (.66, -.02, .08, .24, .8), (1.02, -.035, .16, .55, 1.0), (1.14, -.035, .18, .55, .6), (1.33, -.02, .11, 0, -.2), (1.85, -.02, .11, 0, -.2), (1.98, -.01, .05, .045, .3), (2.1, 0, 0, 0)]),
      hit=[1.30, 1.42], reach=1.25, land=1.31)
acted('breath', 3.5, [(0, None),                                  # draws it up from the furnace: chest, neck, throat, then out
      (.45, dict(fw=-.05, up=-.050, pitch=.03, sp=.05, nk=-.10, nk2=.35, hp=-.30, jaw=-.12, s=.05, el=.10)),
      (.95, dict(fw=-.095, up=-.030, pitch=.09, sp=.10, nk=.26, nk2=.44, hp=-.36, jaw=-.12, ny=.10, tl=.05, s=.45, el=.45)),
      (1.08, dict(fw=-.10, nk=.28, nk2=.46, jaw=-.08)),
      (1.24, dict(fw=.085, up=-.105, pitch=-.05, sp=-.03, nk=-1.08, nk2=.20, hp=-.20, jaw=.62, ny=.50, hy=.10, tl=.35, s=.62, el=.60)),
      (1.36, dict(ny=.52, hp=-.24, hy=.10)), (1.9, dict(fw=.075, up=-.110, ny=.0, hp=-.20, hy=0, jaw=.68, s=.55, el=.52)), (2.45, dict(ny=-.52, hp=-.24, hy=-.10, jaw=.62, s=.62, el=.60, nk=-1.05, nk2=.22)),
      (2.62, dict(ny=-.50, jaw=.10, fw=.05)), (2.90, dict(ny=-.12, hy=0, nk=-.70, nk2=.30, hp=-.22, jaw=.12, s=.15, el=.15, up=-.06)), (3.5, R_)],
      steps(FL=[(0,), (1.06, 0, 0, 0), (1.15, .015, .07, .05, .3), (1.25, .03, .13, 0, -.15), (2.75, .03, .13, 0, -.15), (2.87, .01, .06, .045, .3), (3.0, 0, 0, 0)], FR=[(0,), (1.10, 0, 0, 0), (1.20, -.02, .04, .04, .2), (1.30, -.035, .07, 0, -.1), (2.95, -.035, .07, 0, -.1), (3.06, -.01, .03, .04, .2), (3.18, 0, 0, 0)]),
      hit=[1.24, 2.50], reach=2.4)
acted('spit', 1.30, [(0, None), (.32, dict(fw=-.07, up=-.05, pitch=.06, nk=.10, nk2=.42, hp=-.26, jaw=-.12, s=.20, el=.25)), (.44, dict(jaw=.2)), (.54, dict(fw=.07, up=-.08, pitch=-.05, nk=-.98, nk2=.18, hp=-.04, jaw=.70, tl=.30, s=.10, el=.35)),
      (.64, dict(fw=.075, nk=-1.0, jaw=.55)), (.90, dict(fw=.02, nk=-.65, jaw=.0)), (1.30, R_)], hit=[.52, .60], reach=3.)
acted('howl', 3.0, [(0, None), (.45, dict(fw=-.02, up=-.095, sp=.06, nk=-.78, nk2=.05, hp=-.34, jaw=-.12, s=-.35, el=.0)),
      (.85, dict(fw=.02, up=.000, pitch=.13, sp=-.07, nk=-.02, nk2=-.06, hp=.42, jaw=.55, tl=.0, tc=.8, ty=.4, s=.95, el=.62, tws=-.05)),
      (1.05, dict(up=.012, pitch=.15, nk=.06, hp=.50, jaw=.70, s=1.06, el=.72)), (1.45, dict(ny=.20, hr=.10, jaw=.62, el=.60, ty=-.5)), (1.85, dict(ny=-.18, hr=-.10, jaw=.72, el=.74, ty=.5)), (2.15, dict(up=.0, pitch=.10, sp=-.04, nk=-.06, ny=0, hr=0, hp=.36, jaw=.50, s=.95, el=.60)),
      (2.50, dict(up=-.045, pitch=.02, nk=-.36, hp=-.02, jaw=.05, s=.25, el=.22)), (3.0, R_)],
      steps(FL=[(0,), (.60, 0, 0, 0), (.70, .01, .05, .05, .3), (.80, .025, .08, 0, -.1), (2.3, .025, .08, 0, -.1), (2.42, .01, .04, .04, .2), (2.55, 0, 0, 0)]), cry=.95)
acted('hit', .60, [(0, None), (.09, dict(fw=-.05, up=-.055, roll=.06, sy=.05, nk=-.15, ny=.35, hy=.12, hr=.20, jaw=.35, tl=.0, ty=-.5, s=.15, el=.16)), (.26, dict(fw=-.04, ny=.12, roll=.02, jaw=.1)), (.60, R_)])
acted('stagger', 3.0, [(0, None),                                 # its guard goes: thrown back, forelegs fold, the head comes down within reach
      (.14, dict(fw=-.10, up=-.04, pitch=.16, roll=.10, sy=.12, nk=.30, nk2=.30, ny=.60, hr=.35, hp=.10, jaw=.60, s=.70, el=.75, ty=-1.0)),
      (.36, dict(fw=-.11, up=-.03, pitch=.10, roll=.05, ny=.25)),
      (.70, dict(fw=.0, up=-.155, pitch=-.17, roll=-.05, sy=-.04, sp=-.02, nk=-1.18, nk2=-.10, ny=-.15, hr=-.10, hp=-.26, jaw=.20, tl=.45, tc=.1, s=.50, el=-.05, ty=.4)),
      (.86, dict(up=-.175, nk=-1.24, el=-.20)), (1.30, dict(up=-.165, nk=-1.20, ny=.12, hr=.12, jaw=.28, el=-.16, ty=-.2)), (1.80, dict(up=-.170, nk=-1.22, ny=-.10, hr=-.08, jaw=.16, el=-.18)),
      (2.25, dict(fw=0, up=-.12, pitch=-.08, nk=-.90, nk2=.10, ny=0, hr=0, hp=-.20, s=.20, el=.05)), (2.50, dict(ny=.20, hr=.25)), (2.65, dict(ny=-.12, hr=-.18, up=-.05, nk=-.55)), (3.0, R_)],
      steps(FL=[(0,), (.42, 0, 0, 0), (.55, .04, .10, .06, .3), (.68, .06, .19, 0, -.5), (2.05, .06, .19, 0, -.5), (2.2, .03, .09, .05, .3), (2.34, 0, 0, 0)], FR=[(0,), (.10, 0, 0, 0), (.24, -.02, -.02, .08, .4), (.40, -.04, .02, 0), (.52, -.04, .02, 0), (.64, -.05, .08, .04, .3), (.76, -.06, .13, 0, -.4), (2.2, -.06, .13, 0, -.4), (2.36, -.03, .06, .05, .3), (2.5, 0, 0, 0)],
            HL=[(0,), (.06, 0, 0, 0), (.18, .02, -.05, .05, .3), (.30, .03, -.08, 0), (2.3, .03, -.08, 0), (2.42, .01, -.04, .04, .2), (2.54, 0, 0, 0)]), open=[.70, 2.2])
acted('takeoff', 1.25, [(0, None), (.34, dict(fw=-.03, up=-.17, pitch=-.02, sp=.06, nk=-.62, nk2=.30, tl=.40, s=.85, el=.95)), (.44, dict(up=-.175, el=1.05, s=1.0)),
      (.66, dict(fw=.02, up=.13, pitch=.42, sp=-.10, nk=-.52, nk2=-.05, hp=-.14, jaw=.2, tl=-.1, tc=.8, el=-.50, tws=.35, curl=.6, air=.0)), (.76, dict(up=.10, air=.45, el=-.55, curl=.2)),
      (1.0, dict(s=.60, el=.35, tws=0, air=1.)), (1.25, {**hover(0.), 'air': 1.})],
      steps(**{k: [(0,), (.48 + d, 0, 0, 0, 0), (.62 + d, 0, .03, .20, .6)] for k, d in (('FL', 0), ('FR', .02))}, **{k: [(0,), (.44, 0, 0, 0), (.62 + d, 0, -.03, 0, .75), (.74 + d, 0, -.05, .14, 1.1)] for k, d in (('HL', 0), ('HR', .02))}), up=[.50, 1.25])
acted('dive', 1.0, [(0, {**hover(0.)}), (.24, dict(up=.06, pitch=.25, nk=-.70, s=.70, el=.70)), (.40, dict(pitch=-.62, sp=.04, nk=-.90, nk2=.30, hp=-.62, jaw=.35, s=-.25, el=.30, sw=0, tws=0, curl=0, tl=.10, tc=.0, up=0)), (1.0, dict(pitch=-.70, hp=-.70, s=-.40, el=.25, jaw=.5, air=1.))])
acted('slam', 1.90, [(0, {**READY, 'pitch': -.42, 'up': .10, 'nk': -.75, 'nk2': .30, 'hp': -.35, 'jaw': .6, 's': .60, 'el': .95, 'air': .6, 'tl': .3}), (.07, dict(up=-.06, pitch=-.24, air=0, s=.95, el=1.05)), (.17, dict(up=-.185, fw=.03, pitch=-.12, sp=.12, nk=-1.05, nk2=.34, hp=-.16, jaw=.1, tl=.75, tc=.4, el=.25, s=1.0)),
      (.34, dict(up=-.175, el=-.18)), (.80, dict(up=-.13, pitch=-.07, nk=-.85, nk2=.30, s=.55, el=.05, tl=.3)), (1.35, dict(fw=0, up=-.05, s=.0, el=.05, nk=-.5)), (1.90, R_)],
      steps(**{k: [(0, 0, .10, .10, -.2), (.06, g * .035, .12, 0, -.2), (.95 + d, g * .035, .12, 0, -.2), (1.08 + d, g * .02, .06, .05, .3), (1.22 + d, 0, 0, 0)] for k, g, d in (('FL', 1, 0), ('FR', -1, .22))}, **{k: [(0, 0, 0, .16, .3), (.10, g * .02, 0, 0)] for k, g in (('HL', 1), ('HR', -1))}), land=.07)
acted('land', 1.7, [(0, {**hover(0.), 'pitch': .62, 'el': .95, 's': 1.05, 'air': 1.}), (.26, dict(el=-.35, tws=.3, curl=.6, pitch=.52, up=-.02)), (.42, dict(s=.75, el=.55, air=.25, pitch=.40, tws=0, curl=0)), (.52, dict(up=-.03, air=0, pitch=.30, tl=0, tc=.6)), (.72, dict(up=-.145, pitch=-.08, sp=.08, nk=-.90, nk2=.34, hp=-.10, jaw=.25, tl=.55, s=.95, el=.62)),
      (.95, dict(up=-.12, pitch=-.06, s=.70, el=.50)), (1.30, dict(up=-.05, nk=-.5, s=.05, el=.10, sp=0)), (1.70, R_)],
      steps(**{k: [(0, 0, -.02, 0, .2), (.50, 0, -.02, 0, .2), (.72, 0, 0, 0)] for k in ('HL', 'HR')}, **{k: [(0, 0, .10, .30, .4), (.50 + d, 0, .14, .26, .2), (.68 + d, 0, .12, 0, -.2), (1.08 + d, 0, .12, 0, -.2), (1.20 + d, 0, .06, .045, .3), (1.33 + d, 0, 0, 0)] for k, d in (('FL', 0), ('FR', .06))}), land=.68, touch=.42)
acted('back', 1.15, [(0, None), (.20, dict(fw=.02, up=-.14, pitch=-.03, s=.80, el=.90, nk=-.5, tl=.3)), (.28, dict(up=-.14, el=1.0, s=1.)), (.46, dict(fw=0, up=.10, pitch=.28, nk=-.62, nk2=.05, hp=-.16, jaw=.35, el=-.45, tws=-.3, sw=-.2, curl=.5, tl=-.1, tc=.7, air=.35)), (.62, dict(up=.08, pitch=.20, s=.75, el=.40, tws=0, sw=0, curl=0, air=.45)),
      (.80, dict(up=-.11, pitch=-.04, air=0, el=.60, s=.70, tl=.4, nk=-.55, nk2=.3)), (.90, dict(up=-.135, el=.45)), (1.15, R_)],
      steps(**{k: [(0,), (.26, 0, 0, 0), (.40, 0, .06, .16, .4), (.60, 0, .10, .16, -.2), (.80, 0, .04, 0, -.1), (.92, 0, .04, 0), (1.02, 0, .02, .02), (1.12, 0, 0, 0)] for k in ('FL', 'FR')}, **{k: [(0,), (.30, 0, 0, 0), (.44, 0, .05, .03, .5), (.60, 0, -.06, .12, .2), (.77, 0, 0, 0)] for k in ('HL', 'HR')}), leap=[.28, .80], land=.79)
acted('death', 4.6, [(0, None), (.22, dict(fw=-.07, up=-.02, pitch=.14, roll=.05, nk=.05, nk2=.10, ny=.3, hp=.25, jaw=.55, s=.6, el=.6)), (.75, dict(fw=-.06, up=.01, pitch=.20, roll=-.05, nk=.02, nk2=-.10, ny=-.25, hp=.52, hr=-.15, jaw=.72, s=.90, el=.85, ty=1.0)),
      (1.25, dict(ny=.10, hp=.40, jaw=.55, el=.60)), (1.65, dict(fw=.03, up=-.13, pitch=-.10, roll=.10, sy=.05, nk=-.70, nk2=.10, ny=.25, hp=-.10, hr=.2, jaw=.25, s=.75, el=.20, tl=.35)), (1.95, dict(up=-.10, roll=.06, nk=-.60, ny=.05, jaw=.35)),
      (2.45, dict(fw=.06, side=.05, up=-.255, pitch=-.06, roll=.30, sy=.08, sr=.05, nk=-1.05, nk2=-.05, ny=.40, hp=-.12, hr=.30, jaw=.30, tl=.60, tc=.0, s=.62, el=-.08, dl=.26, ty=-.6)), (2.62, dict(up=-.248, nk=-1.0)),
      (3.0, dict(up=-.262, roll=.34, nk=-1.34, nk2=-.38, ny=.62, hp=-.02, hr=.55, jaw=.14, el=-.16, dl=.32)), (3.12, dict(nk=-1.32, hr=.53)), (3.55, dict(sp=.03, jaw=.22, nk=-1.31)), (4.1, dict(up=-.268, sp=-.02, jaw=.08, nk=-1.35, el=-.18, ty=-.8)), (4.6, dict(up=-.268))],
      steps(FL=[(0,), (1.30, 0, 0, 0), (1.45, .05, .06, .06, .3), (1.62, .08, .12, 0, -.4), (2.1, .08, .12, 0, -.4), (2.5, .16, .24, .015, .9), (4.6, .17, .25, .012, 1.0)], FR=[(0,), (1.9, 0, 0, 0), (2.05, -.02, .04, .04, .3), (2.35, -.03, .16, .015, .7), (2.6, -.02, .20, .012, .95), (4.6, -.02, .20, .012, .95)],
            HL=[(0,), (2.0, 0, 0, 0), (2.5, .07, .10, .01, -.5), (4.6, .08, .11, .01, -.55)], HR=[(0,), (2.0, 0, 0, 0), (2.5, .02, .12, .01, -.5), (4.6, .02, .12, .01, -.55)]), land=2.42)

for k in ('turn', 'claw', 'tail'):
    CLIPS[k + 'R'] = other(CLIPS[k + 'L'])

# ---- bake -------------------------------------------------------------------------------------------------------
meta, G['animations'] = {}, []


def put(x, comp, kind, norm=False, bounds=False):
    while len(BIN) % 4:
        BIN.append(0)
    G['bufferViews'].append({'buffer': 0, 'byteOffset': len(BIN), 'byteLength': x.nbytes})
    BIN.extend(x.tobytes())
    G['accessors'].append({'bufferView': len(G['bufferViews']) - 1, 'componentType': comp, 'count': len(x), 'type': kind, **({'normalized': True} if norm else {}), **({'min': [float(x.min())], 'max': [float(x.max())]} if bounds else {})})
    return len(G['accessors']) - 1


Rn = {n: R0[n] for n in order}
top = R0[ROOT] @ qmat(N[node[ROOT]].get('rotation', [0, 0, 0, 1])).T  # what stands above the root bone
slide, fast = {}, {}
for nm, (L, loop, c, feet, extra) in CLIPS.items():
    if a.only and nm not in a.only.split(',') + ['idle']:
        continue
    n = int(round(L * FPS))
    ts = np.linspace(0, L, n + 1)
    Q = {b: np.empty((n + 1, 3, 3)) for b in order}
    X = np.empty((n + 1, 3))
    paw = {k: [] for k in FEET}
    for i, t in enumerate(ts):
        D, loc, pos = solve(c, 0. if loop and i == n else t, feet, nm)
        W = {b: C @ D[b] @ C.T @ Rn[b] for b in order}
        for b in order:
            Q[b][i] = (W[par[b]] if par[b] else top).T @ W[b]
        X[i] = np.array(N[node[ROOT]].get('translation', [0, 0, 0])) + top.T @ (C @ loc)
        for k in FEET:
            paw[k].append((*pos[LEG[k[0]][3] + k[1]], feet(k, t)[2], c('air', t)))
    tm = put(ts.astype('<f4'), 5126, 'SCALAR', bounds=True)
    ch, sm, thin = [], [], {}
    for b in order:
        q = quat(Q[b])
        for i in range(1, len(q)):
            if q[i] @ q[i - 1] < 0:
                q[i] = -q[i]
        w_ = 2 * np.arccos(np.clip(np.abs((q[1:] * q[:-1]).sum(1)), 0, 1)) * FPS
        if len(w_) and w_.max() > fast.get(nm, (0,))[0]:
            fast[nm] = (round(float(w_.max()), 1), b, round(float(ts[w_.argmax()]), 2))
        still = np.abs(q - q[0]).max() < 1e-4
        q, step = q[:1] if still else q, 1
        planted = nm in ('walk', 'run') and b[:-1] in LEG['F'] + LEG['H'] + ('scapula',) or b in (ROOT, 'chest', 'spine')  # what the paws hang from
        while not still and not planted and step < 4 and n % (2 * step) == 0:    # a joint that moves smoothly needs fewer keys
            k_ = np.arange(n + 1)
            lo = np.minimum(k_ // (2 * step), n // (2 * step) - 1)
            u_, few = (k_ / (2 * step) - lo)[:, None], q[::2 * step]
            r_ = few[lo] * (1 - u_) + few[lo + 1] * u_
            r_ /= np.linalg.norm(r_, axis=1, keepdims=True)
            if 2 * np.arccos(np.clip(np.abs((r_ * q).sum(1)), 0, 1)).max() > .006:
                break
            step *= 2
        q = q[::step]
        if step > 1 and step not in thin:
            thin[step] = put(ts[::step].astype('<f4'), 5126, 'SCALAR', bounds=True)
        sm.append({'input': put(np.zeros(1, '<f4'), 5126, 'SCALAR', bounds=True) if still else thin.get(step, tm), 'output': put(np.round(q * 32767).astype('<i2'), 5122, 'VEC4', True), 'interpolation': 'LINEAR'})
        ch.append({'sampler': len(sm) - 1, 'target': {'node': node[b], 'path': 'rotation'}})
    sm.append({'input': tm, 'output': put(X.astype('<f4'), 5126, 'VEC3'), 'interpolation': 'LINEAR'})
    ch.append({'sampler': len(sm) - 1, 'target': {'node': node[ROOT], 'path': 'translation'}})
    G['animations'].append({'name': nm, 'channels': ch, 'samplers': sm})
    down = []                                                    # the moments a paw comes down: sound and dust hang on these
    for k in FEET:
        P = np.array(paw[k])
        on = (P[:, 3] < .004) & (P[:, 4] < .3)
        down += [[round(float(ts[i]), 3), k] for i in range(1, len(on)) if on[i] and not on[i - 1]]
        if loop and 'stride' in extra:                          # how far a planted paw strays from the ground passing under it
            v = np.diff(P[:, 1]) / (L / n) - extra['stride'] * H / L
            m = on[1:] & on[:-1]
            slide[nm] = max(slide.get(nm, 0), float(np.abs(v[m]).mean() / (extra['stride'] * H / L)))
    meta[nm] = {'length': round(L, 3), 'loop': loop, 'steps': sorted(down), **{k: (round(v * H, 3) if k in ('stride', 'reach') else v) for k, v in extra.items()}}
G['asset']['extras'] = {'name': A['name'], 'rig': A['rig'], 'height': H, 'clips': meta}
for m in G['meshes']:                                            # weights as 16-bit fractions, half the size of floats
    for p in m['primitives']:
        x = G['accessors'][p['attributes']['WEIGHTS_0']]
        v = G['bufferViews'][x['bufferView']]
        if x['componentType'] != 5126 or v.get('byteStride', 16) != 16:
            continue
        o_ = v.get('byteOffset', 0) + x.get('byteOffset', 0)
        w_ = np.frombuffer(bytes(BIN[o_:o_ + x['count'] * 16]), '<f4').reshape(-1, 4)
        k_ = np.round(w_ / w_.sum(1, keepdims=True) * 65535).astype(np.int64)
        k_[np.arange(len(k_)), k_.argmax(1)] += 65535 - k_.sum(1)
        x.update(componentType=5123, normalized=True)
        for b_ in ('min', 'max', 'byteOffset'):
            x.pop(b_, None)
        v.update(byteLength=len(k_) * 8, new=k_.astype('<u2').tobytes())
        v.pop('byteStride', None)
OLD, BIN = BIN, bytearray()
for v in G['bufferViews']:
    o_, d_ = v.get('byteOffset', 0), v.pop('new', None)
    while len(BIN) % 4:
        BIN.append(0)
    v['byteOffset'] = len(BIN)
    BIN += d_ if d_ is not None else OLD[o_:o_ + v['byteLength']]
while len(BIN) % 4:
    BIN.append(0)
G['buffers'][0]['byteLength'] = len(BIN)
j = json.dumps(G, separators=(',', ':')).encode()
j += b' ' * (-len(j) % 4)
with open(a.out, 'wb') as f:
    f.write(b'glTF' + struct.pack('<II', 2, 28 + len(j) + len(BIN)) + struct.pack('<I4s', len(j), b'JSON') + j + struct.pack('<I4s', len(BIN), b'BIN\0') + BIN)
print('@@' + json.dumps({'clips': list(meta), 'megabytes': round((28 + len(j) + len(BIN)) / 1e6, 2), 'legs_overreach': {k: round(v, 3) for k, v in over.items() if v > .05}, 'fastest_joint_rad_s': fast, 'paws_slide': {k: round(v, 3) for k, v in slide.items()}}))
