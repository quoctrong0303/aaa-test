"""Skeleton and skin for four-legged creatures, with or without wings. The joints come from the anatomy marks, not from guesses.

    blender -b --factory-startup -P rig.py -- --model refined.glb --asset asset.json --marks marks-on-sheet.json --out rigged.glb

Bones: hips spine chest neck1 neck2 head jaw, tail1-4, and per side (L, R): upperarm forearm paw toe / thigh shin cannon claw / wing1-3.
Weights are Blender's heat diffusion on a welded copy, so the skin bends as one surface, then limited to four bones a vertex.
"""
import argparse
import json
import os
import sys

import bpy
import numpy as np
from mathutils import Vector

ap = argparse.ArgumentParser()
for k in ('model', 'asset', 'marks', 'out'):
    ap.add_argument('--' + k, required=True)
a = ap.parse_args(sys.argv[sys.argv.index('--') + 1:])
A, M = json.load(open(a.asset, encoding='utf-8')), json.load(open(a.marks, encoding='utf-8'))
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
bpy.ops.import_scene.gltf(filepath=os.path.abspath(a.model))
ob = next(o for o in bpy.data.objects if o.type == 'MESH')
bpy.context.view_layer.objects.active = ob
ob.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
me = ob.data
p = np.empty(len(me.vertices) * 3, np.float32)
me.vertices.foreach_get('co', p)
p = p.reshape(-1, 3)
H = float(np.ptp(p[:, 2]))
mk = {**{k: np.array(v) * H for k, v in M.items()}, **{k: np.array(v) * H for k, v in A.get('joints', {}).items()}}
need = [k for k in ('withers', 'shoulder', 'elbow', 'wrist', 'forepaw', 'foreheel', 'hip', 'knee', 'hock', 'hindpaw', 'hindheel', 'tailbase', 'tailtip', 'nose', 'chin', 'jawhinge', 'poll', 'croup') if k not in mk]
if need:
    raise SystemExit(f'These marks are missing: {", ".join(need)}. Give them in the asset as "joints": {{"name": [y, z]}} in heights.')


def middle(yz, r=0.055, side=True):
    """The centre of the limb at a mark: marks sit on the picture's surface, joints inside the flesh."""
    near = np.hypot(p[:, 1] - yz[0], p[:, 2] - yz[1]) < r * H
    q = p[near & (p[:, 0] > 0.012 * H)] if side else p[near]
    if len(q) < 4:
        return np.array([0.1 * H if side else 0, *yz])
    x = (np.percentile(q[:, 0], 8) + np.percentile(q[:, 0], 92)) / 2 if side else 0
    return np.array([x, *(np.array(yz) * 0.5 + (q[:, 1:].min(0) + q[:, 1:].max(0)) * 0.25)])


def core(y, up):
    """A point inside the trunk: `up` of the way from the belly to the back at this place."""
    q = p[(np.abs(p[:, 1] - y) < 0.03 * H) & (np.abs(p[:, 0]) < 0.10 * H)]
    q = q[q[:, 2] > 0.30 * H]
    return np.array([0, y, q[:, 2].min() + up * np.ptp(q[:, 2])]) if len(q) else np.array([0, y, 0.6 * H])


J, tip, par = {}, {}, {}


def bone(n, head, tail, parent=None):
    J[n], tip[n], par[n] = np.array(head, float), np.array(tail, float), parent


sh, hp = mk['shoulder'], mk['hip']
c_hip, c_mid, c_chest = core(hp[0], .72), core(hp[0] * .45 + sh[0] * .55, .72), core(sh[0] * .78 + hp[0] * .22, .66)
neck0 = np.array([0, sh[0], (mk['withers'][1] + sh[1]) / 2])
skull = np.array([0, mk['poll'][0] * .8 + mk['jawhinge'][0] * .2, mk['poll'][1] * .55 + mk['jawhinge'][1] * .45])
n1 = neck0 + (skull - neck0) * .5
if 'neckmid' in mk:
    n1[1:] = n1[1:] * .5 + mk['neckmid'] * .5
bone('hips', c_hip, c_mid)
bone('spine', c_mid, c_chest, 'hips')
bone('chest', c_chest, neck0, 'spine')
CH = {k: np.array(v) * H for k, v in A.get('chains', {}).items()}  # a long neck or tail may bring its own line of joints
N_ = CH.get('neck', np.array([neck0, n1, skull]))
tip['chest'], skull = N_[0], N_[-1]
for i in range(len(N_) - 1):
    bone(f'neck{i + 1}', N_[i], N_[i + 1], f'neck{i}' if i else 'chest')
bone('head', skull, [0, *mk['nose']], f'neck{len(N_) - 1}')
hinge = np.array([0, *(mk['jawhinge'] * .8 + skull[1:] * .2)])
bone('jaw', hinge, [0, *mk['chin']], 'head')
t0, t2, t3 = (np.array([0, *mk[k]] if len(mk[k]) == 2 else mk[k]) if k in mk else None for k in ('tailbase', 'tailmid', 'tailtip'))
t2 = (t0 + t3) / 2 if t2 is None else t2
T = [t0 * [1, 1, 1] - [0, 0.02 * H, 0.01 * H], (t0 + t2) / 2, t2, (t2 + t3) / 2, t3]
T = CH.get('tail', T)
for i in range(len(T) - 1):
    bone(f'tail{i + 1}', T[i], T[i + 1], f'tail{i}' if i else 'hips')
S = {}
S['shoulder'], S['elbow'], S['wrist'] = middle(sh, .08), middle(mk['elbow']), middle(mk['wrist'])
S['ball'] = middle(mk['forepaw'] * .55 + mk['foreheel'] * .45)
S['toe'] = np.array([S['ball'][0], *mk['forepaw']])
S['hip'], S['knee'], S['hock'] = middle(hp, .08), middle(mk['knee']), middle(mk['hock'], .045)
S['hball'] = middle(mk['hindpaw'] * .5 + mk['hindheel'] * .5)
S['htoe'] = np.array([S['hball'][0], *mk['hindpaw']])
for k in ('shoulder', 'hip'):
    S[k][0] = max(S[k][0], 0.6 * S['elbow' if k == 'shoulder' else 'knee'][0])
for k in ('ball', 'hball', 'toe', 'htoe'):
    S[k][2] = max(S[k][2], 0.02 * H)
wing = all(k in mk for k in ('wingbase', 'wingelbow', 'wingwrist', 'wingtip')) and A['rig'] == 'winged'
for s, g in (('L', 1), ('R', -1)):
    m = lambda k: S[k] * [g, 1, 1]
    for n, h, t, q in (('upperarm', 'shoulder', 'elbow', 'chest'), ('forearm', 'elbow', 'wrist', 'upperarm'), ('paw', 'wrist', 'ball', 'forearm'), ('toe', 'ball', 'toe', 'paw'), ('thigh', 'hip', 'knee', 'hips'), ('shin', 'knee', 'hock', 'thigh'), ('cannon', 'hock', 'hball', 'shin'), ('claw', 'hball', 'htoe', 'cannon')):
        bone(n + s, m(h), m(t), q + (s if q not in ('chest', 'hips') else ''))
    if wing:
        w = [middle(mk[k], .05) * [g, 1, 1] for k in ('wingbase', 'wingelbow', 'wingwrist', 'wingtip')]
        FG = {k: np.array(v) * H * [g, 1, 1] for k, v in A.get('wing', {}).get('fingers', {}).items()}
        for i in range(2 if FG else 3):
            bone(f'wing{i + 1}{s}', w[i], w[i + 1], f'wing{i}{s}' if i else 'chest')
        for k, P in FG.items():                                  # a hand with fingers: the wing can open like a fan
            for i in range(len(P) - 1):
                bone(f'f{k}{i + 1}{s}', P[i], P[i + 1], f'f{k}{i}{s}' if i else f'wing2{s}')

arm = bpy.data.objects.new('rig', bpy.data.armatures.new('rig'))
bpy.context.scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
for n in J:
    e = arm.data.edit_bones.new(n)
    e.head, e.tail = Vector(J[n].tolist()), Vector(tip[n].tolist())
    if e.length < 0.02 * H:
        e.tail = e.head + Vector((0, 0, -0.03 * H))
    if par[n]:
        e.parent = arm.data.edit_bones[par[n]]
bpy.ops.object.mode_set(mode='OBJECT')

# heat diffusion needs one connected surface: weld a copy, solve there, bring the weights back
at_ = me.attributes.get('_part') or me.attributes.get('_PART')
part = np.zeros(len(p), np.float32)
if at_:
    at_.data.foreach_get('value', part)
part = np.round(part).astype(int)
key, inv = np.unique(np.c_[np.round(p / (H * 2e-5)).astype(np.int64), part], axis=0, return_inverse=True)
inv = inv.ravel()
q = np.zeros((len(key), 3))
q[inv] = p
f = np.empty(len(me.polygons) * 3, np.int32)
me.polygons.foreach_get('vertices', f)
f = inv[f].reshape(-1, 3)
wp = key[:, 3]
f = f[wp[f[:, 0]] == 0]                                          # attached parts take no share in the heat
f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])]
wm = bpy.data.meshes.new('weld')
wm.from_pydata(q.tolist(), [], np.unique(np.sort(f, 1), axis=0, return_index=True)[1].size and f.tolist())
wm.validate()
wo = bpy.data.objects.new('weld', wm)
bpy.context.scene.collection.objects.link(wo)
bpy.ops.object.select_all(action='DESELECT')
wo.select_set(True)
arm.select_set(True)
bpy.context.view_layer.objects.active = arm
for b in arm.data.bones:                                         # the fingers move their own shells only, never the flesh
    b.use_deform = not (b.name[0] == 'f' and b.name[2:3].isdigit())
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
for b in arm.data.bones:
    b.use_deform = True
names = list(J)
W = np.zeros((len(q), len(names)))
ix = {g.index: names.index(g.name) for g in wo.vertex_groups}
for v in wm.vertices:
    for g in v.groups:
        W[v.index, ix[g.group]] = g.weight
bare = W.sum(1) < 0.05
A0, B0 = np.stack([J[n] for n in names]), np.stack([tip[n] for n in names])


def dist(x):
    ab = B0 - A0
    t = np.clip(((x[:, None] - A0) * ab).sum(-1) / (ab ** 2).sum(-1), 0, 1)
    return np.linalg.norm(x[:, None] - (A0 + ab * t[..., None]), axis=-1)


if bare.any():                                                   # loose shells the heat never reached follow their nearest bones
    d = dist(q[bare])
    k = 1 / (d + 0.01 * H) ** 6
    W[bare] = k / k.sum(1, keepdims=True)
L_ = [i for i, n in enumerate(names) if n[-1] == 'L']
R_ = [i for i, n in enumerate(names) if n[-1] == 'R']
W[np.ix_(q[:, 0] < -0.02 * H, L_)] = 0                          # a leg never pulls the other side
W[np.ix_(q[:, 0] > 0.02 * H, R_)] = 0
# the lower jaw is what lies below the line from the hinge through the open mouth; everything else on the skull is rigid
hy, hz = hinge[1], hinge[2]
half = (np.array(mk['nose']) + mk['chin']) / 2
line = hz + (q[:, 1] - hy) / (half[0] - hy) * (half[1] - hz)
ss = lambda x: np.clip(x, 0, 1) ** 2 * (3 - 2 * np.clip(x, 0, 1))
face = ss((hy + 0.01 * H - q[:, 1]) / (0.05 * H))
low = ss((line - q[:, 2]) / (0.016 * H) + .5) * face
jaw, head = names.index('jaw'), names.index('head')
W *= (1 - face)[:, None]
W[:, jaw] += low
W[:, head] += face - low
W[:, jaw] *= 1 if A.get('jaw', True) else 0
W[W.sum(1) < 1e-6, head] = 1


def along(P, x):
    """How far along the line of joints P each point lies (0 to the number of bones), and its distance from the line."""
    d = []
    for i in range(len(P) - 1):
        e = P[i + 1] - P[i]
        t = np.clip((x - P[i]) @ e / (e @ e), 0, 1)
        d.append((np.linalg.norm(x - P[i] - t[:, None] * e, axis=1), i + t))
    d = np.array(d)
    j = d[:, 0].argmin(0)
    return d[j, 1, np.arange(len(x))], d[j, 0, np.arange(len(x))]


def wing_share(kind, x, s):
    """Weights of one shell of a fingered wing: a finger bends at its knuckle, a skin is shared by the two edges it hangs between."""
    K, g = A['wing'], np.array([1 if s == 'L' else -1, 1, 1])
    G = np.zeros((len(x), len(names)))
    if kind in names or kind + s in names:
        G[:, names.index(kind + s if kind + s in names else kind)] = 1
        return G

    def edge(k):
        P = np.array(K['arm'] if k == 'arm' else K['fingers'][k]) * H * g
        u, d = along(P, x)
        E = np.zeros_like(G)
        if k == 'arm':
            at = np.arange(len(P))
            for n, v in (('wing2' + s, [1, 1, .5, 0, 0]), ('wing1' + s, [0, 0, .5, .55, 0]), ('chest', [0, 0, 0, .45, 1])):
                E[:, names.index(n)] = np.interp(u, at, v)
        else:
            m = ss((u - 1) / .5 + .5)
            E[:, names.index(f'f{k}1{s}')], E[:, names.index(f'f{k}2{s}')] = 1 - m, m
        return E, d
    e = [edge(k) for k in kind.split('-')]
    if len(e) == 1:
        return e[0][0]
    u = (e[0][1] / np.maximum(e[0][1] + e[1][1], 1e-9))[:, None]
    return e[0][0] * (1 - u) + e[1][0] * u


pf = os.path.splitext(a.model)[0] + '-parts.json'
if wp.any():                                                     # a part moves as one piece with the skin at its foot, or with the bone the asset names
    body, seen = np.nonzero(wp == 0)[0], {}
    for i, x in enumerate(json.load(open(pf)), 1):
        if x.get('bones') and 'wing' in A:
            k = seen.get('wing', 0)
            seen['wing'] = k + 1                                 # shells come in pairs, left then right
            W[wp == i] = wing_share(A['wing']['parts'][k // 2], q[wp == i], 'LR'[k % 2])
            continue
        if x.get('bones'):                                       # a wing skin is shared by the bones it names, by distance
            k = [names.index(n) for n in x['bones']]
            d = 1 / (dist(q[wp == i])[:, k] + 0.012 * H) ** 4
            g = np.zeros((len(d), len(names)))
            g[:, k] = d / d.sum(1, keepdims=True)
            W[wp == i] = g
            continue
        W[wp == i] = np.eye(len(names))[names.index(x['bone'])] if x['bone'] else W[body[np.argmin(((q[body] - x['foot']) ** 2).sum(1))]]
np.put_along_axis(W, np.argsort(-W, 1)[:, 4:], 0, 1)
W /= W.sum(1, keepdims=True)
W[W < 0.01] = 0
W /= W.sum(1, keepdims=True)
bpy.data.objects.remove(wo)
X = W[inv]
ob.parent = arm
for i, n in enumerate(names):
    g = ob.vertex_groups.new(name=n)
    w = np.round(X[:, i] * 255).astype(int)
    for v in np.unique(w[w > 0]):
        g.add(np.nonzero(w == v)[0].tolist(), v / 255, 'REPLACE')
# generated fangs are often fused across the open mouth: cut what ties the two jaws together in front of the cheeks
t_ = np.empty(len(me.polygons) * 3, np.int32)
me.polygons.foreach_get('vertices', t_)
jw = X[:, jaw][t_.reshape(-1, 3)]
tied = (np.ptp(jw, axis=1) > 0.35) & (p[t_.reshape(-1, 3)][:, :, 1].max(1) < hy - 0.45 * (hy - half[0]))
if tied.any():
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.faces[i] for i in np.nonzero(tied)[0]], context='FACES_ONLY')
    bm.to_mesh(me)
    bm.free()
ob.modifiers.new('rig', 'ARMATURE').object = arm
bpy.ops.export_scene.gltf(filepath=os.path.abspath(a.out), export_format='GLB', export_yup=True, export_animations=False, export_image_format='JPEG', export_jpeg_quality=88)
print('@@' + json.dumps({'bones': len(names), 'weighted_by_distance': int(bare.sum()), 'of': len(q), 'jaw_ties_cut': int(tied.sum()), 'megabytes': round(os.path.getsize(a.out) / 1e6, 2)}))
