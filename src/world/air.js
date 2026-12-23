// The air of the dead kingdom: fires, mist, falling ash, blown dust, and the light that comes down through the torn vault.
// Everything is one instanced draw per kind and moves on the GPU. Only the dust rolls are steered from here.
import * as THREE from 'three';
import { shared, SUN_DIR } from '../gfx/materials.js';
import { RAMP } from '../gfx/godfire.js';
import { rng, clamp, damp, TAU } from '../core/utils.js';
import { ARENA, CRYPT, inCrypt } from './terrain.js';

const V3 = THREE.Vector3, U = (value) => ({ value }), PRE = { side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
const NOISE = 'uniform sampler2D uNoise; float N(vec2 p){ return texture2D(uNoise,p).r; }\n', SUN = `vec3(${SUN_DIR.toArray().map((v) => v.toFixed(4)).join()})`;
// uW: how far the wind has carried things (x), how far they have fallen (y), the gust now (z). uIn: 1 while the eye is in the crypt.
const air = { uW: U(new V3()), uIn: U(0), uStir: U(0) };
// A fire that flares and gutters, each in its own time.
const FLICK = 'float flick(float s){ return .82+.12*sin(uTime*9.+s*7.)+.10*sin(uTime*21.7+s*13.)*sin(uTime*3.1+s); }\n';

function quads(n, attrs, geo = new THREE.PlaneGeometry(1, 1)) { const g = new THREE.InstancedBufferGeometry(); g.index = geo.index; g.setAttribute('position', geo.attributes.position); g.setAttribute('uv', geo.attributes.uv); for (const [k, a, size] of attrs) g.setAttribute(k, new THREE.InstancedBufferAttribute(a, size)); g.instanceCount = n; return g; }

export class Air {
  constructor(W) { this.W = W; this.R = rng(8); this.gust = 0; this.t = 0; this.last = new V3(); this.fires(); this.mist(); this.ash(); this.dust(); this.shaft(); }
  put(g, mat, order, Type = THREE.Mesh) { const m = new Type(g, mat); m.frustumCulled = false; m.renderOrder = order; this.W.group.add(m); return m; }
  mat(uniforms, vertexShader, fragmentShader, o = PRE) { return new THREE.ShaderMaterial({ ...o, uniforms: { uTime: shared.uTime, uNoise: shared.uNoise, uCrimson: shared.uCrimson, ...air, ...uniforms }, vertexShader: 'uniform float uTime,uIn,uStir; uniform vec3 uW;\n' + FLICK + vertexShader, fragmentShader: 'uniform float uTime,uIn,uCrimson; uniform vec3 uW;\n' + NOISE + fragmentShader }); }

  fires() {
    const F = this.W.fires, n = F.length, o = new Float32Array(n * 4); F.forEach((f, i) => o.set([f.pos.x, f.pos.y, f.pos.z, f.s], i * 4));
    const each = (k, w = 2) => { const a = new Float32Array(n * k * 4), b = new Float32Array(n * k * w); for (let i = 0; i < n * k; i++) { a.set(o.subarray((i % n) * 4, (i % n) * 4 + 4), i * 4); for (let j = 0; j < w; j++) b[i * w + j] = j ? this.R() : (Math.floor(i / n) + this.R() * 0.7) / k; } return [['o', a, 4], ['s', b, w]]; };
    const tint = 'vec3 T(vec3 c){ return mix(c,vec3(c.r,c.g*.25,c.b*.3),uCrimson*.75); }\n', soft = { ...PRE, blending: THREE.AdditiveBlending };
    // glow hung in the haze round every fire
    this.put(quads(n, [['o', o, 4]]), this.mat({}, 'attribute vec4 o; varying vec2 vP; varying float vF; void main(){ vP=position.xy*2.; vF=flick(o.x+o.z); vec4 mv=viewMatrix*vec4(o.xyz+vec3(0.,.75*o.w,0.),1.); mv.xy+=position.xy*7.5*o.w; vF*=smoothstep(.8,5.,-mv.z); mv.xyz*=1.-min(.9*o.w/max(-mv.z,1.),.5); gl_Position=projectionMatrix*mv; }',
      tint + 'varying vec2 vP; varying float vF; void main(){ float r=length(vP); float g=exp(-r*r*7.)*.16+exp(-r*r*34.)*.20; gl_FragColor=vec4(T(vec3(1.,.40,.12))*g*smoothstep(1.,.75,r)*vF,1.); }', soft), 6);
    // smoke that leans with the wind and dies out above
    const ks = this.W.density < 0.5 ? 3 : 5;
    this.put(quads(n * ks, each(ks)), this.mat({}, 'attribute vec4 o; attribute vec2 s; varying vec2 vUv,vS; varying float vK,vF; void main(){ float k=fract(uTime*.16+s.x+o.x*.37); vK=k; vF=flick(o.x+o.z); vS=vec2(s.y*9.,o.x); vUv=uv; vec3 c=o.xyz+vec3(0.,1.0+k*3.6,0.)*o.w; c.xz+=vec2(1.,.35)*k*k*(.7+1.6*uW.z)*o.w; vec4 mv=viewMatrix*vec4(c,1.); float a=s.y*6.+k*1.3; mv.xy+=mat2(cos(a),sin(a),-sin(a),cos(a))*position.xy*(.55+2.1*k)*o.w; gl_Position=projectionMatrix*mv; }',
      tint + 'varying vec2 vUv,vS; varying float vK,vF; void main(){ vec2 p=vUv-.5; float n=N(vUv*.4+vS)*.6+N(vUv*.9+vS.yx-vK*.2)*.4; float a=smoothstep(.5,.12,length(p)+(.5-n)*.5)*smoothstep(.3,.62,n)*smoothstep(0.,.14,vK)*pow(1.-vK,1.4)*.42; gl_FragColor=vec4((vec3(.030,.027,.029)+T(vec3(.55,.17,.04))*pow(1.-vK,5.)*vF)*a,a); }'), 6);
    // the flame: tongues climbing through each other, white at the bed, red where they tear off
    const fq = new THREE.PlaneGeometry(2, 1).translate(0, 0.5, 0);
    this.put(quads(n, [['o', o, 4]], fq), this.mat({ uC: U(new V3(1, 0.4, 0.1)) }, 'attribute vec4 o; varying vec2 p; varying float vS,vF,vL; void main(){ p=vec2(position.x,position.y); vS=fract(o.x*.137+o.z*.071); vF=flick(o.x+o.z); vec3 r=normalize(vec3(viewMatrix[0][0],0.,viewMatrix[2][0])); vL=dot(r.xz,vec2(1.,.35))*(.10+.34*uW.z); vec3 w=o.xyz+(r*position.x*.95+vec3(0.,1.,0.)*(position.y*2.5-.06))*o.w; gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }',
      tint + 'uniform vec3 uC;\n' + RAMP + /* glsl */`varying vec2 p; varying float vS,vF,vL; void main(){ float y=p.y,t=uTime; float n=N(vec2(p.x*.16+vS,y*.34-t*.42)), n2=N(vec2(p.x*.42+vS*3.,y*.80-t*.95)), n3=N(vec2(p.x*.9-vS*5.,y*1.5-t*1.7));
        float x=p.x-vL*y*y*1.6+(n-.5)*1.5*y+(n2-.5)*.55*y; float w=.46*pow(max(1.-y,0.),.55)*smoothstep(-.10,.16,y)+.02; float side=1.-abs(x)/w; float tear=(n2*.6+n3*.4-.5);
        float heat=side*1.05+tear*(.5+2.6*y)-y*1.15*(1.5-.5*vF)+.12; float f=smoothstep(.0,.16,heat)*smoothstep(1.,.86,y)*smoothstep(1.,.8,abs(p.x)); vec3 c=FR(clamp(heat*1.15+.12,0.,1.)); float bed=smoothstep(.13,.0,y)*smoothstep(.5,.1,abs(p.x));
        c+=vec3(1.6,.55,.12)*bed*(.4+n3)*f; gl_FragColor=vec4(T(c)*f*1.05*vF,f*.55); }`), 7);
    // sparks: they leave fast, wander, cool and go out
    const kp = this.W.density < 0.5 ? 7 : 14;
    this.put(quads(n * kp, each(kp, 3)), this.mat({}, 'attribute vec4 o; attribute vec3 s; varying float vK; varying vec2 vP; void main(){ float k=fract(uTime*(.28+.3*s.y)+s.x+o.z*.31); vK=k; float a=s.z*40.; vec3 c=o.xyz+vec3(cos(a),0.,sin(a))*(.12+.30*k)*o.w; c.y+=(.35+2.9*(1.-pow(1.-k,1.7))*(.5+s.y))*o.w; c+=vec3(sin(uTime*3.+a),0.,cos(uTime*2.6+a*2.))*.20*k*o.w; c.xz+=vec2(1.,.35)*k*k*(.4+1.8*uW.z)*o.w; vec4 mv=viewMatrix*vec4(c,1.); vP=position.xy*2.; float z=max(.026*(1.-k*.6),-mv.z*.0011); mv.xy+=position.xy*vec2(1.,1.+1.6*(1.-k))*z*2.; gl_Position=projectionMatrix*mv; }',
      tint + 'varying float vK; varying vec2 vP; void main(){ float a=smoothstep(1.,.2,length(vP)); vec3 c=mix(vec3(5.,2.6,1.),vec3(2.2,.35,.05),smoothstep(.0,.55,vK)); gl_FragColor=vec4(T(c)*a*smoothstep(1.,.6,vK)*smoothstep(0.,.05,vK),1.); }', soft), 8);
  }

  // Mist lies thin in front of the knight: r is the ray from the lens to this scrap of mist. What drifts behind him stays.
  clear(least) { return `{ vec3 k=uPlayer+vec3(0.,.75,0.)-cameraPosition; float t=dot(k,vR)/dot(vR,vR); vec3 off=k-vR*t; off.y*=.8; a*=mix(1.,mix(${least},1.,smoothstep(.7,3.2,length(off))),smoothstep(.95,1.1,t)); }`; }
  // Banks of mist: great slow ones far off, and low ones that creep between the swords.
  mist() {
    const W = this.W, R = this.R, far = W.density < 0.5 ? 18 : 40, low = W.density < 0.5 ? 16 : 44, n = far + low, o = new Float32Array(n * 4), s = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const creep = i >= far, deep = !creep && i < far * 0.3; let x, z, c = 0; do { x = R.range(-75, 75); z = deep ? R.range(102, 140) : R.range(creep ? -100 : -118, 200); } while (c++ < 40 && !deep && (inCrypt(x, z, creep ? 9 : 4) || (creep && Math.hypot(x - ARENA.x, z - ARENA.z) < ARENA.r + 8))); // no veil over the duel
      const y = deep ? -16 : Math.max(W.terrain.base(x, z), -2), h = creep ? R.range(2, 3.4) : deep ? R.range(12, 20) : R.range(6, 10); o.set([x, y, z, R() * 10], i * 4); s.set([creep ? R.range(11, 20) : R.range(26, 50), h, creep ? 1 : 0, deep ? 0.55 : creep ? 0.42 : 0.3], i * 4);
    }
    this.fogMat = W.fogMat = this.mat({ uPlayer: shared.uPlayer, uC: U(new THREE.Color(0.16, 0.13, 0.125)) }, 'attribute vec4 o,s; varying vec2 vUv; varying float vA,vS,vY,vC; varying vec3 vR; void main(){ vUv=uv; vS=o.w; vC=s.z; vec3 c=o.xyz; c.x+=sin(uTime*.03+o.w)*9.; c.y+=s.y*s.w; vec4 mv=viewMatrix*vec4(c,1.); float d=-mv.z; mv.xy+=position.xy*s.xy; vec3 w=(inverse(viewMatrix)*mv).xyz; vY=(w.y-o.y)/s.y; vR=w-cameraPosition; vA=mix(smoothstep(9.,24.,d)*smoothstep(170.,90.,d),smoothstep(4.,11.,d)*smoothstep(75.,45.,d),s.z)*(1.-.9*uIn); gl_Position=projectionMatrix*mv; }',
      `varying vec2 vUv; varying float vA,vS,vY,vC; varying vec3 vR; uniform vec3 uC,uPlayer; void main(){ if(vA<.004) discard; vec2 p=vUv-.5; float drift=uW.x*.012; vec2 q=vUv*mix(vec2(.45,.20),vec2(.62,.16),vC)+vec2(vS-drift*.5,vS*.37); float w=N(q*.7+uTime*.004)-.5; float n=N(q+w*.10), n2=N(q*2.1+vec2(-drift,uTime*.007)+w*.2); float d=n*.62+n2*.38;
        float a=smoothstep(.5,.10,length(p))*smoothstep(.34,.66,d+.10*(1.-vY))*smoothstep(-.02,.30,vY)*vA*.62*smoothstep(${ARENA.r - 1}.,${ARENA.r + 9}.,length(vR.xz+cameraPosition.xz-vec2(${ARENA.x.toFixed(1)},${ARENA.z.toFixed(1)}))); // never over the duel
        ${this.clear('.12')}
         float sun=pow(max(dot(normalize(vR),${SUN}),0.),6.); float lit=smoothstep(.35,.7,n2+(vUv.y-.5)*.5); vec3 c=uC*(.72+.62*lit)+uC*vec3(1.9,1.25,.85)*sun*(.35+.9*lit); gl_FragColor=vec4(c*a,a); }`);
    this.put(quads(n, [['o', o, 4], ['s', s, 4]]), this.fogMat, 5);
  }

  // Ash that tumbles, catches the light and parts round whoever walks through it. Some of it still burns.
  ash() {
    const n = (1000 + 1900 * this.W.density) | 0, p = new Float32Array(n * 3).map(Math.random), s = new Float32Array(n * 2).map(Math.random), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('s', new THREE.BufferAttribute(s, 2));
    this.W.ashMat = this.mat({ uPx: U(900), uPlayer: shared.uPlayer }, /* glsl */`attribute vec2 s; uniform float uPx; uniform vec3 uPlayer; varying vec4 vC; varying float vR,vT; const vec3 B=vec3(40.,18.,40.);
      void main(){ vec3 q=position*B; float em=step(.88,s.x); q+=vec3(uW.x*(.9+s.y),uW.y*(.35+s.x*.4)*mix(-1.,1.5,em),uW.x*(.30-s.x*.45)); float a=uTime*(.7+s.y)+s.x*40.; q+=vec3(sin(a),sin(uTime*.5+s.y*30.)*.5,cos(a*.8+s.y*50.))*.6*(1.-.5*uIn);
        vec3 c=cameraPosition; q=mod(q-c+B*.5,B)-B*.5+c; vec3 e=q-uPlayer-vec3(0.,1.,0.); float l=length(e*vec3(1.,.6,1.)); q+=e/max(l,.2)*exp(-l*l*.55)*uStir;
        vec4 mv=viewMatrix*vec4(q,1.); float d=-mv.z; gl_Position=projectionMatrix*mv; float hot=.5+.5*sin(uTime*(3.+4.*s.y)+s.y*60.); gl_PointSize=clamp(uPx*(.022+.030*s.y*s.y)*mix(1.,.62,em)/max(d,.3),1.4,9.);
        float f=smoothstep(.5,2.4,d)*smoothstep(20.,11.,d), sun=pow(max(dot(normalize(q-c),${SUN}),0.),4.); float turn=abs(sin(a*1.7)); vT=mix(1.+3.2*(1.-turn),1.,em); vec3 grey=mix(vec3(.36,.335,.32)*(.55+.75*turn)+vec3(.8,.46,.24)*sun*.7,vec3(.62,.40,.20),uIn);
        vC=mix(vec4(grey,f*.85*mix(1.,.45,uIn)),vec4(mix(vec3(1.5,.16,.02),vec3(4.6,1.6,.42),hot),f*(1.-.6*uIn)),em); vR=s.x*6.+sin(a)*1.2; }`,
      'varying vec4 vC; varying float vR,vT; void main(){ vec2 p=gl_PointCoord-.5; float c=cos(vR),s=sin(vR); p=mat2(c,-s,s,c)*p; p.y*=vT; float a=smoothstep(.5,.22,length(p)+(N(gl_PointCoord*.16+vR)-.5)*.75)*vC.a; if(a<.02) discard; gl_FragColor=vec4(vC.rgb*a,a); }');
    this.put(g, this.W.ashMat, 8, THREE.Points);
  }

  // Dust the gusts drive along the ground, in long rolls near the player.
  dust() {
    const n = this.nd = this.W.density < 0.5 ? 5 : 11; this.rolls = [...Array(n)].map(() => ({ t: 1, life: 1, p: new V3(), l: 8, h: 1, v: 0 })); this.dg = quads(n, [['o', new Float32Array(n * 4), 4], ['s', new Float32Array(n * 4), 4], ['e', new Float32Array(n * 2), 2]], new THREE.PlaneGeometry(1, 1, 8, 1)); for (const k of ['o', 's', 'e']) this.dg.attributes[k].setUsage(THREE.DynamicDrawUsage);
    this.dustMesh = this.put(this.dg, this.mat({ uPlayer: shared.uPlayer, uC: this.fogMat.uniforms.uC }, 'attribute vec4 o,s; attribute vec2 e; varying vec2 vUv; varying float vA,vS; varying vec3 vR; void main(){ vUv=uv; vS=s.z; vec3 w=vec3(.944,0.,.330), c=o.xyz+w*position.x*s.x; float q=position.x*2.; c.y+=(e.y-e.x)*.5*q+(e.x+e.y)*.5*q*q; /* the foot follows the lie of the land at both ends */ vec3 v=cameraPosition-c; vec3 up=normalize(vec3(0.,1.,0.)+.55*normalize(vec3(-v.x,0.,-v.z)+1e-3)); c+=up*(position.y+.44)*s.y; vR=c-cameraPosition; float d=length(vR); vA=s.w*smoothstep(2.5,8.,d)*smoothstep(34.,20.,d)*smoothstep(.35,.8,length(cross(w,vR/d))); /* never seen edge-on down the wind */ gl_Position=projectionMatrix*viewMatrix*vec4(c,1.); }',
      `varying vec2 vUv; varying float vA,vS; varying vec3 vR; uniform vec3 uC,uPlayer; void main(){ if(vA<.004) discard; vec2 e=vUv*2.-1.; float n=N(vec2(vUv.x*.50-uTime*.16+vS,vUv.y*.16+vS*3.)), n2=N(vec2(vUv.x*1.3-uTime*.42+vS,vUv.y*.42+vS*7.)); float y=vUv.y+(n-.5)*.5; float a=smoothstep(1.,0.,abs(e.x))*smoothstep(.05,.42,vUv.y)*smoothstep(1.,.25,y)*smoothstep(.34,.62,n*.5+n2*.55)*vA; ${this.clear('.25')} float sun=pow(max(dot(normalize(vR),${SUN}),0.),3.); gl_FragColor=vec4(uC*(vec3(1.75,1.5,1.3)+vec3(4.6,3.0,1.9)*sun)*a,a); }`), 5);
  }
  steer(dt, P) {
    const { o, s, e } = this.dg.attributes, H = (r, k) => this.W.height(r.p.x + 0.472 * r.l * k, r.p.z + 0.165 * r.l * k) - r.p.y; this.wait = (this.wait || 0) - dt;
    this.rolls.forEach((r, i) => {
      r.t += dt; const k = r.t / r.life; r.p.x += dt * 0.944 * r.v; r.p.z += dt * 0.33 * r.v; if (k < 1) r.p.y = damp(r.p.y, this.W.height(r.p.x, r.p.z), 6, dt);
      else if (this.gust > 0.35 && this.wait <= 0) { this.wait = 0.22; const a = Math.random() * TAU, d = 3 + Math.random() * 15, x = P.x + Math.cos(a) * d - 4, z = P.z + Math.sin(a) * d, y = this.W.height(x, z); if (Math.abs(y - P.y) < 2.5 && !inCrypt(x, z, 4) && Math.hypot(x - ARENA.x, z - ARENA.z) > ARENA.r + 6 && z > -100 && Math.abs(this.W.height(x + 2, z) - this.W.height(x - 2, z)) < 1.6) { r.t = 0; r.life = 1.8 + Math.random() * 1.6; r.v = 3 + 4 * this.gust; r.l = 4 + Math.random() * 5; r.h = 0.9 + Math.random() * 1.3; r.p.set(x, y, z); r.s = Math.random() * 9; } }
      o.setXYZW(i, r.p.x, r.p.y, r.p.z, 0); if (k < 1) e.setXY(i, clamp(H(r, -1), -1.5, 1.5), clamp(H(r, 1), -1.5, 1.5)); s.setXYZW(i, r.l, r.h, r.s || 0, k < 1 ? Math.sin(k * Math.PI) * 0.85 : 0);
    }); o.needsUpdate = s.needsUpdate = e.needsUpdate = true;
  }

  // Sunlight falling through the broken bay of the crypt, with the dust turning in it.
  shaft() {
    const n = this.W.density < 0.5 ? 3 : 6, C = CRYPT, o = new Float32Array(n * 4), s = new Float32Array(n * 4), L = SUN_DIR.clone().negate();
    for (let i = 0; i < n; i++) { const x = C.x - 7.5 + ((i + 0.5) / n) * 14 + this.R.range(-0.8, 0.8), z = C.z - 1.6 + this.R.range(-0.8, 1.2), y = Math.min(this.W.ceiling(x, z), 8) - 0.4, len = Math.min((C.z + C.hz - 0.2 - z) / L.z, (y - C.y) / -L.y); o.set([x, y, z, len], i * 4); s.set([this.R.range(0.45, 1.25), this.R() * 9, this.R.range(0.6, 1), 0], i * 4); }
    this.shaftMesh = this.put(quads(n, [['o', o, 4], ['s', s, 4]], new THREE.PlaneGeometry(2, 1).translate(0, 0.5, 0)), this.mat({}, `attribute vec4 o,s; varying vec2 vUv; varying float vS,vA,vL; void main(){ vUv=uv; vS=s.y; vL=o.w; vec3 l=-${SUN}, c=o.xyz+l*(position.y*o.w); vec3 v=c-cameraPosition; vec3 sd=normalize(cross(l,v)); c+=sd*position.x*s.x*(1.+.25*position.y); vA=s.z*smoothstep(.8,4.,length(v))*smoothstep(.4,2.6,length(cross(l,v))); // a beam seen end-on must not fill the eye
         gl_Position=projectionMatrix*viewMatrix*vec4(c,1.); }`,
      'varying vec2 vUv; varying float vS,vA,vL; void main(){ float x=abs(vUv.x*2.-1.), y=vUv.y*vL; float n=N(vec2(vUv.x*.22+vS,uTime*.006)), m=N(vec2(vUv.x*.35+vS-uTime*.004,y*.045+uTime*.010)); float a=smoothstep(1.,.15,x)*(.35+1.0*smoothstep(.35,.7,n))*(.5+.9*m)*smoothstep(.02,.34,vUv.y)*smoothstep(1.,.5,vUv.y); vec3 c=mix(vec3(1.,.58,.33),vec3(1.,.14,.09),uCrimson); gl_FragColor=vec4(c*a*a*vA*.13,1.); }', { ...PRE, blending: THREE.AdditiveBlending }), 7);
  }

  update(dt, cam, P) {
    this.t += dt; const t = this.t, w = 0.5 + 0.5 * Math.sin(t * 0.37 + 2 * Math.sin(t * 0.11)), under = Math.abs(cam.x - CRYPT.x) < CRYPT.hx + 0.5 && Math.abs(cam.z - CRYPT.z) < CRYPT.hz + 1 && cam.y < 9;
    air.uIn.value = damp(air.uIn.value, under ? 1 : 0, 2.5, dt); this.gust = w * w * (0.75 + 0.25 * Math.sin(t * 1.9)) * (1 - 0.85 * air.uIn.value); const u = air.uW.value; u.z = this.gust; u.x += dt * (0.6 + 3.2 * this.gust) * (1 - 0.8 * air.uIn.value); u.y += dt * (1 - 0.7 * air.uIn.value);
    if (dt > 0) { const v = this.last.distanceTo(P) / dt; this.last.copy(P); air.uStir.value = damp(air.uStir.value, v < 40 ? clamp(v / 7) * 0.9 : 0, 6, dt); }
    this.shaftMesh.visible = Math.hypot(cam.x - CRYPT.x, cam.z - CRYPT.z) < 45; this.dustMesh.visible = air.uIn.value < 0.9; this.steer(dt, P);
  }
}
