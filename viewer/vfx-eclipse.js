// Eclipse Executioner — SUPER VFX (Multi-Layered AAA WebGL2/GLSL Architecture):
//   - Skill I  (Nguyệt Trảm): 6-layer calligraphic crescent (ground heat wake, obsidian void ink slash,
//              speed-line volumetric crimson blade, 3D tilted golden whip filaments, comet tip flare, embers/smoke).
//   - Skill II (Huyết Toàn): 7-layer crimson maelstrom (dark void floor + dual logarithmic spiral arms,
//              3D Fresnel volumetric cyclone funnel, 5 staggered helical ribbons + 2 ink ribbons, tilted wind-cut rings).
//   - Skill III (Phán Quyết Trầm Trọng): 8-layer volcanic slam (bold double vertical cleave, molten caldera pool,
//              dual-scale Voronoi magma cracks, 3D flared flame crown + 6 organic fire plumes, 10 upheaved crater slabs,
//              triple shockwave [gold pressure + flame crest + dark ash blast], volcanic smoke & hovering basalt).
//   - Skill IV (Nhật Thực Đoạn Hồn): Boss-ultimate multi-phase eclipse (pitch-black singularity + anti-aliased
//              Fresnel horizon, tilted 3D relativistic accretion halo, 8 curved 3D siphon tendrils, floor ritual seal,
//              volumetric eclipse god-rays, blazing solar floor corona ring, 12 ground + 6 aerial 3D dimensional cuts).
//   - 100% seamless periodic polar noise (zero -pi/+pi seams), strict HDR discipline for selective UnrealBloomPass,
//     and 100% driven by game-clock dt (slow-motion 1/4x, hitstop, pause stretch every layer smoothly).
import * as THREE from 'three';

const TAU = Math.PI * 2;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth01 = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const easeOut = (x, p = 3) => 1 - Math.pow(1 - clamp(x, 0, 1), p);
const rnd = (a, b) => a + Math.random() * (b - a);

// ------------------------------------------------------------------ procedural tileable textures
function noiseCanvasTexture(N = 256) {
  const lattice = (cells, seed) => {
    const g = new Float32Array(cells * cells);
    let s = seed;
    for (let i = 0; i < g.length; i++) {
      s = (s * 1664525 + 1013904223) >>> 0;
      g[i] = s / 4294967296;
    }
    return g;
  };
  const value = (g, cells, x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const at = (i, j) => g[((j % cells + cells) % cells) * cells + ((i % cells + cells) % cells)];
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
  const oct = [8, 16, 32, 64];
  const A = oct.map((c, k) => lattice(c, 1013 + k * 7919));
  const B = oct.map((c, k) => lattice(c, 4271 + k * 104729));
  const cv = document.createElement('canvas'); cv.width = cv.height = N;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let fa = 0, fb = 0, ridged = 0, amp = 0.5;
    for (let k = 0; k < 4; k++) {
      const c = oct[k], u = x / N * c, v = y / N * c;
      const va = value(A[k], c, u, v), vb = value(B[k], c, u, v);
      fa += amp * va;
      fb += amp * vb;
      ridged += amp * (1 - Math.abs(va * 2 - 1));
      amp *= 0.5;
    }
    const i = (y * N + x) * 4;
    img.data[i] = Math.round(clamp(fa / 0.9375, 0, 1) * 255);
    img.data[i + 1] = Math.round(value(A[0], 8, x / N * 8, y / N * 8) * 255);
    img.data[i + 2] = Math.round(clamp(fb / 0.9375, 0, 1) * 255);
    img.data[i + 3] = Math.round(clamp(ridged / 0.9375, 0, 1) * 255);
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}

function puffCanvasTexture(N = 256) {
  const cv = document.createElement('canvas'); cv.width = cv.height = N;
  const ctx = cv.getContext('2d');
  let s = 97;
  const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const h = N / 2;
  for (let c = 0; c < 4; c++) {
    const ox = (c % 2) * h, oy = Math.floor(c / 2) * h;
    ctx.save(); ctx.beginPath(); ctx.rect(ox, oy, h, h); ctx.clip();
    const lobes = 12 + Math.floor(r() * 5);
    for (let k = 0; k < lobes; k++) {
      const a = r() * TAU, d = Math.sqrt(r()) * h * 0.21, rad = h * (0.12 + r() * 0.14);
      const x = ox + h / 2 + Math.cos(a) * d, y = oy + h / 2 + Math.sin(a) * d * 0.85 - h * 0.03;
      const gr = ctx.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, 'rgba(255,255,255,0.58)');
      gr.addColorStop(0.55, 'rgba(255,255,255,0.32)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gr; ctx.fillRect(ox, oy, h, h);
    }
    ctx.restore();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

// Seamless noise library: periodic polar helpers sample on unit circle (cos(a), sin(a)) — zero radial seams!
const NOISE = /* glsl */`
  uniform sampler2D uNoise;
  float fbm(vec2 p){ return texture2D(uNoise, p * 0.125).r; }
  float vn(vec2 p){ return texture2D(uNoise, p * 0.125).g; }
  float fbm2(vec2 p){ return texture2D(uNoise, p * 0.125).b; }
  float ridge(vec2 p){ return texture2D(uNoise, p * 0.125).a; }
  float pFbm(float a, float freq, float rOff, float seed){
    vec2 sc = vec2(cos(a), sin(a)) * freq;
    return fbm(sc + vec2(rOff + seed, -rOff * 0.7 + seed * 0.37));
  }
  float pRidge(float a, float freq, float rOff, float seed){
    vec2 sc = vec2(cos(a), sin(a)) * freq;
    return ridge(sc + vec2(rOff + seed, rOff * 0.63 - seed * 0.51));
  }
  float pFbm2(float a, float freq, float rOff, float seed){
    vec2 sc = vec2(cos(a), sin(a)) * freq;
    return fbm2(sc + vec2(-rOff + seed * 0.7, rOff * 0.8 + seed));
  }
`;

export function createEclipseVFX({ scene, palette }) {
  const C = Object.fromEntries(Object.entries(palette).map(([k, v]) => [k, new THREE.Color(v)]));
  const g3 = (c) => c.toArray().map(x => x.toFixed(4)).join(',');
  const PAL = /* glsl */`
    const vec3 cCrimson = vec3(${g3(C.crimson_core)});
    const vec3 cBlood = vec3(${g3(C.blood_dark)});
    const vec3 cShadow = vec3(${g3(C.shadow_void)});
    const vec3 cGold = vec3(${g3(C.eclipse_gold_hot)});
    const vec3 cOrange = vec3(${g3(C.eclipse_orange)});
    const vec3 cHot = vec3(${g3(C.ember_white_core)});
    const vec3 cVoid = vec3(${g3(new THREE.Color('#020103'))});
  `;
  const NOISE_TEX = { value: noiseCanvasTexture() }, PUFF_TEX = { value: puffCanvasTexture() };
  const T = { value: 0 };
  let simT = 0;
  const live = [];
  function spawn(obj, dur, update) {
    if (obj.parent !== scene) scene.add(obj);
    const e = { obj, t: 0, dur, update };
    live.push(e);
    return e;
  }
  const mat = (frag, uniforms, { blend = 'add', side = THREE.DoubleSide, vert = null, depthTest = true, transparent = true, polygonOffset = false } = {}) => new THREE.ShaderMaterial({
    uniforms: { uTime: T, uNoise: NOISE_TEX, ...uniforms },
    transparent,
    depthWrite: !transparent,
    depthTest,
    side,
    polygonOffset,
    polygonOffsetFactor: polygonOffset ? -1 : 0,
    polygonOffsetUnits: polygonOffset ? -1 : 0,
    blending: blend === 'add' ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: vert || `varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform float uTime; varying vec2 vUv; varying vec3 vW; ${NOISE} ${PAL} ${frag}`,
  });

  let cam = null;
  const _identityQ = new THREE.Quaternion();
  const camQ = () => cam ? cam.quaternion : _identityQ;
  const camYaw = (p) => cam ? Math.atan2(cam.position.x - p.x, cam.position.z - p.z) : 0;

  // ------------------------------------------------------------------ pooled dynamic lights
  const LP = 6;
  const lightPool = Array.from({ length: LP }, () => {
    const l = new THREE.PointLight(C.eclipse_orange, 0, 3.5, 2);
    l.position.set(0, -50, 0);
    scene.add(l);
    return { l, t: 1, dur: 1, i0: 0, atk: 0.03, follow: null };
  });
  function light({ pos, color = C.eclipse_orange, intensity = 5.0, dist = 3.2, dur = 0.4, atk = 0.03, follow = null }) {
    let s = lightPool[0];
    for (const L of lightPool) if (L.l.intensity < s.l.intensity) s = L;
    s.l.color.copy(color); s.l.distance = dist; s.l.position.copy(pos);
    Object.assign(s, { t: 0, dur, i0: intensity, atk, follow });
    return s;
  }
  function updateLights(dt) {
    for (const s of lightPool) {
      if (s.t >= s.dur) { s.l.intensity = 0; continue; }
      s.t += dt;
      const t = s.t;
      if (s.follow) s.follow(s.l.position, Math.min(1, t / s.dur));
      const env = t < s.atk ? t / s.atk : Math.max(0, 1 - (t - s.atk) / Math.max(1e-4, s.dur - s.atk)) ** 2;
      s.l.intensity = s.i0 * env * (0.9 + 0.1 * Math.sin(simT * 57 + s.dur * 11));
    }
  }

  // ------------------------------------------------------------------ velocity-stretched teardrop embers (2600 pool)
  const EM = 2600;
  const emGeo = new THREE.InstancedBufferGeometry();
  emGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0]), 3));
  emGeo.setIndex([0, 1, 2, 1, 3, 2]);
  const eP = new Float32Array(EM * 3), eV = new Float32Array(EM * 3), eA = new Float32Array(EM * 4);
  const dynA = (a, n) => { const t = new THREE.InstancedBufferAttribute(a, n); t.setUsage(THREE.DynamicDrawUsage); return t; };
  emGeo.setAttribute('iP', dynA(eP, 3)); emGeo.setAttribute('iV', dynA(eV, 3)); emGeo.setAttribute('iA', dynA(eA, 4));
  emGeo.instanceCount = EM;
  const emMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute vec3 iP, iV; attribute vec4 iA; varying vec2 vQ; varying vec4 vA; varying float vR;
      void main(){ vA = iA; vQ = position.xy;
        vec4 c = viewMatrix * vec4(iP, 1.0);
        vec3 vv = (viewMatrix * vec4(iV, 0.0)).xyz;
        vec2 d = vv.xy; float sp = length(d); d = sp > 1e-4 ? d / sp : vec2(0.0, 1.0);
        float w = iA.y;
        float len = w * 1.45 + sp * 0.056;
        vR = w / (len + w);
        vec2 side = vec2(-d.y, d.x);
        c.xy += side * position.x * 2.0 * w + d * (w - position.y * (len + w));
        gl_Position = projectionMatrix * c; }`,
    fragmentShader: `${PAL} varying vec2 vQ; varying vec4 vA; varying float vR;
      void main(){
        float px = vQ.x * 2.0, s = vQ.y, a;
        if (s < vR) { float py = (vR - s) / max(vR, 1e-4); a = smoothstep(1.0, 0.25, length(vec2(px, py))); }
        else { float hw = 1.0 - (s - vR) / max(1.0 - vR, 1e-4); a = smoothstep(0.0, 0.65, 1.0 - abs(px) / max(hw, 1e-3)) * pow(max(hw, 0.0), 0.78); }
        float headGlow = exp(-max(s - vR, 0.0) * 7.0);
        a *= vA.w;
        if (a < 0.004) discard;
        float h = clamp(vA.z * (1.0 - vA.x * 0.92), 0.0, 1.0);
        vec3 col = h > 0.68 ? mix(cGold, cHot, (h - 0.68) / 0.32)
                 : h > 0.34 ? mix(cOrange, cGold, (h - 0.34) / 0.34)
                 : mix(cCrimson * 0.95, cOrange, h / 0.34);
        gl_FragColor = vec4(col * a * (0.62 + 2.35 * h * h) * (0.75 + 0.55 * headGlow), 1.0); }`,
  });
  const embers = new THREE.Mesh(emGeo, emMat); embers.frustumCulled = false; embers.renderOrder = 8; scene.add(embers);
  const em = Array.from({ length: EM }, () => ({ on: false, t: 0, life: 1, g: 0, drag: 0, att: null, swirl: 0, pull: 0 }));
  let emI = 0;
  function ember(p, v, { life = 0.6, size = 0.011, heat = 1, g = 4.5, drag = 0.6, att = null, swirl = 0, pull = 0, alpha = 1 } = {}) {
    const i = emI; emI = (emI + 1) % EM; const e = em[i];
    Object.assign(e, { on: true, t: 0, life, g, drag, att, swirl, pull });
    eP.set([p.x, p.y, p.z], i * 3); eV.set([v.x, v.y, v.z], i * 3); eA.set([0, size * 0.72, heat, alpha], i * 4);
  }
  function updateEmbers(dt) {
    for (let i = 0; i < EM; i++) {
      const e = em[i]; if (!e.on) continue;
      e.t += dt; const u = e.t / e.life;
      if (u >= 1) { e.on = false; eA[i * 4 + 3] = 0; continue; }
      const k = i * 3;
      let vx = eV[k], vy = eV[k + 1], vz = eV[k + 2];
      if (e.att) {
        const dx = eP[k] - e.att.x, dz = eP[k + 2] - e.att.z, r = Math.hypot(dx, dz) + 1e-4;
        vx += (-dx / r * e.pull - dz / r * e.swirl) * dt;
        vz += (-dz / r * e.pull + dx / r * e.swirl) * dt;
        vy += (e.att.y - eP[k + 1]) * 3.2 * dt;
      }
      vy -= e.g * dt;
      const f = Math.exp(-e.drag * dt); vx *= f; vy *= f; vz *= f;
      eP[k] += vx * dt; eP[k + 1] += vy * dt; eP[k + 2] += vz * dt;
      if (eP[k + 1] < 0.005 && vy < 0) { eP[k + 1] = 0.005; vy *= -0.38; vx *= 0.62; vz *= 0.62; }
      eV[k] = vx; eV[k + 1] = vy; eV[k + 2] = vz; eA[i * 4] = u;
      eA[i * 4 + 3] = (u < 0.05 ? u / 0.05 : 1) * (1 - u * u);
    }
    emGeo.attributes.iP.needsUpdate = emGeo.attributes.iV.needsUpdate = emGeo.attributes.iA.needsUpdate = true;
  }

  // ------------------------------------------------------------------ billowing dark-void & fire-lit smoke
  const SM = 440;
  const smGeo = new THREE.InstancedBufferGeometry();
  smGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0]), 3));
  smGeo.setIndex([0, 1, 2, 1, 3, 2]);
  const sP = new Float32Array(SM * 3), sA = new Float32Array(SM * 4), sC = new Float32Array(SM * 4);
  smGeo.setAttribute('iP', dynA(sP, 3)); smGeo.setAttribute('iA', dynA(sA, 4)); smGeo.setAttribute('iC', dynA(sC, 4));
  smGeo.instanceCount = SM;
  const smMat = new THREE.ShaderMaterial({
    uniforms: { uTime: T, uNoise: NOISE_TEX, uPuff: PUFF_TEX }, transparent: true, depthWrite: false,
    vertexShader: `attribute vec3 iP; attribute vec4 iA, iC; varying vec2 vQ; varying vec4 vA, vC;
      void main(){ vA = iA; vC = iC; vQ = position.xy; vec4 c = viewMatrix * vec4(iP, 1.0);
        float s = iA.y * (0.48 + 0.88 * sqrt(iA.x)); float r = iA.z * 6.283 + iA.x * 1.05;
        c.xy += mat2(cos(r), -sin(r), sin(r), cos(r)) * position.xy * s; gl_Position = projectionMatrix * c; }`,
    fragmentShader: `uniform float uTime; uniform sampler2D uPuff; varying vec2 vQ; varying vec4 vA, vC; ${NOISE} ${PAL}
      void main(){ vec2 p = vQ * 2.0;
        vec2 q = p * 0.92 + vA.z * 31.0 + vec2(0.0, -vA.x * 1.7);
        vec2 w = vec2(fbm(q + uTime * 0.14), fbm2(q - uTime * 0.12));
        float n = fbm(q + w * 1.5);
        float ny = fbm(q + w * 1.5 + vec2(0.0, 0.08)) - n, nx = fbm(q + w * 1.5 + vec2(0.08, 0.0)) - n;
        float lit = clamp(0.5 - ny * 7.5 - nx * 2.5, 0.0, 1.0);
        float cell = floor(vA.z * 3.999);
        vec2 c0 = vec2(mod(cell, 2.0), floor(cell / 2.0)) * 0.5;
        vec2 auv = (vQ + 0.5 + (w - 0.5) * 0.09) * 0.5 + c0;
        float shape = texture2D(uPuff, clamp(auv, c0 + 0.004, c0 + 0.496)).a;
        float body = smoothstep(0.05, 0.92, shape * (0.42 + 1.05 * n));
        float a = body * vA.w * (1.0 - vA.x * vA.x) * smoothstep(0.0, 0.1, vA.x);
        if (a < 0.004) discard;
        vec3 col = vC.rgb * (0.45 + 1.0 * n * lit);
        col += mix(cCrimson, cOrange, n) * vC.a * smoothstep(0.35, -0.75, p.y) * (1.0 - vA.x) * 1.35;
        gl_FragColor = vec4(col, a); }`,
  });
  const smoke = new THREE.Mesh(smGeo, smMat); smoke.frustumCulled = false; smoke.renderOrder = 5; scene.add(smoke);
  const sm = Array.from({ length: SM }, () => ({ on: false, t: 0, life: 1, v: V(), drag: 1, rise: 0.08, att: null, swirl: 0 }));
  let smI = 0;
  function puff(p, v, { life = 1.2, size = 0.4, col = C.shadow_void, alpha = 0.65, drag = 1.2, glow = 0, rise = 0.08, att = null, swirl = 0 } = {}) {
    const i = smI; smI = (smI + 1) % SM; const s = sm[i];
    Object.assign(s, { on: true, t: 0, life, drag, rise, att, swirl }); s.v.copy(v);
    sP.set([p.x, p.y, p.z], i * 3); sA.set([0, size, Math.random(), alpha], i * 4); sC.set([col.r, col.g, col.b, glow], i * 4);
  }
  const darkSmoke = (p, v, o = {}) => puff(p, v, { col: C.shadow_void, alpha: 0.72, life: rnd(0.85, 1.45), drag: 1.8, ...o, size: (o.size || rnd(0.35, 0.6)) * 1.45 });
  function updateSmoke(dt) {
    for (let i = 0; i < SM; i++) {
      const s = sm[i]; if (!s.on) continue;
      s.t += dt; const u = s.t / s.life; if (u >= 1) { s.on = false; sA[i * 4 + 3] = 0; continue; }
      if (s.att) {
        const dx = sP[i * 3] - s.att.x, dz = sP[i * 3 + 2] - s.att.z, r = Math.hypot(dx, dz) + 1e-4;
        s.v.x += (-dz / r * s.swirl - dx / r * s.swirl * 0.25) * dt;
        s.v.z += (dx / r * s.swirl - dz / r * s.swirl * 0.25) * dt;
      }
      s.v.multiplyScalar(Math.exp(-s.drag * dt)); s.v.y += s.rise * dt;
      sP[i * 3] += s.v.x * dt; sP[i * 3 + 1] += s.v.y * dt; sP[i * 3 + 2] += s.v.z * dt;
      sA[i * 4] = u;
    }
    smGeo.attributes.iP.needsUpdate = smGeo.attributes.iA.needsUpdate = smGeo.attributes.iC.needsUpdate = true;
  }

  // ------------------------------------------------------------------ charred volcanic basalt slabs & hovering shards
  const RK = 64;
  const rkGeo = new THREE.CylinderGeometry(1, 0.9, 0.52, 6, 1).toNonIndexed();
  {
    const p = rkGeo.attributes.position, off = new Map();
    for (let i = 0; i < p.count; i++) {
      const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
      if (!off.has(k)) off.set(k, [rnd(-0.2, 0.2), rnd(-0.14, 0.14), rnd(-0.2, 0.2)]);
      const o = off.get(k);
      p.setXYZ(i, p.getX(i) + o[0], p.getY(i) + o[1], p.getZ(i) + o[2]);
    }
    rkGeo.computeVertexNormals();
  }
  const rkMat = new THREE.MeshStandardMaterial({ color: 0x0a090d, roughness: 0.96, metalness: 0.04, flatShading: true });
  rkMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float iHeat; varying float vHeat; varying vec3 vLP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHeat = iHeat; vLP = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vHeat; varying vec3 vLP; ${PAL}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        // Heavy charred dark obsidian boulders with subtle glowing magma fissures only along fractured edges
        float rim = smoothstep(0.84, 1.0, length(vLP.xz)) * smoothstep(0.10, -0.22, vLP.y);
        float fr = pow(clamp(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0), 2.8);
        totalEmissiveRadiance += mix(cCrimson * 0.85, cOrange * 1.05, vHeat) * (rim * 0.42 + fr * 0.35) * vHeat * vHeat;`);
  };
  const rocks = new THREE.InstancedMesh(rkGeo, rkMat, RK);
  rocks.castShadow = true; rocks.frustumCulled = false; rocks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const rkHeat = new Float32Array(RK);
  rkGeo.setAttribute('iHeat', new THREE.InstancedBufferAttribute(rkHeat, 1));
  rkGeo.attributes.iHeat.setUsage(THREE.DynamicDrawUsage);
  scene.add(rocks);
  const rk = Array.from({ length: RK }, () => ({ on: false, p: V(0, -5, 0), v: V(), q: new THREE.Quaternion(), w: V(), s: V(1, 1, 1), t: 0, heat: 0, g: 9.8 }));
  let rkI = 0;
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _z = V(0.001, 0.001, 0.001), _p = V(), _s = V();
  for (let i = 0; i < RK; i++) rocks.setMatrixAt(i, _m.compose(rk[i].p, rk[i].q, _z));
  function rock(p, v, size, g = 9.8) {
    const r = rk[rkI]; rkI = (rkI + 1) % RK;
    Object.assign(r, { on: true, t: 0, heat: 1, g });
    r.p.copy(p); r.v.copy(v); r.s.set(size * rnd(0.8, 1.3), size * rnd(0.65, 1.05), size * rnd(0.8, 1.25));
    r.q.setFromEuler(_e.set(rnd(-0.6, 0.6), rnd(0, TAU), rnd(-0.6, 0.6)));
    r.w.set(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar(11);
  }
  function updateRocks(dt) {
    for (let i = 0; i < RK; i++) {
      const r = rk[i]; if (!r.on) continue;
      r.t += dt; r.heat = Math.max(0, 1 - r.t / 1.25);
      r.v.y -= r.g * dt; if (r.g < 5) r.v.multiplyScalar(Math.exp(-1.6 * dt));
      r.p.addScaledVector(r.v, dt);
      const hh = r.s.y * 0.3;
      if (r.p.y < hh) { r.p.y = hh; if (r.v.y < 0) r.v.y = r.v.y < -0.6 ? -r.v.y * 0.32 : 0; r.v.x *= 0.6; r.v.z *= 0.6; r.w.multiplyScalar(0.55); }
      r.q.multiply(_q.setFromEuler(_e.set(r.w.x * dt, r.w.y * dt, r.w.z * dt)));
      const sink = Math.max(0, r.t - 3.2) * 0.12;
      if (r.t > 4.5) r.on = false;
      rocks.setMatrixAt(i, _m.compose(_p.set(r.p.x, r.p.y - sink, r.p.z), r.q, r.on ? r.s : _z));
      rkHeat[i] = r.heat;
    }
    rocks.instanceMatrix.needsUpdate = true; rkGeo.attributes.iHeat.needsUpdate = true;
  }

  // Hovering angular basalt fragments (anti-gravity debris)
  const PB = 56;
  const pbGeo = new THREE.IcosahedronGeometry(1, 0);
  {
    const p = pbGeo.attributes.position, off = new Map();
    for (let i = 0; i < p.count; i++) {
      const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
      if (!off.has(k)) off.set(k, rnd(0.75, 1.18));
      const f = off.get(k); p.setXYZ(i, p.getX(i) * f, p.getY(i) * f * 0.78, p.getZ(i) * f);
    }
    pbGeo.computeVertexNormals();
  }
  const pbMat = new THREE.MeshStandardMaterial({ color: 0x110e12, roughness: 0.9, metalness: 0.05, flatShading: true });
  pbMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float iHeat; varying float vHeat;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHeat = iHeat;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vHeat; ${PAL}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float fr = pow(clamp(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0), 2.6);
        totalEmissiveRadiance += mix(cCrimson, cOrange * 1.15, vHeat) * fr * 0.75 * vHeat;`);
  };
  const pebbles = new THREE.InstancedMesh(pbGeo, pbMat, PB);
  pebbles.castShadow = true; pebbles.frustumCulled = false; pebbles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const pbHeat = new Float32Array(PB);
  pbGeo.setAttribute('iHeat', new THREE.InstancedBufferAttribute(pbHeat, 1));
  pbGeo.attributes.iHeat.setUsage(THREE.DynamicDrawUsage);
  scene.add(pebbles);
  const pb = Array.from({ length: PB }, () => ({ on: false, p: V(0, -5, 0), v: V(), q: new THREE.Quaternion(), w: V(), s: 1, t: 0, h: 1, hold: 2, ph: 0 }));
  let pbI = 0;
  for (let i = 0; i < PB; i++) pebbles.setMatrixAt(i, _m.compose(pb[i].p, pb[i].q, _z));
  function pebble(p, v, size, h, hold) {
    const r = pb[pbI]; pbI = (pbI + 1) % PB;
    Object.assign(r, { on: true, t: 0, s: size, h, hold, ph: rnd(0, TAU) });
    r.p.copy(p); r.v.copy(v);
    r.q.setFromEuler(_e.set(rnd(0, TAU), rnd(0, TAU), rnd(0, TAU)));
    r.w.set(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar(rnd(0.7, 2.2));
  }
  function updatePebbles(dt) {
    for (let i = 0; i < PB; i++) {
      const r = pb[i]; if (!r.on) continue;
      r.t += dt;
      if (r.t < r.hold) {
        const want = r.h + 0.035 * Math.sin(r.t * 2.2 + r.ph), w0 = 6.2;
        r.v.y += (w0 * w0 * (want - r.p.y) - 2 * w0 * r.v.y) * dt;
        r.v.x *= Math.exp(-2.4 * dt); r.v.z *= Math.exp(-2.4 * dt);
      } else r.v.y -= 9.8 * dt;
      r.p.addScaledVector(r.v, dt);
      const hh = r.s * 0.78;
      if (r.p.y < hh) { r.p.y = hh; r.v.y = r.v.y < -0.8 ? -r.v.y * 0.25 : 0; r.v.x *= 0.5; r.v.z *= 0.5; r.w.multiplyScalar(0.5); }
      r.q.multiply(_q.setFromEuler(_e.set(r.w.x * dt, r.w.y * dt, r.w.z * dt)));
      if (r.t > r.hold + 2.5) r.on = false;
      _p.copy(r.p);
      pebbles.setMatrixAt(i, _m.compose(_p, r.q, r.on ? _s.set(r.s, r.s, r.s) : _z));
      pbHeat[i] = Math.max(0, 1 - r.t / (r.hold + 0.6)) ** 0.7;
    }
    pebbles.instanceMatrix.needsUpdate = true; pbGeo.attributes.iHeat.needsUpdate = true;
  }

  // Upheaved cracked hexagonal crater ring slabs (for Skill 3 volcanic slam — sharp dark basalt tops + molten undersides)
  const slabGeo = new THREE.CylinderGeometry(0.17, 0.22, 0.09, 6, 1);
  const slabMat = new THREE.MeshStandardMaterial({ color: 0x0a090e, roughness: 0.94, metalness: 0.04, flatShading: true });
  slabMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLP = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uHeat; varying vec3 vLP; ${PAL}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        // Keep slab top surfaces charred dark obsidian basalt; glow molten crimson-orange ONLY along the cracked lower base rim
        float lowerLip = smoothstep(-0.008, -0.044, vLP.y);
        float rimCracks = smoothstep(0.155, 0.22, length(vLP.xz)) * smoothstep(0.015, -0.02, vLP.y);
        totalEmissiveRadiance += mix(cCrimson * 0.75, cOrange * 0.95, uHeat) * max(lowerLip * 0.65, rimCracks * 0.52) * uHeat;`);
    slabMat.userData.uHeat = { value: 1 };
    sh.uniforms.uHeat = slabMat.userData.uHeat;
  };
  function craterSlabs({ center, radius, dur = 2.0 }) {
    const grp = new THREE.Group(); grp.position.set(center.x, 0, center.z);
    const slabs = [];
    const N = 12;
    for (let k = 0; k < N; k++) {
      const a = (k / N) * TAU + rnd(-0.14, 0.14);
      const r = radius * rnd(0.32, 0.58);
      const m = new THREE.Mesh(slabGeo, slabMat);
      m.castShadow = true; m.receiveShadow = true;
      const sx = rnd(0.85, 1.38), sz = rnd(0.82, 1.32), sy = rnd(0.82, 1.30);
      m.scale.set(sx, sy, sz);
      // Tilt outward away from blast center so the charred basalt top faces catch dramatic rim shadows
      const tilt = rnd(0.30, 0.56);
      m.position.set(Math.sin(a) * r, -0.055, Math.cos(a) * r);
      m.rotation.order = 'YXZ';
      m.rotation.set(0, a, 0);
      grp.add(m);
      slabs.push({ m, a, r, tilt, yMax: rnd(0.045, 0.105) });
    }
    spawn(grp, dur, (u, t) => {
      const pop = easeOut(t / 0.11, 3.0);
      const sink = smooth01((u - 0.62) / 0.38);
      if (slabMat.userData.uHeat) slabMat.userData.uHeat.value = Math.max(0, 1 - u * 1.25);
      for (const s of slabs) {
        s.m.position.y = -0.055 + s.yMax * pop * (1 - sink * 1.35);
        s.m.rotation.set(s.tilt * pop * (1 - sink * 0.4), s.a, 0);
      }
    });
  }

  // ------------------------------------------------------------------ Skill 1: Multi-Layer Calligraphic Crescent
  function arcGeo(r0, r1, span, { segs = 120, rows = 16, rise = 0, bulge = 0, cone = 0, wave = 0 } = {}) {
    const pos = [], uv = [], idx = [];
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= segs; i++) {
      const u = i / segs, v = j / rows, a = u * span;
      const r = (r0 + (r1 - r0) * v) * (1 + bulge * Math.sin(u * Math.PI));
      const y = rise * (u - 0.5) + cone * v + wave * Math.sin(u * Math.PI * 2.2) * v;
      pos.push(Math.sin(a) * r, y, Math.cos(a) * r); uv.push(u, v);
    }
    for (let j = 0; j < rows; j++) for (let i = 0; i < segs; i++) {
      const a = j * (segs + 1) + i, b = a + segs + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  }

  // AAA Calligraphic Crescent Slash: razor-tapered scythe silhouette, obsidian ink negative-space striations,
  // deep velvet blood-crimson body (zero salmon washout), and blazing molten-gold cutting bevel.
  const SLASH_FRAG = /* glsl */`uniform float uHead, uLen, uFade, uBoost;
    void main(){
      float v = vUv.y;
      float headEdge = uHead + (1.0 - pow(max(1.0 - v, 0.0), 2.7)) * 0.15 - 0.15;
      float d = headEdge - vUv.x;
      if (d < -0.002) discard;
      float tr = clamp(1.0 - d / uLen, 0.0, 1.0);
      float tipTaper = smoothstep(0.0, 0.09, d);
      float startTaper = smoothstep(0.0, 0.24, vUv.x) * smoothstep(1.0, 0.89, vUv.x);
      float open = pow(max(tipTaper, 0.0), 0.72) * pow(max(startTaper, 0.0), 0.68);
      if (v < 1.0 - open * 1.02) discard;
      float vv = clamp(1.0 - (1.0 - v) / max(open, 1e-3), 0.0, 1.0);

      vec2 flow = vec2(vUv.x * 4.4 - d * 5.6 - uTime * 3.0, vv * 7.2);
      float warp = (fbm2(flow * 1.4 + vec2(3.1, -uTime * 1.3)) - 0.5) * 0.45;
      float n1 = fbm(flow + vec2(warp * 2.0, warp * 1.4));
      float n2 = ridge(vec2(vUv.x * 12.0 - uTime * 4.6, vv * 15.0 + warp * 3.0));
      // Razor calligraphic speed-lines + dark negative-space ink cuts carving dramatic contrast
      float speedLines = smoothstep(0.42, 0.90, ridge(vec2(vUv.x * 2.1 - uTime * 3.4, vv * 28.0 + warp * 2.4)));
      float inkCut = smoothstep(0.18, 0.54, n2 * 0.55 + speedLines * 0.65);
      float wisps = smoothstep(0.22, 0.88, n1 * 0.44 + n2 * 0.72);
      float brush = smoothstep(0.36, 0.86, fbm(vec2(vv * 14.0 + warp * 2.0, vUv.x * 1.9 - uTime * 2.1)));

      float innerCut = smoothstep(0.04, 0.42, vv - (1.0 - tr) * 0.52 + (wisps - 0.5) * 0.44);
      float body = innerCut * smoothstep(1.0, 0.82, vv) * (0.28 + wisps * 0.62 + brush * 0.52 + speedLines * 0.88) * (0.35 + 0.65 * inkCut);

      // Razor molten-gold leading edge bevel
      float rimW = 0.018 + 0.022 * tr;
      float edge = smoothstep(1.0 - rimW * 2.5, 1.0 - rimW * 0.55, vv + (n2 - 0.5) * 0.025) * smoothstep(1.0, 0.986, vv);
      float hotTip = exp(-max(d, 0.0) * 32.0) * smoothstep(0.28, 0.99, vv) * (0.72 + 0.45 * n2);

      float erode = smoothstep(uFade - 0.14, uFade + 0.08, wisps * 0.46 + brush * 0.28 + speedLines * 0.22 + tr * 0.54);
      float tailPow = pow(tr, 0.82);

      vec3 deepVelvet = vec3(0.48, 0.02, 0.035);
      vec3 col = mix(deepVelvet, cCrimson * 1.28, smoothstep(0.14, 0.74, vv)) * body * tailPow;
      col += cOrange * 1.02 * body * smoothstep(0.54, 0.95, vv) * (wisps * 0.45 + speedLines * 1.05) * tr;
      col += cGold * 1.18 * (brush * 0.48 + speedLines * 0.92) * smoothstep(0.76, 0.99, vv) * body * tr * tr;
      col += mix(cGold * 1.48, cHot * 2.15, smoothstep(0.95, 1.0, vv) * tr) * edge * pow(tr, 0.72) * smoothstep(0.0, 0.2, innerCut);
      col += mix(cGold, cHot, 0.76) * hotTip * 2.05;
      col *= erode * uBoost * smoothstep(0.5, 1.2, length(vW - cameraPosition));
      if (dot(col, vec3(1.0)) < 0.004) discard;
      gl_FragColor = vec4(col, 1.0); }`;

  // Bold pitch-black obsidian calligraphy ink ribbons carving dramatic contrast inside & behind every slash
  const SHADOW_FRAG = /* glsl */`uniform float uHead, uLen, uFade, uA;
    void main(){
      float v = vUv.y;
      float headEdge = uHead + (1.0 - pow(max(1.0 - v, 0.0), 2.2)) * 0.13 - 0.13;
      float d = headEdge - vUv.x; if (d < 0.0) discard;
      float tr = clamp(1.0 - d / (uLen * 1.85), 0.0, 1.0);
      float n = fbm(vec2(vUv.x * 7.5 - uTime * 1.3, v * 3.8 + uTime * 0.4));
      float n2 = ridge(vec2(vUv.x * 16.0 + uTime * 1.6, v * 8.2 - uTime * 0.5));
      float streak = smoothstep(0.32, 0.86, ridge(vec2(vUv.x * 2.8, v * 18.0)));
      float wisp = n * 0.48 + n2 * 0.54 + streak * 0.34;
      float a = tr * smoothstep(0.0, 0.18, v) * smoothstep(1.0, 0.18, v)
              * smoothstep(uFade + 0.10, uFade + 0.42, wisp)
              * uA * smoothstep(0.0, 0.10, vUv.x) * smoothstep(1.0, 0.85, vUv.x);
      if (a < 0.005) discard;
      vec3 col = mix(cVoid, cBlood * 0.22, smoothstep(0.56, 0.96, n2) * tr);
      gl_FragColor = vec4(col, a * 0.98); }`;

  // Ground scorch & energy drag arc skimming across the arena floor beneath S1
  const SLASH_GROUND_FRAG = /* glsl */`uniform float uHead, uLen, uFade, uA;
    void main(){
      float v = vUv.y, d = uHead - vUv.x; if (d < 0.0) discard;
      float tr = clamp(1.0 - d / (uLen * 1.35), 0.0, 1.0);
      float across = sin(3.14159 * v);
      float n = ridge(vec2(vUv.x * 14.0 - uTime * 2.5, v * 6.0));
      float cracks = smoothstep(0.42, 0.9, n) * across;
      float fade = tr * smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.84, vUv.x) * (1.0 - uFade);
      if (cracks * fade < 0.01) discard;
      vec3 col = mix(cCrimson * 0.95, cOrange * 1.15, across * tr) + cGold * pow(cracks, 2.5) * tr * 0.7;
      gl_FragColor = vec4(col * cracks * fade * uA * 0.72, 1.0); }`;

  function slashArc({ center, yaw, r0, r1, span, tilt = 0, roll = 0, from = -1, sweep, fade, len = 0.55, boost = 1, shadow = true, y = 0, vertical = false, bank = 0, shape = {} }) {
    const grp = new THREE.Group(); grp.position.copy(center); grp.position.y += y;
    const inner = new THREE.Group(); grp.add(inner);
    if (vertical) {
      inner.rotation.set(0, yaw + Math.PI / 2, 0);
      inner.rotateZ(-Math.PI / 2);
      inner.rotateY(-span / 2 + Math.PI / 2 + tilt);
      if (bank) inner.rotateOnWorldAxis(V(Math.sin(yaw), 0, Math.cos(yaw)), bank);
    } else {
      inner.rotation.set(tilt, yaw - span / 2, roll);
    }
    const U = { uHead: { value: 0 }, uLen: { value: len }, uFade: { value: 0 }, uBoost: { value: boost } };
    const m = new THREE.Mesh(arcGeo(r0, r1, span, shape), mat(SLASH_FRAG, U)); m.renderOrder = 7;
    if (from > 0) m.scale.x = -1;
    inner.add(m);
    let SU = null;
    if (shadow) {
      SU = { uHead: U.uHead, uLen: { value: len }, uFade: { value: 0 }, uA: { value: 1 } };
      const s = new THREE.Mesh(
        arcGeo(r0 * 0.56, r0 + (r1 - r0) * 0.92, span, { ...shape, cone: (shape.cone || 0) * 0.65 }),
        mat(SHADOW_FRAG, SU, { blend: 'normal' })
      );
      s.renderOrder = 6; s.position.y = -0.026;
      if (from > 0) s.scale.x = -1;
      inner.add(s);
    }
    spawn(grp, sweep + fade, (u, t) => {
      U.uHead.value = 1.22 * easeOut(t / sweep, 2.2);
      const f = clamp((t - sweep * 0.65) / fade, 0, 1);
      U.uFade.value = f * 1.18;
      if (SU) { SU.uFade.value = f * 0.72; SU.uA.value = 1 - f * f; }
    });
    return { grp, inner, mesh: m };
  }

  function slashGroundWake({ center, yaw, r0, r1, span, sweep, fade }) {
    const grp = new THREE.Group(); grp.position.set(center.x, 0.018, center.z); grp.rotation.y = yaw - span / 2;
    const U = { uHead: { value: 0 }, uLen: { value: 0.95 }, uFade: { value: 0 }, uA: { value: 1 } };
    const m = new THREE.Mesh(arcGeo(r0, r1, span, { segs: 96, rows: 4 }), mat(SLASH_GROUND_FRAG, U, { polygonOffset: true }));
    m.renderOrder = 4; grp.add(m);
    spawn(grp, sweep + fade, (u, t) => {
      U.uHead.value = 1.15 * easeOut(t / sweep, 2.2);
      U.uFade.value = clamp((t - sweep * 0.55) / fade, 0, 1);
    });
  }

  // ------------------------------------------------------------------ Skill 3: Volcanic Slam Multi-Layer Primitives
  // Seamless fiery radial shockwave ring on the arena floor
  const SLAM_RING_FRAG = /* glsl */`uniform float uR, uW, uA, uHeat, uSeed; uniform vec3 uC;
    void main(){
      vec2 p = vUv * 2.0 - 1.0; float r = length(p), a = atan(p.y, p.x);
      float an = pFbm(a, 1.8, 0.0, uSeed);
      float rays = pRidge(a, 5.4, r * 2.4 - uTime * 2.4, uSeed);
      float n = pFbm2(a, 3.2, r * 4.8 - uTime * 3.0, uSeed);
      float R = uR * (0.93 + 0.14 * an);
      float d = (R - r) / max(uW, 1e-3);
      if (d < -0.4 || d > 1.4) discard;
      float outerLick = smoothstep(-0.36, 0.02, d + (rays - 0.5) * 0.42) * smoothstep(0.26, -0.04, d) * rays;
      float front = exp(-max(d, 0.0) * 7.4) * smoothstep(-0.2, 0.02, d) * (0.58 + 0.78 * rays);
      float wake = smoothstep(1.35, 0.04, d) * smoothstep(0.20, 0.84, n * 0.55 + rays * 0.62) * smoothstep(-0.08, 0.1, d);
      vec3 col = cCrimson * 1.15 * wake * 0.44
               + uC * (wake * 0.36 + outerLick * 0.78)
               + mix(uC * 1.25, cHot * 1.72, uHeat * front * front) * front * (0.68 + 0.52 * n);
      gl_FragColor = vec4(col * uA * smoothstep(1.0, 0.85, r), 1.0); }`;

  // Dark ash-and-void rolling shockwave ring (`NormalBlending`) to give fiery rings dramatic silhouette contrast
  const SHOCK_DUST_FRAG = /* glsl */`uniform float uR, uW, uA, uSeed;
    void main(){
      vec2 p = vUv * 2.0 - 1.0; float r = length(p), a = atan(p.y, p.x);
      float n = pFbm(a, 3.4, r * 3.5 - uTime * 1.6, uSeed);
      float d = abs(r - uR) / max(uW, 1e-3);
      if (d > 1.2) discard;
      float al = smoothstep(1.15, 0.12, d + (n - 0.5) * 0.45) * (0.45 + 0.55 * n) * uA * smoothstep(1.0, 0.84, r);
      if (al < 0.01) discard;
      gl_FragColor = vec4(mix(cVoid, cBlood * 0.25, n * 0.6), al * 0.86); }`;

  function groundRing({ center, r1, dur, width = 0.28, col = C.eclipse_gold_hot, heat = 0.7, delay = 0, y = 0.014, dark = false }) {
    const size = r1 * 2.55;
    const U = dark
      ? { uR: { value: 0 }, uW: { value: width / (size / 2) }, uA: { value: 1 }, uSeed: { value: rnd(0, 40) } }
      : { uR: { value: 0 }, uW: { value: width / (size / 2) }, uA: { value: 1 }, uHeat: { value: heat }, uC: { value: col.clone() }, uSeed: { value: rnd(0, 40) } };
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      mat(dark ? SHOCK_DUST_FRAG : SLAM_RING_FRAG, U, { blend: dark ? 'normal' : 'add', polygonOffset: true })
    );
    m.rotation.x = -Math.PI / 2; m.position.set(center.x, y, center.z); m.renderOrder = dark ? 4 : 5;
    m.visible = delay <= 0;
    spawn(m, dur + delay, (u, t) => {
      const k = clamp((t - delay) / dur, 0, 1); m.visible = t >= delay;
      U.uR.value = easeOut(k, 2.7) * (r1 / (size / 2));
      U.uA.value = smooth01(k / 0.08) * Math.pow(1 - k, 1.45);
    });
    return m;
  }

  // Molten Voronoi Cracks + Glowing Caldera Magma Core Pool
  const CRACK_GLSL = /* glsl */`
    vec2 h22(vec2 p){ p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
    float vor(vec2 x, float sd){ vec2 n = floor(x), f = fract(x); float m1 = 8.0, m2 = 8.0;
      for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++){
        vec2 g = vec2(i, j); vec2 o = h22(n + g + sd); vec2 r = g + o - f; float d = dot(r, r);
        if (d < m1){ m2 = m1; m1 = d; } else if (d < m2) m2 = d; }
      return sqrt(m2) - sqrt(m1); }
  `;
  const CRACK_FRAG = /* glsl */`uniform float uReveal, uCool, uA, uSeed;
    ${CRACK_GLSL}
    void main(){
      vec2 p = vUv * 2.0 - 1.0; float r = length(p), a = atan(p.y, p.x);
      float w = fbm(p * 3.2 + uSeed) - 0.5;
      float reach = 0.54 + 0.44 * smoothstep(0.18, 0.78, pFbm2(a, 1.5, 0.0, uSeed));
      float cell1 = vor(p * 4.4 + w * 0.65, uSeed);
      float cell2 = vor(p * 10.5 - w * 0.55, uSeed + 17.3);
      // Concept-art shattered hexagonal cobble trenches: bold molten seams inside the caldera tapering cleanly outward
      float innerZone = smoothstep(0.68, 0.18, r);
      float thick = (0.068 + 0.072 * innerZone + 0.060 * fbm2(p * 4.0 - uSeed)) * (1.12 - r * 0.50);
      float mainC = smoothstep(thick, 0.0, cell1) * smoothstep(reach * 0.96, reach * 0.24, r);
      float microC = smoothstep(thick * 0.48, 0.0, cell2) * smoothstep(reach * 0.68, reach * 0.14, r) * 0.72;
      float glowC = smoothstep(thick * 3.8, 0.0, cell1) * smoothstep(reach * 0.98, reach * 0.20, r);
      // Blazing fractured perimeter ring trench framing the shattered stone tiles (matches concept art!)
      float rimWave = (pFbm(a * 1.0, 4.0, 1.5, uSeed + 3.1) - 0.5) * 0.09;
      float rimTrench = exp(-abs(r - (0.52 + rimWave)) * 22.0) * (0.55 + 0.55 * ridge(p * 7.5 - uTime * 1.4));
      float ang = a * 8.0 + w * 3.4 + uSeed;
      float fault = smoothstep(0.065, 0.0, abs(sin(ang)) * (0.20 + r * 1.08)) * smoothstep(reach * 1.04, reach * 0.44, r + w * 0.12);
      // Boiling central caldera magma veins right under the upheaved crater slabs (zero whiteout!)
      float caldera = smoothstep(0.24, 0.06, r + w * 0.09) * smoothstep(0.30, 0.84, ridge(p * 8.5 - uTime * 2.0));
      float crack = max(max(max(mainC, microC), max(fault, rimTrench * 0.88)), caldera * 0.65);
      float front = smoothstep(uReveal, uReveal - 0.16, r + w * 0.20);
      crack *= front; glowC *= front;
      if (crack < 0.01 && glowC < 0.015) discard;
      float pulse = 0.88 + 0.12 * sin(uTime * 7.2 - r * 12.0 + w * 5.0);
      float heat = clamp((1.0 - uCool) * smoothstep(1.16, 0.0, r * (0.64 + uCool * 1.2) / max(reach, 0.3)) * pulse, 0.0, 1.0);
      vec3 col = heat > 0.62 ? mix(cOrange * 1.12, cGold * 1.28, (heat - 0.62) / 0.38)
               : mix(cCrimson * 1.02, cOrange * 1.12, heat / 0.62);
      col = mix(col, cHot * 1.26, smoothstep(0.86, 1.0, heat) * smoothstep(0.28, 0.0, r));
      float core = crack * (0.52 + 1.12 * heat * heat);
      float halo = glowC * (1.0 - crack * 0.72) * (0.16 + 0.34 * heat);
      gl_FragColor = vec4((col * core + mix(cCrimson, cOrange, heat * 0.48) * halo) * uA, 1.0); }`;

  const SCORCH_FRAG = /* glsl */`uniform float uReveal, uA, uSeed;
    ${CRACK_GLSL}
    void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p), a = atan(p.y, p.x);
      float w = fbm(p * 3.2 + uSeed) - 0.5;
      float reach = 0.48 + 0.50 * smoothstep(0.20, 0.78, pFbm2(a, 1.5, 0.0, uSeed));
      float cell1 = vor(p * 5.0 + w * 0.85, uSeed);
      float lip = smoothstep(0.22, 0.03, cell1) * smoothstep(reach * 0.94, reach * 0.25, r);
      float scorch = smoothstep(reach * 0.85, reach * 0.14, r + w * 0.32) * 0.86;
      float front = smoothstep(uReveal + 0.08, uReveal - 0.18, r + w * 0.2);
      float al = clamp(max(scorch, lip * 0.98), 0.0, 1.0) * front * uA;
      if (al < 0.01) discard;
      gl_FragColor = vec4(cVoid * 0.95, al * 0.94); }`;

  function moltenCracks({ center, radius, dur = 1.8, hold = 0, scorch = true, seed = Math.random() * 50 }) {
    const size = radius * 3.55;
    const U = { uReveal: { value: 0 }, uCool: { value: 0 }, uA: { value: 1 }, uSeed: { value: seed } };
    const grp = new THREE.Group(); grp.position.set(center.x, 0, center.z); grp.rotation.y = Math.random() * TAU;
    let SU = null;
    if (scorch) {
      SU = { uReveal: U.uReveal, uA: { value: 1 }, uSeed: U.uSeed };
      const s = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat(SCORCH_FRAG, SU, { blend: 'normal', polygonOffset: true }));
      s.rotation.x = -Math.PI / 2; s.position.y = 0.007; s.renderOrder = 2; grp.add(s);
    }
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat(CRACK_FRAG, U, { polygonOffset: true }));
    m.rotation.x = -Math.PI / 2; m.position.y = 0.011; m.renderOrder = 3; grp.add(m);
    spawn(grp, dur + hold + 0.65, (u, t) => {
      U.uReveal.value = 1.32 * easeOut(t / 0.22, 2.2);
      U.uCool.value = clamp((t - hold) / dur, 0, 1) ** 0.82;
      U.uA.value = 1 - clamp((t - hold - dur) / 0.65, 0, 1);
      if (SU) SU.uA.value = U.uA.value;
    });
    return { U, grp };
  }

  // 3D Flared Volcanic Flame Crown / Erupting Chalice (sculpted fiery tongues — calibrated for zero whiteout!)
  const FLAME_CROWN_FRAG = /* glsl */`uniform float uA, uSeed;
    void main(){
      float a = vUv.x * 6.2831853, y = vUv.y;
      float lick = pRidge(a, 6.2, y * 4.8 - uTime * 6.4, uSeed);
      float turb = pFbm(a + y * 1.4, 3.4, y * 3.4 - uTime * 4.5, uSeed + 4.1);
      float crest = smoothstep(0.96, 0.16, y + (lick - 0.5) * 0.58 + (turb - 0.5) * 0.32);
      float base = smoothstep(0.0, 0.09, y);
      float veins = smoothstep(0.26, 0.84, lick);
      float f = crest * base * (0.42 + 0.85 * veins);
      if (f < 0.01) discard;
      float heat = clamp((1.0 - y * 0.72) * (0.48 + 0.65 * veins), 0.0, 1.0);
      vec3 col = heat > 0.82 ? mix(cGold * 1.04, cHot * 1.12, (heat - 0.82) / 0.18)
               : heat > 0.32 ? mix(cOrange * 1.18, cGold * 1.04, (heat - 0.32) / 0.50)
               : mix(cCrimson * 1.32, cOrange * 1.18, heat / 0.32);
      gl_FragColor = vec4(col * f * uA * 0.92, 1.0); }`;

  function flameCrown({ pos, r0 = 0.2, r1 = 0.72, h = 0.58, dur = 0.52 }) {
    const g = new THREE.CylinderGeometry(r1, r0, h, 48, 8, true);
    g.translate(0, h * 0.45, 0);
    // Curve the chalice gracefully outward
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i) / h;
      const flare = 1 + 0.28 * y * y;
      p.setXYZ(i, p.getX(i) * flare, p.getY(i), p.getZ(i) * flare);
    }
    const U = { uA: { value: 0 }, uSeed: { value: rnd(0, 30) } };
    const m = new THREE.Mesh(g, mat(FLAME_CROWN_FRAG, U));
    m.position.copy(pos).setY(0.02); m.renderOrder = 7;
    spawn(m, dur, (u, t) => {
      const grow = easeOut(t / 0.12, 2.4);
      m.scale.set(0.35 + 0.85 * grow, 0.25 + 0.95 * grow * (1 - 0.22 * u), 0.35 + 0.85 * grow);
      m.rotation.y = u * 0.8;
      U.uA.value = smooth01(t / 0.035) * (1 - smooth01((u - 0.28) / 0.72));
    });
  }

  // Organic multi-tongue volcanic flame geyser (rich sculpted fire tongues, calibrated below white-clip!)
  const FLAME_FRAG = /* glsl */`uniform float uA, uSeed, uRise, uWrap;
    void main(){
      vec2 p = vUv; float x = uWrap > 0.5 ? 0.0 : (p.x - 0.5) * 2.0;
      float xs = uWrap > 0.5 ? p.x * 24.0 : x * 2.2;
      float w = (fbm2(vec2(xs * 1.4 + uSeed, p.y * 3.2 - uTime * uRise * 0.9)) - 0.5) * 0.54;
      float n = fbm(vec2(xs + uSeed + w, p.y * 3.0 - uTime * uRise));
      float n2 = ridge(vec2(xs * 2.5 - uSeed, p.y * 5.2 - uTime * uRise * 1.55));
      float width = mix(0.88, 0.08, pow(max(p.y, 0.0), 0.72)) * (0.62 + 0.72 * n);
      float tongue = uWrap > 0.5 ? 1.0 : smoothstep(width, width * 0.12, abs(x + (n2 - 0.5) * 0.52 * p.y));
      float top = smoothstep(1.0, 0.14, p.y + (n - 0.5) * 0.52 + (uWrap > 0.5 ? (n2 - 0.5) * 0.55 : 0.0));
      float f = tongue * top * smoothstep(0.0, 0.07, p.y) * smoothstep(0.14, 0.80, n2 * 0.68 + n * 0.52);
      if (f < 0.01) discard;
      float heat = clamp(f * (1.0 - p.y * 0.62) * (0.52 + 0.68 * n2), 0.0, 1.0);
      vec3 col = heat > 0.84 ? mix(cGold * 1.04, cHot * 1.12, (heat - 0.84) / 0.16)
               : heat > 0.30 ? mix(cOrange * 1.18, cGold * 1.04, (heat - 0.30) / 0.54)
               : mix(cCrimson * 1.32, cOrange * 1.18, heat / 0.30);
      gl_FragColor = vec4(col * f * (0.68 + 0.52 * heat) * uA, 1.0); }`;

  function firePlume({ pos, h = 1.2, w = 0.52, dur = 0.85, layers = 4, delay = 0 }) {
    for (let k = 0; k < layers; k++) setTimeoutGame(delay + k * 0.02, () => {
      const U = { uA: { value: 0 }, uSeed: { value: rnd(0, 30) }, uRise: { value: rnd(4.2, 6.4) }, uWrap: { value: 0 } };
      const g = new THREE.PlaneGeometry(1, 1); g.translate(0, 0.5, 0);
      const m = new THREE.Mesh(g, mat(FLAME_FRAG, U)); m.renderOrder = 8; m.position.copy(pos);
      const hh = h * (1 - k * 0.12), ww = w * (1 - k * 0.1), off = (k / layers) * Math.PI + rnd(-0.18, 0.18);
      spawn(m, dur, (u, t) => {
        m.rotation.y = camYaw(m.position) + off * 0.72;
        const grow = easeOut(t / 0.11, 2.2);
        m.scale.set(ww * (0.62 + 0.52 * grow), Math.max(0.001, hh * grow * (1 - 0.28 * u)), 1);
        U.uA.value = smooth01(t / 0.04) * (1 - smooth01((u - 0.34) / 0.66)) * (0.76 - k * 0.08);
      });
    });
  }

  // Slender sculpted volcanic flame spire (zero central whiteout!)
  const SHAFT_FRAG = /* glsl */`uniform float uA, uSeed, uH;
    void main(){ float y = vUv.y, x = (vUv.x - 0.5) * 2.0;
      float prof = pow(max(1.0 - y, 0.0), 0.75) * (0.62 + 0.32 * exp(-7.5 * y)) * uH;
      float n = fbm(vec2(x * 3.8 + uSeed, y * 9.0 - uTime * 9.8));
      float r = ridge(vec2(x * 6.5 - uSeed, y * 5.5 - uTime * 7.8));
      float ax = abs(x - 0.12 * y * y + (n - 0.5) * 0.24 * y) / max(prof, 1e-3);
      float edge = 1.0 - smoothstep(0.38 + 0.52 * r, 1.0, ax);
      float core = exp(-ax * ax * 30.0) * (1.0 - 0.6 * y) * (0.55 + 0.45 * r);
      float sheath = exp(-ax * ax * 3.4) * edge;
      float base = smoothstep(0.0, 0.06, y) * smoothstep(1.0, 0.52, y + (n - 0.5) * 0.38);
      vec3 flame = mix(cGold * 0.92, mix(cOrange * 1.08, cCrimson * 1.25, smoothstep(0.20, 0.80, ax)), smoothstep(0.08, 0.65, ax + y * 0.4));
      vec3 col = mix(cGold, cHot, 0.28) * core * 0.46 + flame * sheath * (0.58 + 0.45 * r);
      float f = (core + sheath) * base; if (f < 0.005) discard;
      gl_FragColor = vec4(col * base * uA, 1.0); }`;

  function lightShaft({ pos, h = 1.45, w = 0.44, dur = 0.72 }) {
    const U = { uA: { value: 0 }, uSeed: { value: rnd(0, 30) }, uH: { value: 0.88 } };
    const g = new THREE.PlaneGeometry(1, 1); g.translate(0, 0.5, 0);
    const m = new THREE.Mesh(g, mat(SHAFT_FRAG, U)); m.renderOrder = 9; m.position.copy(pos).setY(0.01);
    spawn(m, dur, (u, t) => {
      m.rotation.y = camYaw(m.position);
      const up = easeOut(t / 0.075, 3);
      m.scale.set(w * (1 - 0.28 * u) * (0.85 + 0.15 * up), Math.max(0.001, h * up * (1 + 0.08 * u)), 1);
      U.uA.value = smooth01(t / 0.03) * (1 - smooth01((u - 0.28) / 0.72)) * (0.82 + 0.1 * Math.sin(t * 61));
    });
  }

  // ------------------------------------------------------------------ Skill 2: Multi-Layer Crimson Vortex
  function helixGeo({ r0, r1, y0, y1, turns, w, twist = 0.5, twist0 = 0, segs = 180 }) {
    const pos = [], uv = [], idx = [];
    for (let i = 0; i <= segs; i++) {
      const u = i / segs, a = u * turns * TAU, r = r0 + (r1 - r0) * u, y = y0 + (y1 - y0) * u;
      const rad = V(Math.sin(a), 0, Math.cos(a)), c = rad.clone().multiplyScalar(r).setY(y);
      const tw = twist0 + twist * u * TAU, ww = w * Math.pow(Math.sin(Math.PI * u), 0.42) + 0.004;
      const wd = V(0, Math.cos(tw), 0).addScaledVector(rad, Math.sin(tw));
      for (const s of [-0.5, 0.5]) {
        const p = c.clone().addScaledVector(wd, s * ww);
        pos.push(p.x, p.y, p.z); uv.push(u, s + 0.5);
      }
    }
    for (let i = 0; i < segs; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  }

  // Deep scarlet-crimson cyclone ribbon with dual razor incandescent filaments & dark ink pockets
  const BAND_FRAG = /* glsl */`uniform float uA, uBoost, uSeed;
    void main(){
      float u = vUv.x, v = vUv.y, across = clamp(1.0 - abs(v * 2.0 - 1.0), 0.0, 1.0);
      float w = (fbm2(vec2(u * 12.0 - uTime * 5.4 + uSeed, v * 3.0)) - 0.5) * 0.24;
      float n = fbm(vec2(u * 24.0 - uTime * 11.8 + uSeed, (v + w) * 2.8));
      float r = ridge(vec2(u * 34.0 - uTime * 14.5 - uSeed, (v - w * 0.6) * 6.0));
      float streak = smoothstep(0.20, 0.84, n * 0.45 + r * 0.72) * (0.55 + r * 0.85);
      float ends = smoothstep(0.0, 0.14, u - (r - 0.5) * 0.12) * smoothstep(1.0, 0.74, u + (n - 0.5) * 0.14);
      float core1 = exp(-pow((v - 0.50 + w * 0.14) / 0.036, 2.0)) * (0.65 + 0.45 * r);
      float core2 = exp(-pow((v - 0.28 - w * 0.12) / 0.028, 2.0)) * 0.52 * r;
      float body = smoothstep(0.0, 0.24, across) * streak;
      vec3 col = mix(cBlood * 1.35, cCrimson * 1.58, across) * body
               + cOrange * 0.92 * (pow(max(across, 0.0), 2.4) * r * streak + core2)
               + mix(cGold * 1.45, cHot * 2.05, core1 * core1) * core1 * (0.60 + 0.4 * r);
      gl_FragColor = vec4(col * ends * uA * uBoost, 1.0); }`;

  const SHADOW_BAND_FRAG = /* glsl */`uniform float uA, uSeed;
    void main(){
      float u = vUv.x, v = vUv.y, across = clamp(1.0 - abs(v * 2.0 - 1.0), 0.0, 1.0);
      float n = fbm(vec2(u * 20.0 - uTime * 9.0 + uSeed, v * 3.0));
      float ends = smoothstep(0.0, 0.15, u) * smoothstep(1.0, 0.78, u);
      float al = smoothstep(0.0, 0.32, across) * smoothstep(0.14, 0.66, n) * ends * uA;
      if (al < 0.006) discard;
      gl_FragColor = vec4(mix(cVoid, cBlood * 0.28, across * n), al * 0.96); }`;

  function vortexRibbon({ center, dur, spin, tilt = [0, 0], boost = 1, phase = 0, dark = false, ...shape }) {
    const U = dark ? { uA: { value: 0 }, uSeed: { value: rnd(0, 20) } }
                   : { uA: { value: 0 }, uBoost: { value: boost }, uSeed: { value: rnd(0, 20) } };
    const m = new THREE.Mesh(
      helixGeo(shape),
      dark ? mat(SHADOW_BAND_FRAG, U, { blend: 'normal' }) : mat(BAND_FRAG, U)
    );
    m.renderOrder = dark ? 6 : 7;
    const grp = new THREE.Group(); grp.position.set(center.x, 0, center.z); grp.rotation.set(tilt[0], 0, tilt[1]); grp.add(m);
    spawn(grp, dur, (u, t) => {
      m.rotation.y = phase + spin * t;
      U.uA.value = smooth01(u / 0.1) * (1 - smooth01((u - 0.65) / 0.35));
    });
    return grp;
  }

  // Volumetric 3D Flared Cyclone Funnel Wall (razor swirling strands — transparent center keeps hero crisp!)
  const RIM_VERT = `varying vec2 vUv; varying vec3 vW; varying vec3 vN, vV; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
    vN = normalize(mat3(modelMatrix) * normal); vV = cameraPosition - w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

  const VORTEX_FUNNEL_FRAG = /* glsl */`uniform float uA, uSeed; varying vec3 vN, vV;
    void main(){
      float a = vUv.x * 6.2831853, y = vUv.y;
      float f = clamp(1.0 - abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0);
      float sp = a + y * 5.6 - uTime * 9.0;
      float s1 = pRidge(sp, 3.6, y * 4.5 - uTime * 4.0, uSeed);
      float s2 = pFbm2(sp - y * 2.2, 5.4, y * 5.8, uSeed + 6.2);
      float env = smoothstep(0.0, 0.22, y) * smoothstep(1.0, 0.28, y);
      float strands = smoothstep(0.44, 0.90, s1 * 0.76 + s2 * 0.42) * env;
      float fres = 0.14 + 0.95 * pow(f, 1.65);
      if (strands * fres < 0.01) discard;
      vec3 col = mix(cBlood * 1.15, cCrimson * 1.45, strands) + cOrange * pow(strands, 2.2) * 0.72 + cGold * pow(strands, 4.0) * 0.95;
      gl_FragColor = vec4(col * strands * fres * uA * 0.56, 1.0); }`;

  function vortexFunnel({ center, r0, r1, h, dur }) {
    const g = new THREE.CylinderGeometry(r1, r0, h, 64, 8, true);
    g.translate(0, h * 0.5 + 0.04, 0);
    const U = { uA: { value: 0 }, uSeed: { value: rnd(0, 30) } };
    const m = new THREE.Mesh(g, mat(VORTEX_FUNNEL_FRAG, U, { vert: RIM_VERT }));
    m.position.set(center.x, 0, center.z); m.renderOrder = 6;
    spawn(m, dur, (u, t) => {
      m.rotation.y = t * 5.5;
      const sc = 0.82 + 0.22 * easeOut(u * 2.2, 2);
      m.scale.set(sc, 0.7 + 0.35 * easeOut(u * 2.5, 2), sc);
      U.uA.value = smooth01(u / 0.14) * (1 - smooth01((u - 0.6) / 0.4));
    });
  }

  // Seamless dark mist + dual logarithmic spiral-arm cyclone floor decal
  const MIST_FRAG = /* glsl */`uniform float uA, uRot, uR0, uR1;
    void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p), a = atan(p.y, p.x) + uRot;
      float n = pFbm(a + r * 2.8, 2.4, r * 3.2 - uTime * 0.8, 1.3);
      float n2 = pFbm2(a - uRot * 0.5, 4.2, r * 5.0, 7.1);
      float band = smoothstep(uR0, uR0 + 0.22, r) * smoothstep(uR1, uR1 - 0.26, r + (n2 - 0.5) * 0.22);
      float al = band * smoothstep(0.18, 0.70, n) * uA;
      if (al < 0.005) discard;
      gl_FragColor = vec4(cShadow * (0.4 + 0.7 * n), al * 0.94); }`;

  const VORTEX_FLOOR_FRAG = /* glsl */`uniform float uA, uRot, uSeed;
    void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p), a = atan(p.y, p.x);
      float sp = a + log(max(r, 0.06)) * 3.8 - uRot;
      float arms = pow(max(0.5 + 0.5 * cos(sp * 3.0), 0.0), 3.0);
      float s1 = pRidge(a + r * 5.2 - uRot, 3.0, r * 3.8 - uTime * 2.6, uSeed);
      float s2 = pFbm2(a + r * 3.6 - uRot, 4.6, r * 5.4, uSeed + 3.1);
      float ring = smoothstep(0.22, 0.46, r) * smoothstep(0.98, 0.56, r);
      float rim = exp(-abs(r - 0.84) * 34.0) * (0.55 + 0.55 * s1);
      float streaks = (smoothstep(0.38, 0.88, s1) * (0.42 + 0.65 * s2) + arms * 0.45 * s1) * ring;
      if (streaks + rim < 0.01) discard;
      vec3 col = mix(cBlood * 1.1, cCrimson * 1.35, streaks) * streaks
               + cOrange * 0.9 * pow(clamp(streaks, 0.0, 1.0), 1.8)
               + cGold * (pow(clamp(streaks, 0.0, 1.0), 3.2) * 0.75 + rim * 0.72);
      col += cCrimson * rim * 0.9;
      gl_FragColor = vec4(col * uA * 0.72, 1.0); }`;

  function mistRing({ center, r, dur, rot, r0 = 0.24 }) {
    const U = { uA: { value: 0 }, uRot: { value: 0 }, uR0: { value: r0 }, uR1: { value: 1.0 } };
    const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), mat(MIST_FRAG, U, { blend: 'normal', polygonOffset: true }));
    m.rotation.x = -Math.PI / 2; m.position.set(center.x, 0.018, center.z); m.renderOrder = 3;
    spawn(m, dur, (u, t) => {
      U.uRot.value = rot * t;
      U.uA.value = smooth01(u / 0.14) * (1 - smooth01((u - 0.55) / 0.45));
      U.uR0.value = r0 + 0.14 * u;
    });
    const FU = { uA: { value: 0 }, uRot: { value: 0 }, uSeed: { value: rnd(0, 30) } };
    const fm = new THREE.Mesh(new THREE.PlaneGeometry(r * 2.15, r * 2.15), mat(VORTEX_FLOOR_FRAG, FU, { polygonOffset: true }));
    fm.rotation.x = -Math.PI / 2; fm.position.set(center.x, 0.022, center.z); fm.renderOrder = 4;
    spawn(fm, dur * 0.9, (u, t) => {
      FU.uRot.value = -rot * 2.8 * t;
      FU.uA.value = smooth01(u / 0.12) * (1 - smooth01((u - 0.55) / 0.45));
    });
  }

  // ------------------------------------------------------------------ Skill 4: Boss-Ultimate Multi-Layer Eclipse
  const VOIDSPHERE_FRAG = /* glsl */`void main(){ gl_FragColor = vec4(cVoid, 1.0); }`;

  // Tight Fresnel molten-gold rim on the pitch-black void sphere (center stays 100% pitch-black!)
  const SHELL_FRAG = /* glsl */`uniform float uA, uRim; varying vec3 vN, vV;
    void main(){ float f = clamp(1.0 - abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0);
      float ang = atan(vN.y, vN.x);
      float n = pRidge(ang + uTime * 0.8, 3.4, uTime * 1.9 + f * 3.0, 5.2);
      float rim = pow(f, 7.6) * (0.58 + 0.85 * n) * uRim;
      vec3 col = mix(cCrimson * 0.92, mix(cOrange * 1.22, cGold * 1.48, pow(f, 8.2)), smoothstep(0.14, 0.68, rim));
      col += cHot * pow(f, 12.5) * 1.28 * uRim;
      gl_FragColor = vec4(col * rim * uA, 1.0); }`;

  // Seamless Anti-Aliased Solar Corona + Whipping Solar Prominences + Diamond-Ring Glint (razor dark inner edge!)
  const CORONA_FRAG = /* glsl */`uniform float uA, uR, uBurst;
    void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p), a = atan(p.y, p.x);
      float d = r - uR, dp = max(d, 0.0);
      float outMask = smoothstep(uR - 0.008, uR + 0.008, r);
      if (outMask < 0.002) discard;
      float swirl = pFbm(a + dp * 6.8 - uTime * 1.5, 2.6, dp * 4.8 - uTime * 2.2, 2.3);
      float flares = pRidge(a - dp * 3.8 + uTime * 0.95, 4.8, dp * 5.6 - uTime * 3.4, 9.7);
      float prom = pow(max(pRidge(a * 1.0 + dp * 4.4 - uTime * 1.75, 6.2, dp * 6.5 - uTime * 4.4, 13.7), 0.0), 2.1);
      float fine = pFbm2(a + uTime * 0.4, 8.0, dp * 6.4 - uTime * 4.2, 4.1);
      float limb = exp(-abs(d) * 74.0) * outMask;
      float einstein = exp(-abs(d - 0.012) * 140.0) * outMask;
      float inner = exp(-dp * 22.0) * outMask;
      float tongueMask = smoothstep(0.34, 0.88, flares * 0.70 + prom * 0.52 + swirl * 0.32);
      float tongue = exp(-dp * (7.2 - 2.0 * uBurst)) * tongueMask * smoothstep(0.0, 0.016, d);
      float halo = exp(-dp * (12.5 - 2.4 * uBurst)) * outMask * (0.45 + 0.55 * fine);
      // Iconic diamond-ring bead + delicate 4-point flare on the upper-right solar limb
      vec2 bead = vec2(cos(0.78), sin(0.78)) * uR;
      vec2 bd = p - bead;
      float glint = exp(-dot(bd, bd) * 720.0) * 1.55 + (exp(-abs(bd.y) * 110.0 - abs(bd.x) * 8.5) + exp(-abs(bd.x) * 110.0 - abs(bd.y) * 8.5)) * 0.62;
      glint *= outMask * (0.75 + 0.25 * sin(uTime * 13.0));
      vec3 col = cHot * (limb * 1.38 + einstein * 0.95 + glint * 1.08)
               + cGold * (inner * 0.92 + tongue * 0.98)
               + mix(cGold, cOrange * 1.15, smoothstep(0.0, 0.22, dp)) * (halo * 0.30 + tongue * 0.82)
               + cCrimson * exp(-dp * 5.6) * (swirl * 0.24 + prom * 0.38);
      float f = limb + einstein + inner + halo + tongue + glint; if (f < 0.01) discard;
      gl_FragColor = vec4(col * uA * smoothstep(1.0, 0.78, r) * smoothstep(0.0, 0.24, vW.y), 1.0); }`;

  // Tilted 3D Relativistic Accretion Halo orbiting cleanly OUTSIDE the pitch-black eclipse void
  const ACCRETION_FRAG = /* glsl */`uniform float uA, uSeed;
    void main(){
      vec2 p = vUv * 2.0 - 1.0; float r = length(p), a = atan(p.y, p.x);
      float band = smoothstep(0.74, 0.82, r) * smoothstep(0.99, 0.83, r);
      if (band < 0.005) discard;
      float streak = pRidge(a * 1.0 + r * 5.2 - uTime * 4.4, 3.6, r * 4.8 - uTime * 2.2, uSeed);
      float fine = pFbm2(a - uTime * 2.8, 6.0, r * 7.2, uSeed + 3.7);
      float core = exp(-abs(r - 0.83) * 38.0) * (0.58 + 0.58 * streak);
      float filaments = smoothstep(0.36, 0.90, streak * 0.72 + fine * 0.44) * band;
      vec3 col = cCrimson * filaments * 0.62
               + cOrange * filaments * 0.78
               + mix(cGold, cHot, core) * core * 0.86;
      gl_FragColor = vec4(col * uA * 0.62, 1.0); }`;

  // Crisp Sculpted Eclipse God-Rays strictly outside the black void (zero muddy haze over the black sun!)
  const GODRAYS_FRAG = /* glsl */`uniform float uA, uR, uSeed;
    void main(){
      vec2 p = vUv * 2.0 - 1.0; float r = length(p), a = atan(p.y, p.x);
      float outMask = smoothstep(uR + 0.01, uR + 0.06, r);
      if (outMask < 0.004) discard;
      float beams = pow(max(pRidge(a - uTime * 0.22, 7.2, r * 1.1, uSeed), 0.0), 3.4);
      float sub = pow(max(pFbm(a + uTime * 0.15, 3.8, r * 0.8, uSeed + 4.4), 0.0), 2.4);
      float falloff = exp(-max(r - uR, 0.0) * 5.2) * smoothstep(1.0, 0.74, r);
      float v = (beams * 0.78 + sub * 0.18) * falloff * outMask;
      if (v < 0.005) discard;
      vec3 col = mix(cOrange * 0.92, cGold * 1.05, smoothstep(0.38, 0.0, r - uR)) + cCrimson * 0.32 * sub;
      gl_FragColor = vec4(col * v * uA * 0.30 * smoothstep(0.0, 0.24, vW.y), 1.0); }`;

  // Curved 3D Siphon Energy Tendrils streaming from the arena floor into the black sun horizon
  const SIPHON_FRAG = /* glsl */`uniform float uA, uSeed;
    void main(){
      float u = vUv.x, across = 1.0 - abs(vUv.y * 2.0 - 1.0);
      float pulse = ridge(vec2(u * 5.5 - uTime * 6.5 + uSeed, vUv.y * 2.5));
      float core = exp(-pow((vUv.y - 0.5) / 0.18, 2.0));
      float ends = smoothstep(0.0, 0.16, u) * smoothstep(0.96, 0.68, u);
      float f = (across * 0.55 + core * 0.88) * (0.45 + 0.78 * pulse) * ends;
      if (f < 0.01) discard;
      vec3 col = mix(cCrimson * 1.25, cOrange * 1.25, u * 0.65 + core * 0.35) + cGold * core * (0.5 + 0.6 * u);
      gl_FragColor = vec4(col * f * uA * 0.82, 1.0); }`;

  function siphonTendrilGeo(p0, p1, ctrl, width = 0.06, segs = 28) {
    const pos = [], uv = [], idx = [];
    const tmp = V(), nxt = V(), tan = V(), side = V();
    for (let i = 0; i <= segs; i++) {
      const u = i / segs, om = 1 - u;
      tmp.set(
        om * om * p0.x + 2 * om * u * ctrl.x + u * u * p1.x,
        om * om * p0.y + 2 * om * u * ctrl.y + u * u * p1.y,
        om * om * p0.z + 2 * om * u * ctrl.z + u * u * p1.z
      );
      const u2 = Math.min(1, u + 0.02), om2 = 1 - u2;
      nxt.set(
        om2 * om2 * p0.x + 2 * om2 * u2 * ctrl.x + u2 * u2 * p1.x,
        om2 * om2 * p0.y + 2 * om2 * u2 * ctrl.y + u2 * u2 * p1.y,
        om2 * om2 * p0.z + 2 * om2 * u2 * ctrl.z + u2 * u2 * p1.z
      );
      tan.subVectors(nxt, tmp).normalize();
      side.crossVectors(tan, V(0, 1, 0));
      if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
      side.normalize();
      const w = width * Math.sin(u * Math.PI) * (1.15 - 0.45 * u);
      for (const s of [-0.5, 0.5]) {
        pos.push(tmp.x + side.x * s * w, tmp.y + side.y * s * w, tmp.z + side.z * s * w);
        uv.push(u, s + 0.5);
      }
    }
    for (let i = 0; i < segs; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  }

  // Intricate Arcane Eclipse Clockwork Seal on the floor during Compression phase
  const SEAL_FRAG = /* glsl */`uniform float uA, uR;
    void main(){
      vec2 p = vUv * 2.0 - 1.0; float r = length(p), a = atan(p.y, p.x);
      float n = pFbm(a - uTime * 0.9, 3.2, r * 3.0, 2.7);
      float r1 = exp(-abs(r - uR) * 54.0);
      float r2 = exp(-abs(r - uR * 0.74) * 64.0) * 0.78;
      float r3 = exp(-abs(r - uR * 0.48) * 72.0) * 0.55;
      float ticks = smoothstep(0.93, 0.995, cos((a + uTime * 0.55) * 16.0)) * smoothstep(uR * 0.74, uR * 0.78, r) * smoothstep(uR * 1.02, uR * 0.96, r);
      float spokes = smoothstep(0.97, 0.998, cos((a - uTime * 0.35) * 8.0)) * smoothstep(uR * 0.48, uR * 0.52, r) * smoothstep(uR * 0.75, uR * 0.71, r) * 0.72;
      float f = (r1 + r2 + r3 + ticks * 0.7 + spokes) * (0.68 + 0.45 * n);
      if (f < 0.01) discard;
      vec3 col = mix(cCrimson * 1.25, cOrange * 1.12, r1) + cGold * (r1 * 0.72 + ticks * 0.55 + r3 * 0.45);
      gl_FragColor = vec4(col * f * uA * smoothstep(1.0, 0.88, r), 1.0); }`;

  // Concept-Faithful Blazing Floor Fire Corona Ring (sculpted golden fire on dark stone — zero peach-white washout!)
  const ECLIPSE_RING_FRAG = /* glsl */`uniform float uR, uA, uSeed;
    void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p), a = atan(p.y, p.x);
      float w = pFbm(a + r * 2.8, 3.0, r * 4.5 - uTime * 3.0, uSeed);
      float tongues = pRidge(a - r * 3.4, 5.8, r * 6.4 - uTime * 4.2, uSeed + 6.4);
      float d1 = r - uR;
      // Sculpted roaring golden-orange fire ring
      float goldCore = exp(-abs(d1) * 72.0);
      float goldFlames = exp(-max(d1, 0.0) * 16.5) * smoothstep(-0.024, 0.012, d1) * smoothstep(0.32, 0.90, tongues * 0.78 + w * 0.42);
      float innerLick = exp(-max(-d1, 0.0) * 26.0) * smoothstep(0.025, -0.01, d1) * smoothstep(0.28, 0.86, w * 0.65 + tongues * 0.45);
      // Outer deep crimson resonance ring + delicate harmonic rune ticks
      float d2 = r - uR * 1.66;
      float outerRing = exp(-abs(d2) * 32.0) * (0.48 + 0.68 * tongues);
      float ticks = smoothstep(0.94, 0.996, cos((a - uTime * 0.45) * 24.0)) * exp(-abs(r - uR * 1.32) * 38.0) * 0.42;
      vec3 col = cHot * goldCore * 1.05
               + cGold * (goldCore * 0.72 + goldFlames * 0.92 + innerLick * 0.52 + ticks * 0.55)
               + cOrange * (goldFlames * 0.76 + innerLick * 0.42)
               + mix(cCrimson * 1.28, cOrange * 0.78, tongues * 0.34) * (outerRing * 0.78 + ticks * 0.38);
      float edgeFade = smoothstep(1.0, 0.86, r);
      if (dot(col, vec3(1.0)) * edgeFade < 0.005) discard;
      gl_FragColor = vec4(col * edgeFade * uA * 0.78, 1.0); }`;

  const ECLIPSE_DARK_FRAG = /* glsl */`uniform float uR, uA;
    void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p), a = atan(p.y, p.x);
      float n = pFbm(a - uTime * 0.6, 2.8, r * 4.5, 4.2);
      float al = smoothstep(uR * 1.38, uR * 0.35, r + (n - 0.5) * 0.18) * uA;
      if (al < 0.01) discard;
      gl_FragColor = vec4(cVoid, al * 0.94); }`;

  // Totality execution slash beam: deep razor blood-crimson blade with hair-thin scorching gold needle core
  const BLADE_FRAG = /* glsl */`uniform float uDraw, uA;
    void main(){ float x = vUv.x, y = vUv.y * 2.0 - 1.0;
      if (x > uDraw) discard;
      float prof = pow(max(sin(3.14159 * x), 0.0), 0.68);
      float ay = abs(y) / max(prof, 1e-3); if (ay > 1.0) discard;
      float n = ridge(vec2(x * 18.0 - uTime * 8.5, y * 2.8));
      float body = smoothstep(1.0, 0.36, ay);
      float inner = smoothstep(0.56, 0.14, ay);
      float core = smoothstep(0.14, 0.0, ay);
      float tip = exp(-(uDraw - x) * 34.0) * smoothstep(0.38, 0.0, ay);
      vec3 col = cBlood * 1.25 * body * (0.45 + 0.65 * n)
               + cCrimson * 1.48 * inner * (0.60 + 0.52 * n)
               + mix(cOrange * 1.15, cGold * 1.48, core) * core * 0.85
               + cHot * tip * 1.45;
      gl_FragColor = vec4(col * uA * 0.88, 1.0); }`;

  const GASH_FRAG = /* glsl */`uniform float uDraw, uA;
    void main(){ float x = vUv.x, y = vUv.y * 2.0 - 1.0;
      if (x > uDraw) discard;
      float prof = pow(max(sin(3.14159 * x), 0.0), 0.56);
      float jag = (fbm(vec2(x * 24.0, 1.3)) - 0.5) * 0.24;
      float ay = abs(y + jag * prof) / max(prof, 1e-3); if (ay > 1.0) discard;
      float n = fbm(vec2(x * 16.0, y * 3.0 + uTime * 0.3));
      gl_FragColor = vec4(mix(cVoid, cBlood * 0.38, smoothstep(0.55, 0.0, ay) * n), smoothstep(1.0, 0.40, ay) * uA * 0.96); }`;

  const FISSURE_FRAG = /* glsl */`uniform float uDraw, uA, uSeed;
    void main(){ float x = vUv.x, y = vUv.y * 2.0 - 1.0;
      if (x > uDraw) discard;
      float jag = (fbm(vec2(x * 7.0 + uSeed, 0.5)) - 0.5) * 0.85 + (fbm2(vec2(x * 23.0 - uSeed, 1.7)) - 0.5) * 0.35;
      float wid = (0.14 + 0.2 * fbm(vec2(x * 5.0 - uSeed, 3.1))) * pow(max(sin(3.14159 * clamp(x * 0.92 + 0.08, 0.0, 1.0)), 0.0), 0.5);
      float d = abs(y - jag) / max(wid, 1e-3);
      float lip = smoothstep(2.6, 1.0, d), core = smoothstep(1.0, 0.14, d);
      if (lip < 0.01) discard;
      float n = ridge(vec2(x * 28.0, y * 3.0 - uTime * 0.8));
      float heat = core * (0.7 + 0.35 * n) * (1.0 - 0.32 * x);
      vec3 col = mix(cCrimson * 0.88, cOrange * 1.15, smoothstep(0.1, 0.58, heat));
      col = mix(col, mix(cGold, cHot, 0.35) * 1.48, smoothstep(0.66, 1.0, heat));
      vec3 halo = cCrimson * 0.4 * lip * (1.0 - core);
      gl_FragColor = vec4((col * core * (0.5 + 1.25 * heat) + halo) * uA, 1.0); }`;

  const STAR_FRAG = /* glsl */`uniform float uA, uSeed; uniform vec3 uC;
    void main(){ vec2 p = vUv * 2.0 - 1.0;
      float ang = uSeed; mat2 R = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)); p = R * p;
      float r = length(p);
      float star = exp(-abs(p.x) * 18.0 - abs(p.y) * 2.6) + exp(-abs(p.y) * 18.0 - abs(p.x) * 2.6);
      float core = exp(-r * r * 36.0);
      float f = (star * 0.82 + core * 1.0) * smoothstep(1.0, 0.24, r);
      if (f < 0.01) discard;
      vec3 col = mix(uC * 1.25, cHot * 1.75, clamp(core + star * 0.3, 0.0, 1.0));
      gl_FragColor = vec4(col * f * uA, 1.0); }`;

  function impactStar(pos, { size = 0.38, dur = 0.14, col = C.eclipse_gold_hot } = {}) {
    const U = { uA: { value: 1 }, uSeed: { value: rnd(0, TAU) }, uC: { value: col.clone() } };
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat(STAR_FRAG, U, { depthTest: false }));
    m.position.copy(pos); m.renderOrder = 10;
    spawn(m, dur, (u) => {
      m.quaternion.copy(camQ());
      m.scale.setScalar(0.55 + 0.95 * easeOut(u, 3));
      U.uA.value = Math.pow(1 - u, 1.8);
    });
  }

  // ------------------------------------------------------------------ the 4 SUPER-VFX skills
  const api = {};
  const fwdOf = (yaw, a) => V(Math.sin(yaw + a), 0, Math.cos(yaw + a));
  const tangentOf = (yaw, a) => V(Math.cos(yaw + a), 0, -Math.sin(yaw + a));

  // ================================================================== I · NGUYỆT TRẢM (6-Layer AAA Crescent Cleave)
  api.crescentCleave = ({ pos, yaw, radius, spanDeg, sweep, perfect }) => {
    const span = Math.max(295, spanDeg + 30) * Math.PI / 180;
    const boost = perfect ? 1.42 : 1.08;
    const shape = { rise: -0.05, bulge: 0.06, cone: 0.16, wave: 0.03 };

    // Layer 1 + 2: Pitch-black obsidian ink under-slash + Primary razor-tapered crimson-gold crescent (crisp inner negative space!)
    slashArc({ center: pos, yaw, r0: radius * 0.48, r1: radius * 0.96, span, tilt: -0.05, roll: 0.21, from: -1, sweep, fade: 0.48, len: 0.96, boost: boost * 1.24, y: 0.35, shape });
    // Layer 3: Upper 3D counter-tilted golden-crimson energy whip ribbon (breaks flat plane!)
    setTimeoutGame(0.012, () => slashArc({ center: pos, yaw, r0: radius * 0.82, r1: radius * 0.99, span: span * 0.98, tilt: 0.09, roll: 0.25, from: -1, sweep: sweep * 0.94, fade: 0.34, len: 0.62, boost: boost * 0.72, y: 0.44, shadow: false, shape: { ...shape, cone: 0.20 } }));
    // Layer 3b: Razor-thin outer leading-edge golden filament & echoing lower plasma under-arc
    setTimeoutGame(0.018, () => slashArc({ center: pos, yaw, r0: radius * 0.92, r1: radius * 1.04, span: span * 0.96, tilt: -0.03, roll: 0.22, from: -1, sweep: sweep * 0.92, fade: 0.28, len: 0.48, boost: boost * 0.78, y: 0.39, shadow: false, shape: { ...shape, cone: 0.14 } }));
    setTimeoutGame(0.032, () => slashArc({ center: pos, yaw, r0: radius * 0.60, r1: radius * 0.84, span: span * 0.92, tilt: -0.10, roll: 0.16, from: -1, sweep, fade: 0.38, len: 0.72, boost: boost * 0.44, y: 0.24, shadow: false, shape: { ...shape, rise: -0.06 } }));
    // Layer 4: Ground heat-scorch & glowing floor energy drag wake directly beneath the slash
    slashGroundWake({ center: pos, yaw, r0: radius * 0.60, r1: radius * 1.02, span: span * 0.96, sweep, fade: 0.56 });

    // Layer 5: Comet tip flare riding the leading edge of the crescent blade
    {
      const U = { uA: { value: 0 }, uSeed: { value: 0.4 }, uC: { value: C.eclipse_gold_hot.clone() } };
      const tipStar = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.46), mat(STAR_FRAG, U, { depthTest: false }));
      tipStar.renderOrder = 10;
      spawn(tipStar, sweep + 0.12, (u, t) => {
        const k = easeOut(t / sweep, 2.2);
        const a = -span / 2 + span * Math.min(1, k * 1.05);
        tipStar.position.copy(fwdOf(yaw, a)).multiplyScalar(radius * 0.92).add(pos).setY(0.42 + (k - 0.5) * -0.06);
        tipStar.quaternion.copy(camQ());
        tipStar.scale.setScalar(0.7 + 0.65 * Math.sin(u * Math.PI));
        U.uA.value = smooth01(t / 0.025) * (1 - smooth01((t - sweep * 0.72) / 0.18)) * 0.98;
      });
    }

    light({
      pos: V(pos.x, 0.5, pos.z), color: perfect ? C.eclipse_gold_hot : C.eclipse_orange,
      intensity: perfect ? 7.2 : 5.6, dist: 3.4, dur: sweep + 0.38, atk: 0.035,
      follow: (lp, u) => {
        const k = easeOut(u * (sweep + 0.38) / sweep, 2.2);
        const a = -span / 2 + span * Math.min(1, k * 1.2);
        lp.copy(fwdOf(yaw, a)).multiplyScalar(radius * 0.84).add(pos).setY(0.46);
      }
    });

    // Layer 6: Dense tangential micro-spark shower, floor-skimming stone sparks & swirling dark ink-smoke wake
    const n = perfect ? 76 : 58;
    for (let k = 0; k < n; k++) {
      const s = k / n, a = -span / 2 + s * span;
      const delay = (1 - Math.pow(1 - s, 1 / 2.2)) * sweep * 0.8;
      setTimeoutGame(delay, () => {
        const dir = fwdOf(yaw, a), tan = tangentOf(yaw, a);
        const p = V(pos.x, 0.38 + rnd(-0.1, 0.16), pos.z).addScaledVector(dir, radius * rnd(0.80, 1.08));
        ember(p, tan.clone().multiplyScalar(rnd(2.8, 6.4)).add(dir.clone().multiplyScalar(rnd(0.5, 2.0))).add(V(0, rnd(0.2, 1.6), 0)), {
          life: rnd(0.35, 0.92), size: rnd(0.0065, 0.0125), heat: rnd(0.72, 1), g: 3.2, drag: 1.25
        });
        if (k % 2 === 0) {
          // Ground-skimming spark spray kicking off the wet basalt floor directly under the arc
          const gp = V(pos.x, 0.04, pos.z).addScaledVector(dir, radius * rnd(0.76, 1.02));
          ember(gp, tan.clone().multiplyScalar(rnd(1.8, 3.8)).add(V(0, rnd(0.35, 1.1), 0)), {
            life: rnd(0.26, 0.62), size: rnd(0.005, 0.009), heat: rnd(0.62, 0.96), g: 4.5, drag: 1.35
          });
        }
        if (k % 3 === 0) {
          darkSmoke(V(pos.x, 0.28, pos.z).addScaledVector(dir, radius * rnd(0.35, 0.68)), tan.clone().multiplyScalar(0.65).add(dir.multiplyScalar(0.35)).add(V(0, 0.14, 0)), {
            size: rnd(0.44, 0.64), alpha: 0.48, glow: 0.26
          });
        }
      });
    }
  };

  // ================================================================== II · HUYẾT TOÀN (7-Layer AAA Crimson Vortex)
  api.crimsonVortex = ({ pos, radius, dur, perfect }) => {
    const boost = perfect ? 1.32 : 1.06, R = radius * (perfect ? 1.2 : 1);

    // Layer 1: Dark void suction mist + Dual logarithmic spiral-arm floor cyclone
    mistRing({ center: pos, r: R * 1.3, dur: dur + 0.65, rot: -3.8, r0: 0.16 });
    // Layer 2: Volumetric 3D Fresnel flared cyclone funnel wall (adds real 3D height without hiding hero!)
    vortexFunnel({ center: pos, r0: R * 0.52, r1: R * 0.94, h: 0.72, dur: dur * 1.02 });

    // Layer 3: 6 Staggered 3D Helical Crimson-Gold Cutting Ribbons including steep ascending tornado-wind whips
    vortexRibbon({ center: pos, dur, spin: 22, boost: boost * 1.24, r0: R * 0.64, r1: R * 0.90, y0: 0.22, y1: 0.46, turns: 1.02, w: 0.35, twist: 0.12, twist0: 0.55, tilt: [0.22, -0.09] });
    vortexRibbon({ center: pos, dur: dur * 0.98, spin: 19.5, boost: boost * 0.94, phase: 2.1, r0: R * 0.54, r1: R * 0.78, y0: 0.12, y1: 0.34, turns: 0.96, w: 0.26, twist: -0.08, twist0: 0.2, tilt: [-0.18, 0.14] });
    vortexRibbon({ center: pos, dur: dur * 0.94, spin: 26, boost: boost * 0.84, phase: 4.1, r0: R * 0.76, r1: R * 0.98, y0: 0.36, y1: 0.58, turns: 0.9, w: 0.14, twist: 0.08, tilt: [0.16, -0.15] });
    vortexRibbon({ center: pos, dur: dur * 0.9, spin: 24, boost: boost * 0.76, phase: 5.2, r0: R * 0.82, r1: R * 1.02, y0: 0.16, y1: 0.42, turns: 0.88, w: 0.09, twist: -0.05, tilt: [-0.12, -0.16] });
    vortexRibbon({ center: pos, dur: dur * 0.96, spin: 28, boost: boost * 0.82, phase: 0.7, r0: R * 0.58, r1: R * 0.96, y0: 0.10, y1: 0.76, turns: 1.15, w: 0.12, twist: 0.16, tilt: [0.34, -0.22] });
    vortexRibbon({ center: pos, dur: dur * 0.92, spin: 25, boost: boost * 0.72, phase: 3.1, r0: R * 0.62, r1: R * 0.98, y0: 0.08, y1: 0.72, turns: 1.10, w: 0.10, twist: -0.14, tilt: [-0.30, 0.24] });
    // Layer 4: 2 Intertwined Pitch-Black Void Ink Slash Ribbons (`NormalBlending`) for razor anime-ARPG contrast
    vortexRibbon({ center: pos, dur: dur * 1.04, spin: 18, dark: true, phase: 1.05, r0: R * 0.62, r1: R * 0.86, y0: 0.20, y1: 0.42, turns: 0.98, w: 0.34, twist: 0.1, tilt: [0.2, -0.07] });
    vortexRibbon({ center: pos, dur: dur * 1.0, spin: 21, dark: true, phase: 3.6, r0: R * 0.72, r1: R * 0.94, y0: 0.30, y1: 0.52, turns: 0.9, w: 0.22, twist: -0.06, tilt: [-0.15, 0.12] });

    // Layer 5: Pulsing suction shock rings skimming the floor
    groundRing({ center: pos, r1: R * 1.15, dur: 0.36, width: 0.24, col: C.crimson_core, heat: 0.42, y: 0.016 });
    groundRing({ center: pos, r1: R * 1.28, dur: 0.44, width: 0.32, delay: 0.14, y: 0.015, dark: true });

    // Layer 6 + 7: Orbiting spark curtain, inward-pulled embers & fire-lit swirling dark smoke
    for (let k = 0; k < (perfect ? 220 : 170); k++) setTimeoutGame(rnd(0.02, dur * 0.95), () => {
      const a = rnd(0, TAU), d = V(Math.sin(a), 0, Math.cos(a)), tg = V(Math.cos(a), 0, -Math.sin(a)), r = R * rnd(0.70, 0.96);
      const p = V(pos.x, 0.34 + Math.sin(a) * 0.24 * r, pos.z).addScaledVector(d, r);
      ember(p, tg.multiplyScalar(rnd(2.8, 5.2)).addScaledVector(d, rnd(0.3, 1.5)).add(V(0, rnd(-0.15, 1.1), 0)), {
        life: rnd(0.42, 0.9), size: rnd(0.0055, 0.01), heat: rnd(0.55, 0.98), g: 1.2, drag: 1.45
      });
    });

    light({
      pos: V(pos.x, 0.45, pos.z), color: C.crimson_core, intensity: perfect ? 7.8 : 6.2, dist: 3.6, dur: dur + 0.3, atk: 0.07,
      follow: (lp, u) => { const a = u * 44; lp.set(pos.x + Math.sin(a) * R * 0.55, 0.42, pos.z + Math.cos(a) * R * 0.55); }
    });

    const att = V(pos.x, 0.42, pos.z);
    for (let k = 0; k < (perfect ? 76 : 56); k++) setTimeoutGame(rnd(0, dur * 0.86), () => {
      const a = rnd(0, TAU), r = R * rnd(0.95, 1.45);
      const p = V(pos.x + Math.sin(a) * r, rnd(0.06, 0.85), pos.z + Math.cos(a) * r);
      ember(p, V(Math.cos(a), 0, -Math.sin(a)).multiplyScalar(rnd(3.0, 5.4)), {
        life: rnd(0.4, 0.8), size: rnd(0.009, 0.015), heat: rnd(0.68, 1.0), g: 0, drag: 0.24, att, swirl: 13, pull: 12
      });
    });
    for (let k = 0; k < (perfect ? 260 : 210); k++) setTimeoutGame(rnd(0.04, dur), () => {
      const a = rnd(0, TAU), r = R * rnd(0.56, 1.25);
      const p = V(pos.x + Math.sin(a) * r, rnd(0.04, 0.68), pos.z + Math.cos(a) * r);
      api.dust(p, V(Math.cos(a), 0, -Math.sin(a)).multiplyScalar(rnd(1.2, 2.6)).add(V(Math.sin(a), 0, Math.cos(a)).multiplyScalar(rnd(0.2, 0.8))), {
        n: 1, spread: 0.28, heat: [0.22, 0.48], size: [0.007, 0.013]
      });
    });
    for (let k = 0; k < 28; k++) setTimeoutGame(rnd(0, dur * 0.74), () => {
      const a = rnd(0, TAU), d = V(Math.sin(a), 0, Math.cos(a));
      darkSmoke(V(pos.x, 0.06, pos.z).addScaledVector(d, R * rnd(0.38, 0.96)), V(Math.cos(a), 0, -Math.sin(a)).multiplyScalar(rnd(1.4, 2.3)), {
        life: rnd(0.85, 1.4), size: rnd(0.32, 0.54), alpha: 0.84, rise: 0.16, att, swirl: 5.5, drag: 1.2, glow: 0.28
      });
    });
  };

  // ================================================================== III · PHÁN QUYẾT TRẦM TRỌNG (8-Layer Zero-Whiteout Volcanic Slam)
  api.slamCleave = ({ pos, yaw, sweep, perfect }) => {
    const c = pos.clone().add(V(Math.cos(yaw), 0, -Math.sin(yaw)).multiplyScalar(-0.22));
    // Sleek tapered fiery overhead scythe-arc curving cleanly down into ground zero
    slashArc({
      center: c, yaw: yaw + 0.14, r0: 0.70, r1: 1.14, span: Math.PI * 0.90, tilt: Math.PI / 2,
      from: 1, sweep, fade: 0.42, len: 0.86, boost: perfect ? 1.38 : 1.18, y: 0.84, vertical: true, shadow: true
    });
    setTimeoutGame(0.012, () => slashArc({
      center: c, yaw: yaw + 0.138, r0: 0.82, r1: 1.17, span: Math.PI * 0.86, tilt: Math.PI / 2,
      from: 1, sweep: sweep * 0.94, fade: 0.32, len: 0.64, boost: perfect ? 0.78 : 0.64, y: 0.85, vertical: true, shadow: false
    }));
  };

  api.slamImpact = ({ at, radius, perfect, yaw = 0 }) => {
    const c = V(at.x, 0, at.z);

    // Layer 1: Ground-splitting vertical cleave follow-through
    slashArc({
      center: c.clone().addScaledVector(fwdOf(yaw, 0), -0.44), yaw,
      r0: 0.26, r1: 1.34, span: Math.PI * 0.54, from: -1, sweep: 0.06, fade: 0.26, len: 0.88, boost: perfect ? 0.92 : 0.78, y: 0.04, vertical: true, shadow: false
    });

    // Layer 2: Dual Sculpted 3D Erupting Volcanic Flame Crowns + Tall Fire Plumes + Slender Flame Spire (ZERO whiteout!)
    flameCrown({ pos: c, r0: 0.20, r1: radius * 0.56, h: perfect ? 0.78 : 0.66, dur: 0.58 });
    flameCrown({ pos: c, r0: 0.34, r1: radius * 0.86, h: perfect ? 0.46 : 0.38, dur: 0.48 });
    firePlume({ pos: c, h: perfect ? 1.56 : 1.34, w: 0.56, dur: 0.90, layers: 4 });
    firePlume({ pos: c, h: 0.64, w: 0.94, dur: 0.54, layers: 2, delay: 0.016 });
    lightShaft({ pos: c, h: perfect ? 1.52 : 1.30, w: 0.22, dur: perfect ? 0.72 : 0.62 });
    impactStar(V(c.x, 0.14, c.z), { size: perfect ? 0.38 : 0.32, dur: 0.09, col: C.eclipse_gold_hot });

    // Layer 3: Triple-Stage Radial Shockwave (Gold pressure + Jagged Flame Crest + Dark Ash Blast Ring)
    groundRing({ center: c, r1: radius * 1.58, dur: 0.52, width: 0.32, col: C.eclipse_orange, heat: 0.64, y: 0.016 });
    groundRing({ center: c, r1: radius * 1.28, dur: 0.68, width: 0.44, col: C.crimson_core, heat: 0.48, delay: 0.045, y: 0.019 });
    groundRing({ center: c, r1: radius * 1.72, dur: 0.78, width: 0.44, delay: 0.03, y: 0.014, dark: true });

    // Layer 4: Concept-Art Shattered Hexagonal Magma Caldera + Perimeter Shock-Trench Network
    light({ pos: V(c.x, 0.44, c.z), color: C.eclipse_orange, intensity: perfect ? 3.2 : 2.6, dist: 4.4, dur: 0.85, atk: 0.02 });
    const mc = moltenCracks({ center: c, radius: radius * 1.96, dur: 2.2, hold: perfect ? 2.0 : 0.48 });

    // Layer 5: 12 Upheaved Tilted Basalt Crater Slabs ringing ground zero (signature concept-art silhouette!)
    craterSlabs({ center: c, radius, dur: 2.1 });

    // Layer 6: Charred Volcanic Shattered Boulders + Anti-Gravity Hovering Basalt Shards
    const nr = perfect ? 26 : 20;
    for (let k = 0; k < nr; k++) {
      const a = (k / nr) * TAU + rnd(-0.28, 0.28), d = V(Math.sin(a), 0, Math.cos(a));
      rock(V(c.x, 0.03, c.z).addScaledVector(d, rnd(0.12, 0.54)), d.multiplyScalar(rnd(0.9, 2.5)).add(V(0, rnd(2.2, 4.7), 0)), k < 6 ? rnd(0.08, 0.115) : rnd(0.04, 0.072));
    }
    for (let k = 0; k < (perfect ? 48 : 38); k++) {
      const a = rnd(0, TAU), d = V(Math.sin(a), 0, Math.cos(a)), rr = rnd(0.45, 2.2);
      pebble(V(c.x, 0.04, c.z).addScaledVector(d, rr), d.clone().multiplyScalar(rnd(0.3, 1.05)).add(V(0, rnd(2.1, 4.3), 0)), rnd(0.02, 0.052), rnd(0.26, 1.85) * (1.15 - rr * 0.2), rnd(1.5, 2.5));
    }

    // Layer 7: Multi-Tier Volcanic Sparks (vertical inferno fountain + radial ground-skimming jets + floating ash embers)
    for (let k = 0; k < (perfect ? 48 : 36); k++) {
      const a = rnd(0, TAU), s = rnd(0.08, 0.44);
      ember(V(c.x, rnd(0.04, 0.58), c.z), V(Math.sin(a) * s, rnd(3.2, 7.0), Math.cos(a) * s), { life: rnd(0.38, 0.78), size: rnd(0.008, 0.013), heat: rnd(0.8, 1), g: 4.0, drag: 1.1 });
    }
    for (let k = 0; k < (perfect ? 96 : 74); k++) {
      const a = rnd(0, TAU), s = rnd(0.55, 2.25);
      ember(V(c.x, 0.05, c.z).addScaledVector(V(Math.sin(a), 0, Math.cos(a)), rnd(0, 0.55)), V(Math.sin(a) * s, rnd(1.4, 3.9), Math.cos(a) * s), { life: rnd(0.95, 1.95), size: rnd(0.008, 0.015), heat: rnd(0.55, 0.96), g: 1.65, drag: 1.32 });
    }
    for (let k = 0; k < 62; k++) {
      const a = rnd(0, TAU), s = rnd(1.9, 4.6);
      ember(V(c.x, 0.03, c.z), V(Math.sin(a) * s, rnd(0.3, 1.5), Math.cos(a) * s), { life: rnd(0.32, 0.65), size: rnd(0.01, 0.015), heat: rnd(0.68, 0.96), g: 5.8, drag: 1.45 });
    }

    // Layer 8: Billowing Fire-Lit Volcanic Ash Column & Blast Smoke Ring
    for (let k = 0; k < 28; k++) {
      const a = rnd(0, TAU), d = V(Math.sin(a), 0, Math.cos(a));
      const rising = k < 10;
      puff(
        V(c.x, rising ? 0.24 : 0.09, c.z).addScaledVector(d, rising ? rnd(0, 0.26) : rnd(0.18, 0.56)),
        rising ? V(rnd(-0.3, 0.3), rnd(1.3, 2.4), rnd(-0.3, 0.3)) : d.multiplyScalar(rnd(1.0, 2.3)).add(V(0, rnd(0.25, 0.85), 0)),
        { life: rnd(1.2, 2.0), size: rnd(0.44, 0.82), col: C.shadow_void, alpha: 0.78, drag: 1.55, glow: k < 15 ? 0.66 : 0.16, rise: rising ? 0.5 : 0.12 }
      );
    }
    return mc;
  };

  // ================================================================== IV · NHẬT THỰC ĐOẠN HỒN (Boss-Ultimate Multi-Phase Eclipse)
  let eclipseFx = null;
  const _back = V(), _ex = V(), _ey = V(), _tmpP = V(), _tmpV = V();

  api.eclipseCompress = ({ pos, dur, radius = 0.82 }) => {
    const grp = new THREE.Group(); grp.position.set(pos.x, 0.45, pos.z);

    // Layer 1: Pitch-black Singularity Core (depthWrite + renderOrder 7 so it ALWAYS stays pure obsidian black!)
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(1, 56, 36), mat(VOIDSPHERE_FRAG, {}, { blend: 'normal', side: THREE.FrontSide, transparent: false }));
    sphere.renderOrder = 7; grp.add(sphere);
    const SU = { uA: { value: 0 }, uRim: { value: 1.0 } };
    const shell = new THREE.Mesh(new THREE.SphereGeometry(1.022, 56, 36), mat(SHELL_FRAG, SU, { side: THREE.FrontSide, vert: RIM_VERT }));
    shell.renderOrder = 8; grp.add(shell);

    // Layer 2: Seamless Swirling Solar Corona + Diamond-Ring Limb Flare
    const CU = { uA: { value: 0 }, uR: { value: 0.52 }, uBurst: { value: 0 } };
    const corona = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat(CORONA_FRAG, CU));
    corona.renderOrder = 8; grp.add(corona);

    // Layer 3: Tilted 3D Relativistic Accretion Halo orbiting cleanly outside the black sun!
    const AU = { uA: { value: 0 }, uSeed: { value: rnd(0, 30) } };
    const accretion = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat(ACCRETION_FRAG, AU));
    accretion.renderOrder = 7; grp.add(accretion);

    // Layer 4: Sculpted Eclipse God-Rays strictly behind & outside the black void!
    const GU = { uA: { value: 0 }, uR: { value: 0.36 }, uSeed: { value: rnd(0, 30) } };
    const godRays = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat(GODRAYS_FRAG, GU));
    godRays.renderOrder = 6; grp.add(godRays);

    // Subtle warm golden solar bounce on the wet basalt beneath the black sun (never washes out floor!)
    const BU = { uA: { value: 0 } };
    const bounce = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat(`uniform float uA; void main(){ vec2 p = vUv * 2.0 - 1.0;
      float g = exp(-dot(p * vec2(1.0, 1.55), p * vec2(1.0, 1.55)) * 3.0);
      vec3 col = mix(cOrange * 0.65, cGold * 0.85, g) * g * 0.38;
      gl_FragColor = vec4(col * uA, 1.0); }`, BU, { polygonOffset: true }));
    bounce.rotation.x = -Math.PI / 2; bounce.renderOrder = 4; scene.add(bounce);

    // Layer 5: Floor Ritual Eclipse Seal Ring + Contracting Crimson Ring
    const SLU = { uA: { value: 0 }, uR: { value: 0.88 } };
    const seal = new THREE.Mesh(new THREE.PlaneGeometry(radius * 3.8, radius * 3.8), mat(SEAL_FRAG, SLU, { polygonOffset: true }));
    seal.rotation.x = -Math.PI / 2; seal.position.set(pos.x, 0.017, pos.z); seal.renderOrder = 4;
    spawn(seal, dur + 0.22, (u, t) => {
      SLU.uR.value = 0.92 - 0.22 * easeOut(t / dur, 1.6);
      SLU.uA.value = smooth01(t / 0.07) * (1 - smooth01((u - 0.78) / 0.22)) * 0.95;
    });
    groundRing({ center: V(pos.x, 0, pos.z), r1: radius * 1.75, dur: dur + 0.25, width: 0.34, col: C.crimson_core, heat: 0.38 });

    // Layer 6: 8 Curved 3D Siphon Energy Tendrils draining energy from the arena floor into the black sun horizon
    const tendrilGrp = new THREE.Group();
    const tendrilUs = [];
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU + rnd(-0.16, 0.16);
      const rOut = radius * rnd(1.55, 2.05);
      const p0 = V(pos.x + Math.cos(a) * rOut, 0.03, pos.z + Math.sin(a) * rOut);
      const p1 = V(pos.x + Math.cos(a) * radius * 0.38, radius * 0.82, pos.z + Math.sin(a) * radius * 0.38);
      const ctrl = V(pos.x + Math.cos(a + 0.58) * rOut * 0.62, radius * rnd(0.52, 1.15), pos.z + Math.sin(a + 0.58) * rOut * 0.62);
      const TU = { uA: { value: 0 }, uSeed: { value: rnd(0, 20) } };
      const tm = new THREE.Mesh(siphonTendrilGeo(p0, p1, ctrl, rnd(0.075, 0.115)), mat(SIPHON_FRAG, TU));
      tm.renderOrder = 7; tendrilGrp.add(tm);
      tendrilUs.push(TU);
    }
    spawn(tendrilGrp, dur + 0.1, (u, t) => {
      const a = smooth01(t / 0.08) * (1 - smooth01((u - 0.82) / 0.18));
      for (const tu of tendrilUs) tu.uA.value = a;
    });

    // Layer 6b: Anti-gravity basalt chunks levitating around the singularity during compression
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * TAU + rnd(-0.2, 0.2), rr = radius * rnd(0.95, 1.65);
      pebble(V(pos.x + Math.cos(a) * rr, 0.05, pos.z + Math.sin(a) * rr),
        V(-Math.sin(a) * rnd(0.4, 0.9), rnd(0.9, 1.8), Math.cos(a) * rnd(0.4, 0.9)),
        rnd(0.024, 0.052), rnd(0.35, 1.45), dur + 0.15);
    }

    const att = V(pos.x, 0.45, pos.z);
    const E = { grp, SU, CU, AU, GU, sphere, shell, corona, accretion, godRays, radius, att, detonated: false };
    eclipseFx = E;
    light({ pos: V(pos.x, 0.55, pos.z), color: C.eclipse_gold_hot, intensity: 4.5, dist: 3.4, dur: dur + 0.1, atk: dur * 0.75 });

    spawn(grp, dur + 2.0, (u, t) => {
      const qc = camQ();
      corona.quaternion.copy(qc);
      godRays.quaternion.copy(qc);
      accretion.quaternion.copy(qc);
      accretion.rotateX(1.18);
      accretion.rotateY(0.28);
      accretion.rotateZ(simT * 0.9);
      _back.set(0, 0, -1).applyQuaternion(qc).setY(0);
      if (_back.lengthSq() < 1e-4) _back.set(0, 0, 1);
      _back.normalize();
      const rr = sphere.scale.x;
      grp.position.set(pos.x, 0, pos.z).addScaledVector(_back, 0.34 + rr * 0.96).setY(rr * 1.0 + 0.04);
      bounce.position.set(grp.position.x, 0.015, grp.position.z).addScaledVector(_back, -rr * 0.68);
      bounce.rotation.z = Math.atan2(_back.x, _back.z);
      bounce.scale.set(rr * 4.5, rr * 3.5, 1);
      BU.uA.value = E.grp.visible ? CU.uA.value * (0.45 + 0.55 * CU.uBurst.value) : 0;
      if (u >= 1) { scene.remove(bounce); bounce.geometry.dispose(); bounce.material.dispose(); }

      if (rr > 0.2 && CU.uA.value > 0.25 && E.grp.visible) {
        _ex.set(1, 0, 0).applyQuaternion(qc);
        _ey.set(0, 1, 0).applyQuaternion(qc);
        for (let k = 0; k < 5; k++) {
          const th = rnd(0, TAU), cs = Math.cos(th), sn = Math.sin(th);
          _tmpP.copy(grp.position).addScaledVector(_ex, cs * rr * 1.03).addScaledVector(_ey, sn * rr * 1.03);
          _tmpV.copy(_ex).multiplyScalar(-sn).addScaledVector(_ey, cs).multiplyScalar(rnd(1.5, 2.8))
            .addScaledVector(_ex, cs * 0.68).addScaledVector(_ey, sn * 0.68);
          ember(_tmpP, _tmpV, { life: rnd(0.24, 0.52), size: rnd(0.006, 0.011), heat: rnd(0.72, 1.0), g: 0.45, drag: 1.5 });
        }
      }
      if (E.detonated) return;
      const r = radius * easeOut(t / dur, 2);
      sphere.scale.setScalar(Math.max(0.001, r));
      shell.scale.setScalar(Math.max(0.001, r));
      SU.uA.value = Math.min(1, t / (dur * 0.55));
      corona.scale.setScalar(Math.max(0.001, 2 * r / 0.52));
      CU.uA.value = Math.min(1, t / (dur * 0.85));
      accretion.scale.setScalar(Math.max(0.001, r * 3.6));
      AU.uA.value = Math.min(1, t / (dur * 0.72)) * 0.85;
      godRays.scale.setScalar(Math.max(0.001, r * 4.8));
      GU.uA.value = Math.min(1, t / dur) * 0.22;

      for (let k = 0; k < 6; k++) {
        const a = rnd(0, TAU), b = rnd(-0.5, 0.85), rd = Math.max(r, 0.35) * rnd(1.8, 3.0);
        _tmpP.set(att.x + Math.cos(a) * Math.cos(b) * rd, att.y + Math.sin(b) * rd, att.z + Math.sin(a) * Math.cos(b) * rd);
        _tmpV.subVectors(att, _tmpP).multiplyScalar(rnd(2.5, 3.8));
        ember(_tmpP, _tmpV, { life: rnd(0.24, 0.44), size: rnd(0.009, 0.015), heat: rnd(0.75, 1), g: 0, drag: 0, att, swirl: 4.0, pull: 7.8 });
      }
      if (Math.random() < 0.76) {
        const a = rnd(0, TAU), d = V(Math.sin(a), 0, Math.cos(a));
        darkSmoke(V(pos.x, 0.05, pos.z).addScaledVector(d, Math.max(r, 0.3) * rnd(0.85, 1.28)), V(Math.cos(a), 0, -Math.sin(a)).multiplyScalar(1.55), {
          size: rnd(0.32, 0.54), alpha: 0.88, att, swirl: 4.6, rise: 0.06
        });
      }
    });
    return eclipseFx;
  };

  api.eclipseDetonate = ({ pos, radius, perfect, totality }) => {
    const c = V(pos.x, 0, pos.z), sc = perfect ? 1.15 : 1;
    if (eclipseFx) {
      const E = eclipseFx; eclipseFx = null; E.detonated = true;
      spawn(new THREE.Group(), 1.65, (u, t) => {
        const c2 = clamp((t - 1.25) / 0.35, 0, 1), k = Math.max(0.001, E.radius * (1 - easeOut(c2, 2.2)));
        E.sphere.scale.setScalar(k); E.shell.scale.setScalar(k);
        E.SU.uA.value = (1 - c2) * 0.94; E.SU.uRim.value = 0.9 * (1 - c2);
        E.CU.uBurst.value = Math.min(1, t / 0.32); E.CU.uR.value = 0.52;
        E.CU.uA.value = (1 - c2) * (0.98 - 0.16 * Math.min(1, t / 0.35));
        E.accretion.scale.setScalar(Math.max(0.001, k * (3.95 + 0.75 * easeOut(t / 0.35, 2.4))));
        E.AU.uA.value = (1 - c2) * (totality ? 0.68 : 0.56);
        E.godRays.scale.setScalar(Math.max(0.001, k * (5.6 + 1.2 * easeOut(t / 0.4, 2))));
        E.GU.uA.value = (1 - c2) * smooth01(t / 0.06) * (1 - smooth01((u - 0.45) / 0.55)) * (totality ? 0.74 : 0.52);
        if (u >= 1) E.grp.visible = false;
      });
    }

    light({ pos: V(c.x, 0.65, c.z), color: C.eclipse_gold_hot, intensity: totality ? 3.2 : 2.6, dist: 5.0, dur: 1.05, atk: 0.015 });
    impactStar(V(c.x, 0.42, c.z), { size: totality ? 0.64 : 0.50, dur: 0.12, col: C.eclipse_gold_hot });

    // Layer 1 + 2: Pitch-Black Abyssal Floor Domain + Blazing Solar-Gold Corona Ring + Outer Crimson Resonance Ring
    {
      const ringSize = radius * 3.15 * sc;
      const DU = { uR: { value: 0.32 }, uA: { value: 1 } };
      const darkFloor = new THREE.Mesh(new THREE.PlaneGeometry(ringSize, ringSize), mat(ECLIPSE_DARK_FRAG, DU, { blend: 'normal', polygonOffset: true }));
      darkFloor.rotation.x = -Math.PI / 2; darkFloor.position.set(c.x, 0.012, c.z); darkFloor.renderOrder = 3;
      spawn(darkFloor, 1.6, (u, t) => {
        DU.uR.value = 0.15 + 0.32 * easeOut(t / 0.24, 2.5);
        DU.uA.value = smooth01(t / 0.06) * (1 - smooth01((u - 0.55) / 0.45));
      });

      const RU = { uR: { value: 0.14 }, uA: { value: 1 }, uSeed: { value: rnd(0, 40) } };
      const ringMesh = new THREE.Mesh(new THREE.PlaneGeometry(ringSize, ringSize), mat(ECLIPSE_RING_FRAG, RU, { polygonOffset: true }));
      ringMesh.rotation.x = -Math.PI / 2; ringMesh.position.set(c.x, 0.022, c.z); ringMesh.renderOrder = 6;
      spawn(ringMesh, totality ? 1.6 : 1.25, (u, t) => {
        RU.uR.value = 0.15 + 0.32 * easeOut(t / 0.26, 2.8) + 0.03 * u;
        RU.uA.value = smooth01(t / 0.04) * (1 - smooth01((u - 0.45) / 0.55)) * (totality ? 1.06 : 0.92);
      });

      // Layer 2b: 3D Vertical Ring of Solar Fire Flames rising around the golden corona perimeter (matches concept art!)
      const wallR = ringSize * 0.235;
      const wallGeo = new THREE.CylinderGeometry(wallR * 1.06, wallR * 0.95, 0.46, 64, 6, true);
      wallGeo.translate(0, 0.22, 0);
      const WU = { uA: { value: 0 }, uSeed: { value: rnd(0, 40) } };
      const wallMesh = new THREE.Mesh(wallGeo, mat(FLAME_CROWN_FRAG, WU));
      wallMesh.position.set(c.x, 0.02, c.z); wallMesh.renderOrder = 7;
      spawn(wallMesh, totality ? 1.45 : 1.15, (u, t) => {
        const expd = 0.42 + 0.64 * easeOut(t / 0.26, 2.6) + 0.06 * u;
        wallMesh.scale.set(expd, 0.35 + 0.85 * easeOut(t / 0.18, 2.2) * (1 - 0.30 * u), expd);
        wallMesh.rotation.y = u * 0.45;
        WU.uA.value = smooth01(t / 0.04) * (1 - smooth01((u - 0.38) / 0.62)) * (totality ? 0.40 : 0.32);
      });
    }

    // Secondary fiery shockwave + outer dark-ash ring
    groundRing({ center: c, r1: radius * 1.5 * sc, dur: 0.56, width: 0.32, col: C.eclipse_orange, heat: 0.42, delay: 0.015, y: 0.017 });
    groundRing({ center: c, r1: radius * 1.82 * sc, dur: 0.72, width: 0.38, delay: 0.04, y: 0.014, dark: true });

    const DUST_SOOT = new THREE.Color(0.11, 0.075, 0.065);
    const N = totality ? 60 : 44;
    for (let k = 0; k < N; k++) {
      const a = (k / N) * TAU + rnd(-0.08, 0.08), dir = V(Math.cos(a), 0, Math.sin(a)), r0 = radius * rnd(0.38, 0.68);
      puff(c.clone().addScaledVector(dir, r0).setY(rnd(0.04, 0.12)), dir.multiplyScalar(rnd(2.6, 4.0)).setY(rnd(0.16, 0.52)), {
        life: rnd(1.0, 1.7), size: rnd(0.5, 0.88), col: DUST_SOOT, alpha: rnd(0.34, 0.48), drag: 3.0, glow: rnd(0.2, 0.34), rise: 0.05
      });
    }
    moltenCracks({ center: c, radius: totality ? radius * 1.15 : radius * 0.85, dur: 2.5, hold: 0.75 });

    // Central molten abyssal ground fissure tearing toward camera
    {
      const toCam = cam ? V(cam.position.x - c.x, 0, cam.position.z - c.z) : V(0, 0, 1);
      if (toCam.lengthSq() < 1e-4) toCam.set(0, 0, 1);
      toCam.normalize();
      const a0 = 0.28, cx = toCam.x * Math.cos(a0) - toCam.z * Math.sin(a0), cz = toCam.x * Math.sin(a0) + toCam.z * Math.cos(a0);
      toCam.set(cx, 0, cz);
      const side = V(-toCam.z, 0, toCam.x);
      const ang = Math.atan2(toCam.z, toCam.x), L = radius * 1.9, W = 0.64;
      const tipP = c.clone().addScaledVector(toCam, 0.2).addScaledVector(side, 0.16);
      const mid = tipP.clone().addScaledVector(toCam, L * 0.45);
      const U = { uDraw: { value: 0 }, uA: { value: 1 }, uSeed: { value: rnd(0, 40) } };
      const m = new THREE.Mesh(new THREE.PlaneGeometry(L, W), mat(FISSURE_FRAG, U, { polygonOffset: true }));
      m.rotation.set(-Math.PI / 2, 0, -ang); m.position.copy(mid).setY(0.032); m.renderOrder = 8;
      spawn(m, 2.0, (u, t) => {
        U.uDraw.value = easeOut(t / 0.12, 2) * 1.02;
        U.uA.value = 1.05 * (t < 0.3 ? 1 : Math.max(0, 1 - (t - 0.3) / 1.7) ** 1.3) * (0.92 + 0.08 * Math.sin(t * 37));
      });
      const GU = { uDraw: U.uDraw, uA: { value: 1 } };
      const gm = new THREE.Mesh(new THREE.PlaneGeometry(L * 1.03, W * 0.65), mat(GASH_FRAG, GU, { blend: 'normal', polygonOffset: true }));
      gm.rotation.copy(m.rotation); gm.position.copy(mid).setY(0.02); gm.renderOrder = 3;
      spawn(gm, 2.6, (u, t) => { GU.uA.value = t < 1.2 ? 1 : Math.max(0, 1 - (t - 1.2) / 1.4); });
      for (let j = 0; j < 28; j++) setTimeoutGame(rnd(0, 0.5), () => {
        const p = tipP.clone().addScaledVector(toCam, rnd(0.0, L * 0.8)).setY(0.04);
        ember(p, V(rnd(-0.3, 0.3), rnd(0.7, 2.0), rnd(-0.3, 0.3)), { life: rnd(0.5, 1.05), size: rnd(0.007, 0.012), heat: rnd(0.68, 0.98), g: 2, drag: 1.4 });
      });
      lightShaft({ pos: tipP, h: 0.62, w: 0.34, dur: 1.0 });
    }

    // Zero-gravity levitating basalt fragments + explosive ember storm
    for (let k = 0; k < 200; k++) {
      const a = rnd(0, TAU), b = rnd(0.05, 0.92), s = rnd(2.2, 7.0);
      ember(V(c.x, 0.42, c.z), V(Math.cos(a) * Math.cos(b) * s, Math.sin(b) * s, Math.sin(a) * Math.cos(b) * s), {
        life: rnd(0.52, 1.45), size: rnd(0.01, 0.018), heat: rnd(0.72, 1), g: 3.0, drag: 1.08
      });
    }
    for (let k = 0; k < 28; k++) {
      const a = rnd(0, TAU), d = V(Math.sin(a), 0, Math.cos(a));
      puff(V(c.x, 0.1, c.z).addScaledVector(d, 0.44), d.multiplyScalar(rnd(2.1, 3.9)).add(V(0, 0.24, 0)), {
        life: rnd(1.0, 1.8), size: rnd(0.52, 0.88), col: C.shadow_void, alpha: 0.8, drag: 2.35, glow: 0.16
      });
    }
    for (let k = 0; k < 14; k++) {
      const a = rnd(0, TAU), d = V(Math.sin(a), 0, Math.cos(a));
      rock(V(c.x, 0.03, c.z).addScaledVector(d, rnd(0.24, 0.62)), d.multiplyScalar(rnd(1.3, 2.9)).add(V(0, rnd(2.0, 3.6), 0)), rnd(0.048, 0.088));
    }
    for (let k = 0; k < (totality ? 32 : 20); k++) {
      const a = rnd(0, TAU), d = V(Math.sin(a), 0, Math.cos(a)), rr = rnd(radius * 0.55, radius * 1.35);
      pebble(V(c.x, 0.05, c.z).addScaledVector(d, rr), d.clone().multiplyScalar(rnd(0.2, 0.8)).add(V(0, rnd(1.4, 3.2), 0)), rnd(0.022, 0.048), rnd(0.32, 1.65), rnd(1.3, 2.2));
    }

    if (totality) api.totalityBeams({ center: c, reach: radius * 2.25, n: 14 });
  };

  // Dual-Tier Totality Execution Slash Cage:
  //   - 14 Ground-Level Tangential/Radial Reality-Slicing Cuts (deep crimson blades backed by pitch-black void trenches)
  //   - 6 Aerial 3D Dimensional Rifts flanking the left & right flanks of the black sun (clean of the black core!)
  api.totalityBeams = ({ center, reach, n = 14 }) => {
    const ringOff = reach * 0.22;
    for (let k = 0; k < n; k++) {
      const delay = 0.016 + k * 0.014 + rnd(0, 0.008);
      setTimeoutGame(delay, () => {
        const ang = (k / n) * Math.PI + rnd(-0.05, 0.05);
        const dir = V(Math.cos(ang), 0, Math.sin(ang)), nrm = V(-dir.z, 0, dir.x);
        const sideSign = (k % 2 === 0 ? 1 : -1);
        const off = sideSign * ringOff * rnd(0.88, 1.30);
        const mid = center.clone().addScaledVector(nrm, off);
        const L = reach * rnd(1.55, 1.92), W = rnd(0.14, 0.22), flip = Math.random() < 0.5;

        const U = { uDraw: { value: 0 }, uA: { value: 1 } };
        const m = new THREE.Mesh(new THREE.PlaneGeometry(L, W), mat(BLADE_FRAG, U, { polygonOffset: true }));
        m.rotation.set(-Math.PI / 2, 0, -ang);
        m.position.copy(mid).setY(0.034 + k * 0.0012);
        m.renderOrder = 8;
        if (flip) m.scale.x = -1;
        spawn(m, 0.98, (u, t) => {
          U.uDraw.value = easeOut(t / 0.062, 2.2) * 1.02;
          U.uA.value = t < 0.16 ? 1.0 : Math.max(0, 1 - (t - 0.16) / 0.82) ** 1.45;
        });

        const GU = { uDraw: U.uDraw, uA: { value: 1 } };
        const gm = new THREE.Mesh(new THREE.PlaneGeometry(L * 1.04, W * 2.25), mat(GASH_FRAG, GU, { blend: 'normal', polygonOffset: true }));
        gm.rotation.copy(m.rotation); gm.position.copy(mid).setY(0.02); gm.renderOrder = 3;
        if (flip) gm.scale.x = -1;
        spawn(gm, 1.65, (u, t) => { GU.uA.value = t < 0.65 ? 1 : Math.max(0, 1 - (t - 0.65) / 1.0); });

        // 6 Aerial 3D Dimensional Cuts flanking the left & right horizon of the black eclipse
        if (k % 2 === 0) {
          const U2 = { uDraw: U.uDraw, uA: { value: 0.88 } };
          const m2 = new THREE.Mesh(new THREE.PlaneGeometry(L * 0.72, W * 1.25), mat(BLADE_FRAG, U2));
          m2.rotation.set(rnd(-0.42, 0.42), -ang, rnd(-0.38, 0.38));
          m2.position.copy(center).addScaledVector(nrm, sideSign * ringOff * rnd(1.35, 1.85)).setY(rnd(0.45, 1.15));
          m2.renderOrder = 8;
          if (flip) m2.scale.x = -1;
          spawn(m2, 0.62, (u, t) => { U2.uA.value = t < 0.12 ? 0.88 : Math.max(0, 1 - (t - 0.12) / 0.5) ** 1.8; });

          const GU2 = { uDraw: U.uDraw, uA: { value: 0.9 } };
          const gm2 = new THREE.Mesh(new THREE.PlaneGeometry(L * 0.75, W * 2.1), mat(GASH_FRAG, GU2, { blend: 'normal' }));
          gm2.rotation.copy(m2.rotation); gm2.position.copy(m2.position); gm2.renderOrder = 7;
          if (flip) gm2.scale.x = -1;
          spawn(gm2, 0.72, (u, t) => { GU2.uA.value = t < 0.16 ? 0.86 : Math.max(0, 1 - (t - 0.16) / 0.56); });
        }

        for (let j = 0; j < 11; j++) {
          const s = rnd(-0.46, 0.46) * L, p = mid.clone().addScaledVector(dir, s).setY(0.05);
          ember(p, nrm.clone().multiplyScalar(rnd(-1.7, 1.7)).add(V(0, rnd(0.9, 2.6), 0)), {
            life: rnd(0.32, 0.76), size: rnd(0.009, 0.015), heat: 1, g: 5, drag: 1.2
          });
        }
        if (k % 2 === 0) {
          const s = rnd(-0.3, 0.3) * L, p = mid.clone().addScaledVector(dir, s).setY(0.04);
          rock(p, nrm.clone().multiplyScalar(rnd(-1.2, 1.2)).add(V(0, rnd(1.4, 2.8), 0)), rnd(0.032, 0.058));
        }
      });
    }
  };

  // ------------------------------------------------------------------ hits, dust & mark detonation
  api.dust = (p, v, { n = 1, spread = 0.4, life = [0.5, 1.1], heat = [0.28, 0.48], size = [0.007, 0.012] } = {}) => {
    for (let k = 0; k < n; k++) ember(p, V(v.x + rnd(-spread, spread), v.y + rnd(-spread * 0.5, spread), v.z + rnd(-spread, spread)), {
      life: rnd(life[0], life[1]), size: rnd(size[0], size[1]), heat: rnd(heat[0], heat[1]), g: rnd(-0.3, 0.4), drag: 2.2, alpha: 1
    });
  };

  api.hitSpark = ({ p, dir, strength = 1 }) => {
    impactStar(p, { size: 0.36 * strength, dur: 0.14, col: strength > 1.2 ? C.eclipse_gold_hot : C.eclipse_orange });
    const n = Math.round(28 * strength);
    for (let k = 0; k < n; k++) {
      const s = rnd(1.8, 4.8) * strength;
      const d = dir.clone().multiplyScalar(s).add(V(rnd(-1.7, 1.7), rnd(-0.2, 2.0), rnd(-1.7, 1.7)));
      ember(p, d, { life: rnd(0.22, 0.56), size: rnd(0.009, 0.016), heat: rnd(0.82, 1), g: 5.8, drag: 1.55 });
    }
    darkSmoke(p.clone(), dir.clone().multiplyScalar(0.65), { size: 0.24 * strength, life: 0.65, alpha: 0.6, glow: 0.32 });
  };

  api.markBurst = ({ p, stacks }) => {
    impactStar(p, { size: 0.46 + stacks * 0.14, dur: 0.22, col: C.eclipse_gold_hot });
    groundRing({ center: V(p.x, 0, p.z), r1: 0.48 + stacks * 0.24, dur: 0.36, width: 0.18, col: C.eclipse_gold_hot, heat: 0.8, y: 0.025 });
    for (let k = 0; k < 16 + stacks * 14; k++) {
      const a = rnd(0, TAU), s = rnd(1.2, 3.2) * (0.75 + stacks * 0.22);
      ember(V(p.x, p.y, p.z), V(Math.cos(a) * s, rnd(0.3, 2.0), Math.sin(a) * s), {
        life: rnd(0.32, 0.74), size: rnd(0.01, 0.016), heat: 1, g: 3.8, drag: 1.25
      });
    }
    light({ pos: p.clone(), color: C.eclipse_gold_hot, intensity: 3.5 + stacks * 1.8, dist: 2.6, dur: 0.38 });
  };

  api.ember = ember; api.puff = puff; api.light = light; api.darkSmoke = darkSmoke;
  api.noiseTexture = NOISE_TEX.value;

  const timers = [];
  function setTimeoutGame(delay, fn) { if (delay <= 0) fn(); else timers.push({ t: simT + delay, fn }); }
  api.later = setTimeoutGame;
  api.setCamera = (c) => { cam = c; };
  api.update = (dt) => {
    simT += dt; T.value = simT;
    for (let i = timers.length - 1; i >= 0; i--) {
      if (simT >= timers[i].t) { const f = timers[i].fn; timers.splice(i, 1); f(); }
    }
    for (let i = live.length - 1; i >= 0; i--) {
      const e = live[i]; e.t += dt; const u = Math.min(1, e.t / e.dur);
      e.update(u, e.t, dt);
      if (u >= 1) {
        scene.remove(e.obj);
        e.obj.traverse(o => {
          if (o.geometry && o.geometry !== slabGeo) o.geometry.dispose();
          if (o.material && o.material !== emMat && o.material !== smMat && o.material !== slabMat) o.material.dispose?.();
        });
        live.splice(i, 1);
      }
    }
    updateEmbers(dt); updateSmoke(dt); updateRocks(dt); updatePebbles(dt); updateLights(dt);
  };
  return api;
}
