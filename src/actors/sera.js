// Sera, keeper of the last lantern: follows, keeps clear of fights, stands still when spoken to.
import * as THREE from 'three';
import { Humanoid, makePose, gait, copyPose, bladeQuat } from './rig.js';
import { buildSera, buildLantern } from './cast.js';
import { keeper, dressRig } from './hero.js';
import { gaitRate } from './player.js';
import { Cape } from './cape.js';
import { characterMaterial } from '../gfx/materials.js';
import { damp, dampAngle, clamp } from '../core/utils.js';
const V3 = THREE.Vector3;
const hold = Object.assign(makePose(), { hip: [0, -0.02, 0], hipR: [0, -0.1, 0], sp: [0.02, 0.05, 0], rh: [-0.27, -0.06, 0.3], lh: [0.2, -0.34, 0.16], fr: [-0.1, 0, -0.04, -0.3, 0], fl: [0.1, 0, 0.08, 0.2, 0] }); bladeQuat([0, 1, 0], [1, 0, 0], hold.bq);
const high = copyPose(makePose(), hold); high.rh = [-0.26, 0.12, 0.34]; high.hd = [-0.08, 0, 0];
export class Sera {
  constructor(G) {
    this.G = G; this.rig = new Humanoid(keeper ? keeper.dims : { hipH: 0.97, thigh: 0.45, shin: 0.43, shW: 0.165, hipW: 0.08, upper: 0.265, fore: 0.25 }, keeper ? buildLantern : buildSera, characterMaterial({ glow: 0xffa548, glowPower: 5, edge: 0xffc070 })); if (keeper) this.face = dressRig(this.rig, keeper).find((m) => m.morphTargetDictionary && 'blink' in m.morphTargetDictionary); else this.rig.group.scale.setScalar(0.96); G.scene.add(this.rig.group); this.pos = this.rig.group.position; this.radius = 0.32; this.want = makePose(); this.base = copyPose(makePose(), hold); this.vel = new V3(); this.sph = [[new V3(), 0.17], [new V3(), 0.17], [new V3(), 0.2]];
    this.cape = new Cape({ w: 0.36, flare: 1.8, h: 1.05, cols: 7, rows: 10, color: 0x101c30, trim: 0x8a5a20, glow: 0.15 }); G.scene.add(this.cape.mesh); this.flame = { pos: new V3(), s: 0.42 }; G.world.fires.push(this.flame); this.place(0, 0, 0); this.show(false);
  }
  show(on) { this.on = on; this.rig.group.visible = on; this.cape.mesh.visible = on && !keeper; if (!on) this.flame.pos.set(0, -999, 0); }
  place(x, z, yaw, mode = 'stay') { this.pos.set(x, this.G.world.height(x, z), z); this.yaw = yaw; this.mode = mode; this.ph = 0; this.speed = 0; this.stuck = 0; this.vel.set(0, 0, 0); this.cape.first = true; this.show(true); }
  headPoint(o) { return this.rig.boneWorld('head', o, 0, 0.05, 0.05); }
  hop() { // step out of the dark somewhere the camera is not looking
    const G = this.G, P = G.player; for (let i = 0; i < 10; i++) { const a = G.cam.yaw + Math.PI + (i % 2 ? 1 : -1) * i * 0.16, r = 6 - i * 0.25, x = P.pos.x + Math.sin(a) * r, z = P.pos.z + Math.cos(a) * r, y = G.world.height(x, z); if (Math.abs(y - P.pos.y) > 1.5 || G.world.col.solidAt(x, y + 0.8, z, 0.4)) continue; this.place(x, z, Math.atan2(-Math.sin(a), -Math.cos(a)), 'follow'); return; }
  }
  /** Without the mask: she blinks, and her lips move while her line is being written. */
  live(dt) {
    const f = this.face, B = this.lids || (this.lids = { t: 1.5, k: 0, say: 0 }), D = f.morphTargetDictionary, G = this.G, T = G.story?.talk, t = G.time; B.t -= dt; if (B.t < 0) { B.k = 0.0001; B.t = Math.random() < 0.18 ? 0.32 : 2.2 + Math.random() * 3.6; }
    if (B.k > 0) { B.k += dt; if (B.k > 0.24) B.k = 0; } f.morphTargetInfluences[D.blink] = B.k ? (B.k < 0.08 ? B.k / 0.08 : B.k < 0.11 ? 1 : Math.max(0, 1 - (B.k - 0.11) / 0.13)) : 0; // shut fast, open slower
    const on = G.state === 'talk' && this.speaking && T && T.shown < T.full.length, open = on ? Math.max(0, 0.42 + 0.34 * Math.sin(t * 17.3) + 0.26 * Math.sin(t * 27.1 + 1.3) + 0.18 * Math.sin(t * 7.1)) : 0; B.say = damp(B.say, open, on ? 26 : 12, dt); f.morphTargetInfluences[D.talk] = B.say;
  }
  update(dt) {
    if (!this.on) return; if (this.face) this.live(dt); const G = this.G, P = G.player; let sx = 0, sz = 0, top = 0, face = null; const dx = P.pos.x - this.pos.x, dz = P.pos.z - this.pos.z, d = Math.hypot(dx, dz), talk = G.state === 'talk';
    let foe = null, fd = 11; for (const h of G.husks) if (h.alive && h.state === 'fight') { const q = h.pos.distanceTo(this.pos); if (q < fd) { fd = q; foe = h; } }
    this.flame.k = talk ? 1 : 0.3; // in camp the light is the fire's; on the road she walks behind the lens: her lantern must not paint a pool nobody can explain, nor outshine the braziers
    if (this.mode === 'follow' && !talk) {
      const near = foe ? 9 : 3.4; if (d > 26 || this.stuck > 2.2) this.hop(); else if (foe && fd < 7 && d > 2) { sx = this.pos.x - foe.pos.x; sz = this.pos.z - foe.pos.z; top = 4.2; } else if (d > near || (this.speed > 0.8 && d > near - 0.9)) { sx = dx; sz = dz; top = clamp((d - near + 1.2) * 2.2, 1.4, 7.6); } else if (d < 1.1) { sx = -dx; sz = -dz; top = 1.6; }
    }
    const l = Math.hypot(sx, sz); if (l) { sx /= l; sz /= l; } this.vel.x = damp(this.vel.x, sx * top, 7, dt); this.vel.z = damp(this.vel.z, sz * top, 7, dt); const x0 = this.pos.x, z0 = this.pos.z; if (this.vel.lengthSq() > 0.003) G.world.col.move(this.pos, this.vel.x * dt, this.vel.z * dt, this.radius); this.speed = Math.hypot(this.vel.x, this.vel.z); const made = Math.hypot(this.pos.x - x0, this.pos.z - z0); this.stuck = top > 1.5 && d > 4 && made < top * dt * 0.25 ? this.stuck + dt : Math.max(0, this.stuck - dt * 2);
    this.pos.y = damp(this.pos.y, G.world.height(this.pos.x, this.pos.z), 16, dt); if (this.speed > 0.5) face = Math.atan2(this.vel.x, this.vel.z); else if (talk || d < 7) face = Math.atan2(dx, dz); else if (this.look != null) face = this.look; if (face != null) this.yaw = dampAngle(this.yaw, face, 7, dt);
    this.lift = damp(this.lift || 0, talk || foe ? 1 : 0, 3, dt); for (let i = 0; i < 3; i++) { this.base.rh[i] = hold.rh[i] + (high.rh[i] - hold.rh[i]) * this.lift; this.base.hd[i] = high.hd[i] * this.lift; }
    this.ph = (this.ph + gaitRate(this.speed) * dt) % 1; const s = Math.sin(this.yaw), c = Math.cos(this.yaw), v = Math.max(this.speed, 0.05), t = G.time; gait(this.want, this.base, this.ph, this.speed, (this.vel.x * c - this.vel.z * s) / v, (this.vel.x * s + this.vel.z * c) / v, { armR: 0.12, stride: 0.9 }); this.want.sp[0] += Math.sin(t * 1.6) * 0.014; this.want.hd[2] += Math.sin(t * 0.7) * 0.05; if (talk && this.speaking) { this.want.hd[0] += Math.sin(t * 5.3) * 0.035; this.want.hd[1] += Math.sin(t * 2.1) * 0.06; this.want.lh[1] += 0.08 + Math.sin(t * 2.6) * 0.04; this.want.lh[2] += 0.08; }
    this.rig.group.rotation.y = this.yaw; this.rig.apply(this.want, dt); this.rig.group.updateMatrixWorld(true); this.rig.boneWorld('handR', this.flame.pos, 0, -0.75, keeper ? 0.3 : 0.02); const S = this.sph; this.rig.boneWorld('chest', S[0][0], 0, 0.04, 0); this.rig.boneWorld('spine', S[1][0], 0, 0.02, 0); this.rig.boneWorld('hips', S[2][0], 0, -0.1, 0); this.cape.update(dt, this.rig.b.chest, [0, 0.16, -0.12], S, this.pos.y, [1.4, 0.4]);
  }
}
