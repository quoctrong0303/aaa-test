// Eclipse Executioner — Sculpted Articulated Character & 29-Bone Heroic Skeleton
// Pure procedural PBR meshes + clean smooth-skinned tattered crimson cloak/hood/tabard (zero external GLTF artifacts).
import * as THREE from 'three';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// ---------------------------------------------------------------- procedural PBR textures
function makeFabricTextures(baseHex, darkHex, weaveScale = 44) {
  const N = 256;
  const cCol = document.createElement('canvas'); cCol.width = cCol.height = N;
  const ctx = cCol.getContext('2d');
  const cBmp = document.createElement('canvas'); cBmp.width = cBmp.height = N;
  const btx = cBmp.getContext('2d');

  const colA = new THREE.Color(baseHex), colB = new THREE.Color(darkHex);
  const imgC = ctx.createImageData(N, N);
  const imgB = btx.createImageData(N, N);

  const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  const vn = (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    return (hash(ix, iy) * (1 - ux) + hash(ix + 1, iy) * ux) * (1 - uy) +
           (hash(ix, iy + 1) * (1 - ux) + hash(ix + 1, iy + 1) * ux) * uy;
  };

  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const u = x / N, v = y / N;
      const wx = Math.sin(u * weaveScale * Math.PI * 2);
      const wy = Math.sin(v * weaveScale * Math.PI * 2);
      const twill = Math.sin((u + v) * weaveScale * Math.PI * 2) * 0.5 + 0.5;
      const macro = vn(u * 6, v * 6) * 0.52 + vn(u * 14 + 4.1, v * 14 + 2.3) * 0.30 + vn(u * 28, v * 28) * 0.18;
      const fold = 0.5 + 0.5 * Math.sin(u * Math.PI * 8 + macro * 1.6);
      const shade = THREE.MathUtils.clamp(0.38 + 0.36 * macro + 0.12 * twill + 0.14 * fold, 0, 1);
      const r = THREE.MathUtils.lerp(colB.r, colA.r, shade);
      const g = THREE.MathUtils.lerp(colB.g, colA.g, shade);
      const b = THREE.MathUtils.lerp(colB.b, colA.b, shade);
      const idx = (y * N + x) * 4;
      imgC.data[idx] = Math.round(r * 255);
      imgC.data[idx + 1] = Math.round(g * 255);
      imgC.data[idx + 2] = Math.round(b * 255);
      imgC.data[idx + 3] = 255;

      const bump = THREE.MathUtils.clamp(0.5 + 0.25 * (wx * wy) + 0.25 * (macro - 0.5), 0, 1);
      const bv = Math.round(bump * 255);
      imgB.data[idx] = bv; imgB.data[idx + 1] = bv; imgB.data[idx + 2] = bv; imgB.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(imgC, 0, 0);
  btx.putImageData(imgB, 0, 0);

  const map = new THREE.CanvasTexture(cCol);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 2);

  const bumpMap = new THREE.CanvasTexture(cBmp);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2, 2);
  return { map, bumpMap };
}

function makeArmorTextures(baseHex, scratchHex) {
  const N = 256;
  const cCol = document.createElement('canvas'); cCol.width = cCol.height = N;
  const ctx = cCol.getContext('2d');
  const cBmp = document.createElement('canvas'); cBmp.width = cBmp.height = N;
  const btx = cBmp.getContext('2d');

  const colA = new THREE.Color(baseHex), colB = new THREE.Color(scratchHex);
  const imgC = ctx.createImageData(N, N);
  const imgB = btx.createImageData(N, N);

  const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  const vn = (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    return (hash(ix, iy) * (1 - ux) + hash(ix + 1, iy) * ux) * (1 - uy) +
           (hash(ix, iy + 1) * (1 - ux) + hash(ix + 1, iy + 1) * ux) * uy;
  };

  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const u = x / N, v = y / N;
      const brush = vn(u * 52, v * 7) * 0.58 + vn(u * 16, v * 16) * 0.42;
      const hammer = vn(u * 10 + 3.1, v * 10 + 7.7);
      const scratch = Math.pow(Math.max(0, vn(u * 38 + v * 12, v * 6) - 0.65) / 0.35, 2.0);
      const mixT = THREE.MathUtils.clamp(brush * 0.45 + hammer * 0.38 + scratch * 0.55, 0, 1);
      const idx = (y * N + x) * 4;
      imgC.data[idx] = Math.round(THREE.MathUtils.lerp(colA.r, colB.r, mixT * 0.65) * 255);
      imgC.data[idx + 1] = Math.round(THREE.MathUtils.lerp(colA.g, colB.g, mixT * 0.65) * 255);
      imgC.data[idx + 2] = Math.round(THREE.MathUtils.lerp(colA.b, colB.b, mixT * 0.65) * 255);
      imgC.data[idx + 3] = 255;

      const bv = Math.round(THREE.MathUtils.clamp(0.32 + hammer * 0.45 + brush * 0.23, 0, 1) * 255);
      imgB.data[idx] = bv; imgB.data[idx + 1] = bv; imgB.data[idx + 2] = bv; imgB.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(imgC, 0, 0);
  btx.putImageData(imgB, 0, 0);

  const map = new THREE.CanvasTexture(cCol);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  const bumpMap = new THREE.CanvasTexture(cBmp);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  return { map, bumpMap };
}

// ---------------------------------------------------------------- geometry helpers
function makeLoft(rings, closedRing = true) {
  const R = rings.length, M = rings[0].length;
  const cols = closedRing ? M + 1 : M;
  const positions = new Float32Array(R * cols * 3);
  const uvs = new Float32Array(R * cols * 2);
  for (let r = 0; r < R; r++) {
    const v = r / Math.max(1, R - 1);
    for (let c = 0; c < cols; c++) {
      const p = rings[r][c % M];
      const idx = r * cols + c;
      positions[idx * 3] = p.x;
      positions[idx * 3 + 1] = p.y;
      positions[idx * 3 + 2] = p.z;
      uvs[idx * 2] = c / Math.max(1, cols - 1);
      uvs[idx * 2 + 1] = v;
    }
  }
  const indices = [];
  for (let r = 0; r < R - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c, b = a + 1, d = a + cols, e = d + 1;
      indices.push(a, d, b, b, d, e);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function applySkinWeights(geo, weightFn) {
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const n = pos.count;
  const skinIndex = new Uint16Array(n * 4);
  const skinWeight = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const u = uv ? uv.getX(i) : 0, v = uv ? uv.getY(i) : 0;
    const pairs = weightFn(x, y, z, u, v).filter(p => p[1] > 1e-4).sort((a, b) => b[1] - a[1]).slice(0, 4);
    let sum = 0;
    for (const p of pairs) sum += p[1];
    if (sum <= 1e-6) { pairs.push([0, 1]); sum = 1; }
    for (let k = 0; k < 4; k++) {
      if (k < pairs.length) {
        skinIndex[i * 4 + k] = pairs[k][0];
        skinWeight[i * 4 + k] = pairs[k][1] / sum;
      } else {
        skinIndex[i * 4 + k] = 0;
        skinWeight[i * 4 + k] = 0;
      }
    }
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
  return geo;
}

// ---------------------------------------------------------------- build sculpted Broad-Dao
export function buildExecutionerDao({ uTime, uCue }) {
  const dao = new THREE.Group();
  dao.name = 'EclipseBroadDao';

  const steelMat = new THREE.MeshStandardMaterial({ color: 0x3b4454, roughness: 0.22, metalness: 0.94 });
  steelMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.uniforms.uCue = uCue;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBP = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vBP;\nuniform float uTime, uCue;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float damascus = 0.84 + 0.16 * sin(vBP.y * 54.0 + sin(vBP.x * 86.0) * 3.0);
        diffuseColor.rgb *= damascus;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float edgeHeat = smoothstep(-0.035, -0.122, vBP.x) * smoothstep(-0.18, 0.96, vBP.y);
        float vein = pow(max(0.0, sin(vBP.y * 28.0 + sin(vBP.x * 42.0) * 2.4)), 5.0) * smoothstep(0.02, -0.095, vBP.x) * smoothstep(-0.1, 0.92, vBP.y);
        float pulse = 0.72 + 0.28 * sin(uTime * 5.2 - vBP.y * 5.5) + uCue * 1.4;
        totalEmissiveRadiance += mix(vec3(0.90, 0.08, 0.03), vec3(1.0, 0.50, 0.12), edgeHeat) * (edgeHeat * 0.88 + vein * 0.58) * pulse;`);
  };
  const spineMat = new THREE.MeshStandardMaterial({ color: 0x161920, roughness: 0.40, metalness: 0.88 });
  const edgeMat = new THREE.MeshStandardMaterial({ color: 0xf6f8ff, roughness: 0.10, metalness: 0.98, emissive: 0xff6414, emissiveIntensity: 0.85 });
  edgeMat.userData.bloom = true;
  const bronzeMat = new THREE.MeshStandardMaterial({ color: 0xc28c4a, roughness: 0.28, metalness: 0.90 });
  const darkIronMat = new THREE.MeshStandardMaterial({ color: 0x242933, roughness: 0.34, metalness: 0.90 });
  const gripMat = new THREE.MeshStandardMaterial({ color: 0x421416, roughness: 0.82, metalness: 0.08 });
  const runeMat = new THREE.MeshStandardMaterial({ color: 0xffd476, roughness: 0.16, metalness: 0.35, emissive: 0xff5a12, emissiveIntensity: 2.35 });
  runeMat.userData.bloom = true;

  // Sleek-yet-heavy curved Executioner Broad-Dao silhouette: guard (-0.28) to point (+0.98), edge on -X
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(0.042, -0.25);
  bladeShape.lineTo(-0.060, -0.25);
  bladeShape.bezierCurveTo(-0.102, 0.08, -0.136, 0.48, -0.126, 0.78);
  bladeShape.quadraticCurveTo(-0.094, 0.93, 0.004, 0.98);
  bladeShape.lineTo(0.058, 0.81);
  bladeShape.lineTo(0.038, 0.73);
  bladeShape.lineTo(0.056, 0.54);
  bladeShape.lineTo(0.044, -0.25);
  const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
    depth: 0.018, bevelEnabled: true, bevelThickness: 0.011, bevelSize: 0.008, bevelSegments: 2,
  });
  bladeGeo.translate(0, 0, -0.009);
  const blade = new THREE.Mesh(bladeGeo, steelMat);

  const edgeCurve = new THREE.CatmullRomCurve3([
    V(-0.064, -0.20, 0), V(-0.098, 0.12, 0), V(-0.124, 0.44, 0), V(-0.124, 0.74, 0), V(-0.082, 0.90, 0), V(-0.001, 0.976, 0),
  ]);
  const edgeTube = new THREE.Mesh(new THREE.TubeGeometry(edgeCurve, 28, 0.0078, 6, false), edgeMat);
  edgeTube.scale.set(1.0, 1.0, 0.45);

  const runeCurve = new THREE.CatmullRomCurve3([
    V(-0.012, -0.12, 0), V(-0.036, 0.18, 0), V(-0.054, 0.48, 0), V(-0.044, 0.75, 0),
  ]);
  const fullerL = new THREE.Mesh(new THREE.TubeGeometry(runeCurve, 22, 0.0072, 6, false), runeMat);
  fullerL.position.z = 0.016; fullerL.scale.set(1, 1, 0.35);
  const fullerR = fullerL.clone(); fullerR.position.z = -0.016;

  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.96, 0.032), spineMat);
  spine.position.set(0.045, 0.24, 0);

  // Sculpted winged bronze & obsidian handguard
  const collar = new THREE.Mesh(new THREE.BoxGeometry(0.124, 0.058, 0.052), darkIronMat);
  collar.position.set(-0.012, -0.22, 0);
  const guardShape = new THREE.Shape();
  guardShape.moveTo(-0.170, -0.024);
  guardShape.quadraticCurveTo(-0.115, 0.042, 0.0, 0.028);
  guardShape.quadraticCurveTo(0.11, 0.038, 0.150, -0.016);
  guardShape.lineTo(0.105, -0.048);
  guardShape.quadraticCurveTo(0.0, -0.030, -0.125, -0.052);
  guardShape.closePath();
  const guardGeo = new THREE.ExtrudeGeometry(guardShape, { depth: 0.040, bevelEnabled: true, bevelThickness: 0.007, bevelSize: 0.007, bevelSegments: 2 });
  guardGeo.translate(0, 0, -0.020);
  const guard = new THREE.Mesh(guardGeo, bronzeMat);
  guard.position.set(-0.008, -0.275, 0);

  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.034, 0.40, 12), gripMat);
  grip.position.set(0, -0.485, 0);
  for (let i = 0; i < 4; i++) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.0335, 0.0052, 6, 14), bronzeMat);
    band.rotation.x = Math.PI / 2;
    band.position.set(0, -0.35 - i * 0.090, 0);
    dao.add(band);
  }
  const pommelCap = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.034, 0.048, 8), bronzeMat);
  pommelCap.position.set(0, -0.695, 0);
  const pommelRing = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.013, 8, 18), bronzeMat);
  pommelRing.position.set(0, -0.750, 0);

  dao.add(blade, edgeTube, fullerL, fullerR, spine, collar, guard, grip, pommelCap, pommelRing);
  dao.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; } });
  return { dao, DAO_GUARD: -0.28, DAO_TIP: 0.98 };
}

// ---------------------------------------------------------------- build full articulated character + 29-bone skeleton
export function buildExecutionerRig({ uTime, uCue, swRoot, swTip }) {
  const model = new THREE.Group();
  model.name = 'EclipseExecutioner';

  // ---------------- 1. 29-bone heroic anatomically symmetric skeleton ----------------
  // Floor contact = y 0.000, facing +Z, +X = character Left, -X = character Right.
  // Heroic 7.7-head warrior proportions: height ~1.10m skull crown (~1.16m hood peak).
  const B = {};
  const mkBone = (name, parent, x, y, z) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    if (parent) parent.add(b);
    else model.add(b);
    B[name] = b;
    return b;
  };

  const root = mkBone('root', null, 0, 0, 0);
  const hips = mkBone('hips', root, 0, 0.565, 0);

  const spine = mkBone('spine', hips, 0, 0.088, 0.002);
  const chest = mkBone('chest', spine, 0, 0.122, -0.002);
  const neck = mkBone('neck', chest, 0, 0.118, 0.006);
  const head = mkBone('head', neck, 0, 0.056, 0.008);
  mkBone('head_top', head, 0, 0.145, 0.0);

  for (const [side, sx] of [['L', 1], ['R', -1]]) {
    const clav = mkBone('clavicle_' + side, chest, sx * 0.036, 0.094, 0.004);
    const up = mkBone('upperarm_' + side, clav, sx * 0.112, -0.016, -0.004);
    const fore = mkBone('forearm_' + side, up, sx * 0.024, -0.176, -0.010);
    const hand = mkBone('hand_' + side, fore, sx * 0.012, -0.162, 0.014);
    mkBone('hand_tip_' + side, hand, 0, -0.058, 0.014);
  }

  for (const [side, sx] of [['L', 1], ['R', -1]]) {
    const thigh = mkBone('thigh_' + side, hips, sx * 0.074, -0.025, 0.0);
    const shin = mkBone('shin_' + side, thigh, 0, -0.245, 0.012);
    const foot = mkBone('foot_' + side, shin, 0, -0.230, -0.012);
    mkBone('toe_' + side, foot, 0, -0.047, 0.095);
  }

  // 4-bone Cape chain (starts cleanly outside upper back armor -> ZERO poke-through & ZERO arm webbing!)
  const cape1 = mkBone('cape1', chest, 0, 0.106, -0.096);
  const cape2 = mkBone('cape2', cape1, 0, -0.245, -0.044);
  const cape3 = mkBone('cape3', cape2, 0, -0.265, -0.042);
  const cape4 = mkBone('cape4', cape3, 0, -0.255, -0.032);

  const boneList = [
    root, hips, spine, chest, neck, head, B.head_top,
    B.clavicle_L, B.upperarm_L, B.forearm_L, B.hand_L, B.hand_tip_L,
    B.clavicle_R, B.upperarm_R, B.forearm_R, B.hand_R, B.hand_tip_R,
    B.thigh_L, B.shin_L, B.foot_L, B.toe_L,
    B.thigh_R, B.shin_R, B.foot_R, B.toe_R,
    cape1, cape2, cape3, cape4,
  ];
  const BI = {};
  boneList.forEach((b, i) => { BI[b.name] = i; });
  for (const b of boneList) b.userData.rest = b.position.clone();

  model.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(boneList);

  // ---------------- 2. Rich PBR Materials with Velvet Rim Sheen & Gunmetal Bevel Catch-Lights ----------------
  const crimsonTex = makeFabricTextures(0xb21822, 0x42060a, 46);
  const addVelvetRim = (mat, hemEmber = false) => {
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = uTime;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vCUv;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvCUv = uv;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vCUv;\nuniform float uTime;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          ${hemEmber ? 'float hemDark = smoothstep(0.68, 1.0, vCUv.y); diffuseColor.rgb *= mix(1.0, 0.44, hemDark);' : ''}`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          // Rich crimson velvet micro-sheen at grazing angles (reads dramatically in moonlight!)
          float fres = pow(1.0 - abs(dot(normalize(vViewPosition), normalize(normal))), 2.6);
          totalEmissiveRadiance += vec3(0.32, 0.045, 0.055) * fres;
          ${hemEmber ? `float rimGlow = smoothstep(0.90, 1.0, vCUv.y) * (0.55 + 0.45 * sin(uTime * 4.5 + vCUv.x * 24.0));
          totalEmissiveRadiance += vec3(0.65, 0.11, 0.03) * rimGlow;` : ''}`);
    };
    return mat;
  };

  const cloakMat = addVelvetRim(new THREE.MeshStandardMaterial({
    color: 0xffffff, map: crimsonTex.map, bumpMap: crimsonTex.bumpMap, bumpScale: 0.015,
    roughness: 0.74, metalness: 0.04, side: THREE.DoubleSide,
  }), true);

  const hoodMat = addVelvetRim(new THREE.MeshStandardMaterial({
    color: 0xffffff, map: crimsonTex.map, bumpMap: crimsonTex.bumpMap, bumpScale: 0.012,
    roughness: 0.68, metalness: 0.04, side: THREE.DoubleSide,
  }), false);

  const armorTex = makeArmorTextures(0x323946, 0x7b889e);
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, map: armorTex.map, bumpMap: armorTex.bumpMap, bumpScale: 0.010,
    roughness: 0.28, metalness: 0.88,
  });
  const darkIronMat = new THREE.MeshStandardMaterial({
    color: 0x262c36, map: armorTex.map, bumpMap: armorTex.bumpMap, bumpScale: 0.008,
    roughness: 0.36, metalness: 0.84,
  });
  const bronzeMat = new THREE.MeshStandardMaterial({
    color: 0xc8934e, bumpMap: armorTex.bumpMap, bumpScale: 0.005,
    roughness: 0.26, metalness: 0.90,
  });
  const leatherTex = makeFabricTextures(0x4b2f20, 0x1d120c, 28);
  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, map: leatherTex.map, bumpMap: leatherTex.bumpMap, bumpScale: 0.012,
    roughness: 0.70, metalness: 0.12,
  });
  const underClothMat = new THREE.MeshStandardMaterial({
    color: 0x191b22, bumpMap: leatherTex.bumpMap, bumpScale: 0.009,
    roughness: 0.84, metalness: 0.08,
  });
  const voidFaceMat = new THREE.MeshStandardMaterial({
    color: 0x050507, roughness: 0.92, metalness: 0.08,
  });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0xffb45c, emissive: 0xff4612, emissiveIntensity: 3.1, roughness: 0.1, metalness: 0.0,
  });
  eyeMat.userData.bloom = true;

  const addPart = (bone, geo, mat, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(pos[0], pos[1], pos[2]);
    m.rotation.set(rot[0], rot[1], rot[2]);
    m.scale.set(scale[0], scale[1], scale[2]);
    m.castShadow = true;
    m.receiveShadow = true;
    m.frustumCulled = false;
    bone.add(m);
    return m;
  };

  // ---------------- 3. Smoothly Skinned Flowing Tattered Crimson Cloak ----------------
  // Positioned cleanly behind back armor (backZ starts at -0.112) with rich sculpted vertical velvet pleats!
  {
    const ROWS = 26, COLS = 32;
    const rings = [];
    for (let r = 0; r <= ROWS; r++) {
      const v = r / ROWS;
      const row = [];
      const yBase = THREE.MathUtils.lerp(0.882, 0.082, Math.pow(v, 0.96));
      const backZ = -0.108 - 0.118 * Math.pow(v, 0.85);
      const halfSpan = THREE.MathUtils.lerp(0.160, 0.315, Math.pow(v, 0.72));
      const wrapArc = THREE.MathUtils.lerp(1.12, 1.36, v) * Math.PI * 0.50;
      for (let c = 0; c < COLS; c++) {
        const u = c / (COLS - 1);
        const s = (u - 0.5) * 2;
        const theta = s * wrapArc;
        // Deep sculpted gothic velvet folds running down the back
        const pleat = (
          Math.sin(s * Math.PI * 3.5) * 0.019 +
          Math.cos(s * Math.PI * 7.0) * 0.008 +
          Math.sin(s * Math.PI * 11.0) * 0.003
        ) * Math.pow(v, 0.72);
        // Dramatic jagged battle-worn tattered hem (matching char_concepts.jpg!)
        const tatter = Math.pow(Math.max(0, (v - 0.74) / 0.26), 1.35) * (
          0.056 * Math.abs(Math.sin(u * Math.PI * 5.5 + 0.35)) +
          0.024 * Math.sin(u * Math.PI * 12.0) +
          0.036 * (1.0 - Math.abs(s))
        );
        const radX = halfSpan * Math.sin(theta);
        const radZ = backZ + (1 - Math.cos(theta)) * THREE.MathUtils.lerp(0.095, 0.175, v) - pleat;
        const y = yBase + tatter - (1 - Math.cos(theta)) * 0.010 * (1 - v);
        row.push(V(radX, y, radZ));
      }
      rings.push(row);
    }
    const cloakGeo = makeLoft(rings, false);
    applySkinWeights(cloakGeo, (x, y, z, u, v) => {
      const t = v * 4.0;
      if (t < 0.75) {
        const w1 = THREE.MathUtils.smoothstep(t, 0.0, 0.75);
        return [[BI.chest, 1 - w1], [BI.cape1, w1]];
      } else if (t < 1.85) {
        const w2 = THREE.MathUtils.smoothstep(t, 0.75, 1.85);
        return [[BI.cape1, 1 - w2], [BI.cape2, w2]];
      } else if (t < 2.95) {
        const w3 = THREE.MathUtils.smoothstep(t, 1.85, 2.95);
        return [[BI.cape2, 1 - w3], [BI.cape3, w3]];
      } else {
        const w4 = THREE.MathUtils.smoothstep(t, 2.95, 4.0);
        return [[BI.cape3, 0.55 + 0.45 * (1 - w4)], [BI.cape4, 0.45 * w4]];
      }
    });
    const cloakMesh = new THREE.SkinnedMesh(cloakGeo, cloakMat);
    cloakMesh.name = 'ExecutionerCloak';
    cloakMesh.castShadow = true;
    cloakMesh.receiveShadow = true;
    cloakMesh.frustumCulled = false;
    cloakMesh.bind(skeleton);
    model.add(cloakMesh);
  }

  // ---------------- 4. Smoothly Skinned Sculpted Executioner Torso Under-Suit ----------------
  {
    const torsoSpec = [
      [0.525, 0.104, 0.078, 0.000],
      [0.575, 0.112, 0.084, 0.002],
      [0.625, 0.102, 0.078, 0.004],
      [0.675, 0.110, 0.082, 0.006],
      [0.735, 0.126, 0.090, 0.006],
      [0.805, 0.144, 0.095, 0.006],
      [0.858, 0.132, 0.086, 0.004],
      [0.892, 0.068, 0.064, 0.004],
      [0.935, 0.046, 0.048, 0.006],
    ];
    const SEG = 24;
    const rings = torsoSpec.map(([y, rx, rz, zo]) => {
      const ring = [];
      for (let i = 0; i < SEG; i++) {
        const a = (i / SEG) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const chestFactor = THREE.MathUtils.smoothstep(y, 0.72, 0.84) * (1 - THREE.MathUtils.smoothstep(y, 0.84, 0.90));
        const pecBulge = sa > 0 ? Math.pow(sa, 2) * 0.014 * chestFactor : 0;
        const spineGroove = sa < -0.5 ? -Math.pow(-sa - 0.5, 2) * 0.010 : 0;
        ring.push(V(ca * rx, y, zo + sa * rz + pecBulge + spineGroove));
      }
      return ring;
    });
    const torsoGeo = makeLoft(rings, true);
    applySkinWeights(torsoGeo, (x, y) => {
      if (y < 0.61) return [[BI.hips, 0.85], [BI.spine, 0.15]];
      if (y < 0.71) {
        const t = (y - 0.61) / 0.10;
        return [[BI.hips, (1 - t) * 0.55], [BI.spine, 0.45 + 0.35 * (1 - Math.abs(t - 0.5) * 2)], [BI.chest, t * 0.45]];
      }
      if (y < 0.87) {
        const t = (y - 0.71) / 0.16;
        return [[BI.spine, (1 - t) * 0.35], [BI.chest, 0.65 + 0.35 * t]];
      }
      const t = THREE.MathUtils.clamp((y - 0.87) / 0.065, 0, 1);
      return [[BI.chest, 1 - t], [BI.neck, t]];
    });
    const torsoMesh = new THREE.SkinnedMesh(torsoGeo, darkIronMat);
    torsoMesh.name = 'ExecutionerCuirassBase';
    torsoMesh.castShadow = true;
    torsoMesh.receiveShadow = true;
    torsoMesh.frustumCulled = false;
    torsoMesh.bind(skeleton);
    model.add(torsoMesh);
  }

  // ---------------- 5. Sculpted Organic Pointed Gothic Executioner Hood ----------------
  // Sweeping gothic cowl narrowing smoothly from draped collar to a sharp overhanging brow & swept rear peak!
  {
    const RINGS = 20, ARC = 26;
    const rings = [];
    for (let r = 0; r <= RINGS; r++) {
      const v = r / RINGS; // 0 = shoulder cowl flare, 1 = sharp gothic apex
      const ring = [];
      const y = THREE.MathUtils.lerp(0.862, 1.175, Math.pow(v, 0.90));
      // Elegant S-curve spine: sits snug at neck, curves forward over brow, tapers backward into gothic point
      const zCenter = -0.008 + Math.sin(v * Math.PI * 1.15) * 0.036 - Math.pow(v, 2.1) * 0.078;
      // Smooth continuous teardrop/ogive width taper (NO boxy cylinder!)
      const neckPinch = 1.0 - 0.18 * Math.exp(-Math.pow((v - 0.18) / 0.14, 2));
      const taper = Math.pow(1 - Math.pow(v, 1.35), 0.72);
      const radX = (0.142 * (1 - v) * (1 - v) * 0.45 + 0.104 * taper) * neckPinch;
      const radZ = (0.132 * (1 - v) * (1 - v) * 0.40 + 0.128 * taper) * (0.94 + 0.18 * Math.sin(v * Math.PI));

      // Horseshoe face opening exposing the dark void face & ember eyes
      const frontGap = v < 0.16 ? 0.0 : v < 0.74
        ? Math.sin(THREE.MathUtils.clamp((v - 0.14) / 0.60, 0, 1) * Math.PI) * 0.58
        : 0.0;
      for (let c = 0; c < ARC; c++) {
        const u = c / (ARC - 1);
        const s = (u - 0.5) * 2; // -1 right front .. 0 center back .. +1 left front
        const angStart = Math.PI * 0.5 - frontGap;
        const angEnd = -Math.PI * 1.5 + frontGap;
        const a = THREE.MathUtils.lerp(angStart, angEnd, u);
        // Sculpted natural cloth folds fanning from the crown toward the cheeks and back
        const fold = (Math.sin(s * Math.PI * 3.0 + v * 3.5) * 0.0065 + Math.cos(s * Math.PI * 6.0) * 0.0025) * (1 - v * 0.75);
        // Dramatic overhanging pointed assassin/executioner brow beak
        const frontEdge = Math.pow(Math.abs(s), 2.2);
        const browBeak = frontEdge * Math.exp(-Math.pow((v - 0.72) / 0.17, 2)) * 0.044;
        // Subtle center dorsal seam ridge on back of hood
        const backSeam = Math.exp(-s * s * 18.0) * Math.sin(v * Math.PI) * 0.012;
        const x = Math.cos(a) * (radX + fold);
        const z = zCenter + Math.sin(a) * (radZ + fold) + browBeak - backSeam;
        ring.push(V(x, y, z));
      }
      rings.push(ring);
    }
    const hoodGeo = makeLoft(rings, false);
    applySkinWeights(hoodGeo, (x, y, z, u, v) => {
      if (v < 0.22) {
        const t = v / 0.22;
        return [[BI.chest, (1 - t) * 0.75], [BI.neck, 0.25 + t * 0.55], [BI.head, t * 0.20]];
      }
      if (v < 0.45) {
        const t = (v - 0.22) / 0.23;
        return [[BI.neck, (1 - t) * 0.65], [BI.head, 0.35 + t * 0.65]];
      }
      return [[BI.head, 1.0]];
    });
    const hoodMesh = new THREE.SkinnedMesh(hoodGeo, hoodMat);
    hoodMesh.name = 'ExecutionerHood';
    hoodMesh.castShadow = true;
    hoodMesh.receiveShadow = true;
    hoodMesh.frustumCulled = false;
    hoodMesh.bind(skeleton);
    model.add(hoodMesh);
  }

  // ---------------- 6. Smoothly Skinned Crimson Front Tabard / Loincloth ----------------
  {
    const ROWS = 14, COLS = 12;
    const rings = [];
    for (let r = 0; r <= ROWS; r++) {
      const v = r / ROWS;
      const row = [];
      const yBase = THREE.MathUtils.lerp(0.555, 0.205, v);
      const halfW = THREE.MathUtils.lerp(0.068, 0.092, Math.pow(v, 0.8));
      const zFront = 0.088 + 0.024 * Math.sin(v * Math.PI * 0.6) + 0.016 * v;
      for (let c = 0; c < COLS; c++) {
        const u = c / (COLS - 1), s = (u - 0.5) * 2;
        const x = s * halfW;
        const fold = Math.cos(s * Math.PI * 2.5) * 0.009 * v;
        const tipDrop = (1 - Math.abs(s)) * 0.052 * Math.pow(v, 1.45);
        row.push(V(x, yBase - tipDrop, zFront - s * s * 0.016 + fold));
      }
      rings.push(row);
    }
    const tabardGeo = makeLoft(rings, false);
    applySkinWeights(tabardGeo, (x, y, z, u, v) => {
      if (v < 0.35) return [[BI.hips, 1.0]];
      const t = (v - 0.35) / 0.65;
      if (x > 0.015) return [[BI.hips, 1 - t * 0.45], [BI.thigh_L, t * 0.45]];
      if (x < -0.015) return [[BI.hips, 1 - t * 0.45], [BI.thigh_R, t * 0.45]];
      return [[BI.hips, 1 - t * 0.35], [BI.thigh_L, t * 0.175], [BI.thigh_R, t * 0.175]];
    });
    const tabardMesh = new THREE.SkinnedMesh(tabardGeo, cloakMat);
    tabardMesh.name = 'ExecutionerTabard';
    tabardMesh.castShadow = true;
    tabardMesh.receiveShadow = true;
    tabardMesh.frustumCulled = false;
    tabardMesh.bind(skeleton);
    model.add(tabardMesh);
  }

  // ---------------- 7. Head: Shadow-Void Face & Smoldering Ember Eyes ----------------
  {
    const skull = new THREE.SphereGeometry(0.066, 18, 14);
    skull.scale(0.86, 1.12, 0.96);
    addPart(head, skull, voidFaceMat, [0, 0.058, 0.012]);

    const jaw = new THREE.CylinderGeometry(0.046, 0.036, 0.050, 10);
    addPart(head, jaw, darkIronMat, [0, 0.022, 0.034], [0.16, 0, 0]);

    const eyeGeo = new THREE.SphereGeometry(0.0080, 8, 6);
    eyeGeo.scale(1.65, 0.48, 0.7);
    addPart(head, eyeGeo, eyeMat, [0.021, 0.062, 0.066], [0, 0.18, -0.22]);
    addPart(head, eyeGeo, eyeMat, [-0.021, 0.062, 0.066], [0, -0.18, 0.22]);
  }

  // ---------------- 8. Layered Cowl Scarf, Segmented Gothic Cuirass, Leather Baldrics & Ornate Belt ----------------
  {
    // Draped crimson cowl scarf & upper-back mantle collar
    const scarf1 = new THREE.TorusGeometry(0.114, 0.032, 10, 24);
    scarf1.scale(1.16, 0.98, 0.84);
    addPart(chest, scarf1, hoodMat, [0, 0.110, 0.004], [Math.PI / 2 + 0.18, 0, 0]);
    const scarf2 = new THREE.TorusGeometry(0.096, 0.024, 10, 22);
    scarf2.scale(1.10, 0.94, 0.76);
    addPart(chest, scarf2, hoodMat, [0, 0.086, 0.026], [Math.PI / 2 + 0.34, 0, 0]);

    // Sculpted steel gorget & layered gothic breastplate with central thoracic ridge
    const breast = new THREE.CylinderGeometry(0.128, 0.102, 0.165, 16);
    breast.scale(1.14, 1.0, 0.72);
    addPart(chest, breast, ironMat, [0, 0.024, 0.014]);

    // Overlapping segmented abdominal iron lames (3 sculpted plates tapering down the torso!)
    for (let i = 0; i < 3; i++) {
      const r = 0.106 - i * 0.005;
      const lame = new THREE.CylinderGeometry(r, r - 0.004, 0.036, 14, 1, false, -Math.PI * 0.48, Math.PI * 0.96);
      lame.scale(1.10, 1.0, 0.78);
      addPart(spine, lame, i % 2 === 0 ? ironMat : darkIronMat, [0, 0.060 - i * 0.034, 0.016]);
    }

    // Center bronze sternum keel + raised pectoral trim
    addPart(chest, new THREE.BoxGeometry(0.014, 0.140, 0.016), bronzeMat, [0, 0.028, 0.098], [0.06, 0, 0]);
    const vTrim = new THREE.BoxGeometry(0.012, 0.135, 0.014);
    addPart(chest, vTrim, bronzeMat, [0.052, 0.052, 0.096], [0.12, 0.28, -0.48]);
    addPart(chest, vTrim, bronzeMat, [-0.052, 0.052, 0.096], [0.12, -0.28, 0.48]);

    // Warm dark-leather diagonal baldric cross-straps with gleaming bronze studs (char_concepts.jpg!)
    const strap = new THREE.BoxGeometry(0.028, 0.255, 0.014);
    addPart(chest, strap, leatherMat, [0, 0.014, 0.100], [0.10, 0, 0.56]);
    addPart(chest, strap, leatherMat, [0, 0.014, 0.098], [0.10, 0, -0.56]);
    const studGeo = new THREE.SphereGeometry(0.009, 8, 6);
    for (const sx of [-1, 1]) {
      addPart(chest, studGeo, bronzeMat, [sx * 0.048, 0.060, 0.105]);
      addPart(chest, studGeo, bronzeMat, [sx * 0.036, 0.006, 0.104]);
      addPart(chest, studGeo, bronzeMat, [sx * 0.032, -0.044, 0.098]);
    }

    // Layered leather war-belt + ornate circular bronze Executioner medallion buckle at waist (hips)
    const belt = new THREE.CylinderGeometry(0.118, 0.122, 0.054, 18);
    belt.scale(1.06, 1.0, 0.80);
    addPart(hips, belt, leatherMat, [0, 0.020, 0.004]);
    const beltRimTop = new THREE.TorusGeometry(0.114, 0.0055, 6, 24);
    beltRimTop.scale(1.06, 0.80, 1.0);
    addPart(hips, beltRimTop, bronzeMat, [0, 0.046, 0.004], [Math.PI / 2, 0, 0]);
    const beltRimBot = beltRimTop.clone();
    addPart(hips, beltRimBot, bronzeMat, [0, -0.004, 0.004], [Math.PI / 2, 0, 0]);
    // Circular engraved bronze medallion buckle + hanging leather strap
    addPart(hips, new THREE.TorusGeometry(0.033, 0.0085, 8, 18), bronzeMat, [0, 0.020, 0.099]);
    addPart(hips, new THREE.CylinderGeometry(0.025, 0.025, 0.012, 12), darkIronMat, [0, 0.020, 0.096], [Math.PI / 2, 0, 0]);
    addPart(hips, new THREE.OctahedronGeometry(0.013, 0), bronzeMat, [0, 0.020, 0.105]);
    addPart(hips, new THREE.BoxGeometry(0.022, 0.145, 0.010), leatherMat, [0.054, -0.055, 0.090], [0.12, 0.25, -0.14]);

    // Hanging dark-steel layered side tasset hip-plates (flanking the crimson tabard)
    for (const sx of [-1, 1]) {
      for (let t = 0; t < 2; t++) {
        const tasset = new THREE.BoxGeometry(0.072 - t * 0.008, 0.105, 0.016);
        addPart(hips, tasset, t === 0 ? ironMat : darkIronMat, [sx * (0.094 + t * 0.004), -0.058 - t * 0.082, 0.048 - t * 0.004], [0.06, sx * 0.52, sx * -0.10]);
      }
      addPart(hips, new THREE.BoxGeometry(0.068, 0.012, 0.020), bronzeMat, [sx * 0.098, -0.188, 0.044], [0.06, sx * 0.52, sx * -0.10]);
    }
  }

  // ---------------- 9. Solid Sculpted Overlapping Pauldrons, Sleek Elbow Couters, Fluted Bracers & Gauntlets ----------------
  for (const [side, sx] of [['L', 1], ['R', -1]]) {
    const clav = B['clavicle_' + side];
    const up = B['upperarm_' + side];
    const fore = B['forearm_' + side];
    const hand = B['hand_' + side];

    // Ornate bronze cloak clasp brooch on clavicle
    addPart(clav, new THREE.CylinderGeometry(0.019, 0.021, 0.012, 10), bronzeMat, [sx * 0.048, 0.018, 0.058], [Math.PI / 2 + 0.25, 0, 0]);

    // Solid sculpted gothic layered pauldron (closed dome cap + two overlapping curved lames — ZERO floating gaps!)
    const mainDome = new THREE.SphereGeometry(0.072, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62);
    mainDome.scale(1.06, 0.88, 1.14);
    addPart(up, mainDome, ironMat, [sx * 0.006, 0.014, 0], [0, 0, -sx * 0.42]);
    // Lower overlapping pauldron lame hugging the upper bicep
    const lame1 = new THREE.CylinderGeometry(0.064, 0.058, 0.042, 14, 1, false, sx > 0 ? -Math.PI * 0.15 : Math.PI * 0.15, Math.PI * 1.15);
    addPart(up, lame1, darkIronMat, [sx * 0.014, -0.028, 0], [0, 0, sx * 0.14]);
    const lame2 = new THREE.CylinderGeometry(0.056, 0.050, 0.036, 14, 1, false, sx > 0 ? -Math.PI * 0.15 : Math.PI * 0.15, Math.PI * 1.15);
    addPart(up, lame2, ironMat, [sx * 0.018, -0.056, 0], [0, 0, sx * 0.14]);
    // Raised bronze pauldron ridge & rivets
    const pRidge = new THREE.TorusGeometry(0.071, 0.0055, 6, 18, Math.PI * 0.95);
    addPart(up, pRidge, bronzeMat, [sx * 0.008, 0.016, 0], [0, Math.PI / 2, -sx * 0.42]);

    // Upper arm quilted dark sleeve + crimson arm binding
    addPart(up, new THREE.CapsuleGeometry(0.040, 0.118, 6, 12), underClothMat, [sx * 0.012, -0.092, -0.004], [0.05, 0, sx * 0.12]);
    addPart(up, new THREE.CylinderGeometry(0.042, 0.040, 0.026, 12), hoodMat, [sx * 0.018, -0.130, -0.006], [0.05, 0, sx * 0.12]);

    // Sleek sculpted gothic elbow couter (armored fan shell instead of round ball!)
    addPart(fore, new THREE.CapsuleGeometry(0.034, 0.022, 6, 10), underClothMat, [0, 0.002, -0.004]);
    const couter = new THREE.OctahedronGeometry(0.034, 1);
    couter.scale(0.86, 1.18, 0.72);
    addPart(fore, couter, ironMat, [sx * 0.012, 0.002, -0.018], [0.22, sx * 0.35, 0]);
    addPart(fore, new THREE.TorusGeometry(0.035, 0.0045, 6, 14), bronzeMat, [0, -0.016, 0], [Math.PI / 2, 0, 0]);

    // Forearm under-sleeve + fluted steel vambrace/bracer
    addPart(fore, new THREE.CapsuleGeometry(0.033, 0.105, 6, 12), underClothMat, [sx * 0.006, -0.080, 0.007], [-0.08, 0, sx * 0.06]);
    const bracer = new THREE.CylinderGeometry(0.042, 0.034, 0.118, 10);
    bracer.scale(1.0, 1.0, 1.08);
    addPart(fore, bracer, ironMat, [sx * 0.008, -0.095, 0.008], [-0.08, 0, sx * 0.06]);
    addPart(fore, new THREE.BoxGeometry(0.010, 0.115, 0.020), bronzeMat, [sx * 0.042, -0.095, 0.004], [-0.08, 0, sx * 0.06]);
    addPart(fore, new THREE.TorusGeometry(0.035, 0.005, 6, 14), bronzeMat, [sx * 0.011, -0.148, 0.012], [Math.PI / 2 - 0.08, 0, 0]);

    // Articulated dark iron gauntlet (hand)
    addPart(hand, new THREE.BoxGeometry(0.042, 0.056, 0.030), darkIronMat, [0, -0.026, 0.004]);
    addPart(hand, new THREE.BoxGeometry(0.044, 0.019, 0.020), ironMat, [0, -0.046, 0.014], [0.25, 0, 0]);
    const curl = side === 'L' ? 1.18 : 0.62;
    addPart(hand, new THREE.CylinderGeometry(0.018, 0.015, 0.042, 8), leatherMat, [0, -0.054, 0.012], [curl, 0, Math.PI / 2]);
    addPart(hand, new THREE.CapsuleGeometry(0.0095, 0.024, 4, 8), ironMat, [-sx * 0.022, -0.032, 0.018], [0.4, 0, sx * 0.65]);
  }

  // ---------------- 10. Athletic Legs, Gothic Knee Poleyns, Fluted Greaves & Sleek Armored Boots ----------------
  for (const [side, sx] of [['L', 1], ['R', -1]]) {
    const thigh = B['thigh_' + side];
    const shin = B['shin_' + side];
    const foot = B['foot_' + side];
    const toe = B['toe_' + side];

    addPart(thigh, new THREE.CapsuleGeometry(0.056, 0.160, 6, 12), underClothMat, [0, -0.122, 0.004], [-0.04, 0, 0]);
    const cuisse = new THREE.CylinderGeometry(0.060, 0.048, 0.172, 10, 1, false, -Math.PI * 0.55, Math.PI * 1.1);
    addPart(thigh, cuisse, ironMat, [0, -0.118, 0.014], [-0.04, 0, 0]);

    // Sleek diamond-faceted gothic knee poleyn
    const knee = new THREE.OctahedronGeometry(0.045, 1);
    knee.scale(0.88, 1.18, 0.86);
    addPart(shin, knee, ironMat, [0, -0.006, 0.022]);
    addPart(shin, new THREE.ConeGeometry(0.016, 0.020, 6), bronzeMat, [0, -0.006, 0.058], [Math.PI / 2, 0, 0]);

    addPart(shin, new THREE.CapsuleGeometry(0.042, 0.155, 6, 12), leatherMat, [0, -0.120, -0.008], [0.05, 0, 0]);
    const greave = new THREE.CylinderGeometry(0.047, 0.035, 0.186, 10);
    greave.scale(0.95, 1.0, 1.05);
    addPart(shin, greave, ironMat, [0, -0.125, 0.004], [0.04, 0, 0]);
    addPart(shin, new THREE.BoxGeometry(0.012, 0.176, 0.016), bronzeMat, [0, -0.125, 0.044], [0.04, 0, 0]);

    // Sleek tapered armored sabaton boot (sole flush at world y = 0.000!)
    addPart(foot, new THREE.CylinderGeometry(0.036, 0.038, 0.052, 10), leatherMat, [0, -0.024, 0.0]);
    // Sculpted heel block (bottom at local y = -0.065 -> world y = 0.000)
    const heel = new THREE.CylinderGeometry(0.032, 0.035, 0.022, 10);
    heel.scale(0.95, 1.0, 1.18);
    addPart(foot, heel, darkIronMat, [0, -0.054, 0.004]);
    // Tapered leather vamp
    const vamp = new THREE.CapsuleGeometry(0.030, 0.062, 6, 10);
    addPart(foot, vamp, leatherMat, [0, -0.036, 0.048], [Math.PI / 2 + 0.22, 0, 0]);
    // Armored gothic sabaton toe cap (bottom flush at world y = 0.000!)
    const toeCap = new THREE.SphereGeometry(0.036, 12, 8);
    toeCap.scale(0.88, 0.56, 1.42);
    addPart(toe, toeCap, ironMat, [0, 0.002, 0.008]);
    const soleFore = new THREE.CylinderGeometry(0.030, 0.032, 0.014, 10);
    soleFore.scale(0.95, 1.0, 1.38);
    addPart(toe, soleFore, darkIronMat, [0, -0.011, 0.006]);
  }

  // ---------------- 11. Mount Forged Broad-Dao cleanly in left gauntlet (hand_L) ----------------
  const { dao, DAO_GUARD, DAO_TIP } = buildExecutionerDao({ uTime, uCue });
  const ds = (swRoot.y - swTip.y) / (DAO_TIP - DAO_GUARD);
  dao.rotation.z = Math.PI;
  dao.scale.setScalar(ds);
  dao.position.set(0, swRoot.y + DAO_GUARD * ds, 0.012);
  B.hand_L.add(dao);

  // ---------------- 12. Visual Skeleton Joint Markers (shown when #bones debug is active) ----------------
  const jointGeo = new THREE.SphereGeometry(0.013, 10, 8);
  const jointMatMajor = new THREE.MeshBasicMaterial({ color: 0x00ffd0, depthTest: false, transparent: true, opacity: 0.95 });
  const jointMatCape = new THREE.MeshBasicMaterial({ color: 0xff6b4a, depthTest: false, transparent: true, opacity: 0.92 });
  const markers = [];
  for (const b of boneList) {
    const isCape = b.name.startsWith('cape');
    const m = new THREE.Mesh(jointGeo, isCape ? jointMatCape : jointMatMajor);
    m.renderOrder = 10;
    m.scale.setScalar(b.name === 'hips' || b.name === 'chest' || b.name === 'head' ? 1.35 : 0.88);
    b.add(m);
    markers.push(m);
  }
  const setDebugMarkers = (on) => { for (const m of markers) m.visible = on; };
  setDebugMarkers(false);

  return {
    model,
    bones: B,
    root: B.root,
    dao,
    skeleton,
    setDebugMarkers,
    ANKLE_Y: 0.065,
  };
}
