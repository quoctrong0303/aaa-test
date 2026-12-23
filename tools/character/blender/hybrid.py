"""Hybrid engine: an external GLB (Tripo, Meshy, a scan...) goes in, a cleaned, scaled, rigged and
animated character comes out.

Expects one standing humanoid with its arms clear of the body. The joints are measured from the
mesh; if it does not look like that, the job fails with the reason instead of guessing.
"""
import argparse
import json
import os
import sys
import time
import traceback

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Matrix  # noqa: E402

T0 = time.time()
STAGES = ['import', 'refine', 'uv', 'rig', 'animation', 'export', 'validate']


def say(stage, k=1.0, **more):
    print('@@' + json.dumps({'stage': stage, 'progress': round((STAGES.index(stage) + k) / len(STAGES), 3), 'seconds': round(time.time() - T0, 1), **more}), flush=True)


class NotHumanoid(Exception):
    pass


def coords(me):
    a = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get('co', a)
    return a.reshape(-1, 3)


def measure(p, H):
    """Joint positions from slices of the silhouette. p is centred, feet on 0, facing -Y."""
    def at(z, h=0.012):
        return p[np.abs(p[:, 2] - z * H) < h * H]

    def middle(z, h):
        """Width of the solid run through the centre line, or None where there is a gap (between the legs)."""
        x = np.sort(at(z, h)[:, 0])
        if len(x) < 8:
            return None
        cut = np.nonzero(np.diff(x) > 0.012 * H)[0]
        for a in np.split(x, cut + 1):
            if a[0] < 0 < a[-1]:
                return a[-1] - a[0]
        return None
    gaps = [z for z in np.arange(0.08, 0.56, 0.01) if middle(z, 0.012) is None]
    split = gaps[-1] + 0.01 if len(gaps) > 5 else 0

    def arms_apart(z):
        x = np.sort(at(z, 0.012)[:, 0]) / H
        c = np.nonzero(np.diff(x) > 0.012)[0]
        r = [(a[0], a[-1]) for a in np.split(x, c + 1) if len(a) > 4]
        return any(b < -0.05 for _, b in r) and any(a > 0.05 for a, _ in r)
    pit = max([z for z in np.arange(0.36, 0.77, 0.01) if arms_apart(z)], default=0.70)
    zs = np.arange(pit + 0.05, 0.92, 0.005)                      # the neck is the narrowest place above the armpits
    ws = np.array([middle(z, 0.006) or 9 for z in zs])
    ws = np.median(np.lib.stride_tricks.sliding_window_view(np.pad(ws, 4, mode='edge'), 9), axis=1)    # one torn slice must not decide it
    k = int(np.argmin(ws))
    neck = zs[k] if 3 < k < len(zs) - 4 else 0.84               # a hood or long hair can hide the neck
    usual = min(neck * (0.56 - max(0.84 - neck, 0) * 0.6), 0.47)  # big heads come with short legs
    crotch = split if split > usual * 0.8 else usual             # a skirt or coat can hide the split
    arms = {}
    for sgn in (1, -1):
        q = p * np.array([sgn, 1, 1])
        far = q[q[:, 0] > np.quantile(q[:, 0], 0.9995) - 0.012 * H]
        tip = far.mean(0)
        S = np.array([0.108 * H * (0.6 + 0.4 * neck / 0.84), 0, (neck - 0.040) * H])
        if tip[0] < 0.17 * H:
            raise NotHumanoid('The arms are too close to the body to rig. Use a model in an A-pose or T-pose.')
        d = tip - S
        n = np.linalg.norm(d)
        if not 0.16 * H < n < 0.55 * H:
            raise NotHumanoid('The arm length does not look human, so the joints cannot be placed.')
        arms[sgn] = (S, d / n, n)
    S = arms[1][0]
    d = arms[1][1] + arms[-1][1]
    d[1] *= 0.5
    d /= np.linalg.norm(d)
    return crotch, neck, S, d, (arms[1][2] + arms[-1][2]) / 2


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--prompt', default='')
    ap.add_argument('--model', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--height', type=float, default=0, help='metres; 0 takes it from the prompt')
    ap.add_argument('--quality', type=float, default=1.0)
    a = ap.parse_args(sys.argv[sys.argv.index('--') + 1:])
    import anim
    import qa
    import rigging
    import weapons
    import materials
    from anatomy import Plan
    from build import assemble, unwrap
    from sdf import F, smoothstep as ss, v
    from spec import parse
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    spec = parse(a.prompt)
    if a.height:
        spec['body']['height'] = a.height
    if not a.prompt or not any(w in a.prompt.lower() for k in ('sword', 'katana', 'staff', 'dagger', 'blade') for w in (k,)):
        spec['weapon']['kind'] = 'none'                          # external models usually carry their own look; only add what was asked for
    json.dump(spec, open(os.path.join(a.out, 'spec.json'), 'w'), indent=1)
    bpy.ops.import_scene.gltf(filepath=a.model)
    meshes = [o for o in bpy.data.objects if o.type == 'MESH' and len(o.data.polygons)]
    meshes = [o for o in meshes if not o.name.startswith('Icosphere')]
    if not meshes:
        raise NotHumanoid('The file contains no mesh.')
    for o in meshes:                                             # flatten transforms, drop any old rig
        m = o.matrix_world.copy()
        o.modifiers.clear()
        o.vertex_groups.clear()
        if o.data.shape_keys:
            o.shape_key_clear()
        o.data = o.data.copy()
        o.parent = None
        o.matrix_world = Matrix()
        o.data.transform(m)
    for o in list(bpy.data.objects):
        if o not in meshes:
            bpy.data.objects.remove(o)
    say('import')
    allp = np.concatenate([coords(o.data) for o in meshes])
    lo, hi = np.quantile(allp, 0.0002, 0), np.quantile(allp, 0.9998, 0)
    if hi[2] - lo[2] < 0.8 * (hi[0] - lo[0]):
        raise NotHumanoid('The model is wider than it is tall. A standing figure is needed.')
    H = 1.78
    s = H / (hi[2] - lo[2])
    c = np.median(allp[allp[:, 2] > hi[2] - 0.12 * (hi[2] - lo[2])], 0)
    X = Matrix.Scale(s, 4) @ Matrix.Translation((-c[0], -(lo[1] + hi[1]) / 2 if hi[1] - lo[1] < 0.35 / s else -c[1], -lo[2]))
    total = sum(len(o.data.polygons) for o in meshes)
    target = int(60000 * a.quality)
    before = total
    for i, o in enumerate(meshes):
        o.data.transform(X)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.select_all(action='DESELECT')
        o.select_set(True)
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.mesh.remove_doubles(threshold=0.00005, use_sharp_edge_from_normals=False)
        bpy.ops.mesh.delete_loose()
        bpy.ops.object.mode_set(mode='OBJECT')
        if total > target:
            m = o.modifiers.new('d', 'DECIMATE')
            m.ratio = target / total
            bpy.ops.object.modifier_apply(modifier='d')
        o.data.polygons.foreach_set('use_smooth', np.ones(len(o.data.polygons), bool))
        if not o.data.uv_layers:
            o.data.uv_layers.new(name='UVMap')
            o['own_uv'] = False
            unwrap(o, 1.0)
        if not o.data.color_attributes:
            ca = o.data.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
            ca.data.foreach_set('color', np.ones(len(o.data.vertices) * 4, np.float32))
            o.data.color_attributes.active_color = ca
        if not o.data.materials:
            m = bpy.data.materials.new('body')
            m.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.7
            o.data.materials.append(m)
        say('refine', (i + 1) / len(meshes))
    say('uv')
    P = Plan(spec)
    p = np.concatenate([coords(o.data) for o in meshes])
    crotch, neck, S, d, reach = measure(p, H)
    up, fo = reach * 0.385, reach * 0.345
    P.S, P.arm_dir = v(*S), v(*d)
    P.hand_fwd = v(0, -1, 0) - P.arm_dir * float(-P.arm_dir[1])
    P.hand_fwd /= np.linalg.norm(P.hand_fwd)
    P.hand_out = np.cross(P.arm_dir, P.hand_fwd) * -1
    if P.hand_out[2] < 0:
        P.hand_out = -P.hand_out
    P.E, P.W = P.S + P.arm_dir * up, P.S + P.arm_dir * (up + fo)
    hip = min(crotch + 0.045, 0.56) * H
    say('uv', 1, joints={'crotch': round(float(crotch), 3), 'neck': round(float(neck), 3), 'arm': round(float(reach / H), 3)})
    J = {'hips': v(0, 0, hip), 'spine': v(0, 0, hip + (neck * H - hip) * 0.24), 'chest': v(0, 0, hip + (neck * H - hip) * 0.55), 'neck': v(0, 0, neck * H - 0.015), 'head': v(0, 0, neck * H + 0.045),
         'upperL': P.S, 'foreL': P.E, 'handL': P.W}
    low = p[(np.abs(p[:, 2] - 0.10 * H) < 0.02 * H) & (p[:, 0] > 0.0)]
    fx = float(np.clip(np.median(low[:, 0]), 0.05, 0.16)) if len(low) else 0.092
    J['thighL'], J['shinL'], J['footL'] = v(0.052 * H, 0, hip - 0.025), v((0.052 * H + fx) / 2, 0, hip * 0.525), v(fx, 0, min(0.048 * H, hip * 0.18))
    for n in list(J):
        if n.endswith('L'):
            J[n[:-1] + 'R'] = J[n] * v(-1, 1, 1)
    P.J, P.fingers = J, {}
    # the analytic weights are written for the standard body: map this one's landmarks on to it
    zs = [0, J['footL'][2], J['shinL'][2], hip, J['spine'][2], J['chest'][2], J['neck'][2], J['head'][2], H]
    zt = [0, 0.085, 0.505, 0.98, 1.10, 1.25, 1.475, 1.565, 1.80]
    import types
    W = types.SimpleNamespace(S=P.S, E=P.E, W=P.W, arm_dir=P.arm_dir, hand_out=P.hand_out, J=J)

    # something carried beside a leg shows as empty space between the two, slice after slice
    carried = {}
    for m in (1, -1):
        mids, zz = [], np.arange(0.03 * H, P.W[2] - 0.05 * H, 0.02 * H)
        for z in zz:
            x = np.sort(p[(np.abs(p[:, 2] - z) < 0.01 * H) & (np.abs(p[:, 1] - P.W[1]) < 0.16), 0] * m)
            x = x[x > 0]
            if len(x) < 6:
                continue
            d = np.diff(x)
            mid = (x[1:] + x[:-1]) / 2
            ok = (d > 0.018 * H) & (mid > fx + 0.02 * H) & (mid < P.W[0] + 0.03 * H)
            if ok.any():
                mids.append(mid[ok][np.argmax(d[ok])])
        if len(mids) >= max(3, 0.35 * len(zz)):
            carried[m] = float(np.median(mids))
    say('uv', 1, carried={('L' if m > 0 else 'R'): round(c / H, 3) for m, c in carried.items()})

    def weigh(q):
        w = rigging.body_weights(W, np.stack([np.clip(q[:, 0], -0.05, 0.05), q[:, 1], np.interp(q[:, 2], zs, zt).astype(F)], 1))
        w[:, [rigging.ID[l + s] for l in ('upper', 'fore', 'hand') for s in 'LR']] = 0    # x is clamped above, so only torso and legs are read here
        w2 = rigging.body_weights(W, q)                          # arm share uses true positions
        limb = [rigging.ID[l + s] for l in ('upper', 'fore', 'hand') for s in 'LR']
        side = np.abs(q)
        rise = (side - P.S * v(1, 0, 1)) @ P.hand_out
        near = ss(0.20, 0.10, rise) * ss(neck * H + 0.05, neck * H - 0.02, q[:, 2])   # hoods and big heads reach out over the arms
        w2[:, limb] *= near[:, None]
        held = np.zeros(len(q), F)
        for m, cut in carried.items():
            held += ss(cut - 0.01 * H, cut + 0.01 * H, q[:, 0] * m) * ss(P.W[2] + 0.02, P.W[2] - 0.06, q[:, 2]) * ss(0.18, 0.13, np.abs(q[:, 1] - P.W[1]))
        w2[:, limb] *= (1 - held)[:, None]                       # something carried beside the leg goes with the hand
        for s, on in (('L', q[:, 0] > 0), ('R', q[:, 0] <= 0)):
            w2[:, rigging.ID['hand' + s]] += held * on
        a = w2[:, limb].sum(1, keepdims=True)
        rest = [i for i in range(len(rigging.BONES)) if i not in limb]
        body = w[:, rest] / np.maximum(w[:, rest].sum(1, keepdims=True), 1e-6)
        out = np.zeros_like(w)
        out[:, limb], out[:, rest] = w2[:, limb], body * (1 - a)
        return rigging.limit(out)
    built = [(o.data.materials[0].name, o, weigh(coords(o.data))) for o in meshes]
    if spec['weapon']['kind'] != 'none':
        P.hand_s = 1.0
        groups = {}
        for q in weapons.build_weapons(P, spec):
            groups.setdefault(q.mat, []).append(q)
        for name, qs in groups.items():
            ob, w = assemble(qs, 'weapon_' + name, materials.make(name, spec), P)
            unwrap(ob, materials.TILE.get(name, 1.0))
            built.append(('weapon_' + name, ob, rigging.limit(w)))
        cc, _, _ = weapons.frame(P)
        J['weaponL'], J['weaponR'] = cc, cc * v(-1, 1, 1)
    used = {b for _, _, w in built for b, m in zip(rigging.BONES, w.max(0)) if m > 0} | set(rigging.BODY) | {l + s for s in 'LR' for l in rigging.LIMB}
    arm = rigging.build_armature(P, used)
    for name, ob, w in built:
        rigging.bind(ob, arm, w)
    say('rig')
    info = anim.build(P, spec, arm, lambda k: say('animation', k))
    arm.scale = (spec['body']['height'] / H,) * 3
    glb = os.path.join(a.out, 'character.glb')
    from build import export
    export(glb)
    say('export')
    rep = qa.report(built, arm, info, glb, rigging.BONES)
    rep['stats'].update(height_m=spec['body']['height'], source_triangles=before)
    rep['seconds'] = round(time.time() - T0, 1)
    json.dump(rep, open(os.path.join(a.out, 'report.json'), 'w'), indent=1)
    say('validate', report=rep)


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        traceback.print_exc()
        print('@@' + json.dumps({'error': str(e) if isinstance(e, NotHumanoid) else f'{type(e).__name__}: {e}'}), flush=True)
        sys.exit(2)
