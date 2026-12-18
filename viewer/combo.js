// Eclipse · executioner combo. Four chained sword skills against a rune obelisk.
// Animation: keyed tracks (Catmull-Rom between keys, eased holds) drive the hips, spine and
// targets; two-bone IK places hands and feet; the sword hand is oriented from the blade's
// direction and its direction of travel (the edge leads the cut); the cape is a damped spring
// chain driven by the body's velocity. Jumps are ballistic parabolas.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const REC = new URLSearchParams(location.search).has('rec');
if (REC) document.body.classList.add('rec');
const $ = (s) => document.querySelector(s);
const stage = $('#stage'), msg = $('#msg');
const TAU = Math.PI * 2;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (u) => u * u * (3 - 2 * u);

// ---------------------------------------------------------------- renderer / scene
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: REC });
renderer.setPixelRatio(REC ? 1 : Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
stage.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x07090c);
scene.fog = new THREE.FogExp2(0x07090c, 0.16);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.32;

// moonlit key from the front-left, warm rim from behind, low cold fill
const key = new THREE.DirectionalLight(0xcfdcff, 2.2); key.position.set(2.2, 4.2, 3.4); key.castShadow = true;
key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0005; key.shadow.normalBias = 0.02; key.shadow.radius = 4;
Object.assign(key.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 0.5, far: 12 });
key.target.position.set(0, 0, 1.3); scene.add(key, key.target);
const rim = new THREE.DirectionalLight(0xffb070, 1.7); rim.position.set(-2.5, 2.2, 5.5); scene.add(rim);
const fill = new THREE.HemisphereLight(0x5a6b85, 0x120d0a, 0.55); scene.add(fill);
const LIGHT0 = { key: key.intensity, rim: rim.intensity, fill: fill.intensity, env: scene.environmentIntensity };

// ---------------------------------------------------------------- shader helpers
const NOISE = /* glsl */`
float h31(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z); }
float fbm(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++){ s += a * vnoise(p); p *= 2.03; a *= 0.5; } return s; }
vec2 h22(vec2 p){ p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
// distance to the nearest Voronoi cell border (cracks, flagstone joints)
float vborder(vec2 x){ vec2 n = floor(x), f = fract(x), mg, mr; float md = 8.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++){ vec2 g = vec2(i, j), o = h22(n + g), r = g + o - f; float d = dot(r, r); if (d < md){ md = d; mr = r; mg = g; } }
  md = 8.0; for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++){ vec2 g = mg + vec2(i, j), o = h22(n + g), r = g + o - f;
    if (dot(mr - r, mr - r) > 0.00001) md = min(md, dot(0.5 * (mr + r), normalize(r - mr))); }
  return md; }`;

// ---------------------------------------------------------------- arena floor
// wet basalt flagstones: Voronoi joints, fbm tone, puddles where roughness drops (they mirror the eclipse)
const FU = { uTime: { value: 0 } };
const floorMat = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.82, metalness: 0.0 });
floorMat.onBeforeCompile = (sh) => {
  Object.assign(sh.uniforms, FU);
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;')
    .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;\nuniform float uTime;' + NOISE)
    .replace('#include <color_fragment>', `#include <color_fragment>
      vec2 fp = vW.xz * 1.6;
      float joint = smoothstep(0.0, 0.045, vborder(fp));
      float tone = fbm(vec3(vW.xz * 2.2, 0.0));
      float stoneId = h22(floor(fp + 0.5)).x;
      diffuseColor.rgb *= mix(0.55, 1.15, tone) * mix(0.85, 1.1, stoneId);
      diffuseColor.rgb = mix(diffuseColor.rgb * 0.35, diffuseColor.rgb, joint);
      float wet = smoothstep(0.55, 0.62, fbm(vec3(vW.xz * 0.7 + 3.1, 1.0)));`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor, 0.08, wet * joint);
      diffuseColor.rgb *= mix(1.0, 0.55, wet);`);
};
const floor = new THREE.Mesh(new THREE.CircleGeometry(14, 96), floorMat);
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);

// ---------------------------------------------------------------- obelisk (the target)
const OB = V(0, 0, 1.6);
const OU = { uHit: { value: 0 }, uCrack: { value: 0 }, uTime: { value: 0 }, uCharge: { value: 0 }, uCut: { value: 0 } };
function stoneMaterial(extra) {
  const m = new THREE.MeshStandardMaterial({ color: 0x3d3f44, roughness: 0.78, metalness: 0.0 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, OU);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vL; varying vec3 vNl;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvL = position; vNl = normal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vL; varying vec3 vNl;\nuniform float uHit, uCrack, uTime, uCharge, uCut;' + NOISE)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float g = fbm(vL * 9.0);
        diffuseColor.rgb *= mix(0.6, 1.25, g);
        // chisel marks: fine horizontal strata
        diffuseColor.rgb *= 0.92 + 0.08 * sin(vL.y * 140.0 + g * 6.0);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        ${extra ? `
        // carved rune band: glyph ticks around the shaft, they breathe and flare when struck
        float ang = atan(vL.x, vL.z);
        float band = step(0.36, vL.y) * step(vL.y, 0.66);
        float glyph = step(0.55, h22(vec2(floor(ang * 5.0), floor(vL.y * 26.0))).x) * step(0.25, fract(vL.y * 26.0)) * step(fract(ang * 5.0), 0.7);
        float runes = band * glyph;
        // cracks spread with damage; they glow from inside
        float cr = 1.0 - smoothstep(0.0, 0.035, vborder(vec2(ang * 1.6, vL.y * 5.0) + vec2(0.0, 1.7)));
        float crack = cr * smoothstep(1.0 - uCrack, 1.0 - uCrack + 0.25, fbm(vL * 4.0 + 1.3));
        vec3 teal = vec3(0.16, 0.95, 0.82), gold = vec3(1.0, 0.72, 0.35);
        totalEmissiveRadiance += runes * teal * (0.55 + 0.25 * sin(uTime * 2.0) + uHit * 3.0 + uCharge * 1.5);
        totalEmissiveRadiance += crack * mix(teal, gold, 0.55) * (1.4 + uHit * 4.0);
        totalEmissiveRadiance += uHit * vec3(0.5, 0.9, 0.85) * 0.18;
        // the finisher's cut: a plane tilted down across the blade's path; it glows from the cut faces
        float cd = abs(vL.y - 0.6 + vL.x * 0.55 - vL.z * 0.2);
        totalEmissiveRadiance += uCut * (exp(-cd * 160.0) * vec3(1.0, 0.92, 0.75) * 5.0 + exp(-cd * 28.0) * vec3(1.0, 0.65, 0.3) * 0.6);` : ''}`);
  };
  return m;
}
const obMat = stoneMaterial(true);
const obelisk = new THREE.Group(); obelisk.position.copy(OB); scene.add(obelisk);
{
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.3, 0.1, 8, 1), obMat); base.position.y = 0.05;
  const step = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.06, 8, 1), obMat); step.position.y = 0.13;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.155, 0.78, 4, 12), obMat); shaft.position.y = 0.55; shaft.rotation.y = Math.PI / 4;
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.2, 4, 1), obMat); cap.position.y = 1.04; cap.rotation.y = Math.PI / 4;
  for (const m of [base, step, shaft, cap]) { m.castShadow = m.receiveShadow = true; obelisk.add(m); }
  // the shaft's local y runs 0..1 in the shader band test: place it in obelisk space
  shaft.geometry.translate(0, 0.55, 0); shaft.position.y = 0;
}
const obRest = obelisk.position.clone(); let obVel = V(), obOff = V();

// ---------------------------------------------------------------- character
let rig = null; // { root, bones, model }
const loader = new GLTFLoader();
async function loadCharacter() {
  const res = await fetch('executioner-rig.json'); const total = 6082665; let got = 0; const parts = [];
  const rd = res.body.getReader();
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; msg.textContent = `Đang tải nhân vật… ${Math.min(100, Math.round(got / total * 100))}%`; }
  const g = await loader.parseAsync(await new Blob(parts).text(), '');
  const model = g.scene; model.position.y = 0.614; scene.add(model);
  const bones = {}; model.traverse(o => { if (o.isBone) bones[o.name] = o; if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
    if (o.material.emissiveMap) o.material.emissiveIntensity = 1.4;
    // a degenerate normal must never reach normalize(): one NaN pixel and bloom smears it over the frame
    o.material.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>',
      '#include <normal_fragment_begin>\n  if (any(isnan(normal)) || dot(normal, normal) < 1e-8) normal = vec3(0.0, 0.0, 1.0);'); }; } });
  for (const b of Object.values(bones)) b.userData.rest = b.position.clone();
  rig = { model, bones, root: bones.root };
  msg.textContent = '';
}

// ---------------------------------------------------------------- tracks
// keys: [time, value[], ease]; ease on the *incoming* segment: 'cr' Catmull-Rom (keeps momentum through
// the key), 'io' ease in-out (settles), 'o' ease-out (snaps away then decelerates), 'i' ease-in, 'l' linear
function track(keys) {
  keys = keys.map(k => [k[0], Array.isArray(k[1]) ? k[1] : [k[1]], k[2] || 'io']);
  return (t) => {
    if (t <= keys[0][0]) return keys[0][1].slice();
    const n = keys.length; if (t >= keys[n - 1][0]) return keys[n - 1][1].slice();
    let i = 0; while (keys[i + 1][0] < t) i++;
    const a = keys[i], b = keys[i + 1]; let u = (t - a[0]) / (b[0] - a[0]);
    const e = b[2];
    if (e === 'cr') {
      const p0 = keys[Math.max(0, i - 1)][1], p3 = keys[Math.min(n - 1, i + 2)][1], p1 = a[1], p2 = b[1];
      const u2 = u * u, u3 = u2 * u;
      return p1.map((_, k) => 0.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * u + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * u2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * u3));
    }
    if (e === 'io') u = smooth(u); else if (e === 'o') u = 1 - (1 - u) ** 3; else if (e === 'i') u = u * u * u;
    return a[1].map((v, k) => v + (b[1][k] - v) * u);
  };
}
const STANCE = { hand: [0.22, 0.5, 0.12], dir: [0.35, -0.3, 0.88], handR: [-0.2, 0.5, 0.1] };
const tr = {
  rootZ: track([[0, 0], [1.08, 0], [1.26, 0.45, 'o'], [1.85, 0.45], [2.25, 0.65, 'l'], [2.78, 0.65], [3.45, 1.0, 'l'], [3.9, 1.0], [4.22, 0.55, 'o'], [5.12, 0.55], [5.32, 2.45, 'o'], [9, 2.45]]),
  rootX: track([[0, 0], [5.12, 0], [5.32, 0.36, 'o'], [9, 0.36]]),
  rootYaw: track([[0, 0], [1.86, 0], [2.24, -TAU, 'io'], [9, -TAU]]),
  rootPitch: track([[0, 0], [2.84, 0], [3.24, TAU, 'io'], [9, TAU]]),
  hipsOff: track([[0, [0, -0.03, 0]], [0.7, [0, -0.03, 0]], [1.0, [0, -0.085, -0.02]], [1.08, [0, -0.085, -0.02]], [1.2, [0, -0.01, 0.03], 'cr'], [1.36, [0, -0.045, 0]],
    [1.65, [0, -0.03, 0]], [1.82, [0, -0.07, 0]], [1.92, [0, -0.02, 0], 'o'], [2.27, [0, -0.08, 0], 'o'], [2.47, [0, -0.04, 0]], [2.55, [0, -0.04, 0]], [2.74, [0, -0.12, -0.02]],
    [2.81, [0, 0.0, 0], 'o'], [3.42, [0, -0.01, 0]], [3.5, [0, -0.13, 0.02], 'o'], [3.85, [0, -0.06, 0]], [4.24, [0, -0.09, 0], 'o'], [4.5, [0, -0.04, 0]], [5.0, [0, -0.05, 0]],
    [5.1, [0, -0.11, 0.02]], [5.2, [0, -0.03, 0.04], 'o'], [5.34, [0, -0.13, 0.03], 'o'], [6.7, [0, -0.13, 0.03]], [7.25, [0, -0.03, 0]], [9, [0, -0.03, 0]]]),
  hipsRot: track([[0, [0.04, 0.15, 0]], [0.7, [0.04, 0.15, 0]], [1.0, [0.12, 0.35, 0]], [1.08, [0.12, 0.35, 0]], [1.2, [0.02, -0.25, 0.05], 'cr'], [1.4, [0.06, -0.2, 0]],
    [1.65, [0.05, 0.1, 0]], [1.82, [0.1, 0.45, 0]], [1.95, [0.05, -0.1, 0], 'cr'], [2.27, [0.1, 0, 0]], [2.55, [0.06, 0.1, 0]], [2.74, [0.3, 0.1, 0]], [2.81, [0, 0, 0], 'o'],
    [3.42, [0.15, 0, 0]], [3.5, [0.35, 0, 0], 'o'], [3.85, [0.12, 0, 0]], [4.24, [0.15, 0.1, 0]], [4.5, [-0.05, 0.15, 0]], [5.0, [-0.08, 0.2, 0]], [5.1, [0.3, 0.35, 0]],
    [5.2, [0.2, -0.3, 0], 'cr'], [5.34, [0.35, -0.5, 0.05], 'o'], [6.7, [0.35, -0.5, 0.05]], [7.25, [0.04, 0.15, 0]], [9, [0.04, 0.15, 0]]]),
  chest: track([[0, [0.06, -0.05, 0]], [0.7, [0.06, -0.05, 0]], [1.0, [0.15, 0.55, 0.05]], [1.1, [0.1, 0.45, 0]], [1.2, [-0.1, -0.5, -0.1], 'cr'], [1.3, [-0.05, -0.6, -0.12], 'cr'],
    [1.58, [0.08, -0.1, 0]], [1.82, [0.12, 0.6, 0]], [1.97, [0.05, -0.3, 0], 'cr'], [2.27, [0.1, -0.05, 0]], [2.74, [0.25, 0, 0]], [2.86, [-0.15, 0, 0], 'o'], [3.2, [0.3, 0, 0]],
    [3.42, [0.2, 0, 0]], [3.5, [0.35, 0, 0], 'o'], [3.85, [0.1, 0, 0]], [4.5, [-0.25, 0.1, 0]], [5.0, [-0.3, 0.15, 0]], [5.1, [0.2, 0.6, 0.05]], [5.2, [0.05, -0.4, -0.05], 'cr'],
    [5.34, [0.3, -0.7, -0.1], 'o'], [6.7, [0.3, -0.7, -0.1]], [7.25, [0.06, -0.05, 0]], [9, [0.06, -0.05, 0]]]),
  hand: track([[0, STANCE.hand], [0.7, STANCE.hand], [1.0, [0.25, 0.38, -0.12]], [1.08, [0.25, 0.37, -0.14]], [1.14, [0.22, 0.43, 0.12], 'cr'], [1.19, [0.08, 0.66, 0.24], 'cr'],
    [1.25, [-0.08, 0.8, 0.12], 'cr'], [1.36, [-0.1, 0.78, 0.0], 'o'], [1.6, STANCE.hand], [1.82, [0.22, 0.5, -0.14]], [1.92, [0.24, 0.54, 0.05], 'cr'], [2.2, [0.24, 0.54, 0.08], 'cr'],
    [2.32, [0.15, 0.52, 0.18]], [2.55, STANCE.hand], [2.74, [0.22, 0.34, -0.1]], [2.86, [0.12, 0.85, 0.02], 'cr'], [3.2, [0.1, 0.86, 0.05]], [3.36, [0.06, 0.7, 0.2], 'i'],
    [3.45, [0.04, 0.5, 0.22], 'cr'], [3.52, [0.03, 0.42, 0.22], 'o'], [3.85, [0.03, 0.42, 0.22]], [3.97, [0.18, 0.55, 0.14]], [4.38, [0.12, 0.84, 0.04]], [5.0, [0.12, 0.85, 0.04]],
    [5.1, [0.26, 0.72, -0.1]], [5.17, [0.18, 0.68, 0.22], 'cr'], [5.24, [-0.02, 0.5, 0.25], 'cr'], [5.34, [-0.26, 0.36, 0.02], 'o'], [6.7, [-0.26, 0.36, 0.02]],
    [7.05, [-0.1, 0.45, 0.15]], [7.45, STANCE.hand], [9, STANCE.hand]]),
  dir: track([[0, STANCE.dir], [0.7, STANCE.dir], [1.0, [0.3, -0.45, -0.85]], [1.08, [0.28, -0.5, -0.82]], [1.14, [0.15, -0.35, 0.92], 'cr'], [1.19, [-0.2, 0.55, 0.8], 'cr'],
    [1.25, [-0.55, 0.8, 0.1], 'cr'], [1.36, [-0.5, 0.75, -0.45], 'o'], [1.6, STANCE.dir], [1.82, [0.75, 0.0, -0.65]], [1.92, [1, 0.05, 0.25], 'cr'], [2.2, [0.95, 0.05, 0.3], 'cr'],
    [2.32, [0.3, -0.25, 0.9]], [2.55, STANCE.dir], [2.74, [0.2, -0.5, -0.85]], [2.86, [0.1, 0.75, -0.65], 'cr'], [3.2, [0.05, 0.9, -0.4]], [3.36, [0, 0.2, 1], 'i'],
    [3.45, [0, -0.85, 0.5], 'cr'], [3.52, [0, -0.9, 0.42], 'o'], [3.85, [0, -0.9, 0.42]], [3.97, [0.3, -0.3, 0.9]], [4.38, [0.05, 1, 0.08]], [5.0, [0.05, 1, 0.08]],
    [5.1, [0.45, 0.6, -0.66]], [5.17, [-0.05, 0.35, 0.94], 'cr'], [5.24, [-0.6, -0.25, 0.76], 'cr'], [5.34, [-0.75, -0.35, -0.55], 'o'], [6.7, [-0.75, -0.35, -0.55]],
    [7.05, [0.2, -0.9, 0.3]], [7.45, STANCE.dir], [9, STANCE.dir]]),
  handR: track([[0, STANCE.handR], [0.7, STANCE.handR], [1.0, [-0.2, 0.55, 0.18]], [1.2, [-0.27, 0.48, -0.1], 'cr'], [1.6, STANCE.handR], [1.92, [-0.25, 0.58, 0.0]],
    [2.32, STANCE.handR], [2.74, [-0.22, 0.36, -0.05]], [2.86, [-0.18, 0.8, 0.0], 'cr'], [3.2, [-0.15, 0.82, 0.04]], [3.36, [-0.05, 0.68, 0.18], 'i'], [3.45, [-0.02, 0.52, 0.21], 'cr'],
    [3.85, [-0.02, 0.45, 0.21]], [3.97, STANCE.handR], [4.38, [-0.15, 0.62, 0.22]], [5.0, [-0.12, 0.66, 0.24]], [5.1, [-0.2, 0.52, 0.18]], [5.34, [-0.12, 0.42, -0.15], 'o'],
    [6.7, [-0.12, 0.42, -0.15]], [7.45, STANCE.handR], [9, STANCE.handR]]),
  // feet: world positions while planted (ankle height 0.049), blended to a root-space tuck while airborne
  footL: track([[0, [0.11, 0.049, -0.06]], [1.12, [0.11, 0.049, -0.06]], [1.24, [0.11, 0.1, 0.2], 'cr'], [1.32, [0.11, 0.049, 0.39], 'cr'], [3.42, [0.11, 0.049, 0.39]],
    [3.45, [0.13, 0.049, 0.9]], [4.2, [0.13, 0.049, 0.9]], [4.22, [0.11, 0.049, 0.49]], [5.3, [0.11, 0.049, 0.49]], [5.34, [0.51, 0.049, 2.3]], [7.1, [0.51, 0.049, 2.3]],
    [7.3, [0.47, 0.1, 2.36], 'cr'], [7.45, [0.47, 0.049, 2.39], 'cr'], [9, [0.47, 0.049, 2.39]]]),
  footR: track([[0, [-0.11, 0.049, 0.08]], [1.02, [-0.11, 0.049, 0.08]], [1.12, [-0.11, 0.11, 0.33], 'cr'], [1.2, [-0.11, 0.049, 0.55], 'cr'], [3.42, [-0.11, 0.049, 0.55]],
    [3.45, [-0.11, 0.049, 1.12]], [4.2, [-0.11, 0.049, 1.12]], [4.22, [-0.11, 0.049, 0.63]], [5.3, [-0.11, 0.049, 0.63]], [5.34, [0.21, 0.049, 2.62]], [9, [0.21, 0.049, 2.62]]]),
  air: track([[0, 0], [1.86, 0], [1.9, 1, 'l'], [2.2, 1], [2.25, 0, 'l'], [2.79, 0], [2.84, 1, 'l'], [3.41, 1], [3.45, 0, 'l'], [3.92, 0], [3.97, 1, 'l'], [4.18, 1], [4.22, 0, 'l'],
    [5.12, 0], [5.16, 1, 'l'], [5.3, 1], [5.34, 0, 'l']]),
  look: track([[0, 1], [5.16, 1], [5.22, 0.25], [6.7, 0.25], [7.3, 0.7]]),
};
// ballistic hops: [take-off, apex, landing, height]; rising and falling halves are parabolas with
// zero vertical speed at the apex (rise: g = 2h/t^2 = 9.4 m/s^2 for the leap; the plunge is driven faster)
const HOPS = [[1.86, 2.05, 2.24, 0.07], [2.81, 3.18, 3.45, 0.75], [3.92, 4.06, 4.22, 0.12], [5.14, 5.22, 5.32, 0.05]];
function rootY(t) {
  for (const [a, p, b, h] of HOPS) if (t > a && t < b) { const u = t < p ? (t - p) / (p - a) : (t - p) / (b - p); return h * (1 - u * u); }
  return 0;
}
const TUCK_L = V(0.1, 0.17, 0.0), TUCK_R = V(-0.1, 0.13, 0.07);
const END = 8.4;

// ---------------------------------------------------------------- IK
const _a = V(), _b = V(), _c = V(), _t = V(), _p = V(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const ac = V(), ab = V(), at = V(), ba = V(), bc = V(), ax0 = V(), ax1 = V();
// analytic two-bone IK (law of cosines), bend plane chosen by a pole point
function twoBone(A, B, C, target, pole) {
  A.getWorldPosition(_a); B.getWorldPosition(_b); C.getWorldPosition(_c);
  const lab = _b.distanceTo(_a), lcb = _c.distanceTo(_b), eps = 1e-4;
  const lat = clamp(target.distanceTo(_a), eps, lab + lcb - eps);
  ac.subVectors(_c, _a).normalize(); ab.subVectors(_b, _a).normalize(); at.subVectors(target, _a).normalize();
  ba.subVectors(_a, _b).normalize(); bc.subVectors(_c, _b).normalize();
  const ac_ab0 = Math.acos(clamp(ac.dot(ab), -1, 1)), ba_bc0 = Math.acos(clamp(ba.dot(bc), -1, 1)), ac_at0 = Math.acos(clamp(ac.dot(at), -1, 1));
  const ac_ab1 = Math.acos(clamp((lcb * lcb - lab * lab - lat * lat) / (-2 * lab * lat), -1, 1));
  const ba_bc1 = Math.acos(clamp((lat * lat - lab * lab - lcb * lcb) / (-2 * lab * lcb), -1, 1));
  ax0.crossVectors(ac, _p.subVectors(pole, _a)).normalize(); ax1.crossVectors(ac, at);
  const aG = A.getWorldQuaternion(new THREE.Quaternion()).invert(), bG = B.getWorldQuaternion(new THREE.Quaternion()).invert();
  const r0 = new THREE.Quaternion().setFromAxisAngle(ax0.clone().applyQuaternion(aG), ac_ab1 - ac_ab0);
  const r1 = new THREE.Quaternion().setFromAxisAngle(ax0.clone().applyQuaternion(bG), ba_bc1 - ba_bc0);
  A.quaternion.multiply(r0);
  if (ax1.lengthSq() > 1e-10) { ax1.normalize(); A.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(ax1.applyQuaternion(aG), ac_at0)); }
  B.quaternion.multiply(r1);
  A.updateMatrixWorld(true);
}
// sword in the left hand: blade runs down the hand's -Y, its edge faces +X (from the mesh)
const SW_ROOT = V(0.0, -0.06, 0), SW_TIP = V(0.0, -0.44, 0), D0 = V(0, -1, 0), E0 = V(1, 0, 0);
const M0 = new THREE.Matrix4().makeBasis(D0, E0, V().crossVectors(D0, E0)).invert();
function orientHand(hand, dirW, edgeW) {
  const d = dirW.clone().normalize(), e = edgeW.clone().sub(d.clone().multiplyScalar(edgeW.dot(d))).normalize();
  const n = V().crossVectors(d, e);
  const qW = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(d, e, n).multiply(M0));
  hand.quaternion.copy(hand.parent.getWorldQuaternion(_q2).invert().multiply(qW));
  hand.updateMatrixWorld(true);
}

// ---------------------------------------------------------------- cape: damped springs
const cape = [{ a: 0, v: 0, s: 0, sv: 0 }, { a: 0, v: 0, s: 0, sv: 0 }, { a: 0, v: 0, s: 0, sv: 0 }];
const prevRoot = V(), rootVel = V(), prevVel = V(); let prevYaw = 0, yawRate = 0;

// ---------------------------------------------------------------- VFX: particles
class Particles {
  constructor(n, size, additive = true) {
    this.n = n; this.p = new Float32Array(n * 3); this.v = new Float32Array(n * 3); this.life = new Float32Array(n); this.max = new Float32Array(n);
    this.c = new Float32Array(n * 3); this.a = new Float32Array(n); this.s = new Float32Array(n); this.grav = 0; this.drag = 1; this.i = 0; this.attract = null; this.floorY = null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3)); g.setAttribute('color', new THREE.BufferAttribute(this.c, 3));
    g.setAttribute('aA', new THREE.BufferAttribute(this.a, 1)); g.setAttribute('aS', new THREE.BufferAttribute(this.s, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uSize: { value: size }, uScale: { value: 400 } }, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `attribute float aA, aS; attribute vec3 color; varying float vA; varying vec3 vC; uniform float uSize, uScale;
        void main(){ vA = aA; vC = color; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = uSize * aS * uScale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: additive
        ? `varying float vA; varying vec3 vC; void main(){ float d = length(gl_PointCoord - 0.5); float k = smoothstep(0.5, 0.0, d); k *= k; gl_FragColor = vec4(vC * k * vA, 1.0); }`
        : `varying float vA; varying vec3 vC; void main(){ float d = length(gl_PointCoord - 0.5); float k = smoothstep(0.5, 0.1, d); gl_FragColor = vec4(vC, k * vA * 0.55); }`,
    });
    this.pts = new THREE.Points(g, this.mat); this.pts.frustumCulled = false; this.geo = g; scene.add(this.pts);
  }
  emit(pos, vel, life, col, size) {
    const i = this.i; this.i = (this.i + 1) % this.n;
    this.p.set(pos, i * 3); this.v.set(vel, i * 3); this.life[i] = 0; this.max[i] = life; this.c.set(col, i * 3); this.s[i] = size;
  }
  update(dt) {
    for (let i = 0; i < this.n; i++) {
      if (this.max[i] <= 0) { this.a[i] = 0; continue; }
      const L = (this.life[i] += dt) / this.max[i];
      if (L >= 1) { this.max[i] = 0; this.a[i] = 0; continue; }
      const j = i * 3;
      if (this.attract) { const A = this.attract; this.v[j] += (A.x - this.p[j]) * 9 * dt; this.v[j + 1] += (A.y - this.p[j + 1]) * 9 * dt; this.v[j + 2] += (A.z - this.p[j + 2]) * 9 * dt; }
      this.v[j + 1] -= this.grav * dt;
      const k = Math.pow(this.drag, dt); this.v[j] *= k; this.v[j + 1] *= k; this.v[j + 2] *= k;
      this.p[j] += this.v[j] * dt; this.p[j + 1] += this.v[j + 1] * dt; this.p[j + 2] += this.v[j + 2] * dt;
      if (this.floorY !== null && this.p[j + 1] < this.floorY) { this.p[j + 1] = this.floorY; this.v[j + 1] *= -0.3; this.v[j] *= 0.6; this.v[j + 2] *= 0.6; }
      this.a[i] = Math.min(1, L * 8) * (1 - L) * (1 - L);
    }
    for (const k of ['position', 'aA', 'color', 'aS']) this.geo.attributes[k].needsUpdate = true;
  }
}
const sparks = new Particles(700, 0.016); sparks.grav = 4.5; sparks.drag = 0.2; sparks.floorY = 0.005;
const glow = new Particles(500, 0.05); glow.drag = 0.35;
const dust = new Particles(400, 0.3, false); dust.drag = 0.15; dust.grav = -0.05;
const sucked = new Particles(400, 0.03); sucked.drag = 0.05;
const PARTS = [sparks, glow, dust, sucked];

// ---------------------------------------------------------------- VFX: sword trail ribbon
const TK = 96;
const trail = (() => {
  const pos = new Float32Array(TK * 2 * 3), age = new Float32Array(TK * 2), vv = new Float32Array(TK * 2);
  for (let i = 0; i < TK; i++) { vv[i * 2] = 0; vv[i * 2 + 1] = 1; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aAge', new THREE.BufferAttribute(age, 1)); g.setAttribute('aV', new THREE.BufferAttribute(vv, 1));
  const idx = []; for (let i = 0; i < TK - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } g.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uCol: { value: new THREE.Color(0.15, 0.9, 0.8) }, uHot: { value: new THREE.Color(1, 1, 0.95) } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: `attribute float aAge, aV; varying float vAge, vV; void main(){ vAge = aAge; vV = aV; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    // crescent: hot white along the tip's path, colour toward the root, fading with age (quadratic)
    fragmentShader: `uniform vec3 uCol, uHot; varying float vAge, vV;
      float hh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hh(i), hh(i + vec2(1, 0)), f.x), mix(hh(i + vec2(0, 1)), hh(i + vec2(1, 1)), f.x), f.y); }
      void main(){ float life = clamp(1.0 - vAge, 0.0, 1.0);
        // the edge the tip actually cut: thin, white-hot, cooling with age
        float edge = exp(-(1.0 - vV) * 34.0);
        // air torn behind it: broken streaks along the arc, thinning toward the hilt and dying first
        float streak = smoothstep(0.55, 0.95, n2(vec2(vV * 22.0, vAge * 7.0))) * smoothstep(1.0, 0.3, vAge);
        float body = pow(vV, 2.5) * (0.05 + 0.32 * streak);
        float a = life * life * (edge * 1.25 + body) * smoothstep(0.0, 0.08, vAge + 0.02);
        vec3 col = mix(uCol, uHot, clamp(edge * life * 1.2, 0.0, 1.0));
        gl_FragColor = vec4(col * a, 1.0); }`,
  });
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; scene.add(mesh);
  return { mesh, pos, age, hist: [], g, mat, on: false };
})();
function updateTrail(t, rootW, tipW, active) {
  const h = trail.hist;
  if (active) h.unshift({ r: rootW.clone(), p: tipW.clone(), t });
  while (h.length > 24 || (h.length && t - h[h.length - 1].t > 0.16)) h.pop();
  // densify: 4 Catmull-Rom steps per recorded segment (a 30 fps swing would otherwise draw a polygon)
  const d = [];
  const cr = (a, b, c, e, u, k) => { const u2 = u * u, u3 = u2 * u; return 0.5 * (2 * b[k] + (-a[k] + c[k]) * u + (2 * a[k] - 5 * b[k] + 4 * c[k] - e[k]) * u2 + (-a[k] + 3 * b[k] - 3 * c[k] + e[k]) * u3); };
  for (let i = 0; i < h.length; i++) {
    if (i === h.length - 1) { d.push(h[i]); break; }
    const A = h[Math.max(0, i - 1)], B = h[i], C = h[i + 1], E = h[Math.min(h.length - 1, i + 2)];
    for (let s = 0; s < 4; s++) {
      const u = s / 4;
      d.push({ r: V(cr(A.r, B.r, C.r, E.r, u, 'x'), cr(A.r, B.r, C.r, E.r, u, 'y'), cr(A.r, B.r, C.r, E.r, u, 'z')),
               p: V(cr(A.p, B.p, C.p, E.p, u, 'x'), cr(A.p, B.p, C.p, E.p, u, 'y'), cr(A.p, B.p, C.p, E.p, u, 'z')), t: B.t + (C.t - B.t) * u });
    }
  }
  for (let i = 0; i < TK; i++) {
    const s = d[Math.min(i, d.length - 1)];
    if (!s) { trail.age[i * 2] = trail.age[i * 2 + 1] = 2; continue; }
    trail.pos.set([s.r.x, s.r.y, s.r.z], i * 6); trail.pos.set([s.p.x, s.p.y, s.p.z], i * 6 + 3);
    const a = i < d.length ? (t - s.t) / 0.16 : 2; trail.age[i * 2] = trail.age[i * 2 + 1] = a;
  }
  trail.g.attributes.position.needsUpdate = true; trail.g.attributes.aAge.needsUpdate = true;
}

// ---------------------------------------------------------------- VFX: shaped effects
const fx = []; // {mesh, t0, dur, update(u, dt)}
function addFx(mesh, dur, update) { scene.add(mesh); fx.push({ mesh, t: 0, dur, update }); return mesh; }
const additive = (frag, uniforms = {}, side = THREE.DoubleSide) => new THREE.ShaderMaterial({
  uniforms: { uU: { value: 0 }, uA: { value: 1 }, uCol: { value: new THREE.Color(0.2, 1, 0.85) }, ...uniforms },
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side,
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform float uU, uA; uniform vec3 uCol; varying vec2 vUv;\n${NOISE}\n${frag}` });

// Nguyệt Trảm: a crescent of light thrown along the cut
function crescent(from, to, tilt) {
  const g = new THREE.RingGeometry(0.2, 0.34, 64, 1, -Math.PI * 0.42, Math.PI * 0.84);
  const m = additive(`void main(){ float r = vUv.y; float ends = pow(sin(vUv.x * 3.14159), 1.5);
    // the belly is thickest mid-arc and thins to needle points (a crescent, not a ring segment)
    float thick = 0.25 + 0.75 * ends;
    float rim = exp(-(1.0 - r) * 22.0 / thick);
    float streak = smoothstep(0.3, 0.9, fbm(vec3(vUv.x * 26.0 - uU * 6.0, r * 2.0, 0.0)));
    float body = smoothstep(1.0 - thick, 1.0, r) * (0.1 + 0.55 * streak);
    float a = (rim * 1.6 + body) * ends * uA;
    vec3 col = mix(uCol, vec3(1.0, 1.0, 0.95), clamp(rim, 0.0, 1.0));
    gl_FragColor = vec4(col * a * 1.5, 1.0); }`);
  // RingGeometry uv: remap so x runs along the arc and y across it
  const uv = g.attributes.uv, pos = g.attributes.position;
  for (let i = 0; i < uv.count; i++) { const x = pos.getX(i), y = pos.getY(i); const r = Math.hypot(x, y), a = Math.atan2(y, x); uv.setXY(i, (a + Math.PI * 0.42) / (Math.PI * 0.84), (r - 0.16) / 0.18); }
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false;
  const dir = V().subVectors(to, from).normalize();
  mesh.position.copy(from); mesh.lookAt(V().addVectors(from, dir)); mesh.rotateZ(tilt); mesh.rotateY(Math.PI / 2); mesh.rotateY(-Math.PI / 2);
  // the ring lies in its XY plane: face it along the flight so the crescent's belly leads
  mesh.quaternion.setFromUnitVectors(V(0, 0, 1), V(0, 1, 0)); // flat
  const look = new THREE.Matrix4().lookAt(V(), dir, V(0, 1, 0)); const q = new THREE.Quaternion().setFromRotationMatrix(look);
  mesh.quaternion.copy(q).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, 0))).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, tilt)));
  addFx(mesh, 0.26, (u) => {
    mesh.position.lerpVectors(from, to, 1 - (1 - u) ** 2);
    const s = 1.0 + u * 0.7; mesh.scale.set(s, s, s);
    m.uniforms.uU.value = u; m.uniforms.uA.value = Math.min(1, u * 6) * (1 - u * u);
  });
}
// expanding ring (horizontal blade wind or ground shockwave)
function ring(center, y, r0, r1, dur, col, width, ground) {
  const g = new THREE.RingGeometry(0.5, 1.0, 96, 1);
  const m = additive(`void main(){ float r = vUv.y;
    float n = fbm(vec3(vUv.x * 40.0, uU * 4.0, 0.0));
    float band = smoothstep(0.0, 0.8, r) * smoothstep(1.0, 0.86, r);
    float a = band * (0.55 + 0.45 * n) * uA;
    gl_FragColor = vec4(mix(uCol, vec3(1.0), pow(band, 6.0) * 0.6) * a * 1.6, 1.0); }`);
  const uv = g.attributes.uv, pos = g.attributes.position;
  for (let i = 0; i < uv.count; i++) { const x = pos.getX(i), yy = pos.getY(i); uv.setXY(i, Math.atan2(yy, x) / TAU + 0.5, (Math.hypot(x, yy) - 0.5) / 0.5); }
  m.uniforms.uCol.value.copy(col);
  const mesh = new THREE.Mesh(g, m); mesh.rotation.x = -Math.PI / 2; mesh.position.set(center.x, y, center.z); mesh.frustumCulled = false;
  if (ground) mesh.renderOrder = 2;
  addFx(mesh, dur, (u) => {
    const r = r0 + (r1 - r0) * (1 - (1 - u) ** 2.2);
    // keep the band width constant in world units as it grows: inner radius = r - width
    const s = r; mesh.scale.set(s, s, 1);
    const inner = Math.max(0.0, (r - width) / r);
    if (Math.abs(mesh.userData.inner - inner) > 0.01 || mesh.userData.inner === undefined) {
      mesh.userData.inner = inner;
      for (let i = 0; i < pos.count; i++) { const a = Math.atan2(pos.getY(i), pos.getX(i)); const rr = uv.getY(i) > 0.5 ? 1 : inner; pos.setXY(i, Math.cos(a) * rr, Math.sin(a) * rr); }
      pos.needsUpdate = true;
    }
    m.uniforms.uU.value = u; m.uniforms.uA.value = (1 - u) ** 1.6;
  });
}
// rune circle on the ground: concentric rings, glyph ticks, slow rotation
function runeCircle(center, radius, dur, col) {
  const m = additive(`void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p), a = atan(p.y, p.x);
    float rot = a + uU * 1.2;
    float ring1 = smoothstep(0.012, 0.0, abs(r - 0.92)) + smoothstep(0.008, 0.0, abs(r - 0.84));
    float ring2 = smoothstep(0.01, 0.0, abs(r - 0.56)) + smoothstep(0.006, 0.0, abs(r - 0.5));
    float ticks = step(0.86, r) * step(r, 0.9) * step(0.55, fract(rot * 40.0 / 6.2832)) * step(0.4, h22(vec2(floor(rot * 40.0 / 6.2832), 1.0)).x);
    float glyph = step(0.6, r) * step(r, 0.78) * step(0.5, h22(floor(vec2(rot * 24.0 / 6.2832, r * 18.0))).x) * step(0.3, fract(r * 18.0)) * step(fract(rot * 24.0 / 6.2832), 0.65);
    float star = 0.0; for (int i = 0; i < 6; i++){ float th = float(i) * 1.0472 - uU * 0.6; vec2 d = vec2(cos(th), sin(th)); float t = dot(p, d); vec2 q = p - d * t; star += smoothstep(0.006, 0.0, abs(dot(q, vec2(-d.y, d.x)) - 0.0) ) * 0.0; }
    float tri = 0.0; for (int i = 0; i < 3; i++){ float th = float(i) * 2.0944 + uU * 0.6; vec2 n = vec2(cos(th), sin(th)); tri += smoothstep(0.008, 0.0, abs(dot(p, n) - 0.28)) * step(r, 0.56); }
    float v = ring1 + ring2 * 0.8 + ticks * 0.9 + glyph * 0.8 + tri * 0.7;
    float grow = smoothstep(0.0, 0.08, uU);
    float a2 = v * uA * step(r, 0.95 * grow + 0.05);
    gl_FragColor = vec4(mix(uCol, vec3(1.0, 0.85, 0.55), 0.25 * ring1) * a2 * 1.8, 1.0); }`);
  m.uniforms.uCol.value.copy(col);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), m);
  mesh.rotation.x = -Math.PI / 2; mesh.position.set(center.x, 0.004, center.z); mesh.renderOrder = 2;
  addFx(mesh, dur, (u) => { m.uniforms.uU.value = u * dur; m.uniforms.uA.value = Math.min(1, u * 12) * (1 - smooth(clamp((u - 0.55) / 0.45, 0, 1))); });
}
// radial ground cracks, glowing from inside then cooling from gold to dark
function cracks(center, radius, dur) {
  const m = additive(`void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p), a = atan(p.y, p.x);
    vec2 q = vec2(a * 3.0, log(r + 0.05) * 3.5);
    float c = 1.0 - smoothstep(0.0, 0.05, vborder(q * 1.4));
    float radial = 1.0 - smoothstep(0.0, 0.03, abs(fract(a * 9.0 / 6.2832 + fbm(vec3(r * 6.0, 0.0, 0.0)) * 0.6) - 0.5) * r * 2.0);
    float reach = step(r, 0.25 + 0.75 * smoothstep(0.0, 0.12, uU));
    float v = max(c * 0.8, radial * 0.6) * reach * smoothstep(1.0, 0.6, r);
    vec3 hot = mix(vec3(1.0, 0.75, 0.35), vec3(0.15, 0.95, 0.8), smoothstep(0.1, 0.6, uU));
    gl_FragColor = vec4(hot * v * uA * 1.6, 1.0); }`);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), m);
  mesh.rotation.x = -Math.PI / 2; mesh.position.set(center.x, 0.006, center.z); mesh.renderOrder = 3;
  addFx(mesh, dur, (u) => { m.uniforms.uU.value = u; m.uniforms.uA.value = Math.min(1, u * 20) * (1 - u) ** 1.3; });
}
// a fissure of light running along the ground from the slam to the obelisk
function fissure(from, to, dur) {
  const len = from.distanceTo(to);
  const m = additive(`void main(){ float x = vUv.x, y = vUv.y - 0.5;
    float wob = (fbm(vec3(x * 14.0, 0.0, 0.0)) - 0.5) * 0.5;
    float line = smoothstep(0.09, 0.0, abs(y - wob * 0.6));
    float head = smoothstep(uU + 0.02, uU - 0.05, x);
    float v = line * head * uA;
    gl_FragColor = vec4(mix(vec3(1.0, 0.8, 0.4), uCol, x) * v * 2.0, 1.0); }`);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.22), m);
  mesh.rotation.x = -Math.PI / 2; mesh.rotation.z = -Math.atan2(to.z - from.z, to.x - from.x);
  mesh.position.set((from.x + to.x) / 2, 0.007, (from.z + to.z) / 2); mesh.renderOrder = 3;
  addFx(mesh, dur, (u) => { m.uniforms.uU.value = Math.min(1, u * 3.2); m.uniforms.uA.value = 1 - smooth(clamp((u - 0.4) / 0.6, 0, 1)); });
}
// vertical column of light (struck obelisk)
function pillar(center, h, dur, col) {
  const m = additive(`void main(){ float y = vUv.y, x = abs(vUv.x - 0.5) * 2.0;
    float core = exp(-x * x * 18.0) + 0.35 * exp(-x * x * 3.0);
    float fall = pow(1.0 - y, 1.6);
    float flick = 0.75 + 0.25 * fbm(vec3(y * 6.0 - uU * 14.0, x * 2.0, 0.0));
    gl_FragColor = vec4(mix(uCol, vec3(1.0), core * 0.5) * core * fall * flick * uA * 0.9, 1.0); }`);
  m.uniforms.uCol.value.copy(col);
  const g = new THREE.CylinderGeometry(0.22, 0.32, h, 32, 1, true); g.translate(0, h / 2, 0);
  const mesh = new THREE.Mesh(g, m); mesh.position.copy(center);
  addFx(mesh, dur, (u) => { m.uniforms.uU.value = u * dur; m.uniforms.uA.value = Math.min(1, u * 14) * (1 - u) ** 2; mesh.scale.set(1 + u * 0.6, 1, 1 + u * 0.6); });
}
// impact light: a real point light so the stone, the floor and the character catch the flash
const lights = [];
function flashLight(pos, col, intensity, dur, dist = 4) {
  const l = new THREE.PointLight(col, intensity, dist, 2); l.position.copy(pos); scene.add(l); lights.push({ l, t: 0, dur, i0: intensity });
}
// debris: rock chips with gravity, floor bounce, friction and tumbling
const DEB = 90;
const debMesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.022, 0), stoneMaterial(false), DEB);
debMesh.castShadow = true; debMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); debMesh.frustumCulled = false; scene.add(debMesh);
const deb = Array.from({ length: DEB }, () => ({ p: V(0, -10, 0), v: V(), q: new THREE.Quaternion(), w: V(), s: 1, live: false }));
let debI = 0;
function debris(center, n, speed, up) {
  for (let k = 0; k < n; k++) {
    const d = deb[debI]; debI = (debI + 1) % DEB;
    const a = Math.random() * TAU, sp = speed * (0.35 + Math.random() * 0.8);
    d.p.set(center.x + Math.cos(a) * 0.08, center.y + 0.02, center.z + Math.sin(a) * 0.08);
    d.v.set(Math.cos(a) * sp, up * (0.5 + Math.random()), Math.sin(a) * sp);
    d.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(30); d.s = 0.5 + Math.random() * 1.4; d.live = true;
  }
}
// shatter: the obelisk breaks into blocks that keep its silhouette at t=0
const FR = 40;
const fragMat = stoneMaterial(true);
const frMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), fragMat, FR);
frMesh.castShadow = true; frMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); frMesh.visible = false; scene.add(frMesh);
const frag = [];
for (let i = 0; i < FR; i++) {
  const level = Math.floor(i / 4), col = i % 4;
  const y = 0.2 + level * 0.088, w = 0.155 - level * 0.005;
  const ox = (col % 2 ? 1 : -1) * w * 0.25, oz = (col < 2 ? 1 : -1) * w * 0.25;
  frag.push({ p0: V(ox, y, oz), p: V(), v: V(), q: new THREE.Quaternion(), w: V(), s: V(w * 0.5, 0.085, w * 0.5).multiplyScalar(0.98 + Math.random() * 0.08) });
}
let shattered = false;
function shatter(dirZ) {
  shattered = true; obelisk.visible = false; frMesh.visible = true; OU.uCut.value = 0;
  for (const f of frag) {
    f.p.copy(f.p0).add(OB);
    const out = V(f.p0.x, 0, f.p0.z).normalize();
    const sp = 1.2 + Math.random() * 2.0;
    f.v.set(out.x * sp, 1.2 + f.p0.y * 2.2 + Math.random() * 1.2, out.z * sp + dirZ * (0.4 + Math.random() * 0.8));
    f.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(14);
    f.q.identity();
  }
}
// Nhật Thực: a black disc with a corona, streamers and the "diamond ring" flare of a total eclipse
const ORB = V(0, 1.42, 1.6);
const eclipse = (() => {
  const grp = new THREE.Group(); grp.position.copy(ORB); grp.visible = false; scene.add(grp);
  const disc = new THREE.Mesh(new THREE.SphereGeometry(0.2, 48, 24), new THREE.MeshBasicMaterial({ color: 0x000000, fog: false })); grp.add(disc);
  const coronaMat = additive(`void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p), a = atan(p.y, p.x);
    float R = 0.2 / 0.9;  // disc radius in this plane's units
    float rr = max(r - R, 0.0);
    float streamers = 0.55 + 0.45 * fbm(vec3(a * 3.0, rr * 4.0 - uU * 0.6, uU * 0.2));
    float corona = exp(-rr * 7.0) * streamers * step(R * 0.98, r);
    float inner = exp(-rr * 40.0) * step(R * 0.98, r);
    // diamond ring: one bright bead on the rim with a cross flare
    vec2 bead = vec2(cos(0.7), sin(0.7)) * R;
    float db = length(p - bead);
    float diamond = exp(-db * 60.0) * 3.0 + exp(-abs((p - bead).y) * 220.0) * exp(-abs((p - bead).x) * 6.0) * 0.8 + exp(-abs((p - bead).x) * 220.0) * exp(-abs((p - bead).y) * 6.0) * 0.8;
    vec3 col = mix(vec3(1.0, 0.78, 0.45), vec3(0.75, 0.95, 1.0), smoothstep(0.0, 0.5, rr)) * corona * 0.9 + vec3(1.0, 0.95, 0.85) * inner * 1.2;
    col += vec3(1.0, 0.97, 0.9) * diamond * uCol.r;
    gl_FragColor = vec4(col * uA, 1.0); }`, { uCol: { value: new THREE.Color(0, 0, 0) } });
  const corona = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.8), coronaMat); grp.add(corona);
  // radial burst rays for the break
  const rayMat = additive(`void main(){ float x = abs(vUv.x - 0.5) * 2.0; float y = vUv.y;
    float v = exp(-x * x * 30.0) * pow(1.0 - y, 1.3) * smoothstep(0.0, 0.05, y);
    gl_FragColor = vec4(mix(vec3(1.0, 0.8, 0.45), vec3(0.4, 1.0, 0.9), y) * v * uA * 2.0, 1.0); }`);
  const rays = new THREE.Group(); grp.add(rays);
  for (let i = 0; i < 22; i++) {
    const g = new THREE.PlaneGeometry(0.06, 1); g.translate(0, 0.5, 0);
    const m = new THREE.Mesh(g, rayMat); m.rotation.z = (i / 22) * TAU + Math.random() * 0.2; m.scale.y = 0.6 + Math.random() * 0.9; m.userData.len = m.scale.y; rays.add(m);
  }
  rays.visible = false;
  return { grp, disc, corona, coronaMat, rays, rayMat, light: null };
})();

// ---------------------------------------------------------------- post: grade + vignette + impact aberration
const composer = new EffectComposer(renderer);
const camera = new THREE.PerspectiveCamera(35, 1, 0.02, 60);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.4, 0.82); composer.addPass(bloom);
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uAb: { value: 0 }, uVig: { value: 1 }, uDark: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  // runs before tone mapping (linear HDR): radial chromatic split on impacts, soft vignette, a cool shadow tint
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uAb, uVig, uDark; varying vec2 vUv;
    void main(){ vec2 c = vUv - 0.5; float d = dot(c, c);
      vec2 o = c * uAb * 0.012;
      vec3 col = vec3(texture2D(tDiffuse, vUv + o).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - o).b);
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(col, col * vec3(0.86, 0.95, 1.08), smoothstep(0.3, 0.0, lum) * 0.6);
      col *= 1.0 - uVig * smoothstep(0.08, 0.55, d) * 0.55;
      col *= 1.0 - uDark * 0.35;
      gl_FragColor = vec4(col, 1.0); }`,
});
composer.addPass(grade);
composer.addPass(new OutputPass());

// ---------------------------------------------------------------- camera
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.target.set(0, 0.45, 0.9); camera.position.set(1.9, 0.75, 2.9);
controls.minDistance = 0.8; controls.maxDistance = 7; controls.maxPolarAngle = Math.PI * 0.49;
const lerp3 = (a, b, u) => V(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u);
// shots: [from τ, to τ, camera path, look path]; cuts between them, slow drift inside each
const rz = () => (rig ? rig.root.position.z : 0);
const SHOTS = [
  // I: three-quarter side, both fighters in frame
  [0, 1.5, (u) => lerp3([3.05, 0.8, 0.15], [2.8, 0.74, 0.35], smooth(u)), () => V(0, 0.55, 0.5)],
  // II: slow orbit round the spin
  [1.5, 2.55, (u) => { const a = 1.05 - 0.75 * smooth(u); return V(Math.sin(a) * 2.5, 0.85 - 0.15 * u, 0.85 + Math.cos(a) * 2.5); }, () => V(0, 0.5, 0.95)],
  // III: wide profile for the leap; the aim follows the body up and down
  [2.55, 3.9, (u) => lerp3([-3.35, 0.5, 0.75], [-3.1, 0.5, 1.0], smooth(u)), (u, t) => V(0, 0.62 + rootY(t) * 0.75, 1.05)],
  // IV: low angle from the side: the warden left, the eclipse forming over the obelisk
  [3.9, 5.12, (u) => lerp3([2.95, 0.3, -0.3], [2.7, 0.26, -0.1], smooth(u)), () => V(0, 0.9, 1.0)],
  // V: tracking side camera for the dash, on the open side so the obelisk does not hide him
  [5.12, 5.56, () => V(2.7, 0.55, rz() - 0.1), () => V(0.2, 0.55, rz() + 0.35)],
  // VI: front-left wide: the warden right of frame, the obelisk bursting behind on the left
  [5.56, 7.05, (u) => lerp3([-1.45, 0.55, 4.55], [-1.25, 0.52, 4.3], smooth(u)), () => V(0.1, 0.62, 2.0)],
  // VII: close on the warden as the blade is lowered
  [7.05, 99, (u) => lerp3([1.35, 0.7, 3.95], [1.15, 0.68, 3.7], smooth(clamp(u * 0.8, 0, 1))), () => V(0.36, 0.58, 2.45)],
];
let trauma = 0; const shakeSeed = Math.random() * 100;
const nz = (x) => Math.sin(x * 1.7) * 0.5 + Math.sin(x * 3.1 + 1.3) * 0.3 + Math.sin(x * 7.3 + 2.1) * 0.2;

// ---------------------------------------------------------------- audio
const SFX = ['music', 'wind', 'whoosh1', 'crescent', 'impact1', 'spin', 'impact2', 'leap', 'slam', 'crack', 'charge', 'dash', 'cut', 'shatter', 'sheathe'];
let actx = null; const bufs = {}; let soundOn = true;
const eventLog = []; // for the offline video mux: [name, real seconds]
async function initAudio() {
  if (actx || REC) return;
  actx = new (window.AudioContext || window.webkitAudioContext)();
  await Promise.all(SFX.map(async (n) => { try { const r = await fetch(`sfx/${n}.mp3`); if (r.ok) bufs[n] = await actx.decodeAudioData(await r.arrayBuffer()); } catch {} }));
  // night wind under everything, looped
  if (bufs.wind) { const w = actx.createBufferSource(); w.buffer = bufs.wind; w.loop = true; windGain = actx.createGain(); windGain.gain.value = soundOn ? 0.35 : 0; w.connect(windGain).connect(actx.destination); w.start(); }
  if (playing && bufs.music) sfx('music');
}
let windGain = null, musicSrc = null;
function sfx(name, gain = 1) {
  eventLog.push([name, realT, gain]);
  if (!actx || !soundOn || !bufs[name]) return;
  const s = actx.createBufferSource(); s.buffer = bufs[name];
  if (name === 'music') { if (musicSrc) try { musicSrc.stop(); } catch {} musicSrc = s; gain *= 0.55; }
  else if (slowMo || timeScale < 0.9) s.playbackRate.value = 0.85;
  const g = actx.createGain(); g.gain.value = gain; s.connect(g).connect(actx.destination); s.start();
}

// ---------------------------------------------------------------- HUD
const skillEl = $('#skill'), comboEl = $('#combo'), finalEl = $('#final'), flashEl = $('#flash');
const SKILLS = [
  ['Đòn I', 'Nguyệt Trảm', 'Chém hất từ dưới lên, phóng một vầng trăng khuyết.'],
  ['Đòn II', 'Toàn Phong', 'Xoay tròn một vòng, lưỡi gió quét ra mọi hướng.'],
  ['Đòn III', 'Thiên Lạc', 'Lộn người trên không, cắm đao xuống đất.'],
  ['Đòn IV · Kết', 'Nhật Thực', 'Gọi vầng nhật thực rồi chém xuyên qua nó.'],
];
function showSkill(i) {
  const [s, n, d] = SKILLS[i]; skillEl.querySelector('.step').textContent = s; skillEl.querySelector('.name').textContent = n; skillEl.querySelector('.desc').textContent = d;
  skillEl.classList.remove('on'); void skillEl.offsetWidth; skillEl.classList.add('on');
}
let hits = 0;
function hit(n) {
  hits = n; const el = comboEl.querySelector('.n'); el.textContent = n; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
  comboEl.classList.add('on'); comboEl.querySelector('.meter i').style.width = (n / 4 * 100) + '%';
}
function flash(a) { flashEl.style.transition = 'none'; flashEl.style.opacity = a; requestAnimationFrame(() => { flashEl.style.transition = 'opacity .35s'; flashEl.style.opacity = 0; }); }

// ---------------------------------------------------------------- the combo timeline
const TEAL = new THREE.Color(0.16, 1.0, 0.85), GOLD = new THREE.Color(1.0, 0.72, 0.35), WHITE = new THREE.Color(1, 1, 1);
let tau = -1, playing = false, freeze = 0, slowMo = false, timeScale = 1, realT = 0;
const obHit = (k, push) => { OU.uHit.value = 1; OU.uCrack.value = Math.min(1, OU.uCrack.value + k); obVel.z += push; };
function rootWorld() { return rig.root.position.clone().add(V(0, 0, 0)); }
function swordW(local) { return rig.bones.hand_L.localToWorld(local.clone()); }
const EVENTS = [
  [0.95, () => showSkill(0)],
  [1.1, () => sfx('whoosh1')],
  [1.2, () => { const from = swordW(V(0, -0.25, 0)); from.y = 0.62; crescent(from, V(0, 0.62, OB.z - 0.05), -0.55); sfx('crescent'); }],
  [1.43, () => { freeze = 0.07; trauma = Math.min(1, trauma + 0.45); obHit(0.18, 0.6); sfx('impact1'); hit(1);
    const p = V(0, 0.62, OB.z - 0.16); flashLight(p, 0x7ff5e0, 9, 0.35);
    for (let i = 0; i < 70; i++) { const a = Math.random() * TAU, b = (Math.random() - 0.3) * 1.6; sparks.emit([p.x, p.y, p.z], [Math.cos(a) * 1.6 * Math.random(), Math.sin(b) * 2.0, -Math.random() * 1.8], 0.4 + Math.random() * 0.5, Math.random() < 0.6 ? [1, 0.85, 0.55] : [0.4, 1, 0.9], 0.6 + Math.random()); } }],
  [1.75, () => showSkill(1)],
  [1.88, () => sfx('spin')],
  [1.98, () => { const c = rootWorld(); ring(c, 0.5, 0.25, 1.75, 0.42, TEAL, 0.16, false); ring(c, 0.012, 0.2, 1.3, 0.6, new THREE.Color(0.1, 0.13, 0.14), 0.3, true);
    for (let i = 0; i < 60; i++) { const a = Math.random() * TAU, s = 0.8 + Math.random() * 1.2; dust.emit([c.x + Math.cos(a) * 0.25, 0.04, c.z + Math.sin(a) * 0.25], [Math.cos(a) * s, 0.08 + Math.random() * 0.15, Math.sin(a) * s], 1.0 + Math.random() * 0.8, [0.36, 0.36, 0.38], 0.8 + Math.random()); } }],
  [2.26, () => { freeze = 0.06; trauma = Math.min(1, trauma + 0.4); obHit(0.2, 0.5); sfx('impact2'); hit(2);
    const p = V(0, 0.5, OB.z - 0.15); flashLight(p, 0x7ff5e0, 8, 0.3);
    for (let i = 0; i < 60; i++) { const a = Math.random() * TAU; sparks.emit([p.x + (Math.random() - 0.5) * 0.2, p.y, p.z], [Math.cos(a) * 1.4, Math.random() * 1.4, -Math.random() * 1.2], 0.4 + Math.random() * 0.4, [0.5, 1, 0.9], 0.7); } }],
  [2.62, () => showSkill(2)],
  [2.8, () => { sfx('leap'); const c = rootWorld(); for (let i = 0; i < 26; i++) { const a = Math.random() * TAU; dust.emit([c.x, 0.03, c.z], [Math.cos(a) * 0.6, 0.15, Math.sin(a) * 0.6], 0.9, [0.35, 0.35, 0.37], 0.7); } }],
  [3.45, () => { const tip = swordW(SW_TIP); const c = V(tip.x, 0, tip.z);
    freeze = 0.1; trauma = 1; sfx('slam'); flash(0.12); grade.uniforms.uAb.value = 1.6;
    ring(c, 0.01, 0.15, 2.4, 0.75, new THREE.Color(0.3, 0.5, 0.55), 0.24, true); ring(c, 0.35, 0.1, 1.6, 0.45, GOLD, 0.06, false);
    runeCircle(c, 0.8, 1.9, TEAL); cracks(c, 0.75, 2.2); debris(c, 70, 1.6, 2.2); flashLight(V(c.x, 0.25, c.z), 0xffc070, 4, 0.28, 2.5);
    for (let i = 0; i < 120; i++) { const a = Math.random() * TAU, s = 0.5 + Math.random() * 1.6; dust.emit([c.x + Math.cos(a) * 0.1, 0.05, c.z + Math.sin(a) * 0.1], [Math.cos(a) * s, 0.2 + Math.random() * 0.5, Math.sin(a) * s], 1.2 + Math.random(), [0.34, 0.33, 0.33], 1.0 + Math.random() * 1.2); }
    for (let i = 0; i < 90; i++) { const a = Math.random() * TAU, s = 1 + Math.random() * 2.5; sparks.emit([c.x, 0.05, c.z], [Math.cos(a) * s, 1 + Math.random() * 2.5, Math.sin(a) * s], 0.5 + Math.random() * 0.6, Math.random() < 0.7 ? [1, 0.75, 0.4] : [0.4, 1, 0.9], 0.7 + Math.random()); }
    fissure(c, V(OB.x, 0, OB.z - 0.12), 0.9); }],
  [3.62, () => { freeze = 0.05; trauma = Math.min(1, trauma + 0.35); obHit(0.3, 0.3); hit(3); sfx('crack'); pillar(V(OB.x, 0.02, OB.z), 2.6, 0.7, TEAL); flashLight(V(OB.x, 0.6, OB.z), 0x7ff5e0, 10, 0.5); }],
  [4.2, () => showSkill(3)],
  [4.3, () => { sfx('charge'); eclipse.grp.visible = true; }],
  [5.12, () => sfx('dash')],
  [5.19, () => { freeze = 0.12; trauma = Math.min(1, trauma + 0.6); obHit(0.35, 0.2); sfx('cut'); hit(4); flash(0.08); grade.uniforms.uAb.value = 1.8;
    const p = V(0, 0.6, OB.z); flashLight(p, 0xfff1dc, 5, 0.16);
    OU.uCut.value = 1;
    for (let i = 0; i < 100; i++) { const a = Math.random() * TAU; sparks.emit([p.x, p.y + (Math.random() - 0.5) * 0.3, p.z], [Math.cos(a) * 2.5, (Math.random() - 0.2) * 2.5, Math.sin(a) * 2.5], 0.4 + Math.random() * 0.6, [1, 0.9, 0.7], 0.7 + Math.random()); } }],
  [5.6, () => { shatter(0.9); sfx('shatter'); trauma = 1; flash(0.25); grade.uniforms.uAb.value = 2.5; eclipseBurst = 0.0001;
    flashLight(V(0, 1.0, OB.z), 0xffd8a0, 10, 0.4, 6);
    for (let i = 0; i < 200; i++) { const a = Math.random() * TAU, b = Math.acos(Math.random() * 2 - 1), s = 1.5 + Math.random() * 3; glow.emit([ORB.x, ORB.y, ORB.z], [Math.sin(b) * Math.cos(a) * s, Math.cos(b) * s, Math.sin(b) * Math.sin(a) * s], 0.6 + Math.random() * 0.9, Math.random() < 0.5 ? [1, 0.8, 0.5] : [0.4, 1, 0.9], 0.5 + Math.random() * 0.8); }
    debris(V(OB.x, 0.4, OB.z), 60, 2.2, 2.5); }],
  [6.05, () => { finalEl.classList.add('on'); skillEl.classList.remove('on'); }],
  [7.0, () => sfx('sheathe')],
  [7.6, () => { finalEl.classList.remove('on'); skillEl.classList.remove('on'); }],
];
const SLOW = [[5.15, 5.3, 0.45], [5.6, 6.25, 0.35]];
let evI = 0, eclipseBurst = 0;

function startCombo() {
  if (!rig) return;
  initAudio();
  tau = 0; playing = true; evI = 0; hits = 0; freeze = 0; eclipseBurst = 0; realT = 0; eventLog.length = 0;
  OU.uCrack.value = 0; OU.uHit.value = 0; OU.uCut.value = 0; obelisk.visible = true; frMesh.visible = false; shattered = false; obOff.set(0, 0, 0); obVel.set(0, 0, 0);
  eclipse.grp.visible = false; eclipse.rays.visible = false; trail.hist.length = 0;
  comboEl.classList.remove('on'); finalEl.classList.remove('on'); skillEl.classList.remove('on'); comboEl.querySelector('.n').textContent = '0'; comboEl.querySelector('.meter i').style.width = '0';
  document.body.classList.add('cine'); controls.enabled = false;
  sfx('music');
  for (const c of cape) { c.a = c.v = c.s = c.sv = 0; }
}
function endCombo() {
  playing = false; document.body.classList.remove('cine'); controls.enabled = true;
  controls.target.set(0, 0.5, 2.1); camera.position.set(1.6, 0.9, 4.3); comboEl.classList.remove('on');
}

// ---------------------------------------------------------------- pose solve (per frame)
const Q = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));
let prevTip = null;
function pose(t, dt) {
  const B = rig.bones;
  for (const b of Object.values(B)) { b.position.copy(b.userData.rest); b.quaternion.identity(); }
  // root: travel, ballistic height, spin, somersault about the centre of mass (0.42 m up)
  const z = tr.rootZ(t)[0], y = rootY(t), yaw = tr.rootYaw(t)[0], pitch = tr.rootPitch(t)[0];
  const qr = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
  const piv = V(0, 0.42, 0), pivR = piv.clone().applyQuaternion(qr);
  B.root.position.set(0, -0.614, 0).add(V(tr.rootX(t)[0], y, z)).add(piv).sub(pivR);
  B.root.quaternion.copy(qr);
  // the root bone's parent is the model (offset 0.614 up), so world = root.position + (0, 0.614, 0)
  // hips and spine
  const ho = tr.hipsOff(t), hr = tr.hipsRot(t), ch = tr.chest(t);
  B.hips.position.add(V(...ho));
  const breath = Math.sin(realT * 2.4) * 0.025;
  B.hips.quaternion.copy(Q(hr[0], hr[1], hr[2]));
  B.spine.quaternion.copy(Q(ch[0] * 0.4, ch[1] * 0.4, ch[2] * 0.4));
  B.chest.quaternion.copy(Q(ch[0] * 0.6 + breath, ch[1] * 0.6, ch[2] * 0.6));
  rig.model.updateMatrixWorld(true);
  // head: look at the obelisk (or the eclipse once it forms), clamped, blended by the look weight
  {
    const target = t > 4.3 && t < 5.15 ? ORB : V(OB.x, 0.6, OB.z);
    const hp = B.head.getWorldPosition(V());
    const dirW = target.clone().sub(hp).normalize();
    const parentQ = B.neck.getWorldQuaternion(new THREE.Quaternion());
    const dl = dirW.clone().applyQuaternion(parentQ.clone().invert());
    const yawH = clamp(Math.atan2(dl.x, dl.z), -0.75, 0.75), pitchH = clamp(-Math.asin(clamp(dl.y, -1, 1)), -0.5, 0.45);
    const w = tr.look(t)[0];
    B.neck.quaternion.copy(Q(pitchH * 0.3 * w, yawH * 0.35 * w, 0));
    B.head.quaternion.copy(Q(pitchH * 0.7 * w, yawH * 0.65 * w, 0));
    B.neck.updateMatrixWorld(true);
  }
  const rootM = B.root.matrixWorld;
  const toW = (v) => V(v[0], v[1] - 0.614 + 0.614, v[2]).applyMatrix4(rootM); // root-space (ground-up) → world
  // the root bone origin sits on the ground (model y -0.614 + 0.614 offset), so root-space ground-up = local
  // legs: planted world targets, blended to a tuck while airborne; knees point along the facing
  const air = tr.air(t)[0];
  const fwd = V(0, 0, 1).applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw + hr[1], 0)));
  for (const [side, tk, tuck] of [['L', tr.footL, TUCK_L], ['R', tr.footR, TUCK_R]]) {
    const w = V(...tk(t)), tu = tuck.clone().applyMatrix4(rootM);
    const target = w.lerp(tu, air);
    const thigh = B['thigh_' + side], shin = B['shin_' + side], foot = B['foot_' + side];
    const hipW = thigh.getWorldPosition(V());
    const pole = hipW.clone().add(target).multiplyScalar(0.5).add(fwd.clone().multiplyScalar(0.5));
    twoBone(thigh, shin, foot, target, pole);
    // foot stays level with the ground (flat sole), yawed with the body
    foot.quaternion.copy(foot.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(air * 0.6, yaw + hr[1] * 0.5, 0))));
    foot.updateMatrixWorld(true);
  }
  // sword arm: hand on its path, blade along its direction, edge leading the motion
  {
    const hand = toW(tr.hand(t)), dir = V(...tr.dir(t)).transformDirection(rootM);
    const sh = B.upperarm_L.getWorldPosition(V());
    const pole = sh.clone().add(V(0.35, -0.3, -0.3).transformDirection(rootM).multiplyScalar(0.4));
    twoBone(B.upperarm_L, B.forearm_L, B.hand_L, hand, pole);
    const h2 = toW(tr.hand(t + 0.012)), d2 = V(...tr.dir(t + 0.012)).transformDirection(rootM);
    const tipNow = hand.clone().add(dir.clone().normalize().multiplyScalar(0.4)), tipNext = h2.clone().add(d2.normalize().multiplyScalar(0.4));
    const vel = tipNext.sub(tipNow);
    const edgeDefault = V(1, 0, 0).transformDirection(rootM);
    const sp = clamp(vel.length() / 0.012 / 2.0, 0, 1);
    const edge = edgeDefault.lerp(vel.normalize(), sp);
    orientHand(B.hand_L, dir, edge);
  }
  {
    const hand = toW(tr.handR(t));
    const sh = B.upperarm_R.getWorldPosition(V());
    const pole = sh.clone().add(V(-0.35, -0.3, -0.25).transformDirection(rootM).multiplyScalar(0.4));
    twoBone(B.upperarm_R, B.forearm_R, B.hand_R, hand, pole);
  }
  // cape: spring chain driven by the body's velocity, fall speed and spin
  const rp = B.root.getWorldPosition(V());
  if (dt > 0) {
    const vel = rp.clone().sub(prevRoot).divideScalar(dt);
    rootVel.lerp(vel, 0.5);
    yawRate = (yaw - prevYaw) / dt;
  }
  prevRoot.copy(rp); prevYaw = yaw;
  const vLocal = rootVel.clone().applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw + hr[1], 0)).invert());
  const lift = clamp(vLocal.z * 0.28 - rootVel.y * 0.16 + Math.abs(yawRate) * 0.05, -0.25, 1.35);
  const sway = clamp(-vLocal.x * 0.3, -0.5, 0.5);
  if (dt > 0) cape.forEach((c, i) => {
    // critically-under-damped spring (ζ ≈ 0.35): cloth overshoots a little and settles
    const k = [70, 95, 120][i], damp = [6, 7, 8][i];
    const target = lift * [0.6, 0.35, 0.25][i] + (i ? cape[i - 1].a * 0.25 : 0) + 0.03 * Math.sin(realT * 1.3 + i);
    c.v += (k * (target - c.a) - damp * c.v) * dt; c.a += c.v * dt;
    c.sv += (k * (sway * [0.5, 0.3, 0.2][i] - c.s) - damp * c.sv) * dt; c.s += c.sv * dt;
  });
  cape.forEach((c, i) => { B['cape' + (i + 1)].quaternion.copy(Q(c.a, 0, c.s)); });
  rig.model.updateMatrixWorld(true);
}

// ---------------------------------------------------------------- frame
function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h, false); composer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
  const sc = h * renderer.getPixelRatio() * 0.5; for (const p of PARTS) p.mat.uniforms.uScale.value = sc;
}
new ResizeObserver(resize).observe(stage);
const clock = new THREE.Clock();
const _tmp = V();
function frame(rdt) {
  realT += rdt;
  // time: hit-stop freezes combo time, slow-motion segments scale it
  let dt = 0;
  if (playing) {
    if (freeze > 0) { freeze -= rdt; dt = 0; }
    else {
      timeScale = slowMo ? 0.5 : 1;
      for (const [a, b, s] of SLOW) if (tau >= a && tau < b) timeScale *= s;
      dt = rdt * timeScale; tau += dt;
    }
    while (evI < EVENTS.length && tau >= EVENTS[evI][0]) { EVENTS[evI][1](); evI++; }
    if (tau >= END) endCombo();
  } else { dt = rdt; }
  const t = playing ? tau : 0;
  OU.uTime.value = realT;
  if (rig) {
    pose(playing ? t : 0, dt);
    // trail: on during the fast parts of each swing
    const active = playing && ((t > 1.08 && t < 1.34) || (t > 1.86 && t < 2.24) || (t > 2.84 && t < 3.47) || (t > 5.1 && t < 5.36));
    const root = swordW(SW_ROOT), tip = swordW(SW_TIP);
    updateTrail(t, root, tip, active);
    const col = t > 5 ? GOLD : TEAL; trail.mat.uniforms.uCol.value.copy(col);
    // sparks drip off the tip while the blade drags or is charged
    if (playing && t > 4.4 && t < 5.1 && Math.random() < 0.6) glow.emit([tip.x, tip.y, tip.z], [(Math.random() - 0.5) * 0.2, 0.3 + Math.random() * 0.3, (Math.random() - 0.5) * 0.2], 0.8, [1, 0.8, 0.5], 0.5);
    if (playing && t > 3.45 && t < 3.85 && Math.random() < 0.5) sparks.emit([tip.x, 0.02, tip.z], [(Math.random() - 0.5) * 0.8, 0.6 + Math.random(), (Math.random() - 0.5) * 0.8], 0.4, [1, 0.7, 0.35], 0.5);
  }
  // obelisk: hit glow decays, a stiff spring returns its sway
  OU.uHit.value = Math.max(0, OU.uHit.value - rdt * 4);
  obVel.addScaledVector(obOff, -260 * dt).multiplyScalar(Math.exp(-9 * dt)); obOff.addScaledVector(obVel, dt);
  obelisk.position.copy(obRest).add(V(0, 0, obOff.z * 0.06)); obelisk.rotation.x = obOff.z * 0.12;
  if (OU.uCut.value > 0 && playing && !shattered) OU.uCut.value = 0.75 + 0.25 * Math.sin(realT * 40);
  // eclipse: grows 4.3 → 5.0, pulls light in, dims the world; bursts at the shatter
  let dark = 0;
  if (playing && eclipse.grp.visible) {
    const g = clamp((t - 4.3) / 0.7, 0, 1);
    const s = smooth(g) * (eclipseBurst ? Math.max(0, 1 - eclipseBurst * 6) : 1);
    eclipse.disc.scale.setScalar(Math.max(0.001, s)); eclipse.corona.scale.setScalar(Math.max(0.001, s * (1 + (eclipseBurst ? eclipseBurst * 3 : 0))));
    eclipse.coronaMat.uniforms.uU.value = realT; eclipse.coronaMat.uniforms.uA.value = smooth(g) * (eclipseBurst ? Math.max(0, 1 - eclipseBurst * 1.6) : 1) * (1 + (eclipseBurst ? 2 * Math.exp(-eclipseBurst * 10) : 0));
    eclipse.coronaMat.uniforms.uCol.value.r = clamp((t - 4.85) / 0.2, 0, 1) * (t < 5.6 ? 1 : 0); // diamond ring flashes just before the cut
    eclipse.corona.quaternion.copy(camera.quaternion);
    dark = smooth(g) * (eclipseBurst ? Math.max(0, 1 - eclipseBurst * 1.2) : 1);
    OU.uCharge.value = dark;
    sucked.attract = ORB;
    if (t < 5.12 && Math.random() < 0.9) for (let i = 0; i < 3; i++) { const a = Math.random() * TAU, b = Math.acos(Math.random() * 2 - 1), r = 0.9 + Math.random() * 0.5;
      sucked.emit([ORB.x + Math.sin(b) * Math.cos(a) * r, ORB.y + Math.cos(b) * r, ORB.z + Math.sin(b) * Math.sin(a) * r], [0, 0, 0], 0.7, Math.random() < 0.5 ? [1, 0.75, 0.4] : [0.35, 1, 0.9], 0.6); }
    if (eclipseBurst) {
      eclipseBurst += dt; eclipse.rays.visible = true;
      const u = clamp(eclipseBurst / 0.9, 0, 1);
      eclipse.rays.quaternion.copy(camera.quaternion);
      eclipse.rays.children.forEach(r => r.scale.set(1, r.userData.len * (0.2 + 2.6 * (1 - (1 - u) ** 3)), 1));
      eclipse.rayMat.uniforms.uA.value = (1 - u) ** 1.5;
      if (u >= 1) { eclipse.grp.visible = false; }
    }
    if (!eclipse.light) { eclipse.light = new THREE.PointLight(0xffd7a0, 0, 5, 2); eclipse.light.position.copy(ORB); scene.add(eclipse.light); }
    eclipse.light.intensity = 2.5 * smooth(g) * (eclipseBurst ? Math.max(0, 1 - eclipseBurst * 2) : 1);
  } else { OU.uCharge.value = 0; if (eclipse.light) eclipse.light.intensity = 0; }
  key.intensity = LIGHT0.key * (1 - dark * 0.75); fill.intensity = LIGHT0.fill * (1 - dark * 0.5); scene.environmentIntensity = LIGHT0.env * (1 - dark * 0.6);
  grade.uniforms.uDark.value = dark;
  // effects, particles, debris, fragments
  for (let i = fx.length - 1; i >= 0; i--) { const f = fx[i]; f.t += dt; const u = Math.min(1, f.t / f.dur); f.update(u, dt); if (u >= 1) { scene.remove(f.mesh); f.mesh.geometry.dispose(); fx.splice(i, 1); } }
  for (let i = lights.length - 1; i >= 0; i--) { const L = lights[i]; L.t += dt; const u = L.t / L.dur; L.l.intensity = L.i0 * Math.max(0, 1 - u) ** 2; if (u >= 1) { scene.remove(L.l); lights.splice(i, 1); } }
  for (const p of PARTS) p.update(dt);
  const m4 = new THREE.Matrix4();
  deb.forEach((d, i) => {
    if (d.live) {
      d.v.y -= 9.8 * dt; d.p.addScaledVector(d.v, dt);
      if (d.p.y < 0.02 * d.s) { d.p.y = 0.02 * d.s; d.v.y *= -0.32; d.v.x *= 0.7; d.v.z *= 0.7; d.w.multiplyScalar(0.7); if (Math.abs(d.v.y) < 0.1) d.v.y = 0; }
      d.q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(d.w.x * dt, d.w.y * dt, d.w.z * dt)));
    }
    debMesh.setMatrixAt(i, m4.compose(d.p, d.q, V(d.s, d.s, d.s)));
  });
  debMesh.instanceMatrix.needsUpdate = true;
  if (shattered) {
    frag.forEach((f, i) => {
      f.v.y -= 9.8 * dt; f.p.addScaledVector(f.v, dt);
      const hh = f.s.y * 0.5;
      if (f.p.y < hh) { f.p.y = hh; f.v.y *= -0.25; f.v.x *= 0.6; f.v.z *= 0.6; f.w.multiplyScalar(0.6); }
      f.q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(f.w.x * dt, f.w.y * dt, f.w.z * dt)));
      frMesh.setMatrixAt(i, m4.compose(f.p, f.q, f.s));
    });
    frMesh.instanceMatrix.needsUpdate = true;
  }
  grade.uniforms.uAb.value = Math.max(0, grade.uniforms.uAb.value - rdt * 5);
  // camera: scripted shots during the combo (with trauma shake), orbit otherwise
  if (playing) {
    const s = SHOTS.find(s => t >= s[0] && t < s[1]) || SHOTS[SHOTS.length - 1];
    const u = clamp((t - s[0]) / (s[1] - s[0]), 0, 1);
    camera.position.copy(s[2](u, t)); camera.lookAt(s[3](u, t));
    trauma = Math.max(0, trauma - rdt * 1.6);
    const k = trauma * trauma, T = realT * 24 + shakeSeed;
    camera.position.add(V(nz(T) * 0.035 * k, nz(T + 31) * 0.03 * k, 0).applyQuaternion(camera.quaternion));
    camera.rotateZ(nz(T + 77) * 0.02 * k);
    camera.fov = 35 + (t > 5.12 && t < 5.4 ? 6 : 0); camera.updateProjectionMatrix();
  } else { controls.update(); if (camera.fov !== 35) { camera.fov = 35; camera.updateProjectionMatrix(); } }
  composer.render();
}

// ---------------------------------------------------------------- start
$('#play').addEventListener('click', startCombo);
addEventListener('keydown', (e) => { if ((e.code === 'Space' || e.code === 'KeyJ') && !/INPUT/.test(document.activeElement?.tagName)) { e.preventDefault(); startCombo(); } });
const slowBtn = $('#slow'); slowBtn.addEventListener('click', () => { slowMo = !slowMo; slowBtn.setAttribute('aria-pressed', slowMo); });
const soundBtn = $('#sound'); soundBtn.addEventListener('click', () => { soundOn = !soundOn; soundBtn.setAttribute('aria-pressed', soundOn);
  if (windGain) windGain.gain.value = soundOn ? 0.35 : 0; if (!soundOn && musicSrc) try { musicSrc.stop(); } catch {} });
await loadCharacter().catch(e => { msg.textContent = 'Lỗi tải nhân vật: ' + e.message; });
resize();
if (REC) {
  // offline capture: the page advances only when the recorder asks, at a fixed step
  window.__dbg = { scene, composer, renderer, camera, grade, bloom, rig: () => rig, tr, pose };
  // CSS transitions/animations of the HUD advance on the recorder's clock too, not the wall clock
  const cssStep = (dt) => { for (const an of document.getAnimations()) { if (!an.__rec) { an.__rec = true; an.pause(); an.currentTime = 0; } else an.currentTime = (an.currentTime || 0) + dt * 1000; } };
  window.__rec = { start: () => { startCombo(); }, step: (dt) => { frame(dt); cssStep(dt); }, settle: () => cssStep(0), state: () => ({ tau, playing, realT }), events: eventLog };
  frame(0);
} else {
  renderer.setAnimationLoop(() => frame(Math.min(clock.getDelta(), 0.05)));
}
