"""The modeller's mirror: sheet, model and both outlines side by side, all views in a few seconds (Workbench, no shading tricks).

    blender -b --factory-startup -P compare.py -- --model a.glb --refs dir --out board.png [--views left,front,back] [--px 620] [--look texture|clay|paint]
    ... --close y,z,size[,degrees]   a close-up instead, in body heights (0 degrees = from the front, 90 = the creature's left side)

In the outline picture grey is shared, red is missing on the model, blue is too much. Print-out: share of the outline area in common.
"""
import argparse
import json
import os
import sys

import bpy
import numpy as np
from mathutils import Vector

ap = argparse.ArgumentParser()
for k in ('model', 'out'):
    ap.add_argument('--' + k, required=True)
ap.add_argument('--refs', default='')
ap.add_argument('--views', default='left,front,back')
ap.add_argument('--px', type=int, default=620)
ap.add_argument('--look', default='texture')
ap.add_argument('--close', action='append', default=[])
a = ap.parse_args(sys.argv[sys.argv.index('--') + 1:])
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
bpy.ops.import_scene.gltf(filepath=os.path.abspath(a.model))
sc, P = bpy.context.scene, []
bpy.context.view_layer.update()
for o in bpy.data.objects:
    if o.type == 'MESH' and not o.name.startswith('Icosphere'):
        x = np.empty(len(o.data.vertices) * 3, np.float32)
        o.data.vertices.foreach_get('co', x)
        m = np.array(o.matrix_world)
        P.append(x.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3])
    elif o.type == 'MESH':
        o.hide_render = True
P = np.concatenate(P)
for m in bpy.data.materials:                                     # Workbench shows the active picture: that must be the colour
    if m.node_tree:
        b = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        k = b and b.inputs['Base Color'].links
        while k and k[0].from_node.type != 'TEX_IMAGE':
            k = next((i.links for i in k[0].from_node.inputs if i.links), None)
        if k:
            m.node_tree.nodes.active = k[0].from_node
lo, hi = P.min(0), P.max(0)
H, c = hi[2] - lo[2], (lo + hi) / 2
sc.render.engine = 'BLENDER_WORKBENCH'
sh = sc.display.shading
sh.light, sh.color_type = 'STUDIO', 'TEXTURE' if a.look == 'texture' else 'SINGLE'
sh.single_color = (.55, .55, .55)
sh.show_cavity, sh.cavity_type = a.look != 'paint', 'BOTH'
if a.look == 'paint':                                             # the colour map alone, no light
    sh.light, sh.color_type = 'FLAT', 'TEXTURE'
sc.render.film_transparent = True
sc.render.image_settings.color_mode = 'RGBA'
sc.view_settings.view_transform = 'Standard'
cam = bpy.data.objects.new('c', bpy.data.cameras.new('c'))
sc.collection.objects.link(cam)
sc.camera, cam.data.type, cam.data.clip_end = cam, 'ORTHO', 60 * H
tmp = os.path.splitext(os.path.abspath(a.out))[0] + '-tmp.png'


def shot(deg, at, size, w, h, up=0.0):
    t = np.radians(deg)
    d = Vector((np.sin(t), -np.cos(t), up)).normalized()
    cam.location, cam.rotation_euler = Vector([float(v) for v in at]) + d * 12 * H, d.to_track_quat('Z', 'Y').to_euler()
    sc.render.resolution_x, sc.render.resolution_y = w, h
    cam.data.ortho_scale = size * max(w, h) / h
    sc.render.filepath = tmp
    bpy.ops.render.render(write_still=True)
    return load(tmp)


def load(f):
    i = bpy.data.images.load(os.path.abspath(f))
    x = np.empty(i.size[0] * i.size[1] * 4, np.float32)
    i.pixels.foreach_get(x)
    x = x.reshape(i.size[1], i.size[0], 4).copy()
    bpy.data.images.remove(i)
    return x


over = lambda x: x[..., :3] * x[..., 3:] + .70 * (1 - x[..., 3:])
rows, info = [], {}
if a.close:
    r = []
    for q in a.close:
        y, z, s, *g = (float(v) for v in q.split(','))
        g = g[0] if g else 90
        r.append(over(shot(g, (c[0], c[1] + y * H, lo[2] + z * H), s * H, a.px, a.px)))
    rows.append(r)
for v in ([] if a.close else a.views.split(',')):
    ax, deg = {'left': (1, 90), 'front': (0, 0), 'back': (0, 180), 'right': (1, -90), 'quarter': (0, -38), 'top': (1, 90)}[v]
    h = a.px
    f = os.path.join(a.refs, v + '.png')
    w = int(h * (1.36 if ax == 1 or v == 'quarter' else .92))
    m = shot(deg, c, H * 1.04, w, h, .22 if v == 'quarter' else 0)
    if not (a.refs and os.path.exists(f)):
        rows.append([over(m)])
        continue
    x = load(f)
    k = x[..., 3] > .5
    r, q = np.nonzero(k.any(1))[0], np.nonzero(k.any(0))[0]
    s = (r[-1] + 1 - r[0]) * 1.04 / h
    j, i = np.meshgrid((np.arange(w) + .5 - w / 2) * s + (q[0] + q[-1] + 1) / 2, (np.arange(h) + .5 - h / 2) * s + (r[0] + r[-1] + 1) / 2)
    ok = (i >= 0) & (i < x.shape[0]) & (j >= 0) & (j < x.shape[1])
    ref = x[i.astype(int).clip(0, x.shape[0] - 1), j.astype(int).clip(0, x.shape[1] - 1)] * ok[..., None]
    A, B = ref[..., 3] > .5, m[..., 3] > .5
    d = np.full((h, w, 3), .92, np.float32)
    d[A & B], d[A & ~B], d[B & ~A] = (.55, .55, .55), (.9, .15, .1), (.1, .3, .95)
    info[v] = round(float((A & B).sum() / (A | B).sum()), 3)
    rows.append([over(ref), over(m), d])
W = max(sum(x.shape[1] for x in r) for r in rows)
big = np.concatenate([np.pad(np.concatenate(r, 1), ((0, 0), (0, W - sum(x.shape[1] for x in r)), (0, 0)), constant_values=.7) for r in rows[::-1]], 0)
o = bpy.data.images.new('o', W, big.shape[0])
o.pixels.foreach_set(np.concatenate([big, np.ones((*big.shape[:2], 1), np.float32)], -1).astype(np.float32).ravel())
o.filepath_raw, o.file_format = os.path.abspath(a.out), 'PNG'
o.save()
os.remove(tmp)
print('@@' + json.dumps({'outline_shared': info}), flush=True)
