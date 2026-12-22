"""Body proportions as a second skeleton.

Everything is sculpted on one standard body. Here each bone gets a length and girth, new joint
positions follow from them, and every vertex moves with the same skin weights that animate it.
Skin, cloth, armour and hair therefore keep fitting each other whatever the proportions are.
"""
import numpy as np
import rigging
from sdf import F, length, v

LIMITS = {'head': (0.80, 1.60), 'neck': (0.75, 1.35), 'shoulders': (0.82, 1.35), 'chest': (0.85, 1.30), 'waist': (0.78, 1.25), 'hips': (0.85, 1.25), 'torso_length': (0.80, 1.15),
          'arm_length': (0.85, 1.20), 'arm_girth': (0.80, 1.45), 'hands': (0.80, 1.45), 'leg_length': (0.65, 1.25), 'leg_girth': (0.80, 1.40), 'feet': (0.80, 1.40)}


def read(spec):
    q = spec.get('proportions') or {}
    return {k: float(np.clip(q.get(k, 1.0), *lim)) for k, lim in LIMITS.items()}


def apply(P, spec, parts):
    k = read(spec)
    if all(abs(x - 1) < 1e-3 for x in k.values()):
        return
    J, N = P.J, {}
    tl, ll, al = k['torso_length'], k['leg_length'], k['arm_length']
    foot, knee, thigh = J['footL'], J['shinL'], J['thighL']
    # legs, from the ground up; the hip joints widen with the pelvis
    fz = foot[2] * k['feet']
    kz = fz + (knee[2] - foot[2]) * ll
    tz = kz + (thigh[2] - knee[2]) * ll
    N['thighL'] = v(thigh[0] * k['hips'], thigh[1], tz)
    N['shinL'] = v(knee[0] * k['hips'], knee[1], kz)
    N['footL'] = v(foot[0] * k['hips'], foot[1], fz)
    N['hips'] = J['hips'] * v(1, 1, 0) + v(0, 0, tz + (J['hips'][2] - thigh[2]))
    z = N['hips'][2]
    for a, b in (('hips', 'spine'), ('spine', 'chest'), ('chest', 'neck')):
        z += (J[b][2] - J[a][2]) * tl
        N[b] = J[b] * v(1, 1, 0) + v(0, 0, z)
    N['head'] = N['neck'] + (J['head'] - J['neck']) * k['neck']
    N['upperL'] = N['chest'] + (J['upperL'] - J['chest']) * v(k['shoulders'], 1, tl)
    N['foreL'] = N['upperL'] + (J['foreL'] - J['upperL']) * al
    N['handL'] = N['foreL'] + (J['handL'] - J['foreL']) * al
    for n in J:
        if n[:-1].rstrip('123') in rigging.FINGERS and n[-1] == 'L':
            N[n] = N['handL'] + (J[n] - J['handL']) * k['hands']
    N['weaponL'] = N['handL'] + (J['weaponL'] - J['handL']) * k['hands']
    hs = 1 + (k['head'] - 1) * 0.6                               # long hair grows less than the head
    N['hair1'] = N['head'] + (J['hair1'] - J['head']) * k['head']
    N['hair2'] = N['hair1'] + (J['hair2'] - J['hair1']) * hs
    zs, zt = [0, J['footL'][2], J['shinL'][2], J['hips'][2], J['chest'][2], J['neck'][2]], [0, fz, kz, N['hips'][2], N['chest'][2], N['neck'][2]]
    for n in ('cape1', 'cape2', 'cape3'):
        N[n] = v(0, J[n][1], np.interp(J[n][2], zs, zt))
    for n in list(N):
        if n[-1] == 'L':
            N[n[:-1] + 'R'] = N[n] * v(-1, 1, 1)
    # one matrix per bone: scale along the limb and across it, in the limb's own axes
    d = P.arm_dir
    D = np.outer(d, d)
    E, Z = np.eye(3), np.diag([0.0, 0, 1])
    arm = D * al + (E - D) * k['arm_girth']
    leg = Z * ll + (E - Z) * k['leg_girth']
    depth = lambda w: 1 + (w - 1) * 0.6                          # a wider torso is also deeper, but less so
    A = {'hips': np.diag([k['hips'], depth(k['hips']), tl]), 'spine': np.diag([k['waist'], depth(k['waist']), tl]), 'chest': np.diag([k['chest'] * (0.5 + 0.5 * k['shoulders']), depth(k['chest']), tl]),
         'neck': np.diag([(1 + k['head']) / 2] * 2 + [k['neck']]), 'head': E * k['head'], 'upper': arm, 'fore': arm, 'hand': E * k['hands'], 'thigh': leg, 'shin': leg, 'foot': E * k['feet'],
         'hair1': E * hs, 'hair2': E * hs, 'weapon': E}
    cape = lambda a, b: np.diag([(1 + k['shoulders']) / 2, 1, (N[a][2] - N[b][2]) / (J[a][2] - J[b][2])])
    A['cape1'], A['cape2'] = cape('cape1', 'cape2'), cape('cape2', 'cape3')
    A['cape3'] = np.diag([(1 + k['shoulders']) / 2, 1, N['cape3'][2] / J['cape3'][2]])
    M, T, I = np.zeros((len(rigging.BONES), 3, 3)), np.zeros((len(rigging.BONES), 3)), np.zeros((len(rigging.BONES), 3, 3))
    for i, b in enumerate(rigging.BONES):
        base = b if b in A else b[:-1] if b[-1] in 'LR' else b
        base = 'hand' if base.rstrip('123') in rigging.FINGERS else base
        m = A[base]
        if b[-1] == 'R' and base in ('upper', 'fore'):
            S = np.diag([-1.0, 1, 1])
            m = S @ m @ S
        if b not in J:
            m, j, n = E, v(0, 0, 0), v(0, 0, 0)
        else:
            j, n = J[b], N[b]
        M[i], T[i], I[i] = m, n - m @ j, np.linalg.inv(m).T
    for q in parts:
        w = q.w / np.maximum(q.w.sum(1, keepdims=True), 1e-6)
        m = np.einsum('vb,bij->vij', w, M)
        if q.n is not None:
            n = np.einsum('vij,vj->vi', np.einsum('vb,bij->vij', w, I), q.n)
            q.n = (n / np.maximum(length(n)[:, None], 1e-9)).astype(F)
        q.morphs = {a: np.einsum('vij,vj->vi', m, b).astype(F) for a, b in q.morphs.items()}
        q.p = (np.einsum('vij,vj->vi', m, q.p) + w @ T).astype(F)
    top = J['head'][2] + (1.78 - J['head'][2])
    P.k *= 1.78 / (N['head'][2] + (top - J['head'][2]) * k['head'])  # the requested height still holds
    P.fingers = {f: ((np.asarray(pts) - J['handL']) * k['hands'] + N['handL'], r * k['hands']) for f, (pts, r) in P.fingers.items()}
    J.update(N)
    P.S, P.E, P.W = J['upperL'], J['foreL'], J['handL']


def measure(P, parts):
    """The numbers an art director argues about, taken from the finished geometry."""
    solid = [q for q in parts if q.mat not in ('hair', 'lash', 'glow') and q.tag not in ('weapon', 'cape')]
    trunk = np.concatenate([q.p for q in parts if q.tag in ('bodice', 'belt')] or [p0.p for p0 in solid])
    p = np.concatenate([q.p for q in solid])
    skin = np.concatenate([q.p for q in parts if q.tag == 'head'] or [p])
    top = float(skin[:, 2].max())
    chin = float(P.J['head'][2])

    def width(z):
        s = trunk[np.abs(trunk[:, 2] - z) < 0.015]
        return float(np.ptp(s[:, 0])) if len(s) > 4 else 0.0
    head_h = top - chin
    sx = P.J['upperL'][0]
    return {'heads_tall': round(top / max(head_h, 1e-3), 2), 'shoulder_to_height': round(2 * float(sx) / top, 3), 'waist_to_shoulder': round(width(P.J['spine'][2] + 0.04) / (2 * float(sx)), 3),
            'leg_to_height': round(float(P.J['thighL'][2]) / top, 3), 'arm_to_height': round(float(np.linalg.norm(P.W - P.S)) / top, 3), 'widest_to_height': round(float(np.ptp(p[:, 0])) / top, 3)}
