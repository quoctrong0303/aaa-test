// Veyrath, the Unlit Wyrm: comes down between the crypt and the arch when you carry the last ember. Mesh, skeleton, clips and the timing of every blow come from the asset forge (tools/forge/wyrm.py).
// On top of the clips the game adds what only it can know: where the prey stands, how fast he turns, how the ground lies, and who just struck him.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Beast, ClipRig } from './beast.js';
import veyrath from '../assets/veyrath.glb?url';
import { shared, lowCost } from '../gfx/materials.js';
import { lighten, shrink } from '../gfx/geo.js';
import { clamp, damp, lerp, turnTo, rand, wrapPi, Ease, TAU } from '../core/utils.js';
const V3 = THREE.Vector3, HOT = [1, 0.6, 0.3], WHITE = [1, 0.86, 0.62], SUN = [1, 0.34, 0.07], ASH = [0.03, 0.02, 0.022], NECK = ['neck1', 'neck2', 'neck3', 'neck4', 'head'], TAIL = Array.from({ length: 8 }, (_, i) => 'tail' + (i + 1)), PAWS = { FL: 'toeL', FR: 'toeR', HL: 'clawL', HR: 'clawR' };
export const LAIR = { x: 7, z: 12, r: 14, yaw: -1.25 }; // the open ground before the arch
let file = null;
export async function loadWyrm() { const g = await new GLTFLoader().loadAsync(veyrath), x = g.asset.extras, l = []; if (!x?.clips?.quake || !g.animations.length) throw new Error('The wyrm has no clips'); g.scene.traverse((o) => { if (o.isMesh) l.push(o); }); if (lowCost) await Promise.all([lighten(l, 0.4), shrink(g.scene)]); l.forEach(membrane); file = { scene: g.scene, clips: g.animations, info: x }; }
export const hasWyrm = () => !!file;

/** Marks the skin of the wings: 0 on flesh and bone, up to 1 midway between two fingers. There it ripples, and light shines through it. */
function membrane(o) {
  const g = o.geometry, J = g.attributes.skinIndex, W = g.attributes.skinWeight, n = J.count, a = new Float32Array(n), who = o.skeleton.bones.map((b) => (/^f[abcd]/.test(b.name) ? b.name[1] : /^wing/.test(b.name) ? 'w' : ''));
  for (let i = 0; i < n; i++) { const s = {}; for (let k = 0; k < 4; k++) { const w = W.getComponent(i, k), b = who[J.getComponent(i, k)]; if (w && b) s[b] = (s[b] || 0) + w; } const f = Object.keys(s).filter((k) => k !== 'w').sort((p, q) => s[q] - s[p]); if (f.length) a[i] = f.length > 1 ? Math.min(1, s[f[1]] * 2.4) : s.w > 0.02 ? Math.min(1, Math.min(s.w, s[f[0]]) * 2.4) : 0; }
  g.setAttribute('skin', new THREE.BufferAttribute(a, 1));
}
/** His hide: the wing skin moves in the wind and glows against the light, and the furnace in his chest climbs the throat before he breathes. */
function hide(m, u) {
  const base = m.onBeforeCompile, key = m.customProgramCacheKey(); m.onBeforeCompile = (s, r) => {
    base(s, r); Object.assign(s.uniforms, { uFire: u.uFire, uHeat: u.uHeat, uWind: u.uWind });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float skin; varying float vSkin; uniform float uTime,uWind;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vSkin=skin; transformed+=objectNormal*skin*uWind*(sin(uTime*13.+position.z*3.1+position.y*2.3)*.045+sin(uTime*21.-position.z*5.3)*.022);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vSkin; uniform float uFire,uHeat;')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n#if NUM_DIR_LIGHTS>0\n { float bk=max(-dot(normal,directionalLights[0].direction),0.); float vn=texture2D(uNoise,vRest.yz*vec2(.9,.5)+vRest.x*.3).r; reflectedLight.directDiffuse+=(diffuseColor.rgb*vec3(1.5,.75,.55)+vec3(.012,.003,.001))*(.35+.9*smoothstep(.3,.75,vn))*bk*smoothstep(0.,.35,vSkin)*directionalLights[0].color*.16; }\n#endif')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n { totalEmissiveRadiance*=1.+uHeat*1.5; float h=(vRest.y-1.75)/2.3, mid=vRest.y<3.9?2.02+(vRest.y-2.2)*.16:2.3+(vRest.y-3.9)*.9; float front=smoothstep(.02,.34,vRest.z-mid)*(1.-smoothstep(.16,.34,abs(vRest.x)))*(1.-smoothstep(4.0,4.3,vRest.y)); float run=exp(-pow((h-uFire)*4.6,2.))+.22*step(h,uFire)*smoothstep(-.1,.2,h); float n1=texture2D(uNoise,vRest.xy*vec2(.55,.8)).r, n2=texture2D(uNoise,vRest.xy*vec2(1.9,1.3)+.3).g; float seam=.12+.88*smoothstep(.12,.0,abs(n1-.5)*.6+abs(n2-.5)*.35-.02); totalEmissiveRadiance+=mix(vec3(.75,.10,.015),vec3(1.,.36,.08),seam)*front*run*seam*uHeat*.8; }');
  }; m.customProgramCacheKey = () => key + '-wyrm';
}

/** What no clip can hold: each step of a turn is added to bones that the mixer has just posed. */
class WyrmRig extends ClipRig {
  constructor(f) { super(f); Object.assign(this.u, { uFire: { value: -1 }, uHeat: { value: 0 }, uWind: { value: 0.25 } }); f.scene.traverse((o) => { if (o.isMesh) hide(o.material, this.u); }); this.q = new THREE.Quaternion(); this.p = new THREE.Quaternion(); this.up = new V3(0, 1, 0); this.ax = new V3(); f.scene.updateMatrixWorld(true); this.nose = new V3(0, 0, 1).applyQuaternion(this.b.head.getWorldQuaternion(this.q).invert()); }
  /** Turns a bone by an angle about an axis of the world. */
  bend(n, axis, a) { if (Math.abs(a) < 1e-4) return; const b = this.b[n]; b.parent.updateWorldMatrix(true, false); b.parent.getWorldQuaternion(this.p); this.q.setFromAxisAngle(axis, a).multiply(this.p); b.quaternion.premultiply(this.p.invert().multiply(this.q)); }
  ahead(o) { return o.copy(this.nose).applyQuaternion(this.b.head.getWorldQuaternion(this.q)); }
  sideways(yaw) { return this.ax.set(Math.cos(yaw), 0, -Math.sin(yaw)); }
}

export class Wyrm extends Beast {
  constructor(G) { super(G, LAIR.x, LAIR.z, LAIR.yaw, { rig: new WyrmRig(file), name: 'veyrath', hp: 18000 }); this.boss = true; this.rig.u.uWindow = { value: 1 }; this.rig.u.uRim.value.setRGB(0.2, 0.24, 0.35); /* a cold edge: his hide is as dark as the cliff behind him */ this.title = 'Veyrath, the Unlit Wyrm';
    // Pale smoke hangs behind him, on the far side from the lens: he is the dark shape on it, whatever he stands before.
    this.smoke = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uNoise: shared.uNoise, uTime: shared.uTime, uA: { value: 0 } }, vertexShader: 'varying vec2 vU; void main(){ vU=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'uniform sampler2D uNoise; uniform float uTime,uA; varying vec2 vU; void main(){ vec2 p=(vU-vec2(.5,.36))/vec2(.5,vU.y>.36?.64:.36); float n=texture2D(uNoise,vU*vec2(.5,.3)-vec2(uTime*.004,uTime*.009)).r*.6+texture2D(uNoise,vU*vec2(1.3,.8)+vec2(uTime*.007,-uTime*.016)).g*.4; float a=smoothstep(1.,.15,length(p)+(n-.5)*.9)*uA; gl_FragColor=vec4(mix(vec3(.30,.24,.19),vec3(.21,.20,.21),vU.y),a); }' }));
    this.smoke.visible = false; this.smoke.renderOrder = 1; G.scene.add(this.smoke); this.away = new V3(); this.poiseMax = 440; this.radius = 1.75; this.tall = 6; this.d = new V3(); this.m = new V3(); this.e = new V3(); }
  reset() { super.reset(); this.balls ||= []; this.clear(); this.state = 'away'; this.rig.group.visible = false; this.alt = 0; this.air = 0; this.ghost = this.hp; this.enraged = this.fell = false; this.last = ''; this.diveCd = 6; this.fireCd = 5; this.spitCd = 4; this.tailCd = 0; this.lookY = this.lookP = this.swing = this.lean = this.slope = this.kick = this.kickV = this.rate = this.heat = 0; this.fire = -0.4; this.yaw0 = this.yaw; }
  clear() { for (const f of this.marks || []) this.G.vfx?.kill(f); for (const b of this.balls || []) this.G.vfx?.kill(b.fx); this.marks = []; this.balls = []; this.path = null; }
  get engaged() { return this.alive && (this.state === 'fight' || this.state === 'land'); }
  /** High in the air no step reaches him. */
  get untouchable() { return this.alt > 3.5 && !this.G.ult; }
  get vulnerable() { return this.act?.n === 'stagger'; }
  wake() { if (this.state === 'idle' && this.alive) { this.state = 'fight'; this.wait = 0.5; this.G.onWyrmWake(); } }
  /** Waits at the arch, already down. */
  settle() { this.state = 'idle'; this.alt = this.air = 0; this.act = null; this.rig.group.visible = true; this.rig.play('idle', 0); }
  descend() { this.settle(); this.state = 'land'; this.landT = 0; this.air = 1; this.rig.play('glide', 0); this.landing(0); }
  start(n) {
    this.rate = this.enraged && !['stagger', 'death', 'howl', 'down'].includes(n) ? 1.12 : 1; const own = { dive: { len: 4.75, hit: [2.95, 3.05] }, strafe: { len: 9.7, hit: null } }[n];
    if (own) { this.rig.play('takeoff', 0.14); this.act = { n, t: 0, hit: false, i: { steps: [] }, c: own, ev: {} }; this.rate = 1; } else { super.start(n); this.act.ev = {}; this.rig.now.timeScale = this.rate; }
    return this.act;
  }
  onHit(h) {
    if (this.state === 'land') return; this.wake(); this.hp = Math.max(0, this.hp - h.dmg); this.poise += h.poise; this.rig.u.uFlash.value = h.heavy ? 0.34 : 0.18; /* so much hide: at full strength he turned to gold */ this.rig.u.uFlashC.value.setRGB(1.3, 0.5, 0.2);
    this.kickV += (Math.sin(this.yaw - Math.atan2(this.G.player.pos.x - this.pos.x, this.G.player.pos.z - this.pos.z)) > 0 ? 1 : -1) * (h.heavy ? 2.6 : 1.1); // the neck gives way to the blow and comes back; the attack goes on
    if (this.hp <= 0) { this.alive = false; this.clear(); this.start('down'); this.G.onHuskDeath(this); return; } // it does not flinch until its guard breaks
    if (!this.enraged && this.hp < this.maxHp * 0.5) { this.enraged = true; this.poise = 0; this.clear(); if (this.alt < 0.5) this.start('howl'); this.diveCd = 0; this.sky = 'strafe'; return; }
    if (this.poise > this.poiseMax && this.alt < 0.5) { this.poise = 0; this.clear(); this.start('stagger'); const G = this.G; G.audio.play('grunt'); G.ui.note('GUARD BROKEN', 'gold'); G.slow(0.35, 0.3); G.shake(0.5); }
  }
  lockPoint(o) { return this.rig.boneWorld('neck2', o); }
  capsules() { const f = this.rig, L = []; for (const [n, m, r] of [['hips', 'chest', 0.85], ['chest', 'neck2', 0.62], ['neck2', 'neck4', 0.48], ['neck4', 'head', 0.45], ['head', 'jaw', 0.45], ['tail1', 'tail4', 0.42], ['tail4', 'tail7', 0.3], ['upperarmL', 'pawL', 0.38], ['upperarmR', 'pawR', 0.38], ['thighL', 'cannonL', 0.42], ['thighR', 'cannonR', 0.42]]) { f.boneWorld(n, this.a); f.boneWorld(m, this.c); L.push([this.a.x, this.a.y, this.a.z, this.c.x, this.c.y, this.c.z, r]); } return L; }
  mark(p, r, life) { const f = this.G.vfx.fx('tele', p.clone().setY(this.G.world.height(p.x, p.z) + 0.12), { size: r, life, color: [1, 0.28, 0.08], power: 1.5 }); this.marks.push(f); if (this.marks.length > 14) this.marks.shift(); return f; }
  go(x, z) { this.G.world.col.move(this.pos, x, z, this.radius); const dx = this.pos.x - LAIR.x, dz = this.pos.z - LAIR.z, r = Math.hypot(dx, dz); if (r > LAIR.r) { this.pos.x = LAIR.x + (dx / r) * LAIR.r; this.pos.z = LAIR.z + (dz / r) * LAIR.r; } }

  think(dt, d, off) {
    this.wait -= dt; this.diveCd -= dt; this.fireCd -= dt; this.spitCd -= dt; this.tailCd -= dt; const a = Math.abs(off), S = off > 0 ? 'L' : 'R'; if (this.wait > 0 || this.G.player.dead) return; const w = {};
    if (d < 6.4 && a < 0.5) w.bite = 3; if (d < 5.8 && a > 0.12 && a < 1.3) w['claw' + S] = a > 0.45 ? 4 : 2; if (a > 1.45 && d < 7.5 && this.tailCd <= 0) w['tail' + S] = 6; if (d < 5.6 && a < 1.7) w.quake = 1.3; if (d > 5.5 && d < 14 && a < 0.4) w.breath = this.fireCd <= 0 ? 3 : 1; if (d > 6.5 && d < 11 && a < 0.3) w.pounce = 1.8; if (d > 8.5 && a < 0.4 && this.spitCd <= 0) w.spit = 2.4;
    if (this.enraged && this.diveCd <= 0 && !this.G.ult) w[this.sky || 'dive'] = 6; if (this.fireCd <= 0 && d <= 5.5 && a < 0.9) w.back = 6; // crowded, it springs away and burns the ground it left
    let s = 0; for (const k in w) s += w[k] *= k === this.last ? 0.3 : 1; if (!s) return; let r = rand(s); for (const k in w) if ((r -= w[k]) <= 0) { this.last = k; this.start(k); this.combo = 0; if (k === 'dive' || k === 'strafe') { this.diveCd = 16; this.sky = k === 'dive' ? 'strafe' : 'dive'; } if (k === 'breath' || k === 'back') this.fireCd = this.enraged ? 8 : 11; if (k === 'spit') this.spitCd = 6; if (k.startsWith('tail')) this.tailCd = 3.5; this.wait = this.enraged ? rand(0.2, 0.6) : rand(0.5, 1.1); this.G.audio.play('grunt', 1, 0.6); return; }
  }
  update(dt) {
    const G = this.G, P = G.player, R = this.rig, C = R.info.clips, f = R.u.uFlash; f.value = Math.max(0, f.value - dt * 6); this.ghost = this.ghost > this.hp ? Math.max(this.hp, this.ghost - dt * 1400) : this.hp; if (this.state === 'away') return; this.embers(dt);
    if (!this.alive) { this.dying(dt); return; }
    const dx = P.pos.x - this.pos.x, dz = P.pos.z - this.pos.z, d = Math.hypot(dx, dz) || 1, ty = Math.atan2(dx, dz), off = wrapPi(ty - this.yaw); this.poise = Math.max(0, this.poise - dt * 9); let spd = 0, turn = 0;
    if (this.state === 'land') this.landing(dt);
    if (this.state === 'idle' && d < 24 && !P.dead && !(G.safeT > 1.6) && G.state === 'play') this.wake(); if (this.state === 'fight' && !this.act && (d > 48 || P.dead)) { this.state = 'idle'; }
    if (this.state === 'fight' && !this.act && G.state === 'play') { this.think(dt, d, off); if (!this.act) { const a = Math.abs(off); if (a > (this.pivot ? 0.12 : 0.4) || (this.speed > 0.5 && a > 0.05)) { turn = Math.sign(off); this.yaw = turnTo(this.yaw, ty, (this.enraged ? 2 : 1.55) * clamp(a * 2.5, 0.25, 1) * dt); } if (a < 0.9) spd = d > 12 ? 7.4 : d > 5.4 ? 2.7 : 0; } } this.pivot = turn && !spd;
    if (this.act) this.attack(dt, d, ty);
    this.speed = damp(this.speed, spd, 3, dt); if (this.speed > 0.05 && !this.act) this.go(Math.sin(this.yaw) * this.speed * dt, Math.cos(this.yaw) * this.speed * dt);
    const w = wrapPi(this.yaw - this.yaw0) / Math.max(dt, 1e-3); this.yaw0 = this.yaw; this.spin = damp(this.spin || 0, w, 7, dt);
    if (!this.act && this.state !== 'land') { const n = this.speed > 5 ? 'run' : this.speed > 0.5 ? 'walk' : this.pivot ? (turn > 0 ? 'turnL' : 'turnR') : 'idle'; if (n !== R.name || !C[n].loop) R.play(n, 0.32); const c = C[n]; if (c.stride) R.now.timeScale = (Math.max(this.speed, 1.4) * c.length) / c.stride; else if (c.turn) R.now.timeScale = clamp((Math.abs(this.spin) * c.length) / Math.abs(c.turn), 0.6, 1.9); }
    const t0 = R.now.time; this.ground(dt); R.group.rotation.set(this.slope, this.yaw, this.lean + this.kick * 0.05, 'YXZ'); R.mixer.update(dt); R.group.updateMatrixWorld(true); this.alert(dt, d, off); R.group.updateMatrixWorld(true); this.paws(t0); if (this.act) this.strike(dt); if (this.alt < 1) this.shove(P);
    const u = R.u, wind = clamp(Math.abs(this.speed) / 9 + this.air + (this.act?.gale || 0), 0.18, 1.3); u.uWind.value = damp(u.uWind.value, wind, 5, dt); u.uHeat.value = damp(u.uHeat.value, Math.max(this.heat, this.enraged ? 0.5 : 0), 6, dt); u.uFire.value = this.fire; if (!this.act) { this.heat = 0; this.fire = damp(this.fire, -0.4, 3, dt); }
    if (rand() < (this.enraged ? 0.7 : 0.3) * G.vfx.k) { R.boneWorld('chest', this.a); this.a.addScaledVector(this.d.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)), 1.1); G.vfx.add.emit(this.a, new V3(rand(-0.5, 0.5), rand(0.6, 2), rand(-0.5, 0.5)), rand(0.7, 1.5), rand(0.07, 0.16), -0.5, 0.6, 0.8, HOT, 3, 0.02, 0.5, 1); }
  }
  dying(dt) { const G = this.G, R = this.rig; this.dis += dt; this.alt = Math.max(0, this.alt - dt * 9); this.air = damp(this.air, 0, 5, dt); this.ground(dt); this.heat = Math.max(0, 0.8 - this.dis * 0.22); R.u.uHeat.value = this.heat; R.u.uFire.value = -0.4; R.u.uWind.value = 0.15; if (this.dis > 2.42 && !this.fell) { this.fell = true; this.crash(2.6, 0.7); } if (this.dis > 4.9) { R.u.uDis.value = (this.dis - 4.9) * 0.32; for (let i = 0; i < 2; i++) { R.boneWorld(['chest', 'hips', 'neck2', 'head', 'tail2', 'fc2L', 'fc2R'][(rand() * 7) | 0], this.a); G.vfx.burst(this.a, 2, [1, 0.45, 0.14], { speed: 1.2, grav: 1.8, life: 1.7, size: 0.11, r: 0.9 }); } } if (this.dis > 8.3) { R.group.visible = false; return; } R.group.rotation.set(this.slope, this.yaw, 0, 'YXZ'); R.mixer.update(dt); }
  /** He watches his prey: neck and head turn to it on top of whatever the body does. The tail lags behind a turn, and a blow makes the neck give. */
  alert(dt, d, off) {
    const R = this.rig, n = this.act?.n, P = this.G.player, busy = { stagger: 0, howl: 0, strafe: 0, tailL: 0.15, tailR: 0.15, quake: 0.35, dive: 0.7, breath: 0.75, bite: 0.9, snap: 0.9, spit: 1 }[n] ?? (n ? 0.5 : 0.9), w = this.state === 'land' ? 0 : this.state === 'idle' && d > 34 ? 0 : P.dead ? 0.3 : busy, a = this.act, locked = a?.c.hit && a.t > a.c.hit[0] - 0.2 && n !== 'breath'; // a blow already falling keeps its line
    if (!locked) { const k = n === 'breath' && a.t > a.c.hit[0] ? 0.9 : 3.6; this.lookY = damp(this.lookY, Math.abs(off) > 2.6 ? this.lookY * 0.98 : clamp(off, -1.25, 1.25) * w, k, dt); R.boneWorld('head', this.a); this.lookP = damp(this.lookP, w * clamp(Math.atan2(this.a.y - P.pos.y - 1.5, Math.max(d - 1.5, 1.5)) * 0.55, -0.15, 0.55) * (n ? 0.35 : 1), k, dt); }
    this.kickV += (-this.kick * 95 - this.kickV * 11) * dt; this.kick += this.kickV * dt; const y = (this.lookY + this.kick) / 5, X = R.sideways(this.yaw + this.lookY * 0.6).clone(); for (const b of NECK) { R.bend(b, R.up, y); R.bend(b, X, this.lookP / 5); }
    this.swing = damp(this.swing, clamp(-this.spin * 0.055, -0.16, 0.16), 4, dt); if (!n?.startsWith('tail')) for (const b of TAIL) R.bend(b, R.up, this.swing);
  }
  /** Every paw that comes down is heard and seen; the moments are written in the clip. */
  paws(t0) { const R = this.rig, S = R.info.clips[R.name]?.steps; if (!S?.length || this.alt > 0.6) return; const t = R.now.time, big = R.name === 'run' ? 1 : this.act ? 0.8 : 0.6; for (const [at, k] of S) if (t >= t0 ? at > t0 && at <= t : at > t0 || at <= t) { R.boneWorld(PAWS[k], this.a); this.tread(big, this.a); } }
  /** Called each frame: turns the smoke to the lens and keeps it behind the body. */
  haze(cam) { const s = this.smoke, a = s.material.uniforms.uA; a.value = this.rig.group.visible ? 0.55 * clamp(1 - this.alt / 9) * clamp(1 - (this.dis || 0) / 5) : 0; s.visible = a.value > 0.01; if (!s.visible) return; this.away.copy(this.pos).sub(cam).setY(0).normalize(); s.position.copy(this.pos).addScaledVector(this.away, 5.5); s.position.y += 3.6; s.rotation.y = Math.atan2(-this.away.x, -this.away.z); s.scale.set(23, 11, 1); }
  ground(dt) { const h = (k) => this.G.world.height(this.pos.x + Math.sin(this.yaw) * k, this.pos.z + Math.cos(this.yaw) * k); this.pos.y = h(0) + this.alt; if (!this.path) { this.slope = damp(this.slope, this.alt < 1 ? clamp(Math.atan2(h(-1.3) - h(1.3), 2.6), -0.3, 0.3) : 0, 5, dt); this.lean = damp(this.lean, clamp(-this.spin * this.speed * 0.012, -0.12, 0.12), 4, dt); } }
  tread(k, at = this.pos) { const d = at.distanceTo(this.G.player.pos); this.G.audio.play('bossStep', k * 0.7 * clamp(1.2 - d / 40, 0.1, 1)); this.G.shake(clamp(0.11 * k - d / 150, 0, 0.12)); this.G.vfx.dust(at, 2 + 3 * k, { speed: 1.6 * k, size: 0.8, life: 0.9, a: 0.4 }); }
  /** Keeps the player outside the trunk, which is longer than one circle can cover. */
  shove(P) { if (P.dead || P.cine || P.act?.name === 'roll' || P.act?.name === 'execute') return; for (const n of ['chest', 'hips']) { this.rig.boneWorld(n, this.a); const x = P.pos.x - this.a.x, z = P.pos.z - this.a.z, l = Math.hypot(x, z), m = 1.35; if (l < m && l > 1e-3 && P.pos.y < this.a.y + 0.6) this.G.world.col.move(P.pos, (x / l) * (m - l), (z / l) * (m - l), P.radius || 0.38); } }
  landing(dt) { // out of the sky on open wings, a flare, the hind feet first
    const T = 2.25, DOWN = 2.93, p = this.landT, G = this.G; this.landT += dt; const t = this.landT, k = clamp(t / T), s = Math.sin(LAIR.yaw), c = Math.cos(LAIR.yaw), back = 46 * (1 - k) ** 1.5 + 2.2 * (1 - Ease.out(clamp((t - T) / 0.45))); this.alt = 1.5 + 25 * (1 - k) ** 1.35; if (t > T) this.alt = 1.5 * (1 - Ease.in(clamp((t - T) / 0.42))); this.air = t > T + 0.4 ? 0 : 1; this.pos.x = LAIR.x - s * back; this.pos.z = LAIR.z - c * back; this.yaw = LAIR.yaw; this.slope = t < T ? 0.32 * (1 - k) : 0;
    if (p < 1.25 && t >= 1.25) this.rig.play('fly', 0.3); if (p < T && t >= T) this.rig.play('land', 0.22); if (p < DOWN && t >= DOWN) this.crash(3.2, 0.7); if (p < 3.5 && t >= 3.5) { this.start('howl'); this.air = this.alt = 0; } if (t > 3.5 && !this.act) { this.state = 'fight'; this.wait = 0.4; }
  }
  /** Cuts the arrival short when the player skips it. */
  landed() { if (this.state !== 'land') return; this.landT = 99; this.pos.x = LAIR.x; this.pos.z = LAIR.z; this.alt = this.air = this.slope = 0; this.act = null; this.state = 'fight'; this.wait = 0.8; }
  crash(r, k, at = this.pos) { const G = this.G, p = at.clone().setY(G.world.height(at.x, at.z) + 0.1); G.audio.play('slam', 0.6 + k * 0.4); G.shake(k); G.vfx.dust(p, 26, { speed: 9, size: 2.6, ring: true, r: 1.5 }); G.vfx.rocks(p, 10, { speed: 8, size: 0.26, r: r * 0.5 }); G.vfx.fx('shock', p, { size: r * 2.4, life: 0.6, color: SUN, power: 1.2, grow: [0.1, 1, 3] }); G.vfx.fx('crack', p, { size: r * 1.5, life: 6, color: SUN, power: 2.4 }); G.post.wave(p, 0.05, 0.6); }
  gale(p, n = 24) { this.G.audio.play('bigswing', 1.2, 0.55); this.G.vfx.dust(p.clone().setY(this.G.world.height(p.x, p.z) + 0.1), n, { speed: 10, size: 2.2, ring: true, r: 2 }); }

  attack(dt, d, ty) { // where the body goes
    const G = this.G, P = G.player, a = this.act, pt = a.t, E = a.ev, once = (k, at) => (a.t >= at && !E[k] ? (E[k] = true) : false); a.t += dt * this.rate; const hit = a.c.hit, t = a.t, n = a.n;
    if (hit && n !== 'dive' && !a.i.turn && t < hit[0] - 0.2) this.yaw = turnTo(this.yaw, ty, (n === 'breath' ? 1.4 : n === 'quake' ? 1 : n.startsWith('claw') ? 1.5 : 2.4) * dt);
    if (hit && n !== 'breath' && n !== 'quake' && n !== 'dive' && n !== 'spit' && once('sw', hit[0] - 0.12)) G.audio.play('bigswing', n.startsWith('tail') ? 1.4 : 1, n.startsWith('tail') ? 0.6 : 1);
    if (a.i.turn) { const [t0, t1, r] = a.i.turn, k = (x) => Ease.io(clamp((x - t0) / (t1 - t0))); a.spin ??= Math.sign(r) * clamp(TAU - Math.abs(wrapPi(ty - this.yaw)), 2.6, Math.abs(r)); this.yaw += (k(t) - k(pt)) * a.spin; if (t > 0.4) { a.to ??= ty; const q = (x) => Ease.io(clamp((x - 0.4) / 0.5)), s = (q(t) - q(pt)) * (a.far ??= clamp(d - 2.9, 0, 3.4)); this.go(Math.sin(a.to) * s, Math.cos(a.to) * s); } } // he throws his weight at it, for the tail alone is short
    if (a.i.leap && n === 'pounce') { const [l0, l1] = a.i.leap; if (t > l0) { const k = (x) => Ease.io(clamp((x - l0) / (l1 - l0))), s = (k(t) - k(pt)) * (a.far ??= clamp(d - 4.2, 1, 8)); this.go(Math.sin(this.yaw) * s, Math.cos(this.yaw) * s); a.gale = t < l1 ? 0.8 : 0; if (once('up', l0 + 0.05)) this.gale(this.pos, 14); if (once('dn', a.i.land)) this.crash(1.8, 0.45); } }
    if (n === 'back') { const [l0, l1] = a.i.leap, k = (x) => Ease.io(clamp((x - l0) / (l1 - l0))), s = (k(t) - k(pt)) * 7; this.go(-Math.sin(this.yaw) * s, -Math.cos(this.yaw) * s); if (once('up', 0.42)) { this.gale(this.pos, 28); this.gust(6.2); } if (once('dn', a.i.land)) this.crash(1.5, 0.35); this.yaw = turnTo(this.yaw, ty, 1.5 * dt); if (t >= a.c.len - 0.05) { this.start('breath'); return; } }
    if (n === 'quake') { if (once('tl', 0.25)) { this.paw(this.e); a.fx = this.mark(this.e, a.i.reach, a.c.hit[0] - 0.25); } if (a.fx && t < hit[0] - 0.2) { this.paw(this.e); a.fx.mesh.position.set(this.e.x, G.world.height(this.e.x, this.e.z) + 0.12, this.e.z); } a.gale = t < hit[0] ? 0.5 : 0; if (once('cry', 0.85)) G.audio.play('grunt', 1.4, 0.45); }
    if (n === 'dive') this.dive(dt, a, d, ty, once); if (n === 'strafe') { this.strafe(dt, a, once); if (!this.act) return; }
    if (n === 'breath' || n === 'spit') { const h = hit[0]; this.heat = t < hit[1] ? 1 : Math.max(0, 1 - (t - hit[1]) * 2); this.fire = t < h ? lerp(-0.15, 1.05, clamp((t - h * 0.25) / (h * 0.7))) : t < hit[1] ? 0.9 : damp(this.fire, -0.3, 4, dt); }
    if (a.i.cry && once('cry', a.i.cry)) { this.rig.boneWorld('head', this.a); G.audio.play('roar', 1, 0.8); G.post.wave(this.a, 0.06, 1, 1.3); G.shake(0.8); G.post.fx.radial = 0.07; this.heat = 1; this.fire = 0.9; a.gale = 0.6; }
    if (n === 'stagger' && once('fall', 0.68)) { this.crash(1.4, 0.4); }
    if (n === 'bite' && t >= 0.92 && !a.chain && this.state === 'fight') { a.chain = true; const off = wrapPi(ty - this.yaw); if (d < 6.2 && Math.abs(off) < 1.1 && !P.dead && rand() < (this.enraged ? 0.75 : 0.45)) { this.start(Math.abs(off) > 0.5 ? 'claw' + (off > 0 ? 'L' : 'R') : 'snap'); return; } } // it does not always stop at one
    if (n === 'spit' && this.enraged && t >= 0.8 && (this.combo || 0) < 2 && d > 6) { this.combo++; this.start('spit'); return; }
    if (t >= a.c.len) { this.act = null; this.path = null; this.air = this.alt = 0; this.heat = 0; if (this.state === 'land') this.state = 'fight'; }
  }
  /** The ground between his fore paws. */
  paw(o) { return o.set(this.pos.x + Math.sin(this.yaw) * 2.6, this.pos.y, this.pos.z + Math.cos(this.yaw) * 2.6); }
  gust(r) { const G = this.G, P = G.player, p = this.pos; G.vfx.fx('ring', p.clone().setY(G.world.height(p.x, p.z) + 0.15), { size: r, life: 0.4, color: [0.9, 0.5, 0.25], power: 1, grow: [0.15, 1] }); if (Math.hypot(P.pos.x - p.x, P.pos.z - p.z) < r && P.pos.y - p.y < 3) P.hurt(45, { from: p, knock: 9 }); }
  dive(dt, a, d, ty, once) { // up, hang over the prey, wings shut, down on the mark
    const G = this.G, P = G.player, R = this.rig, t = a.t, TOP = 9; this.air = t > 0.6 && t < 2.9 ? 1 : 0; this.alt = t < 0.5 ? 0 : t < 1.6 ? Ease.io((t - 0.5) / 1.1) * TOP : t < 2.62 ? TOP : t < 2.95 ? TOP * (1 - Ease.in((t - 2.62) / 0.33)) : 0; a.gale = this.air;
    if (once('up', 0.52)) { G.audio.play('beam', 0.6, 0.6); this.gale(this.pos, 26); } if (once('fl', 1.22)) R.play('flap', 0.12); for (const k of [1.55, 2.25]) if (once('b' + k, k)) { this.gale(this.pos, 10); }
    if (t > 0.8 && t < 2.35) { const s = Math.min(1, 5.5 * dt) * (d > 0.6 ? 1 : 0); this.go((P.pos.x - this.pos.x) * s, (P.pos.z - this.pos.z) * s); if (d > 2) this.yaw = turnTo(this.yaw, ty, 2.2 * dt); }
    if (once('tl', 1.55)) a.fx = this.mark(this.pos, 5.4, 1.4); if (a.fx && t < 2.35) a.fx.mesh.position.set(this.pos.x, G.world.height(this.pos.x, this.pos.z) + 0.12, this.pos.z);
    if (once('dv', 2.4)) { R.play('dive', 0.12); R.now.timeScale = 1.5; G.audio.play('grunt', 1.3, 0.8); }
    if (once('hit', 2.95)) { R.play('slam', 0.04); this.crash(4.4, 1); G.vfx.explode(this.pos.clone().setY(G.world.height(this.pos.x, this.pos.z) + 0.3), 4.6, SUN, { smoke: ASH, power: 1.1 }); if (d < 5.6) P.hurt(150, { from: this.pos, heavy: true, knock: 10 }); }
  }
  /** Takes off, comes round from outside the court and burns a line across it, then sets down in front of the prey. */
  strafe(dt, a, once) {
    const G = this.G, P = G.player, R = this.rig, t = a.t, U = 1.25, IN = 4.0, OUT = 5.7, TOUCH = 7.9; a.gale = t < TOUCH ? 1 : 0;
    if (once('up', 0.52)) { G.audio.play('beam', 0.6, 0.6); this.gale(this.pos, 26); } if (t < U) { this.alt = t < 0.5 ? 0 : Ease.in((t - 0.5) / 0.75) * 4; this.air = t > 0.6 ? 1 : 0; return; }
    if (!a.p1) { a.p1 = this.route(P); R.play('fly', 0.25); G.audio.play('roar', 0.45, 0.9); }
    let q, c, h = 0.02; if (t < IN) { q = (t - U) / (IN - U); q = q * q * 0.25 + q * 0.75; c = a.p1; } else if (t < OUT) { if (!a.p2) { const to = new V3(P.pos.x + P.vel.x * 0.25, 0, P.pos.z + P.vel.z * 0.25); a.to = to; a.p2 = this.pass(a.p1.getPoint(1), to); a.dir = a.p2.dir; for (let i = -3; i <= 3; i++) this.mark(this.a.copy(to).addScaledVector(a.dir, i * 3.1), 2.2, 1.25 + (i + 3) * 0.06); R.play('glide', 0.3); G.audio.play('charge', 1, 0.6); } q = (t - IN) / (OUT - IN); c = a.p2; }
    else { if (!a.p3) { a.p3 = this.homeward(a.p2); R.play('fly', 0.3); } q = clamp((t - OUT) / (TOUCH - OUT)); q = 1 - (1 - q) ** 1.5; c = a.p3; }
    if (t < TOUCH) { // carried along the curve: he banks into it and noses up and down with it
      this.path = c; c.getPointAt(clamp(q), this.e); this.air = 1; c.getTangentAt(clamp(q), this.d); c.getTangentAt(clamp(q + h), this.m); const y = Math.atan2(this.d.x, this.d.z), bend = wrapPi(Math.atan2(this.m.x, this.m.z) - y) / (h * c.getLength()), land = clamp((t - TOUCH + 0.5) / 0.5); this.pos.copy(this.e); this.alt = Math.max(0, this.e.y - G.world.height(this.e.x, this.e.z)); this.yaw = turnTo(this.yaw, land > 0 ? Math.atan2(P.pos.x - this.pos.x, P.pos.z - this.pos.z) : y, (t < 2 ? 3 : 6) * dt); this.slope = damp(this.slope, -Math.asin(clamp(this.d.y, -1, 1)) * 0.7 * (1 - land), 4, dt); this.lean = damp(this.lean, clamp(-bend * 9, -0.85, 0.85) * (1 - land), 3.5, dt);
      if (t > IN && t < OUT) this.rake(dt, a, t - IN); else if (t > OUT) { this.heat = 0; this.fire = -0.3; } if (once('ld', TOUCH - 0.42)) R.play('land', 0.25); return;
    }
    if (once('dn', TOUCH + 0.26)) this.crash(2.4, 0.6); if (this.path) { this.path = null; this.pos.y = 0; } this.alt = this.air = 0;
  }
  // The three pieces of that flight, and a way round that keeps his wings out of the ruins.
  curve(...p) { return new THREE.CatmullRomCurve3(p, false, 'centripetal'); }
  pass(s, to) { const g = this.G.world.height(to.x, to.z), dir = to.clone().sub(s).setY(0).normalize(), L = Math.hypot(to.x - s.x, to.z - s.z), c = this.curve(s, s.clone().addScaledVector(dir, L * 0.5).setY(g + 8), to.clone().addScaledVector(dir, 1).setY(g + 6.6), to.clone().addScaledVector(dir, 20).setY(g + 10)); c.dir = dir; return c; }
  homeward(p2) { const s = p2.getPoint(1), v = p2.dir, w = new V3(v.z, 0, -v.x), e = new V3(LAIR.x, 0, LAIR.z).addScaledVector(v, 5), g = this.G.world.height(e.x, e.z), m = Math.sign((e.x - s.x) * w.x + (e.z - s.z) * w.z) || 1; return this.curve(s, s.clone().addScaledVector(v, 9).addScaledVector(w, m * 5).setY(g + 13), s.clone().addScaledVector(v, 8).addScaledVector(w, m * 16).setY(g + 11), e.clone().addScaledVector(v, 8).addScaledVector(w, m * 9).setY(g + 6), e.clone().setY(g + 0.05)); }
  route(P) {
    const col = this.G.world.col, y0 = this.yaw, g = this.G.world.height(LAIR.x, LAIR.z), at = (an, r, h) => new V3(LAIR.x + Math.sin(an) * r, g + h, LAIR.z + Math.cos(an) * r), to = P.pos.clone().setY(0), start = this.pos.clone(), up = start.clone().add(new V3(Math.sin(y0) * 9, 0, Math.cos(y0) * 9)).setY(g + 9); let best = null, bs = 1e9;
    const hits = (c, a = 0, b = 1) => { let n = 0; for (let i = 0; i <= 36; i++) { c.getPoint(lerp(a, b, i / 36), this.e); c.getTangent(lerp(a, b, i / 36), this.d); for (const k of [-4, 0, 4]) if (col.solidAt(this.e.x + this.d.z * k, this.e.y + 2, this.e.z - this.d.x * k, 0.8)) { n++; break; } } return n; };
    for (let i = 0; i < 14; i++) { const D = (i % 2 ? 1 : -1) * (1.3 + Math.floor(i / 2) * 0.3), p1 = this.curve(start, up, at(y0 + D * 0.45, 28, 18.5), at(y0 + D * 0.85, 34, 17), at(y0 + D, 33, 11)), p2 = this.pass(p1.getPoint(1), to), s = hits(p1, 0.15) + hits(p2) + hits(this.homeward(p2), 0, 0.85) + rand(0.9); if (s < bs) { bs = s; best = p1; } }
    return best;
  }
  /** Fire from above: the jet runs along the marked line a little ahead of him. */
  rake(dt, a, t) {
    const G = this.G, P = G.player; this.heat = 1; this.fire = clamp(t / 0.6) * 1.05; const T0 = 0.72, T1 = 1.45, k = (t - T0) / (T1 - T0); if (k < 0 || k > 1) return; if (!a.ev.go) { a.ev.go = true; G.audio.play('beam', 1.3, 0.5); G.audio.play('roar', 0.35, 1.1); } const s = lerp(-11, 11, k), g = this.m.copy(a.to).addScaledVector(a.dir, s); g.y = G.world.height(g.x, g.z); const goal = g.clone(); this.jet(dt, a, goal.clone().setY(goal.y + 0.3), 1.25);
    while ((a.next ??= -11) <= s) { const p = this.a.copy(a.to).addScaledVector(a.dir, a.next); p.y = G.world.height(p.x, p.z); G.vfx.plume(p, 1.9, 3, 1.2, 1.1); G.vfx.fx('crack', p.clone().setY(p.y + 0.08), { size: 2.6, life: 5, color: SUN, power: 2.4 }); G.vfx.light(p.clone().setY(p.y + 1.6), SUN, 150, 0.4, 20); G.shake(0.3); a.next += 1.7; }
    if (!a.hit && Math.hypot(P.pos.x - goal.x, P.pos.z - goal.z) < 2.6 && P.hurt(120, { from: goal, heavy: true, knock: 7 }) === 'hit') a.hit = true;
  }
  /** One frame of a stream of fire from the jaws to a point. */
  jet(dt, a, to, big = 1) {
    const G = this.G, R = this.rig, k = G.vfx.k; R.boneWorld('jaw', this.c); R.ahead(this.e); const m = this.c.addScaledVector(this.e, 0.95), dir = to.clone().sub(m), L = dir.length(); dir.normalize(); const side = new V3(dir.z, 0, -dir.x).normalize(), life = clamp(L / 19, 0.35, 0.8), was = (a.mz ||= m.clone()).clone(), go = m.clone().sub(was); a.mz.copy(m); const own = dt > 0 ? go.clone().divideScalar(dt).multiplyScalar(0.55) : go; // in flight the fire keeps some of his own speed, and leaves the jaws all along the way he came
    for (a.core = (a.core || 0) + dt * 170 * k; a.core > 1; a.core--) { const v = dir.clone().multiplyScalar(rand(13, 17)); v.x += rand(-0.5, 0.5); v.y += rand(-0.5, 0.5); v.z += rand(-0.5, 0.5); v.add(own); this.a.copy(was).addScaledVector(go, rand()).addScaledVector(dir, rand(-1.05, 0.2)); G.vfx.add.emit(this.a, v, rand(0.16, 0.3), rand(0.2, 0.34) * big, 2.4, 0.4, 0, WHITE, 1, 0.05, 0.15, 1); } // a white-hot root in the jaws, so the fire has a source
    for (a.em = (a.em || 0) + dt * 420 * k; a.em > 1; a.em--) { const v = dir.clone().multiplyScalar(rand(15, 21) * big).addScaledVector(side, rand(-3.2, 3.2)); v.y += rand(-1.2, 2.2); v.add(own); this.a.copy(was).addScaledVector(go, rand()).addScaledVector(v, rand(0.045)); G.vfx.add.emit(this.a, v, life * rand(0.75, 1.2), rand(0.35, 0.8) * big, 1.9, 0.9, 1.5, HOT, 0.95, 0.055, 0.5, 1); if (rand() < 0.12) G.vfx.smoke.emit(m, v.multiplyScalar(0.8), rand(0.9, 1.6), rand(0.6, 1), 2.2, 1, 1.4, ASH, 0.45); }
    G.cam.trauma = Math.max(G.cam.trauma, 0.2); return m;
  }

  strike(dt) { // what the teeth, claws, tail and fire touch, read from the posed skeleton
    const G = this.G, P = G.player, a = this.act, h = a.c.hit, t = a.t, R = this.rig, n = a.n; if (!h) return; if (n === 'breath') { this.burn(dt, a, h, t); return; } if (n === 'spit') { if (!a.hit && t >= h[0]) { a.hit = true; this.throwEmber(); } return; }
    if (n === 'quake') { if (a.hit || t < h[0]) return; a.hit = true; this.paw(this.e); const p = this.e, r = a.i.reach, l = Math.hypot(P.pos.x - p.x, P.pos.z - p.z); this.crash(r * 0.55, 0.9, p); G.vfx.heave(p.clone(), r * 0.8, 14, { speed: 6 }); this.gale(p, 20); if (l < r && P.pos.y - p.y < 3) P.hurt(l < 3 ? 130 : 85, { from: p, heavy: l < 3, knock: 9 }); return; }
    if (a.hit || t < h[0] || t > h[1]) return; let got = false, dmg = 105, o = { knock: 6 };
    if (n === 'bite' || n === 'snap' || n === 'pounce') { R.boneWorld('chest', this.a); R.boneWorld('jaw', this.c); this.m.subVectors(this.c, this.a).setY(0).normalize(); this.c.addScaledVector(this.m, 0.7); this.c.y = Math.min(this.c.y, P.pos.y + 1.5); this.a.y = Math.min(this.a.y, P.pos.y + 1.5); got = G.segHitsPlayer(this.a, this.c, n === 'pounce' ? 1.5 : 1, 2.4); if (n === 'pounce') { dmg = 135; o = { heavy: true, knock: 9 }; } if (n === 'snap') dmg = 85; }
    else if (n.startsWith('claw')) { const s = n.at(-1); R.boneWorld('forearm' + s, this.a); R.boneWorld('toe' + s, this.c); this.m.subVectors(this.c, this.a).setY(0).normalize(); this.c.addScaledVector(this.m, 0.6); this.a.y = Math.min(this.a.y, P.pos.y + 1.5); got = G.segHitsPlayer(this.a, this.c, 0.95, 2.3); if (this.c.y < P.pos.y + 0.5 && rand() < 0.6) G.vfx.dust(this.c, 3, { speed: 3, size: 0.8 }); dmg = 100; o = { knock: 8 }; }
    else if (n.startsWith('tail')) { for (let i = 2; i < 8 && !got; i++) { R.boneWorld(TAIL[i - 1], this.a); R.boneWorld(TAIL[i], this.c); if (i === 7) this.c.lerp(this.a, -0.9); got = G.segHitsPlayer(this.a, this.c, 0.6, 2.2); } R.boneWorld('tail8', this.a); if (rand() < 0.8) G.vfx.dust(this.a, 4, { speed: 4, size: 1.1 }); dmg = 115; o = { heavy: true, knock: 10 }; }
    if (got) { a.hit = true; P.hurt(dmg, { from: this.pos, ...o }); }
  }
  burn(dt, a, h, t) {
    const G = this.G, P = G.player, R = this.rig, k = G.vfx.k; R.ahead(this.e); const y = Math.atan2(this.e.x, this.e.z); R.boneWorld('jaw', this.c); const m = this.m.copy(this.c).addScaledVector(this.e, 0.95).clone();
    if (t < h[0]) { if (t > 0.3) { for (let i = 0; i < 3 * k; i++) { this.d.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().multiplyScalar(rand(0.8, 2)); G.vfx.add.emit(this.a.copy(m).add(this.d), this.d.clone().multiplyScalar(-2.6), 0.35, 0.12, -0.5, 0, 0, HOT, 5, 0.03, 0, 1); } if (!a.ev.ch) { a.ev.ch = true; G.audio.play('charge', 1, 0.6); } } return; }
    if (t > h[1]) return; const reach = 12.5 * clamp((t - h[0]) / 0.22), gy = G.world.height(m.x + Math.sin(y) * 7, m.z + Math.cos(y) * 7); if (!a.ev.go) { a.ev.go = true; G.audio.play('beam', 1.2, 0.5); G.audio.play('boom', 0.5); G.shake(0.5); }
    this.jet(dt, a, new V3(m.x + Math.sin(y) * 9, gy + 0.5, m.z + Math.cos(y) * 9));
    if ((a.fl = (a.fl || 0) - dt) <= 0) { a.fl = 0.075; const r = rand(4, Math.max(4.5, reach)), o = rand(-0.12, 0.12) * r, x = m.x + Math.sin(y) * r + Math.cos(y) * o, z = m.z + Math.cos(y) * r - Math.sin(y) * o, s = rand(1.1, 2); G.vfx.plume(this.a.set(x, G.world.height(x, z), z), s * 0.8, 2, 1.1, 0.6); if (rand() < 0.3) G.vfx.fx('crack', this.a.setY(G.world.height(x, z) + 0.08), { size: 2, life: 3.5, color: SUN, power: 2 }); G.vfx.light(this.a.set(m.x + Math.sin(y) * 4, m.y, m.z + Math.cos(y) * 4), SUN, 170, 0.3, 24); }
    const x = P.pos.x - m.x, z = P.pos.z - m.z, l = Math.hypot(x, z); if (!a.hit && l < reach && Math.abs(wrapPi(Math.atan2(x, z) - y)) < 0.24 + 0.5 / Math.max(l, 1) && P.pos.y - gy < 3.5) if (P.hurt(100, { from: this.pos, knock: 6 }) === 'hit') a.hit = true;
  }
  /** Spits a clot of fire that comes down on a mark; walking on is enough to be gone. */
  throwEmber() { const G = this.G, P = G.player, R = this.rig; R.boneWorld('jaw', this.c); R.ahead(this.e); const p = this.c.clone().addScaledVector(this.e, 1), T = clamp(p.distanceTo(P.pos) / 13, 0.75, 1.1), to = new V3(P.pos.x + P.vel.x * T * 0.45, 0, P.pos.z + P.vel.z * T * 0.45); to.y = G.world.height(to.x, to.z) + 0.2; this.mark(to, 2.9, T); const v = to.clone().sub(p).divideScalar(T); v.y += 4.9 * T; this.balls.push({ p, v, t: 0, T, to, fx: G.vfx.fx('blast', p, { size: 0.75, life: T, color: SUN, power: 1.4 }) }); G.audio.play('boom', 0.5); G.vfx.burst(p, 24, HOT, { dir: this.e, speed: 9, spread: 0.6, life: 0.5, size: 0.09, power: 5, heat: 1 }); G.shake(0.2); }
  embers(dt) { const G = this.G, P = G.player; for (let i = this.balls.length - 1; i >= 0; i--) { const b = this.balls[i]; b.t += dt; b.v.y -= 9.8 * dt; b.p.addScaledVector(b.v, dt); b.fx.mesh.position.copy(b.p); for (let j = 0; j < 5 * G.vfx.k; j++) { this.d.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)); G.vfx.add.emit(this.a.copy(b.p).addScaledVector(this.d, 0.3), this.d.addScaledVector(b.v, 0.12), rand(0.3, 0.6), rand(0.2, 0.45), -0.3, 1, 0.8, HOT, 1.6, 0.03, 0.4, 1); } if (b.t < b.T) continue; this.balls.splice(i, 1); G.vfx.explode(b.to, 2.4, SUN, { smoke: ASH, power: 1.1 }); G.audio.play('boom', 0.8); G.shake(0.35); if (Math.hypot(P.pos.x - b.to.x, P.pos.z - b.to.z) < 2.9 && P.pos.y - b.to.y < 2.5) P.hurt(80, { from: b.to, knock: 6 }); } }
}
