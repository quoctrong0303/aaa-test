// Craters: a heavy blow cuts a real hole in the ground and sets a broken bowl of rock in it, with lava that cools from the rim inward.
// The bowl wears the same material as the ground around it, so when it fills in again nothing pops.
// Only the picture changes: the ground that bodies walk on stays where it was, and draw() lowers whoever stands in a bowl.
import * as THREE from 'three';
import { shared, MAXCR } from './materials.js';
import { groundMaterial, inCrypt } from '../world/terrain.js';
import { clamp, smooth, TAU } from '../core/utils.js';

const V3 = THREE.Vector3, SEG = 56, CUT = 0.92, STAY = 12, FILL = 2.2;
const RINGS = [0, 0.13, 0.26, 0.38, 0.49, 0.59, 0.68, 0.77, 0.85, 0.92, 0.99, 1.07, 1.16, 1.27, 1.38]; // the hole is cut at 0.92, under the raised lip; the last two dive below the ground
const bowl = (q) => 1 - smooth(0.12, 0.93, q), lip = (q) => Math.exp(-(((q - 1.03) / 0.13) ** 2));
const A = new V3(), B = new V3();

export class Craters {
  constructor(G) {
    this.G = G; this.on = !G.q.cheap; this.list = []; this.serial = 0; if (!this.on) return; const n = RINGS.length * SEG, idx = [];
    for (let j = 1; j < RINGS.length; j++) for (let i = 0; i < SEG; i++) { const a = (j - 1) * SEG + i, b = (j - 1) * SEG + ((i + 1) % SEG); if (j > 1) idx.push(a, a + SEG, b); idx.push(a + SEG, b + SEG, b); }
    this.slots = Array.from({ length: MAXCR }, () => {
      const g = new THREE.BufferGeometry(), at = (name, k) => { const b = new THREE.BufferAttribute(new Float32Array(n * k), k); g.setAttribute(name, b); return b; }, s = { P: at('position', 3), N: at('normal', 3), uv: at('uv', 2), F: at('full', 3), D: at('dent', 2), Q: at('q', 3) }; g.setIndex(idx);
      s.u = { uK: { value: 0 }, uHeat: { value: 0 }, uMe: { value: 0 }, uSeed: { value: 0 }, uCold: { value: 0 }, uWarm: { value: 1 } }; const m = (s.mesh = new THREE.Mesh(g, groundMaterial(false, s.u))); m.receiveShadow = true; m.frustumCulled = false; m.visible = false; G.scene.add(m); return s;
    });
    G.vfx.craters = this; const W = G.world; G.vfx.debris.world = { col: W.col, height: (x, z) => W.height(x, z) - this.dent(x, z) }; // stones roll into the bowl
  }
  // Can the ground be opened here? Not on bridges, stairs, steep slopes or against walls.
  open(x, z, R) {
    const W = this.G.world, y = W.terrain.base(x, z); if (inCrypt(x, z, 4) || W.terrain.slope(x, z) > 0.4 || W.col.solidAt(x, y + 0.5, z, R * 0.7)) return false;
    for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU, X = x + Math.sin(a) * R * 1.3, Z = z + Math.cos(a) * R * 1.3, b = W.terrain.base(X, Z); if (Math.abs(W.height(X, Z) - b) > 0.02 || Math.abs(b - y) > R * 0.55) return false; } return Math.abs(W.height(x, z) - y) < 0.02;
  }
  add(p, size, color) {
    if (!this.on || size < 2.4) return; const R = clamp(size * 0.26, 0.7, 2.9), L = this.list;
    for (const c of L) if (!c.fill && Math.hypot(c.x - p.x, c.z - p.z) < c.R * 0.5 && R < c.R * 1.12) { c.heat = Math.max(c.heat, 0.55 + (0.45 * R) / c.R); c.t = Math.min(c.t, STAY * 0.3); return; } // struck again: it only glows again
    if (!this.open(p.x, p.z, R)) return;
    for (const c of L) if (c.t < 0.15 && Math.hypot(c.x - p.x, c.z - p.z) < 0.6) this.drop(c); // one blow, one hole: the larger wins
    const live = L.filter((c) => !c.fill); if (live.length >= MAXCR - 1) live[0].fill = 1e-6; if (L.length >= MAXCR) this.drop(L[0]);
    const s = this.slots.find((q) => !q.mesh.visible), T = this.G.world.terrain, W = this.G.world, seed = Math.random() * 40, D = Math.min(0.17 + 0.14 * R, 0.52), H = 0.05 + 0.045 * R, P = s.P.array, F = s.F.array, wob = (a) => 0.034 * Math.sin(a * 5 + seed) + 0.022 * Math.sin(a * 9 + seed * 3);
    const hash = (i, j) => { const v = Math.sin(i * 127.1 + j * 311.7 + seed) * 43758.5; return v - Math.floor(v) - 0.5; };
    RINGS.forEach((q, j) => { for (let i = 0; i < SEG; i++) {
      const k = j * SEG + i, out = q > 0.86, a = ((i + (out || !j ? 0 : hash(i, j) * 0.5)) / SEG) * TAU, r = q * R * (1 + wob(a) * Math.min(1, q * 1.4)), x = p.x + Math.sin(a) * r, z = p.z + Math.cos(a) * r, rough = out ? (q < 1.2 ? 0.25 * H : 0) : D * 0.13 * smooth(0, 0.2, q);
      P[k * 3] = x; P[k * 3 + 1] = T.base(x, z); P[k * 3 + 2] = z; s.uv.array.set([x / 5, z / 5], k * 2); s.Q.array.set([Math.sin(a) * q, Math.cos(a) * q, q], k * 3);
      s.D.array[k * 2] = -D * bowl(q) + H * lip(q) * (1 + 0.8 * hash(i >> 2, 7)) + rough * (j ? hash(i, j + 20) : 0) * 2; s.D.array[k * 2 + 1] = q > 1.3 ? -0.7 : q > 1.2 ? -0.035 : 0;
      const e = 0.9; A.set(T.base(x - e, z) - T.base(x + e, z), 2 * e, T.base(x, z - e) - T.base(x, z + e)).normalize().toArray(s.N.array, k * 3);
    } });
    F.fill(0); const I = s.mesh.geometry.index.array, y = (k) => P[k * 3 + 1] + s.D.array[k * 2]; // normals of the finished bowl
    for (let t = 0; t < I.length; t += 3) { const [a, b, c] = [I[t], I[t + 1], I[t + 2]]; A.set(P[b * 3] - P[a * 3], y(b) - y(a), P[b * 3 + 2] - P[a * 3 + 2]); B.set(P[c * 3] - P[a * 3], y(c) - y(a), P[c * 3 + 2] - P[a * 3 + 2]); A.cross(B); if (A.y < 0) A.negate(); for (const v of [a, b, c]) { F[v * 3] += A.x; F[v * 3 + 1] += A.y; F[v * 3 + 2] += A.z; } }
    for (let k = 0; k < F.length; k += 3) A.fromArray(F, k).normalize().toArray(F, k);
    for (const n of ['P', 'N', 'uv', 'F', 'D', 'Q']) s[n].needsUpdate = true;
    s.u.uSeed.value = seed; s.u.uCold.value = color[2] > color[0] ? 1 : 0; s.u.uWarm.value = clamp((color[1] / Math.max(color[0], 0.01) - 0.05) / 0.3); s.u.uMe.value = ++this.serial; s.mesh.visible = true; L.push({ s, x: p.x, z: p.z, y: T.base(p.x, p.z), R, D, id: this.serial, t: 0, k: 0, heat: 1, fill: 0 }); this.sync();
  }
  drop(c) { c.s.mesh.visible = false; const i = this.list.indexOf(c); if (i >= 0) this.list.splice(i, 1); }
  clear() { for (const c of [...this.list]) this.drop(c); this.sync(); }
  update(dt) {
    if (!this.on || !this.list.length) return;
    for (const c of [...this.list]) { c.t += dt; c.heat *= Math.exp(-dt * 0.34); if (c.t > STAY && !c.fill) c.fill = 1e-6; if (c.fill) c.fill += dt; c.k = Math.min(1, c.t / 0.07) * (1 - smooth(0, FILL, c.fill)); if (c.fill >= FILL) this.drop(c); }
    this.sync();
  }
  sync() {
    if (!this.on) return; const L = this.list, n = L.length; let x = 0, z = 0, r = 0; for (const c of L) { x += c.x / n; z += c.z / n; } for (const c of L) r = Math.max(r, Math.hypot(c.x - x, c.z - z) + c.R); shared.uCrC.value.set(x, z, r * r); shared.uCrN.value = n;
    this.list.forEach((c, i) => { shared.uCrA.value[i].set(c.x, c.z, c.R * CUT, c.id); shared.uCrB.value[i].set(c.y, c.D * c.k, c.R, 0); c.s.u.uK.value = c.k; c.s.u.uHeat.value = c.heat; });
  }
  // How far the ground has sunk at a place.
  dent(x, z) { let id = -1, d = 0; for (const c of this.list) { const q = Math.hypot(x - c.x, z - c.z) / c.R; if (q < CUT && c.id > id) { id = c.id; d = c.D * c.k * bowl(q); } } return d; }
  // For the length of one picture, everyone standing in a bowl stands on its floor.
  sink(on) {
    if (!this.on) return; if (!on) { for (const f of this.back) f(); this.back = null; return; } this.back = []; if (!this.list.length) return; const G = this.G;
    for (const a of [G.player, G.boss, G.sera, ...G.husks]) {
      if (!a?.rig?.group.visible) continue; const p = a.pos || a.rig.group.position, up = p.y - G.world.height(p.x, p.z), d = this.dent(p.x, p.z) * clamp(1 - up / 0.6); if (d < 0.004) continue;
      const low = (o) => { o.position.y -= d; this.back.push(() => { o.position.y += d; }); }; low(a.rig.group); if (a.cape?.mesh && a.cape.mesh.parent === G.scene) low(a.cape.mesh); for (const m of a.trail?.meshes || []) { const u = m.material.uniforms.uSink; u.value += d; this.back.push(() => { u.value -= d; }); }
    }
  }
}
