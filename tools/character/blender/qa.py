"""Measured checks on the built character. Nothing here is assumed: every number is computed."""
import json
import os
import struct
import numpy as np


def uv_areas(me):
    me.calc_loop_triangles()
    n = len(me.loop_triangles)
    vi, li = np.empty(n * 3, np.int32), np.empty(n * 3, np.int32)
    me.loop_triangles.foreach_get('vertices', vi)
    me.loop_triangles.foreach_get('loops', li)
    co, uv = np.empty(len(me.vertices) * 3, np.float32), np.empty(len(me.loops) * 2, np.float32)
    me.vertices.foreach_get('co', co)
    me.uv_layers[0].data.foreach_get('uv', uv)
    p, u = co.reshape(-1, 3)[vi].reshape(-1, 3, 3), uv.reshape(-1, 2)[li].reshape(-1, 3, 2)
    a3 = np.linalg.norm(np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]), axis=1) / 2
    e, f = u[:, 1] - u[:, 0], u[:, 2] - u[:, 0]
    return a3, np.abs(e[:, 0] * f[:, 1] - e[:, 1] * f[:, 0]) / 2


def report(built, arm, clips, glb, bones):
    checks, mats = [], {}

    def check(name, ok, detail):
        checks.append({'name': name, 'ok': bool(ok), 'detail': detail})
    tris = verts = zero_uv = 0
    unweighted, over = 0, 0
    lo, hi = np.full(3, 9e9), np.full(3, -9e9)
    finite = True
    for name, ob, w in built:
        me = ob.data
        a3, a2 = uv_areas(me)
        co = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get('co', co)
        co = co.reshape(-1, 3)
        finite &= bool(np.isfinite(co).all())
        if name not in ('blade',):
            lo, hi = np.minimum(lo, co.min(0)), np.maximum(hi, co.max(0))
        t = len(me.loop_triangles)
        z = int((a2 < 1e-12).sum())
        mats[name] = {'triangles': t, 'vertices': len(me.vertices), 'zero_uv_triangles': z}
        tris, verts, zero_uv = tris + t, verts + len(me.vertices), zero_uv + z
        unweighted += int((np.abs(w.sum(1) - 1) > 0.01).sum())
        over = max(over, int((w > 0).sum(1).max()))
    check('geometry is finite', finite, f'{verts} vertices')
    check('every vertex is weighted', unweighted == 0, f'{unweighted} without full weight')
    check('at most 4 influences', over <= 4, f'max {over}')
    check('UVs cover the surface', zero_uv < tris * 0.02, f'{zero_uv} of {tris} triangles have no UV area')
    with open(glb, 'rb') as f:
        f.read(12)
        n, _ = struct.unpack('<I4s', f.read(8))
        g = json.loads(f.read(n))
    names = [a.get('name') for a in g.get('animations', [])]
    check('all clips are in the GLB', all(c['name'] in names for c in clips), ', '.join(names))
    check('skin and joints exported', len(g.get('skins', [])) >= 1, f"{len(g['skins'][0]['joints']) if g.get('skins') else 0} joints")
    prim = [p for m in g['meshes'] for p in m['primitives']]
    check('every mesh has normals, UVs, colour and weights', all({'NORMAL', 'TEXCOORD_0', 'COLOR_0', 'JOINTS_0', 'WEIGHTS_0'} <= set(p['attributes']) for p in prim), f'{len(prim)} primitives')
    check('PBR textures embedded', len(g.get('images', [])) >= min(3, 3 * len(g.get('materials', []))) and any('baseColorTexture' in m.get('pbrMetallicRoughness', {}) for m in g.get('materials', [])), f"{len(g.get('images', []))} images, {len(g.get('materials', []))} materials")
    morphs = sorted({t for m in g['meshes'] for t in m.get('extras', {}).get('targetNames', [])})
    return {'stats': {'triangles': tris, 'vertices': verts, 'materials': len(built), 'bones': len(arm.data.bones), 'glb_mb': round(os.path.getsize(glb) / 1e6, 2), 'extent_z': [round(float(lo[2]), 3), round(float(hi[2]), 3)]},
            'materials': mats, 'clips': clips, 'morphs': morphs, 'checks': checks}
