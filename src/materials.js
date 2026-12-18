// PBR materials built on MeshStandardMaterial, extended through onBeforeCompile with
// world-space weathering (damp tide lines, leak streaks, moss), wet puddles,
// and sun-aware pool caustics. All shared uniforms live in `U` and update once per frame.
import * as THREE from 'three';

export const APERTURES = []; // filled by world.js: {c,u,v,grid,min,max}
export const MAX_AP = 4;
// Openings from the interior to the sky (windows, skylight, doorways): { c, u, v, t } with c the
// rectangle centre, u/v its half-axes and t the transmission (clear 1, grimy glass ~0.55).
export const SKY_OPENINGS = [];
export const MAX_SO = 10;

export const U = {
  uTime: { value: 0 },
  uMeadow: { value: null },
  // up to 4 travelling shockwaves: (x, z, start time, strength)
  // golems walking through the meadow: (x, z, radius, 0); grass bends away from them
  uMovers: { value: [new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0)] },
  uShock: { value: [new THREE.Vector4(0, 0, -100, 0), new THREE.Vector4(0, 0, -100, 0), new THREE.Vector4(0, 0, -100, 0), new THREE.Vector4(0, 0, -100, 0)] },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunCol: { value: new THREE.Color(1, 1, 1) },
  uAmbient: { value: 0.3 },
  uWaterLevel: { value: -0.45 },
  uPuddle: { value: null },
  uApC: { value: Array.from({ length: MAX_AP }, () => new THREE.Vector3()) },
  uApU: { value: Array.from({ length: MAX_AP }, () => new THREE.Vector3()) },
  uApV: { value: Array.from({ length: MAX_AP }, () => new THREE.Vector3()) },
  uApG: { value: Array.from({ length: MAX_AP }, () => new THREE.Vector2(1, 1)) },
  uApMin: { value: Array.from({ length: MAX_AP }, () => new THREE.Vector3()) },
  uApMax: { value: Array.from({ length: MAX_AP }, () => new THREE.Vector3()) },
  uApN: { value: 0 },
  uSoC: { value: Array.from({ length: MAX_SO }, () => new THREE.Vector3()) },
  uSoU: { value: Array.from({ length: MAX_SO }, () => new THREE.Vector3()) },
  uSoV: { value: Array.from({ length: MAX_SO }, () => new THREE.Vector3()) },
  uSoT: { value: new Array(MAX_SO).fill(0) },
  uSoN: { value: 0 },
  uIndoorBounce: { value: 0.2 },
};

export function syncApertures() {
  APERTURES.forEach((a, i) => {
    U.uApC.value[i].copy(a.c); U.uApU.value[i].copy(a.u); U.uApV.value[i].copy(a.v);
    U.uApG.value[i].copy(a.grid); U.uApMin.value[i].copy(a.min); U.uApMax.value[i].copy(a.max);
  });
  U.uApN.value = APERTURES.length;
  SKY_OPENINGS.slice(0, MAX_SO).forEach((o, i) => {
    U.uSoC.value[i].copy(o.c); U.uSoU.value[i].copy(o.u); U.uSoV.value[i].copy(o.v); U.uSoT.value[i] = o.t;
  });
  U.uSoN.value = Math.min(SKY_OPENINGS.length, MAX_SO);
}

// GLSL shared by world materials, dust and the post pass
export const GLSL_COMMON = /* glsl */`
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform float uAmbient;
uniform vec3 uApC[${MAX_AP}];
uniform vec3 uApU[${MAX_AP}];
uniform vec3 uApV[${MAX_AP}];
uniform vec2 uApG[${MAX_AP}];
uniform vec3 uApMin[${MAX_AP}];
uniform vec3 uApMax[${MAX_AP}];
uniform int uApN;
uniform vec3 uSoC[${MAX_SO}];
uniform vec3 uSoU[${MAX_SO}];
uniform vec3 uSoV[${MAX_SO}];
uniform float uSoT[${MAX_SO}];
uniform int uSoN;
uniform float uIndoorBounce;
// Sky visibility of a surface point inside the building: the exact diffuse form factor from a
// differential area (p, n) to each rectangular opening (Lambert's polygon formula,
//   F = 1/2pi * sum_k acos(v_k . v_k+1) * n . normalize(v_k x v_k+1) ),
// weighted by the opening's transmission. Outdoors the whole hemisphere is sky (=1). Indoors the
// IBL is scaled by F (normalised to an open hemisphere) plus a small interreflection floor.
float skyFF(vec3 p, vec3 n, vec3 c, vec3 u, vec3 v){
  vec3 q0 = normalize(c - u - v - p), q1 = normalize(c + u - v - p), q2 = normalize(c + u + v - p), q3 = normalize(c - u + v - p);
  float f = 0.0;
  f += acos(clamp(dot(q0, q1), -1.0, 1.0)) * dot(n, normalize(cross(q0, q1)));
  f += acos(clamp(dot(q1, q2), -1.0, 1.0)) * dot(n, normalize(cross(q1, q2)));
  f += acos(clamp(dot(q2, q3), -1.0, 1.0)) * dot(n, normalize(cross(q2, q3)));
  f += acos(clamp(dot(q3, q0), -1.0, 1.0)) * dot(n, normalize(cross(q3, q0)));
  return clamp(abs(f) / 6.2831853, 0.0, 1.0);
}
float skyVisibility(vec3 p, vec3 n){
  bool hall = abs(p.x) < 12.0 && p.z > -10.0 && p.z < 10.0;
  float roofY = hall ? 7.3 : 4.3;
  if (p.x < -22.0 || p.x > 22.0 || p.z < -16.0 || p.z > 10.0 || p.y > roofY) return 1.0;
  float F = 0.0;
  for (int i = 0; i < ${MAX_SO}; i++) {
    if (i >= uSoN) break;
    // only openings in front of the surface contribute
    if (dot(uSoC[i] - p, n) < -0.05) continue;
    F += skyFF(p, n, uSoC[i], uSoU[i], uSoV[i]) * uSoT[i];
  }
  // an upward surface under open sky has F = 1; a wall has 0.5 -> normalise by the open value
  float open = 0.5 + 0.5 * max(n.y, 0.0);
  return clamp(F / open + uIndoorBounce, 0.0, 1.0);
}
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
float fbm3(vec2 p){ return vn(p)*.5+vn(p*2.03+7.1)*.3+vn(p*4.01+3.3)*.2; }
// Is world point p lit by the sun through one of the building's apertures (windows, skylight)?
float apertureLight(vec3 p){
  float L = 0.;
  for(int i=0;i<${MAX_AP};i++){
    if(i>=uApN) break;
    if(any(lessThan(p,uApMin[i])) || any(greaterThan(p,uApMax[i]))) continue;
    vec3 n = normalize(cross(uApU[i],uApV[i]));
    float dn = dot(uSunDir,n);
    if(abs(dn)<1e-3) continue;
    float t = dot(uApC[i]-p,n)/dn;
    if(t<0.) continue;
    vec3 h = p + uSunDir*t - uApC[i];
    float a = dot(h,uApU[i])/dot(uApU[i],uApU[i]);
    float b = dot(h,uApV[i])/dot(uApV[i],uApV[i]);
    if(abs(a)>1. || abs(b)>1.) continue;
    vec2 g = fract((vec2(a,b)*.5+.5)*uApG[i]);
    float m = smoothstep(0.03,0.05,g.x)*smoothstep(0.97,0.95,g.x)*smoothstep(0.03,0.05,g.y)*smoothstep(0.97,0.95,g.y);
    L += m;
  }
  return min(L,1.);
}
float causticPat(vec2 p, float t){
  vec2 i = p; float c = 1.0; float inten = .005;
  for (int n = 0; n < 4; n++) {
    float tt = t * (1.0 - (3.5 / float(n+1)));
    i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
    float sx = sin(i.x+tt), cy = cos(i.y+tt);
    sx = (sx < 0.0 ? -1.0 : 1.0) * max(abs(sx), 1e-3); cy = (cy < 0.0 ? -1.0 : 1.0) * max(abs(cy), 1e-3);
    c += 1.0/max(length(vec2(p.x*inten/sx, p.y*inten/cy)), 1e-3);
  }
  c /= 4.0; c = 1.17 - pow(max(c, 0.0), 1.4);
  return min(pow(abs(c), 8.0), 3.0);
}
`;

export function patchMaterial(mat, o = {}) {
  const opts = Object.assign({ meadow: 0, damp: 0, streak: 0, moss: 0, puddle: 0, caustic: 0, ceilCaustic: 0, baseY: 0, mossCol: [0.11, 0.16, 0.05] }, o);
  mat.userData.weather = opts;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.uniforms.uW = { value: new THREE.Vector4(opts.damp, opts.streak, opts.moss, opts.puddle) };
    sh.uniforms.uW2 = { value: new THREE.Vector4(opts.caustic, opts.ceilCaustic, opts.baseY, 0) };
    sh.uniforms.uMossCol = { value: new THREE.Color(...opts.mossCol) };
    sh.uniforms.uWaterLevel = U.uWaterLevel;
    sh.uniforms.uPuddle = U.uPuddle;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNor;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 _wp = vec4(transformed,1.0); vec3 _wn = objectNormal;
        #ifdef USE_INSTANCING
          _wp = instanceMatrix*_wp; _wn = mat3(instanceMatrix)*_wn;
        #endif
        _wp = modelMatrix*_wp; vWPos = _wp.xyz; vWNor = normalize(mat3(modelMatrix)*_wn);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWPos; varying vec3 vWNor;
        uniform vec4 uW; uniform vec4 uW2; uniform vec3 uMossCol; uniform float uWaterLevel; uniform sampler2D uPuddle;
        ${GLSL_COMMON}
        float gDamp, gMoss, gPud, gSoil;
        ${opts.meadow ? 'uniform sampler2D uMeadow;' : ''}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        gSoil = 1.0;
        ${opts.meadow ? `{
          // painted meadow: lush and sun-dried grass layers over soil, gravel aprons and worn
          // patches, with wildflower specks; the same map places the grass tufts
          vec2 xz = vWPos.xz;
          vec2 mu = (xz - vec2(3.0, -3.0)) / 120.0 + 0.5;
          vec4 mm = texture2D(uMeadow, mu);
          float inside = step(0.0, mu.x) * step(mu.x, 1.0) * step(0.0, mu.y) * step(mu.y, 1.0);
          mm = mix(vec4(0.75, 0.45 + 0.4 * fbm3(xz * 0.02), 0.0, 0.15), mm, inside);
          float mid = fbm3(xz * 0.33 + 4.0), fine = vn(xz * 3.1);
          vec3 lush = mix(vec3(0.055, 0.12, 0.035), vec3(0.11, 0.2, 0.05), mid);
          vec3 dryG = mix(vec3(0.19, 0.17, 0.065), vec3(0.28, 0.24, 0.095), mid);
          vec3 gc = mix(lush, dryG, smoothstep(0.3, 0.85, mm.g + (mid - 0.5) * 0.35));
          // brush-stroke grain laid along the wind
          float stroke = vn(vec2(dot(xz, vec2(0.91, 0.41)) * 2.2, dot(xz, vec2(-0.41, 0.91)) * 16.0));
          gc *= 0.78 + 0.34 * stroke + 0.12 * fine;
          vec3 soil = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.33))), 0.45) * vec3(0.98, 0.9, 0.78);
          soil = mix(soil, soil * vec3(0.82, 0.86, 0.9) + 0.04, smoothstep(0.6, 0.9, mm.b) * 0.6);   // pale gravel
          float cover = smoothstep(0.18, 0.62, mm.r + (mid - 0.5) * 0.45) * (1.0 - smoothstep(0.25, 0.75, mm.b));
          diffuseColor.rgb = mix(soil, gc, cover);
          gSoil = 1.0 - cover;
          // wildflowers: one candidate per 30 cm cell, kept where the map allows
          vec2 cid = floor(xz * 3.3); vec2 cf = fract(xz * 3.3) - 0.5;
          float hr = h21(cid), hr2 = h21(cid + 17.3);
          vec2 o = vec2(hr - 0.5, hr2 - 0.5) * 0.6;
          float dot_ = smoothstep(0.11, 0.05, length(cf - o));
          float keep = step(1.0 - mm.a * 0.55, h21(cid + 3.7)) * cover;
          vec3 fc = hr < 0.4 ? vec3(0.85, 0.82, 0.7) : hr < 0.75 ? vec3(0.9, 0.7, 0.18) : vec3(0.55, 0.42, 0.75);
          float fd = smoothstep(28.0, 10.0, distance(vWPos, cameraPosition));
          diffuseColor.rgb = mix(diffuseColor.rgb, fc, dot_ * keep * fd);
        }` : ''}
        {
          float hgt = vWPos.y - uW2.z;
          float side = 1.0 - abs(vWNor.y);
          float tide = 0.55 + 0.7*fbm3(vWPos.xz*0.7 + vWPos.y*0.5 + 3.0);
          gDamp = (1.0 - smoothstep(tide-0.25, tide+0.05, hgt)) * uW.x * side;
          diffuseColor.rgb *= 1.0 - gDamp*0.42;
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*vec3(0.85,0.9,0.7), gDamp*0.5);
          float along = vWPos.x + vWPos.z;
          float st = smoothstep(0.62, 0.85, vn(vec2(along*2.7, 0.5))) * (0.4+0.6*vn(vec2(along*6.0, hgt*0.35)));
          st *= smoothstep(0.3, 2.5, hgt) * uW.y * side;
          diffuseColor.rgb *= 1.0 - st*0.45;
          float mm = smoothstep(0.5, 0.75, fbm3(vWPos.xz*0.55 + vWPos.y*0.35 + 11.0));
          gMoss = uW.z * mm * clamp(max(vWNor.y, 0.0) * 0.8 + gDamp * 0.9, 0.0, 1.0);
          float mf = vn(vWPos.xz*30.0 + vWPos.y*20.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, uMossCol*(0.6+0.8*mf), gMoss);
          gPud = 0.0;
          if (uW.w > 0.0 && vWNor.y > 0.9) {
            gPud = texture2D(uPuddle, vWPos.xz/24.0).r * uW.w;
            ${opts.meadow ? 'gPud *= smoothstep(0.35, 0.8, gSoil);' : ''}
            diffuseColor.rgb *= 1.0 - gPud*0.5;
          }
        }`)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
        {
          float sv = skyVisibility(vWPos, normalize(vWNor));
          #if defined( RE_IndirectDiffuse )
            iblIrradiance *= sv; irradiance *= sv;
          #endif
          #if defined( RE_IndirectSpecular )
            radiance *= sv;
          #endif
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 1.0, gMoss);
        roughnessFactor = mix(roughnessFactor, roughnessFactor*0.55, gDamp);
        roughnessFactor = mix(roughnessFactor, 0.04, gPud);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize(mix(normal, nonPerturbedNormal, gPud));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (uW2.x > 0.0 && vWPos.y < uWaterLevel) {
          float d = uWaterLevel - vWPos.y;
          vec3 sp = vWPos + uSunDir * (d / max(uSunDir.y, 0.2));
          float lit = apertureLight(sp);
          float c = causticPat(vWPos.xz*1.6 + vWPos.y*0.4, uTime*0.45);
          c += causticPat(vWPos.xz*1.1 - 3.0, uTime*0.31)*0.6;
          totalEmissiveRadiance += diffuseColor.rgb * c * uW2.x * (uSunCol*lit*0.3 + vec3(0.25,0.4,0.45)*uAmbient*0.05) * exp(-d*0.35);
        }
        if (uW2.y > 0.0 && vWNor.y < -0.5 && abs(vWPos.x) < 9.5 && abs(vWPos.z) < 5.5) {
          float c = causticPat(vWPos.xz*0.7, uTime*0.3);
          float fall = smoothstep(5.5, 3.5, abs(vWPos.z)) * smoothstep(9.5, 7.5, abs(vWPos.x));
          totalEmissiveRadiance += vec3(0.6,0.85,0.9) * c * fall * uW2.y * (uAmbient*0.25 + length(uSunCol)*0.04);
        }`);
  };
  mat.customProgramCacheKey = () => JSON.stringify(opts);
  return mat;
}

export function buildMaterials(T, q) {
  const M = {};
  const std = (set, extra = {}) => new THREE.MeshStandardMaterial(Object.assign({
    map: set.map, normalMap: set.normal, roughnessMap: set.orm, metalnessMap: set.orm, aoMap: set.orm,
    roughness: 1, metalness: 1, envMapIntensity: 0.25,
  }, extra));

  M.concrete = patchMaterial(std(T.concrete, { metalness: 0 }), { damp: 1, streak: 1, moss: 0.8 });
  M.concreteFloor = patchMaterial(std(T.concrete, { metalness: 0 }), { damp: 0.4, moss: 0.35, puddle: 1 });
  M.plaster = patchMaterial(std(T.plaster, { metalness: 0 }), { damp: 1, streak: 1, moss: 0.5 });
  M.ceiling = patchMaterial(std(T.concrete, { metalness: 0, color: 0xb8b4ac }), { streak: 0.3, ceilCaustic: 1 });
  M.poolTile = patchMaterial(std(T.poolTile, { metalness: 0, envMapIntensity: 0.5 }), { damp: 0.5, moss: 0.12, caustic: 1, baseY: -2.4, mossCol: [0.12, 0.17, 0.08] });
  M.deckTile = patchMaterial(std(T.floorTile, { metalness: 0, envMapIntensity: 0.5 }), { moss: 0.22, puddle: 1 });
  M.floorTile = patchMaterial(std(T.floorTile, { metalness: 0, envMapIntensity: 0.4 }), { moss: 0.3, puddle: 0.8 });
  M.rust = patchMaterial(std(T.rust, { envMapIntensity: 0.5 }), { streak: 0.5 });
  M.rustRaw = std(T.rust, { envMapIntensity: 0.5 });
  M.wood = patchMaterial(std(T.wood, { metalness: 0 }), { damp: 0.7, moss: 0.4 });
  M.ground = patchMaterial(std(T.ground, { metalness: 0, envMapIntensity: 0.6 }), { meadow: 1, moss: 0.25, puddle: 0.6 });
  M.paintMetal = std(T.rust, { color: 0x8a948f, envMapIntensity: 0.5 });
  M.chrome = new THREE.MeshStandardMaterial({ color: 0xb9b6b0, metalness: 1, roughness: 0.28, envMapIntensity: 0.8 });
  M.darkMetal = new THREE.MeshStandardMaterial({ color: 0x222524, metalness: 0.8, roughness: 0.55, envMapIntensity: 0.5 });
  M.fabric = new THREE.MeshStandardMaterial({ color: 0x3a3631, roughness: 0.95, metalness: 0 });
  M.plastic = new THREE.MeshStandardMaterial({ color: 0x7a2a22, roughness: 0.55, metalness: 0 });
  M.glass = new THREE.MeshPhysicalMaterial({
    color: 0x9fb4b0, metalness: 0, roughness: 0.08, transmission: 0, transparent: true, opacity: 0.18,
    envMapIntensity: 1.2, side: THREE.DoubleSide, depthWrite: false,
  });
  M.dirtyGlass = new THREE.MeshPhysicalMaterial({
    color: 0x8d9a8e, metalness: 0, roughness: 0.35, transparent: true, opacity: 0.32,
    envMapIntensity: 0.9, side: THREE.DoubleSide, depthWrite: false,
  });
  M.moss = new THREE.MeshStandardMaterial({
    map: T.moss.map, normalMap: T.moss.normal, roughness: 1, alphaTest: 0.35, transparent: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, envMapIntensity: 0.3,
  });
  M.leaf = new THREE.MeshStandardMaterial({ map: T.leaf.map, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.7, envMapIntensity: 0.4 });
  M.paper = new THREE.MeshStandardMaterial({ color: 0xc9c2b0, roughness: 0.9 });
  return M;
}

// Assign world-scaled box-projected UVs (so textures keep a constant texel density)
export function worldUV(geo, scale = 2, matrix = null) {
  const p = geo.attributes.position, n = geo.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  const v = new THREE.Vector3(), nn = new THREE.Vector3();
  const nm = matrix ? new THREE.Matrix3().getNormalMatrix(matrix) : null;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); nn.fromBufferAttribute(n, i);
    if (matrix) { v.applyMatrix4(matrix); nn.applyMatrix3(nm).normalize(); }
    const ax = Math.abs(nn.x), ay = Math.abs(nn.y), az = Math.abs(nn.z);
    let a, b;
    if (ay >= ax && ay >= az) { a = v.x; b = v.z; }
    else if (ax >= az) { a = v.z; b = v.y; }
    else { a = v.x; b = v.y; }
    uv[i * 2] = a / scale; uv[i * 2 + 1] = b / scale;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}
