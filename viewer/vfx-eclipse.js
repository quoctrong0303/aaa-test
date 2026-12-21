// Eclipse Executioner VFX: the four skills of docs/executioner-vfx. Procedural meshes, GLSL
// ShaderMaterials and textures painted at load time on canvases (CanvasTexture): nothing is
// downloaded. Every effect runs on the game clock handed to update(dt): slow motion, hitstop and pause
// stretch shader time, particle physics, lights and fades alike.
//
// Layering follows the concept sheets. Each effect is a stack of:
//   - an additive HDR layer (white-gold leading edge at 2.5-4x, crimson body below 1x), which is all the
//     selective bloom in play.js sees, so only the hot cores glow and the character stays crisp;
//   - a normal-blended dark layer (void smoke #120A0E, scorch), so the fire reads against the dark hex
//     floor by contrast, not by washing the frame out;
//   - a short-lived orange point light from a fixed pool (no light count changes, no shader recompiles),
//     so the floor and the body pick up the fire.
// Colours come from skills_config.json's palette.
import * as THREE from 'three';

const TAU = Math.PI * 2;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth01 = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const easeOut = (x, p = 3) => 1 - Math.pow(1 - clamp(x, 0, 1), p);
const rnd = (a, b) => a + Math.random() * (b - a);

// ------------------------------------------------------------------ canvas textures
// A tileable noise texture, painted once: R = 4-octave fbm, G = one-octave value noise, B = a second fbm
// with another seed. One texture fetch replaces ~16 hash evaluations per fbm call in the shaders, which
// is what keeps full-screen fire affordable on a phone GPU. Periodic lattice -> seamless repeat.
function noiseCanvasTexture(N = 256) {
  const lattice = (cells, seed) => { const g = new Float32Array(cells * cells); let s = seed;
    for (let i = 0; i < g.length; i++) { s = (s * 1664525 + 1013904223) >>> 0; g[i] = s / 4294967296; } return g; };
  const value = (g, cells, x, y) => { // x, y in lattice units, periodic
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const at = (i, j) => g[((j % cells + cells) % cells) * cells + ((i % cells + cells) % cells)];
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy; };
  const oct = [8, 16, 32, 64];
  const A = oct.map((c, k) => lattice(c, 1013 + k * 7919)), B = oct.map((c, k) => lattice(c, 4271 + k * 104729));
  const cv = document.createElement('canvas'); cv.width = cv.height = N;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let fa = 0, fb = 0, amp = 0.5;
    for (let k = 0; k < 4; k++) { const c = oct[k], u = x / N * c, v = y / N * c; fa += amp * value(A[k], c, u, v); fb += amp * value(B[k], c, u, v); amp *= 0.5; }
    const i = (y * N + x) * 4;
    img.data[i] = Math.round(fa / 0.9375 * 255); img.data[i + 1] = Math.round(value(A[0], 8, x / N * 8, y / N * 8) * 255); img.data[i + 2] = Math.round(fb / 0.9375 * 255); img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 2;
  return t;
}
// A 2x2 atlas of smoke billows: each cell a cluster of soft overlapping lobes (a cauliflower outline,
// not a disc), alpha only. The shader adds churn and lighting on top.
function puffCanvasTexture(N = 256) {
  const cv = document.createElement('canvas'); cv.width = cv.height = N; const ctx = cv.getContext('2d');
  let s = 97; const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const h = N / 2;
  for (let c = 0; c < 4; c++) {
    const ox = (c % 2) * h, oy = Math.floor(c / 2) * h;
    ctx.save(); ctx.beginPath(); ctx.rect(ox, oy, h, h); ctx.clip();
    const lobes = 9 + Math.floor(r() * 5);
    for (let k = 0; k < lobes; k++) {
      const a = r() * TAU, d = Math.sqrt(r()) * h * 0.2, rad = h * (0.13 + r() * 0.14);
      const x = ox + h / 2 + Math.cos(a) * d, y = oy + h / 2 + Math.sin(a) * d * 0.85 - h * 0.03;
      const gr = ctx.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, 'rgba(255,255,255,0.55)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.32)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gr; ctx.fillRect(ox, oy, h, h);
    }
    ctx.restore();
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.NoColorSpace;
  return t;
}

const NOISE = /* glsl */`
  uniform sampler2D uNoise;
  float fbm(vec2 p){ return texture2D(uNoise, p * 0.125).r; }
  float fbm2(vec2 p){ return texture2D(uNoise, p * 0.125).b; }
  float vn(vec2 p){ return texture2D(uNoise, p * 0.125).g; }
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
    const vec3 cVoid = vec3(${g3(new THREE.Color('#020102'))});
  `;
  const NOISE_TEX = { value: noiseCanvasTexture() }, PUFF_TEX = { value: puffCanvasTexture() };
  const T = { value: 0 }; // effect clock (game time)
  let simT = 0;
  const live = []; // { obj, t, dur, update(u, t, dt) }
  function spawn(obj, dur, update) { if (obj.parent !== scene) scene.add(obj); const e = { obj, t: 0, dur, update }; live.push(e); return e; }
  const mat = (frag, uniforms, { blend = 'add', side = THREE.DoubleSide, vert = null, depthTest = true, transparent = true } = {}) => new THREE.ShaderMaterial({
    uniforms: { uTime: T, uNoise: NOISE_TEX, ...uniforms }, transparent, depthWrite: !transparent, depthTest, side,
    blending: blend === 'add' ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: vert || `varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform float uTime; varying vec2 vUv; varying vec3 vW; ${NOISE} ${PAL} ${frag}`,
  });
  let cam = null;
  const camQ = () => cam ? cam.quaternion : new THREE.Quaternion();
  const camYaw = (p) => cam ? Math.atan2(cam.position.x - p.x, cam.position.z - p.z) : 0;

  // ------------------------------------------------------------------ dynamic light pool
  // Fire light on the floor: inverse-square point lights (decay 2, a few metres of reach), fast attack,
  // quadratic release, a little flicker. A fixed pool keeps the light count constant, so no material
  // ever recompiles mid-combo.
  const LP = 4;
  const lightPool = Array.from({ length: LP }, () => {
    const l = new THREE.PointLight(C.eclipse_orange, 0, 3, 2); l.position.set(0, -50, 0); scene.add(l);
    return { l, t: 1, dur: 1, i0: 0, atk: 0.03, follow: null };
  });
  function light({ pos, color = C.eclipse_orange, intensity = 6, dist = 3, dur = 0.4, atk = 0.03, follow = null }) {
    let s = lightPool[0];
    for (const L of lightPool) if (L.l.intensity < s.l.intensity) s = L;
    s.l.color.copy(color); s.l.distance = dist; s.l.position.copy(pos);
    Object.assign(s, { t: 0, dur, i0: intensity, atk, follow });
    return s;
  }
  function updateLights(dt) {
    for (const s of lightPool) {
      if (s.t >= s.dur) { s.l.intensity = 0; continue; }
      s.t += dt; const t = s.t;
      if (s.follow) s.follow(s.l.position, Math.min(1, t / s.dur));
      s.l.intensity = s.i0 * (t < s.atk ? t / s.atk : Math.max(0, 1 - (t - s.atk) / (s.dur - s.atk)) ** 2) * (0.88 + 0.12 * Math.sin(simT * 53 + s.dur * 7));
    }
  }

  // ------------------------------------------------------------------ particles
  // Embers: teardrop sparks. A round white-hot head with a tail tapering to a point behind it, the tail
  // being the distance travelled in ~45 ms (velocity-stretched: fast sparks streak, slow ones are beads).
  // Colour cools along life (white-hot -> gold -> molten orange -> crimson); gravity, drag, an optional
  // swirl attractor and a floor bounce.
  const EM = 1600;
  const emGeo = new THREE.InstancedBufferGeometry();
  emGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0]), 3)); emGeo.setIndex([0, 1, 2, 1, 3, 2]);
  const eP = new Float32Array(EM * 3), eV = new Float32Array(EM * 3), eA = new Float32Array(EM * 4); // life u, size, heat, alpha
  const dynA = (a, n) => { const t = new THREE.InstancedBufferAttribute(a, n); t.setUsage(THREE.DynamicDrawUsage); return t; };
  emGeo.setAttribute('iP', dynA(eP, 3)); emGeo.setAttribute('iV', dynA(eV, 3)); emGeo.setAttribute('iA', dynA(eA, 4)); emGeo.instanceCount = EM;
  const emMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute vec3 iP, iV; attribute vec4 iA; varying vec2 vQ; varying vec4 vA; varying float vR;
      void main(){ vA = iA; vQ = position.xy;
        vec4 c = viewMatrix * vec4(iP, 1.0); vec3 vv = (viewMatrix * vec4(iV, 0.0)).xyz;
        vec2 d = vv.xy; float sp = length(d); d = sp > 1e-4 ? d / sp : vec2(0.0, 1.0);
        float w = iA.y;                          // head radius
        float len = w * 1.5 + sp * 0.045;        // tail length
        vR = w / (len + w);
        vec2 side = vec2(-d.y, d.x);
        c.xy += side * position.x * 2.0 * w + d * (w - position.y * (len + w));
        gl_Position = projectionMatrix * c; }`,
    fragmentShader: `${PAL} varying vec2 vQ; varying vec4 vA; varying float vR;
      void main(){ float px = vQ.x * 2.0, s = vQ.y, a;
        if (s < vR) { float py = (vR - s) / vR; a = smoothstep(1.0, 0.35, length(vec2(px, py))); }
        else { float hw = 1.0 - (s - vR) / (1.0 - vR); a = smoothstep(0.0, 0.7, 1.0 - abs(px) / max(hw, 1e-3)) * pow(hw, 0.8); }
        float headGlow = exp(-max(s - vR, 0.0) * 6.0);
        a *= vA.w;
        float h = vA.z * (1.0 - vA.x);            // heat left
        vec3 col = h > 0.66 ? mix(cGold, cHot, (h - 0.66) / 0.34) : h > 0.33 ? mix(cOrange, cGold, (h - 0.33) / 0.33) : mix(cCrimson * 0.8, cOrange, h / 0.33);
        gl_FragColor = vec4(col * a * (0.5 + 3.2 * h * h) * (0.7 + 0.6 * headGlow), 1.0); }`,
  });
  const embers = new THREE.Mesh(emGeo, emMat); embers.frustumCulled = false; embers.renderOrder = 6; scene.add(embers);
  const em = Array.from({ length: EM }, () => ({ on: false, t: 0, life: 1, g: 0, drag: 0, att: null, swirl: 0, pull: 0 }));
  let emI = 0;
  function ember(p, v, { life = 0.6, size = 0.012, heat = 1, g = 4.5, drag = 0.6, att = null, swirl = 0, pull = 0, alpha = 1 } = {}) {
    const i = emI; emI = (emI + 1) % EM; const e = em[i];
    Object.assign(e, { on: true, t: 0, life, g, drag, att, swirl, pull });
    eP.set([p.x, p.y, p.z], i * 3); eV.set([v.x, v.y, v.z], i * 3); eA.set([0, size * 0.75, heat, alpha], i * 4);
  }
  function updateEmbers(dt) {
    for (let i = 0; i < EM; i++) {
      const e = em[i]; if (!e.on) continue;
      e.t += dt; const u = e.t / e.life;
      if (u >= 1) { e.on = false; eA[i * 4 + 3] = 0; continue; }
      const k = i * 3;
      let vx = eV[k], vy = eV[k + 1], vz = eV[k + 2];
      if (e.att) { // swirl attractor: inward pull plus tangential spin about the vertical axis through att
        const dx = eP[k] - e.att.x, dz = eP[k + 2] - e.att.z, r = Math.hypot(dx, dz) + 1e-4;
        vx += (-dx / r * e.pull - dz / r * e.swirl) * dt; vz += (-dz / r * e.pull + dx / r * e.swirl) * dt;
        vy += (e.att.y - eP[k + 1]) * 3 * dt;
      }
      vy -= e.g * dt; const f = Math.exp(-e.drag * dt); vx *= f; vy *= f; vz *= f;
      eP[k] += vx * dt; eP[k + 1] += vy * dt; eP[k + 2] += vz * dt;
      if (eP[k + 1] < 0.004 && vy < 0) { eP[k + 1] = 0.004; vy *= -0.35; vx *= 0.6; vz *= 0.6; }
      eV[k] = vx; eV[k + 1] = vy; eV[k + 2] = vz; eA[i * 4] = u;
      eA[i * 4 + 3] = (u < 0.06 ? u / 0.06 : 1) * (1 - u * u);
    }
    emGeo.attributes.iP.needsUpdate = emGeo.attributes.iV.needsUpdate = emGeo.attributes.iA.needsUpdate = true;
  }

  // Smoke: billowing normal-blended billboards. The outline is a lobed puff from the canvas atlas,
  // eroded by domain-warped noise that churns as it rises; a fake normal from the noise gradient lights
  // the top of each billow, and an optional under-glow tints the bottom with the fire below it.
  const SM = 320;
  const smGeo = new THREE.InstancedBufferGeometry();
  smGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0]), 3)); smGeo.setIndex([0, 1, 2, 1, 3, 2]);
  const sP = new Float32Array(SM * 3), sA = new Float32Array(SM * 4), sC = new Float32Array(SM * 4); // u, size, seed, alpha | colour, glow
  smGeo.setAttribute('iP', dynA(sP, 3)); smGeo.setAttribute('iA', dynA(sA, 4)); smGeo.setAttribute('iC', dynA(sC, 4)); smGeo.instanceCount = SM;
  const smMat = new THREE.ShaderMaterial({
    uniforms: { uTime: T, uNoise: NOISE_TEX, uPuff: PUFF_TEX }, transparent: true, depthWrite: false,
    vertexShader: `attribute vec3 iP; attribute vec4 iA, iC; varying vec2 vQ; varying vec4 vA, vC;
      void main(){ vA = iA; vC = iC; vQ = position.xy; vec4 c = viewMatrix * vec4(iP, 1.0);
        float s = iA.y * (0.5 + 0.85 * sqrt(iA.x)); float r = iA.z * 6.28 + iA.x * 0.9;
        c.xy += mat2(cos(r), -sin(r), sin(r), cos(r)) * position.xy * s; gl_Position = projectionMatrix * c; }`,
    fragmentShader: `uniform float uTime; uniform sampler2D uPuff; varying vec2 vQ; varying vec4 vA, vC; ${NOISE} ${PAL}
      void main(){ vec2 p = vQ * 2.0;
        vec2 q = p * 0.9 + vA.z * 31.0 + vec2(0.0, -vA.x * 1.6);
        vec2 w = vec2(fbm(q + uTime * 0.12), fbm2(q - uTime * 0.1));
        float n = fbm(q + w * 1.4);
        float ny = fbm(q + w * 1.4 + vec2(0.0, 0.08)) - n, nx = fbm(q + w * 1.4 + vec2(0.08, 0.0)) - n;
        float lit = clamp(0.5 - ny * 7.0 - nx * 2.5, 0.0, 1.0);          // billow tops catch light
        float cell = floor(vA.z * 3.999);
        vec2 auv = (vQ + 0.5 + (w - 0.5) * 0.08) * 0.5 + vec2(mod(cell, 2.0), floor(cell / 2.0)) * 0.5;
        float shape = texture2D(uPuff, clamp(auv, vec2(mod(cell, 2.0), floor(cell / 2.0)) * 0.5 + 0.004, vec2(mod(cell, 2.0), floor(cell / 2.0)) * 0.5 + 0.496)).a;
        float body = smoothstep(0.04, 0.95, shape * (0.45 + 1.0 * n));
        float a = body * vA.w * (1.0 - vA.x * vA.x) * smoothstep(0.0, 0.1, vA.x);
        if (a < 0.004) discard;
        vec3 col = vC.rgb * (0.55 + 1.1 * n * lit);
        col += mix(cCrimson, cOrange, n) * vC.a * smoothstep(0.3, -0.8, p.y) * (1.0 - vA.x) * 1.6;
        gl_FragColor = vec4(col, a); }`,
  });
  const smoke = new THREE.Mesh(smGeo, smMat); smoke.frustumCulled = false; smoke.renderOrder = 5; scene.add(smoke);
  const sm = Array.from({ length: SM }, () => ({ on: false, t: 0, life: 1, v: V(), drag: 1, rise: 0.08, att: null, swirl: 0 }));
  let smI = 0;
  function puff(p, v, { life = 1.2, size = 0.4, col = C.shadow_void, alpha = 0.6, drag = 1.2, glow = 0, rise = 0.08, att = null, swirl = 0 } = {}) {
    const i = smI; smI = (smI + 1) % SM; const s = sm[i];
    Object.assign(s, { on: true, t: 0, life, drag, rise, att, swirl }); s.v.copy(v);
    sP.set([p.x, p.y, p.z], i * 3); sA.set([0, size, Math.random(), alpha], i * 4); sC.set([col.r, col.g, col.b, glow], i * 4);
  }
  // the void smoke of every skill: #120A0E billows that darken whatever is behind them
  const darkSmoke = (p, v, o = {}) => puff(p, v, { col: C.shadow_void, alpha: 0.6, life: rnd(0.9, 1.5), drag: 1.8, ...o, size: (o.size || rnd(0.35, 0.6)) * 1.5 });
  function updateSmoke(dt) {
    for (let i = 0; i < SM; i++) {
      const s = sm[i]; if (!s.on) continue;
      s.t += dt; const u = s.t / s.life; if (u >= 1) { s.on = false; sA[i * 4 + 3] = 0; continue; }
      if (s.att) { const dx = sP[i * 3] - s.att.x, dz = sP[i * 3 + 2] - s.att.z, r = Math.hypot(dx, dz) + 1e-4;
        s.v.x += (-dz / r * s.swirl - dx / r * s.swirl * 0.25) * dt; s.v.z += (dx / r * s.swirl - dz / r * s.swirl * 0.25) * dt; }
      s.v.multiplyScalar(Math.exp(-s.drag * dt)); s.v.y += s.rise * dt;
      sP[i * 3] += s.v.x * dt; sP[i * 3 + 1] += s.v.y * dt; sP[i * 3 + 2] += s.v.z * dt;
      sA[i * 4] = u;
    }
    smGeo.attributes.iP.needsUpdate = smGeo.attributes.iA.needsUpdate = smGeo.attributes.iC.needsUpdate = true;
  }

  // Rock chunks: broken hex flagstones (six-sided slabs, flat-shaded, chipped by jittered corners),
  // their fractured underside still glowing from the impact and cooling as they fly.
  const RK = 48;
  const rkGeo = new THREE.CylinderGeometry(1, 0.92, 0.55, 6, 1).toNonIndexed();
  { const p = rkGeo.attributes.position; const off = new Map();
    for (let i = 0; i < p.count; i++) { const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
      if (!off.has(k)) off.set(k, [rnd(-0.18, 0.18), rnd(-0.12, 0.12), rnd(-0.18, 0.18)]); const o = off.get(k); p.setXYZ(i, p.getX(i) + o[0], p.getY(i) + o[1], p.getZ(i) + o[2]); }
    rkGeo.computeVertexNormals(); }
  const rkMat = new THREE.MeshStandardMaterial({ color: 0x121014, roughness: 0.92, metalness: 0, flatShading: true });
  rkMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float iHeat; varying float vHeat; varying vec3 vLP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHeat = iHeat; vLP = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vHeat; varying vec3 vLP; ${PAL}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float under = smoothstep(0.05, -0.3, vLP.y);       // the broken underside glows, the walked face stays stone
        totalEmissiveRadiance += mix(cCrimson, mix(cOrange, cGold, vHeat), vHeat) * under * vHeat * vHeat * 0.25;`);
  };
  const rocks = new THREE.InstancedMesh(rkGeo, rkMat, RK); rocks.castShadow = true; rocks.frustumCulled = false; rocks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const rkHeat = new Float32Array(RK); rkGeo.setAttribute('iHeat', new THREE.InstancedBufferAttribute(rkHeat, 1)); rkGeo.attributes.iHeat.setUsage(THREE.DynamicDrawUsage);
  scene.add(rocks);
  const rk = Array.from({ length: RK }, () => ({ on: false, p: V(0, -5, 0), v: V(), q: new THREE.Quaternion(), w: V(), s: V(1, 1, 1), t: 0, heat: 0 }));
  let rkI = 0; const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _z = V(0.001, 0.001, 0.001), _p = V();
  for (let i = 0; i < RK; i++) rocks.setMatrixAt(i, _m.compose(rk[i].p, rk[i].q, _z));
  function rock(p, v, size, g = 9.8) {
    const r = rk[rkI]; rkI = (rkI + 1) % RK;
    Object.assign(r, { on: true, t: 0, heat: 1, g }); r.p.copy(p); r.v.copy(v); r.s.set(size * rnd(0.8, 1.25), size * rnd(0.7, 1.1), size * rnd(0.8, 1.2));
    r.q.setFromEuler(_e.set(rnd(-0.6, 0.6), rnd(0, TAU), rnd(-0.6, 0.6))); r.w.set(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar(11);
  }
  function updateRocks(dt) {
    for (let i = 0; i < RK; i++) {
      const r = rk[i]; if (!r.on) continue;
      r.t += dt; r.heat = Math.max(0, 1 - r.t / 0.9);
      r.v.y -= r.g * dt; if (r.g < 5) r.v.multiplyScalar(Math.exp(-1.6 * dt)); r.p.addScaledVector(r.v, dt);
      const hh = r.s.y * 0.3;
      if (r.p.y < hh) { r.p.y = hh; if (r.v.y < 0) r.v.y = r.v.y < -0.6 ? -r.v.y * 0.32 : 0; r.v.x *= 0.6; r.v.z *= 0.6; r.w.multiplyScalar(0.55); }
      r.q.multiply(_q.setFromEuler(_e.set(r.w.x * dt, r.w.y * dt, r.w.z * dt)));
      const sink = Math.max(0, r.t - 3.2) * 0.12; // settle into the floor and leave
      if (r.t > 4.5) r.on = false;
      rocks.setMatrixAt(i, _m.compose(_p.set(r.p.x, r.p.y - sink, r.p.z), r.q, r.on ? r.s : _z));
      rkHeat[i] = r.heat;
    }
    rocks.instanceMatrix.needsUpdate = true; rkGeo.attributes.iHeat.needsUpdate = true;
  }

  // Levitating pebbles (the reference's slam): round dark stones lifted by the blast and held in the air
  // by the blade's energy. Each one rises to its own height on a critically-damped spring, bobs and
  // turns slowly there, then the hold breaks and it falls under gravity and settles. The stone is
  // basalt-dark; a Fresnel rim and the lit side carry an ember glow that cools over the hold.
  const PB = 44;
  const pbGeo = new THREE.IcosahedronGeometry(1, 1);
  { const p = pbGeo.attributes.position; const off = new Map();
    for (let i = 0; i < p.count; i++) { const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
      if (!off.has(k)) off.set(k, rnd(0.82, 1.1)); const f = off.get(k); p.setXYZ(i, p.getX(i) * f, p.getY(i) * f * 0.85, p.getZ(i) * f); }
    pbGeo.computeVertexNormals(); }
  const pbMat = new THREE.MeshStandardMaterial({ color: 0x17120f, roughness: 0.85, metalness: 0 });
  pbMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float iHeat; varying float vHeat;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHeat = iHeat;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vHeat; ${PAL}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float fr = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 3.0);
        totalEmissiveRadiance += mix(cCrimson, cOrange, vHeat) * fr * fr * 0.45 * vHeat;   // dark stone, only a thin warm rim (the reference's stones read black)`);
  };
  const pebbles = new THREE.InstancedMesh(pbGeo, pbMat, PB); pebbles.castShadow = true; pebbles.frustumCulled = false; pebbles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const pbHeat = new Float32Array(PB); pbGeo.setAttribute('iHeat', new THREE.InstancedBufferAttribute(pbHeat, 1)); pbGeo.attributes.iHeat.setUsage(THREE.DynamicDrawUsage);
  scene.add(pebbles);
  const pb = Array.from({ length: PB }, () => ({ on: false, p: V(0, -5, 0), v: V(), q: new THREE.Quaternion(), w: V(), s: 1, t: 0, h: 1, hold: 2, ph: 0 }));
  let pbI = 0;
  for (let i = 0; i < PB; i++) pebbles.setMatrixAt(i, _m.compose(pb[i].p, pb[i].q, _z));
  function pebble(p, v, size, h, hold) {
    const r = pb[pbI]; pbI = (pbI + 1) % PB;
    Object.assign(r, { on: true, t: 0, s: size, h, hold, ph: rnd(0, TAU) }); r.p.copy(p); r.v.copy(v);
    r.q.setFromEuler(_e.set(rnd(0, TAU), rnd(0, TAU), rnd(0, TAU))); r.w.set(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar(rnd(0.6, 2));
  }
  function updatePebbles(dt) {
    for (let i = 0; i < PB; i++) {
      const r = pb[i]; if (!r.on) continue;
      r.t += dt;
      if (r.t < r.hold) {
        // spring to the hover height (omega 6, critically damped) plus a slow bob; horizontal drift dies out
        const want = r.h + 0.03 * Math.sin(r.t * 2.1 + r.ph), w0 = 6;
        r.v.y += (w0 * w0 * (want - r.p.y) - 2 * w0 * r.v.y) * dt;
        r.v.x *= Math.exp(-2.5 * dt); r.v.z *= Math.exp(-2.5 * dt);
      } else r.v.y -= 9.8 * dt;
      r.p.addScaledVector(r.v, dt);
      const hh = r.s * 0.8;
      if (r.p.y < hh) { r.p.y = hh; r.v.y = r.v.y < -0.8 ? -r.v.y * 0.25 : 0; r.v.x *= 0.5; r.v.z *= 0.5; r.w.multiplyScalar(0.5); }
      r.q.multiply(_q.setFromEuler(_e.set(r.w.x * dt, r.w.y * dt, r.w.z * dt)));
      if (r.t > r.hold + 2.5) r.on = false;
      _p.copy(r.p); pebbles.setMatrixAt(i, _m.compose(_p, r.q, r.on ? V(r.s, r.s, r.s) : _z));
      pbHeat[i] = Math.max(0, 1 - r.t / (r.hold + 0.6)) ** 0.7;
    }
    pebbles.instanceMatrix.needsUpdate = true; pbGeo.attributes.iHeat.needsUpdate = true;
  }

  // ------------------------------------------------------------------ building blocks
  // An arc ribbon: an annular sector, u along the sweep (0 start -> 1 end), v across (0 inner -> 1 outer).
  // rise tilts it along the sweep, bulge swells the middle outward, cone lifts the outer edge and wave
  // ripples it: the cut is a curved sheet of air, not a flat decal.
  function arcGeo(r0, r1, span, { segs = 96, rows = 10, rise = 0, bulge = 0, cone = 0, wave = 0 } = {}) {
    const pos = [], uv = [], idx = [];
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= segs; i++) {
      const u = i / segs, v = j / rows, a = u * span;
      const r = (r0 + (r1 - r0) * v) * (1 + bulge * Math.sin(u * Math.PI));
      const y = rise * (u - 0.5) + cone * v + wave * Math.sin(u * Math.PI * 2.2) * v;
      pos.push(Math.sin(a) * r, y, Math.cos(a) * r); uv.push(u, v);
    }
    for (let j = 0; j < rows; j++) for (let i = 0; i < segs; i++) { const a = j * (segs + 1) + i, b = a + segs + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    return g;
  }
  // The slash. Two noise layers scroll against each other along the cut and their product is the torn
  // flame grain. Across it (v: 0 inner -> 1 outer = the blade path) three bands: a razor white-gold rim
  // at the outer edge (HDR ~3, the part that blooms), the blood-crimson body, and an inner edge eaten by
  // noise into the dark smoke layer below. The tail tapers and dissolves.
  const SLASH_FRAG = /* glsl */`uniform float uHead, uLen, uFade, uBoost;
    void main(){
      float d = uHead - vUv.x; if (d < -0.002) discard;
      float tr = clamp(1.0 - d / uLen, 0.0, 1.0);          // 1 at the head, 0 at the tail
      float v = vUv.y;
      // the head is a point: the band opens from the blade path (v = 1) over the first stretch behind it
      // and it tapers to a needle where the sweep began, so no sector ends in a square cut
      float open = smoothstep(0.0, 0.16, d) * smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.85, vUv.x);
      if (v < 1.0 - open * 1.05) discard;
      v = 1.0 - (1.0 - v) / max(open, 1e-3);
      vec2 q = vec2(vUv.x * 5.0 - d * 6.0, v * 9.0);       // streaks run along the sweep
      float n1 = fbm(q + vec2(-uTime * 2.6, uTime * 0.35));
      float n2 = fbm2(q * vec2(2.1, 1.7) + vec2(uTime * 3.9 + 5.0, -uTime * 0.7));
      float flame = smoothstep(0.03, 0.34, n1 * n2) * 1.2;     // torn: the product is contrasty, so the grain breaks up
      float strokes = smoothstep(0.45, 0.8, fbm(vec2(v * 7.0 + uTime * 0.2, vUv.x * 0.9 - uTime * 1.6)));  // layered strokes along the cut
      float inner = smoothstep(0.0, 0.3, v - (1.0 - tr) * 0.6 + (flame - 0.5) * 0.45);
      float body = inner * smoothstep(1.0, 0.8, v) * (0.55 + flame * 0.8 + strokes * 0.6);
      float rimW = 0.035 + 0.025 * tr;
      float edge = smoothstep(1.0 - rimW * 2.2, 1.0 - rimW, v + (n2 - 0.5) * 0.04) * smoothstep(1.0, 0.985, v);
      float head = exp(-max(d, 0.0) * 40.0) * smoothstep(0.25, 0.95, v);
      float erode = smoothstep(uFade - 0.1, uFade + 0.05, flame * 0.55 + tr * 0.6);
      vec3 col = mix(cBlood * 1.2, cCrimson * 1.25, smoothstep(0.15, 0.7, v)) * body * pow(tr, 0.7);
      col += cOrange * body * smoothstep(0.45, 0.92, v) * (flame * 0.8 + strokes * 0.9) * tr;
      col += cGold * 1.4 * strokes * smoothstep(0.6, 0.95, v) * body * tr * tr;
      col += mix(cGold * 1.4, cHot * 2.4, smoothstep(0.93, 1.0, v) * tr) * edge * pow(tr, 0.8) * smoothstep(0.0, 0.25, inner);
      col += cHot * head * 2.6;
      col *= erode * uBoost * smoothstep(0.55, 1.25, length(vW - cameraPosition));   // soft near-camera fade: a cut sweeping past the lens thins out instead of filling the frame
      gl_FragColor = vec4(col, 1.0); }`;
  // The cut's shadow: void smoke dragged along its inner side, torn into wisps and dissolving.
  const SHADOW_FRAG = /* glsl */`uniform float uHead, uLen, uFade, uA;
    void main(){
      float d = uHead - vUv.x; if (d < 0.0) discard;
      float tr = clamp(1.0 - d / (uLen * 1.6), 0.0, 1.0);
      float n = fbm(vec2(vUv.x * 9.0 - uTime * 0.9, vUv.y * 3.0 + uTime * 0.5));
      float n2 = fbm2(vec2(vUv.x * 21.0 + uTime * 1.3, vUv.y * 6.0 - uTime * 0.4));
      float wisp = n * 0.7 + n2 * 0.5;
      float a = tr * smoothstep(0.0, 0.3, vUv.y) * smoothstep(1.0, 0.45, vUv.y) * smoothstep(uFade + 0.25, uFade + 0.55, wisp) * uA * smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
      gl_FragColor = vec4(cShadow * (0.5 + 0.7 * n), a * 0.92); }`;

  function slashArc({ center, yaw, r0, r1, span, tilt = 0, roll = 0, from = -1, sweep, fade, len = 0.55, boost = 1, shadow = true, y = 0, vertical = false, bank = 0, shape = {} }) {
    // `from` = which side the sweep starts on (-1 right-to-left as seen from behind the character)
    const grp = new THREE.Group(); grp.position.copy(center); grp.position.y += y;
    const inner = new THREE.Group(); grp.add(inner);
    if (vertical) { inner.rotation.set(0, yaw + Math.PI / 2, 0); inner.rotateZ(-Math.PI / 2); inner.rotateY(-span / 2 + Math.PI / 2 + tilt);
      if (bank) inner.rotateOnWorldAxis(V(Math.sin(yaw), 0, Math.cos(yaw)), bank); }
    else { inner.rotation.set(tilt, yaw - span / 2, roll); }
    const U = { uHead: { value: 0 }, uLen: { value: len }, uFade: { value: 0 }, uBoost: { value: boost } };
    const m = new THREE.Mesh(arcGeo(r0, r1, span, shape), mat(SLASH_FRAG, U)); m.renderOrder = 7;
    if (from > 0) m.scale.x = -1;
    inner.add(m);
    let SU = null;
    if (shadow) {
      SU = { uHead: U.uHead, uLen: { value: len }, uFade: { value: 0 }, uA: { value: 1 } };
      const s = new THREE.Mesh(arcGeo(r0 * 0.82, r0 + (r1 - r0) * 0.7, span, { ...shape, cone: (shape.cone || 0) * 0.6 }), mat(SHADOW_FRAG, SU, { blend: 'normal' })); s.renderOrder = 6;
      s.position.y = -0.025; if (from > 0) s.scale.x = -1; inner.add(s);
    }
    spawn(grp, sweep + fade, (u, t) => {
      U.uHead.value = 1.25 * easeOut(t / sweep, 2.2);
      const f = clamp((t - sweep * 0.7) / fade, 0, 1);
      U.uFade.value = f * 1.2;
      if (SU) { SU.uFade.value = f * 0.8; SU.uA.value = 1 - f * f; }
    });
    return { grp, inner, mesh: m };
  }

  // A floor shock front: a hot leading edge broken by angular noise (never a clean compass circle),
  // with a darker smouldering wake inside.
  const RING_FRAG = /* glsl */`uniform float uR, uW, uA, uHeat, uSeed; uniform vec3 uC;
    void main(){
      vec2 p = vUv * 2.0 - 1.0; float r = length(p), a = atan(p.y, p.x);
      float an = fbm(vec2(a * 2.5 + uSeed, uSeed)), n = fbm2(vec2(a * 7.0 + uSeed, r * 8.0 - uTime * 2.0));
      float R = uR * (0.9 + 0.2 * an);
      float d = (R - r) / uW;
      if (d < -0.2 || d > 1.0) discard;
      float front = exp(-max(d, 0.0) * 8.0) * smoothstep(-0.2, 0.0, d) * smoothstep(0.25, 0.6, n + an * 0.4);
      float wake = smoothstep(1.0, 0.1, d) * smoothstep(0.3, 0.8, n);
      vec3 col = uC * wake * 0.3 + mix(uC * 1.3, cHot * 1.6, uHeat * front * front) * front * (0.7 + n);
      gl_FragColor = vec4(col * uA, 1.0); }`;
  function groundRing({ center, r1, dur, width = 0.25, col = C.eclipse_gold_hot, heat = 0.6, delay = 0, y = 0.012 }) {
    const size = r1 * 2.5;
    const U = { uR: { value: 0 }, uW: { value: width / (size / 2) }, uA: { value: 1 }, uHeat: { value: heat }, uC: { value: col.clone() }, uSeed: { value: rnd(0, 40) } };
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat(RING_FRAG, U)); m.rotation.x = -Math.PI / 2; m.position.set(center.x, y, center.z); m.renderOrder = 4;
    m.visible = delay <= 0;
    spawn(m, dur + delay, (u, t) => {
      const k = clamp((t - delay) / dur, 0, 1); m.visible = t >= delay;
      U.uR.value = easeOut(k, 3) * (r1 / (size / 2)); U.uA.value = (1 - k) ** 1.5;
    });
    return m;
  }

  // Molten cracks. A voronoi-edge network near the impact plus long fault lines, under a radial noise
  // mask whose reach changes with the angle: fingers of lava run out along the joints, asymmetric and
  // well past the shock front, with no circular border. ~1300 K gold when fresh, cooling through orange
  // and crimson to a dark scorch.
  const CRACK_FRAG = /* glsl */`uniform float uReveal, uCool, uA, uSeed;
    vec2 h22(vec2 p){ p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
    float vor(vec2 x){ vec2 n = floor(x), f = fract(x); float m1 = 8.0, m2 = 8.0;
      for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++){ vec2 g = vec2(i, j); vec2 o = h22(n + g + uSeed); vec2 r = g + o - f; float d = dot(r, r);
        if (d < m1){ m2 = m1; m1 = d; } else if (d < m2) m2 = d; }
      return sqrt(m2) - sqrt(m1); }
    void main(){
      vec2 p = vUv * 2.0 - 1.0; float r = length(p), a = atan(p.y, p.x);
      float w = fbm(p * 3.0 + uSeed) - 0.5;
      float reach = 0.35 + 0.65 * smoothstep(0.25, 0.75, fbm2(vec2(a * 1.4 + uSeed, uSeed * 0.3)));   // per-angle reach
      float cell = vor(p * 6.0 + w * 0.9);
      float thick = 0.045 + 0.07 * fbm2(p * 4.0 - uSeed) * (1.0 - r * 0.6);   // fissures open and pinch along their length
      float cells = smoothstep(thick, 0.0, cell) * smoothstep(reach * 0.75, reach * 0.2, r);
      float glowC = smoothstep(thick * 3.5, 0.0, cell) * smoothstep(reach * 0.8, reach * 0.2, r);
      float ang = a * 6.0 + w * 4.0 + uSeed;
      float fault = smoothstep(0.055, 0.0, abs(sin(ang)) * (0.3 + r * 1.2)) * smoothstep(reach, reach * 0.55, r + w * 0.12);
      float crack = max(cells, fault);
      float front = smoothstep(uReveal, uReveal - 0.15, r + w * 0.2);   // grows out from the impact
      crack *= front; glowC *= front;
      if (crack < 0.01 && glowC < 0.02) discard;
      float heat = (1.0 - uCool) * smoothstep(1.1, 0.0, r * (0.7 + uCool * 1.3) / max(reach, 0.3));
      // lava, not light: crimson at the cooling margins, orange through the body, gold only at the hot heart
      vec3 col = heat > 0.55 ? mix(cOrange, mix(cOrange, cGold, 0.6), (heat - 0.55) / 0.45) : mix(cCrimson * 0.7, cOrange, heat / 0.55);
      col = mix(col, cHot, smoothstep(0.92, 1.0, heat) * 0.5);
      float core = crack * (0.45 + 1.9 * heat * heat);
      float halo = glowC * (1.0 - crack) * (0.12 + 0.35 * heat);           // red light bleeding onto the stone beside the cut
      gl_FragColor = vec4((col * core + cCrimson * halo) * uA, 1.0); }`;
  const SCORCH_FRAG = /* glsl */`uniform float uReveal, uA, uSeed;
    void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p), a = atan(p.y, p.x);
      float n = fbm(p * 4.0 + uSeed), reach = 0.3 + 0.5 * fbm2(vec2(a * 1.4 + uSeed, uSeed * 0.3));
      float al = smoothstep(reach, reach * 0.3, r + (n - 0.5) * 0.35) * smoothstep(uReveal + 0.1, uReveal - 0.2, r) * uA;
      gl_FragColor = vec4(cShadow * 0.55, al * 0.75); }`;
  function moltenCracks({ center, radius, dur = 1.8, hold = 0, scorch = true, seed = Math.random() * 50 }) {
    const size = radius * 3.4;
    const U = { uReveal: { value: 0 }, uCool: { value: 0 }, uA: { value: 1 }, uSeed: { value: seed } };
    const grp = new THREE.Group(); grp.position.set(center.x, 0, center.z); grp.rotation.y = Math.random() * TAU;
    let SU = null;
    if (scorch) {
      SU = { uReveal: U.uReveal, uA: { value: 1 }, uSeed: U.uSeed };
      const s = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat(SCORCH_FRAG, SU, { blend: 'normal' })); s.rotation.x = -Math.PI / 2; s.position.y = 0.006; s.renderOrder = 2; grp.add(s);
    }
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat(CRACK_FRAG, U)); m.rotation.x = -Math.PI / 2; m.position.y = 0.009; m.renderOrder = 3; grp.add(m);
    spawn(grp, dur + hold + 0.6, (u, t) => {
      U.uReveal.value = 1.3 * easeOut(t / 0.26, 2);
      U.uCool.value = clamp((t - hold) / dur, 0, 1) ** 0.8;
      U.uA.value = 1 - clamp((t - hold - dur) / 0.6, 0, 1);
      if (SU) SU.uA.value = U.uA.value;
    });
    return { U, grp };
  }

  // Flame sheet: a vertical card of fire (rising two-layer noise, narrowing and cooling with height).
  // Upright as a plume (turned to the camera about Y) or bent round a cylinder as a fire wall.
  const FLAME_FRAG = /* glsl */`uniform float uA, uSeed, uRise, uWrap;
    void main(){
      vec2 p = vUv; float x = uWrap > 0.5 ? 0.0 : (p.x - 0.5) * 2.0;
      float xs = uWrap > 0.5 ? p.x * 24.0 : x * 2.0;
      float n = fbm(vec2(xs + uSeed, p.y * 2.6 - uTime * uRise));
      float n2 = fbm2(vec2(xs * 2.1 - uSeed, p.y * 5.5 - uTime * uRise * 1.6));
      float width = mix(0.85, 0.12, p.y) * (0.7 + 0.6 * n);
      float tongue = uWrap > 0.5 ? 1.0 : smoothstep(width, width * 0.15, abs(x + (n2 - 0.5) * 0.5 * p.y));
      float top = smoothstep(1.0, 0.25, p.y + (n - 0.5) * 0.55 + (uWrap > 0.5 ? (n2 - 0.5) * 0.6 : 0.0));
      float f = tongue * top * smoothstep(0.0, 0.06, p.y);
      if (f < 0.01) discard;
      float heat = f * (1.0 - p.y * 0.6) * (0.6 + 0.6 * n2);
      vec3 col = heat > 0.6 ? mix(cOrange * 1.2, cGold * 1.5, (heat - 0.6) / 0.4) : mix(cCrimson * 0.9, cOrange * 1.1, heat / 0.6);
      gl_FragColor = vec4(col * f * (0.55 + 0.75 * heat) * uA, 1.0); }`;
  function firePlume({ pos, h = 1.2, w = 0.45, dur = 0.8, layers = 3, delay = 0 }) {
    for (let k = 0; k < layers; k++) setTimeoutGame(delay + k * 0.025, () => {
      const U = { uA: { value: 0 }, uSeed: { value: rnd(0, 30) }, uRise: { value: rnd(3.5, 5.5) }, uWrap: { value: 0 } };
      const g = new THREE.PlaneGeometry(1, 1); g.translate(0, 0.5, 0);
      const m = new THREE.Mesh(g, mat(FLAME_FRAG, U)); m.renderOrder = 8; m.position.copy(pos);
      const hh = h * (1 - k * 0.22), ww = w * (1 - k * 0.25), off = rnd(-0.6, 0.6);
      spawn(m, dur, (u, t) => {
        m.rotation.y = camYaw(m.position) + off * 0.4;
        const grow = easeOut(t / 0.12, 2);
        m.scale.set(ww * (0.6 + 0.6 * grow), Math.max(0.001, hh * grow * (1 - 0.35 * u)), 1);
        U.uA.value = smooth01(t / 0.05) * (1 - smooth01((u - 0.35) / 0.65)) * (0.9 - k * 0.15);
      });
    });
  }
  // A shaft of light thrown straight up from the planted blade (the reference's needle of fire): a
  // camera-facing quad, half-width w(y) = (1-y)^0.8 * (0.35 + 0.65 e^{-6y}) so it flares at the root and
  // ends in a needle; a white-hot core at HDR, a gold sheath and an orange halo, with heat streaks rising.
  const SHAFT_FRAG = /* glsl */`uniform float uA, uSeed, uH;
    void main(){ float y = vUv.y, x = (vUv.x - 0.5) * 2.0;
      // a blade of flame, as in the reference: full width through the lower half, tapering to a point
      // (half-width ~ (1-y)^0.55), leaning slightly as the column bends in its own updraft
      float prof = pow(max(1.0 - y, 0.0), 0.55) * (0.78 + 0.22 * exp(-5.0 * y)) * uH;
      float n = fbm(vec2(x * 3.0 + uSeed, y * 9.0 - uTime * 9.0));
      float ax = abs(x - 0.18 * y * y + (n - 0.5) * 0.12 * y) / max(prof, 1e-3);
      float edge = 1.0 - smoothstep(0.55 + 0.45 * n, 1.0, ax);          // torn flame edge, not a clean beam
      float core = exp(-ax * ax * 14.0) * (1.0 - 0.5 * y), sheath = exp(-ax * ax * 2.2) * edge, halo = exp(-ax * 1.4) * 0.22;
      float streak = smoothstep(0.45, 0.85, fbm(vec2(x * 7.0 - uSeed, y * 3.0 - uTime * 5.0)));
      float base = smoothstep(0.0, 0.025, y) * smoothstep(1.0, 0.7, y + (n - 0.5) * 0.3);
      vec3 flame = mix(mix(cGold, cOrange, 0.7) * 1.2, mix(cOrange * 0.9, cCrimson * 1.25, smoothstep(0.25, 0.85, ax)), smoothstep(0.1, 0.7, ax + y * 0.35));
      vec3 col = mix(cGold, cHot, 0.5) * core * 0.9 + flame * sheath * (0.95 + 0.55 * streak) + cCrimson * halo * (0.9 + 0.6 * n);
      float f = (core + sheath + halo) * base; if (f < 0.004) discard;
      gl_FragColor = vec4(col * base * uA, 1.0); }`;
  function lightShaft({ pos, h = 2.6, w = 0.32, dur = 0.7 }) {
    const U = { uA: { value: 0 }, uSeed: { value: rnd(0, 30) }, uH: { value: 0.95 } };
    const g = new THREE.PlaneGeometry(1, 1); g.translate(0, 0.5, 0);
    const m = new THREE.Mesh(g, mat(SHAFT_FRAG, U)); m.renderOrder = 9; m.position.copy(pos).setY(0.01);
    spawn(m, dur, (u, t) => {
      m.rotation.y = camYaw(m.position);
      const up = easeOut(t / 0.07, 3);                      // shoots up in ~70 ms
      m.scale.set(w * (1 - 0.25 * u) * (0.85 + 0.15 * up), Math.max(0.001, h * up * (1 + 0.08 * u)), 1);
      U.uA.value = smooth01(t / 0.03) * (1 - smooth01((u - 0.3) / 0.7)) * (1 + 0.12 * Math.sin(t * 61));
    });
  }
  function fireWall({ center, r1, h = 0.28, dur = 0.7, delay = 0, steady = false }) {
    const U = { uA: { value: 0 }, uSeed: { value: rnd(0, 30) }, uRise: { value: 5 }, uWrap: { value: 1 } };
    const g = new THREE.CylinderGeometry(1, 1, 1, 96, 1, true); g.translate(0, 0.5, 0);
    const m = new THREE.Mesh(g, mat(FLAME_FRAG, U)); m.position.set(center.x, 0.005, center.z); m.renderOrder = 7; m.visible = false;
    spawn(m, dur + delay, (u, t) => {
      const k = clamp((t - delay) / dur, 0, 1); m.visible = t >= delay;
      if (steady) {   // a standing crown of fire: snaps out, burns, gutters at the end
        const r = Math.max(0.01, r1 * easeOut(k / 0.25, 2.6));
        m.scale.set(r, Math.max(0.001, h * smooth01(k / 0.2) * (0.9 + 0.1 * Math.sin(t * 23))), r);
        U.uA.value = smooth01(k / 0.15) * (1 - smooth01((k - 0.85) / 0.15)) * 0.4;
      } else {
        const r = Math.max(0.01, r1 * easeOut(k, 2.6));
        m.scale.set(r, Math.max(0.001, h * (1 - k * 0.6) * smooth01(k / 0.08)), r);
        U.uA.value = (1 - k) ** 1.3 * 0.9;
      }
    });
  }

  // A twisted vortex ribbon: a band following a conical helix (radius and height change along it) whose
  // width direction rolls round the path, so it reads as a 3D twisting strip, not a flat ring.
  function helixGeo({ r0, r1, y0, y1, turns, w, twist = 0.5, twist0 = 0, segs = 180 }) {
    const pos = [], uv = [], idx = [];
    for (let i = 0; i <= segs; i++) {
      const u = i / segs, a = u * turns * TAU, r = r0 + (r1 - r0) * u, y = y0 + (y1 - y0) * u;
      const rad = V(Math.sin(a), 0, Math.cos(a)), c = rad.clone().multiplyScalar(r).setY(y);
      const tw = twist0 + twist * u * TAU, ww = w * Math.pow(Math.sin(Math.PI * u), 0.45) + 0.004;
      const wd = V(0, Math.cos(tw), 0).addScaledVector(rad, Math.sin(tw));
      for (const s of [-0.5, 0.5]) { const p = c.clone().addScaledVector(wd, s * ww); pos.push(p.x, p.y, p.z); uv.push(u, s + 0.5); }
    }
    for (let i = 0; i < segs; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    return g;
  }
  // Energy streaks stretched along the ribbon (noise sampled 55x along, 2.5x across, scrolling fast), a
  // molten gold core line down its middle, crimson streaks either side, ragged ends.
  const BAND_FRAG = /* glsl */`uniform float uA, uBoost, uSeed;
    void main(){
      float u = vUv.x, v = vUv.y, across = 1.0 - abs(v * 2.0 - 1.0);
      float n = fbm(vec2(u * 26.0 - uTime * 9.0 + uSeed, v * 2.0));
      float n2 = fbm2(vec2(u * 23.0 - uTime * 7.0 - uSeed, v * 5.0 + 3.0));
      float streak = (0.35 + smoothstep(0.25, 0.7, n)) * (0.65 + n2 * 0.7);
      float ends = smoothstep(0.0, 0.18, u - (n2 - 0.5) * 0.12) * smoothstep(1.0, 0.7, u + (n - 0.5) * 0.15);
      float core = exp(-pow((v - 0.5) / 0.1, 2.0)) * (0.55 + 0.45 * smoothstep(0.3, 0.7, n2));   // a continuous hot spine, as in the reference
      float body = smoothstep(0.0, 0.3, across) * streak;
      vec3 col = mix(cCrimson * 1.7, mix(cCrimson, cOrange, 0.45) * 2.0, across * across) * body + mix(cOrange * 1.1, cGold * 1.7, core * core) * core * (0.6 + 0.4 * streak);
      gl_FragColor = vec4(col * ends * uA * uBoost, 1.0); }`;
  function vortexRibbon({ center, dur, spin, tilt = [0, 0], boost = 1, phase = 0, ...shape }) {
    const U = { uA: { value: 0 }, uBoost: { value: boost }, uSeed: { value: rnd(0, 20) } };
    const m = new THREE.Mesh(helixGeo(shape), mat(BAND_FRAG, U)); m.renderOrder = 7;
    const grp = new THREE.Group(); grp.position.set(center.x, 0, center.z); grp.rotation.set(tilt[0], 0, tilt[1]); grp.add(m);
    spawn(grp, dur, (u, t) => {
      m.rotation.y = phase + spin * t;
      U.uA.value = smooth01(u / 0.12) * (1 - smooth01((u - 0.62) / 0.38));
    });
    return grp;
  }
  // A floor annulus of dark mist turning against the vortex.
  const MIST_FRAG = /* glsl */`uniform float uA, uRot, uR0, uR1;
    void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p), a = atan(p.y, p.x) + uRot;
      float n = fbm(vec2(a * 3.0, r * 6.0 - uTime * 0.5)), n2 = fbm2(vec2(a * 7.0 - uRot, r * 11.0));
      float band = smoothstep(uR0, uR0 + 0.2, r) * smoothstep(uR1, uR1 - 0.3, r + (n2 - 0.5) * 0.2);
      float al = band * smoothstep(0.25, 0.7, n) * uA;
      gl_FragColor = vec4(cShadow * (0.5 + 0.8 * n), al * 0.92); }`;
  function mistRing({ center, r, dur, rot, r0 = 0.25 }) {
    const U = { uA: { value: 0 }, uRot: { value: 0 }, uR0: { value: r0 }, uR1: { value: 1.0 } };
    const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), mat(MIST_FRAG, U, { blend: 'normal' })); m.rotation.x = -Math.PI / 2; m.position.set(center.x, 0.02, center.z); m.renderOrder = 3;
    spawn(m, dur, (u, t) => { U.uRot.value = rot * t; U.uA.value = smooth01(u / 0.15) * (1 - smooth01((u - 0.55) / 0.45)); U.uR0.value = r0 + 0.15 * u; });
  }

  // The eclipse. A true black disc: an opaque sphere (#020102) swallowing the executioner for the
  // compression beat, so from any angle it reads as the moon's silhouette. Over it an additive Fresnel
  // shell burns at the limb only (f^3.2, HDR gold to white, flickering), the way the corona sits on the
  // moon's edge, and a camera-facing corona of flame tongues reaches out from the silhouette.
  const VOIDSPHERE_FRAG = /* glsl */`void main(){ gl_FragColor = vec4(cVoid, 1.0); }`;
  const SHELL_FRAG = /* glsl */`uniform float uA, uRim; varying vec3 vN, vV;
    void main(){ float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
      float n = fbm(vec2(atan(vN.y, vN.x) * 4.0 + uTime * 0.6, uTime * 1.8 + f * 4.0));
      float rim = pow(f, 4.5) * (0.6 + 0.9 * n) * uRim;
      vec3 col = mix(cCrimson * 1.1, mix(cOrange * 1.3, cGold * 1.5, pow(f, 6.0)), smoothstep(0.1, 0.6, rim));
      gl_FragColor = vec4(col * rim * uA, 1.0); }`;
  const RIM_VERT = `varying vec2 vUv; varying vec3 vW; varying vec3 vN, vV; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
    vN = normalize(mat3(modelMatrix) * normal); vV = cameraPosition - w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
  const CORONA_FRAG = /* glsl */`uniform float uA, uR, uBurst;
    void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p), a = atan(p.y, p.x);
      if (r < uR - 0.04) discard;
      float n = fbm(vec2(a * 4.0, r * 3.0 - uTime * 3.0)), n2 = fbm2(vec2(a * 9.0 + 3.0, r * 5.0 - uTime * 5.0));
      // the limb: a thin white-gold line on the moon's edge, a soft halo falling off outside it, and
      // faint streamers swept round the disc (the reference's spiral corona), not tongues of flame
      float d = r - uR, dp = max(d, 0.0);
      // photographed totality: a white-gold limb ~3% of the radius wide, a gold inner glow and an orange
      // halo falling off exponentially (no visible flame tongues; streamers only as a faint texture)
      float limb = exp(-abs(d) * 55.0);
      float inner = exp(-dp * 16.0) * smoothstep(-0.02, 0.005, d);
      float halo = exp(-dp * (9.0 - 3.0 * uBurst)) * smoothstep(-0.02, 0.01, d);
      float swirl = fbm(vec2(a * 3.0 + d * 14.0 - uTime * 1.2, d * 6.0));
      float streak = smoothstep(0.5, 0.9, swirl) * exp(-dp * 5.0) * step(0.0, d);
      vec3 col = cHot * limb * 2.6 + cGold * inner * 1.1 + mix(cGold, cOrange, smoothstep(0.0, 0.25, dp)) * halo * 0.6 * (0.85 + 0.3 * n) + cGold * streak * 0.25;
      float f = limb + inner + halo + streak; if (f < 0.01) discard;
      // soft-particle fade where the disc meets the floor: the corona sinks into the stone instead of being cut by a straight depth line
      gl_FragColor = vec4(col * uA * smoothstep(1.0, 0.85, r) * smoothstep(0.0, 0.32, vW.y), 1.0); }`;

  // A totality blade: a tapered cut lying across the arena, needle-sharp at both ends (half-width ~
  // sin(pi x)^0.55), a white-orange core at HDR and crimson flanks, drawn end to end in 70 ms. Under it a
  // wider normal-blended crimson-black gash, so it reads as a cut in the floor, not a laser line.
  const BLADE_FRAG = /* glsl */`uniform float uDraw, uA;
    void main(){ float x = vUv.x, y = vUv.y * 2.0 - 1.0;
      if (x > uDraw) discard;
      float prof = pow(sin(3.14159 * x), 0.55);
      float ay = abs(y) / max(prof, 1e-3); if (ay > 1.0) discard;
      float n = fbm(vec2(x * 22.0 - uTime * 7.0, y * 2.0));
      float body = smoothstep(1.0, 0.4, ay);
      float core = smoothstep(0.3, 0.0, ay);
      float tip = exp(-(uDraw - x) * 28.0) * core;
      vec3 col = cBlood * 1.1 * body * (0.5 + 0.7 * n) + cCrimson * 0.9 * smoothstep(0.75, 0.3, ay) * n + mix(cCrimson * 1.2, cOrange * 1.3, core * core) * core + cGold * tip;
      gl_FragColor = vec4(col * uA, 1.0); }`;
  // A lava fissure lying on the floor: a jagged centre line (two octaves of noise along it), a width that
  // pinches and opens, a gold-orange molten core, crimson margins and a dark cut lip; drawn from x=0.
  const FISSURE_FRAG = /* glsl */`uniform float uDraw, uA, uSeed;
    void main(){ float x = vUv.x, y = vUv.y * 2.0 - 1.0;
      if (x > uDraw) discard;
      float jag = (fbm(vec2(x * 7.0 + uSeed, 0.5)) - 0.5) * 0.9 + (fbm2(vec2(x * 23.0 - uSeed, 1.7)) - 0.5) * 0.35;
      float wid = (0.16 + 0.22 * fbm(vec2(x * 5.0 - uSeed, 3.1))) * pow(sin(3.14159 * clamp(x * 0.92 + 0.08, 0.0, 1.0)), 0.5);
      float d = abs(y - jag) / max(wid, 1e-3);
      float lip = smoothstep(2.6, 1.0, d), core = smoothstep(1.0, 0.15, d);
      if (lip < 0.01) discard;
      float n = fbm(vec2(x * 30.0, y * 3.0 - uTime * 0.6));
      float heat = core * (0.75 + 0.35 * n) * (1.0 - 0.35 * x);
      vec3 col = mix(cCrimson * 0.8, cOrange * 1.2, smoothstep(0.1, 0.6, heat));
      col = mix(col, mix(cOrange, cGold, 0.65) * 1.6, smoothstep(0.65, 1.0, heat));
      vec3 halo = cCrimson * 0.35 * lip * (1.0 - core);
      gl_FragColor = vec4((col * core * (0.5 + 1.4 * heat) + halo) * uA, 1.0); }`;
  const GASH_FRAG = /* glsl */`uniform float uDraw, uA;
    void main(){ float x = vUv.x, y = vUv.y * 2.0 - 1.0;
      if (x > uDraw) discard;
      float prof = pow(sin(3.14159 * x), 0.6);
      float ay = abs(y) / max(prof, 1e-3); if (ay > 1.0) discard;
      float n = fbm(vec2(x * 14.0, y * 3.0 + uTime * 0.3));
      gl_FragColor = vec4(mix(cShadow, cBlood * 0.6, smoothstep(0.6, 0.0, ay) * n), smoothstep(1.0, 0.55, ay) * uA * 0.85); }`;

  // ------------------------------------------------------------------ the skills
  const api = {};
  const fwdOf = (yaw, a) => V(Math.sin(yaw + a), 0, Math.cos(yaw + a));
  const tangentOf = (yaw, a) => V(Math.cos(yaw + a), 0, -Math.sin(yaw + a));

  // I · Nguyệt Trảm: a thick crescent of torn fire wrapped ~200° round the body at waist height, a
  // thinner echo above it, the dark smoke it drags on its inner side, teardrop sparks flung along its
  // tangent, and an orange light travelling with the blade.
  api.crescentCleave = ({ pos, yaw, radius, spanDeg, sweep, perfect }) => {
    // a near-full ring lying round the waist (~300 deg): one main band and two thinner strokes just
    // above and below it, so the cut reads as a thick bundle of fire lines, as in the concept
    const span = Math.max(300, spanDeg + 20) * Math.PI / 180, boost = perfect ? 1.35 : 1;
    // the band is a shallow cone (outer edge 14 cm up), not a flat disc: a flat ring at the waist is seen almost
    // edge-on from a camera ~17 deg above it and collapses to a hairline; the cone keeps ~2x the projected width
    const shape = { rise: -0.05, bulge: 0.04, cone: 0.14, wave: 0.03 };
    slashArc({ center: pos, yaw, r0: radius * 0.5, r1: radius * 0.88, span, tilt: -0.05, roll: 0.22, from: -1, sweep, fade: 0.45, len: 0.95, boost: boost * 1.35, y: 0.33, shape });
    setTimeoutGame(0.03, () => slashArc({ center: pos, yaw, r0: radius * 0.7, r1: radius * 0.83, span: span * 0.95, tilt: -0.08, roll: 0.26, from: -1, sweep, fade: 0.35, len: 0.7, boost: boost * 0.4, y: 0.43, shadow: false, shape: { ...shape, rise: -0.03 } }));
    setTimeoutGame(0.06, () => slashArc({ center: pos, yaw, r0: radius * 0.56, r1: radius * 0.74, span: span * 0.9, tilt: -0.02, roll: 0.2, from: -1, sweep, fade: 0.35, len: 0.7, boost: boost * 0.35, y: 0.24, shadow: false, shape: { ...shape, rise: -0.07 } }));
    // the flame the edge drags up behind it: a low standing curtain on the blade path (v = 1 at its top edge),
    // so the cut has height as well as width from any angle
    setTimeoutGame(0.015, () => slashArc({ center: pos, yaw, r0: radius * 0.87, r1: radius * 0.87, span: span * 0.97, tilt: -0.05, roll: 0.22, from: -1, sweep, fade: 0.28, len: 0.5, boost: boost * 0.32, y: 0.24, shadow: false, shape: { rise: -0.05, bulge: 0.04, cone: 0.17, wave: 0.02 } }));
    // the light rides the blade path (same easing as the slash head)
    light({ pos: V(pos.x, 0.5, pos.z), intensity: perfect ? 6 : 5, dist: 2.6, dur: sweep + 0.35, atk: 0.04,
      follow: (lp, u) => { const k = easeOut(u * (sweep + 0.35) / sweep, 2.2); const a = -span / 2 + span * Math.min(1, k * 1.25);
        lp.copy(fwdOf(yaw, a)).multiplyScalar(radius * 0.8).add(pos).setY(0.5); } });
    const n = perfect ? 34 : 26;
    for (let k = 0; k < n; k++) {
      const s = k / n, a = -span / 2 + s * span, delay = (1 - Math.pow(1 - s, 1 / 2.2)) * sweep * 0.8;
      setTimeoutGame(delay, () => {
        const dir = fwdOf(yaw, a), tan = tangentOf(yaw, a);
        const p = V(pos.x, 0.42 + rnd(-0.06, 0.12), pos.z).addScaledVector(dir, radius * rnd(0.85, 1.08));
        ember(p, tan.multiplyScalar(rnd(2.5, 5.5)).add(dir.clone().multiplyScalar(rnd(0.6, 1.8))).add(V(0, rnd(0.3, 1.6), 0)), { life: rnd(0.35, 0.85), size: rnd(0.007, 0.012), heat: rnd(0.7, 1), g: 3.5, drag: 1.3 });
        if (k % 3 === 0) darkSmoke(V(pos.x, 0.38, pos.z).addScaledVector(dir, radius * rnd(0.35, 0.6)), dir.multiplyScalar(0.35).add(V(0, 0.15, 0)), { size: rnd(0.3, 0.45), alpha: 0.72 });
      });
    }
  };

  // II · Huyết Toàn: three twisted conical ribbons of streaked energy spinning round the body at
  // different heights, slopes and radii; a black mist annulus turning against them on the floor; void
  // smoke rolled round the feet; embers pulled into the spin.
  api.crimsonVortex = ({ pos, radius, dur, perfect }) => {
    const boost = perfect ? 1.3 : 1, R = radius * (perfect ? 1.2 : 1);
    // the reference: one thick loop of fire, a slightly tilted ellipse at waist height (not a spiral),
    // with a thinner echo just inside it, both whirling at blade speed
    vortexRibbon({ center: pos, dur, spin: 19, boost: boost * 1.15, r0: R * 0.7, r1: R * 0.82, y0: 0.32, y1: 0.46, turns: 0.92, w: 0.3, twist: 0.08, twist0: 0.6, tilt: [0.26, -0.08] });
    vortexRibbon({ center: pos, dur: dur * 0.98, spin: 17, boost: boost * 0.4, phase: 1.1, r0: R * 0.6, r1: R * 0.66, y0: 0.36, y1: 0.42, turns: 0.85, w: 0.1, twist: 0.05, tilt: [0.22, -0.05] });
    // a spray of fine red sparks thrown off the band's rim, tangent plus a little outward, as from a grinding wheel
    for (let k = 0; k < (perfect ? 170 : 130); k++) setTimeoutGame(rnd(0.04, dur * 0.95), () => {
      const a = rnd(0, TAU), d = V(Math.sin(a), 0, Math.cos(a)), tg = V(Math.cos(a), 0, -Math.sin(a)), r = R * rnd(0.74, 0.86);
      const p = V(pos.x, 0.37 + Math.sin(a) * 0.26 * r, pos.z).addScaledVector(d, r);
      ember(p, tg.multiplyScalar(rnd(2.2, 4.2)).addScaledVector(d, rnd(0.4, 1.4)).add(V(0, rnd(-0.2, 0.8), 0)), { life: rnd(0.45, 0.9), size: rnd(0.0055, 0.0095), heat: rnd(0.35, 0.7), g: 1.2, drag: 1.6 }); });
    mistRing({ center: pos, r: R * 1.2, dur: dur + 0.6, rot: -3.5, r0: 0.18 });
    // (no floor ring: in the reference the floor only takes the band's red light)
    light({ pos: V(pos.x, 0.45, pos.z), color: C.crimson_core, intensity: perfect ? 9 : 7, dist: 3.4, dur: dur + 0.25, atk: 0.08, follow: (lp, u) => { const a = u * 40; lp.set(pos.x + Math.sin(a) * R * 0.5, 0.45, pos.z + Math.cos(a) * R * 0.5); } });
    const att = V(pos.x, 0.42, pos.z);
    for (let k = 0; k < (perfect ? 45 : 32); k++) setTimeoutGame(rnd(0, dur * 0.85), () => {
      const a = rnd(0, TAU), r = R * rnd(0.85, 1.25), p = V(pos.x + Math.sin(a) * r, rnd(0.08, 0.8), pos.z + Math.cos(a) * r);
      ember(p, V(Math.cos(a), 0, -Math.sin(a)).multiplyScalar(rnd(2.5, 4.5)), { life: rnd(0.4, 0.75), size: rnd(0.011, 0.018), heat: rnd(0.3, 0.5), g: 0, drag: 0.3, att, swirl: 11, pull: 10 });
    });
    for (let k = 0; k < (perfect ? 420 : 340); k++) setTimeoutGame(rnd(0.05, dur), () => {
      const a = rnd(0, TAU), r = R * rnd(0.6, 1.2), p = V(pos.x + Math.sin(a) * r, rnd(0.05, 0.7), pos.z + Math.cos(a) * r);
      api.dust(p, V(Math.cos(a), 0, -Math.sin(a)).multiplyScalar(rnd(1, 2.4)).add(V(Math.sin(a), 0, Math.cos(a)).multiplyScalar(rnd(0.2, 0.8))), { n: 2, spread: 0.3, heat: [0.1, 0.28], size: [0.009, 0.016] }); });
    for (let k = 0; k < 22; k++) setTimeoutGame(rnd(0, dur * 0.7), () => { const a = rnd(0, TAU), d = V(Math.sin(a), 0, Math.cos(a));
      darkSmoke(V(pos.x, 0.06, pos.z).addScaledVector(d, R * rnd(0.4, 0.9)), V(Math.cos(a), 0, -Math.sin(a)).multiplyScalar(rnd(1.2, 2)), { life: rnd(0.9, 1.4), size: rnd(0.35, 0.55), alpha: 0.78, rise: 0.15, att, swirl: 5, drag: 1.2 }); });
  };

  // III · Phán Quyết: a vertical cleave falling in front of the body...
  api.slamCleave = ({ pos, yaw, sweep, perfect }) => {
    // the reference's airborne crescent: the rising cut of the leap, a big vertical moon of fire swept from
    // beside the feet up past the head on the sword (left) side, in a plane facing a camera in front or behind
    slashArc({ center: pos.clone().add(V(Math.cos(yaw), 0, -Math.sin(yaw)).multiplyScalar(-0.35)), yaw: yaw + 0.25, r0: 0.64, r1: 1.08, span: Math.PI * 0.85, tilt: Math.PI / 2, from: 1, sweep, fade: 0.38, len: 0.85, boost: perfect ? 1.95 : 1.7, y: 0.85, vertical: true, shadow: false });
  };
  // ... and its landing: a white-hot vertical bite down the line of the blow (0.18 s), a column of fire
  // and sparks out of the floor, a broken shock front, lava running out along the joints, hex
  // flagstones thrown up, and fire-lit smoke rolling outward.
  api.slamImpact = ({ at, radius, perfect, yaw = 0 }) => {
    const c = V(at.x, 0, at.z);
    slashArc({ center: c.clone().addScaledVector(fwdOf(yaw, 0), -0.55), yaw, r0: 0.15, r1: 1.35, span: Math.PI * 0.5, from: -1, sweep: 0.05, fade: 0.13, len: 0.9, boost: 0.85, y: 0.02, vertical: true, shadow: false });
    lightShaft({ pos: c, h: perfect ? 1.6 : 1.4, w: 0.9, dur: perfect ? 0.9 : 0.75 });
    firePlume({ pos: c, h: 0.75, w: 0.26, dur: 0.75, layers: 2 });
    firePlume({ pos: c, h: 0.35, w: 0.8, dur: 0.45, layers: 1, delay: 0.02 });
    light({ pos: V(c.x, 0.35, c.z), intensity: perfect ? 4.5 : 3.8, dist: 2.8, dur: 0.75, atk: 0.02 });
    // two flat rings of flame streaks whirling out round the impact (the concept's fiery swirl)
    if (0) vortexRibbon({ center: c, dur: 0.85, spin: 5, boost: 0.9, r0: radius * 0.95, r1: radius * 1.2, y0: 0.03, y1: 0.1, turns: 1.05, w: 0.26, twist: 0.04, twist0: Math.PI / 2, tilt: [0.03, -0.02] });
    if (0) vortexRibbon({ center: c, dur: 0.75, spin: -4, boost: 0.7, phase: 2, r0: radius * 0.7, r1: radius * 0.92, y0: 0.05, y1: 0.16, turns: 0.9, w: 0.2, twist: 0.06, twist0: Math.PI / 2, tilt: [-0.03, 0.03] });
    // (no flat shock rings: in the reference the force reads through the cracks, the column and the lifted stones)
    const mc = moltenCracks({ center: c, radius: radius * 1.75, dur: 1.9, hold: perfect ? 2.0 : 0.2 });
    const nr = perfect ? 22 : 18;
    for (let k = 0; k < nr; k++) { const a = (k / nr) * TAU + rnd(-0.3, 0.3), d = V(Math.sin(a), 0, Math.cos(a));
      rock(V(c.x, 0.03, c.z).addScaledVector(d, rnd(0.08, 0.45)), d.multiplyScalar(rnd(0.7, 2.2)).add(V(0, rnd(2.2, 4.4), 0)), k < 5 ? rnd(0.08, 0.11) : rnd(0.035, 0.07)); }
    // stones lifted into the air and held there by the blade's energy (the reference's hovering debris)
    for (let k = 0; k < (perfect ? 44 : 36); k++) { const a = rnd(0, TAU), d = V(Math.sin(a), 0, Math.cos(a)), rr = rnd(0.5, 2.2);
      pebble(V(c.x, 0.04, c.z).addScaledVector(d, rr), d.clone().multiplyScalar(rnd(0.3, 1.0)).add(V(0, rnd(2, 4), 0)), rnd(0.018, 0.05), rnd(0.25, 1.9) * (1.15 - rr * 0.2), rnd(1.6, 2.6)); }
    for (let k = 0; k < (perfect ? 26 : 20); k++) { const a = rnd(0, TAU), s = rnd(0.05, 0.3);   // sparks riding up the shaft
      ember(V(c.x, rnd(0.05, 0.6), c.z), V(Math.sin(a) * s, rnd(3, 6), Math.cos(a) * s), { life: rnd(0.3, 0.6), size: rnd(0.008, 0.013), heat: rnd(0.75, 1), g: 4, drag: 1.2 }); }
    for (let k = 0; k < (perfect ? 70 : 55); k++) { const a = rnd(0, TAU), s = rnd(0.4, 1.8);     // a wide slow cloud of embers hanging in the air
      ember(V(c.x, 0.05, c.z).addScaledVector(V(Math.sin(a), 0, Math.cos(a)), rnd(0, 0.5)), V(Math.sin(a) * s, rnd(1.2, 3.4), Math.cos(a) * s), { life: rnd(1.0, 2.0), size: rnd(0.008, 0.016), heat: rnd(0.45, 0.85), g: 1.6, drag: 1.4 }); }
    for (let k = 0; k < 45; k++) { const a = rnd(0, TAU), s = rnd(1.5, 3.8);
      ember(V(c.x, 0.03, c.z), V(Math.sin(a) * s, rnd(0.3, 1.5), Math.cos(a) * s), { life: rnd(0.3, 0.6), size: rnd(0.01, 0.016), heat: rnd(0.6, 0.9), g: 6, drag: 1.5 }); }
    for (let k = 0; k < 18; k++) { const a = rnd(0, TAU), d = V(Math.sin(a), 0, Math.cos(a));
      puff(V(c.x, 0.1, c.z).addScaledVector(d, rnd(0, 0.35)), d.multiplyScalar(rnd(0.6, 1.6)).add(V(0, rnd(0.3, 0.9), 0)), { life: rnd(1.2, 2), size: rnd(0.45, 0.75), col: C.shadow_void, alpha: 0.75, drag: 1.5, glow: k < 8 ? 0.6 : 0 }); }
    return mc;
  };

  // IV · Nhật Thực Đoạn Hồn, phase 1: the void forms round the executioner and drinks the light; smoke
  // rolls round its foot and embers spiral into it.
  let eclipseFx = null;
  api.eclipseCompress = ({ pos, dur, radius = 0.82 }) => {
    const grp = new THREE.Group(); grp.position.set(pos.x, 0.45, pos.z);
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), mat(VOIDSPHERE_FRAG, {}, { blend: 'normal', side: THREE.FrontSide, transparent: false }));
    sphere.renderOrder = 1; grp.add(sphere);
    const SU = { uA: { value: 0 }, uRim: { value: 1 } };
    const shell = new THREE.Mesh(new THREE.SphereGeometry(1.03, 48, 32), mat(SHELL_FRAG, SU, { side: THREE.FrontSide, vert: RIM_VERT })); shell.renderOrder = 8; grp.add(shell);
    const CU = { uA: { value: 0 }, uR: { value: 0.55 }, uBurst: { value: 0 } };
    const corona = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat(CORONA_FRAG, CU)); corona.renderOrder = 8; grp.add(corona);
    // the corona's light falling on the floor in front of it, so the halo does not stop dead at the floor line
    const BU = { uA: { value: 0 } };
    const bounce = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat(`uniform float uA; void main(){ vec2 p = vUv * 2.0 - 1.0;
      float g = exp(-dot(p * vec2(1.0, 1.6), p * vec2(1.0, 1.6)) * 2.6); vec3 col = mix(cOrange * 0.8, cGold, g) * g * 0.9;
      gl_FragColor = vec4(col * uA, 1.0); }`, BU));
    bounce.rotation.x = -Math.PI / 2; bounce.renderOrder = 4; scene.add(bounce);
    groundRing({ center: V(pos.x, 0, pos.z), r1: radius * 1.6, dur: dur + 0.2, width: 0.3, col: C.crimson_core, heat: 0.2 });
    const att = V(pos.x, 0.45, pos.z);
    const E = { grp, SU, CU, sphere, shell, corona, radius, att, detonated: false };
    eclipseFx = E;
    light({ pos: V(pos.x, 0.5, pos.z), color: C.eclipse_gold_hot, intensity: 4, dist: 2.4, dur: dur + 0.05, atk: dur * 0.8 });
    const back = V();
    spawn(grp, dur + 2.0, (u, t) => {
      corona.quaternion.copy(camQ());
      back.set(0, 0, -1).applyQuaternion(camQ()).setY(0); if (back.lengthSq() < 1e-4) back.set(0, 0, 1); back.normalize();
      const rr = sphere.scale.x; grp.position.set(pos.x, 0, pos.z).addScaledVector(back, 0.32 + rr * 0.95).setY(rr * 1.02 + 0.04);
      bounce.position.set(grp.position.x, 0.015, grp.position.z).addScaledVector(back, -rr * 0.7); bounce.rotation.z = Math.atan2(back.x, back.z);
      bounce.scale.set(rr * 4.6, rr * 3.6, 1); BU.uA.value = E.grp.visible ? CU.uA.value * (0.5 + 0.8 * CU.uBurst.value) : 0;
      if (u >= 1) scene.remove(bounce);
      // the corona throws sparks along the limb, curling round it (the reference's spiral of light)
      if (rr > 0.2 && SU.uA.value > 0.3 && E.grp.visible) { const qc = camQ(), ex = V(1, 0, 0).applyQuaternion(qc), ey = V(0, 1, 0).applyQuaternion(qc);
        for (let k = 0; k < 4; k++) { const th = rnd(0, TAU), cs = Math.cos(th), sn = Math.sin(th);
          const p = grp.position.clone().addScaledVector(ex, cs * rr * 1.02).addScaledVector(ey, sn * rr * 1.02);
          const tg = ex.clone().multiplyScalar(-sn).addScaledVector(ey, cs).multiplyScalar(rnd(1.2, 2.4)).addScaledVector(ex, cs * 0.6).addScaledVector(ey, sn * 0.6);
          ember(p, tg, { life: rnd(0.25, 0.5), size: rnd(0.006, 0.011), heat: rnd(0.6, 0.95), g: 0.5, drag: 1.5 }); } }
      if (E.detonated) return;              // eclipseDetonate drives the collapse from here
      const r = radius * easeOut(t / dur, 2);
      sphere.scale.setScalar(Math.max(0.001, r)); shell.scale.setScalar(Math.max(0.001, r));
      SU.uA.value = Math.min(1, t / (dur * 0.6));
      corona.scale.setScalar(Math.max(0.001, 2 * r / 0.55)); CU.uA.value = Math.min(1, t / dur);
      for (let k = 0; k < 3; k++) { const a = rnd(0, TAU), b = rnd(-0.6, 0.9), rr = Math.max(r, 0.3) * rnd(1.8, 2.6);
        const p = V(att.x + Math.cos(a) * Math.cos(b) * rr, att.y + Math.sin(b) * rr, att.z + Math.sin(a) * Math.cos(b) * rr);
        ember(p, V().subVectors(att, p).multiplyScalar(rnd(2, 3)), { life: rnd(0.25, 0.4), size: rnd(0.01, 0.016), heat: rnd(0.7, 1), g: 0, drag: 0, att, swirl: 3, pull: 6 }); }
      if (Math.random() < 0.6) { const a = rnd(0, TAU), d = V(Math.sin(a), 0, Math.cos(a));
        darkSmoke(V(pos.x, 0.05, pos.z).addScaledVector(d, Math.max(r, 0.3) * rnd(0.9, 1.2)), V(Math.cos(a), 0, -Math.sin(a)).multiplyScalar(1.4), { size: rnd(0.3, 0.5), alpha: 0.82, att, swirl: 4, rise: 0.05 }); }
    });
    return eclipseFx;
  };
  // ... phase 2: the void collapses, its corona bursts outward, a ring of eclipse fire runs out along the
  // floor with a crimson wave behind it; on totality, tapered blades of light slash the arena.
  api.eclipseDetonate = ({ pos, radius, perfect, totality }) => {
    const c = V(pos.x, 0, pos.z), sc = perfect ? 1.15 : 1;
    if (eclipseFx) {
      const E = eclipseFx; eclipseFx = null; E.detonated = true;
      // the void hangs over the blast while it burns (the concept's held frame), then implodes
      // held 1.3 s (the reference keeps the disc standing while the main fissure runs out), then a 0.3 s implosion
      spawn(new THREE.Group(), 1.65, (u, t) => {
        const c2 = clamp((t - 1.3) / 0.3, 0, 1), k = Math.max(0.001, E.radius * (1 - easeOut(c2, 2)));
        E.sphere.scale.setScalar(k); E.shell.scale.setScalar(k); E.SU.uA.value = 1 - c2;
        E.CU.uBurst.value = Math.min(1, t / 0.4); E.CU.uR.value = 0.55; E.CU.uA.value = (1 - c2) * (1 - 0.3 * Math.min(1, t / 0.3)) * 0.9; E.SU.uRim.value = 0.0;   // the burst reads through the corona alone; no second rim inside it
        if (u >= 1) E.grp.visible = false;
      });
      // a crown of fire on the floor round it

    }
    light({ pos: V(c.x, 0.6, c.z), color: C.eclipse_gold_hot, intensity: totality ? 3.5 : 3, dist: 3, dur: 0.9, atk: 0.015 });
    const DUST_SOOT = new THREE.Color(0.12, 0.085, 0.07);
    // the ground blast: a real detonation does not draw neon circles on the floor; it throws a skirt of dust and soot
    // outward along the ground (fast at first, braked hard by drag), led by one broad, broken heat front that fades within ~0.6 s
    groundRing({ center: c, r1: radius * 1.25 * sc, dur: 0.6, width: 0.32, col: C.eclipse_orange, heat: 0.25, delay: 0.02 });
    { const N = totality ? 56 : 44;
      for (let k = 0; k < N; k++) { const a = (k / N) * Math.PI * 2 + rnd(-0.08, 0.08), dir = V(Math.cos(a), 0, Math.sin(a)), r0 = radius * rnd(0.4, 0.7);
        puff(c.clone().addScaledVector(dir, r0).setY(rnd(0.04, 0.12)), dir.multiplyScalar(rnd(2.4, 3.6)).setY(rnd(0.15, 0.45)),
          { life: rnd(1.0, 1.6), size: rnd(0.5, 0.85), col: DUST_SOOT, alpha: rnd(0.32, 0.45), drag: 3.2, glow: rnd(0.12, 0.25), rise: 0.05 }); } }
    moltenCracks({ center: c, radius: totality ? radius * 1.1 : radius * 0.8, dur: 2.4, hold: 0.6 });
    // the reference's main fissure: one wide lava cut running from the planted blade toward the viewer,
    // drawn in ~0.12 s and cooling over 1.6 s, with a short spike of fire standing on the blade
    { const toCam = cam ? V(cam.position.x - c.x, 0, cam.position.z - c.z) : V(0, 0, 1); if (toCam.lengthSq() < 1e-4) toCam.set(0, 0, 1); toCam.normalize();
      // run it ~16 deg off the camera axis and start it a hand's width to the side, so the kneeling body does not hide it
      { const a0 = 0.28, cx = toCam.x * Math.cos(a0) - toCam.z * Math.sin(a0), cz = toCam.x * Math.sin(a0) + toCam.z * Math.cos(a0); toCam.set(cx, 0, cz); }
      const side = V(-toCam.z, 0, toCam.x);
      const ang = Math.atan2(toCam.z, toCam.x), L = radius * 1.9, W = 0.7, tipP = c.clone().addScaledVector(toCam, 0.2).addScaledVector(side, 0.16), mid = tipP.clone().addScaledVector(toCam, L * 0.45);
      const U = { uDraw: { value: 0 }, uA: { value: 1 } };
      U.uSeed = { value: rnd(0, 40) };
      const m = new THREE.Mesh(new THREE.PlaneGeometry(L, W), mat(FISSURE_FRAG, U));
      m.rotation.set(-Math.PI / 2, 0, -ang); m.position.copy(mid).setY(0.032); m.renderOrder = 8;
      spawn(m, 2.0, (u, t) => { U.uDraw.value = easeOut(t / 0.12, 2) * 1.02; U.uA.value = 1.2 * (t < 0.3 ? 1 : Math.max(0, 1 - (t - 0.3) / 1.7) ** 1.3) * (0.92 + 0.08 * Math.sin(t * 37)); });
      const GU = { uDraw: U.uDraw, uA: { value: 1 } };
      const gm = new THREE.Mesh(new THREE.PlaneGeometry(L * 1.03, W * 0.6), mat(GASH_FRAG, GU, { blend: 'normal' }));
      gm.rotation.copy(m.rotation); gm.position.copy(mid).setY(0.02); gm.renderOrder = 3;
      spawn(gm, 2.6, (u, t) => { GU.uA.value = t < 1.2 ? 1 : Math.max(0, 1 - (t - 1.2) / 1.4); });
      for (let j = 0; j < 24; j++) setTimeoutGame(rnd(0, 0.5), () => { const p = tipP.clone().addScaledVector(toCam, rnd(0.0, L * 0.8)).setY(0.04);
        ember(p, V(rnd(-0.3, 0.3), rnd(0.6, 1.8), rnd(-0.3, 0.3)), { life: rnd(0.5, 1.0), size: rnd(0.007, 0.012), heat: rnd(0.6, 0.95), g: 2, drag: 1.4 }); });
      lightShaft({ pos: tipP, h: 0.62, w: 0.42, dur: 1.1 }); }
    for (let k = 0; k < 150; k++) { const a = rnd(0, TAU), b = rnd(0.05, 0.9), s = rnd(2, 6.5);
      ember(V(c.x, 0.4, c.z), V(Math.cos(a) * Math.cos(b) * s, Math.sin(b) * s, Math.sin(a) * Math.cos(b) * s), { life: rnd(0.5, 1.4), size: rnd(0.012, 0.022), heat: rnd(0.7, 1), g: 3, drag: 1.1 }); }
    for (let k = 0; k < 22; k++) { const a = rnd(0, TAU), d = V(Math.sin(a), 0, Math.cos(a));
      puff(V(c.x, 0.1, c.z).addScaledVector(d, 0.4), d.multiplyScalar(rnd(2, 3.6)).add(V(0, 0.2, 0)), { life: rnd(1, 1.7), size: rnd(0.5, 0.85), col: C.shadow_void, alpha: 0.72, drag: 2.4, glow: 0.05 }); }
    for (let k = 0; k < 9; k++) { const a = rnd(0, TAU), d = V(Math.sin(a), 0, Math.cos(a));
      rock(V(c.x, 0.03, c.z).addScaledVector(d, rnd(0.2, 0.5)), d.multiplyScalar(rnd(1.2, 2.6)).add(V(0, rnd(2, 3.2), 0)), rnd(0.05, 0.085)); }
    if (totality) api.totalityBeams({ center: c, reach: radius * 2.2, n: 12 });
  };
  api.totalityBeams = ({ center, reach, n = 12 }) => {
    for (let k = 0; k < n; k++) {
      const delay = 0.03 + k * 0.024 + rnd(0, 0.02);
      setTimeoutGame(delay, () => {
        // each blade passes near the centre at a fresh angle, so they cross like the concept's star of cuts
        const ang = (k / n) * Math.PI + rnd(-0.1, 0.1), off = rnd(-0.06, 0.06);
        const dir = V(Math.cos(ang), 0, Math.sin(ang)), nrm = V(-dir.z, 0, dir.x);
        const mid = center.clone().addScaledVector(nrm, off);
        const L = reach * rnd(1.5, 1.9), W = rnd(0.18, 0.3), flip = Math.random() < 0.5;
        const U = { uDraw: { value: 0 }, uA: { value: 1 } };
        const m = new THREE.Mesh(new THREE.PlaneGeometry(L, W), mat(BLADE_FRAG, U));
        m.rotation.set(-Math.PI / 2, 0, -ang); m.position.copy(mid).setY(0.03 + k * 0.001); m.renderOrder = 8; if (flip) m.scale.x = -1;
        spawn(m, 0.75, (u, t) => { U.uDraw.value = easeOut(t / 0.07, 2) * 1.02; U.uA.value = t < 0.1 ? 1 : Math.max(0, 1 - (t - 0.1) / 0.6) ** 1.5; });
        const GU = { uDraw: U.uDraw, uA: { value: 1 } };
        const gm = new THREE.Mesh(new THREE.PlaneGeometry(L * 1.02, W * 1.8), mat(GASH_FRAG, GU, { blend: 'normal' }));
        gm.rotation.copy(m.rotation); gm.position.copy(mid).setY(0.018); gm.renderOrder = 3; if (flip) gm.scale.x = -1;
        spawn(gm, 1.4, (u, t) => { GU.uA.value = t < 0.5 ? 1 : Math.max(0, 1 - (t - 0.5) / 0.9); });
        // a third of them also cut upright, so the slash reads from a low camera
        if (k % 6 === 0) { const U2 = { uDraw: U.uDraw, uA: { value: 0.8 } };
          const m2 = new THREE.Mesh(new THREE.PlaneGeometry(L * 0.8, W * 1.6), mat(BLADE_FRAG, U2)); m2.rotation.set(0, -ang, rnd(-0.15, 0.15)); m2.position.copy(mid).setY(rnd(0.25, 0.5)); m2.renderOrder = 8; if (flip) m2.scale.x = -1;
          spawn(m2, 0.5, (u, t) => { U2.uA.value = t < 0.08 ? 0.8 : Math.max(0, 1 - (t - 0.08) / 0.4) ** 2; }); }
        for (let j = 0; j < 9; j++) { const s = rnd(-0.45, 0.45) * L, p = mid.clone().addScaledVector(dir, s).setY(0.05);
          ember(p, nrm.clone().multiplyScalar(rnd(-1.5, 1.5)).add(V(0, rnd(0.8, 2.2), 0)), { life: rnd(0.3, 0.7), size: rnd(0.011, 0.018), heat: 1, g: 5, drag: 1.2 }); }
      });
    }
  };

  // Hit flare at a struck point: a quick star of sparks and a dark puff (the blade's sparks off a body).
  api.dust = (p, v, { n = 1, spread = 0.4, life = [0.5, 1.1], heat = [0.26, 0.42], size = [0.007, 0.012] } = {}) => {
    for (let k = 0; k < n; k++) ember(p, V(v.x + rnd(-spread, spread), v.y + rnd(-spread * 0.5, spread), v.z + rnd(-spread, spread)),
      { life: rnd(life[0], life[1]), size: rnd(size[0], size[1]), heat: rnd(heat[0], heat[1]), g: rnd(-0.3, 0.4), drag: 2.2, alpha: 1 });
  };
  api.hitSpark = ({ p, dir, strength = 1 }) => {
    const n = Math.round(20 * strength);
    for (let k = 0; k < n; k++) { const s = rnd(1.5, 4) * strength; const d = dir.clone().multiplyScalar(s).add(V(rnd(-1.6, 1.6), rnd(-0.3, 1.8), rnd(-1.6, 1.6)));
      ember(p, d, { life: rnd(0.2, 0.5), size: rnd(0.011, 0.018), heat: rnd(0.8, 1), g: 6, drag: 1.6 }); }
    darkSmoke(p.clone(), dir.clone().multiplyScalar(0.6), { size: 0.25, life: 0.7, alpha: 0.55 });
  };
  // Mark detonation on a target: its eclipse marks burst as a small ring of fire.
  api.markBurst = ({ p, stacks }) => {
    for (let k = 0; k < 10 + stacks * 10; k++) { const a = rnd(0, TAU), s = rnd(1, 2.5) * (0.7 + stacks * 0.2);
      ember(V(p.x, p.y, p.z), V(Math.cos(a) * s, rnd(0.2, 1.6), Math.sin(a) * s), { life: rnd(0.3, 0.7), size: rnd(0.012, 0.018), heat: 1, g: 4, drag: 1.3 }); }
    light({ pos: p.clone(), intensity: 3 + stacks * 2, dist: 2, dur: 0.35 });
  };
  api.ember = ember; api.puff = puff; api.light = light; api.darkSmoke = darkSmoke;
  api.noiseTexture = NOISE_TEX.value;

  // game-clock timers (so a delay stretches with slow motion and stops during hitstop)
  const timers = [];
  function setTimeoutGame(delay, fn) { if (delay <= 0) fn(); else timers.push({ t: simT + delay, fn }); }
  api.later = setTimeoutGame;
  api.setCamera = (c) => { cam = c; };
  api.update = (dt) => {
    simT += dt; T.value = simT;
    for (let i = timers.length - 1; i >= 0; i--) if (simT >= timers[i].t) { const f = timers[i].fn; timers.splice(i, 1); f(); }
    for (let i = live.length - 1; i >= 0; i--) {
      const e = live[i]; e.t += dt; const u = Math.min(1, e.t / e.dur);
      e.update(u, e.t, dt);
      if (u >= 1) { scene.remove(e.obj); e.obj.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material !== emMat) o.material.dispose?.(); }); live.splice(i, 1); }
    }
    updateEmbers(dt); updateSmoke(dt); updateRocks(dt); updatePebbles(dt); updateLights(dt);
  };
  return api;
}
