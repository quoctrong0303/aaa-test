import * as THREE from 'three';
import { shared, FOE } from './materials.js';
import { clamp, lerp, smooth } from '../core/utils.js';

const ARC = 1.7, ARC_END = 0.6; // radians of a turn that stay lit behind the blade, and how fast the rest goes out: a cut must never close into a ring
const V3 = THREE.Vector3, SUB = 4, STEP = 1 / 75, SMOKE = 1.7; // sub-steps per sample, seconds between samples, how much longer the smoke lives than the fire
const VERT = /* glsl */`attribute vec4 k; attribute vec3 n; varying vec4 vK; varying float vD,vR; varying vec3 vP; uniform float uOff,uSink;
  void main(){ vK=k; vR=n.x+n.y; vec4 m=viewMatrix*vec4(position+n*uOff-vec3(0.,uSink,0.),1.); vD=-m.z; vP=m.xyz; gl_Position=projectionMatrix*m; }`;
// k: age (0 new, 1 burnt out), r across the blade (0 root, 1 tip), metres behind the head, metres from where the cut began
const HEAD = FOE + /* glsl */`varying vec4 vK; varying float vD; varying vec3 vP; uniform vec3 uC; uniform float uP,uTime,uW,uLag,uSeed,uThin,uNear; uniform vec3 uE,uB,uH; uniform sampler2D uNoise; float N(vec2 p){ return texture2D(uNoise,p).r; }
  float hair(float x,float h,float aa){ return smoothstep(h+aa,h*.35,abs(x))*(h+.35*aa)/(h+aa); } // a line never thinner than a pixel: it dims instead of breaking into dots
  float groove(float s){ return .862+.03*(N(vec2(s*.13,.71))-.5); }                                // where the dark seam runs behind the cutting edge
`;
const FIRE = HEAD + /* glsl */`void main(){
  float age=vK.x, d=vK.z-uLag, px=fwidth(vK.y); if(age>=1.||d<0.) discard;
  float w=uW*(.16+.84*smoothstep(0.,.75,d))*smoothstep(0.,1.5,vK.w)*pow(1.-age,.45); // a needle at the head, a point where the cut began
  float v=1.-(1.-vK.y)/max(w,1e-3), steel=(1.-uThin)*smoothstep(.20,.0,d)*smoothstep(.30,.0,age)*smoothstep(0.,.5,vK.w)*smoothstep(.0,.25,vK.y); if(v<=0.&&steel<.01) discard; v=max(v,0.); // steel: the blade itself shines along its whole length while it cuts
  float s=vK.w+uSeed, aa=clamp(px/max(w,1e-3),.002,.6); vec2 q=vec2(s*.11-d*.03,v*1.25);
  float torn=smoothstep(.17,.42,N(q+vec2(-uTime*.55,uTime*.10))*N(q*vec2(2.3,1.9)+vec2(uTime*.8,-uTime*.2)+.37)*1.7);
  float burn=smoothstep(age*1.25-.22,age*1.25+.04,torn*.45+v*.45+.12);            // burns away from the inside and the tail
  float hot=1.-smoothstep(.0,.75,age), head=exp(-d*4.5)*smoothstep(.72,.97,v);
  vec3 gold=mix(uC,uE,.75), white=uH, deep=uC*uC, c; // red squared stays crimson after tone mapping
  if(uThin>.5){ burn*=smoothstep(.46,.66,N(vec2(s*.16+uW*9.,.31+uSeed))); c=deep*torn*.5+mix(gold,white*2.6,hot)*hair(v-.7,.10,aa)*(.5+.6*torn); }
  else {
    float fine=1.-smoothstep(.05,.16,aa), bend=v+.05*(N(vec2(s*.09,.23))-.5);     // threads follow the sweep, bent a little, and give way to plain fire when too small to draw
    float a1=smoothstep(.60,.74,N(vec2(s*.035-uTime*.9,bend*4.1+uSeed))), a2=smoothstep(.62,.72,N(vec2(s*.060+uTime*.35,bend*7.3-uSeed))); // two sets at different speeds
    float threads=mix(.35,max(a1,.8*a2),fine)*smoothstep(.12,.7,v), seam=groove(s), cutIn=smoothstep(.078+aa,.030,abs(v-seam))*(1.-smoothstep(.10,.30,aa));
    c=deep*(.05+.80*torn)*pow(v,1.5)*.58+mix(deep,uB,.6)*torn*torn*v*v*v*.42+mix(deep,uB*vec3(1.,1.5,1.),.75)*threads*(.25+.75*torn)*(.25+.75*hot)*1.05;
    float broken=smoothstep(.42,.60,N(vec2(s*.10-uTime*1.3,.57+uSeed)));           // the second glint skips along behind the edge
    c*=1.-.93*cutIn; c+=mix(gold*.9,white*1.5,hot)*hair(v-seam+.105,.008,aa)*broken*hot;
    c+=mix(gold*1.6,white*3.4,hot)*hair(v-.970,.015,aa)*(.65+.5*torn)+mix(uC,gold,.5)*smoothstep(.935,.97,v)*smoothstep(1.,.98,v)*.35;
  }
  c+=white*head*hot*1.25;
  c*=burn*step(.0001,v)*(1.-.78*onFoe(vP)); c+=mix(uE,white,.6)*steel*steel*(.35+.65*vK.y)*1.5;
  gl_FragColor=vec4(c*uP*(1.-age*age)*smoothstep(uNear,uNear*3.2,vD),1.); }`; // it thins out over the man it strikes, or nobody sees him struck
const DARK = HEAD + /* glsl */`void main(){
  float age=vK.x/${SMOKE.toFixed(2)}, d=vK.z; if(age>=1.) discard;
  float w=1.05*smoothstep(0.,1.1,d)*smoothstep(0.,1.3,vK.w); float v=1.-(1.-vK.y)/max(w,1e-3); if(v<=0.) discard;
  float s=vK.w+uSeed; float n=N(vec2(s*.16-uTime*.10,v*.42+uTime*.05))*.6+N(vec2(s*.42+.3,v*.9-uTime*.16))*.4;
  float a=smoothstep(.0,.30,v)*smoothstep(1.02,.72,v)*smoothstep(age*.62+.12,age*.62+.42,n+.10)*(1.-age);
  float f=clamp(1.-vK.x,0.,1.), wf=uW*(.16+.84*smoothstep(0.,.75,d))*smoothstep(0.,1.5,vK.w)*pow(f,.45), vf=1.-(1.-vK.y)/max(wf,1e-3); // the seam behind the edge is dark in front of a bright sky too
  a=max(a,smoothstep(.09,.035,abs(vf-groove(s)))*smoothstep(0.,.35,f)*step(.02,wf)*.9);
  gl_FragColor=vec4(uC,a*uP*smoothstep(uNear,uNear*3.2,vD)*(1.-.7*onFoe(vP))); if(gl_FragColor.a<.004) discard; }`;

const cr = (p0, p1, p2, p3, t, o) => { const t2 = t * t, t3 = t2 * t; for (const a of ['x', 'y', 'z']) o[a] = 0.5 * (2 * p1[a] + (p2[a] - p0[a]) * t + (2 * p0[a] - 5 * p1[a] + 4 * p2[a] - p3[a]) * t2 + (3 * p1[a] - p0[a] - 3 * p2[a] + p3[a]) * t3); return o; };
const A = new V3(), B = new V3(), T = new V3(), D = new V3(), N = new V3();

// The sheet of air a blade sweeps: a torn fire body with one white-hot edge, thin strokes beside it,
// and a dark smoke shadow underneath. It follows the real blade path and keeps burning after the blade has gone.
export class Trail {
  constructor(scene, { color = [1, 0.12, 0.08], life = 0.24, power = 1, strokes = false, width = 0.62, sag = 0.3, scale = 1, near = 0.8 * scale, soot = 0.93 / Math.sqrt(scale), edge = [1, 0.62, 0.22], body = [1, 0.22, 0.02], hot = [1, 0.88, 0.62] }) { // scale: size of the wielder, so a giant's cut keeps the same shape
    this.life = life; this.sag = sag * scale; this.scale = scale; this.n = Math.ceil((life * SMOKE) / STEP) + 4; this.s = []; this.sw = null; this.power = power;
    const V = this.n * SUB + 24; this.max = V; const g = (this.g = new THREE.BufferGeometry()), at = (name, k) => { const b = new THREE.BufferAttribute(new Float32Array(V * 2 * k), k).setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, b); return b; };
    this.pa = at('position', 3); this.ka = at('k', 4); this.na = at('n', 3); const idx = []; for (let i = 0; i < V - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } g.setIndex(idx); g.setDrawRange(0, 0);
    this.meshes = []; this.seed = { value: 0 }; this.gain = { value: power };
    const add = (fragmentShader, u, o) => { const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { uC: { value: new V3(...color) }, uE: { value: new V3(...edge) }, uB: { value: new V3(...body) }, uH: { value: new V3(...hot) }, uP: this.gain, uW: { value: width }, uLag: { value: 0 }, uOff: { value: 0 }, uSink: { value: 0 }, uSeed: this.seed, uThin: { value: 0 }, uNear: { value: near }, uNoise: shared.uNoise, uTime: shared.uTime, uAim: shared.uAim, ...u }, vertexShader: VERT, fragmentShader, transparent: true, depthWrite: false, side: THREE.DoubleSide, ...o })); m.frustumCulled = false; m.visible = false; scene.add(m); this.meshes.push(m); return m; };
    add(DARK, { uC: { value: new V3(0.0065, 0.003, 0.0045) }, uP: { value: soot }, uSink: { value: 0.025 } }, {}).renderOrder = 10;
    add(FIRE, {}, { blending: THREE.AdditiveBlending }).renderOrder = 13;
    if (strokes) for (const [off, lag, w] of [[0.07, 0.35, 0.16], [-0.09, 0.7, 0.12]]) add(FIRE, { uOff: { value: off * scale }, uLag: { value: lag }, uW: { value: w }, uThin: { value: 1 }, uP: (this.thin ||= { value: power * 0.4 }) }, { blending: THREE.AdditiveBlending }).renderOrder = 13;
  }
  // b, t: blade root and tip in the world. Returns the metres the tip moved, for effects that ride the edge.
  push(b, t, on, boost = 1) {
    const now = shared.uTime.value, S = this.s; let moved = 0;
    if (on) {
      if (!this.sw) { this.sw = { len: 0, ang: 0 }; this.seed.value = Math.random() * 7; this.gain.value = this.power * boost; if (this.thin) this.thin.value = this.power * boost * 0.4; }
      const h = S[0], own = h && h.sw === this.sw; moved = own ? h.t.distanceTo(t) : 0; this.sw.len += moved; if (own) this.sw.ang += D.subVectors(t, b).angleTo(N.subVectors(h.t, h.b));
      if (own && S[1]?.sw === this.sw && now - S[1].at < STEP) { h.b.copy(b); h.t.copy(t); h.at = now; h.len = this.sw.len; h.ang = this.sw.ang; } // above 75 fps, move the newest sample instead of adding one
      else { const e = S.length >= this.n ? S.pop() : { b: new V3(), t: new V3() }; e.b.copy(b); e.t.copy(t); e.at = now; e.sw = this.sw; e.len = this.sw.len; e.ang = this.sw.ang; S.unshift(e); }
    } else this.sw = null;
    while (S.length && now - S[S.length - 1].at > this.life * SMOKE) S.pop();
    this.build(now); return moved;
  }
  build(now) {
    const S = this.s, L = S.length, P = this.pa.array, K = this.ka.array, M = this.na.array; let j = 0;
    const put = (b, t, age, len, sw, tan) => { // the inner edge of a level cut sags, so it never collapses to a line seen edge-on
      const back = (sw.len - len) / this.scale; D.subVectors(t, b); const l = D.length() || 1; N.crossVectors(D, tan).normalize(); const sag = this.sag * smooth(0.1, 1.2, back) * (1 - Math.abs(D.y / l)) * (1 - Math.abs(tan.y)); let o = j * 6;
      P[o] = b.x; P[o + 1] = b.y - sag; P[o + 2] = b.z; P[o + 3] = t.x; P[o + 4] = t.y; P[o + 5] = t.z; M[o] = M[o + 3] = N.x; M[o + 1] = M[o + 4] = N.y; M[o + 2] = M[o + 5] = N.z;
      o = j * 8; K[o] = K[o + 4] = age; K[o + 1] = 0; K[o + 5] = 1; K[o + 2] = K[o + 6] = back; K[o + 3] = K[o + 7] = len / this.scale; j++;
    };
    for (let i = 0; i < L && j < this.max - 8; i++) {
      const b = S[i], d = S[i + 1], same = d && d.sw === b.sw; if (!same) { if (i && S[i - 1].sw === b.sw) { T.subVectors(S[i - 1].t, b.t).normalize(); put(b.b, b.t, (now - b.at) / this.life + Math.max(0, b.sw.ang - b.ang - ARC) / ARC_END, b.len, b.sw, T); if (d) put(b.b, b.t, 9, b.len, b.sw, T); } if (d && S[i + 2]?.sw === d.sw) { T.set(1, 0, 0); put(d.b, d.t, 9, d.len, d.sw, T); } continue; } // two cuts are never joined
      const a = i && S[i - 1].sw === b.sw ? S[i - 1] : b, e = S[i + 2]?.sw === b.sw ? S[i + 2] : d; T.subVectors(b.t, d.t).normalize();
      for (let s = 0; s < SUB; s++) { const t = s / SUB; cr(a.b, b.b, d.b, e.b, t, A); cr(a.t, b.t, d.t, e.t, t, B); put(A, B, (now - lerp(b.at, d.at, t)) / this.life + Math.max(0, b.sw.ang - lerp(b.ang, d.ang, t) - ARC) / ARC_END, lerp(b.len, d.len, t), b.sw, T); }
    }
    const on = j > SUB + 1; for (const m of this.meshes) m.visible = on; if (!on) return;
    this.g.setDrawRange(0, (j - 1) * 6); this.pa.needsUpdate = this.ka.needsUpdate = this.na.needsUpdate = true;
  }
  clear() { this.s.length = 0; this.sw = null; for (const m of this.meshes) m.visible = false; }
}

// The flying crescent of Blood Moon Slash, from its flight direction (+z). The leading edge stands higher than the tail, so it reads from behind.
export function crescent() { const n = 56, m = 10, p = [], uv = [], idx = []; for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) { const t = i / n, a = lerp(-1.3, 1.3, t), w = Math.sin(t * Math.PI) ** 0.8, v = j / m, r = (1 - (1 - v) * 0.62 * w) * (1 + 0.1 * w); p.push(Math.sin(a) * r, 0.2 * v * w - 0.07 + 0.03 * Math.sin(t * 13) * v, Math.cos(a) * r - 0.6 - (1 - v) * 0.4 * w); uv.push(t, v); if (i < n && j < m) { const k = i * (m + 1) + j; idx.push(k, k + 1, k + m + 1, k + 1, k + m + 2, k + m + 1); } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g; }
export const CRESCENT = /* glsl */`float e=clamp(vUv.y,0.,1.), tip=pow(max(sin(vUv.x*3.1416),0.),.7); vec2 q=vec2(vUv.x*.8+uSeed,e*1.1);
  float torn=smoothstep(.14,.48,N(q+vec2(0.,uTime*.7))*N(q*vec2(2.7,1.8)+vec2(uTime*.15,uTime*1.3))*1.7), comb=max(smoothstep(.58,.74,N(vec2(vUv.x*.16+uSeed-uTime*.5,e*4.1))),.8*smoothstep(.60,.72,N(vec2(vUv.x*.24-uSeed+uTime*.25,e*7.3))));
  float aa=clamp(fwidth(e),.002,.4), seam=.885+.02*(N(vec2(vUv.x*.6+uSeed,.71))-.5), cutIn=smoothstep(.055+aa,.012,abs(e-seam));
  float env=smoothstep(0.,.08,k)*(1.-smoothstep(.72,1.,k)), burn=smoothstep(k*.8-.25,k*.8+.05,torn*.5+e*.5);
  float rim=smoothstep(.016+aa,.006,abs(e-.965))*(.016+.35*aa)/(.016+aa)*1.5+.12*smoothstep(.92,.96,e)*smoothstep(1.,.985,e); float moon=step(uC.g,.2); vec3 gold=mix(uC,mix(vec3(1.,.62,.22),vec3(1.,.40,.36),moon),.75), fb=mix(vec3(1.,.22,.01),vec3(1.,.05,.045),moon); // crimson is the knight's, gold is the god's
  vec3 deep=uC*uC; vec3 c=deep*(.08+.92*torn)*pow(e,1.6)*.6+mix(deep,fb,.6)*torn*torn*e*e*.4+mix(deep,fb,.7)*comb*torn*e*.75; c*=1.-.9*cutIn; c+=mix(gold,mix(vec3(1.,.88,.62),vec3(1.,.84,.82),moon),.65)*rim*(.6+.6*torn)*3.2;
  float dark=smoothstep(.0,.25,e)*smoothstep(1.,.6,e)*smoothstep(.2,.55,N(q*.8+vec2(.4,uTime*.35))+e*.15)*.8; dark=max(dark,cutIn*.85);
  gl_FragColor=vec4(c*burn*tip*env*uP,dark*tip*env);`;
