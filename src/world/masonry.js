import * as THREE from 'three';
import { M, xf, boxUV, erode } from '../gfx/geo.js';
import { mats } from '../gfx/materials.js';
import { rng, clamp } from '../core/utils.js';

// Ruined masonry laid stone by stone. A course is half a metre and a stone about a metre, the size the brick texture draws them,
// so a broken edge always ends on a joint and the loose stones sit in the courses they fell from.
const C = 0.5;

// A hewn block one unit across: flat faces, worn arrises, a little uneven.
export function hewn(seed = 0) {
  const g = new THREE.BoxGeometry(1, 1, 1, 3, 3, 3), P = g.attributes.position, near = (v) => Math.abs(v) > 0.1 && Math.abs(v) < 0.4 ? Math.sign(v) * 0.43 : v;
  for (let i = 0; i < P.count; i++) { const x = near(P.getX(i)), y = near(P.getY(i)), z = near(P.getZ(i)), k = (Math.abs(2 * x) ** 10 + Math.abs(2 * y) ** 10 + Math.abs(2 * z) ** 10) ** -0.1; P.setXYZ(i, x * k, y * k, z * k); }
  return erode(g, 0.022, 3.4, seed * 17);
}

export class Masonry {
  constructor(W) { this.W = W; this.stones = [[], [], []]; this.R = rng(207); }

  stone(m, x, y, z, w, h, d, loose = 0) {
    const R = this.R, t = loose * 0.12;
    this.stones[(R() * 3) | 0].push(m.clone().multiply(M(x, y, z, R.range(-t, t), R.range(-t, t) * 1.6 + (R() < 0.5 ? Math.PI : 0), R.range(-t, t), w, h, d)));
  }

  // top(u): wanted height at u across the wall. inner: the outline of a gateway, walked right to left. windows: [centre, half width, sill, spring, point].
  wall(m, { x0, x1, y0, top, depth, zone, inner = [], windows = [], tooth = 0.6, proud = 0.05, torn = true }) {
    const R = this.R, n = Math.round((x1 - x0) / C), H = [], s = new THREE.Shape(), hd = depth / 2;
    for (let i = 0; i < n; i++) H.push(Math.round(top(x0 + (i + 0.5) * C) / C) * C);
    s.moveTo(x0, y0); H.forEach((h, i) => { s.lineTo(x0 + i * C, h); s.lineTo(x0 + (i + 1) * C, h); }); s.lineTo(x1, y0); inner.forEach(([a, b]) => s.lineTo(a, b));
    for (const [c, w, a, b, p] of windows) { const q = new THREE.Path(); q.moveTo(c - w, a); q.lineTo(c + w, a); q.lineTo(c + w, b); q.lineTo(c, p); q.lineTo(c - w, b); q.lineTo(c - w, a); s.holes.push(q); }
    // texture laid in the wall's own frame before it is turned, so the courses stay level and square on every wall
    const g = boxUV(new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false }).translate(0, 0, -hd), 0.25); this.W.add('brick', g, m, 0, zone);
    if (this.W.cheap) return;
    const open = (x, y) => windows.some(([c, w, a, , p]) => Math.abs(x - c) < w + 0.6 && y > a - 0.5 && y < p + 0.5) || (inner.length > 0 && Math.abs(x) < Math.abs(inner[0][0]) + 0.6 && y < Math.max(...inner.map((q) => q[1])) + 0.7);
    for (let i = 0; i < n; i++) {
      const x = x0 + (i + 0.5) * C, h = H[i], l = i ? H[i - 1] : y0, r = i < n - 1 ? H[i + 1] : y0;
      // what is left of the next course
      if (R() < tooth && !(i && H[i - 1] === h && R() < 0.35)) { const deep = R() < 0.45; this.stone(m, x + R.range(-0.08, 0.08), h + 0.2, deep ? 0 : R.range(-0.22, 0.22) * depth, R.range(0.5, 0.95), R.range(0.36, 0.5), deep ? depth * 1.03 : depth * R.range(0.45, 0.7), 1); }
      // teeth left standing out of a torn side
      for (const [lo, d] of [[l, -1], [r, 1]]) if (torn || (d < 0 ? i > 0 : i < n - 1)) for (let y = Math.max(lo, y0 + 2) + C, k = i; y < h - 0.1; y += C, k++) if ((Math.round(y / C) + i) % 2 === 0 && R() < 0.85) this.stone(m, x + d * R.range(0.22, 0.4), y - C / 2 + 0.01, R.range(-0.04, 0.04), R.range(0.55, 0.85), 0.47, depth * R.range(0.82, 1.03), 0.25);
      // stones that have worked loose from the face
      for (const f of [-1, 1]) for (let y = Math.max(y0 + 2, 0.25); y < h - 0.4; y += C) if (R() < 0.045 && !open(x, y)) this.stone(m, x, y, f * (hd - 0.2 + R.range(proud * 0.6, proud * 2.4)), R.range(0.7, 0.98), 0.46, 0.42, 0.2);
    }
    // dressed stones round each window: long and short by turns, a sill, and two leaning head stones
    for (const [c, w, a, b, p] of windows) {
      for (const d of [-1, 1]) {
        for (let y = a + C / 2, k = 0; y < b; y += C, k++) if (R() < 0.9) { const L = k % 2 ? 0.72 : 0.42; this.stone(m, c + d * (w + L / 2 - 0.07), y, 0, L, 0.48, depth + 0.06, 0); }
        const dx = w, dy = p - b, len = Math.hypot(dx, dy), k = Math.max(2, Math.round(len / 0.55)), an = Math.atan2(dy, dx) * -d; for (let j = 0; j < k; j++) { if (R() < 0.1) continue; const t = (j + 0.5) / k, q = m.clone().multiply(M(c + d * (w - dx * t), b + dy * t, 0, 0, 0, an)); this.stone(q, 0, 0.17, 0, len / k * 0.97, 0.42, depth + 0.07, 0); }
      }
      this.stone(m, c - w / 2, a - 0.1, 0, w + 0.25, 0.26, depth + 0.16, 0); this.stone(m, c + w / 2, a - 0.1, 0, w + 0.25, 0.26, depth + 0.16, 0);
    }
  }

  // corner stones up a pier, long and short by turns
  quoins(m, x, y0, y1, depth, side) {
    if (this.W.cheap) return;
    for (let y = y0 + C / 2, k = 0; y < y1; y += C, k++) for (const f of [-1, 1]) { if (this.R() < 0.14) continue; const long = (k % 2 === 0) === (f > 0), L = long ? 0.95 : 0.55, D = depth * (long ? 0.36 : 0.62); this.stone(m, x - side * (L / 2 - this.R.range(0.02, 0.07)), y, f * (depth / 2 - D / 2 + 0.035), L, 0.485, D, 0); }
  }

  flush() {
    this.stones.forEach((l, i) => { if (l.length) this.W.inst(boxUV(hewn(i), 0.35), mats.block, l); });
  }
}

// Height of a wall that has been falling down for a long time: a few big collapses, then smaller bites.
export function collapse(R, w, h) {
  const knots = []; for (let i = 0; i <= 5; i++) knots.push(R()); const bite = []; for (let i = 0; i < 40; i++) bite.push(R());
  return (u) => { const t = clamp((u / w + 0.5) * 5, 0, 4.999), i = t | 0, f = t - i, k = knots[i] + (knots[i + 1] - knots[i]) * f * f * (3 - 2 * f), e = Math.min(1, (w / 2 - Math.abs(u)) / 1.6); return Math.max(1.4, h * (0.36 + 0.64 * k) * (0.72 + 0.28 * e) - bite[((u + w / 2) * 1.3) | 0] ** 3 * 1.6); };
}
