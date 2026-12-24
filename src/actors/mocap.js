// Motion capture on the game's own rig. tools/character/blender/mocap.py turns Mixamo files into
// src/assets/moves.json; a clip with the name of a move (light1, execute, run...) replaces that move's
// body, while timing, hit windows, travel and damage stay as anims.js defines them. No file: nothing changes.
import * as THREE from 'three';
import { clamp, smooth, Ease } from '../core/utils.js';

const V3 = THREE.Vector3, Q4 = THREE.Quaternion, file = Object.values(import.meta.glob('../assets/moves.json', { query: '?url', import: 'default', eager: true }))[0];
const ORDER = [['hips', null], ['spine', 'hips'], ['chest', 'spine'], ['neck', 'chest'], ['head', 'neck'], ...['R', 'L'].flatMap((s) => [['upper' + s, 'chest'], ['fore' + s, 'upper' + s], ['hand' + s, 'fore' + s], ['thigh' + s, 'hips'], ['shin' + s, 'thigh' + s], ['foot' + s, 'shin' + s]])];
const SIDE = Math.PI / 2, zrot = (a) => new Q4().setFromAxisAngle(new V3(0, 0, 1), a);
// from the rig's bind pose (arms hanging, sword along the fist) to a T-pose
const BIND = { upperR: zrot(-SIDE), foreR: zrot(-SIDE), // the hilt runs from the left hand to the right one: measured over the greatsword clips, about 30 degrees off the plain fist axis
  handR: new Q4().setFromUnitVectors(new V3(0, 0, 1), new V3(-0.35, 0.35, 0.87).normalize()).multiply(new Q4().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new V3(-1, 0, 0), new V3(0, 0, 1), new V3(0, 1, 0)))), upperL: zrot(SIDE), foreL: zrot(SIDE), handL: zrot(SIDE) };
export const moves = {};
// Per clip: lean the upper body into the cut (radians, for cuts captured too high to land) and seconds around the impact played at true speed
// cutEnd: when the captured cut is over and the arms only lift the sword away; no trail is drawn after it
export const TUNE = { light1: { lean: 0.42, linger: 0.06, cutEnd: 0.325 } }, UPPER = ['spine', 'chest', 'neck', 'upperR', 'foreR', 'handR', 'upperL', 'foreL', 'handL'], LEAN = new Q4(), EU = new THREE.Euler(), XA = new V3(1, 0, 0);

// How far each part turns with the legs when he runs sideways, and how much of the body's lean it takes
const TWIST = { hips: 0.6, spine: 0.3, chest: 0.05, ...Object.fromEntries(['thigh', 'shin', 'foot'].flatMap((n) => [[n + 'R', 1], [n + 'L', 1]])) }, SWAY = { hips: 0.4, spine: 0.8, neck: 0.6, head: 0.3, ...Object.fromEntries(['thigh', 'shin', 'foot'].flatMap((n) => [[n + 'R', 0], [n + 'L', 0]])) };

export async function loadMoves() {
  if (!file) return; const d = await (await fetch(file)).json(), i16 = (s) => new Int16Array(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer);
  for (const [name, c] of Object.entries(d.clips)) moves[name] = { n: c.n, fps: c.fps, q: i16(c.q), p: i16(c.p), len: (c.n - 1) / c.fps, idx: Object.fromEntries(d.bones.map((b, i) => [b, i])), B: d.bones.length };
  for (const n of ['walk', 'run']) { const m = moves[n]; if (m) { m.stride = m.p[(m.n - 1) * 3 + 2] / 4096 - m.p[2] / 4096; m.gait = m.stride; m.lead = lead(m); } }
  for (const n of ['roll', 'dodgeB', 'dodgeL', 'dodgeR']) if (moves[n]) moves[n].cut = travel(moves[n]);
  moves.sprint ||= moves.run && { ...moves.run, stride: moves.run.stride * 1.1 };
}
const _a = new Q4(), _b = new Q4();
function turn(m, bone, f, out) { const i = Math.min(m.n - 1, Math.floor(f)), j = Math.min(m.n - 1, i + 1), k = m.idx[bone]; _a.fromArray(m.q, (i * m.B + k) * 4); _b.fromArray(m.q, (j * m.B + k) * 4); out.copy(_a.normalize()).slerp(_b.normalize(), f - i); return BIND[bone] ? out.multiply(BIND[bone]) : out; }
function hip(m, f, out) { const at = (g, c) => { const i = clamp(Math.floor(g), 0, m.n - 1), j = Math.min(m.n - 1, i + 1), t = clamp(g - i); return (m.p[i * 3 + c] * (1 - t) + m.p[j * 3 + c] * t) / 4096; }; if (m.gait) return out.set(at(f, 0) - m.p[0] / 4096, at(f, 1), at(f, 2) - m.p[2] / 4096 - (m.gait * f) / (m.n - 1)); const w = 0.35 * m.fps; let x = 0, z = 0; for (let k = -4; k <= 4; k++) { x += at(clamp(f + (k * w) / 4, 0, m.n - 1), 0) / 9; z += at(clamp(f + (k * w) / 4, 0, m.n - 1), 2) / 9; } return out.set(at(f, 0) - x, at(f, 1), at(f, 2) - z); } // sway only: the game moves the body

// an evade is far shorter in the game than on the stage: keep the part that covers ground, in seconds
function travel(m) { const at = (f) => Math.hypot(m.p[f * 3] - m.p[0], m.p[f * 3 + 2] - m.p[2]), all = at(m.n - 1); let a = 0, b = m.n - 1; while (a < b && at(a) < all * 0.05) a++; while (b > a && at(b) > all * 0.98) b--; return [a / m.fps, b / m.fps]; }
// where in the cycle the right foot is furthest forward: the game's step counter starts there
function lead(m) { const q = new Q4(), z = (s, f) => new V3(0, -0.48, 0).applyQuaternion(turn(m, 'thigh' + s, f, q)).z + new V3(0, -0.45, 0).applyQuaternion(turn(m, 'shin' + s, f, q)).z; let best = -9, at = 0; for (let f = 0; f < m.n; f++) { const g = z('R', f) - z('L', f); if (g > best) { best = g; at = f; } } return at / (m.n - 1); }
/** Steps per second at which the feet of a captured gait do not slide, or null. */
export const cadence = (name, speed, hipH) => (moves[name]?.stride ? speed / (moves[name].stride * hipH) : null);

/** The moment the blade travels fastest in front of the body, not on the wind-up: that frame is lined up with the middle of the move's hit window. */
function impact(m, d) {
  if (m.hit !== undefined) return m.hit; const q = new Q4(), tip = (f) => { const p = new V3(0, -d.upper, 0).applyQuaternion(turn(m, 'upperR', f, q)); p.add(new V3(0, -d.fore, 0).applyQuaternion(turn(m, 'foreR', f, q))); return p.add(new V3(0, 1.4, 0).applyQuaternion(turn(m, 'handR', f, q))); };
  let best = 0, at = m.n / 2, last = tip(0); for (let i = 1; i < m.n; i++) { const t = tip(i), v = t.distanceTo(last) * clamp(0.15 + t.z) * clamp(1.6 - t.y, 0.2, 1); if (v > best) { best = v; at = i - 0.5; } last = t; } return (m.hit = at / m.fps);
}
function warp(m, c, t, d, w = 0) { const hit = c?.hit || (c?.stab && [c.stab, c.stab]); if (!hit) return m.cut && c?.len ? m.cut[0] + (m.cut[1] - m.cut[0]) * clamp(t / c.len) : c?.len ? (t / c.len) * m.len : t % m.len; const h = (hit[0] + hit[1]) / 2, at = impact(m, d), a = Math.max(0, at - h * 1.7), b = Math.min(m.len, at + (c.len - h) * 1.5);
  if (c.stab && t > h) { const out = c.rip - 0.12, stuck = at + 0.1; return t < out ? at + (stuck - at) * Ease.out(clamp((t - h) / 0.18)) : stuck + (m.len - stuck) * Ease.out(clamp((t - out) / (c.len - out))); } // the blade stays in until it is ripped free
  if (w) { if (Math.abs(t - h) < w) return at + t - h; return t < h ? Math.max(0, at - w - (h - w - t) * 1.8) : at + w + (b - at - w) * Ease.out(clamp((t - h - w) / (c.len - h - w))); }
  return t < h ? a + (at - a) * clamp(t / h) : at + (b - at) * Ease.out(clamp((t - h) / (c.len - h))); }

/** Call after rig.apply(). name: the clip wanted now (or null); c: its anims.js entry; t: seconds, or 0..1 when `cycle`. */
export function overlay(rig, name, c, t, dt, { cycle = false, grip = 1, fade = 0.12, carry = null } = {}) {
  const m = moves[name], S = (rig.mo ||= { key: null, k: 1, from: {}, hip: new V3(), now: {}, nh: new V3(), fade }), r = rig.r, d = rig.d; if (!m && S.key === null && S.k >= 1) return false;
  const back = cycle && carry?.back, key = m ? name + (back ? '<' : '') : null; if (key !== S.key) { for (const [n] of ORDER) (S.from[n] ||= new Q4()).copy(S.now[n] || r[n].q); S.hip.copy(S.live ? S.nh : r.hips.p); S.key = key; S.k = 0; S.fade = fade; }
  S.k = Math.min(1, S.k + dt / S.fade); const k = smooth(0, 1, S.k), want = {}, h = new V3().copy(r.hips.p);
  if (m) { const f = clamp(cycle ? ((back ? 2 - t + (m.lead || 0) : t + (m.lead || 0)) % 1) * m.len : warp(m, c, t, d, TUNE[name]?.linger), 0, m.len) * m.fps; for (const [n] of ORDER) want[n] = turn(m, n, f, new Q4());
    const lean = TUNE[name]?.lean; if (lean && c?.hit) { LEAN.setFromAxisAngle(XA, lean * smooth(0, c.hit[0], t) * (1 - smooth(c.hit[1], c.len * 0.85, t))); for (const n of UPPER) want[n].premultiply(LEAN); }
    if (carry) { const y = cycle ? carry.legs : 0; for (const [n] of ORDER) { const u = SWAY[n] ?? 1; LEAN.setFromEuler(EU.set(carry.tilt[0] * u, (TWIST[n] ?? 0) * y + (n === 'head' ? 0.65 : n === 'neck' ? 0.3 : 0) * carry.look, carry.tilt[1] * u, 'YXZ')); want[n].premultiply(LEAN); } }
    hip(m, f, h).multiplyScalar(d.hipH); h.y += d.hipH; } else for (const [n] of ORDER) want[n] = r[n].q.clone();
  h.lerpVectors(S.hip, h, k); for (const [n] of ORDER) want[n].slerp(S.from[n], 1 - k);
  const lay = () => { rig.b.hips.position.copy(h); r.hips.p.copy(h); for (const [n, p] of ORDER) rig.set(n, p, want[n]); }; lay();
  if (m) { const low = Math.min(r.footR.p.y, r.footL.p.y) - d.ankle; if (low < 0) { h.y -= low; lay(); } } // no foot under the ground
  const g = (m ? grip : 0) * k; if (g > 0.01) { // both hands on the hilt, whatever the actor's arm length was
    // broad shoulders: the left hand may slide up the hilt, then the sword comes in to meet it
    const reach = (d.upper + d.fore) * 0.985, at = new V3(), hilt = (y) => at.set(0, y, 0).applyQuaternion(r.handR.q).add(r.handR.p), short = () => at.distanceTo(r.upperL.p) - reach;
    let y = d.grip; hilt(y); while (short() > 0 && y < -0.13) hilt((y += 0.01));
    if (short() > 0) { const hq = r.handR.q.clone(), to = r.handR.p.clone().addScaledVector(r.upperL.p.clone().sub(at).normalize(), short() * g), po = r.foreR.p.clone().sub(r.upperR.p).normalize().add(r.foreR.p.clone().sub(r.handR.p).normalize()); if (po.lengthSq() < 0.01) po.set(-0.7, -0.6, -0.4).applyQuaternion(r.chest.q); rig.limb('upperR', 'foreR', 'handR', 'chest', to, po, d.upper, d.fore); rig.set('handR', 'foreR', hq); for (const n of ['upperR', 'foreR', 'handR']) want[n] = r[n].q.clone(); hilt(y); }
    const pole = r.foreL.p.clone().sub(r.upperL.p).normalize().add(r.foreL.p.clone().sub(r.handL.p).normalize()); if (pole.lengthSq() < 0.01) pole.set(0.7, -0.6, -0.4).applyQuaternion(r.chest.q); const lq = rig.limb('upperL', 'foreL', 'handL', 'chest', r.handL.p.clone().lerp(at, g), pole, d.upper, d.fore); rig.set('handL', 'foreL', lq.clone().slerp(rig.gripL ? r.handR.q.clone().multiply(rig.gripL) : r.handR.q, g)); for (const n of ['upperL', 'foreL', 'handL']) want[n] = r[n].q.clone(); }
  for (const [n] of ORDER) (S.now[n] ||= new Q4()).copy(want[n]); S.nh.copy(h); S.live = true; if (!m && S.k >= 1) { S.live = false; S.now = {}; } return true;
}
