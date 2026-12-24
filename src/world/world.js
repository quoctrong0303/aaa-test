import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import fallen from '../assets/fallen.glb?url';
import stoneHand from '../assets/colossus-hand.glb?url';
import stoneHead from '../assets/colossus-head.glb?url';
import { M, box, loft, shell, tube, rib, blade, xf, erode, boxUV, clean, merge, creased, weld, lighten } from '../gfx/geo.js';
import { mats, shared, SUN_DIR, sinkWorld, deadMaterial, NEAR_LENS, SIGHT } from '../gfx/materials.js';
import { rng, lerp, smooth, TAU, fbm } from '../core/utils.js';
import { Terrain, ARENA, BRIDGE, CRYPT, bridgeY, inCrypt, groundMaterial } from './terrain.js';
import { sanctuary } from './sanctuary.js';
import { Colliders } from './colliders.js';
import { Air } from './air.js';
import { Masonry, collapse } from './masonry.js';

const cyl = (r0, r1, h, seg = 14, sub = 1) => loft([{ y: 0, rx: r0, rz: r0 }, { y: h, rx: r1, rz: r1 }], seg, { sub });

export class World {
  constructor(scene, density = 1, cheap = false) {
    this.scene = scene; this.density = density; this.cheap = cheap; this.group = new THREE.Group(); scene.add(this.group);
    this.batches = new Map(); this.terrain = new Terrain(cheap); this.group.add(...this.terrain.meshes);
    this.col = new Colliders(this.terrain); this.fires = []; this.r = rng(77); this.updaters = []; this.masonry = new Masonry(this);
  }
  height(x, z) { return this.terrain.height(x, z); }
  // Underside of the crypt's vault, so the camera stays indoors.
  ceiling(x, z) { const dx = Math.abs(x - CRYPT.x), dz = Math.abs(z - CRYPT.z); return dx < CRYPT.hx + 1 && dz < CRYPT.hz + 1.6 ? CRYPT.y + 5.4 + 4.2 * (1 - dx / (CRYPT.hx + 1)) : 1e9; }
  add(mat, geo, m = null, uv = 0.25, zone = 'main') {
    // Distant masonry does not need bevels on weak GPUs (108 triangles a box becomes 12).
    if (this.cheap && (zone === 'far' || zone === 'castle') && geo.type === 'RoundedBoxGeometry') { geo.computeBoundingBox(); const b = geo.boundingBox, s = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3()); geo = new THREE.BoxGeometry(s.x, s.y, s.z).translate(c.x, c.y, c.z); }
    let g = m ? xf(geo, m) : geo; if (uv) g = boxUV(g, uv); const k = mat + '|' + zone; (this.batches.get(k) || this.batches.set(k, []).get(k)).push(clean(g));
  }
  flush() {
    // Near scenery is split into spatial cells so the camera and the shadow pass can cull it.
    for (const [k, gs] of this.batches) {
      const [mat, zone] = k.split('|'), far = zone === 'far', cells = new Map();
      for (const g of gs) { g.computeBoundingBox(); const b = g.boundingBox, c = zone !== 'castle' && !far ? `${Math.floor((b.min.x + b.max.x) / 2 / 44)},${Math.floor((b.min.z + b.max.z) / 2 / 44)}` : ''; (cells.get(c) || cells.set(c, []).get(c)).push(g); }
      for (const l of cells.values()) { const mesh = new THREE.Mesh(weld(merge(l)), mats[mat]); mesh.castShadow = mat !== 'glowWindow' && mat !== 'roseWindow' && !far && !(this.cheap && zone === 'castle'); mesh.receiveShadow = !far; mesh.matrixAutoUpdate = false; mesh.userData.zone = zone; this.group.add(mesh); }
    }
    this.batches.clear();
  }
  inst(geo, mat, list, { cast = true, recv = true, cell = 48 } = {}) {
    geo = weld(geo); const cells = new Map(), out = []; for (const m of list) { const k = `${Math.floor(m.elements[12] / cell)},${Math.floor(m.elements[14] / cell)}`; (cells.get(k) || cells.set(k, []).get(k)).push(m); }
    for (const l of cells.values()) { const m = new THREE.InstancedMesh(geo, mat, l.length); l.forEach((x, i) => m.setMatrixAt(i, x)); m.castShadow = cast; m.receiveShadow = recv; m.computeBoundingSphere(); m.matrixAutoUpdate = false; this.group.add(m); out.push(m); }
    return out;
  }

  // Weak chips: bevels and roundings that nobody can see at their resolution go. Further off, more may go.
  async thin() {
    const near = [], off = []; for (const m of this.group.children) if (m.isMesh && !m.material.isShaderMaterial && !this.terrain.meshes.includes(m)) (['far', 'castle'].includes(m.userData.zone) ? off : near).push(m); await lighten(near, 0.3, 0.02, true); await lighten(off, 0.25, 0.1, true);
  }
  async build(step) {
    await step('Raising the forgotten kingdom', () => { this.castle(); this.farSilhouettes(); });
    await step('Laying the bridge of pilgrims', () => { this.bridge(); this.arena(); });
    await step('Breaking the temples', () => { this.temple(); this.statues(); this.gateRuins(); this.places = sanctuary(this, { archRing, pointed, cyl }); });
    await step('Growing dead forests', () => { this.trees(); this.battlefield(); });
    await step('Scattering bone and ash', () => { this.scatter(); this.masonry.flush(); this.flush(); this.air = new Air(this); });
  }

  // ---------- castle ----------
  tower(x, y, z, r, h, { spire = 1, broken = 0, seg = 8, zone = 'castle', lit = 0.5, mat = 'brick' } = {}) {
    const R = this.r, at = (dy, rot = 0) => M(x, y + dy, z, 0, rot, 0), rot = Math.PI / seg;
    const rings = []; let yy = 0, rr = r; const tiers = Math.max(2, Math.round(h / (r * 2.6)));
    rings.push({ y: -6, rx: r * 1.32, rz: r * 1.32 }, { y: 1.2, rx: r * 1.3, rz: r * 1.3 }, { y: 2.4, rx: r * 1.08, rz: r * 1.08 });
    for (let i = 0; i < tiers; i++) { const th = h / tiers; rings.push({ y: yy + th * 0.93 + 0.3, rx: rr, rz: rr }, { y: yy + th * 0.95 + 0.3, rx: rr * 1.1, rz: rr * 1.1 }, { y: yy + th + 0.3, rx: rr * 1.1, rz: rr * 1.1 }); rr *= 0.955; rings.push({ y: yy + th + 0.7, rx: rr, rz: rr }); yy += th; }
    let g = loft(rings, seg, { sub: 1, flat: true });
    if (broken) { const P = g.attributes.position; for (let i = 0; i < P.count; i++) if (P.getY(i) > h * 0.8) { const a = Math.atan2(P.getZ(i), P.getX(i)); P.setY(i, P.getY(i) - Math.max(0, Math.sin(a * 1 + x) + 0.5) * h * 0.16 * broken); } g.computeVertexNormals(); }
    this.add(mat, g, at(0, rot), 0.2, zone);
    // engaged buttress fins on every corner
    if (zone !== 'far') for (let i = 0; i < seg; i++) { const a = (i / seg) * TAU; const fh = h * (0.55 + 0.25 * R()); this.add(mat, box(r * 0.22, fh, r * 0.5, 0.06), M(x + Math.cos(a) * r * 1.02, y + fh / 2, z + Math.sin(a) * r * 1.02, 0, -a + Math.PI / 2, 0), 0.25, zone); this.add(mat, new THREE.ConeGeometry(r * 0.2, r * 0.9, 4), M(x + Math.cos(a) * r * 1.12, y + fh + r * 0.4, z + Math.sin(a) * r * 1.12, 0, -a + Math.PI / 4, 0), 0.3, zone); }
    // lancet windows
    for (let i = 0; i < seg; i++) for (let t = 0; t < tiers; t++) if (R() < 0.8) {
      const a = ((i + 0.5) / seg) * TAU, wy = (t + 0.5) * (h / tiers), rad = r * Math.pow(0.955, t) * Math.cos(Math.PI / seg), ww = r * 0.22, wh = Math.min(h / tiers * 0.5, r * 1.1);
      if (broken && wy > h * 0.75) continue; const m = M(x + Math.cos(a) * rad, y + wy, z + Math.sin(a) * rad, 0, Math.PI / 2 - a, 0);
      this.add(R() < lit * 0.35 ? 'glowWindow' : 'iron', zone === 'far' || this.cheap ? pane(ww, wh) : lancet(ww, wh, 0.18), m, 0.3, zone); if (zone !== 'far' && !(this.cheap && zone === 'castle')) this.add(mat, lancetFrame(ww, wh, r * 0.07, 0.42), m, 0.4, zone);
    }
    if (spire) {
      const sr = rr * 1.16, sh = r * 4.2 * spire;
      this.add('iron', loft([{ y: 0, rx: sr, rz: sr }, { y: sh * 0.12, rx: sr * 0.76, rz: sr * 0.76 }, { y: sh * 0.55, rx: sr * 0.3, rz: sr * 0.3 }, { y: sh, rx: 0.05, rz: 0.05 }], seg, { sub: 1, flat: true }), at(h + 0.5, rot), 0.3, zone);
      if (zone !== 'far') for (let i = 0; i < seg; i++) { const a = (i / seg) * TAU + rot; this.add(mat, new THREE.ConeGeometry(r * 0.13, r * 1.1, 5), M(x + Math.cos(a) * sr, y + h + r * 0.6, z + Math.sin(a) * sr), 0.3, zone); }
    } else if (!broken) for (let i = 0; i < seg * 2; i++) { const a = ((i + 0.5) / (seg * 2)) * TAU; this.add(mat, box(r * 0.26, r * 0.42, r * 0.22), M(x + Math.cos(a) * rr * 1.06, y + h + r * 0.2, z + Math.sin(a) * rr * 1.06, 0, -a + Math.PI / 2, 0), 0.3, zone); }
  }
  castle() {
    const Z = -134, R = this.r, A = (m, g, t, uv) => this.add(m, g, t, uv, 'castle');
    // west-work facade with a colossal gate
    const wall = (x0, x1, h, z, d = 5) => { const w = x1 - x0, cx = (x0 + x1) / 2; A('brick', box(w, h + 8, d, 0.15), M(cx, h / 2 - 4, z)); for (let x = x0 + 1; x < x1; x += 2.6) if (R() < 0.82) A('brick', box(1.5, 1.7, 1, 0.1), M(x, h + 0.6, z + d / 2 - 0.5)); A('brick', box(w, 0.9, d + 1.2, 0.2), M(cx, h - 1.6, z)); for (let x = x0 + 4; x < x1 - 2; x += 9) { A('brick', loft([{ y: -6, rx: 1.3, rz: 2.8, p: 5 }, { y: h * 0.55, rx: 1.1, rz: 1.9, p: 5 }, { y: h * 0.6, rx: 0.9, rz: 1, p: 5 }, { y: h * 0.86, rx: 0.8, rz: 0.4, p: 5 }], 12, { sub: 1, flat: true }), M(x, 0, z + d / 2)); } this.col.box(cx, z, w / 2, d / 2 + 1.6, 0, h); };
    wall(-92, -46, 22, Z + 6); wall(46, 92, 19, Z + 6); wall(-46, -17, 31, Z); wall(17, 46, 31, Z);
    // gatehouse block with recessed nested arches
    const gate = new THREE.Shape(); gate.moveTo(-17, -6); gate.lineTo(-17, 46); gate.lineTo(-5, 62); gate.lineTo(0, 68); gate.lineTo(5, 62); gate.lineTo(17, 46); gate.lineTo(17, -6); gate.lineTo(-17, -6);
    const hole = pointed(new THREE.Path(), 6.6, 21, 0); gate.holes.push(hole); const rose = new THREE.Path(); rose.absarc(0, 40, 6.2, 0, TAU, true); gate.holes.push(rose);
    A('brick', new THREE.ExtrudeGeometry(gate, { depth: 7, bevelEnabled: true, bevelSize: 0.2, bevelThickness: 0.2, bevelSegments: 1, curveSegments: 20 }), M(0, 0, Z - 3.5));
    for (let i = 0; i < 4; i++) { const w = 6.7 + i * 0.75; A('statue', archRing(w, 21 + i * 0.85, 0.5, 0.9), M(0, 0, Z + 3.4 + i * 0.55 - 0.4)); for (const s of [-1, 1]) A('statue', cyl(0.34, 0.3, 14, 10), M(s * (w + 0.35), 0, Z + 4 + i * 0.6)); }
    A('iron', box(13.6, 24, 0.6, 0.05), M(0, 11, Z + 0.5)); for (let i = -6; i <= 6; i++) A('iron', cyl(0.16, 0.16, 21, 6), M(i * 1.02, 0, Z + 1.4)); for (let i = 1; i < 9; i++) A('iron', box(13.2, 0.26, 0.26, 0.05), M(0, i * 2.3, Z + 1.5));
    A('roseWindow', new THREE.CircleGeometry(6.4, 32), M(0, 40, Z - 0.4)); // rose window
    for (let k = 0; k < 12; k++) { const a = (k / 12) * TAU; A('brick', box(0.34, 5.8, 0.6, 0.05), M(Math.sin(a) * 3.4, 40 + Math.cos(a) * 3.4, Z + 0.3, 0, 0, -a)); A('brick', new THREE.TorusGeometry(1.05, 0.17, 5, 14), M(Math.sin(a + 0.26) * 4.7, 40 + Math.cos(a + 0.26) * 4.7, Z + 0.3)); }
    A('brick', new THREE.TorusGeometry(6.4, 0.55, 8, 40), M(0, 40, Z + 3.7)); A('brick', new THREE.TorusGeometry(2.1, 0.25, 6, 24), M(0, 40, Z + 0.3));
    this.col.box(0, Z, 17, 6, 0, 60);
    this.tower(-22, 0, Z + 1, 7, 66, { spire: 1.25, lit: 0.7 }); this.tower(22, 0, Z + 1, 7, 58, { spire: 0, broken: 1, lit: 0.6 });
    this.tower(0, 0, Z - 42, 11, 92, { spire: 1.25, lit: 0.8 }); this.tower(-40, 0, Z - 30, 8, 60, { spire: 1.1 }); this.tower(42, 0, Z - 34, 8.5, 70, { spire: 1.2 });
    this.tower(-48, 0, Z + 2, 6, 40, { spire: 1 }); this.tower(48, 0, Z + 2, 6, 36, { spire: 0 }); this.tower(-74, 0, Z - 8, 7, 48, { spire: 0, broken: 1.2 }); this.tower(78, 0, Z - 4, 7, 44, { spire: 1 });
    this.tower(-18, 0, Z - 60, 6, 84, { spire: 1.1 }); this.tower(20, 0, Z - 62, 6, 78, { spire: 1.1 });
    for (const [x, r] of [[-22, 9.5], [22, 9.5], [-48, 8.2], [48, 8.2], [-74, 9.5], [78, 9.5]]) this.col.circle(x, x === -74 ? Z - 8 : x === 78 ? Z - 4 : Z + 1.5, r);
    A('brick', box(36, 60, 40, 0.3), M(0, 24, Z - 24)); // nave
    A('iron', loft([{ y: 0, rx: 19.5, rz: 21, p: 8 }, { y: 24, rx: 0.4, rz: 21, p: 8 }], 16, { sub: 1, flat: true }), M(0, 54, Z - 24));
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { const z = Z - 14 - i * 11, pts = []; for (let k = 0; k <= 6; k++) { const t = k / 6; pts.push([s * lerp(18, 34, t), lerp(50, 30, t * t), z, 0.9]); } A('brick', tube(pts, 4, 2), null); A('brick', box(3, 44, 3, 0.2), M(s * 34.5, 18, z)); A('brick', new THREE.ConeGeometry(1.6, 8, 4), M(s * 34.5, 44, z, 0, Math.PI / 4)); }
    // broad ceremonial stair
    for (let i = 0; i < 7; i++) { A('paving', box(40 - i * 1.6, 0.42, 14 - i * 1.7, 0.06), M(0, 0.18 + i * 0.36, Z + 11 - i * 0.2)); this.terrain.platforms.push({ x: 0, z: Z + 11 - i * 0.2, hx: 20 - i * 0.8, hz: 7 - i * 0.85, y: 0.38 + i * 0.36 }); }
    for (const s of [-1, 1]) this.brazier(s * 9, 2.6, Z + 8, 1.6);
  }
  farSilhouettes() {
    const R = rng(5), put = (x, z, h, r, o) => this.tower(x, -8, z, r, h, { zone: 'far', seg: 6, lit: 0.3, spire: 1.3, ...o });
    for (let i = 0; i < 26; i++) { const x = R.range(-260, 260), z = R.range(-420, -230); put(x, z, R.range(60, 150) * (1 - Math.abs(x) / 420), R.range(6, 12), { broken: R() < 0.25 ? 1 : 0 }); }
    for (let i = 0; i < 22; i++) { const s = i % 2 ? 1 : -1; put(s * R.range(170, 330), R.range(-200, 260), R.range(50, 120), R.range(6, 11), { broken: R() < 0.4 ? 1 : 0 }); }
    // jagged mountain wall
    for (let i = 0; i < 40; i++) { const a = lerp(-0.15, Math.PI + 0.15, i / 39) * 1.0, d = R.range(400, 470); const x = Math.cos(a) * d, z = -Math.sin(a) * d; const h = R.range(60, 150); this.add('rock', erode(loft([{ y: 0, rx: 70, rz: 60 }, { y: h * 0.5, rx: 34, rz: 28 }, { y: h, rx: 3, rz: 3 }], 9, { sub: this.cheap ? 2 : 3 }), 11, 0.05, i * 7), M(x, -20, z), 0.03, 'far'); }
    // a colossal forgotten god, half swallowed by the haze
    this.god(120, -30, -205, 6.2, 'far', 2); this.god(-150, -26, -120, 5.4, 'far', 0);
    // shattered citadel fragments still hanging in the air
    this.floaters = []; for (let i = 0; i < 9; i++) { const g = merge([erode(loft([{ y: -9, rx: 0.5, rz: 0.5 }, { y: -4, rx: 4, rz: 3 }, { y: 0, rx: 6.5, rz: 5 }, { y: 0.8, rx: 6, rz: 4.6 }], 11, { sub: 3 }), 1, 0.3, i * 9), xf(loft([{ y: 0, rx: 1.7, rz: 1.7 }, { y: 9, rx: 1.5, rz: 1.5 }, { y: 9.4, rx: 1.9, rz: 1.9 }, { y: 16, rx: 0.05, rz: 0.05 }], 6, { sub: 1, flat: true }), M(R.range(-2, 2), 0.5, R.range(-2, 2))), xf(box(5, 4, 0.8), M(1, 2, 2))]);
      const m = new THREE.Mesh(boxUV(g, 0.2), mats.brick), s = R.range(0.8, 2.6), a = R.range(-1.2, 1.2); m.position.set(Math.sin(a) * R.range(80, 190), R.range(50, 115), -110 - Math.cos(a) * R.range(40, 120)); m.scale.setScalar(s); m.rotation.set(R.range(-0.25, 0.25), R() * 6, R.range(-0.25, 0.25)); this.group.add(m); this.floaters.push({ m, y: m.position.y, p: R() * 6, w: R.range(0.1, 0.25) }); }
    this.updaters.push((dt, t) => { for (const f of this.floaters) { f.m.position.y = f.y + Math.sin(t * f.w + f.p) * 2.5; f.m.rotation.y += dt * 0.008; } });
  }

  // ---------- bridge & arena ----------
  bridge() {
    const L = BRIDGE.z1 - BRIDGE.z0, n = 22, hw = BRIDGE.hw, A = (m, g, t, uv) => this.add(m, g, t, uv, 'south'), R = this.r;
    for (let i = -2; i < n + 2; i++) { const z = BRIDGE.z0 + ((i + 0.5) / n) * L, y = bridgeY(z), dy = bridgeY(z + 1.3) - bridgeY(z - 1.3); A('paving', box(hw * 2 + 0.6, 0.8, L / n + 0.06, 0.05), M(0, y - 0.4, z, -Math.atan2(dy, 2.6)), 0.21); }
    // spandrel walls with three great arches
    const sh = new THREE.Shape(); sh.moveTo(-L / 2 - 6, -52); sh.lineTo(-L / 2 - 6, -0.3); for (let i = 0; i <= 20; i++) { const t = i / 20; sh.lineTo((t - 0.5) * L, bridgeY(BRIDGE.z0 + t * L) - 0.7); } sh.lineTo(L / 2 + 6, -0.3); sh.lineTo(L / 2 + 6, -52); sh.lineTo(-L / 2 - 6, -52);
    for (const c of [-19, 0, 19]) { const h = new THREE.Path(); const w = 7.6; h.moveTo(c - w, -51.9); h.lineTo(c - w, -17); h.quadraticCurveTo(c - w, -5, c, -3.6 + (c ? -1 : 1)); h.quadraticCurveTo(c + w, -5, c + w, -17); h.lineTo(c + w, -51.9); h.lineTo(c - w, -51.9); sh.holes.push(h); }
    A('brick', new THREE.ExtrudeGeometry(sh, { depth: hw * 2 - 0.4, bevelEnabled: false, curveSegments: 10 }), M(hw - 0.2, 0, (BRIDGE.z0 + BRIDGE.z1) / 2, 0, -Math.PI / 2, 0), 0.22);
    for (const s of [-1, 1]) for (let i = -1; i <= n; i++) {
      const z = BRIDGE.z0 + (i / n) * L + 0.5, y = bridgeY(z);
      if (i % 4 === 0) { A('brick', box(0.95, 2.3, 0.95, 0.08), M(s * (hw + 0.1), y + 1, z)); A('statue', new THREE.ConeGeometry(0.62, 0.9, 4), M(s * (hw + 0.1), y + 2.55, z, 0, Math.PI / 4)); if (i % 8 === 0) this.kneeler(s * (hw + 0.1), y + 2.2, z, s); }
      else if (R() < 0.82) { A('brick', box(0.42, 0.95, 2.45, 0.06), M(s * (hw + 0.1), y + 0.42, z, 0, 0, R.range(-0.03, 0.03))); A('statue', box(0.62, 0.2, 2.5, 0.05), M(s * (hw + 0.1), y + 0.98, z)); } else A('brick', erode(box(0.5, 0.5, 1.8), 0.15, 2, i), M(s * (hw + 0.1), y + 0.15, z));
    }
    for (const s of [-1, 1]) this.col.box(s * (hw + 0.2), (BRIDGE.z0 + BRIDGE.z1) / 2, 0.45, L / 2 + 4, 0, 60);
    for (const [z, h] of [[BRIDGE.z0 - 5, 13], [BRIDGE.z1 + 5, 12]]) this.archway(0, z, h, 4.7, 'south');
    for (const z of [BRIDGE.z0 - 3, BRIDGE.z1 + 2.5]) for (const s of [-1, 1]) this.brazier(s * 6.6, this.terrain.height(s * 6.6, z), z, 1);
  }
  archway(x, z, h, hw, zone, rot = 0) {
    const m = M(x, 0, z, 0, rot), R = rng(Math.abs(z * 7) | 0), e = Math.round((hw + 2.4) * 2) / 2, gone = [R.range(-0.7, -0.35) * hw, R.range(0.3, 0.75) * hw];
    const top = (u) => { const a = Math.abs(u), v = a > hw ? h - 2 + (e - a) / (e - hw) * 2 : h + 3.6 * (1 - a / hw); return v - Math.max(0, 1 - Math.min(...gone.map((g) => Math.abs(u - g))) / 1.3) * Math.min(1.8, v - h + 0.4); };
    this.masonry.wall(m, { x0: -e, x1: e, y0: -3, top, depth: 2.2, zone, inner: [[hw, -3], ...arcPoints(hw, h * 0.52, h - 1.2), [-hw, -3]], tooth: 0.5, torn: false });
    for (const k of [-1, 1]) this.masonry.quoins(m, k * e, 0, h - 2.5, 2.2, k);
    this.add('statue', archRing(hw, h - 1.2, 0.3, 2.6, h * 0.52), M(x, 0, z), 0.4, zone);
    for (const k of [-1, 1]) { this.add('brick', new THREE.ConeGeometry(0.9, 3.6, 4), M(x + k * (hw + 1.2), h + 0.2, z, 0, Math.PI / 4), 0.3, zone); this.col.box(x + k * (hw + 1.2), z, 1.3, 1.3, 0, h); }
  }
  kneeler(x, y, z, s) { // small hooded pilgrim statue
    const g = merge([loft([{ y: 0, rx: 0.34, rz: 0.44 }, { y: 0.35, rx: 0.3, rz: 0.36 }, { y: 0.75, rx: 0.24, rz: 0.2, z: 0.03 }, { y: 0.95, rx: 0.1, rz: 0.1, z: 0.05 }], 10), xf(loft([{ y: 0, rx: 0.11, rz: 0.13 }, { y: 0.14, rx: 0.14, rz: 0.16 }, { y: 0.3, rx: 0.05, rz: 0.07, z: -0.03 }], 8), M(0, 0.92, 0.1, 0.4))]); this.add('statue', g, M(x, y, z, 0, -s * Math.PI / 2, 0, 1.3), 0.6, 'south');
  }
  arena() {
    const A = (m, g, t, uv) => this.add(m, g, t, uv, 'arena'), R = rng(12), { x: cx, z: cz } = ARENA;
    // sun-seal inlaid in the floor
    for (const [r, w] of [[34, 0.5], [22, 0.35], [9, 0.3]]) { const g = new THREE.RingGeometry(r, r + w, 96, 1); A('iron', g, M(cx, 0.045, cz, -Math.PI / 2), 0.4); }
    for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU, l = i % 2 ? 6 : 11.5; const g = new THREE.PlaneGeometry(i % 2 ? 0.22 : 0.36, l); A(i % 2 ? 'iron' : 'gold', g, M(cx + Math.cos(a) * (9.4 + l / 2), 0.05, cz + Math.sin(a) * (9.4 + l / 2), -Math.PI / 2, -a + Math.PI / 2), 0.4); }
    // colonnade ring
    for (let i = 0; i < 20; i++) { const a = (i / 20) * TAU + 0.157; const x = cx + Math.cos(a) * 43, z = cz + Math.sin(a) * 43; if (Math.abs(x) < 9 && z > cz) continue; if (Math.abs(x) < 12 && z < cz) continue;
      const full = R() < 0.55, h = full ? 13 : R.range(2.5, 9); this.column(x, 0, z, 1.15, h, !full, 'arena'); this.col.circle(x, z, 1.6, h);
      if (full && R() < 0.75) { const b = a + TAU / 20, x2 = cx + Math.cos(b) * 43, z2 = cz + Math.sin(b) * 43; const len = Math.hypot(x2 - x, z2 - z) * (R() < 0.5 ? 1 : 0.55); const dir = Math.atan2(x2 - x, z2 - z); A('brick', erode(box(1.7, 1.6, len, 0.15), 0.12, 0.6, i), M(x + Math.sin(dir) * len / 2, 14.3, z + Math.cos(dir) * len / 2, 0, dir)); } }
    for (let i = 0; i < 26; i++) { const a = R() * TAU, d = R.range(45, 54), x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d; if (Math.abs(x) < 9) continue; const l = R.range(1.5, 4.5); A('statue', drum(1.05, l, i), M(x, this.terrain.base(x, z) + 0.7, z, Math.PI / 2, R() * 6, R.range(-0.2, 0.2))); }
    this.archway(0, -8, 17, 7.5, 'arena');
    for (const [a] of [[0.45], [2.7], [3.75], [5.65]]) this.brazier(cx + Math.cos(a) * 38.5, 0, cz + Math.sin(a) * 38.5, 1.5);
  }
  column(x, y, z, r, h, broken, zone) {
    // Drums set one on another: hollow flutes with sharp ridges, open joints, and stretches where the ridges have been knocked off.
    const Q = rng(Math.round(x * 31 + z * 17) >>> 0), n = Math.max(2, Math.round(h / (r * 2.1))), ring = []; for (let i = 0; i < n; i++) { const a0 = Q() * TAU, w0 = Q.range(0.3, 1.1), turn = Q.range(-0.03, 0.03), cut = Q.range(0.3, 1), f = (a) => { const d = Math.abs(((a - a0 + Math.PI * 3) % TAU) - Math.PI), worn = d < w0 ? cut * (1 - (d / w0) ** 4) : 0, s = Math.abs(Math.sin((a + turn) * 8)); return 1 - 0.085 * Math.sqrt(s) * (1 - worn) - 0.07 * worn; }, k = (t) => r * (1 - 0.14 * ((i + t) / n) ** 1.4), y0 = (h * i) / n, y1 = (h * (i + 1)) / n, e = 0.035 + 0.03 * r; ring.push({ y: y0, rx: k(0) * 0.93, rz: k(0) * 0.93, f, hard: 1 }, { y: y0 + e, rx: k(0), rz: k(0), f, hard: 1 }, { y: y1 - e, rx: k(1), rz: k(1), f, hard: 1 }, { y: y1, rx: k(1) * 0.93, rz: k(1) * 0.93, f, hard: 1 }); }
    const g = loft(ring, this.cheap ? 32 : 80, { sub: 1 });
    if (broken) { const P = g.attributes.position; for (let i = 0; i < P.count; i++) if (P.getY(i) > h * 0.9) P.setY(i, h - Math.abs(Math.sin(P.getX(i) * 2.7 + x) + Math.cos(P.getZ(i) * 3.1 + z)) * r * 0.6); g.computeVertexNormals(); }
    this.add('pillar', g, M(x, y, z), 0.3, zone); this.add('pillar', box(r * 2.7, 0.55, r * 2.7, 0.08), M(x, y + 0.12, z), 0.3, zone); this.add('pillar', loft([[0.36, 1.24], [0.44, 1.35], [0.54, 1.35], [0.62, 1.22], [0.68, 1.12], [0.75, 1.1], [0.8, 1.19], [0.88, 1.19], [0.94, 1.03]].map(([y, k]) => ({ y, rx: r * k, rz: r * k })), 32, { sub: 1 }), M(x, y, z), 0.3, zone);
    if (!broken) { this.add('pillar', loft([{ y: 0, rx: r * 0.86, rz: r * 0.86 }, { y: 0.5, rx: r * 1.2, rz: r * 1.2 }, { y: 0.8, rx: r * 1.4, rz: r * 1.4 }], 16), M(x, y + h - 0.2, z), 0.3, zone); this.add('pillar', box(r * 2.9, 0.5, r * 2.9, 0.08), M(x, y + h + 0.75, z), 0.3, zone); }
  }

  // ---------- temple, statues, ruins ----------
  temple() {
    const cx = -56, cz = 42, A = (m, g, t, uv) => this.add(m, g, t, uv, 'west'), y0 = 0.2;
    for (let i = 0; i < 4; i++) { const hx = 13.5 - i * 0.7, hz = 16 - i * 0.7, y = y0 + (i + 1) * 0.4; A('paving', box(hx * 2, 0.5, hz * 2, 0.06), M(cx, y - 0.25, cz), 0.21); this.terrain.platforms.push({ x: cx, z: cz, hx, hz, y }); }
    const top = y0 + 1.6; const broken = new Set([1, 4, 7, 9, 12]); let k = 0;
    for (const sx of [-1, 1]) for (let i = 0; i < 6; i++, k++) { const x = cx + sx * 9.4, z = cz - 12 + i * 4.8, b = broken.has(k), h = b ? 2 + ((k * 37) % 50) / 10 : 9; this.column(x, top, z, 0.72, h, b, 'west'); this.col.circle(x, z, 1.05, top + h); }
    for (const x of [-4.4, 0, 4.4]) { this.column(cx + x, top, cz - 12, 0.72, 9, false, 'west'); this.col.circle(cx + x, cz - 12, 1.05); }
    A('brick', erode(box(20.6, 1.5, 2, 0.15), 0.08, 0.7), M(cx, top + 10.6, cz - 12)); const ped = new THREE.Shape(); ped.moveTo(-10.6, 0); ped.lineTo(2, 4.4); ped.lineTo(4.2, 3.1); ped.lineTo(5, 1.6); ped.lineTo(7, 0); ped.lineTo(-10.6, 0); A('brick', new THREE.ExtrudeGeometry(ped, { depth: 1.6, bevelEnabled: true, bevelSize: 0.1, bevelThickness: 0.1, bevelSegments: 1 }), M(cx, top + 11.4, cz - 12.8));
    A('brick', erode(box(1.8, 1.4, 10, 0.15), 0.1, 0.7, 4), M(cx - 9.4, top + 10.6, cz - 7.5)); A('brick', erode(box(1.8, 1.4, 9.6, 0.15), 0.1, 0.7, 6), M(cx + 9.4, top + 3.6, cz + 3, 0.62, 0, 0));
    for (const [x, z, ry] of [[-3, 7, 0.4], [4, 3, 1.9], [2, 11, 2.7]]) { A('statue', drum(0.7, 4.2, x), M(cx + x, top + 0.6, cz + z, Math.PI / 2, ry)); this.col.circle(cx + x, cz + z, 1.1, top + 1.3); }
    // altar with a beheaded god
    A('statue', box(4.4, 1.1, 2.4, 0.1), M(cx, top + 0.55, cz - 7.6)); this.col.box(cx, cz - 7.6, 2.2, 1.2, 0, top + 1.1); this.god(cx, top, cz - 10.2, 0.42, 'west', 1); this.col.circle(cx, cz - 10, 1.2);
    for (const s of [-1, 1]) this.brazier(cx + s * 3.4, top, cz - 7.4, 0.8);
    this.shrine = new THREE.Vector3(cx, top, cz - 5.2);
  }
  // Towering robed deity. kind 0 sword-bearer, 1 beheaded, 2 arms outstretched
  god(x, y, z, s, zone, kind = 0, ry = 0) {
    const fold = (a) => 1 + 0.06 * Math.sin(a * 11) + 0.035 * Math.sin(a * 19 + 1), g = [], sub = zone === 'far' ? 2 : 4, seg = zone === 'far' ? 36 : 64;
    g.push(loft([{ y: 0, rx: 2.0, rz: 1.7, f: fold }, { y: 2.6, rx: 1.55, rz: 1.25, f: fold }, { y: 5.4, rx: 1.12, rz: 0.88, f: fold }, { y: 6.6, rx: 1.1, rz: 0.8 }, { y: 8.2, rx: 1.5, rz: 0.92 }, { y: 9.2, rx: 1.42, rz: 0.8 }, { y: 9.8, rx: 0.62, rz: 0.55 }, { y: 10.3, rx: 0.4, rz: 0.42 }], seg, { sub }));
    for (const k of [-1, 1]) { g.push(xf(loft([{ y: -0.7, rx: 0.4, rz: 0.4 }, { y: 0, rx: 0.8, rz: 0.72 }, { y: 0.55, rx: 0.3, rz: 0.3 }], 14, { sub: 3 }), M(k * 1.5, 8.7, 0)));
      if (kind === 2) g.push(tube([[k * 1.5, 8.7, 0, 0.55], [k * 3, 8.1, 0.5, 0.5], [k * 4.4, 9.4, 1.2, 0.34], [k * 4.9, 10.4, 1.4, 0.24]], 12, 5, 0.05), xf(shell([{ y: -3.4, rx: 0.25, rz: 0.4 }, { y: 0, rx: 1.2, rz: 0.5 }], Math.PI, TAU, 10, 0.1), M(k * 3.4, 8.2, 0.7)));
      else g.push(tube([[k * 1.55, 8.6, 0.1, 0.55], [k * 1.75, 6.9, 0.5, 0.5], [k * 0.95, 6.3, 1.25, 0.4], [k * 0.12, 6.3, 1.45, 0.28]], 12, 5, 0.05)); }
    if (kind !== 1) { g.push(xf(loft([{ y: 0, rx: 0.36, rz: 0.42 }, { y: 0.5, rx: 0.62, rz: 0.72 }, { y: 1.2, rx: 0.7, rz: 0.8 }, { y: 1.8, rx: 0.42, rz: 0.55, z: -0.1 }, { y: 2.2, rx: 0.06, rz: 0.1, z: -0.25 }], 22, { sub: 3 }), M(0, 10.1, 0.15, 0.22))); g.push(xf(shell([{ y: 0.1, rx: 0.5, rz: 0.75 }, { y: 1.1, rx: 0.8, rz: 0.98 }, { y: 1.9, rx: 0.45, rz: 0.6 }], -0.4, Math.PI + 0.4, 14, 0.12), M(0, 10, 0.08, 0.25)));
      for (let i = 0; i < 9; i++) { const a = lerp(-1.25, 1.25, i / 8); g.push(xf(new THREE.ConeGeometry(0.13, i % 2 ? 1.2 : 1.9, 4), M(Math.sin(a) * 1.55, 11.3 + Math.cos(a) * 1.55, -0.35, 0, 0, -a))); } g.push(xf(new THREE.TorusGeometry(1.25, 0.1, 6, 30), M(0, 11.3, -0.35))); }
    if (kind !== 2) { g.push(xf(blade([[-6, 0.02, 0.02], [-5.4, 0.42, 0.13], [-0.4, 0.5, 0.15], [0, 0.5, 0.15]]), M(0, 6.4, 1.62))); g.push(xf(box(2.5, 0.34, 0.4), M(0, 6.6, 1.62)), xf(cyl(0.16, 0.16, 1.5, 8), M(0, 6.7, 1.62))); }
    const m = M(x, y, z, 0, ry, 0, s); g.forEach((q) => this.add('statue', q, m, 0.22, zone));
    this.add('brick', box(5.4, 2, 5, 0.12), m.clone().multiply(M(0, -1, 0)), 0.22, zone); this.add('brick', box(4.6, 0.8, 4.2, 0.12), m.clone().multiply(M(0, 0.2, 0)), 0.22, zone);
  }
  statues() {
    const { x: cx, z: cz } = ARENA; let i = 0;
    for (const a of [0.12, 0.72, 2.42, 3.02, 3.72, 5.7]) { const x = cx + Math.cos(a) * 57, z = cz + Math.sin(a) * 57, y = this.terrain.base(x, z) + 2; this.god(x, y, z, 2.05, 'arena', i % 3, Math.atan2(cx - x, cz - z)); this.col.box(x, z, 5.8, 5.4, Math.atan2(cx - x, cz - z)); i++; }
    // fallen colossus: severed head and hand on the battlefield
    const hx = 46, hz = 58, hy = this.terrain.base(hx, hz);
    this.head = M(hx, hy + 3.3, hz, -0.42, -1.15, 0.38, 10.5); /* both are carved in Blender and come with the dead: see fallen() */ this.col.circle(hx, hz, 4.6, hy + 7);
    const px = 34, pz = 30, py = this.terrain.base(px, pz); this.hand = M(px, py + 0.5, pz, 0.1, -0.75, 0.14, 1.2); /* the hand itself comes with the dead: see fallen() */ this.col.circle(px, pz, 2.7, py + 9);
  }
  gateRuins() {
    const R = rng(31), A = (m, g, t, uv, z = 'mid') => this.add(m, g, t, uv, z);
    // broken house and wall fragments lining the approach
    const frag = (x, z, ry, w, h, seed) => {
      const y = this.terrain.base(x, z), t = collapse(rng(seed), w, h), wins = w > 7 ? [-w / 4, w / 4].map((c) => [Math.round(c * 2) / 2, 1, 1, Math.max(2, Math.round(h * 0.56) / 2), h * 0.42]) : [];
      const top = (u) => { let v = t(u); for (const [c, q, , , p] of wins) if (Math.abs(u - c) < q + 0.8) v = Math.max(v, p + 0.7); return v; }; // a window keeps its head
      this.masonry.wall(M(x, y, z, 0, ry), { x0: -w / 2, x1: w / 2, y0: -2.5, top, depth: 1.1, zone: 'mid', windows: wins }); this.col.box(x, z, w / 2, 0.7, ry, y + h);
    };
    [[-27, 84, 0.3, 14, 10], [-34, 74, 1.7, 10, 8], [26, 86, -0.2, 12, 9], [60, 30, 1.4, 14, 11], [22, 2, 0.5, 11, 9], [-24, 4, -0.4, 12, 10], [-36, 10, 1.2, 9, 7], [44, 6, -0.7, 10, 8], [-20, 168, 0.6, 12, 9], [24, 172, -0.7, 13, 11], [-60, 74, 0.2, 13, 9], [64, 84, 2.3, 12, 8]].forEach((a, i) => frag(...a, i + 3));
    // rib-cage of a dead divine beast arching over the road
    for (let i = 0; i < 8; i++) { const z = 62 - i * 5.2, k = 1 - Math.abs(i - 3) * 0.09; for (const s of [-1, 1]) { if (i === 5 && s > 0) continue; const x = s * 9.5 * k, y = this.terrain.base(x, z) - 1.5; const br = (i === 2 && s < 0) || (i === 6 && s > 0); const pts = [[x, y, z, 0.75], [s * 13 * k, y + 5 * k, z - 0.6, 0.66], [s * 11.6 * k, y + 11 * k, z - 1.4, 0.5]]; if (!br) pts.push([s * 6.5 * k, y + 14.8 * k, z - 2, 0.34], [s * 2 * k, y + 15.2 * k, z - 2.3, 0.1]); A('bone', rib(pts, i * 2 + s, this.cheap ? { seg: 10, sub: 6, broken: br } : { broken: br }), null, 0); (this.ribs ||= [])[i * 2 + (s > 0 ? 1 : 0)] = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2]))).getPoints(24); this.col.circle(x + s * 0.7, z, 1.0, y + 12); } }
    for (let i = 0; i < 9; i++) A('bone', erode(loft([{ y: -0.9, rx: 0.9, rz: 1 }, { y: 0, rx: 1.3, rz: 1.1 }, { y: 0.9, rx: 0.9, rz: 1 }], 10, { sub: 3 }), 0.15, 1, i), M(19 + Math.sin(i * 0.5) * 3, this.terrain.base(19, 24 - i * 2.2) + 0.5, 24 - i * 2.2, Math.PI / 2, 0.3), 0.3);
    // horned skull
    const sx = -15, sz = 28, sy = this.terrain.base(sx, sz), sk = [erode(loft([{ y: -4.4, rx: 0.5, rz: 0.45 }, { y: -2.6, rx: 1.05, rz: 0.9 }, { y: -0.6, rx: 1.6, rz: 1.35, f: (a) => 1 - 0.32 * (Math.exp(-((a - 0.8) ** 2) * 14) + Math.exp(-((a - 2.34) ** 2) * 14)) }, { y: 1, rx: 1.9, rz: 1.6 }, { y: 2.1, rx: 1.1, rz: 1 }, { y: 2.5, rx: 0.2, rz: 0.2 }], 28, { sub: 5 }), 0.08, 1.4)]; for (const s of [-1, 1]) sk.push(tube([[s * 1.4, 1.1, 0, 0.55], [s * 3.4, 1.8, 0.2, 0.46], [s * 4.6, 3.7, 0.8, 0.3], [s * 4.2, 5.8, 1.6, 0.05]], 9, 6, 0.06)); this.add('bone', merge(sk), M(sx, sy + 1.5, sz, 1.95, 0.5, 0.2, 1.25), 0.3, 'mid'); this.col.circle(sx, sz, 2.6, sy + 3.5);
  }
  brazier(x, y, z, s = 1) {
    const m = M(x, y, z, 0, 0, 0, s); this.add('iron', loft([{ y: 0, rx: 0.42, rz: 0.42 }, { y: 0.12, rx: 0.4, rz: 0.4 }, { y: 0.25, rx: 0.12, rz: 0.12 }, { y: 1.15, rx: 0.09, rz: 0.09 }, { y: 1.3, rx: 0.3, rz: 0.3 }, { y: 1.65, rx: 0.52, rz: 0.52 }, { y: 1.72, rx: 0.5, rz: 0.5 }], 12, { sub: 2 }), m, 0.6, 'mid'); for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; this.add('iron', new THREE.ConeGeometry(0.05, 0.5, 4), m.clone().multiply(M(Math.cos(a) * 0.52, 1.85, Math.sin(a) * 0.52)), 0.6, 'mid'); }
    this.fires.push({ pos: new THREE.Vector3(x, y + 1.6 * s, z), s }); this.col.circle(x, z, 0.5 * s, y + 1.8 * s);
  }

  // ---------- vegetation ----------
  tree(seed) {
    const R = rng(seed), parts = [];
    const grow = (p, d, len, r, depth) => {
      const n = depth > 1 ? 4 : depth > 0 ? 3 : 2, pts = [[p.x, p.y, p.z, r]]; let q = p.clone(), dir = d.clone(); const kids = [];
      for (let i = 1; i <= n; i++) { dir.add(new THREE.Vector3(R.range(-1, 1), R.range(-0.35, 0.65), R.range(-1, 1)).multiplyScalar(0.36)).normalize(); q = q.clone().addScaledVector(dir, len / n); const rr = r * lerp(1, 0.45, i / n); pts.push([q.x, q.y, q.z, i === n && depth === 0 ? 0.008 : rr]); if (depth > 0 && i > 1) kids.push([q.clone(), dir.clone(), rr]); }
      parts.push(tube(pts, depth > 2 ? 8 : depth > 1 ? 5 : 3, depth > 2 ? 3 : depth > 1 ? 2 : 1, depth > 2 ? 0.14 : 0));
      if (depth > 0) for (const [kp, kd, kr] of kids) for (let k = 0, c = depth > 2 ? 1 : R() < 0.5 ? 2 : 1; k < c; k++) grow(kp, kd.clone().add(new THREE.Vector3(R.range(-1, 1), R.range(-0.1, 0.7), R.range(-1, 1)).multiplyScalar(1.1)).normalize(), len * R.range(0.5, 0.78), kr * 0.72, depth - 1);
    };
    grow(new THREE.Vector3(0, -0.4, 0), new THREE.Vector3(0.1, 1, 0), 4.6, 0.42, 3);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + R(); parts.push(tube([[Math.cos(a) * 0.15, 0.8, Math.sin(a) * 0.15, 0.24], [Math.cos(a) * 0.8, 0.18, Math.sin(a) * 0.8, 0.17], [Math.cos(a + 0.3) * 1.8, -0.06, Math.sin(a + 0.3) * 1.8, 0.1], [Math.cos(a + 0.2) * 2.8, -0.35, Math.sin(a + 0.2) * 2.8, 0.03]], 6, 3)); }
    return merge(parts);
  }
  trees() {
    const R = rng(9), vars = [11, 23, 37, 58].map((s) => this.tree(s)), lists = vars.map(() => []); let n = 0, tries = 0;
    while (n < 60 + 50 * this.density && tries++ < 4000) { const x = R.range(-110, 110), z = R.range(-100, 215), y = this.terrain.base(x, z); if (y < -3 || y > 34 || this.terrain.slope(x, z) > 0.95 || inCrypt(x, z, 4)) continue; const da = Math.hypot(x - ARENA.x, z - ARENA.z); if (da < 53 || Math.abs(x) < 11 || (Math.abs(x + 56) < 17 && Math.abs(z - 42) < 19)) continue; if (Math.abs(x) < 50 && z < 95 && R() < 0.75) continue; if (this.col.near(x, z).some((c) => Math.hypot(c.x - x, c.z - z) < 4)) continue; const s = R.range(0.9, 2.1); lists[(R() * 4) | 0].push(M(x, y, z, R.range(-0.12, 0.12), R() * TAU, R.range(-0.12, 0.12), s)); this.col.circle(x, z, 0.5 * s, y + 6 * s); n++; }
    vars.forEach((g, i) => this.inst(g, mats.bark, lists[i]));
    // the great twisted tree and its roots strangling the temple and road
    const gx = -74, gz = 22, gy = this.terrain.base(gx, gz); this.add('bark', this.tree(71), M(gx, gy, gz, 0, 1, 0.1, 5.2, 4.8), 0, 'west');
    const grain = (g, u, v) => { const a = g.attributes.uv; for (let i = 0; i < a.count; i++) a.setXY(i, a.getX(i) * u, a.getY(i) * v); return g; };
    const root = (pts, r) => { // a thick root with thinner ones wound around it, bark at the scale of the paving
      const p = pts.map(([x, z, h], i) => [x, this.terrain.height(x, z) + h, z, r * (1 - i / pts.length * 0.8)]), c = new THREE.CatmullRomCurve3(p.map((q) => new THREE.Vector3(q[0], q[1], q[2]))), n = (p.length - 1) * 4, g = [grain(tube(p, 13, 8, 0.12), 3, 2)];
      for (let s = 0; s < 3; s++) g.push(grain(tube([...Array(n + 1)].map((_, i) => { const t = i / n, q = c.getPoint(t), d = c.getTangent(t), f = t * (p.length - 1), k = Math.min(Math.floor(f), p.length - 2), R0 = lerp(p[k][3], p[k + 1][3], f - k), a = s * 2.1 + t * (4 + s * 1.3) + Math.sin(i * 1.7 + s) * 0.25, l = Math.hypot(d.x, d.z) || 1, o = R0 * (0.94 + 0.1 * Math.sin(i * 0.9 + s * 2)); return [q.x + (-d.z / l) * Math.cos(a) * o, q.y + Math.sin(a) * o, q.z + (d.x / l) * Math.cos(a) * o, R0 * (0.3 - s * 0.05)]; }), 6, 3, 0.1), 1, 1));
      this.add('bark', merge(g), null, 0, 'mid');
    };
    root([[-70, 24, 1], [-66, 31, 2.4], [-60, 35, 0.6], [-57, 42, 1.3], [-50, 48, 0.2], [-44, 52, -0.5]], 1.0); root([[-70, 20, 1], [-62, 17.6, 4.6], [-52, 20, -0.1], [-40, 17, 1.7], [-30, 20, 0], [-22, 16, 0.5], [-15, 17, -0.6]], 0.9); root([[-73, 28, 1], [-72, 40, 2.8], [-68, 50, 1], [-62, 57, 1.8], [-56, 60, -0.6]], 0.85);
    root([[50, 14, -1], [44, 18, 2.2], [36, 16, 0.1], [29, 20, 1.6], [23, 17, -0.5]], 0.7); root([[14, 186, -1], [10, 181, 1.6], [7.5, 175, 0.2], [9, 167, 1.2], [13, 161, -0.6]], 0.6); root([[-16, 180, -1], [-11, 176, 1.8], [-8, 169, 0.3], [-10, 161, 1.2], [-15, 158, -0.6]], 0.6);
  }

  // Earth thrown up where a blade went in: the ground's own surface and paint, lifted a hand high and dark at the steel.
  mounds(list) {
    const R = rng(57), N = this.cheap ? 9 : 18, rings = [[0.1, 0.8, 0.35], [0.32, 1, 0.62], [0.58, 0.6, 0.86], [0.85, 0.16, 0.98], [1.15, -0.1, 1]], cells = new Map(), mat = groundMaterial(this.cheap); mat.vertexColors = true;
    for (const m of list) { const k = `${Math.floor(m.elements[12] / 48)},${Math.floor(m.elements[14] / 48)}`; (cells.get(k) || cells.set(k, []).get(k)).push(m); }
    for (const l of cells.values()) {
      const p = [], u = [], c = [], id = []; for (const m of l) {
        const x0 = m.elements[12], z0 = m.elements[14], r = R.range(0.3, 0.52), h = r * R.range(0.24, 0.34), a0 = R() * TAU, o = p.length / 3;
        for (const [q, e, d] of rings) for (let i = 0; i < N; i++) { const a = a0 + (i / N) * TAU, w = r * q * (1 + 0.24 * Math.sin(a * 2 + a0 * 3) + 0.13 * Math.sin(a * 5 + a0) + 0.06 * Math.sin(a * 9)), x = x0 + Math.cos(a) * w, z = z0 + Math.sin(a) * w; p.push(x, this.terrain.base(x, z) + h * e * (e > 0 ? 0.9 + 0.2 * Math.sin(a * 3 + q * 5 + a0) : 1), z); u.push(x / 5, z / 5); c.push(d, d, d); }
        for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < N; i++) { const a = o + j * N + i, b = o + j * N + (i + 1) % N; id.push(a, b, a + N, b, b + N, a + N); }
        for (let i = 1; i < N - 1; i++) id.push(o, o + i + 1, o + i);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setIndex(id); g.computeVertexNormals();
      { const n = g.attributes.normal, v = new THREE.Vector3(), t = new THREE.Vector3(), H = (x, z) => this.terrain.base(x, z), B = N * rings.length; for (let i = 0; i < n.count; i++) { const k = [0, 0, 0.25, 0.75, 1][Math.floor((i % B) / N)]; if (!k) continue; const x = p[i * 3], z = p[i * 3 + 2]; t.set(H(x - 0.4, z) - H(x + 0.4, z), 0.8, H(x, z - 0.4) - H(x, z + 0.4)).normalize(); v.fromBufferAttribute(n, i).lerp(t, k).normalize(); n.setXYZ(i, v.x, v.y, v.z); } } // the skirt takes the light as the ground does, so no edge shows
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.matrixAutoUpdate = false; this.group.add(m);
    }
  }
  // ---------- battlefield ----------
  battlefield() {
    const R = rng(21), sword = merge([blade([[-0.3, 0.05, 0.012], [0.95, 0.045, 0.012], [1.0, 0.045, 0.012]]), xf(box(0.34, 0.05, 0.06), M(0, 1.02, 0)), xf(cyl(0.02, 0.022, 0.24, 6), M(0, 1.03, 0)), xf(new THREE.SphereGeometry(0.04, 8, 6), M(0, 1.29, 0))]);
    const spear = merge([cyl(0.022, 0.018, 2.6, 6), xf(blade([[0, 0.02, 0.012], [0.12, 0.06, 0.014], [0.42, 0.002, 0.002]]), M(0, 2.58, 0))]);
    // A heater shield: a bowed board with an iron rim, a cross and a boss, so that even half in the sand it reads as one.
    const half = (y) => 0.42 * (y > 0 ? 1 - 0.05 * y : Math.pow(Math.max(1 - (y / -0.6) ** 2, 0), 0.8)), bow = (x, y) => 0.96 - 0.55 * x * x - 0.12 * y * y, face = (back) => { const g = new THREE.PlaneGeometry(1, 1, 8, 12), P = g.attributes.position; for (let i = 0; i < P.count; i++) { const y = lerp(-0.6, 0.45, P.getY(i) + 0.5), x = P.getX(i) * 2 * half(y); P.setXYZ(i, x, y, bow(x, y) - back); } if (back) { const id = g.index.array; for (let i = 0; i < id.length; i += 3) { const t = id[i]; id[i] = id[i + 1]; id[i + 1] = t; } } g.computeVertexNormals(); return g; };
    const edge = []; for (let i = 0; i <= 10; i++) { const y = lerp(0.45, -0.6, i / 10); edge.push([half(y), y]); } const rim = [...edge, ...edge.slice(0, -1).reverse().map(([x, y]) => [-x, y]), edge[0]].map(([x, y]) => [x, y, bow(x, y) - 0.01, 0.026]);
    const shield = merge([face(0), face(0.03), tube(rim, 6, 1), tube([0.44, 0.1, -0.25, -0.58].map((y) => [0, y, bow(0, y), 0.028]), 5, 2), tube([-0.4, 0, 0.4].map((x) => [x, 0.14, bow(x, 0.14), 0.028]), 5, 2), xf(new THREE.SphereGeometry(0.095, 12, 8), M(0, 0.14, 0.95, 0, 0, 0, 1, 1, 0.7))]);
    const helm = loft([{ y: 0, rx: 0.13, rz: 0.15 }, { y: 0.14, rx: 0.14, rz: 0.17 }, { y: 0.26, rx: 0.1, rz: 0.12 }, { y: 0.31, rx: 0.01, rz: 0.01 }], 12, { sub: 2 });
    const L = { sword: [], spear: [], shield: [], helm: [], corpse: [] };
    for (let i = 0; i < 200 + 230 * this.density; i++) { const far = R() < 0.25; const x = far ? R.range(-38, 38) : R() * R() * 50 * (R() < 0.5 ? -1 : 1), z = far ? R.range(-95, 0) : R.range(-2, 88); const da = Math.hypot(x - ARENA.x, z - ARENA.z); if (da < 30) continue; const y = this.terrain.base(x, z), k = R(); if (y < -3 || inCrypt(x, z)) continue;
      if (k < 0.4) L.sword.push(M(x, y - 0.1, z, R.range(-0.45, 0.45), R() * 6, R.range(-0.45, 0.45), R.range(1, 1.45))); else if (k < 0.62) L.spear.push(R() < 0.6 ? M(x, y - 0.3, z, R.range(-0.4, 0.4), R() * 6, R.range(-0.4, 0.4), 1.15) : M(x, y + 0.05, z, Math.PI / 2, R() * 6, 0, 1.15)); else if (k < 0.75) L.shield.push(M(x, y + 0.1, z, -R.range(1.1, 1.6), R() * 6, 0, 1.1).multiply(M(0, 0, -0.9))); else if (k < 0.82) L.helm.push(M(x, y, z, R(), R() * 6, R())); else L.corpse.push(M(x, y - 0.03, z, 0, R() * 6, 0, 1.1)); }
    this.inst(sword, mats.iron, L.sword, { cast: true }); this.inst(spear, mats.spear, L.spear); this.inst(boxUV(shield, 1), mats.shield, L.shield, { cast: false }); this.inst(helm, mats.iron, L.helm, { cast: false }); this.dead = L.corpse; this.mounds([...L.sword, ...L.spear.filter((m) => m.elements[5] > 0.5)]);
    // torn war banners
    const poles = [], bg = new THREE.PlaneGeometry(1.5, 3.6, 8, 14); bg.translate(0.75, -1.8, 0); const bl = [];
    for (const [x, z, ry, s] of [[8, 74, 0.3, 1.3], [-9, 58, 2.5, 1.4], [12, 36, 0.8, 1.2], [-13, 14, 0.2, 1.5], [15, 10, 2.8, 1.4], [-30, 46, 1, 1.2], [28, 52, 0, 1.3], [-10, -4, 0.2, 1.8], [10, -4, 2.9, 1.8], [-14, 84, 0.5, 1.3], [40, 40, 1.2, 1.2], [-7, 160, 0.4, 1.3], [8, 164, 2.6, 1.3]]) { const y = this.terrain.height(x, z), m = M(x, y - 0.4, z, 0.06, ry, 0.09, s); poles.push(m); bl.push(m.clone().multiply(M(0.03, 5, 0))); }
    this.inst(merge([cyl(0.05, 0.035, 5.6, 7), xf(cyl(0.03, 0.03, 1.7, 5), M(-0.1, 5.02, 0, 0, 0, -Math.PI / 2)), xf(new THREE.ConeGeometry(0.09, 0.5, 4), M(0, 5.8, 0))]), mats.pole, poles);
    this.inst(bg, clothMaterial(), bl);
  }
  /** Lays out the dead once their model is here (tools/character/blender/fallen.py): two poses, half sunk in the ash. */
  async fallen() {
    const [g, ...stones] = await Promise.all([fallen, stoneHand, stoneHead].map((u) => new GLTFLoader().loadAsync(u))), poses = []; g.scene.updateMatrixWorld(true); g.scene.traverse((o) => { if (o.isMesh) poses.push(o); }); const mat = deadMaterial(poses[0].material);
    stones.forEach((h, i) => h.scene.traverse((o) => { if (o.isMesh) this.inst(boxUV(o.geometry, i ? 3 : 0.3), i ? mats.relic : mats.statue, [i ? this.head : this.hand]); })); // the colossus (tools/character/blender/colossus_hand.py, colossus_head.py)
    poses.forEach((o, k) => this.inst(o.geometry.clone().applyMatrix4(o.matrixWorld), mat, this.dead.filter((_, i) => i % poses.length === k), { cast: false })); this.dead = null;
  }
  scatter() {
    const R = rng(44), rocks = [0, 1, 2].map((i) => boxUV(this.cheap ? erode(new THREE.IcosahedronGeometry(1, 1), 0.38, 1.3, i * 13) : creased(erode(erode(new THREE.IcosahedronGeometry(1, 3), 0.46, 1.5, i * 13), 0.07, 5.3, i * 5), 1.0), 0.5)), L = [[], [], []];
    for (let i = 0; i < 350 + 450 * this.density; i++) { const x = R.range(-120, 120), z = R.range(-100, 215), y = this.terrain.base(x, z); if (y < -30 || inCrypt(x, z)) continue; const da = Math.hypot(x - ARENA.x, z - ARENA.z); let s = Math.pow(R(), 4) * 2.4 + 0.1; if (da < 41 || Math.abs(x) < 6) s = Math.min(s, 0.16); L[i % 3].push(M(x, y + s * 0.15, z, R() * 6, R() * 6, R() * 6, s, s * R.range(0.55, 1), s)); if (s > 0.8) this.col.circle(x, z, s * 0.85, y + s * 0.8); }
    rocks.forEach((g, i) => this.inst(g, mats.rock, L[i]));
    // Broken masonry: each kind has lost other corners, cut off along a rough plane.
    const broken = (v) => { const Q = rng(v * 97 + 5), g = new THREE.BoxGeometry(1.05, 0.62, 0.74, 7, 4, 5), P = g.attributes.position, cuts = Array.from({ length: 5 }, (_, i) => { const n = new THREE.Vector3(Q() < 0.5 ? -1 : 1, i < 3 ? 1 : -1, Q() < 0.5 ? -1 : 1).multiply(new THREE.Vector3(Q.range(0.3, 1), Q.range(0.3, 1), Q.range(0.3, 1))).normalize(); return [n, (Math.abs(n.x) * 0.525 + Math.abs(n.y) * 0.31 + Math.abs(n.z) * 0.37) * Q.range(0.6, 0.86)]; }), p = new THREE.Vector3();
      for (let i = 0; i < P.count; i++) { p.fromBufferAttribute(P, i); for (const [n, d] of cuts) { const o = p.dot(n) - d - (fbm(p.x * 5 + v * 9, p.z * 5 + p.y * 7, 3) - 0.45) * 0.12; if (o > 0) p.addScaledVector(n, -o); } P.setXYZ(i, p.x, p.y, p.z); } return boxUV(creased(erode(g, 0.022, 5, v * 13), 0.5), 0.55); };
    const blk = this.cheap ? [boxUV(erode(new THREE.BoxGeometry(1, 0.7, 0.8, 3, 2, 3), 0.09, 2.2), 0.4)] : [1, 2, 3, 4].map(broken), B = []; for (let i = 0; i < 420; i++) { const c = R.pick([[0, -8], [-27, 84], [26, 86], [22, 2], [-24, 4], [60, 30], [44, 6], [-56, 58], [-38, -20], [40, -38], [-41, -70], [38, -84], [0, 87]]); const a = R() * 6, d = R() * R() * 11 + 2; const x = c[0] + Math.cos(a) * d, z = c[1] + Math.sin(a) * d; if (Math.abs(x) < 4 || (Math.abs(x + 56) < 14 && Math.abs(z - 42) < 17)) continue; const s = R.range(0.2, 1.05); B.push(M(x, this.terrain.height(x, z) + s * 0.2, z, R.range(-0.5, 0.5), R() * 6, R.range(-0.5, 0.5), s)); } blk.forEach((g, k) => this.inst(g, mats.rubble, B.filter((_, i) => i % blk.length === k)));
    // Gravel: a stone and the chips round it, thick in some places and missing in others, so that the ground is ground and not a cloth.
    const chip = (d, i, s, x, z, y = 0) => xf(erode(new THREE.IcosahedronGeometry(1, d), 0.42, 1.7, i * 7), M(x, y, z, i, i * 2, i * 3, s, s * 0.7, s * 0.85)), grit = [0, 1, 2].map((v) => boxUV(creased(merge([chip(1, v + 1, 0.13, 0, 0, 0.02), chip(0, v + 5, 0.06, 0.24, 0.1, 0.01), chip(0, v + 9, 0.045, -0.2, 0.22), chip(0, v + 12, 0.05, -0.1, -0.3), chip(0, v + 15, 0.035, 0.34, -0.2)]), 0.6), 1.5)), Lg = [[], [], []];
    for (let i = 0; i < 12000 * this.density; i++) { const x = R.range(-1, 1) * 48, z = R.range(-34, 208); if (fbm(x * 0.09 + 7, z * 0.09, 3) < (z > 152 ? 0.26 : 0.36) + R() * 0.24 || (Math.abs(x) < 3.2 && R() < 0.65) || inCrypt(x, z, 1.7) || Math.hypot(x - ARENA.x, z - ARENA.z) < 40 || (z > BRIDGE.z0 - 1 && z < BRIDGE.z1 + 1)) continue; const y = this.terrain.base(x, z); if (y < -2 || y > 9) continue; { const s = 0.7 + R() ** 3 * 1.3; Lg[i % 3].push(M(x, y + 0.045 - 0.012 * s, z, 0, R() * 6, 0, s)); } }
    grit.forEach((g, i) => this.inst(g, mats.block, Lg[i], { cast: false, cell: 24 }).forEach((m) => { m.userData.reach = 22; }));
    // brittle grass, bent by the wind
    const blades = []; for (let i = 0; i < 7; i++) { const a = R() * 6, h = R.range(0.35, 0.85), w = 0.022, bx = Math.cos(a) * 0.16 * R(), bz = Math.sin(a) * 0.16 * R(), lx = Math.cos(a) * h * 0.4, lz = Math.sin(a) * h * 0.4; const g = new THREE.BufferGeometry(); const px = -Math.sin(a) * w, pz = Math.cos(a) * w; g.setAttribute('position', new THREE.Float32BufferAttribute([bx - px, 0, bz - pz, bx + px, 0, bz + pz, bx + lx * 0.35, h * 0.6, bz + lz * 0.35, bx + px, 0, bz + pz, bx + lx * 0.35 + px * 0.7, h * 0.6, bz + lz * 0.35 + pz * 0.7, bx + lx * 0.35, h * 0.6, bz + lz * 0.35, bx + lx * 0.35, h * 0.6, bz + lz * 0.35, bx + lx * 0.35 + px * 0.7, h * 0.6, bz + lz * 0.35 + pz * 0.7, bx + lx, h, bz + lz], 3)); g.computeVertexNormals(); blades.push(g); }
    const cells = [[]]; for (let i = 0; i < 26000 * this.density; i++) { const x = R.range(-85, 85), z = R.range(-100, 205); const den = fbm(x * 0.06, z * 0.06, 3); if (den < 0.44 + R() * 0.12) continue; const y = this.terrain.base(x, z); if (y < -2 || y > 9 || inCrypt(x, z, 1.7)) continue; const da = Math.hypot(x, z - ARENA.z); if (da < 43 || (Math.abs(x) < 3.4 + R() * 3) || z < -106 || (Math.abs(x + 56) < 14 && Math.abs(z - 42) < 17)) continue; cells[0].push(M(x, y - 0.03, z, 0, R() * 6, 0, R.range(0.7, 1.6))); }
    const gm = grassMaterial(), gg = merge(blades); this.inst(gg, gm, cells[0], { cast: false, cell: 32 });
  }

  // Drop what the haze has already swallowed. Layers, so it never fights with story visibility.
  cull(cam) {
    // A rib beside the lens, or just before it on the way to the knight, goes out as a whole; a bitten one leaves shards in the air.
    this.ribs.forEach((pts, i) => { let d = 99; const K = shared.uPlayer.value, kx = K.x - cam.x, ky = K.y + 1 - cam.y, kz = K.z - cam.z, kk = kx * kx + ky * ky + kz * kz || 1; for (const p of pts) { const x = p.x - cam.x, y = p.y - cam.y, z = p.z - cam.z, t = Math.min(0.86, Math.max(0, (x * kx + y * ky + z * kz) / kk)); d = Math.min(d, Math.hypot(x, y, z) - 4.9, Math.hypot(x - kx * t, y - ky * t, z - kz * t) - 1.5); } const u = shared.uRib.value, want = d < (u[i] > 0.5 ? 0.35 : 0) ? 1 : 0; u[i] += (want - u[i]) * 0.16; if (Math.abs(want - u[i]) < 0.02) u[i] = want; });
    if (!this.cullable) { const S = new THREE.Vector3(); this.cullable = this.group.children.filter((m) => m.isInstancedMesh && m !== this.places.dance.mesh).map((m) => { m.geometry.boundingSphere || m.geometry.computeBoundingSphere(); m.boundingSphere || m.computeBoundingSphere(); const r = m.geometry.boundingSphere.radius * S.setFromMatrixScale(new THREE.Matrix4().fromArray(m.instanceMatrix.array)).x, k = this.cheap ? 1 : 1.9; return { m, max: k * (m.userData.reach || r < 2 ? m.userData.reach || 60 : r < 5 ? 100 : 135), on: true }; }); }
    for (const c of this.cullable) { const on = c.m.boundingSphere.center.distanceTo(cam) - c.m.boundingSphere.radius < c.max * (c.on ? 1.06 : 1); if (on !== c.on) { c.on = on; if (on) c.m.layers.enable(0); else c.m.layers.disable(0); } }
    // Underground, the kingdom outside is hidden by the vault.
    if (this.cheap) { const C = CRYPT, inside = Math.abs(cam.x - C.x) < C.hx && Math.abs(cam.z - C.z) < C.hz - 1 && cam.y < C.y + 8; if (inside !== this.under) { this.under = inside; this.outside ||= this.group.children.filter((m) => { if (!m.isMesh || m.isInstancedMesh || m.material.isShaderMaterial || !m.geometry.attributes.position || !m.visible) return false; m.geometry.boundingSphere || m.geometry.computeBoundingSphere(); m.updateMatrixWorld(); const s = m.geometry.boundingSphere.clone().applyMatrix4(m.matrixWorld); return s.radius > 150 || Math.hypot(s.center.x - C.x, s.center.z - C.z) - s.radius > 30; }); for (const m of this.outside) { if (inside) m.layers.disable(0); else m.layers.enable(0); } } }
    this.places.dance.cull(cam, this.cheap ? 75 : 130);
  }
  update(dt, t, cam, player) { for (const u of this.updaters) u(dt, t); this.air.update(dt, cam, player); }
}

// ---------- shape helpers ----------
function arcPoints(hw, y0, y1, n = 10) { const o = []; for (let i = 0; i <= n; i++) { const t = i / n; o.push([hw * Math.cos(t * Math.PI / 2) ** 0.9, lerp(y0, y1, Math.sin(t * Math.PI / 2 * 0.98) ** 1.1)]); } const r = o.map(([a, b]) => [-a, b]).reverse().slice(1); return [...o, ...r]; }
function pointed(p, hw, h, y0) { p.moveTo(hw, y0); arcPoints(hw, y0 + h * 0.55, y0 + h).forEach(([a, b]) => p.lineTo(a, b)); p.lineTo(-hw, y0); p.lineTo(hw, y0); return p; }
function pane(w, h) { return new THREE.ShapeGeometry(pointed(new THREE.Shape(), w, h, -h / 2), 1).translate(0, 0, 0.11); } // a lancet seen from far away
function lancet(w, h, d) { const s = pointed(new THREE.Shape(), w, h, -h / 2); return new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: 4 }).translate(0, 0, -d * 0.4); }
function lancetFrame(w, h, t, d) { const s = pointed(new THREE.Shape(), w + t, h + t, -h / 2 - t * 0.5); s.holes.push(pointed(new THREE.Path(), w, h, -h / 2)); return new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }).translate(0, 0, -d * 0.3); }
function archRing(hw, h, t, d, y0 = h * 0.55) { const s = new THREE.Shape(), o = arcPoints(hw + t, y0, h + t), i = arcPoints(hw, y0, h).reverse(); s.moveTo(hw + t, 0); o.forEach(([a, b]) => s.lineTo(a, b)); s.lineTo(-hw - t, 0); s.lineTo(-hw, 0); i.forEach(([a, b]) => s.lineTo(a, b)); s.lineTo(hw, 0); return new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 1 }).translate(0, 0, -d / 2); }
function drum(r, l, seed) { const fl = (a) => 1 - 0.07 * Math.pow(Math.abs(Math.sin(a * 8)), 3); return erode(loft([{ y: -l / 2, rx: r, rz: r, f: fl }, { y: l / 2, rx: r * 0.95, rz: r * 0.95, f: fl }], 40, { sub: 3 }), 0.07, 1.5, seed); }

function clothMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0x4a1012, roughness: 0.95, side: THREE.DoubleSide, alphaTest: 0.5 });
  m.onBeforeCompile = (s) => { s.uniforms.uTime = shared.uTime; s.uniforms.uNoise = shared.uNoise; s.uniforms.uSee = shared.uSee; s.uniforms.uKnight = shared.uPlayer; s.uniforms.uAim = shared.uAim;
    // a banner goes out whole when the lens is in it, or when it hangs between the lens and the knight or his foe
    const LENS = `{ vec3 X=mat3(instanceMatrix)[0],Y=mat3(instanceMatrix)[1],N=normalize(mat3(instanceMatrix)[2]); vec3 c=(instanceMatrix*vec4(.75,-1.8,0.,1.)).xyz, d=cameraPosition-c; float xx=dot(X,X); vec2 q=vec2(dot(d,X),dot(d,Y))/xx; vec3 off=d-X*clamp(q.x,-.75,.75)-Y*clamp(q.y,-1.8,1.8); vLoose=smoothstep(2.2,1.4,length(off));
      for(int i=0;i<2;i++){ vec3 r=i==0?uKnight+vec3(0.,1.,0.)-cameraPosition:uAim.xyz; float dn=dot(r,N); if(abs(dn)>1e-3){ float t=-dot(d,N)/dn; if(t>0.&&t<(i==0?.9:1.)){ vec3 h=d+r*t; vec2 e=abs(vec2(dot(h,X),dot(h,Y))/xx)-vec2(.75,1.8); vLoose=max(vLoose,smoothstep(.55,.15,max(e.x,e.y)-(i==0?0.:uAim.w*t/sqrt(xx)))); } } }
      vec4 pl=instanceMatrix*vec4(-.03,-5.,0.,1.); vec3 pa=Y*5.6, pf=pl.xyz-cameraPosition; vLoose=max(vLoose,smoothstep(.12,0.,min(sightGap(pf,pa,uKnight+vec3(0.,1.,0.)-cameraPosition,.88,.5),sightGap(pf,pa,uAim.xyz,1.,uAim.w)))); } // cloth and pole go together`;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; uniform vec3 uKnight; varying float vLoose; varying vec2 vU; varying float vI;' + SIGHT).replace('#include <begin_vertex>', '#include <begin_vertex>\n' + LENS + '\n vU=uv; vI=instanceMatrix[3].x; float w=(1.-uv.y); float ph=uTime*2.4+instanceMatrix[3].z; transformed.z+=(sin(uv.x*4.+w*3.-ph)*.16+sin(w*7.-ph*1.4)*.09)*w*1.6; transformed.x+=sin(ph*.7+w*2.)*.07*w;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vU; varying float vI; varying float vLoose; uniform float uSee; uniform sampler2D uNoise;').replace('#include <map_fragment>', `${NEAR_LENS} float n=texture2D(uNoise,vU*vec2(.5,.9)+vI*.13).r; float n2=texture2D(uNoise,vU*2.+vI).a; float tear=smoothstep(.34,.0,vU.y)*.62+smoothstep(.06,0.,min(vU.x,1.-vU.x))*.3; diffuseColor.a=step(tear,n*.8+n2*.2); vec2 q=(vU-vec2(.5,.66))*vec2(1.,2.4); float r=length(q); float sun=smoothstep(.02,.0,abs(r-.24)-.018)+smoothstep(.02,0.,r-.13)+step(.27,r)*step(r,.40)*smoothstep(.10,.04,abs(fract(atan(q.y,q.x)*1.9099)-.5)*r*2.); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.30,.19,.07),clamp(sun,0.,1.)*.85); diffuseColor.rgb*=.35+.9*n2;`); };
  return m;
}
function grassMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0x4d4438, roughness: 1, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => { s.uniforms.uTime = shared.uTime; s.uniforms.uNoise = shared.uNoise; s.uniforms.uP = shared.uPlayer; sinkWorld(s); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; uniform vec3 uP; uniform sampler2D uNoise; varying float vH; varying float vT;').replace('#include <beginnormal_vertex>', 'vec3 objectNormal=vec3(0.,1.,0.);').replace('#include <begin_vertex>', `#include <begin_vertex>
     vec3 ip=instanceMatrix[3].xyz; vH=position.y; vT=texture2D(uNoise,ip.xz*.03).r; float g=texture2D(uNoise,ip.xz*.02-vec2(uTime*.05,uTime*.02)).r; float k=position.y*position.y; vec2 b=vec2(.9,.3)*(g-.2)*1.1; vec2 aw=ip.xz-uP.xz; float da=length(aw); b+=normalize(aw+.001)*smoothstep(1.3,.2,da)*1.3; mat3 iM=mat3(instanceMatrix); transformed+=(vec3(b.x,-length(b)*.35,b.y)*iM)*k/dot(iM[0],iM[0]);`); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vH; varying float vT;').replace('#include <map_fragment>', 'diffuseColor.rgb*=(.25+vH*1.1)*mix(vec3(.8,.75,.8),vec3(1.35,1.1,.85),vT);'); };
  return m;
}
