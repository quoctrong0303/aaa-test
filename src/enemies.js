// The Trial of Aldermere: rune-bound stone golems and their Warden.
// Bodies are articulated rigs of chamfered convex parts (same polytope pipeline as the
// destructible blocks), animated procedurally (gait, wind-ups, strikes, staggers). When a
// golem dies every limb becomes a real Rapier fragment and the big ones fracture.
import * as THREE from 'three';
import { makeCrystal } from './crystal.js';
import { makeSword, SwordTrail } from './sword.js';
import { polyVerts, cellGeometry, blockMaterial, ELEMENT_GLOW } from './destruct.js';
import { U } from './materials.js';
import { ConstantColor, Vector4 } from 'three.quarks';

const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = v3(0, 1, 0);
const ARENA = v3(18, 0, 24);

// chamfered box as a list of half-spaces (all outer)
function chamfer(hx, hy, hz, b) {
  const P = [];
  const add = (x, y, z, d) => { const n = v3(x, y, z).normalize(); P.push({ n, d, outer: true }); };
  add(1, 0, 0, hx); add(-1, 0, 0, hx); add(0, 1, 0, hy); add(0, -1, 0, hy); add(0, 0, 1, hz); add(0, 0, -1, hz);
  const r2 = Math.SQRT1_2, r3 = 1 / Math.sqrt(3);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    add(sx, sy, 0, (hx + hy) * r2 - b * 0.9); add(sx, 0, sy, (hx + hz) * r2 - b * 0.9); add(0, sx, sy, (hy + hz) * r2 - b * 0.9);
    for (const sz of [-1, 1]) add(sx, sy, sz, (hx + hy + hz) * r3 - b * 1.5);
  }
  return P;
}
// hewn stone: the chamfered block with tapered sides and a handful of irregular chisel cuts
// across its corners, so every part reads as carved rock rather than a bevelled box
function hewn(hx, hy, hz, b, seed, taper = 0) {
  let st = seed * 9301 + 49297; const rnd = () => ((st = (st * 9301 + 49297) % 233280) / 233280);
  const P = chamfer(hx, hy, hz, b);
  if (taper) for (const pl of P) {
    if (Math.abs(pl.n.y) > 0.01 || (Math.abs(pl.n.x) < 0.99 && Math.abs(pl.n.z) < 0.99)) continue;
    const half = pl.n.x !== 0 ? hx : hz;
    pl.n = pl.n.clone().setY(taper).normalize(); pl.d = half * pl.n.dot(pl.n.clone().setY(0).normalize());
  }
  for (let k = 0; k < 9; k++) {
    const n = v3(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1).normalize();
    const sup = Math.abs(n.x) * hx + Math.abs(n.y) * hy + Math.abs(n.z) * hz;
    P.push({ n, d: sup * (0.8 + rnd() * 0.1), outer: true });
  }
  return P;
}
// Blackbody colour for a temperature in kelvin (Tanner Helland's fit of the CIE Planckian locus),
// returned in linear RGB, normalised to its brightest channel. Below ~1000 K only red survives.
function blackbody(K, out) {
  const t = K / 100;
  const r = t <= 66 ? 255 : 329.698727446 * Math.pow(t - 60, -0.1332047592);
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * Math.pow(t - 60, -0.0755148492);
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  const c = (x) => Math.pow(THREE.MathUtils.clamp(x, 0, 255) / 255, 2.2);
  return out.setRGB(c(r), c(g), c(b));
}
// joint springs: [natural frequency w (rad/s), damping ratio z]
const JOINT = { def: [16, 0.7], thighL: [22, 0.9], thighR: [22, 0.9], shinL: [24, 0.9], shinR: [24, 0.9], footL: [24, 0.95], footR: [24, 0.95], hips: [14, 0.8], torso: [11, 0.5], head: [9, 0.38], uarmL: [12, 0.42], uarmR: [12, 0.42], farmL: [10, 0.36], farmR: [10, 0.36] };
const TAPER = { torso: -0.32, hips: 0.15, head: 0.12, uarmL: -0.14, uarmR: -0.14, farmL: -0.18, farmR: -0.18, thighL: -0.12, thighR: -0.12, shinL: -0.16, shinR: -0.16 };
function partGeo(planes) {
  const verts = polyVerts(planes);
  return cellGeometry(verts, v3(), v3(), planes, -1000, ELEMENT_GLOW.none);
}

// [name, parent, joint position in parent, half-size, mesh offset from joint, armour?]
const BODY = [
  ['hips', null, [0, 1.12, 0], [0.31, 0.13, 0.19], [0, 0, 0]],
  ['torso', 'hips', [0, 0.1, 0], [0.48, 0.37, 0.28], [0, 0.4, 0]],
  ['plate', 'torso', [0, 0.45, 0.27], [0.3, 0.24, 0.06], [0, 0, 0], true],
  ['head', 'torso', [0, 0.72, 0.06], [0.16, 0.15, 0.17], [0, 0.15, 0]],
  ['pauldronL', 'torso', [0.52, 0.68, 0], [0.23, 0.15, 0.27], [0.04, 0, 0], true],
  ['pauldronR', 'torso', [-0.52, 0.68, 0], [0.23, 0.15, 0.27], [-0.04, 0, 0], true],
  ['uarmL', 'torso', [0.56, 0.56, 0], [0.12, 0.25, 0.13], [0, -0.25, 0]],
  ['uarmR', 'torso', [-0.56, 0.56, 0], [0.12, 0.25, 0.13], [0, -0.25, 0]],
  ['farmL', 'uarmL', [0, -0.5, 0], [0.11, 0.23, 0.12], [0, -0.23, 0]],
  ['farmR', 'uarmR', [0, -0.5, 0], [0.11, 0.23, 0.12], [0, -0.23, 0]],
  ['fistL', 'farmL', [0, -0.46, 0], [0.16, 0.12, 0.16], [0, -0.12, 0]],
  ['fistR', 'farmR', [0, -0.46, 0], [0.16, 0.12, 0.16], [0, -0.12, 0]],
  ['thighL', 'hips', [0.19, -0.08, 0], [0.13, 0.25, 0.14], [0, -0.25, 0]],
  ['thighR', 'hips', [-0.19, -0.08, 0], [0.13, 0.25, 0.14], [0, -0.25, 0]],
  ['shinL', 'thighL', [0, -0.5, 0], [0.12, 0.22, 0.13], [0, -0.22, 0]],
  ['shinR', 'thighR', [0, -0.5, 0], [0.12, 0.22, 0.13], [0, -0.22, 0]],
  ['footL', 'shinL', [0, -0.44, 0], [0.14, 0.05, 0.21], [0, -0.05, 0.06]],
  ['footR', 'shinR', [0, -0.44, 0], [0.14, 0.05, 0.21], [0, -0.05, 0.06]],
];

const TYPES = {
  // Elemental affinity (damage multipliers), from what each body is made of:
  //  Sentinel - granite on an earthed frame: current runs to ground (storm 0.6); water in its pores
  //             expands ~9 % on freezing and splits it (frost 1.3).
  //  Acolyte  - burns at ~800 C inside (fire 0.4); quenching cracks it (frost 1.6).
  //  Warden   - built of the void it channels (void 0.5); its arcane conductors overload (storm 1.4).
  // burnK: what actually burns. Granite cannot; only the grease in the iron joints does (flash point
  // ~220 C), so a sentinel burns weakly. The Acolyte is already alight inside and absorbs heat. The
  // Warden is volcanic glass formed in fire: it heats and glows but has nothing to burn.
  // Walking speeds follow dynamic similarity: Froude number Fr = v^2 / (g L) with leg length L.
  // Sentinel L ~1.1 m at 2.2 m/s -> Fr 0.45 (brisk walk); Warden L ~2.4 m at 2.0 m/s -> Fr 0.17 (a
  // slow, heavy stride). Above Fr ~0.5 a biped must run, which these stone bodies never do.
  sentinel: { burnK: 0.45, aff: { storm: 0.6, frost: 1.3, fire: 1, void: 1 }, scale: 1, hp: 120, speed: 2.2, tint: [0.36, 0.38, 0.42], rune: [0.2, 1.3, 1.9], eye: 0x7fe0ff, reach: 2.3, dmg: 12, name: 'Sentinel' },
  caster: { burnK: 0, aff: { fire: 0.4, frost: 1.6, storm: 1, void: 1 }, scale: 0.92, hp: 90, speed: 2.0, tint: [0.42, 0.36, 0.32], rune: [2.0, 0.8, 0.15], eye: 0xffa040, reach: 14, dmg: 9, name: 'Ember Acolyte' },
  warden: { burnK: 0, aff: { void: 0.5, storm: 1.4, fire: 0.9, frost: 0.9 }, scale: 2.15, hp: 1100, speed: 2.0, tint: [0.2, 0.2, 0.24], rune: [1.5, 0.45, 2.4], eye: 0xd080ff, reach: 4.2, dmg: 22, name: 'The Warden of Aldermere' },
};

class Golem {
  constructor(sys, type, pos) {
    this.sys = sys; this.type = type; this.def = TYPES[type]; this.seed = Math.random() * 6.283;
    const d = this.def, s = d.scale;
    this.buildModel(sys.T);
    this.pos = pos.clone(); this.yaw = Math.atan2(ARENA.x - pos.x, ARENA.z - pos.z);
    this.vel = v3();
    this.hp = this.maxHp = d.hp;
    this.state = 'rise'; this.t = 0; this.atkCd = 1 + Math.random(); this.walk = Math.random() * 6;
    this.burn = 0; this.slow = 0; this.stun = 0; this.frost = 0; this.flash = 0; this.posture = 0; this.lastHit = 0;
    this.radius = 0.5 * s; this.height = 2.3 * s;
    this.phase = 1; this.summoned = 0; this.armourLost = 0;
    sys.scene.add(this.root);
    // kinematic capsule so spells, debris and the player's ray see the golem
    const R = sys.ph.R;
    this.body = sys.ph.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(pos.x, pos.y - 3, pos.z));
    this.collider = sys.ph.world.createCollider(R.ColliderDesc.capsule(this.height * 0.3, this.radius).setCollisionGroups(sys.groupBody), this.body);
    this.owner = { isEnemy: true, enemy: this, body: this.body };
    sys.ph.handles.set(this.collider.handle, this.owner);
    // DOM health bar
    this.bar = document.createElement('div'); this.bar.className = 'ebar ' + type; this.bar.innerHTML = '<div class="w"><b></b><i></i></div><s><u class="b"></u><u class="f"></u><u class="s"></u></s>';
    this.barGh = 1; this.barGhT = 0; this.barK = '';
    if (type !== 'warden') sys.barLayer.appendChild(this.bar);
    sys.fx.play('rise', pos.clone().setY(pos.y + 0.1), { scale: s });
    sys.fx.decal(pos.clone(), UP, 2.6 * s, 'arcane', new THREE.Color(...d.rune).getHex(), 10);
    sys.audio.golemRise && sys.audio.golemRise(pos, s);
  }

  // visual model only (no physics, AI or UI): used by the Trial and by the Codex viewer
  buildModel(T, perPart) {
    const d = this.def, s = d.scale;
    perPart = perPart || null; const type = this.type;
    this.mat = blockMaterial(T.concrete, 'rune', { tint: d.tint, inner: [1.08, 1.1, 1.14], texScale: 0.9 / s, golem: true, seam: 0.15 / s });
    this.mat.userData.u.uRune.value.setRGB(...d.rune);
    this.mat.userData.u.uRim.value.setRGB(...d.rune).multiplyScalar(0.08);
    this.root = new THREE.Group();
    this.parts = {};
    let bi = 0;
    for (const [name, parent, j, h, off, armour] of BODY) {
      const grp = new THREE.Group(); grp.position.set(...j);
      const planes = hewn(h[0], h[1], h[2], Math.min(h[0], h[1], h[2]) * 0.42, (++bi) * 7 + (type === 'warden' ? 101 : type === 'caster' ? 53 : 0), TAPER[name] || 0);
      const mesh = new THREE.Mesh(partGeo(planes), perPart ? perPart(name) : this.mat);
      mesh.position.set(...off); mesh.castShadow = true; mesh.receiveShadow = true;
      grp.add(mesh);
      (parent ? this.parts[parent].grp : this.root).add(grp);
      this.parts[name] = { grp, mesh, planes, armour: !!armour, rest: grp.position.clone() };
    }
    // glowing eyes and the binding core in the chest
    const eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(d.eye).multiplyScalar(4), fog: false });
    this.eyeMat = eyeMat;
    // eyes: two slits slanted into a V under a heavy brow ridge, so the face reads as a scowl
    for (const x of [-1, 1]) {
      const e = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.022, 0.02), eyeMat);
      e.position.set(x * 0.07, 0.15, 0.17); e.rotation.z = x * 0.28; this.parts.head.grp.add(e);
    }
    this.detail(type);
    if (type !== 'caster') {
      // greatsword in the right fist: the grip's centre sits in the fist, the blade angled forward-down
      this.sword = makeSword(new THREE.Color(...d.rune), type === 'warden' ? 7 : 1 + Math.random() * 5);
      const sg = this.sword.group, th = Math.PI / 2 + 0.35;
      sg.rotation.set(th, 0, 0);
      const gc = new THREE.Vector3(0, -0.155, 0).applyEuler(sg.rotation);
      sg.position.set(0, -0.12, 0.02).sub(gc);
      this.parts.fistR.grp.add(sg);
    }
    // binding core: a rune crystal (nucleus, Bohr shells, FCC lattice, octahedral habit), set in the chest
    this.coreX = makeCrystal({ color: new THREE.Color(...d.rune), size: 0.12, stretch: 1.25, omega: 11 });
    this.core = this.coreX.group;
    this.core.position.set(0, 0.45, 0.36); this.parts.torso.grp.add(this.core);
    if (type === 'warden') { // crown of three horns
      for (const [x, rz, h] of [[-0.12, 0.35, 0.22], [0, 0, 0.3], [0.12, -0.35, 0.22]]) {
        const pl = chamfer(0.035, h, 0.04, 0.02);
        const m = new THREE.Mesh(partGeo(pl), this.mat); m.position.set(x, 0.34 + h * 0.8, -0.02); m.rotation.z = rz; m.castShadow = true;
        this.parts.head.grp.add(m);
      }
    }
    this.root.scale.setScalar(s);
  }

  center() { return this.pos.clone().setY(this.pos.y + this.height * 0.55); }
  alive() { return this.state !== 'dead'; }

  // ---------------------------------------------------------------- damage
  hurt(dmg, element, from) {
    if (!this.alive() || this.state === 'rise') return;
    const now = U.uTime.value;
    let k = this.state === 'stagger' ? 1.6 : 1;
    // elemental reactions resolve against the statuses already on the target, before the new one lands
    const rx = element && element !== 'react' ? this.react(element, from) : null;
    if (rx) k *= rx.mult;
    const aff = (this.def.aff && this.def.aff[element]) || 1;
    k *= aff;
    if (aff !== 1 && !this.affShown) { this.affShown = true; this.sys.onAffinity && this.sys.onAffinity(this, element, aff); }
    k *= this.sys.comboMult || 1;
    dmg *= k;
    if (from) { const dir = this.center().sub(from).setY(0); if (dir.lengthSq() > 1e-4) this.recoil(dir.normalize(), Math.min(12, dmg * 0.12)); }
    this.hp -= dmg; this.flash = 1; this.lastHit = now; this.barGhT = 0.5;
    this.sys.popDamage(this, dmg, (rx ? 'react ' + rx.key : element) + (aff < 1 ? ' resist' : ''), k > 1.2);
    if (rx) this.sys.onReaction && this.sys.onReaction(rx, this);
    if (element === 'fire' && (this.def.burnK ?? 1) > 0) this.burn = 3.2;
    if (element === 'frost') { this.frost = Math.min(1, this.frost + 0.55); this.slow = 3.5; }
    if (element === 'storm') this.stun = Math.max(this.stun, this.type === 'warden' ? 0.25 : 0.7);
    if (this.type === 'warden') {
      this.posture += dmg * 0.45;
      if (this.posture >= 100 && this.state !== 'stagger') { this.posture = 0; this.setState('stagger'); this.sys.audio.golemRoar(this.center(), 1.3); this.sys.onBanner && this.sys.onBanner('Warden staggered', 'Strike now!'); }
      this.checkArmour();
    } else if (dmg > 25 && this.state !== 'windup' && this.state !== 'strike') this.setState('flinch');
    this.sys.audio.golemHit && this.sys.audio.golemHit(this.center(), Math.min(1, dmg / 40));
    if (from) { const push = this.pos.clone().sub(from).setY(0); if (push.lengthSq() > 1e-4) this.vel.addScaledVector(push.normalize(), (this.type === 'warden' ? 1 : 4) * Math.min(1, dmg / 30)); }
    if (this.hp <= 0) this.die(element, from);
  }
  // Reactions, each tied to a real mechanism:
  //  Thermal Shock  frost + fire : sudden heating of a frozen surface, sigma = E*alpha*dT exceeds the
  //                                stone's tensile strength and it cracks -> big damage, posture break.
  //  Steam Burst    burn + frost : meltwater meets fire and flashes to steam (~1600x volume) -> AoE push.
  //  Plasma Arc     burn + storm : flame gas is ionised, so lightning jumps between burning targets.
  //  Superconduct   frost + storm: a cold conductor loses resistance; the current locks the joints.
  //  Collapse       void + any   : the singularity consumes every status and converts it to damage.
  react(element, from) {
    const sys = this.sys, c = this.center(), wd = this.type === 'warden';
    let r = null;
    if (element === 'fire' && this.frost >= 0.45) {
      r = { key: 'shock', name: 'Thermal Shock', mult: 1.9, color: '#bfe8ff' };
      this.frost = 0; this.posture += wd ? 28 : 0;
      sys.fx.play('iceShards', c, { scale: 1.3 * this.def.scale }); sys.fx.play('frostBurst', c, { scale: 0.8 * this.def.scale });
      sys.audio.shatter('ice', c, 1.2); sys.fx.shake(0.22);
      // as in the cut-in: the crack network flares molten orange from inside, then rock spalls off
      this.heat = 1.7;
      sys.fx.play('chips', c, { scale: 1.5 * this.def.scale }); sys.fx.play('sparks', c, { scale: 0.8, color: 0xff8a30 });
      sys.after(0.12, () => { sys.fx.play('chips', this.center(), { scale: 1.1 * this.def.scale }); sys.fx.play('wisps', this.center(), { scale: 0.6 }); });
    } else if (element === 'frost' && this.burn > 0.2) {
      r = { key: 'steam', name: 'Steam Burst', mult: 1.25, color: '#e8eef2' };
      this.burn = 0;
      sys.fx.play('smokePlume', c, { scale: 1.1 * this.def.scale }); sys.fx.play('ring', c.clone().setY(this.pos.y + 0.2), { scale: 1.2 });
      sys.fx.play('splash', this.pos.clone().setY(this.pos.y + 0.3), { scale: 0.9 * this.def.scale }); sys.fx.play('wisps', c, { scale: 1 });
      sys.audio.steam(c);
      sys.after(0.06, () => sys.blast(c, 3.6, 16, 'react', this));
      sys.onShock && sys.onShock(c, 6, 12);
    } else if (element === 'storm' && this.burn > 0.2) {
      r = { key: 'plasma', name: 'Plasma Arc', mult: 1.35, color: '#ffc6f0' };
      this.burn = Math.max(this.burn, 1.5);
      let n = 0;
      for (const e of sys.list) {
        if (e === this || !e.alive() || e.burn <= 0 || n >= 4) continue;
        const ec = e.center(); if (ec.distanceTo(c) > 12) continue;
        n++; const delay = 0.04 + n * 0.07;
        sys.after(delay, () => { sys.fx.bolt(c, ec, { color: 0xffa8e8, width: 0.11, life: 0.32, branches: 2, rough: 0.12, restrikes: 2 }); sys.fx.play('sparks', ec, { scale: 0.6 }); sys.audio.zap(ec); e.hurt(20, 'react', c); });
      }
      sys.fx.play('plasma', c, { scale: 0.8 });
    } else if (element === 'storm' && this.frost >= 0.3) {
      r = { key: 'super', name: 'Superconduct', mult: 1.4, color: '#9ff3ff' };
      this.frost = 0; this.stun = Math.max(this.stun, wd ? 1.1 : 2.4); this.posture += wd ? 40 : 0;
      sys.fx.play('glitter', c, { scale: 1.2 * this.def.scale }); sys.fx.play('sparks', c, { scale: 1 });
      this.charge = wd ? 1.1 : 2.4; // current keeps running: joints seize and tremble, cracks glow cyan (see machine())
      sys.audio.zap(c);
    } else if (element === 'void') {
      const n = (this.burn > 0.2 ? 1 : 0) + (this.frost >= 0.3 ? 1 : 0) + (this.stun > 0 ? 1 : 0);
      if (n) {
        r = { key: 'collapse', name: n > 1 ? 'Total Collapse' : 'Collapse', mult: 1.3 + 0.35 * n, color: '#e2b8ff' };
        this.burn = 0; this.frost = 0; this.posture += wd ? 18 * n : 0;
        // singularity forms at the chest, swallows the statuses, then detonates in a ring
        const chest = c.clone().setY(this.pos.y + this.height * 0.62);
        sys.fx.play('voidHeart', chest, { scale: 0.5 * this.def.scale }); sys.fx.play('implode', chest, { scale: 0.7 * this.def.scale });
        sys.after(0.45, () => { sys.fx.play('arcaneBurst', chest, { scale: 0.7 }); sys.fx.play('flash', chest, { scale: 0.6 }); sys.fx.play('ring', this.pos.clone().setY(this.pos.y + 0.15), { scale: 1.4 }); sys.onShock && sys.onShock(chest, 5, 12); });
      }
    }
    if (r && wd && this.posture >= 100 && this.state !== 'stagger') { this.posture = 0; this.setState('stagger'); sys.audio.golemRoar(c, 1.3); sys.onBanner && sys.onBanner('Warden staggered', 'Strike now!'); }
    return r;
  }
  checkArmour() {
    const f = this.hp / this.maxHp;
    const order = ['pauldronL', 'pauldronR', 'plate'];
    const lost = f < 0.25 ? 3 : f < 0.5 ? 2 : f < 0.75 ? 1 : 0;
    while (this.armourLost < lost) {
      const p = this.parts[order[this.armourLost++]];
      const out = p.mesh.getWorldPosition(v3()).sub(this.center()).setY(0.4).normalize();
      const frag = this.sys.destruct.detach('rune', p.planes, p.mesh, out.multiplyScalar(7), { x: Math.random() * 6 - 3, y: Math.random() * 6 - 3, z: Math.random() * 6 - 3 }, 20);
      p.mesh.visible = false;
      this.sys.fx.play('sparks', frag.mesh.position.clone()); this.sys.fx.play('dust', frag.mesh.position.clone(), { scale: 0.8 });
      this.sys.audio.shatter('stone', frag.mesh.position.clone(), 1);
      this.sys.fx.shake(0.25);
    }
  }
  die(element, from) {
    this.state = 'dead';
    this.silence();
    const sys = this.sys, c = this.center();
    sys.ph.handles.delete(this.collider.handle);
    sys.ph.world.removeRigidBody(this.body);
    this.bar.remove();
    this.root.updateMatrixWorld(true);
    if (this.trail) { this.trail.dispose(sys.scene); this.trail = null; }
    if (this.sword) {
      // the fist lets go: the sword drops under gravity with the spin the arm gave it, and lands flat
      const sg = this.sword.group; sys.scene.attach(sg);
      const away = from ? this.pos.clone().sub(from).setY(0).normalize() : v3(0, 0, 1);
      (sys.dropped || (sys.dropped = [])).push({ g: sg, sw: this.sword, v: away.multiplyScalar(1.5).setY(2.2), w: v3((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 6), t: 0, scale: this.def.scale });
      sg.scale.setScalar(this.def.scale);
      this.sword = null;
    }
    const glow = element || 'void';
    for (const name in this.parts) {
      const p = this.parts[name];
      if (!p.mesh.visible) continue;
      const wp = p.mesh.getWorldPosition(v3());
      const out = wp.clone().sub(from || c).setY(0).normalize().multiplyScalar(2 + Math.random() * 4);
      out.y = 2 + Math.random() * 4;
      const f = sys.destruct.detach('rune', p.planes, p.mesh, out, { x: Math.random() * 8 - 4, y: Math.random() * 8 - 4, z: Math.random() * 8 - 4 }, 16 + Math.random() * 6);
      const big = Math.max(...p.planes.slice(0, 6).map((q) => q.d)) * this.def.scale;
      if (big > 0.18 && Math.random() < (this.type === 'warden' ? 1 : 0.6)) sys.destruct.fracture(f, wp, glow, from || c, 3);
    }
    sys.scene.remove(this.root);
    sys.fx.play('soul', c, { scale: this.def.scale }); sys.fx.play('flash', c, { scale: 0.6 * this.def.scale });
    sys.fx.play('dust', this.pos.clone().setY(this.pos.y + 0.5), { scale: this.def.scale });
    sys.fx.light(c, this.def.eye, 60 * this.def.scale, 0.8);
    sys.audio.golemDie && sys.audio.golemDie(c, this.def.scale);
    sys.fx.shake(this.type === 'warden' ? 1.0 : 0.2);
  }

  // Secondary anatomy, each piece with a job: brow ridge (shades the eye slits), jaw block, fingers
  // and thumb (a fist made of four stones, not one), knee and elbow caps (protect the hinge pins),
  // iron pins at shoulders and hips (the axles the limbs turn on), and stacked dorsal plates.
  detail(type) {
    const P = this.parts, m = this.mat, seed = type === 'warden' ? 400 : type === 'caster' ? 200 : 0;
    const add = (parent, hx, hy, hz, x, y, z, rx = 0, ry = 0, rz = 0, k = 0) => {
      const pl = hewn(hx, hy, hz, Math.min(hx, hy, hz) * 0.4, seed + k * 13 + 3, 0);
      const me = new THREE.Mesh(partGeo(pl), m); me.position.set(x, y, z); me.rotation.set(rx, ry, rz); me.castShadow = true;
      P[parent].grp.add(me); return me;
    };
    add('head', 0.17, 0.045, 0.07, 0, 0.2, 0.12, -0.2, 0, 0, 1);   // brow ridge
    add('head', 0.11, 0.05, 0.08, 0, 0.03, 0.1, 0.15, 0, 0, 2);    // jaw
    for (const side of [-1, 1]) {
      const fist = side > 0 ? 'fistL' : 'fistR', fo = -0.12;
      for (let i = 0; i < 3; i++) add(fist, 0.042, 0.06, 0.05, side * 0.02 + (i - 1) * 0.085 * side, fo - 0.12, 0.09, 0.35, 0, 0, 10 + i); // fingers curled in
      add(fist, 0.045, 0.055, 0.05, side * 0.15, fo - 0.03, 0.08, 0, 0, side * 0.5, 14); // thumb
      add(side > 0 ? 'shinL' : 'shinR', 0.12, 0.09, 0.06, 0, 0.0, 0.13, -0.2, 0, 0, 20); // knee cap
      add(side > 0 ? 'farmL' : 'farmR', 0.1, 0.08, 0.06, 0, 0.0, -0.11, 0.2, 0, 0, 22); // elbow cap
    }
    for (let i = 0; i < 3; i++) add('torso', 0.26 - i * 0.05, 0.1, 0.08, 0, 0.62 - i * 0.24, -0.3, -0.15, 0, 0, 30 + i); // dorsal plates
    // iron axle pins: hex heads, dark weathered steel
    const pinMat = this.pinMat || (Golem.pinMat = Golem.pinMat || new THREE.MeshStandardMaterial({ color: 0x3b332e, roughness: 0.55, metalness: 0.85 }));
    const pinGeo = Golem.pinGeo || (Golem.pinGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.05, 6));
    // shoulders, hips, elbows and knees: every load-bearing hinge is an iron axle
    for (const [parent, x, y] of [['torso', 0.56, 0.56], ['torso', -0.56, 0.56], ['hips', 0.27, -0.08], ['hips', -0.27, -0.08], ['farmL', 0.03, 0], ['farmR', -0.03, 0], ['shinL', 0.04, 0], ['shinR', -0.04, 0]]) {
      const pin = new THREE.Mesh(pinGeo, pinMat); pin.rotation.z = Math.PI / 2; pin.position.set(x + Math.sign(x) * 0.1, y, 0); P[parent].grp.add(pin);
    }
  }

  setState(s) { this.state = s; this.t = 0; }

  // ---------------------------------------------------------------- per frame
  update(dt, target, targetValid) {
    const sys = this.sys, d = this.def, P = this.parts;
    this.t += dt;
    this.flash = Math.max(0, this.flash - dt * 5);
    this.frost = Math.max(0, this.frost - dt * 0.25);
    this.slow = Math.max(0, this.slow - dt); this.stun = Math.max(0, this.stun - dt);
    if (this.burn > 0) {
      const bk = 7 * (this.def.burnK ?? 1); this.burn -= dt; this.hp -= bk * dt; this._ba = (this._ba || 0) + bk * dt; if (this._ba >= 7) { this.sys.popDamage(this, this._ba, 'fire', false, true); this._ba = 0; }
      if (Math.random() < dt * 5) sys.fx.play('burn', this.center().add(v3((Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * this.height * 0.5, (Math.random() - 0.5) * 0.6)), { scale: d.scale });
      if (this.hp <= 0) { this.die('fire'); return; }
    }
    if (this.type === 'warden' && U.uTime.value - this.lastHit > 2) this.posture = Math.max(0, this.posture - dt * 8);
    const u = this.mat.userData.u;
    u.uHit.value.setRGB(1.6, 1.4, 1.2).multiplyScalar(this.flash * this.flash * 0.6);
    // surface temperature: heats toward ~1150 K while burning, cools by Newton's law (dT/dt = -k (T - T0))
    this.heat = this.heat || 0;
    // target: burning = 1; a non-flammable body standing in fire (scorch) is heated by conduction toward ~0.65
    const hT = Math.max(this.burn > 0 ? 1 : 0, 0.65 * Math.min(1, this.scorch || 0));
    this.heat += (hT - this.heat) * Math.min(1, dt * (hT > this.heat ? 2.5 : 0.8));
    if (this.heat > 0.01) blackbody(750 + 400 * this.heat, u.uHeat.value).multiplyScalar(this.heat * this.heat * 1.4); else u.uHeat.value.setRGB(0, 0, 0);
    u.uFrost.value = this.frost;
    u.uCharge.value = Math.min(1, Math.max(0, this.charge || 0) / 1.2);
    u.uCoreY.value = this.pos.y - (this.rise || 0) + 1.6 * this.def.scale;
    // weathering: how long this body has stood in the rain (the Warden is by far the oldest)
    u.uWeather.value = { sentinel: 0.5, caster: 0.3, warden: 0.95 }[this.type] ?? 0.5;
    // water film on the stone. Sources: wading/splashes (footstep below), meltwater as the frost coat
    // thaws (every unit of frost lost becomes liquid over the whole body), and the condensate of a
    // Steam Burst (burning stone quenched by frost). Drying is evaporation, dW/dt = -k W, with
    // k = 0.06 /s in shade .. 0.12 /s in full sun, and far faster on hot stone (the film flashes off);
    // the film drains as it thins, so the waterline sinks with it.
    this.wet = this.wet || 0; this.wetH = this.wetH || 0;
    const wsH = this.height;
    const melt = Math.max(0, (this._pf ?? this.frost) - this.frost);
    if (melt > 0) { this.wet = Math.min(1, this.wet + melt * 1.5); this.wetH = Math.max(this.wetH, wsH); }
    if ((this._pb ?? 0) > 0.2 && this.burn <= 0 && this.frost > (this._pf ?? 0)) { this.wet = 1; this.wetH = wsH; }
    const sunK = Math.min(1, (U.uSunCol.value.r + U.uSunCol.value.g + U.uSunCol.value.b) / 6);
    const kDry = 0.06 + 0.06 * sunK + 3.0 * this.heat;
    this.wet *= Math.exp(-kDry * dt);
    this.wetH *= Math.exp(-0.5 * kDry * dt);
    if (this.wet < 0.003) this.wet = 0;
    if (this.wet > 0.05 && this.heat > 0.15 && Math.random() < dt * 10 * this.wet) {
      sys.fx.play('steamWisp', this.pos.clone().add(v3((Math.random() - 0.5) * this.radius * 1.6, Math.random() * Math.min(this.wetH, this.height * 0.8), (Math.random() - 0.5) * this.radius * 1.6)), { scale: 1 });
    }
    u.uWet.value = this.wet; u.uWetH.value = this.wetH; u.uFootY.value = this.pos.y - (this.rise || 0);
    this._pb = this.burn; this._pf = this.frost;
    const timeK = this.stun > 0 ? 0 : this.slow > 0 ? 0.5 : 1;
    const ldt = dt * timeK;

    const toT = target.clone().sub(this.pos); toT.y = 0;
    const dist = toT.length();
    const want = Math.atan2(toT.x, toT.z);
    let moveSpeed = 0;
    const s = this.state;
    if (s === 'rise') {
      const k = Math.min(1, this.t / 1.4);
      this.rise = (1 - THREE.MathUtils.smootherstep(k, 0, 1)) * this.height * 1.05;
      if (this.t > 1.4) { this.rise = 0; this.setState('idle'); }
    } else if (s === 'idle' || s === 'chase') {
      this.atkCd -= ldt;
      if (targetValid) {
        this.turnTo(want, ldt * 3.2);
        if (this.type === 'caster') {
          if (dist > 13) moveSpeed = d.speed; else if (dist < 7) moveSpeed = -d.speed * 0.8;
          if (this.atkCd <= 0 && dist < 22) this.setState('cast');
        } else if (this.type === 'warden') {
          if (dist > 3.6) moveSpeed = d.speed;
          if (this.atkCd <= 0) this.pickWardenAttack(dist);
        } else {
          if (dist > d.reach * 0.8) moveSpeed = d.speed;
          if (this.atkCd <= 0 && dist < d.reach) this.setState('windup');
        }
      }
    } else if (s === 'windup') {
      this.turnTo(want, ldt * 2.5);
      if (this.t > 0.6 / Math.max(0.3, timeK)) this.setState('strike');
    } else if (s === 'strike') {
      if (this.t > 0.14 && !this.struck) {
        this.struck = true;
        const fwd = v3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
        const tip = this.pos.clone().addScaledVector(fwd, 1.5 * d.scale);
        sys.fx.play('dust', tip, { scale: 0.5 }); sys.audio.golemSwing(tip);
        if (this.sword) {
          // where the real blade tip is at the end of the cut: if it bites the ground, grit and sparks fly
          const bt = this.sword.group.localToWorld(this.sword.tipLocal.clone()), gy = sys.groundAt(bt.x, bt.z, bt.y + 1);
          if (bt.y < gy + 0.35 * d.scale) {
            const at = bt.clone().setY(gy + 0.02);
            sys.fx.play('dust', at, { scale: 0.7 * d.scale }); sys.fx.play('sparks', at, { scale: 0.5 * d.scale }); sys.fx.play('chips', at, { scale: 0.5 * d.scale });
            sys.fx.decal(at, UP, 0.5 * d.scale, 'scorch', 0x000000, 8); sys.fx.shake(0.12); sys.audio.golemStep(at, 0.5 * d.scale);
          }
        }
        if (targetValid && dist < d.reach && fwd.dot(toT.clone().normalize()) > 0.45) sys.onPlayerHit(d.dmg, this.pos, 5);
      }
      // step into the cut: weight transfers forward during the swing (lunge ~0.5 m)
      if (this.t < 0.22) { const fw = v3(Math.sin(this.yaw), 0, Math.cos(this.yaw)); this.pos.addScaledVector(fw, 2.4 * d.scale * dt); }
      if (this.t > 0.6) { this.struck = false; this.atkCd = 1.6 + Math.random() * 1.2; this.setState('chase'); }
    } else if (s === 'cast') {
      this.turnTo(want, ldt * 3);
      if (this.t > 0.15 && !this.charged) { this.charged = true; sys.fx.play('charge', this.handPos('R'), { scale: 0.8 }); }
      if (this.t > 0.85) { this.charged = false; sys.shootOrb(this.handPos('R'), target, 13, d.dmg, 0.6); this.atkCd = 2.2 + Math.random() * 1.5; this.setState('chase'); }
    } else if (s === 'flinch') {
      if (this.t > 0.35) this.setState('chase');
    } else if (s === 'stagger') {
      if (this.t > 3.4) { this.atkCd = 0.8; this.setState('chase'); }
    } else if (s === 'slam') this.updateSlam(ldt, dist, targetValid);
    else if (s === 'barrage') this.updateBarrage(ldt, target);
    else if (s === 'beam') this.updateBeam(ldt, target);

    // locomotion with separation from the other golems
    const fwd = v3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const desired = fwd.multiplyScalar(moveSpeed * timeK);
    for (const o of sys.list) {
      if (o === this || !o.alive()) continue;
      const dd = this.pos.clone().sub(o.pos).setY(0); const l = dd.length(), min = this.radius + o.radius + 0.4;
      if (l < min && l > 1e-3) desired.addScaledVector(dd.divideScalar(l), (min - l) * 4);
    }
    this.vel.x += (desired.x - this.vel.x) * Math.min(1, dt * 6);
    this.vel.z += (desired.z - this.vel.z) * Math.min(1, dt * 6);
    this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt;
    sys.pushOut(this.pos, this.radius, this.height);
    const gy = sys.groundAt(this.pos.x, this.pos.z, this.pos.y + 0.6);
    this.pos.y += (gy - this.pos.y) * Math.min(1, dt * 12);
    const sp = Math.hypot(this.vel.x, this.vel.z);
    this.walk += sp * dt * 2.4 / d.scale;
    if (sp > 0.3 && Math.floor(this.walk / Math.PI) !== this.lastStep) {
      this.lastStep = Math.floor(this.walk / Math.PI);
      // the planted foot: dust kicked up where it lands, a small settle in the hips, and the sound
      this.root.updateMatrixWorld(true);
      const foot = this.parts[this.lastStep % 2 ? 'footL' : 'footR'].mesh.getWorldPosition(v3());
      foot.y = this.pos.y + 0.05;
      sys.audio.golemStep(foot, d.scale);
      if (this.type === 'warden') sys.fx.shake(Math.min(0.08, 0.6 / (1 + foot.distanceTo(sys.camera.position))));
      // water underfoot: the sole slaps the layer out sideways (drops on ballistic arcs, ring waves,
      // spray on the ground), the legs are wetted up to the height the sheet climbs, and the sole
      // carries water on for a few steps, leaving prints that dry from their thin margins inward
      const wa = sys.fx.waterAt(foot.x, foot.z, this.pos.y);
      if (wa) {
        const r = sys.fx.waterStep(foot, wa, d.scale, this.yaw, sys.destruct && sys.destruct.water);
        this.wetH = this.wet > 0.35 ? Math.max(this.wetH || 0, r.hW) : r.hW; this.wet = 1;
        this.sole = 1;
        sys.audio.splash && sys.audio.splash(foot, Math.min(1.4, 0.35 + Math.log10(1 + r.E / 300) * 0.4));
        // the thrown drops come down again after their flight time t = 2 u cos(a) / g
        for (let k = 0; k < 2; k++) sys.after && sys.after(r.flight * (0.55 + 0.45 * Math.random()), () => sys.audio.drip && sys.audio.drip(foot));
      } else {
        // a wet sole binds the dust; each print takes about half the water left on it
        sys.fx.play('dust', foot, { scale: 0.22 * d.scale * (1 - 0.8 * (this.sole || 0)) });
        if (this.sole > 0.08) {
          sys.fx.wetPrint(foot.clone().setY(this.pos.y), UP, this.yaw, d.scale, 0.35 + 0.65 * this.sole);
          this.sole *= 0.5;
        } else this.sole = 0;
      }
    }

    this.pose(sp, ldt);
    this.machine(dt, sp);
    this.root.position.set(this.pos.x, this.pos.y - (this.rise || 0), this.pos.z);
    this.root.rotation.y = this.yaw;
    this.body.setNextKinematicTranslation({ x: this.pos.x, y: this.pos.y - (this.rise || 0) + this.height * 0.5, z: this.pos.z });
    this.core.rotation.y += dt * 2;
    if (this.sword) {
      // the blade's rune vein and pommel crystal beat with the core: lub-dub every 1.1 s
      const tau = U.uTime.value % 1.1, beat = Math.exp(-Math.pow(tau / 0.07, 2)) + 0.6 * Math.exp(-Math.pow((tau - 0.28) / 0.08, 2));
      const sg = this.sword.group; sg.updateMatrixWorld(true);
      const tip = sg.localToWorld(this.sword.tipLocal.clone()), base = sg.localToWorld(this.sword.baseLocal.clone());
      const sp = this._tip ? tip.distanceTo(this._tip) / Math.max(dt, 1e-4) : 0; this._tip = tip;
      this.sword.update(dt, beat, sp);
      if (!this.trail) this.trail = new SwordTrail(sys.scene, new THREE.Color(...d.rune));
      this.trail.push(base, tip, (this.state === 'strike' && this.t < 0.3) || (this.state === 'slam' && this.t > 1.05 && this.t < 1.4), dt);
    }
    this.coreX.update(dt, this.state === 'stagger' ? 0.4 : 1 + this.flash * 1.5 + Math.min(1, this.charge || 0));
    this.eyeMat.color.set(d.eye).multiplyScalar(this.state === 'stagger' ? 1.2 : 4 + this.flash * 6);
  }
  turnTo(want, k) {
    let dy = want - this.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.yaw += THREE.MathUtils.clamp(dy, -k, k);
  }
  handPos(side) { this.root.updateMatrixWorld(true); return this.parts['fist' + side].mesh.getWorldPosition(v3()); }

  // Procedural animation.
  // Gait phase comes from distance travelled (w += v*dt*2.4/scale), so stride length is fixed and the
  // feet do not skate at any speed. The hips follow the inverted-pendulum arc of walking: highest at
  // mid-stance (leg vertical), lowest at double support, and they drop and roll toward the swing side
  // (pelvic drop) while the torso counter-rotates against them.
  // Every joint is then driven toward its pose by a second-order spring-damper,
  //   x'' = w^2 (target - x) - 2 z w x'
  // so motions anticipate, overshoot and settle instead of snapping. Each limb class has its own
  // natural frequency w and damping ratio z: legs are stiff and nearly critically damped (planted feet),
  // arms and head are softer and under-damped so they trail the torso (follow-through / secondary motion).
  // Hits add angular velocity to the torso and head springs, scaled by impulse / inertia.
  pose(speed, dt) {
    const P = this.parts, w = this.walk, g = Math.min(1, speed / 1.5);
    const sw = Math.sin(w), cw = Math.cos(w);
    const T = this._tgt || (this._tgt = {});
    const L = (n, x = 0, y = 0, z = 0) => { const v = T[n] || (T[n] = [0, 0, 0]); v[0] = x; v[1] = y; v[2] = z; };
    // legs
    // combat stance: feet wider than the shoulders, knees flexed, centre of mass dropped - a lower
    // CoM over a wider base raises the tipping angle atan(b / 2h), which is what reads as "planted".
    // Knee flex q, hip flex -q/2, ankle -q/2 keeps the shin+thigh chain over the sole (zero net pitch).
    const q = 0.42 * (1 - 0.45 * g);
    L('thighL', -sw * 0.55 * g - q * 0.55, 0, 0.11); L('thighR', sw * 0.55 * g - q * 0.55, 0, -0.11);
    L('shinL', Math.max(0, Math.sin(w + 1.3)) * 0.9 * g + q); L('shinR', Math.max(0, Math.sin(w + 1.3 + Math.PI)) * 0.9 * g + q);
    L('footL', sw * 0.2 * g - q * 0.45, 0, -0.1); L('footR', -sw * 0.2 * g - q * 0.45, 0, 0.1);
    // vertical drop of a 2-link leg (0.5 + 0.44) flexed by q at the knee ~ L (1 - cos(q/2)) per link
    let hipY = P.hips.rest.y - 0.94 * (1 - Math.cos(q * 0.5)) * 1.6 + (Math.abs(cw) - 0.6) * 0.07 * g;
    const pelvis = sw * 0.06 * g;
    // hunched forward over the fists, arms held wide and a little forward (guard), elbows bent;
    // the head is pitched back against the lean so the eyes stay level and glare from under the brow
    let tx = 0.2 + 0.08 * g, ty = sw * 0.12 * g, tz = -pelvis * 0.8;
    let aL = [sw * 0.45 * g - 0.28, 0.1, 0.3], aR = [-sw * 0.45 * g - 0.28, -0.1, -0.3], fL = -0.75 - 0.15 * g * Math.max(0, sw), fR = -0.75 - 0.15 * g * Math.max(0, -sw), hx = -0.16;
    const s = this.state, t = this.t;
    if (s === 'rise') { tx = 0.5 * (1 - t / 1.4); aL = [-0.6, 0, 0.4]; aR = [-0.6, 0, -0.4]; }
    let hy = 0;
    if (s === 'idle') {
      // breathing-like core pulse plus a scanning gaze: the head leads, the torso follows a third of it
      const br = U.uTime.value * 1.1 + this.seed; tx = 0.03 + Math.sin(br) * 0.02; hipY += Math.sin(br) * 0.012;
      const tt = U.uTime.value * 0.23 + this.seed * 3;
      hy = 0.55 * Math.sin(tt) * Math.sin(tt * 0.53 + 1.7);
      ty = hy * 0.33 + Math.sin(br * 0.7) * 0.04;
      // the chest heaves with each beat: shoulders rise and roll out, fists flex
      aL[2] += Math.sin(br) * 0.05; aR[2] -= Math.sin(br) * 0.05; fL -= Math.sin(br) * 0.06; fR -= Math.sin(br) * 0.06;
    }
    // diagonal cut, high right to low left. Anticipation: the torso winds up (coils) and the blade is
    // cocked over the shoulder; the cut itself accelerates (k^2: torque applied over the swing) and
    // the springs carry the follow-through past the target before settling.
    if (s === 'windup') { const k = Math.min(1, t / 0.5); const e = k * k * (3 - 2 * k); aR = [-2.4 * e, 0.35 * e, -0.85 * e]; fR = -0.55 * e; ty = 0.62 * e; tx = -0.14 * e; aL = [0.3 * e - 0.2, 0, 0.5]; hipY -= 0.08 * e; hx = -0.16 + 0.1 * e; }
    if (s === 'strike') { const k0 = Math.min(1, t / 0.16), k = k0 * k0; aR = [-2.4 + 2.35 * k, 0.35 - 0.8 * k, -0.85 + 1.25 * k]; fR = -0.55 + 0.4 * k; ty = 0.62 - 1.25 * k; tx = -0.14 + 0.55 * k; aL = [0.45 * k, 0, 0.45]; hipY -= 0.08 + 0.08 * k; }
    if (s === 'cast') { const k = Math.min(1, t / 0.6); aR = [-1.5 * k, -0.4 * k, -0.2]; fR = -0.6; aL = [-0.4 * k, 0, 0.5 * k]; hx = -0.1 * k; }
    if (s === 'flinch') { const k = Math.max(0, 1 - t / 0.35); tx = -0.35 * k; hx = -0.3 * k; aL = [0.4 * k, 0, 0.6 * k]; aR = [0.4 * k, 0, -0.6 * k]; }
    if (s === 'stagger') { const k = Math.min(1, t / 0.4) * (t > 3 ? Math.max(0, 1 - (t - 3) / 0.4) : 1); tx = 0.7 * k; hx = 0.4 * k; aL = [0.3, 0, 0.3 + 0.2 * k]; aR = [0.3, 0, -0.3 - 0.2 * k]; hipY = P.hips.rest.y - 0.35 * k; L('thighL', -1.2 * k); L('thighR', -0.2 * k); L('shinL', 1.4 * k); L('shinR', 1.6 * k); }
    if (s === 'slam') {
      if (t < 1.1) { const k = Math.min(1, t / 0.9); const e = k * k * (3 - 2 * k); aL = [-2.9 * e, 0, 0.15]; aR = [-2.9 * e, 0, -0.15]; fL = fR = -0.5 * e; tx = -0.25 * e; hipY += 0.05 * e; }
      else { const k = Math.min(1, (t - 1.1) / 0.16); aL = [-2.9 + 2.3 * k, 0, 0.15]; aR = [-2.9 + 2.3 * k, 0, -0.15]; fL = fR = -0.5 + 0.3 * k; tx = -0.25 + 0.8 * k; hipY = P.hips.rest.y - 0.25 * k; }
    }
    if (s === 'barrage') { aR = [-2.2, 0, -0.2]; fR = -0.3; aL = [-0.6, 0, 0.4]; tx = -0.12; }
    if (s === 'beam') { hx = -0.15; tx = -0.1; aL = [-0.5, 0, 0.7]; aR = [-0.5, 0, -0.7]; }
    L('hips', 0, 0, pelvis);
    L('torso', tx, ty, tz); L('head', hx, s === 'idle' ? hy - ty : -ty * 0.5, -tz * 0.5);
    L('uarmL', ...aL); L('uarmR', ...aR); L('farmL', fL); L('farmR', fR);
    P.hips.grp.position.y += (hipY - P.hips.grp.position.y) * Math.min(1, dt * 16);
    // integrate the joint springs; sub-step so w*h stays below 0.35 (semi-implicit Euler is stable for w*h < 2)
    const sv = this._sv || (this._sv = {});
    for (const n in T) {
      const r = P[n].grp.rotation, tg = T[n], c = JOINT[n] || JOINT.def;
      const v = sv[n] || (sv[n] = [0, 0, 0]);
      const steps = Math.max(1, Math.ceil(dt * c[0] / 0.35)), h = dt / steps, w2 = c[0] * c[0], d2 = 2 * c[1] * c[0];
      for (let i = 0; i < steps; i++) {
        v[0] += (w2 * (tg[0] - r.x) - d2 * v[0]) * h; r.x += v[0] * h;
        v[1] += (w2 * (tg[1] - r.y) - d2 * v[1]) * h; r.y += v[1] * h;
        v[2] += (w2 * (tg[2] - r.z) - d2 * v[2]) * h; r.z += v[2] * h;
      }
    }
  }
  // Machine layer: the core hums (louder and higher while charging an attack), servos whine when the
  // joint springs are moving fast, and an idle golem settles its weight now and then with a creak and a
  // visible shift. Sound is driven by the same spring velocities that drive the animation, so what you
  // hear always matches what moves.
  machine(dt, speed) {
    const sys = this.sys, au = sys.audio, c = this.center();
    if (!this.hum) this.hum = au.sampleLoop && au.sampleLoop('golem_idle', c, 2.5 * this.def.scale);
    const busy = { windup: 1, cast: 1, beam: 1.3, barrage: 1, slam: 1.2 }[this.state] || 0;
    if (this.hum) this.hum.set((0.16 + 0.3 * busy) * Math.min(1.5, this.def.scale), Math.pow(this.def.scale, -0.5) * (1 + 0.25 * busy + 0.1 * Math.min(1, speed / 2)), c);
    let w = 0; const sv = this._sv;
    if (sv) for (const n of ['torso', 'uarmL', 'uarmR', 'farmL', 'farmR', 'head']) if (sv[n]) w += Math.abs(sv[n][0]) + Math.abs(sv[n][1]) + Math.abs(sv[n][2]);
    this.servoCd = (this.servoCd || 0) - dt;
    if (w > 4.5 && this.servoCd <= 0) { this.servoCd = 0.5; au.golemServo && au.golemServo(c, Math.min(1, (w - 4.5) / 10), this.def.scale); }
    if (this.charge > 0) {
      // tetanic tremor: random torque pulses at ~10 Hz on every arm and torso spring, with sparks at the elbows
      this.charge -= dt; this.trem = (this.trem || 0) - dt;
      if (this.trem <= 0 && sv) {
        this.trem = 0.1;
        for (const n of ['torso', 'uarmL', 'uarmR', 'farmL', 'farmR', 'head']) if (sv[n]) for (let k = 0; k < 3; k++) sv[n][k] += (Math.random() - 0.5) * 2.4;
        if (Math.random() < 0.5) { this.root.updateMatrixWorld(true); sys.fx.play('sparks', this.parts[Math.random() < 0.5 ? 'farmL' : 'farmR'].mesh.getWorldPosition(v3()), { scale: 0.35 }); au.zap && au.zap(c); }
      }
    }
    if (this.state === 'idle') {
      this.settleT = (this.settleT == null ? 3 + Math.random() * 5 : this.settleT) - dt;
      if (this.settleT <= 0) {
        this.settleT = 4 + Math.random() * 6;
        const side = Math.random() < 0.5 ? -1 : 1;
        this.recoil(v3(Math.cos(this.yaw) * side, 0, -Math.sin(this.yaw) * side), 1.6);
        au.golemCreak && au.golemCreak(c, this.def.scale);
      }
    }
  }
  silence() { if (this.hum) { this.hum.stop(); this.hum = null; } }
  // angular impulse from a hit: dL = r x J, divided by the body's moment of inertia (~ m r^2, m ~ scale^3)
  recoil(dirWorld, mag) {
    if (!this._sv) return;
    const c = Math.cos(-this.yaw), s = Math.sin(-this.yaw);
    const lx = dirWorld.x * c - dirWorld.z * s, lz = dirWorld.x * s + dirWorld.z * c; // into the golem's frame
    const I = Math.pow(this.def.scale, 3); // effective inertia about the hip pivot, normalised to a sentinel
    const a = Math.min(9, mag / I);
    const tor = this._sv.torso || (this._sv.torso = [0, 0, 0]), hd = this._sv.head || (this._sv.head = [0, 0, 0]);
    tor[0] += lz * a; tor[2] -= lx * a; tor[1] += (Math.random() - 0.5) * a * 0.4;
    hd[0] += lz * a * 0.6; hd[2] -= lx * a * 0.5;
  }
  shock(dir, mag) {
    this.recoil(dir, mag * 1.4);
    if (this.type !== 'warden') this.vel.addScaledVector(dir, Math.min(6, mag * 0.35));
  }

  // ---------------------------------------------------------------- Warden moves
  pickWardenAttack(dist) {
    const f = this.hp / this.maxHp, sys = this.sys;
    if (this.summoned < 1 && f < 0.66 || this.summoned < 2 && f < 0.33) { this.summoned++; sys.summonAround(this, 2); this.atkCd = 2; return; }
    this.phase = f < 0.6 ? 2 : 1;
    const r = Math.random();
    if (dist < 7 && r < 0.6) this.setState('slam');
    else if (this.phase === 2 && r < 0.75) this.setState('beam');
    else this.setState('barrage');
    sys.audio.golemRoar(this.center(), 1);
  }
  updateSlam(dt, dist, valid) {
    if (this.t > 1.26 && !this.struck) {
      this.struck = true;
      const sys = this.sys, fwd = v3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      const p = this.pos.clone().addScaledVector(fwd, 2.2);
      p.y = sys.groundAt(p.x, p.z, p.y + 1) + 0.05;
      sys.fx.play('ring', p, { scale: 1.3 }); sys.fx.play('dust', p, { scale: 2 }); sys.fx.play('chips', p, { scale: 2 }); sys.fx.play('flash', p.clone().setY(p.y + 0.5), { scale: 0.8 });
      this.sys.after(0.12, () => sys.fx.play('ring', p, { scale: 2.0 }));
      sys.fx.decal(p, UP, 6, 'arcane', 0xb070ff, 14);
      sys.fx.light(p.clone().setY(p.y + 1), 0xb070ff, 200, 0.9, 0.2);
      sys.fx.shake(1.0); sys.audio.explosion(p, 1.2);
      sys.destruct.explode(p, { radius: 5, power: 9, element: 'void' });
      const toP = sys.target.clone().sub(p).setY(0).length();
      if (valid && toP < 6.5 && !sys.targetAirborne()) sys.onPlayerHit(26, p, 9);
      else if (valid && toP < 6.5) sys.onBanner && sys.onBanner('', 'Jumped the shockwave!');
    }
    if (this.t > 2.1) { this.struck = false; this.atkCd = 1.6; this.setState('chase'); }
  }
  updateBarrage(dt, target) {
    const n = this.phase === 2 ? 7 : 5;
    this.shots = this.shots || 0;
    if (this.t > 0.8 + this.shots * 0.18 && this.shots < n) {
      this.shots++;
      const h = this.handPos('R');
      const aim = target.clone().add(v3((Math.random() - 0.5) * 3, 0.9, (Math.random() - 0.5) * 3));
      this.sys.shootOrb(h, aim, 11 + this.shots, 10, 1.4, 'void');
    }
    if (this.t > 0.8 + n * 0.18 + 0.6) { this.shots = 0; this.atkCd = 2.2; this.setState('chase'); }
  }
  updateBeam(dt, target) {
    const sys = this.sys;
    if (!this.beamYaw0) { this.beamYaw0 = this.yaw; }
    const head = this.parts.head.mesh.getWorldPosition(v3());
    if (this.t < 0.9) { // charge
      this.eyeMat.color.multiplyScalar(1);
      if (!this.charged) { this.charged = true; sys.fx.play('charge', head, { scale: 1.5 }); sys.audio.arcaneCharge(head); }
    } else if (this.t < 3.6) {
      const k = (this.t - 0.9) / 2.7;
      const yaw = this.beamYaw0 - 1.0 + 2.0 * k;
      const dir = v3(Math.sin(yaw), -0.16, Math.cos(yaw)).normalize();
      sys.beam(head, dir, 26, dt);
    } else { this.charged = false; this.beamYaw0 = 0; sys.beamOff(); this.atkCd = 2; this.setState('chase'); }
  }
}

export class Enemies {
  constructor(o) {
    Object.assign(this, o); // scene, ph, fx, destruct, audio, T, world, groundAt, groupBody, camera
    this.list = []; this.orbs = []; this.timers = [];
    this.active = false; this.wave = 0; this.waveT = 0; this.target = v3(); this.targetOk = false;
    this.barLayer = document.getElementById('ebars');
    this.nums = []; this.numIdx = 0;
    for (let i = 0; i < 28; i++) { const d = document.createElement('div'); d.className = 'dmg'; this.barLayer.appendChild(d); this.nums.push({ el: d, life: 0, pos: v3(), vx: 0 }); }
    // the Warden's eye beam
    this.beamMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 1, 12, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2),
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
        uniforms: { uT: U.uTime },
        vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }',
        fragmentShader: `uniform float uT; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
          void main(){ float f = abs(dot(vN, vV)); float core = pow(f, 3.0); float flick = 0.8 + 0.2*sin(uT*60.0 + vUv.y*40.0);
            vec3 c = mix(vec3(1.6,0.4,2.6), vec3(3.5,3.0,3.8), core) * (0.35 + core) * flick; gl_FragColor = vec4(c, 1.0); }`,
      }));
    this.beamMesh.visible = false; this.beamMesh.frustumCulled = false;
    this.scene.add(this.beamMesh);
    this.buildAltar();
  }

  buildAltar() {
    // octagonal rune pedestal at the heart of the stone circle with a floating crystal
    const P = [];
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; P.push({ n: v3(Math.cos(a), 0.12, Math.sin(a)).normalize(), d: 0.42, outer: true }); }
    P.push({ n: v3(0, 1, 0), d: 0.5, outer: true }, { n: v3(0, -1, 0), d: 0.5, outer: true });
    const mat = blockMaterial(this.T.concrete, 'rune', { tint: [0.34, 0.35, 0.4], inner: [1, 1, 1], texScale: 1 });
    const ped = new THREE.Mesh(partGeo(P), mat);
    const gy = this.groundAt(ARENA.x, ARENA.z, 2);
    ped.position.set(ARENA.x, gy + 0.48, ARENA.z); ped.castShadow = ped.receiveShadow = true;
    this.scene.add(ped);
    this.crystalX = makeCrystal({ color: new THREE.Color(0.3, 1.6, 2.4), size: 0.3, stretch: 1.55, omega: 7 });
    this.crystal = this.crystalX.group;
    this.crystal.position.set(ARENA.x, gy + 1.55, ARENA.z);
    this.scene.add(this.crystal);
    this.altarY = gy;
    this.world.colliders.push({ min: v3(ARENA.x - 0.45, gy - 0.1, ARENA.z - 0.45), max: v3(ARENA.x + 0.45, gy + 0.98, ARENA.z + 0.45) });
    this.ph.box([ARENA.x - 0.42, gy - 0.1, ARENA.z - 0.42], [ARENA.x + 0.42, gy + 0.98, ARENA.z + 0.42]);
    this.world.interactables.push({ mesh: ped, type: 'altar', label: () => (this.active ? 'The Trial is under way' : this.won ? 'Face the Trial again' : 'Begin the Trial of Aldermere') });
    this.world.interactables.push({ mesh: this.crystalX.hit, type: 'altar', label: () => (this.active ? 'The Trial is under way' : this.won ? 'Face the Trial again' : 'Begin the Trial of Aldermere') });
  }

  after(t, fn) { this.timers.push({ t, fn }); }
  startTrial() {
    if (this.active) return false;
    this.clear();
    this.active = true; this.wave = 0; this.waveT = 2.5; this.won = false; this.startTime = U.uTime.value;
    this.fx.play('reform', this.crystal.position.clone(), { scale: 1.5 }); this.fx.play('ring', this.crystal.position.clone().setY(this.altarY + 0.05), { scale: 1 });
    this.audio.trialHorn && this.audio.trialHorn();
    this.onBanner && this.onBanner('The Trial of Aldermere', 'The circle wakes…');
    return true;
  }
  clear() {
    for (const D of this.dropped || []) this.scene.remove(D.g);
    this.dropped = [];
    for (const e of this.list) if (e.trail) { e.trail.dispose(this.scene); e.trail = null; }
    for (const e of this.list) if (e.alive()) { e.silence(); this.ph.handles.delete(e.collider.handle); this.ph.world.removeRigidBody(e.body); this.scene.remove(e.root); e.bar.remove(); }
    this.list.length = 0;
    for (const o of this.orbs) this.endOrb(o);
    this.orbs.length = 0; this.timers.length = 0;
    this.beamOff();
    this.active = false; this.boss = null;
    this.onBoss && this.onBoss(null);
  }
  spawnRing(type, n, r0 = 7) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, r = r0 + Math.random() * 2;
      const x = ARENA.x + Math.cos(a) * r, z = ARENA.z + Math.sin(a) * r;
      this.after(i * 0.45, () => this.list.push(new Golem(this, type, v3(x, this.groundAt(x, z, 3), z))));
    }
  }
  summonAround(w, n) {
    for (let i = 0; i < n; i++) {
      const a = w.yaw + (i ? 1.6 : -1.6), x = w.pos.x + Math.sin(a) * 3.5, z = w.pos.z + Math.cos(a) * 3.5;
      this.after(0.3 + i * 0.4, () => this.list.push(new Golem(this, 'sentinel', v3(x, this.groundAt(x, z, w.pos.y + 2), z))));
    }
    this.onBanner && this.onBanner('', 'The Warden calls its guard');
  }
  nextWave() {
    this.wave++;
    if (this.wave === 1) { this.onBanner('Wave I', 'Sentinels rise'); this.spawnRing('sentinel', 3); }
    else if (this.wave === 2) { this.onBanner('Wave II', 'Sentinels and Ember Acolytes'); this.spawnRing('sentinel', 3); this.spawnRing('caster', 2, 11); }
    else if (this.wave === 3) {
      this.onBanner('The Warden of Aldermere', 'Break its armour, break its posture');
      this.audio.golemRoar(ARENA, 1.5);
      this.after(1.2, () => { const w = new Golem(this, 'warden', v3(ARENA.x, this.groundAt(ARENA.x, ARENA.z + 6, 3), ARENA.z + 6)); this.list.push(w); this.boss = w; this.onBoss && this.onBoss(w); });
    } else {
      this.active = false; this.won = true;
      const secs = U.uTime.value - this.startTime;
      this.onVictory && this.onVictory(secs);
    }
  }

  // projectiles thrown by golems
  shootOrb(from, target, speed, dmg, homing, kind = 'ember') {
    const dir = target.clone().sub(from).normalize();
    const o = { pos: from.clone(), vel: dir.multiplyScalar(speed), dmg, homing, life: 0, sys: [this.fx.play('eOrb', from, { scale: kind === 'void' ? 1.2 : 1 }), this.fx.play('eTrail', from)] };
    const col = kind === 'void' ? [[2.2, 0.6, 3.4], [1.6, 0.5, 2.6]] : [[3.2, 1.1, 0.25], [2.6, 1.0, 0.25]];
    o.sys[0].startColor = new ConstantColor(new Vector4(...col[0], 1)); o.sys[1].startColor = new ConstantColor(new Vector4(...col[1], 1));
    this.orbs.push(o);
    this.audio.cast(kind === 'void' ? 'void' : 'fire');
  }
  endOrb(o) { for (const s of o.sys) s.endEmit(); }
  beam(from, dir, len, dt) {
    const hit = this.ph.raycast(from, dir, len, true);
    const L = hit ? hit.toi : len;
    const m = this.beamMesh; m.visible = true;
    m.position.copy(from); m.lookAt(from.clone().add(dir)); m.scale.set(1, 1, L);
    const end = from.clone().addScaledVector(dir, L);
    if (Math.random() < dt * 20) { this.fx.play('sparks', end, { scale: 0.4 }); }
    if (Math.random() < dt * 6) this.fx.decal(end, hit ? hit.normal : UP, 1.2, 'scorch', 0xc080ff, 6);
    this.destruct.explode(end, { radius: 1.0, power: 3, element: 'void' });
    // player inside the beam?
    if (this.targetOk) {
      const c = this.target.clone().setY(this.target.y + 1);
      const t = THREE.MathUtils.clamp(c.clone().sub(from).dot(dir), 0, L);
      if (from.clone().addScaledVector(dir, t).distanceTo(c) < 0.75) { this.beamDmg = (this.beamDmg || 0) + 38 * dt; if (this.beamDmg > 4) { this.onPlayerHit(this.beamDmg, end, 1); this.beamDmg = 0; } }
    }
    this.audio.beamHum && this.audio.beamHum(true);
  }
  beamOff() { this.beamMesh.visible = false; this.audio.beamHum && this.audio.beamHum(false); }

  // ---------------------------------------------------------------- hooks from spells
  blast(center, radius, dmg, element, skip) {
    for (const e of this.list) {
      if (!e.alive() || e === skip) continue;
      const d = e.center().distanceTo(center) - e.radius;
      if (d > radius) continue;
      e.hurt(dmg * (1 - 0.55 * Math.max(0, d) / radius), element, center);
    }
  }
  pull(center, radius, strength, dt) {
    for (const e of this.list) {
      if (!e.alive() || e.type === 'warden') continue;
      const d = center.clone().sub(e.pos).setY(0); const l = d.length();
      if (l > radius || l < 0.3) continue;
      e.vel.addScaledVector(d.normalize(), strength * dt * 0.6);
    }
  }
  nearest(p, maxD, exclude) {
    let best = null, bd = maxD;
    for (const e of this.list) { if (!e.alive() || e.state === 'rise' || exclude.has(e)) continue; const d = e.center().distanceTo(p); if (d < bd) { bd = d; best = e; } }
    return best;
  }
  pushOut(p, r, h) {
    for (const c of this.world.circles) {
      if (c.live || c.y1 <= p.y + 0.5 || c.y0 >= p.y + h) continue;
      const dx = p.x - c.x, dz = p.z - c.z, rr = r + c.r, d2 = dx * dx + dz * dz;
      if (d2 >= rr * rr || d2 < 1e-8) continue;
      const d = Math.sqrt(d2), k = (rr - d) / d; p.x += dx * k; p.z += dz * k;
    }
    for (const c of this.world.colliders) {
      if (c.dynamic || c.barrier) continue;
      if (c.max.y <= p.y + 0.5 || c.min.y >= p.y + h) continue;
      const cx = THREE.MathUtils.clamp(p.x, c.min.x, c.max.x), cz = THREE.MathUtils.clamp(p.z, c.min.z, c.max.z);
      const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
      if (d2 >= r * r || d2 < 1e-8) continue;
      const d = Math.sqrt(d2), k = (r - d) / d; p.x += dx * k; p.z += dz * k;
    }
  }

  popDamage(e, dmg, element, crit, tick) {
    if (!tick) this.onDamage && this.onDamage(dmg, crit);
    if (dmg < 0.5) return;
    // merge rapid ticks (burn, beam chains) on the same target into one rising number
    const now = U.uTime.value;
    if (e._num && e._num.life > 0.55 && now - e._numT < 0.25 && !crit) { e._num.val += dmg; e._num.el.textContent = Math.round(e._num.val); e._numT = now; return; }
    const n = this.nums[this.numIdx++ % this.nums.length];
    n.life = 1; n.val = dmg; n.crit = crit; e._num = n; e._numT = now;
    n.pos.copy(e.center()).setY(e.pos.y + e.height * (0.75 + Math.random() * 0.2));
    n.vx = (Math.random() - 0.5) * 1.6; n.vy = 2.2 + Math.random();
    n.el.className = 'dmg ' + (element || '') + (crit ? ' crit' : '');
    n.el.textContent = Math.round(dmg);
    n.el.style.display = 'block';
  }
  updateNumbers(dt) {
    const cam = this.camera, p = v3();
    for (const n of this.nums) {
      if (n.life <= 0) continue;
      n.life -= dt * 1.05;
      if (n.life <= 0) { n.el.style.display = 'none'; continue; }
      n.vy -= dt * 3.2; n.pos.y += n.vy * dt; n.pos.x += n.vx * dt * 0.4;
      p.copy(n.pos).project(cam);
      if (p.z > 1) { n.el.style.opacity = 0; continue; }
      const t = 1 - n.life, pop = t < 0.12 ? 0.6 + t / 0.12 * (n.crit ? 0.9 : 0.6) : (n.crit ? 1.5 : 1.2) - Math.min(1, (t - 0.12) * 3) * (n.crit ? 0.4 : 0.25);
      n.el.style.opacity = Math.min(1, n.life * 3).toFixed(2);
      n.el.style.transform = `translate(${((p.x * 0.5 + 0.5) * innerWidth).toFixed(1)}px, ${((-p.y * 0.5 + 0.5) * innerHeight).toFixed(1)}px) translate(-50%, -50%) scale(${pop.toFixed(3)})`;
    }
  }
  update(dt, target, targetOk, airborne) {
    this.target.copy(target); this.targetOk = targetOk; this.targetAirborne = () => airborne;
    this.crystal.rotation.y += dt * (this.active ? 2.5 : 0.6);
    this.crystal.position.y = this.altarY + 1.55 + Math.sin(U.uTime.value * 1.4) * 0.06;
    for (const D of this.dropped || []) {
      if (D.rest) continue;
      D.t += dt; D.v.y -= 9.81 * dt; D.g.position.addScaledVector(D.v, dt);
      D.g.rotation.x += D.w.x * dt; D.g.rotation.y += D.w.y * dt; D.g.rotation.z += D.w.z * dt;
      const gy = this.groundAt(D.g.position.x, D.g.position.z, D.g.position.y + 1);
      if (D.g.position.y <= gy + 0.05 * D.scale) {
        // lands flat on its broad side (the stable orientation for a long thin body), with a clang
        D.rest = true; D.g.position.y = gy + 0.03 * D.scale;
        D.g.rotation.set(0, D.g.rotation.y, Math.PI / 2);
        this.fx.play('dust', D.g.position.clone(), { scale: 0.5 * D.scale }); this.fx.play('sparks', D.g.position.clone(), { scale: 0.3 });
        this.audio.golemStep && this.audio.golemStep(D.g.position.clone(), 0.35);
      }
    }
    this.crystalX.update(dt, this.active ? 1.5 + Math.sin(U.uTime.value * 6) * 0.3 : 1);
    for (let i = this.timers.length - 1; i >= 0; i--) { const t = this.timers[i]; t.t -= dt; if (t.t <= 0) { this.timers.splice(i, 1); t.fn(); } }
    for (const e of this.list) if (e.alive()) e.update(dt, target, targetOk);
    // ground fire contact, resolved by material (see burnK above)
    if (this.fireField) for (const e of this.list) {
      if (!e.alive() || e.state === 'rise') continue;
      const I = this.fireField.fireAt(e.pos);
      if (I > 0.15) {
        if ((e.def.burnK ?? 1) > 0) e.burn = Math.max(e.burn, 1.2);
        else if (e.type === 'caster') e.hp = Math.min(e.maxHp, e.hp + 6 * I * dt);
        e.scorch = Math.max(e.scorch || 0, I);
      }
      e.scorch = Math.max(0, (e.scorch || 0) - dt * 0.15);
      // burning grease drips from the joints and lights the grass it walks through
      if (e.burn > 0 && Math.random() < dt * 0.6) this.fireField.addFire(e.pos.clone(), 1.1);
    }
    // feed up to four golems to the grass shader so the meadow parts around their legs
    const M = U.uMovers.value; let mi = 0;
    for (const e of this.list) { if (mi >= 4) break; if (!e.alive() || e.state === 'rise') continue; M[mi++].set(e.pos.x, e.pos.z, 0.9 * e.def.scale, 0); }
    for (; mi < 4; mi++) M[mi].z = 0;
    for (let i = this.list.length - 1; i >= 0; i--) if (!this.list[i].alive()) { if (this.list[i] === this.boss) { this.onBoss && this.onBoss(null); this.boss = null; this.beamOff(); } this.list.splice(i, 1); }
    if (this.active) {
      if (this.list.length === 0 && this.timers.length === 0) {
        this.waveT -= dt;
        if (this.waveT <= 0) { this.waveT = 3.5; this.nextWave(); }
      }
    }
    // golem orbs
    const tc = target.clone().setY(target.y + 1.1);
    for (let i = this.orbs.length - 1; i >= 0; i--) {
      const o = this.orbs[i];
      o.life += dt;
      if (targetOk && o.homing > 0) { const want = tc.clone().sub(o.pos).normalize().multiplyScalar(o.vel.length()); o.vel.lerp(want, Math.min(1, o.homing * dt)); }
      const step = o.vel.clone().multiplyScalar(dt), len = step.length();
      const hit = this.ph.raycast(o.pos, step.clone().divideScalar(len), len, true);
      let boom = null;
      if (targetOk && o.pos.distanceTo(tc) < 0.8) { boom = o.pos.clone(); this.onPlayerHit(o.dmg, o.pos, 3); }
      else if (hit) boom = hit.point;
      else if (o.life > 5) boom = o.pos.clone();
      if (boom) {
        this.endOrb(o); this.orbs.splice(i, 1);
        this.fx.play('flash', boom, { scale: 0.45 }); this.fx.play('embers', boom, { scale: 0.35 });
        this.audio.explosion(boom, 0.35);
        this.destruct.explode(boom, { radius: 1.4, power: 4, element: 'fire' });
        continue;
      }
      o.pos.add(step);
      for (const s of o.sys) { s.emitter.position.copy(o.pos); s.emitter.updateMatrixWorld(true); }
    }
    this.updateNumbers(dt);
    // floating health bars
    const cam = this.camera;
    for (const e of this.list) {
      if (e.type === 'warden' || !e.alive()) continue;
      const p = e.pos.clone().setY(e.pos.y + e.height + 0.35 - (e.rise || 0));
      const dist = p.distanceTo(cam.position);
      p.project(cam);
      const show = p.z < 1 && dist < 32 && e.hp < e.maxHp;
      e.bar.style.display = show ? 'block' : 'none';
      if (show) {
        e.bar.style.transform = `translate(${(p.x * 0.5 + 0.5) * innerWidth}px, ${(-p.y * 0.5 + 0.5) * innerHeight}px) translate(-50%, -50%) scale(${THREE.MathUtils.clamp(9 / dist, 0.5, 1.2)})`;
        const f = Math.max(0, e.hp / e.maxHp);
        e.barGhT -= dt; if (e.barGhT <= 0) e.barGh = Math.max(f, e.barGh - dt * 0.8); if (e.barGh < f) e.barGh = f;
        const w = e.bar.firstChild; w.children[1].style.width = (f * 100).toFixed(1) + '%'; w.children[0].style.width = (e.barGh * 100).toFixed(1) + '%';
        const k = (e.burn > 0 ? ' burn' : '') + (e.frost > 0.15 ? ' frost' : '') + (e.stun > 0 ? ' stun' : '');
        if (k !== e.barK) { e.barK = k; e.bar.className = 'ebar ' + e.type + k; }
      }
    }
  }
}

// read-only access for the Golem Codex (src/codex.js): same rig table, types and joint springs as the game
export { BODY, TYPES, JOINT, TAPER, hewn, chamfer, partGeo };

// a display-only golem for the Codex: same geometry, materials and proportions as the fighters
export function golemModel(T, type, perPart) {
  const g = Object.create(Golem.prototype);
  g.type = type; g.def = TYPES[type]; g.seed = 0; g.parts = {};
  g.buildModel(T, perPart);
  return g;
}
export { TYPES as GOLEM_TYPES, blackbody };
