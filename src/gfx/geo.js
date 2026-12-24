import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { lerp, vnoise } from '../core/utils.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const M = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) =>
  new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), V(sx, sy, sz));

export const box = (w, h, d, b = Math.min(w, h, d) * 0.08) => new RoundedBoxGeometry(w, h, d, 1, b);

// Smooth organic body from stacked super-ellipse sections: {y, rx, rz, x, z, p, f(angle)}
export function loft(rings, seg = 20, { sub = 2, cap0 = true, cap1 = true, flat = false } = {}) {
  const R = [];
  const g = (r, k, d = 0) => r[k] ?? d;
  for (let i = 0; i < rings.length - 1; i++) {
    const p0 = rings[Math.max(0, i - 1)], a = rings[i], b = rings[i + 1], p3 = rings[Math.min(rings.length - 1, i + 2)];
    for (let s = 0; s < sub; s++) {
      const t = s / sub, o = { f: a.f, f2: b.f, t };
      for (const k of ['y', 'rx', 'rz', 'x', 'z', 'p']) {
        const d = k === 'p' ? 2 : 0, v0 = g(p0, k, d), v1 = g(a, k, d), v2 = g(b, k, d), v3 = g(p3, k, d);
        o[k] = k === 'y' || a.hard || b.hard ? lerp(v1, v2, t)
          : 0.5 * (2 * v1 + (v2 - v0) * t + (2 * v0 - 5 * v1 + 4 * v2 - v3) * t * t + (3 * v1 - v0 - 3 * v2 + v3) * t * t * t);
      }
      R.push(o);
    }
  }
  const l = rings[rings.length - 1]; R.push({ x: 0, z: 0, p: 2, ...l, f2: l.f, t: 0 });
  const pos = [], uv = [], idx = [], n = seg + 1;
  R.forEach((r, j) => {
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), e = 2 / r.p;
      const m = lerp(r.f ? r.f(a) : 1, r.f2 ? r.f2(a) : 1, r.t);
      pos.push(r.x + Math.sign(c) * Math.pow(Math.abs(c), e) * Math.max(r.rx, 0.0001) * m, r.y, r.z + Math.sign(s) * Math.pow(Math.abs(s), e) * Math.max(r.rz, 0.0001) * m);
      uv.push(i / seg, j / R.length);
    }
  });
  const up = R[R.length - 1].y >= R[0].y;
  for (let j = 0; j < R.length - 1; j++) for (let i = 0; i < seg; i++) {
    const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
    if (up) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
  }
  const cap = (j, flip) => {
    const r = R[j], base = pos.length / 3; pos.push(r.x, r.y, r.z); uv.push(0.5, 0.5);
    for (let i = 0; i <= seg; i++) { const k = (j * n + i) * 3; pos.push(pos[k], pos[k + 1], pos[k + 2]); uv.push(0, 0); }
    for (let i = 0; i < seg; i++) flip ? idx.push(base, base + 1 + i, base + 2 + i) : idx.push(base, base + 2 + i, base + 1 + i);
  };
  if (cap0) cap(0, up); if (cap1) cap(R.length - 1, !up);
  let geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
  if (flat) geo = geo.toNonIndexed();
  geo.computeVertexNormals();
  if (!flat) { // weld the seam normals
    const N = geo.attributes.normal;
    for (let j = 0; j < R.length; j++) { const a = j * n, b = a + seg; const v = V(N.getX(a) + N.getX(b), N.getY(a) + N.getY(b), N.getZ(a) + N.getZ(b)).normalize(); N.setXYZ(a, v.x, v.y, v.z); N.setXYZ(b, v.x, v.y, v.z); }
  }
  return geo;
}

// Curved armour plate with thickness: arc of a loft between angles a0..a1. rings: {y, rx, rz, x, z}
export function shell(rings, a0, a1, seg = 10, th = 0.015) {
  const pos = [], idx = [], nr = rings.length, n = seg + 1;
  for (let side = 0; side < 2; side++) for (const r of rings) for (let i = 0; i <= seg; i++) {
    const a = lerp(r.a0 ?? a0, r.a1 ?? a1, i / seg), o = side ? -th : 0;
    pos.push((r.x || 0) + Math.cos(a) * (r.rx + o), r.y, (r.z || 0) + Math.sin(a) * (r.rz + o));
  }
  const S = nr * n, up = rings[nr - 1].y > rings[0].y;
  const q = (a, b, c, d) => (up ? idx.push(a, c, b, b, c, d) : idx.push(a, b, c, b, d, c));
  for (let j = 0; j < nr - 1; j++) for (let i = 0; i < seg; i++) { const a = j * n + i; q(a, a + 1, a + n, a + n + 1); q(S + a + 1, S + a, S + a + n + 1, S + a + n); }
  for (let i = 0; i < seg; i++) { q(S + i, S + i + 1, i, i + 1); const t = (nr - 1) * n + i; q(t, t + 1, S + t, S + t + 1); }
  for (let j = 0; j < nr - 1; j++) { const a = j * n, b = a + n; q(S + a, a, S + b, b); const c = a + seg, d = c + n; q(c, S + c, d, S + d); }
  let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  return creased(g, 0.7);
}

// Normals smoothed only across edges below `angle`.
export function creased(geo, angle = 0.6) {
  const g = geo.index ? geo.toNonIndexed() : geo, P = g.attributes.position, n = P.count, map = new Map(), fn = [];
  const a = V(), b = V(), c = V(), cosA = Math.cos(angle), N = new Float32Array(n * 3);
  const key = (i) => `${Math.round(P.getX(i) * 1e4)},${Math.round(P.getY(i) * 1e4)},${Math.round(P.getZ(i) * 1e4)}`;
  for (let i = 0; i < n; i += 3) {
    a.fromBufferAttribute(P, i); b.fromBufferAttribute(P, i + 1); c.fromBufferAttribute(P, i + 2);
    const f = c.clone().sub(b).cross(a.clone().sub(b)); f.u = f.clone().normalize(); fn.push(f);
    for (let k = 0; k < 3; k++) { const s = key(i + k); (map.get(s) || map.set(s, []).get(s)).push(f); }
  }
  for (let i = 0; i < n; i++) { const f = fn[(i / 3) | 0]; a.set(0, 0, 0); for (const o of map.get(key(i))) if (o.u.dot(f.u) >= cosA) a.add(o); a.normalize(); N[i * 3] = a.x; N[i * 3 + 1] = a.y; N[i * 3 + 2] = a.z; }
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); return g;
}

// Tapered tube along points [[x,y,z,r],...]
export function tube(pts, seg = 8, sub = 5, ridged = 0) {
  const c = new THREE.CatmullRomCurve3(pts.map((p) => V(p[0], p[1], p[2]))), N = (pts.length - 1) * sub;
  const fr = c.computeFrenetFrames(N, false), pos = [], idx = [], uv = [];
  for (let j = 0; j <= N; j++) {
    const t = j / N, p = c.getPoint(t), f = t * (pts.length - 1), i0 = Math.min(Math.floor(f), pts.length - 2), r = lerp(pts[i0][3], pts[i0 + 1][3], f - i0);
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2, rr = r * (1 + ridged * Math.sin(a * 3 + j * 0.5) + ridged * 0.6 * Math.sin(a * 5 - j * 0.3)), n = fr.normals[j], b = fr.binormals[j];
      pos.push(p.x + (n.x * Math.cos(a) + b.x * Math.sin(a)) * rr, p.y + (n.y * Math.cos(a) + b.y * Math.sin(a)) * rr, p.z + (n.z * Math.cos(a) + b.z * Math.sin(a)) * rr); uv.push(i / seg, j / 4);
    }
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < seg; i++) { const a = j * (seg + 1) + i, b = a + 1, d = a + seg + 1; idx.push(a, b, d, b, d + 1, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

// A rib of a giant, along points [[x,y,z,r],...] that lie near one z: flat like a real rib, with a groove down its inner side, knots, and a torn hollow end if it is broken.
// UVs: once round (0..1), and metres * .3 along, so the grain of the bone can follow it.
export function rib(pts, seed, { seg = 16, sub = 9, broken = false } = {}) {
  const c = new THREE.CatmullRomCurve3(pts.map((p) => V(p[0], p[1], p[2]))), N = (pts.length - 1) * sub, L = c.getLength(), pos = [], idx = [], uv = [], T = V(), O = V(), W = V(), inward = -Math.sign(pts[0][0]) || 1;
  const ring = (t, k, back) => {
    const p = c.getPoint(t), f = t * (pts.length - 1), i0 = Math.min(Math.floor(f), pts.length - 2), r = lerp(pts[i0][3], pts[i0 + 1][3], f - i0) * k; c.getTangent(t, T); O.set(T.y, -T.x, 0).normalize().multiplyScalar(inward); W.crossVectors(T, O).normalize();
    for (let i = 0; i <= seg; i++) {
      const a = (i % seg) / seg * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), knot = 1 + 0.34 * (vnoise(t * L * 0.55 + seed * 7, ca * 0.8 + seed) - 0.5) + 0.16 * (vnoise(t * L * 1.9 + seed * 3, sa * 1.5 + ca + 9) - 0.5), flat = 0.8 * (1 - 0.34 * Math.exp(-((1 - ca) ** 2) * 14)); // ca = 1: the side towards the road
      const o = ca * r * knot * flat, w = sa * r * 1.06 * Math.min(knot, 1.06), b = back * (0.35 + 1.5 * vnoise(i % seg * 1.7 + seed, back * 3));
      pos.push(p.x + O.x * o + W.x * w - T.x * b, p.y + O.y * o + W.y * w - T.y * b, p.z + O.z * o + W.z * w - T.z * b); uv.push(i / seg, t * L * 0.3 - back * 0.3);
    }
  };
  for (let j = 0; j <= N; j++) ring(j / N, 1, broken && j === N ? 0.7 : 0); if (broken) { ring(1, 0.7, 0.75); ring(1, 0.45, 1.5); ring(1, 0.02, 1.7); }
  const rows = pos.length / 3 / (seg + 1); for (let j = 0; j < rows - 1; j++) for (let i = 0; i < seg; i++) { const a = j * (seg + 1) + i, b = a + 1, d = a + seg + 1; idx.push(a, b, d, b, d + 1, d); }
  if (inward > 0) for (let i = 0; i < idx.length; i += 3) { const t = idx[i]; idx[i] = idx[i + 1]; idx[i + 1] = t; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

// Blade with central ridge/fuller, along +Y. prof: [y, halfWidth, halfThickness, xOffset]
export function blade(prof, fuller = 0.45) {
  const pos = [], idx = [];
  for (const [y, w, t, ox = 0] of prof) {
    const f = w * fuller;
    for (const [x, z] of [[w, 0], [f, t], [0, t * 0.55], [-f, t], [-w, 0], [-f, -t], [0, -t * 0.55], [f, -t]]) pos.push(ox + x, y, z);
  }
  for (let j = 0; j < prof.length - 1; j++) for (let i = 0; i < 8; i++) { const a = j * 8 + i, b = j * 8 + ((i + 1) % 8), c = a + 8, d = b + 8; idx.push(a, c, b, b, c, d); }
  let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g = g.toNonIndexed(); g.computeVertexNormals(); return g;
}

export function xf(g, m) { const c = g.clone(); c.applyMatrix4(m); if (m.determinant() < 0) flipWinding(c); return c; }
function flipWinding(g) {
  if (g.index) { const a = g.index.array; for (let i = 0; i < a.length; i += 3) { const t = a[i]; a[i] = a[i + 1]; a[i + 1] = t; } }
  else for (const k in g.attributes) { const at = g.attributes[k], s = at.itemSize, a = at.array; for (let i = 0; i < at.count; i += 3) for (let c = 0; c < s; c++) { const t = a[i * s + c]; a[i * s + c] = a[(i + 1) * s + c]; a[(i + 1) * s + c] = t; } }
}

// Push vertices around with position-coherent noise so stone looks eroded.
export function erode(g, amt, freq = 1, seed = 0) {
  const P = g.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i) * freq + seed, y = P.getY(i) * freq, z = P.getZ(i) * freq;
    P.setXYZ(i, P.getX(i) + (vnoise(x + y * 1.7, z + 11) - 0.5) * amt * 2, P.getY(i) + (vnoise(y + z * 1.3, x + 37) - 0.5) * amt * 2, P.getZ(i) + (vnoise(z + x * 1.1, y + 71) - 0.5) * amt * 2);
  }
  g.computeVertexNormals(); return g;
}

// Box-projected UVs in metres so every stone surface shares one texel density.
export function boxUV(geo, scale = 1) {
  const g = geo.index ? geo.toNonIndexed() : geo, P = g.attributes.position, uv = new Float32Array(P.count * 2);
  const a = V(), b = V(), c = V();
  for (let i = 0; i < P.count; i += 3) {
    a.fromBufferAttribute(P, i); b.fromBufferAttribute(P, i + 1); c.fromBufferAttribute(P, i + 2);
    const n = c.clone().sub(b).cross(a.clone().sub(b)), ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    [a, b, c].forEach((p, k) => { const o = (i + k) * 2; if (ay > ax && ay > az) { uv[o] = p.x; uv[o + 1] = p.z; } else if (ax > az) { uv[o] = p.z; uv[o + 1] = p.y; } else { uv[o] = p.x; uv[o + 1] = p.y; } uv[o] *= scale; uv[o + 1] *= scale; });
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g;
}

export function clean(g) { const o = g.index ? g.toNonIndexed() : g.clone(); for (const k of Object.keys(o.attributes)) if (!['position', 'normal', 'uv'].includes(k)) o.deleteAttribute(k); if (!o.attributes.normal) o.computeVertexNormals(); if (!o.attributes.uv) o.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(o.attributes.position.count * 2), 2)); o.morphAttributes = {}; return o; }
export const merge = (gs) => mergeGeometries(gs.map(clean), false);

// Joins identical vertices (every attribute equal) into an indexed mesh; roughly halves vertex work.
export function weld(g) {
  if (g.index) return g; const names = Object.keys(g.attributes), A = names.map((n) => g.attributes[n]), n = A[0].count; const q = A.map((a, i) => (names[i] === 'position' ? 2048 : names[i] === 'uv' ? 4096 : names[i] === 'skinIndex' ? 1 : 256));
  const w = A.reduce((s, a) => s + a.itemSize, 0), K = new Int32Array(n * w); let o = 0; A.forEach((a, k) => { const s = a.itemSize, d = a.array; for (let i = 0; i < n; i++) for (let c = 0; c < s; c++) K[i * w + o + c] = Math.round(d[i * s + c] * q[k]); o += s; });
  let cap = 1; while (cap < n * 2) cap *= 2; const T = new Int32Array(cap).fill(-1), idx = new Uint32Array(n), keep = new Uint32Array(n); let m = 0;
  for (let i = 0; i < n; i++) { let h = 17; for (let c = 0; c < w; c++) h = Math.imul(h ^ K[i * w + c], 0x9e3779b1) ^ (h >>> 15); h = (h ^ (h >>> 13)) & (cap - 1);
    for (;;) { const e = T[h]; if (e < 0) { T[h] = m; keep[m] = i; idx[i] = m++; break; } const j = keep[e]; let same = true; for (let c = 0; c < w; c++) if (K[i * w + c] !== K[j * w + c]) { same = false; break; } if (same) { idx[i] = e; break; } h = (h + 1) & (cap - 1); } }
  const r = new THREE.BufferGeometry(); A.forEach((a, k) => { const s = a.itemSize, d = new a.array.constructor(m * s); for (let i = 0; i < m; i++) for (let c = 0; c < s; c++) d[i * s + c] = a.array[keep[i] * s + c]; r.setAttribute(names[k], new THREE.BufferAttribute(d, s, a.normalized)); });
  r.setIndex(new THREE.BufferAttribute(m < 65536 ? new Uint16Array(idx) : idx, 1)); r.userData = g.userData; return r;
}

/** For weak graphics chips, where vertices cost more than pixels: keeps about `keep` of the triangles as long as no surface moves further than `err` (metres, or a share of the size without `metres`).
 * Only the index changes, so skin weights, colours and texture coordinates stay as they are. */
export async function lighten(meshes, keep, err = 0.012, metres = false) {
  const { MeshoptSimplifier: S } = await import('three/addons/libs/meshopt_simplifier.module.js'); await S.ready;
  for (const g of new Set(meshes.map((m) => m.geometry))) {
    const p = g.attributes.position; if (!g.index || g.index.count < 1500) continue; const P = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { P[i * 3] = p.getX(i); P[i * 3 + 1] = p.getY(i); P[i * 3 + 2] = p.getZ(i); }
    const [idx] = S.simplify(new Uint32Array(g.index.array), P, 3, Math.floor((g.index.count * keep) / 3) * 3, err, metres ? ['ErrorAbsolute'] : []); if (idx.length) g.setIndex(new THREE.BufferAttribute(p.count < 65536 ? new Uint16Array(idx) : idx, 1));
  }
}
/** On weak machines a character's pictures come down to `size` before they reach the graphics card: a quarter of the memory, and no difference at the size he is drawn. */
export async function shrink(root, size = 1024) {
  const seen = new Set(), jobs = []; root.traverse((o) => { for (const m of o.material ? [o.material].flat() : []) for (const k in m) { const t = m[k], i = t?.isTexture && t.image; if (!i?.width || i.width <= size || seen.has(t.source)) continue; seen.add(t.source); jobs.push(createImageBitmap(i, { resizeWidth: size, resizeHeight: Math.round((i.height * size) / i.width), resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).then((b) => { t.source.data = b; t.source.needsUpdate = true; i.close?.(); }).catch(() => {})); } }); await Promise.all(jobs);
}
