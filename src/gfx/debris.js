import * as THREE from 'three';
import { T } from './materials.js';
import { boxUV } from './geo.js';
import { rand, clamp, damp, smooth, TAU } from '../core/utils.js';

const V3 = THREE.Vector3, Q = THREE.Quaternion, UP = new V3(0, 1, 0), G = 9.8, STAY = 3.2, SINK = 1.3; // seconds a stone lies still, seconds it takes to go under
const A = new V3(), B = new V3(), S = new V3(), P = new V3(), R = new Q(), M = new THREE.Matrix4();
const HALF = [[0.95, 0.27, 0.95], [0.82, 0.66, 0.82]]; // half sizes of the two shapes: a flagstone and a lump

// Corners that share a place move together, so the stone stays closed.
function broken(g, amt) {
  g = g.index ? g.toNonIndexed() : g; const p = g.attributes.position, seen = {}; for (let i = 0; i < p.count; i++) { const k = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(2)).join(), j = (seen[k] ||= [0, 0, 0].map((_, n) => (Math.abs(Math.sin((Object.keys(seen).length + 1) * (12.9 + n * 31.7)) * 437.5) % 1) - 0.5)); p.setXYZ(i, p.getX(i) + j[0] * amt, p.getY(i) + j[1] * amt * 0.5, p.getZ(i) + j[2] * amt); }
  g.computeVertexNormals(); return boxUV(g, 0.6);
}

// Stone thrown up by a blow. It falls, bounces, spins, comes to lie flat, and sinks away; it never pops out.
// Only the freshly broken faces glow, and they go dark in about a second. It is for show: nothing collides with it.
export class Debris {
  constructor(scene, world, cap, cheap) {
    this.world = world; this.cap = cap; this.s = []; this.hear = null; this.split = null; // hear(place, half width, speed) on every knock, split(place, half width) when slabs are prised up
    const glow = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float heat; varying float vHeat; varying vec3 vLP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvHeat=heat; vLP=position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vHeat; varying vec3 vLP;').replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { float h=clamp(abs(vHeat),0.,1.)*smoothstep(.10,-.22,vLP.y)*(.35+1.3*texture2D(map,vLP.xz*.35+vLP.y*.5).r); vec3 e=mix(vec3(.55,.03,.004),vec3(1.5,.42,.05),smoothstep(.25,.8,h))*h*h*2.2; totalEmissiveRadiance+=vHeat<0.?e.bgr:e; }`);
    };
    const o = { ...T.rock, color: 0xc9beb0, flatShading: true }; if (cheap) { delete o.roughnessMap; delete o.normalMap; } const mat = cheap ? new THREE.MeshLambertMaterial(o) : new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, ...o }); mat.onBeforeCompile = glow; mat.customProgramCacheKey = () => 'debris' + cheap;
    this.kinds = [broken(new THREE.CylinderGeometry(1, 0.9, 0.5, 6), 0.42), broken(new THREE.IcosahedronGeometry(0.95, 0).scale(1, 0.8, 1), 0.5)].map((g) => { const h = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1).setUsage(THREE.DynamicDrawUsage); g.setAttribute('heat', h); const m = new THREE.InstancedMesh(g, mat, cap); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.count = 0; m.visible = false; scene.add(m); return { m, h }; });
  }
  add(o) { if (this.s.length >= this.cap) { let k = 0; for (let i = 1; i < this.s.length; i++) if (this.s[i].t > this.s[k].t) k = i; this.s.splice(k, 1); } this.s.push(o); return o; } // a full pool gives up its oldest stone
  make(kind, size) { return { kind, x: new V3(), v: new V3(), q: new Q().setFromEuler(new THREE.Euler(rand(TAU), rand(TAU), rand(TAU))), w: new V3(), sc: new V3(size * rand(0.75, 1.25), size * rand(0.75, 1.3), size * rand(0.6, 1.1)), t: 0, rest: 0, heat: 0, up: 0 }; }
  // n stones out of a circle of radius r. dir throws them to one side; heat below 0 glows blue.
  toss(p, n, { speed = 6, size = 0.2, r = 0.5, up = 1, dir = null, heat = 1 } = {}) {
    for (let i = 0; i < n; i++) {
      const big = rand() ** 2, e = this.add(this.make(rand() < 0.45 ? 0 : 1, size * (0.45 + 1.1 * big))), a = (i / n) * TAU + rand(-0.6, 0.6), d = r * rand(0.3, 1), s = speed * rand(0.35, 1) * (1.15 - 0.45 * big); // heavy stones fly slower
      e.v.set(Math.sin(a) * s * 0.6, s * rand(0.55, 1) * up, Math.cos(a) * s * 0.6); if (dir) e.v.addScaledVector(dir, s * 0.8); e.x.set(p.x + Math.sin(a) * d, 0, p.z + Math.cos(a) * d); e.x.y = Math.max(p.y, this.world.height(e.x.x, e.x.z)) + 0.1; e.w.set(rand(-1, 1), rand(-0.5, 0.5), rand(-1, 1)).normalize().multiplyScalar(rand(4, 13)); e.heat = heat * rand(0.55, 1);
    }
  }
  // Flagstones prised up round a crater of radius r, leaning outward.
  heave(p, r, n, { size = 0.7, heat = 1, lens = null } = {}) {
    this.split?.(p, size);
    for (let i = 0; i < n; i++) { const a = ((i + rand(0.15, 0.85)) / n) * TAU, d = r * rand(0.85, 1.15); if (lens !== null && Math.cos(a - lens) > 0.6) continue; /* no slab stands up between the lens and the knight */ const e = this.add(this.make(0, size * rand(0.6, 1.2))); e.x.set(p.x + Math.sin(a) * d, 0, p.z + Math.cos(a) * d); e.gy = this.world.height(e.x.x, e.x.z); e.tilt = rand(0.45, 0.95); e.a = a; e.yaw = rand(TAU); e.wait = rand(0, 0.07); e.up = 1; e.heat = heat; }
  }
  update(dt) {
    const W = this.world, L = this.s; if (!L.length && !this.kinds[0].m.visible && !this.kinds[1].m.visible) return; const cnt = [0, 0];
    for (let i = L.length - 1; i >= 0; i--) {
      const e = L[i]; e.t += dt; e.heat = damp(e.heat, 0, 2.6, dt); const H = HALF[e.kind];
      if (e.up) { // prised stone: shoots up past its place, settles back
        const k = clamp((e.t - e.wait) / 0.09), over = 1 + 0.35 * Math.exp(-Math.max(0, e.t - e.wait - 0.09) * 14) * k; A.set(Math.cos(e.a), 0, -Math.sin(e.a)); e.q.setFromAxisAngle(A, -e.tilt * k * over).multiply(R.setFromAxisAngle(UP, e.yaw)); e.x.y = e.gy - H[1] * e.sc.y * 0.9 + k * over * e.sc.x * 0.42; if (!e.rest && e.t > e.wait + 0.3) e.rest = 1e-6;
      } else if (!e.rest) this.fly(e, dt, H, W);
      else { A.set(0, 1, 0).applyQuaternion(e.q); B.set(0, A.y < 0 ? -1 : 1, 0); R.setFromUnitVectors(A, B); R.multiply(e.q); e.q.slerp(R, 1 - Math.exp(-14 * dt)); e.x.y = damp(e.x.y, e.gy + this.reach(e, H), 20, dt); } // tips over onto a flat side
      if (e.rest) { e.rest += dt; if (e.rest > STAY + SINK) { L.splice(i, 1); continue; } }
    }
    for (const e of L) { const k = this.kinds[e.kind], n = cnt[e.kind]++; P.copy(e.x); if (e.rest > STAY) P.y -= smooth(0, SINK, e.rest - STAY) * (e.up ? 1.3 : 0.9) * Math.max(e.sc.x, e.sc.y) * 1.5; k.m.setMatrixAt(n, M.compose(P, e.q, e.sc)); k.h.array[n] = e.heat; }
    this.kinds.forEach((k, i) => { k.m.count = cnt[i]; k.m.visible = cnt[i] > 0; k.m.instanceMatrix.needsUpdate = k.h.needsUpdate = true; });
  }
  reach(e, H) { let r = 0; for (let n = 0; n < 3; n++) { S.set(n === 0 ? 1 : 0, n === 1 ? 1 : 0, n === 2 ? 1 : 0).applyQuaternion(e.q); r += (S.y * H[n] * e.sc.getComponent(n)) ** 2; } return Math.sqrt(r); } // how far the stone reaches below its middle
  fly(e, dt, H, W) {
    e.v.y -= G * dt; P.copy(e.x).addScaledVector(e.v, dt); if (W.col.solidAt(P.x, Math.max(P.y, W.height(P.x, P.z) + 0.16), P.z, 0.05)) { this.knock(e, Math.hypot(e.v.x, e.v.z)); e.v.x *= -0.35; e.v.z *= -0.35; P.x = e.x.x; P.z = e.x.z; } e.x.copy(P);
    const w = e.w.length(); if (w > 1e-3) e.q.premultiply(R.setFromAxisAngle(A.copy(e.w).divideScalar(w), w * dt)); const g = W.height(e.x.x, e.x.z), low = g + this.reach(e, H) * 0.9; if (e.x.y > low) return;
    e.x.y = low; if (e.v.y < -0.9) { this.knock(e, -e.v.y); e.v.y *= -0.32; e.v.x *= 0.6; e.v.z *= 0.6; e.w.multiplyScalar(0.55); } else { e.v.y = Math.max(0, e.v.y); const f = Math.exp(-7 * dt); e.v.x *= f; e.v.z *= f; e.w.multiplyScalar(f); if (e.v.lengthSq() < 0.12) { e.rest = 1e-6; e.gy = g; A.set(0, 1, 0).applyQuaternion(e.q); if (Math.abs(A.y) < 0.85) this.knock(e, 1.6); } } // the last tap: it tips over onto its flat side
  }
  knock(e, v) { if (v > 0.9) this.hear?.(e.x, (e.sc.x + e.sc.y + e.sc.z) / 3, v); }
  clear() { this.s.length = 0; for (const k of this.kinds) { k.m.count = 0; k.m.visible = false; } }
}
