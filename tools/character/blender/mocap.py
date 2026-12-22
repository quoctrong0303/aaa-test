"""Turns Mixamo FBX files into the game's compact motion file.

    blender -b --factory-startup -P mocap.py -- --src <folder with .fbx> --out src/assets/moves.json
    blender -b --factory-startup -P mocap.py -- --fake <folder>      (writes a test FBX with Mixamo bone names)

Each file name becomes the clip name (light1.fbx -> light1). Stored per frame: the hips' offset in
hip heights, and every bone's turn away from the T-pose, in the game's axes (Y up, facing +Z).
"""
import argparse
import base64
import glob
import json
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector

BONES = {'hips': 'Hips', 'spine': 'Spine', 'chest': 'Spine2', 'neck': 'Neck', 'head': 'Head',
         'upperR': 'RightArm', 'foreR': 'RightForeArm', 'handR': 'RightHand', 'thighR': 'RightUpLeg', 'shinR': 'RightLeg', 'footR': 'RightFoot',
         'upperL': 'LeftArm', 'foreL': 'LeftForeArm', 'handL': 'LeftHand', 'thighL': 'LeftUpLeg', 'shinL': 'LeftLeg', 'footL': 'LeftFoot'}
FPS = 30
C = Matrix(((1, 0, 0), (0, 0, 1), (0, -1, 0)))                    # Blender (facing -Y, Z up) -> game (facing +Z, Y up)


def clear():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete()
    for a in list(bpy.data.actions):
        bpy.data.actions.remove(a)


def convert(path):
    clear()
    bpy.ops.import_scene.fbx(filepath=path, automatic_bone_orientation=False)
    arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    strip = {b.name.split(':')[-1]: b.name for b in arm.data.bones}
    lack = [m for m in BONES.values() if m not in strip]
    if lack:
        raise SystemExit(f'{path}: not a Mixamo skeleton, missing {lack}')
    act = arm.animation_data.action
    f0, f1 = act.frame_range
    sc = bpy.context.scene
    src = sc.render.fps / sc.render.fps_base
    n = max(2, int(round((f1 - f0) / src * FPS)) + 1)
    rot = lambda m: (C @ m.to_3x3().normalized() @ C.transposed()).to_quaternion()
    W = arm.matrix_world.copy()
    rest = {g: W @ arm.data.bones[strip[m]].matrix_local for g, m in BONES.items()}
    inv = {g: rot(r).inverted() for g, r in rest.items()}
    foot = (C @ rest['footL'].translation).y
    base = C @ rest['hips'].translation
    H = base.y - foot
    # the rest pose may not be a clean T: measure where the limbs really point in it
    fix = {}
    for s, x in (('R', -1), ('L', 1)):
        for a, b in (('upper', 'fore'), ('fore', 'hand')):
            d = (C @ (rest[b + s].translation - rest[a + s].translation)).normalized()
            fix[a + s] = Vector((x, 0, 0)).rotation_difference(d)
        fix['hand' + s] = fix['fore' + s]
        for a, b in (('thigh', 'shin'), ('shin', 'foot')):
            d = (C @ (rest[b + s].translation - rest[a + s].translation)).normalized()
            fix[a + s] = Vector((0, -1, 0)).rotation_difference(d)
    Q, P = np.zeros((n, len(BONES), 4)), np.zeros((n, 3))
    for i in range(n):
        f = min(f0 + i * src / FPS, f1)
        sc.frame_set(int(f), subframe=f - int(f))
        for j, (g, m) in enumerate(BONES.items()):
            pm = arm.matrix_world @ arm.pose.bones[strip[m]].matrix
            q = rot(pm) @ inv[g] @ fix.get(g, Quaternion())
            Q[i, j] = (q.x, q.y, q.z, q.w)
            if g == 'hips':
                P[i] = ((C @ pm.translation) - base) / H
    for i in range(1, n):
        Q[i] *= np.where((Q[i] * Q[i - 1]).sum(1, keepdims=True) < 0, -1, 1)
    b64 = lambda a, k: base64.b64encode(np.clip(np.round(a * k), -32767, 32767).astype('<i2').tobytes()).decode()
    return {'n': n, 'fps': FPS, 'q': b64(Q, 32767), 'p': b64(P, 4096)}


def fake(folder):
    """A 1.8 m T-posed skeleton that chops: the right arm goes overhead and comes down in front; the hips sink and step forward."""
    clear()
    J = {'Hips': (0, 0, 1.0), 'Spine': (0, 0, 1.1), 'Spine1': (0, 0, 1.2), 'Spine2': (0, 0, 1.3), 'Neck': (0, 0, 1.5), 'Head': (0, 0, 1.6)}
    par = {'Spine': 'Hips', 'Spine1': 'Spine', 'Spine2': 'Spine1', 'Neck': 'Spine2', 'Head': 'Neck'}
    for s, x in (('Left', 1), ('Right', -1)):
        J.update({s + 'Arm': (.18 * x, 0, 1.45), s + 'ForeArm': (.46 * x, 0, 1.45), s + 'Hand': (.72 * x, 0, 1.45), s + 'UpLeg': (.1 * x, 0, .95), s + 'Leg': (.1 * x, 0, .52), s + 'Foot': (.1 * x, 0, .09)})
        par.update({s + 'Arm': 'Spine2', s + 'ForeArm': s + 'Arm', s + 'Hand': s + 'ForeArm', s + 'UpLeg': 'Hips', s + 'Leg': s + 'UpLeg', s + 'Foot': s + 'Leg'})
    a = bpy.data.armatures.new('Armature')
    o = bpy.data.objects.new('Armature', a)
    bpy.context.scene.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode='EDIT')
    for b, p in J.items():
        e = a.edit_bones.new('mixamorig:' + b)
        e.head = p
        kid = next((J[k] for k, v in par.items() if v == b and k not in ('LeftArm', 'RightArm', 'LeftUpLeg', 'RightUpLeg')), None)
        side = 1 if 'Left' in b else -1
        e.tail = kid or (Vector(p) + (Vector((.12 * side, 0, 0)) if 'Hand' in b else Vector((0, -.12, -.03)) if 'Foot' in b else Vector((0, 0, .1))))
        if b in par:
            e.parent = a.edit_bones['mixamorig:' + par[b]]
    bpy.ops.object.mode_set(mode='POSE')
    bpy.context.scene.render.fps = 30

    def turn(b, axis, deg, f):                                    # rotation about a world axis, keyed on the bone
        pb = o.pose.bones['mixamorig:' + b]
        pb.rotation_mode = 'QUATERNION'
        m = pb.bone.matrix_local.to_3x3()
        pb.rotation_quaternion = (m.inverted() @ Matrix.Rotation(np.radians(deg), 3, axis) @ m).to_quaternion()
        pb.keyframe_insert('rotation_quaternion', frame=f)
    for f, up, sink, step in ((0, 0, 0, 0), (12, 80, 0, 0), (18, -10, -.12, .5), (30, -10, -.12, .5)):
        # T-pose right arm points to -X; first swing it forward (-Y) about Z, then lift about X
        pb = o.pose.bones['mixamorig:RightArm']
        pb.rotation_mode = 'QUATERNION'
        m = pb.bone.matrix_local.to_3x3()
        R = Matrix.Rotation(np.radians(-up), 3, 'X') @ Matrix.Rotation(np.radians(90 if f else 0), 3, 'Z')
        pb.rotation_quaternion = (m.inverted() @ R @ m).to_quaternion()
        pb.keyframe_insert('rotation_quaternion', frame=f)
        h = o.pose.bones['mixamorig:Hips']
        h.location = h.bone.matrix_local.to_3x3().inverted() @ Vector((0, -step, sink))
        h.keyframe_insert('location', frame=f)
        turn('LeftUpLeg', 'X', -40 if step else 0, f)
        turn('LeftLeg', 'X', 40 if step else 0, f)
    bpy.ops.object.mode_set(mode='OBJECT')
    os.makedirs(folder, exist_ok=True)
    bpy.ops.export_scene.fbx(filepath=os.path.join(folder, 'light1.fbx'), object_types={'ARMATURE'}, add_leaf_bones=False, bake_anim=True)


ap = argparse.ArgumentParser()
ap.add_argument('--src')
ap.add_argument('--out')
ap.add_argument('--fake')
a = ap.parse_args(sys.argv[sys.argv.index('--') + 1:])
if a.fake:
    fake(a.fake)
else:
    clips = {}
    for f in sorted(glob.glob(os.path.join(a.src, '*.fbx'))):
        k = os.path.splitext(os.path.basename(f))[0]
        clips[k] = convert(f)
        print('@@', k, clips[k]['n'], 'frames', flush=True)
    json.dump({'bones': list(BONES), 'clips': clips}, open(a.out, 'w'))
    print('@@ wrote', a.out, round(os.path.getsize(a.out) / 1024), 'KB')
