// Rune crystal, built layer by layer the way matter is built:
//
//  1. NUCLEUS    a packed cluster of nucleons (protons glow in the rune colour, neutrons are dim). Close
//                packing of N equal spheres gives a cluster radius r ~ r0 N^(1/3) (the liquid-drop rule).
//  2. ELECTRONS  Bohr shells n = 1, 2, 3 at radius r_n = n^2 r1, holding 2n^2 electrons (2, 8, 18).
//                Angular speed of a Bohr orbit: omega_n = v_n / r_n ~ (1/n)/(n^2) = omega1 / n^3, so the
//                inner shell whirls 27x faster than the outer one. Each shell has its own orbital plane.
//  3. LATTICE    the crystal itself: a face-centred cubic (FCC) lattice, points (i, j, k)·a/2 with
//                i + j + k even, nearest-neighbour bonds of length a/sqrt(2) (12 per atom). An FCC
//                crystal grows as an octahedron bounded by its densest {111} planes, which is why the
//                shell below is an octahedron and not an arbitrary shape. The {111} planes stack A-B-C
//                (layer index = (i + j + k) mod 3); an energy pulse runs through them one layer at a time
//                along [111], at v = layer spacing (a/sqrt(3)) per 0.18 s.
//  4. HABIT      the octahedral facets: Fresnel reflectance (Schlick, F0 = 0.04 for n = 1.5 glass),
//                F = F0 + (1 - F0)(1 - cos theta)^5, and glowing edges where facets meet.
import * as THREE from 'three';
import { U } from './materials.js';

const ATOM_VS = /* glsl */`
  attribute float aLayer; attribute float aAxis;
  varying vec3 vN; varying vec3 vV; varying float vLayer; varying float vAxis;
  void main(){
    vLayer = aLayer; vAxis = aAxis;
    vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * mat3(instanceMatrix) * normal); vV = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }`;
const ATOM_FS = /* glsl */`
  uniform vec3 uCol; uniform float uTime, uE, uSpan;
  varying vec3 vN; varying vec3 vV; varying float vLayer; varying float vAxis;
  void main(){
    // A, B, C stacking: three hues around the rune colour (+-18 deg) so the layers read apart
    vec3 c = vLayer < 0.5 ? uCol : vLayer < 1.5 ? uCol.gbr * 0.35 + uCol * 0.75 : uCol.brg * 0.3 + uCol * 0.8;
    float ndv = abs(dot(normalize(vN), normalize(vV)));
    // energy pulse travelling up [111]: position along the axis vs. the wave front
    float front = fract(uTime * 0.55) * (uSpan + 0.6) - 0.3;
    float pulse = exp(-pow((vAxis - front) / 0.07, 2.0));
    float shade = 0.35 + 0.65 * ndv;                  // a sphere lit from the eye: bright centre, dark limb
    gl_FragColor = vec4(c * shade * (0.7 + 2.4 * pulse) * uE, 1.0);
  }`;
const LINE_VS = /* glsl */`
  attribute float aAxis; varying float vAxis;
  void main(){ vAxis = aAxis; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const LINE_FS = /* glsl */`
  uniform vec3 uCol; uniform float uTime, uE, uSpan, uA; varying float vAxis;
  void main(){
    float front = fract(uTime * 0.55) * (uSpan + 0.6) - 0.3;
    float pulse = exp(-pow((vAxis - front) / 0.09, 2.0));
    gl_FragColor = vec4(uCol * (uA + 1.4 * pulse) * uE, 1.0);
  }`;
const SHELL_VS = /* glsl */`
  varying vec3 vN; varying vec3 vV; varying vec3 vP;
  void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = -mv.xyz; vP = position;
    gl_Position = projectionMatrix * mv; }`;
const SHELL_FS = /* glsl */`
  uniform vec3 uCol; uniform float uE, uTime;
  varying vec3 vN; varying vec3 vV; varying vec3 vP;
  void main(){
    float c = abs(dot(normalize(vN), normalize(vV)));
    float F = 0.04 + 0.96 * pow(1.0 - c, 5.0);                       // Schlick
    // faint growth bands parallel to the {111} facet: the crystal grew one layer at a time
    float band = 0.5 + 0.5 * sin(dot(vP, normalize(vec3(1.0))) * 60.0 + uTime * 0.6);
    vec3 col = uCol * (0.01 + 0.012 * band) + mix(uCol, vec3(1.0), 0.5) * F * 0.9;
    gl_FragColor = vec4(col * uE, 0.04 + 0.5 * F);
  }`;

const geoCache = {};
function sphereGeo(d) { return geoCache['s' + d] || (geoCache['s' + d] = new THREE.IcosahedronGeometry(1, d)); }

export function makeCrystal(o = {}) {
  const col = (o.color || new THREE.Color(0.3, 1.6, 2.4)).clone();
  const size = o.size || 0.22, stretch = o.stretch || 1;
  const group = new THREE.Group();
  // atoms keep true proportions (uniform scale); only the habit is elongated along its c axis
  const inner = new THREE.Group(); inner.scale.setScalar(size); group.add(inner);
  const habitL = new THREE.Group(); inner.add(habitL);
  const habit = new THREE.Group(); habit.scale.set(1, stretch, 1); habitL.add(habit);
  const uni = { uCol: { value: col }, uTime: U.uTime, uE: { value: 1 }, uSpan: { value: 1 }, uA: { value: 0.2 } };

  // ---- 3. FCC lattice inside the octahedron |x|+|y|+|z| <= 0.86 (unit habit has vertex radius 1)
  const h = 0.16, axis = new THREE.Vector3(1, 1, 1).normalize();
  const pts = [], ijk = [];
  for (let i = -5; i <= 5; i++) for (let j = -5; j <= 5; j++) for (let k = -5; k <= 5; k++) {
    if (((i + j + k) & 1) !== 0) continue;
    const p = new THREE.Vector3(i, j, k).multiplyScalar(h);
    if (Math.abs(p.x) + Math.abs(p.y) + Math.abs(p.z) > 0.86) continue;
    if (p.length() < 0.36) continue;              // the heart is the magnified atom (nucleus + shells)
    pts.push(p); ijk.push([i, j, k]);
  }
  const atomGeo = sphereGeo(1);
  const am = new THREE.ShaderMaterial({ uniforms: uni, vertexShader: ATOM_VS, fragmentShader: ATOM_FS });
  const atoms = new THREE.InstancedMesh(atomGeo, am, pts.length);
  const aLayer = new Float32Array(pts.length), aAxis = new Float32Array(pts.length);
  const m4 = new THREE.Matrix4();
  let lo = Infinity, hi = -Infinity;
  pts.forEach((p, n) => {
    m4.makeScale(0.04, 0.04, 0.04).setPosition(p); atoms.setMatrixAt(n, m4);
    const L = ijk[n][0] + ijk[n][1] + ijk[n][2];
    aLayer[n] = (((L / 2) % 3) + 3) % 3;          // (111) planes are 2 half-steps apart in i+j+k
    aAxis[n] = p.dot(axis); lo = Math.min(lo, aAxis[n]); hi = Math.max(hi, aAxis[n]);
  });
  for (let n = 0; n < pts.length; n++) aAxis[n] -= lo;
  uni.uSpan.value = hi - lo;
  atoms.geometry = atomGeo.clone();
  atoms.geometry.setAttribute('aLayer', new THREE.InstancedBufferAttribute(aLayer, 1));
  atoms.geometry.setAttribute('aAxis', new THREE.InstancedBufferAttribute(aAxis, 1));
  atoms.frustumCulled = false;
  const latticeG = new THREE.Group(); inner.add(latticeG);
  latticeG.add(atoms);
  // nearest-neighbour bonds: |d| = h*sqrt(2)
  const bp = [], ba = [], nn = h * Math.SQRT2 + 1e-4;
  for (let a = 0; a < pts.length; a++) for (let b = a + 1; b < pts.length; b++) {
    if (pts[a].distanceTo(pts[b]) > nn) continue;
    bp.push(pts[a].x, pts[a].y, pts[a].z, pts[b].x, pts[b].y, pts[b].z);
    ba.push(pts[a].dot(axis) - lo, pts[b].dot(axis) - lo);
  }
  const bg = new THREE.BufferGeometry();
  bg.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3));
  bg.setAttribute('aAxis', new THREE.Float32BufferAttribute(ba, 1));
  const bonds = new THREE.LineSegments(bg, new THREE.ShaderMaterial({ uniforms: uni, vertexShader: LINE_VS, fragmentShader: LINE_FS, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  latticeG.add(bonds);

  // ---- 1. nucleus: 12 nucleons (6 p + 6 n, carbon-12 - the atom of diamond), r = r0 N^(1/3)
  const nuc = new THREE.Group(); inner.add(nuc);
  const N = 12, r0 = 0.03, rN = r0 * Math.cbrt(N);
  const pMat = new THREE.MeshBasicMaterial({ color: col.clone().lerp(new THREE.Color(1, 0.85, 0.7), 0.35).multiplyScalar(2.2) });
  const nMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.55, 0.55, 0.6) });
  for (let i = 0; i < N; i++) {                   // Fibonacci sphere: near-uniform close packing
    const y = 1 - (i + 0.5) / N * 2, r = Math.sqrt(1 - y * y), t = i * 2.39996;
    const s = new THREE.Mesh(sphereGeo(1), i % 2 ? nMat : pMat);
    s.position.set(Math.cos(t) * r, y, Math.sin(t) * r).multiplyScalar(rN * 0.62); s.scale.setScalar(r0);
    nuc.add(s);
  }

  // ---- 2. Bohr shells
  const shells = [];
  const r1 = 0.06, eMat = new THREE.MeshBasicMaterial({ color: col.clone().lerp(new THREE.Color(1, 1, 1), 0.45).multiplyScalar(2.2) });
  const ringMat = new THREE.ShaderMaterial({ uniforms: { ...uni, uA: { value: 0.32 } }, vertexShader: LINE_VS, fragmentShader: LINE_FS, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const tilts = [[0.3, 0, 0.2], [1.15, 0.4, 0], [-0.6, 1.2, 0.8]];
  for (let n = 1; n <= 3; n++) {
    const r = n * n * r1 * (n === 3 ? 0.62 : 1);   // shell 3 is drawn at 0.62 x so it stays inside the habit
    const plane = new THREE.Group(); plane.rotation.set(...tilts[n - 1]); const holder = new THREE.Group(); holder.add(plane); inner.add(holder);
    const seg = 96, rp = [], ra = [];
    for (let i = 0; i < seg; i++) for (const q of [i, i + 1]) { const a = q / seg * Math.PI * 2; rp.push(Math.cos(a) * r, 0, Math.sin(a) * r); ra.push(-1); }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); rg.setAttribute('aAxis', new THREE.Float32BufferAttribute(ra, 1));
    plane.add(new THREE.LineSegments(rg, ringMat));
    const count = 2 * n * n, es = [];
    for (let i = 0; i < count; i++) { const e = new THREE.Mesh(sphereGeo(1), eMat); e.scale.setScalar(0.014 + 0.004 * n); plane.add(e); es.push(e); }
    shells.push({ n, r, es, holder, phase: Math.random() * 6.28 });
  }

  // ---- 4. the octahedral habit and its edges
  const og = new THREE.OctahedronGeometry(1, 0);
  const shell = new THREE.Mesh(og, new THREE.ShaderMaterial({ uniforms: uni, vertexShader: SHELL_VS, fragmentShader: SHELL_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  shell.renderOrder = 3;
  habit.add(shell);
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(og), new THREE.LineBasicMaterial({ color: col.clone().lerp(new THREE.Color(1, 1, 1), 0.3).multiplyScalar(1.3), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  habit.add(edges);

  const omega1 = o.omega || 9;                    // rad/s for n = 1
  return {
    group, hit: shell, uniforms: uni,
    // the four structural layers, outermost first, for exploded views
    layers: { habit: habitL, lattice: latticeG, shells: shells.map((S) => S.holder), nucleus: nuc },
    setColor(c) { col.copy(c); pMat.color.copy(c).multiplyScalar(1.4); eMat.color.copy(c).lerp(new THREE.Color(1, 1, 1), 0.45).multiplyScalar(2.2); edges.material.color.copy(c).lerp(new THREE.Color(1, 1, 1), 0.3).multiplyScalar(1.3); },
    update(dt, energy = 1) {
      uni.uE.value = energy; ringMat.uniforms.uE.value = energy;
      nuc.rotation.x += dt * 0.7; nuc.rotation.y += dt * 1.1;
      for (const S of shells) {
        S.phase += dt * omega1 / (S.n * S.n * S.n) * (0.5 + 0.5 * energy);
        const c = S.es.length;
        for (let i = 0; i < c; i++) { const a = S.phase + i / c * Math.PI * 2; S.es[i].position.set(Math.cos(a) * S.r, 0, Math.sin(a) * S.r); }
      }
    },
  };
}
