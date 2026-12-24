"""Last gate: is the exported GLB something the game can load, light and animate?

blender -b --factory-startup -P check.py -- --model x.glb --asset assets/x.json --out check.json
Reads the file itself (not Blender's idea of it) and, for creatures, poses the skeleton to measure how far planted feet slide.
Exits 1 when a rule is broken. The limits are this project's budget for a browser game.
"""
import argparse
import json
import os
import struct
import sys

import numpy as np

ap = argparse.ArgumentParser()
ap.add_argument('--model', required=True)
ap.add_argument('--asset', required=True)
ap.add_argument('--out', required=True)
a = ap.parse_args(sys.argv[sys.argv.index('--') + 1:])
A = json.load(open(a.asset, encoding='utf-8'))
raw = open(a.model, 'rb').read()
n = struct.unpack_from('<I', raw, 12)[0]
G = json.loads(raw[20:20 + n])
B = raw[28 + n:]
TYPE = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32, 5120: np.int8, 5122: np.int16}
WIDE = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def acc(i):
    x = G['accessors'][i]
    v = G['bufferViews'][x['bufferView']]
    t, w = np.dtype(TYPE[x['componentType']]), WIDE[x['type']]
    o, s = v.get('byteOffset', 0) + x.get('byteOffset', 0), v.get('byteStride', 0) or t.itemsize * w
    q = np.ndarray((x['count'], w), t, B, o, (s, t.itemsize)).copy()
    return q / np.iinfo(t).max if x.get('normalized') else q     # integers that stand for fractions


rows = []


def rule(name, ok, value):
    rows.append({'rule': name, 'ok': bool(ok), 'value': value})
    print('@@' + ('ok   ' if ok else 'FAIL ') + f'{name}: {value}')


hum = A['kind'] == 'humanoid'
prims = [p for m in G['meshes'] for p in m['primitives']]
tris = sum(G['accessors'][p['indices']]['count'] // 3 for p in prims)
budget = A.get('budget', 45000 if hum else 40000)
rule('triangles', tris <= budget, f'{tris} of {budget}')
rule('file size', len(raw) < 6e6, f'{len(raw) / 1e6:.1f} MB of 6')
rule('draw calls', len(prims) <= 8, len(prims))
P = [acc(p['attributes']['POSITION']) for p in prims]
Q = np.concatenate(P)
rule('finite positions', np.isfinite(Q).all(), len(Q))
size = np.ptp(Q, axis=0)
rule('height', abs(size[1] / A['height'] - 1) < .12, f'{size[1]:.2f} m, wanted {A["height"]}')
rule('stands on the ground', abs(Q[:, 1].min()) < .03 * A['height'], f'{Q[:, 1].min():.3f} m')
rule('normals and UVs', all('NORMAL' in p['attributes'] and 'TEXCOORD_0' in p['attributes'] for p in prims), 'every part' if prims else '-')
mats = G.get('materials', [])
rule('colour textures', any('baseColorTexture' in m.get('pbrMetallicRoughness', {}) for m in mats), f'{len(G.get("images", []))} images')
px = []
for im in G.get('images', []):
    v = G['bufferViews'][im['bufferView']]
    d = B[v.get('byteOffset', 0):][:v['byteLength']]
    if d[:4] == b'\x89PNG':
        px.append(struct.unpack('>II', d[16:24]))
    elif d[:2] == b'\xff\xd8':
        i = 2
        while d[i + 1] not in (0xC0, 0xC1, 0xC2):
            i += 2 + struct.unpack('>H', d[i + 2:i + 4])[0]
        px.append(struct.unpack('>HH', d[i + 5:i + 9])[::-1])
rule('texture size', all(max(p) <= 2048 for p in px), ', '.join(f'{w}x{h}' for w, h in px) or 'none')
skins = G.get('skins', [])
rule('skeleton', len(skins) == 1, f'{len(skins[0]["joints"]) if skins else 0} bones')
if skins:
    W = np.concatenate([acc(p['attributes']['WEIGHTS_0']).astype(np.float64) for p in prims if 'WEIGHTS_0' in p['attributes']])
    J = np.concatenate([acc(p['attributes']['JOINTS_0']) for p in prims if 'JOINTS_0' in p['attributes']])
    rule('every vertex is skinned', len(W) == len(Q), f'{len(W)} of {len(Q)}')
    rule('four bones at most', not any('WEIGHTS_1' in p['attributes'] for p in prims), 'one weight set')
    s = W.sum(1) / (1 if W.max() <= 1.001 else W.max())
    rule('weights add up to 1', abs(s - 1).max() < .02, f'worst off by {abs(s - 1).max():.4f}')
    rule('joint numbers', J.max() < len(skins[0]['joints']), int(J.max()))
x = G['asset'].get('extras', {})
if not hum:
    N = G['nodes']
    parent = {c: i for i, q in enumerate(N) for c in q.get('children', [])}
    clips = {c['name']: c for c in G.get('animations', [])}
    need = ['idle', 'walk', 'run', 'hit', 'death'] + (['flap', 'breath'] if A['rig'] == 'winged' else ['bite'])
    rule('clips', not [c for c in need if c not in clips], ', '.join(clips))
    rule('clip timing for the game', set(clips) <= set(x.get('clips', {})), f'{len(x.get("clips", {}))} described')

    def mat(t, r, s):
        X, Y, Z, W_ = r
        R = np.array([[1 - 2 * (Y * Y + Z * Z), 2 * (X * Y - Z * W_), 2 * (X * Z + Y * W_)], [2 * (X * Y + Z * W_), 1 - 2 * (X * X + Z * Z), 2 * (Y * Z - X * W_)], [2 * (X * Z - Y * W_), 2 * (Y * Z + X * W_), 1 - 2 * (X * X + Y * Y)]])
        M = np.eye(4)
        M[:3, :3], M[:3, 3] = R * s, t
        return M

    def world(clip, t, bones):
        pose = {}
        for c in clip['channels']:
            sm = clip['samplers'][c['sampler']]
            k, v = T[sm['input']], T[sm['output']]
            i = np.clip(np.searchsorted(k[:, 0], t) - 1, 0, len(k) - 2) if len(k) > 1 else 0
            if len(k) > 1:
                u = np.clip((t - k[i, 0]) / max(k[i + 1, 0] - k[i, 0], 1e-9), 0, 1)
                q = v[i + 1] * (-1 if c['target']['path'] == 'rotation' and v[i] @ v[i + 1] < 0 else 1)
                q = v[i] * (1 - u) + q * u
            else:
                q = v[0]
            pose[c['target']['node'], c['target']['path']] = q / np.linalg.norm(q) if c['target']['path'] == 'rotation' else q
        out = {}
        for b in bones:
            M, i = np.eye(4), b
            while i is not None:
                g = lambda p, d: np.array(pose.get((i, p), N[i].get(p, d)), float)
                M, i = mat(g('translation', [0, 0, 0]), g('rotation', [0, 0, 0, 1]), g('scale', [1, 1, 1])) @ M, parent.get(i)
            out[b] = M[:3, 3]
        return out
    T = {}
    for c in clips.values():
        for sm in c['samplers']:
            for i in (sm['input'], sm['output']):
                if i not in T:
                    T[i] = acc(i).astype(float)
    paws = [i for i, q in enumerate(N) if q.get('name', '').lower().startswith(('paw', 'hindpaw', 'toe', 'foot'))]
    for name in ('walk', 'run'):
        c, m = clips.get(name), x.get('clips', {}).get(name, {})
        if not c or not paws or not m.get('stride'):
            continue
        L, v = m['length'], m['stride'] / m['length']
        ts = np.linspace(0, L, 25)[:-1]
        tr = np.array([[w[b] for b in paws] for w in (world(c, t, paws) for t in ts)])
        slip = []
        for j in range(len(paws)):                               # while a paw is at its lowest it must travel back exactly as fast as the body goes on
            y = tr[:, j, 1]
            dn = (y < y.min() + .012 * A['height']) & (np.roll(y, -1) < y.min() + .012 * A['height'])
            vz = (np.roll(tr[:, j, 2], -1) - tr[:, j, 2]) / (L / 24)
            slip += list(np.abs(vz[dn] + v) / v)
        rule(f'{name}: planted feet do not slide', bool(slip) and np.median(slip) < .15, f'median slip {np.median(slip) * 100:.0f}% of {v:.1f} m/s' if slip else 'no planted frames')
bad = [r['rule'] for r in rows if not r['ok']]
json.dump({'passed': not bad, 'failed': bad, 'rules': rows}, open(a.out, 'w'), indent=1)
sys.stdout.flush()
if bad:
    print('Error: ' + ', '.join(bad))
    sys.stdout.flush()
    os._exit(1)
