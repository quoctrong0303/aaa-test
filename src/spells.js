// Four elemental spells. Each one is a choreographed sequence of quarks particle systems,
// flash lights, lightning ribbons, ground decals, camera shake, positional audio and real
// Rapier forces that fracture the destructible blocks.
import * as THREE from 'three';
import { ConstantColor, Vector4 } from 'three.quarks';
import { POOL } from './world.js';
import { U } from './materials.js';

const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = v3(0, 1, 0), DOWN = v3(0, -1, 0);

export const SPELLS = [
  { id: 'fire', name: 'Ember Comet', short: 'Comet', color: '#ff8a3a', hand: [2.6, 1.1, 0.3], cd: 0.85, blurb: 'A blazing comet that bursts into fire on impact.' },
  { id: 'storm', name: 'Storm Lance', short: 'Lance', color: '#8fb8ff', hand: [1, 1.5, 4], cd: 1.5, blurb: 'Calls lightning down on the target; it arcs to nearby stones.' },
  { id: 'void', name: 'Void Nova', short: 'Nova', color: '#c27bff', hand: [2, 0.5, 3.2], cd: 4.0, blurb: 'A slow orb that drags everything in, then detonates.' },
  { id: 'frost', name: 'Glacial Spikes', short: 'Spikes', color: '#9fe8ff', hand: [0.8, 1.6, 2.2], cd: 2.0, blurb: 'A line of ice spikes erupts from the ground towards the target.' },
];

export class Spells {
  constructor(o) {
    Object.assign(this, o); // scene, camera, fx, ph, destruct, audio, water, game, world, flight
    this.sel = 0;
    this.cool = SPELLS.map(() => 0);
    this.lock = 0;
    this.projectiles = [];
    this.timers = [];
    this.spikes = [];
    this.vortex = [];
    this.waves = []; this.shockIdx = 0; this.fires = [];
    this.onSelect = null;
    // glowing mote in the hand, parented to the camera so it rides with the view
    this.hand = this.fx.play('handGlow', v3());
    this.camera.add(this.hand.emitter);
    this.hand.emitter.position.set(0.3, -0.25, -0.62);
    this.handLight = new THREE.PointLight(0xff8a3a, 0, 3.2, 2);
    this.camera.add(this.handLight); this.handLight.position.copy(this.hand.emitter.position);
    this.recolorHand();
  }

  recolorHand() {
    const s = SPELLS[this.sel];
    this.hand.startColor = new ConstantColor(new Vector4(...s.hand, 1));
    this.handLight.color.set(s.color);
  }
  select(i) {
    i = (i + SPELLS.length) % SPELLS.length;
    if (i === this.sel) return;
    this.sel = i; this.recolorHand();
    this.audio.click();
    this.onSelect && this.onSelect(i);
  }

  handPos() {
    if (this.flight && this.flight.active) return this.flight.pos.clone().addScaledVector(this.flight.dir, 1.2);
    const ch = this.charHand && this.charHand();
    if (ch) return ch;
    return this.hand.emitter.getWorldPosition(v3());
  }
  forward() { return v3(0, 0, -1).applyQuaternion(this.camera.quaternion); }
  groundFn(x, z) { return this.flight && this.flight.active ? this.flight.floorAt(x, z) - 1.8 : -1e9; }

  // what the crosshair points at: block, wall, floor, water or open air
  aim() {
    const o = this.camera.getWorldPosition(v3()), d = this.forward();
    const flying = this.flight && this.flight.active;
    const maxD = flying ? 320 : 90;
    if (flying) o.addScaledVector(d, Math.max(0, this.camera.position.distanceTo(this.flight.pos) + 1));
    const hit = this.ph.raycast(o, d, maxD);
    let dist = hit ? hit.toi : maxD;
    let res = hit ? { point: hit.point, normal: hit.normal, owner: hit.owner, water: false } : null;
    const wl = this.water.level;
    if (d.y < -0.01) {
      const t = (wl - o.y) / d.y;
      const p = o.clone().addScaledVector(d, t);
      if (t > 0 && t < dist && p.x > POOL.x0 && p.x < POOL.x1 && p.z > POOL.z0 && p.z < POOL.z1) { res = { point: p, normal: UP.clone(), owner: null, water: true }; dist = t; }
    }
    if (!res && flying) {
      for (let t = 2; t < maxD; t += 2) {
        const p = o.clone().addScaledVector(d, t);
        if (p.y < this.groundFn(p.x, p.z)) { res = { point: p, normal: UP.clone(), owner: null, water: false }; break; }
      }
    }
    if (!res) res = { point: o.clone().addScaledVector(d, maxD), normal: d.clone().negate(), owner: null, water: false, air: true };
    return res;
  }

  canCast() { return this.lock <= 0 && this.cool[this.sel] <= 0; }
  cast() {
    if (!this.canCast()) return false;
    const s = SPELLS[this.sel];
    this.cool[this.sel] = s.cd; this.lock = 0.22;
    this.audio.cast(s.id);
    this.kick = 1;
    if (s.id === 'fire') this.castFire();
    else if (s.id === 'storm') this.castStorm();
    else if (s.id === 'void') this.castVoid();
    else this.castFrost();
    return true;
  }
  after(t, fn) { this.timers.push({ t, fn }); }

  // ------------------------------------------------------------ shared impact helpers
  shakeAt(p, amt) {
    const d = p.distanceTo(this.camera.getWorldPosition(v3()));
    this.fx.shake(amt / (1 + d * d * 0.004));
  }
  // A pressure front leaving the blast at finite speed: every body, golem, the player, the grass
  // and the pool react only when the ring reaches them, with energy falling off with distance.
  shockwave(c, power, radius) {
    this.waves.push({ c: c.clone(), t: 0, r: 0, power, radius, speed: 38, hit: new Set(), player: false, pool: false });
    U.uShock.value[this.shockIdx++ % 4].set(c.x, c.z, U.uTime.value, Math.min(1.8, power / 9));
    this.onHitStop && this.onHitStop(Math.min(0.11, 0.025 + power * 0.005));
  }
  updateWaves(dt) {
    const cam = this.camera.getWorldPosition(v3());
    for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i], r0 = w.r;
      w.t += dt; w.r = w.t * w.speed;
      if (r0 > w.radius) { this.waves.splice(i, 1); continue; }
      const E = (d) => w.power / (1 + d * d * 0.06);
      this.ph.overlapSphere(w.c, w.r, (o) => {
        if (!o.body || w.hit.has(o)) return;
        w.hit.add(o);
        const t = o.body.translation(), d = v3(t.x - w.c.x, t.y - w.c.y, t.z - w.c.z), l = d.length();
        if (l < 1.2) return; // the blast itself already handled the core
        d.divideScalar(l); d.y = Math.max(d.y, 0) + 0.3; d.normalize();
        const m = o.mass || o.body.mass(), imp = E(l) * m * 0.35;
        o.body.applyImpulse({ x: d.x * imp, y: d.y * imp, z: d.z * imp }, true);
      });
      if (this.enemies) for (const e of this.enemies.list) {
        if (!e.alive() || w.hit.has(e)) continue;
        const d = v3(e.pos.x - w.c.x, 0, e.pos.z - w.c.z), l = d.length();
        if (l > w.r) continue;
        w.hit.add(e); if (l > 0.5 && e.shock) e.shock(d.divideScalar(l), E(l));
      }
      const dp = v3(cam.x - w.c.x, 0, cam.z - w.c.z), lp = dp.length();
      if (!w.player && lp <= w.r) {
        w.player = true;
        if (lp > 0.8) { this.onPlayerShock && this.onPlayerShock(dp.divideScalar(lp), E(lp)); this.fx.shake(Math.min(0.5, E(lp) * 0.05)); }
      }
      if (!w.pool) {
        const px = THREE.MathUtils.clamp(w.c.x, POOL.x0, POOL.x1), pz = THREE.MathUtils.clamp(w.c.z, POOL.z0, POOL.z1);
        const lw = Math.hypot(px - w.c.x, pz - w.c.z);
        if (lw <= w.r && lw < w.radius && w.c.y < this.water.level + 4) { w.pool = true; this.water.addRipple(px, pz, Math.min(0.14, E(lw) * 0.012)); }
      }
    }
  }
  // ---------------------------------------------------------------- ground fires
  // A comet leaves burning fuel. Fuel load per square metre comes from the meadow map: dense dry
  // grass burns long and hot, bare soil briefly, tile almost not at all. Each patch consumes its fuel
  // at a rate proportional to what is left (dF/dt = -F/tau, so intensity decays exponentially), and
  // while it is still strong it can ignite the next cell. Spread follows a simplified Rothermel model:
  // the chance per second scales with the neighbour's fuel and with the wind, (1 + 2.5 cos theta) for
  // a cell at angle theta from the wind, so fire runs downwind and barely creeps upwind.
  fuelAt(x, z) {
    const m = this.world.meadowAt ? this.world.meadowAt(x, z) : [0, 0, 1, 0];
    return THREE.MathUtils.clamp(m[0] * (0.55 + 0.45 * m[1]) * (1 - 0.8 * m[2]), 0.04, 1);
  }
  addFire(p, r, fuel = this.fuelAt(p.x, p.z), gen = 0) {
    if (this.fires.length >= 14 || fuel < 0.12) return null;
    for (const f of this.fires) if (f.p.distanceTo(p) < f.r * 0.8) { f.F = Math.max(f.F, fuel); return f; }
    const f = { p: p.clone(), r, F: fuel, F0: fuel, tau: 2.5 + fuel * 5.5, t: 0, gen, lit: 0 };
    f.light = this.fx.light(p.clone().setY(p.y + 0.6), 0xff7a2a, 0, 99, 0.45, null, 7);
    this.fires.push(f);
    return f;
  }
  fireAt(p) {
    let I = 0;
    for (const f of this.fires) { const d = Math.hypot(p.x - f.p.x, p.z - f.p.z); if (d < f.r && Math.abs(p.y - f.p.y) < 1.6) I = Math.max(I, f.F * (1 - d / f.r * 0.5)); }
    return I;
  }
  updateFires(dt) {
    const wind = this.wind || (this.wind = new THREE.Vector3(1, 0, 0.35).normalize());
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i];
      f.t += dt; f.F -= (f.F / f.tau) * dt;
      const I = f.F;
      if (f.light) f.light.peak = Math.min(1, f.t * 3) * I * 14;
      if (I < 0.06) { if (f.light) f.light.t = f.light.dur; this.fires.splice(i, 1); continue; }
      // flame licks: count proportional to burning area x intensity
      f.lit -= dt;
      if (f.lit <= 0) {
        f.lit = 0.22 / (0.4 + I);
        const a = Math.random() * 6.283, rr = Math.sqrt(Math.random()) * f.r;
        this.fx.play('burn', v3(f.p.x + Math.cos(a) * rr, f.p.y + 0.15, f.p.z + Math.sin(a) * rr), { scale: 0.6 + I * 0.9 });
        if (Math.random() < 0.15 * I) this.fx.play('embers', f.p.clone().setY(f.p.y + 0.3), { scale: 0.4 });
      }
      if (f.gen < 4 && I > 0.35 && Math.random() < dt * 0.9 * I) {
        const a = Math.random() * 6.283, dir = v3(Math.cos(a), 0, Math.sin(a));
        const np = f.p.clone().addScaledVector(dir, f.r * 1.5);
        const fuel = this.fuelAt(np.x, np.z);
        if (Math.random() < fuel * (1 + 2.5 * dir.dot(wind)) / 3.5) {
          const g = this.groundBelow ? this.groundBelow(np.clone().setY(np.y + 1), 0.4, 3) : null;
          if (g) np.y = g.point.y;
          const nf = this.addFire(np, f.r * 0.9, fuel, f.gen + 1);
          if (nf) this.fx.decal(np, UP, f.r * 1.6, 'scorch', 0xff5a10);
        }
      }
    }
  }
  pushWorld(center, radius, power) {
    // kickable props and doors react too
    for (const pr of this.game.props) {
      const d = pr.mesh.position.clone().sub(center); const l = d.length();
      if (l > radius) continue;
      d.normalize(); d.y = Math.max(d.y, 0.35);
      pr.vel.addScaledVector(d.normalize(), power * (1 - l / radius) * 1.4); pr.sleep = 0;
    }
    for (const dr of this.world.doors) {
      if (dr.grp.position.distanceTo(center) < radius + 1) { dr.target = 1.6; dr.moving = true; }
    }
    if (this.nearPool(center, 3)) this.water.addRipple(THREE.MathUtils.clamp(center.x, POOL.x0, POOL.x1), THREE.MathUtils.clamp(center.z, POOL.z0, POOL.z1), Math.min(0.12, power * 0.008));
  }
  nearPool(p, m = 0) { return p.x > POOL.x0 - m && p.x < POOL.x1 + m && p.z > POOL.z0 - m && p.z < POOL.z1 + m && p.y < this.water.level + 3; }
  groundBelow(p, up = 1.5, maxD = 12) {
    const h = this.ph.raycast(p.clone().addScaledVector(UP, up), DOWN, maxD, true);
    if (h) return h;
    const g = this.groundFn(p.x, p.z);
    if (g > -1e8) return { point: v3(p.x, g, p.z), normal: UP.clone() };
    return null;
  }
  // scorch / frost / rune mark on the surface that was hit (or the ground just below)
  mark(hit, size, kind, glow) {
    let p = hit.point, n = hit.normal;
    if (hit.water) return;
    if (!n || n.y < 0.5 || hit.owner) {
      const g = this.groundBelow(p, 0.6, 2.5);
      if (!g) return;
      if (!(hit.owner) && n && n.y < 0.5 && Math.abs(n.y) < 0.5) { this.fx.decal(p, n, size * 0.7, kind, glow); return; }
      p = g.point; n = g.normal;
    }
    this.fx.decal(p, n, size, kind, glow);
  }

  // ------------------------------------------------------------ 1. EMBER COMET
  castFire() {
    const from = this.handPos(), tgt = this.aim().point;
    const dir = tgt.clone().sub(from).normalize();
    const pr = { kind: 'fire', pos: from.clone(), vel: dir.multiplyScalar(36), grav: 2.5, life: 0, maxLife: 3.2, sys: [] };
    for (const n of ['fireCore', 'fireTrail', 'fireSmokeTrail', 'embersTrail']) pr.sys.push(this.fx.play(n, from));
    pr.light = this.fx.light(from, 0xff7a2a, 26, 99, 0.35, pr.pos, 14);
    this.fx.play('flash', from, { scale: 0.18 });
    this.projectiles.push(pr);
  }
  fireImpact(p, hit) {
    const fx = this.fx;
    const up = p.clone().addScaledVector(hit.normal || UP, 0.25);
    fx.play('flash', up, { scale: 1.1 }); fx.play('fireball', up); fx.play('embers', up); fx.play('smokePlume', up);
    fx.play('ring', up.clone().setY(up.y + 0.05), { scale: 0.55 });
    fx.play('dust', up, { scale: 1.2 });
    fx.light(up, 0xff8a3a, 90, 1.3, 0.25, null, 26);
    if (hit.water) { fx.play('splash', p, { scale: 1.4 }); fx.play('wisps', p, { scale: 0.6 }); this.audio.steam(p); this.audio.splash(p, 1.5); }
    this.mark(hit, 3.4, 'scorch', 0xff6a1a);
    this.shakeAt(p, 0.55);
    this.audio.explosion(p, 1);
    this.destruct.explode(p, { radius: 3.4, power: 9.5, element: 'fire' });
    this.shockwave(p, 9.5, 26);
    if (!hit.water) { const g = (hit.normal && hit.normal.y > 0.5) ? p : null; if (g) this.addFire(p, 1.6); }
    if (this.enemies) { if (hit.owner && hit.owner.isEnemy) hit.owner.enemy.hurt(14, 'fire', p); this.enemies.blast(p, 3.6, 40, 'fire'); }
    this.pushWorld(p, 5, 9);
  }

  // ------------------------------------------------------------ 2. STORM LANCE
  castStorm() {
    const hand = this.handPos();
    this.fx.play('charge', hand, { scale: 0.6 });
    const hit = this.aim();
    this.after(0.16, () => this.stormStrike(hit, this.handPos(), 0));
  }
  stormStrike(hit, from, chain, hitSet = new Set()) {
    const fx = this.fx, p = hit.point.clone();
    if (hit.air) { // nothing under the crosshair: a forked bolt into the sky
      fx.bolt(from.clone().addScaledVector(p.clone().sub(from).normalize(), 1.2), p, { width: 0.08, life: 0.4, branches: 5, rough: 0.12, restrikes: 2 });
      this.audio.zap(from);
      return;
    }
    if (chain === 0) {
      const sky = p.clone().add(v3((Math.random() - 0.5) * 8, 34, (Math.random() - 0.5) * 8));
      fx.bolt(sky, p, { width: 0.42, life: 0.55, branches: 7, rough: 0.2, restrikes: 3 });
      fx.bolt(from.clone().addScaledVector(p.clone().sub(from).normalize(), 1.2), p, { width: 0.05, life: 0.3, branches: 2, rough: 0.1, restrikes: 1 });
      this.audio.thunder(p);
      fx.light(p.clone().add(v3(0, 6, 0)), 0xbad4ff, 300, 0.6, 1, null, 60);
      this.flashSky = 0.5;
    } else {
      fx.bolt(from, p, { width: 0.2, life: 0.4, branches: 3, rough: 0.14, restrikes: 2 });
      this.audio.zap(p);
    }
    const up = p.clone().addScaledVector(hit.normal || UP, 0.15);
    fx.play('sparks', up, { dir: hit.normal || UP }); fx.play('plasma', up, { scale: chain ? 0.6 : 1 });
    fx.play('flash', up, { scale: chain ? 0.6 : 1.0 });
    fx.play('ring', up, { scale: chain ? 0.3 : 0.45 });
    fx.light(up, 0x8fb8ff, chain ? 80 : 150, 0.45, 1, null, 22);
    if (!chain) { // ground arcs crawling outward
      for (let i = 0; i < 5; i++) {
        const a = Math.random() * Math.PI * 2, r = 1.5 + Math.random() * 2.2;
        const e = p.clone().add(v3(Math.cos(a) * r, 0, Math.sin(a) * r));
        const g = this.groundBelow(e, 1.2, 3); if (g) e.copy(g.point).y += 0.05;
        this.after(0.03 + i * 0.05, () => fx.bolt(up, e, { width: 0.06, life: 0.25, branches: 1, rough: 0.12, restrikes: 1 }));
      }
    }
    if (hit.water) {
      fx.play('splash', p, { scale: 0.8 }); this.water.addRipple(p.x, p.z, 0.08);
      for (let i = 0; i < 6; i++) { // current racing across the water
        const e = v3(THREE.MathUtils.randFloat(POOL.x0 + 0.5, POOL.x1 - 0.5), this.water.level + 0.02, THREE.MathUtils.randFloat(POOL.z0 + 0.5, POOL.z1 - 0.5));
        this.after(0.05 + i * 0.06, () => { fx.bolt(p, e, { width: 0.07, life: 0.3, branches: 1, rough: 0.08, restrikes: 1 }); fx.play('sparks', e, { scale: 0.4 }); });
      }
    }
    this.mark(hit, chain ? 1.8 : 3, 'bolt', 0x9fc0ff);
    this.shakeAt(p, chain ? 0.2 : 0.45);
    if (hit.owner && hit.owner.isBlock) hitSet.add(hit.owner);
    this.destruct.explode(p, { radius: chain ? 1.7 : 2.4, power: chain ? 6 : 8, element: 'storm' });
    if (this.enemies) this.enemies.blast(p, chain ? 2 : 2.7, chain ? 26 : 38, 'storm');
    if (!chain) this.shockwave(p, 5, 18);
    if (hit.owner && hit.owner.isEnemy) hitSet.add(hit.owner.enemy);
    this.pushWorld(p, 3.5, 6);
    // arc on to the nearest intact blocks
    if (chain < 3) {
      const foe = this.enemies && this.enemies.nearest(p, 11, hitSet);
      if (foe) {
        hitSet.add(foe);
        this.after(0.13, () => { if (foe.alive()) { const c = foe.center(); this.stormStrike({ point: c, normal: c.clone().sub(p).normalize().negate(), owner: foe.owner }, up, chain + 1, hitSet); } });
        return;
      }
      const next = this.destruct.nearestBlocks(p, 9, hitSet)[0];
      if (next) {
        hitSet.add(next);
        const tp = next.mesh.position.clone();
        this.after(0.13, () => { if (next.alive) this.stormStrike({ point: tp, normal: tp.clone().sub(p).normalize().negate(), owner: next }, up, chain + 1, hitSet); });
      }
    }
  }

  // ------------------------------------------------------------ 3. VOID NOVA
  castVoid() {
    const from = this.handPos(), tgt = this.aim().point;
    const dir = tgt.clone().sub(from).normalize();
    const pr = { kind: 'void', pos: from.clone(), vel: dir.multiplyScalar(15), grav: 0, life: 0, maxLife: 4.5, sys: [] };
    for (const n of ['voidCore', 'voidHeart', 'voidOrbit', 'voidTrail']) pr.sys.push(this.fx.play(n, from, { scale: n === 'voidOrbit' ? 0.8 : 1 }));
    pr.light = this.fx.light(from, 0xa050ff, 30, 99, 0.1, pr.pos, 14);
    this.projectiles.push(pr);
  }
  voidImpact(p, hit) {
    const fx = this.fx;
    const c = p.clone().addScaledVector(hit.normal || UP, 0.6);
    const g = this.groundBelow(c, 0.5, 6);
    const ground = g ? g.point.clone().setY(g.point.y + 0.06) : c.clone().setY(c.y - 1);
    fx.play('runeCircle', ground); fx.play('implode', c); fx.play('voidGrow', c); fx.play('voidHalo', c);
    const L = fx.light(c, 0x9a4dff, 70, 0.85, 0.15, null, 18);
    this.audio.arcaneCharge(c);
    this.vortex.push({ c, t: 0, dur: 0.8 });
    this.after(0.8, () => {
      fx.play('arcaneBurst', c); fx.play('glitter', c); fx.play('wisps', c);
      fx.play('flash', c, { scale: 1.6 });
      fx.play('ring', ground, { scale: 1.0 });
      this.after(0.12, () => fx.play('ring', ground, { scale: 1.35 }));
      fx.light(c, 0xb070ff, 220, 1.5, 0.1, null, 34);
      if (g) fx.decal(g.point, g.normal, 6, 'arcane', 0xb070ff, 18);
      if (hit.water || this.nearPool(c, 0.5)) { fx.play('splash', v3(c.x, this.water.level, c.z), { scale: 2 }); this.water.addRipple(c.x, c.z, 0.16); }
      this.shakeAt(c, 0.95);
      this.audio.arcaneBoom(c);
      this.destruct.explode(c, { radius: 5, power: 13, element: 'void' });
      this.shockwave(c, 14, 34);
      if (this.enemies) this.enemies.blast(c, 5.5, 62, 'void');
      this.pushWorld(c, 7, 12);
      L.t = L.dur;
    });
  }

  // ------------------------------------------------------------ 4. GLACIAL SPIKES
  castFrost() {
    const cam = this.camera.getWorldPosition(v3());
    const flying = this.flight && this.flight.active;
    const hit = this.aim();
    let start;
    if (flying) { const g = this.groundBelow(this.flight.pos, 0, 60); start = g ? g.point : hit.point; }
    else start = cam.clone();
    const end = hit.point.clone();
    const flat = end.clone().sub(start); flat.y = 0;
    let len = Math.min(26, flat.length());
    const dirH = flat.lengthSq() > 1e-4 ? flat.normalize() : this.forward().setY(0).normalize();
    if (!flying) start.addScaledVector(dirH, 1.3);
    len = Math.max(2.5, len - (flying ? 0 : 1.3));
    const n = Math.max(3, Math.min(14, Math.round(len / 1.05)));
    const side = v3(-dirH.z, 0, dirH.x);
    for (let i = 0; i < n; i++) {
      const k = i / (n - 1), last = i === n - 1;
      const p = start.clone().addScaledVector(dirH, k * len).addScaledVector(side, (Math.random() - 0.5) * 0.5);
      p.y = THREE.MathUtils.lerp(start.y, end.y, k) + 0.4;
      this.after(0.06 * i, () => this.raiseSpike(p, k, last, dirH));
      if (!last && Math.random() < 0.6) { // side crystals
        const q = p.clone().addScaledVector(side, (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.4));
        this.after(0.06 * i + 0.03, () => this.raiseSpike(q, k * 0.6, false, dirH, 0.55));
      }
    }
  }
  raiseSpike(p, k, last, dirH, scale = 1) {
    const g = this.groundBelow(p, 1.4, 7);
    if (!g || g.normal.y < 0.6) return;
    const base = g.point;
    if (this.nearPool(base, -0.1) && base.y < this.water.level + 0.1) base.y = this.water.level - 0.2; // frozen geyser out of the pool
    const h = (last ? 3.4 : 1.1 + k * 1.6) * scale * (0.85 + Math.random() * 0.3);
    const r = (last ? 0.62 : 0.24 + k * 0.18) * scale;
    const lean = 0.22 + Math.random() * 0.15;
    const yaw = Math.atan2(dirH.x, dirH.z);
    const tilt = new THREE.Euler(lean * (last ? 0.4 : 1), yaw + (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.3, 'YXZ');
    const s = this.destruct.makeSpike(base, h, r, tilt);
    s.t = 0; s.grow = 0.16; s.hold = (last ? 2.6 : 1.7) + Math.random() * 0.3;
    this.spikes.push(s);
    const fx = this.fx;
    fx.play('frostBurst', base, { scale: last ? 1.6 : 0.8 * scale }); fx.play('snow', base.clone().setY(base.y + 0.3), { scale: last ? 1.5 : 0.8 });
    fx.play('iceShards', base, { scale: last ? 1.4 : 0.7 });
    if (last || Math.random() < 0.4) fx.decal(base, g.normal, last ? 3.6 : 1.7, 'frost', 0x7fd8ff, 16);
    if (last) { fx.light(base.clone().setY(base.y + 1.5), 0x8fe0ff, 120, 1.2, 0, null, 18); fx.play('ring', base.clone().setY(base.y + 0.05), { scale: 0.5 }); }
    this.audio.iceCrack(base, last);
    this.shakeAt(base, last ? 0.4 : 0.08);
    this.destruct.explode(base.clone().setY(base.y + h * 0.4), { radius: last ? 2.6 : 1.4, power: last ? 8 : 5, element: 'frost' });
    if (this.enemies) this.enemies.blast(base.clone().setY(base.y + 0.8), last ? 2.8 : 1.6, last ? 32 : 16, 'frost');
    this.pushWorld(base, last ? 3 : 1.5, 6);
    if (this.nearPool(base, 0)) this.water.addRipple(base.x, base.z, 0.05);
  }

  // ------------------------------------------------------------ per-frame
  update(dt, active) {
    this.lock = Math.max(0, this.lock - dt);
    for (let i = 0; i < this.cool.length; i++) this.cool[i] = Math.max(0, this.cool[i] - dt);
    for (let i = this.timers.length - 1; i >= 0; i--) {
      const t = this.timers[i]; t.t -= dt;
      if (t.t <= 0) { this.timers.splice(i, 1); t.fn(); }
    }
    // hand mote: visible on foot, pulses when a spell is ready
    const showHand = active && !(this.flight && this.flight.active);
    this.hand.emitter.visible = showHand;
    this.kick = Math.max(0, (this.kick || 0) - dt * 3);
    const ready = this.cool[this.sel] <= 0 ? 1 : 0.35;
    this.handLight.intensity = showHand ? (0.35 + 0.6 * this.kick) * ready * 2 : 0;
    this.hand.emitter.position.set(0.3, -0.25 + this.kick * 0.03, -0.62 + this.kick * 0.08);

    this.updateWaves(dt);
    this.updateFires(dt);
    // projectiles
    const wl = this.water.level;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.life += dt;
      pr.vel.y -= pr.grav * dt;
      const step = pr.vel.clone().multiplyScalar(dt), len = step.length(), dir = step.clone().divideScalar(len || 1);
      let hit = this.ph.raycast(pr.pos, dir, len + 0.25);
      let hp = hit ? { point: hit.point, normal: hit.normal, owner: hit.owner } : null;
      const next = pr.pos.clone().add(step);
      if (!hp && pr.pos.y >= wl && next.y < wl && next.x > POOL.x0 && next.x < POOL.x1 && next.z > POOL.z0 && next.z < POOL.z1) {
        const t = (pr.pos.y - wl) / (pr.pos.y - next.y);
        hp = { point: pr.pos.clone().lerp(next, t), normal: UP.clone(), owner: null, water: true };
      }
      if (!hp && next.y < this.groundFn(next.x, next.z)) hp = { point: next.clone(), normal: UP.clone(), owner: null };
      if (!hp && pr.life > pr.maxLife) hp = { point: next.clone(), normal: UP.clone(), owner: null, air: true };
      if (hp) {
        this.endProjectile(pr);
        this.projectiles.splice(i, 1);
        if (pr.kind === 'fire') this.fireImpact(hp.point, hp); else this.voidImpact(hp.point, hp);
        continue;
      }
      pr.pos.copy(next);
      for (const s of pr.sys) { s.emitter.position.copy(pr.pos); s.emitter.updateMatrixWorld(true); }
      if (pr.kind === 'void') { // drag loose debris along in its wake
        this.destruct.pull(pr.pos, 2.4, 6, dt);
      }
    }
    // vortex pull before the nova detonates
    for (let i = this.vortex.length - 1; i >= 0; i--) {
      const v = this.vortex[i]; v.t += dt;
      this.destruct.pull(v.c, 7.5, 26 * (0.4 + v.t / v.dur), dt);
      if (this.enemies) this.enemies.pull(v.c, 7.5, 14, dt);
      if (v.t >= v.dur) this.vortex.splice(i, 1);
    }
    // ice spikes: erupt (kinematic), hold, then shatter
    for (let i = this.spikes.length - 1; i >= 0; i--) {
      const s = this.spikes[i];
      if (!s.body) { this.spikes.splice(i, 1); continue; }
      s.t += dt;
      if (s.t <= s.grow + dt) {
        const k = THREE.MathUtils.smoothstep(Math.min(1, s.t / s.grow), 0, 1);
        const p = s.start.clone().lerp(s.end, 1 - (1 - k) * (1 - k));
        s.body.setNextKinematicTranslation(p);
        s.mesh.position.copy(p);
        if (s.t >= s.grow) { // freeze in place as a dynamic body would topple: keep it kinematic until it breaks
          s.body.setNextKinematicTranslation(s.end); s.mesh.position.copy(s.end);
        }
      } else if (s.t > s.grow + s.hold) {
        this.spikes.splice(i, 1);
        const c = s.end.clone();
        this.destruct.shatterSpike(s, c.clone().setY(c.y - 0.6), 3.5);
        this.audio.shatter('ice', c, 0.8);
      }
    }
    if (this.flashSky > 0) this.flashSky -= dt;
  }
  endProjectile(pr) {
    for (const s of pr.sys) s.endEmit();
    if (pr.light) pr.light.t = pr.light.dur;
  }
  reset() {
    for (const pr of this.projectiles) this.endProjectile(pr);
    this.projectiles.length = 0; this.timers.length = 0; this.vortex.length = 0;
    for (const s of this.spikes) { s.isBlock = false; s.born = -99; s.life = 0; this.destruct.frags.push(s); }
    this.spikes.length = 0;
    this.cool.fill(0);
  }
}
