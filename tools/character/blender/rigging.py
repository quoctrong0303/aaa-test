"""Skeleton creation and analytic skin weights.

Weights are computed from joint planes instead of heat diffusion: every layer of clothing gets
exactly the same deformation as the body underneath it, so layers do not poke through.
"""
import numpy as np
from sdf import F, smoothstep as ss, v

BODY = ['hips', 'spine', 'chest', 'neck', 'head']
LIMB = ['upper', 'fore', 'hand', 'thigh', 'shin', 'foot']
FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky']
PARENT = {'spine': 'hips', 'chest': 'spine', 'neck': 'chest', 'head': 'neck', 'cape1': 'chest', 'cape2': 'cape1', 'cape3': 'cape2', 'hair1': 'head', 'hair2': 'hair1', 'weaponR': 'handR', 'weaponL': 'handL'}
for _s in 'LR':
    PARENT.update({'upper' + _s: 'chest', 'fore' + _s: 'upper' + _s, 'hand' + _s: 'fore' + _s, 'thigh' + _s: 'hips', 'shin' + _s: 'thigh' + _s, 'foot' + _s: 'shin' + _s})
    for _f in FINGERS:
        PARENT.update({f'{_f}1{_s}': 'hand' + _s, f'{_f}2{_s}': f'{_f}1{_s}', f'{_f}3{_s}': f'{_f}2{_s}'})
BONES = BODY + [l + s for s in 'LR' for l in LIMB] + [f'{f}{i}{s}' for s in 'LR' for f in FINGERS for i in (1, 2, 3)] + ['cape1', 'cape2', 'cape3', 'hair1', 'hair2', 'weaponR', 'weaponL']
ID = {b: i for i, b in enumerate(BONES)}
SWAP = [ID[b[:-1] + ('R' if b[-1] == 'L' else 'L')] if b[-1] in 'LR' else i for i, b in enumerate(BONES)]


def rigid(n, bone):
    w = np.zeros((n, len(BONES)), F)
    w[:, ID[bone]] = 1
    return w


def body_weights(P, p, legs=True, soft=1.0):
    n = len(p)
    w = np.zeros((n, len(BONES)), F)
    side = np.where(p[:, 0] >= 0, 0, 1)
    q = p.copy()
    q[:, 0] = np.abs(q[:, 0])
    # arm share: past the shoulder plane and close to the arm axis
    rel = q - P.S
    u = rel @ P.arm_dir
    out = rel @ P.hand_out
    arm = ss(-0.040, 0.062, u + np.clip(out, -0.05, 0.05) * 0.35) * ss(-0.115, -0.062, out)
    z = p[:, 2]
    J = P.J
    a = ss(1.05, 1.14, z)
    b = ss(1.17, 1.29, z)
    c = ss(1.455, 1.505, z)
    d = ss(1.535, 1.590, z)
    t = [1 - a, a * (1 - b), a * b * (1 - c), a * b * c * (1 - d), a * b * c * d]
    leg = ss(1.0, 0.875, z + 0.02 * (q[:, 1] > 0)) if legs else 0 * z
    half = ss(-0.035 * soft, 0.035 * soft, p[:, 0])
    for i, bn in enumerate(BODY):
        w[:, ID[bn]] += t[i] * (1 - arm) * (1 - leg if i == 0 else 1)
    knee, ank = ss(0.565, 0.445, z), ss(0.125, 0.065, z - 0.25 * np.maximum(-p[:, 1] - 0.05, 0))
    for s, k in (('L', half), ('R', 1 - half)):
        l = leg * k * t[0] * (1 - arm)
        w[:, ID['thigh' + s]] += l * (1 - knee)
        w[:, ID['shin' + s]] += l * knee * (1 - ank)
        w[:, ID['foot' + s]] += l * knee * ank
        m = arm * (side == (0 if s == 'L' else 1))
        L1 = np.linalg.norm(P.E - P.S)
        L2 = np.linalg.norm(P.W - P.S)
        el, wr = ss(L1 - 0.05, L1 + 0.05, u), ss(L2 - 0.028, L2 + 0.022, u)
        w[:, ID['upper' + s]] += m * (1 - el)
        w[:, ID['fore' + s]] += m * el * (1 - wr)
        w[:, ID['hand' + s]] += m * wr
    return w


def hand_weights(P, p):
    """Left-hand vertices: palm plus finger phalanges, each finger claimed by proximity."""
    w = body_weights(P, p)
    names, dist = [], []
    from sdf import chain
    for n, (pts, r) in P.fingers.items():
        names.append(n)
        dist.append(chain(p, pts, [r, r, r, r]))
    dist = np.stack(dist, 1)
    k = dist.argmin(1)
    for i, n in enumerate(names):
        pts, r = P.fingers[n]
        m = k == i
        q = p[m]
        d = pts[1] - pts[0]
        d = d / np.linalg.norm(d)
        s0 = (q - pts[0]) @ d
        lens = [np.linalg.norm(pts[1] - pts[0]), 0]
        d2 = pts[2] - pts[1]
        d2 = d2 / np.linalg.norm(d2)
        d3 = pts[3] - pts[2]
        d3 = d3 / np.linalg.norm(d3)
        a = ss(-0.010, 0.010, s0)
        b = ss(-0.006, 0.006, (q - pts[1]) @ d2)
        c = ss(-0.005, 0.005, (q - pts[2]) @ d3)
        near = ss(0.012, 0.004, dist[m, i])
        a = a * near
        ww = w[m] * (1 - a)[:, None]
        ww[:, ID[n + '1L']] += a * (1 - b)
        ww[:, ID[n + '2L']] += a * b * (1 - c)
        ww[:, ID[n + '3L']] += a * b * c
        w[m] = ww
    return w


def limit(w, n=4):
    idx = np.argsort(-w, 1)[:, n:]
    np.put_along_axis(w, idx, 0, 1)
    w[w < 0.004] = 0
    return w / np.maximum(w.sum(1, keepdims=True), 1e-9)


def build_armature(P, used):
    import bpy
    from mathutils import Vector
    arm = bpy.data.armatures.new('rig')
    ob = bpy.data.objects.new('character', arm)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode='EDIT')
    J = dict(P.J)
    tips = {'head': J['head'] + v(0, 0, 0.2), 'footL': J['footL'] + v(0, -0.12, -0.05), 'footR': J['footR'] + v(0, -0.12, -0.05)}
    for s, m in (('L', 1), ('R', -1)):
        for f in P.fingers:                                      # external models have none
            tips[f'{f}3{s}'] = P.fingers[f][0][3] * v(m, 1, 1)
        tips['hand' + s] = J['middle1' + s] if P.fingers else J['hand' + s] * 1.35 - J['fore' + s] * 0.35
        for a, b in (('upper', 'fore'), ('fore', 'hand'), ('thigh', 'shin'), ('shin', 'foot')):
            tips[a + s] = J[b + s]
        for f in P.fingers:
            tips[f'{f}1{s}'], tips[f'{f}2{s}'] = J[f'{f}2{s}'], J[f'{f}3{s}']
    for a, b in (('hips', 'spine'), ('spine', 'chest'), ('chest', 'neck'), ('neck', 'head')):
        tips[a] = J[b]
    for n in BONES:
        if n not in used or n not in J:
            continue
        e = arm.edit_bones.new(n)
        e.head = Vector(J[n].tolist())
        e.tail = Vector(np.asarray(tips.get(n, J[n] + v(0, 0, -0.12))).tolist())
        if PARENT.get(n):
            e.parent = arm.edit_bones[PARENT[n]]
    bpy.ops.object.mode_set(mode='OBJECT')
    ob.show_in_front = True
    return ob


def bind(ob, arm, w):
    """Vertex groups from a weight matrix plus the armature modifier."""
    ob.parent = arm
    for bi, bn in enumerate(BONES):
        idx = np.nonzero(w[:, bi] > 0)[0]
        if not len(idx):
            continue
        g = ob.vertex_groups.new(name=bn)
        q = np.round(w[idx, bi] * 255).astype(int)
        for val in np.unique(q):
            g.add(idx[q == val].tolist(), max(val, 1) / 255, 'REPLACE')
    ob.modifiers.new('rig', 'ARMATURE').object = arm
