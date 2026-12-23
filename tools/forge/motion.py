"""Movement for four-legged creatures: gaits and attacks from one small set of controls, with the paws held to the ground by IK.

    blender -b --factory-startup -P motion.py -- --model rigged.glb --asset asset.json --out final.glb

Clips: idle walk run bite pounce howl hit death (winged creatures also flap and breath). Each clip's timing is stored in the GLB
(asset extras "clips": length, loop, stride, hit window) so that the game reads damage and foot speed from the same source.
"""
import argparse
import json
import os
import struct
import sys

import bpy
import numpy as np
from mathutils import Matrix, Quaternion

ap = argparse.ArgumentParser()
for k in ('model', 'asset', 'out'):
    ap.add_argument('--' + k, required=True)
a = ap.parse_args(sys.argv[sys.argv.index('--') + 1:])
A = json.load(open(a.asset, encoding='utf-8'))
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
bpy.ops.import_scene.gltf(filepath=os.path.abspath(a.model))
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
bpy.context.scene.render.fps = FPS = 24
B = {b.name: b for b in arm.data.bones}
R0 = {n: np.array(b.matrix_local.to_3x3()) for n, b in B.items()}
J = {n: np.array(b.head_local) for n, b in B.items()}
par = {n: b.parent.name if b.parent else None for n, b in B.items()}
order = []


def walk(b):
    order.append(b.name)
    for c in b.children:
        walk(c)


for b in arm.data.bones:
    if not b.parent:
        walk(b)
H = A['height']
rx = lambda t: np.array([[1, 0, 0], [0, np.cos(t), -np.sin(t)], [0, np.sin(t), np.cos(t)]])
ry = lambda t: np.array([[np.cos(t), 0, np.sin(t)], [0, 1, 0], [-np.sin(t), 0, np.cos(t)]])
rz = lambda t: np.array([[np.cos(t), -np.sin(t), 0], [np.sin(t), np.cos(t), 0], [0, 0, 1]])
WING = 'wing1L' in B
if WING:                                                         # how far the arm may still rise before the two wings meet over the back
    w_ = J['wing3L'] - J['wing1L']
    ROOM = max(1.25 - np.arctan2(w_[2], w_[0]), .08)
LEG = {'F': ('upperarm', 'forearm', 'paw', 'toe'), 'H': ('thigh', 'shin', 'cannon', 'claw')}
ang = lambda v: np.arctan2(v[2], v[1])

# one pose = these controls; angles in radians, distances in body heights. pitch > 0 lifts the front, x > 0 is the creature's left
ZERO = dict(fw=0., up=0., pitch=0., roll=0., yaw=0., spine=0., neck=0., head=0., jaw=0., nyaw=0., hyaw=0., tail=0., tyaw=0., fold=0., flap=0.)


def solve(c, feet):
    """Controls to bone rotations. feet: {'FL': (forward, up, roll-over angle)} relative to where the paw stands at rest."""
    D, pos = {}, {}
    loc = np.array([0, -c['fw'], c['up']]) * H
    loc_of = {'spine': rx(-c['spine']), 'chest': rx(-c['spine']) @ rz(c['yaw'] * .4), 'neck1': rx(-c['neck'] * .55) @ rz(c['nyaw'] * .5), 'neck2': rx(-c['neck'] * .45) @ rz(c['nyaw'] * .5), 'head': rx(-c['head']) @ rz(c['hyaw']), 'jaw': rx(c['jaw'])}
    for i in range(1, 5):
        loc_of[f'tail{i}'] = rx(c['tail'] * (.45 if i == 1 else .3)) @ rz(c['tyaw'] * (.15 + .2 * i))
    for s, g in (('L', 1), ('R', -1)):
        v = c['flap']
        lift = (v, .55 * v, .35 * v)
        if WING and v > 0:                                       # the arm stops short of the other wing; the hand opens outward instead
            top = ROOM * np.tanh(v / ROOM)
            lift = (top, 0, 1.6 * v - top)
        for i, (f, q) in enumerate(((.5, lift[0]), (-.5, lift[1]), (.35, lift[2])), 1):
            loc_of[f'wing{i}{s}'] = ry(-g * q) @ rz(g * c['fold'] * f)
    for n in order:
        q = par[n]
        if q is None:
            D[n], pos[n] = rz(c['yaw']) @ ry(c['roll']) @ rx(-c['pitch']), J[n] + loc
            continue
        base = pos[q] + D[q] @ (J[n] - J[q])
        leg = next(((k, n[-1]) for k, L in LEG.items() if n[:-1] in L), None)
        if leg:
            k, s = leg
            u, l, e, t = (x + s for x in LEG[k])
            i = LEG[k].index(n[:-1])
            fw, up, phi = feet[k + s]
            if i == 0:                                           # two-bone IK in the leg's own plane; the last segment keeps the angle phi
                ball = J[t] + np.array([0, -fw, up]) * H
                ankle = ball + rx(phi) @ (J[e] - J[t])
                l1, l2 = np.linalg.norm((J[l] - J[u])[1:]), np.linalg.norm((J[e] - J[l])[1:])
                d = ankle - base
                r = np.clip(np.hypot(d[1], d[2]), abs(l1 - l2) * 1.02 + 1e-4, (l1 + l2) * 0.999)
                bend = np.sign((J[l] - J[u])[1] * (J[e] - J[u])[2] - (J[l] - J[u])[2] * (J[e] - J[u])[1])
                a1 = np.arccos(np.clip((l1 ** 2 + r ** 2 - l2 ** 2) / (2 * l1 * r), -1, 1))
                up_a = ang(d) - bend * a1
                knee = np.array([0, np.cos(up_a), np.sin(up_a)]) * l1
                low = np.array([0, np.cos(ang(d)), np.sin(ang(d))]) * r - knee
                feet['_' + k + s] = (up_a - ang(J[l] - J[u]), ang(low) - ang(J[e] - J[l]), phi, min(phi, 0) * .3)
            D[n] = rx(feet['_' + k + s][i])
        else:
            D[n] = D[q] @ loc_of.get(n, np.eye(3))
        pos[n] = base
    out = {}
    for n in order:
        rel = D[n] if par[n] is None else D[par[n]].T @ D[n]
        out[n] = Quaternion(Matrix((R0[n].T @ rel @ R0[n]).tolist()).to_quaternion())
    return out, R0[order[0]].T @ loc


ease = lambda x: x * x * (3 - 2 * x)


def keys(table, t):
    """[(time, {control: value})...]: every control eases between the keys that name it."""
    c = dict(ZERO)
    names = {k for _, v in table for k in v}
    for k in names:
        L = [(x, v[k]) for x, v in table if k in v]
        if t <= L[0][0]:
            c[k] = L[0][1]
        elif t >= L[-1][0]:
            c[k] = L[-1][1]
        else:
            i = next(i for i in range(len(L) - 1) if L[i][0] <= t <= L[i + 1][0])
            (x0, v0), (x1, v1) = L[i], L[i + 1]
            u = ease((t - x0) / (x1 - x0))
            c[k] = np.array(v0) * (1 - u) + np.array(v1) * u if isinstance(v0, (tuple, list)) else v0 * (1 - u) + v1 * u
    return c


def gait(phase, off, duty, stride, lift):
    """One paw through one cycle: on the ground it moves back at body speed, in the air it swings forward."""
    x = (phase + off) % 1
    if x < duty:
        u = x / duty
        return stride * duty * (.5 - u), 0., -max(u - .75, 0) * 1.4
    u = (x - duty) / (1 - duty)
    return stride * duty * (ease(u) - .5), lift * np.sin(np.pi * u) ** .8, -.35 * (1 - u) + 1.1 * np.sin(np.pi * u) * (1 - u) * -1 + .25 * u * np.sin(np.pi * u)


STAND = {k: (0., 0., 0.) for k in ('FL', 'FR', 'HL', 'HR')}
TAU = 2 * np.pi


def idle(t, L):
    w = TAU * t / L
    return {**ZERO, 'up': -.012 + .006 * np.sin(w), 'spine': .015 * np.sin(w), 'neck': -.10 + .05 * np.sin(w + .6), 'head': .04 * np.sin(w + 1.2), 'jaw': -.10 + .07 * np.sin(w), 'nyaw': .10 * np.sin(w), 'hyaw': .08 * np.sin(w + .8), 'tail': .05 * np.sin(w), 'tyaw': .22 * np.sin(w + .5), 'fold': .04 * np.sin(w), 'flap': .05 * np.sin(w)}, dict(STAND)


def walking(t, L):
    p, w = t / L, TAU * t / L
    f = {k: gait(p, o, .64, .52, .075) for k, o in (('HL', 0), ('FL', .25), ('HR', .5), ('FR', .75))}
    return {**ZERO, 'up': -.030 + .008 * np.sin(2 * w), 'pitch': .012 * np.sin(2 * w), 'roll': .022 * np.sin(w), 'yaw': .030 * np.sin(w), 'spine': .02 * np.sin(2 * w), 'neck': -.20 + .04 * np.sin(2 * w + .8), 'head': .10 - .03 * np.sin(2 * w), 'jaw': -.10, 'nyaw': -.05 * np.sin(w), 'tail': .04 * np.sin(2 * w), 'tyaw': .20 * np.sin(w + 1), 'fold': .05 * np.sin(w), 'flap': .04 * np.sin(2 * w)}, f


def running(t, L):
    p, w = t / L, TAU * t / L                                    # a gallop: hind pair, flight, fore pair, gathered flight
    f = {k: gait(p, -o, .30, 1.55, .17) for k, o in (('HL', 0), ('HR', .10), ('FL', .46), ('FR', .58))}
    return {**ZERO, 'up': -.055 + .045 * np.sin(w * 1 - 1.9), 'pitch': .13 * np.sin(w + .7), 'spine': .13 * np.sin(w + 2.4), 'neck': -.30 - .12 * np.sin(w + .7), 'head': .22 + .05 * np.sin(w), 'jaw': .05 + .10 * np.sin(w), 'tail': -.35 + .22 * np.sin(w + 2), 'tyaw': .06 * np.sin(w), 'fold': .25, 'flap': .10 * np.sin(w)}, f


def acted(table, feet=()):
    def f(t, L):
        c = keys(table, t)
        g = {k: tuple(float(x) for x in keys(feet[k], t)['p']) for k in feet} if feet else {}
        return c, {**STAND, **g}
    return f


FT = lambda *k: [(t, {'p': v}) for t, v in k]
CLIPS = {
    'idle': (3.0, True, idle, {}),
    'walk': (1.15, True, walking, {'stride': .52}),
    'run': (.56, True, running, {'stride': 1.55}),
    'bite': (1.15, False, acted([(0, dict(ZERO)), (.34, dict(fw=-.10, up=-.09, pitch=.06, spine=.10, neck=.30, head=-.12, jaw=.25, nyaw=.22, tail=-.3)), (.50, dict(fw=.13, up=-.05, pitch=-.07, spine=-.08, neck=-.42, head=.28, jaw=.50, nyaw=-.10, tail=.1)), (.57, dict(jaw=-.22, fw=.16)), (.74, dict(fw=.12, neck=-.34, head=.12, nyaw=-.26, jaw=-.22, roll=.05)), (1.15, dict(ZERO))],
                                {'FL': FT((0, (0, 0, 0)), (.34, (0, 0, 0)), (.42, (.12, .08, -.4)), (.50, (.24, 0, 0)), (.85, (.24, 0, 0)), (.98, (.10, .05, -.3)), (1.15, (0, 0, 0)))}), {'hit': [.46, .62], 'reach': .55}),
    'pounce': (1.55, False, acted([(0, dict(ZERO)), (.48, dict(fw=-.14, up=-.20, pitch=.02, spine=.12, neck=-.10, head=.10, jaw=.10, tail=-.25)), (.66, dict(fw=.05, up=.12, pitch=.38, spine=-.12, neck=-.20, jaw=.45, tail=.3)), (.84, dict(fw=.10, up=.20, pitch=.02, spine=-.05, neck=-.25, head=.2, jaw=.50)), (1.0, dict(fw=.08, up=-.10, pitch=-.18, spine=.14, neck=-.35, head=.25, jaw=-.2, tail=-.4)), (1.18, dict(up=-.12, pitch=-.06)), (1.55, dict(ZERO))],
                                  {**{k: FT((0, (0, 0, 0)), (.54 + d, (0, 0, 0)), (.70 + d, (.30, .34, -.7)), (.88 + d, (.38, .22, .15)), (1.0, (.26, 0, 0)), (1.28, (.26, 0, 0)), (1.42, (.10, .06, -.3)), (1.55, (0, 0, 0))) for k, d in (('FL', 0), ('FR', .02))}, **{k: FT((0, (0, 0, 0)), (.60 + d, (0, 0, -.3)), (.74 + d, (-.30, .24, -1.0)), (.92 + d, (.02, .26, -.4)), (1.06 + d, (.14, 0, 0)), (1.34, (.12, 0, 0)), (1.46, (.05, .05, -.3)), (1.55, (0, 0, 0))) for k, d in (('HL', 0), ('HR', .03))}}), {'hit': [.80, 1.06], 'reach': 1.0, 'leap': [.56, 1.0]}),
    'howl': (2.6, False, acted([(0, dict(ZERO)), (.5, dict(up=-.06, neck=-.35, head=.15, jaw=-.1, spine=.05)), (.95, dict(up=.01, pitch=.08, spine=-.08, neck=.62, head=.42, jaw=.42, tail=.15, tyaw=0, flap=.5, fold=-.3)), (1.4, dict(neck=.66, nyaw=.12, jaw=.50, tyaw=.2)), (1.95, dict(neck=.60, nyaw=-.12, jaw=.42, tyaw=-.2, flap=.4)), (2.6, dict(ZERO))]), {'cry': .9}),
    'hit': (.55, False, acted([(0, dict(ZERO)), (.10, dict(fw=-.07, up=-.05, pitch=.05, roll=.09, neck=.18, nyaw=.40, hyaw=.25, jaw=.35, tail=-.2)), (.55, dict(ZERO))]), {}),
    'death': (2.0, False, acted([(0, dict(ZERO)), (.25, dict(fw=-.05, up=.0, neck=.35, head=.2, jaw=.45, pitch=.10)), (.80, dict(fw=.05, up=-.24, pitch=-.12, roll=.15, neck=-.25, jaw=.2)), (1.25, dict(up=-.40, roll=.40, pitch=-.02, neck=-.45, nyaw=.25, head=.1, jaw=.12, tail=.45, tyaw=.3, flap=-.5)), (1.45, dict(up=-.385, neck=-.40)), (2.0, dict(up=-.40, roll=.42, neck=-.47, nyaw=.28, jaw=.05, tail=.5, tyaw=.35, flap=-.55))],
                                {'FL': FT((0, (0, 0, 0)), (.6, (.05, 0, 0)), (1.25, (.34, .03, .9)), (2.0, (.36, .02, 1.0))), 'FR': FT((0, (0, 0, 0)), (.7, (-.05, 0, 0)), (1.25, (.28, .02, .8)), (2.0, (.30, .02, .9))), 'HL': FT((0, (0, 0, 0)), (.8, (.05, 0, 0)), (1.25, (.25, .02, .2)), (2.0, (.26, .02, .2))), 'HR': FT((0, (0, 0, 0)), (1.25, (.20, .02, .2)), (2.0, (.21, .02, .2)))}), {}),
}
if WING:
    CLIPS['flap'] = (1.1, True, lambda t, L: ({**ZERO, 'up': .02 + .05 * np.sin(TAU * t / L + 2.4), 'flap': .15 + .75 * np.sin(TAU * t / L), 'fold': -.45 + .25 * np.cos(TAU * t / L), 'neck': .06 * np.sin(TAU * t / L)}, dict(STAND)), {})
    CLIPS['breath'] = (2.8, False, acted([(0, dict(ZERO)), (.7, dict(fw=-.06, up=-.03, neck=.50, head=-.25, jaw=-.1, spine=-.06, flap=.35)), (1.05, dict(fw=.08, up=-.06, neck=-.45, head=.15, jaw=.55, nyaw=.35, flap=.6, fold=-.3)), (2.1, dict(neck=-.45, head=.15, jaw=.55, nyaw=-.35, flap=.6)), (2.8, dict(ZERO))]), {'hit': [1.05, 2.1], 'reach': 2.2})

for b in arm.pose.bones:
    b.rotation_mode = 'QUATERNION'
ad = arm.animation_data_create()
meta, slip = {}, 0.
for name, (L, loop, fn, extra) in CLIPS.items():
    act = bpy.data.actions.new(name)
    ad.action = act
    n, last = int(round(L * FPS)), {}
    for i in range(n + 1):
        q, loc = solve(*fn((0 if loop and i == n else i / n) * L, L))
        for b in arm.pose.bones:
            if b.name in last and last[b.name].dot(q[b.name]) < 0:
                q[b.name].negate()
            last[b.name] = q[b.name]
            b.rotation_quaternion = q[b.name]
            b.keyframe_insert('rotation_quaternion', frame=i)
        r = arm.pose.bones[order[0]]
        r.location = loc.tolist()
        r.keyframe_insert('location', frame=i)
    tr = ad.nla_tracks.new()
    tr.name = name
    tr.strips.new(name, 0, act).name = name
    ad.action = None
    meta[name] = {'length': L, 'loop': loop, **{k: (round(v * H, 3) if k in ('stride', 'reach') else v) for k, v in extra.items()}}
bpy.ops.export_scene.gltf(filepath=os.path.abspath(a.out), export_format='GLB', export_yup=True, export_animation_mode='NLA_TRACKS', export_force_sampling=False, export_optimize_animation_size=True, export_image_format='JPEG', export_jpeg_quality=88)
with open(a.out, 'rb') as f:                                      # the timing travels inside the file
    f.read(12)
    n, _ = struct.unpack('<I4s', f.read(8))
    g, rest = json.loads(f.read(n)), f.read()
g['asset']['extras'] = {'name': A['name'], 'rig': A['rig'], 'height': H, 'clips': meta}
j = json.dumps(g, separators=(',', ':')).encode()
j += b' ' * (-len(j) % 4)
with open(a.out, 'wb') as f:
    f.write(b'glTF' + struct.pack('<II', 2, 20 + len(j) + len(rest)) + struct.pack('<I4s', len(j), b'JSON') + j + rest)
print('@@' + json.dumps({'clips': list(meta), 'megabytes': round(os.path.getsize(a.out) / 1e6, 2)}))
