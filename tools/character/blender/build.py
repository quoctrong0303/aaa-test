"""Entry point, run inside Blender:

    blender -b --factory-startup -P build.py -- --prompt "..." --out dir [--spec file] [--quality 1.0] [--blend]

Prints one JSON line per finished step, prefixed with '@@', so callers show real progress.
"""
import argparse
import hashlib
import json
import os
import pickle
import sys
import time
import traceback

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import numpy as np  # noqa: E402

T0 = time.time()
STAGES = ['spec', 'head', 'hair', 'clothing', 'armour', 'weapon', 'mesh', 'uv', 'rig', 'animation', 'export', 'validate']


def say(stage, k=1.0, **more):
    i = STAGES.index(stage)
    print('@@' + json.dumps({'stage': stage, 'progress': round((i + k) / len(STAGES), 3), 'seconds': round(time.time() - T0, 1), **more}), flush=True)


def assemble(parts, name, mat, P):
    """Join parts that share a material into one skinned mesh object."""
    from meshkit import raw_mesh, vertex_normals
    from sdf import fbm, length
    p = np.concatenate([q.p for q in parts])
    off = np.cumsum([0] + [len(q.p) for q in parts[:-1]])
    t = np.concatenate([q.f + o for q, o in zip(parts, off)])
    a = p[t]
    area = length(np.cross(a[:, 1] - a[:, 0], a[:, 2] - a[:, 0])) / 2
    ok = area > 1e-10
    t = t[ok]
    _, once = np.unique(np.sort(t, 1), axis=0, return_index=True)          # no doubled faces
    t = t[np.sort(once)]
    me = raw_mesh(p, t)
    me.name = name
    c = np.concatenate([q.c for q in parts]).clip(0, 1)
    k = {'cloth': 0.30, 'leather': 0.34, 'metal': 0.30, 'trim': 0.26, 'skin': 0.05}.get(name)
    if k:                                                    # large-scale wear lives on the vertices, so it never breaks at a UV seam
        c = c * (1 - k * 0.5 + k * fbm(p * 11, 3, 21) * 0.9)[:, None]
    ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    ca.data.foreach_set('color', np.concatenate([c, np.ones((len(c), 1))], 1).astype(np.float32).ravel())
    me.color_attributes.active_color = ca
    me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), bool))
    n = np.concatenate([q.n if q.n is not None else vertex_normals(q.p, q.f) for q in parts]).astype(np.float32)
    bad = ~np.isfinite(n).all(1) | (length(n) < 0.5)
    n[bad] = (0, 0, 1)
    me.normals_split_custom_set_from_vertices(n.tolist())
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    uv = me.uv_layers.new(name='UVMap')
    own = all(q.uv is not None for q in parts)
    if own:
        u = np.concatenate([q.uv for q in parts])
        uv.data.foreach_set('uv', u[t.ravel()].astype(np.float32).ravel())
    ob['own_uv'] = own
    me.materials.append(mat)
    if any(q.morphs for q in parts):
        ob.shape_key_add(name='Basis')
        for k in next(q.morphs for q in parts if q.morphs):
            d = np.concatenate([q.morphs.get(k, np.zeros_like(q.p)) for q in parts])
            sk = ob.shape_key_add(name=k)
            sk.data.foreach_set('co', (p + d).astype(np.float32).ravel())
    return ob, np.concatenate([q.w for q in parts])


def unwrap(ob, tile):
    """Non-overlapping atlas; returns how many times the tileable maps repeat across it."""
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    if not ob['own_uv']:
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.002, area_weight=0.0, scale_to_bounds=False)
        bpy.ops.object.mode_set(mode='OBJECT')
    from qa import uv_areas
    a3, a2 = uv_areas(ob.data)
    return float(np.sqrt(a3.sum() / max(a2.sum(), 1e-12)) / tile)


def export(glb):
    bpy.ops.export_scene.gltf(filepath=glb, export_format='GLB', export_animation_mode='NLA_TRACKS', export_vertex_color='ACTIVE', export_all_influences=False, export_force_sampling=False,
                              export_optimize_animation_size=True, export_morph_normal=True, export_extras=True, export_yup=True, export_def_bones=False, export_image_format='AUTO')


def resize(P, parts, tune):
    """Scale single components about the joint they sit on."""
    from sdf import F, v
    for name, joint in (('pauldrons', 'upperL'), ('bracers', 'foreL'), ('boots', None), ('weapon', None), ('headgear', 'head')):
        k = float(np.clip((tune.get(name) or {}).get('scale', 1.0), 0.6, 1.6))
        if abs(k - 1) < 1e-3:
            continue
        import weapons
        c = {'boots': P.J['footL'] * v(1, 1, 0), 'weapon': weapons.frame(P)[0]}.get(name)
        c = P.J[joint] + (v(0, 0, 0.09) if name == 'headgear' else 0) if c is None else c
        for q in parts:
            if q.tag == name:
                s = np.where(q.p[:, :1] < 0, -1, 1) * v(1, 0, 0) + v(0, 1, 1) if name != 'headgear' else 1
                m = np.ones(3, F) * k if name != 'bracers' else 1 + (k - 1) * (1 - np.abs(P.arm_dir))
                q.p = (((q.p * s - c) * m + c) * s).astype(F)


CODE = hashlib.sha256(b''.join(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), n), 'rb').read() for n in ('sdf.py', 'anatomy.py', 'meshkit.py', 'headparts.py', 'outfit.py', 'weapons.py', 'rigging.py'))).hexdigest()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--prompt', default='')
    ap.add_argument('--spec')
    ap.add_argument('--out', required=True)
    ap.add_argument('--quality', type=float, default=1.0)
    ap.add_argument('--only', default='', help='head: iterate on the head without building the rest')
    ap.add_argument('--cache', help='folder for unchanged components, so a refinement rebuilds only what it touches')
    ap.add_argument('--blend', action='store_true', help='also save an editable .blend')
    a = ap.parse_args(sys.argv[sys.argv.index('--') + 1:])
    import anim
    import headparts
    import materials
    import outfit
    import proportions
    import qa
    import rigging
    import weapons
    from anatomy import Plan
    from sdf import smin
    from spec import lin, parse
    os.makedirs(a.out, exist_ok=True)
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    spec = json.load(open(a.spec, encoding='utf8')) if a.spec else parse(a.prompt)
    json.dump(spec, open(os.path.join(a.out, 'spec.json'), 'w'), indent=1)
    P = Plan(spec)
    o = spec['outfit']
    say('spec', spec=spec)
    kind, plate, tune = o['kind'], o['armor'], spec.get('components') or {}
    coat = {'coat': 0.36, 'robe': 0.13, 'light': 0.74, 'armor': 0.60}[kind]
    coat = float(np.clip(1.062 - (1.062 - coat) * (tune.get('coat') or {}).get('length', 1.0), 0.10, 0.86))
    over = outfit.coat_field(P, 0.030 if kind == 'robe' else 0.0) if kind != 'armor' else (lambda p: P.torso(p) - 0.022)
    wear = (spec.get('headwear') or {}).get('kind') or 'none'
    parts, kept, made = [], [], []

    def part(name, uses, make):
        """Build a component, or take it unchanged from the cache when nothing it depends on has changed."""
        if (tune.get(name) or {}).get('remove'):
            return
        key = hashlib.sha256(json.dumps([name, uses, CODE, a.quality], sort_keys=True).encode()).hexdigest()[:24]
        path = os.path.join(a.cache, key + '.pkl') if a.cache else None
        if path and os.path.exists(path):
            with open(path, 'rb') as fh:
                got = pickle.load(fh)
            kept.append(name)
        else:
            got = make()
            made.append(name)
            for q in got:
                q.tag = name
                if q.w is None:
                    q.w = rigging.body_weights(P, q.p)
            if path:
                os.makedirs(a.cache, exist_ok=True)
                with open(path + '.tmp', 'wb') as fh:
                    pickle.dump(got, fh, protocol=5)
                os.replace(path + '.tmp', path)
        parts.extend(got)
    body = [spec['body']['sex'], spec['body']['muscle']]
    face = [body, spec['face']]
    col = lambda *n: [o.get(k) for k in n]
    part('head', face, lambda: [headparts.build_head(P, spec, a.quality)])
    say('head', 0.7)
    if wear != 'closed_helmet':
        part('face', [face, spec['hair']['color']], lambda: headparts.build_eyes(P) + headparts.build_lashes_brows(P, spec))
    say('head')

    def hair():
        got = headparts.build_hair(P, spec, lambda p: P.torso(p) - (0.024 if plate else 0.015))    # arms are raised in the A-pose: ignore them
        return headparts.tuck(got, headparts.hood_field(P), 1.40) if wear == 'hood' else got
    if wear not in ('closed_helmet', 'open_helmet'):
        part('hair', [face, spec['hair'], plate, wear, spec['seed'], o['trim']], hair)
    part('headgear', [face, spec.get('headwear'), col('metal', 'trim', 'main', 'accent', 'horns', 'crown', 'glow')], lambda: headparts.build_headgear(P, spec))
    say('hair')
    if a.only != 'head':
        dress = [body, kind, plate, spec['seed']]                   # every part also lists just the colours it uses
        part('suit', [dress, col('main')], lambda: outfit.build_suit(P, spec))
        say('clothing', 0.3)
        if kind == 'armor':
            part('coat', [dress, coat, col('main', 'accent', 'trim')], lambda: outfit.build_coat(P, spec, coat, sleeves=False, open_w=0.30, collar=1.40)[-4:])     # battle skirt only
        else:
            part('coat', [dress, coat, col('main', 'accent', 'trim')], lambda: outfit.build_coat(P, spec, coat, wide=0.030 if kind == 'robe' else 0.0, sleeves=kind != 'light'))
        say('clothing', 0.7)
        part('hands', [dress, spec['face']['skin'], col('leather', 'metal')], lambda: outfit.build_hands(P, spec, gloved=kind != 'robe'))
        part('boots', [dress, col('leather', 'metal', 'trim')], lambda: outfit.build_boots(P, spec, plate))
        if o['scarf'] and wear != 'hood':
            part('scarf', [dress, col('accent')], lambda: outfit.build_scarf(P, spec))
        say('clothing')
        part('bodice', [dress, col('leather', 'metal', 'trim', 'glow')], lambda: outfit.build_bodice(P, spec, plate))
        belt_on = over if kind != 'armor' else (lambda p: P.torso(p) - 0.030)
        part('belt', [dress, col('leather', 'trim')], lambda: outfit.build_belt(P, spec, belt_on, 1.052 if kind != 'armor' else 1.085))
        say('armour', 0.6)
        if plate or kind == 'coat':
            sides = (tune.get('pauldrons') or {}).get('sides') or ('LR' if plate else 'L')
            part('pauldrons', [dress, sides, col('metal', 'trim')], lambda: outfit.build_pauldrons(P, spec, sides))
        if kind != 'robe':
            part('bracers', [dress, col('leather', 'metal', 'trim')], lambda: outfit.build_bracers(P, spec, plate))
        if plate:
            part('limb_plates', [dress, col('metal', 'trim')], lambda: outfit.build_limb_plates(P, spec))
        if o['cape']:                                             # last, so it hangs outside whatever was built
            worn = [q.p for q in parts if q.mat != 'hair']
            part('cape', [dress, coat, wear, o['scarf'], (tune.get('pauldrons') or {}).get('sides'), sorted(k for k in tune if (tune[k] or {}).get('remove')), col('main', 'accent', 'trim')], lambda: outfit.build_cape(P, spec, lambda p: np.minimum(over(p), P.body(p) - 0.024), np.concatenate(worn)))
        say('armour')
        part('weapon', [body, spec['weapon'], col('metal', 'trim', 'leather', 'glow')], lambda: weapons.build_weapons(P, spec))
        resize(P, parts, tune)
    if wear == 'closed_helmet':                                   # behind the visor there is only shadow
        for q in parts:
            if q.tag == 'head':
                q.c = q.c * np.where(q.p[:, 2:3] > 1.50, 0.03, 1)
    say('weapon', reused=kept, built=made)
    from sdf import v
    P.J['cape1'], P.J['cape2'], P.J['cape3'] = v(0, 0.09, 1.45), v(0, 0.15, 1.04), v(0, 0.20, 0.68)
    P.J['hair1'], P.J['hair2'] = v(0, 0.085, 1.54), v(0, 0.12, 1.32)
    c, _, _ = weapons.frame(P)
    P.J['weaponL'], P.J['weaponR'] = c, c * v(-1, 1, 1)
    proportions.apply(P, spec, parts)
    shape = proportions.measure(P, parts)
    groups = {}
    for q in parts:
        groups.setdefault(q.mat, []).append(q)
    built = []
    for name in ('metal', 'trim'):                                # a metal shows its colour only in reflections, so a picked swatch needs a brighter base to look like itself
        lum = float(np.dot(lin(o[name]), (0.2126, 0.7152, 0.0722)))
        for q in groups.get(name, []):
            q.c = q.c * min(max(lum, 1e-4) ** -0.4, 3.4)
    for name, qs in groups.items():
        m = materials.make(name, spec)
        ob, w = assemble(qs, name, m, P)
        built.append((name, ob, rigging.limit(w)))
    say('mesh')
    for i, (name, ob, _) in enumerate(built):
        k = unwrap(ob, materials.TILE.get(name, 1.0))
        for nd in ob.data.materials[0].node_tree.nodes:
            if nd.type == 'MAPPING':
                nd.inputs['Scale'].default_value = (1, 1, 1) if ob['own_uv'] else (k, k, 1)
        say('uv', (i + 1) / len(built))
    used = {b for _, _, w in built for b, m in zip(rigging.BONES, w.max(0)) if m > 0}
    for b in list(used) + rigging.BODY + [l + s for s in 'LR' for l in rigging.LIMB]:
        while b:
            used.add(b)
            b = rigging.PARENT.get(b)
    arm = rigging.build_armature(P, used)
    for name, ob, w in built:
        rigging.bind(ob, arm, w)
    say('rig')
    info = anim.build(P, spec, arm, lambda k: say('animation', k * 0.99))
    say('animation')
    arm.scale = (P.k,) * 3
    glb = os.path.join(a.out, 'character.glb')
    arm['generator'] = 'eclipse blender engine'
    if a.blend:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(os.path.abspath(a.out), 'character.blend'), compress=True)
    export(glb)
    say('export')
    rep = qa.report(built, arm, info, glb, rigging.BONES)
    rep['seconds'] = round(time.time() - T0, 1)
    rep['proportions'], rep['components'] = shape, {'reused': kept, 'built': made}
    rep['stats']['height_m'] = round(spec['body']['height'], 2)
    json.dump(rep, open(os.path.join(a.out, 'report.json'), 'w'), indent=1)
    say('validate', report=rep, file=glb)


if __name__ == '__main__':
    try:
        main()
    except Exception as e:  # reported to the caller instead of a half-written character
        traceback.print_exc()
        print('@@' + json.dumps({'error': f'{type(e).__name__}: {e}'}), flush=True)
        sys.exit(2)
