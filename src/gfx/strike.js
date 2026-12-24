import * as THREE from 'three';
import { shared } from './materials.js';
import { rand, clamp, TAU } from '../core/utils.js';

const V3 = THREE.Vector3, A = new V3(), B = new V3(), C = new V3();
const U = (v) => ({ value: v }), HOT = [1, 0.6, 0.3], ASH = [0.03, 0.022, 0.024];

// Smoke with a lit side. vL is the light's direction turned into the puff's own frame, so a rolling puff keeps its bright top.
export const SMOKE = /* glsl */`varying vec2 vUv,vL; varying vec4 vC; varying float vK; varying float vSeed,vHeat,vGl,vFade; varying vec3 vKn; uniform sampler2D uNoise; // vKn: place against the knight's body, and whether it lies before him
  float D(vec2 u){ vec2 q=u*.35+vSeed*3.7; vec2 w=texture2D(uNoise,q*.7-vL*vK*.10).ra-.5; return texture2D(uNoise,q+w*.10+vK*.05).r*texture2D(uNoise,u*.8+w*.16+vSeed*7.1).r; }
  void main(){ vec2 p=vUv-.5; float n=D(vUv), r=length(p)+(.25-n)*.22, a=smoothstep(.5,.10,r)*smoothstep(.06+vK*.12,.32+vK*.2,n)*vC.a*smoothstep(0.,.08,vK)*(1.-vK)*(1.-vK*.3)*vFade; a*=1.-.96*vKn.z*smoothstep(1.35,.6,length(vKn.xy)); if(a<.004) discard;
    float lit=clamp(.42+(n-D(vUv+vL*.05))*3.2+dot(p,vL)*.9,0.,1.); gl_FragColor=vec4(vC.rgb*mix(vec3(.38,.36,.44),vec3(1.95,1.75,1.5),lit*lit*(3.-2.*lit))+vec3(1.,.30,.055)*vGl*pow(1.-vK,3.)*(.10+.90*smoothstep(.10,-.42,dot(p,vL)))*smoothstep(.75,.25,n),a); }`;

// The wound a blade leaves in the air: laid along its stroke, facing the eye. White-hot for a frame, then a torn red line.
export const CUT = /* glsl */`float x=p.x, y=p.y, tip=max(1.-x*x,0.), open=smoothstep(0.,.10,k+.04); float n=N(vec2(x*.55+uSeed,y*.12+uSeed*3.)), n2=N(vec2(x*1.7+uSeed*5.,y*.3));
  float w=.16*tip*open*mix(1.,.35,k)*(.55+.9*n), d=abs(y+(n2-.5)*.16*k); float core=smoothstep(w*.55,0.,d), body=smoothstep(w*2.6,w*.3,d)*tip, live=smoothstep(k*1.05-.12,k*1.05+.10,n*.8+tip*.25);
  vec3 c=mix(uC*uC*1.1,vec3(1.,.42,.12),core)*body*(1.-k)+vec3(1.,.80,.52)*core*2.4*pow(1.-k,3.); gl_FragColor=vec4(c*live*uP,body*live*.45*(1.-k));`;

// Pictures of the knight left hanging where he was. Each keeps its own copy of the bones, so he runs on and they stay.
class Ghosts {
  constructor(scene) { this.scene = scene; this.list = []; this.i = 0; }
  build(P, n = 4) {
    const src = []; P.rig.group.traverse((o) => { if (o.isSkinnedMesh && o.visible) src.push(o); }); this.src = src; this.cape = P.cape;
    const mat = (side, uniforms) => new THREE.ShaderMaterial({ side, uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `#include <common>\n#include <skinning_pars_vertex>\nvarying vec3 vN,vV,vP; void main(){\n#include <beginnormal_vertex>\n#include <skinbase_vertex>\n#include <skinnormal_vertex>\n#include <begin_vertex>\n#include <skinning_vertex>\nvec4 mv=modelViewMatrix*vec4(transformed,1.); vP=transformed; vN=normalMatrix*objectNormal; vV=-mv.xyz; gl_Position=projectionMatrix*mv; }`,
      fragmentShader: 'varying vec3 vN,vV,vP; uniform float k,uS; uniform vec3 uC; uniform sampler2D uNoise; void main(){ float f=1.-abs(dot(normalize(vN),normalize(vV))); float n=texture2D(uNoise,vec2(vP.x+vP.z,vP.y*.8)*.45+uS).r*.75+texture2D(uNoise,vec2(vP.x-vP.z,vP.y)*1.7+uS).r*.25, e=n-k*.75; if(e<.05) discard; float rim=smoothstep(.16,.05,e)*smoothstep(0.,.2,k); gl_FragColor=vec4(uC*(f*f*.85+.035+rim*.8)*(1.-k),1.); }' });
    for (let i = 0; i < n; i++) {
      const u = { k: U(0), uC: U(new V3()), uNoise: shared.uNoise, uS: U(0) }, m = mat(THREE.FrontSide, u), parts = src.map((o) => { const sk = new THREE.Skeleton(o.skeleton.bones, o.skeleton.boneInverses); sk.update = () => {}; const g = new THREE.SkinnedMesh(o.geometry, m); g.bind(sk, new THREE.Matrix4()); return g; });
      const cg = this.cape.geo.clone(); parts.push(new THREE.Mesh(cg, mat(THREE.DoubleSide, u))); for (const o of parts) { o.frustumCulled = false; o.visible = false; o.renderOrder = 10; this.scene.add(o); } this.list.push({ parts, u, t: 0, life: 0, cg });
    }
  }
  snap(color, life = 0.45) {
    const g = this.list[this.i++ % this.list.length]; if (!g) return; g.t = 0; g.life = life; g.u.k.value = 0; g.u.uC.value.set(...color); g.u.uS.value = Math.random();
    this.src.forEach((o, i) => { const s = o.skeleton, d = g.parts[i].skeleton; s.update(); d.boneMatrices.set(s.boneMatrices.subarray(0, s.bones.length * 16)); if (d.boneTexture) d.boneTexture.needsUpdate = true; }); for (const n of ['position', 'normal']) { g.cg.attributes[n].array.set(this.cape.geo.attributes[n].array); g.cg.attributes[n].needsUpdate = true; } for (const o of g.parts) o.visible = true;
  }
  update(dt) { for (const g of this.list) if (g.life) { g.t += dt; g.u.k.value = Math.min(1, g.t / g.life); if (g.t >= g.life) this.hide(g); } }
  hide(g) { g.life = 0; for (const o of g.parts) o.visible = false; }
  clear() { this.list.forEach((g) => this.hide(g)); }
}

// What a fight leaves on bodies: cuts, burning wounds, afterimages, a corpse going to ash, an ember swallowed.
export class Strikes {
  constructor(scene, vfx) { this.v = vfx; this.ghosts = new Ghosts(scene); this.jobs = []; }
  clear() { this.jobs.length = 0; this.ghosts.clear(); }
  update(dt) { this.ghosts.update(dt); for (let i = this.jobs.length - 1; i >= 0; i--) { const j = this.jobs[i]; j.t += dt; if (j.t >= j.life || j.run(j.t / j.life, dt, j) === false) this.jobs.splice(i, 1); } }
  job(life, run) { this.jobs.push({ t: 0, life, run, owed: 0 }); }
  // How many of `rate` a second fall in this frame, whatever the frame rate.
  due(j, rate, dt) { j.owed += rate * this.v.k * dt; const n = Math.floor(j.owed); j.owed -= n; return n; }
  // One lick of flame: a hot bead that climbs, shrinks and cools. cold: the choir's blue fire.
  lick(p, size = 0.14, rise = 1.6, cold = null, life = 0.45) { this.v.add.emit(p, B.set(rand(-0.25, 0.25), rand(0.3, 1) * rise * 0.5, rand(-0.25, 0.25)), life * rand(0.6, 1.3), size * rand(0.6, 1.3), -0.75, 0.8, rise, cold || HOT, cold ? 1.8 : 2, 0.05, 0.12, cold ? 0 : 1); }
  // No longer than the body it is cut into: the blade's own arc must stay the one great line.
  cut(p, along, big = 1, color = [1, 0.12, 0.05]) { const e = this.v.fx('cut', p, { size: 0.52 * big, sy: 0.3 * big, life: 0.2 + 0.07 * big, color, power: 1 }); e.mesh.quaternion.setFromUnitVectors(A.set(1, 0, 0), B.copy(along).normalize()); return e; }
  // The wound goes on burning, fixed to the body it was cut into.
  wound(e, p, life = 0.9, cold = null) {
    const c = Math.cos(e.yaw), s = Math.sin(e.yaw), dx = p.x - e.pos.x, dz = p.z - e.pos.z, y = p.y - e.pos.y, lx = dx * c - dz * s, lz = dx * s + dz * c; if (this.jobs.filter((j) => j.of === e).length > 2) return;
    this.job(life, (k, dt, j) => { if (!e.alive) return false; const c = Math.cos(e.yaw), s = Math.sin(e.yaw); for (let n = this.due(j, 120 * (1 - k), dt); n > 0; n--) this.lick(C.set(e.pos.x + lx * c + lz * s + rand(-0.09, 0.09), e.pos.y + y + rand(-0.14, 0.1), e.pos.z - lx * s + lz * c + rand(-0.09, 0.09)), 0.15 * (1 - k * 0.5), 1.8, cold); }); this.jobs[this.jobs.length - 1].of = e;
  }
  // A thrall does not bleed out, it burns out: fire runs over the limbs while the body crumbles.
  cremate(h, dt, cold = null) {
    const k = clamp((h.dis - 0.45) / 1.9); if (k <= 0 || k >= 1) return; h.owed = (h.owed || 0) + 300 * Math.sin(k * Math.PI) ** 0.6 * this.v.k * dt; const B0 = ['hips', 'spine', 'chest', 'head', 'thighL', 'thighR', 'shinL', 'shinR', 'upperL', 'upperR', 'foreL', 'foreR'];
    while (h.owed >= 1) { h.owed--; h.rig.boneWorld(B0[(rand() * B0.length) | 0], C, rand(-0.09, 0.09), rand(-0.22, 0.1), rand(-0.09, 0.09)); C.y = Math.max(C.y, h.pos.y + 0.05); if (rand() < 0.88) this.lick(C, 0.2, 1.7, cold, 0.6); else this.v.smoke.emit(C, B.set(rand(-0.2, 0.2), rand(0.4, 0.9), rand(-0.2, 0.2)), rand(0.9, 1.6), rand(0.3, 0.55), 1.7, 0.9, 0.2, ASH, 0.6); }
  }
  slain(p, dir, cold = null) { const v = this.v, d = dir ? A.copy(dir).setY(0.35).normalize().clone() : new V3(0, 1, 0); v.burst(p, 44, cold || HOT, { dir: d, speed: 9, spread: 0.8, life: 0.9, size: 0.07, grav: -5, power: cold ? 3 : 6, stretch: 0.035, heat: cold ? 0 : 1 }); v.dust(p, 7, { speed: 1.8, size: 0.9, life: 1.2, c: ASH, a: 0.75 }); }
  // Slipping a blow by a hair: he leaves three moonlit pictures of himself behind.
  evade(P) { const M = [0.42, 0.62, 1]; this.ghosts.snap(M, 0.6); let n = 0; this.job(0.2, (k) => { if (P.act?.name !== 'roll' && P.act?.name !== 'dodge') return false; if (k > (n + 1) * 0.42) { n++; this.ghosts.snap(M.map((c) => c * (1 - n * 0.2)), 0.5); } }); this.v.burst(P.center, 26, [0.55, 0.72, 1], { speed: 3.4, grav: -1.5, drag: 2.5, life: 0.8, size: 0.05, power: 4, stretch: 0.03, turb: 0.5, r: 0.35 }); this.v.light(P.center, [0.45, 0.62, 1], 26, 0.45, 8); }
  // An ember swallowed: sparks wind up round the body and into the chest.
  heal(P) {
    const a0 = rand(TAU); this.job(0.95, (k, dt, j) => { if (P.dead) return false; const f = P.rig.u; f.uFlashC.value.setRGB(1, 0.5, 0.14); f.uFlash.value = Math.max(f.uFlash.value, 0.85 * Math.sin(Math.min(1, k * 1.25) * Math.PI));
      for (let n = this.due(j, 300 * (1 - k * 0.5), dt); n > 0; n--) { const q = clamp(k + rand(-0.12, 0.12)), a = a0 + q * 9 + (n % 2) * Math.PI, r = 0.78 * (1 - q * 0.7); C.set(P.pos.x + Math.cos(a) * r, P.pos.y + 0.1 + q * 1.35, P.pos.z + Math.sin(a) * r); this.v.add.emit(C, B.set(-Math.sin(a) * 1.5 - Math.cos(a) * 0.5, 1.1, Math.cos(a) * 1.5 - Math.sin(a) * 0.5), rand(0.4, 0.8), rand(0.06, 0.1), -0.5, 1.6, 0.8, HOT, 5, 0.04, 0.05, 1); } });
    this.v.light(P.center, [1, 0.46, 0.14], 34, 1.0, 9);
  }
  // He goes out like a coal: a dark breath, embers, and his outline.
  vanish(P, ghost = true) { const p = P.center; if (ghost) this.ghosts.snap([1, 0.16, 0.05], 0.55); this.v.burst(p, 46, HOT, { speed: 3.2, grav: 1.4, drag: 2.2, life: 0.8, size: 0.04, power: 5, turb: 0.35, r: 0.4, heat: 1 }); this.v.dust(p, 9, { c: ASH, a: 0.85, speed: 1.6, size: 1, life: 1.1 }); this.v.light(p, [1, 0.3, 0.08], 26, 0.35, 8); }
}
