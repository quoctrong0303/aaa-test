// IK-driven humanoid: poses describe hips, spine, hand targets, blade direction and foot
// targets; the solver produces bone rotations. Everything is skinned to one skeleton.
import * as THREE from 'three';
import { boxUV, clean, xf, M, weld } from '../gfx/geo.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { lerp, clamp, Ease } from '../core/utils.js';

const V3 = THREE.Vector3, Q4 = THREE.Quaternion;
const UP = new V3(0, 1, 0), DOWN = new V3(0, -1, 0);
export const CH = { hip: 3, hipR: 3, sp: 3, hd: 3, rh: 3, lh: 3, fr: 5, fl: 5, ex: 3 }; // ex: [grip weight, wing open, body flip]

export const makePose = () => ({ hip: [0, 0, 0], hipR: [0, 0, 0], sp: [0, 0, 0], hd: [0, 0, 0], rh: [-0.3, -0.35, 0.15], lh: [0.3, -0.4, 0.1], fr: [-0.14, 0, 0, 0, 0], fl: [0.14, 0, 0, 0, 0], ex: [0, 0, 0], bq: new Q4() });
export function copyPose(a, b) { for (const k in CH) for (let i = 0; i < CH[k]; i++) a[k][i] = b[k][i]; a.bq.copy(b.bq); return a; }
const _a = new V3(), _b = new V3(), _c = new V3(), _d = new V3(), _m = new THREE.Matrix4(), _q = new Q4(), _q2 = new Q4(), _e = new THREE.Euler();
// Hand positions interpolate on an arc around the chest, not through it.
function arc(o, a, b, t) { const la = Math.hypot(...a), lb = Math.hypot(...b); _a.set(...a).divideScalar(la || 1); _b.set(...b).divideScalar(lb || 1); _q.setFromUnitVectors(_a, _b); _q2.identity().slerp(_q, t); _a.applyQuaternion(_q2).multiplyScalar(lerp(la, lb, t)); o[0] = _a.x; o[1] = _a.y; o[2] = _a.z; }
export function mixPose(o, a, b, t) {
  for (const k in CH) { if (k === 'rh' || k === 'lh') arc(o[k], a[k], b[k], t); else for (let i = 0; i < CH[k]; i++) o[k][i] = lerp(a[k][i], b[k][i], t); }
  o.bq.slerpQuaternions(a.bq, b.bq, t); return o;
}
export function bladeQuat(dir, axis, out = new Q4()) { const y = _a.set(...dir).normalize(), x = _b.set(...axis).cross(y); if (x.lengthSq() < 1e-4) x.set(1, 0, 0).cross(y); x.normalize(); const z = _c.crossVectors(x, y); return out.setFromRotationMatrix(_m.makeBasis(x, y, z)); }

// keys: [{t, e?, hip, ..., bd:[dir], ax:[swing axis]}]; channels inherit from the previous key.
export function clip(base, keys, meta = {}) {
  const out = []; let prev = copyPose(makePose(), base), ax = [0, 1, 0];
  for (const k of keys) { const p = copyPose(makePose(), k.base ? k.base : prev); for (const c in CH) if (k[c]) k[c].forEach((v, i) => (p[c][i] = v)); if (k.ax) ax = k.ax; if (k.bd) bladeQuat(k.bd, ax, p.bq); if (out.length && out[out.length - 1].p.bq.dot(p.bq) < 0) p.bq.set(-p.bq.x, -p.bq.y, -p.bq.z, -p.bq.w); out.push({ t: k.t, e: Ease[k.e || 'io'], p }); prev = p; }
  return { keys: out, len: out[out.length - 1].t, ...meta };
}
export function sample(c, t, o) {
  const K = c.keys; if (c.loop) t %= c.len; if (t <= K[0].t) return copyPose(o, K[0].p);
  for (let i = 1; i < K.length; i++) if (t < K[i].t) return mixPose(o, K[i - 1].p, K[i].p, K[i].e((t - K[i - 1].t) / (K[i].t - K[i - 1].t)));
  return copyPose(o, K[K.length - 1].p);
}

export class Humanoid {
  constructor(d, build, material) {
    this.d = d = { hipH: 1.0, thigh: 0.46, shin: 0.45, ankle: 0.09, hipW: 0.1, spine: 0.14, chest: 0.2, neck: 0.27, head: 0.09, shW: 0.21, shY: 0.17, upper: 0.29, fore: 0.27, grip: -0.24, ...d };
    this.group = new THREE.Group(); this.pivot = new THREE.Group(); this.group.add(this.pivot);
    const B = (this.b = {}), bone = (n, p, x, y, z) => { const b = (B[n] = new THREE.Bone()); b.name = n; b.position.set(x, y, z); (p ? B[p] : this.pivot).add(b); };
    bone('hips', null, 0, d.hipH, 0); bone('spine', 'hips', 0, d.spine, 0); bone('chest', 'spine', 0, d.chest, 0); bone('neck', 'chest', 0, d.neck, 0); bone('head', 'neck', 0, d.head, 0.01);
    for (const [s, n] of [[-1, 'R'], [1, 'L']]) { bone('upper' + n, 'chest', s * d.shW, d.shY, 0); bone('fore' + n, 'upper' + n, 0, -d.upper, 0); bone('hand' + n, 'fore' + n, 0, -d.fore, 0); bone('thigh' + n, 'hips', s * d.hipW, -0.02, 0); bone('shin' + n, 'thigh' + n, 0, -d.thigh, 0); bone('foot' + n, 'shin' + n, 0, -d.shin, 0); }
    this.group.updateMatrixWorld(true);
    // gather parts
    const names = Object.keys(B), parts = [];
    const add = (bn, look, geo, m) => {
      let g = clean(boxUV(m ? xf(geo, m) : geo.clone(), 0.9)); if (!m) g = clean(g); g.applyMatrix4(B[bn].matrixWorld); const n = g.attributes.position.count, col = new Float32Array(n * 3), pbr = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), id = names.indexOf(bn);
      for (let i = 0; i < n; i++) { col.set(look.c, i * 3); pbr.set([look.m ?? 0, look.r ?? 0.8, look.e ?? 0], i * 3); si[i * 4] = id; sw[i * 4] = 1; }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('pbr', new THREE.BufferAttribute(pbr, 3)); g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); parts.push(g);
    };
    const geo = build.cache || (build(add, d), (build.cache = weld(mergeGeometries(parts))));
    this.mat = material; this.u = material.userData.u; this.mesh = new THREE.SkinnedMesh(geo, material); this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.frustumCulled = false;
    this.pivot.add(this.mesh); this.mesh.bind(new THREE.Skeleton(names.map((n) => B[n])));
    this.pose = makePose(); this.from = makePose(); this.tmp = makePose(); this.bt = 1; this.bl = 1; this.lean = new V3();
    this.r = {}; for (const n of names) this.r[n] = { p: new V3(), q: new Q4() }; this.base = new V3(); this.tip = new V3();
  }
  blend(time = 0.15) { copyPose(this.from, this.pose); this.bt = 0; this.bl = Math.max(time, 0.001); }
  // Feed the wanted pose; crossfades from the pose held when blend() was called.
  apply(target, dt) { if (this.bt < this.bl) { this.bt += dt; const k = clamp(this.bt / this.bl); mixPose(this.tmp, this.from, target, k * k * (3 - 2 * k)); copyPose(this.pose, this.tmp); } else copyPose(this.pose, target); this.solve(); }
  set(n, parent, q, off) { const r = this.r[n]; r.q.copy(q); if (parent) { const pr = this.r[parent]; r.p.copy(this.b[n].position).applyQuaternion(pr.q).add(pr.p); this.b[n].quaternion.copy(_q2.copy(pr.q).invert().multiply(q)); } else this.b[n].quaternion.copy(q); }
  limb(up, low, end, parent, target, pole, l1, l2) {
    const s = this.b[up], root = this.r[up].p.copy(s.position).applyQuaternion(this.r[parent].q).add(this.r[parent].p), t = _a.copy(target).sub(root); let D = clamp(t.length(), Math.abs(l1 - l2) + 0.02, l1 + l2 - 0.004); const dir = t.normalize();
    const cos = clamp((l1 * l1 + D * D - l2 * l2) / (2 * l1 * D), -1, 1), h = Math.sqrt(1 - cos * cos) * l1; const pl = _b.copy(pole).addScaledVector(dir, -pole.dot(dir)); if (pl.lengthSq() < 1e-5) pl.set(0, 0, 1); pl.normalize();
    const elbow = _c.copy(root).addScaledVector(dir, cos * l1).addScaledVector(pl, h), wrist = _d.copy(root).addScaledVector(dir, D);
    const orient = (from, to, o) => { const y = new V3().subVectors(from, to).normalize(), x = new V3().crossVectors(y, pl).normalize(), z = new V3().crossVectors(x, y); return o.setFromRotationMatrix(_m.makeBasis(x, y, z)); };
    const q1 = orient(root, elbow, new Q4()), q2 = orient(elbow, wrist, new Q4()); this.set(up, parent, q1); this.set(low, up, q2); this.r[end].p.copy(this.b[end].position).applyQuaternion(q2).add(this.r[low].p); return q2;
  }
  solve() {
    const p = this.pose, d = this.d, r = this.r, eu = (a, k = 1) => new Q4().setFromEuler(_e.set(a[0] * k, a[1] * k, a[2] * k, 'YXZ'));
    this.pivot.rotation.x = p.ex[2]; if (p.ex[2]) { const c = d.hipH * 0.4; this.pivot.position.set(0, c - Math.cos(p.ex[2]) * c, -Math.sin(p.ex[2]) * c); } else this.pivot.position.set(0, 0, 0);
    this.b.hips.position.set(p.hip[0], d.hipH + p.hip[1], p.hip[2]); r.hips.p.copy(this.b.hips.position); const hq = eu(p.hipR); this.set('hips', null, hq);
    const sq = eu([p.sp[0] + this.lean.x, p.sp[1] + this.lean.y, p.sp[2] + this.lean.z], 0.5); this.set('spine', 'hips', hq.clone().multiply(sq)); this.set('chest', 'spine', r.spine.q.clone().multiply(sq));
    // the head counters part of the torso twist so the gaze stays on the enemy
    const hd = eu([p.hd[0] - (p.sp[0] + p.hipR[0]) * 0.7, p.hd[1] - (p.sp[1] + p.hipR[1]) * 0.75, p.hd[2]]); this.set('neck', 'chest', r.chest.q.clone().slerp(r.chest.q.clone().multiply(hd), 0.5)); this.set('head', 'neck', r.chest.q.clone().multiply(hd));
    const cp = r.chest.p, tw = p.sp[1] + p.hipR[1], ct = Math.cos(tw * 0.6), st = Math.sin(tw * 0.6);
    const pole = (x, y, z) => new V3(x * ct + z * st, y, -x * st + z * ct);
    this.limb('upperR', 'foreR', 'handR', 'chest', new V3(...p.rh).add(cp), pole(-0.75, -0.6, -0.5), d.upper, d.fore); this.set('handR', 'foreR', p.bq);
    const lt = new V3(...p.lh).add(cp), g = p.ex[0]; if (g > 0) lt.lerp(new V3(0, d.grip, 0).applyQuaternion(p.bq).add(r.handR.p), g);
    const lq = this.limb('upperL', 'foreL', 'handL', 'chest', lt, pole(0.75, -0.6, -0.5), d.upper, d.fore); this.set('handL', 'foreL', g > 0.01 ? lq.clone().slerp(this.gripL ? p.bq.clone().multiply(this.gripL) : p.bq, g) : lq);
    for (const [n, f, s] of [['R', p.fr, -1], ['L', p.fl, 1]]) { const q = new Q4().setFromEuler(_e.set(f[4], f[3], 0, 'YXZ')), an = new V3(0, d.ankle, -0.05).applyQuaternion(q); an.x += f[0]; an.y += f[1]; an.z += f[2] + 0.05; const y = f[3] + p.hipR[1] * 0.4; this.limb('thigh' + n, 'shin' + n, 'foot' + n, 'hips', an, new V3(Math.sin(y) + s * 0.12, 0.1, Math.cos(y)), d.thigh, d.shin); this.set('foot' + n, 'shin' + n, q); }
  }
  // World-space blade segment for hit sweeps and trails.
  bladeWorld(b0, b1) { this.b.handR.updateWorldMatrix(true, false); this.base.set(0, b0, 0).applyMatrix4(this.b.handR.matrixWorld); this.tip.set(0, b1, 0).applyMatrix4(this.b.handR.matrixWorld); }
  boneWorld(n, out, x = 0, y = 0, z = 0) { this.b[n].updateWorldMatrix(true, false); return out.set(x, y, z).applyMatrix4(this.b[n].matrixWorld); }
}

// Procedural gait written over an idle pose. dir is the local move direction, spd in m/s (rig units).
export function gait(o, idle, ph, spd, dx, dz, k = {}) {
  copyPose(o, idle); const run = clamp((spd - 1.5) / 4), spr = clamp((spd - 5.4) / 2), stance = lerp(0.62, 0.36, run), L = Math.min(lerp(0.55, 1.5, run) + spr * 0.35, spd * 0.6 + 0.2) * (k.stride || 1), lift = lerp(0.1, 0.3, run) + spr * 0.1;
  const amt = clamp(spd / 0.8);
  for (const [f, off, s] of [['fr', 0, -1], ['fl', 0.5, 1]]) { const p = (ph + off) % 1; let z, y = 0, pit = 0; if (p < stance) { const t = p / stance; z = lerp(0.5, -0.5, t); pit = t > 0.6 ? (t - 0.6) * 1.6 * (0.5 + run) : t < 0.15 ? -(0.15 - t) * 2 : 0; } else { const t = (p - stance) / (1 - stance); z = lerp(-0.5, 0.5, t * t * (3 - 2 * t)); y = Math.sin(t * Math.PI) * lift; pit = lerp(0.7 * (0.5 + run), -0.3, t); }
    const w = lerp(0.13, 0.07, run); o[f][0] = lerp(idle[f][0], s * w + z * L * dx, amt); o[f][1] = y * amt + (pit > 0 ? pit * 0.06 : 0) * amt; o[f][2] = lerp(idle[f][2], z * L * dz - 0.04 * run, amt); o[f][3] = lerp(idle[f][3], s * 0.08, amt); o[f][4] = pit * amt * (dz >= 0 ? 1 : 0.4); }
  const s2 = Math.sin(ph * Math.PI * 2), c2 = Math.cos(ph * Math.PI * 4);
  o.hip[1] = lerp(idle.hip[1], -0.05 - 0.05 * run - spr * 0.03, amt) + c2 * lerp(0.018, 0.045, run) * amt; o.hip[0] = idle.hip[0] * (1 - amt) + s2 * 0.02 * amt; o.hipR[1] = idle.hipR[1] * (1 - amt) + s2 * lerp(0.1, 0.22, run) * amt * dz; o.hipR[2] = s2 * 0.04 * amt; o.hipR[0] = lerp(idle.hipR[0], (0.05 + 0.16 * run + spr * 0.14) * dz, amt);
  o.sp[1] = lerp(idle.sp[1], -s2 * lerp(0.16, 0.4, run), amt); o.sp[0] = lerp(idle.sp[0], (0.05 + 0.1 * run + 0.1 * spr) * (dz > 0 ? 1 : 0.2), amt); o.sp[2] = lerp(idle.sp[2], -dx * 0.12, amt);
  const a = lerp(0.16, 0.36, run) * amt; o.lh[0] = lerp(idle.lh[0], 0.3 - 0.06 * run, amt); o.lh[2] = lerp(idle.lh[2], 0.06, amt) + s2 * a * -1; o.lh[1] = lerp(idle.lh[1], lerp(-0.36, -0.2, run), amt) + Math.abs(s2) * 0.06 * run; o.rh[2] += s2 * a * (k.armR ?? 0.4); o.rh[1] += c2 * 0.02 * amt;
  o.ex[0] = idle.ex[0] * (1 - amt * (1 - (k.keepGrip ?? 0))); return o;
}
