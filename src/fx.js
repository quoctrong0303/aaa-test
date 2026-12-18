// Visual effects for spells: three.quarks particle systems (pooled templates), procedural
// sprite atlases, lightning bolt ribbons, impact decals, pooled flash lights, camera shake.
import * as THREE from 'three';
import {
  BatchedRenderer, ParticleSystem, ConstantValue, IntervalValue, ConstantColor, ColorRange, RandomColor,
  SphereEmitter, ConeEmitter, PointEmitter, HemisphereEmitter, DonutEmitter, RenderMode,
  ColorOverLife, SizeOverLife, SpeedOverLife, RotationOverLife, FrameOverLife, ApplyForce, OrbitOverLife,
  Noise, Gradient, PiecewiseBezier, Bezier, Vector4, Vector3 as QVec3,
} from 'three.quarks';
import { POOL, poolFloorY } from './world.js';
import { U } from './materials.js';

// ---------------------------------------------------------------- procedural textures
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function tex(c) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true; return t; }
const fr = (x) => x - Math.floor(x);
// GLSL-style smoothstep(edge0, edge1, x); edges may be reversed
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function h2(x, y, s = 0) { return fr(Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453); }
function vn(x, y, s) {
  const ix = Math.floor(x), iy = Math.floor(y); let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = h2(ix, iy, s), b = h2(ix + 1, iy, s), c = h2(ix, iy + 1, s), d = h2(ix + 1, iy + 1, s);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
function fbm(x, y, s, o = 5) { let v = 0, a = 0.5, n = 0; for (let i = 0; i < o; i++) { v += a * vn(x, y, s + i * 13); n += a; x *= 2.02; y *= 2.02; a *= 0.5; } return v / n; }

function glowTex() {
  const [c, g] = canvas(128, 128);
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, 'rgba(255,255,255,0.75)');
  gr.addColorStop(0.45, 'rgba(255,255,255,0.18)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return tex(c);
}
function flareTex() {
  const [c, g] = canvas(256, 256); const d = g.createImageData(256, 256);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const u = (x - 128) / 128, v = (y - 128) / 128, r = Math.hypot(u, v);
    const core = Math.exp(-r * r * 30) + 0.35 * Math.exp(-r * 5);
    const rays = Math.exp(-Math.abs(u) * 60) * Math.exp(-Math.abs(v) * 2.2) + Math.exp(-Math.abs(v) * 60) * Math.exp(-Math.abs(u) * 2.2);
    const a = Math.min(1, core + rays * 0.6) * Math.max(0, 1 - r);
    const i = (y * 256 + x) * 4; d.data[i] = d.data[i + 1] = d.data[i + 2] = 255; d.data[i + 3] = a * 255;
  }
  g.putImageData(d, 0, 0); return tex(c);
}
// 4x4 flipbook: billowing puffs that erode over the frames (used for smoke and, brighter, for flame)
function puffAtlas(flame) {
  const T = 128, [c, g] = canvas(T * 4, T * 4); const d = g.createImageData(T * 4, T * 4);
  for (let f = 0; f < 16; f++) {
    const ox = (f % 4) * T, oy = Math.floor(f / 4) * T, t = f / 15;
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
      const u = (x / T) * 2 - 1, v = (y / T) * 2 - 1;
      const vy = flame ? v * 0.8 + 0.15 : v;
      const r = Math.hypot(u * (flame ? 1.25 : 1), vy);
      const n = fbm(u * 2.2 + 3 + t * 1.3, v * 2.2 - t * (flame ? 2.6 : 0.8), 7, 5);
      const edge = 0.95 - t * 0.35;
      let a = ss(edge, edge - 0.55, r + (n - 0.5) * (0.9 + t * 0.6));
      a *= Math.min(1, Math.max(0, (n * 1.3 + 0.55 - t * 0.95) * 3)); // erosion as it ages
      let l = flame ? Math.min(1, 0.45 + (1 - r) * 0.9 + n * 0.3) : 0.6 + n * 0.5 - r * 0.25;
      const i = ((oy + y) * T * 4 + ox + x) * 4;
      d.data[i] = d.data[i + 1] = d.data[i + 2] = Math.max(0, Math.min(1, l)) * 255;
      d.data[i + 3] = Math.max(0, Math.min(1, a)) * 255;
    }
  }
  g.putImageData(d, 0, 0); return tex(c);
}
function ringTex() {
  const [c, g] = canvas(256, 256); const d = g.createImageData(256, 256);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const u = (x - 128) / 128, v = (y - 128) / 128, r = Math.hypot(u, v);
    const n = fbm(Math.atan2(v, u) * 3 + 10, r * 4, 3, 3);
    const a = Math.exp(-Math.pow((r - 0.82) / (0.05 + n * 0.05), 2)) + 0.25 * Math.exp(-Math.pow((r - 0.7) / 0.18, 2)) * n;
    const i = (y * 256 + x) * 4; d.data[i] = d.data[i + 1] = d.data[i + 2] = 255; d.data[i + 3] = Math.min(1, a) * 255;
  }
  g.putImageData(d, 0, 0); return tex(c);
}
function runeCircleTex() {
  const S = 1024, [c, g] = canvas(S, S); g.translate(S / 2, S / 2);
  g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineCap = 'round'; g.shadowColor = '#fff'; g.shadowBlur = 14;
  const circ = (r, w) => { g.lineWidth = w; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke(); };
  circ(490, 7); circ(462, 3); circ(330, 5); circ(305, 2); circ(140, 4);
  // two interlocked triangles and a seven-point star
  g.lineWidth = 4;
  for (const off of [0, Math.PI]) { g.beginPath(); for (let k = 0; k <= 3; k++) { const a = off + k * Math.PI * 2 / 3 - Math.PI / 2; g[k ? 'lineTo' : 'moveTo'](Math.cos(a) * 330, Math.sin(a) * 330); } g.stroke(); }
  g.beginPath(); for (let k = 0; k <= 7; k++) { const a = k * Math.PI * 6 / 7 - Math.PI / 2; g[k ? 'lineTo' : 'moveTo'](Math.cos(a) * 300, Math.sin(a) * 300); } g.lineWidth = 2; g.stroke();
  // glyph ring
  let seed = 3;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 36; k++) {
    const a = (k / 36) * Math.PI * 2;
    g.save(); g.rotate(a); g.translate(0, -396); g.lineWidth = 3.2;
    g.beginPath();
    const strokes = 2 + Math.floor(rnd() * 3);
    for (let s = 0; s < strokes; s++) {
      const x0 = (rnd() - 0.5) * 34, y0 = (rnd() - 0.5) * 44, x1 = (rnd() - 0.5) * 34, y1 = (rnd() - 0.5) * 44;
      g.moveTo(x0, y0); if (rnd() < 0.4) g.quadraticCurveTo(0, 0, x1, y1); else g.lineTo(x1, y1);
    }
    if (rnd() < 0.5) { g.moveTo(8, -16); g.arc(0, -16, 8, 0, Math.PI * 2); }
    g.stroke(); g.restore();
  }
  for (let k = 0; k < 7; k++) { const a = k * Math.PI * 2 / 7; g.beginPath(); g.arc(Math.cos(a) * 222, Math.sin(a) * 222, 26, 0, Math.PI * 2); g.lineWidth = 3; g.stroke(); }
  return tex(c);
}
function flakeTex() {
  const [c, g] = canvas(64, 64); g.translate(32, 32); g.strokeStyle = '#fff'; g.lineWidth = 2.4; g.lineCap = 'round'; g.shadowColor = '#fff'; g.shadowBlur = 6;
  for (let k = 0; k < 6; k++) { g.save(); g.rotate(k * Math.PI / 3); g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -26); g.moveTo(0, -14); g.lineTo(7, -20); g.moveTo(0, -14); g.lineTo(-7, -20); g.stroke(); g.restore(); }
  return tex(c);
}
// A water droplet is a tiny ball lens. Seen against the sky it shows (1) a nearly clear body, (2) a dark
// rim where rays graze the surface and are totally internally reflected (n = 1.33, critical angle 48.8
// deg, so the outer ~25 % of the radius sends you light from the ground, not the sky), (3) an inverted
// image of the bright sky in its LOWER half, (4) a sharp specular glint of the sun on the near side and
// (5) a focused caustic spot opposite it, where the lens concentrates the light that went through.
function dropTex() {
  const [c, g] = canvas(64, 64), R = 26; g.translate(32, 32);
  let gr = g.createRadialGradient(0, 0, 0, 0, 0, R);
  gr.addColorStop(0, 'rgba(210,232,240,0.16)'); gr.addColorStop(0.72, 'rgba(170,200,214,0.3)'); gr.addColorStop(0.86, 'rgba(40,58,68,0.85)'); gr.addColorStop(1, 'rgba(25,36,44,0)');
  g.fillStyle = gr; g.beginPath(); g.arc(0, 0, R, 0, 7); g.fill();
  g.save(); g.beginPath(); g.arc(0, 0, R * 0.8, 0, 7); g.clip();
  gr = g.createLinearGradient(0, -R, 0, R); gr.addColorStop(0.45, 'rgba(235,248,255,0)'); gr.addColorStop(0.9, 'rgba(235,248,255,0.6)');
  g.fillStyle = gr; g.fillRect(-R, -R, 2 * R, 2 * R); g.restore();
  gr = g.createRadialGradient(-9, -10, 0, -9, -10, 7); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(-20, -20, 22, 22);
  gr = g.createRadialGradient(8, 11, 0, 8, 11, 5); gr.addColorStop(0, 'rgba(255,252,235,0.85)'); gr.addColorStop(1, 'rgba(255,252,235,0)');
  g.fillStyle = gr; g.fillRect(2, 5, 12, 12);
  return tex(c);
}
// A grain of grit, not a blur: an angular fragment (random 7-gon, radii 0.62..1) lit from the upper
// left - a light facet, a mid face and a shadowed face split along its long axis, with a thin bright
// rim on the lit edge (the sun catching the fracture edge).
function gritTex() {
  const [c, g] = canvas(64, 64); g.translate(32, 32);
  const pts = []; for (let k = 0; k < 7; k++) { const a = k / 7 * Math.PI * 2 + (Math.random() - 0.5) * 0.5, r = 24 * (0.62 + 0.38 * Math.random()); pts.push([Math.cos(a) * r, Math.sin(a) * r * 0.8]); }
  const path = () => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); };
  path(); g.fillStyle = 'rgb(120,116,110)'; g.fill();
  g.save(); path(); g.clip();
  g.fillStyle = 'rgb(205,198,186)'; g.beginPath(); g.moveTo(-30, -30); g.lineTo(18, -30); g.lineTo(-30, 14); g.fill();
  g.fillStyle = 'rgb(58,55,52)'; g.beginPath(); g.moveTo(30, 30); g.lineTo(30, -6); g.lineTo(-4, 30); g.fill();
  g.restore();
  path(); g.strokeStyle = 'rgba(255,248,236,0.9)'; g.lineWidth = 1.6; g.setLineDash([22, 60]); g.lineDashOffset = 8; g.stroke();
  return tex(c);
}
function shardTex() {
  const [c, g] = canvas(64, 64); g.fillStyle = '#fff'; g.shadowColor = '#fff'; g.shadowBlur = 8;
  g.beginPath(); g.moveTo(32, 4); g.lineTo(42, 34); g.lineTo(32, 60); g.lineTo(23, 30); g.closePath(); g.fill();
  return tex(c);
}
// decals: 2x2 atlas (scorch, lightning burn, frost, arcane sigil)
function decalAtlas() {
  const T = 256, [c, g] = canvas(T * 2, T * 2); const d = g.createImageData(T * 2, T * 2);
  for (let k = 0; k < 4; k++) {
    const ox = (k % 2) * T, oy = Math.floor(k / 2) * T;
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
      const u = (x / T) * 2 - 1, v = (y / T) * 2 - 1, r = Math.hypot(u, v), a = Math.atan2(v, u);
      const n = fbm(u * 3 + k * 7, v * 3, 11 + k, 5);
      let dark = 0, glow = 0;
      if (k === 0) { // scorch with glowing cracks
        dark = ss(0.95, 0.25, r + (n - 0.5) * 0.7);
        const cr = 1 - Math.abs(2 * fbm(u * 5 + 2, v * 5, 41, 4) - 1);
        glow = ss(0.86, 0.97, cr) * ss(0.75, 0.2, r);
      } else if (k === 1) { // branching burns
        const br = 1 - Math.abs(2 * fbm(a * 2.5 + 5, r * 6, 51, 4) - 1);
        dark = ss(0.9, 0.1, r) * 0.6 + ss(0.8, 0.95, br) * ss(1, 0.2, r);
        glow = ss(0.88, 0.98, br) * ss(0.9, 0.1, r);
      } else if (k === 2) { // frost bloom
        const sp = Math.pow(Math.abs(Math.cos(a * 3 + n * 2)), 8);
        dark = ss(1.0, 0.2, r + (n - 0.5) * 0.5) * (0.55 + 0.45 * sp);
        glow = dark * (0.3 + 0.7 * fbm(u * 9, v * 9, 61, 3));
      } else { // arcane sigil burn
        const ring = Math.exp(-Math.pow((r - 0.78) / 0.03, 2)) + Math.exp(-Math.pow((r - 0.55) / 0.02, 2)) + Math.exp(-Math.pow((r - 0.3) / 0.025, 2));
        const spokes = Math.pow(Math.abs(Math.cos(a * 3.5)), 60) * (r < 0.78 && r > 0.3 ? 1 : 0);
        dark = ss(0.95, 0.4, r) * 0.55 + Math.min(1, ring + spokes) * 0.4;
        glow = Math.min(1, ring + spokes) * (0.6 + 0.4 * n);
      }
      const i = ((oy + y) * T * 2 + ox + x) * 4;
      d.data[i] = Math.min(1, dark) * 255; d.data[i + 1] = Math.min(1, glow) * 255; d.data[i + 2] = n * 255; d.data[i + 3] = 255;
    }
  }
  g.putImageData(d, 0, 0); const t = tex(c); t.flipY = false; return t;
}

// wet marks: 2x1 atlas. R = wetted area, G = film thickness (0..1).
//  tile 0: a golem's sole print - water squeezed out from under the flat sole collects at the rim,
//          so the film is thickest along the edge and thin in the middle where the stone pressed.
//  tile 1: a splash spatter - a soaked centre plus ballistic droplets thrown out radially; small
//          drops fly further (less drag per mass) and land elongated along their direction of travel.
function wetAtlas() {
  const T = 256, [c, g] = canvas(T * 2, T); const d = g.createImageData(T * 2, T);
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const u = (x / T) * 2 - 1, v = (y / T) * 2 - 1;
    // signed distance to a rounded rectangle (the hewn sole), edge broken by noise
    const qx = Math.abs(u) - 0.72, qy = Math.abs(v) - 0.8, r = 0.2;
    const sd = Math.hypot(Math.max(qx + r, 0), Math.max(qy + r, 0)) + Math.min(Math.max(qx + r, qy + r), 0) - r;
    const n = fbm(u * 4 + 3, v * 4, 71, 4);
    const area = ss(0.06, -0.06, sd + (n - 0.5) * 0.16);
    const rim = Math.exp(-Math.pow((sd + 0.08) / 0.09, 2));
    const th = area * Math.min(1, 0.3 + 0.6 * rim + 0.45 * fbm(u * 7, v * 7 + 5, 73, 3));
    const i = (y * T * 2 + x) * 4; d.data[i] = area * 255; d.data[i + 1] = th * 255; d.data[i + 2] = 0; d.data[i + 3] = 255;
  }
  for (let y = 0; y < T; y++) for (let x = T; x < T * 2; x++) { const i = (y * T * 2 + x) * 4; d.data[i + 3] = 255; }
  g.putImageData(d, 0, 0);
  // spatter drawn with ellipses on the right tile (additive on R/G via 'lighter')
  g.save(); g.beginPath(); g.rect(T, 0, T, T); g.clip(); g.translate(T + T / 2, T / 2); g.globalCompositeOperation = 'lighter';
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 9; k++) { // soaked core: overlapping blobs
    const a = rnd() * 6.28, rr = rnd() * 0.16 * T;
    g.fillStyle = 'rgba(150,110,0,1)'; g.beginPath(); g.ellipse(Math.cos(a) * rr, Math.sin(a) * rr, (0.14 + rnd() * 0.1) * T, (0.12 + rnd() * 0.1) * T, a, 0, 6.283); g.fill();
  }
  for (let k = 0; k < 90; k++) { // thrown droplets: radius ~ range, size falls with range
    const a = rnd() * 6.283, f = Math.pow(rnd(), 0.7), rr = (0.28 + 0.68 * f) * T * 0.5;
    const sz = (0.022 - 0.014 * f) * T * (0.6 + rnd() * 0.8), el = 1 + 1.8 * f;
    const sh = 110 + rnd() * 120 | 0;
    g.fillStyle = `rgba(255,${sh},0,1)`; g.beginPath(); g.ellipse(Math.cos(a) * rr, Math.sin(a) * rr, sz * el, sz, a, 0, 6.283); g.fill();
  }
  g.restore();
  const t = tex(c); t.flipY = false; return t;
}

// ---------------------------------------------------------------- helpers for quarks
const C = (r, g, b, a = 1) => new Vector4(r, g, b, a);
const grad = (cols, alphas) => new Gradient(cols.map(([r, g, b, t]) => [new QVec3(r, g, b), t]), alphas);
const curve = (a, b, c, d) => new PiecewiseBezier([[new Bezier(a, b, c, d), 0]]);
const burst = (count, time = 0) => ({ time, count: new ConstantValue(count), cycle: 1, interval: 0.01, probability: 1 });

export class FX {
  constructor(scene, camera, audio) {
    this.scene = scene; this.camera = camera; this.audio = audio;
    this.batch = new BatchedRenderer();
    scene.add(this.batch);
    this.t = {
      glow: glowTex(), flare: flareTex(), smoke: puffAtlas(false), flame: puffAtlas(true), ring: ringTex(),
      rune: runeCircleTex(), flake: flakeTex(), shard: shardTex(), drop: dropTex(), grit: gritTex(), decal: decalAtlas(), wet: wetAtlas(),
    };
    const add = (map) => new THREE.MeshBasicMaterial({ map, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    const alpha = (map) => new THREE.MeshBasicMaterial({ map, transparent: true, blending: THREE.NormalBlending, depthWrite: false, fog: false });
    this.m = {
      glow: add(this.t.glow), flare: add(this.t.flare), flame: add(this.t.flame), ring: add(this.t.ring),
      rune: add(this.t.rune), flake: add(this.t.flake), shard: add(this.t.shard),
      smoke: alpha(this.t.smoke), dark: alpha(this.t.glow), drop: alpha(this.t.drop), grit: alpha(this.t.grit), mist: alpha(this.t.smoke), ringA: alpha(this.t.ring),
    };
    this.pools = {};
    this.defineTemplates();
    this.lights = [];
    for (let i = 0; i < 3; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 22, 2);
      l.layers.enableAll(); scene.add(l);
      this.lights.push({ l, t: 1, dur: 1, peak: 0, flicker: 0, follow: null });
    }
    this.lightIdx = 0;
    this.bolts = [];
    this.boltMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide,
      uniforms: { uCol: { value: new THREE.Color() }, uI: { value: 1 } },
      vertexShader: `attribute float aEdge; varying float vE; void main(){ vE = aEdge; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 uCol; uniform float uI; varying float vE;
        void main(){ float e = 1.0-abs(vE); float core = smoothstep(0.55,1.0,e); float halo = e*e;
          gl_FragColor = vec4((uCol*halo*0.9 + vec3(1.0)*core*2.4)*uI, 1.0); }`,
    });
    this.decals = [];
    this.decalMats = [];
    this.trauma = 0; this.shakeT = 0;
  }

  // pooled particle systems: each template builds `n` instances that are restarted on demand
  pool(name, n, make) { const list = []; for (let i = 0; i < n; i++) { const ps = make(); ps.emitter.visible = true; this.scene.add(ps.emitter); this.batch.addSystem(ps); ps.stop(); list.push(ps); } this.pools[name] = { list, i: 0 }; }
  play(name, pos, opts = {}) {
    const p = this.pools[name]; const ps = p.list[p.i]; p.i = (p.i + 1) % p.list.length;
    ps.emitter.position.copy(pos);
    if (opts.dir) ps.emitter.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), opts.dir);
    else ps.emitter.quaternion.identity();
    ps.emitter.scale.setScalar(opts.scale || 1);
    ps.emitter.updateMatrixWorld(true);
    if (opts.color && ps._setColor) ps._setColor(opts.color);
    ps.restart(); ps.play();
    ps.emissionState.previousWorldPos = undefined; ps.emissionState.travelDistance = 0;
    return ps;
  }
  sys(o) {
    return new ParticleSystem(Object.assign({
      duration: 1, looping: false, worldSpace: true, shape: new PointEmitter(), renderMode: RenderMode.BillBoard,
      startLife: new ConstantValue(1), startSpeed: new ConstantValue(0), startSize: new ConstantValue(1),
      startColor: new ConstantColor(C(1, 1, 1, 1)), emissionOverTime: new ConstantValue(0), behaviors: [],
    }, o));
  }

  defineTemplates() {
    const m = this.m;
    const tile = { uTileCount: 4, vTileCount: 4 };
    // ---------- generic bursts
    this.pool('flash', 6, () => this.sys({
      duration: 0.2, material: m.flare, startLife: new ConstantValue(0.2), startSize: new IntervalValue(3.2, 4.2),
      startRotation: new IntervalValue(0, 6.28), emissionBursts: [burst(1)],
      behaviors: [new SizeOverLife(curve(0.6, 1.0, 0.8, 0.0)), new ColorOverLife(grad([[1, 1, 1, 0], [1, 1, 1, 1]], [[1, 0], [0, 1]]))],
    }));
    this.pool('ring', 6, () => this.sys({
      duration: 0.1, material: m.ring, renderMode: RenderMode.HorizontalBillBoard, startLife: new ConstantValue(0.55),
      startSize: new ConstantValue(11), emissionBursts: [burst(1)], startColor: new ConstantColor(C(1, 1, 1, 1)),
      behaviors: [new SizeOverLife(curve(0.05, 0.6, 0.9, 1.0)), new ColorOverLife(grad([[1, 1, 1, 0], [1, 1, 1, 1]], [[1, 0], [0.6, 0.4], [0, 1]]))],
    }));
    this.pool('dust', 6, () => this.sys({ // debris dust (rock-coloured, normal blended)
      duration: 0.2, material: m.smoke, ...tile, shape: new SphereEmitter({ radius: 0.6 }),
      startLife: new IntervalValue(1.4, 2.6), startSpeed: new IntervalValue(0.6, 2.6), startSize: new IntervalValue(0.7, 1.6),
      startRotation: new IntervalValue(0, 6.28), startColor: new ColorRange(C(0.42, 0.39, 0.35, 0.55), C(0.3, 0.28, 0.26, 0.4)),
      emissionBursts: [burst(22)],
      behaviors: [new SizeOverLife(curve(0.5, 1.2, 1.6, 2.0)), new ColorOverLife(grad([[1, 1, 1, 0], [1, 1, 1, 1]], [[0, 0], [1, 0.1], [0.6, 0.5], [0, 1]])),
        new SpeedOverLife(curve(1, 0.4, 0.15, 0.05)), new RotationOverLife(new IntervalValue(-0.6, 0.6)), new FrameOverLife(curve(0, 5, 10, 15)),
        new ApplyForce(new QVec3(0, 1, 0), new ConstantValue(0.35))],
    }));
    this.pool('chips', 6, () => this.sys({ // tiny rock chips flung out
      duration: 0.1, material: m.grit,
      shape: new SphereEmitter({ radius: 0.3 }), startLife: new IntervalValue(0.6, 1.3), startSpeed: new IntervalValue(4, 11),
      startSize: new IntervalValue(0.04, 0.1), startRotation: new IntervalValue(0, 6.28), startColor: new ColorRange(C(0.5, 0.48, 0.45, 1), C(0.85, 0.82, 0.78, 1)),
      emissionBursts: [burst(40)],
      behaviors: [new ApplyForce(new QVec3(0, -1, 0), new ConstantValue(9.81)), new RotationOverLife(new IntervalValue(-9, 9)), new ColorOverLife(grad([[1, 1, 1, 0], [1, 1, 1, 1]], [[1, 0], [1, 0.8], [0, 1]]))],
    }));
    this.pool('splash', 4, () => this.sys({
      duration: 0.15, material: m.drop, renderMode: RenderMode.StretchedBillBoard, rendererEmitterSettings: { speedFactor: 0.03, lengthFactor: 1 },
      shape: new ConeEmitter({ radius: 0.6, angle: 0.5 }), startLife: new IntervalValue(0.7, 1.4), startSpeed: new IntervalValue(5, 12),
      startSize: new IntervalValue(0.04, 0.12), startColor: new ConstantColor(C(0.9, 0.96, 1, 1)), emissionBursts: [burst(140)],
      behaviors: [new ApplyForce(new QVec3(0, -1, 0), new ConstantValue(9.81)), new ColorOverLife(grad([[1, 1, 1, 0], [1, 1, 1, 1]], [[1, 0], [0.8, 0.7], [0, 1]]))],
    }));

    // ---------- water underfoot (speeds, counts and sizes are set per splash in waterStep)
    // droplets on ballistic arcs: g = 9.81 m/s^2, no other force (drag on mm drops over <1 s is small);
    // the ground's depth test swallows each drop where its arc meets the surface
    this.pool('wetDrops', 6, () => this.sys({
      duration: 0.06, material: m.drop, renderMode: RenderMode.StretchedBillBoard, rendererEmitterSettings: { speedFactor: 0.02, lengthFactor: 1 },
      shape: new ConeEmitter({ radius: 0.12, angle: 1.0, thickness: 0.6 }), startLife: new IntervalValue(0.9, 1.2), startSpeed: new IntervalValue(1, 3),
      startSize: new IntervalValue(0.018, 0.045), startColor: new ColorRange(C(0.72, 0.8, 0.85, 0.85), C(0.9, 0.95, 1, 0.95)), emissionBursts: [burst(30)],
      behaviors: [new ApplyForce(new QVec3(0, -1, 0), new ConstantValue(9.81))],
    }));
    // the crown sheet breaking into fine spray right at the sole
    this.pool('wetMist', 6, () => this.sys({
      duration: 0.05, material: m.mist, ...tile, shape: new DonutEmitter({ radius: 0.2, thickness: 0.6, arc: 6.283, donutRadius: 0.08 }),
      startLife: new IntervalValue(0.35, 0.6), startSpeed: new IntervalValue(0.3, 0.9), startSize: new IntervalValue(0.15, 0.3),
      startRotation: new IntervalValue(0, 6.28), startColor: new ColorRange(C(0.78, 0.84, 0.88, 0.32), C(0.9, 0.94, 0.97, 0.22)), emissionBursts: [burst(8)],
      behaviors: [new SizeOverLife(curve(0.6, 1.1, 1.4, 1.6)), new ColorOverLife(grad([[1, 1, 1, 0], [1, 1, 1, 1]], [[1, 0], [0, 1]])),
        new FrameOverLife(curve(2, 6, 10, 15)), new ApplyForce(new QVec3(0, -1, 0), new ConstantValue(2.5))],
    }));
    // ring waves on the water surface: radius r(t) = r0 + c t, shallow-water speed c = sqrt(g h)
    this.pool('ripple', 6, () => this.sys({
      duration: 0.3, material: m.ringA, renderMode: RenderMode.HorizontalBillBoard, startLife: new ConstantValue(1),
      startSize: new ConstantValue(1), emissionBursts: [burst(1, 0), burst(1, 0.22)], startColor: new ConstantColor(C(0.85, 0.9, 0.95, 0.5)),
      behaviors: [new SizeOverLife(curve(0.2, 0.47, 0.73, 1.0)), new ColorOverLife(grad([[1, 1, 1, 0], [1, 1, 1, 1]], [[1, 0], [0.5, 0.5], [0, 1]]))],
    }));
    // water flashing off hot stone: light vapour that rises (buoyant) and spreads
    this.pool('steamWisp', 4, () => this.sys({
      duration: 0.2, material: m.mist, ...tile, shape: new SphereEmitter({ radius: 0.25 }),
      startLife: new IntervalValue(1.0, 1.6), startSpeed: new IntervalValue(0.2, 0.5), startSize: new IntervalValue(0.25, 0.45),
      startRotation: new IntervalValue(0, 6.28), startColor: new ColorRange(C(0.92, 0.93, 0.95, 0.28), C(0.85, 0.87, 0.9, 0.18)), emissionBursts: [burst(5)],
      behaviors: [new SizeOverLife(curve(0.5, 1.2, 1.8, 2.3)), new ColorOverLife(grad([[1, 1, 1, 0], [1, 1, 1, 1]], [[0, 0], [1, 0.15], [0, 1]])),
        new FrameOverLife(curve(0, 5, 10, 15)), new ApplyForce(new QVec3(0, 1, 0), new ConstantValue(0.9)), new RotationOverLife(new IntervalValue(-0.5, 0.5))],
    }));

    // ---------- FIRE
    this.pool('fireCore', 4, () => this.sys({ // the comet head (looping, follows projectile)
      duration: 1, looping: true, material: m.glow, startLife: new ConstantValue(0.12), startSize: new IntervalValue(0.9, 1.3),
      startColor: new ConstantColor(C(3.2, 1.5, 0.5, 1)), emissionOverTime: new ConstantValue(90),
      behaviors: [new SizeOverLife(curve(1, 0.7, 0.4, 0.0))],
    }));
    this.pool('fireTrail', 4, () => this.sys({
      duration: 1, looping: true, material: m.flame, ...tile, shape: new SphereEmitter({ radius: 0.18 }),
      startLife: new IntervalValue(0.35, 0.7), startSpeed: new IntervalValue(0.2, 1.2), startSize: new IntervalValue(0.45, 0.95),
      startRotation: new IntervalValue(0, 6.28), startColor: new ConstantColor(C(1, 1, 1, 1)), emissionOverDistance: new ConstantValue(14),
      behaviors: [new FrameOverLife(curve(0, 5, 10, 15)), new SizeOverLife(curve(0.7, 1.1, 0.9, 0.3)), new RotationOverLife(new IntervalValue(-2, 2)),
        new ColorOverLife(grad([[2.4, 1.9, 1.2, 0], [2.0, 0.8, 0.18, 0.3], [0.8, 0.15, 0.03, 0.7], [0.1, 0.02, 0.01, 1]], [[1, 0], [0.9, 0.5], [0, 1]])),
        new ApplyForce(new QVec3(0, 1, 0), new ConstantValue(2.2)), new Noise(new ConstantValue(1.6), new ConstantValue(0.6))],
    }));
    this.pool('fireSmokeTrail', 4, () => this.sys({
      duration: 1, looping: true, material: m.smoke, ...tile, startLife: new IntervalValue(1.0, 1.8), startSpeed: new IntervalValue(0.1, 0.6),
      startSize: new IntervalValue(0.5, 0.9), startRotation: new IntervalValue(0, 6.28), startColor: new ConstantColor(C(0.09, 0.08, 0.075, 0.5)),
      emissionOverDistance: new ConstantValue(4),
      behaviors: [new FrameOverLife(curve(0, 5, 10, 15)), new SizeOverLife(curve(0.6, 1.4, 2.0, 2.6)), new ColorOverLife(grad([[1, 1, 1, 0], [1, 1, 1, 1]], [[0, 0], [1, 0.15], [0, 1]])),
        new ApplyForce(new QVec3(0, 1, 0), new ConstantValue(0.8)), new RotationOverLife(new IntervalValue(-0.8, 0.8))],
    }));
    this.pool('embersTrail', 4, () => this.sys({
      duration: 1, looping: true, material: m.glow, renderMode: RenderMode.StretchedBillBoard, rendererEmitterSettings: { speedFactor: 0.06, lengthFactor: 1 },
      shape: new SphereEmitter({ radius: 0.25 }), startLife: new IntervalValue(0.4, 1.0), startSpeed: new IntervalValue(0.8, 3.5),
      startSize: new IntervalValue(0.03, 0.06), startColor: new ConstantColor(C(3.2, 1.3, 0.3, 1)), emissionOverTime: new ConstantValue(60),
      behaviors: [new ColorOverLife(grad([[1, 1, 1, 0], [1, 0.4, 0.15, 0.6], [0.6, 0.1, 0.05, 1]], [[1, 0], [0, 1]])),
        new ApplyForce(new QVec3(0, -1, 0), new ConstantValue(3)), new Noise(new ConstantValue(2), new ConstantValue(1.2))],
    }));
    this.pool('fireball', 4, () => this.sys({
      duration: 0.25, material: m.flame, ...tile, shape: new SphereEmitter({ radius: 0.7 }),
      startLife: new IntervalValue(0.55, 1.0), startSpeed: new IntervalValue(2.5, 7.5), startSize: new IntervalValue(1.0, 2.1),
      startRotation: new IntervalValue(0, 6.28), startColor: new ConstantColor(C(1, 1, 1, 1)), emissionBursts: [burst(30), burst(12, 0.08)],
      behaviors: [new FrameOverLife(curve(0, 5, 10, 15)), new SizeOverLife(curve(0.5, 1.2, 1.5, 1.4)), new SpeedOverLife(curve(1, 0.3, 0.1, 0.0)),
        new RotationOverLife(new IntervalValue(-1.5, 1.5)),
        new ColorOverLife(grad([[2.6, 2.1, 1.4, 0], [1.9, 0.75, 0.16, 0.25], [0.7, 0.13, 0.03, 0.6], [0.06, 0.015, 0.005, 1]], [[1, 0], [0.8, 0.55], [0, 1]])),
        new ApplyForce(new QVec3(0, 1, 0), new ConstantValue(3.5))],
    }));
    this.pool('embers', 4, () => this.sys({
      duration: 0.3, material: m.glow, renderMode: RenderMode.StretchedBillBoard, rendererEmitterSettings: { speedFactor: 0.045, lengthFactor: 1 },
      shape: new SphereEmitter({ radius: 0.4 }), startLife: new IntervalValue(0.8, 2.2), startSpeed: new IntervalValue(6, 19),
      startSize: new IntervalValue(0.04, 0.1), startColor: new ConstantColor(C(4, 1.7, 0.4, 1)), emissionBursts: [burst(120), burst(30, 0.12)],
      behaviors: [new ApplyForce(new QVec3(0, -1, 0), new ConstantValue(9)), new SpeedOverLife(curve(1, 0.6, 0.4, 0.3)),
        new ColorOverLife(grad([[1, 1, 1, 0], [1, 0.45, 0.2, 0.5], [0.5, 0.08, 0.03, 1]], [[1, 0], [1, 0.7], [0, 1]]))],
    }));
    this.pool('smokePlume', 4, () => this.sys({
      duration: 0.8, material: m.smoke, ...tile, shape: new SphereEmitter({ radius: 0.9 }),
      startLife: new IntervalValue(2.4, 4.0), startSpeed: new IntervalValue(0.6, 2.6), startSize: new IntervalValue(1.0, 2.0),
      startRotation: new IntervalValue(0, 6.28), startColor: new ColorRange(C(0.08, 0.075, 0.07, 0.42), C(0.18, 0.16, 0.15, 0.32)),
      emissionBursts: [burst(14)], emissionOverTime: new ConstantValue(12),
      behaviors: [new FrameOverLife(curve(0, 5, 10, 15)), new SizeOverLife(curve(0.6, 1.3, 1.9, 2.4)), new SpeedOverLife(curve(1, 0.4, 0.2, 0.1)),
        new ApplyForce(new QVec3(0, 1, 0), new ConstantValue(1.3)), new RotationOverLife(new IntervalValue(-0.5, 0.5)),
        new ColorOverLife(grad([[1, 1, 1, 0], [1, 1, 1, 1]], [[0, 0], [1, 0.08], [0.7, 0.5], [0, 1]]))],
    }));

    // ---------- LIGHTNING
    this.pool('sparks', 5, () => this.sys({
      duration: 0.2, material: m.glow, renderMode: RenderMode.StretchedBillBoard, rendererEmitterSettings: { speedFactor: 0.03, lengthFactor: 1 },
      shape: new HemisphereEmitter({ radius: 0.3 }), startLife: new IntervalValue(0.3, 1.0), startSpeed: new IntervalValue(7, 24),
      startSize: new IntervalValue(0.025, 0.06), startColor: new ColorRange(C(1.6, 2.2, 5, 1), C(3.5, 3.5, 4.5, 1)), emissionBursts: [burst(130)],
      behaviors: [new ApplyForce(new QVec3(0, -1, 0), new ConstantValue(14)), new ColorOverLife(grad([[1, 1, 1, 0], [0.4, 0.6, 1, 1]], [[1, 0], [1, 0.5], [0, 1]]))],
    }));
    this.pool('plasma', 5, () => this.sys({
      duration: 0.4, material: m.glow, shape: new SphereEmitter({ radius: 0.5 }), startLife: new IntervalValue(0.25, 0.6),
      startSpeed: new IntervalValue(0.5, 2), startSize: new IntervalValue(0.9, 2.2), startColor: new ConstantColor(C(0.8, 1.2, 3, 1)),
      emissionBursts: [burst(14)], emissionOverTime: new ConstantValue(30),
      behaviors: [new SizeOverLife(curve(0.4, 1, 1, 0)), new ColorOverLife(grad([[1, 1, 1, 0], [1, 1, 1, 1]], [[1, 0], [0, 1]]))],
    }));
    this.pool('charge', 3, () => this.sys({ // energy gathering at the hand
      duration: 0.25, material: m.glow, shape: new SphereEmitter({ radius: 0.35, thickness: 0.1 }),
      startLife: new ConstantValue(0.22), startSpeed: new IntervalValue(-1.8, -1.2), startSize: new IntervalValue(0.02, 0.05),
      startColor: new ConstantColor(C(3, 4, 8, 1)), emissionOverTime: new ConstantValue(220),
      behaviors: [new ColorOverLife(grad([[1, 1, 1, 0], [1, 1, 1, 1]], [[0, 0], [1, 0.5], [1, 1]]))],
    }));

    // ---------- ARCANE
    this.pool('voidCore', 3, () => this.sys({
      duration: 1, looping: true, material: m.glow, startLife: new ConstantValue(0.1), startSize: new IntervalValue(1.1, 1.5),
      startColor: new ConstantColor(C(2.4, 0.65, 3.4, 1)), emissionOverTime: new ConstantValue(80),
      behaviors: [new SizeOverLife(curve(1, 0.8, 0.5, 0.2))],
    }));
    this.pool('voidHeart', 3, () => this.sys({ // dark centre drawn over the glow
      duration: 1, looping: true, material: m.dark, startLife: new ConstantValue(0.1), startSize: new ConstantValue(0.75),
      startColor: new ConstantColor(C(0.01, 0, 0.02, 0.95)), emissionOverTime: new ConstantValue(60), renderOrder: 3,
    }));
    this.pool('voidOrbit', 3, () => this.sys({
      duration: 1, looping: true, worldSpace: false, material: m.glow, shape: new SphereEmitter({ radius: 0.9, thickness: 0.05 }),
      startLife: new IntervalValue(0.4, 0.8), startSpeed: new ConstantValue(0), startSize: new IntervalValue(0.05, 0.12),
      startColor: new ColorRange(C(3, 0.8, 5, 1), C(5, 2.5, 6, 1)), emissionOverTime: new ConstantValue(90),
      behaviors: [new OrbitOverLife(new ConstantValue(9), new QVec3(0.3, 1, 0.2).normalize()), new SizeOverLife(curve(0, 1, 1, 0))],
    }));
    this.pool('voidTrail', 3, () => this.sys({
      duration: 1, looping: true, material: m.glow, shape: new SphereEmitter({ radius: 0.3 }),
      startLife: new IntervalValue(0.4, 0.8), startSpeed: new IntervalValue(0.1, 0.6), startSize: new IntervalValue(0.12, 0.32),
      startColor: new ColorRange(C(1.6, 0.4, 2.8, 1), C(2.6, 0.6, 2.0, 1)), emissionOverDistance: new ConstantValue(10),
      behaviors: [new SizeOverLife(curve(1, 0.7, 0.4, 0)), new Noise(new ConstantValue(1.2), new ConstantValue(1.0)),
        new ColorOverLife(grad([[1, 1, 1, 0], [0.6, 0.2, 1, 1]], [[1, 0], [0, 1]]))],
    }));
    this.pool('runeCircle', 2, () => this.sys({
      duration: 0.1, material: m.rune, renderMode: RenderMode.HorizontalBillBoard, startLife: new ConstantValue(1.6),
      startSize: new ConstantValue(9.5), startColor: new ConstantColor(C(2.6, 0.9, 4.2, 1)), emissionBursts: [burst(1)],
      behaviors: [new RotationOverLife(new ConstantValue(1.2)), new SizeOverLife(curve(0.2, 1.0, 1.0, 1.15)),
        new ColorOverLife(grad([[1, 1, 1, 0], [1, 1, 1, 1]], [[0, 0], [1, 0.15], [1, 0.75], [0, 1]]))],
    }));
    this.pool('implode', 2, () => this.sys({
      duration: 0.7, material: m.glow, renderMode: RenderMode.StretchedBillBoard, rendererEmitterSettings: { speedFactor: 0.05, lengthFactor: 1 },
      shape: new SphereEmitter({ radius: 6.5, thickness: 0.15 }), startLife: new IntervalValue(0.5, 0.7), startSpeed: new IntervalValue(-12, -9),
      startSize: new IntervalValue(0.04, 0.1), startColor: new ColorRange(C(3, 0.8, 5, 1), C(5, 3, 6, 1)), emissionOverTime: new ConstantValue(320),
      behaviors: [new ColorOverLife(grad([[1, 1, 1, 0], [1, 1, 1, 1]], [[0, 0], [1, 0.3], [1, 1]]))],
    }));
    this.pool('voidGrow', 2, () => this.sys({
      duration: 0.75, material: m.dark, startLife: new ConstantValue(0.75), startSize: new ConstantValue(2.4), renderOrder: 3,
      startColor: new ConstantColor(C(0.02, 0, 0.04, 0.97)), emissionBursts: [burst(1)],
      behaviors: [new SizeOverLife(curve(0.05, 0.35, 0.8, 1.0))],
    }));
    this.pool('voidHalo', 2, () => this.sys({
      duration: 0.75, material: m.glow, startLife: new ConstantValue(0.75), startSize: new ConstantValue(4.6),
      startColor: new ConstantColor(C(1.6, 0.4, 2.6, 1)), emissionBursts: [burst(1)],
      behaviors: [new SizeOverLife(curve(0.05, 0.35, 0.8, 1.0))],
    }));
    this.pool('arcaneBurst', 2, () => this.sys({
      duration: 0.2, material: m.shard, renderMode: RenderMode.StretchedBillBoard, rendererEmitterSettings: { speedFactor: 0.05, lengthFactor: 1.5 },
      shape: new SphereEmitter({ radius: 0.5 }), startLife: new IntervalValue(0.6, 1.4), startSpeed: new IntervalValue(12, 30),
      startSize: new IntervalValue(0.1, 0.24), startColor: new ColorRange(C(2.8, 0.7, 4, 1), C(4, 1.7, 3, 1)), emissionBursts: [burst(220)],
      behaviors: [new SpeedOverLife(curve(1, 0.35, 0.12, 0.05)), new ColorOverLife(grad([[1, 1, 1, 0], [0.8, 0.3, 1, 0.5], [0.4, 0.1, 0.8, 1]], [[1, 0], [0.8, 0.6], [0, 1]]))],
    }));
    this.pool('glitter', 2, () => this.sys({
      duration: 1.2, material: m.flare, shape: new SphereEmitter({ radius: 3.2 }), startLife: new IntervalValue(1.2, 2.6),
      startSpeed: new IntervalValue(0.2, 1.2), startSize: new IntervalValue(0.12, 0.35), startRotation: new IntervalValue(0, 6.28),
      startColor: new ColorRange(C(2.5, 1, 4, 1), C(4, 3, 5, 1)), emissionBursts: [burst(90)], emissionOverTime: new ConstantValue(50),
      behaviors: [new ApplyForce(new QVec3(0, 1, 0), new ConstantValue(0.7)), new Noise(new ConstantValue(0.8), new ConstantValue(0.6)),
        new ColorOverLife(grad([[1, 1, 1, 0], [1, 1, 1, 1]], [[0, 0], [1, 0.2], [0.8, 0.6], [0, 1]]))],
    }));
    this.pool('wisps', 2, () => this.sys({
      duration: 0.5, material: m.smoke, ...tile, shape: new SphereEmitter({ radius: 1.2 }),
      startLife: new IntervalValue(1.6, 3), startSpeed: new IntervalValue(2, 6), startSize: new IntervalValue(1.5, 3),
      startRotation: new IntervalValue(0, 6.28), startColor: new ColorRange(C(0.16, 0.05, 0.24, 0.55), C(0.08, 0.02, 0.12, 0.5)),
      emissionBursts: [burst(30)],
      behaviors: [new FrameOverLife(curve(0, 5, 10, 15)), new SizeOverLife(curve(0.5, 1.3, 1.8, 2.2)), new SpeedOverLife(curve(1, 0.3, 0.1, 0.05)),
        new ColorOverLife(grad([[1, 1, 1, 0], [1, 1, 1, 1]], [[0, 0], [1, 0.1], [0, 1]]))],
    }));

    // ---------- FROST
    this.pool('frostBurst', 8, () => this.sys({
      duration: 0.15, material: m.mist, ...tile, shape: new DonutEmitter({ radius: 0.6, donutRadius: 0.2 }),
      startLife: new IntervalValue(0.9, 1.8), startSpeed: new IntervalValue(1, 3.5), startSize: new IntervalValue(0.8, 1.7),
      startRotation: new IntervalValue(0, 6.28), startColor: new ColorRange(C(0.75, 0.88, 0.95, 0.6), C(0.55, 0.75, 0.9, 0.45)),
      emissionBursts: [burst(9)],
      behaviors: [new FrameOverLife(curve(0, 5, 10, 15)), new SizeOverLife(curve(0.5, 1.2, 1.6, 2.0)), new SpeedOverLife(curve(1, 0.3, 0.1, 0.05)),
        new ColorOverLife(grad([[1, 1, 1, 0], [1, 1, 1, 1]], [[0, 0], [1, 0.1], [0, 1]]))],
    }));
    this.pool('snow', 8, () => this.sys({
      duration: 0.15, material: m.flake, shape: new SphereEmitter({ radius: 0.5 }),
      startLife: new IntervalValue(1, 2.2), startSpeed: new IntervalValue(1.5, 5), startSize: new IntervalValue(0.06, 0.16),
      startRotation: new IntervalValue(0, 6.28), startColor: new ColorRange(C(1.6, 2.2, 3, 1), C(2.5, 3, 3.5, 1)), emissionBursts: [burst(36)],
      behaviors: [new SpeedOverLife(curve(1, 0.3, 0.15, 0.1)), new ApplyForce(new QVec3(0, -1, 0), new ConstantValue(1.2)),
        new RotationOverLife(new IntervalValue(-3, 3)), new Noise(new ConstantValue(1), new ConstantValue(0.6)),
        new ColorOverLife(grad([[1, 1, 1, 0], [1, 1, 1, 1]], [[1, 0], [1, 0.7], [0, 1]]))],
    }));
    this.pool('iceShards', 6, () => this.sys({
      duration: 0.1, material: m.shard, renderMode: RenderMode.StretchedBillBoard, rendererEmitterSettings: { speedFactor: 0.04, lengthFactor: 1.2 },
      shape: new HemisphereEmitter({ radius: 0.4 }), startLife: new IntervalValue(0.5, 1.2), startSpeed: new IntervalValue(5, 13),
      startSize: new IntervalValue(0.06, 0.16), startColor: new ColorRange(C(1.5, 2.6, 3.6, 1), C(3, 3.4, 4, 1)), emissionBursts: [burst(60)],
      behaviors: [new ApplyForce(new QVec3(0, -1, 0), new ConstantValue(13)), new ColorOverLife(grad([[1, 1, 1, 0], [1, 1, 1, 1]], [[1, 0], [0.8, 0.7], [0, 1]]))],
    }));

    // ---------- enemy magic
    this.pool('eOrb', 10, () => this.sys({
      duration: 1, looping: true, material: m.glow, startLife: new ConstantValue(0.1), startSize: new IntervalValue(0.55, 0.8),
      startColor: new ConstantColor(C(3.2, 1.1, 0.25, 1)), emissionOverTime: new ConstantValue(70),
      behaviors: [new SizeOverLife(curve(1, 0.8, 0.5, 0.2))],
    }));
    this.pool('eTrail', 10, () => this.sys({
      duration: 1, looping: true, material: m.glow, shape: new SphereEmitter({ radius: 0.12 }),
      startLife: new IntervalValue(0.3, 0.6), startSpeed: new IntervalValue(0.1, 0.5), startSize: new IntervalValue(0.08, 0.2),
      startColor: new ColorRange(C(2.4, 0.7, 0.15, 1), C(3, 1.4, 0.3, 1)), emissionOverDistance: new ConstantValue(14),
      behaviors: [new SizeOverLife(curve(1, 0.7, 0.4, 0)), new ColorOverLife(grad([[1, 1, 1, 0], [0.6, 0.2, 0.1, 1]], [[1, 0], [0, 1]]))],
    }));
    this.pool('soul', 6, () => this.sys({ // the binding spirit leaves a destroyed golem
      duration: 0.6, material: m.glow, shape: new SphereEmitter({ radius: 0.5 }), startLife: new IntervalValue(1.0, 2.0),
      startSpeed: new IntervalValue(0.5, 2.0), startSize: new IntervalValue(0.06, 0.18), startColor: new ColorRange(C(0.6, 2.2, 3.2, 1), C(1.6, 2.8, 3.4, 1)),
      emissionBursts: [burst(70)], emissionOverTime: new ConstantValue(40),
      behaviors: [new ApplyForce(new QVec3(0, 1, 0), new ConstantValue(2.2)), new Noise(new ConstantValue(1.2), new ConstantValue(0.9)),
        new ColorOverLife(grad([[1, 1, 1, 0], [1, 1, 1, 1]], [[0, 0], [1, 0.15], [0, 1]]))],
    }));
    this.pool('rise', 6, () => this.sys({ // earth breaking as a golem climbs out
      duration: 1.2, material: m.smoke, ...tile, shape: new DonutEmitter({ radius: 0.9, donutRadius: 0.25 }),
      startLife: new IntervalValue(1.0, 1.8), startSpeed: new IntervalValue(0.4, 1.6), startSize: new IntervalValue(0.6, 1.2),
      startRotation: new IntervalValue(0, 6.28), startColor: new ColorRange(C(0.3, 0.27, 0.23, 0.5), C(0.2, 0.18, 0.16, 0.4)),
      emissionOverTime: new ConstantValue(22),
      behaviors: [new FrameOverLife(curve(0, 5, 10, 15)), new SizeOverLife(curve(0.6, 1.2, 1.6, 1.9)), new ApplyForce(new QVec3(0, 1, 0), new ConstantValue(0.5)),
        new ColorOverLife(grad([[1, 1, 1, 0], [1, 1, 1, 1]], [[0, 0], [1, 0.15], [0, 1]]))],
    }));
    this.pool('burn', 12, () => this.sys({ // short flame lick on a burning golem
      duration: 0.3, material: m.flame, ...tile, shape: new SphereEmitter({ radius: 0.35 }),
      startLife: new IntervalValue(0.35, 0.7), startSpeed: new IntervalValue(0.3, 1.2), startSize: new IntervalValue(0.35, 0.7),
      startRotation: new IntervalValue(0, 6.28), startColor: new ConstantColor(C(1, 1, 1, 1)), emissionBursts: [burst(6)],
      behaviors: [new FrameOverLife(curve(0, 5, 10, 15)), new ApplyForce(new QVec3(0, 1, 0), new ConstantValue(2.5)),
        new ColorOverLife(grad([[2.2, 1.6, 0.9, 0], [1.6, 0.5, 0.1, 0.4], [0.1, 0.02, 0.01, 1]], [[1, 0], [0, 1]]))],
    }));

    // ---------- reassembly of destroyed blocks
    this.pool('reform', 4, () => this.sys({
      duration: 0.8, material: m.glow, shape: new SphereEmitter({ radius: 1.6, thickness: 0.1 }),
      startLife: new ConstantValue(0.55), startSpeed: new IntervalValue(-3.2, -2.6), startSize: new IntervalValue(0.04, 0.1),
      startColor: new ColorRange(C(1.4, 2.6, 3.4, 1), C(3, 3, 3.6, 1)), emissionOverTime: new ConstantValue(160),
      behaviors: [new ColorOverLife(grad([[1, 1, 1, 0], [1, 1, 1, 1]], [[0, 0], [1, 0.3], [1, 1]]))],
    }));
    this.pool('handGlow', 1, () => this.sys({
      duration: 1, looping: true, worldSpace: false, material: m.glow, shape: new SphereEmitter({ radius: 0.045 }),
      startLife: new IntervalValue(0.25, 0.5), startSpeed: new IntervalValue(0.02, 0.1), startSize: new IntervalValue(0.005, 0.014),
      startColor: new ConstantColor(C(4, 2, 1, 1)), emissionOverTime: new ConstantValue(70), renderOrder: 5,
      behaviors: [new OrbitOverLife(new ConstantValue(6), new QVec3(0, 1, 0)), new ColorOverLife(grad([[1, 1, 1, 0], [1, 1, 1, 1]], [[1, 0], [0, 1]]))],
    }));
  }

  // tint helper for systems built with ConstantColor start colours
  setStartColor(ps, c) { ps.startColor = new ConstantColor(c); }

  // ---------------------------------------------------------------- flash lights
  light(pos, color, intensity, dur, flicker = 0, follow = null, dist = 22) {
    const L = this.lights[this.lightIdx]; this.lightIdx = (this.lightIdx + 1) % this.lights.length;
    L.l.position.copy(pos); L.l.color.set(color); L.l.distance = dist;
    Object.assign(L, { t: 0, dur, peak: intensity, flicker, follow });
    return L;
  }

  // ---------------------------------------------------------------- lightning ribbons
  // jagged midpoint-displaced path from a to b
  boltPath(a, b, rough, depth = 6) {
    let pts = [a.clone(), b.clone()];
    let amp = a.distanceTo(b) * rough;
    for (let d = 0; d < depth; d++) {
      const np = [pts[0]];
      for (let i = 0; i < pts.length - 1; i++) {
        const p = pts[i], q = pts[i + 1];
        const mid = p.clone().add(q).multiplyScalar(0.5);
        const dir = q.clone().sub(p).normalize();
        const off = new THREE.Vector3().randomDirection(); off.addScaledVector(dir, -off.dot(dir));
        mid.addScaledVector(off, (Math.random() - 0.5) * 2 * amp);
        np.push(mid, q);
      }
      pts = np; amp *= 0.52;
    }
    return pts;
  }
  ribbon(points, width, cam) {
    const n = points.length, pos = new Float32Array(n * 2 * 3), edge = new Float32Array(n * 2), idx = [];
    const v = new THREE.Vector3(), t = new THREE.Vector3(), side = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const p = points[i];
      t.copy(points[Math.min(n - 1, i + 1)]).sub(points[Math.max(0, i - 1)]).normalize();
      v.copy(cam.position).sub(p).normalize();
      side.crossVectors(t, v).normalize().multiplyScalar(width * (1 - (i / n) * 0.5));
      pos.set([p.x + side.x, p.y + side.y, p.z + side.z, p.x - side.x, p.y - side.y, p.z - side.z], i * 6);
      edge[i * 2] = 1; edge[i * 2 + 1] = -1;
      if (i < n - 1) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aEdge', new THREE.BufferAttribute(edge, 1)); g.setIndex(idx);
    return g;
  }
  // a bolt with branches, re-randomised a few times during its life
  bolt(a, b, { color = 0x8fb8ff, width = 0.22, life = 0.42, branches = 4, rough = 0.16, restrikes = 3 } = {}) {
    const mat = this.boltMat.clone(); mat.uniforms.uCol.value.set(color);
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    mesh.frustumCulled = false; mesh.renderOrder = 4;
    this.scene.add(mesh);
    const rec = { mesh, a: a.clone(), b: b.clone(), width, life, t: 0, branches, rough, restrikes, nextStrike: 0 };
    this.rebuildBolt(rec);
    this.bolts.push(rec);
    return rec;
  }
  rebuildBolt(rec) {
    const main = this.boltPath(rec.a, rec.b, rec.rough);
    const geos = [this.ribbon(main, rec.width, this.camera), this.ribbon(main, rec.width * 3.5, this.camera)];
    for (let k = 0; k < rec.branches; k++) {
      const i0 = 2 + Math.floor(Math.random() * (main.length * 0.7));
      const p = main[i0];
      const dir = rec.b.clone().sub(rec.a).normalize().add(new THREE.Vector3().randomDirection().multiplyScalar(0.9)).normalize();
      const len = rec.a.distanceTo(rec.b) * (0.12 + Math.random() * 0.22);
      geos.push(this.ribbon(this.boltPath(p, p.clone().addScaledVector(dir, len), 0.25, 4), rec.width * 0.55, this.camera));
    }
    // merge
    let count = 0, icount = 0; for (const g of geos) { count += g.attributes.position.count; icount += g.index.count; }
    const pos = new Float32Array(count * 3), edge = new Float32Array(count), idx = new Uint32Array(icount);
    let vo = 0, io = 0;
    for (const g of geos) {
      pos.set(g.attributes.position.array, vo * 3); edge.set(g.attributes.aEdge.array, vo);
      const gi = g.index.array; for (let i = 0; i < gi.length; i++) idx[io + i] = gi[i] + vo;
      vo += g.attributes.position.count; io += gi.length; g.dispose();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aEdge', new THREE.BufferAttribute(edge, 1)); g.setIndex(new THREE.BufferAttribute(idx, 1));
    rec.mesh.geometry.dispose(); rec.mesh.geometry = g;
  }

  // ---------------------------------------------------------------- decals (ground/wall marks)
  // o (optional): { sx, sy } non-uniform size, rot (radians about the normal), str (wet film 0..1)
  decal(pos, normal, size, kind, glowColor, life = 14, o = null) {
    if (!this.decalGeo) this.decalGeo = new THREE.PlaneGeometry(1, 1);
    let rec = this.decals.find((d) => d.t >= d.life);
    if (!rec) {
      if (this.decals.length >= 40) rec = this.decals.reduce((a, b) => (a.t / a.life > b.t / b.life ? a : b));
      else {
        const mat = new THREE.ShaderMaterial({
          transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
          // premultiplied: dst' = src.rgb + dst * (1 - src.a)  (darken by a, then add light on top)
          blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
          uniforms: { tDecal: { value: this.t.decal }, tWet: { value: this.t.wet }, uTile: { value: new THREE.Vector2() }, uGlow: { value: new THREE.Color() },
            uFade: { value: 1 }, uHot: { value: 1 }, uMode: { value: 0 }, uStr: { value: 1 }, uAmb: U.uAmbient },
          vertexShader: `varying vec2 vUv; varying vec3 vW; varying vec3 vN;
            void main(){ vUv = uv; vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix)*vec3(0.0,0.0,1.0));
              gl_Position = projectionMatrix*viewMatrix*w; }`,
          fragmentShader: `uniform sampler2D tDecal, tWet; uniform vec2 uTile; uniform vec3 uGlow; uniform float uFade, uHot, uMode, uStr, uAmb;
            varying vec2 vUv; varying vec3 vW; varying vec3 vN;
            void main(){
              if (uMode < 0.5) {
                vec4 d = texture2D(tDecal, (vUv + uTile)*0.5);
                float dark = d.r * uFade * 0.88; vec3 glow = uGlow * d.g * uHot * uFade;
                gl_FragColor = vec4(glow * dark, dark);
              } else {
                // a water film evaporating at a constant flux: its thickness falls linearly, so the thin
                // margins vanish first and the mark shrinks to the thick rim/drops (uHot = evaporated depth)
                vec4 w = texture2D(tWet, vec2((vUv.x + uTile.x) * 0.5, vUv.y));
                float th = w.g * uStr;
                float damp = w.r * smoothstep(uHot - 0.02, uHot + 0.1, th) * uFade;
                float film = smoothstep(uHot + 0.08, uHot + 0.3, th) * uFade;
                // pore water darkens the ground (~45%); the free film mirrors the sky with Schlick's
                // Fresnel for water (F0 = 0.02)
                vec3 V = normalize(cameraPosition - vW);
                float F = 0.02 + 0.98 * pow(1.0 - max(dot(V, vN), 0.0), 5.0);
                vec3 sky = vec3(0.55, 0.64, 0.74) * (0.25 + 0.75 * uAmb);
                float a = 1.0 - (1.0 - 0.45 * damp) * (1.0 - F * film);
                gl_FragColor = vec4(sky * F * film, a);
              }
            }`,
        });
        const mesh = new THREE.Mesh(this.decalGeo, mat); mesh.renderOrder = 1;
        this.scene.add(mesh);
        rec = { mesh, t: 0, life: 1 };
        this.decals.push(rec);
      }
    }
    const wet = kind === 'wet' || kind === 'spatter';
    const k = wet ? (kind === 'spatter' ? 1 : 0) : ({ scorch: 0, bolt: 1, frost: 2, arcane: 3 }[kind] || 0);
    const u = rec.mesh.material.uniforms;
    u.uTile.value.set(k % 2, Math.floor(k / 2)); u.uGlow.value.set(glowColor || 0);
    u.uMode.value = wet ? 1 : 0; u.uStr.value = o && o.str != null ? o.str : 1;
    rec.mesh.position.copy(pos).addScaledVector(normal, wet ? 0.008 : 0.015);
    rec.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    rec.mesh.rotateZ(o && o.rot != null ? o.rot : Math.random() * Math.PI * 2);
    if (o && o.sx) rec.mesh.scale.set(o.sx, o.sy || o.sx, 1); else rec.mesh.scale.setScalar(size);
    rec.mesh.visible = true;
    rec.t = 0; rec.life = life; rec.hotDur = kind === 'frost' ? 4 : 2.2; rec.wet = wet; rec.evap = 0;
    return rec;
  }

  // ---------------------------------------------------------------- standing water
  // Is there water at (x, z) for a foot resting at height y? Mirrors what the floor shaders draw:
  // the pool basin below its surface, or a puddle from the shared world-space mask (uPuddle, 24 m
  // period) - on open ground only over bare soil, as the meadow shader gates it.
  waterAt(x, z, y) {
    if (x > POOL.x0 && x < POOL.x1 && z > POOL.z0 && z < POOL.z1) {
      const lvl = U.uWaterLevel.value;
      if (y < lvl) return { kind: 'pool', depth: lvl - Math.max(poolFloorY(x), y), level: lvl };
    }
    const P = U.uPuddle.value && U.uPuddle.value.image;
    if (!P || !P.data) return null;
    const S = P.width, fu = (((x / 24) % 1) + 1) % 1, fv = (((z / 24) % 1) + 1) % 1;
    const p = P.data[(Math.floor(fv * S) * S + Math.floor(fu * S)) * 4] / 255;
    if (p < 0.5) return null;
    let k = 1;
    const M = U.uMeadow.value && U.uMeadow.value.image;
    if (M && M.data) {
      const mu = (x - 3) / 120 + 0.5, mv = (z + 3) / 120 + 0.5;
      if (mu < 0 || mu > 1 || mv < 0 || mv > 1) return null;
      const i = (Math.floor(mv * M.width) * M.width + Math.floor(mu * M.width)) * 4, d = M.data;
      const indoor = d[i] === 0 && d[i + 1] === 0 && d[i + 2] === 255;
      if (!indoor) {
        const cover = ss(0.18, 0.62, d[i] / 255) * (1 - ss(0.25, 0.75, d[i + 2] / 255));
        k = 0.6 * ss(0.35, 0.8, 1 - cover);
      }
    }
    if (p * k < 0.3) return null;
    return { kind: 'puddle', depth: 0.008 + 0.022 * Math.min(1, p * k), level: y };
  }

  // A flat stone sole slapping into water. Physics, all SI:
  //   mass        m = 1200 kg * s^3           (~0.45 m^3 of granite at 2650 kg/m^3, scaled cubically)
  //   impact      v = sqrt(2 g h), h = 0.12 s  (sole clearance at mid-swing, free fall to the ground)
  //   energy      E = 1/2 m v^2                -> number of drops (log-scaled, bounded for mobile)
  //   sheet speed u = v (1.2 + 0.8 min(1, depth / 3 cm)): the layer is squeezed out from under the sole
  //   apex        H = (u cos a)^2 / 2g for a launch a from vertical; range R = u^2 sin(2*elev) / g
  // Returns the wetted height on the leg (water depth + half the spray apex: the shin intercepts the
  // rising sheet) and the flight time of the drops, for the patter of their landing.
  waterStep(foot, wa, s, yaw, water) {
    const g = 9.81, m = 1200 * s * s * s, v = Math.sqrt(2 * g * 0.12 * s), E = 0.5 * m * v * v;
    const u = v * (1.2 + 0.8 * Math.min(1, wa.depth / 0.03));
    const aMin = 0.63, aMax = 1.0;                                  // launch cone: 0.63..1.0 rad from vertical (ConeEmitter, thickness 0.6)
    const H = Math.pow(u * Math.cos(aMin), 2) / (2 * g);
    const R = u * u * Math.sin(2 * (Math.PI / 2 - 0.75)) / g;       // typical drop at ~43 deg elevation
    const n = Math.round(THREE.MathUtils.clamp(14 + 9 * Math.log2(E / 500), 10, 64));
    const at = foot.clone(); at.y = wa.level + 0.01;
    const UPV = new THREE.Vector3(0, 1, 0);
    const drops = this.pools.wetDrops.list[this.pools.wetDrops.i];
    drops.startSpeed = new IntervalValue(u * 0.45, u);
    drops.emitterShape.angle = aMax; drops.emitterShape.radius = 0.1 * s;
    drops.emissionBursts[0].count = new ConstantValue(n);
    drops.startSize = new IntervalValue(0.015 * Math.sqrt(s), 0.04 * Math.sqrt(s));
    this.play('wetDrops', at, { dir: UPV });
    const mist = this.pools.wetMist.list[this.pools.wetMist.i];
    mist.emitterShape.radius = 0.2 * s; mist.startSpeed = new IntervalValue(0.3 * u * 0.3, u * 0.3);
    mist.startSize = new IntervalValue(0.12 * s, 0.28 * s);
    this.play('wetMist', at, { dir: UPV });
    // ring waves at the shallow-water speed c = sqrt(g h), over 1 s
    const c = Math.sqrt(g * Math.max(0.005, Math.min(wa.depth, 0.5))), r0 = 0.22 * s;
    const rip = this.pools.ripple.list[this.pools.ripple.i];
    rip.startSize = new ConstantValue(2 * (r0 + c));
    this.play('ripple', at.clone().setY(wa.level + 0.004));
    if (wa.kind === 'pool' && water && water.addRipple) water.addRipple(foot.x, foot.z, Math.min(0.03, 0.006 + E * 2e-6));
    // the spray lands around the foot and darkens the ground; the sole leaves a soaked footprint
    if (wa.kind === 'puddle') this.decal(at.clone().setY(wa.level), UPV, 1, 'spatter', 0, 30, { sx: 2.2 * R, sy: 2.2 * R, str: 0.9 });
    return { hW: wa.depth + 0.5 * H, flight: 2 * u * Math.cos(0.7) / g, E, u };
  }
  wetPrint(pos, normal, yaw, s, str) {
    return this.decal(pos, normal, 1, 'wet', 0, 30, { sx: 0.3 * s, sy: 0.45 * s, rot: yaw, str });
  }

  shake(amount) { this.trauma = Math.min(1.2, this.trauma + amount); }

  update(dt, camera) {
    this.batch.update(dt);
    for (const L of this.lights) {
      if (L.t >= L.dur) { L.l.intensity = 0; continue; }
      L.t += dt;
      const k = Math.max(0, 1 - L.t / L.dur);
      let i = L.peak * k * k;
      if (L.flicker) i *= 0.55 + Math.random() * 0.9;
      if (L.follow) L.l.position.copy(L.follow.position || L.follow);
      L.l.intensity = i;
    }
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.t += dt;
      if (b.restrikes > 0 && b.t > b.nextStrike) { b.nextStrike = b.t + 0.07 + Math.random() * 0.06; b.restrikes--; this.rebuildBolt(b); }
      const k = 1 - b.t / b.life;
      b.mesh.material.uniforms.uI.value = Math.max(0, k) * (0.6 + Math.random() * 0.6);
      if (b.t >= b.life) { this.scene.remove(b.mesh); b.mesh.geometry.dispose(); b.mesh.material.dispose(); this.bolts.splice(i, 1); }
    }
    for (const d of this.decals) {
      if (d.t >= d.life) { d.mesh.visible = false; continue; }
      d.t += dt;
      const u = d.mesh.material.uniforms;
      if (d.wet) {
        // evaporated depth grows linearly (constant flux) - faster in sunlight: about 22 s in full
        // sun, about 30 s in shade/at night, for the thickest film (1.0)
        const sun = Math.min(1, (U.uSunCol.value.r + U.uSunCol.value.g + U.uSunCol.value.b) / 6);
        d.evap = (d.evap || 0) + dt / (30 - 8 * sun);
        u.uHot.value = d.evap; u.uFade.value = 1;
        if (d.evap > 1.05) d.t = d.life;
        continue;
      }
      d.evap = 0;
      u.uFade.value = 1 - THREE.MathUtils.smoothstep(d.t, d.life * 0.6, d.life);
      u.uHot.value = Math.exp(-d.t / d.hotDur) * 1.3;
    }
    // camera shake (trauma^2, smooth noise)
    this.trauma = Math.max(0, this.trauma - dt * 1.4);
    this.shakeT += dt;
    if (this.trauma > 0.001) {
      const s = this.trauma * this.trauma, t = this.shakeT * 24;
      camera.rotateX((Math.sin(t * 1.1) + Math.sin(t * 2.3 + 1)) * 0.012 * s);
      camera.rotateY((Math.sin(t * 0.9 + 2) + Math.sin(t * 2.7)) * 0.012 * s);
      camera.rotateZ(Math.sin(t * 1.7 + 4) * 0.02 * s);
      camera.updateMatrixWorld();
    }
  }
}
