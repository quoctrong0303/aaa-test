// Vessa, the player character: a chibi alien dragon girl (about 3 heads, 1.15 m).
//
// Asset pipeline (docs/character-pipeline.md, tools/character/):
//   concept sheet -> clean A-pose render -> Hunyuan3D-2.1 image-to-3D (40k triangles, baked 2K
//   albedo + roughness/metal) -> smooth normals welded across UV seams -> 28-joint skeleton bound
//   with geodesic voxel binding (Dionne & de Lasa 2013): weights fall off with the distance
//   measured *through the voxelised body*, so an arm never pulls the torso and the tail never
//   pulls a leg.
//
// Runtime: every pose is procedural, driven by the player's physics state.
//   - gait from a foot phase: stance feet move back at exactly the body speed (no sliding),
//     two-bone analytic IK with a forward knee pole, heel-toe roll;
//   - arms counter-swing the legs, elbows bend with speed; the right arm aims each cast with an
//     anticipation / thrust / hold / recover curve;
//   - the tail is a verlet chain with rest-shape stiffness, gravity and ground contact;
//   - wings fold at rest, open and beat in the air; squash and stretch preserve volume
//     (sx = sz = 1/sqrt(sy)); head and eyes follow the aim; blinks, and a squint while casting.
// Shading: the baked albedo is re-read with PBR rules instead of trusting the generated
// roughness/metal map: skin is a dielectric (F0 0.028, roughness ~0.5) with wrap-lit subsurface
// scattering, hair gets Kajiya-Kay dual-lobe highlights along the strands (Scheuermann 2004),
// only brass is metal, wing membranes transmit back light, and the cyan rune paint becomes
// emissive in the current element's colour. The eyes move: the painted iris is re-sampled
// through the UV/rest-space Jacobian, and procedural lids close over it.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { U, GLSL_COMMON } from './materials.js';
import { loadCharacter } from './charstore.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const wrapA = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
function spring(s, target, w, z, dt) {
  s.v += (w * w * (target - s.x) - 2 * z * w * s.v) * dt;
  s.x += s.v * dt;
  return s.x;
}
const lerp = THREE.MathUtils.lerp, clamp = THREE.MathUtils.clamp;

// model-space landmarks (metres, feet at y = 0, +Z forward, her right = -X); set by the rig tool
const EYE_R = [-0.0914, 0.8892], EYE_L = [0.0478, 0.8892], EYE_RAD = [0.0333, 0.0242];
const LANTERN = V(0.069, -0.0075, 0.109);             // offset from the chest joint
const CENTER = V(0.0092, 0, -0.035);                   // model origin -> capsule centre

const CU = {
  uRune: { value: new THREE.Color('#9fe8ff') },
  uRuneI: { value: 1 },
  uBlink: { value: 0 },
  uSquint: { value: 0 },
  uLook: { value: new THREE.Vector2() },
  uFade: { value: 1 },
  uEyeR: { value: new THREE.Vector2(...EYE_R) },
  uEyeL: { value: new THREE.Vector2(...EYE_L) },
  uEyeRad: { value: new THREE.Vector2(...EYE_RAD) },
  uDbg: { value: 0 },
  uGeneric: { value: 0 },  // 1 for a character made in the studio: generic material rules, no eye rig
};

const PARS = /* glsl */`
varying vec3 vRest; varying vec3 vCWPos; varying vec3 vCWNor; varying float vWing; varying float vHead;
uniform vec3 uRune; uniform float uRuneI; uniform float uBlink; uniform float uSquint; uniform vec2 uLook;
uniform float uFade; uniform vec2 uEyeR; uniform vec2 uEyeL; uniform vec2 uEyeRad; uniform float uDbg; uniform float uGeneric;
float gSkin = 0.0, gHair = 0.0, gWing = 0.0, gRune = 0.0, gMetal = 0.0, gRough = 0.5;
vec3 gHairT = vec3(0.0, -1.0, 0.0);
vec3 rgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-10)), d / (q.x + 1e-10), q.x);
}
float hueIn(float h, float a, float b, float f) { return smoothstep(a - f, a, h) * (1.0 - smoothstep(b, b + f, h)); }
float bayer4(vec2 p) {
  ivec2 q = ivec2(mod(p, 4.0));
  int i = q.x + q.y * 4;
  float m[16] = float[16](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.);
  return (m[i] + 0.5) / 16.0;
}
vec2 eyeQ(vec2 p, vec2 c) { return (p - c) / uEyeRad; }
`;

// wrap-lit skin with a violet-red scatter tint at the terminator (pre-integrated-skin style),
// Kajiya-Kay dual lobes for hair, thin-membrane transmission for the wings
const DIRECT = THREE.ShaderChunk.lights_physical_pars_fragment.replace(
  'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
  `{
    float nl = dot( geometryNormal, directLight.direction );
    float wrapNL = saturate( ( nl + 0.42 ) / 1.42 );
    vec3 scatter = mix( vec3( 1.0, 0.42, 0.62 ), vec3( 1.0 ), smoothstep( -0.05, 0.55, nl ) );
    vec3 dIrr = mix( vec3( saturate( nl ) ), wrapNL * scatter, gSkin ) * directLight.color;
    reflectedLight.directDiffuse += dIrr * BRDF_Lambert( material.diffuseColor );
    float bt = pow( saturate( dot( geometryViewDir, -directLight.direction ) ), 3.0 );
    reflectedLight.directDiffuse += gWing * bt * 0.55 * directLight.color * material.diffuseColor * vec3( 0.7, 1.0, 1.0 );
    if ( gHair > 0.001 ) {
      vec3 Hh = normalize( directLight.direction + geometryViewDir );
      vec3 T1 = normalize( gHairT + geometryNormal * 0.12 ), T2 = normalize( gHairT - geometryNormal * 0.18 );
      float th1 = dot( T1, Hh ), th2 = dot( T2, Hh );
      float s1 = pow( sqrt( max( 0.0, 1.0 - th1 * th1 ) ), 90.0 ), s2 = pow( sqrt( max( 0.0, 1.0 - th2 * th2 ) ), 22.0 );
      float vis = smoothstep( -0.1, 0.25, nl );
      reflectedLight.directSpecular += gHair * vis * directLight.color * ( 0.07 * s1 + 0.16 * s2 * ( material.diffuseColor * 2.0 + 0.03 ) );
    }
  }`);

function makeMaterial(src) {
  // the shader reads the albedo texture; an untextured model gets a 1x1 one in its base colour
  let map = src.map;
  if (!map) {
    const c = (src.color || new THREE.Color(0.75, 0.73, 0.7)).clone().convertLinearToSRGB();
    map = new THREE.DataTexture(new Uint8Array([c.r * 255, c.g * 255, c.b * 255, 255]), 1, 1);
    map.colorSpace = THREE.SRGBColorSpace; map.needsUpdate = true;
  }
  const m = new THREE.MeshPhysicalMaterial({
    map, roughnessMap: src.roughnessMap || src.metalnessMap, roughness: 1, metalness: 0,
    specularIntensity: 1, sheen: 0.25, sheenRoughness: 0.8, sheenColor: new THREE.Color(0.1, 0.12, 0.14),
  });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, CU);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aWing; attribute float aHead;
        varying vec3 vRest; varying vec3 vCWPos; varying vec3 vCWNor; varying float vWing; varying float vHead;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vRest = position; vWing = aWing; vHead = aHead;
        vCWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vCWNor = normalize(mat3(modelMatrix) * objectNormal);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        ${GLSL_COMMON}
        ${PARS}`)
      .replace('#include <lights_physical_pars_fragment>', DIRECT)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        if ( uFade < 0.999 && bayer4( gl_FragCoord.xy ) > uFade ) discard;`)
      .replace('#include <map_fragment>', /* glsl */`
        vec2 muv = vMapUv;
        vec2 eq = vRest.x < -0.022 ? eyeQ(vRest.xy, uEyeR) : eyeQ(vRest.xy, uEyeL);
        float eyeZone = step(0.105, vRest.z) * step(0.5, vHead) * (1.0 - uGeneric);
        float er = length(eq);
        // gaze: shift the painted iris through the UV / rest-space Jacobian
        float inner = eyeZone * (1.0 - smoothstep(0.62, 0.8, er));
        if (inner > 0.0) {
          mat2 Mp = mat2(dFdx(vRest.xy), dFdy(vRest.xy)), Mu = mat2(dFdx(vMapUv), dFdy(vMapUv));
          float det = determinant(Mp);
          if (abs(det) > 1e-14) muv -= (Mu * inverse(Mp)) * (uLook * vec2(0.0075, 0.005)) * inner;
        }
        vec4 texel = texture2D( map, muv );
        diffuseColor *= texel;
        vec3 sc = pow(clamp(texel.rgb, 0.0, 1.0), vec3(1.0 / 2.2));
        vec3 hsv = rgb2hsv(sc);
        float h = hsv.x * 360.0, s = hsv.y, v = hsv.z;
        gRune = hueIn(h, 168.0, 205.0, 10.0) * smoothstep(0.42, 0.6, s) * smoothstep(0.5, 0.72, v);
        gSkin = smoothstep(0.42, 0.58, v) * (1.0 - smoothstep(0.24, 0.36, s)) * max(hueIn(h, 215.0, 320.0, 25.0), 1.0 - smoothstep(0.05, 0.1, s)) * (1.0 - gRune);
        gMetal = hueIn(h, 28.0, 52.0, 6.0) * smoothstep(0.35, 0.5, s) * smoothstep(0.35, 0.55, v);
        gHair = vHead * hueIn(h, 175.0, 285.0, 20.0) * smoothstep(0.08, 0.16, v) * (1.0 - smoothstep(0.5, 0.62, v)) * smoothstep(0.15, 0.3, s) * (1.0 - gRune);
        gWing = vWing * (1.0 - gSkin);
        if (uGeneric > 0.5) {
          // studio characters: no palette is known, so only human-range skin hues get subsurface
          // scattering, and nothing is treated as metal, hair or rune paint
          gRune = 0.0; gMetal = 0.0; gHair = 0.0;
          gSkin = hueIn(h, 8.0, 42.0, 8.0) * smoothstep(0.14, 0.24, s) * (1.0 - smoothstep(0.62, 0.74, s)) * smoothstep(0.32, 0.45, v);
          gWing = vWing * (1.0 - gSkin);
        }
        float lidZone = eyeZone * (1.0 - smoothstep(1.02, 1.12, er));
        if (lidZone > 0.0) {
          float top = 1.05 - uBlink * 2.15, bot = -1.05 + uSquint * 0.55 + uBlink * 0.12;
          float lid = max(smoothstep(top - 0.06, top + 0.02, eq.y), 1.0 - smoothstep(bot - 0.02, bot + 0.06, eq.y));
          float lash = (1.0 - smoothstep(0.0, 0.11, abs(eq.y - top))) * step(0.02, uBlink);
          vec3 lidCol = vec3(0.55, 0.52, 0.72) * (0.92 + 0.08 * eq.y);
          diffuseColor.rgb = mix(diffuseColor.rgb, lidCol, lid * lidZone);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.025, 0.05), lash * lidZone * 0.85);
          gSkin = max(gSkin, lid * lidZone);
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, uRune * 0.35, gRune * 0.55);
        if (uDbg > 0.5) diffuseColor.rgb = vec3(gSkin, gHair + gRune, gMetal + gWing * 0.5);
      `)
      .replace('#include <roughnessmap_fragment>', /* glsl */`
        float roughnessFactor = roughness;
        float texG = 0.5;
        #ifdef USE_ROUGHNESSMAP
          texG = texture2D( roughnessMap, vRoughnessMapUv ).g;
        #endif
        roughnessFactor *= mix(0.42, 0.92, texG);
        roughnessFactor = mix(roughnessFactor, 0.5 + 0.08 * (texG - 0.5), gSkin);
        roughnessFactor = mix(roughnessFactor, 0.62, gHair);
        roughnessFactor = mix(roughnessFactor, 0.34, gMetal);
        roughnessFactor = mix(roughnessFactor, 0.55, gWing);`)
      .replace('#include <metalnessmap_fragment>', `float metalnessFactor = gMetal * 0.95;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        gHairT = normalize((viewMatrix * vec4(0.0, -1.0, 0.0, 0.0)).xyz);
        gHairT = normalize(gHairT - normal * dot(gHairT, normal) + vec3(1e-5));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += uRune * gRune * uRuneI * 1.4;`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        material.specularColor = mix(material.specularColor, vec3(0.028), gSkin * (1.0 - metalnessFactor));`)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
        {
          float sv = skyVisibility(vCWPos, normalize(vCWNor));
          #if defined( RE_IndirectDiffuse )
            iblIrradiance *= sv; irradiance *= sv;
          #endif
          #if defined( RE_IndirectSpecular )
            radiance *= sv;
          #endif
        }`);
  };
  m.customProgramCacheKey = () => 'vessa-glb-1';
  return m;
}

export class Vessa {
  constructor(scene, url = 'char/vessa.json') {
    this.root = new THREE.Group(); this.root.name = 'Vessa';
    scene.add(this.root);
    this.body = new THREE.Group(); this.body.position.copy(CENTER); this.root.add(this.body);
    // stand-ins that exist before the model has loaded; re-parented onto the bones afterwards
    this.handR = new THREE.Object3D(); this.root.add(this.handR);
    this.lantern = new THREE.Object3D(); this.root.add(this.lantern);
    this.M = { lamp: new THREE.MeshBasicMaterial({ color: 0xffa050 }) };
    this.lantern.add(new THREE.Mesh(new THREE.SphereGeometry(0.009, 10, 8), this.M.lamp));
    this.CU = CU;
    this.ready = false;
    this.face = 0; this.faceV = 0; this.yawRate = 0;
    this.phase = 0; this.gaitW = 0; this.runW = 0; this.sprintW = 0;
    this.sq = { x: 0, v: 0 }; this.comp = { x: 0, v: 0 }; this.wingO = { x: 0.45, v: 0 };
    this.flap = 0; this.flapAmp = 0; this.wingKick = 0;
    this.castT = 9; this.castDir = V(0, 0, 1);
    this.blinkT = 2.5; this.blinkP = -1;
    this.idleT = 0; this.fidgetT = 9; this.fidget = -1; this.tailKick = 0;
    this.wasGround = true; this.lastVy = 0;
    this.contact = [false, false];
    this.onStep = null; this.onReady = null;
    this.pupil = 0.25;
    this.runeI = 1; this.runeCol = new THREE.Color('#9fe8ff'); this.runeTo = new THREE.Color('#9fe8ff');
    this.time = 0; this.hy = 0; this.hp = 0;
    this.visible = true;
    this.load(new URL(url, document.baseURI).href);
  }

  // a character saved by the Character Studio replaces Vessa; if it fails, Vessa loads
  load(url) {
    const fallback = () => new GLTFLoader().load(url, (g) => this.setup(g), undefined, (e) => console.warn('vessa model failed to load', e));
    loadCharacter().then((c) => {
      if (!c || !c.glb) return fallback();
      new GLTFLoader().parse(c.glb, '', (g) => { if (!this.setup(g)) fallback(); }, (e) => { console.warn('studio character failed to load', e); fallback(); });
    }, fallback);
  }

  setup(g) {
    let mesh = null;
    g.scene.traverse((o) => { if (o.isSkinnedMesh) mesh = o; });
    if (!mesh || !['hips', 'chest', 'head', 'handR', 'thighR', 'footL', 'tail0', 'wing1R'].every((n) => mesh.skeleton.getBoneByName(n))) return false;
    const meta = (g.scene.userData && g.scene.userData.eclipse) || null;
    this.generic = !!(meta && meta.profile === 'generic');
    CU.uGeneric.value = this.generic ? 1 : 0;
    this.mesh = mesh;
    mesh.material = makeMaterial(mesh.material);
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
    this.body.add(g.scene);
    const sk = mesh.skeleton;
    const b = (n) => sk.getBoneByName(n);
    this.B = Object.fromEntries(sk.bones.map((x) => [x.name, x]));
    // region attributes from the skin weights: wings (membrane shading), head (hair, eyes)
    const geo = mesh.geometry, J = geo.attributes.skinIndex, W = geo.attributes.skinWeight, n = J.count;
    const idx = (nm) => sk.bones.findIndex((x) => x.name === nm);
    const wingI = ['wing1R', 'wing2R', 'wing1L', 'wing2L'].map(idx), headI = idx('head');
    const aW = new Float32Array(n), aH = new Float32Array(n);
    for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) {
      const j = J.getComponent(i, k), w = W.getComponent(i, k);
      if (wingI.includes(j)) aW[i] += w;
      if (j === headI) aH[i] += w;
    }
    geo.setAttribute('aWing', new THREE.BufferAttribute(aW, 1));
    geo.setAttribute('aHead', new THREE.BufferAttribute(aH, 1));
    // rest data: the bind pose has identity joint rotations, so model-space directions
    const restPos = {};
    const walk = (bone, acc) => { const p = acc.clone().add(bone.position); restPos[bone.name] = p; for (const c of bone.children) if (c.isBone) walk(c, p); };
    walk(sk.bones.find((x) => !x.parent || !x.parent.isBone), V());
    const tails = (g.scene.userData && g.scene.userData.boneTails) || {};
    const end = (nm) => (tails[nm] ? V(...tails[nm]) : restPos[nm].clone().add(V(0, -0.05, 0)));
    const dir = (a, bn) => (bn ? restPos[bn].clone() : end(a)).sub(restPos[a]);
    this.rest = {
      hipsY: b('hips').position.y,
      thigh: dir('thighR', 'shinR').length(), shin: dir('shinR', 'footR').length(),
      ankleY: (restPos.footR.y + restPos.footL.y) / 2,
    };
    this.restDir = {};
    const chain = { thighR: 'shinR', shinR: 'footR', thighL: 'shinL', shinL: 'footL', armR: 'foreR', foreR: 'handR', handR: null, armL: 'foreL', foreL: 'handL', handL: null,
      tail0: 'tail1', tail1: 'tail2', tail2: 'tail3', tail3: 'tail4', tail4: null, wing1R: 'wing2R', wing2R: null, wing1L: 'wing2L', wing2L: null };
    for (const [a, c] of Object.entries(chain)) { const d = dir(a, c); this.restDir[a] = { dir: d.clone().normalize(), len: d.length() }; }
    this.legs = [{ sd: -1, th: b('thighR'), sh: b('shinR'), ft: b('footR') }, { sd: 1, th: b('thighL'), sh: b('shinL'), ft: b('footL') }];
    this.arms = [{ sd: -1, a: b('armR'), f: b('foreR'), h: b('handR') }, { sd: 1, a: b('armL'), f: b('foreL'), h: b('handL') }];
    this.wings = [{ sd: -1, w1: b('wing1R'), w2: b('wing2R') }, { sd: 1, w1: b('wing1L'), w2: b('wing2L') }];
    this.tailB = ['tail0', 'tail1', 'tail2', 'tail3', 'tail4'].map(b);
    this.tailRest = this.tailB.map((x) => this.restDir[x.name].dir.clone().multiplyScalar(this.restDir[x.name].len));
    this.tailP = []; this.tailO = [];
    for (let i = 0; i <= this.tailB.length; i++) { this.tailP.push(V()); this.tailO.push(V()); }
    this.tailInit = false;
    // the spell hand and the lantern ride the bones
    b('handR').add(this.handR); this.handR.position.copy(this.restDir.handR.dir).multiplyScalar(this.restDir.handR.len * 0.15);
    b('chest').add(this.lantern); this.lantern.position.copy(this.generic && meta.lantern ? V(...meta.lantern) : LANTERN);
    // the capsule centre sits over the hips joint
    if (this.generic) this.body.position.set(-restPos.hips.x, 0, -restPos.hips.z);
    this.ready = true;
    this.root.visible = this.visible;
    if (this.onReady) this.onReady(this);
    return true;
  }

  setVisible(v) { this.visible = v; this.root.visible = v && this.ready; }
  setElement(hex) { this.runeTo.set(hex); this.runeI = Math.max(this.runeI, 2.2); }
  cast(dir) { this.castT = 0; this.castDir.copy(dir); this.runeI = 3.2; this.wingKick = 0.7; }
  handWorld(out = V()) { return this.handR.localToWorld(out.set(0, -0.045, 0.012)); }
  lanternWorld(out = V()) { return this.lantern.localToWorld(out.set(0, 0, 0.012)); }

  // turn a bone so its rest direction points along a world direction (minimal rotation)
  aim(bone, dirW) {
    const pq = bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
    const dl = dirW.clone().applyQuaternion(pq).normalize();
    bone.quaternion.setFromUnitVectors(this.restDir[bone.name].dir, dl);
    bone.updateMatrixWorld(true);
  }

  // s: { pos, vel, onGround, aimYaw, aimPitch, aimDir, sprint, wake, cam }
  update(dt, s) {
    if (!this.visible || !this.ready) return;
    dt = Math.min(dt, 1 / 20);
    const t = (this.time += dt);
    const hs = Math.hypot(s.vel.x, s.vel.z);
    const wk = THREE.MathUtils.smootherstep(s.wake, 0, 1);
    const sleep = 1 - wk;
    const air = !s.onGround;
    const B = this.B;

    // ---- facing: towards travel, or the aim while casting; critically damped angular spring
    const casting = this.castT < 0.9;
    let target = this.face;
    if (casting) target = s.aimYaw;
    else if (hs > 0.35) target = Math.atan2(-s.vel.x, -s.vel.z);
    const err = wrapA(target - this.face);
    const w = casting ? 22 : 13;
    this.faceV += (w * w * err - 2 * w * this.faceV) * dt;
    this.face = wrapA(this.face + this.faceV * dt);
    this.yawRate = damp(this.yawRate, this.faceV, 10, dt);
    this.root.position.copy(s.pos);
    this.root.rotation.set(0, this.face + Math.PI, 0);

    // ---- ordered-dither fade when the camera comes within reach of her head
    if (s.cam) CU.uFade.value = sstep(0.32, 0.7, s.cam.position.distanceTo(V(s.pos.x, s.pos.y + 0.85, s.pos.z)));

    // ---- gait
    const v = hs;
    this.gaitW = damp(this.gaitW, s.onGround && wk > 0.9 ? sstep(0.06, 0.45, v) : 0, 10, dt);
    this.runW = damp(this.runW, sstep(1.2, 2.6, v), 6, dt);
    this.sprintW = damp(this.sprintW, sstep(3.6, 5.0, v), 5, dt);
    const duty = lerp(0.62, 0.32, this.runW) - 0.05 * this.sprintW;
    const REACH = 0.13;
    const f = clamp(v * duty / (2 * REACH), 1.4, 4.4);
    const half = Math.min(0.19, v * duty / (2 * f));
    if (s.onGround) this.phase = (this.phase + f * dt) % 1;

    // ---- squash/stretch and landing compression
    if (this.wasGround && air && s.vel.y > 1) { this.sq.v += 2.2; this.flapAmp = 1; this.flap = 0; }
    if (!this.wasGround && s.onGround && this.lastVy < -1.5) { const k = Math.min(0.16, -this.lastVy * 0.022); this.sq.v -= k * 14; this.comp.v -= k * 9; this.wingKick = 0.6; }
    this.wasGround = s.onGround; this.lastVy = s.vel.y;
    const sq = spring(this.sq, air ? clamp(s.vel.y * 0.012, -0.03, 0.05) : 0, 18, 0.32, dt);
    const comp = spring(this.comp, 0, 14, 0.55, dt);
    const sy = 1 + sq;
    this.body.scale.set(1 / Math.sqrt(sy), sy, 1 / Math.sqrt(sy));

    // ---- pelvis: drops when running, bounces twice per stride, rolls over the stance leg
    const ph2 = Math.PI * 2 * this.phase;
    const bounce = -Math.cos(2 * ph2 - Math.PI * duty * 2) * (0.008 + 0.016 * this.runW) * this.gaitW;
    const breath = Math.sin(t * 2.1);
    let dy = -0.012 * this.gaitW - 0.03 * this.runW * this.gaitW + bounce + comp * 0.8;
    dy = lerp(dy, -0.26, sleep);
    if (air) dy += 0.01;
    B.hips.position.y = this.rest.hipsY + dy;
    const lean = (0.08 * this.runW + 0.12 * this.sprintW) * this.gaitW;
    const bank = clamp(-this.yawRate * v * 0.035, -0.3, 0.3);
    B.hips.rotation.set(lean * 0.5 + sleep * 0.1, 0.12 * Math.cos(ph2) * this.gaitW, 0.05 * Math.sin(ph2) * this.gaitW * (1 - this.runW * 0.5) + bank);
    B.spine.rotation.set(lean * 0.5 + sleep * 0.3, -0.15 * Math.cos(ph2) * this.gaitW, -bank * 0.4);
    B.chest.rotation.set(sleep * 0.15 - 0.02 * breath * (1 - this.gaitW), -0.06 * Math.cos(ph2) * this.gaitW, 0);
    B.chest.scale.set(1 + 0.006 * breath, 1 + 0.008 * breath, 1 + 0.012 * breath);

    // ---- idle fidget: wing stretch and tail flick every 8-14 s of standing still
    const still = s.onGround && v < 0.1 && !casting && wk > 0.99;
    this.idleT = still ? this.idleT + dt : 0;
    if (still && this.idleT > this.fidgetT && this.fidget < 0) { this.fidget = 0; this.fidgetT = this.idleT + 8 + 6 * Math.random(); this.tailKick = 1; }
    let fid = 0;
    if (this.fidget >= 0) { this.fidget += dt; fid = Math.sin(Math.min(1, this.fidget / 1.6) * Math.PI); if (this.fidget > 1.6) this.fidget = -1; }

    // ---- head follows the aim; the eyes lead it
    let rel = wrapA(s.aimYaw - this.face);
    if (Math.abs(rel) > 1.9) rel = 0;
    rel = clamp(rel, -1.1, 1.1);
    const pit = clamp(s.aimPitch, -0.6, 0.6) * wk;
    this.hy = damp(this.hy, rel * wk, 8, dt);
    this.hp = damp(this.hp, pit, 8, dt);
    B.spine.rotation.y += this.hy * 0.12;
    B.neck.rotation.set(-this.hp * 0.3, this.hy * 0.3, 0);
    B.head.rotation.set(-this.hp * 0.5 + sleep * 0.5 - 0.03 * breath * (1 - this.gaitW), this.hy * 0.5, -bank * 0.5 + 0.06 * fid);
    const lookX = s.lookX !== undefined ? s.lookX : clamp(-(rel - this.hy) * 1.4, -1, 1);
    CU.uLook.value.set(lookX, s.lookY !== undefined ? s.lookY : clamp(this.hp * 1.2, -1, 1));

    this.root.updateMatrixWorld(true);
    const rq = this.root.getWorldQuaternion(new THREE.Quaternion());
    const fwdW = V(0, 0, 1).applyQuaternion(rq);

    // ---- legs: foot targets in root space -> two-bone IK
    for (let li = 0; li < 2; li++) {
      const L = this.legs[li];
      const p = (this.phase + (li ? 0.5 : 0)) % 1;
      let fz, fy, toe;
      if (p < duty) { const k = p / duty; fz = half * (1 - 2 * k); fy = 0; toe = k > 0.75 ? -(k - 0.75) * 1.4 : 0; }
      else { const k = (p - duty) / (1 - duty); const e = k * k * (3 - 2 * k); fz = -half + 2 * half * e; fy = Math.sin(Math.PI * k) * (0.04 + 0.03 * this.runW + 0.02 * this.sprintW); toe = -(1 - k) * 0.45 + (k > 0.8 ? (k - 0.8) * 1.6 : 0); }
      const contact = p < duty;
      if (contact && !this.contact[li] && this.gaitW > 0.5 && this.onStep) this.onStep(L.ft.getWorldPosition(V()).setY(s.pos.y), s.sprint);
      this.contact[li] = contact;
      const sx = lerp(0.085 + 0.004 * fid, 0.072, this.gaitW) * L.sd;
      const tgt = V(sx, this.rest.ankleY + fy * this.gaitW, fz * this.gaitW + (li ? -0.015 : 0.02) * (1 - this.gaitW));
      toe *= this.gaitW;
      if (air) {
        const tuck = clamp(0.5 + s.vel.y * 0.08, 0.15, 0.8);
        tgt.set(0.075 * L.sd, this.rest.ankleY + 0.1 * tuck + 0.02, (li ? -0.05 : 0.06) * tuck - s.vel.y * 0.008);
        toe = 0.35 - s.vel.y * 0.03;
      }
      if (sleep > 0.001) { tgt.lerp(V(0.08 * L.sd, 0.05, -0.2), sleep); toe = lerp(toe, -1.3, sleep); }
      this.solveLeg(L, this.root.localToWorld(tgt), toe, rq, fwdW);
    }

    // ---- arms (chest frame): relaxed out of the A-pose, counter-swing, the cast on the right
    this.castT += dt;
    const cq = B.chest.getWorldQuaternion(new THREE.Quaternion());
    const swing = (0.3 + 0.55 * this.runW) * this.gaitW;
    const elbow = 0.22 + 1.05 * this.runW * this.gaitW;
    let cw = 0, anticip = 0;
    const ct = this.castT;
    if (ct < 0.07) anticip = ct / 0.07;
    else if (ct < 0.16) { anticip = 1 - (ct - 0.07) / 0.09; cw = (ct - 0.07) / 0.09; }
    else if (ct < 0.45) cw = 1;
    else if (ct < 0.9) cw = 1 - sstep(0.45, 0.9, ct);
    CU.uSquint.value = damp(CU.uSquint.value, Math.max(cw, anticip) * 0.8, 12, dt);
    const stretch = sstep(0.55, 0.75, s.wake) * (1 - sstep(0.85, 0.98, s.wake));
    for (const A of this.arms) {
      let abd = 0.2 + 0.12 * this.runW * this.gaitW, flex = -A.sd * swing * Math.cos(ph2), e = elbow;
      if (still) { flex += 0.03 * Math.sin(t * 0.9 + A.sd); abd += 0.015 * breath; }
      if (air) { abd += 0.6; flex -= s.vel.y * 0.05; e = 0.55; }
      if (sleep > 0.001) { flex = lerp(flex, 0.55, sleep); abd = lerp(abd, 0.12, sleep); e = lerp(e, 1.3, sleep); }
      flex = lerp(flex, 2.7, stretch); abd = lerp(abd, 0.35, stretch); e = lerp(e, 0.2, stretch);
      if (A.sd > 0 && cw > 0) { flex += 0.45 * cw; abd += 0.2 * cw; }       // the off hand pulls back
      let da = V(A.sd * Math.sin(abd), -Math.cos(abd) * Math.cos(flex), Math.cos(abd) * Math.sin(flex)).normalize().applyQuaternion(cq);
      if (A.sd < 0 && (anticip > 0 || cw > 0)) {
        const back = V(-0.35, -0.2, -0.9).normalize().applyQuaternion(cq);
        da = da.lerp(back, anticip * 0.7).lerp(this.castDir, cw).normalize();
        e = lerp(lerp(e, 1.5, anticip), 0.08, cw);
      }
      this.aim(A.a, da);
      const fw = V(0, 0, 1).applyQuaternion(cq);
      const perp = fw.sub(da.clone().multiplyScalar(fw.dot(da))).normalize();
      const df = da.clone().multiplyScalar(Math.cos(e)).addScaledVector(perp, Math.sin(e));
      this.aim(A.f, df);
      const wr = 0.12 + (A.sd < 0 ? -0.9 * cw : 0);
      this.aim(A.h, df.clone().multiplyScalar(Math.cos(wr)).addScaledVector(perp, Math.sin(wr)));
    }
    if (cw > 0) B.spine.rotation.x -= 0.06 * cw;

    // ---- blinking (eyes shut asleep)
    this.blinkT -= dt;
    if (this.blinkT <= 0 && this.blinkP < 0) { this.blinkP = 0; this.blinkT = 2 + Math.random() * 3.5; if (Math.random() < 0.18) this.blinkT = 0.25; }
    let blink = 0;
    if (this.blinkP >= 0) { this.blinkP += dt; blink = Math.sin(Math.min(1, this.blinkP / 0.16) * Math.PI); if (this.blinkP > 0.16) this.blinkP = -1; }
    CU.uBlink.value = s.blink !== undefined ? s.blink : Math.max(blink, sstep(0.75, 0.35, s.wake));

    // ---- wings: folded at rest, half open sprinting, open and beating in the air
    let wo = 0.45 + 0.04 * (breath * 0.5 + 0.5);
    wo = Math.max(wo, 0.55 * this.sprintW * this.gaitW, air ? 1 : 0, fid * 0.9, stretch * 0.9);
    if (this.wingKick) { wo = Math.max(wo, this.wingKick); this.wingKick = Math.max(0, this.wingKick - dt * 1.8); }
    if (s.wingOpen !== undefined) wo = s.wingOpen;
    wo *= 1 - sleep;
    const o = clamp(spring(this.wingO, wo, 12, 0.5, dt), -0.1, 1.15);
    if (air && s.vel.y > 0) this.flapAmp = Math.max(this.flapAmp, 0.6);
    this.flapAmp = Math.max(0, this.flapAmp - dt * (air ? 0.9 : 3));
    this.flap += dt * (air ? 7.5 : 5) * Math.PI * 2;
    const flapA = Math.sin(this.flap) * 0.5 * Math.max(this.flapAmp, fid * 0.6, 0.12 * this.sprintW * this.gaitW);
    const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), Y = V(0, 1, 0), Z = V(0, 0, 1), X = V(1, 0, 0);
    for (const W of this.wings) {
      const fold = lerp(1.05, -0.05, o), fold2 = lerp(0.75, 0, o);
      qa.setFromAxisAngle(Y, W.sd * fold).multiply(qb.setFromAxisAngle(Z, W.sd * (flapA + lerp(-0.25, 0.05, o)))).multiply(qb.setFromAxisAngle(X, lerp(0.25, 0, o)));
      W.w1.quaternion.copy(qa);
      W.w2.quaternion.setFromAxisAngle(Y, W.sd * fold2).multiply(qb.setFromAxisAngle(Z, W.sd * (flapA * 0.6 + lerp(-0.2, 0, o))));
    }

    // ---- rune colour and glow
    this.runeCol.lerp(this.runeTo, 1 - Math.exp(-dt * 8));
    CU.uRune.value.copy(this.runeCol);
    this.runeI = damp(this.runeI, 1, 2.2, dt);
    CU.uRuneI.value = this.runeI * (0.88 + 0.12 * Math.sin(t * 1.3)) * (0.35 + 0.65 * wk);

    this.root.updateMatrixWorld(true);
    this.simTail(dt, s, ph2);
  }

  solveLeg(L, T, toe, rq, fwdW) {
    const A = this.rest.thigh, Bl = this.rest.shin;
    const H = L.th.getWorldPosition(V());
    const d = T.clone().sub(H);
    const len = clamp(d.length(), Math.abs(A - Bl) + 0.02, (A + Bl) * 0.999);
    const dir = d.normalize();
    const a = Math.acos(clamp((A * A + len * len - Bl * Bl) / (2 * A * len), -1, 1));
    const perp = fwdW.clone().sub(dir.clone().multiplyScalar(fwdW.dot(dir))).normalize();
    this.aim(L.th, dir.clone().multiplyScalar(Math.cos(a)).addScaledVector(perp, Math.sin(a)));
    const K = L.sh.getWorldPosition(V());
    this.aim(L.sh, H.addScaledVector(dir, len).sub(K));
    // sole level with her yaw, plus heel-toe roll
    const want = rq.clone().multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), toe));
    L.ft.quaternion.copy(L.sh.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(want));
    L.ft.updateMatrixWorld(true);
  }

  simTail(dt, s, ph2) {
    const P = this.tailP, O = this.tailO, Bn = this.tailB, n = Bn.length;
    const hq = this.B.hips.getWorldQuaternion(new THREE.Quaternion());
    const root = Bn[0].getWorldPosition(V());
    const ground = s.pos.y;
    if (!this.tailInit) {
      P[0].copy(root);
      for (let i = 1; i <= n; i++) P[i].copy(P[i - 1]).add(this.tailRest[i - 1].clone().applyQuaternion(hq));
      for (let i = 0; i <= n; i++) O[i].copy(P[i]);
      this.tailInit = true;
    }
    const steps = 2, h = dt / steps;
    const side = V(1, 0, 0).applyQuaternion(hq);
    const sway = Math.sin(ph2 + 1.2) * 0.9 * this.gaitW + Math.sin(this.time * 0.9) * 0.25 * (1 - this.gaitW) + this.tailKick * Math.sin(this.time * 14) * 2.5;
    this.tailKick = Math.max(0, this.tailKick - dt * 1.2);
    for (let it = 0; it < steps; it++) {
      P[0].copy(root);
      for (let i = 1; i <= n; i++) {
        const tmp = P[i].clone();
        P[i].add(P[i].clone().sub(O[i]).multiplyScalar(0.9));
        P[i].y -= 3.5 * h * h;
        P[i].addScaledVector(side, sway * h * h * 6 * Math.sin(Math.PI * i / n));
        O[i].copy(tmp);
        P[i].lerp(P[i - 1].clone().add(this.tailRest[i - 1].clone().applyQuaternion(hq)), lerp(0.55, 0.16, i / n));
        const seg = this.tailRest[i - 1].length();
        const dd = P[i].clone().sub(P[i - 1]); const l = dd.length() || 1;
        P[i].copy(P[i - 1]).addScaledVector(dd, seg / l);
        const r = 0.03 * (1 - i / n) + 0.012;
        if (P[i].y < ground + r) { P[i].y = ground + r; O[i].x = lerp(O[i].x, P[i].x, 0.6); O[i].z = lerp(O[i].z, P[i].z, 0.6); }
      }
    }
    for (let i = 0; i < n; i++) this.aim(Bn[i], P[i + 1].clone().sub(Bn[i].getWorldPosition(V())));
  }
}
