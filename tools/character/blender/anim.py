"""Animation clips, keyed from a small full-body IK solver on the character's own proportions."""
import math
import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector
import rigging

FPS = 30


def V(*a):
    return Vector(a)


def basis(y, pole):
    """Rotation whose Y runs along the limb and whose Z leans towards the pole."""
    y = y.normalized()
    z = pole - y * pole.dot(y)
    z = z.normalized() if z.length > 1e-5 else y.orthogonal().normalized()
    x = y.cross(z)
    return Matrix((x, y, z)).transposed()


def euler(x=0, y=0, z=0):
    """Character-relative degrees: x bends forward, y leans to its left, z turns to its left."""
    r = math.radians
    return Matrix.Rotation(r(z), 3, 'Z') @ Matrix.Rotation(r(x), 3, 'X') @ Matrix.Rotation(r(y), 3, 'Y')


class Solver:
    def __init__(self, P, ob):
        self.ob = ob
        self.J = {b.name: b.head_local.copy() for b in ob.data.bones}
        self.rest = {b.name: b.matrix_local.to_3x3() for b in ob.data.bones}
        self.order = [b.name for b in ob.data.bones]
        self.d, self.out, self.fwd = Vector(P.arm_dir.tolist()), Vector(P.hand_out.tolist()), Vector(P.hand_fwd.tolist())
        J = self.J
        self.L = {k: (J[b] - J[a]).length for k, a, b in (('up', 'upperL', 'foreL'), ('lo', 'foreL', 'handL'), ('th', 'thighL', 'shinL'), ('sh', 'shinL', 'footL'))}
        # poses are written for the standard body: reach and stride follow the limbs of anything else
        k = (self.L['th'] + self.L['sh']) / 0.87
        self.step = 1 if abs(k - 1) < 0.1 else k
        k = (self.L['up'] + self.L['lo']) / 0.538
        self.reach = 1 if abs(k - 1) < 0.1 else k

    def solve(self, pose):
        """pose: hip (offset), hipR, sp, hd (euler degrees), handR/L (chest-relative target),
        elbowR/L (pole), gripR/L ((blade axis, knuckle axis) or None), footR/L (pos, yaw, pitch), curlR/L, lag."""
        J, G, pos = self.J, {}, {}
        g = pose.get
        I = Matrix.Identity(3)
        G['hips'] = euler(*g('hipR', (0, 0, 0)))
        pos['hips'] = J['hips'] + V(*g('hip', (0, 0, 0))) * self.step

        def fk(n, R):
            p = rigging.PARENT[n]
            G[n] = R
            pos[n] = pos[p] + G[p] @ (J[n] - J[p])
        half = euler(*[a * 0.5 for a in g('sp', (0, 0, 0))])
        fk('spine', G['hips'] @ half)
        fk('chest', G['spine'] @ half)
        h = g('hd', (0, 0, 0))
        fk('neck', G['chest'] @ euler(*[a * 0.4 for a in h]))
        fk('head', G['chest'] @ euler(*h))
        for s, m in (('L', 1), ('R', -1)):
            rd = V(self.d.x * m, self.d.y, self.d.z)
            ro = V(self.out.x * m, self.out.y, self.out.z)
            up, lo, ha = 'upper' + s, 'fore' + s, 'hand' + s
            root = pos['chest'] + G['chest'] @ (J[up] - J['chest'])
            h = V(*g('hand' + s, (0.27 * m, -0.02, -0.40)))
            if self.reach != 1:                                  # the same gesture, measured from this body's own shoulder
                h = J[up] - J['chest'] + (h - V(0.172 * m, 0, 0.175)) * self.reach
            tgt = pos['chest'] + G['hips'] @ h
            pole = G['chest'] @ V(*g('elbow' + s, (0.55 * m, 0.9, -0.25)))
            e, w = self.two_bone(root, tgt, pole, self.L['up'], self.L['lo'])
            # At rest the elbow points back (+Y); keep that axis on the pole side.
            R0 = basis(rd, V(0, 1, 0))
            fk(up, basis(e - root, pole) @ R0.transposed())
            fk(lo, basis(w - e, pole) @ R0.transposed())
            gr = g('grip' + s)
            if gr:                                               # blade axis (+Y forward at rest) and knuckles
                a, k = V(*gr[0]).normalized(), V(*gr[1])
                k = (k - a * k.dot(a)).normalized()
                f0 = V(0, -1, 0)
                A = Matrix((a, k, a.cross(k))).transposed()
                B = Matrix((f0, rd, f0.cross(rd))).transposed()
                fk(ha, A @ B.transposed())
            else:
                fk(ha, G[lo] @ euler(*g('wrist' + s, (0, 0, 0))))
            c = g('curl' + s, 0.18)
            for f in rigging.FINGERS:
                for i in (1, 2, 3):
                    n = f'{f}{i}{s}'
                    if n not in J:
                        continue
                    if f == 'thumb':
                        ax, an = (rd * 0.9 + V(0, 0.35, 0)).normalized(), c * (0.12, 0.55, 0.65)[i - 1]
                    else:
                        ax, an = V(0, 1, 0) * m, c * (1.30, 1.62, 1.05)[i - 1]
                    fk(n, G[rigging.PARENT[n]] @ Matrix.Rotation(an, 3, ax))
            p, yaw, pitch = g('foot' + s, ((0.10 * m, 0, 0), 8 * m, 0))
            F = Matrix.Rotation(math.radians(yaw), 3, 'Z') @ Matrix.Rotation(math.radians(pitch), 3, 'X')
            ank = J['foot' + s]
            piv = V(0, -0.10 if pitch > 0 else 0.05, -ank.z + 0.012)      # roll over the ball or the heel
            tgt = V(p[0], p[1] * self.step, p[2] * self.step) + V(0, 0, ank.z) + piv - F @ piv
            root = pos['hips'] + G['hips'] @ (J['thigh' + s] - J['hips'])
            y = math.radians(yaw * 0.7 + g('hipR', (0, 0, 0))[2] * 0.4)
            pole = V(math.sin(y) + 0.10 * m, -math.cos(y), 0.05)
            kn, an = self.two_bone(root, tgt, pole, self.L['th'], self.L['sh'])
            R0 = basis(V(0, 0, -1), V(0, -1, 0))
            fk('thigh' + s, basis(kn - root, pole) @ R0.transposed())
            fk('shin' + s, basis(an - kn, pole) @ R0.transposed())
            fk('foot' + s, F)
            if 'weapon' + s in J:
                fk('weapon' + s, G[ha])
        lag = g('lag', (0, 0, 0))
        for n, k in (('cape1', 0.5), ('cape2', 0.9), ('cape3', 1.2), ('hair1', 0.35), ('hair2', 0.6)):
            if n in J:                                           # hang from gravity rather than follow the torso
                p = rigging.PARENT[n]
                on = {'cape1': 'spine', 'cape2': 'hips'}.get(n, p)       # the cape lies along the back, then hangs off the hips
                hang = {'cape1': 0.0, 'cape2': 0.35, 'cape3': 0.75}.get(n, 0.45)
                keep = G[on].to_quaternion().slerp(Quaternion(), hang).to_matrix()
                fk(n, keep @ euler(-lag[0] * k, lag[1] * k, lag[2] * k * (0.5 if n[0] == 'c' else 1)))   # trailing behind = hanging end towards +Y
        for n in self.order:
            if n not in G:
                fk(n, G[rigging.PARENT[n]])
        out = {}
        for n in self.order:
            p = rigging.PARENT.get(n)
            local = (G[p].transposed() @ G[n]) if p else G[n]
            out[n] = (self.rest[n].transposed() @ local @ self.rest[n]).to_quaternion()
        out['_hip'] = self.rest['hips'].transposed() @ V(*g('hip', (0, 0, 0))) * self.step
        return out

    @staticmethod
    def two_bone(root, tgt, pole, a, b):
        t = tgt - root
        D = min(max(t.length, abs(a - b) + 0.02), a + b - 0.003)
        t.normalize()
        c = max(-1, min(1, (a * a + D * D - b * b) / (2 * a * D)))
        pl = pole - t * pole.dot(t)
        pl = pl.normalized() if pl.length > 1e-5 else t.orthogonal().normalized()
        return root + t * (c * a) + pl * (a * math.sqrt(1 - c * c)), root + t * D


def blend(a, b, t):
    if a is None or b is None:
        return b if t > 0.5 else a
    if isinstance(a, (int, float)):
        return a + (b - a) * t
    return tuple(blend(x, y, t) for x, y in zip(a, b))


def mix(A, B, t):
    return {k: blend(A.get(k, B.get(k)), B.get(k, A.get(k)), t) for k in {*A, *B}}


EASE = {'io': lambda t: t * t * (3 - 2 * t), 'in': lambda t: t ** 2.4, 'out': lambda t: 1 - (1 - t) ** 2.6, 'lin': lambda t: t}


def keyed(keys):
    """[(time, ease, pose changes)]: each key inherits what it does not mention."""
    full, prev = [], {}
    for t, e, p in keys:
        prev = {**prev, **p}
        full.append((t, e, prev))

    def f(t):
        for i in range(1, len(full)):
            if t <= full[i][0]:
                a, b = full[i - 1], full[i]
                return mix(a[2], b[2], EASE[b[1]]((t - a[0]) / (b[0] - a[0])))
        return full[-1][2]
    return f, full[-1][0]


def clips(spec):
    armed = spec['weapon']['kind'] != 'none'
    staff, dual = spec['weapon']['kind'] == 'staff', spec['weapon']['kind'] == 'daggers'
    big = spec['weapon']['kind'] == 'greatsword'
    S, pi2 = math.sin, 2 * math.pi
    cR = 1.0 if armed else 0.22
    cL = 1.0 if dual else 0.26
    held = ((-0.10, -0.86, -0.50), (-0.05, -0.30, -1)) if not staff else ((-0.04, -0.10, 1), (-0.1, -1, -0.1))
    if big:
        held = ((-0.16, -0.60, -0.62), (-0.05, -0.4, -1))
    heldL = ((0.10, -0.86, -0.50), (0.05, -0.30, -1)) if dual else None
    hR = (-0.315, -0.045, -0.375) if not staff else (-0.34, -0.20, -0.22)

    def idle(t):
        b = S(t / 3.2 * pi2)
        b2 = S(t / 3.2 * pi2 - 0.7)
        return {'hip': (0.022, 0, -0.022 - 0.004 * b), 'hipR': (0, -2.2, -7), 'sp': (1.5 + 1.1 * b, 3.0, 5), 'hd': (1 - 0.8 * b2, 1.5, 4 + 1.2 * S(t / 3.2 * pi2 + 1)),
                'handR': (hR[0], hR[1], hR[2] + 0.006 * b2), 'handL': (0.300, -0.030, -0.410 + 0.006 * b2), 'elbowR': (-0.7, 0.75, -0.1), 'elbowL': (0.7, 0.8, -0.1),
                'gripR': held if armed else None, 'gripL': heldL, 'curlR': cR, 'curlL': cL, 'footL': ((0.115, 0.030, 0), 20, 0), 'footR': ((-0.105, -0.055, 0), -9, 0), 'lag': (-1.5 + 1.2 * b2, 0.8 * b, 0)}

    def gait(T, stance, stride, lift, lean, arm, bob, run):
        def foot(p, m):
            if p < stance:
                k = p / stance
                y, z = 0.5 - k, 0.0
                pitch = (k - 0.62) / 0.38 * (34 if run else 26) if k > 0.62 else (-(0.16 - k) / 0.16 * (6 if run else 17) if k < 0.16 else 0)
            else:
                k = (p - stance) / (1 - stance)
                y, z = -0.5 + EASE['io'](k), S(k * math.pi) * lift
                pitch = blend(34 if run else 26, -6 if run else -17, min(1, k * 1.15)) + (28 * S(k * math.pi) if run else 0)
            return ((0.062 if run else 0.080) * m, -y * stride - 0.02, z), 4 * m, pitch

        def f(t):
            p = (t / T) % 1
            s, c2 = S(p * pi2), math.cos(p * 2 * pi2)
            q = {'hip': (0.014 * math.cos(p * pi2), 0, -0.040 - (0.030 if run else 0) + bob * c2 * (-1 if run else 1)), 'hipR': (lean * 0.45, 2.0 * math.cos(p * pi2), -7 * math.cos(p * pi2)),
                 'sp': (lean * 0.6, 0, 13 * math.cos(p * pi2)), 'hd': (-lean * 0.75, 0, -6 * math.cos(p * pi2)),
                 'footR': foot(p, -1), 'footL': foot((p + 0.5) % 1, 1), 'curlR': cR, 'curlL': 0.7 if run else cL, 'gripR': held if armed else None, 'gripL': heldL,
                 'elbowR': (-0.35, 1, -0.2), 'elbowL': (0.35, 1, -0.2), 'lag': (-(28 if run else 10) - 3 * c2, 3 * s, 0)}
            a = math.cos(p * pi2) * arm
            q['handL'] = (0.235 if run else 0.255, -0.045 - a - (0.10 if run else 0), (-0.24 if run else -0.405) + abs(a) * 0.22)
            k = 0.45 if armed else 1
            q['handR'] = (-0.285, -0.050 + a * k - (0.04 if run else 0), (-0.32 if run else -0.385) + abs(a) * 0.15)
            if staff:
                q['handR'] = (-0.33, -0.20 + a * 0.3, -0.22)
            return q
        return f
    guardL = {'handL': (0.20, -0.30, -0.22), 'elbowL': (0.8, 0.3, -0.7)}
    two = big
    ready = {'hip': (0, 0.0, -0.090), 'hipR': (5, 0, 24), 'sp': (6, 0, 10), 'hd': (-5, 0, -32), 'handR': (-0.20, -0.30, -0.20), 'elbowR': (-0.8, 0.35, -0.6), 'gripR': ((0.18, -0.72, 0.66), (0.0, -0.8, -0.6)), 'curlR': cR, 'curlL': 0.55, 'gripL': None,
             'footL': ((0.125, 0.190, 0), 42, 0), 'footR': ((-0.105, -0.210, 0), -4, 0), 'lag': (-4, 0, 0), **guardL}
    if dual:
        ready.update(gripL=((-0.2, -0.75, 0.6), (0.0, -0.8, -0.6)), curlL=1.0, handL=(0.20, -0.34, -0.12))

    def L(p):                                                      # two-handed grips keep the off hand on the hilt
        if two and p.get('gripR'):
            a = V(*p['gripR'][0]).normalized()
            h = V(*p['handR']) - a * 0.16
            p.update(handL=tuple(h), gripL=(p['gripR'][0], p['gripR'][1]), curlL=1.0)
        return p
    # A right-to-left cut, a rising return and an overhead finisher.
    slash, n1 = keyed([
        (0.00, 'lin', L({**ready})),
        (0.26, 'io', L({'hip': (-0.02, 0.05, -0.100), 'hipR': (4, 0, -22), 'sp': (2, 0, -38), 'hd': (0, 0, 46), 'handR': (-0.34, 0.06, 0.05), 'elbowR': (-0.9, 0.35, -0.25), 'gripR': ((-0.55, 0.72, 0.42), (-0.55, -0.35, 0.5)), 'lag': (4, 0, -10)})),
        (0.40, 'in', L({'hip': (0.01, -0.06, -0.125), 'hipR': (9, 0, 18), 'sp': (11, 0, 14), 'hd': (-6, 0, -20), 'handR': (-0.02, -0.46, -0.08), 'gripR': ((-0.35, -0.93, 0.05), (0.93, -0.35, -0.1)), 'footR': ((-0.10, -0.300, 0), 0, 0), 'lag': (-10, 0, 26)})),
        (0.52, 'out', L({'hipR': (8, 0, 34), 'sp': (9, 0, 40), 'hd': (-4, 0, -58), 'handR': (0.26, -0.24, -0.20), 'gripR': ((0.90, -0.18, -0.36), (0.2, 0.95, 0.1)), 'lag': (-6, 0, 34)})),
        (0.72, 'io', L({'hip': (0.02, -0.05, -0.120), 'sp': (12, 0, 46), 'hd': (-6, 0, -62), 'handR': (0.28, -0.14, -0.28), 'gripR': ((0.72, 0.42, -0.55), (0.1, 0.8, 0.6)), 'lag': (-2, 0, 10)})),
        (0.86, 'in', L({'hip': (0, -0.10, -0.080), 'hipR': (4, 0, 4), 'sp': (0, 0, 4), 'hd': (-3, 0, -6), 'handR': (0.0, -0.46, 0.02), 'gripR': ((0.20, -0.90, 0.38), (-0.88, -0.1, 0.45)), 'lag': (-8, 0, -24)})),
        (0.98, 'out', L({'hip': (-0.01, -0.10, -0.050), 'hipR': (0, 0, -14), 'sp': (-7, 0, -26), 'hd': (3, 0, 34), 'handR': (-0.22, -0.16, 0.30), 'elbowR': (-1, 0.0, 0.2), 'gripR': ((-0.42, 0.45, 0.80), (-0.4, -0.7, 0.3)), 'lag': (-12, 0, -26)})),
        (1.18, 'io', L({'hip': (0, -0.06, -0.030), 'sp': (-13, 0, -10), 'hd': (8, 0, 20), 'handR': (-0.08, -0.04, 0.40), 'gripR': ((-0.05, 0.80, 0.55), (0, -0.55, 0.8)), 'footL': ((0.120, 0.050, 0.06), 20, 20), 'lag': (6, 0, 0)})),
        (1.31, 'in', L({'hip': (0, -0.20, -0.180), 'hipR': (15, 0, 4), 'sp': (27, 0, 6), 'hd': (-26, 0, -6), 'handR': (-0.03, -0.48, -0.18), 'elbowR': (-0.8, 0.4, -0.5), 'gripR': ((0, -0.96, -0.20), (0, -0.2, -1)), 'footL': ((0.115, -0.360, 0), 10, 0), 'footR': ((-0.115, 0.180, 0), -28, 24), 'lag': (-34, 0, 0)})),
        (1.62, 'out', L({'hip': (0, -0.21, -0.205), 'sp': (30, 0, 6), 'handR': (-0.03, -0.44, -0.30), 'gripR': ((0, -0.88, -0.44), (0, 0.4, -0.9)), 'lag': (-6, 0, 0)})),
        (2.10, 'io', L({**ready, 'hip': (0, 0.0, -0.090)})),
    ])
    guard = lambda t: mix(L(dict(ready)), {k: L({**ready, 'hip': (0.004, 0.0, -0.102), 'sp': (8, 0, 11), 'handR': (-0.20, -0.30, -0.212)})[k] for k in L(dict(ready))}, 0.5 - 0.5 * math.cos(t / 2.0 * pi2))
    out = [('idle', idle, 3.2, True), ('walk', gait(1.08, 0.60, 0.66, 0.085, 4, 0.155, 0.012, False), 1.08, True), ('run', gait(0.66, 0.40, 1.02, 0.20, 15, 0.20, 0.026, True), 0.66, True), ('guard', guard, 2.0, True)]
    if armed and not staff:
        out.append(('combo', slash, n1, False))
    if staff:
        up = {**ready, 'gripR': ((0.0, -0.15, 1), (-0.1, -1, 0)), 'handR': (-0.26, -0.30, -0.15)}
        cast, n2 = keyed([(0, 'lin', up), (0.5, 'io', {'hip': (0, 0.05, -0.05), 'sp': (-10, 0, -12), 'hd': (6, 0, 10), 'handR': (-0.24, -0.14, 0.22), 'handL': (0.30, -0.18, 0.18), 'curlL': 0.05, 'lag': (8, 0, 0)}),
                          (0.68, 'in', {'hip': (0, -0.12, -0.12), 'hipR': (8, 0, 0), 'sp': (14, 0, 8), 'hd': (-10, 0, -6), 'handR': (-0.10, -0.48, -0.02), 'gripR': ((0.05, -0.55, 0.85), (-0.1, -0.8, -0.5)), 'handL': (0.16, -0.46, 0.04), 'lag': (-24, 0, 0)}),
                          (1.15, 'out', {'sp': (15, 0, 8), 'lag': (-10, 0, 0)}), (1.8, 'io', up)])
        out[3] = ('guard', lambda t: mix(up, {**up, 'sp': (8, 0, 11)}, 0.5 - 0.5 * math.cos(t / 2.0 * pi2)), 2.0, True)
        out.append(('cast', cast, n2, False))
    return out


def build(P, spec, ob, progress=lambda *_: None):
    S = Solver(P, ob)
    bpy.context.scene.render.fps = FPS
    for b in ob.pose.bones:
        b.rotation_mode = 'QUATERNION'
    ad = ob.animation_data_create()
    info = []
    todo = clips(spec)
    for ci, (name, f, dur, loop) in enumerate(todo):
        act = bpy.data.actions.new(name)
        act.use_fake_user = True
        ad.action = act
        n = max(2, round(dur * FPS))
        last = {}
        for i in range(n + 1):
            q = S.solve(f(min(dur, i * dur / n)))
            for b in ob.pose.bones:
                r = q[b.name]
                if b.name in last and last[b.name].dot(r) < 0:
                    r.negate()
                last[b.name] = r
                b.rotation_quaternion = r
                b.keyframe_insert('rotation_quaternion', frame=i)
            ob.pose.bones['hips'].location = q['_hip']
            ob.pose.bones['hips'].keyframe_insert('location', frame=i)
        tr = ad.nla_tracks.new()
        tr.name = name
        tr.strips.new(name, 0, act)
        tr.mute = True
        ad.action = None
        info.append({'name': name, 'seconds': round(n / FPS, 3), 'loop': loop})
        progress((ci + 1) / len(todo))
    for b in ob.pose.bones:
        b.rotation_quaternion = (1, 0, 0, 0)
        b.location = (0, 0, 0)
    for t in ad.nla_tracks:
        t.mute = False
    return info
