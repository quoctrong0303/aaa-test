import * as THREE from 'three';
import { M, box, loft, shell, tube, blade, xf, merge, creased } from '../gfx/geo.js';
import { TAU, lerp } from '../core/utils.js';

const PI = Math.PI;
const cyl = (r0, r1, h, seg = 10) => loft([{ y: 0, rx: r0, rz: r0 }, { y: h, rx: r1, rz: r1 }], seg, { sub: 1 });
const ring = (r, t, s = 20, a = TAU) => new THREE.TorusGeometry(r, t, 6, s, a);
const cone = (r, h, s = 5) => new THREE.ConeGeometry(r, h, s).translate(0, h / 2, 0);

// ---------------------------------------------------------------- THE EXILED GODSLAYER
const P = {
  steel: { c: [0.13, 0.13, 0.155], m: 0.95, r: 0.55 }, dark: { c: [0.06, 0.06, 0.075], m: 0.9, r: 0.78 }, trim: { c: [0.38, 0.26, 0.15], m: 1, r: 0.55 },
  cloth: { c: [0.035, 0.03, 0.034], m: 0, r: 1 }, leather: { c: [0.085, 0.058, 0.045], m: 0.05, r: 0.85 }, glow: { c: [0.12, 0.0, 0.01], m: 0, r: 0.6, e: 1 }, blade: { c: [0.26, 0.255, 0.29], m: 1, r: 0.5 },
};
export function buildPlayer(add) {
  // torso
  add('hips', P.cloth, loft([{ y: -0.12, rx: 0.15, rz: 0.11 }, { y: 0, rx: 0.165, rz: 0.12 }, { y: 0.14, rx: 0.14, rz: 0.105 }], 16));
  add('spine', P.dark, loft([{ y: -0.05, rx: 0.145, rz: 0.11 }, { y: 0.08, rx: 0.14, rz: 0.108 }, { y: 0.22, rx: 0.16, rz: 0.12 }], 18));
  for (let i = 0; i < 3; i++) add('spine', P.steel, shell([{ y: -0.02 + i * 0.065, rx: 0.156, rz: 0.124 }, { y: 0.05 + i * 0.065, rx: 0.166 + i * 0.005, rz: 0.134 + i * 0.004 }], 0.15, PI - 0.15, 12, 0.012));
  const ridge = (a) => 1 + 0.13 * Math.exp(-((a - PI / 2) ** 2) * 9) - 0.03 * Math.exp(-((a - PI * 1.5) ** 2) * 6);
  add('chest', P.steel, loft([{ y: -0.06, rx: 0.165, rz: 0.125, f: ridge }, { y: 0.04, rx: 0.2, rz: 0.15, f: ridge }, { y: 0.14, rx: 0.215, rz: 0.155, f: ridge }, { y: 0.22, rx: 0.18, rz: 0.125 }, { y: 0.27, rx: 0.1, rz: 0.09 }], 30, { sub: 3 }));
  add('chest', P.trim, shell([{ y: 0.17, rx: 0.205, rz: 0.158 }, { y: 0.255, rx: 0.145, rz: 0.13 }], 0.25, PI - 0.25, 14, 0.012));
  add('chest', P.dark, shell([{ y: 0.17, rx: 0.12, rz: 0.115 }, { y: 0.27, rx: 0.125, rz: 0.12, a0: 0.55, a1: PI - 0.55 }, { y: 0.35, rx: 0.15, rz: 0.145, a0: PI * 0.95, a1: PI * 1.05 + 1 }], -0.2, PI + 0.2, 16, 0.014)); // gorget
  add('chest', P.dark, shell([{ y: 0.18, rx: 0.13, rz: 0.12 }, { y: 0.38, rx: 0.165, rz: 0.165 }], PI + 0.3, TAU - 0.3, 14, 0.014)); // high back collar
  // eclipse sigil and veins of the god-curse
  add('chest', P.glow, ring(0.047, 0.006, 24), M(0, 0.085, 0.171, -0.06)); add('chest', P.trim, ring(0.06, 0.005, 24), M(0, 0.085, 0.17, -0.06));
  for (const s of [-1, 1]) { add('chest', P.glow, tube([[s * 0.05, 0.1, 0.17, 0.005], [s * 0.1, 0.15, 0.155, 0.005], [s * 0.15, 0.15, 0.125, 0.004], [s * 0.18, 0.2, 0.08, 0.002]], 5, 4)); add('chest', P.glow, tube([[s * 0.03, 0.045, 0.172, 0.005], [s * 0.05, -0.01, 0.15, 0.004], [s * 0.035, -0.06, 0.135, 0.002]], 5, 3)); }
  // belt, tassets, tabard
  add('hips', P.leather, loft([{ y: 0.07, rx: 0.172, rz: 0.13 }, { y: 0.13, rx: 0.17, rz: 0.128 }], 20, { sub: 1 })); add('hips', P.trim, ring(0.038, 0.01, 16), M(0, 0.1, 0.133));
  for (const [a, w] of [[0.25, 0.5], [PI - 0.25, 0.5], [PI + 0.5, 0.55], [TAU - 0.5, 0.55]]) for (let i = 0; i < 3; i++) add('hips', i === 2 ? P.trim : P.steel, shell([{ y: 0.06 - i * 0.09, rx: 0.18 + i * 0.018, rz: 0.142 + i * 0.018 }, { y: -0.045 - i * 0.09, rx: 0.2 + i * 0.02, rz: 0.162 + i * 0.02, a0: a - w * 0.55 - i * 0.02, a1: a + w * 0.55 + i * 0.02 }], a - w * 0.5, a + w * 0.5, 7, 0.012));
  add('hips', P.cloth, shell([{ y: 0.06, rx: 0.17, rz: 0.142 }, { y: -0.2, rx: 0.19, rz: 0.17 }, { y: -0.46, rx: 0.21, rz: 0.2, a0: 1.3, a1: 1.84 }], 1.18, 1.96, 6, 0.01)); add('hips', P.glow, tube([[0, 0.0, 0.157, 0.004], [0, -0.2, 0.182, 0.004], [0, -0.38, 0.2, 0.002]], 4, 4));
  // helm: swept visor, one horn whole and one sheared
  add('neck', P.cloth, cyl(0.065, 0.06, 0.13, 12), M(0, -0.03, 0));
  const face = (a) => 1 + 0.2 * Math.exp(-((a - PI / 2) ** 2) * 7);
  add('head', P.steel, loft([{ y: -0.045, rx: 0.075, rz: 0.085, f: face }, { y: 0.02, rx: 0.098, rz: 0.112, f: face }, { y: 0.1, rx: 0.108, rz: 0.124, f: face }, { y: 0.17, rx: 0.1, rz: 0.118, z: -0.005 }, { y: 0.225, rx: 0.06, rz: 0.08, z: -0.015 }, { y: 0.245, rx: 0.01, rz: 0.02, z: -0.02 }], 32, { sub: 3 }));
  add('head', P.dark, shell([{ y: 0.045, rx: 0.104, rz: 0.142 }, { y: 0.11, rx: 0.116, rz: 0.152 }], 0.35, PI - 0.35, 14, 0.02)); // brow
  for (const s of [-1, 1]) add('head', P.glow, box(0.052, 0.011, 0.012, 0.003), M(s * 0.038, 0.076, 0.143, 0, s * 0.42, s * 0.2));
  add('head', P.trim, creased(new THREE.ConeGeometry(0.02, 0.2, 4), 0.3), M(0, 0.02, 0.15, PI - 0.12, 0, 0, 1, 1, 0.6)); // nasal blade
  for (let i = 0; i < 5; i++) add('head', P.dark, box(0.006, 0.05, 0.01, 0.002), M(0.018 * (i - 2) + (i > 2 ? 0.004 : i < 2 ? -0.004 : 0), 0.0, 0.122 - Math.abs(i - 2) * 0.007));
  add('head', P.trim, tube([[0, 0.12, 0.135, 0.012], [0, 0.235, 0.07, 0.016], [0, 0.29, -0.06, 0.018], [0, 0.25, -0.2, 0.012], [0, 0.17, -0.31, 0.003]], 5, 5));
  add('head', P.dark, tube([[0.095, 0.13, 0.02, 0.024], [0.17, 0.18, -0.02, 0.022], [0.2, 0.29, -0.09, 0.015], [0.165, 0.42, -0.13, 0.002]], 8, 5, 0.08)); add('head', P.dark, tube([[-0.095, 0.13, 0.02, 0.024], [-0.16, 0.17, -0.015, 0.022], [-0.19, 0.225, -0.05, 0.017]], 8, 4, 0.08));
  // limbs
  for (const [n, s] of [['R', -1], ['L', 1]]) {
    const big = s < 0 ? 1.0 : 1.22; // heavier shield-side pauldron
    add('upper' + n, P.cloth, loft([{ y: -0.29, rx: 0.045, rz: 0.048 }, { y: -0.14, rx: 0.056, rz: 0.058 }, { y: 0.02, rx: 0.062, rz: 0.066 }], 12)); add('upper' + n, P.dark, shell([{ y: -0.24, rx: 0.058, rz: 0.06 }, { y: -0.1, rx: 0.069, rz: 0.071 }], 0, TAU, 14, 0.01));
    const pm = M(-s * 0.005, 0.02, 0, 0, 0, s * 0.34, big);
    for (let i = 0; i < 4; i++) add('upper' + n, i % 2 ? P.trim : P.steel, xf(loft([{ y: -0.02, rx: 0.118 - i * 0.008, rz: 0.125 - i * 0.008 }, { y: 0.03, rx: 0.103 - i * 0.008, rz: 0.112 - i * 0.008 }, { y: 0.07, rx: 0.06, rz: 0.07 }, { y: 0.085, rx: 0.005, rz: 0.005 }], 18, { sub: 2, cap0: false }), M(s * 0.012 * i, 0.03 - i * 0.043, 0)), pm);
    if (s > 0) for (let i = 0; i < 3; i++) add('upper' + n, P.dark, cone(0.02, 0.15 - i * 0.03, 6), pm.clone().multiply(M(s * (0.03 + i * 0.035), 0.1 - i * 0.03, 0, 0, 0, -s * (0.35 + i * 0.35)))); else add('upper' + n, P.glow, ring(0.045, 0.005, 18), pm.clone().multiply(M(s * 0.075, 0.062, 0, PI / 2 - 0.1, 0, 0).multiply(M(0, 0, 0, 0, s * 0.7, 0))));
    add('fore' + n, P.cloth, loft([{ y: -0.27, rx: 0.034, rz: 0.036 }, { y: -0.1, rx: 0.046, rz: 0.048 }, { y: 0.01, rx: 0.047, rz: 0.05 }], 12)); add('fore' + n, P.steel, loft([{ y: -0.255, rx: 0.049, rz: 0.05 }, { y: -0.2, rx: 0.044, rz: 0.046 }, { y: -0.06, rx: 0.062, rz: 0.064 }, { y: -0.03, rx: 0.068, rz: 0.07 }], 14, { sub: 2 })); add('fore' + n, P.trim, cone(0.034, 0.12, 5), M(0, 0.0, 0.035, 1.9)); add('fore' + n, P.steel, new THREE.SphereGeometry(0.056, 12, 8)); add('fore' + n, P.glow, tube([[-s * 0.0, -0.05, -0.064, 0.0045], [0, -0.13, -0.056, 0.0045], [0, -0.21, -0.049, 0.002]], 4, 3));
    add('hand' + n, P.dark, box(0.075, 0.095, 0.1, 0.02), M(0, -0.01, 0)); for (let i = 0; i < 4; i++) add('hand' + n, P.steel, box(0.03, 0.022, 0.055, 0.008), M(-s * 0.03, 0.03 - i * 0.024, 0.04, 0, s * 0.5));
    add('thigh' + n, P.cloth, loft([{ y: -0.46, rx: 0.06, rz: 0.064 }, { y: -0.2, rx: 0.083, rz: 0.09 }, { y: 0.03, rx: 0.095, rz: 0.1 }], 14)); add('thigh' + n, P.steel, shell([{ y: -0.4, rx: 0.075, rz: 0.081 }, { y: -0.2, rx: 0.095, rz: 0.104 }, { y: -0.07, rx: 0.1, rz: 0.11 }], -0.5, PI + 0.5, 14, 0.012)); add('thigh' + n, P.trim, shell([{ y: -0.215, rx: 0.099, rz: 0.108 }, { y: -0.19, rx: 0.1, rz: 0.109 }], -0.5, PI + 0.5, 14, 0.01));
    add('shin' + n, P.steel, loft([{ y: -0.43, rx: 0.053, rz: 0.058 }, { y: -0.36, rx: 0.05, rz: 0.056 }, { y: -0.16, rx: 0.073, rz: 0.077, z: -0.012 }, { y: -0.04, rx: 0.067, rz: 0.07 }], 16, { sub: 3 })); add('shin' + n, P.trim, creased(cone(0.055, 0.16, 5), 0.4), M(0, -0.05, 0.035, 0.35, 0, 0, 1, 1, 0.8)); add('shin' + n, P.steel, new THREE.SphereGeometry(0.066, 12, 8), M(0, 0, 0.012)); add('shin' + n, P.trim, tube([[0, -0.07, 0.068, 0.01], [0, -0.2, 0.066, 0.01], [0, -0.4, 0.058, 0.004]], 4, 3)); add('shin' + n, P.glow, tube([[s * 0.04, -0.09, 0.052, 0.004], [s * 0.05, -0.2, 0.045, 0.004], [s * 0.035, -0.32, 0.042, 0.002]], 4, 3));
    add('foot' + n, P.steel, loft([{ y: 0, rx: 0.046, rz: 0.042 }, { y: 0.08, rx: 0.053, rz: 0.04, z: 0.004 }, { y: 0.16, rx: 0.05, rz: 0.03, z: 0.014 }, { y: 0.235, rx: 0.012, rz: 0.012, z: 0.026 }], 12, { sub: 3 }), M(0, -0.044, -0.06, PI / 2)); add('foot' + n, P.dark, loft([{ y: -0.05, rx: 0.052, rz: 0.06 }, { y: 0.04, rx: 0.056, rz: 0.062 }], 12, { sub: 1 }));
  }
  buildGodslayerSword((l, g, m) => add('handR', l, g, m));
}
export function buildGodslayerSword(add) {
  add(P.leather, cyl(0.017, 0.019, 0.42, 10), M(0, -0.36, 0)); for (let i = 0; i < 7; i++) add(P.dark, ring(0.02, 0.004, 10), M(0, -0.33 + i * 0.055, 0, PI / 2)); add(P.trim, loft([{ y: -0.44, rx: 0.004, rz: 0.004 }, { y: -0.4, rx: 0.032, rz: 0.026 }, { y: -0.35, rx: 0.018, rz: 0.018 }], 8, { sub: 2 }));
  // guard: a broken eclipse ring around a crimson core
  add(P.trim, ring(0.085, 0.013, 26, TAU * 0.82), M(0, 0.12, 0, 0, 0, 1.0)); add(P.glow, new THREE.SphereGeometry(0.03, 12, 10), M(0, 0.12, 0)); for (const s of [-1, 1]) add(P.dark, tube([[s * 0.03, 0.07, 0, 0.024], [s * 0.14, 0.06, 0, 0.019], [s * 0.21, 0.13, 0, 0.012], [s * 0.225, 0.2, 0, 0.002]], 6, 4));
  add(P.blade, blade([[0.1, 0.05, 0.016], [0.2, 0.075, 0.02], [0.32, 0.062, 0.019], [0.9, 0.07, 0.016], [1.25, 0.082, 0.014], [1.36, 0.076, 0.012, 0.004], [1.62, 0.002, 0.002, 0.016]], 0.5));
  for (const s of [-1, 1]) { add(P.blade, blade([[0, 0.03, 0.008], [0.06, 0.018, 0.007, s * 0.03], [0.13, 0.001, 0.001, s * 0.055]], 0.4), M(s * 0.07, 0.24, 0, 0, 0, -s * 0.5)); for (let i = 0; i < 9; i++) add(P.glow, box(0.007 + (i % 3) * 0.005, 0.05 + (i % 2) * 0.03, 0.004, 0.001), M((i % 2 ? 1 : -1) * 0.008, 0.36 + i * 0.1, s * 0.0135, 0, 0, i % 3 === 1 ? 0.6 : i % 3 === 2 ? -0.5 : 0)); }
}

// ---------------------------------------------------------------- AZRAEL, THE FALLEN SUN GOD
const A = {
  gold: { c: [0.72, 0.47, 0.17], m: 1, r: 0.5 }, dull: { c: [0.36, 0.24, 0.12], m: 0.95, r: 0.75 }, black: { c: [0.05, 0.045, 0.05], m: 0.6, r: 0.8 }, robe: { c: [0.075, 0.03, 0.03], m: 0, r: 0.95 }, bone: { c: [0.42, 0.36, 0.3], m: 0.1, r: 0.8 }, glow: { c: [0.2, 0.08, 0], m: 0, r: 0.5, e: 1 }, blade: { c: [0.62, 0.52, 0.36], m: 1, r: 0.4 },
};
export const BOSS_DIMS = { shW: 0.27, shY: 0.17, upper: 0.32, fore: 0.31, hipW: 0.12, chest: 0.22, neck: 0.27, head: 0.08, grip: -0.3 };
export function buildBoss(add) {
  const ab = (a) => 1 + 0.06 * Math.exp(-((a - PI / 2) ** 2) * 12);
  add('hips', A.black, loft([{ y: -0.14, rx: 0.17, rz: 0.13 }, { y: 0.02, rx: 0.19, rz: 0.14 }, { y: 0.15, rx: 0.15, rz: 0.115 }], 18)); add('spine', A.black, loft([{ y: -0.05, rx: 0.15, rz: 0.115 }, { y: 0.1, rx: 0.15, rz: 0.115 }, { y: 0.24, rx: 0.19, rz: 0.14 }], 20));
  for (let i = 0; i < 4; i++) add('spine', i % 2 ? A.gold : A.dull, shell([{ y: -0.05 + i * 0.062, rx: 0.165, rz: 0.13 }, { y: 0.022 + i * 0.062, rx: 0.178 + i * 0.007, rz: 0.146 + i * 0.004 }], 0.2, PI - 0.2, 14, 0.012));
  const musc = (a) => 1 + 0.1 * Math.exp(-((a - 1.1) ** 2) * 9) + 0.1 * Math.exp(-((a - 2.04) ** 2) * 9) - 0.04 * Math.exp(-((a - PI / 2) ** 2) * 40);
  add('chest', A.gold, loft([{ y: -0.06, rx: 0.195, rz: 0.14, f: ab }, { y: 0.05, rx: 0.245, rz: 0.17, f: musc }, { y: 0.15, rx: 0.265, rz: 0.175, f: musc }, { y: 0.23, rx: 0.21, rz: 0.14 }, { y: 0.28, rx: 0.11, rz: 0.1 }], 36, { sub: 4 }));
  // shattered sun-heart: molten cracks spreading from the sternum
  add('chest', A.glow, new THREE.SphereGeometry(0.036, 14, 10), M(0, 0.1, 0.168, 0, 0, 0, 1, 1, 0.5)); for (let i = 0; i < 12; i++) add('chest', i % 2 ? A.dull : A.gold, creased(cone(0.013, i % 2 ? 0.05 : 0.085, 4), 0.3), M(Math.sin((i / 12) * TAU) * 0.045, 0.1 + Math.cos((i / 12) * TAU) * 0.045, 0.172, 0, 0, -(i / 12) * TAU));
  for (const pts of [[[0.02, 0.14], [0.07, 0.19], [0.12, 0.17], [0.19, 0.21]], [[-0.03, 0.13], [-0.09, 0.17], [-0.13, 0.13], [-0.21, 0.15]], [[0.03, 0.07], [0.09, 0.05], [0.12, -0.01], [0.17, -0.02]], [[-0.02, 0.06], [-0.05, 0.0], [-0.11, -0.02], [-0.13, -0.05]]]) add('chest', A.glow, tube(pts.map(([x, y], i) => [x, y, Math.sqrt(Math.max(0.004, 1 - (x / 0.262) ** 2)) * 0.178 + 0.006, 0.007 - i * 0.0018]), 5, 4));
  add('chest', A.dull, shell([{ y: 0.18, rx: 0.17, rz: 0.15 }, { y: 0.32, rx: 0.17, rz: 0.17 }], 0.7, PI - 0.7, 12, 0.014)); add('chest', A.gold, shell([{ y: 0.17, rx: 0.17, rz: 0.13 }, { y: 0.3, rx: 0.2, rz: 0.17 }, { y: 0.44, rx: 0.25, rz: 0.21, a0: PI + 0.75, a1: TAU - 0.75 }], PI + 0.1, TAU - 0.1, 16, 0.014));
  // broken halo of sun-blades
  const hc = [0, 0.56, -0.19]; add('chest', A.gold, ring(0.31, 0.014, 44, TAU * 0.8), M(...hc, 0, 0, -0.9)); add('chest', A.glow, ring(0.285, 0.006, 44, TAU * 0.72), M(...hc, 0, 0, -0.7)); add('chest', A.dull, ring(0.255, 0.009, 40, TAU * 0.86), M(...hc, 0, 0, 0.6));
  for (let i = 0; i < 17; i++) { if (i === 11 || i === 12 || i === 5) continue; const a = lerp(-2.35, 2.35, i / 16), l = i % 2 ? 0.15 : 0.27 - Math.abs(i - 8) * 0.008; add('chest', i % 2 ? A.dull : A.gold, blade([[0, 0.02, 0.008], [l * 0.35, 0.03, 0.01], [l, 0.001, 0.001]], 0.4), M(hc[0] + Math.sin(a) * 0.325, hc[1] + Math.cos(a) * 0.325, hc[2], 0, 0, -a)); }
  for (const s of [-1, 1]) add('chest', A.dull, tube([[s * 0.05, 0.2, -0.13, 0.016], [s * 0.1, 0.34, -0.2, 0.012], [s * 0.2, 0.42, -0.19, 0.008]], 6, 4));
  // skull-masked, crowned head
  add('neck', A.black, cyl(0.075, 0.065, 0.14, 12), M(0, -0.04, 0)); const face = (a) => 1 + 0.16 * Math.exp(-((a - PI / 2) ** 2) * 9) - 0.1 * (Math.exp(-((a - 1.0) ** 2) * 26) + Math.exp(-((a - 2.14) ** 2) * 26));
  add('head', A.black, loft([{ y: -0.05, rx: 0.06, rz: 0.075 }, { y: 0.06, rx: 0.095, rz: 0.108 }, { y: 0.16, rx: 0.1, rz: 0.115 }, { y: 0.23, rx: 0.05, rz: 0.06 }], 18));
  add('head', A.gold, shell([{ y: -0.085, rx: 0.035, rz: 0.108, a0: 0.5, a1: PI - 0.5 }, { y: -0.02, rx: 0.08, rz: 0.125 }, { y: 0.045, rx: 0.104, rz: 0.126 }], 0.15, PI - 0.15, 18, 0.014)); add('head', A.gold, shell([{ y: 0.085, rx: 0.11, rz: 0.134 }, { y: 0.14, rx: 0.115, rz: 0.13 }, { y: 0.2, rx: 0.09, rz: 0.1 }, { y: 0.245, rx: 0.03, rz: 0.04 }], -0.6, PI + 0.6, 20, 0.014)); add('head', A.gold, creased(cone(0.016, 0.15, 4), 0.3), M(0, 0.12, 0.128, PI, 0, 0));
  for (const s of [-1, 1]) { add('head', A.glow, new THREE.SphereGeometry(0.019, 10, 8), M(s * 0.042, 0.066, 0.112, 0, s * 0.3, s * 0.25, 1.3, 0.62, 0.6)); add('head', A.dull, tube([[s * 0.09, 0.14, 0.03, 0.024], [s * 0.19, 0.17, 0, 0.022], [s * 0.26, 0.28, 0.02, 0.016], [s * 0.24, 0.42, 0.07, 0.002]], 8, 6, 0.1)); }
  for (let i = 0; i < 7; i++) { const a = lerp(-0.2, PI + 0.2, i / 6); add('head', A.gold, blade([[0, 0.014, 0.006], [0.05, 0.018, 0.006], [i === 3 ? 0.2 : 0.12 + (i % 2) * 0.03, 0.001, 0.001]], 0.4), M(Math.cos(a) * 0.1, 0.17, Math.sin(a) * 0.115, Math.sin(a) * 0.18, 0, -Math.cos(a) * 0.3)); }
  // war skirt
  for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU + PI / 2, w = 0.36; if (i === 0) continue; for (let j = 0; j < 3; j++) add('hips', j === 1 ? A.dull : A.gold, shell([{ y: 0.09 - j * 0.11, rx: 0.2 + j * 0.022, rz: 0.155 + j * 0.022 }, { y: -0.045 - j * 0.11, rx: 0.226 + j * 0.026, rz: 0.18 + j * 0.026, a0: a - w * 0.44, a1: a + w * 0.44 }], a - w / 2, a + w / 2, 5, 0.012)); }
  add('hips', A.gold, loft([{ y: 0.08, rx: 0.2, rz: 0.155 }, { y: 0.14, rx: 0.195, rz: 0.15 }], 24, { sub: 1 })); add('hips', A.glow, ring(0.04, 0.008, 18), M(0, 0.1, 0.158));
  add('hips', A.robe, shell([{ y: 0.07, rx: 0.2, rz: 0.158 }, { y: -0.3, rx: 0.22, rz: 0.19 }, { y: -0.72, rx: 0.25, rz: 0.25, a0: 1.25, a1: 1.89 }], 1.15, 1.99, 8, 0.01)); add('hips', A.gold, shell([{ y: -0.6, rx: 0.243, rz: 0.238 }, { y: -0.57, rx: 0.242, rz: 0.235 }], 1.24, 1.9, 8, 0.012));
  for (const a of [PI + 0.6, PI * 1.5, TAU - 0.6]) add('hips', A.robe, shell([{ y: 0.07, rx: 0.2, rz: 0.15 }, { y: -0.35, rx: 0.25, rz: 0.22 }, { y: -0.78, rx: 0.3, rz: 0.3, a0: a - 0.26, a1: a + 0.26 }], a - 0.45, a + 0.45, 7, 0.01));
  for (const [n, s] of [['R', -1], ['L', 1]]) {
    add('upper' + n, A.black, loft([{ y: -0.32, rx: 0.055, rz: 0.058 }, { y: -0.14, rx: 0.075, rz: 0.075 }, { y: 0.03, rx: 0.08, rz: 0.085 }], 14)); add('upper' + n, A.dull, shell([{ y: -0.27, rx: 0.068, rz: 0.072 }, { y: -0.16, rx: 0.086, rz: 0.088 }], 0, TAU, 16, 0.012));
    const pm = M(0, 0.03, 0, 0, 0, s * 0.3); for (let i = 0; i < 5; i++) add('upper' + n, i % 2 ? A.dull : A.gold, xf(loft([{ y: -0.03, rx: 0.165 - i * 0.012, rz: 0.165 - i * 0.012 }, { y: 0.03, rx: 0.145 - i * 0.012, rz: 0.148 - i * 0.012 }, { y: 0.085, rx: 0.08, rz: 0.09 }, { y: 0.105, rx: 0.005, rz: 0.005 }], 22, { sub: 2, cap0: false }), M(s * 0.018 * i, 0.045 - i * 0.05, 0)), pm);
    for (let i = 0; i < 4; i++) add('upper' + n, A.gold, blade([[0, 0.03, 0.012], [0.07, 0.036, 0.012], [0.26 - i * 0.04, 0.001, 0.001]], 0.4), pm.clone().multiply(M(s * (0.0 + i * 0.045), 0.13 - i * 0.03, 0, 0, 0, -s * (0.1 + i * 0.33)))); add('upper' + n, A.glow, ring(0.08, 0.006, 24), pm.clone().multiply(M(0, 0.135, 0, PI / 2)));
    add('fore' + n, A.black, loft([{ y: -0.31, rx: 0.042, rz: 0.045 }, { y: -0.1, rx: 0.06, rz: 0.062 }, { y: 0.01, rx: 0.058, rz: 0.06 }], 12)); add('fore' + n, A.gold, loft([{ y: -0.3, rx: 0.062, rz: 0.064 }, { y: -0.24, rx: 0.053, rz: 0.056 }, { y: -0.07, rx: 0.08, rz: 0.083 }, { y: -0.02, rx: 0.088, rz: 0.09 }], 18, { sub: 3 })); add('fore' + n, A.gold, blade([[0, 0.032, 0.012], [0.08, 0.028, 0.01], [0.24, 0.001, 0.001]], 0.4), M(0, -0.04, 0.07, 0.6)); add('fore' + n, A.glow, tube([[0, -0.06, -0.082, 0.006], [0.014, -0.15, -0.07, 0.006], [-0.01, -0.25, -0.058, 0.002]], 5, 3));
    add('hand' + n, A.dull, box(0.085, 0.11, 0.115, 0.024)); for (let i = 0; i < 4; i++) add('hand' + n, A.gold, tube([[-s * 0.03, 0.038 - i * 0.027, 0.05, 0.015], [-s * 0.065, 0.036 - i * 0.027, 0.035, 0.013], [-s * 0.075, 0.034 - i * 0.027, -0.01, 0.006]], 5, 3));
    add('thigh' + n, A.black, loft([{ y: -0.46, rx: 0.07, rz: 0.075 }, { y: -0.2, rx: 0.098, rz: 0.104 }, { y: 0.03, rx: 0.11, rz: 0.115 }], 14)); add('thigh' + n, A.gold, shell([{ y: -0.41, rx: 0.086, rz: 0.092 }, { y: -0.2, rx: 0.112, rz: 0.12 }, { y: -0.05, rx: 0.118, rz: 0.128 }], -0.5, PI + 0.5, 16, 0.014));
    add('shin' + n, A.gold, loft([{ y: -0.43, rx: 0.062, rz: 0.068 }, { y: -0.36, rx: 0.058, rz: 0.064 }, { y: -0.16, rx: 0.088, rz: 0.092, z: -0.012 }, { y: -0.04, rx: 0.08, rz: 0.082 }], 18, { sub: 3 })); add('shin' + n, A.gold, blade([[0, 0.05, 0.02], [0.08, 0.045, 0.02], [0.24, 0.001, 0.001]], 0.4), M(0, -0.07, 0.07, 0.16)); add('shin' + n, A.glow, tube([[s * 0.05, -0.1, 0.062, 0.006], [s * 0.035, -0.2, 0.074, 0.006], [s * 0.05, -0.33, 0.05, 0.002]], 5, 3));
    add('foot' + n, A.gold, loft([{ y: 0, rx: 0.056, rz: 0.044 }, { y: 0.1, rx: 0.066, rz: 0.042, z: 0.002 }, { y: 0.19, rx: 0.058, rz: 0.03, z: 0.014 }, { y: 0.27, rx: 0.012, rz: 0.01, z: 0.03 }], 14, { sub: 3 }), M(0, -0.044, -0.07, PI / 2)); add('foot' + n, A.dull, loft([{ y: -0.05, rx: 0.062, rz: 0.068 }, { y: 0.05, rx: 0.068, rz: 0.072 }], 14, { sub: 1 }));
  }
  // Dawnbreaker: a cracked divine greatsword
  const sw = (l, g, m) => add('handR', l, g, m); sw(A.black, cyl(0.022, 0.024, 0.5, 10), M(0, -0.42, 0)); for (let i = 0; i < 8; i++) sw(A.dull, ring(0.027, 0.005, 10), M(0, -0.38 + i * 0.058, 0, PI / 2)); sw(A.gold, new THREE.SphereGeometry(0.045, 12, 8), M(0, -0.44, 0)); sw(A.gold, ring(0.13, 0.016, 30), M(0, 0.2, 0)); sw(A.glow, new THREE.SphereGeometry(0.05, 14, 10), M(0, 0.2, 0));
  for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU + 0.314; if (Math.cos(a) > 0.85) continue; sw(A.gold, blade([[0, 0.02, 0.008], [0.04, 0.024, 0.008], [i % 2 ? 0.1 : 0.17, 0.001, 0.001]], 0.4), M(Math.sin(a) * 0.14, 0.2 + Math.cos(a) * 0.14, 0, 0, 0, -a)); }
  sw(A.blade, blade([[0.24, 0.07, 0.02], [0.42, 0.12, 0.026], [0.6, 0.095, 0.024], [1.3, 0.11, 0.02], [1.72, 0.135, 0.017], [1.8, 0.12, 0.014], [2.12, 0.002, 0.002]], 0.45)); for (const s of [-1, 1]) sw(A.glow, tube([[0, 0.4, s * 0.018, 0.012], [0.02, 0.62, s * 0.017, 0.011], [-0.018, 0.86, s * 0.016, 0.01], [0.022, 1.12, s * 0.015, 0.01], [-0.012, 1.42, s * 0.013, 0.009], [0.012, 1.75, s * 0.009, 0.003]], 5, 4));
}
// Four spectral wings in one draw call: feathers fan out in the vertex shader.
export function buildWings(noise, time) {
  const pos = [], uv = [], fe = [], n = 11; const quad = (tier, side, i) => { const len = (tier ? 1.15 : 1.9) * (0.62 + 0.38 * Math.sin((i / (n - 1)) * 2.6 + 0.35)), w = tier ? 0.17 : 0.2; for (const [a, b] of [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]]) { pos.push(a * w, b * len, 0); uv.push(a * 0.5 + 0.5, b); fe.push(i / (n - 1), side, tier); } };
  for (let tier = 0; tier < 2; tier++) for (const s of [-1, 1]) for (let i = 0; i < n; i++) quad(tier, s, i);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('fe', new THREE.Float32BufferAttribute(fe, 3));
  const u = { uTime: time, uNoise: noise, uOpen: { value: 0 }, uPower: { value: 1 }, uFlap: { value: 0 }, uHot: { value: 0 } };
  const m = new THREE.ShaderMaterial({ uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, vertexShader: /* glsl */`
    attribute vec3 fe; varying vec2 vUv; varying vec3 vF; uniform float uTime,uOpen,uFlap;
    void main(){ vUv=uv; vF=fe; float o=uOpen; float i=fe.x, s=fe.y, t=fe.z; float flap=(sin(uTime*1.7-i*.8-t*.6)*.07+uFlap*(.35-i*.5))*(.4+o);
      float ang=t<.5?mix(mix(2.75,2.35,i),mix(.12,1.72,i),o):mix(mix(2.95,2.7,i),mix(1.75,2.75,i),o); ang-=flap;
      vec2 arm=vec2(sin(ang*.7+.35),cos(ang*.7+.35))*mix(.1,t<.5?.62:.34,o)*(1.-i)*1.0; vec3 p=position*vec3(1.,mix(.6,1.,o),1.); float c=cos(ang),sn=sin(ang); vec3 q=vec3(p.x*c+p.y*sn,-p.x*sn+p.y*c,0.);
      q.xy+=arm; float d=length(q.xy); q.z=-.10-d*d*mix(.35,.12,o)-i*.03+sin(uTime*2.3+i*5.+uv.y*3.)*.02*uv.y; q.x*=s; q.x+=s*.07; q.y+=t<.5?.16:-.02; gl_Position=projectionMatrix*modelViewMatrix*vec4(q,1.); }`, fragmentShader: /* glsl */`
    varying vec2 vUv; varying vec3 vF; uniform float uTime,uPower,uHot; uniform sampler2D uNoise;
    void main(){ float x=abs(vUv.x-.5)*2.,y=vUv.y; float w=pow(max(sin(min(y*1.15+.16,1.)*3.1416*.93),0.),.6)*.9; float edge=smoothstep(w,w-.35,x); if(edge<=0.) discard; float n=texture2D(uNoise,vec2(vUv.x*.25+vF.x*3.7,y*.5-uTime*.12)).r; float barb=.65+.35*sin((x*2.2+y*26.)*3.); float quill=smoothstep(.10,.0,x); float rim=smoothstep(w-.30,w-.04,x)*edge;
      vec3 c=mix(vec3(1.,.56,.16),vec3(.42,.10,.62),smoothstep(.15,1.,y+(n-.5)*.7)); c=mix(c,c*vec3(1.3,.35,.3)+vec3(.25,.02,0.),uHot); float a=(quill*.8+rim*.75+barb*.07*edge)*(.2+n*1.2)*smoothstep(1.02,.55,y)*smoothstep(0.,.1,y); gl_FragColor=vec4(c*a*uPower*1.0,1.); }` });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 7; mesh.userData.u = u; return mesh;
}

// ---------------------------------------------------------------- ASHEN THRALL (lesser enemy)
const H = { rag: { c: [0.09, 0.075, 0.065], m: 0, r: 1 }, rust: { c: [0.13, 0.08, 0.055], m: 0.7, r: 0.95 }, flesh: { c: [0.13, 0.115, 0.105], m: 0, r: 0.9 }, bone: { c: [0.24, 0.2, 0.17], m: 0, r: 0.85 }, glow: { c: [0.1, 0.04, 0], m: 0, r: 0.5, e: 1 }, iron: { c: [0.24, 0.23, 0.23], m: 0.9, r: 0.8 } };
export function buildHusk(add) {
  add('hips', H.rag, loft([{ y: -0.12, rx: 0.12, rz: 0.09 }, { y: 0.02, rx: 0.13, rz: 0.1 }, { y: 0.14, rx: 0.1, rz: 0.08 }], 12)); add('spine', H.flesh, loft([{ y: -0.04, rx: 0.1, rz: 0.075 }, { y: 0.1, rx: 0.095, rz: 0.075 }, { y: 0.22, rx: 0.14, rz: 0.1 }], 12)); add('chest', H.rust, loft([{ y: -0.06, rx: 0.14, rz: 0.105 }, { y: 0.08, rx: 0.17, rz: 0.13 }, { y: 0.18, rx: 0.17, rz: 0.115 }, { y: 0.26, rx: 0.07, rz: 0.07 }], 16)); for (let i = 0; i < 4; i++) add('chest', H.bone, shell([{ y: -0.05 + i * 0.05, rx: 0.165, rz: 0.13 }, { y: -0.03 + i * 0.05, rx: 0.172, rz: 0.138 }], 0.3, PI - 0.3, 10, 0.01)); add('chest', H.glow, new THREE.SphereGeometry(0.03, 8, 6), M(0.02, 0.06, 0.125));
  add('neck', H.flesh, cyl(0.055, 0.045, 0.12, 8), M(0, -0.05, 0)); add('head', H.bone, loft([{ y: -0.06, rx: 0.05, rz: 0.06, z: 0.02 }, { y: 0.02, rx: 0.075, rz: 0.09 }, { y: 0.1, rx: 0.088, rz: 0.1 }, { y: 0.18, rx: 0.05, rz: 0.06 }], 14)); add('head', H.rust, shell([{ y: 0.06, rx: 0.1, rz: 0.115 }, { y: 0.15, rx: 0.1, rz: 0.115 }, { y: 0.23, rx: 0.02, rz: 0.03 }], -0.5, PI * 1.5, 14, 0.012)); for (const s of [-1, 1]) add('head', H.glow, new THREE.SphereGeometry(0.014, 8, 6), M(s * 0.032, 0.05, 0.088));
  for (const a of [PI / 2, PI * 1.5, 0.1, PI - 0.1]) add('hips', H.rag, shell([{ y: 0.05, rx: 0.14, rz: 0.11 }, { y: -0.45, rx: 0.2, rz: 0.17, a0: a - 0.3, a1: a + 0.25 }], a - 0.5, a + 0.5, 5, 0.008));
  for (const [n, s] of [['R', -1], ['L', 1]]) { add('upper' + n, H.flesh, loft([{ y: -0.29, rx: 0.032, rz: 0.034 }, { y: 0.02, rx: 0.045, rz: 0.048 }], 8)); add('upper' + n, H.rust, loft([{ y: -0.05, rx: 0.095, rz: 0.1 }, { y: 0.04, rx: 0.07, rz: 0.08 }, { y: 0.07, rx: 0.01, rz: 0.01 }], 12, { cap0: false }), M(0, 0, 0, 0, 0, s * 0.3)); add('fore' + n, H.flesh, loft([{ y: -0.27, rx: 0.026, rz: 0.028 }, { y: 0, rx: 0.036, rz: 0.038 }], 8)); add('fore' + n, H.rust, loft([{ y: -0.22, rx: 0.036, rz: 0.038 }, { y: -0.06, rx: 0.05, rz: 0.052 }], 10, { sub: 1 })); add('hand' + n, H.flesh, box(0.055, 0.075, 0.075, 0.018)); add('thigh' + n, H.rag, loft([{ y: -0.46, rx: 0.048, rz: 0.052 }, { y: 0, rx: 0.075, rz: 0.08 }], 10)); add('shin' + n, H.rust, loft([{ y: -0.43, rx: 0.04, rz: 0.044 }, { y: -0.18, rx: 0.056, rz: 0.06 }, { y: 0.02, rx: 0.055, rz: 0.06 }], 10)); add('foot' + n, H.rust, box(0.085, 0.07, 0.23, 0.02), M(0, -0.05, 0.05)); }
  add('handR', H.rag, cyl(0.015, 0.017, 0.3, 6), M(0, -0.2, 0)); add('handR', H.iron, box(0.2, 0.03, 0.035), M(0, 0.1, 0)); add('handR', H.iron, blade([[0.1, 0.034, 0.009], [0.75, 0.038, 0.008], [0.82, 0.02, 0.006, -0.012], [0.98, 0.002, 0.002, 0.012]]));
}
// The same enemy's temple sword on its own, for the modelled thrall (loadThrall): it lies in his closed fist, a hand's width in front of the wrist bone.
export function buildHuskSword(add) {
  const x = 0.082, at = (look, geo, y = 0) => add('handR', look, geo, M(x, y, 0));
  at(H.rag, loft([{ y: -0.13, rx: 0.014, rz: 0.013 }, { y: -0.03, rx: 0.017, rz: 0.015 }, { y: 0.075, rx: 0.014, rz: 0.013 }], 8)); at(H.rust, loft([{ y: -0.185, rx: 0.008, rz: 0.008 }, { y: -0.165, rx: 0.025, rz: 0.018 }, { y: -0.14, rx: 0.025, rz: 0.018 }, { y: -0.125, rx: 0.012, rz: 0.012 }], 8));
  at(H.rust, loft([{ y: 0.072, rx: 0.088, rz: 0.012, hard: 1 }, { y: 0.09, rx: 0.1, rz: 0.017, hard: 1 }, { y: 0.108, rx: 0.036, rz: 0.012, hard: 1 }], 8));
  at(H.iron, blade([[0.1, 0.036, 0.009], [0.34, 0.033, 0.008], [0.37, 0.026, 0.008, -0.007], [0.41, 0.034, 0.008], [0.62, 0.036, 0.0075], [0.645, 0.029, 0.007, 0.007], [0.68, 0.036, 0.007], [0.83, 0.033, 0.006], [0.88, 0.02, 0.005, -0.01], [0.98, 0.002, 0.002, 0.01]]));
}
