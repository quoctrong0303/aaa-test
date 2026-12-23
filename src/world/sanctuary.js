// Story places: the lantern camp, the ash dancers and the crypt beneath the Beheaded God.
import { hewn } from './masonry.js';
import * as THREE from 'three';
import { M, box, loft, shell, tube, merge, xf, erode, boxUV } from '../gfx/geo.js';
import { mats, vanish } from '../gfx/materials.js';
import { rng, lerp, TAU } from '../core/utils.js';
import { CRYPT } from './terrain.js';

const PI = Math.PI;
// A couple caught mid-waltz and burned to ash where they stood.
export function dancers(cheap = false) {
  const q = cheap ? 0.5 : 1, sub = cheap ? 1 : 3;
  const g = [], fold = (a) => 1 + 0.07 * Math.sin(a * 9) + 0.04 * Math.sin(a * 17 + 1);
  // her: a wide turning gown, head tipped back
  const her = [loft([{ y: 0, rx: 0.56, rz: 0.5, f: fold }, { y: 0.3, rx: 0.4, rz: 0.37, f: fold }, { y: 0.75, rx: 0.2, rz: 0.18, f: fold }, { y: 0.98, rx: 0.125, rz: 0.1 }, { y: 1.18, rx: 0.15, rz: 0.115, z: -0.02 }, { y: 1.33, rx: 0.15, rz: 0.09, z: -0.05 }, { y: 1.4, rx: 0.05, rz: 0.05, z: -0.07 }, { y: 1.46, rx: 0.045, rz: 0.045, z: -0.09 }], 40 * q, { sub }),
    xf(loft([{ y: -0.11, rx: 0.045, rz: 0.055, z: 0.02 }, { y: -0.03, rx: 0.075, rz: 0.088 }, { y: 0.05, rx: 0.082, rz: 0.098 }, { y: 0.115, rx: 0.045, rz: 0.055 }], 16 * q, { sub }), M(0, 1.6, -0.1, -0.35)), xf(new THREE.SphereGeometry(0.055, 10, 8), M(0, 1.66, -0.23)), tube([[0, 1.34, -0.06, 0.06], [0, 1.46, -0.088, 0.047], [0, 1.6, -0.1, 0.05]], 8, 5), // the neck runs up into the head, or it floats
    tube([[0.14, 1.31, -0.05, 0.042], [0.36, 1.24, 0.08, 0.036], [0.6, 1.36, 0.24, 0.026], [0.66, 1.38, 0.28, 0.03]], 8, 5), tube([[-0.14, 1.31, -0.05, 0.042], [-0.27, 1.17, 0.12, 0.036], [-0.2, 1.36, 0.36, 0.028]], 8, 5)];
  g.push(...her);
  // him: a long coat, one hand at her back
  const him = [loft([{ y: 0.05, rx: 0.2, rz: 0.16, f: fold }, { y: 0.5, rx: 0.2, rz: 0.16, f: fold }, { y: 0.98, rx: 0.15, rz: 0.115 }, { y: 1.25, rx: 0.2, rz: 0.135 }, { y: 1.45, rx: 0.19, rz: 0.11 }, { y: 1.53, rx: 0.06, rz: 0.06 }, { y: 1.6, rx: 0.055, rz: 0.055 }], 26 * q, { sub }),
    xf(loft([{ y: -0.12, rx: 0.05, rz: 0.06, z: 0.02 }, { y: -0.03, rx: 0.08, rz: 0.095 }, { y: 0.06, rx: 0.086, rz: 0.1 }, { y: 0.13, rx: 0.045, rz: 0.055 }], 16 * q, { sub }), M(0, 1.72, 0.02, 0.22)), tube([[0, 1.46, 0, 0.075], [0, 1.58, 0, 0.056], [0, 1.72, 0.02, 0.058]], 8, 5),
    tube([[-0.19, 1.43, 0, 0.055], [-0.42, 1.28, 0.14, 0.045], [-0.64, 1.38, 0.2, 0.032]], 8, 5), tube([[0.19, 1.43, 0, 0.055], [0.33, 1.2, 0.2, 0.045], [0.12, 1.2, 0.46, 0.034]], 8, 5), tube([[0.1, 0.3, 0.05, 0.075], [0.12, 0.1, 0.16, 0.06], [0.12, 0.04, 0.3, 0.035]], 6, 4), tube([[-0.1, 0.3, -0.05, 0.075], [-0.12, 0.08, -0.1, 0.06], [-0.12, 0.04, 0.03, 0.035]], 6, 4)];
  g.push(...him.map((q) => xf(q, M(0, 0, 0.62, 0, PI))));
  return boxUV(erode(merge(g), 0.012, 9, 3), 0.7);
}

export function sanctuary(W, { archRing, pointed, cyl }) {
  const { x: cx, z: cz, hx, hz, y: fy } = CRYPT, A = (m, g, t, uv) => W.add(m, g, t, uv, 'crypt'), R = rng(303), H = 10.5, T = 1.7, z0 = cz - hz, z1 = cz + hz;
  // ---------- vaulted hall, its middle bay torn open to the sky
  const outline = () => { const s = new THREE.Shape(); s.moveTo(-hx - T, -7); s.lineTo(-hx - T, 7.2); s.lineTo(-hx + 1.5, 8.6); s.lineTo(0, 11.4); s.lineTo(hx - 1.5, 8.6); s.lineTo(hx + T, 7.2); s.lineTo(hx + T, -7); s.lineTo(-hx - T, -7); return s; };
  const bay = (a, b) => { const s = outline(); s.holes.push(pointed(new THREE.Path(), hx, H, fy)); A('brick', new THREE.ExtrudeGeometry(s, { depth: b - a, bevelEnabled: false, curveSegments: 8 }), M(cx, 0, a)); };
  const gap = [cz - 3.5, cz + 2.5]; bay(z0, gap[0]); bay(gap[1], z1);
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { const h = R.range(8.5, 10.5); A('brick', erode(box(T, h, 1.56, 0.1), 0.05, 1, i), M(cx + s * (hx + T / 2), h / 2 - 5, gap[0] + 0.75 + i * 1.5)); }
  const north = outline(), rose = new THREE.Path(); rose.absarc(0, 5.6, 1.9, 0, TAU, true); north.holes.push(rose); A('brick', new THREE.ExtrudeGeometry(north, { depth: T, bevelEnabled: false, curveSegments: 20 }), M(cx, 0, z0 - T));
  A('glowWindow', new THREE.CircleGeometry(1.95, 28), M(cx, 5.6, z0 - T * 0.6)); for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU; A('statue', box(0.13, 1.75, 0.3, 0.03), M(cx + Math.sin(a) * 1.05, 5.6 + Math.cos(a) * 1.05, z0 - 0.35, 0, 0, -a)); } A('statue', new THREE.TorusGeometry(1.95, 0.2, 7, 30), M(cx, 5.6, z0 + 0.05)); A('statue', new THREE.TorusGeometry(0.5, 0.11, 6, 18), M(cx, 5.6, z0 - 0.3));
  const dw = 1.9, south = outline(); south.holes.push(pointed(new THREE.Path(), dw, 5.2, fy)); A('brick', new THREE.ExtrudeGeometry(south, { depth: T, bevelEnabled: false, curveSegments: 12 }), M(cx, 0, z1));
  for (let i = 0; i < 3; i++) A('statue', archRing(dw + 0.05 + i * 0.42, 5.3 + i * 0.42, 0.34, 0.6), M(cx, fy, z1 + T + 0.1 + i * 0.28)); for (const s of [-1, 1]) { A('brick', box(1.3, 11, 1.6, 0.1), M(cx + s * 4.6, 1, z1 + T + 0.3)); A('statue', new THREE.ConeGeometry(0.85, 2.6, 4), M(cx + s * 4.6, 7.7, z1 + T + 0.3, 0, PI / 4)); W.col.box(cx + s * 4.6, z1 + T + 0.3, 0.7, 0.9, 0, 8); }
  // ribs, arcade and floor
  for (const z of [z0 + 0.6, z0 + 5.4, gap[0] + 0.2, gap[1] - 0.2, z1 - 5.2, z1 - 0.6]) A('statue', archRing(hx - 0.42, H - 0.45, 0.42, 0.6), M(cx, fy, z)); A('statue', archRing(hx - 0.42, H - 0.45, 0.36, 0.5), M(cx, fy, cz - 0.5));
  A('paving', box(hx * 2, 0.5, hz * 2 + 1, 0.05), M(cx, fy - 0.2, cz), 0.21); W.terrain.platforms.push({ x: cx, z: cz + 0.8, hx, hz: hz + 0.8, y: fy + 0.05 });
  for (const s of [-1, 1]) for (let i = 0; i < 5; i++) { const z = z0 + 3 + i * 5.6, b = (s > 0 && i === 2) || (s < 0 && i === 3); W.column(cx + s * 7, fy, z, 0.5, b ? 2.6 : 5.2, b, 'crypt'); W.col.circle(cx + s * 7, z, 0.75, fy + (b ? 2.6 : 8)); if (i < 4 && !b && !(s > 0 && i === 1) && !(s < 0 && i === 2)) A('brick', erode(box(1, 0.8, 5.5, 0.08), 0.04, 1, i), M(cx + s * 7, fy + 6.5, z + 2.8)); }
  for (const s of [-1, 1]) W.col.box(cx + s * (hx + T / 2), cz, T / 2, hz + T, 0, 12); W.col.box(cx, z0 - T / 2, hx + T, T / 2, 0, 12); for (const s of [-1, 1]) { const w = (hx + T - dw) / 2; W.col.box(cx + s * (dw + w), z1 + T / 2, w, T / 2, 0, 12); }
  // rubble under the torn vault
  for (let i = 0; i < 16; i++) { const s = i % 2 ? 1 : -1, x = cx + s * R.range(5.2, 9.8), z = R.range(gap[0] - 0.5, gap[1] + 0.5), k = R.range(0.35, 1.0); A('rock', W.cheap ? erode(box(k * 1.3, k * 0.8, k), 0.07, 2, i) : hewn(i).scale(k * 1.3, k * 0.8, k), M(x, fy + k * 0.3, z, R.range(-0.5, 0.5), R() * 6, R.range(-0.5, 0.5))); if (k > 0.75) W.col.circle(x, z, k * 0.6, fy + k * 0.9); }
  // ---------- the ember's dais
  const ez = z0 + 4.4; for (let i = 0; i < 2; i++) { A('paving', loft([{ y: 0, rx: 3.2 - i * 0.8, rz: 3.2 - i * 0.8, hard: 1 }, { y: 0.3, rx: 3.1 - i * 0.8, rz: 3.1 - i * 0.8, hard: 1 }], 28, { sub: 1, flat: true }), M(cx, fy + i * 0.3, ez)); const r = (3.1 - i * 0.8) * 0.8; W.terrain.platforms.push({ x: cx, z: ez, hx: r, hz: r, y: fy + 0.3 + i * 0.3 }); }
  A('statue', loft([{ y: 0, rx: 0.5, rz: 0.5 }, { y: 0.14, rx: 0.48, rz: 0.48 }, { y: 0.26, rx: 0.26, rz: 0.26 }, { y: 0.8, rx: 0.2, rz: 0.2 }, { y: 0.98, rx: 0.4, rz: 0.4 }, { y: 1.06, rx: 0.42, rz: 0.42 }], 20, { sub: 2 }), M(cx, fy + 0.58, ez)); for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; A('iron', tube([[Math.cos(a) * 0.36, 1.0, Math.sin(a) * 0.36, 0.035], [Math.cos(a) * 0.46, 1.25, Math.sin(a) * 0.46, 0.03], [Math.cos(a) * 0.3, 1.5, Math.sin(a) * 0.3, 0.006]], 5, 3), M(cx, fy + 0.58, ez)); } W.col.circle(cx, ez, 0.45, fy + 1.7);
  W.god(cx, fy + 0.1, z0 + 1.2, 0.36, 'crypt', 2); W.col.circle(cx, z0 + 1, 1.2);
  for (const [x, z] of [[-4.4, z0 + 3.2], [4.4, z0 + 3.2], [-4.6, z1 - 3], [4.6, z1 - 3]]) W.brazier(cx + x, fy, z, 0.85);
  // ---------- frozen guests: the aisles of the crypt, the bridge, the road
  const list = [], put = (x, z, ry, s = 1, y = W.height(x, z)) => { list.push(M(x, y - 0.02, z, 0, ry, 0, s)); W.col.circle(x, z, 0.62, y + 1.7); };
  for (const [x, z, r] of [[-9, 8.6, 0.4], [-9, 1.6, 2.1], [-9, -10.4, 1.1], [9, 7.2, 3.3], [9.1, -9.6, 5.2], [0, -0.6, 0.9]]) put(cx + x, cz + z, r, x ? 1 : 1.12, fy + 0.05);
  for (const [x, z, r] of [[-2.7, 132, 0.6], [2.8, 109, 2.4], [6.5, 80, 1.2], [-7.4, 73, 4.4], [8.2, 27, 0.2], [-6.8, 1.5, 2.9], [-50.5, 47.5, 1.4]]) put(x, z, r);
  const dance = { mesh: new THREE.InstancedMesh(dancers(W.cheap), mats.statue, list.length), list }; list.forEach((m, i) => dance.mesh.setMatrixAt(i, m)); dance.mesh.castShadow = dance.mesh.receiveShadow = true; dance.mesh.frustumCulled = false; W.group.add(dance.mesh);
  // k: 0 standing, 1 gone into light
  let gone = 0, near = list, key = ''; const lay = () => { const s = new THREE.Matrix4().makeScale(1 - gone * 0.35, 1 + gone * 0.25, 1 - gone * 0.35); near.forEach((m, i) => dance.mesh.setMatrixAt(i, m.clone().multiply(s))); dance.mesh.count = near.length; dance.mesh.instanceMatrix.needsUpdate = true; dance.mesh.visible = gone < 1 && near.length > 0; };
  dance.fade = (k) => { gone = k; lay(); };
  dance.cull = (cam, max) => { const l = list.filter((m) => Math.hypot(m.elements[12] - cam.x, m.elements[14] - cam.z) < max), k = l.map((m) => list.indexOf(m)).join(); if (k !== key) { key = k; near = l; lay(); } };
  // ---------- the lantern camp
  const fx = 3.4, fz = 163.2, gy = W.height(fx, fz), stone = (i) => { const a = (i / 9) * TAU; return xf(erode(new THREE.IcosahedronGeometry(0.17 + (i % 3) * 0.03, 1), 0.04, 4, i), M(Math.cos(a) * 0.6, 0.06, Math.sin(a) * 0.6)); };
  W.add('rock', merge([...Array(9)].map((_, i) => stone(i))), M(fx, gy, fz), 0.6, 'south'); for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + 0.4; W.add('bark', tube([[Math.cos(a) * 0.5, 0.08, Math.sin(a) * 0.5, 0.07], [Math.cos(a) * 0.1, 0.32, Math.sin(a) * 0.1, 0.05]], 6, 2), M(fx, gy, fz), 0.6, 'south'); }
  W.fires.push({ pos: new THREE.Vector3(fx, gy + 0.14, fz), s: 0.62 }); W.col.circle(fx, fz, 0.7, gy + 0.9);
  W.add('bark', tube([[-1.1, 0.22, 0, 0.24], [0, 0.25, 0.08, 0.25], [1.2, 0.2, -0.05, 0.21]], 10, 4, 0.08), M(fx + 0.6, W.height(fx + 0.6, fz + 2.2), fz + 2.2, 0, 0.3), 0.5, 'south'); W.col.box(fx + 0.6, fz + 2.2, 1.15, 0.25, 0.3, gy + 0.5);
  { // a ragged canopy on leaning poles
    const tx = fx + 3.6, tz = fz - 1.2, ty = W.height(tx, tz), p = [[-1.3, 1.2], [1.3, 1.2], [-1.3, -1.2], [1.3, -1.2]], gone = (mat) => vanish(mat, [tx, ty + 1.6, tz], 1.9), put = (geo, mat) => { const m = new THREE.Mesh(geo, gone(mat)); m.position.set(tx, ty, tz); m.castShadow = m.receiveShadow = true; W.group.add(m); };
    put(boxUV(merge(p.map(([a, b]) => tube([[a * 1.1, -0.3, b * 1.1, 0.05], [a, b > 0 ? 2.1 : 1.5, b, 0.035]], 6, 2))), 0.6), mats.bark);
    const g = new THREE.PlaneGeometry(3.2, 3.1, 16, 14).rotateX(-PI / 2), P = g.attributes.position; for (let i = 0; i < P.count; i++) { const x = P.getX(i) / 1.6, z = P.getZ(i) / 1.55; P.setY(i, lerp(1.5, 2.1, (z + 1) / 2) - 0.34 * (1 - x * x) * (1 - z * z) + 0.03 * Math.sin(x * 9 + z * 5) - (Math.abs(x) > 0.9 ? 0.16 : 0)); } g.computeVertexNormals(); put(g, new THREE.MeshStandardMaterial({ color: 0x4a2f22, roughness: 1, side: THREE.DoubleSide, normalMap: mats.bark.normalMap || null })); W.col.circle(tx + 1.3, tz - 1.2, 0.15, ty + 2);
  }
  return { dance, ember: new THREE.Vector3(cx, fy + 2.05, ez), door: new THREE.Vector3(cx, 0, z1 + 9), camp: new THREE.Vector3(fx, gy, fz), centre: new THREE.Vector3(cx, fy, cz) };
}
