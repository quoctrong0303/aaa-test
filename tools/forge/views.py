"""Renders a model from every side for the review: front, left, back, three-quarter, head, and solid-black outlines.

    blender -b --factory-startup -P views.py -- --model a.glb --out dir [--views front,left] [--px 480] [--head y,z,r]

The model faces -Y. The camera is orthographic with one scale for all views, so pictures can be laid over the concept sheet.
"""
import argparse
import json
import os
import sys

import bpy
import numpy as np
from mathutils import Vector

ap = argparse.ArgumentParser()
ap.add_argument('--model', required=True)
ap.add_argument('--out', required=True)
ap.add_argument('--views', default='front,left,back,quarter,head')
ap.add_argument('--px', type=int, default=480)
ap.add_argument('--samples', type=int, default=6)
ap.add_argument('--head', default='')
ap.add_argument('--refs', default='')
ap.add_argument('--clay', action='store_true')
a = ap.parse_args(sys.argv[sys.argv.index('--') + 1:])
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
bpy.ops.import_scene.gltf(filepath=os.path.abspath(a.model))
sc = bpy.context.scene
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
P, tris = [], 0
for o in list(bpy.data.objects):
    if o.type != 'MESH' or o.name.startswith('Icosphere'):       # the importer's bone shapes are not part of the model
        if o.type == 'MESH':
            o.hide_render = True
        continue
    me = o.evaluated_get(dg).to_mesh()
    x = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get('co', x)
    m = np.array(o.matrix_world)
    P.append(x.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3])
    me.calc_loop_triangles()
    tris += len(me.loop_triangles)
P = np.concatenate(P)
lo, hi = P.min(0), P.max(0)
c, H, R = (lo + hi) / 2, hi[2] - lo[2], float((hi - lo).max())
if a.head:                                                       # [x,] y, z and radius as fractions of width, length and height
    *fx, fy, fz, fr = (float(v) for v in a.head.split(','))
    hx, hy, hz, hr = (lo[0] + fx[0] * (hi[0] - lo[0]) if fx else c[0]), lo[1] + fy * (hi[1] - lo[1]), lo[2] + fz * H, fr * H
else:                                                            # the head is what stands highest in the front fifth of the model
    s = P[P[:, 1] < lo[1] + (hi[1] - lo[1]) * (0.22 if hi[1] - lo[1] > 0.6 * H else 1)]
    top = s[s[:, 2] > s[:, 2].max() - 0.17 * H]
    hx, hy, hz, hr = *((top.min(0) + top.max(0)) / 2), max(0.10 * H, float(np.ptp(top[:, 0])) * 0.55)
sc.render.engine = 'CYCLES'
sc.cycles.samples, sc.cycles.use_denoising, sc.cycles.max_bounces = a.samples, True, 2
sc.render.resolution_x = sc.render.resolution_y = a.px
sc.render.film_transparent = True
sc.render.image_settings.color_mode = 'RGBA'
sc.view_settings.view_transform = 'Standard'                     # flat and honest: the concept sheet has no film look either
w = bpy.data.worlds.new('w')
sc.world = w
bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
bg.inputs[0].default_value, bg.inputs[1].default_value = (0.92, 0.95, 1, 1), 0.85
cam = bpy.data.objects.new('c', bpy.data.cameras.new('c'))
sc.collection.objects.link(cam)
sc.camera = cam
cam.data.type = 'ORTHO'
sun = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN'))
sun.data.energy, sun.data.angle = 2.6, 0.3
sc.collection.objects.link(sun)
if a.clay:
    m = bpy.data.materials.new('clay')
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value, b.inputs['Roughness'].default_value = (0.42, 0.42, 0.42, 1), 0.7
    bpy.context.view_layer.material_override = m
os.makedirs(a.out, exist_ok=True)
SIDE = {'front': 0, 'left': 90, 'back': 180, 'right': -90, 'quarter': -38, 'head': -30, 'headfront': 0, 'headside': 90}
info = {'overlap': {}, 'triangles': tris, 'size': [round(float(k), 3) for k in hi - lo], 'views': {}}
for v in a.views.split(','):
    t = np.radians(SIDE[v])
    d = Vector((np.sin(t), -np.cos(t), 0.22 if v == 'quarter' else 0.06 if v == 'head' else 0)).normalized()
    at, s = (Vector((hx, hy, hz)), hr * 2.1) if v.startswith('head') else (Vector(c.tolist()), R * 1.06)
    cam.location, cam.data.ortho_scale = at + d * R * 3, s
    cam.data.clip_end = R * 10
    cam.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
    sun.rotation_euler = (d + Vector((-0.5 * np.cos(t), -0.5 * np.sin(t), 0.7))).to_track_quat('Z', 'Y').to_euler()
    sc.render.filepath = os.path.join(os.path.abspath(a.out), v + '.png')
    bpy.ops.render.render(write_still=True)
    info['views'][v] = sc.render.filepath
    ref = os.path.join(a.refs, v + '.png')
    if a.refs and os.path.exists(ref):                           # outlines laid over each other, each scaled to its own height
        L = []
        for f in (sc.render.filepath, ref):
            im = bpy.data.images.load(os.path.abspath(f))
            x = np.empty(im.size[0] * im.size[1] * 4, np.float32)
            im.pixels.foreach_get(x)
            m = x.reshape(im.size[1], im.size[0], 4)[..., 3] > 0.5
            r, k = np.nonzero(m.any(1))[0], np.nonzero(m.any(0))[0]
            m = m[r[0]:r[-1] + 1, k[0]:k[-1] + 1]
            z = 300 / m.shape[0]
            u, w_ = (np.arange(300) / z).astype(int), (np.arange(900) - 450) / z + m.shape[1] / 2
            g = m[u.clip(0, m.shape[0] - 1)][:, w_.astype(int).clip(0, m.shape[1] - 1)] & (w_ >= 0) & (w_ < m.shape[1])
            L.append(g)
        best = max(range(-120, 121, 3), key=lambda s: (np.roll(L[0], s, 1) & L[1]).sum())    # a longer tail or arm must not push the two out of line
        L[0] = np.roll(L[0], best, 1)
        iou = lambda k: round(float((L[0][k:] & L[1][k:]).sum() / (L[0][k:] | L[1][k:]).sum()), 3)
        info['overlap'][v] = iou(0)
        info['overlap'][v + '_above_the_legs'] = iou(135)        # a sheet often draws near and far legs apart; that is stance, not shape
print('@@' + json.dumps(info), flush=True)
