// The golem greatsword: forged, not modelled as a slab.
//
//  BLADE   a lenticular-diamond cross-section (8 points: edge, bevel shoulder, spine, ...), lofted along
//          the length. Profile: parallel ricasso, a straight taper (distal taper also thins the
//          blade from 20 mm to 8 mm toward the point, as real swords do to move the balance toward
//          the hand), then an ogive point. One edge carries battle notches (Gaussian bites). The fuller
//          (a central groove) lightens the blade and carries a rune vein that beats with the golem's heart.
//  STEEL   metals have no diffuse colour, only F0. Forge-blackened flats F0 ~0.09, rough 0.55; the
//          sharpened edge bevel is polished bare steel F0 ~0.6, rough 0.18, with fine scratches
//          running along the blade (anisotropic noise, 2 /m across vs 90 /m along).
//  DUST    settles where gravity lets it: coverage ~ smoothstep(N_world . up), packed thicker in the
//          fuller and the guard's corners, broken into clumps (thresholded noise) - each clump matte
//          (rough 0.95, metalness 0) and pale. On a swing the dust is shaken off (uDust decays).
//  HILT    wing-shaped crossguard (extruded, bevelled), leather-wrapped grip (helical strap), and a
//          pommel cage holding a small rune crystal - the same crystal structure as the golem's core.
import * as THREE from 'three';
import { U } from './materials.js';
import { makeCrystal } from './crystal.js';

function bladeGeo(L, seed) {
  const N = 30, sec = [[1, 0, 1], [0.78, 0.42, 0.78], [0, 1, 0], [-0.78, 0.42, 0.78], [-1, 0, 1], [-0.78, -0.42, 0.78], [0, -1, 0], [0.78, -0.42, 0.78]];
  const rnd = (k) => { const x = Math.sin(seed * 91.7 + k * 12.9898) * 43758.5453; return x - Math.floor(x); };
  const notches = [0, 1, 2, 3].map((k) => [0.2 + 0.6 * rnd(k), 0.012 + 0.02 * rnd(k + 9), 0.1 + 0.18 * rnd(k + 4)]);
  const ring = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N, y = u * L;
    let w = u < 0.07 ? 0.07 : u < 0.86 ? 0.088 - 0.05 * (u - 0.07) / 0.79 : 0.038 * Math.sqrt(Math.max(0, 1 - Math.pow((u - 0.86) / 0.14, 2)));
    const t = 0.02 - 0.012 * u;
    const pts = sec.map(([sx, sz, e], k) => {
      let ww = w;
      if (sx > 0.5) for (const [c, s, d] of notches) ww *= 1 - d * Math.exp(-Math.pow((u - c) / s, 2));   // battle notches on one edge
      return [sx * ww, y, sz * t * (u > 0.995 ? 0 : 1), e];
    });
    ring.push(pts);
  }
  const P = [], E = [], Y = [];
  const push = (p) => { P.push(p[0], p[1], p[2]); E.push(p[3]); Y.push(p[1] / L); };
  for (let i = 0; i < N; i++) for (let k = 0; k < 8; k++) {
    const a = ring[i][k], b = ring[i][(k + 1) % 8], c = ring[i + 1][k], d = ring[i + 1][(k + 1) % 8];
    push(a); push(c); push(b); push(b); push(c); push(d);
  }
  // shoulders: close the base of the blade
  for (let k = 0; k < 8; k++) { push(ring[0][k]); push(ring[0][(k + 1) % 8]); push([0, 0, 0, 0]); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('aEdge', new THREE.Float32BufferAttribute(E, 1));
  g.setAttribute('aY', new THREE.Float32BufferAttribute(Y, 1));
  g.computeVertexNormals();
  return g;
}

function steelMaterial(rune, blade) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.5, envMapIntensity: 0.55 });
  const u = m.userData.u = { uTime: U.uTime, uRune: { value: rune.clone() }, uBeat: { value: 0 }, uDust: { value: 1 }, uBlade: { value: blade ? 1 : 0 } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      attribute float aEdge; attribute float aY; varying float vEdge; varying float vY; varying vec3 vL; varying vec3 vNw;`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
      vEdge = aEdge; vY = aY; vL = position; vNw = normalize(mat3(modelMatrix) * normal);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      uniform float uTime, uBeat, uDust, uBlade; uniform vec3 uRune;
      varying float vEdge; varying float vY; varying vec3 vL; varying vec3 vNw;
      float sh(vec3 p){ p = fract(p*0.3183099+0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
      float sn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
        return mix(mix(mix(sh(i), sh(i+vec3(1,0,0)), f.x), mix(sh(i+vec3(0,1,0)), sh(i+vec3(1,1,0)), f.x), f.y),
                   mix(mix(sh(i+vec3(0,0,1)), sh(i+vec3(1,0,1)), f.x), mix(sh(i+vec3(0,1,1)), sh(i+vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <map_fragment>', `
        float edgeP = uBlade * smoothstep(0.74, 0.9, vEdge);                               // polished bevel
        float fuller = uBlade * (1.0 - smoothstep(0.08, 0.16, vEdge)) * step(0.1, vY) * step(vY, 0.72);
        float scratch = sn(vec3(vL.x * 2.0, vL.y * 90.0, vL.z * 2.0));                     // along-blade scratches
        vec3 F0 = mix(vec3(0.09, 0.088, 0.086), vec3(0.62, 0.61, 0.59), edgeP);
        F0 *= 0.85 + 0.3 * sn(vL * 14.0);                                                  // hammer-scale mottling
        // dust: up-facing surfaces, the fuller and crevices; clumped
        float up = smoothstep(0.15, 0.85, vNw.y);
        float clump = smoothstep(0.45, 0.75, sn(vL * 55.0) * 0.6 + sn(vL * 9.0) * 0.4);
        float dust = clamp((up * 0.8 + fuller * 0.6) * clump * uDust, 0.0, 1.0) * (1.0 - edgeP * 0.8);
        // rust blooms in the fuller near the guard, where water sits
        float rust = fuller * smoothstep(0.55, 0.8, sn(vL * 30.0)) * (1.0 - smoothstep(0.1, 0.35, vY));
        vec3 col = mix(F0, vec3(0.3, 0.13, 0.05), rust);
        col = mix(col, vec3(0.46, 0.42, 0.36), dust);
        diffuseColor.rgb *= col;
        float gDust = max(dust, rust);
        float gRough = mix(mix(0.55, 0.17, edgeP) + 0.12 * scratch, 0.95, gDust);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 1.0 - gDust;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        // the rune vein in the fuller: a thin line that lights with each heartbeat, travelling up the blade
        float vein = fuller * (1.0 - smoothstep(0.0, 0.035, vEdge)) * (1.0 - dust);
        float travel = exp(-pow((vY - fract(uTime * 0.9)) / 0.08, 2.0));
        totalEmissiveRadiance += uRune * vein * (0.5 + 1.6 * uBeat + 1.2 * travel);`);
  };
  m.customProgramCacheKey = () => 'golem-steel-' + (blade ? 'b' : 'h');
  return m;
}

export function makeSword(rune, seed = 1) {
  const L = 1.15;
  const g = new THREE.Group();
  const blade = new THREE.Mesh(bladeGeo(L, seed), steelMaterial(rune, true));
  blade.castShadow = true; blade.position.y = 0.03; g.add(blade);
  const hiltMat = steelMaterial(rune, false);
  // crossguard: a swept wing, extruded and bevelled
  const sh = new THREE.Shape();
  sh.moveTo(-0.05, 0); sh.bezierCurveTo(-0.13, 0.0, -0.2, 0.03, -0.25, 0.09); sh.lineTo(-0.23, 0.1); sh.bezierCurveTo(-0.17, 0.06, -0.11, 0.045, -0.05, 0.05);
  sh.lineTo(0.05, 0.05); sh.bezierCurveTo(0.11, 0.045, 0.17, 0.06, 0.23, 0.1); sh.lineTo(0.25, 0.09); sh.bezierCurveTo(0.2, 0.03, 0.13, 0.0, 0.05, 0); sh.closePath();
  const guardG = new THREE.ExtrudeGeometry(sh, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2, curveSegments: 10 });
  guardG.translate(0, -0.02, -0.025);
  const guard = new THREE.Mesh(guardG, hiltMat); guard.castShadow = true; g.add(guard);
  // grip core + helical leather strap (pitch 0.035 m)
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.024, 0.27, 10), new THREE.MeshStandardMaterial({ color: 0x1d130c, roughness: 0.85 }));
  grip.position.y = -0.155; g.add(grip);
  class Helix extends THREE.Curve { getPoint(t, o = new THREE.Vector3()) { const a = t * Math.PI * 2 * 7.5; return o.set(Math.cos(a) * 0.024, -0.02 - t * 0.265, Math.sin(a) * 0.024); } }
  const strap = new THREE.Mesh(new THREE.TubeGeometry(new Helix(), 160, 0.0065, 5, false), new THREE.MeshStandardMaterial({ color: 0x3a2516, roughness: 0.72 }));
  g.add(strap);
  // pommel: an iron cage of four prongs around a rune crystal
  const pom = new THREE.Group(); pom.position.y = -0.33; g.add(pom);
  for (let k = 0; k < 4; k++) {
    const pr = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.09, 0.012), hiltMat);
    const a = k * Math.PI / 2; pr.position.set(Math.cos(a) * 0.03, 0, Math.sin(a) * 0.03); pr.rotation.set(Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3);
    pom.add(pr);
  }
  const cap = new THREE.Mesh(new THREE.OctahedronGeometry(0.022, 0), hiltMat); cap.position.y = -0.05; pom.add(cap);
  const cx = makeCrystal({ color: rune, size: 0.038, stretch: 1.3, omega: 14 }); pom.add(cx.group);
  return {
    group: g, length: L, mats: [blade.material, hiltMat], crystal: cx,
    tipLocal: new THREE.Vector3(0, 0.03 + L, 0), baseLocal: new THREE.Vector3(0, 0.12, 0),
    update(dt, beat, swingSpeed) {
      cx.update(dt, 1 + beat);
      for (const m of this.mats) { m.userData.u.uBeat.value = beat; if (swingSpeed > 5) m.userData.u.uDust.value = Math.max(0.25, m.userData.u.uDust.value - dt * 0.6); }
    },
  };
}

// A swept-surface trail behind the blade (the "smear frame" of animation, drawn as geometry): the
// last 18 samples of the edge segment form a ribbon; opacity falls off with sample age (t^2) and
// toward the hilt, so the sharp leading edge reads as speed.
export class SwordTrail {
  constructor(scene, color) {
    this.n = 18; this.pts = [];
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(this.n * 2 * 3); this.a = new Float32Array(this.n * 2 * 2);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aUV', new THREE.BufferAttribute(this.a, 2));
    const idx = [];
    for (let i = 0; i < this.n - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uCol: { value: color.clone() }, uK: { value: 0 } },
      vertexShader: 'attribute vec2 aUV; varying vec2 vUv; void main(){ vUv = aUV; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 uCol; uniform float uK; varying vec2 vUv;
        void main(){ float age = vUv.x, w = vUv.y;
          float a = pow(1.0 - age, 2.0) * smoothstep(0.0, 0.7, w) * uK;
          vec3 c = mix(uCol, vec3(1.0), smoothstep(0.85, 1.0, w) * (1.0 - age));
          gl_FragColor = vec4(c * a * 1.6, a); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }));
    this.mesh.frustumCulled = false; this.mesh.visible = false;
    scene.add(this.mesh);
  }
  push(base, tip, on, dt) {
    this.k = Math.max(0, Math.min(1, (this.k || 0) + (on ? dt * 12 : -dt * 4)));
    this.pts.unshift([base.clone(), tip.clone()]);
    if (this.pts.length > this.n) this.pts.length = this.n;
    this.mesh.visible = this.k > 0.01 && this.pts.length > 2;
    if (!this.mesh.visible) return;
    for (let i = 0; i < this.n; i++) {
      const p = this.pts[Math.min(i, this.pts.length - 1)];
      this.pos.set([p[0].x, p[0].y, p[0].z], i * 6); this.pos.set([p[1].x, p[1].y, p[1].z], i * 6 + 3);
      const age = i / (this.n - 1);
      this.a.set([age, 0, age, 1], i * 4);
    }
    this.mesh.geometry.attributes.position.needsUpdate = true; this.mesh.geometry.attributes.aUV.needsUpdate = true;
    this.mesh.material.uniforms.uK.value = this.k;
  }
  dispose(scene) { scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
