// Ashen Cantor: a drifting ranged enemy. Volleys can be struck back; its hymn erupts under your feet.
import * as THREE from 'three';
import { sample, makePose, copyPose, clip, bladeQuat } from './rig.js';
import { Husk } from './husk.js';
import { buildCantor } from './cast.js';
import { choir } from './hero.js';
import { characterMaterial } from '../gfx/materials.js';
import { CRYPT, inCrypt } from '../world/terrain.js';
import { clamp, damp, turnTo, rand, wrapPi, TAU } from '../core/utils.js';
const V3 = THREE.Vector3, COLD = [0.42, 0.6, 1], X = [1, 0, 0];
const idle = Object.assign(makePose(), { sp: [0.06, 0, 0], hd: [0.08, 0, 0], rh: [-0.33, -0.02, 0.26], lh: [0.24, -0.16, 0.24], fr: [-0.08, 0.1, -0.2, 0, 0.8], fl: [0.08, 0.1, -0.24, 0, 0.8] }); bladeQuat([-0.08, 1, 0.12], X, idle.bq);
const CA = {
  idle,
  cast: clip(idle, [{ t: 0 }, { t: 0.75, sp: [-0.25, -0.35, 0], hd: [-0.3, 0, 0], rh: [-0.34, 0.36, 0.1], lh: [0.36, 0.28, 0.14], bd: [-0.25, 1, -0.25], ax: X, e: 'out' }, { t: 0.95, sp: [0.3, 0.25, 0], hd: [0.05, 0, 0], rh: [-0.2, 0.05, 0.48], lh: [0.24, 0.05, 0.42], bd: [0.02, 0.45, 1], e: 'in' }, { t: 1.5 }, { t: 2.0, base: idle }], { shot: 0.92, track: 1.4 }),
  hymn: clip(idle, [{ t: 0 }, { t: 0.55, sp: [-0.3, 0, 0], hd: [-0.55, 0, 0], rh: [-0.3, 0.3, 0.2], lh: [0.42, 0.34, 0.06], bd: [0, 1, 0], ax: X, e: 'out' }, { t: 1.35 }, { t: 1.5, sp: [0.25, 0, 0], hd: [0.1, 0, 0], rh: [-0.26, -0.22, 0.34], e: 'in' }, { t: 2.1, base: idle }], { shot: 0.45, track: 0.5 }),
  hit: clip(idle, [{ t: 0, hipR: [-0.25, 0.4, 0], sp: [-0.35, 0.4, 0.1], hd: [-0.4, 0, 0], rh: [-0.42, -0.1, 0.05], bd: [-0.7, 0.6, 0.2], lh: [0.42, 0.1, 0.1] }, { t: 0.5, base: idle }]),
  down: clip(idle, [{ t: 0, hipR: [-0.4, 0, 0], sp: [-0.5, 0, 0], lh: [0.5, 0.3, 0], rh: [-0.5, 0.3, 0], bd: [-0.8, 0.4, 0.2] }, { t: 0.45, hip: [0, -0.62, -0.1], hipR: [0.5, 0, 0], sp: [0.6, 0, 0], hd: [0.5, 0, 0], rh: [-0.35, -0.2, 0.3], lh: [0.3, -0.3, 0.3], bd: [-0.6, 0.4, 0.7], e: 'in' }, { t: 1.0 }, { t: 1.6, base: idle }]),
};
const GR = new V3(), UP = new V3(0, 1, 0), QW = new THREE.Quaternion();
export class Cantor extends Husk {
  constructor(G, x, z, yaw) { const mat = characterMaterial({ glow: 0x6c9cff, glowPower: 4.2, edge: 0x7fa8ff }); if (choir) mat.userData.u.uSway = { value: new THREE.Vector4(0, 0, 0, x * 1.7 + z) }; super(G, x, z, yaw, { own: choir, build: buildCantor, mat, clips: CA, name: 'cantor', hp: 300, color: COLD, scale: 1.08 }); }
  reset() { this.bolts?.forEach((b) => this.G.vfx.kill(b.fx)); this.bolts = []; this.marks?.forEach((m) => this.G.vfx.kill(m.fx)); this.marks = []; this.blinkCd = 1; super.reset(); this.wait = rand(0.8, 1.8); }
  capsules() { return [[this.pos.x, this.pos.y + 0.35, this.pos.z, this.pos.x, this.pos.y + 1.9, this.pos.z, 0.44]]; }
  lockPoint(o) { return o.copy(this.pos).setY(this.pos.y + 1.4); }
  clearShot() { const a = this.lockPoint(new V3()), b = this.G.player.center.clone(), n = Math.ceil(a.distanceTo(b) / 0.8); for (let i = 1; i < n; i++) { const k = i / n; if (this.G.world.col.solidAt(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k, 0.05)) return false; } return true; }
  blink() {
    const G = this.G, P = G.player, c = inCrypt(this.pos.x, this.pos.z, 0); let best = null, bs = 0; for (let i = 0; i < 14; i++) { const a = rand(TAU), r = rand(7, 10.5), x = P.pos.x + Math.sin(a) * r, z = P.pos.z + Math.cos(a) * r, y = G.world.height(x, z); if (Math.abs(y - this.pos.y) > 1.6 || G.world.col.solidAt(x, y + 1, z, 0.6)) continue; if (c && (Math.abs(x - CRYPT.x) > CRYPT.hx - 1 || Math.abs(z - CRYPT.z) > CRYPT.hz - 1)) continue; const s = r + rand(2); if (s > bs) { bs = s; best = [x, y, z]; } } this.blinkCd = 5; if (!best) return;
    const puff = () => { const p = this.lockPoint(new V3()); G.vfx.burst(p, 30, COLD, { speed: 3, grav: 1, life: 0.7, size: 0.09, r: 0.5 }); G.vfx.dust(p, 6, { c: [0.1, 0.12, 0.18], a: 0.6, speed: 1.4, size: 0.9 }); }; puff(); this.pos.set(...best); this.yaw = Math.atan2(P.pos.x - best[0], P.pos.z - best[2]); puff(); G.audio.play('warp', 0.6, 1.3); if (G.lock === this) G.cam.trauma = Math.max(G.cam.trauma, 0.05); this.wait = Math.min(this.wait, 0.7);
  }
  update(dt) {
    const G = this.G, P = G.player, W = G.world, u = this.rig.u; u.uFlash.value = Math.max(0, u.uFlash.value - dt * 6); this.barT -= dt; this.updateSpells(dt);
    if (!this.alive) { this.dis += dt; if (this.dis > 0.7) { u.uDis.value = (this.dis - 0.7) * 0.7; } G.vfx.strikes.cremate(this, dt, COLD); if (this.dis > 2.3) { this.rig.group.visible = false; return; } }
    const dx = P.pos.x - this.pos.x, dz = P.pos.z - this.pos.z, d = Math.hypot(dx, dz), far = d > 62; this.rig.group.visible = !far; if (far) return; const ty = Math.atan2(dx, dz); let spd = 0, mx = 0, mz = 0; this.poise = Math.max(0, this.poise - dt * 12); this.blinkCd -= dt;
    if (this.alive) {
      if (this.state === 'idle' && d < 17 && !(G.safeT > 0) && !P.dead && this.clearShot()) this.wake(); if (this.state === 'fight' && (d > 40 || P.dead)) this.state = 'idle';
      if (!this.act && this.state === 'fight') {
        this.yaw = turnTo(this.yaw, ty, 4 * dt); this.wait -= dt; this.see = (this.seeT = (this.seeT || 0) - dt) <= 0 ? ((this.seeT = 0.3), this.clearShot()) : this.see; const ux = dx / d, uz = dz / d;
        if (d < 3.6 && this.blinkCd <= 0) this.blink(); else if (d > 13 || !this.see) { spd = 3.4; mx = ux; mz = uz; } else if (d < 6.5) { spd = 2.7; mx = -ux * 0.9 + uz * 0.4 * this.side; mz = -uz * 0.9 - ux * 0.4 * this.side; } else { spd = 1.3; mx = uz * this.side; mz = -ux * this.side; }
        if (this.wait <= 0 && this.see && d < 22 && Math.abs(wrapPi(ty - this.yaw)) < 0.5 && !G.husks.some((h) => h !== this && h.name === 'cantor' && h.alive && h.act?.c.shot && h.act.t < 1)) { this.start(Math.random() < 0.6 ? 'cast' : 'hymn'); G.audio.play('chant', 1, rand(0.94, 1.06)); this.wait = rand(1.7, 3.1); if (Math.random() < 0.4) this.side *= -1; }
      }
    }
    if (this.act) { const a = this.act, c = a.c; a.t += dt; if (!this.alive) a.t = Math.min(a.t, 0.95); if (c.track && a.t < c.track) this.yaw = turnTo(this.yaw, ty, 4 * dt); if (c.shot) { if (!a.gather && a.t < c.shot) { a.gather = true; this.gather(a); } if (a.t < c.shot && Math.random() < 0.8 * G.vfx.k) { const p = this.rig.boneWorld('handR', new V3(), 0, 0.84, 0), o = new V3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(); G.vfx.add.emit(p.clone().add(o), o.multiplyScalar(-3), 0.3, 0.09, -0.5, 0.1, 0, COLD, 3, 0.03); } if (!a.sw && a.t > c.shot) { a.sw = true; if (a.n === 'cast') this.volley(); else this.mark(); } } if (a.t > c.len && this.alive) { this.act = null; this.rig.blend(0.25); } }
    if (this.kb.lengthSq() > 0.02) { W.col.move(this.pos, this.kb.x * dt, this.kb.z * dt, this.radius); this.kb.multiplyScalar(Math.exp(-5.5 * dt)); }
    this.speed = damp(this.speed, spd, 5, dt); if (spd) W.col.move(this.pos, mx * this.speed * dt, mz * this.speed * dt, this.radius); if (this.alive) G.separate(this); this.pos.y = damp(this.pos.y, W.height(this.pos.x, this.pos.z), 12, dt);
    if (this.act) sample(this.act.c, this.act.t, this.want); else copyPose(this.want, idle); const t = G.time + this.home[0]; if (this.alive) { this.want.hip[1] += 0.2 + Math.sin(t * 1.7) * 0.05; const s = Math.sin(this.yaw), c = Math.cos(this.yaw); this.want.hipR[0] += (mx * s + mz * c) * this.speed * 0.09; this.want.hipR[2] -= (mx * c - mz * s) * this.speed * 0.09; this.want.sp[2] += Math.sin(t * 1.1) * 0.05; this.want.hd[2] += Math.sin(t * 0.8) * 0.1; }
    if (this.body) { // the light he sings with swells before each spell and goes out with him; robe and ribbons trail behind his flight
      const a = this.act, wind = a?.c.shot ? clamp(a.t / a.c.shot) * clamp((a.c.shot + 0.35 - a.t) / 0.35) : 0, s = Math.sin(this.yaw), c = Math.cos(this.yaw), v = -0.05 * this.speed, w = u.uSway.value;
      u.uGlowP.value = damp(u.uGlowP.value, this.alive ? 3.4 + 4 * wind : 0.4, this.alive ? 10 : 1.6, dt); w.x = damp(w.x, (mx * c - mz * s) * v, 3, dt); w.z = damp(w.z, (mx * s + mz * c) * v, 3, dt); w.y = damp(w.y, Math.abs(v) * 0.35, 3, dt); const lite = d > (G.q.cheap ? 8 : 17); for (const m of this.body) m.visible = m.geometry.userData.far === lite;
    }
    this.rig.group.rotation.y = this.yaw; this.rig.apply(this.want, dt); this.rig.group.updateMatrixWorld(true);
    if (this.body) { const b = this.rig.b.hair1, k = this.wind = damp(this.wind ?? 0, this.alive && this.act?.c.shot && this.act.t < this.act.c.shot ? 1 : 0, 5, dt); b.position.set(0.016 * Math.sin(t * 0.9) + 0.075 * k, 0.014 * Math.sin(t * 1.3) + 0.03 * k, 0.012 * Math.cos(t * 0.7) - 0.03 * k); b.rotation.set(0, 0, 0.05 * Math.sin(t * 0.8) - 0.10 * k); b.updateMatrixWorld(true); } // the broken end of the halo hovers beside it, and is pushed away while he gathers a spell
    if (this.body) for (const n in choir.drape) { if (choir.drape[n].loose) continue; // the wide sleeves fall towards the ground and lag behind his flight, however he holds his arms
      const b = this.rig.b[n], g = GR.set(-mx * this.speed * 0.12, -1, -mz * this.speed * 0.12).applyQuaternion(b.parent.getWorldQuaternion(QW).invert()), k = Math.hypot(g.x, g.z), a = (this.sleeve ??= {}), to = Math.atan2(g.x, g.z) - choir.drape[n].at; a[n] ??= wrapPi(to); a[n] += wrapPi(to - a[n]) * (1 - Math.exp(-10 * k * dt)); b.quaternion.setFromAxisAngle(UP, a[n]); b.updateMatrixWorld(true);
    }
  }
  // The spell he gathers: a cold star that swells at the end of his staff and lights him, until he lets it go or is broken off.
  gather(a) { const G = this.G, hand = () => this.rig.boneWorld('handR', this.gp ??= new V3(), 0, 0.84, 0), l = G.vfx.light(hand(), COLD, 0, 0.35, 9); l.by = a;
    G.vfx.fx('orb', this.gp, { size: 0.95, life: a.c.shot, color: COLD, power: 1.7, grow: [0.12, 1, 1.3], up: (e, k) => { if (this.act !== a || !this.alive) return G.vfx.kill(e); e.mesh.position.copy(hand()); if (l.by === a) { l.l.position.copy(this.gp); l.t = 0; l.p = 26 * k; } } }); }
  volley() { const G = this.G, P = G.player, from = this.rig.boneWorld('handR', new V3(), 0, 0.84, 0), to = P.center.clone(), a = Math.atan2(to.x - from.x, to.z - from.z), flat = Math.hypot(to.x - from.x, to.z - from.z); for (const o of [-0.2, 0, 0.2]) { const fx = G.vfx.fx('orb', from, { size: 0.62, life: 30, color: COLD, power: 1.3, grow: [0.2, 1, 80] }), v = new V3(Math.sin(a + o), clamp((to.y - from.y) / Math.max(flat, 1), -0.6, 0.6), Math.cos(a + o)).setLength(11.5); this.bolts.push({ fx, p: fx.mesh.position, v, t: 0 }); } G.audio.play('orb', 1, 1.5); G.vfx.light(from, COLD, 30, 0.3, 12); }
  mark() { const G = this.G, P = G.player, p = P.pos.clone(); p.x += P.vel.x * 0.35; p.z += P.vel.z * 0.35; p.y = G.world.height(p.x, p.z) + 0.1; this.marks.push({ p, t: 1.0, fx: G.vfx.fx('tele', p, { size: 2.4, life: 1.0, color: COLD, power: 1.4 }) }); G.audio.play('tele', 1, 0.7); }
  updateSpells(dt) {
    const G = this.G, P = G.player; for (let i = this.marks.length - 1; i >= 0; i--) { const m = this.marks[i]; m.t -= dt; if (m.t > 0) continue; this.marks.splice(i, 1); G.vfx.kill(m.fx); G.vfx.fx('pillar', m.p, { size: 2.0, sy: 8, life: 0.7, color: COLD, power: 1.4, grow: [0.5, 1.1] }); G.vfx.fx('ring', m.p, { size: 3.4, life: 0.5, color: COLD, power: 1.5, grow: [0.1, 1] }); G.vfx.burst(m.p, 30, COLD, { speed: 7, up: 1.6, life: 0.8, size: 0.09 }); G.vfx.light(m.p, COLD, 60, 0.4, 14); G.audio.play('swordfall', 0.8, 1.3); G.shake(0.2); if (Math.hypot(P.pos.x - m.p.x, P.pos.z - m.p.z) < 2.5 && P.pos.y < m.p.y + 2.4) P.hurt(52, { from: m.p, knock: 4 }); }
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i], end = () => { G.vfx.fx('flash', b.p, { size: 1.5, life: 0.25, color: COLD, power: 1.6 }); G.vfx.burst(b.p, 14, COLD, { speed: 4, life: 0.5, size: 0.07 }); G.vfx.kill(b.fx); this.bolts.splice(i, 1); }; b.t += dt; const to = P.center.clone().sub(b.p), d = to.length();
      if (b.back) { const q = this.lockPoint(new V3()).sub(b.p), l = q.length(); b.v.copy(q.multiplyScalar(24 / Math.max(l, 0.01))); if (l < 1 && this.alive) { G.damage(this, { dmg: 110, poise: 75, pos: b.p.clone(), dir: b.v.clone().normalize(), heavy: false, noUlt: false }); end(); continue; } if (!this.alive) { end(); continue; } } else { if (b.t < 0.9 && d > 2.5) { const s = b.v.length(); b.v.addScaledVector(to.divideScalar(d), 11 * dt).setLength(s); }
        const h = P.act?.c?.hit; if (h && P.act.t > h[0] - 0.06 && P.act.t < h[1] + 0.06 && d < 2.6 && Math.abs(wrapPi(Math.atan2(b.p.x - P.pos.x, b.p.z - P.pos.z) - P.yaw)) < 1.5) { b.back = true; b.t = 0; G.hitstop(0.05); G.audio.play('hit', 0.8, 1.4); G.vfx.impact(b.p, new V3(0, 1, 0), COLD, 0.8); G.ui.note('SONG TURNED BACK'); P.ult = Math.min(100, P.ult + 3); continue; } if (d < 0.75) { P.hurt(34, { from: b.p, knock: 2.6 }); end(); continue; } }
      b.p.addScaledVector(b.v, dt); if (Math.random() < 0.6 * G.vfx.k) G.vfx.add.emit(b.p, new V3(rand(-0.4, 0.4), rand(-0.4, 0.4), rand(-0.4, 0.4)), 0.4, 0.16, -0.7, 1, 0, COLD, 1.6); if (b.t > 3 || (b.t > 0.1 && G.world.col.solidAt(b.p.x, b.p.y, b.p.z, 0))) end();
    }
  }
}
