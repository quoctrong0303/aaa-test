import * as THREE from 'three';
import { shared, T } from '../gfx/materials.js';
import { damp } from '../core/utils.js';
// Verlet cloth cape pinned to the shoulders, colliding with body spheres and the ground.
export class Cape {
  constructor({ w = 0.5, flare = 1.9, h = 1.25, cols = 9, rows = 13, scale = 1, color = 0x0c0a0c, trim = 0x7a0d16, glow = 0.8, pleats = 0 }) {
    Object.assign(this, { w, h, cols, rows, scale }); const n = cols * rows; this.p = new Float32Array(n * 3); this.o = new Float32Array(n * 3); this.flare = flare; this.rest = (h / (rows - 1)) * scale; this.acc = 0; this.wild = 0;
    const g = (this.geo = new THREE.BufferGeometry()), uv = [], idx = []; for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { uv.push(i / (cols - 1), 1 - j / (rows - 1)); if (i < cols - 1 && j < rows - 1) { const a = j * cols + i; idx.push(a, a + cols, a + 1, a + 1, a + cols, a + cols + 1); } }
    this.pa = new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage); g.setAttribute('position', this.pa); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage)); g.setIndex(idx);
    const m = (this.mat = new THREE.MeshStandardMaterial({ color, roughness: 0.92, side: THREE.DoubleSide, normalMap: T.bark.normalMap, normalScale: new THREE.Vector2(0.35, 0.35) })), tc = new THREE.Color(trim); this.dis = { value: 0 };
    m.onBeforeCompile = (s) => { Object.assign(s.uniforms, { uNoise: shared.uNoise, uTrim: { value: tc }, uDis: this.dis, uGl: { value: glow }, uPl: { value: pleats } }); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vU;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vU=uv;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vU; uniform sampler2D uNoise; uniform vec3 uTrim; uniform float uDis,uGl,uPl;\n float pleat(vec2 u){ float w=(u.x-.5)*uPl+.55*sin(u.y*3.1+u.x*4.)*u.y+.35*sin(u.x*21.); return (sin(w)+.45*sin(w*2.3+1.7+u.y*2.))*(.35+.65*smoothstep(1.,.45,u.y)); }').replace('#include <map_fragment>', `float n=texture2D(uNoise,vU*vec2(.9,.35)).r; float n2=texture2D(uNoise,vU*vec2(1.4,1.)+.3).a; float tear=smoothstep(.38,0.,vU.y)*.66; if(n*.75+n2*.25<tear||n<uDis) discard; diffuseColor.rgb*=.6+.9*n2; float e=smoothstep(.10,0.,n*.75+n2*.25-tear)*smoothstep(.34,.1,vU.y); float hem=smoothstep(.035,.02,abs(min(vU.x,1.-vU.x)-.06)); diffuseColor.rgb=mix(diffuseColor.rgb,uTrim*.45,hem*.8); if(uPl>0.) diffuseColor.rgb*=.42+.58*smoothstep(-1.1,.7,pleat(vU));`).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
 if(uPl>0.){ vec3 px=dFdx(vViewPosition),py=dFdy(vViewPosition); vec2 a=dFdx(vU),b=dFdy(vU); float dt=a.x*b.y-a.y*b.x; vec3 tu=(px*b.y-py*a.y)/(abs(dt)<1e-9?1e-9:dt); float s=(pleat(vU+vec2(.008,0.))-pleat(vU-vec2(.008,0.)))/.016; normal=normalize(normal+normalize(-tu)*clamp(-s*.030,-.95,.95)); }`).replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=uTrim*e*uGl*1.6;'); }; m.customProgramCacheKey = () => 'cape';
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.a = new THREE.Vector3(); this.first = true;
  }
  // chest: bone, anchors in chest space; spheres: [Vector3, radius]
  update(dt, chest, anchor, spheres, ground, wind) {
    const { cols, rows, p, o } = this, H = 1 / 90; this.acc = Math.min(this.acc + dt, 0.05); const top = [];
    for (let i = 0; i < cols; i++) { const t = i / (cols - 1) - 0.5; top.push(new THREE.Vector3(t * this.w, anchor[1] - Math.abs(t) * 0.05 , anchor[2] - (0.25 - t * t) * 0.14).applyMatrix4(chest.matrixWorld)); }
    if (this.first) { this.reset(top, chest); this.first = false; }
    const t = shared.uTime.value, wx = wind[0], wz = wind[1], S = this.scale;
    while (this.acc >= H) { this.acc -= H;
      for (let j = 1; j < rows; j++) for (let i = 0; i < cols; i++) { const k = (j * cols + i) * 3, f = j / rows; const gust = 0.6 + 0.5 * Math.sin(t * 1.9 + i * 0.5 + j * 0.35) + 0.35 * Math.sin(t * 4.7 + i * 1.1 - j * 0.6); for (let c = 0; c < 3; c++) { let acc = c === 1 ? -9.5 * S * (1 - this.wild * 0.75) + this.wild * 3 * S * f : (c ? wz : wx) * gust * f * S; const v = (p[k + c] - o[k + c]) * 0.972; o[k + c] = p[k + c]; p[k + c] += Math.max(-0.25 * S, Math.min(0.25 * S, v)) + acc * H * H; } }
      for (let i = 0; i < cols; i++) { const k = i * 3; p[k] = o[k] = top[i].x; p[k + 1] = o[k + 1] = top[i].y; p[k + 2] = o[k + 2] = top[i].z; }
      for (let it = 0; it < 4; it++) {
        for (let j = 0; j < rows; j++) { const wr = (this.w * (1 + (this.flare - 1) * (j / (rows - 1))) / (cols - 1)) * S; for (let i = 0; i < cols; i++) { const k = j * cols + i; if (j > 0) this.link(k, k - cols, this.rest, j === 1); if (i > 0 && j > 0) this.link(k, k - 1, wr, false); if (j > 1) this.link(k, k - 2 * cols, this.rest * 1.93, j === 2, 0.25); } }
        for (const [s, r] of spheres) for (let k = cols * 3; k < p.length; k += 3) { const dx = p[k] - s.x, dy = p[k + 1] - s.y, dz = p[k + 2] - s.z, d2 = dx * dx + dy * dy + dz * dz; if (d2 < r * r) { const d = Math.sqrt(d2) || 1e-4, q = r / d; p[k] = s.x + dx * q; p[k + 1] = s.y + dy * q; p[k + 2] = s.z + dz * q; } }
      }
      const gy = ground + 0.03 * S; for (let k = cols * 3; k < p.length; k += 3) if (p[k + 1] < gy) { p[k + 1] = gy; o[k] = p[k] - (p[k] - o[k]) * 0.6; o[k + 2] = p[k + 2] - (p[k + 2] - o[k + 2]) * 0.6; }
    }
    this.pa.needsUpdate = true; this.geo.computeVertexNormals();
  }
  link(a, b, rest, fixedB, stiff = 1) { const p = this.p; a *= 3; b *= 3; const dx = p[a] - p[b], dy = p[a + 1] - p[b + 1], dz = p[a + 2] - p[b + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-5; const k = ((d - rest) / d) * stiff * (fixedB ? 1 : 0.5); p[a] -= dx * k; p[a + 1] -= dy * k; p[a + 2] -= dz * k; if (!fixedB) { p[b] += dx * k; p[b + 1] += dy * k; p[b + 2] += dz * k; } }
  reset(top, chest) { const back = new THREE.Vector3(0, 0, -1).transformDirection(chest.matrixWorld); for (let j = 0; j < this.rows; j++) for (let i = 0; i < this.cols; i++) { const k = (j * this.cols + i) * 3, t = top[i], d = j * this.rest; this.p[k] = this.o[k] = t.x + back.x * d * 0.25; this.p[k + 1] = this.o[k + 1] = t.y - d * 0.96; this.p[k + 2] = this.o[k + 2] = t.z + back.z * d * 0.25; } }
}
