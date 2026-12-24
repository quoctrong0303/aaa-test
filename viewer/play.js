// Eclipse · executioner playground. A third-person controller with a procedural human gait
// (inverted-pendulum walk, spring-mass run, planted feet, counter-rotating pelvis and chest),
// an overlap layer of critically damped springs so the spine, head and arms follow through,
// and the combo's four skills replayed in the character's own frame against rune obelisks.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createEclipseVFX } from './vfx-eclipse.js';
import { buildExecutionerDao } from './executioner-character.js';
const CFG = await (await fetch('skills_config.json')).json();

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
scene.background = new THREE.Color(0x05070b);
scene.fog = new THREE.FogExp2(0x06090f, 0.125);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.34;

// moonlit key from the front-left, warm rim from behind, cool nocturnal hemisphere fill + dedicated hero rim & weapon bounce lights
const key = new THREE.DirectionalLight(0xc8dcff, 2.15); key.position.set(2.2, 4.2, 3.4); key.castShadow = true;
key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0005; key.shadow.normalBias = 0.02; key.shadow.radius = 4;
Object.assign(key.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 0.5, far: 12 });
key.target.position.set(0, 0, 1.3); scene.add(key, key.target);
const rim = new THREE.DirectionalLight(0xffa45c, 1.05); rim.position.set(-2.5, 2.2, 5.5); scene.add(rim);
const fill = new THREE.HemisphereLight(0x4c6b88, 0x0b090c, 0.58); scene.add(fill);
const heroRim = new THREE.PointLight(0x90c8ff, 1.35, 3.4, 1.8); heroRim.position.set(-0.9, 1.6, -0.8); scene.add(heroRim);
const bladeLight = new THREE.PointLight(0xff5e18, 0.55, 2.3, 1.8); bladeLight.position.set(0.3, 0.7, 0.3); scene.add(bladeLight);
const LIGHT0 = { key: key.intensity, rim: rim.intensity, fill: fill.intensity, env: scene.environmentIntensity, heroRim: heroRim.intensity };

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
// Wet obsidian-basalt flagstones: 3D chiseled bevel normals, micro-pitted rock, glossy moonlit rain puddles mirroring VFX fire & eclipse sky
const FU = { uTime: { value: 0 }, uFirePos: { value: new THREE.Vector3(0, 0.6, 0) }, uFireCol: { value: new THREE.Color(1.0, 0.44, 0.14) }, uFireInt: { value: 0 }, uDark: { value: 0 } };
const SKY_U = { uTime: FU.uTime, uDark: FU.uDark };
const floorMat = new THREE.MeshStandardMaterial({ color: 0x1a1e26, roughness: 0.84, metalness: 0.04 });
floorMat.onBeforeCompile = (sh) => {
  Object.assign(sh.uniforms, FU);
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;')
    .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;\nuniform float uTime, uFireInt, uDark;\nuniform vec3 uFirePos, uFireCol;' + NOISE)
    .replace('#include <color_fragment>', `#include <color_fragment>
      vec2 fp = vW.xz * 1.55;
      float vb = vborder(fp);
      float joint = smoothstep(0.0, 0.052, vb);
      float bevel = smoothstep(0.042, 0.145, vb);
      float tone = fbm(vec3(vW.xz * 2.4, 0.0));
      float micro = fbm(vec3(vW.xz * 12.5, 2.3));
      float stoneId = h22(floor(fp + 0.5)).x;
      diffuseColor.rgb *= mix(0.48, 1.20, tone) * mix(0.82, 1.14, stoneId) * (0.84 + 0.28 * micro);
      diffuseColor.rgb *= mix(0.20, 1.0, joint) * mix(0.72, 1.0, bevel);
      float wetField = fbm(vec3(vW.xz * 0.62 + 3.1, 1.0));
      float wet = smoothstep(0.53, 0.65, wetField);
      float puddleRim = smoothstep(0.47, 0.55, wetField) * (1.0 - wet);
      diffuseColor.rgb *= mix(1.0, 0.44, wet) * mix(1.0, 0.72, puddleRim);`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        // Silky-smooth analytic world-space heightfield normal (ZERO 2x2 pixel quad aliasing!): crisp chiseled basalt bevels on dry rock, glassy mirror in puddles
        float e = 0.022;
        float h0 = smoothstep(0.0, 0.135, vb) * 0.56 + tone * 0.10;
        float hx = smoothstep(0.0, 0.135, vborder(fp + vec2(e * 1.55, 0.0))) * 0.56 + fbm(vec3((vW.xz + vec2(e, 0.0)) * 2.4, 0.0)) * 0.10;
        float hz = smoothstep(0.0, 0.135, vborder(fp + vec2(0.0, e * 1.55))) * 0.56 + fbm(vec3((vW.xz + vec2(0.0, e)) * 2.4, 0.0)) * 0.10;
        float gx = (hx - h0) / e;
        float gz = (hz - h0) / e;
        float rxW = sin(vW.x * 15.0 + uTime * 3.1) * cos(vW.z * 13.0 - uTime * 2.4) * 0.016;
        float rzW = cos(vW.x * 12.0 - uTime * 2.7) * sin(vW.z * 16.0 + uTime * 3.3) * 0.016;
        float bAmt = mix(0.065, 0.0, wet * joint);
        vec3 nWorld = normalize(vec3(-gx * bAmt + rxW * wet * joint, 1.0, -gz * bAmt + rzW * wet * joint));
        normal = normalize((viewMatrix * vec4(nWorld, 0.0)).xyz);
      }`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      float rip = sin(length(vW.xz * 5.5) - uTime * 2.2) * 0.012;
      roughnessFactor = mix(roughnessFactor, 0.14 + rip, wet * joint);
      roughnessFactor = mix(roughnessFactor, 0.42, puddleRim * joint);`)
    .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
      metalnessFactor = mix(metalnessFactor, 0.12, wet * joint);`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      // Crisp sky/moon/eclipse Fresnel mirror sheen + physical rippled fire specular reflections in wet rain puddles
      vec3 viewDirW = normalize(cameraPosition - vW);
      float fresSky = pow(clamp(1.0 - max(viewDirW.y, 0.0), 0.0, 1.0), 3.0);
      vec3 skyReflCol = mix(vec3(0.055, 0.092, 0.148), vec3(0.18, 0.042, 0.022), uDark);
      totalEmissiveRadiance += skyReflCol * fresSky * wet * joint * smoothstep(11.0, 1.2, length(vW.xz));
      if (uFireInt > 0.01) {
        vec3 toF = uFirePos - vW;
        float dist2 = dot(toF, toF) + 0.30;
        vec3 lDir = normalize(toF);
        float rx = sin(vW.x * 16.0 + uTime * 3.1) * cos(vW.z * 14.0 - uTime * 2.4) * 0.018;
        float rz = cos(vW.x * 13.0 - uTime * 2.7) * sin(vW.z * 17.0 + uTime * 3.3) * 0.018;
        vec3 nWet = normalize(vec3(rx, 1.0, rz));
        vec3 refl = reflect(-viewDirW, nWet);
        float specTight = pow(max(dot(refl, lDir), 0.0), 42.0);
        float specBroad = pow(max(dot(refl, lDir), 0.0), 7.5);
        float fresWet = 0.28 + 0.72 * pow(clamp(1.0 - max(viewDirW.y, 0.0), 0.0, 1.0), 3.0);
        float atten = uFireInt / (1.0 + dist2 * 0.62);
        totalEmissiveRadiance += uFireCol * (specTight * 1.22 + specBroad * 0.32) * fresWet * wet * joint * atten;
        totalEmissiveRadiance += uFireCol * puddleRim * specBroad * 0.18 * atten;
        totalEmissiveRadiance += uFireCol * (1.0 - joint) * 0.10 * atten;
      }`);
};
const floor = new THREE.Mesh(new THREE.CircleGeometry(26, 96), floorMat);
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);

// Nocturnal moonlit sanctuary sky dome (deep midnight indigo, moody storm clouds, subtle lunar glow; blood-shifts during Skill IV)
const skyDome = new THREE.Mesh(
  new THREE.SphereGeometry(28, 48, 28),
  new THREE.ShaderMaterial({
    uniforms: SKY_U, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uTime, uDark; varying vec3 vDir; ${NOISE}
      void main(){
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        // Velvety dark midnight-indigo zenith to moody moonlit slate horizon (seamless blend with fog; blood-obsidian during Eclipse)
        vec3 zen = mix(vec3(0.004, 0.007, 0.014), vec3(0.008, 0.002, 0.005), uDark);
        vec3 hor = mix(vec3(0.018, 0.032, 0.048), vec3(0.048, 0.010, 0.009), uDark);
        vec3 col = mix(hor, zen, pow(h, 0.48));
        // Subtle drifting storm-lit clouds
        vec2 cuv = d.xz / (h + 0.22);
        float c1 = fbm(vec3(cuv * 0.72 + vec2(uTime * 0.014, -uTime * 0.008), 0.8));
        float c2 = fbm(vec3(cuv * 1.48 - vec2(uTime * 0.010, uTime * 0.006), 2.4));
        float cloud = smoothstep(0.40, 0.86, c1 * 0.65 + c2 * 0.45) * smoothstep(0.02, 0.16, h) * smoothstep(0.82, 0.18, h);
        vec3 cloudCol = mix(vec3(0.024, 0.042, 0.064), vec3(0.068, 0.014, 0.010), uDark);
        col += cloudCol * cloud * 0.55;
        // Subtle distant lunar halo behind the sanctuary obelisks
        vec3 mDir = normalize(vec3(-0.24, 0.28, -0.93));
        float md = max(dot(d, mDir), 0.0);
        float halo = pow(md, 16.0) * 0.10 + pow(md, 96.0) * 0.18;
        float disc = smoothstep(0.9984, 0.9991, md);
        vec3 mCol = mix(vec3(0.45, 0.68, 0.92), vec3(0.95, 0.24, 0.08), uDark);
        col += mCol * halo * (1.0 - cloud * 0.45) + mix(vec3(0.72, 0.84, 0.96), vec3(0.05, 0.01, 0.01), uDark) * disc * 0.55;
        // Blend smoothly down into nocturnal ground fog so zero horizon seam ever appears
        col = mix(vec3(0.008, 0.012, 0.020), col, smoothstep(0.0, 0.075, d.y));
        gl_FragColor = vec4(col, 1.0);
      }`,
  })
);
skyDome.frustumCulled = false;
scene.add(skyDome);

// Subtle volumetric moonlight shafts slanting behind the outer sanctuary pillars (NormalBlending so bloom never over-washes them)
const moonShaftMat = new THREE.ShaderMaterial({
  uniforms: SKY_U, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform float uTime, uDark; varying vec2 vUv; ${NOISE}
    void main(){
      float x = abs(vUv.x - 0.5) * 2.0;
      float beam = pow(max(1.0 - x, 0.0), 2.8) * smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.22, vUv.y);
      float drift = 0.65 + 0.35 * fbm(vec3(vUv.x * 3.0 + uTime * 0.05, vUv.y * 2.0 - uTime * 0.03, 1.2));
      float a = beam * drift * (1.0 - uDark * 0.80) * 0.048;
      if (a < 0.003) discard;
      gl_FragColor = vec4(vec3(0.24, 0.42, 0.62), a);
    }`,
});
for (let k = 0; k < 4; k++) {
  const a = -0.65 + k * 0.44;
  const sm = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 7.5), moonShaftMat);
  sm.position.set(Math.sin(a) * 8.2, 3.2, -Math.cos(a) * 8.2);
  sm.rotation.set(0, -a, 0.22);
  sm.renderOrder = 0;
  scene.add(sm);
}

// Low-lying nocturnal moonlight mist drifting around the ancient sanctuary perimeter (matches concept art depth)
const mistGroup = new THREE.Group();
const arenaMistMat = new THREE.ShaderMaterial({
  uniforms: SKY_U,
  transparent: true, depthWrite: false, side: THREE.DoubleSide,
  vertexShader: `varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: `uniform float uTime, uDark; varying vec2 vUv; varying vec3 vW; ${NOISE}
    void main(){
      vec2 p = vUv * 2.0 - 1.0;
      float r = length(p);
      float ring = smoothstep(0.26, 0.56, r) * smoothstep(1.0, 0.60, r);
      float n1 = fbm(vec3(vW.xz * 0.42 + vec2(uTime * 0.06, -uTime * 0.04), 0.5));
      float n2 = fbm(vec3(vW.xz * 0.85 - vec2(uTime * 0.05, uTime * 0.03), 2.1));
      float a = ring * smoothstep(0.22, 0.82, n1 * 0.65 + n2 * 0.55) * mix(0.32, 0.20, uDark);
      if (a < 0.004) discard;
      vec3 coolCol = mix(vec3(0.07, 0.13, 0.18), vec3(0.16, 0.28, 0.36), n2);
      vec3 darkCol = mix(vec3(0.08, 0.02, 0.02), vec3(0.22, 0.05, 0.03), n2);
      gl_FragColor = vec4(mix(coolCol, darkCol, uDark), a);
    }`,
});
for (let k = 0; k < 2; k++) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(18, 18), arenaMistMat);
  m.rotation.x = -Math.PI / 2; m.position.y = 0.08 + k * 0.24; m.rotation.z = k * 1.3; m.renderOrder = 1;
  mistGroup.add(m);
}
scene.add(mistGroup);

const SU = { uHit: { value: 0 }, uCrack: { value: 0 }, uTime: FU.uTime, uCharge: { value: 0 }, uCut: { value: 0 } };
function stoneMaterial(extra, U = SU) {
  const m = new THREE.MeshStandardMaterial({ color: 0x3d3f44, roughness: 0.78, metalness: 0.0 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vL; varying vec3 vNl;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvL = position; vNl = normal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vL; varying vec3 vNl;\nuniform float uHit, uCrack, uTime, uCharge, uCut;' + NOISE)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float g = fbm(vL * 9.0);
        float strata = sin(vL.y * 140.0 + g * 6.0);
        diffuseColor.rgb *= mix(0.58, 1.24, g);
        // chisel marks: fine horizontal strata
        diffuseColor.rgb *= 0.91 + 0.09 * strata;`)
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
        vec3 teal = vec3(0.14, 1.0, 0.86), gold = vec3(1.0, 0.72, 0.35);
        totalEmissiveRadiance += runes * teal * (0.85 + 0.32 * sin(uTime * 2.2 + vL.y * 4.0) + uHit * 3.0 + uCharge * 1.5);
        totalEmissiveRadiance += crack * mix(teal, gold, 0.55) * (1.4 + uHit * 4.0);
        totalEmissiveRadiance += uHit * vec3(0.5, 0.9, 0.85) * 0.18;
        // the finisher's cut: a plane tilted down across the blade's path; it glows from the cut faces
        float cd = abs(vL.y - 0.6 + vL.x * 0.55 - vL.z * 0.2);
        totalEmissiveRadiance += uCut * (exp(-cd * 160.0) * vec3(1.0, 0.92, 0.75) * 5.0 + exp(-cd * 28.0) * vec3(1.0, 0.65, 0.3) * 0.6);` : ''}`);
  };
  return m;
}
// ---------------------------------------------------------------- character
let rig = null; // { root, bones, model, dao, skeleton, setDebugMarkers }
const loader = new GLTFLoader();
async function loadCharacter() {
  const res = await fetch('executioner-rig-v2.json');
  const total = Number(res.headers.get('content-length')) || 5850000;
  let got = 0; const parts = [];
  const rd = res.body.getReader();
  for (;;) {
    const { done, value } = await rd.read();
    if (done) break;
    parts.push(value); got += value.length;
    msg.textContent = `Đang tải nhân vật… ${Math.min(100, Math.round(got / total * 100))}%`;
  }
  const g = await loader.parseAsync(await new Blob(parts).text(), '');
  const model = g.scene;
  model.position.set(0, 0, 0);
  scene.add(model);

  const bones = {};
  let skeleton = null;
  model.traverse(o => {
    if (o.isBone) bones[o.name] = o;
    if (o.isSkinnedMesh && !skeleton) skeleton = o.skeleton;
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      o.frustumCulled = false;
      const mat = o.material;
      if (mat) {
        mat.side = THREE.DoubleSide;
        mat.envMapIntensity = 1.25;
        if (mat.emissiveMap) mat.emissiveIntensity = 1.4;
        // Enhanced PBR sculpting: NaN normal guard + velvet rim light on crimson cloth + crisp metallic armor speculars + hem ember rim
        mat.onBeforeCompile = (sh) => {
          sh.uniforms.uTime = FU.uTime;
          sh.vertexShader = sh.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vLocalP;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocalP = position;');
          sh.fragmentShader = sh.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vLocalP;\nuniform float uTime;')
            .replace('#include <normal_fragment_begin>',
              '#include <normal_fragment_begin>\n  if (any(isnan(normal)) || dot(normal, normal) < 1e-8) normal = vec3(0.0, 0.0, 1.0);')
            .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
              float isCrim = smoothstep(0.18, 0.45, diffuseColor.r - max(diffuseColor.g, diffuseColor.b) * 1.15);
              float isBronze = smoothstep(0.08, 0.24, diffuseColor.r - diffuseColor.b) * smoothstep(0.04, 0.16, diffuseColor.g - diffuseColor.b) * (1.0 - isCrim);
              // Keep crimson hood/cloak rich matte velvet while making forged steel & bronze medallions gleam crisply
              roughnessFactor = mix(clamp(roughnessFactor * 0.72, 0.22, 0.62), clamp(roughnessFactor * 1.08, 0.62, 0.88), isCrim);
              roughnessFactor = mix(roughnessFactor, 0.26, isBronze * 0.75);`)
            .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
              float isCrimM = smoothstep(0.18, 0.45, diffuseColor.r - max(diffuseColor.g, diffuseColor.b) * 1.15);
              float isBronzeM = smoothstep(0.08, 0.24, diffuseColor.r - diffuseColor.b) * smoothstep(0.04, 0.16, diffuseColor.g - diffuseColor.b) * (1.0 - isCrimM);
              metalnessFactor = mix(max(metalnessFactor, 0.42), 0.04, isCrimM);
              metalnessFactor = mix(metalnessFactor, 0.88, isBronzeM * 0.85);`)
            .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
              float isCrimE = smoothstep(0.18, 0.45, diffuseColor.r - max(diffuseColor.g, diffuseColor.b) * 1.15);
              float fres = pow(1.0 - abs(dot(normalize(vViewPosition), normalize(normal))), 2.6);
              // Subtle crimson velvet sheen + cool moonlit armor edge-light
              totalEmissiveRadiance += mix(vec3(0.06, 0.10, 0.15), vec3(0.28, 0.035, 0.04), isCrimE) * fres;
              // Faint smoldering ember rim along the very bottom tattered cloak hem
              float hemRim = smoothstep(0.14, 0.02, vLocalP.y) * isCrimE * (0.55 + 0.45 * sin(uTime * 4.5 + vLocalP.x * 26.0));
              totalEmissiveRadiance += vec3(0.55, 0.09, 0.025) * hemRim;`);
        };
      }
    }
  });
  for (const b of Object.values(bones)) b.userData.rest = b.position.clone();

  // Subtle menacing ember eyes tucked deep inside the shadowed hood void
  if (bones.head) {
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff9a3c });
    eyeMat.userData.bloom = true;
    const eyeGeo = new THREE.SphereGeometry(0.0052, 8, 6);
    eyeGeo.scale(1.65, 0.46, 0.65);
    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(sx * 0.017, 0.046, 0.048);
      eye.rotation.set(0, sx * 0.15, -sx * 0.22);
      eye.renderOrder = 2;
      bones.head.add(eye);
    }
  }

  // Mount Forged Damascus Eclipse Broad-Dao cleanly in left fist (fixed pivot: guard = SW_ROOT, point = SW_TIP)
  const { dao, DAO_GUARD, DAO_TIP } = buildExecutionerDao({ uTime: FU.uTime, uCue: CUE_U });
  const ds = (SW_ROOT.y - SW_TIP.y) / (DAO_TIP - DAO_GUARD);
  dao.rotation.z = Math.PI;
  dao.scale.setScalar(ds);
  dao.position.set(0, SW_ROOT.y + DAO_GUARD * ds, 0.012);
  bones.hand_L.add(dao);

  // Glowing joint spheres for #bones skeleton debug inspection
  const jointGeo = new THREE.SphereGeometry(0.012, 10, 8);
  const jointMatMajor = new THREE.MeshBasicMaterial({ color: 0x00ffd0, depthTest: false, transparent: true, opacity: 0.95 });
  const jointMatCape = new THREE.MeshBasicMaterial({ color: 0xff6b4a, depthTest: false, transparent: true, opacity: 0.92 });
  const markers = [];
  for (const b of Object.values(bones)) {
    const m = new THREE.Mesh(jointGeo, b.name.startsWith('cape') ? jointMatCape : jointMatMajor);
    m.renderOrder = 10;
    m.visible = false;
    m.scale.setScalar(b.name === 'hips' || b.name === 'chest' || b.name === 'head' ? 1.35 : 0.88);
    b.add(m);
    markers.push(m);
  }
  const setDebugMarkers = (on) => { for (const m of markers) m.visible = on; };

  rig = { model, bones, root: bones.root, dao, skeleton, setDebugMarkers };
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
// The combo keys were authored on the first (chibi) rig; the realistic executioner stands 1.3x taller
// (1.0 m to the hood's peak), so every keyed position in the body's frame (hands, hips, feet, tucks)
// is scaled by KS about the root on the floor. Root motion (dash distances) is not: it is the world's.
const KS = 1.38;
const STANCE = { hand: [0.178, 0.392, 0.112], dir: [0.42, -0.34, 0.84], handR: [-0.156, 0.372, 0.048] };
const tr = {
  rootZ: track([[0, 0], [1.08, 0], [1.26, 0.45, 'o'], [1.85, 0.45], [2.25, 0.65, 'l'], [2.88, 0.65], [3.45, 1.0, 'l'], [3.9, 1.0], [4.22, 0.55, 'o'], [4.468, 0.55], [4.594, 0.62, 'o'], [9, 0.62]]),
  rootX: track([[0, 0], [9, 0]]),
  rootYaw: track([[0, 0], [1.84, 0], [2.04, -Math.PI * 1.08, 'cr'], [2.25, -TAU, 'o'], [9, -TAU]]),
  rootPitch: track([[0, 0], [2.89, 0], [2.98, 0.92, 'cr'], [3.17, Math.PI, 'cr'], [3.34, Math.PI * 1.86, 'cr'], [3.43, TAU, 'o'], [9, TAU]]),
  hipsOff: track([[0, [0, -0.03, 0]], [0.7, [0, -0.03, 0]], [1.0, [0, -0.125, -0.035]], [1.08, [0, -0.135, -0.04]], [1.2, [0, -0.075, 0.045], 'cr'], [1.36, [0, -0.115, 0.015]],
    [1.65, [0, -0.03, 0]], [1.82, [0, -0.16, -0.02]], [1.92, [0, -0.245, 0.035], 'o'], [2.25, [0, -0.255, 0.035], 'o'], [2.47, [0, -0.06, 0]], [2.55, [0, -0.04, 0]], [2.64, [0, -0.26, -0.03], 'o'], [2.76, [0, -0.31, -0.05]], [2.86, [0, -0.32, -0.05]],
    [2.91, [0, 0.02, 0], 'o'], [3.42, [0, -0.01, 0]], [3.5, [0, -0.30, 0.055], 'o'], [3.66, [0, -0.27, 0.045]], [3.85, [0, -0.08, 0]], [4.24, [0, -0.11, 0], 'o'], [4.45, [0, 0.02, -0.02]], [4.75, [0, 0.04, -0.02]],
    [4.98, [0, 0.04, -0.02]], [5.06, [0, -0.14, 0.04], 'i'], [5.14, [0, -0.30, 0.03], 'o'], [5.26, [0, -0.265, 0.025]], [5.98, [0, -0.265, 0.025]], [6.128, [0, -0.15, 0.01]], [6.301, [0, -0.03, 0]], [9, [0, -0.03, 0]]]),
  hipsRot: track([[0, [0.04, 0.15, 0]], [0.7, [0.04, 0.15, 0]], [1.0, [0.16, 0.50, -0.05]], [1.08, [0.18, 0.54, -0.06]], [1.2, [0.25, -0.36, 0.08], 'cr'], [1.4, [0.28, -0.28, 0.04]],
    [1.65, [0.05, 0.1, 0]], [1.82, [0.26, 0.58, -0.06]], [1.95, [0.36, -0.16, -0.14], 'cr'], [2.25, [0.38, -0.08, -0.12]], [2.55, [0.06, 0.1, 0]], [2.64, [0.54, 0.18, 0], 'o'], [2.76, [0.60, 0.12, 0]], [2.86, [0.60, 0.08, 0]], [2.91, [0.08, 0, 0], 'o'],
    [3.18, [0.32, 0, 0]], [3.42, [0.18, 0, 0]], [3.5, [0.52, 0, 0], 'o'], [3.85, [0.14, 0, 0]], [4.24, [0.18, 0.12, 0]], [4.45, [-0.10, 0.14, 0]], [4.75, [-0.16, 0.08, 0]], [4.98, [-0.12, 0.04, 0]],
    [5.06, [0.28, 0, 0], 'i'], [5.14, [0.44, -0.06, 0], 'o'], [5.98, [0.38, -0.06, 0]], [6.177, [0.16, 0.05, 0]], [6.325, [0.04, 0.15, 0]], [9, [0.04, 0.15, 0]]]),
  chest: track([[0, [0.06, -0.05, 0]], [0.7, [0.06, -0.05, 0]], [1.0, [0.18, 0.72, 0.08]], [1.08, [0.14, 0.78, 0.09]], [1.2, [0.40, -0.62, -0.12], 'cr'], [1.3, [0.48, -0.74, -0.14], 'cr'], [1.52, [0.42, -0.58, -0.10]],
    [1.58, [0.08, -0.1, 0]], [1.82, [0.28, 0.76, 0.06]], [1.97, [0.34, -0.42, -0.16], 'cr'], [2.25, [0.36, -0.22, -0.14]], [2.64, [0.68, 0.12, 0], 'o'], [2.76, [0.76, 0.06, 0]], [2.86, [0.76, 0.04, 0]], [2.96, [0.28, 0, 0], 'o'], [3.18, [0.48, 0, 0]],
    [3.38, [-0.18, 0, 0], 'cr'], [3.5, [0.58, 0, 0], 'o'], [3.85, [0.12, 0, 0]], [4.45, [-0.28, 0.1, 0]], [4.75, [-0.36, 0.05, 0]], [4.98, [-0.38, 0.04, 0]], [5.06, [0.26, 0, 0], 'i'],
    [5.14, [0.48, 0, 0], 'o'], [5.28, [0.34, 0, 0]], [5.98, [0.30, 0, 0]], [6.177, [0.15, 0, 0]], [6.325, [0.06, -0.05, 0]], [9, [0.06, -0.05, 0]]]),
  hand: track([[0, STANCE.hand], [0.7, STANCE.hand], [0.95, [0.24, 0.54, 0.10]], [1.08, [0.29, 0.69, -0.06]], [1.14, [0.14, 0.62, 0.24], 'cr'], [1.19, [-0.08, 0.50, 0.34], 'cr'],
    [1.25, [-0.28, 0.44, 0.26], 'cr'], [1.36, [-0.36, 0.44, 0.14], 'o'], [1.52, [-0.32, 0.44, 0.16]], [1.6, STANCE.hand], [1.82, [0.24, 0.38, -0.18]], [1.92, [0.32, 0.34, 0.08], 'cr'], [2.2, [0.32, 0.32, 0.10], 'cr'],
    [2.32, [0.18, 0.30, 0.22]], [2.55, STANCE.hand], [2.64, [0.28, -0.02, 0.32], 'cr'], [2.76, [0.30, -0.08, 0.36]], [2.86, [0.30, -0.09, 0.36]], [2.98, [0.28, 0.68, 0.06], 'cr'], [3.18, [0.22, 0.78, -0.02], 'cr'], [3.30, [0.08, 0.88, 0.02], 'cr'], [3.38, [0.05, 0.72, 0.22], 'cr'],
    [3.45, [0.04, 0.46, 0.26], 'cr'], [3.52, [0.03, 0.38, 0.25], 'o'], [3.85, [0.03, 0.39, 0.24]], [3.97, [0.18, 0.56, 0.14]], [4.45, [0.10, 0.84, 0.04]], [4.75, [0.09, 0.88, 0.02]],
    [4.98, [0.06, 0.91, -0.01]], [5.05, [0.04, 0.72, 0.24], 'i'], [5.10, [0.03, 0.32, 0.31], 'cr'], [5.15, [0.03, 0.28, 0.31], 'o'], [5.98, [0.03, 0.29, 0.31]],
    [6.153, [0.05, 0.50, 0.24]], [6.35, STANCE.hand], [9, STANCE.hand]]),
  dir: track([[0, STANCE.dir], [0.7, STANCE.dir], [0.95, [0.16, 0.94, 0.14]], [1.08, [0.24, 0.72, -0.65]], [1.14, [-0.12, 0.55, 0.82], 'cr'], [1.19, [-0.70, 0.02, 0.72], 'cr'],
    [1.25, [-0.96, -0.18, 0.20], 'cr'], [1.36, [-0.90, -0.22, -0.10], 'o'], [1.52, [-0.88, -0.24, -0.06]], [1.6, STANCE.dir], [1.82, [0.72, -0.06, -0.68]], [1.92, [0.99, -0.04, 0.18], 'cr'], [2.2, [0.96, -0.04, 0.24], 'cr'],
    [2.32, [0.35, -0.35, 0.86]], [2.55, STANCE.dir], [2.64, [0.2, -0.4, 0.9], 'cr'], [2.76, [0.15, -0.45, 0.88]], [2.86, [0.15, -0.45, 0.88]], [2.98, [0.32, -0.78, 0.45], 'cr'], [3.18, [0.18, 0.42, -0.88], 'cr'], [3.30, [0.04, 0.92, -0.38], 'cr'], [3.38, [0, 0.22, 0.98], 'cr'],
    [3.45, [0, -0.88, 0.48], 'cr'], [3.52, [0, -0.92, 0.40], 'o'], [3.85, [0, -0.92, 0.40]], [3.97, [0.3, -0.3, 0.9]], [4.45, [0.04, 1.0, 0.06]], [4.75, [0.04, 0.98, -0.12]],
    [4.98, [0.02, 0.88, -0.46]], [5.05, [0, 0.42, 0.91], 'i'], [5.10, [0, -0.95, 0.32], 'cr'], [5.15, [0, -0.98, 0.20], 'o'], [5.98, [0, -0.98, 0.20]],
    [6.153, [0.1, -0.6, 0.8]], [6.35, STANCE.dir], [9, STANCE.dir]]),
  handR: track([[0, STANCE.handR], [0.7, STANCE.handR], [1.0, [-0.24, 0.56, 0.24]], [1.08, [-0.25, 0.55, 0.26]], [1.2, [-0.32, 0.46, -0.18], 'cr'], [1.42, [-0.28, 0.42, -0.12]], [1.6, STANCE.handR], [1.82, [-0.26, 0.44, 0.22]], [1.94, [-0.33, 0.42, -0.14], 'cr'], [2.22, [-0.32, 0.40, -0.12]],
    [2.36, STANCE.handR], [2.64, [-0.28, 0.28, 0.14]], [2.76, [-0.30, 0.26, 0.16]], [2.86, [-0.30, 0.26, 0.16]], [2.98, [-0.14, 0.72, 0.10], 'cr'], [3.18, [-0.12, 0.82, 0.02], 'cr'], [3.30, [-0.04, 0.88, 0.02], 'cr'], [3.38, [-0.04, 0.73, 0.22], 'cr'], [3.45, [-0.03, 0.49, 0.25], 'cr'],
    [3.52, [-0.03, 0.42, 0.24], 'o'], [3.85, [-0.03, 0.43, 0.23]], [3.97, STANCE.handR], [4.45, [-0.14, 0.68, 0.22]], [4.75, [-0.08, 0.78, 0.16]], [4.98, [-0.03, 0.90, -0.01]], [5.05, [-0.03, 0.73, 0.24], 'i'], [5.10, [-0.03, 0.36, 0.31], 'cr'], [5.15, [-0.03, 0.33, 0.31], 'o'],
    [5.98, [-0.03, 0.34, 0.31]], [6.153, [-0.15, 0.48, 0.18]], [6.35, STANCE.handR], [9, STANCE.handR]]),
  // feet: world positions while planted (ankle height 0.049), blended to a root-space tuck while airborne
  footL: track([[0, [0.11, 0.049, -0.06]], [1.12, [0.11, 0.049, -0.06]], [1.24, [0.11, 0.1, 0.2], 'cr'], [1.32, [0.11, 0.049, 0.39], 'cr'], [3.42, [0.11, 0.049, 0.39]],
    [3.45, [0.13, 0.049, 0.9]], [4.2, [0.13, 0.049, 0.9]], [4.22, [0.11, 0.049, 0.49]], [4.98, [0.11, 0.049, 0.49]], [5.05, [0.13, 0.1, 0.66], 'cr'], [5.11, [0.14, 0.049, 0.84], 'cr'], [6.153, [0.14, 0.049, 0.84]],
    [6.236, [0.13, 0.1, 0.7], 'cr'], [6.316, [0.11, 0.049, 0.55], 'cr'], [9, [0.11, 0.049, 0.55]]]),
  footR: track([[0, [-0.11, 0.049, 0.08]], [1.02, [-0.11, 0.049, 0.08]], [1.12, [-0.11, 0.11, 0.33], 'cr'], [1.2, [-0.11, 0.049, 0.55], 'cr'], [3.42, [-0.11, 0.049, 0.55]],
    [3.45, [-0.11, 0.049, 1.12]], [4.2, [-0.11, 0.049, 1.12]], [4.22, [-0.11, 0.049, 0.63]], [5.08, [-0.11, 0.049, 0.63]], [5.15, [-0.12, 0.075, 0.3], 'o'], [6.153, [-0.12, 0.075, 0.3]], [6.276, [-0.11, 0.08, 0.5], 'cr'], [6.35, [-0.11, 0.049, 0.66], 'cr'], [9, [-0.11, 0.049, 0.66]]]),
  air: track([[0, 0], [1.86, 0], [1.9, 1, 'l'], [2.2, 1], [2.25, 0, 'l'], [2.89, 0], [2.94, 1, 'l'], [3.41, 1], [3.45, 0, 'l'], [3.92, 0], [3.97, 1, 'l'], [4.18, 1], [4.22, 0, 'l'], [4.42, 0], [4.54, 0.55, 'io'], [4.98, 0.55], [5.10, 0, 'o']]),
  look: track([[0, 1], [2.92, 1], [3.05, 0.15], [3.36, 0.15], [3.48, 1], [4.45, 1], [4.65, 0.25], [5.04, 0.4], [5.12, 0.25], [5.98, 0.25], [6.276, 0.7]]),
};
// ballistic hops: [take-off, apex, landing, height]; rising and falling halves are parabolas with
// zero vertical speed at the apex (rise: g = 2h/t^2 = 9.4 m/s^2 for the leap; the plunge is driven faster)
const HOPS = [[1.86, 2.05, 2.24, 0.08], [2.91, 3.18, 3.45, 0.96], [3.92, 4.06, 4.22, 0.12], [4.42, 4.78, 5.10, 0.24]];
function rootY(t) {
  for (const [a, p, b, h] of HOPS) if (t > a && t < b) { const u = t < p ? (t - p) / (p - a) : (t - p) / (b - p); return h * (1 - u * u); }
  return 0;
}
const TUCK_L = V(0.1, 0.17, 0.0), TUCK_R = V(-0.1, 0.13, 0.07);
const END = 8.4;
// ---------------------------------------------------------------- IK
const _a = V(), _b = V(), _c = V(), _t = V(), _p = V(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const ac = V(), ab = V(), at = V(), ba = V(), bc = V(), ax0 = V(), ax1 = V();
// analytic two-bone IK (law of cosines), bend plane chosen by a pole point. Solved in absolute terms
// every frame from the rest pose: the middle joint's target position E is placed by the law of cosines in
// the plane of (root, target, pole), then each bone is turned by the shortest arc from its rest direction
// onto its new direction. Nothing depends on the previous frame, and E, and so every rotation, varies
// continuously with the target and the pole: no knee or elbow flips, no roll pops along the limb.
const _E = V(), _d0 = V(), _d1 = V(), _pp = V(), _prevPerp = new Map();
const BEND_KNEE = V(0, 0, 1), BEND_ELBOW = V(0, 0, -1); // rest hinge sides in the bind frame (= the root frame)
function aimBone(bone, from, to) {
  _d0.copy(from).normalize(); _d1.copy(to).normalize();
  const qW = _q.setFromUnitVectors(_d0, _d1);
  const pW = bone.parent.getWorldQuaternion(_q2);
  bone.quaternion.premultiply(pW).premultiply(qW).premultiply(pW.invert());
  bone.updateMatrixWorld(true);
}
// Full-frame aim: turn the bone so its direction AND its hinge side land where the solver wants them
// (two-vector alignment), so the twist along the limb is set by the bend plane, not by whichever
// shortest arc happens to lead there. The kneecap and the elbow point follow the bend and nothing rolls.
const _f = V(), _s = V(), _tt = V(), _u = V(), _M1 = new THREE.Matrix4(), _M2 = new THREE.Matrix4(), _qa = new THREE.Quaternion();
function aimBoneFrame(bone, fromD, fromS, toD, toS) {
  _f.copy(fromD).normalize(); _s.copy(fromS).addScaledVector(_f, -fromS.dot(_f));
  _tt.copy(toD).normalize(); _u.copy(toS).addScaledVector(_tt, -toS.dot(_tt));
  if (_s.lengthSq() < 1e-10 || _u.lengthSq() < 1e-10) { aimBone(bone, fromD, toD); return; }
  _s.normalize(); _u.normalize();
  _M1.makeBasis(_f, _s, V().crossVectors(_f, _s)); _M2.makeBasis(_tt, _u, V().crossVectors(_tt, _u));
  const qW = _qa.setFromRotationMatrix(_M2.multiply(_M1.transpose()));
  const pW = bone.parent.getWorldQuaternion(_q2);
  bone.quaternion.premultiply(pW).premultiply(qW).premultiply(pW.invert());
  bone.updateMatrixWorld(true);
}
function twoBone(A, B, C, target, pole, bend = null) {
  A.getWorldPosition(_a); B.getWorldPosition(_b); C.getWorldPosition(_c);
  const lab = _b.distanceTo(_a), lcb = _c.distanceTo(_b);
  // soft IK: near full extension the joint angle is infinitely sensitive to reach (d(angle)/d(dist) ~
  // 1/sin), which snaps a knee straight in one frame. Past L - s the reach eases in exponentially
  // (s = 8% of the limb), so the limb approaches straight asymptotically and never pops.
  const L = lab + lcb, soft = L * 0.08, da = L - soft;
  let lat = target.distanceTo(_a);
  if (lat > da) lat = da + soft * (1 - Math.exp(-(lat - da) / soft));
  lat = Math.max(lat, Math.abs(lab - lcb) + 1e-3);
  at.subVectors(target, _a).normalize();
  // the bend plane: the pole's offset from the root->target line (kept from last frame if degenerate)
  // As the pole nears the root->target line its offset shrinks and its direction spins; there the
  // bend plane leans on last frame's instead (weight by how well defined the new one is).
  _pp.subVectors(pole, _a); const pl = Math.max(_pp.length(), 1e-6); _pp.addScaledVector(at, -_pp.dot(at));
  const prev = _prevPerp.get(A), wDef = smooth01((_pp.length() / pl - 0.05) / 0.3);
  if (prev) { const pr = prev.clone().addScaledVector(at, -prev.dot(at));
    if (pr.lengthSq() > 1e-8) { pr.normalize(); if (_pp.lengthSq() > 1e-10) _pp.normalize(); _pp.multiplyScalar(wDef).addScaledVector(pr, 1 - wDef); } }
  if (_pp.lengthSq() < 1e-8) _pp.set(0, 0, 1).addScaledVector(at, -at.z);
  _pp.normalize();
  // a real knee or elbow cannot swing its bend plane round the limb axis in one frame: limit that turn to
  // ~9 degrees a frame (540 deg/s), so a pole crossing becomes a quick swing instead of a flip
  if (prev) { const pr = prev.clone().addScaledVector(at, -prev.dot(at));
    if (pr.lengthSq() > 1e-8) { pr.normalize(); const ang = Math.acos(clamp(pr.dot(_pp), -1, 1)), MAXS = 0.16;
      if (ang > MAXS) { const ax = V().crossVectors(pr, _pp); if (ax.lengthSq() < 1e-10) ax.copy(at); ax.normalize(); _pp.copy(pr.applyAxisAngle(ax, MAXS)).addScaledVector(at, -_pp.dot(at)).normalize(); } } }
  if (prev) prev.copy(_pp); else _prevPerp.set(A, _pp.clone());
  const cosA = clamp((lab * lab + lat * lat - lcb * lcb) / (2 * lab * lat), -1, 1), sinA = Math.sqrt(1 - cosA * cosA);
  _E.copy(_a).addScaledVector(at, lab * cosA).addScaledVector(_pp, lab * sinA);
  if (bend) {
    // the hinge side the bone has now (its rest bend direction carried by its current frame) goes onto the
    // side of the bend plane where the joint protrudes
    // align hinge AXES (normal of the bend plane), which stay perpendicular to both bones at any bend
    const nTo = V().crossVectors(at, _pp).normalize();
    ab.subVectors(_b, _a); const sA = V().crossVectors(ab, bend.clone().applyQuaternion(A.getWorldQuaternion(_q)));
    aimBoneFrame(A, ab, sA, bc.subVectors(_E, _a), nTo);
    B.getWorldPosition(_b); C.getWorldPosition(_c);
    ab.subVectors(_c, _b); const sB = V().crossVectors(ab, bend.clone().applyQuaternion(B.getWorldQuaternion(_q)));
    aimBoneFrame(B, ab, sB, bc.copy(_a).addScaledVector(at, lat).sub(_b), nTo);
    return;
  }
  aimBone(A, ab.subVectors(_b, _a), bc.subVectors(_E, _a));
  B.getWorldPosition(_b); C.getWorldPosition(_c);
  aimBone(B, ab.subVectors(_c, _b), bc.copy(_a).addScaledVector(at, lat).sub(_b));
}
// sword in the left hand: blade runs down the hand's -Y, its edge faces +X (heroic 0.70m Broad-Dao)
const SW_ROOT = V(0.0, -0.055, 0.012), SW_TIP = V(0.0, -0.76, 0.012), D0 = V(0, -1, 0), E0 = V(1, 0, 0);
const M0 = new THREE.Matrix4().makeBasis(D0, E0, V().crossVectors(D0, E0)).invert();
function orientHand(hand, dirW, edgeW) {
  const d = dirW.clone().normalize(), e = edgeW.clone().sub(d.clone().multiplyScalar(edgeW.dot(d))).normalize();
  const n = V().crossVectors(d, e);
  const qW = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(d, e, n).multiply(M0));
  hand.quaternion.copy(hand.parent.getWorldQuaternion(_q2).invert().multiply(qW));
  hand.updateMatrixWorld(true);
}
// ---------------------------------------------------------------- VFX: baked flipbooks
// tex/smoke.png and tex/fire.png are 8x8 flipbooks baked offline by tools/vfx/fluid.py, a 2D stable-fluids
// solver (advection, exact pressure projection, buoyancy, vorticity confinement, noise-driven cooling).
// smoke: RGB = self-shadowed light, A = density. fire: R = flame intensity (a looping burn).
const texLoader = new THREE.TextureLoader();
function makeProceduralFlipbook(kind) {
  const N = 256, cell = N / 8;
  const cv = document.createElement('canvas'); cv.width = cv.height = N;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(N, N);
  const sm01 = (x) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
  const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  const vn2 = (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };
  const fbm2 = (x, y) => vn2(x, y) * 0.55 + vn2(x * 2.1 + 13.7, y * 2.1 + 7.3) * 0.3 + vn2(x * 4.3 + 29.1, y * 4.3 + 19.4) * 0.15;
  for (let f = 0; f < 64; f++) {
    const col = f % 8, row = Math.floor(f / 8), ox = col * cell, oy = row * cell;
    const t = f / 64, ph = t * TAU;
    for (let py = 0; py < cell; py++) for (let px = 0; px < cell; px++) {
      const u = (px + 0.5) / cell, v = 1 - (py + 0.5) / cell; // v=0 bottom root -> v=1 rising flame tip
      const idx = ((oy + py) * N + (ox + px)) * 4;
      if (kind === 'fire') {
        // Silky, tapered, turbulent teardrop flame tongue (looping smoothly over 64 frames)
        const sway = (Math.sin(ph + v * 3.8) * 0.11 + (fbm2(u * 3.0 + Math.cos(ph) * 0.7, v * 3.5 - t * 6.0) - 0.5) * 0.32) * v;
        const halfW = Math.pow(Math.max(1 - v, 0), 0.72) * (0.28 + 0.22 * Math.sin(v * Math.PI));
        const dx = Math.abs(u - 0.5 + sway) / Math.max(halfW, 0.001);
        const turb = fbm2(u * 4.5 + Math.sin(ph) * 0.5, v * 4.8 - t * 8.0);
        const mask = clamp(1 - dx * (0.78 + 0.45 * (1 - turb)), 0, 1);
        const rootFade = sm01(v / 0.16) * sm01((1 - v) / 0.28);
        const val = Math.pow(mask, 1.35) * rootFade * (0.6 + 0.65 * turb);
        const c = Math.round(clamp(val, 0, 1) * 255);
        img.data[idx] = c; img.data[idx + 1] = c; img.data[idx + 2] = c; img.data[idx + 3] = c;
      } else {
        const dx = (u - 0.5) * 2, dy = (v - 0.5) * 2, r = Math.hypot(dx, dy);
        const n = fbm2(u * 4.0 + t * 1.4, v * 4.0 - t * 2.2);
        const env = sm01((0.92 - r + (n - 0.5) * 0.45) / 0.52) * Math.min(1, t * 5) * (1 - t * 0.78);
        const lit = Math.round(clamp(0.45 + 0.48 * (v * 0.6 + n * 0.5), 0, 1) * 255);
        img.data[idx] = lit; img.data[idx + 1] = lit; img.data[idx + 2] = lit; img.data[idx + 3] = Math.round(clamp(env * 0.85, 0, 1) * 255);
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.NoColorSpace; tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter;
  return tex;
}
const SMOKE_TEX = makeProceduralFlipbook('smoke'), FIRE_TEX = makeProceduralFlipbook('fire');
const FLIP = `vec2 flip(vec2 uv, float f){ f = floor(clamp(f, 0.0, 63.0)); float c = mod(f, 8.0), r = floor(f / 8.0); return vec2((c + uv.x) / 8.0, 1.0 - (r + 1.0 - uv.y) / 8.0); }`;

// ---------------------------------------------------------------- VFX: particles
class Particles {
  constructor(n, size, additive = true) {
    this.n = n; this.p = new Float32Array(n * 3); this.v = new Float32Array(n * 3); this.life = new Float32Array(n); this.max = new Float32Array(n);
    this.c = new Float32Array(n * 3); this.a = new Float32Array(n); this.s = new Float32Array(n); this.l = new Float32Array(n); this.seed = new Float32Array(n).map(() => Math.random()); this.grav = 0; this.drag = 1; this.i = 0; this.attract = null; this.floorY = null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3)); g.setAttribute('color', new THREE.BufferAttribute(this.c, 3));
    g.setAttribute('aA', new THREE.BufferAttribute(this.a, 1)); g.setAttribute('aS', new THREE.BufferAttribute(this.s, 1));
    g.setAttribute('aL', new THREE.BufferAttribute(this.l, 1)); g.setAttribute('aSeed', new THREE.BufferAttribute(this.seed, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uSize: { value: size }, uScale: { value: 400 }, uTex: { value: SMOKE_TEX } }, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `attribute float aA, aS, aL, aSeed; attribute vec3 color; varying float vA, vL, vSeed; varying vec3 vC; uniform float uSize, uScale;
        void main(){ vA = aA; vL = aL; vSeed = aSeed; vC = color; vec4 mv = modelViewMatrix * vec4(position, 1.0);
          // smoke puffs swell as they age (1 -> 1.8x); light motes keep their size
          gl_PointSize = uSize * aS * uScale / -mv.z * ${additive ? '1.0' : '(1.0 + 0.8 * sqrt(aL))'}; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying float vA, vL, vSeed; varying vec3 vC; uniform sampler2D uTex; ${FLIP}
        float hh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hh(i), hh(i + vec2(1, 0)), f.x), mix(hh(i + vec2(0, 1)), hh(i + vec2(1, 1)), f.x), f.y); }
        void main(){ vec2 q = gl_PointCoord - 0.5; float d = length(q);
        ${additive
          // a mote: a tight hot core and a short falloff, never a soft blob
          ? `float k = smoothstep(0.5, 0.0, d); k = k * k * k; float core = smoothstep(0.12, 0.0, d);
             gl_FragColor = vec4((vC * k + vec3(1.0) * core * 0.6) * vA, 1.0);`
          // a smoke puff: lumpy outline, eroded by noise as it ages (alpha erosion), two-tone cel shading lit from above
          // a smoke puff: a frame of the baked billow, picked by age, randomly turned and mirrored per particle
          : `float ang = vSeed * 6.2832; mat2 rot = mat2(cos(ang), -sin(ang), sin(ang), cos(ang));
             vec2 uv = rot * q * 0.96 + 0.5; if (vSeed > 0.5) uv.x = 1.0 - uv.x;
             if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) discard;
             vec4 sm = texture2D(uTex, flip(uv, vL * 63.0));
             float a = min(1.0, sm.a * 1.25) * min(1.0, vL * 12.0) * (1.0 - vL * 0.35);
             if (a < 0.01) discard;
             gl_FragColor = vec4(vC * 0.55 * sm.rgb, a);`}
        }`,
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
      this.l[i] = L;
      const j = i * 3;
      if (this.attract) { const A = this.attract; this.v[j] += (A.x - this.p[j]) * 9 * dt; this.v[j + 1] += (A.y - this.p[j + 1]) * 9 * dt; this.v[j + 2] += (A.z - this.p[j + 2]) * 9 * dt; }
      this.v[j + 1] -= this.grav * dt;
      const k = Math.pow(this.drag, dt); this.v[j] *= k; this.v[j + 1] *= k; this.v[j + 2] *= k;
      this.p[j] += this.v[j] * dt; this.p[j + 1] += this.v[j + 1] * dt; this.p[j + 2] += this.v[j + 2] * dt;
      if (this.floorY !== null && this.p[j + 1] < this.floorY) { this.p[j + 1] = this.floorY; this.v[j + 1] *= -0.3; this.v[j] *= 0.6; this.v[j + 2] *= 0.6; }
      this.a[i] = Math.min(1, L * 8) * (1 - L) * (1 - L);
    }
    for (const k of ['position', 'aA', 'color', 'aS', 'aL']) this.geo.attributes[k].needsUpdate = true;
  }
}
// sparks: each one is a quad stretched along its own velocity (the streak a camera shutter records),
// white-hot at the head and cooling to the given colour toward the tail
class Streaks {
  constructor(n, width) {
    this.n = n; this.p = new Float32Array(n * 3); this.v = new Float32Array(n * 3); this.life = new Float32Array(n); this.max = new Float32Array(n);
    this.c = new Float32Array(n * 3); this.a = new Float32Array(n); this.s = new Float32Array(n); this.grav = 0; this.drag = 1; this.i = 0; this.attract = null; this.floorY = null;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0]), 3));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    const IA = (arr, k) => { const a = new THREE.InstancedBufferAttribute(arr, k); a.setUsage(THREE.DynamicDrawUsage); return a; };
    g.setAttribute('iP', IA(this.p, 3)); g.setAttribute('iV', IA(this.v, 3)); g.setAttribute('iC', IA(this.c, 3)); g.setAttribute('iA', IA(this.a, 1)); g.setAttribute('iS', IA(this.s, 1));
    g.instanceCount = n;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uW: { value: width }, uScale: { value: 400 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute vec3 iP, iV, iC; attribute float iA, iS; uniform float uW; varying float vY, vX, vA; varying vec3 vC;
        void main(){ vA = iA; vC = iC; vY = position.y; vX = position.x;
          vec4 head = modelViewMatrix * vec4(iP, 1.0);
          // tail = where the spark was 1/30 s ago, never shorter than a few widths
          vec3 tv = (modelViewMatrix * vec4(iV, 0.0)).xyz; float sp = length(tv);
          vec3 tail = head.xyz - (sp > 1e-4 ? tv / sp : vec3(0.0, 1.0, 0.0)) * max(sp * 0.034, uW * iS * 3.0);
          vec2 dir = tail.xy - head.xy; dir = length(dir) > 1e-6 ? normalize(dir) : vec2(0.0, 1.0);
          vec3 pos = mix(head.xyz, tail, position.y);
          pos.xy += vec2(-dir.y, dir.x) * position.x * uW * iS * (1.0 - 0.7 * position.y);
          gl_Position = projectionMatrix * vec4(pos, 1.0); }`,
      fragmentShader: `varying float vY, vX, vA; varying vec3 vC;
        void main(){ float across = 1.0 - smoothstep(0.0, 0.5, abs(vX));
          float along = pow(1.0 - vY, 1.4);
          vec3 col = mix(vC, vec3(1.0, 0.97, 0.9), smoothstep(0.55, 1.0, 1.0 - vY));
          gl_FragColor = vec4(col * across * along * vA * 1.6, 1.0); }`,
    });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.geo = g; scene.add(this.mesh);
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
      this.v[j + 1] -= this.grav * dt;
      const k = Math.pow(this.drag, dt); this.v[j] *= k; this.v[j + 1] *= k; this.v[j + 2] *= k;
      this.p[j] += this.v[j] * dt; this.p[j + 1] += this.v[j + 1] * dt; this.p[j + 2] += this.v[j + 2] * dt;
      if (this.floorY !== null && this.p[j + 1] < this.floorY) { this.p[j + 1] = this.floorY; this.v[j + 1] *= -0.35; this.v[j] *= 0.55; this.v[j + 2] *= 0.55; }
      // metal cools: bright for the first third, then fades
      this.a[i] = L < 0.3 ? 1 : (1 - (L - 0.3) / 0.7) ** 1.5;
    }
    for (const k of ['iP', 'iV', 'iA', 'iC', 'iS']) this.geo.attributes[k].needsUpdate = true;
  }
}
const sparks = new Streaks(700, 0.011); sparks.grav = 6.5; sparks.drag = 0.25; sparks.floorY = 0.005;
const glow = new Particles(500, 0.05); glow.drag = 0.35;
const dust = new Particles(500, 0.3, false); dust.drag = 0.12; dust.grav = -0.05;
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
    uniforms: { uCol: { value: new THREE.Color(0.72, 0.11, 0.14) }, uHot: { value: new THREE.Color(1.0, 0.85, 0.56) }, uCue: { value: 0 }, uStage: { value: 0 } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.NormalBlending,
    vertexShader: `attribute float aAge, aV; varying float vAge, vV, vD; void main(){ vAge = aAge; vV = aV; vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uCol, uHot; uniform float uCue, uStage; varying float vAge, vV, vD;
      float hh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hh(i), hh(i + vec2(1, 0)), f.x), mix(hh(i + vec2(0, 1)), hh(i + vec2(1, 1)), f.x), f.y); }
      void main(){ float age = clamp(vAge, 0.0, 1.0);
        // Calligraphic silk smear escalating across combo stages I -> IV: obsidian ink inner wake, combed solar-crimson plasma, razor Planck white-gold leading bevel
        float stageN = clamp(uStage / 3.0, 0.0, 1.0);
        float tipLead = smoothstep(0.0, 0.14, age + (vV - 0.5) * 0.14);
        float w = ((0.58 + stageN * 0.16) * pow(max(1.0 - age, 0.0), 0.52)) * tipLead;
        float x = (vV - (1.0 - w)) / max(w, 1e-3);
        if (x < 0.0 || vAge > 1.0) discard;
        float n = n2(vec2(vV * 6.5 + vAge * 2.8, vAge * 11.0)) * 0.58 + n2(vec2(vV * 21.0, vAge * 28.0)) * 0.42;
        float erode = smoothstep(0.14, 1.0, age);
        float keep = smoothstep(erode - 0.075, erode + 0.075, n * 0.68 + x * 0.52);
        if (keep < 0.02) discard;
        float st = n2(vec2(vV * 34.0, vAge * 4.4)) * 0.60 + n2(vec2(vV * 78.0, vAge * 10.2 + 3.0)) * 0.40;
        float heat = pow(max(x, 0.0), mix(1.85, 1.45, stageN)) * (1.0 - 0.52 * age) * (0.66 + 0.74 * st);
        vec3 ink = mix(vec3(0.032, 0.007, 0.015), vec3(0.015, 0.005, 0.014), stageN);
        vec3 midCol = mix(uCol * 1.14, vec3(0.95, 0.24, 0.06) * 1.24, stageN * 0.7);
        vec3 col = mix(ink, midCol, smoothstep(0.05, 0.34, x));
        col = mix(col, vec3(1.0, 0.46, 0.09) * (1.24 + stageN * 0.32), smoothstep(0.22, 0.66, heat));
        float razor = smoothstep(0.84, 0.99, x + st * 0.05) * (1.0 - age * 0.46);
        float twinFil = exp(-pow((x - 0.62) / 0.055, 2.0)) * (0.35 + stageN * 0.65) * (1.0 - age * 0.6) * (0.6 + 0.4 * st);
        vec3 hotCol = mix(uHot, vec3(1.0, 0.96, 0.84), stageN * 0.55);
        col = mix(col, hotCol * (1.58 + uCue * 0.92 + stageN * 0.42), clamp(smoothstep(0.68, 1.0, heat) + razor * 0.84 + twinFil * 0.55, 0.0, 1.0));
        col *= (smoothstep(0.0, 0.22, keep - 0.02) * 0.6 + 0.4) * (0.60 + 0.48 * st);
        float a = keep * mix(0.24, 0.76, smoothstep(0.14, 0.86, x)) * (0.54 + 0.46 * st) * smoothstep(0.0, 0.11, vAge + 0.01) * smoothstep(1.0, 2.0, vD);
        gl_FragColor = vec4(col, a); }`,
  });
  mat.userData.bloom = true;
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; scene.add(mesh);
  return { mesh, pos, age, hist: [], g, mat, on: false };
})();
function updateTrail(t, rootW, tipW, active, lifeDur = 0.15) {
  const h = trail.hist;
  if (active && !trail.on) h.length = 0; // fresh swing: never bridge a polygon from the previous skill's blade!
  trail.on = active;
  if (active) {
    if (h.length && h[0].p.distanceTo(tipW) > 0.82) h.length = 0; // guard against extreme flip/teleport chords
    h.unshift({ r: rootW.clone(), p: tipW.clone(), t });
  }
  while (h.length > 26 || (h.length && t - h[h.length - 1].t > lifeDur)) h.pop();
  if (h.length < 2) {
    trail.age.fill(2);
    trail.g.attributes.aAge.needsUpdate = true;
    return;
  }
  // densify: 4 smooth Catmull-Rom steps (with damped tension so fast flips never produce sharp fin overshoots)
  const d = [];
  const cr = (a, b, c, e, u, k) => {
    const lin = b[k] + (c[k] - b[k]) * u;
    const u2 = u * u, u3 = u2 * u;
    const cat = 0.5 * (2 * b[k] + (-a[k] + c[k]) * u + (2 * a[k] - 5 * b[k] + 4 * c[k] - e[k]) * u2 + (-a[k] + 3 * b[k] - 3 * c[k] + e[k]) * u3);
    return lin * 0.30 + cat * 0.70;
  };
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
    const a = i < d.length ? (t - s.t) / lifeDur : 2; trail.age[i * 2] = trail.age[i * 2 + 1] = a;
  }
  trail.g.attributes.position.needsUpdate = true; trail.g.attributes.aAge.needsUpdate = true;
}

// ---------------------------------------------------------------- VFX: shaped effects
const fx = []; // {mesh, t0, dur, update(u, dt)}
function addFx(mesh, dur, update) { scene.add(mesh); fx.push({ mesh, t: 0, dur, update }); return mesh; }
const solid = (frag, uniforms = {}, side = THREE.DoubleSide) => new THREE.ShaderMaterial({
  uniforms: { uU: { value: 0 }, uA: { value: 1 }, uCol: { value: new THREE.Color(0.2, 1, 0.85) }, ...uniforms },
  transparent: true, depthWrite: false, blending: THREE.NormalBlending, side,
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform float uU, uA; uniform vec3 uCol; varying vec2 vUv;\n${NOISE}\n${frag}` });
const additive = (frag, uniforms = {}, side = THREE.DoubleSide) => new THREE.ShaderMaterial({
  uniforms: { uU: { value: 0 }, uA: { value: 1 }, uCol: { value: new THREE.Color(0.2, 1, 0.85) }, ...uniforms },
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side,
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform float uU, uA; uniform vec3 uCol; varying vec2 vUv;\n${NOISE}\n${frag}` });

// Nguyệt Trảm: a crescent of light thrown along the cut
function crescent(from, to, tilt) {
  const g = new THREE.RingGeometry(0.2, 0.34, 64, 1, -Math.PI * 0.42, Math.PI * 0.84);
  // a solid crescent blade of air: needle tips, thick belly, white-hot leading rim, dark trailing ink,
  // torn away by noise from its back edge as it flies (alpha erosion)
  const m = solid(`void main(){ float r = vUv.y; float t = vUv.x;
    float ends = pow(sin(t * 3.14159), 0.8);
    float thick = 0.12 + 0.88 * ends;
    float x = (r - (1.0 - thick)) / thick;                   // 0 = trailing edge, 1 = leading rim
    if (x < 0.0) discard;
    float n = fbm(vec3(t * 9.0, r * 3.0, uU * 2.0));
    float erode = smoothstep(0.25, 1.0, uU);
    float keep = smoothstep(erode - 0.05, erode + 0.05, n * 0.7 + x * 0.5);
    if (keep < 0.02) discard;
    // speed lines cut into the body along the arc
    float lines = step(0.55, fbm(vec3(t * 2.0, r * 40.0, 0.0)));
    vec3 col = x > 0.84 ? vec3(1.6, 1.6, 1.5) : (x > 0.28 ? uCol * (0.75 + 0.45 * x) * (0.85 + 0.25 * lines) : uCol * 0.1);
    gl_FragColor = vec4(col, keep * uA * (x > 0.28 ? 0.95 : 0.7)); }`);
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
  // air blades: the ring is broken into separate arcs (each a cut of the spin), ramped like the slash;
  // on the ground the same ring is a wall of dust rolling outward
  const m = solid(`uniform float uGround; void main(){ float r = vUv.y, t = vUv.x;
    float seg = fbm(vec3(t * 7.0, 0.0, 3.0)); float arcs = smoothstep(0.42, 0.5, seg);
    float n = fbm(vec3(t * 40.0, r * 2.0, uU * 3.0));
    float erode = smoothstep(0.2, 1.0, uU);
    if (uGround > 0.5) {
      float keep = smoothstep(erode - 0.05, erode + 0.05, n * 0.8 + r * 0.3) * smoothstep(0.0, 0.25, r);
      if (keep < 0.02) discard;
      vec3 col = uCol * 0.4 * mix(0.6, 1.0, step(0.55, r + (n - 0.5) * 0.3));
      gl_FragColor = vec4(col, keep * uA * 0.3); return; }
    float keep = arcs * smoothstep(erode - 0.05, erode + 0.05, n * 0.6 + r * 0.5);
    if (keep < 0.02) discard;
    vec3 col = r > 0.82 ? vec3(1.5, 1.6, 1.55) : (r > 0.35 ? uCol * (0.7 + 0.4 * r) : uCol * 0.1);
    gl_FragColor = vec4(col, keep * uA * (r > 0.35 ? 0.92 : 0.65)); }`, { uGround: { value: ground ? 1 : 0 } });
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
    gl_FragColor = vec4(mix(uCol, vec3(1.0, 0.85, 0.55), 0.25 * ring1) * a2 * 1.0, 1.0); }`);
  m.uniforms.uCol.value.copy(col);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), m);
  mesh.rotation.x = -Math.PI / 2; mesh.position.set(center.x, 0.004, center.z); mesh.renderOrder = 2;
  addFx(mesh, dur, (u) => { m.uniforms.uU.value = u * dur; m.uniforms.uA.value = Math.min(1, u * 12) * (1 - smooth(clamp((u - 0.55) / 0.45, 0, 1))); });
}
// radial ground cracks, glowing from inside then cooling from gold to dark
function cracks(center, radius, dur) {
  const m = solid(`void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p), a = atan(p.y, p.x);
    vec2 q = vec2(a * 3.0, log(r + 0.05) * 3.5);
    float c = 1.0 - smoothstep(0.0, 0.05, vborder(q * 1.4));
    float radial = 1.0 - smoothstep(0.0, 0.03, abs(fract(a * 9.0 / 6.2832 + fbm(vec3(r * 6.0, 0.0, 0.0)) * 0.6) - 0.5) * r * 2.0);
    float reach = step(r, 0.25 + 0.75 * smoothstep(0.0, 0.12, uU));
    float v = max(c * 0.8, radial * 0.6) * reach * smoothstep(1.0, 0.6, r);
    // a fracture is a dark gap; only its thin core shows the heat, which cools from gold to nothing
    float core = 1.0 - smoothstep(0.0, 0.018, vborder(q * 1.4));
    float heat = (1.0 - smoothstep(0.0, 0.7, uU)) * core;
    vec3 col = mix(vec3(0.012, 0.012, 0.014), vec3(1.6, 0.9, 0.35), heat);
    float al = v * (0.85 * smoothstep(1.0, 0.75, uU) + heat);
    if (al < 0.01) discard;
    gl_FragColor = vec4(col, clamp(al, 0.0, 1.0)); }`);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), m);
  mesh.rotation.x = -Math.PI / 2; mesh.position.set(center.x, 0.006, center.z); mesh.renderOrder = 3;
  addFx(mesh, dur, (u) => { m.uniforms.uU.value = u; m.uniforms.uA.value = 1; });
}
// a fissure of light running along the ground from the slam to the obelisk
function fissure(from, to, dur) {
  const len = from.distanceTo(to);
  const m = additive(`void main(){ float x = vUv.x, y = vUv.y - 0.5;
    float wob = (fbm(vec3(x * 14.0, 0.0, 0.0)) - 0.5) * 0.5;
    float line = smoothstep(0.09, 0.0, abs(y - wob * 0.6));
    float head = smoothstep(uU + 0.02, uU - 0.05, x);
    float v = line * head * uA;
    gl_FragColor = vec4(mix(vec3(1.0, 0.8, 0.4), uCol, x) * v * 1.2, 1.0); }`);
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
    gl_FragColor = vec4(mix(uCol, vec3(1.0), core * 0.5) * core * fall * flick * uA * 0.55, 1.0); }`);
  m.uniforms.uCol.value.copy(col);
  const g = new THREE.CylinderGeometry(0.22, 0.32, h, 32, 1, true); g.translate(0, h / 2, 0);
  const mesh = new THREE.Mesh(g, m); mesh.position.copy(center);
  addFx(mesh, dur, (u) => { m.uniforms.uU.value = u * dur; m.uniforms.uA.value = Math.min(1, u * 14) * (1 - u) ** 2; mesh.scale.set(1 + u * 0.6, 1, 1 + u * 0.6); });
}
// hit star: a hard-edged four-point flash at the contact point (astroid shape |x|^k+|y|^k<1),
// white core, coloured edge, dark outline; it pops in one frame and erodes in about four
function hitStar(pos, col, size, rot = Math.random() * 0.6 - 0.3) {
  const m = solid(`void main(){ vec2 p = (vUv - 0.5) * 2.0;
    float s1 = pow(abs(p.x), 0.55) + pow(abs(p.y), 0.55);
    vec2 r = mat2(0.7071, -0.7071, 0.7071, 0.7071) * p * 1.7;
    float s2 = pow(abs(r.x), 0.55) + pow(abs(r.y), 0.55);
    float s = min(s1, s2);
    float n = fbm(vec3(p * 4.0, uU * 3.0));
    float edge = 1.0 - uU * 0.55 + (n - 0.5) * 0.25 * uU;
    if (s > edge) discard;
    float x = s / edge;
    vec3 c = x < 0.45 ? vec3(1.8, 1.8, 1.7) : (x < 0.88 ? uCol * 1.3 : vec3(0.01));
    gl_FragColor = vec4(c, uA); }`);
  m.uniforms.uCol.value.copy(col); m.depthTest = false;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m); mesh.position.copy(pos); mesh.renderOrder = 10; mesh.frustumCulled = false;
  addFx(mesh, 0.16, (u) => { mesh.quaternion.copy(camera.quaternion); mesh.rotateZ(rot);
    const k = size * (u < 0.2 ? 0.6 + 2.6 * u : 1.12 - 0.3 * (u - 0.2)); mesh.scale.set(k, k * (1.0 + 0.4 * u), 1); m.uniforms.uU.value = u; m.uniforms.uA.value = 1; });
}
// impact light: a real point light so the stone, the floor and the character catch the flash
const lights = [];
function flashLight(pos, col, intensity, dur, dist = 4) {
  vfx.light({ pos, color: new THREE.Color(col), intensity, dist, dur }); // pooled: a new PointLight would recompile every lit material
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
const camera = new THREE.PerspectiveCamera(46, 1, 0.02, 60);
composer.addPass(new RenderPass(scene, camera));
// Selective bloom (the three.js selective-bloom recipe): a second, half-resolution composer renders the
// scene with every opaque surface swapped for black (so it still occludes) and every non-additive
// transparent hidden, leaving only the additive VFX and the materials flagged userData.bloom. The
// UnrealBloomPass runs on that alone (threshold 0.85 on linear HDR, strength 1.2, radius 0.55), and the
// result is added back before grading. Only the HDR fire cores (2.5-4x) glow; the character stays crisp.
const bloomComposer = new EffectComposer(renderer); bloomComposer.renderToScreen = false;
bloomComposer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.66, 0.36, 1.02); bloomComposer.addPass(bloom);
const BLOOM_BLACK = new THREE.MeshBasicMaterial({ color: 0x000000, fog: false });
const _bloomHidden = [], _bloomSwapped = [];
function renderBloom() {
  const bg = scene.background, fog = scene.fog; scene.background = null; scene.fog = null;
  scene.traverseVisible((o) => {
    if (!o.material || !(o.isMesh || o.isPoints || o.isLine || o.isSprite)) return;
    const m = o.material;
    if (!Array.isArray(m) && (m.userData.bloom || m.blending === THREE.AdditiveBlending)) return;
    if (o.isMesh && !(Array.isArray(m) ? m.some(x => x.transparent) : m.transparent)) { _bloomSwapped.push(o, m); o.material = BLOOM_BLACK; }
    else { _bloomHidden.push(o); o.visible = false; }
  });
  bloomComposer.render();
  for (let i = 0; i < _bloomSwapped.length; i += 2) _bloomSwapped[i].material = _bloomSwapped[i + 1];
  for (const o of _bloomHidden) o.visible = true;
  _bloomSwapped.length = 0; _bloomHidden.length = 0;
  scene.background = bg; scene.fog = fog;
}
const bloomMix = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, tBloom: { value: null } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse, tBloom; varying vec2 vUv; void main(){ gl_FragColor = texture2D(tDiffuse, vUv) + vec4(texture2D(tBloom, vUv).rgb, 0.0); }`,
});
// the glow alone (the composited mip chain inside the pass), so the VFX are not added to the frame twice;
// set after construction: ShaderPass cannot clone a render-target texture
bloomMix.uniforms.tBloom.value = bloom.renderTargetsHorizontal[0].texture;
composer.addPass(bloomMix);
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, tBloom: { value: null }, uAb: { value: 0 }, uVig: { value: 1 }, uDark: { value: 0 }, uFlash: { value: 0 }, uHeat: { value: 0 }, uImp: { value: 0 }, uInv: { value: 0 }, uImpCol: { value: new THREE.Color(1, 1, 1) },
    uW0: { value: new THREE.Vector4(0, 0, 0, 0) }, uW1: { value: new THREE.Vector4(0, 0, 0, 0) }, uSpeed: { value: 0 }, uSpeedC: { value: new THREE.Vector2(0.5, 0.5) }, uAspect: { value: 1 }, uTime: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  // runs before tone mapping (linear HDR): thermal heat-haze air mirage, shockwave refraction, chromatic split, cinema halation, anamorphic streak, filmic split-tone & micro-grain
  fragmentShader: `uniform sampler2D tDiffuse, tBloom; uniform float uAb, uVig, uDark, uFlash, uHeat, uImp, uInv, uSpeed, uAspect, uTime; uniform vec3 uImpCol; uniform vec4 uW0, uW1; uniform vec2 uSpeedC; varying vec2 vUv;
    float hs(float x){ return fract(sin(x * 91.17) * 43758.5453); }
    float hs2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    // a shockwave bends the picture behind it: a thin refracting band (Gaussian in radius) pushes pixels outward
    vec2 wave(vec2 uv, vec4 w){ if (w.w <= 0.0) return uv; vec2 d = uv - w.xy; d.x *= uAspect; float r = length(d);
      float band = exp(-pow((r - w.z) / 0.018, 2.0)) * w.w * smoothstep(0.04, 0.12, w.z); vec2 dir = r > 1e-4 ? d / r : vec2(0.0); dir.x /= uAspect; return uv - dir * band * 0.035; }
    void main(){ vec2 c = vUv - 0.5; float d = dot(c, c);
      vec2 uv = wave(wave(vUv, uW0), uW1);
      // Real-world thermal heat-haze refraction rising above active flames & lava (masked cleanly by selective fire bloom!)
      if (uHeat > 0.01) {
        vec3 bl = texture2D(tBloom, uv).rgb;
        float heatMask = smoothstep(0.04, 0.42, dot(bl, vec3(0.35, 0.55, 0.10))) * uHeat;
        float h1 = sin(uv.y * 54.0 - uTime * 11.5 + uv.x * 18.0) * cos(uv.x * 41.0 + uTime * 7.2);
        float h2 = sin(uv.y * 92.0 - uTime * 16.0 - uv.x * 29.0);
        uv += vec2(h1 * 0.0024 + h2 * 0.0012, h2 * 0.0016) * heatMask;
      }
      vec2 o = c * uAb * 0.012;
      vec3 col = vec3(texture2D(tDiffuse, uv + o).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - o).b);
      // Physical 35mm cinema lens anamorphic streak + warm crimson-amber film halation strictly on HDR fire/eclipse peaks
      vec3 ana = vec3(0.0), hal = vec3(0.0);
      for (int k = -2; k <= 2; k++) {
        if (k == 0) continue;
        vec3 s = texture2D(tDiffuse, uv + vec2(float(k) * 0.011, 0.0)).rgb;
        float sl = dot(s, vec3(0.2126, 0.7152, 0.0722));
        float w = (k == -1 || k == 1) ? 0.34 : 0.16;
        ana += max(s - vec3(1.28), vec3(0.0)) * smoothstep(1.25, 2.2, sl) * w;
        vec3 sv = texture2D(tDiffuse, uv + vec2(0.0, float(k) * 0.007)).rgb;
        float svl = dot(sv, vec3(0.2126, 0.7152, 0.0722));
        hal += (max(s - vec3(1.38), vec3(0.0)) * smoothstep(1.35, 2.4, sl) + max(sv - vec3(1.38), vec3(0.0)) * smoothstep(1.35, 2.4, svl)) * w * 0.5;
      }
      col += ana * vec3(1.0, 0.72, 0.40) * 0.24 + hal * vec3(1.0, 0.22, 0.08) * 0.18;
      // anime speed lines converging on the action: thin, random, re-drawn 24 times a second
      if (uSpeed > 0.0) { vec2 s = vUv - uSpeedC; s.x *= uAspect; float a = atan(s.y, s.x), rr = length(s);
        float id = floor(a * 95.0); float on = step(0.86, hs(id + floor(uTime * 24.0) * 13.0));
        float thin = 1.0 - smoothstep(0.0, 0.35, abs(fract(a * 95.0) - 0.5) * 2.0 - 0.3);
        float lines = on * thin * smoothstep(0.3 + 0.18 * hs(id), 0.7, rr);
        col = mix(col, vec3(0.95, 0.97, 1.0), lines * uSpeed * 0.4); }
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      // AgX-inspired cinema highlight shoulder: keeps super-hot fire & lava richly amber-gold instead of pastel peach-white under ACES
      if (lum > 1.25) {
        float ex = lum - 1.25;
        float comp = 1.25 + ex / (1.0 + ex * 0.42);
        vec3 warmPeak = mix(col * (comp / max(lum, 1e-4)), vec3(1.0, 0.56, 0.18) * comp, smoothstep(1.25, 3.6, lum) * 0.24);
        col = warmPeak;
        lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      }
      // Velvety cinema dark-toe contrast: crushes subtle bloom bleed so the Black Sun interior & dark volcanic soot stay pure abyssal obsidian black
      float toeCut = mix(0.036, 0.115, uDark);
      float toeFloor = mix(0.36, 0.045, uDark);
      col *= mix(toeFloor, 1.0, smoothstep(0.0, toeCut, lum));
      // Filmic split-tone & micro-contrast: cool moonlit shadows, rich fiery warm mid-highlights
      col = mix(col, col * vec3(0.82, 0.95, 1.15), smoothstep(0.28, 0.0, lum) * 0.64);
      col = mix(col, col * vec3(1.07, 1.01, 0.93), smoothstep(0.40, 1.25, lum) * 0.24);
      col *= 1.0 - uVig * smoothstep(0.12, 0.60, d) * 0.54;
      col *= 1.0 - uDark * 0.42;
      col += vec3(1.0, 0.80, 0.50) * uFlash * exp(-d * 42.0) * 1.02;
      // Subtle 35mm photographic sensor micro-grain (eliminates 8-bit shadow banding in dark volcanic smoke)
      float grain = (hs2(floor(vUv * vec2(1280.0, 720.0)) + fract(uTime * 17.3)) - 0.5) * 0.011;
      col += grain * smoothstep(0.85, 0.0, lum);
      // impact frame: two or three frames reduced to two tones by luminance (the hand-drawn hit frame);
      // the very first is inverted (light becomes ink)
      if (uImp > 0.0) { float l = dot(col, vec3(0.2126, 0.7152, 0.0722)); float t = step(0.16, l);
        vec3 two = mix(vec3(0.015, 0.012, 0.02), uImpCol * 1.4, uInv > 0.5 ? 1.0 - t : t);
        col = mix(col, two, uImp); }
      gl_FragColor = vec4(col, 1.0); }`,
});
grade.uniforms.tBloom.value = bloom.renderTargetsHorizontal[0].texture;
composer.addPass(grade);
composer.addPass(new OutputPass());
// ---------------------------------------------------------------- audio
const SFX = ['music', 'wind', 'whoosh1', 'crescent', 'impact1', 'spin', 'impact2', 'leap', 'slam', 'crack', 'charge', 'dash', 'cut', 'shatter', 'sheathe',
  // the fire layers, each on the frame of the effect it voices: flame sweep, whirling ring, erupting spike, falling rock, void suck-in, eclipse drone, blast, lava, implosion
  'fire_whoosh', 'vortex_roar', 'flame_erupt', 'debris', 'void_suck', 'eclipse_hum', 'eclipse_boom', 'lava_crackle', 'void_collapse'];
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

// ==================================================================================== PLAY
// Everything above is shared with the combo page. Below: a third-person controller with a
// procedural human gait, an overlap (follow-through) layer for the whole body, and the four
// skills replayed from the combo's key tracks in the character's own frame.

let playing = false, slowMo = false, timeScale = 1, realT = 0, simT = 0, freeze = 0;
const lerp = (a, b, u) => a + (b - a) * u;
const smooth01 = (x) => smooth(clamp(x, 0, 1));
const rotY = (v, yaw) => { const c = Math.cos(yaw), s = Math.sin(yaw); return V(v.x * c + v.z * s, v.y, -v.x * s + v.z * c); };
const angDiff = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
const frac = (x) => x - Math.floor(x);
const G = 9.8, ANKLE = 0.065, BODY_R = 0.22; // exact ankle joint height of the sculpted 1.10m heroic executioner


// ---------------------------------------------------------------- world: rune obelisks and a ring of broken columns
const FR = 40;
const colliders = []; // {x, z, r, on()}
const targets = [];
const decorStones = []; // rune obelisks standing round the arena as scenery
class Target {
  constructor(x, z, decor = false) {
    this.home = V(x, 0, z);
    this.U = { uHit: { value: 0 }, uCrack: { value: 0 }, uTime: FU.uTime, uCharge: { value: 0 }, uCut: { value: 0 } };
    this.mat = stoneMaterial(true, this.U);
    this.g = new THREE.Group(); this.g.position.copy(this.home); scene.add(this.g);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.3, 0.1, 8, 1), this.mat); base.position.y = 0.05;
    const step = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.06, 8, 1), this.mat); step.position.y = 0.13;
    const sg = new THREE.CylinderGeometry(0.105, 0.155, 0.78, 4, 12); sg.translate(0, 0.55, 0);
    const shaft = new THREE.Mesh(sg, this.mat); shaft.rotation.y = Math.PI / 4;
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.2, 4, 1), this.mat); cap.position.y = 1.04; cap.rotation.y = Math.PI / 4;
    for (const m of [base, step, shaft, cap]) { m.castShadow = m.receiveShadow = true; this.g.add(m); }
    this.fr = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.mat, FR);
    this.fr.castShadow = true; this.fr.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.fr.visible = false; this.fr.frustumCulled = false; scene.add(this.fr);
    this.frag = [];
    for (let i = 0; i < FR; i++) {
      const level = Math.floor(i / 4), col = i % 4, y = 0.2 + level * 0.088, w = 0.155 - level * 0.005;
      this.frag.push({ p0: V((col % 2 ? 1 : -1) * w * 0.25, y, (col < 2 ? 1 : -1) * w * 0.25), p: V(), v: V(), q: new THREE.Quaternion(), w: V(),
        s: V(w * 0.5, 0.085, w * 0.5).multiplyScalar(0.98 + Math.random() * 0.08) });
    }
    this.state = 'alive'; this.t = 0; this.vel = V(); this.off = V();
    colliders.push({ x, z, r: 0.32, on: () => this.state !== 'broken' });
    if (decor) decorStones.push(this); else targets.push(this);
  }
  get alive() { return this.state === 'alive'; }
  hit(k, push) {
    if (!this.alive) return;
    this.U.uHit.value = 1; this.U.uCrack.value = Math.min(1, this.U.uCrack.value + k);
    this.vel.addScaledVector(push, 1);
  }
  shatter(dir) {
    if (!this.alive) return;
    this.state = 'broken'; this.t = 0; this.g.visible = false; this.fr.visible = true; this.U.uCut.value = 0;
    for (const f of this.frag) {
      f.p.copy(f.p0).add(this.home);
      const out = V(f.p0.x, 0, f.p0.z).normalize(), sp = 1.2 + Math.random() * 2.0;
      f.v.set(out.x * sp + dir.x * (0.4 + Math.random() * 0.8), 1.2 + f.p0.y * 2.2 + Math.random() * 1.2, out.z * sp + dir.z * (0.4 + Math.random() * 0.8));
      f.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(14); f.q.identity();
    }
  }
  update(dt, rdt) {
    const U = this.U;
    U.uHit.value = Math.max(0, U.uHit.value - rdt * 4);
    // a stiff, lightly damped spring: struck stone rocks back on its base
    this.vel.addScaledVector(this.off, -260 * dt).multiplyScalar(Math.exp(-9 * dt)); this.off.addScaledVector(this.vel, dt);
    if (this.state !== 'broken') {
      this.g.rotation.x = this.off.z * 0.12; this.g.rotation.z = -this.off.x * 0.12;
      if (U.uCut.value > 0) U.uCut.value = 0.75 + 0.25 * Math.sin(simT * 40);
    }
    if (this.state === 'broken') {
      this.t += dt;
      const m4 = new THREE.Matrix4();
      const sink = smooth01((this.t - 3.2) / 1.2) * 0.25; // the rubble settles into the dust before the stone regrows
      this.frag.forEach((f, i) => {
        f.v.y -= G * dt; f.p.addScaledVector(f.v, dt);
        const hh = f.s.y * 0.5 - sink;
        if (f.p.y < hh) { f.p.y = hh; f.v.y *= -0.25; f.v.x *= 0.6; f.v.z *= 0.6; f.w.multiplyScalar(0.6); }
        kick(f.p, f.v, f.w, 0.22);
        f.q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(f.w.x * dt, f.w.y * dt, f.w.z * dt)));
        this.fr.setMatrixAt(i, m4.compose(f.p, f.q, f.s));
      });
      this.fr.instanceMatrix.needsUpdate = true;
      if (this.t > 4.4) {
        // the rune stone grows back out of the floor
        this.state = 'rising'; this.t = 0; this.fr.visible = false; this.g.visible = true;
        U.uCrack.value = 0; U.uHit.value = 0.6;
        for (let i = 0; i < 40; i++) { const a = Math.random() * TAU, s = 0.3 + Math.random() * 0.5;
          dust.emit([this.home.x + Math.cos(a) * 0.25, 0.04, this.home.z + Math.sin(a) * 0.25], [Math.cos(a) * s, 0.1 + Math.random() * 0.2, Math.sin(a) * s], 1.2, [0.33, 0.33, 0.34], 1); }
      }
    }
    if (this.state === 'rising') {
      this.t += dt; const u = smooth01(this.t / 0.9);
      this.g.position.set(this.home.x, -1.15 * (1 - u), this.home.z);
      if (u >= 1) { this.state = 'alive'; this.g.position.copy(this.home); }
    } else if (this.state === 'alive') this.g.position.set(this.home.x + this.off.x * 0.06, 0, this.home.z + this.off.z * 0.06);
  }
}
// the rune obelisks now stand back at the arena's edge, as in the concept sheets
new Target(0, 5.7, true); new Target(-4.1, 4.2, true); new Target(4.2, 4.0, true); new Target(-5.3, 0.9, true); new Target(5.4, 0.6, true);

// ---------------------------------------------------------------- training dummies
// A straw man on a weighted iron-bound base: the base is heavy and round, so a hit rocks him and a pull
// slides him across the floor; a stun knocks him a hand's breadth into the air. His tag shows the Eclipse
// marks he carries, and every hit throws a damage number.
const dummyTex = (() => {
  const mk = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t; };
  const rnd = (() => { let s = 11; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
  // straw: thousands of thin stalks in sun-bleached ochre, mostly running along the binding
  const straw = mk(256, 256, (g, w, h) => {
    g.fillStyle = '#6b5226'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { const x = rnd() * w, y = rnd() * h, l = 10 + rnd() * 34, a = Math.PI / 2 + (rnd() - 0.5) * 0.35, L = 40 + rnd() * 45;
      g.strokeStyle = `hsl(${38 + rnd() * 10},${45 + rnd() * 25}%,${L}%)`; g.lineWidth = 0.6 + rnd() * 1.2; g.globalAlpha = 0.55 + rnd() * 0.45;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
    g.globalAlpha = 1;
  });
  // burlap: an over-under weave of coarse jute with slubs
  const burlap = mk(128, 128, (g, w, h) => {
    g.fillStyle = '#5c4630'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) { const over = ((x + y) / 4) % 2 === 0, L = 34 + rnd() * 14;
      g.fillStyle = `hsl(32,${28 + rnd() * 10}%,${over ? L + 6 : L - 4}%)`; g.fillRect(x, y, over ? 4 : 3, over ? 3 : 4); }
  });
  // wood: long grain with a few knots
  const wood = mk(64, 256, (g, w, h) => {
    g.fillStyle = '#4a3322'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) { const x = rnd() * w; g.strokeStyle = `hsla(25,40%,${18 + rnd() * 16}%,0.6)`; g.lineWidth = 0.5 + rnd() * 1.5;
      g.beginPath(); g.moveTo(x, 0); for (let y = 0; y <= h; y += 16) g.lineTo(x + Math.sin(y * 0.03 + i) * 2, y); g.stroke(); }
  });
  return { straw, burlap, wood };
})();
const dummyMats = {
  straw: new THREE.MeshStandardMaterial({ map: dummyTex.straw, roughness: 0.95 }),
  burlap: new THREE.MeshStandardMaterial({ map: dummyTex.burlap, roughness: 1 }),
  wood: new THREE.MeshStandardMaterial({ map: dummyTex.wood, roughness: 0.8 }),
  iron: new THREE.MeshStandardMaterial({ color: 0x2a2826, roughness: 0.55, metalness: 0.85 }),
  rope: new THREE.MeshStandardMaterial({ color: 0x7a6440, roughness: 1 }),
  stitch: new THREE.MeshStandardMaterial({ color: 0x1a1210, roughness: 1 }),
  rag: new THREE.MeshStandardMaterial({ color: 0x5a0a10, roughness: 0.9, side: THREE.DoubleSide }),
};
const tagLayer = document.createElement('div'); tagLayer.id = 'tags'; document.body.appendChild(tagLayer);
const dummies = [];
class Dummy {
  constructor(x, z) {
    this.pos = V(x, 0, z); this.home = this.pos; this.spawn = V(x, 0, z);
    this.vel = V(); this.off = V(); this.offV = V(); this.y = 0; this.vy = 0;
    this.marks = 0; this.markT = 0; this.stun = 0; this.slow = 0; this.pulled = 0; this.hitFlash = 0; this.face = 0;
    this.g = new THREE.Group(); scene.add(this.g);
    const body = new THREE.Group(); this.g.add(body); this.body = body;
    const M = dummyMats, add = (m, parent = body) => { m.castShadow = m.receiveShadow = true; parent.add(m); return m; };
    // weighted base: an iron-bound oak disc
    add(new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.07, 28), M.wood)).position.y = 0.035;
    add(new THREE.Mesh(new THREE.TorusGeometry(0.212, 0.012, 6, 32), M.iron)).rotation.x = Math.PI / 2;
    body.children[1].position.y = 0.05;
    for (let i = 0; i < 6; i++) { const r = add(new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 4), M.iron)); const a = i / 6 * TAU; r.position.set(Math.cos(a) * 0.2, 0.072, Math.sin(a) * 0.2); }
    // post
    add(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.42, 10), M.wood)).position.y = 0.26;
    // straw torso: a lathe with a barrel bulge, bound by three rope bands
    const prof = []; for (let i = 0; i <= 14; i++) { const t = i / 14; prof.push(new THREE.Vector2(0.075 + 0.05 * Math.sin(t * Math.PI) ** 0.8 + 0.006 * Math.sin(t * 40), t * 0.34)); }
    const torso = add(new THREE.Mesh(new THREE.LatheGeometry(prof, 28), M.straw)); torso.position.y = 0.3;
    for (const [y, r] of [[0.34, 0.098], [0.46, 0.126], [0.6, 0.104]]) add(new THREE.Mesh(new THREE.TorusGeometry(r, 0.01, 6, 28), M.rope)).position.y = y, body.children[body.children.length - 1].rotation.x = Math.PI / 2;
    // crossbar arms wrapped in straw, tied at the ends
    const arm = add(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.44, 10), M.straw)); arm.rotation.z = Math.PI / 2; arm.position.y = 0.55;
    for (const sx of [-1, 1]) { const t = add(new THREE.Mesh(new THREE.TorusGeometry(0.037, 0.008, 6, 16), M.rope)); t.rotation.y = Math.PI / 2; t.position.set(sx * 0.19, 0.55, 0);
      const tuft = add(new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.06, 10, 1, true), M.straw)); tuft.rotation.z = -sx * Math.PI / 2; tuft.position.set(sx * 0.245, 0.55, 0); }
    // burlap head with a stitched cross for eyes, tied at the neck
    const head = add(new THREE.Mesh(new THREE.SphereGeometry(0.085, 20, 14), M.burlap)); head.position.y = 0.73; head.scale.set(1, 1.08, 0.95);
    add(new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.009, 6, 16), M.rope)).position.y = 0.655; body.children[body.children.length - 1].rotation.x = Math.PI / 2;
    for (const sx of [-1, 1]) for (const r of [0.7, -0.7]) { const st = add(new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.006, 0.006), M.stitch)); st.position.set(sx * 0.032, 0.745, 0.079); st.rotation.z = r; }
    // a strip of old crimson rag knotted to one arm
    const rag = add(new THREE.Mesh(new THREE.PlaneGeometry(0.035, 0.12, 1, 4), M.rag)); rag.position.set(0.15, 0.49, 0.03); rag.rotation.set(0, 0.3, 0.15); this.rag = rag;
    // Eclipse Mark (Án Tử) 3D ground sigil: flame-broken eclipse arcs + 3 orbiting crescent pips (no compass circles)
    this.sigilMat = new THREE.ShaderMaterial({
      uniforms: { uTime: FU.uTime, uMarks: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform float uTime, uMarks; varying vec2 vUv;
        void main(){
          if (uMarks < 0.5) discard;
          vec2 p = vUv * 2.0 - 1.0; float r = length(p), a = atan(p.y, p.x);
          float full = step(2.5, uMarks);
          float rot = a + uTime * (1.1 + full * 1.45);
          float warp = (sin(a * 5.0 - uTime * 2.4) * 0.50 + sin(a * 11.0 + uTime * 3.7) * 0.34 + sin(a * 17.0 - uTime * 5.3) * 0.16) * 0.044;
          float rw = r + warp;
          float breakMask = smoothstep(0.18, 0.78, 0.5 + 0.5 * sin(rot * 3.0 + sin(rot * 6.0) * 0.4));
          float ring = exp(-abs(rw - 0.76) * 32.0) * (0.45 + 0.65 * breakMask) + exp(-abs(rw - 0.54) * 40.0) * 0.52 * full * (0.35 + 0.65 * breakMask);
          float pips = smoothstep(0.84, 0.99, cos(rot * 3.0)) * exp(-abs(rw - 0.76) * 16.0);
          float pulse = 0.74 + 0.26 * sin(uTime * (4.0 + full * 5.0));
          vec3 col = mix(vec3(0.92, 0.12, 0.14), vec3(1.32, 0.78, 0.26), full * (0.55 + 0.45 * pips));
          float f = (ring * (0.46 + 0.54 * full) + pips * 0.92) * pulse * smoothstep(1.0, 0.84, r);
          if (f < 0.01) discard;
          gl_FragColor = vec4(col * f * (0.42 + 0.18 * uMarks), 1.0);
        }`,
    });
    this.sigil = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.72), this.sigilMat);
    this.sigil.rotation.x = -Math.PI / 2; this.sigil.position.y = 0.016; this.sigil.renderOrder = 3;
    this.g.add(this.sigil);
    // tag: marks and state
    this.tag = document.createElement('div'); this.tag.className = 'dtag';
    this.tag.innerHTML = '<div class="pips"><i></i><i></i><i></i></div><div class="st"></div>'; tagLayer.appendChild(this.tag);
    this.pips = [...this.tag.querySelectorAll('.pips i')]; this.st = this.tag.querySelector('.st');
    this.col = { get x() { return 0; }, get z() { return 0; }, r: 0.21, on: () => true };
    const self = this; Object.defineProperty(this.col, 'x', { get: () => self.pos.x }); Object.defineProperty(this.col, 'z', { get: () => self.pos.z });
    colliders.push(this.col);
    this.state = 'alive';
    dummies.push(this); targets.push(this);
  }
  get alive() { return true; }
  center(y = 0.45) { return V(this.pos.x, y + this.y, this.pos.z); }
  hit(k, push) { this.offV.addScaledVector(push, 2.2); this.hitFlash = 1; }
  addMark(n = 1) { this.marks = Math.min(COMBO.max_eclipse_marks, this.marks + n); this.markT = COMBO.mark_duration_sec; }
  update(dt) {
    // marks expire together after mark_duration_sec without a fresh application
    if (this.marks > 0) { this.markT -= dt; if (this.markT <= 0) this.marks = 0; }
    this.sigilMat.uniforms.uMarks.value = this.marks;
    this.sigil.position.y = 0.016 - this.y;
    this.stun = Math.max(0, this.stun - dt); this.slow = Math.max(0, this.slow - dt); this.pulled = Math.max(0, this.pulled - dt);
    // sliding on an iron-shod base: Coulomb friction, a little slower in the molten zone
    const sp = this.vel.length(), fr = 6 * dt;
    if (sp > fr) this.vel.multiplyScalar((sp - fr) / sp); else this.vel.set(0, 0, 0);
    if (this.slow > 0) this.vel.multiplyScalar(1 - 0.35 * Math.min(1, dt * 8));
    this.pos.addScaledVector(this.vel, dt);
    // knocked up: ballistic hop, a thud on landing
    if (this.y > 0 || this.vy > 0) { this.vy -= G * dt; this.y += this.vy * dt; if (this.y <= 0) { this.y = 0; this.vy = 0; this.offV.x += (Math.random() - 0.5) * 2; } }
    // keep clear of the executioner, the stones and each other, and inside the arena
    for (const c of colliders) { if (c === this.col || !c.on()) continue; const dx = this.pos.x - c.x, dz = this.pos.z - c.z, d = Math.hypot(dx, dz), m = c.r + this.col.r;
      if (d < m && d > 1e-5) { const k = (m - d) / d; this.pos.x += dx * k; this.pos.z += dz * k; const vn = (this.vel.x * dx + this.vel.z * dz) / d; if (vn < 0) { this.vel.x -= vn * dx / d; this.vel.z -= vn * dz / d; } } }
    { const dx = this.pos.x - ch.pos.x, dz = this.pos.z - ch.pos.z, d = Math.hypot(dx, dz), m = BODY_R + this.col.r; if (d < m && d > 1e-5) { const k = (m - d) / d; this.pos.x += dx * k; this.pos.z += dz * k; } }
    const r = Math.hypot(this.pos.x, this.pos.z), RM = ARENA_R - 0.4; if (r > RM) this.pos.multiplyScalar(RM / r);
    // a weighted base rocks back upright: a stiff, lightly damped spring on the tilt
    this.offV.addScaledVector(this.off, -120 * dt).multiplyScalar(Math.exp(-5 * dt)); this.off.addScaledVector(this.offV, dt);
    const stunWob = this.stun > 0 ? Math.sin(simT * 9) * 0.12 * Math.min(1, this.stun * 2) : 0;
    this.g.position.set(this.pos.x, this.y, this.pos.z);
    this.body.rotation.set(clamp(this.off.z * 0.35, -0.6, 0.6), this.face, clamp(-this.off.x * 0.35, -0.6, 0.6) + stunWob);
    this.rag.rotation.z = 0.15 + Math.sin(simT * 3 + this.pos.x) * 0.15 - this.off.x * 0.3;
    this.hitFlash = Math.max(0, this.hitFlash - dt * 5);
  }
  drawTag() {
    const p = this.center(1.06).project(camera);
    const vis = p.z < 1 && Math.abs(p.x) < 1.1 && Math.abs(p.y) < 1.1;
    this.tag.style.display = vis ? '' : 'none'; if (!vis) return;
    this.tag.style.transform = `translate(${((p.x + 1) / 2 * innerWidth).toFixed(1)}px,${((1 - p.y) / 2 * innerHeight).toFixed(1)}px)`;
    this.pips.forEach((el, i) => el.classList.toggle('on', i < this.marks));
    this.tag.classList.toggle('full', this.marks >= COMBO.max_eclipse_marks);
    const tags = [];
    if (this.stun > 0) tags.push('CHOÁNG'); if (this.pulled > 0) tags.push('BỊ HÚT'); if (this.slow > 0) tags.push('CHẬM 35%');
    if (this.marks >= COMBO.max_eclipse_marks) tags.unshift('ÁN TỬ');
    this.st.textContent = tags.join(' · ');
  }
}
function damageNumber(p, n, kind = '') {
  const el = document.createElement('div'); el.className = 'dmg ' + kind; el.textContent = Math.round(n);
  tagLayer.appendChild(el);
  // numbers rise beside the target, alternating sides, so they never sit on its mark pips
  const rgt = V(1, 0, 0).applyQuaternion(camera.quaternion).setY(0).normalize(); damageNumber.s = -(damageNumber.s || 1);
  floaters.push({ el, p: p.clone().addScaledVector(rgt, damageNumber.s * (0.2 + Math.random() * 0.08)).add(V(0, -0.12, 0)), t: 0, vx: damageNumber.s * 0.15 });
}
const floaters = [];
function updateFloaters(dt) {
  for (let i = floaters.length - 1; i >= 0; i--) {
    const f = floaters[i]; f.t += dt; f.p.y += dt * (0.9 - f.t * 0.8); f.p.x += f.vx * dt;
    const q = f.p.clone().project(camera);
    f.el.style.transform = `translate(${((q.x + 1) / 2 * innerWidth).toFixed(1)}px,${((1 - q.y) / 2 * innerHeight).toFixed(1)}px) translate(-50%,-50%) scale(${(1 + 0.6 * Math.exp(-f.t * 14)).toFixed(3)})`;
    f.el.style.opacity = f.t < 0.6 ? 1 : Math.max(0, 1 - (f.t - 0.6) / 0.4);
    if (f.t > 1) { f.el.remove(); floaters.splice(i, 1); }
  }
}
new Dummy(0, 1.4); new Dummy(-1.35, 2.15); new Dummy(1.4, 2.05);

// broken columns ringing the arena: weathered drums with jagged tops; they block like the obelisks
const ruinMat = stoneMaterial(false);
{
  const rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU + (rnd() - 0.5) * 0.25, R = 7.6 + rnd() * 0.8, x = Math.sin(a) * R, z = Math.cos(a) * R;
    const h = 0.5 + rnd() * 1.5;
    const g = new THREE.CylinderGeometry(0.24, 0.28, h, 16, 6);
    const pos = g.attributes.position;
    for (let k = 0; k < pos.count; k++) {
      const vx = pos.getX(k), vy = pos.getY(k), vz = pos.getZ(k), ang = Math.atan2(vz, vx);
      // fluting (16 shallow grooves) and a broken, uneven top
      const flute = 1 - 0.05 * Math.pow(Math.abs(Math.cos(ang * 8)), 3);
      let y = vy; if (vy > h / 2 - 0.01) y -= (0.5 + 0.5 * Math.sin(ang * 3 + i)) * 0.22 * rnd();
      pos.setXYZ(k, vx * flute, y, vz * flute);
    }
    g.computeVertexNormals(); g.translate(0, h / 2 + 0.08, 0);
    const col = new THREE.Mesh(g, ruinMat); col.position.set(x, 0, z); col.rotation.y = rnd() * TAU; col.castShadow = col.receiveShadow = true; scene.add(col);
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.08, 0.66), ruinMat); plinth.position.set(x, 0.04, z); plinth.rotation.y = rnd(); plinth.receiveShadow = plinth.castShadow = true; scene.add(plinth);
    colliders.push({ x, z, r: 0.38, on: () => true });
    if (i % 3 === 1) {
      // a fallen drum lying beside its column
      const d = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.5, 16), ruinMat);
      const fx = x - Math.sin(a) * 0.9, fz = z - Math.cos(a) * 0.9;
      d.position.set(fx, 0.24, fz); d.rotation.set(Math.PI / 2, 0, a + 1.2); d.castShadow = d.receiveShadow = true; scene.add(d);
      colliders.push({ x: fx, z: fz, r: 0.34, on: () => true });
    }
  }
}
const ARENA_R = 6.9;

// ---------------------------------------------------------------- character state
const STANCE_FOOT = { L: V(0.115, ANKLE, -0.06), R: V(-0.115, ANKLE, 0.085) };
const ch = { pos: V(0, 0, -0.6), yaw: 0, vel: V(), y: 0, vy: 0, grounded: true, jumpT: 0, mode: 'loco',
  hs: 0, hsv: 0, accF: 0, yawRate: 0, lookYaw: 0, air: 0 };
const feet = { L: { pos: V(), yaw: 0, sw: null, pitch: 0, inSwing: false }, R: { pos: V(), yaw: 0, sw: null, pitch: 0, inSwing: false } };
const gait = { p: 0, moving: false, run: 0, D: 0.6, sf: 0, f: 0, settleCd: 0 };
function footIdeal(side) { const o = STANCE_FOOT[side]; return ch.pos.clone().add(rotY(V(o.x, 0, o.z), ch.yaw)).setY(ANKLE); }
function resetFeet() { for (const s of ['L', 'R']) { feet[s].pos.copy(footIdeal(s)); feet[s].yaw = ch.yaw; feet[s].sw = null; feet[s].pitch = 0; } }
resetFeet();

// collisions: the body is a circle of radius 0.18 on the floor
function collide(p) {
  const push = V();
  for (const c of colliders) {
    if (!c.on()) continue;
    const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), m = c.r + BODY_R;
    if (d < m && d > 1e-5) { const k = (m - d) / d; push.x += dx * k; push.z += dz * k; }
  }
  const r = Math.hypot(p.x + push.x, p.z + push.z);
  if (r > ARENA_R) { const k = ARENA_R / r; push.x += (p.x + push.x) * (k - 1); push.z += (p.z + push.z) * (k - 1); }
  p.add(push); return push;
}
// loose rock on the floor is kicked aside by the feet, not walked through
function kick(p, v, w, r) {
  if (!rig || p.y > 0.14) return;
  for (const s of ['L', 'R']) {
    const f = feet[s].pos, dx = p.x - f.x, dz = p.z - f.z, d = Math.hypot(dx, dz);
    if (d < r * 0.55 && d > 1e-4) { const k = (r * 0.55 - d) / d; p.x += dx * k; p.z += dz * k; v.x += dx / d * 0.9; v.z += dz / d * 0.9; v.y += 0.6; w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(18); }
  }
}

// ---------------------------------------------------------------- overlap layer: tuned martial springs (subtle underdamped whip & follow-through)
class Spring3 {
  constructor(w, zeta = 1) { this.w = w; this.zeta = zeta; this.x = null; this.v = [0, 0, 0]; }
  step(t, dt) {
    if (!this.x) { this.x = t.slice(); return this.x; }
    const w = this.w, z = this.zeta, h = Math.min(dt, 1 / 30);
    for (let k = 0; k < 3; k++) {
      const a = w * w * (t[k] - this.x[k]) - 2 * z * w * this.v[k];
      this.v[k] += a * h;
      this.x[k] += this.v[k] * h;
    }
    return this.x;
  }
}
const sprHips = new Spring3(18, 0.96), sprChest = new Spring3(14.5, 0.78), sprHandR = new Spring3(19, 0.84), sprHand = new Spring3(34, 0.88), sprDir = new Spring3(27, 0.80);

// ---------------------------------------------------------------- input
const keys = new Set();
const joy = { x: 0, y: 0, active: false };
addEventListener('keydown', (e) => {
  if (e.repeat) { if (/^(Key[WASD]|Arrow|Shift)/.test(e.code)) e.preventDefault(); return; }
  keys.add(e.code);
  if (e.code === 'Space') { e.preventDefault(); jump(); }
  if (e.code === 'KeyJ' || e.code === 'KeyK') attack();
  if (e.code === 'KeyC') startAutoCombo();
  if (/^Digit[1-4]$/.test(e.code)) castDirect(+e.code.slice(5) - 1);
  if (e.code === 'KeyT') $('#slow').click();
  if (e.code === 'KeyB') $('#bones').click();
  if (e.code === 'KeyH') $('#help').click();
  if (/^(Arrow|Space)/.test(e.code)) e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
function moveInput() {
  let x = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  let y = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
  let sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
  if (joy.active) { x = joy.x; y = joy.y; sprint = Math.hypot(x, y) > 0.82; }
  else if (pad.active) { x = pad.x; y = pad.y; sprint = pad.sprint; }
  const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; }
  return { x, y, mag: Math.min(1, m), sprint };
}

// ---------------------------------------------------------------- camera (orbit around the character)
const CAM_S3_YAW = -0.6;
// third-person framing: 46° vertical FOV (a natural lens, not the flat 35° tele), the eye about a head above the character looking down ~17°,
// the character a little left of centre (rule of thirds) while exploring and centred while a skill plays, the frame leading the run
const BASE_FOV = 46, SHOULDER = 0.26;
let camShoulder = 1, camDcur = 3.6, camLead = V();
let camYaw = Math.PI, camPitch = 0.3, camDist = 3.6, trauma = 0, camS4 = 0, camS3 = 0, camS2 = 0;
const camT = V(0, 0.6, 0), shakeSeed = Math.random() * 100;
const nz = (x) => Math.sin(x * 1.7) * 0.5 + Math.sin(x * 3.1 + 1.3) * 0.3 + Math.sin(x * 7.3 + 2.1) * 0.2;
function camBasis() { const f = V(-Math.sin(camYaw), 0, -Math.cos(camYaw)); return { f, r: V(-f.z, 0, f.x) }; }

// ---------------------------------------------------------------- HUD
const skillEl = $('#skill'), comboEl = $('#combo'), flashEl = $('#flash');
const dialEl = $('#dial'), dialTxt = $('#dial b'), ROMAN = ['I', 'II', 'III', 'IV'];
const slotEls = [...document.querySelectorAll('.slot[data-skill]')], chainEls = [...document.querySelectorAll('#chain i')];
function showSkill(i, perfect = false) {
  skillEl.classList.toggle('perfect', perfect);
  skillEl.querySelector('.step').textContent = SK[i].step + (perfect ? ' · Đúng nhịp' : ''); skillEl.querySelector('.name').textContent = SK[i].name;
  skillEl.classList.remove('on'); void skillEl.offsetWidth; skillEl.classList.add('on');
  slotEls[i].classList.remove('fire'); void slotEls[i].offsetWidth; slotEls[i].classList.add('fire');
}
let comboN = 0, comboT = 0;
function addHit() {
  comboN++; comboT = 3;
  const el = comboEl.querySelector('.n'); el.textContent = comboN; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
  comboEl.classList.add('on');
}
// impact frames, shockwaves and speed lines (driven in real time, so hit-stop does not hold them)
const post = { imp: 0, impDur: 0, inv: 0, waves: [], speed: 0, flash: 0 };
let fovOff = 0, fovNow = 46;
function impactFrame(col, frames = 3, inverted = true) { post.imp = post.impDur = frames / 60; post.inv = inverted ? 1 / 60 : 0; grade.uniforms.uImpCol.value.copy(col); }
function shockwave(pos, r1, dur, k = 1) { post.waves.unshift({ p: pos.clone(), t: 0, dur, r1, k }); post.waves.length = Math.min(post.waves.length, 2); }
function updatePost(rdt) {
  const U = grade.uniforms;
  post.imp = Math.max(0, post.imp - rdt); post.inv = Math.max(0, post.inv - rdt);
  U.uImp.value = post.imp > 0 ? 1 : 0; U.uInv.value = post.inv > 0 ? 1 : 0;
  ['uW0', 'uW1'].forEach((k, i) => {
    const w = post.waves[i]; if (!w) { U[k].value.w = 0; return; }
    w.t += rdt; const u = w.t / w.dur; if (u >= 1) { U[k].value.w = 0; return; }
    const sp = w.p.clone().project(camera);
    U[k].value.set(sp.x * 0.5 + 0.5, sp.y * 0.5 + 0.5, 0.04 + w.r1 * (1 - (1 - u) ** 2.4), w.k * 0.7 * (1 - u) ** 1.5);
  });
  post.waves = post.waves.filter(w => w.t < w.dur);
  U.uSpeed.value = post.speed; U.uTime.value = simT; U.uAspect.value = camera.aspect;
  if (rig) { const sp = rig.bones.chest.getWorldPosition(V()).project(camera); U.uSpeedC.value.set(sp.x * 0.5 + 0.5, sp.y * 0.5 + 0.5); }
}
function flash(a) { flashEl.style.transition = 'none'; flashEl.style.opacity = a; requestAnimationFrame(() => { flashEl.style.transition = 'opacity .35s'; flashEl.style.opacity = 0; }); }

// ---------------------------------------------------------------- audio extras: footsteps and landings
SFX.push('step', 'land');
function sfxR(name, gain, rate) {
  if (!actx || !soundOn || !bufs[name]) return;
  const s = actx.createBufferSource(); s.buffer = bufs[name]; s.playbackRate.value = rate;
  const g = actx.createGain(); g.gain.value = gain; s.connect(g).connect(actx.destination); s.start();
}

// ---------------------------------------------------------------- skills: Eclipse Rhythm Chain (docs/executioner-vfx)
// Every number below comes from skills_config.json. Its distances are for a full-size fighter; the chibi
// executioner stands 0.8 m, so they are scaled by WORLD (0.5) to keep each hitbox the size the concept
// sheets draw it relative to the body.
const WORLD = CFG.world_scale ?? 0.5;
const SKC = CFG.skills, COMBO = CFG.rhythm_combo_system, PERFECT = COMBO.perfect_rhythm_bonuses, TOTAL = COMBO.eclipse_totality_trigger;
const BUFFER = 0.12;
// Each skill's phases (spec seconds) are mapped piecewise-linearly onto the keyframed motion: the
// animation keys at which windup ends, the blade connects, and the body is free again.
const ANIM = [
  [0.70, 1.08, 1.34, 1.62],
  [1.62, 1.86, 2.28, 2.55],
  [2.55, 3.40, 3.62, 3.88],
  [3.88, 4.45, 5.10, 5.62, 6.35],
];
const ANIM_SOLO = [0.70, 1.62, 2.55, 3.97];
const phaseDur = (i) => { const t = SKC[i].timing_sec; return i < 3 ? [t.windup, t.active, t.recovery] : [t.windup, t.compression_phase, t.detonation_active, t.recovery]; };
const SK = SKC.map((k, i) => ({ name: k.name_vi, step: ['Đòn I', 'Đòn II', 'Đòn III', 'Đòn IV · Kết'][i], cd: k.cooldown_sec }));
const DMG = [120, 45, 165, 150]; // per hit; the dummy has no health, the numbers are for reading the totality bonus
const cds = [0, 0, 0, 0];
let prevTipD = null, prevRootD = null;
const TRAIL_WIN = [[1.09, 1.34], [1.86, 2.24], [3.26, 3.48], [4.98, 5.16]];
const CRIMSON = new THREE.Color(CFG.color_palette.crimson_core), GOLD = new THREE.Color(CFG.color_palette.eclipse_gold_hot), HOTC = new THREE.Color(CFG.color_palette.ember_white_core);
const TEAL = GOLD; // (legacy name used by the combo page's helpers)
let cur = null, blend = null, chainN = 0, lastCast = { i: -1, perfect: false }, rhythmCue = 0, pendingFresh = false;
let comboSurge = 0, autoCombo = false;
const vfx = createEclipseVFX({ scene, palette: CFG.color_palette });
vfx.setCamera(camera);

function pickTarget(prefYaw, range = 3) {
  let best = null, bs = 1e9;
  for (const t of dummies) {
    const dx = t.pos.x - ch.pos.x, dz = t.pos.z - ch.pos.z, d = Math.hypot(dx, dz);
    const da = Math.abs(angDiff(prefYaw, Math.atan2(dx, dz)));
    if (d > range || da > 1.4) continue;
    const score = d + da * 1.2; if (score < bs) { bs = score; best = t; }
  }
  return best;
}
function snapshotPose(dur) {
  if (!rig) return;
  blend = { t: 0, dur, q: new Map(), hp: rig.bones.hips.position.clone() };
  for (const b of Object.values(rig.bones)) if (b !== rig.root) blend.q.set(b, b.quaternion.clone());
}
// spec time (tau) -> animation time (st)
function animAt(s, tau) {
  const K = s.keys, D = s.durs; let acc = 0;
  for (let k = 0; k < D.length; k++) { if (tau <= acc + D[k] || k === D.length - 1) return K[k] + (K[k + 1] - K[k]) * clamp((tau - acc) / D[k], 0, 1); acc += D[k]; }
  return K[K.length - 1];
}
const phaseStart = (s, k) => s.durs.slice(0, k).reduce((a, b) => a + b, 0);
function cast(i, { perfect = false, chained = false } = {}) {
  if (!rig || cds[i] > 0 || !ch.grounded) return false;
  const inp = moveInput(), { f, r } = camBasis();
  const want = inp.mag > 0.2 ? Math.atan2(f.x * inp.y + r.x * inp.x, f.z * inp.y + r.z * inp.x) : ch.yaw;
  const tgt = pickTarget(want);
  const yaw0 = tgt ? Math.atan2(tgt.pos.x - ch.pos.x, tgt.pos.z - ch.pos.z) : want;
  const keys = ANIM[i].slice(); if (!chained) keys[0] = ANIM_SOLO[i];
  const durs = phaseDur(i); const cut = perfect ? durs[0] * PERFECT.windup_reduction_ratio : 0; durs[0] -= cut;
  const a = keys[0];
  const tm = SKC[i].timing_sec;
  const s = { i, tau: 0, st: a, a, keys, durs, total: durs.reduce((x, y) => x + y, 0), perfect, chained, cut,
    win: tm.rhythm_window_start != null ? [tm.rhythm_window_start - cut, tm.rhythm_window_end - cut] : null,
    yaw0, pos0: ch.pos.clone(), corr: V(), target: tgt, yawFrom: ch.yaw, blendT: chained ? 0.085 : 0.15,
    c0x: tr.rootX(a)[0], c0z: tr.rootZ(a)[0], cyaw0: tr.rootYaw(a)[0], evI: 0, buffered: false, missed: false, late: false, hitOnce: new Set(),
    pin: i === 3, warp: 0, totality: false };
  s.fwd = rotY(V(0, 0, 1), yaw0);
  s.aim = tgt ? tgt.pos.clone() : ch.pos.clone().addScaledVector(s.fwd, 1.2);
  s.events = skillEvents(s).sort((x, y) => x[0] - y[0]);
  snapshotPose(s.blendT);
  cur = s; ch.mode = 'skill'; ch.vel.set(0, 0, 0); cds[i] = SK[i].cd;
  chainN = chained ? chainN + 1 : 1; lastCast = { i, perfect };
  showSkill(i, perfect);
  return true;
}
// J / left click: start the chain, or answer the rhythm window of the skill in progress
function attack() {
  if (!started) return;
  if (!cur) { cast(0); return; }
  const s = cur;
  if (s.i === 3 || s.missed || s.buffered || s.late) return;
  const [ws, we] = s.win;
  if (s.tau < ws - BUFFER) { s.missed = true; cue('miss'); }
  else if (s.tau < ws) s.buffered = true;                    // early but inside the buffer: fires when the window opens
  else if (s.tau <= we) chainNext();
  else { s.late = true; pendingFresh = true; cue('late'); }   // after the window: the chain is over, a fresh opener follows
}
function chainNext() {
  const n = cur.i + 1;
  if (n === 3 && cds[3] > 0) { cur.missed = true; autoCombo = false; $('#comboBtn')?.setAttribute('aria-pressed', 'false'); cue('cooldown'); return; }
  const prev = cur;
  const prevPos = ch.pos.clone();
  const prevTip = rig ? swordW(SW_TIP) : ch.pos.clone().add(V(0, 0.7, 0));
  cur = null;
  if (cast(n, { perfect: true, chained: true })) {
    comboSurge = 1.0;
    ch.hsv -= 1.55; // springy martial weight-drop anticipation into the chained stance
    rhythmCue = Math.max(rhythmCue, 1.0);
    vfx.comboBridge?.({ pos: ch.pos.clone(), prevPos, yaw: ch.yaw, stage: n, tip: prevTip, perfect: true });
    cue('perfect');
  } else { cur = prev; prev.missed = true; }
}
// Auto-combo kata (key C / toolbar icon): chains the full 1 -> 2 -> 3 -> 4 Eclipse Totality kata with optimal martial rhythm
function startAutoCombo() {
  if (!started || !rig || !ch.grounded) return;
  autoCombo = true;
  $('#comboBtn')?.setAttribute('aria-pressed', 'true');
  for (let k = 0; k < 4; k++) cds[k] = 0; // ensure full 4-hit kata can always showcase cleanly
  if (!cur) cast(0);
}
// 1-4: test any skill on its own, any time the body is free (recovery can be cancelled)
function castDirect(i) {
  if (!started) return;
  autoCombo = false; $('#comboBtn')?.setAttribute('aria-pressed', 'false');
  if (!cur) { cast(i); return; }
  const activeEnd = phaseStart(cur, cur.durs.length - 1);
  if (cur.tau >= activeEnd && cds[i] <= 0) { const prev = cur; cur = null; if (!cast(i)) cur = prev; }
}
function endSkill() {
  // hand the body back to the gait: feet stay where the skill planted them
  for (const s of ['L', 'R']) { const b = rig.bones['foot_' + s].getWorldPosition(V()); feet[s].pos.set(b.x, ANKLE, b.z); feet[s].yaw = ch.yaw; feet[s].sw = null; }
  ch.mode = 'loco'; cur = null; gait.moving = false; snapshotPose(0.24);
  skillEl.classList.remove('on');
  if (autoCombo) { autoCombo = false; $('#comboBtn')?.setAttribute('aria-pressed', 'false'); }
  if (pendingFresh) { pendingFresh = false; cast(0); }
}
const swordW = (local) => rig.bones.hand_L.localToWorld(local.clone());
const rootW = () => ch.pos.clone();
// hit feel: hitstop in game time (so it lengthens with slow motion) and a decaying camera shake
const shake = { amp: 0, dur: 1, t: 1 };
// critically-damped-ish springs in real time: a lens punch (degrees) and a positional camera kick (metres)
const fovPunch = { x: 0, v: 0 }, camKick = { x: V(), v: V() };
function stepSprings(rdt) {
  const h = Math.min(rdt, 1 / 30);
  fovPunch.v += (-320 * fovPunch.x - 26 * fovPunch.v) * h; fovPunch.x += fovPunch.v * h;
  camKick.v.addScaledVector(camKick.x, -260 * h).multiplyScalar(Math.exp(-22 * h)); camKick.x.addScaledVector(camKick.v, h);
}
// haptics: a pad's dual motor where one is connected, the phone's motor otherwise (Android; iOS Safari has none)
let padRumble = null;
function haptic(ms, strength) {
  if (ms < 12) return;
  try {
    if (padRumble && padRumble.playEffect) padRumble.playEffect('dual-rumble', { duration: Math.min(400, ms), strongMagnitude: strength, weakMagnitude: Math.min(1, strength * 0.6 + 0.2) });
    else if (navigator.vibrate && matchMedia('(pointer: coarse)').matches) navigator.vibrate(Math.round(Math.min(120, ms * 0.6)));
  } catch (e) { /* no motor */ }
}
// gamepad (standard mapping): left stick moves, right stick turns the camera, A jump, X combo, LB/RB/LT/RT skills 1-4
const pad = { x: 0, y: 0, active: false, sprint: false, prev: [] };
function pollPad(rdt) {
  const gps = navigator.getGamepads ? navigator.getGamepads() : []; let g = null;
  for (const q of gps) if (q && q.mapping === 'standard' && q.connected) { g = q; break; }
  if (!g) { pad.active = false; padRumble = null; return; }
  padRumble = g.vibrationActuator || null;
  const dz = (v) => Math.abs(v) < 0.16 ? 0 : (v - Math.sign(v) * 0.16) / 0.84;
  const lx = dz(g.axes[0]), ly = dz(g.axes[1]), rx = dz(g.axes[2]), ry = dz(g.axes[3]);
  pad.x = lx; pad.y = -ly; pad.active = Math.hypot(lx, ly) > 0; pad.sprint = !!(g.buttons[10] && g.buttons[10].pressed) || Math.hypot(lx, ly) > 0.92;
  // the right stick turns with a cubic response: fine aim near the centre, a fast swing at the rim
  camYaw -= rx * Math.abs(rx) * 3.2 * rdt; camPitch = clamp(camPitch + ry * Math.abs(ry) * 1.6 * rdt, 0.02, 1.1);
  const down = (i) => !!(g.buttons[i] && g.buttons[i].pressed), edge = (i) => down(i) && !pad.prev[i];
  if (edge(9) && !started) { $('#start') && $('#start').style.display !== 'none' && $('#go') && !$('#go').disabled && $('#go').click(); }
  if (edge(0)) jump();
  if (edge(2)) attack();
  [4, 5, 6, 7].forEach((b, i) => { if (edge(b)) castDirect(i); });
  if (edge(8)) $('#slow').click();
  pad.prev = g.buttons.map(b => b.pressed);
}
function feel(fb, perfect = false) {
  const k = perfect ? 1.22 : 1;
  freeze = Math.max(freeze, (fb.hitstop_ms * k) / 1000);
  // the lens punches in with the blow (a spring, so it overshoots a little and settles), weighted like the shake
  const amp = fb.camera_shake_intensity * k;
  fovPunch.v -= 108 * Math.sqrt(Math.min(1.25, amp)); // ~1.9 deg for a light cut, ~4.4 deg for a perfect finisher
  haptic(fb.hitstop_ms * k + 90 * amp, Math.min(1, amp * 1.4));
  if (amp >= shake.amp * (1 - shake.t / shake.dur)) Object.assign(shake, { amp, dur: fb.camera_shake_duration_sec * (perfect ? 1.12 : 1), t: 0 });
}
function strike(t, dmg, dir, { push = 0.6, kind = '' } = {}) {
  t.hit(0, dir.clone().multiplyScalar(push));
  // the struck body shudders along the blow while the clock is frozen (the eye reads the weight from it),
  // and the camera is knocked a few centimetres the same way and springs back
  t.shk = Math.min(1.6, (t.shk || 0) + 0.6 + push * 0.6); t.shkDir = dir.clone().setY(0).normalize();
  camKick.v.addScaledVector(t.shkDir, 0.55 + push * 0.5);
  t.face = Math.atan2(-dir.x, -dir.z);
  damageNumber(t.center(0.85), dmg, kind);
  vfx.hitSpark({ p: t.center(0.45).addScaledVector(dir, -0.1), dir, strength: kind === 'total' ? 1.6 : 1 });
  addHit();
}
function inArc(t, center, R, halfAng, fwd) {
  const v = V(t.pos.x - center.x, 0, t.pos.z - center.z), d = v.length();
  if (d > R + t.col.r) return false;
  if (halfAng >= Math.PI) return true;
  return d < 1e-3 || v.normalize().dot(fwd) >= Math.cos(halfAng);
}
// events: [spec time, fn], built per cast from (phase, fraction) so perfect timing shifts them with the windup
function skillEvents(s) {
  const at = (k, u) => phaseStart(s, k) + s.durs[k] * u;
  const fb = SKC[s.i].feedback, hb = SKC[s.i].hitbox, boost = s.perfect ? PERFECT.vfx_scale_multiplier : 1;
  const E = [];
  if (s.i === 0) {
    const R = hb.radius * WORLD, span = s.perfect ? 210 : hb.angle_deg;
    E.push([at(0, 0.2), () => sfx('whoosh1')]);
    E.push([at(0, 0.78), () => vfx.bladeGlint({ pos: swordW(SW_TIP), size: s.perfect ? 0.54 : 0.44, dur: 0.18, col: s.perfect ? HOTC : GOLD })]);
    E.push([at(1, 0), () => { vfx.crescentCleave({ pos: rootW(), yaw: s.yaw0, radius: R * boost, spanDeg: span, sweep: s.durs[1], perfect: s.perfect }); post.speed = Math.max(post.speed, s.perfect ? 0.36 : 0.24); sfx('crescent', 0.8); sfx('fire_whoosh', 0.75); }]);
    E.push([at(1, 0.6), () => { let any = false;
      for (const t of dummies) if (inArc(t, ch.pos, R, span / 2 * Math.PI / 180, s.fwd)) { any = true; const dir = V(t.pos.x - ch.pos.x, 0, t.pos.z - ch.pos.z).normalize();
        strike(t, DMG[0], dir, { push: 0.7, kind: s.perfect ? 'perfect' : '' }); t.addMark(SKC[0].combo_effect.applies_marks); burns.ignite(t, t.center(0.5).addScaledVector(dir, -0.13), dir, 3); }
      if (any) { feel(fb, s.perfect); sfx('impact1'); } }]);
  } else if (s.i === 1) {
    const R = hb.radius * WORLD * (s.perfect ? 4.4 / hb.radius : 1);
    E.push([at(0, 0.3), () => { sfx('spin'); vfx.spinWindup({ pos: rootW(), radius: R * 0.92, dur: s.durs[0] * 0.75 }); }]);
    E.push([at(1, 0), () => { vfx.crimsonVortex({ pos: rootW(), radius: R, dur: s.durs[1] + 0.2, perfect: s.perfect }); post.speed = Math.max(post.speed, 0.22); sfx('vortex_roar', 0.6); }]);
    for (let k = 0; k < hb.hits; k++) E.push([at(1, (k + 0.5) / hb.hits), () => { let any = false;
      for (const t of dummies) if (inArc(t, ch.pos, R, Math.PI, s.fwd)) { any = true; const dir = V(t.pos.x - ch.pos.x, 0, t.pos.z - ch.pos.z).normalize();
        strike(t, DMG[1], dir, { push: 0.25, kind: s.perfect ? 'perfect' : '' });
        if (!s.hitOnce.has(t)) { s.hitOnce.add(t); t.addMark(SKC[1].combo_effect.applies_marks); burns.ignite(t, t.center(0.45).addScaledVector(dir, -0.13), dir, 2); } }
      if (any) { feel(fb, s.perfect); sfx('impact2', 0.7); } }]);
    s.pull = { R, force: hb.pull_force_inward * WORLD };
  } else if (s.i === 2) {
    const R = hb.radius * WORLD, off = hb.offset_forward * WORLD;
    E.push([at(0, 0.05), () => sfx('leap')]);
    E.push([at(0, 0.42), () => {
      const landEst = ch.pos.clone().addScaledVector(s.fwd, off + 0.28);
      vfx.leapBurst({ pos: rootW(), yaw: s.yaw0, targetPos: landEst, radius: R * 0.75 * boost });
      ch.hsv += 0.85;
    }]);
    E.push([at(0, 0.68), () => vfx.slamCleave({ pos: rootW(), yaw: s.yaw0, sweep: s.durs[0] * 0.32 + s.durs[1] * 0.23, perfect: s.perfect })]);
    E.push([at(1, 0.23), () => {
      const tip = swordW(SW_TIP), c = V(tip.x, 0, tip.z), hc = ch.pos.clone().addScaledVector(s.fwd, off);
      vfx.slamImpact({ at: c, radius: R * 0.75 * boost, perfect: s.perfect, yaw: s.yaw0 });
      ch.hsv -= 1.65;
      prints.stamp('L'); prints.stamp('R');
      post.speed = Math.max(post.speed, s.perfect ? 0.48 : 0.36);
      sfx('slam'); sfx('crack', 0.6); sfx('flame_erupt', 0.8); vfx.later(0.12, () => sfx('debris', 0.55)); impactFrame(GOLD, 2, true); shockwave(V(c.x, 0.05, c.z), 0.3, 0.55, 1.0); grade.uniforms.uAb.value = 1.0;
      flashLight(V(c.x, 0.35, c.z), 0xff7020, 2.2, 0.32, 3.2);
      let any = false;
      for (const t of dummies) if (inArc(t, hc, R, Math.PI, s.fwd)) { any = true; const dir = V(t.pos.x - c.x, 0, t.pos.z - c.z); if (dir.lengthSq() < 1e-4) dir.copy(s.fwd); dir.normalize();
        strike(t, DMG[2], dir, { push: 1.2, kind: s.perfect ? 'perfect' : '' }); t.addMark(SKC[2].combo_effect.applies_marks);
        t.stun = 0.8; t.vy = 1.9; t.y = 0.001; t.vel.addScaledVector(dir, 0.6);
        if (s.perfect) t.slow = 2; burns.ignite(t, t.center(0.3).addScaledVector(dir, -0.13), dir, 3); }
      if (s.perfect) { s.zone = { c, R: R * 0.9, t: 2 }; zones.push(s.zone); }
      feel(fb, s.perfect); if (any) sfx('impact2', 0.5); }]);
  } else {
    const R = hb.radius * WORLD;
    E.push([at(0, 0.0), () => sfx('charge')]);
    E.push([at(1, 0.0), () => { s.void = vfx.eclipseCompress({ pos: rootW(), dur: s.durs[1], radius: 1.12 }); sfx('void_suck', 0.7); sfx('eclipse_hum', 0.45); }]);
    E.push([at(1, 0.84), () => vfx.bladeGlint({ pos: swordW(SW_TIP), size: 0.62, dur: 0.22, col: HOTC })]);
    E.push([at(2, 0.0), () => {
      const marked = dummies.some(t => t.marks >= TOTAL.required_marks && inArc(t, ch.pos, R, Math.PI, s.fwd));
      s.totality = (s.chained && s.perfect) || marked;
      vfx.eclipseDetonate({ pos: rootW(), radius: R, perfect: s.perfect, totality: s.totality });
      ch.hsv -= 1.9;
      post.speed = Math.max(post.speed, s.totality ? 0.62 : 0.46);
      sfx('cut'); sfx('shatter', 0.9); sfx('eclipse_boom', s.totality ? 0.95 : 0.8); sfx('eclipse_hum', 0.3); vfx.later(0.15, () => sfx('lava_crackle', 0.5)); vfx.later(1.3, () => sfx('void_collapse', 0.65));
      impactFrame(s.totality ? HOTC : GOLD, 2, true);
      shockwave(V(ch.pos.x, 0.4, ch.pos.z), 0.58, 0.72, 1.3);
      vfx.later(0.085, () => shockwave(V(ch.pos.x, 0.4, ch.pos.z), 0.76, 0.88, 0.95));
      grade.uniforms.uAb.value = 1.5;
      flashLight(V(ch.pos.x, 0.75, ch.pos.z), 0xff9a3c, 2.4, 0.32, 5.4); feel(SKC[3].feedback, s.perfect || s.totality); s.detT = 0;
      post.flash = s.totality ? 0.22 : 0.16;
      if (s.totality) { flash(0.06); cue('totality'); }
      detonateHit(s, R, 0); }]);
    E.push([at(2, 0.4), () => detonateHit(s, R, 1)]);
    E.push([at(2, 1.0), () => { if (s.totality) cds[3] = Math.max(0, cds[3] - TOTAL.cooldown_refund_sec); }]);
    E.push([at(3, 0.35), () => sfx('sheathe')]);
  }
  return E;
}
const zones = [];
function detonateHit(s, R, k) {
  const mult = s.totality ? TOTAL.bonus_damage_multiplier : 1;
  for (const t of dummies) if (inArc(t, ch.pos, R, Math.PI, s.fwd)) {
    const dir = V(t.pos.x - ch.pos.x, 0, t.pos.z - ch.pos.z); if (dir.lengthSq() < 1e-4) dir.copy(s.fwd); dir.normalize();
    strike(t, DMG[3] * mult, dir, { push: 1.4, kind: s.totality ? 'total' : '' });
    if (k === 0) {
      t.vel.addScaledVector(dir, 2.2 * (1 - Math.hypot(t.pos.x - ch.pos.x, t.pos.z - ch.pos.z) / (R + 0.5))); t.vy = 1.4; t.y = 0.001;
      if (t.marks > 0) { vfx.markBurst({ p: t.center(0.98), stacks: t.marks }); damageNumber(t.center(1.05), t.marks * 40 * mult, 'mark'); t.marks = 0; }
      burns.ignite(t, t.center(0.5).addScaledVector(dir, -0.13), dir, 4);
    }
  }
  if (k === 1) sfx('impact2', 0.8);
}
// the rhythm cue: what the HUD and the blade show for perfect, miss, late and totality
const cueEl = document.createElement('div'); cueEl.id = 'cue'; document.body.appendChild(cueEl);
function cue(kind) {
  const txt = { perfect: 'NHỊP CHUẨN', miss: 'LỆCH NHỊP', late: 'TRỄ NHỊP', cooldown: 'CHIÊU 4 ĐANG HỒI', totality: 'NHẬT THỰC TOÀN PHẦN' }[kind];
  cueEl.textContent = txt; cueEl.className = ''; void cueEl.offsetWidth; cueEl.className = 'on ' + kind;
  clearTimeout(cue.h); cue.h = setTimeout(() => cueEl.classList.remove('on'), (kind === 'totality' ? 1500 : 700) * (slowMo ? 2 : 1));
  if (kind === 'perfect') { chime(1); rhythmCue = 1; }
  else if (kind === 'totality') chime(1.5);
  else chime(0);
}
// a small synthesized bell for the rhythm (two inharmonic partials, like struck bronze); a dull tick for a miss
function chime(k) {
  if (!actx || !soundOn) return;
  const t0 = actx.currentTime, out = actx.createGain(); out.connect(actx.destination);
  const parts = k > 0 ? [[880 * k, 0.16], [880 * k * 2.76, 0.06], [880 * k * 5.4, 0.025]] : [[180, 0.12]];
  for (const [f, g] of parts) { const o = actx.createOscillator(), e = actx.createGain(); o.frequency.value = f; o.type = k > 0 ? 'sine' : 'triangle';
    e.gain.setValueAtTime(0, t0); e.gain.linearRampToValueAtTime(g, t0 + 0.005); e.gain.exponentialRampToValueAtTime(0.0001, t0 + (k > 0 ? 0.9 : 0.12)); o.connect(e).connect(out); o.start(t0); o.stop(t0 + 1); }
}

// ---------------------------------------------------------------- jump
function jump() {
  if (!started || ch.mode !== 'loco' || !ch.grounded || ch.jumpT > 0) return;
  ch.jumpT = 0.1; // anticipation: the knees load before the push-off
}

// ---------------------------------------------------------------- locomotion: inverted-pendulum walk, spring-mass run
function updateLoco(dt) {
  const inp = moveInput(), { f, r } = camBasis();
  const want = V().addScaledVector(f, inp.y).addScaledVector(r, inp.x);
  const vmax = inp.sprint ? 2.6 : 1.15; // Froude number v²/(gL) ≈ 0.4 walking, ≈ 2.1 running for a 0.335 m leg
  const desired = want.multiplyScalar(inp.mag * vmax);
  const acc = ch.grounded ? (desired.lengthSq() > ch.vel.lengthSq() ? 7 : 10) : 2.5;
  const dv = V().subVectors(desired, ch.vel); const lim = acc * dt;
  if (dv.length() > lim) dv.setLength(lim);
  const prevSpeed = ch.vel.length();
  ch.vel.add(dv);
  if (ch.jumpT > 0) ch.vel.multiplyScalar(Math.exp(-8 * dt));
  const v = ch.vel.length();
  // forward acceleration along the facing (for lean)
  const fw = rotY(V(0, 0, 1), ch.yaw);
  ch.accF = lerp(ch.accF, (v - prevSpeed) / Math.max(dt, 1e-4) * Math.sign(ch.vel.dot(fw) + 1e-6), 1 - Math.exp(-10 * dt));
  // turn toward travel: angular speed limited, eased
  const prevYaw = ch.yaw;
  if (v > 0.08) { const target = Math.atan2(ch.vel.x, ch.vel.z), d = angDiff(ch.yaw, target); ch.yaw += clamp(d * (1 - Math.exp(-12 * dt)), -11 * dt, 11 * dt); }
  ch.yawRate = lerp(ch.yawRate, angDiff(prevYaw, ch.yaw) / Math.max(dt, 1e-4), 1 - Math.exp(-12 * dt));
  // the head leads a turn: it looks where the stick points before the body gets there
  const lookTarget = inp.mag > 0.2 ? angDiff(ch.yaw, Math.atan2(desired.x, desired.z)) : 0;
  ch.lookYaw = lerp(ch.lookYaw, clamp(lookTarget, -0.8, 0.8), 1 - Math.exp(-8 * dt));
  ch.pos.addScaledVector(ch.vel, dt);
  collide(ch.pos);

  // vertical: anticipation, ballistic flight, landing
  if (ch.jumpT > 0) {
    ch.jumpT -= dt;
    if (ch.jumpT <= 0) { ch.vy = Math.sqrt(2 * G * 0.38); ch.grounded = false; ch.hsv += 0.9; sfx('leap'); for (const s of ['L', 'R']) feet[s].sw = null; }
  } else if (!ch.grounded) {
    ch.vy -= G * dt; ch.y += ch.vy * dt;
    if (ch.y <= 0) {
      const impact = -ch.vy; ch.y = 0; ch.vy = 0; ch.grounded = true;
      ch.hsv -= 0.12 * impact; feel({ hitstop_ms: 0, camera_shake_intensity: 0.1 * Math.min(1, impact), camera_shake_duration_sec: 0.15 }); sfxR('land', 0.9, 0.95 + Math.random() * 0.1);
      for (const s of ['L', 'R']) { const b = rig.bones['foot_' + s].getWorldPosition(V()); feet[s].pos.set(b.x, ANKLE, b.z); feet[s].yaw = ch.yaw; feet[s].sw = null; prints.stamp(s); }
      for (let k = 0; k < 26; k++) { const a = Math.random() * TAU, s = 0.3 + Math.random() * 0.5; dust.emit([ch.pos.x + Math.cos(a) * 0.1, 0.03, ch.pos.z + Math.sin(a) * 0.1], [Math.cos(a) * s, 0.05 + Math.random() * 0.1, Math.sin(a) * s], 0.8, [0.35, 0.35, 0.37], 0.6); }
      gait.moving = false;
    }
  }
  ch.air = lerp(ch.air, ch.grounded ? 0 : 1, 1 - Math.exp(-(ch.grounded ? 18 : 10) * dt));
  if (ch.grounded && ch.jumpT <= 0) updateGait(dt, v);
}
function landingFor(side, tLand) {
  const lat = (side === 'L' ? 1 : -1) * lerp(0.095, 0.06, gait.run); // feet come toward the midline when running
  const stanceT = gait.D / Math.max(gait.sf, 1e-3);
  return ch.pos.clone().addScaledVector(ch.vel, tLand).add(rotY(V(lat, 0, 0), ch.yaw)).addScaledVector(ch.vel, stanceT * 0.5).setY(ANKLE);
}
function startSwing(side, to, dur, H, moving) { const f = feet[side]; f.sw = { from: f.pos.clone(), to, t: 0, dur, H, moving, yaw0: f.yaw }; }
function updateGait(dt, v) {
  if (v > 0.1) {
    gait.run = smooth01((v - 1.25) / 0.75);
    gait.f = 2.3 + 1.2 * v;                // steps per second: 3.5 walking at 1 m/s, 5.1 running at 2.3 m/s (short chibi legs take quick steps: step length ~1.2-1.9 x leg)
    gait.sf = gait.f / 2;                  // strides per second
    gait.D = lerp(0.62, 0.36, gait.run);   // duty factor: >0.5 double support (walk), <0.5 flight (run)
    if (!gait.moving) {
      gait.moving = true;
      // the foot that is behind relative to travel swings first
      const dir = ch.vel.clone().normalize(), behindL = V().subVectors(feet.L.pos, feet.R.pos).dot(dir) < 0;
      gait.p = behindL ? gait.D - 0.001 : frac(gait.D + 0.5 - 0.001);
      feet.L.inSwing = feet.R.inSwing = false;
    }
    gait.p = frac(gait.p + gait.sf * dt);
    for (const [side, off] of [['L', 0], ['R', 0.5]]) {
      const ps = frac(gait.p + off), f = feet[side], inSwing = ps >= gait.D;
      if (inSwing && !f.inSwing && !f.sw) {
        const dur = (1 - gait.D) / gait.sf;
        startSwing(side, landingFor(side, dur), dur, lerp(0.045, 0.085, gait.run) * KS, true);
      }
      f.inSwing = inSwing;
      // heel rises through late stance before toe-off
      if (!f.sw) f.pitch = lerp(f.pitch, inSwing ? 0 : clamp((ps - (gait.D - 0.18)) / 0.18, 0, 1) * lerp(0.35, 0.5, gait.run), 1 - Math.exp(-20 * dt));
    }
  } else {
    gait.moving = false; gait.run = lerp(gait.run, 0, 1 - Math.exp(-6 * dt));
    // standing: if a foot is far from where the stance wants it (after stopping or turning), re-plant it
    gait.settleCd -= dt;
    if (!feet.L.sw && !feet.R.sw && gait.settleCd <= 0) {
      const eL = feet.L.pos.distanceTo(footIdeal('L')) + Math.abs(angDiff(feet.L.yaw, ch.yaw)) * 0.08;
      const eR = feet.R.pos.distanceTo(footIdeal('R')) + Math.abs(angDiff(feet.R.yaw, ch.yaw)) * 0.08;
      const side = eL > eR ? 'L' : 'R', e = Math.max(eL, eR);
      if (e > 0.06) { startSwing(side, footIdeal(side), 0.2, 0.03, false); gait.settleCd = 0.1; }
    }
    for (const s of ['L', 'R']) if (!feet[s].sw) feet[s].pitch = lerp(feet[s].pitch, 0, 1 - Math.exp(-14 * dt));
  }
  for (const side of ['L', 'R']) {
    const f = feet[side], sw = f.sw; if (!sw) continue;
    sw.t += dt; const u = Math.min(1, sw.t / sw.dur);
    if (sw.moving && v > 0.1) {
      // keep aiming as the body steers, but the landing spot may only slide so fast (3 m/s): a reversal
      // (turning back) bends the swing into a curve instead of yanking the foot backwards mid-air
      const want = sw.to.clone().lerp(landingFor(side, Math.max(0, sw.dur - sw.t)), 1 - Math.exp(-14 * dt)), d = want.sub(sw.to), lim = 3 * dt;
      if (d.length() > lim) d.setLength(lim); sw.to.add(d);
    }
    const e = u - Math.sin(TAU * u) / TAU; // cycloid: zero velocity at lift-off and touch-down
    f.pos.lerpVectors(sw.from, sw.to, e);
    f.pos.y = ANKLE + sw.H * Math.sin(Math.PI * Math.pow(u, 0.85));
    f.yaw = sw.yaw0 + angDiff(sw.yaw0, ch.yaw) * e;
    // toe-off, then the toes lift through swing, heel leads into contact
    f.pitch = u < 0.25 ? lerp(0.5, -0.1, u / 0.25) : u < 0.8 ? -0.1 : lerp(-0.1, -0.28, (u - 0.8) / 0.2);
    if (u >= 1) {
      f.pos.copy(sw.to).setY(ANKLE); f.sw = null; f.pitch = -0.2; prints.stamp(side);
      if (sw.moving || sw.dur > 0.15) sfxR('step', lerp(0.35, 0.8, gait.run) * (sw.moving ? 1 : 0.5), 0.9 + Math.random() * 0.2);
      for (let k = 0; k < (gait.run > 0.5 ? 5 : 2); k++) { const a = Math.random() * TAU; dust.emit([f.pos.x, 0.02, f.pos.z], [Math.cos(a) * 0.15 - ch.vel.x * 0.1, 0.05, Math.sin(a) * 0.15 - ch.vel.z * 0.1], 0.7, [0.35, 0.35, 0.37], 0.35); }
    }
  }
}
function locoPose() {
  const v = ch.vel.length(), run = gait.run, p = gait.p, D = gait.D;
  const move = smooth01(v / 0.6), vr = v / 2.3;
  const fw = rotY(V(0, 0, 1), ch.yaw);
  const fwd = V().subVectors(feet.L.pos, feet.R.pos).dot(fw); // + when the left foot leads
  const armPh = clamp(fwd / 0.28, -1, 1);
  // pelvis: height follows the legs (vaults over the stance leg when walking, compresses on it when running)
  const c2 = Math.cos(TAU * (2 * p - D));
  const bob = move * lerp(-0.011 + 0.011 * c2, -0.026 - 0.02 * c2, run);
  const side = Math.cos(TAU * (p - D / 2)); // +1 at left mid-stance
  const sway = move * lerp(0.014, 0.004, run) * side + (1 - move) * 0.006 * Math.sin(simT * 0.9);
  const roll = move * lerp(0.05, 0.02, run) * side;
  const pelvYaw = clamp(-0.45 * fwd, -0.2, 0.2) * move;
  const lean = 0.04 + 0.1 * vr + clamp(0.035 * ch.accF, -0.08, 0.12);
  const bank = clamp(-ch.yawRate * v * 0.06, -0.25, 0.25);
  const crouch = ch.jumpT > 0 ? -0.07 * Math.sin(Math.PI * 0.5 * (1 - ch.jumpT / 0.1)) : 0;
  const idle = 1 - move;
  const swayIdle = Math.sin(simT * 1.05) * idle;
  const breathIdle = Math.sin(simT * 2.05) * idle;
  // standing keeps a living martial guard (hips turned 0.16 rad, breathing weight shift, sword tip poised); moving squares up cleanly
  const hipsRot = [lerp(0.045 + breathIdle * 0.014, lean * 0.52, move), lerp(0.16 + swayIdle * 0.032, pelvYaw, move), roll + bank * 0.52 + swayIdle * 0.018];
  const chest = [lerp(0.065 - breathIdle * 0.018, lean * 0.62, move) + 0.25 * ch.air, lerp(-0.055 - swayIdle * 0.024, -1.55 * pelvYaw, move), -roll * 0.6 + bank * 0.52 - swayIdle * 0.015];
  const hipsOff = [sway + swayIdle * 0.009, -0.03 + bob - 0.012 * run + ch.hs + crouch + breathIdle * 0.0055, 0];
  // arms swing against the legs; elbows fold and hands rise as the run builds
  const kA = lerp(0.075, 0.13, run) * move;
  const RUN_HAND = [0.22, 0.46, -0.04], RUN_DIR = [0.28, -0.48, -0.83];
  const hand = [lerp(STANCE.hand[0], RUN_HAND[0], run) + swayIdle * 0.008, lerp(STANCE.hand[1], RUN_HAND[1], run) + 0.05 * ch.air + 0.011 * breathIdle, lerp(STANCE.hand[2], RUN_HAND[2], run) - kA * 0.6 * armPh];
  const dir = [lerp(STANCE.dir[0], RUN_DIR[0], run) + swayIdle * 0.025, lerp(STANCE.dir[1], RUN_DIR[1], run) + breathIdle * 0.022, lerp(STANCE.dir[2], RUN_DIR[2], run)];
  const handR = [STANCE.handR[0] + 0.02 * run - swayIdle * 0.009, STANCE.handR[1] + 0.07 * run + 0.015 * Math.abs(armPh) + 0.08 * ch.air + 0.012 * Math.sin(simT * 2.05 + 0.8) * idle, STANCE.handR[2] + kA * armPh];
  return { pos: ch.pos, y: ch.y, yaw: ch.yaw, pitch: 0, hipsOff, hipsRot, chest, hand, dir, handR,
    feetW: { L: feet.L.pos, R: feet.R.pos }, footYaw: { L: feet.L.yaw, R: feet.R.yaw }, footPitch: { L: feet.L.pitch, R: feet.R.pitch },
    air: ch.air, look: null, lookYaw: ch.lookYaw, lookW: 1, yawRate: ch.yawRate };
}

// ---------------------------------------------------------------- skill pose: combo tracks in the caster's frame
const prevSkFoot = { L: null, R: null };
function warpAt(s, t) { if (s.i !== 3 || t < 5.12) return 0; const u = clamp((t - 5.12) / 0.2, 0, 1); return s.warp * (1 - (1 - u) ** 3); }
function skillPose(dt) {
  const s = cur, t = s.st;
  const rel = s.pin ? V() : V(tr.rootX(t)[0] - s.c0x, 0, tr.rootZ(t)[0] - s.c0z);
  ch.pos.copy(s.pos0).add(rotY(rel, s.yaw0)).add(s.corr);
  s.corr.add(collide(ch.pos));
  let yaw = s.yaw0 + tr.rootYaw(t)[0] - s.cyaw0;
  const bw = smooth01(s.tau / s.blendT); yaw = s.yawFrom + angDiff(s.yawFrom, yaw) * bw;
  const prevYaw = ch.yaw; ch.yaw = yaw; ch.yawRate = angDiff(prevYaw, yaw) / Math.max(dt, 1e-4);
  // pinned (IV): the feet keep their place relative to the body, not to where the keyed dash would carry it
  const foot = (k) => { const f = tr[k](t); const ox = s.pin ? tr.rootX(t)[0] : s.c0x, oz = s.pin ? tr.rootZ(t)[0] : s.c0z;
    return (s.pin ? ch.pos.clone() : s.pos0.clone().add(s.corr)).add(rotY(V((f[0] - ox) * KS, 0, (f[2] - oz) * KS), s.yaw0)).setY(f[1] * KS); };
  const fL = foot('footL'), fR = foot('footR');
  // dynamic natural ankle pitch (toe push-off on lunges / lifts) + subtle athletic stance turnout
  const fPitch = (curP, prevP) => {
    const hLift = clamp((curP.y - ANKLE) * 2.8, 0, 0.42);
    const vy = prevP && dt > 1e-4 ? clamp((curP.y - prevP.y) / dt, -2.5, 2.5) : 0;
    return clamp(hLift * 0.72 + vy * 0.08, -0.22, 0.44);
  };
  const fpL = fPitch(fL, prevSkFoot.L), fpR = fPitch(fR, prevSkFoot.R);
  prevSkFoot.L = fL.clone(); prevSkFoot.R = fR.clone();
  const look = s.target ? s.target.pos.clone().setY(0.6) : s.aim.clone().setY(0.6);
  const fy = s.yaw0 + tr.rootYaw(t)[0] - s.cyaw0 + tr.hipsRot(t)[1] * 0.52;
  const turnout = 0.13;
  return { pos: ch.pos, y: tr.rootY ? 0 : 0, yTrack: rootY(t), yaw, pitch: tr.rootPitch(t)[0], hipsOff: tr.hipsOff(t).map((v, k) => v + (k === 1 ? ch.hs : 0)), hipsRot: tr.hipsRot(t), chest: tr.chest(t),
    hand: tr.hand(t), dir: tr.dir(t), handR: tr.handR(t), feetW: { L: fL, R: fR }, footYaw: { L: fy + turnout, R: fy - turnout }, footPitch: { L: fpL, R: fpR },
    air: tr.air(t)[0], look, lookW: tr.look(t)[0], lookYaw: 0, yawRate: ch.yawRate };
}

// ---------------------------------------------------------------- apply a pose to the skeleton
const Q = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));
const TUCK_LS = V(0.1, 0.17, 0.0), TUCK_RS = V(-0.1, 0.13, 0.07);
const cape = [
  { a: 0.06, v: 0, s: 0, sv: 0, tw: 0, twv: 0 },
  { a: 0.05, v: 0, s: 0, sv: 0, tw: 0, twv: 0 },
  { a: 0.04, v: 0, s: 0, sv: 0, tw: 0, twv: 0 },
  { a: 0.03, v: 0, s: 0, sv: 0, tw: 0, twv: 0 },
];
const prevRoot = V(), rootVel = V(), edgeS = V(1, 0, 0); let prevTipR = null;
function applyPose(P, dt) {
  const B = rig.bones;
  for (const b of Object.values(B)) { b.position.copy(b.userData.rest); b.quaternion.identity(); }
  const y = P.yTrack !== undefined ? P.yTrack : P.y;
  const qr = new THREE.Quaternion().setFromEuler(new THREE.Euler(P.pitch, P.yaw, 0, 'YXZ'));
  const piv = V(0, 0.44 * KS, 0), pivR = piv.clone().applyQuaternion(qr);
  B.root.position.set(P.pos.x, y, P.pos.z).add(piv).sub(pivR);
  B.root.quaternion.copy(qr);
  // overlap wave: pelvis initiates, spine & chest trail with subtle underdamped whip, neck & head settle gracefully
  const H = sprHips.step(P.hipsRot, dt), C = sprChest.step(P.chest, dt);
  const lagH = [H[0] - P.hipsRot[0], H[1] - P.hipsRot[1], H[2] - P.hipsRot[2]];
  const lagC = [C[0] - P.chest[0], C[1] - P.chest[1], C[2] - P.chest[2]];
  const spinLag = clamp(-P.yawRate * 0.024, -0.34, 0.34);
  const breath = Math.sin(simT * 2.1) * 0.022;
  B.hips.position.add(V(...P.hipsOff).multiplyScalar(KS));
  B.hips.quaternion.copy(Q(P.hipsRot[0], P.hipsRot[1], P.hipsRot[2]));
  B.spine.quaternion.copy(Q(P.chest[0] * 0.42 + lagH[0] * 0.50, P.chest[1] * 0.42 + lagH[1] * 0.52 + spinLag * 0.34, P.chest[2] * 0.42 + lagH[2] * 0.48));
  B.chest.quaternion.copy(Q(P.chest[0] * 0.58 + lagC[0] * 0.22 + breath, P.chest[1] * 0.58 + lagC[1] * 0.26 + spinLag * 0.44, P.chest[2] * 0.58 + lagC[2] * 0.22));
  rig.model.updateMatrixWorld(true);
  {
    // head: tracks target with smooth neck-to-head wave propagation and inertial lag
    let yawH = P.lookYaw - (P.hipsRot[1] + P.chest[1]) * 0.7, pitchH = -P.chest[0] * 0.42;
    if (P.look) {
      const hp = B.head.getWorldPosition(V()), dirW = P.look.clone().sub(hp).normalize();
      const dl = dirW.applyQuaternion(B.neck.getWorldQuaternion(new THREE.Quaternion()).invert());
      yawH = clamp(Math.atan2(dl.x, dl.z), -0.78, 0.78) * P.lookW; pitchH = clamp(-Math.asin(clamp(dl.y, -1, 1)), -0.5, 0.45) * P.lookW;
    }
    yawH += lagC[1] * 0.58 + spinLag * 0.9; pitchH += lagC[0] * 0.52;
    B.neck.quaternion.copy(Q(pitchH * 0.34, yawH * 0.38, lagC[2] * 0.28));
    B.head.quaternion.copy(Q(pitchH * 0.66, yawH * 0.62, lagC[2] * 0.38));
    B.neck.updateMatrixWorld(true);
  }
  const rootM = B.root.matrixWorld, toW = (v) => V(v[0], v[1], v[2]).applyMatrix4(rootM);
  const fwdH = V(0, 0, 1).applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, P.yaw + P.hipsRot[1], 0)));
  const sideH = V(fwdH.z, 0, -fwdH.x);
  const crouchDepth = clamp((-P.hipsOff[1] - 0.05) / 0.22, 0, 1);
  for (const [side, tuck] of [['L', TUCK_LS], ['R', TUCK_RS]]) {
    const leap = cur && cur.i === 2 && cur.st < 3.42 ? 1 : 0;
    const tk = tuck.clone().lerp(V(Math.sign(tuck.x) * 0.06, 0.05, 0.02), leap);
    const target = P.feetW[side].clone().lerp(tk.multiplyScalar(KS).applyMatrix4(rootM), P.air);
    const thigh = B['thigh_' + side], shin = B['shin_' + side], foot = B['foot_' + side], toe = B['toe_' + side];
    const hipW = thigh.getWorldPosition(V());
    // Athletic outward knee flare during deep crouches & combat stances prevents knock-kneed squats
    const kneeOut = (side === 'L' ? 1 : -1) * (0.09 + crouchDepth * 0.17);
    const kneePole = hipW.clone().add(target).multiplyScalar(0.5).addScaledVector(fwdH, 0.55).addScaledVector(sideH, kneeOut);
    twoBone(thigh, shin, foot, target, kneePole, BEND_KNEE);
    const fq = new THREE.Quaternion().setFromEuler(new THREE.Euler(P.footPitch[side] + P.air * 0.55, P.footYaw[side], 0, 'YXZ'));
    foot.quaternion.copy(foot.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(fq));
    // Counter-bend toe joint during heel-lift so boot forefoot stays flush with the stone floor
    if (toe) toe.quaternion.copy(Q(clamp(-P.footPitch[side] * 0.68, -0.42, 0.36), 0, 0));
    foot.updateMatrixWorld(true);
  }
  // sword arm: clavicle-scapula coupling + dynamically steered martial elbow pole + inertial blade edge follow-through
  {
    const hs = sprHand.step(P.hand, dt).map(v => v * KS), ds = sprDir.step(P.dir, dt);
    if (B.clavicle_L) {
      const liftL = clamp((hs[1] - 0.70) * 0.48, -0.08, 0.28);
      const reachL = clamp((hs[2] - 0.14) * 0.34 + spinLag * 0.18, -0.18, 0.22);
      B.clavicle_L.quaternion.copy(Q(0, -reachL, liftL));
      B.clavicle_L.updateMatrixWorld(true);
    }
    const hand = toW(hs), dirR = V(...ds).normalize(), dir = dirR.clone().transformDirection(rootM);
    const sh = B.upperarm_L.getWorldPosition(V());
    const overheadL = smooth01((hs[1] - 0.72) / 0.52);
    const crossL = clamp(-hs[0] * 1.45, 0, 1);
    const poleL = V(
      0.38 + overheadL * 0.18 - crossL * 0.08,
      -0.25 + overheadL * 0.36 + crossL * 0.22,
      -1.0 + overheadL * 0.72 + crossL * 0.44
    ).transformDirection(rootM).multiplyScalar(0.46);
    twoBone(B.upperarm_L, B.forearm_L, B.hand_L, hand, sh.clone().add(poleL), BEND_ELBOW);
    const tipR = V(...hs).addScaledVector(dirR, 0.65);
    const want = V(1, 0, 0);
    if (prevTipR && dt > 0) { const vel = tipR.clone().sub(prevTipR); const sp = smooth01((vel.length() / dt - 0.55) / 2.0);
      if (vel.lengthSq() > 1e-10) { vel.normalize(); if (vel.dot(edgeS) < 0) vel.negate(); want.lerp(vel, sp); } }
    if (dt > 0) { prevTipR = tipR; edgeS.lerp(want, 1 - Math.exp(-15 * dt)).normalize(); }
    const edgeR = edgeS.clone();
    orientHand(B.hand_L, dir, edgeR.transformDirection(rootM));
  }
  {
    const hr = sprHandR.step(P.handR, dt).map(v => v * KS), hand = toW(hr);
    if (B.clavicle_R) {
      const liftR = clamp((hr[1] - 0.70) * 0.48, -0.08, 0.26);
      const reachR = clamp((hr[2] - 0.12) * 0.34 - spinLag * 0.16, -0.18, 0.20);
      B.clavicle_R.quaternion.copy(Q(0, reachR, -liftR));
      B.clavicle_R.updateMatrixWorld(true);
    }
    const sh = B.upperarm_R.getWorldPosition(V());
    const overheadR = smooth01((hr[1] - 0.72) / 0.52);
    const poleR = V(
      -0.36 - overheadR * 0.16,
      -0.24 + overheadR * 0.32,
      -1.0 + overheadR * 0.62
    ).transformDirection(rootM).multiplyScalar(0.46);
    twoBone(B.upperarm_R, B.forearm_R, B.hand_R, hand, sh.clone().add(poleR), BEND_ELBOW);
  }
  // 5-axis 4-bone spiral cloak chain: graceful pitch billow, lateral whip, AND helical Y-twist during whirlwind spins & combo transitions
  const rp = B.root.getWorldPosition(V());
  if (dt > 0) rootVel.lerp(rp.clone().sub(prevRoot).divideScalar(dt), 0.52);
  prevRoot.copy(rp);
  const vLocal = rootVel.clone().applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, P.yaw + P.hipsRot[1], 0)).invert());
  let capeBlast = comboSurge * 0.52;
  if (cur) {
    if (cur.i === 0 && cur.st > 1.05 && cur.st < 1.42) capeBlast = Math.max(capeBlast, 0.44);
    else if (cur.i === 1 && cur.st > 1.82 && cur.st < 2.34) capeBlast = Math.max(capeBlast, 0.94);
    else if (cur.i === 2 && cur.st > 2.86 && cur.st < 3.58) capeBlast = Math.max(capeBlast, 0.86);
    else if (cur.i === 3 && cur.st > 4.40 && cur.st < 5.08) capeBlast = Math.max(capeBlast, 0.96);
    else if (cur.i === 3 && cur.st >= 5.08 && cur.st < 5.72) capeBlast = Math.max(capeBlast, 1.12 * Math.max(0, 1 - (cur.st - 5.08) / 0.64));
  }
  const lift = clamp(0.09 + vLocal.z * 0.32 - rootVel.y * 0.22 + Math.abs(P.yawRate) * 0.085 + capeBlast, 0.02, 1.65);
  const swayC = clamp(-vLocal.x * 0.36 - clamp(P.yawRate * 0.042, -0.58, 0.58), -0.74, 0.74);
  const twistC = clamp(-P.yawRate * 0.055, -0.68, 0.68);
  if (dt > 0) cape.forEach((c, i) => {
    const k = [72, 92, 112, 130][i], damp = [6.6, 7.0, 7.6, 8.2][i];
    const wave = (0.038 + capeBlast * 0.095) * Math.sin(simT * (2.0 + capeBlast * 6.8) - i * 1.02);
    const tgt = lift * [0.48, 0.36, 0.27, 0.21][i] + (i ? cape[i - 1].a * 0.26 : 0) + wave;
    c.v += (k * (tgt - c.a) - damp * c.v) * dt; c.a += c.v * dt;
    c.sv += (k * (swayC * [0.46, 0.36, 0.28, 0.22][i] - c.s) - damp * c.sv) * dt; c.s += c.sv * dt;
    const twTgt = twistC * [0.42, 0.36, 0.30, 0.24][i] + Math.cos(simT * 2.4 - i * 0.9) * (0.02 + capeBlast * 0.08);
    c.twv += (k * 0.85 * (twTgt - c.tw) - damp * c.twv) * dt; c.tw += c.twv * dt;
  });
  cape.forEach((c, i) => { const cb = B['cape' + (i + 1)]; if (cb) cb.quaternion.copy(Q(c.a, c.tw, c.s)); });
  // a short cross-fade from the last pose whenever the body changes what drives it
  if (blend) {
    blend.t += dt; const w = smooth01(blend.t / blend.dur);
    for (const [b, q] of blend.q) { const now = b.quaternion.clone(); b.quaternion.slerpQuaternions(q, now, w); }
    B.hips.position.lerpVectors(blend.hp, B.hips.position.clone(), w);
    if (w >= 1) blend = null;
  }
  rig.model.updateMatrixWorld(true);
  popGuard(dt);
}
// Pop guard: a limb bone may not turn faster than ~40 degrees a frame (2400 deg/s, past the fastest
// cut). Any rare solver discontinuity is spread over a few frames instead of snapping; ordinary motion
// never reaches the limit. Parents first, so a corrected arm carries its hand.
const POP_BONES = ['upperarm_L', 'forearm_L', 'hand_L', 'upperarm_R', 'forearm_R', 'hand_R', 'thigh_L', 'shin_L', 'foot_L', 'thigh_R', 'shin_R', 'foot_R', 'neck', 'head'];
const popPrev = new Map(), _pq = new THREE.Quaternion(), _pq2 = new THREE.Quaternion();
function popGuard(dt) {
  if (!(dt > 0) || window.__noPG) return;
  const MAX = 40 * Math.PI / 180 * Math.min(2, dt * 60);
  for (const n of POP_BONES) {
    const b = rig.bones[n]; if (!b) continue;
    const wq = b.getWorldQuaternion(_pq), prev = popPrev.get(n);
    if (prev) { const ang = prev.angleTo(wq);
      if (ang > MAX) { const lim = prev.clone().slerp(wq, MAX / ang);
        b.quaternion.copy(b.parent.getWorldQuaternion(_pq2).invert().multiply(lim)); b.updateMatrixWorld(true); wq.copy(lim); } }
    if (prev) prev.copy(wq); else popPrev.set(n, wq.clone());
  }
}

// ---------------------------------------------------------------- footprints
// A boot print is pressed where each heel lands: a sole silhouette (forefoot and heel pads joined by a
// narrow waist, the inner edge straighter than the outer, mirrored left/right) with transverse tread lugs.
// It darkens the stone (compacted, damp dust) and leaves a faint lighter rim of pushed-out dust; deeper
// when running; it dries out over ten seconds.
const prints = (() => {
  const N = 64;
  const g = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
  const iD = new Float32Array(N * 4); // x, z, yaw, side(+1 L / -1 R)
  const iT = new Float32Array(N * 2).fill(-99); // birth time, depth
  const aD = new THREE.InstancedBufferAttribute(iD, 4), aT = new THREE.InstancedBufferAttribute(iT, 2);
  aD.setUsage(THREE.DynamicDrawUsage); aT.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('iD', aD); g.setAttribute('iT', aT); g.instanceCount = N;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: FU.uTime }, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: `attribute vec4 iD; attribute vec2 iT; varying vec2 vP; varying float vSide, vAge, vDepth;
      void main(){ vP = position.xz; vSide = iD.w; vAge = iT.x; vDepth = iT.y;
        float c = cos(iD.z), s = sin(iD.z);
        vec2 q = position.xz * vec2(0.115, 0.21);                 // sole: heroic executioner boot scale
        vec2 w = vec2(q.x * c + q.y * s, -q.x * s + q.y * c);
        gl_Position = projectionMatrix * viewMatrix * vec4(iD.x + w.x, 0.002, iD.y + w.y, 1.0); }`,
    fragmentShader: `uniform float uTime; varying vec2 vP; varying float vSide, vAge, vDepth;
      float hh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float sdE(vec2 p, vec2 r){ float k = length(p / r); return (k - 1.0) * min(r.x, r.y); }
      void main(){ float age = uTime - vAge; if (age < 0.0 || age > 10.0) discard;
        vec2 p = vP * vec2(0.115, 0.21); p.x *= vSide;            // mirror: +x is always the outer edge
        // forefoot pad, heel pad, a narrow waist; the arch eats the inner side of the waist
        float fore = sdE(p - vec2(0.006, 0.044), vec2(0.054, 0.064));
        float heel = sdE(p - vec2(0.0, -0.066), vec2(0.042, 0.042));
        float waist = sdE(p - vec2(0.016, -0.011), vec2(0.03, 0.056));
        float d = min(min(fore, heel), waist);
        float n = hh(floor(vP * 40.0));
        d += (n - 0.5) * 0.004;                                   // grainy, broken outline
        if (d > 0.008) discard;
        // tread: transverse lugs on the pads, a smooth waist
        float lugs = step(0.5, fract(p.y * 70.0)) * step(min(fore, heel), 0.0);
        float press = smoothstep(0.005, -0.005, d);
        float rim = smoothstep(0.008, 0.0025, d) * (1.0 - press); // dust pushed out round the edge
        float fade = 1.0 - smoothstep(4.0, 10.0, age);
        float a = (press * (0.55 + 0.2 * lugs) * vDepth + rim * 0.12) * fade;
        vec3 col = mix(vec3(0.045, 0.043, 0.042), vec3(0.32, 0.31, 0.3), rim);
        gl_FragColor = vec4(col, a); }`,
  });
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.renderOrder = 1; scene.add(mesh);
  let i = 0;
  return {
    stamp(side) {
      if (!rig) return;
      const f = rig.bones['foot_' + side].getWorldPosition(V()), yaw = feet[side].yaw;
      // the ankle sits over the back third of the sole: move the print centre forward along the foot
      const fx = f.x + Math.sin(yaw) * 0.03, fz = f.z + Math.cos(yaw) * 0.03;
      iD.set([fx, fz, yaw, side === 'L' ? 1 : -1], i * 4); iT.set([simT, lerp(0.75, 1.15, gait.run)], i * 2);
      i = (i + 1) % N; aD.needsUpdate = true; aT.needsUpdate = true;
    },
  };
})();

// ---------------------------------------------------------------- darkness flame along the cape's hem
// Two layers, both drawn from the baked fire flipbook (tools/vfx/fluid.py):
//  * tongues anchored on the hem: each stands on a hem vertex (skinned every frame, so they ride the cloth),
//    loops the burn at its own phase, and leans back against the motion (relative wind, spring-smoothed);
//  * embers: tongues that tear off, rise by buoyancy, drift under air drag and burn out, so a running
//    warden leaves a trail.
// Shading is a "dark fire" ramp on flame intensity: a thin bright lilac rim where the flame is thinnest,
// a saturated violet body, and a black-violet core where it is densest. Normal blending lets the core
// darken what is behind it; only the rim is above 1.0, so bloom picks out the outline, not the mass.
const CUE_U = { value: 0 };
const DARK_FIRE_FRAG = `uniform sampler2D uTex; uniform float uTime, uCue; varying vec2 vUv; varying float vF, vA; ${FLIP}
  // Signature inverted eclipse darkness-flame (attached-fire/SKILL.md):
  // Normal blending lets the dense inner core stay pitch-obsidian (darkening what sits behind it),
  // mid-density burns saturated blood-crimson, and the thin outer sheath spikes HDR gold-orange (>1.0)
  // so selective bloom outlines the silhouette crisply without flooding the mass.
  float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
  void main(){
    float seed = vF * 0.137;
    vec2 q = vec2(vUv.x * 3.4 + seed, vUv.y * 2.6 - uTime * 3.2);
    float n = vn(q) * 0.65 + vn(q * 2.4 + 7.1) * 0.35;
    vec2 uv = vec2(0.5 + (vUv.x - 0.5) * 0.88 + (n - 0.5) * 0.28 * vUv.y, vUv.y + (n - 0.5) * 0.08);
    float f = texture2D(uTex, flip(clamp(uv, 0.0, 1.0), vF)).r;
    float taper = smoothstep(0.0, 0.24, vUv.y) * smoothstep(1.0, 0.34, vUv.y);
    f *= taper * (0.64 + 0.64 * n);
    float a = smoothstep(0.08, 0.62, f) * vA;
    if (a < 0.01) discard;
    vec3 rimCol = mix(vec3(1.52, 0.52, 0.13), vec3(2.15, 1.28, 0.50), uCue);
    vec3 bodyCol = mix(vec3(0.68, 0.04, 0.05), vec3(1.25, 0.42, 0.08), uCue);
    vec3 coreCol = vec3(0.042, 0.010, 0.018);
    vec3 col = mix(rimCol, bodyCol, smoothstep(0.14, 0.46, f));
    col = mix(col, coreCol, smoothstep(0.56, 0.88, f) * (1.0 - vUv.y * 0.45));
    gl_FragColor = vec4(col, a * 0.64); }`;
const darkFire = (() => {
  const quad = () => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0]), 3)); g.setIndex([0, 1, 2, 1, 3, 2]); return g; };
  const dyn = (arr, k) => { const t = new THREE.InstancedBufferAttribute(arr, k); t.setUsage(THREE.DynamicDrawUsage); return t; };
  // anchored tongues
  const K = 28;
  const aP = new Float32Array(K * 3), aL = new Float32Array(K * 3), aS = new Float32Array(K * 4); // size w,h, phase, alpha
  const ag = quad(); ag.setAttribute('iP', dyn(aP, 3)); ag.setAttribute('iL', dyn(aL, 3)); ag.setAttribute('iS', dyn(aS, 4)); ag.instanceCount = K;
  const amat = new THREE.ShaderMaterial({
    uniforms: { uTex: { value: FIRE_TEX }, uTime: FU.uTime, uCue: CUE_U }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `attribute vec3 iP, iL; attribute vec4 iS; uniform float uTime; varying vec2 vUv; varying float vF, vA;
      void main(){ vUv = position.xy + vec2(0.5, 0.0); vF = mod(uTime * 24.0 + iS.z * 64.0, 64.0); vA = iS.w;
        vec4 base = viewMatrix * vec4(iP, 1.0);
        vec3 leanV = (viewMatrix * vec4(iL, 0.0)).xyz;
        vec3 p = base.xyz + vec3(position.x * iS.x, (position.y - 0.08) * iS.y, 0.0) + leanV * position.y * position.y;
        gl_Position = projectionMatrix * vec4(p, 1.0); }`,
    fragmentShader: DARK_FIRE_FRAG,
  });
  amat.userData.bloom = true;
  const anchored = new THREE.Mesh(ag, amat); anchored.frustumCulled = false; anchored.renderOrder = 4; anchored.visible = false; scene.add(anchored);
  // embers
  const N = 160;
  const P = new Float32Array(N * 3), Vv = new Float32Array(N * 3), E = new Float32Array(N * 4); // w, h, frame, alpha
  const life = new Float32Array(N), max = new Float32Array(N), f0 = new Float32Array(N);
  const eg = quad(); eg.setAttribute('iP', dyn(P, 3)); eg.setAttribute('iE', dyn(E, 4)); eg.instanceCount = N;
  const emat = new THREE.ShaderMaterial({
    uniforms: { uTex: { value: FIRE_TEX } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: `attribute vec3 iP; attribute vec4 iE; varying vec2 vUv; varying float vF, vA;
      void main(){ vUv = position.xy + vec2(0.5, 0.0); vF = iE.z; vA = iE.w;
        vec4 mv = viewMatrix * vec4(iP, 1.0); mv.xy += vec2(position.x * iE.x, (position.y - 0.3) * iE.y);
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec2 vUv; varying float vF, vA;
      void main(){ vec2 d = (vUv - vec2(0.5, 0.3)) * vec2(1.0, 1.6); float r2 = dot(d, d);
        float core = exp(-r2 * 260.0), halo = exp(-r2 * 34.0) * 0.22;
        float flick = 0.75 + 0.25 * sin(vF * 3.1);
        vec3 col = vec3(1.0, 0.72, 0.38) * core + vec3(0.8, 0.12, 0.04) * halo;   // red-gold, the skill palette
        gl_FragColor = vec4(col * vA * flick, 1.0); }`,
  });
  const embers = new THREE.Mesh(eg, emat); embers.frustumCulled = false; embers.renderOrder = 4; scene.add(embers);
  let i0 = 0, acc = 0, hem = null, skinned = null, order = null;
  const tmp = V(), lean = V(), leanV = V();
  for (let k = 0; k < K; k++) aS.set([0, 0, Math.random(), 0], k * 4);
  function setup() {
    rig.model.traverse(o => { if (o.isSkinnedMesh && !skinned) skinned = o; });
    if (!skinned) return;
    const ci = skinned.skeleton.bones.indexOf(rig.bones.cape4 || rig.bones.cape3);
    const ciPrev = skinned.skeleton.bones.indexOf(rig.bones.cape3);
    const pos = skinned.geometry.attributes.position, si = skinned.geometry.attributes.skinIndex, sw = skinned.geometry.attributes.skinWeight;
    const cand = [];
    for (let v = 0; v < pos.count; v++) {
      let w = 0;
      for (let k = 0; k < 4; k++) {
        const bi = si.getComponent(v, k);
        if (bi === ci || bi === ciPrev) w += sw.getComponent(v, k);
      }
      if (w > 0.45 && pos.getY(v) < 0.25) cand.push([v, pos.getY(v)]);
    }
    if (!cand.length) return;
    // the hem: in each of 28 sectors round the body, the lowest vertex the bottom cape bone drives
    const best = new Map();
    for (const [v, y] of cand) { const sec = Math.floor((Math.atan2(pos.getX(v), pos.getZ(v)) + Math.PI) / TAU * 28); const b = best.get(sec); if (!b || y < b[1]) best.set(sec, [v, y]); }
    const minY = Math.min(...[...best.values()].map(b => b[1]));
    hem = [...best.values()].filter(b => b[1] < minY + 0.3).map(b => b[0]);
    // one tongue per sector, going round the hem, so neighbours overlap into one continuous band of fire
    const sorted = [...hem].sort((a, b) => Math.atan2(pos.getX(a), pos.getZ(a)) - Math.atan2(pos.getX(b), pos.getZ(b)));
    order = Array.from({ length: K }, (_, k) => sorted[Math.floor(k / K * sorted.length)]);
  }
  const hemPoint = (v, out) => { skinned.getVertexPosition(v, out); return skinned.localToWorld(out); };
  function update(dt) {
    if (!hem && rig) setup();
    if (!hem) return;
    const sp = ch.vel.length();
    if (dt > 0) {
      // relative wind: the flames trail opposite to the body's velocity, and spring back when it stops
      const target = rootVel.clone().setY(0).multiplyScalar(-0.09); if (target.length() > 0.22) target.setLength(0.22);
      leanV.addScaledVector(V().subVectors(target, lean), 60 * dt).multiplyScalar(Math.exp(-9 * dt)); lean.addScaledVector(leanV, dt);
      const cen = rig.bones.hips.getWorldPosition(V());
      order.forEach((v, k) => {
        hemPoint(v, tmp);
        const out = V(tmp.x - cen.x, 0, tmp.z - cen.z).normalize().multiplyScalar(0.02);
        aP.set([tmp.x + out.x, tmp.y + 0.005, tmp.z + out.z], k * 3); aL.set([lean.x, 0, lean.z], k * 3);
        // ends of the hem burn lower than its middle
        // organic wispy dark-fire veil curling seamlessly off the tattered crimson cloak hem
        const varH = 0.68 + 0.52 * Math.abs(Math.sin(k * 1.9 + 0.7));
        const h = 0.078 * varH * (1 + 0.22 * Math.sin(simT * 6.3 + k * 2.3) + 0.12 * Math.sin(simT * 11.7 + k * 0.9));
        aS[k * 4] = h * 1.38; aS[k * 4 + 1] = h * 1.12; aS[k * 4 + 3] = 0.44 * varH;
      });
      ag.attributes.iP.needsUpdate = ag.attributes.iL.needsUpdate = ag.attributes.iS.needsUpdate = true; anchored.visible = true;
      // embers tear off faster when the hem moves through the air
      acc += dt * (12 + 18 * Math.min(1, sp / 2.3));
      while (acc >= 1) {
        acc -= 1;
        hemPoint(hem[(Math.random() * hem.length) | 0], tmp);
        const i = i0; i0 = (i0 + 1) % N;
        P.set([tmp.x, tmp.y + 0.08 + Math.random() * 0.06, tmp.z], i * 3);
        Vv.set([(Math.random() - 0.5) * 0.1, 0.25 + Math.random() * 0.15, (Math.random() - 0.5) * 0.1], i * 3);
        life[i] = 0; max[i] = 0.18 + Math.random() * 0.18; f0[i] = Math.random() * 30;
        const s = 0.14 + Math.random() * 0.1; E.set([s * 0.5, s, f0[i], 0], i * 4);
      }
    }
    for (let i = 0; i < N; i++) {
      if (max[i] <= 0) { E[i * 4 + 3] = 0; continue; }
      life[i] += dt; const L = life[i] / max[i];
      if (L >= 1) { max[i] = 0; E[i * 4 + 3] = 0; continue; }
      const j = i * 3;
      Vv[j + 1] += 1.2 * dt;                                     // buoyancy
      const k = Math.exp(-3.5 * dt); Vv[j] *= k; Vv[j + 2] *= k; // drag on the sideways drift
      P[j] += Vv[j] * dt; P[j + 1] += Vv[j + 1] * dt; P[j + 2] += Vv[j + 2] * dt;
      E[i * 4 + 2] = f0[i] + L * 34;                             // play the flipbook through its burn-out
      E[i * 4 + 3] = Math.min(1, L * 10) * (1 - L * L);
    }
    eg.attributes.iP.needsUpdate = eg.attributes.iE.needsUpdate = true;
  }
  // an ember torn off something else that burns (the blade, a burning target)
  function emit(pos, vel, size = 0.12) {
    const i = i0; i0 = (i0 + 1) % N;
    P.set([pos.x, pos.y, pos.z], i * 3); Vv.set([vel.x, vel.y, vel.z], i * 3);
    life[i] = 0; max[i] = 0.16 + Math.random() * 0.16; f0[i] = Math.random() * 30;
    E.set([size * 0.5, size, f0[i], 0], i * 4);
  }
  return { update, emit };
})();

// ---------------------------------------------------------------- anchored dark-fire tongues (blade and burns)
// Instanced flipbook tongues whose roots are set every frame by their owner; each leans by its own
// relative-wind vector (bent quadratically up the tongue, so the root stays put and the tip trails).
function flameSet(K) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0]), 3)); g.setIndex([0, 1, 2, 1, 3, 2]);
  const aP = new Float32Array(K * 3), aL = new Float32Array(K * 3), aS = new Float32Array(K * 4);
  const dyn = (arr, k) => { const t = new THREE.InstancedBufferAttribute(arr, k); t.setUsage(THREE.DynamicDrawUsage); return t; };
  g.setAttribute('iP', dyn(aP, 3)); g.setAttribute('iL', dyn(aL, 3)); g.setAttribute('iS', dyn(aS, 4)); g.instanceCount = K;
  for (let k = 0; k < K; k++) aS[k * 4 + 2] = Math.random();
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTex: { value: FIRE_TEX }, uTime: FU.uTime, uCue: CUE_U }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `attribute vec3 iP, iL; attribute vec4 iS; uniform float uTime; varying vec2 vUv; varying float vF, vA;
      void main(){ vUv = position.xy + vec2(0.5, 0.0); vF = mod(uTime * 24.0 + iS.z * 64.0, 64.0); vA = iS.w;
        vec4 base = viewMatrix * vec4(iP, 1.0); vec3 leanV = (viewMatrix * vec4(iL, 0.0)).xyz;
        vec3 p = base.xyz + vec3(position.x * iS.x, (position.y - 0.08) * iS.y, 0.0) + leanV * position.y * position.y;
        gl_Position = projectionMatrix * vec4(p, 1.0); }`,
    fragmentShader: DARK_FIRE_FRAG,
  });
  mat.userData.bloom = true;
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.renderOrder = 4; scene.add(mesh);
  return {
    K,
    set(k, p, lean, h, a) { aP.set([p.x, p.y, p.z], k * 3); aL.set([lean.x, lean.y, lean.z], k * 3); aS[k * 4] = h * 0.38; aS[k * 4 + 1] = h * 0.9; aS[k * 4 + 3] = a * 0.85; },
    off(k) { aS[k * 4 + 3] = 0; aS[k * 4 + 1] = 0; },
    commit() { g.attributes.iP.needsUpdate = g.attributes.iL.needsUpdate = g.attributes.iS.needsUpdate = true; },
  };
}

// The blade burns along its edge. Each flame root is a point on the edge (hand space, so it rides every
// swing); its lean is the air the point moves through: -velocity, scaled and clamped, so a resting blade
// burns straight up and a fast cut drags the flames out behind the edge and sheds embers.
const bladeFire = (() => {
  const K = 14, fs = flameSet(K), prev = [], lean = Array.from({ length: K }, () => V());
  // Sample seamlessly along the curved cutting edge of the Broad-Dao from guard (SW_ROOT) to point (SW_TIP)
  const local = Array.from({ length: K }, (_, k) => {
    const u = (k + 0.4) / K;
    const bellyX = 0.038 + 0.032 * Math.sin(u * Math.PI * 0.92);
    return V(bellyX, lerp(SW_ROOT.y - 0.03, SW_TIP.y + 0.025, u), SW_ROOT.z);
  });
  const light = new THREE.PointLight(0xff4a1c, 0, 1.8, 2); scene.add(light);
  // Heated steel: in the Eclipse kneel the blade is driven into the floor and glows from the point up
  const heatMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uHeat: { value: 0 }, uT: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uHeat, uT; varying vec2 vUv;
      void main(){ float x = abs(vUv.x * 2.0 - 1.0), y = vUv.y;
        float core = exp(-x * x * 40.0), glow = exp(-x * 5.0) * 0.6;
        float heat = smoothstep(0.0, 1.0, y) * (0.85 + 0.15 * sin(uT * 11.0 + y * 9.0));
        vec3 c = mix(vec3(0.55, 0.04, 0.02), mix(vec3(1.0, 0.32, 0.05), vec3(1.0, 0.8, 0.45), smoothstep(0.6, 1.0, heat)), smoothstep(0.15, 0.7, heat));
        float a = (core * 3.2 + glow) * (0.3 + 1.3 * heat) * smoothstep(0.0, 0.12, y) * uHeat;
        if (a < 0.003) discard; gl_FragColor = vec4(c * a, 1.0); }` });
  const heat = new THREE.Group();
  const bladeLen = Math.abs(SW_TIP.y - SW_ROOT.y);
  for (let k = 0; k < 2; k++) {
    const q = new THREE.Mesh(new THREE.PlaneGeometry(0.17, bladeLen), heatMat);
    q.rotation.y = k * Math.PI / 2; q.rotation.z = Math.PI;
    q.position.set(0.025, (SW_ROOT.y + SW_TIP.y) * 0.5, SW_ROOT.z);
    q.frustumCulled = false; q.renderOrder = 3; heat.add(q);
  }
  let heatAttached = false, plant = 0;
  function update(dt) {
    if (!rig || dt <= 0) return;
    if (!heatAttached) { rig.bones.hand_L.add(heat); heatAttached = true; }
    const want = cur && cur.i === 3 && cur.st > 5.08 && cur.st < 6.05 ? 1 : (cur && cur.i === 2 && cur.st > 3.36 && cur.st < 3.85 ? 0.62 : 0);
    plant += (want - plant) * (1 - Math.exp(-(want ? 9 : 3) * dt));
    heatMat.uniforms.uHeat.value = plant; heatMat.uniforms.uT.value = simT;
    let speedMax = 0;
    for (let k = 0; k < K; k++) {
      const p = rig.bones.hand_L.localToWorld(local[k].clone());
      const v = prev[k] ? p.clone().sub(prev[k]).divideScalar(dt) : V(); prev[k] = p.clone();
      const sp = v.length(); speedMax = Math.max(speedMax, sp);
      const wantL = v.multiplyScalar(-0.042); if (wantL.length() > 0.28) wantL.setLength(0.28);
      lean[k].lerp(wantL, 1 - Math.exp(-25 * dt));
      // flames overlap seamlessly with organic height modulation along the curved steel edge
      const organic = 0.72 + 0.45 * Math.sin(k * 2.4 + simT * 3.1) * Math.sin(k * 1.1 + 0.6);
      const h = (0.042 + 0.044 * Math.sin(Math.PI * (k + 0.5) / K)) * organic * (1 + 0.14 * Math.sin(simT * 9 + k * 1.7)) * (1 + 0.7 * plant * k / K);
      fs.set(k, p, lean[k], h, 0.72);
      if (sp > 2.5 && Math.random() < dt * sp * 1.6) darkFire.emit(p, V(-v.x * 0.012, 0.3 + Math.random() * 0.2, -v.z * 0.012).add(lean[k].clone().multiplyScalar(2)), 0.07 + Math.random() * 0.05);
    }
    fs.commit();
    light.position.copy(rig.bones.hand_L.localToWorld(V(0.03, lerp(SW_ROOT.y, SW_TIP.y, 0.55), SW_ROOT.z)));
    light.intensity = (0.62 + 0.12 * Math.sin(simT * 13) + 0.08 * Math.sin(simT * 29)) * (1 + 3.5 * plant);
    if (plant > 0.5) light.position.copy(rig.bones.hand_L.localToWorld(SW_TIP.clone()));
  }
  return { update };
})();

// Fire that sticks: a cut leaves burning residue on the struck surface (the darkness flame clings to what
// the edge touched). Each spot keeps its offset in the target's frame, so it rides the rocking stone, burns
// down over a few seconds, sheds embers, and lights the stone with a small violet light per target.
const burns = (() => {
  const K = 30, fs = flameSet(K), spots = [];
  const lights = new Map();
  function ignite(t, worldPoint, dir, n) {
    if (!t || !t.alive) return;
    for (let i = 0; i < n; i++) {
      // scatter the spots across the struck face, on the stone's skin (the shaft is ~0.13 m in radius)
      const off = V().subVectors(worldPoint, t.home); off.y = clamp(off.y + (Math.random() - 0.5) * 0.25, 0.25, 0.95);
      const side = V(-dir.z, 0, dir.x).multiplyScalar((Math.random() - 0.5) * 0.18);
      const radial = V(off.x, 0, off.z).add(side); if (radial.lengthSq() < 1e-6) radial.copy(dir).multiplyScalar(-1);
      radial.setLength(0.12 + 0.02 * Math.random()); off.x = radial.x; off.z = radial.z;
      const storedOff = t.body ? (t.body.updateMatrixWorld(true), t.body.worldToLocal(t.g.position.clone().add(off))) : off;
      if (spots.length >= K) spots.shift();
      spots.push({ t, off: storedOff, age: 0, life: 3 + Math.random() * 2, h: 0.17 + Math.random() * 0.1 });
    }
    if (!lights.has(t)) { const l = new THREE.PointLight(0xff4a1c, 0, 1.6, 2); scene.add(l); lights.set(t, l); }
  }
  function update(dt) {
    const per = new Map();
    for (let i = spots.length - 1; i >= 0; i--) {
      const s = spots[i];
      if (s.t.state !== 'alive') { spots.splice(i, 1); continue; }   // the stone broke: its fire goes with the rubble
      s.age += dt; if (s.age > s.life) { spots.splice(i, 1); continue; }
      per.set(s.t, (per.get(s.t) || 0) + 1);
    }
    for (let k = 0; k < K; k++) {
      const s = spots[k];
      if (!s) { fs.off(k); continue; }
      const u = s.age / s.life;
      const p = s.t.body ? s.t.body.localToWorld(s.off.clone()) : s.t.g.position.clone().add(s.off);
      const h = s.h * Math.min(1, s.age * 8) * (1 - u * u);       // flares up, then burns down
      const leanVec = V(s.off.x, 0, s.off.z).multiplyScalar(0.25);
      fs.set(k, p, leanVec, h, 0.95);
      if (dt > 0 && Math.random() < dt * 4 * (1 - u)) darkFire.emit(p.clone().add(V(0, h * 0.6, 0)), V((Math.random() - 0.5) * 0.1, 0.35, (Math.random() - 0.5) * 0.1), 0.06 + 0.04 * Math.random());
    }
    fs.commit();
    for (const [t, l] of lights) { const n = per.get(t) || 0; l.position.copy(t.g.position).add(V(0, 0.6, 0)); l.intensity = Math.min(1.2, n * 0.18) * (0.85 + 0.15 * Math.sin(simT * 17)); }
  }
  return { ignite, update };
})();

// ---------------------------------------------------------------- frame
const clock = new THREE.Clock();
let started = false, skel = null, gaitTxtT = 0;
function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h, false); composer.setSize(w, h); bloomComposer.setPixelRatio(renderer.getPixelRatio() * 0.5); bloomComposer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
  const sc = h * renderer.getPixelRatio() * 0.5; for (const p of PARTS) p.mat.uniforms.uScale.value = sc;
}
new ResizeObserver(resize).observe(stage);
const _m4 = new THREE.Matrix4();
function frame(rdt) {
  realT += rdt;
  // one game clock for everything: slow motion (Chậm ¼) and hitstop stretch shaders, particles, fades and shake
  const ts = slowMo ? 0.25 : 1;
  timeScale = ts;
  let dt;
  if (freeze > 0) { freeze -= rdt * ts; dt = 0; } else dt = rdt * ts;
  simT += dt;
  FU.uTime.value = simT;
  for (let i = 0; i < 4; i++) cds[i] = Math.max(0, cds[i] - dt);
  ch.hsv += (-170 * ch.hs - 18 * ch.hsv) * dt; ch.hs += ch.hsv * dt; // pelvis spring (landing squash, push-off)

  pollPad(rdt); stepSprings(rdt);
  let dark = 0; fovOff = 0;
  if (rig) {
    let P;
    if (cur) {
      const s = cur;
      s.tau += dt; s.st = animAt(s, s.tau);
      while (s.evI < s.events.length && s.tau >= s.events[s.evI][0]) { s.events[s.evI][1](); s.evI++; if (cur !== s) break; }
      if (cur === s) {
        // rhythm window: the blade and cloak trim flare gold; a buffered press or active auto-combo kata chains seamlessly
        if (s.win && s.tau >= s.win[0] && s.tau <= s.win[1] && !s.missed && !s.late) {
          rhythmCue = Math.max(rhythmCue, 0.72);
          const autoReady = autoCombo && s.tau >= s.win[0] + Math.min(0.06, (s.win[1] - s.win[0]) * 0.28);
          if (s.buffered || autoReady) chainNext();
        }
        if (cur === s && s.pull && s.tau > phaseStart(s, 1) && s.tau < phaseStart(s, 2)) {
          // Huyết Toàn draws everything in reach toward the spin: an inward acceleration, capped speed
          for (const t of dummies) { const v = V(ch.pos.x - t.pos.x, 0, ch.pos.z - t.pos.z), d = v.length();
            if (d < s.pull.R + t.col.r && d > 0.45) { t.vel.addScaledVector(v.normalize(), s.pull.force * 4 * dt); const sp = t.vel.length(), mx = s.pull.force * 1.1; if (sp > mx) t.vel.multiplyScalar(mx / sp); t.pulled = 0.25; } }
        }
        if (cur === s && s.tau >= s.total) endSkill();
      }
      // Kinetic lens anticipation & release curves (hit-feel-post/SKILL.md)
      if (cur && cur.i === 0) {
        const c1 = phaseStart(cur, 1);
        fovOff = cur.tau < c1 ? -1.2 * smooth01(cur.tau / Math.max(0.01, c1)) : 1.8 * Math.exp(-(cur.tau - c1) * 9.0);
      } else if (cur && cur.i === 1) {
        fovOff = 1.4 * Math.sin(clamp(cur.tau / Math.max(0.1, cur.total), 0, 1) * Math.PI);
      } else if (cur && cur.i === 2) {
        const c1 = phaseStart(cur, 1) + cur.durs[1] * 0.23;
        fovOff = cur.tau < c1 ? -2.8 * smooth01(cur.tau / Math.max(0.01, c1)) : 3.4 * Math.exp(-(cur.tau - c1) * 6.5);
      } else if (cur && cur.i === 3) { const c0 = phaseStart(cur, 1), c1 = phaseStart(cur, 2);
        dark = cur.tau < c0 ? smooth01((cur.tau - c0 + 0.12) / 0.12) * 0.3 : cur.tau < c1 ? 0.3 + 0.7 * smooth01((cur.tau - c0) / (c1 - c0)) : Math.max(0, 1 - smooth01((cur.tau - c1 - 0.55) / 0.75)) * 0.92;
        // lens: a slow push-in while the void compresses, then a kick out on the detonation that settles back
        fovOff = cur.tau < c0 ? 0 : cur.tau < c1 ? -4 * smooth01((cur.tau - c0) / (c1 - c0)) : 7 * Math.exp(-(cur.tau - c1) * 5) * Math.min(1, (cur.tau - c1) / 0.03) - 4 * Math.exp(-(cur.tau - c1) * 40); }
    }
    comboSurge = Math.max(0, comboSurge - dt * 2.4);
    if (cur) P = skillPose(dt);
    else { if (started && dt > 0) updateLoco(dt); P = locoPose(); }
    if (dt > 0) applyPose(P, dt);
    // blade trail: stays lush and continuous across chained combos with escalating combo stage heat (I -> IV)
    const tip = swordW(SW_TIP), root = swordW(SW_ROOT);
    const active = !!cur && (TRAIL_WIN.some(([a, b]) => cur.st > a && cur.st < b) || comboSurge > 0.35);
    const comboStage = cur ? (cur.chained ? cur.i : Math.min(cur.i, 1)) : 0;
    updateTrail(simT, root, tip, active, cur && cur.chained ? 0.19 : 0.15);
    // the cut sheds blood-red sand and escalating golden eclipse sparks off its outer half as the blade passes
    if (active && dt > 0 && prevTipD) {
      const vt = tip.clone().sub(prevTipD).divideScalar(dt);
      for (let k = 0; k < 10; k++) { const f = 0.45 + Math.random() * 0.6, p = root.clone().lerp(tip, f).lerp(prevTipD.clone().lerp(prevRootD, 1 - f), Math.random());
        vfx.dust(p, vt.clone().multiplyScalar(0.06), { n: 1, spread: 0.35 }); }
      if (comboStage >= 1 || comboSurge > 0.15) vfx.comboFlowSpark?.({ root, tip, vel: vt, stage: comboStage + comboSurge });
    }
    prevTipD = tip.clone(); prevRootD = root.clone();
    trail.mat.uniforms.uCol.value.copy(CRIMSON);
    trail.mat.uniforms.uCue.value = Math.max(rhythmCue, comboSurge * 0.85);
    trail.mat.uniforms.uStage.value = comboStage;
    // Dynamic hero sculpting rim light + live weapon fire bounce tracking the Broad-Dao tip
    heroRim.position.set(ch.pos.x - 0.85, ch.y + 1.55, ch.pos.z - 0.75);
    bladeLight.position.copy(tip).add(V(0, 0.08, 0));
    bladeLight.intensity = (active ? 1.95 + comboStage * 0.25 : 0.65) + Math.max(rhythmCue, comboSurge) * 1.15;
    if (cur && cur.i === 2 && cur.st > 3.45 && cur.st < 3.85 && Math.random() < 0.5 && dt > 0) vfx.ember(V(tip.x, 0.02, tip.z), V((Math.random() - 0.5) * 0.8, 0.6 + Math.random(), (Math.random() - 0.5) * 0.8), { life: 0.4, size: 0.009 });
  }
  // Subtle ambient volcanic embers drifting across the dark hex arena + cyan arcane motes rising off sanctuary obelisks
  if (dt > 0 && Math.random() < dt * 11) {
    const a = Math.random() * TAU, r = 0.8 + Math.random() * 6.5;
    vfx.ember(V(ch.pos.x + Math.cos(a) * r, 0.06 + Math.random() * 0.9, ch.pos.z + Math.sin(a) * r),
      V((Math.random() - 0.5) * 0.25, 0.22 + Math.random() * 0.35, (Math.random() - 0.5) * 0.25),
      { life: 1.6 + Math.random() * 1.8, size: 0.005 + Math.random() * 0.005, heat: 0.5 + Math.random() * 0.4, g: -0.06, drag: 0.4, alpha: 0.65 });
  }
  if (dt > 0 && decorStones.length && Math.random() < dt * 7) {
    const ob = decorStones[Math.floor(Math.random() * decorStones.length)];
    const a = Math.random() * TAU;
    glow.emit([ob.home.x + Math.cos(a) * 0.18, 0.42 + Math.random() * 0.35, ob.home.z + Math.sin(a) * 0.18],
      [(Math.random() - 0.5) * 0.12, 0.28 + Math.random() * 0.25, (Math.random() - 0.5) * 0.12],
      1.6 + Math.random() * 1.2, [0.16, 0.98, 0.86], 0.42 + Math.random() * 0.35);
  }
  rhythmCue = Math.max(0, rhythmCue - dt * 3);
  CUE_U.value = rhythmCue;
  for (const z of zones) z.t -= dt;
  for (let i = zones.length - 1; i >= 0; i--) { const z = zones[i]; if (z.t <= 0) { zones.splice(i, 1); continue; } for (const t of dummies) if (Math.hypot(t.pos.x - z.c.x, t.pos.z - z.c.z) < z.R) t.slow = Math.max(t.slow, 0.2); }
  key.intensity = LIGHT0.key * (1 - dark * 0.45); fill.intensity = LIGHT0.fill * (1 - dark * 0.45); rim.intensity = LIGHT0.rim * (1 - dark * 0.45); heroRim.intensity = LIGHT0.heroRim * (1 - dark * 0.32); scene.environmentIntensity = LIGHT0.env * (1 - dark * 0.45);
  SKY_U.uDark.value = dark;
  grade.uniforms.uDark.value = dark;
  fovNow += (BASE_FOV + fovOff - fovNow) * (1 - Math.exp(-(fovOff > fovNow - BASE_FOV ? 30 : 12) * rdt));
  { const f = fovNow + fovPunch.x; if (Math.abs(camera.fov - f) > 1e-3) { camera.fov = f; camera.updateProjectionMatrix(); } }
  post.flash = Math.max(0, post.flash - dt * 12); grade.uniforms.uFlash.value = post.flash * post.flash;
  // effects, particles, debris, targets
  for (let i = fx.length - 1; i >= 0; i--) { const f = fx[i]; f.t += dt; const u = Math.min(1, f.t / f.dur); f.update(u, dt); if (u >= 1) { scene.remove(f.mesh); f.mesh.geometry.dispose(); fx.splice(i, 1); } }
  for (let i = lights.length - 1; i >= 0; i--) { const L = lights[i]; L.t += dt; const u = L.t / L.dur; L.l.intensity = L.i0 * Math.max(0, 1 - u) ** 2; if (u >= 1) { scene.remove(L.l); lights.splice(i, 1); } }
  for (const p of PARTS) p.update(dt);
  darkFire.update(dt);
  bladeFire.update(dt);
  burns.update(dt);
  deb.forEach((d, i) => {
    if (d.live) {
      d.v.y -= G * dt; d.p.addScaledVector(d.v, dt);
      if (d.p.y < 0.02 * d.s) { d.p.y = 0.02 * d.s; d.v.y *= -0.32; d.v.x *= 0.7; d.v.z *= 0.7; d.w.multiplyScalar(0.7); if (Math.abs(d.v.y) < 0.1) d.v.y = 0; }
      kick(d.p, d.v, d.w, 0.12);
      d.q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(d.w.x * dt, d.w.y * dt, d.w.z * dt)));
    }
    debMesh.setMatrixAt(i, _m4.compose(d.p, d.q, V(d.s, d.s, d.s)));
  });
  debMesh.instanceMatrix.needsUpdate = true;
  for (const t of decorStones) t.update(dt, rdt);
  for (const d of dummies) {
    d.update(dt);
    if (d.shk > 0) { // 22 Hz shudder, mostly while the hit freezes the clock, gone in ~0.2 s of real time
      const a = d.shk * (freeze > 0 ? 0.03 : 0.012) * Math.sin(realT * 138);
      d.g.position.x += d.shkDir.x * a; d.g.position.z += d.shkDir.z * a;
      d.shk = Math.max(0, d.shk - rdt * (freeze > 0 ? 2 : 7));
    }
  }
  vfx.update(dt);
  // Drive real-time wet basalt puddle fire reflections + thermal air heat-haze distortion from live fire radiance
  {
    const fr = vfx.getFireRadiance();
    const useVfx = fr.intensity > bladeLight.intensity * 0.65 && fr.pos;
    const tgtPos = useVfx ? fr.pos : bladeLight.position;
    const tgtCol = useVfx ? fr.color : bladeLight.color;
    const tgtInt = Math.min(4.2, fr.intensity + bladeLight.intensity * 0.55);
    const kF = 1 - Math.exp(-16 * Math.max(rdt, 1 / 60));
    FU.uFirePos.value.lerp(tgtPos, kF);
    FU.uFireCol.value.lerp(tgtCol, kF);
    FU.uFireInt.value += (tgtInt - FU.uFireInt.value) * kF;
    const wantHeat = clamp(0.18 + fr.intensity * 0.26 + (cur && cur.i >= 2 ? 0.25 : 0), 0, 1.0);
    grade.uniforms.uHeat.value += (wantHeat - grade.uniforms.uHeat.value) * (1 - Math.exp(-8 * Math.max(rdt, 1 / 60)));
  }
  updateFloaters(dt);
  grade.uniforms.uAb.value = Math.max(0, grade.uniforms.uAb.value - rdt * 5);
  if (post.speed > 0) post.speed = Math.max(0, post.speed - dt * 10);
  // camera: orbit the character, follow with a little lag, shake by trauma
  {
    // look target at the upper chest, leading the motion by a quarter second so the run has room ahead of it
    camLead.lerp(cur ? V() : V(ch.vel.x, 0, ch.vel.z).multiplyScalar(0.22), 1 - Math.exp(-3 * rdt));
    const want = V(ch.pos.x, 0.74 + (cur ? rootY(cur.st) * 0.6 : ch.y * 0.7), ch.pos.z).add(camLead);
    want.y += camS4 * 0.4;
    camT.lerp(want, 1 - Math.exp(-9 * rdt));
    // the finisher pulls the camera back and down (eased in and out) so the whole eclipse stands in frame
    camS4 += ((cur && cur.i === 3 ? 1 : 0) - camS4) * (1 - Math.exp(-3.5 * rdt));
    // the leap-slam swings the camera round to the sword side, so the spike of fire beside the blade is not hidden behind the body
    camS3 += ((cur && cur.i === 2 ? 1 : 0) - camS3) * (1 - Math.exp(-3 * rdt));
    // the crimson whirlwind drifts the lens gracefully around the spiral cloak & cyclone ribbons
    camS2 += ((cur && cur.i === 1 ? 1 : 0) - camS2) * (1 - Math.exp(-3.2 * rdt));
    camShoulder += ((cur ? 0 : 1) - camShoulder) * (1 - Math.exp(-4 * rdt));
    const dWant = camDist + camS4 * 1.25 + camS3 * 0.3 + camS2 * 0.26, cp = camPitch + (Math.min(camPitch, 0.25) - camPitch) * Math.max(camS4, camS3 * 0.62);
    const cy = camYaw + CAM_S3_YAW * camS3 + 0.34 * camS2;
    const dir = V(Math.sin(cy) * Math.cos(cp), Math.sin(cp), Math.cos(cy) * Math.cos(cp));
    const side = V(Math.cos(cy), 0, -Math.sin(cy)).multiplyScalar(SHOULDER * camShoulder);
    // keep the columns and obelisks out of the lens: shorten the boom where it would pass through one (fast in, slow out)
    let dFit = dWant;
    { const ox = camT.x + side.x, oz = camT.z + side.z, hx = dir.x, hz = dir.z, hl = Math.hypot(hx, hz) || 1;
      for (const c of colliders) { if (!c.on() || dummies.some(t => t.col === c)) continue;
        const ux = hx / hl, uz = hz / hl, px = c.x - ox, pz = c.z - oz, along = px * ux + pz * uz;
        if (along <= 0) continue; const perp = Math.abs(px * uz - pz * ux), rr = c.r + 0.18; if (perp >= rr) continue;
        const hit = (along - Math.sqrt(rr * rr - perp * perp)) / hl; if (hit > 0.6) dFit = Math.min(dFit, hit); } }
    camDcur += (dFit - camDcur) * (1 - Math.exp(-(dFit < camDcur ? 14 : 2.5) * rdt));
    camera.position.copy(camT).add(side).addScaledVector(dir, camDcur); if (camera.position.y < 0.12) camera.position.y = 0.12;
    camera.lookAt(V().copy(camT).add(side));
    // shake: amplitude from the config, decaying over its duration on the game clock
    shake.t += dt; const k = shake.amp * Math.max(0, 1 - shake.t / shake.dur) ** 2, T = simT * 26 + shakeSeed;
    camera.position.add(V(nz(T) * 0.05 * k, nz(T + 31) * 0.042 * k, 0).applyQuaternion(camera.quaternion));
    camera.position.add(camKick.x);
    camera.rotateZ(nz(T + 77) * 0.028 * k);
  }
  updatePost(rdt);
  renderBloom();
  composer.render();
  hud(rdt);
}
function hud(rdt) {
  comboT -= rdt * timeScale;
  if (comboT <= 0 && comboN) { comboN = 0; comboEl.classList.remove('on'); }
  comboEl.querySelector('.meter i').style.transform = `scaleX(${clamp(comboT / 3, 0, 1)})`;
  const inWin = cur && cur.win && !cur.missed && !cur.late && cur.tau >= cur.win[0] - BUFFER && cur.tau <= cur.win[1];
  slotEls.forEach((el, i) => { el.style.setProperty('--cd', SK[i].cd ? (cds[i] / SK[i].cd).toFixed(3) : 0);
    const cooling = cds[i] > 0.05; if (el._cool && !cooling) { el.classList.remove('ready'); void el.offsetWidth; el.classList.add('ready'); }
    el._cool = cooling; el.classList.toggle('cooling', cooling); if (cooling) el.querySelector('.t').textContent = cds[i] < 1 ? cds[i].toFixed(1) : Math.ceil(cds[i]);
    el.classList.toggle('next', cur ? (cur.i < 3 && i === cur.i + 1 && !cur.missed) : i === 0);
    el.classList.toggle('cue', !!inWin && i === cur.i + 1); });
  $('#atk').classList.toggle('cue', !!inWin);
  chainEls.forEach((el, i) => { el.classList.toggle('on', !!cur && i <= cur.i && (cur.perfect || i === cur.i)); el.classList.toggle('broke', !!cur && cur.missed && i === cur.i + 1); });
  for (const d of dummies) d.drawTag();
  // the eclipse dial: which step of the chain comes next, and whether the finisher will land as Totality
  const totReady = dummies.some(t => t.marks >= TOTAL.required_marks) || (!!cur && cur.chained && cur.perfect && cur.i === 2);
  dialEl.classList.toggle('ready', totReady);
  const nextStep = cur ? (cur.missed ? 0 : Math.min(3, cur.i + 1)) : 0;
  if (dialTxt.textContent !== ROMAN[nextStep]) dialTxt.textContent = ROMAN[nextStep];
  document.body.classList.toggle('cine', !!cur && cur.i === 3 && cur.st > 3.95);
  if ((gaitTxtT -= rdt) <= 0 && rig) {
    gaitTxtT = 0.12;
    const v = ch.vel.length(), L = 0.335, fr = v * v / (G * L);
    const state = cur ? `Chiêu: ${SK[cur.i].name}${cur.perfect ? ' · đúng nhịp' : ''}` : !ch.grounded ? 'Trên không' : v < 0.1 ? 'Đứng' : gait.run > 0.5 ? 'Chạy' : 'Đi';
    $('#gait').innerHTML = `<b>${state}</b><br>${v.toFixed(2)} m/s · ${cur || v < 0.1 ? '—' : gait.f.toFixed(1)} bước/s<br>Froude ${fr.toFixed(2)} · tựa ${cur || v < 0.1 ? '—' : Math.round(gait.D * 100) + '%'}`;
  }
}

// ---------------------------------------------------------------- pointer: drag to orbit, click to strike, wheel to zoom
{
  let drag = null;
  stage.addEventListener('pointerdown', (e) => {
    if (!started) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), moved: 0, type: e.pointerType, button: e.button };
    stage.setPointerCapture(e.pointerId); stage.classList.add('drag');
  });
  stage.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
    camYaw -= dx * 0.0055; camPitch = clamp(camPitch + dy * 0.004, 0.02, 1.1);
  });
  const up = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (drag.type === 'mouse' && drag.button === 0 && drag.moved < 6 && performance.now() - drag.t < 350) attack();
    drag = null; stage.classList.remove('drag');
  };
  stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
  stage.addEventListener('wheel', (e) => { e.preventDefault(); camDist = clamp(camDist * Math.exp(e.deltaY * 0.001), 1.4, 5); }, { passive: false });
  stage.addEventListener('contextmenu', (e) => e.preventDefault());
  // touch joystick
  const jz = $('#joy'), knob = jz.querySelector('i'); let jid = null, jc = null;
  jz.addEventListener('pointerdown', (e) => { e.stopPropagation(); jid = e.pointerId; jz.setPointerCapture(jid); const r = jz.getBoundingClientRect(); jc = { x: r.left + r.width / 2, y: r.top + r.height / 2 }; joy.active = true; mv(e); });
  const mv = (e) => { if (e.pointerId !== jid) return; let x = (e.clientX - jc.x) / 50, y = (e.clientY - jc.y) / 50; const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; }
    joy.x = x; joy.y = -y; knob.style.transform = `translate(${x * 38}px,${y * 38}px)`; };
  jz.addEventListener('pointermove', mv);
  const jend = (e) => { if (e.pointerId !== jid) return; jid = null; joy.active = false; joy.x = joy.y = 0; knob.style.transform = ''; };
  jz.addEventListener('pointerup', jend); jz.addEventListener('pointercancel', jend);
}
slotEls.forEach((el, i) => el.addEventListener('click', (e) => { e.stopPropagation(); castDirect(i); }));
$('#atk').addEventListener('click', (e) => { e.stopPropagation(); attack(); });
for (const el of document.querySelectorAll('.slot')) { const l = el.querySelector('.lbl'); if (!l) continue;
  el.addEventListener('pointerenter', () => { $('#hint').textContent = l.textContent; $('#hint').classList.add('on'); });
  el.addEventListener('pointerleave', () => $('#hint').classList.remove('on')); }
$('#jump').addEventListener('click', (e) => { e.stopPropagation(); jump(); });
for (const el of document.querySelectorAll('#bar, .top')) el.addEventListener('pointerdown', (e) => e.stopPropagation());
const slowBtn = $('#slow'); slowBtn.addEventListener('click', () => { slowMo = !slowMo; slowBtn.setAttribute('aria-pressed', slowMo); });
const comboBtn = $('#comboBtn'); comboBtn?.addEventListener('click', () => {
  if (autoCombo) { autoCombo = false; comboBtn.setAttribute('aria-pressed', 'false'); }
  else startAutoCombo();
});
const soundBtn = $('#sound'); soundBtn.addEventListener('click', () => { soundOn = !soundOn; soundBtn.setAttribute('aria-pressed', soundOn); if (windGain) windGain.gain.value = soundOn ? 0.35 : 0; });
const bonesBtn = $('#bones'); bonesBtn.addEventListener('click', () => {
  if (!rig) return;
  if (!skel) { skel = new THREE.SkeletonHelper(rig.model); skel.material.depthTest = false; skel.material.transparent = true; skel.material.opacity = 0.95; skel.renderOrder = 9; skel.visible = false; scene.add(skel); }
  skel.visible = !skel.visible; bonesBtn.setAttribute('aria-pressed', skel.visible); document.body.classList.toggle('debug', skel.visible);
  rig.setDebugMarkers?.(skel.visible);
  rig.model.traverse(o => {
    if (o.isMesh && o.renderOrder < 9 && o.material && !o.material.userData?.bloom) {
      o.material.transparent = skel.visible;
      o.material.opacity = skel.visible ? 0.30 : 1;
      o.material.depthWrite = !skel.visible;
      o.material.needsUpdate = true;
    }
  });
});
$('#help').addEventListener('click', () => { $('#start').style.display = 'grid'; $('#go').textContent = 'Tiếp tục'; });
$('#go').addEventListener('click', () => { $('#start').style.display = 'none'; started = true; initAudio(); stage.focus?.(); });

// ---------------------------------------------------------------- start
await loadCharacter().catch(e => { msg.textContent = 'Lỗi tải nhân vật: ' + e.message; });
if (rig) {
  rig.model.position.y = 0;
  ch.yaw = 0; resetFeet(); applyPose(locoPose(), 1 / 60);
  const go = $('#go'); go.disabled = false; go.textContent = 'Vào sân';
}
resize();
if (new URLSearchParams(location.search).has('rec')) {
  window.__dbgScene = scene; window.__play = { frame, start: () => { $('#start').style.display = 'none'; started = true; }, keys, attack, castDirect, playCombo: startAutoCombo, jump, ch, gait, feet, get cur() { return cur; }, get rig() { return rig; }, dummies, vfx, get slow() { return slowMo; }, set slow(v) { slowMo = v; }, camera, set cam(v) { [camYaw, camPitch, camDist] = v; } };
} else renderer.setAnimationLoop(() => frame(Math.min(clock.getDelta(), 0.05)));
