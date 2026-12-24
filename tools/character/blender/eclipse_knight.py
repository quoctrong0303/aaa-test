"""Builds the game's hero, or with --who azrael its last boss.

    blender -b --factory-startup -P eclipse_knight.py -- --out <dir> [--tex 2048] [--shots <dir>] [--only helm]

Writes character.glb (one mesh, one material, the game's bone names) and optional preview renders.
"""
import argparse
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import numpy as np  # noqa: E402

T0 = time.time()
say = lambda *a: print(f'@@ {time.time() - T0:6.1f}s', *a, flush=True)


def image(name, a, srgb):
    n = a.shape[0]
    im = bpy.data.images.new(name, n, n, alpha=False)
    im.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'
    im.pixels.foreach_set(np.concatenate([a, np.ones((n, n, 1), a.dtype)], -1).astype(np.float32).ravel())
    im.update()
    im.pack()
    return im


def occlusion(p, t, uv, own, n, out):
    """Bake how much of the sky each texel sees, with the whole figure in the way. Returns out x out, bottom row first."""
    from meshkit import raw_mesh
    me = raw_mesh(p, t[:own])
    me.polygons.foreach_set('use_smooth', np.ones(own, bool))
    me.uv_layers.new(name='UVMap').data.foreach_set('uv', uv.reshape(-1).astype(np.float32))
    ob = bpy.data.objects.new('occlusion', me)
    sc = bpy.context.scene
    sc.collection.objects.link(ob)
    hidden = [o for o in sc.objects if o is not ob and not o.hide_render]
    for o in hidden:
        o.hide_render = True
    im = bpy.data.images.new('occlusion', n, n, float_buffer=True, is_data=True)
    m = bpy.data.materials.new('occlusion')
    node = m.node_tree.nodes.new('ShaderNodeTexImage')
    node.image = im
    m.node_tree.nodes.active = node
    me.materials.append(m)
    sc.render.engine, sc.cycles.samples, sc.cycles.use_denoising = 'CYCLES', 48, False
    if sc.world is None:
        sc.world = bpy.data.worlds.new('w')
    sc.world.light_settings.distance = 0.30
    for o in bpy.context.selected_objects:
        o.select_set(False)
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.bake(type='AO', margin=6, use_clear=True)
    a = np.empty(n * n * 4, np.float32)
    im.pixels.foreach_get(a)
    a = a.reshape(n, n, 4)[..., 0]
    for _ in range(2):                                              # few samples: take the grain out
        a = (a * 2 + np.roll(a, 1, 0) + np.roll(a, -1, 0) + np.roll(a, 1, 1) + np.roll(a, -1, 1)) / 6
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(me)
    bpy.data.materials.remove(m)
    bpy.data.images.remove(im)
    for o in hidden:
        o.hide_render = False
    k = np.arange(out) * n // out
    return a[k][:, k]


def material(maps):
    m = bpy.data.materials.new('armor')
    m.use_backface_culling = False                                # plates are open shells: their insides show when the arms rise
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')

    def tex(k, srgb):
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = image(k, maps[k], srgb)
        return t.outputs[0]
    nt.links.new(tex('color', True), b.inputs['Base Color'])
    s = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(tex('orm', False), s.inputs[0])
    nt.links.new(s.outputs[1], b.inputs['Roughness'])
    nt.links.new(s.outputs[2], b.inputs['Metallic'])
    nm = nt.nodes.new('ShaderNodeNormalMap')
    nt.links.new(tex('normal', False), nm.inputs['Color'])
    nt.links.new(nm.outputs[0], b.inputs['Normal'])
    nt.links.new(tex('glow', True), b.inputs['Emission Color'])
    b.inputs['Emission Strength'].default_value = 1.5
    return m


def shots(folder, ob, only):
    """Three-point studio light on dark ground; the previews are judged, so they must not flatter."""
    from mathutils import Vector
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples, sc.cycles.use_denoising, sc.cycles.max_bounces = 10, True, 3
    sc.render.resolution_x, sc.render.resolution_y = 460, 640
    sc.view_settings.view_transform = 'AgX'
    w = bpy.data.worlds.new('w')
    sc.world = w
    bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs[0].default_value, bg.inputs[1].default_value = (0.16, 0.19, 0.26, 1), 0.40
    p = np.empty(len(ob.data.vertices) * 3, np.float32)
    ob.data.vertices.foreach_get('co', p)
    s = ob.matrix_world.to_scale()[0]
    top = p.reshape(-1, 3)[:, 2].max() * s

    def light(loc, size, power, col, aim):
        l = bpy.data.lights.new('l', 'AREA')
        l.size, l.energy, l.color = size, power, col
        o = bpy.data.objects.new('l', l)
        o.location = loc
        o.rotation_euler = (Vector(aim) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        sc.collection.objects.link(o)
    light((-2.6, -3.2, 3.4), 1.6, 260, (1, 0.90, 0.78), (0, 0, 1.2))
    light((3.4, -1.8, 1.6), 2.4, 70, (0.62, 0.74, 1), (0, 0, 1.1))
    light((1.6, 3.2, 2.8), 1.2, 330, (1, 0.45, 0.38), (0, 0, 1.4))
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c'))
    sc.collection.objects.link(cam)
    sc.camera = cam
    m, D = top * 0.50, 4.1 * min(top / 1.94, 1.06)
    views = {'front': (0, D, m, 50), 'three': (-38, D, m, 50), 'back': (180, D, m, 50), 'bust': (-28, 1.75, top * 0.83, 55), 'left': (35, 1.75, top * 0.80, 55), 'face': (-18, 0.95, top * 0.78, 60), 'chest': (25, 1.3, top * 0.62, 55), 'throat': (0, 0.55, top * 0.755, 60), 'waist': (0, 0.8, top * 0.60, 60)}
    for k, (a, d, z, f) in views.items():
        if only and k not in only:
            continue
        a = np.radians(a)
        c = Vector((0, 0, z))
        cam.location = c + Vector((np.sin(a) * d, -np.cos(a) * d, 0.10 * d if d > 4 else 0.02))
        cam.rotation_euler = (c - cam.location).to_track_quat('-Z', 'Y').to_euler()
        cam.data.lens = f
        sc.render.filepath = os.path.join(folder, k + '.png')
        bpy.ops.render.render(write_still=True)
        say('shot', k)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', required=True)
    ap.add_argument('--tex', type=int, default=2048)
    ap.add_argument('--shots')
    ap.add_argument('--who', default='knight', choices=('knight', 'azrael', 'sera', 'thrall', 'husk', 'cantor'))
    ap.add_argument('--views', default='')
    ap.add_argument('--blend', action='store_true')
    a = ap.parse_args(sys.argv[sys.argv.index('--') + 1:])
    import eclipse_paint
    if a.who == 'azrael':
        import azrael_armor as armor
    elif a.who == 'sera':
        import sera_dress as armor
    elif a.who == 'thrall':
        import thrall_rags as armor
    elif a.who == 'husk':
        import husk_body as armor
    elif a.who == 'cantor':
        import cantor_robes as armor
    else:
        import knight_armor as armor
    eclipse_paint.LOOK.update(armor.LOOK)
    SPEC = armor.SPEC
    import proportions
    import rigging
    from anatomy import Plan
    from meshkit import raw_mesh, tris_of, vertex_normals
    from sdf import F, length, v
    os.makedirs(a.out, exist_ok=True)
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    P = Plan(SPEC)
    parts = armor.build(P, SPEC)
    count = {}
    for q in parts:
        q.f = tris_of(q.f)
        q.rest = getattr(q, 'rest', q.p).copy()
        if q.n is None:
            q.n = vertex_normals(q.p, q.f)
        count[q.tag] = count.get(q.tag, 0) + len(q.f)
    say('built', sum(count.values()), 'triangles', json.dumps(count))
    P.J['cape1'], P.J['cape2'], P.J['cape3'], P.J['hair1'], P.J['hair2'] = v(0, 0.09, 1.45), v(0, 0.15, 1.04), v(0, 0.20, 0.68), v(0, 0.085, 1.54), v(0, 0.12, 1.32)
    P.J['weaponL'] = P.W + P.arm_dir * 0.074
    P.J['weaponR'] = P.J['weaponL'] * v(-1, 1, 1)
    proportions.apply(P, SPEC, parts)
    if hasattr(armor, 'stance'):                                  # a rest pose of its own
        armor.stance(P, parts)
    for q in parts:
        if q.tag == 'sword':                                      # already in metres: undo the body's height scale
            q.p = ((q.p - P.J['weaponR']) / P.k + P.J['weaponR']).astype(F)

    off = np.cumsum([0] + [len(q.p) for q in parts[:-1]])
    p, n, w = (np.concatenate([getattr(q, k) for q in parts]) for k in ('p', 'n', 'w'))
    t = np.concatenate([q.f + o for q, o in zip(parts, off)])
    t = t[length(np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]])) > 2e-9]
    t = t[np.sort(np.unique(np.sort(t, 1), axis=0, return_index=True)[1])]
    src = np.concatenate([getattr(q, 'src', np.arange(len(q.p))) + o for q, o in zip(parts, off)])
    own = (src[t] == t).all(1)                                    # everything but the turned-in edges
    t = np.concatenate([t[own], t[~own]])
    own = int(own.sum())
    me = raw_mesh(p, t)
    me.name = a.who
    me.polygons.foreach_set('use_smooth', np.ones(len(t), bool))
    n = np.where((~np.isfinite(n).all(1) | (length(n) < 0.5))[:, None], v(0, 0, 1), n).astype(np.float32)
    me.normals_split_custom_set_from_vertices(n.tolist())
    ob = bpy.data.objects.new(a.who, me)
    bpy.context.scene.collection.objects.link(ob)
    me.uv_layers.new(name='UVMap')
    res = np.concatenate([np.full(len(q.p), armor.RES.get(q.tag, 1.0), np.float32) for q in parts])
    spread = p.copy()
    for i, (q, o) in enumerate(zip(parts, off)):                    # cloth is laid out as it was cut, in one piece
        if getattr(q, 'flat', None) is not None:
            spread[o:o + len(q.p)] = np.stack([q.flat[:, 0], np.full(len(q.p), 10.0 + i), q.flat[:, 1]], 1)
    scale = np.stack([res, np.where(spread[:, 1] > 9, 1, res), res], 1)
    um = raw_mesh((spread * scale).astype(np.float32), t[:own])      # unwrap a stand-in that has no hidden strips
    uo = bpy.data.objects.new('unwrap', um)
    bpy.context.scene.collection.objects.link(uo)
    um.uv_layers.new(name='UVMap')
    bpy.context.view_layer.objects.active = uo
    uo.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=1.25, island_margin=0.0, area_weight=0.0, scale_to_bounds=False)
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method='FRACTION', margin=0.0016, shape_method='CONCAVE')
    bpy.ops.object.mode_set(mode='OBJECT')
    uv = np.empty(own * 6, np.float32)
    um.uv_layers[0].data.foreach_get('uv', uv)
    uv = uv.reshape(-1, 3, 2)
    bpy.data.objects.remove(uo)
    at = np.zeros((len(p), 2), np.float32)
    at[t[:own].ravel()] = uv.reshape(-1, 2)
    me.uv_layers[0].data.foreach_set('uv', np.concatenate([uv.reshape(-1, 2), at[src[t[own:]]].reshape(-1, 2)]).ravel())
    say('unwrapped')
    occ = occlusion(p, t, uv, own, 1024, a.tex) if getattr(armor, 'BAKE', False) else None
    if occ is not None:
        say('shaded')
    tex, mpt, fill = eclipse_paint.maps(uv, t[:own], parts, off, a.tex, occ)
    say(f'painted: {mpt * 1000:.2f} mm per texel, {fill * 100:.0f}% of the sheet used')
    me.materials.append(material(tex))
    off_ = getattr(armor, 'OFF', ())                              # parts the game may take off: a mesh of their own on the same sheet
    if off_:
        loose = me.materials[0].copy()
        loose.name = off_[0]
        me.materials.append(loose)
        who = np.searchsorted(off, t[:, 0], side='right') - 1
        me.polygons.foreach_set('material_index', np.isin(who, [i for i, q in enumerate(parts) if q.tag in off_]).astype(np.int32))
    used = {b for b, m in zip(rigging.BONES, w.max(0)) if m > 0} | set(rigging.BODY) | {l + s for s in 'LR' for l in rigging.LIMB}
    for b in list(used):
        while b:
            used.add(b)
            b = rigging.PARENT.get(b)
    arm = rigging.build_armature(P, used)
    rigging.bind(ob, arm, rigging.limit(w))
    arm.scale = (P.k,) * 3
    if getattr(armor, 'LOD', 0):                                  # the same model for a distance: welded, thinned out, same sheet and bones
        far = ob.copy()
        far.data = ob.data.copy()
        far.name = far.data.name = a.who + '-far'
        bpy.context.scene.collection.objects.link(far)
        far.modifiers.clear()
        for name, kind, val in (('w', 'WELD', ('merge_threshold', 2e-4)), ('d', 'DECIMATE', ('ratio', armor.LOD / len(t)))):
            m = far.modifiers.new(name, kind)
            setattr(m, *val)
        keep = getattr(armor, 'KEEP', None)
        if keep:                                                  # parts that must hold their shape, and the seams of the sheet, are thinned last
            loops, flat = np.empty(len(t) * 6, np.float32), t.ravel()
            me.uv_layers[0].data.foreach_get('uv', loops)
            lo, hi = np.full((len(p), 2), 9, np.float32), np.full((len(p), 2), -9, np.float32)
            np.minimum.at(lo, flat, loops.reshape(-1, 2))
            np.maximum.at(hi, flat, loops.reshape(-1, 2))
            hold = np.where((hi - lo).max(1) > 4 / a.tex, keep.get('seam', 0), 0)
            for q, o in zip(parts, off):
                if q.tag in keep or hasattr(q, 'hold'):
                    hold[o:o + len(q.p)] = getattr(q, 'hold', keep.get(q.tag))
            group = far.vertex_groups.new(name='keep')
            for k in np.unique(hold[hold > 0]):
                group.add(np.flatnonzero(hold == k).tolist(), float(k), 'REPLACE')
            m.vertex_group, m.invert_vertex_group, m.vertex_group_factor = 'keep', True, keep.get('factor', 1.0)
        thin = bpy.data.meshes.new_from_object(far.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        if thin.attributes.get('custom_normal'):
            thin.attributes.remove(thin.attributes['custom_normal'])
        far.modifiers.clear()
        thin.validate()
        old, far.data = far.data, thin
        bpy.data.meshes.remove(old)
        thin.name = a.who + '-far'
        if far.vertex_groups.get('keep'):
            far.vertex_groups.remove(far.vertex_groups['keep'])
        far.modifiers.new('rig', 'ARMATURE').object = arm
        far.hide_render = True
        say('far', sum(len(q.vertices) - 2 for q in thin.polygons), 'triangles')
    bpy.context.view_layer.update()
    if a.blend:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(os.path.abspath(a.out), 'character.blend'), compress=True)
    glb = os.path.join(a.out, 'character.glb')
    bpy.ops.export_scene.gltf(filepath=glb, export_format='GLB', export_animations=False, export_yup=True, export_def_bones=False, export_image_format='JPEG', export_jpeg_quality=88)
    say('exported', round(os.path.getsize(glb) / 1e6, 1), 'MB', len(t), 'triangles', len(used), 'bones')
    if a.shots:
        os.makedirs(a.shots, exist_ok=True)
        shots(a.shots, ob, [x for x in a.views.split(',') if x])


main()
