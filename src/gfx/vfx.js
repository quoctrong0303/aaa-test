import * as THREE from 'three';
import { shared, CRATER } from './materials.js';
import { rand, clamp, lerp, TAU, smooth } from '../core/utils.js';
import { buildGodslayerSword } from '../actors/models.js';
import { merge, xf } from './geo.js';
import { crescent, CRESCENT } from './slash.js';
import { GASH, SHAFT } from './eclipse.js';
import { Debris } from './debris.js';
import { SMOKE, CUT, Strikes } from './strike.js';
import { RAMP, FLAME, BALL, PYRE, CROWN, WALL, LANCE, MARK, ORB } from './godfire.js';

const V3 = THREE.Vector3, V = new V3(), W = new V3();
const HOT = [1, 0.6, 0.3], VOID = [0.016, 0.009, 0.013];
const ST = 20; // floats per particle

class Particles {
  constructor(scene, cap, additive) {
    this.cap = cap; this.none = additive ? 0 : -99; this.i = 0; const g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(1, 1); g.index = q.index; g.setAttribute('position', q.attributes.position); g.setAttribute('uv', q.attributes.uv);
    this.d = new Float32Array(cap * ST); for (let i = 0; i < cap; i++) this.d[i * ST + 3] = -100; this.b = new THREE.InstancedInterleavedBuffer(this.d, ST); this.b.setUsage(THREE.DynamicDrawUsage);
    [['a0', 4, 0], ['a1', 4, 4], ['a2', 4, 8], ['a3', 4, 12], ['a4', 4, 16]].forEach(([n, s, o]) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.b, s, o))); g.instanceCount = cap;
    this.mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms: { uTime: shared.uTime, uNoise: shared.uNoise, uPlayer: shared.uPlayer }, vertexShader: /* glsl */`
      attribute vec4 a0,a1,a2,a3,a4; varying vec2 vUv,vL; varying vec4 vC; varying float vK; varying float vSeed; varying float vHeat,vGl,vFade; uniform float uTime; uniform vec3 uPlayer;
      // smoke: a4.y glow of the fire under it, a4.w height of the ground it fades into
      // a0 pos,start  a1 vel,life  a2 size,grow,drag,grav  a3 colour,alpha  a4 stretch,turb,seed,heat (1: colour cools with age)
      void main(){ float t=uTime-a0.w, k=t/a1.w; if(k<0.||k>1.){ gl_Position=vec4(2.,2.,2.,1.); return; } float dr=max(a2.z,.001); vec3 p=a0.xyz+a1.xyz*(1.-exp(-dr*t))/dr; p.y+=.5*a2.w*t*t; p+=${additive ? 'a4.y' : '0.'}*t*vec3(sin(t*3.+a4.z*40.),cos(t*2.3+a4.z*70.)*.6,sin(t*2.7+a4.z*90.)); vec3 v=a1.xyz*exp(-dr*t)+vec3(0.,a2.w*t,0.);
        float s=a2.x*(1.+a2.y*k); vec4 mv=viewMatrix*vec4(p,1.); vec2 q=position.xy; vL=vec2(.35,.94); if(a4.x>0.){ vec3 vv=(viewMatrix*vec4(v,0.)).xyz; vec2 d=vv.xy; float l=length(d); d=l>1e-4?d/l:vec2(0.,1.); float L=s+min(l*a4.x,s*28.); q=vec2(q.x*s*.55,q.y*L); mv.xy+=vec2(d.y,-d.x)*q.x+d*q.y; } else { float r=a4.z*6.283+t*(a4.z-.5)*2.; mat2 m=mat2(cos(r),-sin(r),sin(r),cos(r)); mv.xy+=m*q*s; vL=vL*m; }
        vUv=uv; vK=k; vC=a3; vSeed=a4.z; vHeat=a4.w; vGl=a4.y; vFade=smoothstep(0.,min(.4,s*.45),cameraPosition.y+dot(mv.xyz,viewMatrix[1].xyz)-a4.w)*smoothstep(.3,1.5,-mv.z);${additive ? ' vGl=a4.w>.5?smoothstep(.35,.8,s):0.; if(vGl>0.){ vec3 pl=(viewMatrix*vec4(uPlayer+vec3(0.,1.1,0.),1.)).xyz; float hide=smoothstep(1.35,.4,length(mv.xy*(pl.z/min(mv.z,-.1))-pl.xy))*smoothstep(-1.,.2,mv.z-pl.z); vFade=smoothstep(1.2,4.,-mv.z)*(1.-.7*hide); } else vFade=1.; // big fire thins out before the lens and never buries the knight' : ''}
 gl_Position=projectionMatrix*mv; }`, fragmentShader: additive ? 'varying vec2 vUv; varying vec4 vC; varying float vK; varying float vSeed,vHeat,vGl,vFade; uniform float uTime; uniform sampler2D uNoise; void main(){ vec3 C=vC.rgb; if(vHeat>.5){ float h=1.-vK; C=h>.66?mix(vec3(1.,.47,.12),vec3(1.,.86,.58),(h-.66)*2.94):h>.33?mix(vec3(1.,.14,.0),vec3(1.,.47,.12),(h-.33)*3.03):mix(vec3(.45,.012,.016),vec3(1.,.14,.0),h*3.03); C*=.16+h*h; } vec2 p=vUv-.5; float d=1.-smoothstep(.0,.5,length(p)); float c=d*d; float f=(1.-vK)*(1.-vK*.4)*smoothstep(0.,.06,vK+.03); if(vGl>0.){ float n=texture2D(uNoise,p*.42+vSeed*7.+vec2(0.,-uTime*.22)).r; f*=mix(1.,smoothstep(.28+.22*vK,.46+.22*vK,n)*1.25,vGl); } f*=vFade; gl_FragColor=vec4((C*c+C*pow(max(d,0.),8.)*1.5)*vC.a*f,1.); }'
        : SMOKE });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = additive ? 12 : 9; scene.add(this.mesh); this.dirty = [cap, 0, false];
  }
  emit(p, v, life, size, grow, drag, grav, c, alpha, stretch = 0, turb = 0, heat = this.none) {
    const i = this.i, o = i * ST, d = this.d; this.i = (i + 1) % this.cap; if (this.i === 0) this.dirty[2] = true;
    d[o] = p.x; d[o + 1] = p.y; d[o + 2] = p.z; d[o + 3] = shared.uTime.value; d[o + 4] = v.x; d[o + 5] = v.y; d[o + 6] = v.z; d[o + 7] = life; d[o + 8] = size; d[o + 9] = grow; d[o + 10] = drag; d[o + 11] = grav; d[o + 12] = c[0]; d[o + 13] = c[1]; d[o + 14] = c[2]; d[o + 15] = alpha; d[o + 16] = stretch; d[o + 17] = turb; d[o + 18] = Math.random(); d[o + 19] = heat;
    this.dirty[0] = Math.min(this.dirty[0], i); this.dirty[1] = Math.max(this.dirty[1], i + 1);
  }
  flush() { const [a, b, wrap] = this.dirty; if (b <= 0) return; if (wrap) this.b.addUpdateRange(0, this.cap * ST); else this.b.addUpdateRange(a * ST, (b - a) * ST); this.b.needsUpdate = true; this.dirty = [this.cap, 0, false]; }
  clear() { for (let i = 0; i < this.cap; i++) this.d[i * ST + 3] = -100; this.b.clearUpdateRanges(); this.b.needsUpdate = true; }
}

const U = (v) => ({ value: v });
const PRE = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }; // light and soot in one draw
const SH = { // [geometry, count, vertex, fragment, extra]
  ring: [() => new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), 12, null, 'float r=length(p); float w=mix(.32,.07,k); float e=smoothstep(1.,.985,r)*smoothstep(1.-w,1.,r); float a=atan(p.y,p.x); float n=N(vec2(a*.955,r*.4-uTime*.1)); a=e*(.35+n*1.3)*(1.-k*k); a+=smoothstep(.96,.985,r)*smoothstep(1.,.99,r)*(1.-k)*1.4; gl_FragColor=vec4(uC*a*uP,1.);'], // exact edge: boss waves and evasion use it to show a real radius
  shock: [() => new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), 12, null, 'float r=length(p); float w=mix(.32,.07,k); float e=smoothstep(1.,.985,r)*smoothstep(1.-w,1.,r); float a=atan(p.y,p.x); float an=N(vec2(cos(a),sin(a))*.21+uSeed), n=N(p*.75+uSeed*3.-uTime*.05); float R=.80+.32*(an-.5)*2.*.6; float d=(R-r)/mix(.42,.16,k); if(d<-.2||d>1.) discard; float front=exp(-max(d,0.)*8.)*smoothstep(-.2,0.,d)*smoothstep(.40,.60,n*.45+N(vec2(cos(a),sin(a))*.55+uSeed*2.)*.6), wake=smoothstep(1.,.1,d)*smoothstep(0.,.1,d)*smoothstep(.42,.72,n)*.35; vec3 c=mix(uC*uC,vec3(1.,.42,.10),.55*(1.-k))*front*1.4+uC*uC*wake; gl_FragColor=vec4(c*uP*pow(1.-k,1.5),1.);'], // a slam's broken front, never a clean circle
  gash: [() => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), 14, null, GASH + ' if(holed(vXZ,3.,-1.)) gl_FragColor=vec4(0.);', { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }],
  shaft: [() => new THREE.PlaneGeometry(2, 1).translate(0, 0.5, 0), 3, 'YAW', SHAFT],
  crack: [() => new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), 9, null, 'float r=length(p), c=0., sc=N(p*.55+uSeed*2.); for(int i=0;i<8;i++){ float I=float(i), h=fract(sin(I*12.99+uSeed*78.2)*43758.5), h2=fract(h*57.31), g0=(I+h*.9)*.7854+uSeed*6.283, L=.30+.68*h2*h2, rb=L*(.25+.35*h); vec2 so=vec2(uSeed+I*.31,I*.17); float g=g0+(N(so+vec2(r*.35,0.))-.5)*1.7*smoothstep(.02,.4,r)+(N(so.yx+vec2(r*2.6,0.))-.5)*.34*smoothstep(.03,.2,r), gb=g0+(N(so+vec2(rb*.35,0.))-.5)*1.7*smoothstep(.02,.4,rb); vec2 d=vec2(cos(g),sin(g)); float w=(.026+.016*h)*max(1.-r/L,0.)+.0015; c=max(c,smoothstep(w,w*.2,abs(p.x*d.y-p.y*d.x))*step(0.,dot(p,d))*step(r,L)); vec2 q=p-vec2(cos(gb),sin(gb))*rb; float l=length(q), LB=L*.55, a=gb+(h2>.5?.75:-.75)+(N(so+vec2(l*1.9,.5))-.5)*1.1; d=vec2(cos(a),sin(a)); w=.013*max(1.-l/LB,0.)+.001; c=max(c,smoothstep(w,w*.2,abs(q.x*d.y-q.y*d.x))*step(0.,dot(q,d))*step(l,LB)); } vec2 q=p*4.2+uSeed*7.; float v=vor2(q+N(q*.12)*.9).x; c=max(c,smoothstep(.05,.0,v)*smoothstep(.42,.08,r+(sc-.5)*.3)*smoothstep(.36,.56,N(p*.8+uSeed*3.))); float heat=pow(max(1.-k,0.),1.6)*(.22+1.3*smoothstep(.55,.0,r))*(.45+1.1*sc); float dark=smoothstep(.95,.05,r+(sc-.5)*.9)*.95*(1.-smoothstep(.75,1.,k)); vec3 col=uC*c*heat*uP; gl_FragColor=vec4(col,max(dark*.8,c)*(1.-smoothstep(.75,1.,k))); if(holed(vXZ,3.,-1.)) gl_FragColor=vec4(0.);', { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }],
  tele: [() => new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), 22, null, MARK, PRE],
  safe: [() => new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), 4, null, 'float r=length(p); float a=atan(p.y,p.x); float rim=smoothstep(1.,.98,r)*smoothstep(.90,.96,r); float m=smoothstep(.98,.7,r); float ray=step(.5,fract(a*1.9099+uTime*.1))*smoothstep(.72,.74,r)*smoothstep(.86,.84,r); float f=smoothstep(0.,.06,k)*smoothstep(1.,.97,k); gl_FragColor=vec4(uC*(rim*2.+ray*1.2)*uP*f,(m*.85+rim)*f);', { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }],
  blast: [() => new THREE.PlaneGeometry(2, 2), 10, 'BILL', BALL, PRE],
  flame: [() => new THREE.PlaneGeometry(2, 1).translate(0, 0.5, 0), 22, 'YAW', FLAME, PRE],
  cut: [() => new THREE.PlaneGeometry(2, 2), 6, 'CUT', CUT, PRE],
  crown: [() => new THREE.CylinderGeometry(1, 1, 1, 96, 1, true).translate(0, 0.5, 0), 6, null, CROWN, PRE],
  lance: [() => new THREE.CylinderGeometry(0.02, 1, 1, 28, 1, true).rotateX(Math.PI / 2).translate(0, 0, -0.5), 2, null, LANCE, PRE],
  pillar: [() => new THREE.PlaneGeometry(2, 1).translate(0, 0.5, 0), 14, 'YAW', PYRE, PRE],
  flash: [() => new THREE.PlaneGeometry(2, 2), 10, 'BILL', 'float r=length(p); float a=atan(p.y,p.x)+uSeed*6.; float s=pow(abs(cos(a*2.)),26.)+.6*pow(abs(cos(a*3.+1.)),40.); float c=exp(-r*(9.+k*14.))*2.4+s*exp(-r*(3.6+k*8.))*.9; gl_FragColor=vec4(mix(uC,vec3(1.),exp(-r*13.))*c*(1.-k)*(1.-k)*uP*smoothstep(1.,.7,r),1.);'],
  orb: [() => new THREE.PlaneGeometry(2, 2), 14, 'BILL', ORB, PRE],
  cres: [() => crescent(), 5, null, CRESCENT, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }],
  wall: [() => new THREE.CylinderGeometry(1, 1, 1, 96, 1, true).translate(0, 0.5, 0), 1, 'vO=(modelMatrix*vec4(position,1.)).xyz;', WALL, PRE],
};

export class VFX {
  constructor(scene, world, q) {
    this.scene = scene; this.world = world; this.add = new Particles(scene, q.particles, true); this.smoke = new Particles(scene, (q.particles / 7) | 0, false); this.k = q.fx; this.debris = new Debris(scene, world, q.rocks, q.cheap); this.pools = {}; this.live = []; this.strikes = new Strikes(scene, this);
    for (const [name, [geo, n, vs, fs, ex]] of Object.entries(SH)) { const g = geo(), base = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, ...ex, uniforms: {}, vertexShader: `varying vec2 vUv; varying vec3 vN,vV,vO,vXZ; uniform float k,uTime,uSeed; uniform sampler2D uNoise; void main(){ vUv=uv; vec3 pos=position; vXZ=(modelMatrix*vec4(position,1.)).xyz; ${vs && !['BILL', 'YAW', 'CUT'].includes(vs) ? vs : ''} ${vs === 'BILL' ? 'vec4 mv=modelViewMatrix*vec4(0.,0.,0.,1.); mv.xy+=position.xy*length(modelMatrix[0].xyz); mv.z+=.4; gl_Position=projectionMatrix*mv;' : vs === 'YAW' ? 'vec3 c=modelMatrix[3].xyz; vec2 to=normalize(cameraPosition.xz-c.xz); gl_Position=projectionMatrix*viewMatrix*vec4(c+vec3(to.y,0.,-to.x)*position.x*length(modelMatrix[0].xyz)+vec3(0.,position.y*length(modelMatrix[1].xyz),0.),1.);' : vs === 'CUT' ? 'vec4 mv=modelViewMatrix*vec4(0.,0.,0.,1.); vec3 ax=(viewMatrix*vec4(modelMatrix[0].xyz,0.)).xyz, sd=normalize(cross(ax,mv.xyz)); mv.xyz+=ax*position.x+sd*position.y*length(modelMatrix[1].xyz)-normalize(mv.xyz)*.45; gl_Position=projectionMatrix*mv;' : 'gl_Position=projectionMatrix*modelViewMatrix*vec4(pos,1.);'} }`, fragmentShader: `varying vec2 vUv; varying vec3 vN,vV,vO,vXZ; uniform float k,uTime,uP,uSeed; uniform vec3 uC,uPl; uniform sampler2D uNoise; float N(vec2 q){ return texture2D(uNoise,q).r; } ${fs.includes('holed(') ? CRATER : ''} ${fs.includes('FR(') ? RAMP : ''} ${fs.includes('vor2(') ? 'vec2 hh(vec2 p){ return fract(sin(vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))))*43758.5); } vec3 vor2(vec2 x){ vec2 i=floor(x),f=fract(x),mr; float m=8.; for(int a=-1;a<=1;a++)for(int b=-1;b<=1;b++){ vec2 g=vec2(a,b),r=g+hh(i+g)-f; float d=dot(r,r); if(d<m){m=d;mr=r;} } float e=8.; for(int a=-1;a<=1;a++)for(int b=-1;b<=1;b++){ vec2 g=vec2(a,b),r=g+hh(i+g)-f; if(dot(mr-r,mr-r)>.0001) e=min(e,dot(.5*(mr+r),normalize(r-mr))); } return vec3(e,m,0.); }' : ''} void main(){ vec2 p=vUv*2.-1.; ${fs} }` });
      this.pools[name] = Array.from({ length: n }, () => { const m = base.clone(); m.uniforms = { k: U(0), uTime: shared.uTime, uNoise: shared.uNoise, uP: U(1), uC: U(new V3(1, 1, 1)), uSeed: U(0), uPl: shared.uPlayer, uCrN: shared.uCrN, uCrC: shared.uCrC, uCrA: shared.uCrA, uCrB: shared.uCrB }; const mesh = new THREE.Mesh(g, m); mesh.visible = false; mesh.renderOrder = name === 'crack' || name === 'tele' ? 3 : name === 'gash' ? 4 : name === 'safe' ? 2 : 11; mesh.frustumCulled = false; scene.add(mesh); return { name, mesh, u: m.uniforms, t: 0, life: 0, up: null }; }); }
    // spectral greatswords for the ultimate
    const parts = []; buildGodslayerSword((l, g, m) => parts.push(m ? xf(g, m) : g)); this.swordMat = new THREE.ShaderMaterial({ transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: { uTime: shared.uTime, uA: U(1), uC: U(new V3(1, 0.1, 0.02)) }, vertexShader: 'varying vec3 vN,vV; varying float vY; attribute float fade; varying float vF; void main(){ vF=fade; vY=position.y; vec4 mv=modelViewMatrix*instanceMatrix*vec4(position,1.); vN=normalize(normalMatrix*mat3(instanceMatrix)*normal); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }', fragmentShader: 'varying vec3 vN,vV; varying float vY,vF; uniform float uTime,uA; uniform vec3 uC; void main(){ float f=1.-abs(dot(vN,vV)); float s=.6+.4*sin(vY*14.-uTime*9.); float ap=smoothstep(vF*2.6-.9,vF*2.6-1.2,vY+.4); float on=uA*ap*step(.001,vF); if(on<.01) discard; float e=max(f,0.); gl_FragColor=vec4((vec3(.03,.006,.006)+uC*pow(e,2.)*(.5+s*.7)+vec3(1.,.62,.26)*pow(e,6.)*2.6)*on,on*.9); } // black iron with a burning edge' });
    this.maxSw = q.swords; this.sw = new THREE.InstancedMesh(merge(parts), this.swordMat, this.maxSw); this.sw.frustumCulled = false; this.sw.renderOrder = 10; this.swF = new THREE.InstancedBufferAttribute(new Float32Array(this.maxSw), 1); this.sw.geometry.setAttribute('fade', this.swF); this.sw.visible = false; scene.add(this.sw);
    this.lights = []; for (let i = 0; i < q.lights; i++) { const l = new THREE.PointLight(0xffffff, 0, 30, 1.8); scene.add(l); this.lights.push({ l, t: 1, life: 0.001, p: 0 }); } this.fireLight = new THREE.PointLight(0xff9a4c, 0, 26, 1.7); scene.add(this.fireLight);
  }
  fx(name, pos, { size = 1, sy, sz, life = 0.6, color = [1, 0.5, 0.2], power = 1, grow = null, rot = 0, up = null } = {}) {
    if (name === 'pillar' || name === 'flame') this.haze?.(pos, size * 0.8, sy ?? size * 2, life + 0.5); if (name === 'flash' && this.calm) power *= 0.4;
    const pool = this.pools[name]; const e = pool.find((o) => !o.mesh.visible) || pool.reduce((a, b) => (a.t / a.life > b.t / b.life ? a : b)); e.mesh.visible = true; e.t = 0; e.life = life; e.size = size; e.sy = sy ?? size; e.sz = sz ?? size; e.grow = grow; e.up = up; e.dead = false; e.mesh.position.copy(pos); e.mesh.rotation.set(0, rot, 0); e.u.uC.value.set(...color); e.u.uP.value = power; e.u.uSeed.value = Math.random(); e.u.k.value = 0; if (name === 'crack') this.craters?.add(pos, size, color); this.place(e, 0); if (!this.live.includes(e)) this.live.push(e); if (name === 'shock' || name === 'ring') this.mist?.burst(e); return e;
  }
  place(e, k) { const g = e.grow ? lerp(e.grow[0], e.grow[1], 1 - (1 - k) ** (e.grow[2] || 3)) : 1; e.mesh.scale.set(e.size * g, e.sy * (e.name === 'pillar' || e.name === 'wall' || e.name === 'crown' ? 1 : g), e.sz * g); }
  kill(e) { e.mesh.visible = false; e.dead = true; const i = this.live.indexOf(e); if (i >= 0) this.live.splice(i, 1); }
  light(pos, color, power, life, range = 26) { const s = this.lights.reduce((a, b) => (a.p * (1 - a.t / a.life) < b.p * (1 - b.t / b.life) ? a : b)); s.l.position.copy(pos); s.l.color.setRGB(...color); s.p = power; s.life = life; s.t = 0; s.l.distance = range; s.by = null; return s; }
  update(dt, cam) {
    if (cam) this.eye = cam.position;
    for (let i = this.live.length - 1; i >= 0; i--) { const e = this.live[i]; e.t += dt; const k = e.t / e.life; if (k >= 1) { this.kill(e); continue; } e.u.k.value = k; this.place(e, k); e.up?.(e, k, dt); }
    for (const s of this.lights) { s.t += dt; const k = clamp(1 - s.t / s.life); s.l.intensity = s.p * k * k; }
    let best = null, bd = 1e9; for (const f of this.world.fires) { const d = f.pos.distanceToSquared(shared.uPlayer.value); if (d < bd) { bd = d; best = f; } } if (best) { const t = shared.uTime.value; if (this.fl !== best) { this.flk = 0; this.fl = best; } this.flk = Math.min(1, (this.flk || 0) + dt * 2); this.fireLight.position.copy(best.pos).y += 0.7 * best.s; this.fireLight.intensity = 36 * best.s * this.flk * (0.8 + 0.14 * Math.sin(t * 11) + 0.1 * Math.sin(t * 23.7)); }
    this.strikes.update(dt); this.debris.update(dt); this.add.flush(); this.smoke.flush();
  }
  // stones knocked loose: see debris.js
  rocks(p, n, o) { this.debris.toss(p, Math.max(1, Math.round(n * this.k)), o); }
  heave(p, r, n, o) { this.debris.heave(p, r, Math.max(3, Math.round(n * this.k)), o); }
  clear() { this.strikes.clear(); this.debris.clear(); [...this.live].forEach((e) => this.kill(e)); this.add.clear(); this.smoke.clear(); this.sw.visible = false; this.lights.forEach((s) => { s.p = 0; s.l.intensity = 0; }); }

  // ---- recipes ----
  burst(p, n, c, { speed = 6, up = 0.3, life = 0.6, size = 0.07, grav = -9, drag = 1.5, stretch = 0.035, dir = null, spread = 1, turb = 0, power = 3, r = 0, heat = 0 } = {}) {
    n = Math.ceil(n * this.k); for (let i = 0; i < n; i++) { V.set(rand(-1, 1), rand(-1, 1) + up, rand(-1, 1)).normalize().multiplyScalar(spread); if (dir) V.add(dir).normalize(); V.multiplyScalar(speed * rand(0.25, 1.15)); W.set(rand(-r, r), rand(-r, r) * 0.6, rand(-r, r)).add(p); this.add.emit(W, V, life * rand(0.5, 1.3), size * rand(0.5, 1.4), -0.4, drag, grav, c, power * rand(0.5, 1.2), stretch, turb, heat); }
  }
  dust(p, n, { speed = 2.5, size = 1.1, life = 1.3, c = [0.17, 0.15, 0.14], a = 0.55, up = 0.35, r = 0.3, ring = false, glow = 0 } = {}) { const floor = this.world.height(p.x, p.z) + 0.02; n = Math.ceil(n * this.k); for (let i = 0; i < n; i++) { const t = rand(TAU); V.set(Math.cos(t), rand(0, up), Math.sin(t)).multiplyScalar(speed * (ring ? rand(0.8, 1.1) : rand(0.2, 1))); W.copy(p).add({ x: Math.cos(t) * r * rand(), y: rand(0.05, 0.4), z: Math.sin(t) * r * rand() }); this.smoke.emit(W, V, life * rand(0.6, 1.3), size * rand(0.6, 1.3), 1.6, 2.2, 0.25, c, a, 0, glow, floor); } }
  // The smoke that climbs out of a fire, lit from below while the fire lasts.
  column(p, size, n, c, glow = 0.8) { const floor = this.world.height(p.x, p.z) + 0.02; n = Math.ceil(n * this.k); for (let i = 0; i < n; i++) { const t = rand(TAU), r = size * 0.3 * rand(); W.set(p.x + Math.cos(t) * r, p.y + rand(0.3, 0.9) * size * 0.4, p.z + Math.sin(t) * r); V.set(Math.cos(t) * 0.5, rand(1.2, 2.6) * Math.sqrt(size), Math.sin(t) * 0.5); this.smoke.emit(W, V, rand(1.5, 2.6), size * rand(0.45, 0.85), 1.7, 1.4, 0.15, c, 0.95, 0, glow, floor); } }
  // A blade bites: a cut along the stroke, and sparks thrown the way the steel was going.
  impact(p, dir, c, big = 1, along = null) {
    this.fx('flash', p, { size: 0.62 * big, life: 0.09 + 0.03 * big, color: c, power: 1.5 }); const go = along ? along.clone().multiplyScalar(0.8).add(dir).setY((along.y + dir.y) * 0.6 + 0.25).normalize() : dir; if (along) this.strikes.cut(p, along, big);
    this.burst(p, 26 * big, HOT, { speed: 10 + 5 * big, dir: go, spread: 0.55, life: 0.55, size: 0.05, stretch: 0.045, drag: 2.2, grav: -14, power: 4.5, heat: 1 }); this.burst(p, 10 * big, HOT, { speed: 4, life: 0.8, size: 0.06, grav: -6, power: 6, heat: 1 }); this.dust(p, 2 * big, { speed: 1.2, size: 0.5, life: 0.6, c: [0.03, 0.022, 0.024], a: 0.6, r: 0.1 }); this.light(p, [1, 0.36, 0.1], 18 * big, 0.18, 6);
  }
  // What the edge of a cutting blade throws off: embers along the swing, a little dark smoke, and a light that rides the tip.
  edge(who, tip, from, moved, dt, boost = 1) {
    if (moved < 1e-3) return; V.subVectors(tip, from); const out = W.set(tip.x - who.pos.x, 0, tip.z - who.pos.z).normalize(), ox = out.x, oz = out.z, vx = V.x / moved, vy = V.y / moved, vz = V.z / moved; who.shed = (who.shed || 0) + moved * 7 * boost * this.k;
    while (who.shed >= 1) { who.shed--; const f = rand(), s = rand(1.5, 5.5); W.set(tip.x - V.x, tip.y - V.y, tip.z - V.z).lerp(tip, f); const x = V.x, y = V.y, z = V.z; V.set(vx * s + ox * rand(0.3, 2) + rand(-0.5, 0.5), vy * s + rand(0.2, 1.8), vz * s + oz * rand(0.3, 2) + rand(-0.5, 0.5)); this.add.emit(W, V, rand(0.35, 0.95), rand(0.045, 0.085), -0.4, 1.3, -3.5, HOT, 8 * boost, 0.035, 0.12, 1); if (((who.puff = (who.puff || 0) + 1) % 3) === 0) { V.multiplyScalar(0.25); this.smoke.emit(W, V, rand(0.5, 0.95), rand(0.3, 0.55), 1.4, 1.8, 0.3, VOID, 0.5); } V.set(x, y, z); }
    let l = who.edgeLight; if (!l || l.by !== who) { l = who.edgeLight = this.light(tip, [1, 0.3, 0.07], 13 * boost, 0.22, 6); l.by = who; } l.l.position.copy(tip); l.t = 0; l.life = 0.16;
  }
  explode(p, size, c, { smoke = [0.085, 0.07, 0.074], power = 1.6 } = {}) {
    smoke = smoke.map((v) => Math.max(v, 0.055)); const y = this.world.height(p.x, p.z), low = p.y - y < size * 0.6, warm = [c[0], c[1] * 0.75, c[2] * 0.6]; const g = new V3(p.x, y + 0.12, p.z); // on the ground it throws up tongues of fire, in the air it is a ball
    if (low) this.plume(g, size * 0.8, 4, power, 0.6, c); else this.fx('blast', this.behind(p, size), { size: size * 1.25, life: 0.7, color: c, power, grow: [0.3, 1, 4] }); this.fx('flash', this.behind(p, size), { size: size * 1.1, life: 0.2, color: c, power: 1.4 });
    if (low) this.rocks(g, 5 * Math.sqrt(size), { speed: 4.5 + size * 0.9, size: 0.11 + size * 0.028, r: size * 0.35 });
    if (low || size > 3) { this.fx('shock', g, { size: size * 1.9, life: 0.6, color: warm, power: 1.4, grow: [0.1, 1, 3] }); this.fx('crack', g.setY(y + 0.09), { size: size * 1.25, life: 5, color: warm, power: 2.6 }); }
    this.burst(p, 46 * Math.sqrt(size), HOT, { speed: size * 3.6 + 3, life: 1.0, size: 0.075, grav: -8, power: 7, stretch: 0.035, up: 0.6, heat: 1 }); this.dust(g, 16 * Math.sqrt(size), { speed: size * 2.4, size: size * 0.6, life: 1.7, c: smoke, a: 0.75, r: size * 0.4, glow: 0.5 }); if (low) this.column(g, size, 11 * Math.sqrt(size), smoke, 1.1); this.light(W.copy(p).setY(p.y + 1), warm, 55 * Math.min(size, 7), 0.45, 12 + size * 3);
  }
  // A burst on the knight opens at his back: he stands out against it instead of vanishing in it.
  behind(p, size) { const k = shared.uPlayer.value, c = this.eye; if (!c || Math.hypot(p.x - k.x, p.y - k.y - 1, p.z - k.z) > size * 0.8 + 0.7) return p; const o = new V3(k.x - c.x, 0, k.z - c.z).normalize(); return new V3(k.x, p.y, k.z).addScaledVector(o, 1.1); }
  // A stand of flames round a point, the tallest in the middle.
  plume(p, size, n = 3, power = 1, life = 0.6, color = [1, 0.5, 0.2]) { for (let i = 0; i < n; i++) { const a = rand(TAU), r = i ? size * rand(0.35, 0.75) : 0, s = size * (i ? rand(0.4, 0.65) : 0.8); this.fx('flame', W.set(p.x + Math.cos(a) * r, p.y - 0.05, p.z + Math.sin(a) * r), { size: s, sy: s * rand(1.7, 2.3), life: life * rand(0.85, 1.25), color, power, grow: [0.5, 1] }); } }
  setSwords(list, fade) { this.sw.visible = list.length > 0; this.sw.count = Math.min(list.length, this.maxSw); for (let i = 0; i < this.sw.count; i++) { this.sw.setMatrixAt(i, list[i].m); this.swF.array[i] = list[i].f ?? fade; } this.sw.instanceMatrix.needsUpdate = true; this.swF.needsUpdate = true; }
}
