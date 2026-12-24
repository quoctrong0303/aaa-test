import * as THREE from 'three';
import { Humanoid, sample, makePose, gait } from './rig.js';
import { HA } from './anims.js';
import { buildHusk, buildHuskSword } from './models.js';
import { guard, dressRig } from './hero.js';
import { Trail } from '../gfx/slash.js';
import { characterMaterial } from '../gfx/materials.js';
import { gaitRate } from './player.js';
import { clamp, damp, turnTo, rand, wrapPi, Ease } from '../core/utils.js';
const V3 = THREE.Vector3;
export class Husk {
  constructor(G, x, z, yaw, K = {}) { const own = K.own || (!K.rig && !K.build && guard); this.G = G; this.home = [x, z, yaw]; this.clips = K.clips || HA; this.rig = K.rig || new Humanoid(own ? own.dims : { hipH: 0.98, hipW: 0.09, shW: 0.19 }, own && !own.armed ? buildHuskSword : K.build || buildHusk, K.mat || characterMaterial({ glow: 0xff5a14, glowPower: 3.2, edge: 0xff6a20 })); if (own) { const body = dressRig(this.rig, own); if (own.armed) this.body = body; } else if (!K.rig) this.rig.group.scale.setScalar(K.scale || 1.02); G.scene.add(this.rig.group); this.pos = this.rig.group.position; this.radius = 0.42; this.name = K.name || 'thrall'; this.want = makePose(); this.trail = new Trail(G.scene, { color: K.color || [1, 0.42, 0.16], life: 0.16, power: 0.42 }); this.pb = new V3(); this.pt = new V3(); this.maxHp = K.hp || 420; this.reset(); }
  wake() { if (this.state !== 'idle' || !this.alive) return; this.state = 'fight'; this.G.audio.play(this.name === 'cantor' ? 'chant' : 'husk'); for (const h of this.G.husks) if (h.alive && h.state === 'idle' && h.pos.distanceTo(this.pos) < 9) h.state = 'fight'; }
  reset() { const [x, z, yaw] = this.home; this.pos.set(x, this.G.world.height(x, z), z); this.yaw = yaw; this.hp = this.maxHp; this.alive = true; this.act = null; this.state = 'idle'; this.ph = rand(); this.vel = new V3(); this.wait = rand(0.4, 1.2); this.side = rand() < 0.5 ? -1 : 1; this.dis = 0; this.rig.u.uDis.value = 0; this.rig.group.visible = true; this.poise = 0; this.kb = new V3(); this.vy = 0; this.trail.clear(); this.stepT = 0; this.speed = 0; this.barT = 0; }
  vanish() { this.alive = false; this.act = null; this.dis = 9; this.rig.group.visible = false; }
  lockPoint(o) { return o.copy(this.pos).setY(this.pos.y + 1.15); }
  capsules() { return [[this.pos.x, this.pos.y + 0.3, this.pos.z, this.pos.x, this.pos.y + 1.55, this.pos.z, 0.42]]; }
  start(n) { this.rig.blend(0.1); this.act = { n, c: this.clips[n], t: 0, hit: false }; }
  onHit(h) {
    this.hp -= h.dmg; this.barT = 4; this.state = 'fight'; this.rig.u.uFlash.value = 0.8; this.rig.u.uFlashC.value.setRGB(1.4, 0.5, 0.2); const d = h.dir || new V3(); this.kb.set(d.x, 0, d.z).normalize().multiplyScalar(h.heavy ? 9 : 4.5); this.poise += h.poise;
    if (this.hp <= 0) { this.alive = false; this.act = null; this.start('down'); this.G.audio.play('husk', 1.2, 0.7); this.kb.multiplyScalar(1.4); this.G.onHuskDeath(this); return; } if (this.act?.n === 'down' && this.act.t < 1) return; if (h.heavy || this.poise > 70) { this.poise = 0; this.start('down'); this.vy = 2; } else if (!(this.act?.c.hit && this.act.t > this.act.c.hit[0] - 0.12)) this.start('hit');
  }
  update(dt) {
    const G = this.G, P = G.player; const f = this.rig.u.uFlash; f.value = Math.max(0, f.value - dt * 6); this.barT -= dt; if (!this.alive) { this.dis += dt; if (this.dis > 0.9) { this.rig.u.uDis.value = (this.dis - 0.9) * 0.62; } G.vfx.strikes.cremate(this, dt); if (this.dis > 2.7) { this.rig.group.visible = false; return; } }
    const dx = P.pos.x - this.pos.x, dz = P.pos.z - this.pos.z, d = Math.hypot(dx, dz), far = d > 62; this.rig.group.visible = !far; if (far) return;
    if (this.body) { const lite = d > (G.q.cheap ? 7 : 15), a = this.act, wind = a?.c.hit ? clamp(a.t / a.c.hit[0]) * clamp((a.c.hit[1] + 0.3 - a.t) / 0.3) : 0, glow = this.rig.u.uGlowP; for (const m of this.body) m.visible = m.geometry.userData.far === lite; glow.value = damp(glow.value, this.alive ? 3.2 + 3.6 * wind : 0.5, this.alive ? 12 : 1.5, dt); } // the coal in him flares before he strikes, and goes out with him
    const ty = Math.atan2(dx, dz); let spd = 0, mvx = 0, mvz = 0; this.poise = Math.max(0, this.poise - dt * 12);
    if (this.alive) { if (this.state === 'idle' && d < 15 && !P.dead && !(G.safeT > 0)) this.wake(); if (this.state === 'fight' && (d > 38 || P.dead)) this.state = 'idle';
      if (!this.act && this.state === 'fight') { this.yaw = turnTo(this.yaw, ty, 4.5 * dt); this.wait -= dt; const mine = this.wait <= 0 && G.attackers(this) < 2; if (d > 3.4) { spd = d > 7 ? 4.3 : 2.4; mvx = dx / d; mvz = dz / d; } else if (!mine) { spd = 1.1; mvx = (dz / d) * this.side - (d < 2.3 ? dx / d : 0); mvz = (-dx / d) * this.side - (d < 2.3 ? dz / d : 0); } if (mine && d < 4.2 && Math.abs(wrapPi(ty - this.yaw)) < 0.6) { this.start(d > 2.6 || Math.random() < 0.35 ? 'lunge' : 'slash'); G.audio.play('husk', 0.7, 1.2); this.wait = rand(1.1, 2.6); if (Math.random() < 0.4) this.side *= -1; } } }
    if (this.act) { const a = this.act, pt = a.t; a.t += dt; if (!this.alive) a.t = Math.min(a.t, 0.95); const c = a.c; if (c.hit) { if (a.t < c.track) this.yaw = turnTo(this.yaw, ty, 5 * dt); for (const [m0, m1, L] of c.move) { const s = (Ease.out(clamp((a.t - m0) / (m1 - m0))) - Ease.out(clamp((pt - m0) / (m1 - m0)))) * L; const gap = clamp((d - 1) / 0.6); G.world.col.move(this.pos, Math.sin(this.yaw) * s * gap, Math.cos(this.yaw) * s * gap, this.radius); } if (!a.sw && a.t > c.hit[0] - 0.08) { a.sw = true; G.audio.play('swing', 0.8, 0.8); } } if (a.t > c.len && this.alive) { this.act = null; this.rig.blend(0.2); } }
    if (this.kb.lengthSq() > 0.02) { G.world.col.move(this.pos, this.kb.x * dt, this.kb.z * dt, this.radius); this.kb.multiplyScalar(Math.exp(-5.5 * dt)); }
    this.speed = damp(this.speed, spd, 8, dt); if (spd) G.world.col.move(this.pos, mvx * this.speed * dt, mvz * this.speed * dt, this.radius); if (this.alive) G.separate(this); this.pos.y = damp(this.pos.y, G.world.height(this.pos.x, this.pos.z), 18, dt);
    if (this.act) sample(this.act.c, this.act.t, this.want); else { this.ph = (this.ph + gaitRate(this.speed) * dt) % 1; const s = Math.sin(this.yaw), c = Math.cos(this.yaw); gait(this.want, HA.idle, this.ph, this.speed, spd ? mvx * c - mvz * s : 0, spd ? mvx * s + mvz * c : 1); const t = G.time + this.home[0]; this.want.sp[2] += Math.sin(t * 1.3) * 0.05; this.want.sp[0] += Math.sin(t * 2.1) * 0.03; this.want.hd[2] += Math.sin(t * 0.9) * 0.15; }
    this.rig.group.rotation.y = this.yaw; this.rig.apply(this.want, dt); this.rig.group.updateMatrixWorld(true); this.rig.bladeWorld(0.1, 0.98); const h = this.act?.c.hit, on = h && this.act.t > h[0] && this.act.t < h[1]; if (on && !this.act.hit && G.segHitsPlayer(this.rig.base, this.rig.tip, 0.42, 1.9)) { this.act.hit = true; P.hurt(this.act.c.dmg, { from: this.pos, knock: 3 }); } this.trail.push(this.rig.base, this.rig.tip, !!on);
  }
}
