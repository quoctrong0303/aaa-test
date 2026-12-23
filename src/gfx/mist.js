// Ground mist that things push aside: bodies wade through it, blades drag it along, blasts and shockwaves clear it and it closes again.
// A small gas simulation in a square that follows the player (velocity, amount, warmth, and how far each bit was carried),
// drawn as a stack of thin sheets that lie on the ground, so bodies hide them properly and nothing in the post pass is needed.
import * as THREE from 'three';
import { shared, SUN_DIR } from './materials.js';
import { ARENA } from '../world/terrain.js';
import { clamp, lerp } from '../core/utils.js';

const U = (value) => ({ value }), V2 = THREE.Vector2, V4 = THREE.Vector4, SPAN = 40, STEP = 1 / 60, MAX = 16, MAP = { x: -90, z: -112, w: 180, h: 312 };
const SIM = /* glsl */`precision highp float; layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; in vec2 vUv;
  uniform sampler2D t0,t1; uniform vec2 uO,uP; uniform float uCell,dt; uniform int uN; uniform vec4 uA[${MAX}],uB[${MAX}]; // uA: x, z, ring radius (0 = disc), width. uB: velocity (or outward speed), strength, warmth
  const float S=${SPAN.toFixed(1)}; const vec4 REST=vec4(0.,0.,1.,0.);
  vec2 at(vec2 w){ return (w-uP)/S+.5; }
  float in01(vec2 u){ return step(0.,min(u.x,u.y))*step(max(u.x,u.y),1.); }
  vec4 g(vec2 w){ vec2 u=at(w); return mix(REST,texture(t0,u),in01(u)); }
  void main(){ vec2 x=uO+(vUv-.5)*S, e=vec2(uCell,0.);
    vec4 c=g(x), l=g(x-e), r=g(x+e), b=g(x-e.yx), t=g(x+e.yx);
    vec2 from=x-c.xy*dt; vec4 a=g(from); vec2 fu=at(from); vec2 k1=vec2(1./float(textureSize(t1,0).x),0.); vec2 D=(texture(t1,fu).xy*.80+(texture(t1,fu+k1).xy+texture(t1,fu-k1).xy+texture(t1,fu+k1.yx).xy+texture(t1,fu-k1.yx).xy)*.05)*in01(fu); // softened a little, or a wake would tear along a ruler
    float div=(r.x-l.x+t.y-b.y)/(2.*uCell);
    float rho=a.z*(1.-clamp(div*dt,-.4,.4)); vec2 v=mix(a.xy,(l.xy+r.xy+b.xy+t.xy)*.25,.06);
    v-=vec2(r.z-l.z,t.z-b.z)/(2.*uCell)*5.5*dt;            // it spreads back into the gaps
    v*=exp(-1.5*dt); float heat=a.w*exp(-1.9*dt);
    for(int i=0;i<${MAX};i++){ if(i>=uN) break; vec4 A=uA[i],B=uB[i]; vec2 d=x-A.xy; float m=length(d), k; vec2 to;
      if(A.z>0.){ float q=(m-A.z)/A.w; k=exp(-q*q); to=d/max(m,.01)*B.x; } else { k=exp(-m*m/(A.w*A.w)); to=B.xy+d/max(m,.01)*length(B.xy)*.45; } // a body parts it to both sides
      v=mix(v,to,min(k*B.z,1.)); heat=max(heat,k*B.w); }
    float sp=length(v); v*=min(1.,11./max(sp,.001)); rho+=(1.-rho)*.17*dt; D=(D-v*dt)*exp(-.22*dt);
    vec2 h=abs(vUv-.5)*2.; float rim=smoothstep(.99,.88,max(h.x,h.y));
    o0=mix(REST,vec4(v,clamp(rho,0.,2.4),heat),rim); o1=vec4(clamp(D,-5.,5.)*rim,0.,1.); }`;

export class Mist {
  constructor(G) {
    const q = G.q; this.G = G; this.on = !q.cheap; if (!this.on) return;
    const n = q.density < 0.8 ? 128 : 176, layers = q.density < 0.8 ? 4 : 5; this.cell = SPAN / n; this.acc = 0; this.bursts = []; this.last = new Map(); this.fresh = true;
    const rt = () => new THREE.WebGLRenderTarget(n, n, { count: 2, type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false }); this.a = rt(); this.b = rt();
    this.sim = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, vertexShader: 'out vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: SIM, uniforms: { t0: U(null), t1: U(null), uO: U(new V2()), uP: U(new V2(1e5, 0)), uCell: U(this.cell), dt: U(STEP), uN: U(0), uA: U(Array.from({ length: MAX }, () => new V4())), uB: U(Array.from({ length: MAX }, () => new V4())) } });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.sim); this.quad.frustumCulled = false; this.qs = new THREE.Scene(); this.qs.add(this.quad); this.qc = new THREE.Camera();
    const g = new THREE.InstancedBufferGeometry(), p = new THREE.PlaneGeometry(1, 1, 56, 56).rotateX(-Math.PI / 2); g.index = p.index; g.setAttribute('position', p.attributes.position); g.setAttribute('h', new THREE.InstancedBufferAttribute(Float32Array.from({ length: layers }, (_, i) => (i + 0.5) / layers), 1)); g.instanceCount = layers; // lowest first
    this.u = { t0: U(null), t1: U(null), uO: U(new V2()), uMap: U(this.ground(G.world)), uNoise: shared.uNoise, uTime: shared.uTime, uC: G.world.fogMat.uniforms.uC, uW: G.world.fogMat.uniforms.uW, uIn: G.world.fogMat.uniforms.uIn, uCrimson: shared.uCrimson, uPlayer: shared.uPlayer, tD: U(null), uPx: U(new V2()) };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, defines: { LAYERS: layers.toFixed(1) },
      vertexShader: /* glsl */`attribute float h; uniform sampler2D t0,uMap; uniform vec2 uO; varying vec3 vW; varying float vH,vM; void main(){ vec2 x=uO+position.xz*${(SPAN - 1).toFixed(1)}; vec2 m=texture2D(uMap,(x-vec2(${MAP.x}.,${MAP.z}.))/vec2(${MAP.w}.,${MAP.h}.)).rg; float rho=texture2D(t0,(x-uO)/${SPAN.toFixed(1)}+.5).b;
        vH=h; vM=m.g*smoothstep(${(SPAN / 2 - 1).toFixed(1)},${(SPAN * 0.3).toFixed(1)},length(x-uO)); vW=vec3(x.x,m.r+.05+h*.72*(.35+.65*rho),x.y); gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.); }`,
      fragmentShader: /* glsl */`uniform mat4 projectionMatrix; uniform sampler2D t0,t1,uNoise,tD; uniform vec2 uO,uPx; uniform vec3 uC,uW,uPlayer; uniform float uTime,uIn,uCrimson; varying vec3 vW; varying float vH,vM; float N(vec2 p){ return texture2D(uNoise,p).r; }
        void main(){ if(vM<.01) discard;
          // Each sheet stands for a slab of mist as deep as the gap to the next one, so it fades over that depth into whatever stands in it. (Testing the sheet itself would draw stripes, and scattering the test per pixel draws dots.)
          vec3 V=vW-cameraPosition; float d=length(V); V/=d; float zm=-(viewMatrix*vec4(vW,1.)).z, zs=projectionMatrix[3][2]/(texture2D(tD,gl_FragCoord.xy*uPx).r*2.-1.+projectionMatrix[2][2]);
          float slab=clamp(1.+(zs-zm)*d/zm/min(.72/LAYERS/max(abs(V.y),.12),d*.3),0.,1.); if(slab<=0.) discard;
          vec2 u=(vW.xz-uO)/${SPAN.toFixed(1)}+.5; vec4 s=texture2D(t0,u); if(s.b<.04) discard; vec2 q=vW.xz+texture2D(t1,u).xy-vec2(.9,.3)*uW.x*.45;
          float n0=N(q*.041)*.42; if(s.b*((n0+.50)*4.6-2.06)<vH*.80) discard; // nothing the finer noise could add would show here
          float n=n0+N(q*.105+vec2(vH*.05,uTime*.006))*.34+N(q*.27-vec2(uTime*.011,vH*.09))*.24;
          float thick=s.b*(n*4.6-2.06); float a=smoothstep(0.,1.05,thick-vH*.80); if(a<.01) discard; // wisps with clear floor between them: feet and shadows must stay in sight
          float open=mix(1.,.85,smoothstep(${ARENA.r + 6}.,${ARENA.r - 4}.,length(vW.xz-vec2(${ARENA.x.toFixed(1)},${ARENA.z.toFixed(1)})))); // thinner over the duel
          a*=slab*vM*open*smoothstep(.1,1.2,cameraPosition.y-vW.y)*(1.-.62*uIn)*smoothstep(1.2,3.5,d)*min(.55+.22/max(abs(V.y),.12),1.5)*(.68/LAYERS); a=min(a,.36); // a sheet level with the eye is seen edge-on, as a stripe: it is left out
          vec3 kn=uPlayer+vec3(0.,.5,0.)-cameraPosition; float kd=dot(kn,V); vec3 off=kn-V*kd; a*=mix(mix(.10,.42,smoothstep(.6,3.4,length(off))),1.,smoothstep(.72,1.12,d/max(kd,.1))); // thin between the lens and the knight, so his feet and the ground he fights on can be read
          float lit=clamp(.5+(n-N((q+vec2(${(SUN_DIR.x * 1.6).toFixed(3)},${(SUN_DIR.z * 1.6).toFixed(3)}))*.105)*.34-n0-.12)*3.+vH*.45,0.,1.4); // brighter on top and towards the sun
          float sun=pow(max(dot(V,vec3(${SUN_DIR.toArray().map((v) => v.toFixed(4)).join()})),0.),4.)*(1.-uIn);
          vec3 c=uC*(.40+.85*lit)+uC*vec3(1.9,1.25,.85)*sun*(.2+.7*lit)+mix(vec3(1.1,.36,.08),vec3(1.1,.10,.05),uCrimson*.6)*s.a*(.35+.8*lit);
          gl_FragColor=vec4(c*a,a); }` }));
    this.mesh.onBeforeRender = (r) => this.seeDepth(r); this.mesh.frustumCulled = false; this.mesh.renderOrder = 1; /* under the warnings painted on the floor: an attack must never hide in it */ G.scene.add(this.mesh); G.vfx.mist = this;
  }
  // The mist is drawn after everything solid: take the depth of the picture so far, which cannot be read while it is still being drawn into.
  seeDepth(r) {
    const main = r.getRenderTarget(); if (!main) return; const w = main.width, h = main.height;
    if (!this.depth || this.depth.width !== w || this.depth.height !== h) { this.depth?.depthTexture.dispose(); this.depth?.dispose(); this.depth = new THREE.WebGLRenderTarget(w, h, { depthBuffer: true, depthTexture: new THREE.DepthTexture(w, h, main.depthTexture.type) }); r.initRenderTarget(this.depth); this.u.tD.value = this.depth.depthTexture; this.u.uPx.value.set(1 / w, 1 / h); }
    const gl = r.getContext(), m = r.properties.get(main), from = m.__webglMultisampledFramebuffer || m.__webglFramebuffer; gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, r.properties.get(this.depth).__webglFramebuffer);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.DEPTH_BUFFER_BIT, gl.NEAREST); gl.bindFramebuffer(gl.FRAMEBUFFER, from);
  }
  // The lie of the land, once: height, and 0 where it is too steep for mist to rest.
  ground(W) { const { x, z, w, h } = MAP, d = new Float32Array(w * h * 4); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const X = x + i + 0.5, Z = z + j + 0.5, k = (j * w + i) * 4; d[k] = W.height(X, Z); d[k + 1] = 1 - clamp((W.terrain.slope(X, Z) - 0.45) / 0.6); } const t = new THREE.DataTexture(Uint16Array.from(d, THREE.DataUtils.toHalfFloat), w, h, THREE.RGBAFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t; }
  // A ring effect on the ground carries the mist with it.
  burst(e) { if (this.bursts.length < 6) this.bursts.push({ x: e.mesh.position.x, z: e.mesh.position.z, y: e.mesh.position.y, e, t: 0, life: e.life, R: e.size, g: e.grow || [1, 1, 1], far: e.name === 'ring' }); }
  reset() { if (this.on) { this.bursts.length = 0; this.last.clear(); this.fresh = true; } }
  update(dt) {
    if (!this.on || dt <= 0) return; const G = this.G, P = G.player.pos, s = this.sim.uniforms, A = s.uA.value, B = s.uB.value; let n = 0;
    const add = (x, z, r, w, vx, vz, k, heat = 0) => { if (n < MAX && Math.abs(x - P.x) < SPAN / 2 + r && Math.abs(z - P.z) < SPAN / 2 + r) { A[n].set(x, z, r, w); B[n++].set(vx, vz, k, heat); } };
    for (let i = this.bursts.length - 1; i >= 0; i--) { const b = this.bursts[i], [g0, g1, pw = 3] = b.g, r = (t) => b.R * lerp(g0, g1, 1 - (1 - clamp(t / b.life)) ** pw), r0 = r(b.t); b.t += dt; const r1 = r(b.t), v = Math.min((r1 - r0) / dt, 11); if (b.t < b.life && v > 0.6 && b.y - G.world.height(b.x, b.z) < 2.5) add(b.x, b.z, Math.max(r1, 0.05), b.far ? 1.3 : 0.7 + 0.18 * r1, v, 0, 0.55, b.far ? 0.5 : 0.75 * (1 - b.t / b.life)); if (b.t >= b.life) this.bursts.splice(i, 1); }
    for (const w of G.waves) add(w.p.x, w.p.z, 0, 1.7, Math.sin(w.y) * 10, Math.cos(w.y) * 10, 0.6, 0.55); for (const w of G.boss.waves) add(w.p.x, w.p.z, 0, 1.7, Math.sin(w.y) * 10, Math.cos(w.y) * 10, 0.6, 0.5);
    const body = (a, w) => { const p = a.pos, l = this.last.get(a); if (l && a.rig?.group.visible) { const vx = (p.x - l.x) / dt, vz = (p.z - l.z) / dt, v = Math.hypot(vx, vz); if (v > 0.4 && v < 60 && p.y - G.world.height(p.x, p.z) < 0.9) { const k = Math.min(1, 9 / v); add(p.x, p.z, 0, w, vx * k * 0.75, vz * k * 0.75, 0.22); } } this.last.set(a, Object.assign(l || {}, { x: p.x, z: p.z })); };
    const edge = (a, w) => { const S = a.trail?.s; if (!S || S.length < 2 || !a.trail.sw || S[0].sw !== S[1].sw) return; const [h, o] = S, e = Math.max(h.at - o.at, 1 / 240), vx = (h.t.x - o.t.x) / e, vz = (h.t.z - o.t.z) / e, v = Math.hypot(vx, vz), up = clamp((2.6 - (h.t.y - G.world.height(h.t.x, h.t.z))) / 1.8); if (v < 2 || up <= 0) return; const k = Math.min(0.42, 9 / v); for (const f of [1, 0.55]) add(lerp(h.b.x, h.t.x, f), lerp(h.b.z, h.t.z, f), 0, w * (1.15 - 0.3 * f), vx * k * f, vz * k * f, 0.5 * up, 0.16 * up); };
    body(G.player, 0.9); edge(G.player, 0.75); if (G.boss.alive) { body(G.boss, 1.3); edge(G.boss, 1.5); } for (const h of G.husks) if (h.alive && h.pos.distanceToSquared(P) < 400) { body(h, 0.85); edge(h, 0.65); }
    s.uN.value = n; this.acc = Math.min(this.acc + dt, STEP * 3); const r = G.r, old = r.getRenderTarget(), ac = r.autoClear; r.autoClear = false;
    while (this.acc >= STEP) { this.acc -= STEP; const c = this.cell; if (this.fresh) { s.uP.value.set(1e5, 0); this.fresh = false; } s.uO.value.set(Math.round(P.x / c) * c, Math.round(P.z / c) * c); s.t0.value = this.a.textures[0]; s.t1.value = this.a.textures[1]; r.setRenderTarget(this.b); r.render(this.qs, this.qc); s.uP.value.copy(s.uO.value); [this.a, this.b] = [this.b, this.a]; }
    r.setRenderTarget(old); r.autoClear = ac; this.u.t0.value = this.a.textures[0]; this.u.t1.value = this.a.textures[1]; this.u.uO.value.copy(s.uO.value);
  }
}
