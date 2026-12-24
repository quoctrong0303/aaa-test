// Veyrath, the Unlit Wyrm: comes down between the crypt and the arch when you carry the last ember. Mesh, skeleton, clips and attack timing come from the asset forge.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Beast, ClipRig } from './beast.js';
import veyrath from '../assets/veyrath.glb?url';
import { shared, lowCost } from '../gfx/materials.js';
import { lighten, shrink } from '../gfx/geo.js';
import { clamp, damp, turnTo, rand, wrapPi, Ease } from '../core/utils.js';
const V3 = THREE.Vector3, HOT = [1, 0.6, 0.3], WHITE = [1, 0.86, 0.62], SUN = [1, 0.34, 0.07], ASH = [0.03, 0.02, 0.022];
export const LAIR = { x: 7, z: 12, r: 14, yaw: -1.25 }; // the open ground before the arch
let file = null;
export async function loadWyrm() { const g = await new GLTFLoader().loadAsync(veyrath), x = g.asset.extras; if (!x?.clips?.breath || !g.animations.length) throw new Error('The wyrm has no clips'); if (lowCost) { const l = []; g.scene.traverse((o) => { if (o.isMesh) l.push(o); }); await Promise.all([lighten(l, 0.4), shrink(g.scene)]); } file = { scene: g.scene, clips: g.animations, info: x }; }
export const hasWyrm = () => !!file;

export class Wyrm extends Beast {
  constructor(G) { super(G, LAIR.x, LAIR.z, LAIR.yaw, { rig: new ClipRig(file), name: 'veyrath', hp: 13000 }); this.boss = true; this.rig.u.uWindow = { value: 1 }; this.rig.u.uRim.value.setRGB(0.2, 0.24, 0.35); /* a cold edge: his hide is as dark as the cliff behind him */ this.title = 'Veyrath, the Unlit Wyrm';
    // Pale smoke hangs behind him, on the far side from the lens: he is the dark shape on it, whatever he stands before.
    this.smoke = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uNoise: shared.uNoise, uTime: shared.uTime, uA: { value: 0 } }, vertexShader: 'varying vec2 vU; void main(){ vU=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'uniform sampler2D uNoise; uniform float uTime,uA; varying vec2 vU; void main(){ vec2 p=(vU-vec2(.5,.36))/vec2(.5,vU.y>.36?.64:.36); float n=texture2D(uNoise,vU*vec2(.5,.3)-vec2(uTime*.004,uTime*.009)).r*.6+texture2D(uNoise,vU*vec2(1.3,.8)+vec2(uTime*.007,-uTime*.016)).g*.4; float a=smoothstep(1.,.15,length(p)+(n-.5)*.9)*uA; gl_FragColor=vec4(mix(vec3(.30,.24,.19),vec3(.21,.20,.21),vU.y),a); }' }));
    this.smoke.visible = false; this.smoke.renderOrder = 1; G.scene.add(this.smoke); this.away = new V3(); this.poiseMax = 320; this.radius = 1.75; this.tall = 6; this.d = new V3(); this.m = new V3(); this.q = new THREE.Quaternion(); this.p = new THREE.Quaternion(); }
  reset() { super.reset(); this.clear(); this.state = 'away'; this.rig.group.visible = false; this.alt = 0; this.air = 0; this.ghost = this.hp; this.enraged = false; this.last = ''; this.diveCd = 6; this.fireCd = 5; }
  clear() { for (const f of this.marks || []) this.G.vfx?.kill(f); this.marks = []; }
  get engaged() { return this.alive && (this.state === 'fight' || this.state === 'land'); }
  get vulnerable() { return this.act?.n === 'stagger'; }
  wake() { if (this.state === 'idle' && this.alive) { this.state = 'fight'; this.wait = 0.5; this.G.onWyrmWake(); } }
  /** Waits at the arch, already down. */
  settle() { this.state = 'idle'; this.alt = this.air = 0; this.act = null; this.rig.group.visible = true; this.rig.play('idle', 0); }
  descend() { this.settle(); this.state = 'land'; this.landT = 0; this.alt = 24; this.air = 1; this.rig.play('flap', 0); }
  start(n) {
    const own = { stagger: { len: 2.3 }, gust: { len: 1.15, hit: [0.56, 0.7] }, dive: { len: 3.5, hit: [2.45, 2.55] }, back: { len: 0.95 } }[n]; if (!own) { super.start(n); this.act.ev = {}; return this.act; }
    this.rig.play(n === 'stagger' ? 'hit' : 'flap', 0.18); return (this.act = { n, t: 0, hit: false, i: {}, c: own, ev: {} });
  }
  onHit(h) {
    if (this.state === 'land') return; this.wake(); this.hp = Math.max(0, this.hp - h.dmg); this.poise += h.poise; this.rig.u.uFlash.value = h.heavy ? 0.9 : 0.55; this.rig.u.uFlashC.value.setRGB(1.3, 0.5, 0.2);
    if (this.hp <= 0) { this.alive = false; this.clear(); this.start('down'); this.G.onHuskDeath(this); return; } // it does not flinch until its guard breaks
    if (!this.enraged && this.hp < this.maxHp * 0.5) { this.enraged = true; this.poise = 0; this.clear(); if (this.alt < 0.5) this.start('howl'); this.diveCd = 0; return; }
    if (this.poise > this.poiseMax && this.alt < 0.5) { this.poise = 0; this.clear(); this.start('stagger'); const G = this.G; G.audio.play('grunt'); G.ui.note('GUARD BROKEN', 'gold'); G.slow(0.35, 0.3); G.shake(0.5); }
  }
  lockPoint(o) { return this.rig.boneWorld('neck1', o); }
  capsules() { const f = this.rig, L = []; for (const [n, m, r] of [['hips', 'chest', 0.85], ['chest', 'neck2', 0.6], ['neck2', 'head', 0.45], ['head', 'jaw', 0.45], ['tail1', 'tail3', 0.4], ['upperarmL', 'pawL', 0.38], ['upperarmR', 'pawR', 0.38], ['thighL', 'cannonL', 0.42], ['thighR', 'cannonR', 0.42]]) { f.boneWorld(n, this.a); f.boneWorld(m, this.c); L.push([this.a.x, this.a.y, this.a.z, this.c.x, this.c.y, this.c.z, r]); } return L; }
  mark(p, r, life) { const f = this.G.vfx.fx('tele', p.clone().setY(this.G.world.height(p.x, p.z) + 0.12), { size: r, life, color: [1, 0.28, 0.08], power: 1.5 }); this.marks.push(f); if (this.marks.length > 8) this.marks.shift(); return f; }
  go(x, z) { this.G.world.col.move(this.pos, x, z, this.radius); const dx = this.pos.x - LAIR.x, dz = this.pos.z - LAIR.z, r = Math.hypot(dx, dz); if (r > LAIR.r) { this.pos.x = LAIR.x + (dx / r) * LAIR.r; this.pos.z = LAIR.z + (dz / r) * LAIR.r; } }

  think(dt, d, off) {
    this.wait -= dt; this.diveCd -= dt; this.fireCd -= dt; const a = Math.abs(off); if (this.wait > 0 || this.G.player.dead) return; const w = {};
    if (d < 6.2 && a < 0.55) w.bite = 3; if (d < 6.5) w.gust = a > 1.1 ? 4 : 0.8; if (d > 5.5 && d < 14 && a < 0.35) w.breath = 2.4; if (d > 6.5 && d < 11 && a < 0.3) w.pounce = 1.8; if (this.enraged && this.diveCd <= 0) w.dive = 5;
    if (this.fireCd <= 0 && d <= 5.5 && a < 0.9) w.back = 6; // crowded, it springs away and burns the ground it left
    let s = 0; for (const k in w) s += w[k] *= k === this.last ? 0.35 : 1; if (!s) return; let r = rand(s); for (const k in w) if ((r -= w[k]) <= 0) { this.last = k; this.start(k); if (k === 'dive') this.diveCd = 13; if (k === 'breath' || k === 'back') this.fireCd = this.enraged ? 8 : 11; this.wait = this.enraged ? rand(0.35, 0.8) : rand(0.8, 1.5); this.G.audio.play('grunt', 1, 0.6); return; }
  }
  update(dt) {
    const G = this.G, P = G.player, R = this.rig, C = R.info.clips, f = R.u.uFlash; f.value = Math.max(0, f.value - dt * 6); this.ghost = this.ghost > this.hp ? Math.max(this.hp, this.ghost - dt * 1400) : this.hp; if (this.state === 'away') return;
    if (!this.alive) { this.dis += dt; this.alt = Math.max(0, this.alt - dt * 9); this.air = damp(this.air, 0, 5, dt); this.ground(); if (this.dis > 3) { R.u.uDis.value = (this.dis - 3) * 0.32; for (let i = 0; i < 2; i++) { R.boneWorld(['chest', 'hips', 'neck2', 'head', 'tail2', 'wing2L', 'wing2R'][(rand() * 7) | 0], this.a); G.vfx.burst(this.a, 2, [1, 0.45, 0.14], { speed: 1.2, grav: 1.8, life: 1.7, size: 0.11, r: 0.9 }); } } if (this.dis > 6.4) { R.group.visible = false; return; } R.mixer.update(dt); return; }
    const dx = P.pos.x - this.pos.x, dz = P.pos.z - this.pos.z, d = Math.hypot(dx, dz) || 1, ty = Math.atan2(dx, dz), off = wrapPi(ty - this.yaw); this.poise = Math.max(0, this.poise - dt * 9); let spd = 0, turn = 0;
    if (this.state === 'land') this.landing(dt);
    if (this.state === 'idle' && d < 24 && !P.dead && !(G.safeT > 1.6) && G.state === 'play') this.wake(); if (this.state === 'fight' && (d > 48 || P.dead)) { this.state = 'idle'; }
    if (this.state === 'fight' && !this.act && G.state === 'play') { this.think(dt, d, off); if (!this.act) { if (Math.abs(off) > 0.12) { turn = 1; this.yaw = turnTo(this.yaw, ty, (this.enraged ? 2.3 : 1.8) * dt); } if (Math.abs(off) < 1) spd = d > 12 ? 7.5 : d > 5.4 ? 2.9 : 0; } }
    if (this.act) this.attack(dt, d, ty);
    this.speed = damp(this.speed, spd, 4, dt); if (this.speed > 0.05 && !this.act) this.go(Math.sin(this.yaw) * this.speed * dt, Math.cos(this.yaw) * this.speed * dt);
    if (!this.act && this.state !== 'land') { const n = this.speed > 5 ? 'run' : this.speed > 0.4 || (turn && Math.abs(off) > 0.3) ? 'walk' : 'idle', s0 = R.now.time; R.play(n, 0.3); if (C[n].stride) { R.now.timeScale = (Math.max(this.speed, 1.8) * C[n].length) / C[n].stride; const h = C[n].length / 2; if (Math.floor(s0 / h) !== this.beat) { this.beat = Math.floor(s0 / h); this.tread(0.6); } } }
    this.ground(); R.group.rotation.y = this.yaw; R.mixer.update(dt); if (this.air > 0.02) this.tuck(this.air); R.group.updateMatrixWorld(true); if (this.act) this.strike(dt); if (this.alt < 1) this.shove(P);
    if (rand() < (this.enraged ? 0.7 : 0.3) * G.vfx.k) { R.boneWorld('chest', this.a); this.a.addScaledVector(this.d.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)), 1.1); G.vfx.add.emit(this.a, new V3(rand(-0.5, 0.5), rand(0.6, 2), rand(-0.5, 0.5)), rand(0.7, 1.5), rand(0.07, 0.16), -0.5, 0.6, 0.8, HOT, 3, 0.02, 0.5, 1); }
  }
  /** Called each frame: turns the smoke to the lens and keeps it behind the body. */
  haze(cam) { const s = this.smoke, a = s.material.uniforms.uA; a.value = this.rig.group.visible ? 0.55 * clamp(1 - this.alt / 9) * clamp(1 - (this.dis || 0) / 5) : 0; s.visible = a.value > 0.01; if (!s.visible) return; this.away.copy(this.pos).sub(cam).setY(0).normalize(); s.position.copy(this.pos).addScaledVector(this.away, 5.5); s.position.y += 3.6; s.rotation.y = Math.atan2(-this.away.x, -this.away.z); s.scale.set(23, 11, 1); }
  ground() { this.pos.y = this.G.world.height(this.pos.x, this.pos.z) + this.alt; }
  tread(k) { const d = this.pos.distanceTo(this.G.player.pos); this.G.audio.play('bossStep', k * clamp(1.2 - d / 40, 0.1, 1)); this.G.shake(clamp(0.14 - d / 150, 0, 0.14)); }
  /** Keeps the player outside the trunk, which is longer than one circle can cover. */
  shove(P) { if (P.dead || P.cine || P.act?.name === 'roll' || P.act?.name === 'execute') return; for (const n of ['chest', 'hips']) { this.rig.boneWorld(n, this.a); const x = P.pos.x - this.a.x, z = P.pos.z - this.a.z, l = Math.hypot(x, z), m = 1.35; if (l < m && l > 1e-3 && P.pos.y < this.a.y + 0.6) this.G.world.col.move(P.pos, (x / l) * (m - l), (z / l) * (m - l), P.radius || 0.38); } }
  /** The clips keep the feet where they stand; in the air the legs fold back. */
  tuck(k) { this.d.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)); const X = this.d; for (const [n, a] of [['thigh', 0.75], ['shin', 0.5], ['cannon', 0.4], ['upperarm', 0.55], ['forearm', -1.1], ['paw', 0.9]]) for (const s of ['L', 'R']) { const b = this.rig.b[n + s]; b.parent.updateWorldMatrix(true, false); b.parent.getWorldQuaternion(this.p); this.q.setFromAxisAngle(X, a * k).multiply(this.p); b.quaternion.premultiply(this.p.invert().multiply(this.q)); } }
  landing(dt) {
    const T = 2.6, p = this.landT; this.landT += dt; const k = clamp(this.landT / T); this.alt = 24 * (1 - Ease.out(k)) ** 1; this.air = 1 - clamp((k - 0.72) / 0.28); const back = (1 - k) * 26; this.pos.x = LAIR.x - Math.sin(LAIR.yaw) * back; this.pos.z = LAIR.z - Math.cos(LAIR.yaw) * back;
    if (p < T && this.landT >= T) { this.crash(3.2, 0.7); this.start('howl'); } if (this.landT >= T) { this.alt = this.air = 0; if (!this.act) { this.state = 'fight'; this.wait = 0.4; } }
  }
  /** Cuts the arrival short when the player skips it. */
  landed() { if (this.state !== 'land') return; this.landT = 99; this.pos.x = LAIR.x; this.pos.z = LAIR.z; this.alt = this.air = 0; this.act = null; this.state = 'fight'; this.wait = 0.8; }
  crash(r, k) { const G = this.G, p = this.pos.clone().setY(G.world.height(this.pos.x, this.pos.z) + 0.1); G.audio.play('slam', 0.6 + k * 0.4); G.shake(k); G.vfx.dust(p, 26, { speed: 9, size: 2.6, ring: true, r: 1.5 }); G.vfx.rocks(p, 10, { speed: 8, size: 0.26, r: r * 0.5 }); G.vfx.fx('shock', p, { size: r * 2.4, life: 0.6, color: SUN, power: 1.2, grow: [0.1, 1, 3] }); G.vfx.fx('crack', p, { size: r * 1.5, life: 6, color: SUN, power: 2.4 }); G.post.wave(p, 0.05, 0.6); }

  attack(dt, d, ty) { // where the body goes
    const G = this.G, P = G.player, a = this.act, pt = a.t, E = a.ev, once = (k, at) => (a.t >= at && !E[k] ? (E[k] = true) : false); a.t += dt; const hit = a.c.hit, t = a.t;
    if (hit && a.n !== 'dive' && t < hit[0] - 0.18) this.yaw = turnTo(this.yaw, ty, (a.n === 'breath' ? 1.7 : a.n === 'gust' ? 0 : 2.6) * dt);
    if ((a.n === 'bite' || a.n === 'pounce') && once('sw', hit[0] - 0.12)) G.audio.play('bigswing');
    if (a.i.leap) { const [l0, l1] = a.i.leap; if (t > l0) { const k = (x) => Ease.io(clamp((x - l0) / (l1 - l0))), s = (k(t) - k(pt)) * (a.far ??= clamp(d - 3.4, 1, 8)); this.go(Math.sin(this.yaw) * s, Math.cos(this.yaw) * s); if (once('dn', l1)) this.crash(1.8, 0.45); } }
    if (a.n === 'gust' && once('tl', 0.02)) this.mark(this.pos, 7, hit[0]);
    if (a.n === 'dive') { // up, hang over the prey, down on the mark
      const g0 = 0.95, g1 = 2.0; this.air = clamp(t / 0.6) * (1 - clamp((t - 2.45) / 0.35)); this.alt = t < g0 ? Ease.io(t / g0) * 9 : t < 2.15 ? 9 : 9 * (1 - Ease.in(clamp((t - 2.15) / 0.3)));
      if (once('up', 0.05)) { G.audio.play('beam', 0.6, 0.6); G.vfx.dust(this.pos, 22, { speed: 8, size: 2.2, ring: true }); } if (t > 0.4 && t < g1) { const s = Math.min(1, 9 * dt / d) * (d > 0.6 ? 1 : 0); this.go((P.pos.x - this.pos.x) * s, (P.pos.z - this.pos.z) * s); if (d > 2) this.yaw = turnTo(this.yaw, ty, 2.4 * dt); }
      if (once('tl', 1.25)) a.fx = this.mark(this.pos, 5.4, 1.2); if (a.fx && t < g1) { a.fx.mesh.position.x = this.pos.x; a.fx.mesh.position.z = this.pos.z; a.fx.mesh.position.y = G.world.height(this.pos.x, this.pos.z) + 0.12; }
      if (once('hit', 2.45)) { this.alt = 0; this.crash(4.4, 1); G.vfx.explode(this.pos.clone().setY(this.pos.y - this.alt + 0.3), 4.6, SUN, { smoke: ASH, power: 1.1 }); if (d < 5.6) P.hurt(150, { from: this.pos, heavy: true, knock: 10 }); } if (once('rest', 2.65)) this.rig.play('idle', 0.35);
    }
    if (a.n === 'back') { const k = (x) => Ease.io(clamp((x - 0.12) / 0.68)), s = (k(t) - k(pt)) * 7; this.go(-Math.sin(this.yaw) * s, -Math.cos(this.yaw) * s); this.alt = Math.sin(clamp((t - 0.12) / 0.68) * Math.PI) * 1.7; this.air = this.alt / 1.7; this.yaw = turnTo(this.yaw, ty, 1.5 * dt); if (once('sw', 0.05)) G.audio.play('bigswing', 1, 0.7); if (once('dn', 0.8)) this.crash(1.5, 0.35); if (t >= a.c.len) { this.alt = this.air = 0; this.start('breath'); return; } }
    if (a.n === 'stagger' && once('id', 0.55)) this.rig.play('idle', 0.3);
    if (a.i.cry && once('cry', a.i.cry)) { this.rig.boneWorld('head', this.a); G.audio.play('roar', 1, 0.8); G.post.wave(this.a, 0.06, 1, 1.3); G.shake(0.8); G.post.fx.radial = 0.07; }
    if (t >= a.c.len) { this.act = null; this.air = this.alt = 0; if (this.state === 'land') this.state = 'fight'; }
  }
  strike(dt) { // what the teeth, wings and fire touch, read from the posed skeleton
    const G = this.G, P = G.player, a = this.act, h = a.c.hit, t = a.t, R = this.rig; if (!h) return;
    if (a.n === 'bite' || a.n === 'pounce') { if (a.hit || t < h[0] || t > h[1]) return; R.boneWorld('chest', this.a); R.boneWorld('jaw', this.c); this.m.subVectors(this.c, this.a).setY(0).normalize(); this.c.addScaledVector(this.m, 0.7); this.c.y = Math.min(this.c.y, P.pos.y + 1.5); this.a.y = Math.min(this.a.y, P.pos.y + 1.5); if (G.segHitsPlayer(this.a, this.c, a.n === 'pounce' ? 1.5 : 1, 2.4)) { a.hit = true; P.hurt(a.n === 'pounce' ? 135 : 105, { from: this.pos, heavy: a.n === 'pounce', knock: a.n === 'pounce' ? 9 : 6 }); } }
    if (a.n === 'gust' && !a.hit && t >= h[0]) { a.hit = true; const p = this.pos.clone().setY(this.pos.y + 0.15); G.audio.play('bigswing', 1.3, 0.7); G.vfx.fx('ring', p, { size: 7, life: 0.4, color: [0.9, 0.5, 0.25], power: 1, grow: [0.15, 1] }); G.vfx.dust(p, 30, { speed: 11, size: 2.2, ring: true, r: 2 }); G.shake(0.4); if (Math.hypot(P.pos.x - p.x, P.pos.z - p.z) < 7.1 && P.pos.y - p.y < 3) P.hurt(60, { from: this.pos, knock: 11 }); }
    if (a.n === 'breath') this.burn(dt, a, h, t);
  }
  burn(dt, a, h, t) {
    const G = this.G, P = G.player, R = this.rig, k = G.vfx.k; R.boneWorld('neck2', this.a); R.boneWorld('head', this.c); const y = Math.atan2(this.c.x - this.a.x, this.c.z - this.a.z); R.boneWorld('jaw', this.c); this.c.x += Math.sin(y) * 1.0; this.c.z += Math.cos(y) * 1.0; const m = this.c;
    if (t < h[0]) { if (t > 0.3) { for (let i = 0; i < 3 * k; i++) { this.d.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().multiplyScalar(rand(0.8, 2)); G.vfx.add.emit(this.a.copy(m).add(this.d), this.d.clone().multiplyScalar(-2.6), 0.35, 0.12, -0.5, 0, 0, HOT, 5, 0.03, 0, 1); } if (!a.ev.ch) { a.ev.ch = true; G.audio.play('charge', 1, 0.6); } } return; }
    if (t > h[1]) return; const reach = 12.5 * clamp((t - h[0]) / 0.22), gy = G.world.height(m.x + Math.sin(y) * 7, m.z + Math.cos(y) * 7); if (!a.ev.go) { a.ev.go = true; G.audio.play('beam', 1.2, 0.5); G.audio.play('boom', 0.5); G.shake(0.5); }
    const dir = this.d.set(Math.sin(y) * 9, gy + 0.5 - m.y, Math.cos(y) * 9).normalize(); for (a.core = (a.core || 0) + dt * 170 * k; a.core > 1; a.core--) { const v = dir.clone().multiplyScalar(rand(13, 17)); v.x += rand(-0.5, 0.5); v.y += rand(-0.5, 0.5); v.z += rand(-0.5, 0.5); this.a.copy(m).addScaledVector(dir, rand(-1.05, 0.2)); G.vfx.add.emit(this.a, v, rand(0.16, 0.3), rand(0.2, 0.34), 2.4, 0.4, 0, WHITE, 1, 0.05, 0.15, 1); } /* a white-hot root in the jaws, so the fire has a source */ const side = this.m.set(Math.cos(y), 0, -Math.sin(y)); a.em = (a.em || 0) + dt * 420 * k; while (a.em > 1) { a.em--; const v = dir.clone().multiplyScalar(rand(15, 21)).addScaledVector(side, rand(-3.2, 3.2)); v.y += rand(-1.2, 2.2); this.a.copy(m).addScaledVector(v, rand(0.045)); G.vfx.add.emit(this.a, v, rand(0.4, 0.75), rand(0.35, 0.8), 1.9, 0.9, 1.5, HOT, 0.95, 0.055, 0.5, 1); if (rand() < 0.12) G.vfx.smoke.emit(m, v.multiplyScalar(0.8), rand(0.9, 1.6), rand(0.6, 1), 2.2, 1, 1.4, ASH, 0.45); }
    if ((a.fl = (a.fl || 0) - dt) <= 0) { a.fl = 0.075; const r = rand(4, Math.max(4.5, reach)), o = rand(-0.12, 0.12) * r, x = m.x + Math.sin(y) * r + Math.cos(y) * o, z = m.z + Math.cos(y) * r - Math.sin(y) * o, s = rand(1.1, 2); G.vfx.plume(this.a.set(x, G.world.height(x, z), z), s * 0.8, 2, 1.1, 0.6); if (rand() < 0.3) G.vfx.fx('crack', this.a.setY(G.world.height(x, z) + 0.08), { size: 2, life: 3.5, color: SUN, power: 2 }); G.vfx.light(this.a.set(m.x + Math.sin(y) * 4, m.y, m.z + Math.cos(y) * 4), SUN, 170, 0.3, 24); }
    G.cam.trauma = Math.max(G.cam.trauma, 0.2); const x = P.pos.x - m.x, z = P.pos.z - m.z, l = Math.hypot(x, z); if (!a.hit && l < reach && Math.abs(wrapPi(Math.atan2(x, z) - y)) < 0.24 + 0.5 / Math.max(l, 1) && P.pos.y - gy < 3.5) if (P.hurt(100, { from: this.pos, knock: 6 }) === 'hit') a.hit = true;
  }
}
