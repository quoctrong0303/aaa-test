import * as THREE from 'three';
import { shared } from './materials.js';
import { clamp, lerp, rand, smooth, TAU, Ease } from '../core/utils.js';

const V3 = THREE.Vector3, U = (value) => ({ value }), HOT = [1, 0.6, 0.3], VOID = [0.016, 0.009, 0.013];
const A = new V3(), B = new V3(), C = new V3(), RIGHT = new V3(), UP = new V3();
const FALL = 4.42, HIT = 4.72, HOLD = 0.5, IMPLODE = 0.2; // seconds of the ultimate: the moon drops with the great sword and lands with it

// The black sun of Eclipse Ascension, after photographs of totality: a true black disc, a thin white-gold limb,
// a gold inner glow and an orange halo with faint streamers. It rises behind the knight, hangs over the prey, falls with the great sword, then collapses.
export class Eclipse {
  constructor(scene, vfx, world) {
    this.vfx = vfx; this.world = world; this.pos = new V3(); this.r = 0; this.mode = null; this.queue = [];
    this.disc = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 40), new THREE.MeshBasicMaterial({ color: 0x020102, fog: false })); this.disc.renderOrder = 1;
    this.u = { uTime: shared.uTime, uNoise: shared.uNoise, uA: U(0), uBurst: U(0), uLimb: U(1), uGround: U(-99), uSpan: U(4.5) };
    this.corona = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: 'varying vec2 vUv; varying float vY; void main(){ vUv=uv; vec4 w=modelMatrix*vec4(position,1.); vY=w.y; gl_Position=projectionMatrix*viewMatrix*w; }', fragmentShader: /* glsl */`
      varying vec2 vUv; varying float vY; uniform float uTime,uA,uBurst,uLimb,uGround,uSpan; uniform sampler2D uNoise; float N(vec2 p){ return texture2D(uNoise,p).r; }
      void main(){ vec2 p=(vUv*2.-1.)*uSpan/uLimb; float r=length(p); if(r<.93) discard; float d=max(r-1.,0.); vec2 a=p/r;
        float sw=N(a*.30+vec2(d*.16-uTime*.012,d*.10+uTime*.009)), fine=N(a*.85+vec2(-d*.22+uTime*.02,d*.12)); float ray=smoothstep(.36,.72,sw*.65+fine*.4);
        float limb=exp(-55.*d)*(.55+.9*fine), inner=exp(-14.*d)*(.7+.6*sw), halo=exp(-(5.2-2.6*uBurst)*d)*(.30+.95*ray), far=exp(-1.7*d)*ray*.16;
        vec3 c=vec3(1.,.90,.72)*limb*5.5+vec3(1.,.55,.16)*inner*1.5+mix(vec3(1.,.40,.07),vec3(.85,.10,.02),smoothstep(0.,.8,d))*halo*(.85+uBurst*.5)+vec3(.8,.07,.02)*far;
        gl_FragColor=vec4(c*uA*smoothstep(uSpan-.1,uSpan*.55,r)*smoothstep(0.,.7,vY-uGround),1.); }` })); this.corona.renderOrder = 8;
    this.glow = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ uniforms: { uA: U(0), uNoise: shared.uNoise, uTime: shared.uTime }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying vec2 vUv; uniform float uA,uTime; uniform sampler2D uNoise; void main(){ vec2 p=(vUv*2.-1.)*3.; float r=length(p), d=max(r-.94,0.); if(r<.8||r>3.) discard; float n=texture2D(uNoise,p*.16+uTime*.01).r; gl_FragColor=vec4((vec3(1.,.62,.24)*exp(-d*9.)*1.1+vec3(1.,.26,.04)*exp(-d*2.6)*.45)*(.45+n)*smoothstep(3.,1.8,r)*uA,1.); }' })); this.glow.renderOrder = 4; // its light carries on across the stone
    this.parts = [this.disc, this.corona, this.glow]; for (const m of this.parts) { m.frustumCulled = false; m.visible = false; scene.add(m); }
  }
  get on() { return this.mode !== null; }
  rise() { this.clear(); this.mode = 'rise'; this.t = 0; this.shed = 0; this.lamp = this.vfx.light(this.pos, [1, 0.5, 0.2], 0, 9, 9); this.lamp.by = this; }
  clear() { this.mode = null; this.queue.length = 0; for (const m of this.parts) m.visible = false; }
  later(t, f) { this.queue.push({ t, f }); }
  update(dt, cam, G) {
    for (let i = this.queue.length - 1; i >= 0; i--) if ((this.queue[i].t -= dt) <= 0) { const q = this.queue[i]; this.queue.splice(i, 1); q.f(); }
    if (!this.mode) return; const u = G.ult, P = G.player; RIGHT.setFromMatrixColumn(cam.matrixWorld, 0); UP.setFromMatrixColumn(cam.matrixWorld, 1); let alpha = 1, burst = 0, ground = -99;
    if (this.mode === 'rise') {
      if (!u) { this.mode = 'gone'; this.t = 0; this.r0 = this.r; } else {
        const t = u.t, c = u.c, room = this.world.ceiling(c.x, c.z) - c.y, big = room < 20 ? Math.min(4.6, room * 0.3) : 4.6;
        if (t < 3.2) { // behind the knight as the camera sees him, its lower limb at his shoulders so he stands against the light
          const k = smooth(0.8, 2.1, t); A.set(P.pos.x - cam.position.x, 0, P.pos.z - cam.position.z).normalize(); this.r = Math.min(4.4, big) * Ease.out(k); this.pos.copy(P.pos).addScaledVector(A, 6.5); this.pos.y = P.pos.y + 1.5 + this.r * 0.86; alpha = smooth(0.9, 2.2, t); if (this.lamp?.by === this) { this.lamp.t = 0; this.lamp.p = 34 * alpha; this.lamp.l.position.copy(P.pos).addScaledVector(A, -1.4).addScaledVector(RIGHT, 2.2).setY(P.pos.y + 2.6); } // edges the knight in its light, or he is lost against the black
        } else { if (this.lamp?.by === this) { this.lamp.t = this.lamp.life; this.lamp.by = null; } // over the prey, then down with the great sword
          const d = Math.hypot(P.pos.x - c.x, P.pos.z - c.z), end = clamp(d - 1.2, 2.6, Math.min(5.2, big * 1.15)), k = clamp((t - FALL) / (HIT - FALL)), f = k * k; A.set(c.x - cam.position.x, 0, c.z - cam.position.z).normalize(); B.copy(c).addScaledVector(A, 5); B.y = c.y + Math.min(11, room - big * 0.8); C.copy(c).setY(c.y + end * 0.35); this.pos.lerpVectors(B, C, f); this.r = lerp(big, end, f) * smooth(3.2, 3.45, t); ground = k > 0.5 ? c.y : -99;
        }
      }
    } else if (this.mode === 'held') {
      this.t += dt; const k = clamp((this.t - HOLD) / IMPLODE); this.r = this.r0 * (1 + 0.03 * Math.sin(this.t * 31) * (1 - k)) * (1 - Ease.in3(k)); burst = Math.max(0, 1 - this.t / 0.25) * 0.8 + k; alpha = 1 + k * 0.8; ground = this.gy; this.pos.y = this.gy + this.r * 0.35; if (k >= 1) { this.collapse(G); this.clear2(); return; }
    } else { this.t += dt; const k = clamp(this.t / 0.25); this.r = this.r0 * (1 - Ease.in(k)); alpha = 1 - k; if (k >= 1) { this.clear2(); return; } }
    const vis = this.r > 0.02; for (const m of this.parts) m.visible = vis; if (!vis) return;
    const dist = Math.max(cam.position.distanceTo(this.pos), this.r * 1.05); this.disc.position.copy(this.pos); this.disc.scale.setScalar(this.r); this.corona.position.copy(this.pos); this.corona.quaternion.copy(cam.quaternion); this.corona.scale.setScalar(this.r * this.u.uSpan.value);
    this.u.uLimb.value = 1 / Math.sqrt(Math.max(0.1, 1 - (this.r / dist) ** 2)); this.u.uA.value = alpha; this.u.uBurst.value = burst; this.u.uGround.value = ground;
    this.glow.visible = ground > -90; if (this.glow.visible) { this.glow.position.copy(this.pos).setY(ground + 0.09); this.glow.scale.setScalar(this.r * 3); this.glow.material.uniforms.uA.value = alpha * smooth(this.r * 2, this.r * 0.4, this.pos.y - ground); }
    this.embers(dt, alpha, this.mode === 'held');
  }
  clear2() { this.mode = null; for (const m of this.parts) m.visible = false; }
  // It drinks the light: sparks spiral in from all round, and a few are thrown off the limb and curl past it.
  embers(dt, k, held) {
    const v = this.vfx, R = this.r; this.shed += dt * 150 * v.k * Math.min(1, k); while (this.shed >= 1) {
      this.shed--; const a = rand(TAU), ca = Math.cos(a), sa = Math.sin(a), out = held || Math.random() < 0.3; A.copy(RIGHT).multiplyScalar(ca).addScaledVector(UP, sa); B.copy(RIGHT).multiplyScalar(-sa).addScaledVector(UP, ca);
      if (out) { C.copy(this.pos).addScaledVector(A, R * 1.02); B.multiplyScalar(rand(2, 5)).addScaledVector(A, rand(0.3, 1.6)); v.add.emit(C, B, rand(0.4, 0.9), rand(0.05, 0.09), -0.4, 1.4, -1, HOT, 7, 0.05, 0.1, 1); }
      else { const s = rand(1.7, 2.7), life = rand(0.5, 0.9); C.copy(this.pos).addScaledVector(A, R * s); B.multiplyScalar(R * 0.75).addScaledVector(A, (-R * (s - 0.9)) / life); v.add.emit(C, B, life, rand(0.05, 0.1), -0.3, 0.2, 0, HOT, 5, 0.05, 0, 1); }
    }
  }
  // The great sword and the moon land together. The floor answers with cuts, soot and stone, not with a glowing circle.
  strike(p, G) {
    const v = this.vfx, cam = G.cam.cam.position; this.mode = 'held'; this.t = 0; this.r0 = Math.max(this.r, 2.6); this.gy = p.y - 0.1; this.pos.copy(p); const y = this.gy + 0.07, R = this.r0; A.copy(p).setY(y);
    v.fx('crack', A, { size: R * 2.7, life: 6, color: [1, 0.16, 0.03], power: 3 }); v.fx('shock', A, { size: R * 3.4, life: 0.75, color: [1, 0.3, 0.08], power: 1.5, grow: [0.3, 1] });
    const toCam = Math.atan2(cam.x - p.x, cam.z - p.z) + 0.28, gash = (ang, near, far, w, power) => { const m = (near + far) / 2; v.fx('gash', B.set(p.x + Math.sin(ang) * m, y + 0.03, p.z + Math.cos(ang) * m), { size: far - near, sz: w, life: 3.4, color: [1, 0.2, 0.03], power, rot: ang - Math.PI / 2 }); };
    gash(toCam, R * 0.7, R * 0.7 + 9.5, 1.9, 3.4); for (let i = 0; i < 11; i++) { const a = toCam + ((i + 1) / 12) * TAU + rand(-0.12, 0.12); this.later(0.02 * i, () => gash(a, R * 0.5, R * 0.5 + rand(4.5, 8), rand(0.6, 1.1), 2.6)); }
    v.heave(p, R * 1.12, 13, { size: 0.75 }); v.rocks(A, 20, { speed: 10, size: 0.26, r: R }); this.soot(p, R, Math.ceil(52 * v.k), 11); v.burst(A, 90, HOT, { speed: 13, up: 0.9, life: 1.3, size: 0.1, grav: -7, power: 7, stretch: 0.035, r: R * 0.8, heat: 1 }); v.light(B.copy(p).setY(p.y + 3), [1, 0.42, 0.12], 260, 1.0, 34);
  }
  soot(p, R, n, speed) { for (let i = 0; i < n; i++) { const a = (i / n) * TAU + rand(0.2), s = speed * rand(0.55, 1.1); A.set(p.x + Math.sin(a) * R * 0.95, p.y + rand(0.1, 0.5), p.z + Math.cos(a) * R * 0.95); B.set(Math.sin(a) * s, rand(0.2, 1.3), Math.cos(a) * s); this.vfx.smoke.emit(A, B, rand(0.9, 1.9), rand(1.1, 2.2), 1.5, 3.2, 0.35, i % 3 ? VOID : [0.06, 0.042, 0.036], 0.72); } }
  collapse(G) {
    const v = this.vfx, p = B.copy(this.pos).setY(this.gy).clone(), R = this.r0; v.fx('shaft', p, { size: R * 0.55, sy: 26, life: 0.75, color: [1, 0.2, 0.04], power: 1.5 }); v.fx('flash', p.clone().setY(p.y + 1.2), { size: R * 1.9, life: 0.3, color: [1, 0.5, 0.18], power: 2.2 });
    v.burst(p.clone().setY(p.y + 0.6), 150, HOT, { speed: 17, up: 0.75, life: 1.7, size: 0.11, grav: -7, drag: 1.3, power: 8, stretch: 0.035, heat: 1 }); this.soot(p, 0.8, Math.ceil(26 * v.k), 8); v.light(p.clone().setY(p.y + 2), [1, 0.45, 0.14], 320, 0.6, 32); G.post.wave(p, 0.08, 1, 2.2); G.shake(0.9); G.audio.play('boom', 0.8);
  }
}

// SH entries for vfx.js (see there): a jagged lava cut with a dark lip, and a needle of fire that turns to face the camera.
export const GASH = /* glsl */`float x=vUv.x, dr=1.-pow(1.-clamp(k*22.,0.,1.),2.); if(x>dr) discard; float y=p.y+(N(vec2(x*.55+uSeed,uSeed))-.5)*1.3*smoothstep(0.,.15,x)+(N(vec2(x*2.1,uSeed*3.))-.5)*.5;
  float w=(.10+.42*N(vec2(x*.6+uSeed*2.,.4)))*pow(max(sin(3.1416*min(x/dr,1.)),0.),.55)*.8; float d=abs(y)/max(w,1e-3); float cool=1.-pow(k,.6), heat=clamp(cool*1.25-d*.55-x*.25,0.,1.);
  float core=smoothstep(1.,.35,d), lip=smoothstep(2.7,.9,d+(N(p*.7+uSeed)-.5)*1.4); vec3 c=mix(vec3(.35,.008,.006),uC,smoothstep(.1,.5,heat)); c=mix(c,vec3(1.,.62,.22),smoothstep(.55,.95,heat)); float end=1.-smoothstep(.7,1.,k);
  gl_FragColor=vec4(c*core*heat*uP+uC*uC*exp(-d*.9)*.25*cool*uP*(1.-core)*step(d,5.)*smoothstep(1.,.4,abs(p.y)),max(core,lip*.85)*end*smoothstep(1.,.75,abs(p.y)));`;
export const SHAFT = /* glsl */`float y=vUv.y, x=p.x-.10*y*y+(N(vec2(y*.9-uTime*1.1,uSeed))-.5)*.35*y; float prof=pow(max(1.-y,0.),.55)*(.62+.38*exp(-5.*y)); float a=abs(x)/max(prof*.55,1e-3); float n=N(vec2(x*.35+uSeed,y*1.1-uTime*1.7))*N(vec2(x*.8,y*2.3-uTime*2.6)+.3)*3.2;
  float core=exp(-a*a*14.), sheath=exp(-a*a*2.2)*smoothstep(.25,1.,n), halo=exp(-a*1.7)*.16; float env=smoothstep(0.,.05,k)*pow(1.-k,1.4)*step(y,clamp(k*12.,0.,1.)+.001)*smoothstep(1.,.8,abs(p.x))*smoothstep(1.,.85,y);
  gl_FragColor=vec4((vec3(1.,.86,.60)*core*2.4*(.6+.4*n)+mix(uC,vec3(1.,.5,.12),.55)*sheath*1.1+uC*uC*halo)*env*uP,1.);`;
