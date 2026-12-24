// Four-legged creatures from the asset forge (tools/forge). Unlike the humanoids they bring their own skeleton and clips, and the
// timing of every attack is read from the model file, so a rebuilt creature keeps its fair hit windows.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Husk } from './husk.js';
import { combatMaterial } from './hero.js';
import pyrehound from '../assets/pyrehound.glb?url';
import { characterMaterial } from '../gfx/materials.js';
import { clamp, damp, turnTo, rand, wrapPi, Ease } from '../core/utils.js';
const V3 = THREE.Vector3;
let hound = null;
/** Only with `?beasts=on`: the Pyrehound scored below the forge's pass mark, so the road stays without it until it is approved. */
export async function loadBeasts(want) { if (want !== 'on') return null; const g = await new GLTFLoader().loadAsync(pyrehound), x = g.asset.extras; if (!x?.clips || !g.animations.length) throw new Error('The creature has no clips'); return (hound = { scene: g.scene, clips: g.animations, info: x }); }
export const hasBeast = () => !!hound;

/** Plays the creature's clips behind the small interface that enemies expect of a rig. */
export class ClipRig {
  constructor({ scene, clips, info }) {
    this.group = new THREE.Group(); this.info = info; this.u = characterMaterial({ glow: 0xff6a20, edge: 0xff6a20 }).userData.u; this.u.uGlowP.value = 1; this.group.add(scene); this.b = {};
    scene.traverse((o) => { if (o.isBone) this.b[o.name] = o; if (o.isMesh) { o.material = combatMaterial(o.material, this.u); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; } });
    this.mixer = new THREE.AnimationMixer(scene); this.a = {}; for (const c of clips) { const a = (this.a[c.name] = this.mixer.clipAction(c)); if (!info.clips[c.name].loop) { a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; } } this.play('idle', 0);
  }
  play(n, fade = 0.18) { const a = this.a[n]; if (this.now === a && a.loop !== THREE.LoopOnce) return; a.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play(); if (this.now && this.now !== a) this.now.crossFadeTo(a, fade); this.now = a; this.name = n; }
  boneWorld(n, o) { return this.b[n].getWorldPosition(o); }
}
export class Beast extends Husk {
  constructor(G, x, z, yaw, K) { super(G, x, z, yaw, K || { rig: new ClipRig(hound), name: 'pyrehound', hp: 1900 }); this.radius = 0.75; this.tall = 2.75; this.a = new V3(); this.c = new V3(); }
  reset() { super.reset(); this.cried = false; this.act = null; this.rig.mixer.stopAllAction(); this.rig.now = null; this.rig.play('idle', 0); }
  wake() { if (this.state !== 'idle' || !this.alive) return; super.wake(); if (!this.cried) { this.cried = true; this.start('howl'); } }
  start(n) { const clip = n === 'down' ? (this.alive ? 'hit' : 'death') : n, i = this.rig.info.clips[clip]; this.rig.play(clip, 0.1); this.act = { n: clip, t: 0, hit: false, i, c: { len: i.length, hit: i.hit } }; }
  /** Heavy blows and a full poise bar stagger it; a light one does not stop an attack. */
  onHit(h) {
    const busy = this.act && this.act.n !== 'hit', poise = this.poise + h.poise; super.onHit({ ...h, heavy: false, poise: 0 }); if (!this.alive) return; this.kb.multiplyScalar(0.3); this.poise = poise;
    if (this.poise > 230) { this.poise = 0; this.start('hit'); } else if (busy && this.act?.n === 'hit') this.act = null;
  }
  lockPoint(o) { return this.rig.boneWorld('neck1', o); }
  capsules() { const f = this.rig, L = []; for (const [n, m, r] of [['hips', 'chest', 0.4], ['chest', 'head', 0.34], ['upperarmL', 'pawL', 0.17], ['upperarmR', 'pawR', 0.17], ['thighL', 'cannonL', 0.18], ['thighR', 'cannonR', 0.18]]) { f.boneWorld(n, this.a); f.boneWorld(m, this.c); L.push([this.a.x, this.a.y, this.a.z, this.c.x, this.c.y, this.c.z, r]); } return L; }
  update(dt) {
    const G = this.G, P = G.player, R = this.rig, C = R.info.clips, f = R.u.uFlash; f.value = Math.max(0, f.value - dt * 6); this.barT -= dt;
    if (!this.alive) { this.dis += dt; if (this.dis > 2.4) { R.u.uDis.value = (this.dis - 2.4) * 0.5; if (Math.random() < 0.8) G.vfx.burst(this.pos.clone().setY(this.pos.y + 0.4), 1, [1, 0.4, 0.12], { speed: 0.9, grav: 1.6, life: 1.3, size: 0.08, r: 1.1 }); } if (this.dis > 4.6) { R.group.visible = false; return; } R.mixer.update(dt); return; }
    const dx = P.pos.x - this.pos.x, dz = P.pos.z - this.pos.z, d = Math.hypot(dx, dz); R.group.visible = d < 70; if (d >= 70) return; const ty = Math.atan2(dx, dz), off = wrapPi(ty - this.yaw); this.poise = Math.max(0, this.poise - dt * 10); let spd = 0, dir = this.yaw;
    if (this.state === 'idle' && d < 17 && !(G.safeT > 0) && !P.dead) this.wake(); if (this.state === 'fight' && (d > 42 || P.dead)) this.state = 'idle';
    if (!this.act && this.state === 'fight') {
      this.wait -= dt; const mine = this.wait <= 0 && G.attackers(this) < 2, near = d < 3.3, leap = d > 4.2 && d < 7.6;
      if (mine && Math.abs(off) < 0.35 && (near || leap)) { this.start(near ? 'bite' : 'pounce'); G.audio.play('grunt', 0.8, 1.25); this.wait = rand(0.9, 1.9); this.side = rand() < 0.5 ? -1 : 1; }
      else if (d > 8 || (mine && !near && !leap)) { spd = d > 8 ? 7.2 : 2.6; this.yaw = turnTo(this.yaw, ty, 3.6 * dt); dir = this.yaw; }
      else if (mine) this.yaw = turnTo(this.yaw, ty, 3.4 * dt);
      else { spd = 2.4; const want = ty + this.side * (d < 4.6 ? 1.9 : 0.95); this.yaw = turnTo(this.yaw, want, 2.8 * dt); dir = this.yaw; } // it circles, side on, while it waits
    }
    if (this.act) {
      const a = this.act, pt = a.t; a.t += dt; const { hit, leap } = a.i;
      if (hit) {
        if (a.t < hit[0] - 0.16) this.yaw = turnTo(this.yaw, ty, 3.4 * dt); if (!a.sw && a.t > hit[0] - 0.1) { a.sw = true; G.audio.play('swing', 1, 0.6); }
        if (leap && a.t > leap[0]) { const k = (t) => Ease.io(clamp((t - leap[0]) / (leap[1] - leap[0]))), s = (k(a.t) - k(pt)) * (a.far ??= clamp(d - 1.7, 1, 5.4)); G.world.col.move(this.pos, Math.sin(this.yaw) * s, Math.cos(this.yaw) * s, this.radius); if (pt < leap[1] && a.t >= leap[1]) { G.shake(0.35); G.audio.play('husk', 0.8, 0.5); } }
        if (!a.hit && a.t > hit[0] && a.t < hit[1]) { R.group.updateMatrixWorld(true); R.boneWorld('chest', this.a); R.boneWorld('jaw', this.c); this.c.addScaledVector(this.a.clone().sub(this.c).normalize(), -0.45); if (G.segHitsPlayer(this.a, this.c, a.n === 'pounce' ? 0.7 : 0.5, 2.1)) { a.hit = true; P.hurt(a.n === 'pounce' ? 150 : 110, { from: this.pos, heavy: a.n === 'pounce', knock: a.n === 'pounce' ? 6 : 4 }); } }
      }
      if (a.i.cry && pt < a.i.cry && a.t >= a.i.cry) { G.audio.play('roar', 0.5, 1.5); if (d < 20) G.shake(0.25); }
      if (a.t >= a.c.len) this.act = null;
    }
    if (this.kb.lengthSq() > 0.02) { G.world.col.move(this.pos, this.kb.x * dt, this.kb.z * dt, this.radius); this.kb.multiplyScalar(Math.exp(-5.5 * dt)); }
    this.speed = damp(this.speed, spd, 6, dt); if (this.speed > 0.05 && !this.act) G.world.col.move(this.pos, Math.sin(dir) * this.speed * dt, Math.cos(dir) * this.speed * dt, this.radius); G.separate(this); this.pos.y = damp(this.pos.y, G.world.height(this.pos.x, this.pos.z), 14, dt);
    if (!this.act) { const n = this.speed > 4.6 ? 'run' : this.speed > 0.35 ? 'walk' : 'idle'; R.play(n, 0.22); if (C[n].stride) R.now.timeScale = (this.speed * C[n].length) / C[n].stride; } // paws cover the ground the body covers
    R.group.rotation.y = this.yaw; R.mixer.update(dt);
  }
}
