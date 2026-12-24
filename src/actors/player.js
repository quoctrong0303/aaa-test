import * as THREE from 'three';
import { Humanoid, sample, makePose, gait, copyPose, mixPose } from './rig.js';
import { PA } from './anims.js';
import { buildPlayer, buildGodslayerSword } from './models.js';
import { hero, dressRig } from './hero.js';
import { overlay, moves, cadence, TUNE } from './mocap.js';
import { M } from '../gfx/geo.js';
import { Cape } from './cape.js';
import { Trail } from '../gfx/slash.js';
import { characterMaterial, shared } from '../gfx/materials.js';
import { clamp, lerp, damp, dampAngle, turnTo, wrapPi, rand, Ease, smooth } from '../core/utils.js';

const V3 = THREE.Vector3, CR = [1, 0.1, 0.09], MOLT = [1, 0.27, 0.06];
export const MAXHP = 600, MAXST = 100;
const buildHeroSword = (add) => buildGodslayerSword((l, g, m) => add('handR', l, g, M(0.074, 0, 0).multiply(m || M()))); // a generated hero holds it in the palm
const LIGHTS = ['light1', 'light2', 'light3', 'light4'], EVADE = ['roll', 'dodge'];
// Where a blow leaves the chain (the next light), and which heavy grows out of it
const STEP = { light1: 0, light2: 1, light3: 2, light4: 3, heavy1: 1, riser: 1, heavy2: 2, crescent: 3 };
const HEAVY = { light1: 'riser', light2: 'heavy2', light3: 'crescent', dashcut: 'riser', heavy1: 'heavy2', riser: 'heavy2', heavy2: 'crescent' };
const KEEP = 0.55; // seconds the chain stays open after a blow, a step or an evade
const gaitRate = (s, k = 1) => { const run = clamp((s - 1.5) / 4), spr = clamp((s - 5.4) / 2), st = lerp(0.62, 0.36, run), L = Math.min(lerp(0.55, 1.5, run) + spr * 0.35, s * 0.6 + 0.2) * k; return (s * st) / Math.max(L, 0.1); };
export { gaitRate };

export class Player {
  constructor(G) {
    this.G = G; this.rig = new Humanoid(hero ? hero.dims : {}, hero ? buildHeroSword : buildPlayer, characterMaterial({ glow: 0xff1428, glowPower: 3.4, edge: 0xff1a20 })); if (hero) dressRig(this.rig); this.rig.u.uRim.value.setRGB(0.15, 0.19, 0.29); /* a cold edge, so he stands clear of red, brown and dark giants */ G.scene.add(this.rig.group); this.pos = this.rig.group.position; this.radius = 0.38;
    this.cape = new Cape(hero ? { w: 0.5, flare: 2.0, h: 1.32, cols: 11, rows: 14, color: 0x4a0c10, trim: 0x5a0c12, glow: 0.12, pleats: 34 } : { w: 0.42, flare: 2.1, h: 1.2, cols: 9, rows: 13, color: 0x0b080a, trim: 0xb01020 }); G.scene.add(this.cape.mesh); if (hero && !hero.cape) this.cape.mat.visible = false; this.trail = new Trail(G.scene, { color: CR, life: 0.24, strokes: true, edge: [1, 0.4, 0.36], body: [1, 0.05, 0.045], hot: [1, 0.84, 0.82] });
    this.want = makePose(); this.loco = makePose(); this.vel = new V3(); this.tmp = new V3(); this.sph = [[new V3(), 0.21], [new V3(), 0.2], [new V3(), hero ? 0.29 : 0.18], [new V3(), hero ? 0.25 : 0.15], [new V3(), hero ? 0.25 : 0.15], ...(hero ? [[new V3(), 0.2], [new V3(), 0.2]] : [])]; this.pb = new V3(); this.pt = new V3(); this.reset();
  }
  reset(pos = new V3(), yaw = Math.PI) {
    this.pos.copy(pos); this.pos.y = this.G.world.height(pos.x, pos.z); this.yaw = yaw; this.vel.set(0, 0, 0); this.vy = 0; this.grounded = true; this.hp = MAXHP; this.ghost = MAXHP; this.st = MAXST; this.stDelay = 0; this.ult = 0; this.flasks = 4; this.cd = { q: 0, f: 0 }; this.ph = 0; this.speed = 0; this.sprint = false; this.act = null; this.inv = 0; this.dead = false; this.cine = null; this.combat = 0; this.lift = 0; this.rig.u.uDis.value = 0; this.rig.u.uFlash.value = 0; this.cape.first = true; this.cape.wild = 0; this.cape.dis.value = 0; this.trail.clear(); this.hidden = false; this.rig.group.visible = this.cape.mesh.visible = true; copyPose(this.want, PA.calm); this.rig.bt = 1; this.rig.bl = 0.5; this.stats = { dmg: 0, hits: 0, perfect: 0 }; this.lastEnd = null; this.dodgeT = 9; this.walk = false; this.moveDir = null; this.last = null; this.keep = 0; this.legs = 0; this.back = false; this.tilt = [0, 0]; this.look = 0; this.v0 = [0, 0]; this.winded = false;
  }
  get center() { return this.tmp.copy(this.pos).setY(this.pos.y + 1.05); }
  start(name, o = {}) { const c = PA[o.clip || name]; this.rig.blend(o.blend ?? 0.09); this.act = { name, c, t: 0, hits: new Set(), moved: 0, ev: 0, rate: 1, ...o }; if (STEP[name] !== undefined || name === 'dashcut') { this.last = name === 'dashcut' && this.keep > 0 && LIGHTS.includes(this.last) ? this.last : name; this.keep = KEEP; } else if (o.kb) this.keep = 0; if (o.clip || LIGHTS.includes(name) || c.hit) this.combat = 5; return this.act; }
  spend(n) { if (this.st <= 1) { this.G.ui.starve(); return false; } this.st -= n; this.stDelay = this.st <= 0 ? 1.15 : 0.55; if (this.st < 0) this.st = 0; return true; }

  // ---------- input ----------
  input(dt) {
    const I = this.G.input, a = this.act, G = this.G; let mx = (I.down('KeyD') || I.down('ArrowRight') ? 1 : 0) - (I.down('KeyA') || I.down('ArrowLeft') ? 1 : 0), mz = (I.down('KeyW') || I.down('ArrowUp') ? 1 : 0) - (I.down('KeyS') || I.down('ArrowDown') ? 1 : 0);
    const l = Math.hypot(mx, mz); this.moveDir = null; if (l) { const y = G.cam.yaw; const fx = Math.sin(y), fz = Math.cos(y); this.moveDir = { x: (fx * mz - fz * mx) / l, z: (fz * mz + fx * mx) / l }; }
    if (I.take(['KeyZ'])) this.walk = !this.walk;
    const free = !a, can = free || (a.cancel !== undefined && a.t >= a.cancel), late = a && a.c.hit && a.t > a.c.hit[1], landed = a && a.c.hit && !a.c.heavy && a.hits.size > 0 && a.t > a.c.hit[0] + 0.05, evading = a && EVADE.includes(a.name);
    // evade: out of any wind-up, as soon as a light blow has landed, and in every recovery; only the cut itself commits him
    if ((evading ? a.t >= a.len * 0.8 : can || late || landed || a?.name === 'drink' || (a && a.c.hit && a.t < a.c.hit[0] - 0.03)) && this.grounded && I.take(['ShiftLeft', 'ShiftRight', 'KeyV'], 480)) { this.evade(); return; }
    const flow = can || late || landed; if (!flow && !(this.act?.name === 'jump')) return; // a skill may cut a blow's recovery short, too
    if (!this.grounded || a?.name === 'jump') { if (this.pos.y - G.world.height(this.pos.x, this.pos.z) > 0.5 && I.take(['Mouse0', 'Mouse2']) && this.spend(PA.plunge.sta)) { const p = this.start('plunge', { cancel: PA.plunge.cancel }); p.air = true; } return; }
    if (can && I.take(['Space'])) { if (this.spend(12)) { this.start('jump', { cancel: 9 }); this.vy = 7.4; this.grounded = false; G.audio.play('dodge', 1, 0.8); } return; }
    if (I.take(['KeyR'], 600)) { if (this.ult >= 100) { const t = G.lock || G.nearest(this.pos, 30, G.cam.yaw, 3.2); if (t && !t.untouchable) { this.ultimate(); return; } G.ui.note(t ? 'NOTHING CAN TOUCH HIM NOW' : 'NO PREY IN SIGHT', 'dim'); } else G.ui.note('ECLIPSE NOT YET FULL', 'dim'); }
    if (I.take(['KeyQ'], 600)) { if (this.cd.q <= 0) { this.moonslash(); return; } G.ui.deny('q'); }
    if (I.take(['KeyF'], 600)) { if (this.cd.f <= 0) { if (this.execute()) return; } else G.ui.deny('f'); }
    if (can && !a?.soft && I.take(['KeyC', 'Digit1'], 600)) { if (this.flasks > 0 && this.hp < MAXHP) { this.start('drink', { blend: 0.15, soft: true, cancel: 0.5 }); return; } if (this.hp >= MAXHP) G.ui.note('YOU ARE UNHURT', 'dim'); else G.ui.note('NO EMBERS REMAIN', 'dim'); }
    if (!can) return; const b = I.take(['Mouse0', 'Mouse2'], 600), prev = this.keep > 0 ? this.last : null;
    if (b) { const n = b === 'Mouse2' ? (prev && HEAVY[prev]) || 'heavy1' : evading || (!a && this.dodgeT < 0.3) ? 'dashcut' : prev ? LIGHTS[((STEP[prev] ?? 0) + 1) % 4] : 'light1'; if (this.spend(PA[n].sta)) { this.start(n, { cancel: PA[n].cancel, blend: 0.07 }); this.aim(); return; } }
    // the wish to walk ends a recovery: no blow holds him after it is done
    if (this.moveDir && a && !a.soft && !evading && a.name !== 'jump' && a.t >= a.cancel + 0.03) this.end(0.2);
  }
  aim() { const G = this.G, t = G.lock || (!this.moveDir && G.nearest(this.pos, 6.5, G.cam.yaw, 0.8)) /* standing still he strikes what the player looks at */ || G.nearest(this.pos, 6.5, this.moveDir ? Math.atan2(this.moveDir.x, this.moveDir.z) : this.yaw, 1.3); this.act.target = t; this.act.face = t ? Math.atan2(t.pos.x - this.pos.x, t.pos.z - this.pos.z) : this.moveDir ? Math.atan2(this.moveDir.x, this.moveDir.z) : this.yaw; }
  evade() {
    if (this.G.hunted && !this.spend(18)) return; if (this.keep > 0) this.keep = KEEP + 0.35; if (this.act?.name === 'moonslash' && !this.act.ev) this.cd.q = 1.5; /* the charge was given up, not spent */ const G = this.G, lock = G.lock, d = this.moveDir; const again = this.dodgeT < 0.55 && this.lastEvade === 'dodge'; let dir = d ? Math.atan2(d.x, d.z) : this.yaw + Math.PI, step = !d || (lock && !again); const len = step ? 0.42 : 0.68;
    this.lastEvade = step ? 'dodge' : 'roll'; this.start(this.lastEvade, { dir, blend: 0.06, cancel: len * 0.55, len, dist: step ? (d ? 3.9 : 3.0) : 4.9, pd: false, stepped: 0 }); if (!step) { this.yaw = dir; } G.audio.play('dodge'); G.vfx.dust(this.pos, 7, { speed: 2, size: 0.7, life: 0.8 }); G.vfx.strikes.ghosts.snap([0.3, 0.035, 0.02], 0.3);
  }
  // ---------- signature abilities ----------
  moonslash() { const flow = this.act?.c.hit || EVADE.includes(this.act?.name); this.cd.q = 9; this.start('moonslash', { cancel: PA.moonslash.cancel, blend: flow ? 0.1 : 0.14, armor: true }); if (flow) this.act.t = 0.34; /* the blade is already moving: half the gathering is done */ this.aim(); this.G.audio.play('charge'); this.G.ui.ability('BLOOD MOON SLASH'); this.G.cam.kick(-5, 0.55); }
  execute() {
    const G = this.G, t = G.lock || G.nearest(this.pos, 24, G.cam.yaw, 1.2); if (!t || !t.alive || t.untouchable || t.pos.distanceTo(this.pos) > 30) { G.ui.note('NO PREY IN SIGHT', 'dim'); return false; }
    this.cd.f = 17; this.start('execute', { cancel: PA.execute.cancel, target: t, phase: 0, armor: true, hold: true }); this.act.t = -0.26; this.inv = 2.4; G.audio.play('warp'); G.ui.ability('DIVINE EXECUTION'); G.vfx.strikes.vanish(this); G.post.wave(this.center, 0.035, 0.4); return true;
  }
  ultimate() { this.ult = 0; this.start('ascend', { cancel: 5.55, blend: 0.2, armor: true, ground: this.pos.y }); this.inv = 7; this.G.startUltimate(); }

  hurt(dmg, { from, heavy = false, knock = 4, unblockable = false } = {}) {
    if (this.dead || this.cine || this.G.state !== 'play') return 'none'; const a = this.act, G = this.G;
    if (this.inv > 0 || (a && (a.name === 'roll' || a.name === 'dodge') && a.t > 0.02 && a.t < (a.name === 'roll' ? 0.42 : 0.3) && !unblockable)) { if (a && (a.name === 'roll' || a.name === 'dodge') && !a.pd) { a.pd = true; this.stats.perfect++; this.ult = Math.min(100, this.ult + 9); this.st = Math.min(MAXST, this.st + 25); G.slow(0.22, 0.42); G.audio.play('perfect'); G.ui.note('PERFECT EVASION'); G.vfx.strikes.evade(this); G.post.wave(this.center, 0.03, 0.5); } return 'dodged'; }
    if (a?.armor) dmg *= 0.5; this.hp = Math.max(0, this.hp - dmg); this.combat = 6; this.rig.u.uFlash.value = 1; this.rig.u.uFlashC.value.setRGB(0.26, 0.006, 0.004); /* a red edge: his steel must stay steel */ G.audio.play('hurt'); G.ui.hurt(dmg / MAXHP); G.shake(heavy ? 0.75 : 0.5); G.hitstop(0.06); G.post.fx.hurt = Math.min(1, 0.5 + dmg / 200); const dx = this.pos.x - (from?.x ?? this.pos.x), dz = this.pos.z - (from?.z ?? this.pos.z), l = Math.hypot(dx, dz) || 1; const dir = new V3(dx / l, 0.25, dz / l); G.vfx.burst(this.center, 26, MOLT, { dir, speed: 9, spread: 0.7, life: 0.5, size: 0.055, power: 6, heat: 1 }); G.vfx.dust(this.center, 3, { c: [0.1, 0.012, 0.012], a: 0.7, speed: 1.6, size: 0.6, life: 0.6 });
    if (this.hp <= 0) { this.die(); return 'dead'; } if (a?.armor) return 'hit';
    this.vel.set((dx / l) * knock * 1.4, 0, (dz / l) * knock * 1.4); this.yaw = Math.atan2(-dx, -dz); this.start(heavy ? 'knock' : 'hit', { blend: 0.05, cancel: heavy ? 1.0 : 0.3, kb: true }); this.inv = heavy ? 1.15 : 0.45; return 'hit';
  }
  die() { this.dead = true; this.start('death', { blend: 0.12 }); this.trail.clear(); this.G.onPlayerDeath(); }
  heal() { this.flasks--; this.hp = Math.min(MAXHP, this.hp + 270); this.G.audio.play('drink'); this.G.vfx.strikes.heal(this); }

  // ---------- frame ----------
  update(dt, ctl) {
    const G = this.G, W = G.world; this.dodgeT += dt; this.inv = Math.max(0, this.inv - dt); this.combat = Math.max(0, this.combat - dt); for (const k in this.cd) this.cd[k] = Math.max(0, this.cd[k] - dt); this.stDelay -= dt; if (this.stDelay <= 0 && !(this.sprint && this.speed > 5.4 && G.hunted)) this.st = Math.min(MAXST, this.st + (this.act && !this.act.soft ? 14 : 42) * dt); this.ghost = this.ghost > this.hp ? Math.max(this.hp, this.ghost - dt * 180) : this.hp; const f = this.rig.u.uFlash; f.value = Math.max(0, f.value - dt * 6);
    if (ctl && !this.dead) this.input(dt); else this.moveDir = null;
    const a = this.act; let dx = 0, dz = 0, trailOn = false; if (!a || EVADE.includes(a.name)) this.keep -= dt;
    if (a) { if (STEP[a.name] !== undefined || a.name === 'dashcut') a.rate = a.t < a.c.hit[0] ? 1.3 : a.t > a.c.hit[1] ? 1.12 : 1; /* quick to answer, full weight in the cut, quick to let go */ a.t += dt * a.rate; this.updateAct(a, dt); }
    const act = this.act, soft = act?.soft, lock = G.lock;
    if (!act || soft || act.name === 'jump') {
      const holdS = G.input.down('ShiftLeft') || G.input.down('ShiftRight'), md = ctl ? this.moveDir : null; if (!holdS || this.st >= 25) this.winded = false; this.sprint = !!(md && holdS && !this.winded && this.st > 0 && !soft && this.dodgeT > 0.05); if (this.sprint && this.speed > 5 && G.hunted) { /* the open road costs no breath */ this.st = Math.max(0, this.st - 11 * dt); this.stDelay = 0.4; if (this.st <= 0) { this.stDelay = 0.7; this.winded = true; } }
      const strafe = lock && !this.sprint, top = !md ? 0 : soft ? 1.7 : this.walk ? 1.8 : this.sprint ? 7.4 : strafe ? 4.1 : 5.0, air = !this.grounded; const k = air ? 2 : md ? 18 : 16; this.vel.x = damp(this.vel.x, md ? md.x * top : 0, k, dt); this.vel.z = damp(this.vel.z, md ? md.z * top : 0, k, dt);
      if (strafe) this.yaw = dampAngle(this.yaw, Math.atan2(lock.pos.x - this.pos.x, lock.pos.z - this.pos.z), 18, dt); else if (md) { const ty = Math.atan2(md.x, md.z), before = this.yaw; this.yaw = dampAngle(this.yaw, ty, this.sprint ? 12 : 18, dt); this.bank = damp(this.bank || 0, clamp(-wrapPi(ty - before) * 0.5, -0.2, 0.2), 8, dt); }
    } else { const k = act.kb ? 5 : 11; this.vel.x = damp(this.vel.x, 0, k, dt); this.vel.z = damp(this.vel.z, 0, k, dt); }
    dx += this.vel.x * dt; dz += this.vel.z * dt; if (act?.dx) { dx += act.dx; dz += act.dz; act.dx = act.dz = 0; }
    if (!act?.fly) { if (dx || dz) W.col.move(this.pos, dx, dz, this.radius, this.grounded); G.separate(this); const gy = W.height(this.pos.x, this.pos.z); if (this.grounded) { if (this.pos.y - gy > 0.7) this.grounded = false, (this.vy = 0); else this.pos.y = Math.abs(gy - this.pos.y) < 0.02 ? gy : damp(this.pos.y, gy, 22, dt); } if (!this.grounded) { this.vy -= 21 * dt; this.pos.y += this.vy * dt; if (this.pos.y <= gy && this.vy <= 0) { this.pos.y = gy; this.grounded = true; const hard = this.vy < -9; G.audio.play('land'); G.vfx.dust(this.pos, 8, { speed: 2.4, size: 0.8, ring: true }); if (this.act?.name === 'jump') { this.start('land', { cancel: 0.06, blend: 0.05, soft: true }); if (hard) G.shake(0.15); } } } }
    this.speed = Math.hypot(this.vel.x, this.vel.z);
    // pose
    const now = shared.uTime.value; let target;
    if (this.act && !this.act.soft) { sample(this.act.c, Math.max(0, this.act.t), this.want); target = this.want; } else {
      const sp = this.speed, armed = this.combat > 0 || lock, base = sp > 0.7 ? (armed && sp < 4.6 ? PA.guard : PA.runHold) : armed ? PA.guard : PA.calm; if (base !== this.baseP) { this.baseP = base; this.rig.blend(0.22); } const s = Math.sin(this.yaw), c = Math.cos(this.yaw), lz = sp > 0.05 ? (this.vel.x * s + this.vel.z * c) / sp : 1, lx = sp > 0.05 ? (this.vel.x * c - this.vel.z * s) / sp : 0; const p0 = this.ph; this.ph = (this.ph + (cadence(this.gaitName(lx, lz), sp, this.rig.d.hipH) ?? gaitRate(sp)) * dt) % 1; if (sp > 0.6 && this.grounded && (Math.floor(p0 * 2) !== Math.floor(this.ph * 2) || this.ph < p0)) { G.audio.play('step', sp > 5.5 ? 1.5 : 1); if (sp > 5.5) G.vfx.dust(this.pos, 2, { speed: 0.8, size: 0.5, life: 0.7, a: 0.4 }); }
      gait(this.loco, base, this.ph, sp, lx, lz, { keepGrip: base === PA.guard ? 1 : 0 }); const br = Math.sin(now * 1.9); this.loco.sp[0] += br * 0.018; this.loco.rh[1] += br * 0.007; this.loco.hip[1] += br * 0.005; this.loco.hipR[2] += (this.bank || 0); target = this.loco;
      if (this.act) { sample(this.act.c, this.act.t, this.want); for (const k of ['lh', 'rh', 'hd']) for (let i = 0; i < 3; i++) this.want[k][i]; if (sp > 0.4) for (const k of ['fr', 'fl', 'hip', 'hipR']) for (let i = 0; i < this.want[k].length; i++) this.want[k][i] = this.loco[k][i]; target = this.want; }
    }
    this.rig.group.rotation.y = this.yaw + (this.act?.spinA || 0); this.rig.apply(target, dt); this.mocap(dt); this.rig.group.updateMatrixWorld(true);
    // blade sweep
    this.rig.bladeWorld(0.15, 1.64); const h = this.act?.c.hit; if (h && this.act.t >= h[0] - 0.02 && this.act.t <= h[1] + 0.05 && !this.act.air) { trailOn = !(moves[this.act.name] && this.act.t > TUNE[this.act.name]?.cutEnd); if (this.act.t >= h[0] && this.act.t <= h[1]) G.bladeHits(this, this.pb, this.pt, this.rig.base, this.rig.tip); } if (this.act?.name === 'execute' && this.act.t > 0.3 && this.act.t < 1.2) trailOn = true; { const w = this.act?.c.heavy || this.act?.name === 'execute' ? 1.25 : 1, m = this.trail.push(this.rig.base, this.rig.tip, trailOn, w); if (trailOn) G.vfx.edge(this, this.rig.tip, this.pt, m, dt, w); } this.pb.copy(this.rig.base); this.pt.copy(this.rig.tip);
    this.updateCape(dt); shared.uPlayer.value.copy(this.pos);
  }
  // Captured motion, where a clip exists, drawn over the keyed pose
  gaitName() { const sp = this.speed; return sp > 5.6 ? 'sprint' : sp > 2.4 ? 'run' : 'walk'; }
  // One captured run serves every direction: the legs turn to where he goes, the chest stays on the foe, and walking backwards plays it in reverse.
  // The body leans into every start, stop and turn, and the head finds whoever is near.
  carry(dt) {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), v = this.vel, sp = this.speed; let to = 0; if (sp > 0.7) { const a = Math.atan2(v.x * c - v.z * s, v.x * s + v.z * c); if (Math.abs(a) > (this.back ? 1.45 : 1.85)) { this.back = true; to = wrapPi(a + Math.PI); } else { this.back = false; to = a; } } this.legs = damp(this.legs, clamp(to, -1.6, 1.6), 12, dt);
    const ax = dt > 1e-4 ? (v.x - this.v0[0]) / dt : 0, az = dt > 1e-4 ? (v.z - this.v0[1]) / dt : 0; this.v0 = [v.x, v.z]; this.tilt[0] = damp(this.tilt[0], clamp((ax * s + az * c) * 0.006, -0.16, 0.2), 9, dt); this.tilt[1] = damp(this.tilt[1], clamp(-(ax * c - az * s) * 0.006, -0.16, 0.16) + (this.bank || 0) * 0.6, 9, dt);
    const T = this.G.lock || this.G.nearest(this.pos, 9, this.yaw, 1.4); this.look = damp(this.look, T ? clamp(wrapPi(Math.atan2(T.pos.x - this.pos.x, T.pos.z - this.pos.z) - this.yaw), -1, 1) : 0, 7, dt);
  }
  mocap(dt) {
    const a = this.act; if (a && !a.soft) {
      let n = a.name, c = a.c, o; if (n === 'roll' || n === 'dodge') { if (n === 'dodge') { const r = wrapPi(a.dir - this.yaw), k = Math.abs(r); n = k > 2.36 ? 'dodgeB' : k < 0.78 ? 'dodgeF' : r > 0 ? 'dodgeL' : 'dodgeR'; } c = { len: a.len }; o = { grip: 0, fade: 0.07 }; } else if (n === 'death' || n === 'hit') { if (n === 'death') c = { len: 2.2 }; o = { grip: n === 'hit' ? 1 : 0, fade: 0.08 }; } else if (c.hit) o = { fade: 0.08 };
      overlay(this.rig, moves[n] ? n : null, c, Math.max(0, a.t), dt, o); return;
    }
    this.carry(dt); const sp = this.speed, armed = this.combat > 0 || this.G.lock, n = a ? a.name : sp > 0.7 ? this.gaitName() : armed ? 'guard' : 'idle'; if (a || !moves[n]) { overlay(this.rig, null, null, 0, dt, { fade: 0.2 }); return; }
    const still = sp <= 0.7; overlay(this.rig, n, null, still ? shared.uTime.value : this.ph, dt, { cycle: !still, fade: 0.18, carry: this });
  }
  updateCape(dt) { const b = this.rig, S = this.sph; b.boneWorld('chest', S[0][0], 0, 0.06, -0.0); b.boneWorld('spine', S[1][0], 0, 0.05, 0); b.boneWorld('hips', S[2][0], 0, -0.02, 0); b.boneWorld('thighL', S[3][0], 0, -0.25, 0); b.boneWorld('thighR', S[4][0], 0, -0.25, 0); if (hero) { b.boneWorld('chest', S[5][0], -0.14, 0.09, -0.045); b.boneWorld('chest', S[6][0], 0.14, 0.09, -0.045); } /* the shoulder plates: without them they come through the cloth when he turns */ this.cape.update(dt, this.rig.b.chest, hero ? [0, 0.262, -0.135] : [0, 0.235, -0.085], S, this.G.world.height(this.pos.x, this.pos.z), [2.6, 0.8]); }
  updateAct(a, dt) {
    const G = this.G, c = a.c, t = a.t, pt = t - dt * a.rate;
    if (a.face !== undefined && c.hit && t < c.hit[1]) { if (a.target?.alive) a.face = Math.atan2(a.target.pos.x - this.pos.x, a.target.pos.z - this.pos.z); else if (this.moveDir && t < c.hit[0]) a.face = Math.atan2(this.moveDir.x, this.moveDir.z); this.yaw = dampAngle(this.yaw, a.face, t < c.hit[0] ? 26 : 5, dt); }
    if (c.move) for (const [m0, m1, d] of c.move) { const k0 = Ease.out(clamp((pt - m0) / (m1 - m0))), k1 = Ease.out(clamp((t - m0) / (m1 - m0))); let s = (k1 - k0) * d; if (a.target?.alive) { const gap = Math.hypot(a.target.pos.x - this.pos.x, a.target.pos.z - this.pos.z) - a.target.radius - 0.9; s *= gap > 1.2 ? 1.6 : clamp(gap / 0.6); } a.dx = (a.dx || 0) + Math.sin(this.yaw) * s; a.dz = (a.dz || 0) + Math.cos(this.yaw) * s; }
    if (c.spin && !moves[a.name]) a.spinA = Ease.io(clamp((t - c.spin[0]) / (c.spin[1] - c.spin[0]))) * c.spin[2];
    if (c.hit && !a.sw && t > c.hit[0] - 0.05) { a.sw = true; G.audio.play(c.heavy ? 'bigswing' : 'swing', c.vol || 1, c.pitch || 1); }
    if (c.slam && !a.sl && t > c.hit[1] - 0.04 && !a.air) { a.sl = true; const p = this.rig.tip.clone(); p.y = G.world.height(p.x, p.z) + 0.05; G.vfx.fx('crack', p, { size: 1.5 + c.slam * 2.4, life: 2.6, color: MOLT, power: 2.2 }); G.vfx.fx('shock', p, { size: 2.6 + c.slam * 3, life: 0.4, color: MOLT, power: 0.55, grow: [0.15, 1] }); G.vfx.dust(p, 12, { speed: 4, size: 1, ring: true }); G.vfx.rocks(p, 3 + c.slam * 6, { speed: 4.5 + c.slam * 2, size: 0.1 + c.slam * 0.06, r: 0.4 }); G.vfx.burst(p, 30, MOLT, { speed: 8, up: 0.9, life: 0.8, size: 0.06, power: 6, heat: 1 }); G.vfx.plume(p, 0.6 + c.slam * 0.4, 2, 0.6, 0.4, MOLT); G.audio.play('slam', 0.5); G.shake(0.3 + c.slam * 0.3); if (a.name === 'plunge') G.areaHit(p, 2.9, { dmg: 120, poise: 25, heavy: true }, a.hits); }
    switch (a.name) {
      case 'roll': case 'dodge': { const k0 = Ease.out(clamp(pt / (a.len * 0.82))), k1 = Ease.out(clamp(t / (a.len * 0.82))), s = (k1 - k0) * a.dist; a.dx = Math.sin(a.dir) * s; a.dz = Math.cos(a.dir) * s; this.dodgeT = 0; if (t >= a.len) { this.end(0.16); if (this.moveDir) { this.vel.x = this.moveDir.x * 5; this.vel.z = this.moveDir.z * 5; } } return; }
      case 'crescent': if (!a.ev && t > c.wave) { a.ev = 1; G.spawnMoonWave(this, { k: 0.5, dmg: 130, poise: 25, far: 0.42 }); } break;
      case 'jump': if (t > 0.5) a.t = 0.5; return;
      case 'plunge': if (a.air) { if (!this.grounded) { a.t = Math.min(a.t, 0.17); this.vy -= 16 * dt; } else { a.air = false; a.t = 0.2; } } break;
      case 'drink': if (!a.ev && t > 0.42) { a.ev = 1; this.heal(); } break;
      case 'moonslash': this.chargeFx(a, t, dt); if (!a.ev && t > PA.moonslash.release) { a.ev = 1; G.spawnMoonWave(this); } break;
      case 'execute': this.executeFx(a, t, dt); break;
      case 'ascend': { const k = t < 0.7 ? 0 : t < 1.9 ? Ease.io((t - 0.7) / 1.2) : t < 4.75 ? 1 : 1 - Ease.in(clamp((t - 4.75) / 0.5)); a.fly = t < 5.25; if (a.fly) this.pos.y = a.ground + k * 3.6 + Math.sin(t * 2) * 0.08 * k; this.cape.wild = k * 0.9; break; }
      case 'death': case 'victory': case 'finisher': return;
    }
    if (t >= c.len) this.end(0.14);
  }
  end(b = 0.15) { if (this.act?.name === 'execute') { this.cape.dis.value = 0; this.rig.u.uDis.value = 0; } if (this.act?.spinA) this.yaw = wrapPi(this.yaw + this.act.spinA); this.cape.wild = 0; this.act = null; this.rig.blend(b); }
  chargeFx(a, t, dt) { const G = this.G, b = this.rig; if (t < 0.64) { for (let i = 0; i < 3 * G.vfx.k; i++) { const p = b.base.clone().lerp(b.tip, rand()), o = new V3(rand(-1, 1), rand(-0.6, 1), rand(-1, 1)).normalize().multiplyScalar(rand(0.8, 1.8)); G.vfx.add.emit(p.clone().add(o), o.multiplyScalar(-3.2), 0.3, 0.06, -0.5, 0.1, 0, MOLT, 5, 0.045, 0, 1); } a.owed = (a.owed || 0) + (40 + t * 260) * G.vfx.k * dt; for (; a.owed >= 1; a.owed--) G.vfx.strikes.lick(b.base.clone().lerp(b.tip, rand(0.1, 1)), 0.08 + t * 0.12, 1.5, null, 0.35); if (Math.random() < 0.3) G.vfx.light(b.tip, [1, 0.16, 0.05], 12 * t + 3, 0.2, 8); b.u.uFlashC.value.setRGB(1, 0.12, 0.03); b.u.uFlash.value = Math.max(b.u.uFlash.value, t * 1.1); G.post.fx.radial = t * 0.05; } }
  executeFx(a, t, dt) {
    const G = this.G, T = a.target; if (t < 0) { const k = clamp((t + 0.26) / 0.2); this.rig.u.uDis.value = k * 1.05; this.cape.dis.value = k; return; }
    if (a.phase === 0) { a.phase = 1; const y = T.yaw + Math.PI, big = T.boss, d = T.radius + (big ? 2.0 : 1.15); a.big = big; this.pos.set(T.pos.x + Math.sin(y) * d, 0, T.pos.z + Math.cos(y) * d); G.clampArena(this.pos); this.pos.y = G.world.height(this.pos.x, this.pos.z) + (big ? 4.4 : 0); a.fly = big; a.y0 = this.pos.y; this.yaw = Math.atan2(T.pos.x - this.pos.x, T.pos.z - this.pos.z); this.cape.first = true; G.slow(0.32, 0.75); G.cam.execute(this, T); G.vfx.strikes.vanish(this, false); G.post.wave(this.center, 0.03, 0.4); G.post.fx.desat = 0.6; }
    const k = clamp(1 - t / 0.16); this.rig.u.uDis.value = k > 0 ? k : 0; this.cape.dis.value = k; if (t < 0.4 && T.alive) this.yaw = Math.atan2(T.pos.x - this.pos.x, T.pos.z - this.pos.z);
    if (a.phase === 1 && t > PA.execute.stab) { a.phase = 2; const p = this.rig.tip.clone().lerp(this.rig.base, 0.35); G.damage(T, { dmg: 560, poise: 60, pos: p, dir: new V3(Math.sin(this.yaw), 0.2, Math.cos(this.yaw)), heavy: true, crit: true }); G.hitstop(0.16); G.shake(0.55); G.blow(new V3(Math.sin(this.yaw), -0.2, Math.cos(this.yaw)), 0.7); G.vfx.burst(p, 50, MOLT, { speed: 9, dir: new V3(-Math.sin(this.yaw), 0.5, -Math.cos(this.yaw)), spread: 0.7, life: 0.8, size: 0.06, power: 7, heat: 1 }); G.vfx.strikes.cut(p, new V3(Math.sin(this.yaw), 0, Math.cos(this.yaw)), 1.8); }
    if (a.phase === 2 && t > 0.5) { a.owed = (a.owed || 0) + 130 * G.vfx.k * dt; for (; a.owed >= 1; a.owed--) G.vfx.strikes.lick(this.rig.base.clone().lerp(this.rig.tip, rand(0.3, 1)), 0.13 + t * 0.06, 1.9); } // the blade cooks inside the wound
    if (a.phase === 2 && t > PA.execute.rip) { a.phase = 3; const p = this.rig.base.clone().lerp(this.rig.tip, 0.6); G.vfx.explode(a.big ? p : p.clone().setY(Math.min(p.y, G.world.height(p.x, p.z) + 1)), a.big ? 4.6 : 2.6, [1, 0.2, 0.05], { power: 0.85 }); G.areaHit(p, 6.5, { dmg: 380, poise: 70, heavy: true, crit: true, pos: p }, new Set(), 9); G.audio.play('boom', 0.7); G.shake(0.9); G.blow(new V3(-Math.sin(this.yaw), 0.3, -Math.cos(this.yaw)), 0.85); G.impactFrame(); G.hitstop(0.1); G.post.wave(p, 0.07, 0.7); G.post.fx.radial = 0.1; a.fall = this.pos.y; }
    if (a.phase === 3 && a.fly) { a.vf = (a.vf || 2.5) - 22 * dt; this.pos.y += a.vf * dt; const g = G.world.height(this.pos.x, this.pos.z); a.dx = -Math.sin(this.yaw) * dt * 3; const nx = this.pos.x - Math.sin(this.yaw) * dt * 3, nz = this.pos.z - Math.cos(this.yaw) * dt * 3; this.pos.x = nx; this.pos.z = nz; a.dx = a.dz = 0; if (this.pos.y <= g) { this.pos.y = g; a.fly = false; this.grounded = true; this.vy = 0; G.audio.play('land'); G.vfx.dust(this.pos, 8, { ring: true, speed: 3 }); } }
  }
}
