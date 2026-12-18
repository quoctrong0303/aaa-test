// Procedural vegetation: instanced wind-blown grass, recursive trees with LOD,
// ivy, hanging vines, moss decals, leaf litter, distant tree line and terrain.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { genSet, Noise } from './textures.js';
import { U, worldUV } from './materials.js';
import { terrainHeight, POOL, LAYER_FX, LAYER_FAR, CLEARINGS } from './world.js';

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const inBuilding = (x, z, m = 0.4) =>
  (x > -22 - m && x < 22 + m && z > -16 - m && z < 10 + m) && !(x < -12 + m && z > 2 - m) && !(x < -12 + m && z < -10 + m);

function windPatch(mat, strength = 1, worldWind = true) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = U.uTime;
    sh.uniforms.uCam = { value: new THREE.Vector3() };
    mat.userData.sh = sh;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uTime; varying float vH;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vH = clamp(position.y / ${strength < 0.5 ? '3.0' : '0.6'}, 0.0, 1.0);`)
      .replace('#include <project_vertex>', `
        vec4 wpos = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wpos = instanceMatrix * wpos;
        #endif
        wpos = modelMatrix * wpos;
        float ph = wpos.x*0.35 + wpos.z*0.27;
        float gust = sin(uTime*0.9 + ph*0.3)*0.5+0.5;
        float w = (sin(uTime*2.1 + ph) * 0.6 + sin(uTime*3.7 + ph*1.7)*0.25) * (0.4 + gust*0.8);
        float k = ${strength.toFixed(3)} * vH * vH;
        wpos.x += w * k * 0.9 + gust*k*0.5;
        wpos.z += w * k * 0.4;
        wpos.y -= abs(w) * k * 0.15;
        vec4 mvPosition = viewMatrix * wpos;
        gl_Position = projectionMatrix * mvPosition;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vH;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        diffuseColor.rgb *= mix(0.35, 1.05, vH);`);
  };
  return mat;
}

export function buildNature(scene, world, M, T, q) {
  const r = rng(77);
  const nz = new Noise(5);
  const group = new THREE.Group();
  scene.add(group);
  const out = { group, waterLeaves: null };

  // ---------- terrain ----------
  {
    const g = new THREE.PlaneGeometry(300, 300, 150, 150);
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      // the slab under the building hides the terrain; cut it away beneath the pool basin
      const underPool = x > POOL.x0 - 2.5 && x < POOL.x1 + 2.5 && z > POOL.z0 - 2.5 && z < POOL.z1 + 2.5;
      p.setY(i, underPool ? -4 : terrainHeight(x, z));
    }
    g.computeVertexNormals();
    worldUV(g, 4);
    const m = new THREE.Mesh(g, M.ground);
    m.receiveShadow = true;
    m.position.set(0, 0, 0);
    group.add(m);
  }

  // ---------- meadow map: one source of truth for ground colour and grass placement ----------
  // R ground cover, G dryness, B bare soil / gravel, A wildflowers; 120 m square around the baths
  const MEADOW_C = [3, -3], MEADOW_S = 120, MR = 256;
  const meadowAt = (x, z) => {
    if (inBuilding(x, z, 0)) return [0, 0, 1, 0];
    const big = nz.fbm(x * 0.05 + 50, z * 0.05 + 50, 4, 256);
    let soil = 0;
    if (inBuilding(x, z, 1.6)) soil = 0.85;                                   // gravel apron by the walls
    for (const [cx, cz, cr] of CLEARINGS) { const d = Math.hypot(x - cx, z - cz); soil = Math.max(soil, 1 - THREE.MathUtils.smoothstep(d, cr * 0.55, cr + 1.2)); }
    soil = Math.max(soil, THREE.MathUtils.smoothstep(0.32, 0.22, big) * 0.7); // worn bare patches
    const cover = THREE.MathUtils.clamp(0.35 + big * 0.9, 0, 1) * (1 - soil * 0.9);
    const dry = THREE.MathUtils.clamp(nz.fbm(x * 0.03 + 9, z * 0.03 - 4, 3, 256) * 1.4 - 0.25, 0, 1);
    const fl = THREE.MathUtils.clamp((nz.fbm(x * 0.09 - 20, z * 0.09 + 31, 3, 256) - 0.5) * 3, 0, 1) * cover;
    return [cover, dry, soil, fl];
  };  world.meadowAt = meadowAt; // fuel map for ground fires

  {
    const data = new Uint8Array(MR * MR * 4);
    for (let j = 0; j < MR; j++) for (let i = 0; i < MR; i++) {
      const x = MEADOW_C[0] + ((i + 0.5) / MR - 0.5) * MEADOW_S, z = MEADOW_C[1] + ((j + 0.5) / MR - 0.5) * MEADOW_S;
      const m = meadowAt(x, z), o = (j * MR + i) * 4;
      for (let k = 0; k < 4; k++) data[o + k] = Math.round(m[k] * 255);
    }
    const tex = new THREE.DataTexture(data, MR, MR, THREE.RGBAFormat);
    tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping; tex.needsUpdate = true;
    U.uMeadow.value = tex;
  }

  // ---------- grass: curved multi-blade tufts ----------
  {
    // one tuft = 7 curved blades fanned around the root; rounded normals across each blade
    const pos = [], uv = [], nor = [], idx = [];
    const tr = rng(808);
    const SEG = 3;
    for (let b = 0; b < 7; b++) {
      const a = (b / 7) * Math.PI * 2 + tr() * 0.9, lean = 0.12 + tr() * 0.22, h = 0.34 + tr() * 0.26, w = 0.018 + tr() * 0.01;
      const sp = 0.02 + tr() * 0.07, ox = Math.cos(a) * sp, oz = Math.sin(a) * sp, dx = Math.cos(a), dz = Math.sin(a), px = -dz, pz = dx, twist = (tr() - 0.5) * 0.8;
      const base = pos.length / 3;
      for (let i = 0; i <= SEG; i++) {
        const t = i / SEG, ww = w * (1 - t * 0.9), bend = t * t * lean;
        const cx = ox + dx * bend, cz = oz + dz * bend, y = t * h * (1 - t * t * lean * 0.6);
        const tx = px * Math.cos(twist * t) + dx * Math.sin(twist * t), tz = pz * Math.cos(twist * t) + dz * Math.sin(twist * t);
        pos.push(cx - tx * ww, y, cz - tz * ww, cx + tx * ww, y, cz + tz * ww);
        uv.push(0, t, 1, t);
        // facing normal, bowed outward on each edge so the blade shades as a soft cylinder
        nor.push(dx * 0.55 - tx * 0.45, 0.55, dz * 0.55 - tz * 0.45, dx * 0.55 + tx * 0.45, 0.55, dz * 0.55 + tz * 0.45);
        if (i < SEG) { const k = base + i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
      }
    }
    const tuft = new THREE.BufferGeometry();
    tuft.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    tuft.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    tuft.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    tuft.setIndex(idx);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, side: THREE.DoubleSide, envMapIntensity: 0.3 });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = U.uTime; sh.uniforms.uSunDir = U.uSunDir; sh.uniforms.uSunCol = U.uSunCol; sh.uniforms.uShock = U.uShock; sh.uniforms.uMovers = U.uMovers;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          uniform float uTime; uniform vec4 uShock[4]; uniform vec4 uMovers[4]; varying float vH; varying float vGust; varying vec3 vGW;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vH = uv.y;`)
        .replace('#include <project_vertex>', `
          vec4 wpos = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            wpos = instanceMatrix * wpos;
          #endif
          wpos = modelMatrix * wpos;
          // rolling gust fronts sweep across the field; each tuft also flutters on its own
          vec2 wd = normalize(vec2(1.0, 0.45));
          float front = dot(wpos.xz, wd) * 0.16 - uTime * 0.9;
          float gust = pow(sin(front) * 0.5 + 0.5, 3.0);
          float flutter = sin(uTime * 3.1 + wpos.x * 1.7 + wpos.z * 1.3) * 0.35 + sin(uTime * 5.3 + wpos.z * 2.9) * 0.15;
          float k = vH * vH;
          vec2 off = wd * (0.08 + gust * 0.32) * k + vec2(flutter, flutter * 0.6) * 0.07 * k;
          // shock fronts (38 m/s): blades are thrown outward as the ring passes, stay pressed
          // down behind it and spring back as the pressure decays
          for (int i = 0; i < 4; i++) {
            float age = uTime - uShock[i].z;
            if (age < 0.0 || age > 2.5) continue;
            vec2 dv = wpos.xz - uShock[i].xy; float dd = length(dv) + 1e-3;
            float front = age * 38.0;
            float amp = uShock[i].w / (1.0 + dd * dd * 0.012);
            float push = exp(-pow((dd - front) / 1.6, 2.0)) * 1.0 + step(dd, front) * 0.45 * exp(-age * 1.8);
            off += dv / dd * push * amp * 0.9 * k;
          }
          // bodies pushing through: blades within r are pressed outward, strongest at the feet
          for (int i = 0; i < 4; i++) {
            if (uMovers[i].z <= 0.0) continue;
            vec2 dv = wpos.xz - uMovers[i].xy; float dd = length(dv) + 1e-3;
            float inf = 1.0 - smoothstep(uMovers[i].z * 0.4, uMovers[i].z, dd);
            off += dv / dd * inf * 0.6 * k;
          }
          wpos.xz += off; wpos.y -= dot(off, off) * 0.9;
          // tufts far from the eye sink into the ground instead of popping out
          float fd = distance(wpos.xyz, cameraPosition);
          #ifdef USE_INSTANCING
            wpos.y -= smoothstep(32.0, 46.0, fd) * 0.7 * vH;
          #endif
          vGust = gust; vGW = wpos.xyz;
          vec4 mvPosition = viewMatrix * wpos;
          gl_Position = projectionMatrix * mvPosition;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform vec3 uSunDir; uniform vec3 uSunCol; varying float vH; varying float vGust; varying vec3 vGW;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          {
            // painted ramp: cool shadowed roots, the tuft's own hue, sun-warmed tips
            vec3 c = diffuseColor.rgb;
            vec3 root = c * vec3(0.32, 0.42, 0.5);
            vec3 tip = c * 1.25 + vec3(0.07, 0.055, 0.0);
            diffuseColor.rgb = vH < 0.55 ? mix(root, c, vH / 0.55) : mix(c, tip, (vH - 0.55) / 0.45);
            diffuseColor.rgb *= 1.0 + vGust * 0.28 * vH;   // gust sheen
          }`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          {
            // light through the blade tips when looking toward the sun
            vec3 vd = normalize(vGW - cameraPosition);
            float back = pow(max(dot(vd, uSunDir), 0.0), 3.0) * smoothstep(-0.05, 0.2, uSunDir.y);
            totalEmissiveRadiance += diffuseColor.rgb * uSunCol * back * vH * vH * 0.55;
          }`);
    };
    mat.customProgramCacheKey = () => 'grass-tuft';
    const count = Math.round(q.grass * 0.8);
    const mesh = new THREE.InstancedMesh(tuft, mat, count);
    const m4 = new THREE.Matrix4(), qn = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
    const lush = new THREE.Color(0.075, 0.17, 0.045), dryC = new THREE.Color(0.32, 0.26, 0.085), deep = new THREE.Color(0.05, 0.13, 0.06);
    let n = 0, tries = 0;
    const indoorSpots = [[-2, 9.2, 8, 0.8], [8, 9, 1.5, 1.2], [9.5, 7.8, 1.0, 1.0], [-11.2, -13, 1.2, 1.5], [21, 5, 1, 3], [-17, 1.2, 4, 0.8]];
    while (n < count && tries < count * 8) {
      tries++;
      let x, z, mm = null;
      if (r() < 0.05) {
        const sp = indoorSpots[Math.floor(r() * indoorSpots.length)];
        x = sp[0] + (r() - 0.5) * 2 * sp[2]; z = sp[1] + (r() - 0.5) * 2 * sp[3];
        if (x > POOL.x0 - 0.6 && x < POOL.x1 + 0.6 && z > POOL.z0 - 0.6 && z < POOL.z1 + 0.6) continue;
      } else {
        const a = r() * Math.PI * 2, d = 5 + Math.sqrt(r()) * 41;
        x = 3 + Math.cos(a) * d; z = -3 + Math.sin(a) * d;
        if (inBuilding(x, z)) continue;
        mm = meadowAt(x, z);
        if (r() > mm[0] * (1 - mm[2])) continue;            // density follows the painted cover
      }
      const y = terrainHeight(x, z) * (inBuilding(x, z, 0) ? 0 : 1);
      const sc = 0.65 + r() * 0.9;
      p.set(x, Math.max(y, 0) - 0.02, z);
      qn.setFromEuler(new THREE.Euler((r() - 0.5) * 0.25, r() * Math.PI * 2, (r() - 0.5) * 0.25));
      s.set(sc, sc * (0.75 + r() * 0.7) * (mm ? 0.75 + mm[1] * 0.5 : 1), sc);
      m4.compose(p, qn, s);
      mesh.setMatrixAt(n, m4);
      const dry = mm ? mm[1] : 0.3;
      c.copy(lush).lerp(dryC, THREE.MathUtils.clamp(dry * 0.9 + (r() - 0.5) * 0.35, 0, 1)).lerp(deep, r() * 0.35);
      c.offsetHSL((r() - 0.5) * 0.03, 0, (r() - 0.5) * 0.04);
      mesh.setColorAt(n, c);
      n++;
    }
    mesh.count = n;
    // One mesh spanning the whole meadow was drawn in full every frame (it could not be culled).
    // Tile it into 12 m cells: each tile has its own bounds (padded for wind sway and the
    // shock-wave bend) so only the tiles in view are drawn. Instances keep their random order,
    // so a quality preset still thins every tile evenly by drawing its first k instances.
    const TILE = 12, tiles = new Map(), tm = new THREE.Matrix4(), tc = new THREE.Color();
    for (let i = 0; i < n; i++) {
      mesh.getMatrixAt(i, tm);
      const key = Math.floor(tm.elements[12] / TILE) + ',' + Math.floor(tm.elements[14] / TILE);
      (tiles.get(key) || tiles.set(key, []).get(key)).push(i);
    }
    const parts = [];
    for (const ids of tiles.values()) {
      const t = new THREE.InstancedMesh(tuft, mat, ids.length);
      ids.forEach((i, j) => { mesh.getMatrixAt(i, tm); t.setMatrixAt(j, tm); mesh.getColorAt(i, tc); t.setColorAt(j, tc); });
      t.computeBoundingSphere(); t.boundingSphere.radius += 1.2;
      t.userData.full = ids.length;
      t.receiveShadow = true;
      t.layers.set(LAYER_FX);
      group.add(t); parts.push(t);
    }
    mesh.dispose();
    out.grass = {
      parts, total: n,
      get instanceMatrix() { return { count: n }; },
      get count() { return parts.reduce((a, t) => a + t.count, 0); },
      base: 1,
      set count(v) { this.base = Math.min(1, v / n); for (const t of parts) t.count = Math.round(t.userData.full * this.base); },
      // density LOD: a tuft 40 m away covers a fraction of a pixel, so far tiles draw a thinned
      // subset (instances are in random order, so the first k are an even sample). The shader's
      // distance fade hides the change in density.
      update(camPos) {
        for (const t of parts) {
          const d = Math.max(0, t.boundingSphere.center.distanceTo(camPos) - t.boundingSphere.radius * 0.5);
          const lod = THREE.MathUtils.clamp(1.25 - d / 32, 0.22, 1);
          t.count = Math.round(t.userData.full * this.base * lod);
        }
      },
    };
  }

  // ---------- foliage cluster texture ----------
  const foliage = genSet(256, (u, v, o) => {
    let a = 0, shade = 0;
    for (let k = 0; k < 26; k++) {
      const cx = 0.15 + nz.v[k * 3] * 0.7, cy = 0.15 + nz.v[k * 3 + 1] * 0.7, ang = nz.v[k * 3 + 2] * 6.28;
      const dx = u - cx, dy = v - cy;
      const lx = dx * Math.cos(ang) + dy * Math.sin(ang), ly = -dx * Math.sin(ang) + dy * Math.cos(ang);
      const L = 0.13, W = 0.06;
      const t = ly / L;
      if (Math.abs(t) < 1 && Math.abs(lx) < W * Math.sqrt(1 - t * t)) { a = 1; shade = nz.v[k * 5 + 9]; }
    }
    const e = Math.hypot(u - 0.5, v - 0.5);
    o.a = e < 0.48 ? a : 0;
    o.r = 0.2 + shade * 0.15; o.g = 0.28 + shade * 0.12; o.b = 0.07 + shade * 0.03;
    o.h = a * 0.5; o.rough = 0.65;
  }, { normalStrength: 2, aniso: 2 });
  const leafMat = windPatch(new THREE.MeshStandardMaterial({ map: foliage.map, normalMap: foliage.normal, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.7, envMapIntensity: 0.35 }), 0.12);
  const barkMat = new THREE.MeshStandardMaterial({ map: T.wood.map, normalMap: T.wood.normal, roughnessMap: T.wood.orm, color: 0x6a5e52, roughness: 1, envMapIntensity: 0.3 });

  // ---------- trees ----------
  function makeTree(seed, height, detail) {
    const tr = rng(seed);
    const branches = [], cards = [];
    const grow = (start, dir, len, rad, depth) => {
      const segs = 3;
      let p = start.clone(), d = dir.clone();
      for (let i = 0; i < segs; i++) {
        const np = p.clone().addScaledVector(d, len / segs);
        const rr = rad * (1 - i / segs * 0.4), rn = rad * (1 - (i + 1) / segs * 0.4);
        const g = new THREE.CylinderGeometry(rn, rr, len / segs, detail ? 7 : 5, 1, true);
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
        g.applyMatrix4(new THREE.Matrix4().compose(p.clone().lerp(np, 0.5), q, new THREE.Vector3(1, 1, 1)));
        branches.push(g);
        p = np;
        d.add(new THREE.Vector3((tr() - 0.5) * 0.3, 0.05, (tr() - 0.5) * 0.3)).normalize();
        if (depth < 2 && i >= (depth === 0 ? 1 : 0)) {
          const nb = depth === 0 ? 3 : 2;
          for (let k = 0; k < nb; k++) {
            const a = tr() * Math.PI * 2;
            const bd = new THREE.Vector3(Math.cos(a), 0.6 + tr() * 0.6, Math.sin(a)).normalize();
            grow(p.clone(), bd, len * (0.5 + tr() * 0.2), rn * 0.55, depth + 1);
          }
        }
      }
      if (depth >= 1) {
        const n = detail ? 7 : 2;
        for (let k = 0; k < n; k++) {
          const cp = p.clone().add(new THREE.Vector3((tr() - 0.5) * 1.6, (tr() - 0.3) * 1.2, (tr() - 0.5) * 1.6));
          const sz = (detail ? 1.3 : 2.4) * (0.7 + tr() * 0.6);
          const g = new THREE.PlaneGeometry(sz, sz);
          g.applyMatrix4(new THREE.Matrix4().compose(cp, new THREE.Quaternion().setFromEuler(new THREE.Euler(tr() * 6, tr() * 6, tr() * 6)), new THREE.Vector3(1, 1, 1)));
          cards.push(g);
        }
      }
    };
    grow(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0), height * 0.55, height * 0.028, 0);
    const strip = (gs) => gs.map((g) => { const x = g.index ? g.toNonIndexed() : g; return x; });
    const trunk = new THREE.Mesh(mergeGeometries(strip(branches)), barkMat);
    const leaves = new THREE.Mesh(mergeGeometries(strip(cards)), leafMat);
    trunk.castShadow = leaves.castShadow = true;
    trunk.receiveShadow = leaves.receiveShadow = true;
    const g = new THREE.Group(); g.add(trunk, leaves);
    return g;
  }
  const treeSpots = [];
  for (let i = 0; i < q.trees; i++) {
    const a = r() * Math.PI * 2, d = 14 + r() * 26;
    const x = 3 + Math.cos(a) * d, z = -3 + Math.sin(a) * d;
    if (inBuilding(x, z, 3) || CLEARINGS.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r + 2)) continue;
    treeSpots.push([x, z, 7 + r() * 6]);
  }
  treeSpots.push([2, 15, 9], [-8, 14, 8], [16, 17, 10]);
  const protos = [];
  for (let k = 0; k < 4; k++) protos.push({ hi: makeTree(100 + k, 10, true), lo: makeTree(100 + k, 10, false) });
  treeSpots.forEach(([x, z, h], i) => {
    const pr = protos[i % protos.length];
    const lod = new THREE.LOD();
    const hi = pr.hi.clone(), lo = pr.lo.clone();
    lod.addLevel(hi, 0); lod.addLevel(lo, 32);
    lod.position.set(x, terrainHeight(x, z) - 0.1, z);
    lod.scale.setScalar(h / 10);
    lod.rotation.y = r() * 6;
    group.add(lod);
    // trunk base radius = 0.028 * height (makeTree), crown spans ~0.32 * height around the top
    { const s = h / 10, y0 = terrainHeight(x, z); world.circles.push({ x, z, r: 0.28 * s + 0.05, y0: y0 - 0.2, y1: y0 + 5.5 * s, top: y0 + h * 1.05, crown: 2.6 * s }); }
  });
  // young tree in the pool hall planter, reaching toward the skylight light
  {
    const t = makeTree(555, 5, true);
    t.position.set(world.planter.x, 0.6, world.planter.z);
    t.scale.setScalar(0.9);
    group.add(t);
    world.circles.push({ x: world.planter.x, z: world.planter.z, r: 0.17, y0: 0.4, y1: 3.2, top: 5.2, crown: 1.2 });
  }

  // ---------- distant forest: instanced conifers and broadleaf trees ----------
  // Real silhouettes instead of blobs: ragged drooping pine tiers and clumped canopies,
  // with per-instance hue, a shader-side clump pattern, sky-lit rim and aerial haze.
  {
    const tr = rng(4242);
    const paint = (g, fn) => { const p = g.attributes.position, c = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const k = fn(p.getX(i), p.getY(i), p.getZ(i)); c.set(k, i * 3); } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; };
    const bark = [0.16, 0.12, 0.09];
    // conifer: 7 ragged tiers whose lower rims droop and fray
    // two levels of detail: the near ring keeps every tier; the far ridge (135–190 m, a few
    // pixels tall) uses 7 tiers of 8 segments, which reads identically at that distance
    const makePine = (tiers, segs, rows) => {
    const pineParts = [paint(new THREE.CylinderGeometry(0.05, 0.12, 1.2, 6, 1).translate(0, 0.6, 0).toNonIndexed(), () => bark)];
    for (let t = 0; t < tiers; t++) {
      const k = t / (tiers - 1), r0 = (1.08 - k * 0.86) * (0.9 + 0.2 * nz.v[t * 7]), h = 0.42 - k * 0.14, y = 0.5 + Math.pow(k, 0.92) * 2.75;
      let g = new THREE.ConeGeometry(r0, h, segs, rows, true);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), yy = p.getY(i), z = p.getZ(i), rr = Math.hypot(x, z);
        if (rr < 1e-3) continue;
        // ragged, drooping branch tips: low-frequency lobes plus fine fraying
        const ang = Math.atan2(z, x), j = 0.7 + 0.45 * nz.n(Math.cos(ang) * 3 + t * 7, Math.sin(ang) * 3, 256) + 0.18 * Math.sin(ang * 9 + t * 2.3) * Math.sin(ang * 4 + t);
        p.setXYZ(i, x * j, yy - (rr / r0) * (rr / r0) * 0.3 * j, z * j);
      }
      g.translate(0, y, 0); g.computeVertexNormals(); g = g.toNonIndexed();
      // dark interior near the trunk, lighter frayed tips; upper tiers catch more sky
      pineParts.push(paint(g, (x, yy, z) => { const e = Math.min(1, Math.hypot(x, z) / Math.max(0.05, r0)); const tip = e * e; return [0.025 + 0.045 * tip, 0.05 + 0.06 * tip + k * 0.015, 0.04 + 0.035 * tip + k * 0.01]; }));
    }
    const g = mergeGeometries(pineParts); g.computeBoundingSphere(); return g;
    };
    const pineGeo = makePine(11, 12, 2), pineFar = makePine(7, 8, 1);
    // broadleaf: trunk with a fork and 7 noisy canopy lumps
    const cardParts = [];
    const leafParts = [paint(new THREE.CylinderGeometry(0.07, 0.14, 1.6, 6, 1).translate(0, 0.8, 0).toNonIndexed().deleteAttribute('uv'), () => bark)];
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + tr(), rad = i === 0 ? 0 : 0.55 + tr() * 0.25;
      const cx = Math.cos(a) * rad, cz = Math.sin(a) * rad, cy = (i === 0 ? 2.75 : 2.1 + tr() * 0.7), cs = i === 0 ? 0.95 : 0.6 + tr() * 0.25;
      // the core lump sits a little inside the leaf shell so gaps read as deep shade
      const g = mergeVertices(new THREE.IcosahedronGeometry(cs * 0.82, 2).deleteAttribute('uv').deleteAttribute('normal'));
      const p = g.attributes.position;
      for (let v = 0; v < p.count; v++) {
        const x = p.getX(v), y = p.getY(v), z = p.getZ(v);
        const j = 0.82 + 0.36 * nz.n(x * 4 + i * 11, y * 4 + z * 3, 256);
        p.setXYZ(v, x * j, y * j * 0.85, z * j);
      }
      g.computeVertexNormals();
      g.translate(cx, cy, cz);
      const ng = g.toNonIndexed();
      leafParts.push(paint(ng, (x, y, z) => { const up = THREE.MathUtils.clamp((y - cy) / cs * 0.5 + 0.5, 0, 1); return [0.05 + 0.04 * up, 0.085 + 0.06 * up, 0.035 + 0.02 * up]; }));
      // leaf-cluster cards scattered over the lump surface; normals point out of the canopy
      // so the cards light softly as one volume instead of as flat planes
      const nc = i === 0 ? 22 : 13;
      for (let k = 0; k < nc; k++) {
        const u = tr() * 2 - 1, th = tr() * Math.PI * 2, sq = Math.sqrt(1 - u * u);
        const dir = new THREE.Vector3(sq * Math.cos(th), u * 0.85 + 0.12, sq * Math.sin(th)).normalize();
        const c = new THREE.Vector3(cx, cy, cz).addScaledVector(dir, cs * (0.78 + tr() * 0.25));
        const sz = cs * (0.85 + tr() * 0.5);
        const pg = new THREE.PlaneGeometry(sz, sz);
        pg.applyMatrix4(new THREE.Matrix4().compose(c, new THREE.Quaternion().setFromEuler(new THREE.Euler(tr() * 6.28, tr() * 6.28, tr() * 6.28)), new THREE.Vector3(1, 1, 1)));
        const pn = pg.attributes.position, nn = pg.attributes.normal;
        for (let v = 0; v < pn.count; v++) {
          const d = new THREE.Vector3(pn.getX(v) - cx, (pn.getY(v) - cy) * 1.3, pn.getZ(v) - cz).normalize();
          nn.setXYZ(v, d.x, d.y, d.z);
        }
        const up = THREE.MathUtils.clamp(dir.y * 0.5 + 0.5, 0, 1);
        cardParts.push(paint(pg.toNonIndexed(), () => [0.62 + 0.5 * up, 0.68 + 0.5 * up, 0.6 + 0.4 * up]));
      }
    }
    const leafGeo2 = mergeGeometries(leafParts); leafGeo2.computeBoundingSphere();
    const leafCards = mergeGeometries(cardParts); leafCards.computeBoundingSphere();
    const forestMat = (kind) => {
      const m = kind === 'card'
        ? new THREE.MeshStandardMaterial({ vertexColors: true, map: foliage.map, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85, envMapIntensity: 0.3 })
        : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, envMapIntensity: 0.35 });
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uSunDir = U.uSunDir;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFW;')
          .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvFW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
          varying vec3 vFW;
          float fh(vec3 p){ p = fract(p*0.3183+0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
          float fn3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
            return mix(mix(mix(fh(i),fh(i+vec3(1,0,0)),f.x),mix(fh(i+vec3(0,1,0)),fh(i+vec3(1,1,0)),f.x),f.y),
                       mix(mix(fh(i+vec3(0,0,1)),fh(i+vec3(1,0,1)),f.x),mix(fh(i+vec3(0,1,1)),fh(i+vec3(1,1,1)),f.x),f.y),f.z); }`)
          .replace('#include <color_fragment>', `#include <color_fragment>
          {
            // leaf clumps: light tops, dark gaps between clusters
            float cl = fn3(vFW*${kind === 'pine' ? '1.6' : '1.1'}) * 0.65 + fn3(vFW*4.3) * 0.35;
            diffuseColor.rgb *= mix(0.55, 1.35, smoothstep(0.25, 0.8, cl));
            // aerial perspective: farther stands lose saturation and contrast and shift toward sky blue
            float far = smoothstep(45.0, 190.0, distance(vFW, cameraPosition));
            float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lum) * vec3(0.8, 0.95, 1.15) + vec3(0.02, 0.03, 0.05), far * 0.6);
          }`)
          .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          {
            // light scattered through the leaves when the sun is behind the canopy
            vec3 vdir = normalize(vFW - cameraPosition);
            float back = pow(max(dot(vdir, normalize(uSunDir)), 0.0), 4.0) * smoothstep(-0.05, 0.25, uSunDir.y);
            totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.9, 0.45) * back * ${kind === 'card' ? '1.4' : '0.35'};
          }`);
        sh.fragmentShader = 'uniform vec3 uSunDir;\n' + sh.fragmentShader;
      };
      m.customProgramCacheKey = () => 'forest-' + kind;
      return m;
    };
    const place = (geo, mat, n, dMin, dMax, sMin, sMax, yS, hue = 0.24, sat = 0.35, lit = 0.42) => {
      const inst = new THREE.InstancedMesh(geo, mat, n);
      const m4 = new THREE.Matrix4(), col = new THREE.Color();
      let k = 0;
      for (let i = 0; i < n * 3 && k < n; i++) {
        const a = r() * Math.PI * 2, d = dMin + Math.pow(r(), 0.8) * (dMax - dMin);
        const x = 3 + Math.cos(a) * d, z = -3 + Math.sin(a) * d;
        // clustered stands with clearings between them
        if (nz.n(x * 0.035 + 40, z * 0.035, 256) < 0.38) continue;
        const s = sMin + r() * (sMax - sMin);
        m4.compose(new THREE.Vector3(x, terrainHeight(x, z) - 0.15, z), new THREE.Quaternion().setFromEuler(new THREE.Euler((r() - 0.5) * 0.06, r() * 6.28, (r() - 0.5) * 0.06)),
          new THREE.Vector3(s, s * (yS + r() * 0.3), s));
        inst.setMatrixAt(k, m4);
        col.setHSL(hue + (r() - 0.5) * 0.08, sat + r() * 0.2, lit + r() * 0.2);
        inst.setColorAt(k, col);
        k++;
      }
      inst.count = k;
      return sectorise(inst);
    };
    // One InstancedMesh around the whole site has a bounding sphere that always intersects the
    // view, so every tree was drawn every frame, behind the camera too. Splitting the ring into
    // 16 angular sectors, each with its own bounds, lets frustum culling skip ~60–70% of them.
    const SECT = 16;
    const sectorise = (inst) => {
      const m4 = new THREE.Matrix4(), col = new THREE.Color(), buckets = Array.from({ length: SECT }, () => []);
      for (let i = 0; i < inst.count; i++) {
        inst.getMatrixAt(i, m4);
        const a = Math.atan2(m4.elements[14] + 3, m4.elements[12] - 3);
        buckets[Math.min(SECT - 1, Math.floor((a / (Math.PI * 2) + 0.5) * SECT))].push(i);
      }
      const parts = [];
      for (const b of buckets) {
        if (!b.length) continue;
        const m = new THREE.InstancedMesh(inst.geometry, inst.material, b.length);
        b.forEach((i, j) => { inst.getMatrixAt(i, m4); m.setMatrixAt(j, m4); inst.getColorAt(i, col); m.setColorAt(j, col); });
        m.computeBoundingSphere();
        m.castShadow = m.receiveShadow = false; m.layers.set(LAYER_FAR);
        group.add(m); parts.push(m);
      }
      inst.dispose();
      return parts;
    };
    const pineM = forestMat('pine'), leafM = forestMat('leaf');
    place(pineGeo, pineM, 420, 58, 135, 3.2, 5.2, 1.15, 0.36, 0.22, 0.34);
    // canopy cores and their leaf shells share one placement (same seed → same matrices)
    const cardM = forestMat('card');
    for (const leafInst of place(leafGeo2, leafM, 260, 56, 130, 2.4, 3.6, 1.0)) {
      const cardInst = new THREE.InstancedMesh(leafCards, cardM, leafInst.count);
      for (let i = 0; i < leafInst.count; i++) { const m4 = new THREE.Matrix4(); leafInst.getMatrixAt(i, m4); cardInst.setMatrixAt(i, m4); const c = new THREE.Color(); leafInst.getColorAt(i, c); cardInst.setColorAt(i, c); }
      cardInst.computeBoundingSphere();
      cardInst.castShadow = cardInst.receiveShadow = false; cardInst.layers.set(LAYER_FAR);
      group.add(cardInst);
    }
    // a far ridge of smaller trees so the horizon isn't bare
    place(pineFar, pineM, 380, 135, 190, 3.8, 6, 1.1, 0.37, 0.2, 0.32);
  }

  // ---------- instanced leaf cards (ivy, vines, litter) ----------
  const leafGeo = new THREE.PlaneGeometry(0.16, 0.16);
  const ivyMat = new THREE.MeshStandardMaterial({ map: T.leaf.map, normalMap: T.leaf.normal, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.6, envMapIntensity: 0.4 });
  const ivyM = [];
  // ivy climbing exterior walls
  const climb = (x, z, nx, nz2, height) => {
    let px = x, py = 0, pz = z;
    const tx = -nz2, tz = nx;
    while (py < height) {
      py += 0.06 + r() * 0.05;
      const lat = (r() - 0.5) * 0.12;
      px += tx * lat; pz += tz * lat;
      for (let k = 0; k < 3; k++) {
        const o = new THREE.Vector3(px + tx * (r() - 0.5) * 0.4 + nx * 0.03, py + (r() - 0.5) * 0.2, pz + tz * (r() - 0.5) * 0.4 + nz2 * 0.03);
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(nx + (r() - 0.5) * 0.6, (r() - 0.2) * 0.6, nz2 + (r() - 0.5) * 0.6).normalize());
        ivyM.push(new THREE.Matrix4().compose(o, q, new THREE.Vector3().setScalar(0.7 + r() * 0.8)));
      }
    }
  };
  for (let k = 0; k < 16; k++) climb(-11.5 + r() * 23, 10.18, 0, 1, 1.5 + r() * 5.5);
  for (let k = 0; k < 8; k++) climb(-22.18, -9 + r() * 10, -1, 0, 1 + r() * 3);
  for (let k = 0; k < 10; k++) climb(-12 + r() * 33, -16.18, 0, -1, 1 + r() * 3.2);
  for (let k = 0; k < 8; k++) climb(22.18, -9 + r() * 18, 1, 0, 1 + r() * 3.2);
  // hanging vines from the broken skylight
  for (let k = 0; k < 18; k++) {
    const x = -4 + r() * 8, z = (r() < 0.5 ? -3 : 3) + (r() - 0.5) * 0.3;
    const len = 1 + r() * 3.2;
    for (let y = 7.2; y > 7.2 - len; y -= 0.07) {
      const o = new THREE.Vector3(x + Math.sin(y * 3) * 0.05 + (r() - 0.5) * 0.15, y, z + (r() - 0.5) * 0.15);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * 6, r() * 6, r() * 6));
      ivyM.push(new THREE.Matrix4().compose(o, q, new THREE.Vector3().setScalar(0.6 + r() * 0.6)));
    }
  }
  {
    const inst = new THREE.InstancedMesh(leafGeo, windPatch(ivyMat, 0.04), ivyM.length);
    const c = new THREE.Color();
    ivyM.forEach((m, i) => { inst.setMatrixAt(i, m); c.setHSL(0.22 + r() * 0.06, 0.45, 0.2 + r() * 0.12); inst.setColorAt(i, c); });
    inst.castShadow = true; inst.receiveShadow = true;
    group.add(inst);
  }
  // leaf litter
  {
    const N = q.litter;
    const inst = new THREE.InstancedMesh(leafGeo, ivyMat, N);
    const c = new THREE.Color();
    const hot = [[0, 8.5, 9, 1.5], [8, 9, 2, 2], [-11, -13, 2, 2], [-17, -3, 4, 5], [17, 6, 4, 3], [0, -13, 10, 2], [9.5, 6.5, 2, 1.5], [5, -7, 6, 2]];
    for (let i = 0; i < N; i++) {
      let x, z;
      if (i < N * 0.4) {
        const h = hot[i % hot.length];
        x = h[0] + (r() - 0.5) * 2 * h[2]; z = h[1] + (r() - 0.5) * 2 * h[3];
      } else { const a = r() * 6.28, d = 6 + r() * 30; x = 3 + Math.cos(a) * d; z = -3 + Math.sin(a) * d; }
      if (x > POOL.x0 - 0.4 && x < POOL.x1 + 0.4 && z > POOL.z0 - 0.4 && z < POOL.z1 + 0.4) { x = POOL.x1 + 1 + r(); }
      const y = inBuilding(x, z, 0) ? 0.006 : terrainHeight(x, z) + 0.01;
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2 + (r() - 0.5) * 0.4, 0, r() * 6.28, 'XYZ')), new THREE.Vector3().setScalar(0.6 + r() * 0.7));
      inst.setMatrixAt(i, m);
      c.setHSL(0.07 + r() * 0.06, 0.45 + r() * 0.25, 0.26 + r() * 0.16);
      inst.setColorAt(i, c);
    }
    inst.receiveShadow = true;
    group.add(inst);
  }
  // leaves floating on the pool (bobbed on CPU)
  {
    const N = 60;
    const inst = new THREE.InstancedMesh(leafGeo, ivyMat, N);
    const data = [];
    const c = new THREE.Color();
    for (let i = 0; i < N; i++) {
      data.push({ x: POOL.x0 + 0.3 + r() * 15.4, z: POOL.z0 + 0.3 + r() * 7.4, rot: r() * 6.28, s: 0.6 + r() * 0.8, ph: r() * 6.28, vx: (r() - 0.5) * 0.02, vz: (r() - 0.5) * 0.02 });
      c.setHSL(0.07 + r() * 0.05, 0.55, 0.2 + r() * 0.1);
      inst.setColorAt(i, c);
    }
    inst.layers.set(LAYER_FX);
    group.add(inst);
    const m = new THREE.Matrix4(), qq = new THREE.Quaternion(), e = new THREE.Euler();
    out.updateWaterLeaves = (t, dt, level) => {
      data.forEach((d, i) => {
        d.x += d.vx * dt; d.z += d.vz * dt;
        if (d.x < POOL.x0 + 0.2 || d.x > POOL.x1 - 0.2) d.vx *= -1;
        if (d.z < POOL.z0 + 0.2 || d.z > POOL.z1 - 0.2) d.vz *= -1;
        e.set(-Math.PI / 2 + Math.sin(t + d.ph) * 0.08, 0, d.rot + t * 0.02);
        qq.setFromEuler(e);
        m.compose(new THREE.Vector3(d.x, level + 0.012 + Math.sin(t * 1.3 + d.ph) * 0.006, d.z), qq, new THREE.Vector3().setScalar(d.s));
        inst.setMatrixAt(i, m);
      });
      inst.instanceMatrix.needsUpdate = true;
    };
  }

  // ---------- moss decals ----------
  {
    const N = q.moss;
    const g = new THREE.PlaneGeometry(1, 1);
    const inst = new THREE.InstancedMesh(g, M.moss, N);
    const m4 = new THREE.Matrix4();
    const spots = [[0, 9.2, 11, 0.6], [-17, -3, 4, 5], [-11.3, 0, 0.5, 9], [11.3, 0, 0.5, 9], [0, -9.5, 11, 0.3], [-11, -13, 0.8, 2], [21.3, 5, 0.5, 3], [-20, 1, 1.5, 0.8]];
    for (let i = 0; i < N; i++) {
      const sp = spots[i % spots.length];
      let x = sp[0] + (r() - 0.5) * 2 * sp[2], z = sp[1] + (r() - 0.5) * 2 * sp[3];
      if (x > POOL.x0 - 0.5 && x < POOL.x1 + 0.5 && z > POOL.z0 - 0.5 && z < POOL.z1 + 0.5) continue;
      const s = 0.25 + r() * r() * 1.1;
      m4.compose(new THREE.Vector3(x, 0.004 + i * 0.00002, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, r() * 6)), new THREE.Vector3(s, s * (0.6 + r() * 0.8), 1));
      inst.setMatrixAt(i, m4);
    }
    inst.receiveShadow = true;
    group.add(inst);
  }
  return out;
}
