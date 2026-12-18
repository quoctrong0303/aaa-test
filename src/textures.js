// Procedural texture factory: tileable value-noise fBm on the CPU, packed into
// albedo (sRGB), ORM (R=AO, G=roughness, B=metalness) and tangent-space normal maps.
import * as THREE from 'three';

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

export class Noise {
  constructor(seed = 1) {
    const r = rng(seed);
    this.v = new Float32Array(4096);
    for (let i = 0; i < 4096; i++) this.v[i] = r();
  }
  // tileable value noise with integer period
  n(x, y, per = 256) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), w = yf * yf * (3 - 2 * yf);
    const m = (a) => ((a % per) + per) % per;
    const x0 = m(xi), x1 = m(xi + 1), y0 = m(yi), y1 = m(yi + 1);
    const h = (a, b) => this.v[((a * 73856093) ^ (b * 19349663)) & 4095];
    const a = h(x0, y0), b = h(x1, y0), c = h(x0, y1), d = h(x1, y1);
    return a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w;
  }
  fbm(x, y, oct = 5, per = 4) {
    let s = 0, a = 0.5, f = 1, t = 0;
    for (let i = 0; i < oct; i++) {
      s += a * this.n(x * f, y * f, per * f);
      t += a; a *= 0.5; f *= 2;
    }
    return s / t;
  }
  // cellular-ish (worley) for cracks / pebbles, tileable
  cell(x, y, per) {
    const xi = Math.floor(x), yi = Math.floor(y);
    let d1 = 9, d2 = 9;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const cx = xi + i, cy = yi + j;
      const mx = ((cx % per) + per) % per, my = ((cy % per) + per) % per;
      const k = ((mx * 7919) ^ (my * 104729)) & 4095;
      const px = cx + this.v[k], py = cy + this.v[(k + 17) & 4095];
      const d = Math.hypot(px - x, py - y);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
    }
    return [d1, d2];
  }
}

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
export const TX = { clamp, sstep, mix };

function dataTex(data, size, srgb, aniso) {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = aniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

// fn(u, v, out) fills out = {h, r, g, b, rough, metal, ao, a}
export function genSet(size, fn, { normalStrength = 2, aniso = 8, alpha = false } = {}) {
  const N = size * size;
  const alb = new Uint8Array(N * 4), orm = new Uint8Array(N * 4), nor = new Uint8Array(N * 4);
  const H = new Float32Array(N);
  const o = {};
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    o.h = 0.5; o.r = o.g = o.b = 0.5; o.rough = 0.8; o.metal = 0; o.ao = 1; o.a = 1;
    fn(x / size, y / size, o);
    const i = y * size + x, k = i * 4;
    H[i] = o.h;
    alb[k] = clamp(o.r) * 255; alb[k + 1] = clamp(o.g) * 255; alb[k + 2] = clamp(o.b) * 255; alb[k + 3] = clamp(o.a) * 255;
    orm[k] = clamp(o.ao) * 255; orm[k + 1] = clamp(o.rough) * 255; orm[k + 2] = clamp(o.metal) * 255; orm[k + 3] = 255;
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const xl = (x - 1 + size) % size, xr = (x + 1) % size, yu = (y - 1 + size) % size, yd = (y + 1) % size;
    const ks = normalStrength * size / 512 * 0.9;
    const dx = (H[y * size + xr] - H[y * size + xl]) * ks;
    const dy = (H[yd * size + x] - H[yu * size + x]) * ks;
    let nx = -dx, ny = dy, nz = 1;
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const k = (y * size + x) * 4;
    nor[k] = (nx * 0.5 + 0.5) * 255; nor[k + 1] = (ny * 0.5 + 0.5) * 255; nor[k + 2] = (nz * 0.5 + 0.5) * 255; nor[k + 3] = 255;
  }
  return {
    map: dataTex(alb, size, true, aniso),
    orm: dataTex(orm, size, false, aniso),
    normal: dataTex(nor, size, false, aniso),
  };
}

export function grayTex(size, fn) {
  const d = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const v = clamp(fn(x / size, y / size)) * 255, k = (y * size + x) * 4;
    d[k] = d[k + 1] = d[k + 2] = v; d[k + 3] = 255;
  }
  return dataTex(d, size, false, 4);
}

// ---------- Library of surfaces ----------
export function buildTextures(q) {
  const S = q.texSize; // 512 or 1024
  const A = q.aniso;
  const nz = new Noise(7), nz2 = new Noise(31), nz3 = new Noise(99);
  const T = {};

  // Raw cast concrete: blotchy, pitted, formwork seams
  T.concrete = genSet(S, (u, v, o) => {
    const b = nz.fbm(u * 6, v * 6, 6, 6);
    const fine = nz2.fbm(u * 48, v * 48, 3, 48);
    const [d1] = nz3.cell(u * 40, v * 40, 40);
    const pit = d1 < 0.12 ? (0.12 - d1) * 3 : 0;
    const seam = Math.abs(((v * 2) % 1) - 0.5) < 0.004 ? 1 : 0;
    const stain = sstep(0.55, 0.75, nz2.fbm(u * 3 + 3, v * 3, 4, 3));
    let c = 0.3 + b * 0.12 + fine * 0.035 - stain * 0.08 - seam * 0.05 - pit * 0.6;
    o.r = c * 1.0; o.g = c * 0.985; o.b = c * 0.96;
    o.h = b * 0.3 + fine * 0.12 - pit * 1.2 - seam * 0.3;
    o.rough = 0.78 + fine * 0.15 + stain * 0.05;
    o.ao = 1 - pit * 2 - seam * 0.3;
  }, { normalStrength: 3, aniso: A });

  // Painted plaster with damage revealing concrete / brick
  T.plaster = genSet(S, (u, v, o) => {
    const dmg = nz.fbm(u * 2 + 11, v * 2 + 5, 6, 2) * 0.8 + nz2.fbm(u * 8, v * 8, 3, 8) * 0.2;
    const peel = sstep(0.58, 0.6, dmg);
    const edge = sstep(0.55, 0.58, dmg) * (1 - peel);
    const grime = nz2.fbm(u * 5, v * 5, 5, 5);
    const fine = nz3.fbm(u * 64, v * 64, 2, 64);
    // brick underneath
    const bu = u * 8 + (Math.floor(v * 16) % 2) * 0.5, bv = v * 16;
    const mortar = (Math.abs((bu % 1) - 0.5) > 0.46 || Math.abs((bv % 1) - 0.5) > 0.42) ? 1 : 0;
    const bc = nz3.n(Math.floor(bu) * 3.1, Math.floor(bv) * 1.7, 256);
    const paint = [0.5 - grime * 0.12, 0.49 - grime * 0.12, 0.45 - grime * 0.13];
    const brick = mortar ? [0.36, 0.35, 0.33] : [0.3 + bc * 0.08, 0.18 + bc * 0.04, 0.14];
    o.r = mix(paint[0], brick[0], peel) - edge * 0.15 + fine * 0.03;
    o.g = mix(paint[1], brick[1], peel) - edge * 0.15 + fine * 0.03;
    o.b = mix(paint[2], brick[2], peel) - edge * 0.14 + fine * 0.03;
    o.h = 0.6 - peel * 0.4 - mortar * peel * 0.2 + fine * 0.05 + edge * 0.15;
    o.rough = mix(0.72, 0.92, peel) + fine * 0.05;
    o.ao = 1 - mortar * peel * 0.4 - edge * 0.2;
  }, { normalStrength: 4, aniso: A });

  // Pool mosaic: 8x8 small tiles per texture, aqua/white with grimy grout + missing tiles
  T.poolTile = genSet(S, (u, v, o) => {
    const n = 8, tu = u * n, tv = v * n;
    const fu = tu % 1, fv = tv % 1, iu = Math.floor(tu), iv = Math.floor(tv);
    const g = 0.06;
    const grout = (fu < g || fu > 1 - g || fv < g || fv > 1 - g) ? 1 : 0;
    const rnd = nz.v[(iu * 31 + iv * 17) & 4095];
    const missing = nz.v[(iu * 13 + iv * 71 + 5) & 4095] > 0.965;
    const grime = nz2.fbm(u * 4, v * 4, 5, 4);
    const bevel = Math.min(fu, 1 - fu, fv, 1 - fv);
    let c = rnd < 0.3 ? [0.78, 0.86, 0.86] : [0.32 + rnd * 0.08, 0.6 + rnd * 0.06, 0.66 + rnd * 0.05];
    if (grout) c = [0.33 - grime * 0.12, 0.33 - grime * 0.12, 0.3 - grime * 0.1];
    if (missing) c = [0.3, 0.3, 0.29];
    const dirt = sstep(0.45, 0.8, grime) * 0.25;
    o.r = c[0] - dirt; o.g = c[1] - dirt; o.b = c[2] - dirt * 0.8;
    o.h = grout || missing ? 0.2 : 0.5 + Math.min(bevel * 6, 0.3);
    o.rough = grout || missing ? 0.9 : 0.12 + dirt * 1.5 + rnd * 0.06;
    o.ao = grout ? 0.6 : 1;
  }, { normalStrength: 2.5, aniso: A });

  // Large worn floor tiles (2.4m per repeat → 8 tiles of 30cm)
  T.floorTile = genSet(S, (u, v, o) => {
    const n = 8, tu = u * n, tv = v * n;
    const fu = tu % 1, fv = tv % 1, iu = Math.floor(tu), iv = Math.floor(tv);
    const g = 0.015;
    const grout = (fu < g || fu > 1 - g || fv < g || fv > 1 - g) ? 1 : 0;
    const rnd = nz.v[(iu * 29 + iv * 43) & 4095];
    const grime = nz2.fbm(u * 6, v * 6, 6, 6);
    const speck = nz3.fbm(u * 128, v * 128, 2, 128);
    const [c1, c2] = nz3.cell(u * 10 + 0.5, v * 10, 10);
    const crack = rnd > 0.75 && (c2 - c1) < 0.03 ? 1 : 0;
    let base = 0.34 + rnd * 0.05 + speck * 0.025 - grime * 0.14;
    if (grout || crack) base = 0.18;
    o.r = base * 1.02; o.g = base * 0.98; o.b = base * 0.92;
    o.h = grout || crack ? 0.2 : 0.5 + speck * 0.03;
    o.rough = grout || crack ? 0.95 : 0.35 + grime * 0.4 + speck * 0.1;
    o.ao = grout ? 0.7 : 1;
  }, { normalStrength: 2, aniso: A });

  // Rusted painted steel
  T.rust = genSet(S >> 1, (u, v, o) => {
    const r = nz.fbm(u * 5, v * 5, 6, 5);
    const r2 = nz2.fbm(u * 30, v * 30, 3, 30);
    const rust = sstep(0.42, 0.6, r + r2 * 0.2);
    const paint = [0.16, 0.24, 0.22];
    const rc = [0.32 + r2 * 0.15, 0.15 + r2 * 0.06, 0.07];
    o.r = mix(paint[0], rc[0], rust); o.g = mix(paint[1], rc[1], rust); o.b = mix(paint[2], rc[2], rust);
    o.h = rust * (0.4 + r2 * 0.6);
    o.rough = mix(0.45, 0.95, rust);
    o.metal = mix(0.75, 0.15, rust);
  }, { normalStrength: 5, aniso: A });

  // Weathered wood planks (grain runs along v)
  T.wood = genSet(S >> 1, (u, v, o) => {
    const plank = Math.floor(u * 5);
    const pr = nz.v[(plank * 37) & 4095];
    const fu = (u * 5) % 1;
    const warp = nz2.fbm(u * 6 + pr * 9, v * 3, 3, 6) * 0.6;
    const grain = nz2.fbm(fu * 2 + warp + pr * 13, v * 24, 3, 24);
    const lines = Math.pow(Math.abs(Math.sin((fu * 9 + warp * 3 + pr * 5) * Math.PI)), 6);
    const gap = fu < 0.025 || fu > 0.975 ? 1 : 0;
    const weather = nz3.fbm(u * 3, v * 3, 5, 3);
    const grey = sstep(0.45, 0.75, weather);
    let c = 0.3 + pr * 0.07 + grain * 0.08 - lines * 0.05;
    o.r = mix(c * 1.05, c * 0.82, grey); o.g = mix(c * 0.8, c * 0.8, grey); o.b = mix(c * 0.6, c * 0.76, grey);
    if (gap) { o.r = o.g = o.b = 0.05; }
    o.h = grain * 0.25 - lines * 0.1 - gap;
    o.rough = 0.72 + weather * 0.2;
    o.ao = gap ? 0.3 : 1;
  }, { normalStrength: 2, aniso: A });

  // Outdoor ground: soil, gravel, dry grass patches
  T.ground = genSet(S, (u, v, o) => {
    const g = nz.fbm(u * 8, v * 8, 6, 8);
    const f = nz2.fbm(u * 64, v * 64, 3, 64);
    const [d1] = nz3.cell(u * 60, v * 60, 60);
    const pebble = d1 < 0.25 ? 1 - d1 / 0.25 : 0;
    const grass = sstep(0.45, 0.6, g);
    o.r = mix(0.24, 0.18, grass) + f * 0.06 + pebble * 0.08;
    o.g = mix(0.2, 0.24, grass) + f * 0.06 + pebble * 0.07;
    o.b = mix(0.15, 0.1, grass) + f * 0.04 + pebble * 0.07;
    o.h = pebble * 0.6 + f * 0.3;
    o.rough = 0.9 - pebble * 0.2;
    o.ao = 1 - (1 - pebble) * 0.1;
  }, { normalStrength: 3, aniso: A });

  // Moss decal (alpha)
  T.moss = genSet(256, (u, v, o) => {
    const dx = u - 0.5, dy = v - 0.5;
    const rad = Math.hypot(dx, dy) * 2;
    const n = nz.fbm(u * 8, v * 8, 6, 8);
    const f = nz2.fbm(u * 64, v * 64, 2, 64);
    const a = sstep(0.0, 0.25, (1 - rad) * 0.9 + n * 0.6 - 0.45);
    o.r = 0.09 + f * 0.06; o.g = 0.12 + n * 0.07 + f * 0.05; o.b = 0.04;
    o.a = a; o.h = a * f; o.rough = 1;
  }, { normalStrength: 6, aniso: 2 });

  // Leaf sprite (alpha)
  T.leaf = genSet(128, (u, v, o) => {
    const x = (u - 0.5) * 2, y = (v - 0.5) * 2.0;
    const w = 0.55 * Math.sin(Math.PI * (y * 0.5 + 0.5));
    const inside = Math.abs(x) < w ? 1 : 0;
    const vein = Math.abs(x) < 0.03 ? 1 : 0;
    const n = nz.fbm(u * 6, v * 6, 4, 6);
    o.r = 0.25 + n * 0.25; o.g = 0.32 + n * 0.12; o.b = 0.08;
    if (vein) { o.r += 0.06; o.g += 0.06; }
    o.a = inside; o.h = vein * 0.3; o.rough = 0.6;
  }, { normalStrength: 2, aniso: 2 });

  // World-space puddle mask (24m period) shared by floor shader and SSR pass
  T.puddle = grayTex(256, (u, v) => sstep(0.56, 0.62, nz.fbm(u * 5 + 2, v * 5 + 9, 5, 5)));

  // Flashlight cookie: hot centre, rings, lens dirt
  {
    const s = 256, d = new Uint8Array(s * s * 4);
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const dx = x / s - 0.5, dy = y / s - 0.5, r = Math.hypot(dx, dy) * 2;
      let v = sstep(1.0, 0.25, r) * 0.6 + sstep(0.5, 0.0, r) * 0.5;
      v += Math.sin(r * 40) * 0.04 * sstep(1, 0.3, r);
      v *= 0.9 + nz.fbm(x / s * 6, y / s * 6, 3, 6) * 0.2;
      const k = (y * s + x) * 4, c = clamp(v) * 255;
      d[k] = c; d[k + 1] = c * 0.97; d[k + 2] = c * 0.9; d[k + 3] = 255;
    }
    T.cookie = new THREE.DataTexture(d, s, s);
    T.cookie.colorSpace = THREE.SRGBColorSpace;
    T.cookie.needsUpdate = true;
  }
  return T;
}
