// 2.5D collision: circles and oriented boxes with a top height, stored in a uniform grid.
const CELL = 12;
export class Colliders {
  constructor(terrain) { this.t = terrain; this.grid = new Map(); this.n = 0; }
  key(i, j) { return i * 4096 + j; }
  insert(c, r) { this.n++; for (let i = Math.floor((c.x - r) / CELL); i <= Math.floor((c.x + r) / CELL); i++) for (let j = Math.floor((c.z - r) / CELL); j <= Math.floor((c.z + r) / CELL); j++) { const k = this.key(i, j); (this.grid.get(k) || this.grid.set(k, []).get(k)).push(c); } }
  circle(x, z, r, top = 99) { this.insert({ x, z, r, top }, r); }
  box(x, z, hx, hz, rot = 0, top = 99) { this.insert({ x, z, hx, hz, c: Math.cos(rot), s: Math.sin(rot), top, box: true }, Math.hypot(hx, hz)); }
  near(x, z) { return this.grid.get(this.key(Math.floor(x / CELL), Math.floor(z / CELL))) || []; }
  // Push p (with radius) out of every solid. Returns true on contact.
  resolve(p, rad) {
    let hit = false;
    for (let it = 0; it < 2; it++) for (const c of this.near(p.x, p.z)) {
      if (p.y > c.top - 0.3) continue;
      const dx = p.x - c.x, dz = p.z - c.z;
      if (!c.box) { const d = Math.hypot(dx, dz), m = c.r + rad; if (d < m) { const k = d > 1e-4 ? m / d : 1; p.x = c.x + (d > 1e-4 ? dx * k : m); p.z = c.z + dz * k; hit = true; } }
      else {
        let lx = dx * c.c - dz * c.s, lz = dx * c.s + dz * c.c; const qx = Math.max(-c.hx, Math.min(c.hx, lx)), qz = Math.max(-c.hz, Math.min(c.hz, lz)); let ox = lx - qx, oz = lz - qz, d = Math.hypot(ox, oz);
        if (d >= rad) continue; hit = true;
        if (d > 1e-4) { lx = qx + (ox / d) * rad; lz = qz + (oz / d) * rad; } else if (c.hx - Math.abs(lx) < c.hz - Math.abs(lz)) lx = Math.sign(lx || 1) * (c.hx + rad); else lz = Math.sign(lz || 1) * (c.hz + rad);
        p.x = c.x + lx * c.c + lz * c.s; p.z = c.z - lx * c.s + lz * c.c;
      }
    }
    return hit;
  }
  // Move with wall sliding, cliff blocking and step-up. `pos` is mutated.
  move(pos, dx, dz, rad, grounded = true) {
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.3)); let hit = false; dx /= steps; dz /= steps;
    const ok = (x, z) => { const h = this.t.height(x, z), h0 = this.t.height(pos.x, pos.z); return h - Math.max(pos.y, h0) < 0.6 && h > (grounded ? h0 : Math.min(h0, 0)) - 1.1 && h > -5 && !(h > 3.5 && h - h0 > 0.95 * Math.hypot(x - pos.x, z - pos.z)); };
    for (let i = 0; i < steps; i++) {
      if (ok(pos.x + dx, pos.z + dz)) { pos.x += dx; pos.z += dz; } else if (ok(pos.x + dx, pos.z)) { pos.x += dx; hit = true; } else if (ok(pos.x, pos.z + dz)) { pos.z += dz; hit = true; } else hit = true;
      const ox = pos.x, oz = pos.z; if (this.resolve(pos, rad)) { hit = true; if (this.t.height(pos.x, pos.z) < -5) { pos.x = ox; pos.z = oz; } }
    }
    return hit;
  }
  solidAt(x, y, z, pad = 0.25) {
    if (y < this.t.height(x, z) + 0.15) return true;
    for (const c of this.near(x, z)) { if (y > c.top) continue; const dx = x - c.x, dz = z - c.z; if (!c.box) { if (dx * dx + dz * dz < (c.r + pad) ** 2) return true; } else if (Math.abs(dx * c.c - dz * c.s) < c.hx + pad && Math.abs(dx * c.s + dz * c.c) < c.hz + pad) return true; }
    return false;
  }
}
