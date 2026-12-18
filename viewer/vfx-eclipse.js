// Eclipse Executioner VFX: the four skills of docs/executioner-vfx, built from procedural meshes and
// shaders only (no textures). Every effect runs on the game clock handed to update(dt): slow motion,
// hitstop and pause stretch shader time, particle physics and fades alike.
//
// Layering follows the concept sheets: an additive bright layer (gold leading edge over a crimson body)
// over a normal-blended dark layer (void smoke, scorch), so the effects read on the dark hex floor
// without washing it out. Colours come from skills_config.json's palette.
import * as THREE from 'three';

const TAU = Math.PI * 2;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth01 = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const easeOut = (x, p = 3) => 1 - Math.pow(1 - clamp(x, 0, 1), p);
const rnd = (a, b) => a + Math.random() * (b - a);

const NOISE = /* glsl */`
  float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ s += a * vn(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
`;

export function createEclipseVFX({ scene, palette }) {
  const C = Object.fromEntries(Object.entries(palette).map(([k, v]) => [k, new THREE.Color(v)]));
  const VOID = new THREE.Color('#050204');
  const PAL = /* glsl */`
    const vec3 cCrimson = vec3(${C.crimson_core.toArray().map(x => x.toFixed(4)).join(',')});
    const vec3 cBlood = vec3(${C.blood_dark.toArray().map(x => x.toFixed(4)).join(',')});
    const vec3 cShadow = vec3(${C.shadow_void.toArray().map(x => x.toFixed(4)).join(',')});
    const vec3 cGold = vec3(${C.eclipse_gold_hot.toArray().map(x => x.toFixed(4)).join(',')});
    const vec3 cOrange = vec3(${C.eclipse_orange.toArray().map(x => x.toFixed(4)).join(',')});
    const vec3 cHot = vec3(${C.ember_white_core.toArray().map(x => x.toFixed(4)).join(',')});
  `;
  const T = { value: 0 }; // effect clock (game time)
  let simT = 0;
  const live = []; // { obj, t, dur, update(u, t, dt), done? }
  function spawn(obj, dur, update) { scene.add(obj); const e = { obj, t: 0, dur, update }; live.push(e); return e; }
  const mat = (frag, uniforms, { blend = 'add', side = THREE.DoubleSide, vert = null, depthTest = true } = {}) => new THREE.ShaderMaterial({
    uniforms: { uTime: T, ...uniforms }, transparent: true, depthWrite: false, depthTest, side,
    blending: blend === 'add' ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: vert || `varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform float uTime; varying vec2 vUv; varying vec3 vW; ${NOISE} ${PAL} ${frag}`,
  });

  // ------------------------------------------------------------------ particles
  // Embers: velocity-stretched additive streaks whose colour cools along their life (white-hot core ->
  // gold -> molten orange -> crimson), with gravity, drag, an optional swirl attractor and a floor bounce.
  const EM = 1400;
  const emGeo = new THREE.InstancedBufferGeometry();
  emGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0]), 3)); emGeo.setIndex([0, 1, 2, 1, 3, 2]);
  const eP = new Float32Array(EM * 3), eV = new Float32Array(EM * 3), eA = new Float32Array(EM * 4); // life u, size, heat, alpha
  const dynA = (a, n) => { const t = new THREE.InstancedBufferAttribute(a, n); t.setUsage(THREE.DynamicDrawUsage); return t; };
  emGeo.setAttribute('iP', dynA(eP, 3)); emGeo.setAttribute('iV', dynA(eV, 3)); emGeo.setAttribute('iA', dynA(eA, 4)); emGeo.instanceCount = EM;
  const emMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute vec3 iP, iV; attribute vec4 iA; varying vec2 vQ; varying vec4 vA;
      void main(){ vA = iA; vQ = position.xy;
        vec4 c = viewMatrix * vec4(iP, 1.0); vec3 vv = (viewMatrix * vec4(iV, 0.0)).xyz;
        vec2 d = vv.xy; float sp = length(d); d = sp > 1e-4 ? d / sp : vec2(0.0, 1.0);
        float len = iA.y * (1.0 + sp * 0.045 / max(iA.y, 1e-3));   // the streak is the distance travelled in ~45 ms
        vec2 side = vec2(-d.y, d.x);
        c.xy += side * position.x * iA.y - d * position.y * len;
        gl_Position = projectionMatrix * c; }`,
    fragmentShader: `${PAL} varying vec2 vQ; varying vec4 vA;
      void main(){ float across = 1.0 - abs(vQ.x) * 2.0; float along = 1.0 - vQ.y;
        float a = pow(max(across, 0.0), 1.6) * smoothstep(0.0, 0.25, along) * vA.w;
        float h = vA.z * (1.0 - vA.x);            // heat left
        vec3 col = h > 0.66 ? mix(cGold, cHot, (h - 0.66) / 0.34) : h > 0.33 ? mix(cOrange, cGold, (h - 0.33) / 0.33) : mix(cCrimson * 0.8, cOrange, h / 0.33);
        gl_FragColor = vec4(col * a * (0.6 + 1.6 * h), 1.0); }`,
  });
  const embers = new THREE.Mesh(emGeo, emMat); embers.frustumCulled = false; embers.renderOrder = 6; scene.add(embers);
  const em = Array.from({ length: EM }, () => ({ on: false, t: 0, life: 1, g: 0, drag: 0, att: null, swirl: 0, pull: 0 }));
  let emI = 0;
  function ember(p, v, { life = 0.6, size = 0.012, heat = 1, g = 4.5, drag = 0.6, att = null, swirl = 0, pull = 0, alpha = 1 } = {}) {
    const i = emI; emI = (emI + 1) % EM; const e = em[i];
    Object.assign(e, { on: true, t: 0, life, g, drag, att, swirl, pull });
    eP.set([p.x, p.y, p.z], i * 3); eV.set([v.x, v.y, v.z], i * 3); eA.set([0, size, heat, alpha], i * 4);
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
      eA[i * 4 + 3] = (u < 0.08 ? u / 0.08 : 1) * (1 - u * u);
    }
    emGeo.attributes.iP.needsUpdate = emGeo.attributes.iV.needsUpdate = emGeo.attributes.iA.needsUpdate = true;
  }

  // Smoke and mist: soft normal-blended billboards with a fbm body that churns as it rises and spreads.
  const SM = 260;
  const smGeo = new THREE.InstancedBufferGeometry();
  smGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0]), 3)); smGeo.setIndex([0, 1, 2, 1, 3, 2]);
  const sP = new Float32Array(SM * 3), sA = new Float32Array(SM * 4), sC = new Float32Array(SM * 3); // u, size, seed, alpha | colour
  smGeo.setAttribute('iP', dynA(sP, 3)); smGeo.setAttribute('iA', dynA(sA, 4)); smGeo.setAttribute('iC', dynA(sC, 3)); smGeo.instanceCount = SM;
  const smMat = new THREE.ShaderMaterial({
    uniforms: { uTime: T }, transparent: true, depthWrite: false,
    vertexShader: `attribute vec3 iP, iC; attribute vec4 iA; varying vec2 vQ; varying vec4 vA; varying vec3 vC;
      void main(){ vA = iA; vC = iC; vQ = position.xy; vec4 c = viewMatrix * vec4(iP, 1.0);
        float s = iA.y * (0.55 + 0.75 * sqrt(iA.x)); float r = iA.z * 6.28 + iA.x * 0.8;
        c.xy += mat2(cos(r), -sin(r), sin(r), cos(r)) * position.xy * s; gl_Position = projectionMatrix * c; }`,
    fragmentShader: `uniform float uTime; varying vec2 vQ; varying vec4 vA; varying vec3 vC; ${NOISE}
      void main(){ vec2 p = vQ * 2.0; float r = length(p);
        float n = fbm(p * 1.6 + vA.z * 31.0 + vec2(0.0, -vA.x * 1.5));
        float body = smoothstep(1.0, 0.25, r + (n - 0.5) * 0.7);
        float a = body * vA.w * (1.0 - vA.x) * smoothstep(0.0, 0.12, vA.x);
        if (a < 0.004) discard;
        gl_FragColor = vec4(vC * (0.75 + 0.5 * n), a); }`,
  });
  const smoke = new THREE.Mesh(smGeo, smMat); smoke.frustumCulled = false; smoke.renderOrder = 5; scene.add(smoke);
  const sm = Array.from({ length: SM }, () => ({ on: false, t: 0, life: 1, v: V(), a0: 1, drag: 1 }));
  let smI = 0;
  function puff(p, v, { life = 1.2, size = 0.4, col = C.shadow_void, alpha = 0.6, drag = 1.2 } = {}) {
    const i = smI; smI = (smI + 1) % SM; const s = sm[i];
    Object.assign(s, { on: true, t: 0, life, a0: alpha, drag }); s.v.copy(v);
    sP.set([p.x, p.y, p.z], i * 3); sA.set([0, size, Math.random(), alpha], i * 4); sC.set([col.r, col.g, col.b], i * 3);
  }
  function updateSmoke(dt) {
    for (let i = 0; i < SM; i++) {
      const s = sm[i]; if (!s.on) continue;
      s.t += dt; const u = s.t / s.life; if (u >= 1) { s.on = false; sA[i * 4 + 3] = 0; continue; }
      s.v.multiplyScalar(Math.exp(-s.drag * dt)); s.v.y += 0.08 * dt;
      sP[i * 3] += s.v.x * dt; sP[i * 3 + 1] += s.v.y * dt; sP[i * 3 + 2] += s.v.z * dt;
      sA[i * 4] = u;
    }
    smGeo.attributes.iP.needsUpdate = smGeo.attributes.iA.needsUpdate = smGeo.attributes.iC.needsUpdate = true;
  }

  // Rock chunks: angular slabs of the hex floor, hot on their broken faces, cooling as they fly.
  const RK = 48;
  const rkGeo = new THREE.IcosahedronGeometry(1, 0); rkGeo.scale(1, 0.45, 0.8);
  const rkMat = new THREE.MeshStandardMaterial({ color: 0x2b2b2e, roughness: 0.85, metalness: 0, flatShading: true });
  rkMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = T;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float iHeat; varying float vHeat; varying vec3 vLP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHeat = iHeat; vLP = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vHeat; varying vec3 vLP; ${PAL}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float under = smoothstep(0.1, -0.35, vLP.y);       // the broken underside glows, the floor face stays stone
        totalEmissiveRadiance += mix(cCrimson, mix(cOrange, cGold, vHeat), vHeat) * under * vHeat * 2.5;`);
  };
  const rocks = new THREE.InstancedMesh(rkGeo, rkMat, RK); rocks.castShadow = true; rocks.frustumCulled = false; rocks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const rkHeat = new Float32Array(RK); rkGeo.setAttribute('iHeat', new THREE.InstancedBufferAttribute(rkHeat, 1)); rkGeo.attributes.iHeat.setUsage(THREE.DynamicDrawUsage);
  scene.add(rocks);
  const rk = Array.from({ length: RK }, () => ({ on: false, p: V(0, -5, 0), v: V(), q: new THREE.Quaternion(), w: V(), s: V(1, 1, 1), t: 0, heat: 0 }));
  let rkI = 0; const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
  for (let i = 0; i < RK; i++) rocks.setMatrixAt(i, _m.compose(rk[i].p, rk[i].q, V(0.001, 0.001, 0.001)));
  function rock(p, v, size) {
    const r = rk[rkI]; rkI = (rkI + 1) % RK;
    Object.assign(r, { on: true, t: 0, heat: 1 }); r.p.copy(p); r.v.copy(v); r.s.set(size * rnd(0.8, 1.3), size * rnd(0.6, 1), size * rnd(0.8, 1.2));
    r.q.setFromEuler(_e.set(rnd(0, TAU), rnd(0, TAU), rnd(0, TAU))); r.w.set(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar(12);
  }
  function updateRocks(dt) {
    for (let i = 0; i < RK; i++) {
      const r = rk[i]; if (!r.on) continue;
      r.t += dt; r.heat = Math.max(0, 1 - r.t / 1.6);
      r.v.y -= 9.8 * dt; r.p.addScaledVector(r.v, dt);
      const hh = r.s.y * 0.45;
      if (r.p.y < hh) { r.p.y = hh; if (r.v.y < 0) r.v.y *= -0.3; r.v.x *= 0.62; r.v.z *= 0.62; r.w.multiplyScalar(0.6); }
      r.q.multiply(_q.setFromEuler(_e.set(r.w.x * dt, r.w.y * dt, r.w.z * dt)));
      const sink = Math.max(0, r.t - 3.2) * 0.12; // settle into the floor and leave
      if (r.t > 4.5) r.on = false;
      rocks.setMatrixAt(i, _m.compose(V(r.p.x, r.p.y - sink, r.p.z), r.q, r.on ? r.s : V(0.001, 0.001, 0.001)));
      rkHeat[i] = r.heat;
    }
    rocks.instanceMatrix.needsUpdate = true; rkGeo.attributes.iHeat.needsUpdate = true;
  }

  // ------------------------------------------------------------------ building blocks
  // An arc ribbon: an annular sector, u along the sweep (0 start -> 1 end), v across (0 inner -> 1 outer).
  function arcGeo(r0, r1, span, segs = 72, rows = 8) {
    const pos = [], uv = [], idx = [];
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= segs; i++) {
      const u = i / segs, v = j / rows, a = u * span, r = r0 + (r1 - r0) * v;
      pos.push(Math.sin(a) * r, 0, Math.cos(a) * r); uv.push(u, v);
    }
    for (let j = 0; j < rows; j++) for (let i = 0; i < segs; i++) { const a = j * (segs + 1) + i, b = a + segs + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    return g;
  }
  // The bright slash: a comet along u. The leading edge is white-hot gold, the body crimson with
  // fibres scrolling backwards along the cut, the outer rim (the blade path) gold, the inner edge
  // thinning to nothing. After the swing the whole ribbon erodes from its tail.
  const SLASH_FRAG = /* glsl */`uniform float uHead, uLen, uFade, uBoost, uRimOuter;
    void main(){
      float d = uHead - vUv.x; if (d < -0.002) discard;
      float tr = clamp(1.0 - d / uLen, 0.0, 1.0);
      float v = vUv.y, across = uRimOuter > 0.5 ? v : 1.0 - abs(v * 2.0 - 1.0);
      float fib = fbm(vec2(vUv.x * 26.0 + uTime * 3.0, v * 6.0));
      float streak = smoothstep(0.35, 0.85, fbm(vec2(vUv.x * 9.0 - d * 14.0, v * 17.0)));
      float body = pow(tr, 1.4) * smoothstep(0.0, 0.55, across) * (0.55 + 0.6 * fib);
      float edge = exp(-max(d, 0.0) * 60.0) * smoothstep(0.1, 0.9, across);
      float rim = pow(across, 9.0) * pow(tr, 0.7);
      float erode = smoothstep(uFade - 0.08, uFade + 0.08, fib * 0.6 + tr * 0.5 + 0.05);
      vec3 col = mix(cBlood, cCrimson, smoothstep(0.1, 0.8, across)) * body * 1.6;
      col += cGold * (rim * 1.4 + streak * body * 0.5) + cHot * edge * 1.8;
      col *= erode * uBoost;
      gl_FragColor = vec4(col, 1.0); }`;
  // Its shadow: the void smoke the cut drags along its inner side (normal blending, so it darkens).
  const SHADOW_FRAG = /* glsl */`uniform float uHead, uLen, uFade, uA;
    void main(){
      float d = uHead - vUv.x; if (d < 0.0) discard;
      float tr = clamp(1.0 - d / (uLen * 1.4), 0.0, 1.0);
      float n = fbm(vec2(vUv.x * 14.0 - uTime * 0.8, vUv.y * 4.0 + uTime * 0.6));
      float a = tr * smoothstep(1.0, 0.2, vUv.y) * smoothstep(0.0, 0.2, vUv.y) * smoothstep(uFade, uFade + 0.25, n) * uA;
      gl_FragColor = vec4(cShadow * (0.7 + 0.6 * n), a * 0.85); }`;

  function slashArc({ center, yaw, r0, r1, span, tilt = 0, roll = 0, from = -1, sweep, fade, len = 0.55, boost = 1, shadow = true, y = 0, vertical = false }) {
    // `from` = which side the sweep starts on (-1 right-to-left as seen from behind the character)
    const g = arcGeo(r0, r1, span);
    const grp = new THREE.Group(); grp.position.copy(center); grp.position.y += y;
    const inner = new THREE.Group(); grp.add(inner);
    if (vertical) { inner.rotation.set(0, yaw + Math.PI / 2, 0); inner.rotateZ(-Math.PI / 2); inner.rotateY(-span / 2 + Math.PI / 2 + tilt); }
    else { inner.rotation.set(tilt, yaw - span / 2, roll); }
    const U = { uHead: { value: 0 }, uLen: { value: len }, uFade: { value: 0 }, uBoost: { value: boost }, uRimOuter: { value: 1 } };
    const m = new THREE.Mesh(g, mat(SLASH_FRAG, U)); m.renderOrder = 7;
    if (from > 0) { m.scale.x = -1; }
    inner.add(m);
    let SU = null;
    if (shadow) {
      SU = { uHead: U.uHead, uLen: { value: len }, uFade: { value: 0 }, uA: { value: 1 } };
      const s = new THREE.Mesh(arcGeo(r0 * 0.9, r0 + (r1 - r0) * 0.55, span), mat(SHADOW_FRAG, SU, { blend: 'normal' })); s.renderOrder = 6;
      s.position.y = -0.03; if (from > 0) s.scale.x = -1; inner.add(s);
    }
    const tot = sweep + fade;
    spawn(grp, tot, (u, t) => {
      U.uHead.value = 1.25 * easeOut(t / sweep, 2.2);
      const f = clamp((t - sweep * 0.7) / fade, 0, 1);
      U.uFade.value = f * 1.15;
      if (SU) { SU.uFade.value = f * 0.9; SU.uA.value = 1 - f * f; }
    });
    return grp;
  }

  // A flat ring on the floor: a shock front with a hot thin leading edge and a darker wake inside it.
  const RING_FRAG = /* glsl */`uniform float uR, uW, uA, uHeat; uniform vec3 uC;
    void main(){
      vec2 p = vUv * 2.0 - 1.0; float r = length(p);
      float n = fbm(vec2(atan(p.y, p.x) * 6.0, r * 8.0 - uTime * 2.0));
      float d = (uR - r) / uW;                       // 0 at the front, 1 a ring-width behind it
      if (d < -0.15 || d > 1.0) discard;
      float front = exp(-max(d, 0.0) * 9.0) * smoothstep(-0.15, 0.0, d);
      float wake = smoothstep(1.0, 0.1, d) * (0.4 + 0.8 * n);
      vec3 col = uC * wake * 0.9 + mix(uC, cHot, uHeat) * front * (1.4 + n);
      gl_FragColor = vec4(col * uA, 1.0); }`;
  function groundRing({ center, r1, dur, width = 0.25, col = C.eclipse_gold_hot, heat = 0.6, delay = 0, y = 0.012 }) {
    const size = r1 * 2.3;
    const U = { uR: { value: 0 }, uW: { value: width / (size / 2) }, uA: { value: 1 }, uHeat: { value: heat }, uC: { value: col.clone() } };
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat(RING_FRAG, U)); m.rotation.x = -Math.PI / 2; m.position.set(center.x, y, center.z); m.renderOrder = 4;
    m.visible = delay <= 0;
    spawn(m, dur + delay, (u, t) => {
      const k = clamp((t - delay) / dur, 0, 1); m.visible = t >= delay;
      U.uR.value = easeOut(k, 3) * (r1 / (size / 2)); U.uA.value = (1 - k) ** 1.5;
    });
    return m;
  }

  // Molten cracks: a voronoi-edge network plus radial fault lines, revealed outward from the impact,
  // glowing at ~1300 K (gold) when fresh and cooling through orange to crimson to a dark scorch.
  const CRACK_FRAG = /* glsl */`uniform float uReveal, uCool, uR, uA, uSeed;
    vec2 h22(vec2 p){ p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
    float vor(vec2 x){ vec2 n = floor(x), f = fract(x); float m1 = 8.0, m2 = 8.0;
      for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++){ vec2 g = vec2(i, j); vec2 o = h22(n + g + uSeed); vec2 r = g + o - f; float d = dot(r, r);
        if (d < m1){ m2 = m1; m1 = d; } else if (d < m2) m2 = d; }
      return sqrt(m2) - sqrt(m1); }
    void main(){
      vec2 p = vUv * 2.0 - 1.0; float r = length(p), a = atan(p.y, p.x);
      float w = fbm(p * 3.0 + uSeed) - 0.5;
      float cell = vor(p * 5.5 + w * 0.8);
      float radial = abs(sin(a * 5.0 + w * 3.0 + uSeed)) ;          // a handful of long faults
      float fault = smoothstep(0.06, 0.0, radial * (0.35 + r)) * smoothstep(1.0, 0.1, r);
      float crack = max(smoothstep(0.075, 0.0, cell) * smoothstep(1.0, 0.35, r), fault);
      crack *= smoothstep(uReveal, uReveal - 0.12, r + w * 0.15);   // grows from the centre
      if (crack < 0.01) discard;
      float heat = (1.0 - uCool) * smoothstep(1.1, 0.0, r * (0.6 + uCool));
      vec3 col = heat > 0.5 ? mix(cOrange, cGold, (heat - 0.5) * 2.0) : mix(cCrimson * 0.6, cOrange, heat * 2.0);
      col = mix(col, cHot, smoothstep(0.85, 1.0, heat) * 0.6);
      gl_FragColor = vec4(col * crack * (0.4 + 1.8 * heat) * uA, 1.0); }`;
  const SCORCH_FRAG = /* glsl */`uniform float uReveal, uA, uSeed;
    void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p); float n = fbm(p * 4.0 + uSeed);
      float a = smoothstep(1.0, 0.2, r + (n - 0.5) * 0.5) * smoothstep(uReveal + 0.1, uReveal - 0.2, r) * uA;
      gl_FragColor = vec4(cShadow * 0.6, a * 0.7); }`;
  function moltenCracks({ center, radius, dur = 1.8, hold = 0, scorch = true, seed = Math.random() * 50 }) {
    const size = radius * 2;
    const U = { uReveal: { value: 0 }, uCool: { value: 0 }, uR: { value: radius }, uA: { value: 1 }, uSeed: { value: seed } };
    const grp = new THREE.Group(); grp.position.set(center.x, 0, center.z); grp.rotation.y = Math.random() * TAU;
    let SU = null;
    if (scorch) {
      SU = { uReveal: U.uReveal, uA: { value: 1 }, uSeed: U.uSeed };
      const s = new THREE.Mesh(new THREE.PlaneGeometry(size * 0.9, size * 0.9), mat(SCORCH_FRAG, SU, { blend: 'normal' })); s.rotation.x = -Math.PI / 2; s.position.y = 0.006; s.renderOrder = 2; grp.add(s);
    }
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat(CRACK_FRAG, U)); m.rotation.x = -Math.PI / 2; m.position.y = 0.009; m.renderOrder = 3; grp.add(m);
    spawn(grp, dur + hold + 0.6, (u, t) => {
      U.uReveal.value = 1.25 * easeOut(t / 0.22, 2);
      U.uCool.value = clamp((t - hold) / dur, 0, 1) ** 0.8;
      U.uA.value = 1 - clamp((t - hold - dur) / 0.6, 0, 1);
      if (SU) SU.uA.value = U.uA.value;
    });
    return { U, grp };
  }

  // A band of a vortex: an open cylinder strip turning about Y, streaked like a slash along its length.
  const BAND_FRAG = /* glsl */`uniform float uA, uHead, uBoost;
    void main(){
      float d = fract(uHead - vUv.x);                 // the strip is a comet chasing itself round the circle
      float tr = pow(1.0 - d, 2.2);
      float v = vUv.y, across = 1.0 - abs(v * 2.0 - 1.0);
      float fib = fbm(vec2(vUv.x * 30.0 + uTime * 6.0, v * 5.0));
      float body = tr * smoothstep(0.0, 0.7, across) * (0.5 + 0.7 * fib);
      float rim = pow(v, 10.0) * tr;
      float head = exp(-d * 30.0) * across;
      vec3 col = mix(cBlood, cCrimson, across) * body * 1.5 + cGold * rim * 1.3 + cHot * head * 1.2;
      gl_FragColor = vec4(col * uA * uBoost, 1.0); }`;
  function vortexBand({ center, r, h, y, span = TAU * 0.85, spin, dur, tilt = 0, phase = 0, boost = 1 }) {
    const g = new THREE.CylinderGeometry(r, r * 1.04, h, 96, 1, true, 0, span);
    const U = { uA: { value: 0 }, uHead: { value: 0 }, uBoost: { value: boost } };
    const m = new THREE.Mesh(g, mat(BAND_FRAG, U)); m.renderOrder = 7;
    const grp = new THREE.Group(); grp.position.set(center.x, y, center.z); grp.rotation.set(tilt, 0, tilt * 0.6); grp.add(m);
    spawn(grp, dur, (u, t) => {
      m.rotation.y = phase + spin * t;
      U.uHead.value = 1.0;
      U.uA.value = smooth01(u / 0.12) * (1 - smooth01((u - 0.6) / 0.4));
    });
    return grp;
  }
  // A floor annulus of dark mist turning against the vortex.
  const MIST_FRAG = /* glsl */`uniform float uA, uRot, uR0, uR1;
    void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p), a = atan(p.y, p.x) + uRot;
      float n = fbm(vec2(a * 3.0, r * 6.0 - uTime * 0.5));
      float band = smoothstep(uR0, uR0 + 0.2, r) * smoothstep(uR1, uR1 - 0.25, r);
      float al = band * smoothstep(0.3, 0.75, n) * uA;
      gl_FragColor = vec4(cShadow * (0.6 + 0.8 * n), al * 0.8); }`;
  function mistRing({ center, r, dur, rot }) {
    const U = { uA: { value: 0 }, uRot: { value: 0 }, uR0: { value: 0.25 }, uR1: { value: 1.0 } };
    const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), mat(MIST_FRAG, U, { blend: 'normal' })); m.rotation.x = -Math.PI / 2; m.position.set(center.x, 0.02, center.z); m.renderOrder = 3;
    spawn(m, dur, (u, t) => { U.uRot.value = rot * t; U.uA.value = smooth01(u / 0.15) * (1 - smooth01((u - 0.55) / 0.45)); U.uR0.value = 0.25 + 0.2 * u; });
  }

  // The eclipse: a void sphere drawn back-faces only, so it sits behind the executioner like a hole
  // in the world; its Fresnel rim burns molten gold and flickers like a corona.
  const VOIDSPHERE_FRAG = /* glsl */`uniform float uA, uRim; varying vec3 vN, vV;
    void main(){ float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
      float n = fbm(vec2(atan(vN.y, vN.x) * 3.0, uTime * 1.5 + f * 3.0));
      float rim = pow(f, 3.0) * (0.7 + 0.8 * n);
      vec3 col = mix(vec3(${VOID.toArray().map(x => x.toFixed(4)).join(',')}), cGold * 1.6 + cHot * pow(f, 8.0), clamp(rim * uRim, 0.0, 1.0));
      gl_FragColor = vec4(col, uA * clamp(0.92 + rim, 0.0, 1.0)); }`;
  const VOID_VERT = `varying vec2 vUv; varying vec3 vW; varying vec3 vN, vV; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
    vN = normalize(mat3(modelMatrix) * normal); vV = cameraPosition - w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
  // The corona: a camera-facing ring of flame tongues around the sphere's silhouette.
  const CORONA_FRAG = /* glsl */`uniform float uA, uR, uBurst;
    void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p), a = atan(p.y, p.x);
      float n = fbm(vec2(a * 4.0, r * 3.0 - uTime * 3.0)), n2 = fbm(vec2(a * 9.0 + 3.0, r * 5.0 - uTime * 5.0));
      float reach = uR + (0.08 + 0.22 * uBurst) * (n * 0.7 + n2 * 0.5);
      float f = smoothstep(reach, uR, r) * smoothstep(uR - 0.06, uR, r);
      if (f < 0.01) discard;
      vec3 col = mix(cOrange, cGold, f) + cHot * pow(f, 4.0);
      gl_FragColor = vec4(col * f * uA * 1.4, 1.0); }`;

  // A beam slice of the totality: a long, thin blade of light lying across the arena that draws itself
  // from one end to the other, holds, then thins away.
  const BEAM_FRAG = /* glsl */`uniform float uDraw, uA;
    void main(){ float x = vUv.x, y = abs(vUv.y * 2.0 - 1.0);
      if (x > uDraw) discard;
      float n = fbm(vec2(x * 40.0 - uTime * 8.0, vUv.y * 3.0));
      float core = exp(-y * 14.0), body = exp(-y * 3.5) * (0.5 + 0.7 * n);
      float tip = exp(-(uDraw - x) * 25.0);
      float ends = smoothstep(0.0, 0.04, x) * smoothstep(1.0, 0.9, x);
      vec3 col = cCrimson * body * 1.3 + mix(cGold, cHot, core) * core * 1.6 + cHot * tip * core;
      gl_FragColor = vec4(col * uA * ends, 1.0); }`;

  // ------------------------------------------------------------------ the skills
  const api = {};
  const tangentOf = (yaw, a) => V(Math.cos(yaw + a), 0, -Math.sin(yaw + a));

  // I · Nguyệt Trảm: a flat crescent sweeping round the front of the body at waist height.
  api.crescentCleave = ({ pos, yaw, radius, spanDeg, sweep, perfect }) => {
    const span = spanDeg * Math.PI / 180, boost = perfect ? 1.5 : 1;
    slashArc({ center: pos, yaw, r0: radius * 0.22, r1: radius, span, tilt: -0.1, roll: 0.16, from: -1, sweep, fade: 0.34, len: 0.6, boost, y: 0.42 });
    // a thinner echo just above, a beat behind (the second edge of the crescent in the concept)
    setTimeoutGame(0.03, () => slashArc({ center: pos, yaw, r0: radius * 0.62, r1: radius * 0.92, span: span * 0.92, tilt: -0.14, roll: 0.2, from: -1, sweep, fade: 0.26, len: 0.4, boost: boost * 0.6, y: 0.5, shadow: false }));
    // embers flung along the swing's tangent, from the blade path
    const n = perfect ? 20 : 15;
    for (let k = 0; k < n; k++) {
      const s = k / n, a = -span / 2 + s * span, delay = s * sweep;
      setTimeoutGame(delay, () => {
        const dir = V(Math.sin(yaw + a), 0, Math.cos(yaw + a)), tan = tangentOf(yaw, a).multiplyScalar(-1);
        const p = V(pos.x, 0.45 + rnd(-0.08, 0.1), pos.z).addScaledVector(dir, radius * rnd(0.7, 1.0));
        ember(p, tan.multiplyScalar(rnd(2.5, 5)).add(dir.clone().multiplyScalar(rnd(0.5, 1.5))).add(V(0, rnd(0.3, 1.4), 0)), { life: rnd(0.35, 0.8), size: rnd(0.008, 0.014), heat: rnd(0.7, 1), g: 3.5, drag: 1.4 });
      });
    }
    for (let k = 0; k < 6; k++) { const a = rnd(-span / 2, span / 2), dir = V(Math.sin(yaw + a), 0, Math.cos(yaw + a));
      setTimeoutGame(sweep * (k / 6), () => puff(V(pos.x, 0.35, pos.z).addScaledVector(dir, radius * rnd(0.3, 0.6)), dir.multiplyScalar(0.3), { life: 0.9, size: 0.35, alpha: 0.45 })); }
  };

  // II · Huyết Toàn: three bands spinning about the body, a counter-turning mist on the floor, embers
  // spiralling inward and floor dust thrown outward.
  api.crimsonVortex = ({ pos, radius, dur, perfect }) => {
    const boost = perfect ? 1.5 : 1, sc = perfect ? 1.2 : 1;
    vortexBand({ center: pos, r: radius * 0.62 * sc, h: 0.16, y: 0.42, spin: 26, dur, tilt: 0.06, phase: 0, boost });
    vortexBand({ center: pos, r: radius * 0.82 * sc, h: 0.1, y: 0.3, spin: 21, dur: dur * 1.05, tilt: -0.08, phase: 2.1, boost: boost * 0.85 });
    vortexBand({ center: pos, r: radius * 0.45 * sc, h: 0.09, y: 0.58, spin: 31, dur: dur * 0.9, tilt: 0.12, phase: 4.2, boost: boost * 0.7 });
    mistRing({ center: pos, r: radius * 1.05 * sc, dur: dur + 0.5, rot: -4 });
    const att = V(pos.x, 0.4, pos.z);
    for (let k = 0; k < (perfect ? 70 : 50); k++) setTimeoutGame(rnd(0, dur * 0.8), () => {
      const a = rnd(0, TAU), r = radius * rnd(0.8, 1.15) * sc, p = V(pos.x + Math.sin(a) * r, rnd(0.1, 0.7), pos.z + Math.cos(a) * r);
      const t = V(Math.cos(a), 0, -Math.sin(a)).multiplyScalar(rnd(2.5, 4));
      ember(p, t, { life: rnd(0.4, 0.7), size: rnd(0.007, 0.012), heat: rnd(0.6, 1), g: 0, drag: 0.3, att, swirl: 10, pull: 9 });
    });
    for (let k = 0; k < 16; k++) { const a = rnd(0, TAU), d = V(Math.sin(a), 0, Math.cos(a));
      puff(V(pos.x, 0.05, pos.z).addScaledVector(d, radius * 0.3), d.multiplyScalar(rnd(1.2, 2)).add(V(0, 0.1, 0)), { life: rnd(0.8, 1.2), size: rnd(0.3, 0.5), col: new THREE.Color(0.22, 0.2, 0.2), alpha: 0.35, drag: 2.2 }); }
  };

  // III · Phán Quyết: a vertical cleave falling in front of the body.
  api.slamCleave = ({ pos, yaw, sweep, perfect }) => {
    slashArc({ center: pos, yaw, r0: 0.25, r1: 0.95, span: Math.PI * 0.62, tilt: 0, from: -1, sweep, fade: 0.3, len: 0.7, boost: perfect ? 1.5 : 1, y: 0.08, vertical: true });
  };
  // ... and its landing: shock ring, molten cracks, flung slabs, a column of sparks, heat smoke.
  api.slamImpact = ({ at, radius, perfect }) => {
    const c = V(at.x, 0, at.z);
    groundRing({ center: c, r1: radius * 1.1, dur: 0.45, width: 0.3, col: C.eclipse_gold_hot, heat: 0.8 });
    groundRing({ center: c, r1: radius * 1.4, dur: 0.6, width: 0.2, col: C.crimson_core, heat: 0.1, delay: 0.05 });
    const mc = moltenCracks({ center: c, radius: radius * 0.95, dur: 1.8, hold: perfect ? 2.0 : 0.15 });
    for (let k = 0; k < (perfect ? 10 : 7); k++) { const a = rnd(0, TAU), d = V(Math.sin(a), 0, Math.cos(a));
      rock(V(c.x, 0.03, c.z).addScaledVector(d, rnd(0.05, 0.25)), d.multiplyScalar(rnd(0.8, 2.0)).add(V(0, rnd(2.4, 3.8), 0)), rnd(0.045, 0.085)); }
    for (let k = 0; k < (perfect ? 90 : 65); k++) { const a = rnd(0, TAU), s = rnd(0, 0.9);
      ember(V(c.x, 0.03, c.z), V(Math.sin(a) * s, rnd(2.5, 6), Math.cos(a) * s), { life: rnd(0.5, 1.1), size: rnd(0.008, 0.016), heat: rnd(0.75, 1), g: 5.5, drag: 0.9 }); }
    for (let k = 0; k < 40; k++) { const a = rnd(0, TAU), s = rnd(1.5, 3.5);
      ember(V(c.x, 0.03, c.z), V(Math.sin(a) * s, rnd(0.3, 1.5), Math.cos(a) * s), { life: rnd(0.3, 0.6), size: rnd(0.007, 0.011), heat: rnd(0.6, 0.9), g: 6, drag: 1.5 }); }
    for (let k = 0; k < 14; k++) { const a = rnd(0, TAU), d = V(Math.sin(a), 0, Math.cos(a));
      puff(V(c.x, 0.08, c.z).addScaledVector(d, rnd(0, 0.3)), d.multiplyScalar(rnd(0.6, 1.4)).add(V(0, rnd(0.3, 0.8), 0)), { life: rnd(1.2, 2), size: rnd(0.4, 0.7), col: new THREE.Color(0.1, 0.08, 0.08), alpha: 0.5, drag: 1.5 }); }
    return mc;
  };

  // IV · Nhật Thực Đoạn Hồn, phase 1: the void forms behind the executioner and drinks the light.
  let eclipseFx = null;
  api.eclipseCompress = ({ pos, dur, radius = 0.72 }) => {
    const grp = new THREE.Group(); grp.position.set(pos.x, 0.45, pos.z);
    const SU = { uA: { value: 0 }, uRim: { value: 1 } };
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), mat(VOIDSPHERE_FRAG, SU, { blend: 'normal', side: THREE.BackSide, vert: VOID_VERT }));
    sphere.renderOrder = 1; grp.add(sphere);
    const CU = { uA: { value: 0 }, uR: { value: 0.62 }, uBurst: { value: 0 } };
    const corona = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat(CORONA_FRAG, CU)); corona.renderOrder = 8; grp.add(corona);
    const att = V(pos.x, 0.45, pos.z);
    const E = { grp, SU, CU, sphere, corona, radius, att, detonated: false };
    eclipseFx = E;
    spawn(grp, dur + 2.0, (u, t) => {
      if (cam) corona.quaternion.copy(cam.quaternion);
      if (E.detonated) return;              // eclipseDetonate drives the collapse from here
      const r = radius * easeOut(t / dur, 2);
      sphere.scale.setScalar(Math.max(0.001, r));
      SU.uA.value = Math.min(1, t / (dur * 0.5));
      corona.scale.setScalar(Math.max(0.001, 2 * r / 0.62)); CU.uR.value = 0.62;
      CU.uA.value = Math.min(1, t / dur);
      // light and embers falling into the void
      for (let k = 0; k < 3; k++) { const a = rnd(0, TAU), b = rnd(-0.6, 0.9), rr = Math.max(r, 0.3) * rnd(1.8, 2.6);
        const p = V(att.x + Math.cos(a) * Math.cos(b) * rr, att.y + Math.sin(b) * rr, att.z + Math.sin(a) * Math.cos(b) * rr);
        ember(p, V().subVectors(att, p).multiplyScalar(rnd(2, 3)), { life: rnd(0.25, 0.4), size: rnd(0.007, 0.011), heat: rnd(0.7, 1), g: 0, drag: 0, att, swirl: 3, pull: 6 }); }
    });
    return eclipseFx;
  };
  // ... phase 2: the void collapses and the corona bursts outward along the floor; a crimson wave
  // follows; on totality, blades of light slice across the whole arena.
  api.eclipseDetonate = ({ pos, radius, perfect, totality }) => {
    const c = V(pos.x, 0, pos.z), sc = perfect ? 1.2 : 1;
    if (eclipseFx) {
      const E = eclipseFx; eclipseFx = null; E.detonated = true;
      spawn(new THREE.Group(), 0.5, (u) => {
        E.sphere.scale.setScalar(Math.max(0.001, E.radius * (1 - easeOut(u * 2.5, 2))));
        E.CU.uBurst.value = u; E.CU.uR.value = 0.62 + u * 0.3; E.CU.uA.value = (1 - u) ** 1.2 * 1.6;
        if (u >= 1) E.grp.visible = false;
      });
    }
    groundRing({ center: c, r1: radius * sc, dur: 0.55, width: 0.55, col: C.eclipse_gold_hot, heat: 0.9 });
    groundRing({ center: c, r1: radius * 1.15 * sc, dur: 0.8, width: 0.35, col: C.crimson_core, heat: 0.15, delay: 0.08 });
    groundRing({ center: c, r1: radius * 0.6 * sc, dur: 0.4, width: 0.3, col: C.eclipse_orange, heat: 0.7, delay: 0.02 });
    moltenCracks({ center: c, radius: totality ? radius * 0.55 : radius * 0.38, dur: 2.2, hold: 0.3 });
    for (let k = 0; k < 140; k++) { const a = rnd(0, TAU), b = rnd(0.05, 0.9), s = rnd(2, 6);
      ember(V(c.x, 0.4, c.z), V(Math.cos(a) * Math.cos(b) * s, Math.sin(b) * s, Math.sin(a) * Math.cos(b) * s), { life: rnd(0.5, 1.4), size: rnd(0.008, 0.016), heat: rnd(0.7, 1), g: 3, drag: 1.1 }); }
    for (let k = 0; k < 18; k++) { const a = rnd(0, TAU), d = V(Math.sin(a), 0, Math.cos(a));
      puff(V(c.x, 0.1, c.z).addScaledVector(d, 0.4), d.multiplyScalar(rnd(2, 3.5)).add(V(0, 0.2, 0)), { life: rnd(1, 1.6), size: rnd(0.5, 0.8), col: new THREE.Color(0.08, 0.05, 0.06), alpha: 0.45, drag: 2.4 }); }
    for (let k = 0; k < 8; k++) { const a = rnd(0, TAU), d = V(Math.sin(a), 0, Math.cos(a));
      rock(V(c.x, 0.03, c.z).addScaledVector(d, rnd(0.2, 0.5)), d.multiplyScalar(rnd(1.2, 2.5)).add(V(0, rnd(2, 3.2), 0)), rnd(0.04, 0.07)); }
    if (totality) api.totalityBeams({ center: c, reach: radius * 2.2, n: 7 });
  };
  api.totalityBeams = ({ center, reach, n = 10 }) => {
    for (let k = 0; k < n; k++) {
      const delay = 0.03 + k * 0.028 + rnd(0, 0.02);
      setTimeoutGame(delay, () => {
        // each beam passes near the centre at a fresh angle, so they cross like the concept's star of cuts
        const ang = (k / n) * Math.PI + rnd(-0.12, 0.12), off = rnd(-0.9, 0.9);
        const dir = V(Math.cos(ang), 0, Math.sin(ang)), nrm = V(-dir.z, 0, dir.x);
        const mid = center.clone().addScaledVector(nrm, off);
        const L = reach * rnd(1.6, 2.0), W = rnd(0.07, 0.12);
        const U = { uDraw: { value: 0 }, uA: { value: 1 } };
        const m = new THREE.Mesh(new THREE.PlaneGeometry(L, W), mat(BEAM_FRAG, U));
        m.rotation.set(-Math.PI / 2, 0, -ang); m.position.copy(mid).setY(rnd(0.02, 0.06)); m.renderOrder = 8;
        const flip = Math.random() < 0.5; if (flip) m.scale.x = -1;
        spawn(m, 0.7, (u, t) => { U.uDraw.value = easeOut(t / 0.07, 2) * 1.02; U.uA.value = t < 0.12 ? 1.1 : Math.max(0, 1 - (t - 0.12) / 0.55) ** 1.4; });
        // a standing blade above it, so the cut reads from the low camera too
        const U2 = { uDraw: U.uDraw, uA: { value: 1 } };
        const m2 = new THREE.Mesh(new THREE.PlaneGeometry(L, W * 2.4), mat(BEAM_FRAG, U2)); m2.rotation.set(0, -ang, 0); m2.position.copy(mid).setY(rnd(0.15, 0.45)); m2.renderOrder = 8; if (flip) m2.scale.x = -1;
        spawn(m2, 0.55, (u, t) => { U2.uA.value = t < 0.08 ? 0.5 : Math.max(0, 1 - (t - 0.08) / 0.4) ** 2; });
        for (let j = 0; j < 8; j++) { const s = rnd(-0.45, 0.45) * L, p = mid.clone().addScaledVector(dir, s).setY(0.05);
          ember(p, nrm.clone().multiplyScalar(rnd(-1.5, 1.5)).add(V(0, rnd(0.8, 2.2), 0)), { life: rnd(0.3, 0.7), size: rnd(0.007, 0.012), heat: 1, g: 5, drag: 1.2 }); }
      });
    }
  };

  // Hit flare at a struck point: a quick star of embers and a puff (the blade's sparks off a body).
  api.hitSpark = ({ p, dir, strength = 1 }) => {
    const n = Math.round(18 * strength);
    for (let k = 0; k < n; k++) { const s = rnd(1.5, 4) * strength; const d = dir.clone().multiplyScalar(s).add(V(rnd(-1.6, 1.6), rnd(-0.3, 1.8), rnd(-1.6, 1.6)));
      ember(p, d, { life: rnd(0.2, 0.5), size: rnd(0.007, 0.012), heat: rnd(0.8, 1), g: 6, drag: 1.6 }); }
  };
  // Mark detonation on a target: its eclipse marks burst as a small ring of fire.
  api.markBurst = ({ p, stacks }) => {
    for (let k = 0; k < 10 + stacks * 10; k++) { const a = rnd(0, TAU), s = rnd(1, 2.5) * (0.7 + stacks * 0.2);
      ember(V(p.x, p.y, p.z), V(Math.cos(a) * s, rnd(0.2, 1.6), Math.sin(a) * s), { life: rnd(0.3, 0.7), size: rnd(0.008, 0.013), heat: 1, g: 4, drag: 1.3 }); }
  };
  api.ember = ember; api.puff = puff;

  // game-clock timers (so a delay stretches with slow motion and stops during hitstop)
  const timers = [];
  function setTimeoutGame(delay, fn) { if (delay <= 0) fn(); else timers.push({ t: simT + delay, fn }); }
  api.later = setTimeoutGame;
  let cam = null;
  api.setCamera = (c) => { cam = c; };
  api.update = (dt) => {
    simT += dt; T.value = simT;
    for (let i = timers.length - 1; i >= 0; i--) if (simT >= timers[i].t) { const f = timers[i].fn; timers.splice(i, 1); f(); }
    for (let i = live.length - 1; i >= 0; i--) {
      const e = live[i]; e.t += dt; const u = Math.min(1, e.t / e.dur);
      e.update(u, e.t, dt);
      if (u >= 1) { scene.remove(e.obj); e.obj.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material !== emMat) o.material.dispose?.(); }); live.splice(i, 1); }
    }
    updateEmbers(dt); updateSmoke(dt); updateRocks(dt);
  };
  return api;
}
