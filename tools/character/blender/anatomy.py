"""Skeleton layout and anatomical distance fields: head, neck, torso, limbs, hands."""
import numpy as np
from sdf import (F, v, capsule, chain, ellipsoid, box, smin, smax, carve, mirror, rot, smoothstep, length)


class Plan:
    """Geometry planning: every later stage reads its joints and proportions from here."""

    def __init__(self, spec):
        b = spec['body']
        self.female = b['sex'] == 'female'
        self.k = b['height'] / 1.78          # everything is authored at 1.78 m, scaled at the end
        self.muscle = b['muscle']            # 0..1
        self.age = b['age']
        sh = 0.172 if self.female else 0.198
        self.arm_angle = np.radians(50)      # A-pose, below horizontal
        self.arm_dir = v(np.cos(self.arm_angle), 0, -np.sin(self.arm_angle))
        U, L = 0.283, 0.255
        S = v(sh, 0, 1.425)
        E, W = S + self.arm_dir * U, S + self.arm_dir * (U + L)
        hx = 0.092
        J = {
            'hips': v(0, 0, 0.98), 'spine': v(0, 0, 1.10), 'chest': v(0, 0, 1.25), 'neck': v(0, 0, 1.475), 'head': v(0, 0, 1.565),
            'upperL': S, 'foreL': E, 'handL': W, 'thighL': v(hx, 0, 0.955), 'shinL': v(hx, 0, 0.505), 'footL': v(hx, 0, 0.085),
        }
        # fingers: hand frame is (along arm, forward = -Y, out = back of hand)
        d = self.arm_dir
        self.hand_out = v(np.sin(self.arm_angle), 0, np.cos(self.arm_angle))
        self.hand_fwd = v(0, -1, 0)
        s = 0.92 if self.female else 1.04
        self.hand_s = s
        curl = 0.16
        self.fingers = {}
        for name, off, base, lens, r in (
            ('index', 0.026, 0.088, (0.041, 0.025, 0.021), 0.0092), ('middle', 0.0055, 0.092, (0.045, 0.028, 0.022), 0.0095),
            ('ring', -0.0145, 0.089, (0.041, 0.026, 0.021), 0.009), ('pinky', -0.033, 0.081, (0.032, 0.02, 0.018), 0.0078)):
            p = W + (d * base + self.hand_fwd * off) * s
            pts, ang = [p], 0.06 + (0.05 if name == 'pinky' else 0)
            for l in lens:
                ang += curl
                pts.append(pts[-1] + (d * np.cos(ang) - self.hand_out * np.sin(ang) + self.hand_fwd * off * 1.1) * l * s)
            self.fingers[name] = (np.array(pts, F), r * s)
        p = W + (d * 0.024 + self.hand_fwd * 0.024 - self.hand_out * 0.006) * s
        dirs = [(0.62, 0.72, -0.32), (0.8, 0.52, -0.3), (0.92, 0.3, -0.24)]
        pts = [p]
        for (a, b2, c), l in zip(dirs, (0.045, 0.034, 0.028)):
            t = d * a + self.hand_fwd * b2 + self.hand_out * c
            pts.append(pts[-1] + t / np.linalg.norm(t) * l * s)
        self.fingers['thumb'] = (np.array(pts, F), 0.0108 * s)
        for n, (pts, _) in self.fingers.items():
            for i in range(3):
                J[f'{n}{i + 1}L'] = pts[i]
        for n in list(J):
            if n.endswith('L'):
                J[n[:-1] + 'R'] = J[n] * v(-1, 1, 1)
        self.J = J
        self.S, self.E, self.W = S, E, W
        self.eye_z = 1.565 + 0.118       # eye line, chin is 0.115 below
        self.O = v(0, 0, self.eye_z)     # origin of the head frame
        f = spec['face']
        self.eye = v(0.0312, 0.0655, 0.0)  # (x, forward, up) in the head frame
        self.eye_r = 0.0142
        self.eye_open = f['eye_open']
        self.eye_tilt = f['eye_tilt']
        self.face = f
        fe = self.female
        self.mouth_z = -0.0640 if fe else -0.0668
        self.eye_w, self.lid_up, self.lid_dn = (0.0163, 0.0066 * self.eye_open, 0.0046 * self.eye_open) if fe else (0.0154, 0.0066 * self.eye_open, 0.0046 * self.eye_open)

    def head_local(self, p):
        q = p - self.O
        return np.stack([q[:, 0], -q[:, 1], q[:, 2]], 1)

    def head_world(self, q):
        q = np.asarray(q, F).reshape(-1, 3)
        return np.stack([q[:, 0], -q[:, 1], q[:, 2]], 1) + self.O

    # ------------------------------------------------------------------ face
    def lid_opening(self, q):
        """Signed 'outside the eye opening' measure on the lid sphere, for |x| mirrored points."""
        x = q[:, 0] - self.eye[0]
        t = np.clip(x / self.eye_w, -1.2, 1.2)
        z = q[:, 2] - self.eye[2] - x * self.eye_tilt
        up = self.lid_up * (1 - np.abs(t + 0.08) ** 2.3)
        dn = -self.lid_dn * (1 - np.abs(t - 0.12) ** 2.4)
        return np.maximum(z - up, dn - z)

    def hair_hull(self, p):
        """Featureless head volume for hair to flow over: no nose, lips or ears to snag on."""
        q = mirror(self.head_local(p))
        d = ellipsoid(q, (0, -0.020, 0.036), (0.0790, 0.0980, 0.0845))
        d = smin(d, ellipsoid(q, (0, 0.024, -0.020), (0.066, 0.074, 0.092)), 0.05)
        return smin(d, capsule(q, (0, -0.022, -0.05), (0, -0.016, -0.24), 0.053 if self.female else 0.058, 0.060 if self.female else 0.066), 0.05)

    def head(self, p, ears=True):
        """Head and neck. Deliberately anatomical order: skull, masses, planes, features."""
        q = mirror(self.head_local(p))
        fem = self.female
        x, f, z = q[:, 0], q[:, 1], q[:, 2]
        d = ellipsoid(q, (0, -0.020, 0.036), (0.0765, 0.0965, 0.083))
        d = smin(d, ellipsoid(q, (0, 0.030, 0.030), (0.060, 0.056, 0.060)), 0.03)       # frontal bone
        jw = 0.0435 if fem else 0.053
        d = smin(d, ellipsoid(q, (0, 0.030, -0.036), (0.0535 if fem else 0.060, 0.053, 0.064)), 0.03)
        ch = -0.0985 if fem else -0.104
        d = smin(d, capsule(q, (jw, -0.006, -0.058), (0.0105 if fem else 0.019, 0.066, ch + 0.004), 0.0130 if fem else 0.0138, 0.0110 if fem else 0.0125), 0.03)
        d = smin(d, capsule(q, (jw + 0.004, -0.010, -0.018), (jw, -0.006, -0.060), 0.016, 0.0135), 0.03)
        d = smin(d, ellipsoid(q, (0, 0.0715, ch + 0.002), (0.0135 if fem else 0.021, 0.0130, 0.0115)), 0.02)   # chin
        d = smin(d, ellipsoid(q, (0.043, 0.053, -0.021), (0.021, 0.0185, 0.0135)), 0.024)          # zygomatic
        d = smin(d, ellipsoid(q, (0.027, 0.0655, -0.043), (0.0215, 0.0175, 0.0245) if fem else (0.019, 0.017, 0.023)), 0.024)            # cheek fat
        d = smin(d, ellipsoid(q, (0, 0.077, -0.066), (0.024, 0.0145, 0.020)), 0.022)               # muzzle
        br = 0.0068 if fem else 0.0105
        d = smin(d, capsule(q, (0.012, 0.0800, 0.0165), (0.046, 0.0635, 0.0175), br, br * 0.82), 0.02)  # brow
        d = carve(d, ellipsoid(q, (0.0315, 0.096, 0.0005), (0.0185, 0.0175, 0.0118)), 0.016)       # orbit
        d = carve(d, ellipsoid(q, (0.058, 0.030, -0.052), (0.012, 0.030, 0.018)), 0.03) if not fem else d
        # nose: bridge, cartilage tip, wings, nostrils, columella
        nw, nl = (0.0046, 0.1025) if fem else (0.0068, 0.108)
        n = capsule(q, (0, 0.0795, 0.012), (0, nl - 0.0045, -0.030), nw * 0.95, nw * 1.18)
        n = smin(n, ellipsoid(q, (0, nl - 0.003, -0.0335 if fem else -0.0365), (0.0078, 0.0080, 0.0070) if fem else (0.0092, 0.0088, 0.0078)), 0.008)
        n = smin(n, ellipsoid(q, (0.0092 if fem else 0.013, 0.0890, -0.0372 if fem else -0.0390), (0.0054, 0.0090, 0.0056) if fem else (0.0066, 0.0098, 0.0066)), 0.007)
        n = smin(n, capsule(q, (0, nl - 0.007, -0.0425), (0, 0.0850, -0.0460), 0.0036, 0.0040), 0.006)
        d = smin(d, n, 0.0135)
        d = carve(d, ellipsoid(q, (0.0062, 0.0935, -0.0465), (0.0030, 0.0052, 0.0040)), 0.0035)
        d = carve(d, capsule(q, (0, 0.0965, -0.049), (0, 0.0935, -0.0585), 0.0019, 0.0024), 0.006)  # philtrum
        # lips: two volumes meeting in a crease, corners tucked in
        m = self.face['mouth']
        mz, lw = self.mouth_z, 0.0222 * m
        t = np.clip(x / lw, 0, 1.3)
        mf = 0.0905 - 0.0155 * t ** 2
        fu = self.face['lips']
        cup = 0.0010 * np.exp(-((x - 0.006) / 0.0045) ** 2) - 0.0007 * np.exp(-(x / 0.003) ** 2)
        taper = np.clip(1 - t ** 2.4, 0.03, 1)
        hu, hl = 0.0037 * fu * taper, 0.0058 * fu * taper
        up = np.sqrt(((f - mf + 0.0008) / 0.0062) ** 2 + ((z - mz - hu * 0.75 - cup) / np.maximum(hu, 0.0006)) ** 2 + (np.maximum(t - 0.9, 0) * 6) ** 2)
        lo = np.sqrt(((f - mf + 0.0018) / 0.0068) ** 2 + ((z - mz + hl * 0.82) / np.maximum(hl, 0.0006)) ** 2 + (np.maximum(t - 0.86, 0) * 6) ** 2)
        past = np.maximum(x - lw * 0.90, 0) * 2.0                                                    # die out at the corners
        d = smin(d, (up - 1) * np.minimum(0.0052, hu + 0.0006) + past, 0.0034)
        d = smin(d, (lo - 1) * np.minimum(0.0058, hl + 0.0006) + past, 0.0036)
        seam = np.sqrt((z - mz + 0.0007 * np.cos(np.minimum(t, 1) * 3.0)) ** 2 + (np.maximum(np.abs(f - mf - 0.0035) - 0.004, 0)) ** 2 + (np.maximum(x - lw * 1.02, 0)) ** 2) - 0.00055
        d = carve(d, seam, 0.0032)
        d = carve(d, ellipsoid(q, (0, 0.0915, -0.0815), (0.014, 0.0052, 0.0042)), 0.010)            # mentolabial fold
        # eyelids: a skin shell over the eyeball, opened with an almond-shaped slit
        e = v(*self.eye)
        r = length(q - e)
        lid = np.maximum(r - (self.eye_r + 0.0019), 0.0 - (f - e[1]) - 0.002)
        d = smin(d, lid, 0.0052)
        crease = np.abs(self.lid_opening(q) - 0.0040) - 0.0003
        d = carve(d, np.maximum(np.maximum(crease, np.abs(r - self.eye_r - 0.0032) - 0.0014), -(z - 0.002)), 0.0022)
        op = np.maximum(self.lid_opening(q), -(f - e[1]))
        d = carve(d, np.maximum(op, r - 0.026), 0.0011)
        d = np.maximum(d, -(r - (self.eye_r - 0.0006)))                                             # hollow for the eyeball
        d = smin(d, ellipsoid(q, (self.eye[0] - self.eye_w - 0.0008, 0.0755, -0.0012 - self.eye_w * self.eye_tilt), (0.0030, 0.0028, 0.0024)), 0.002)  # tear duct
        if ears:
            R = rot('z', -0.38) @ rot('y', 0.16)
            c = (0.0755, -0.0095, -0.010)
            ear = ellipsoid(q, c, (0.0065, 0.0175, 0.0305), R)
            ear = smin(ear, ellipsoid(q, (0.0725, -0.004, -0.034), (0.0050, 0.0085, 0.0095), R), 0.008)
            ear = carve(ear, ellipsoid(q, (0.0835, -0.0075, -0.008), (0.0068, 0.0118, 0.0235), R), 0.004)
            ear = smin(ear, chain(q, [(0.0765, 0.0015, 0.004), (0.079, -0.0125, 0.008), (0.0785, -0.017, -0.006), (0.0755, -0.010, -0.024)], [0.0021, 0.0024, 0.0025, 0.0022]), 0.003)
            ear = smin(ear, ellipsoid(q, (0.0725, 0.0065, -0.015), (0.0042, 0.0036, 0.0060)), 0.004)  # tragus
            if self.face['ears'] == 'pointed':
                ear = smin(ear, chain(q, [(0.079, -0.016, 0.010), (0.092, -0.036, 0.036), (0.099, -0.052, 0.054)], [0.0088, 0.0052, 0.0012], 0.004), 0.010)
            d = smin(d, ear, 0.006)
        # neck
        nr = 0.0395 if fem else 0.0560
        d = smin(d, capsule(q, (0, -0.022, -0.070), (0, -0.014, -0.235), nr, nr * 1.10), 0.022)
        d = smin(d, capsule(q, (0.046, -0.022, -0.052), (0.012, 0.022, -0.215), 0.0095, 0.0080), 0.020)  # sternomastoid
        if not fem:
            d = smin(d, ellipsoid(q, (0, 0.036, -0.142), (0.0085, 0.0095, 0.012)), 0.014)
        return d

    # ------------------------------------------------------------------ body
    def torso(self, p):
        q = mirror(p)
        q[:, 1] *= -1                       # forward positive
        fem, mu = self.female, self.muscle
        w = (0.128, 0.110, 0.142) if fem else (0.142, 0.130, 0.140)
        d = ellipsoid(q, (0, 0.004, 1.300), (w[0], 0.098 if fem else 0.112, 0.165))                # ribcage
        d = smin(d, ellipsoid(q, (0, 0.002, 1.120), (w[1], 0.082, 0.115)), 0.07)                   # waist
        d = smin(d, ellipsoid(q, (0, -0.002, 0.975), (w[2], 0.102, 0.090)), 0.07)                  # pelvis
        d = smin(d, ellipsoid(q, (0.062, -0.052, 0.935), (0.072, 0.068, 0.075)), 0.045)            # glutes
        d = smin(d, capsule(q, (0.02, -0.012, 1.445), (self.S[0] - 0.012, -0.004, 1.428), 0.046 if fem else 0.056, 0.044 if fem else 0.054), 0.06)  # clavicle line
        d = smin(d, capsule(q, (0.0, -0.022, 1.50), (self.S[0] * 0.62, -0.026, 1.442), 0.040, 0.030), 0.05)  # trapezius
        d = smin(d, capsule(q, (0, -0.010, 1.44), (0, -0.016, 1.54), 0.050 if fem else 0.062, 0.047 if fem else 0.058), 0.04)
        if fem:
            d = smin(d, ellipsoid(q, (0.062, 0.074, 1.292), (0.054, 0.052, 0.054)), 0.030)
        else:
            d = smin(d, ellipsoid(q, (0.070, 0.076, 1.335), (0.072, 0.030 + 0.012 * mu, 0.050)), 0.028)  # pectorals
            d = smin(d, ellipsoid(q, (0.118, -0.040, 1.290), (0.044, 0.052, 0.110)), 0.04)               # latissimus
        d = carve(d, capsule(q, (0, -0.120, 1.02), (0, -0.130, 1.40), 0.010, 0.012), 0.035)              # spine furrow
        return d

    def arm(self, p):
        q = mirror(p)
        S, E, W, dr = self.S, self.E, self.W, self.arm_dir
        g = (0.84 if self.female else 1.0) * (0.92 + 0.22 * self.muscle)
        d = chain(q, [S, S + dr * 0.10, E], [0.050 * g, 0.044 * g, 0.036 * g])
        d = smin(d, ellipsoid(q, S + dr * 0.045 + self.hand_out * 0.012, (0.050 * g, 0.056 * g, 0.064 * g)), 0.03)   # deltoid
        d = smin(d, capsule(q, S + dr * 0.11 - v(0, 0.014, 0), S + dr * 0.20 - v(0, 0.012, 0), 0.034 * g, 0.030 * g), 0.02)  # biceps
        d = smin(d, chain(q, [E, E + dr * 0.075, W], [0.037 * g, 0.041 * g, 0.0245 * g]), 0.025)
        return d

    def leg(self, p):
        q = mirror(p)
        q[:, 1] *= -1
        x = self.J['thighL'][0]
        g = 1.0 + 0.10 * self.muscle + (0.02 if self.female else 0)
        d = chain(q, [(x + 0.004, -0.004, 0.94), (x + 0.004, 0.006, 0.76), (x, 0.004, 0.53)], [0.083 * g, 0.071 * g, 0.049 * g])
        d = smin(d, ellipsoid(q, (x + 0.012, 0.028, 0.74), (0.050 * g, 0.045 * g, 0.150)), 0.03)    # quadriceps
        d = smin(d, ellipsoid(q, (x, 0.030, 0.512), (0.034, 0.030, 0.040)), 0.025)                  # patella
        d = smin(d, chain(q, [(x, 0.0, 0.505), (x, -0.006, 0.37), (x, -0.002, 0.11)], [0.047 * g, 0.046 * g, 0.032]), 0.03)
        d = smin(d, ellipsoid(q, (x + 0.004, -0.030, 0.375), (0.041 * g, 0.037 * g, 0.092)), 0.025)  # calf
        return d

    def body(self, p):
        d = smin(self.torso(p), self.leg(p), 0.028)
        return smin(d, self.arm(p), 0.034)

    def hand(self, p, grow=0.0):
        """Left hand (mirror the input for the right one)."""
        q = mirror(p)
        W, d0, s = self.W, self.arm_dir, self.hand_s
        R = np.stack([d0, self.hand_fwd, self.hand_out], 1)
        d = box(q, W + (d0 * 0.052 - self.hand_fwd * 0.003) * s, v(0.041, 0.040, 0.0135) * s, 0.0125 * s, R)
        d = smin(d, capsule(q, W - d0 * 0.05, W + d0 * 0.03 * s, 0.0245 * s, 0.024 * s), 0.02)
        d = smin(d, ellipsoid(q, W + (d0 * 0.040 + self.hand_fwd * 0.024 - self.hand_out * 0.012) * s, (0.020 * s, 0.017 * s, 0.026 * s)), 0.014)
        fd = None
        for n, (pts, r) in self.fingers.items():
            e = chain(q, pts, [r * 1.06, r, r * 0.92, r * 0.78])
            for i in (1, 2):                                  # knuckles
                e = smin(e, ellipsoid(q, pts[i] + self.hand_out * r * 0.22, (r * 1.02,) * 3), 0.004)
            d = smin(d, e, 0.011 if n == 'thumb' else 0.0065) if fd is None else smin(d, e, 0.004)
        return d - grow
