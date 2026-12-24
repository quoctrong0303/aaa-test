import * as THREE from 'three';
import { fbm, smooth, lerp, clamp } from '../core/utils.js';
import { T, injectWorld, shared, SUN_DIR, CRATER, craterUniforms } from '../gfx/materials.js';

export const ARENA = { x: 0, z: -58, r: 40 };
export const CRYPT = { x: -62, z: -3, hx: 11, hz: 14, y: -1.8 }; // sunken hall behind the temple, reached by a ramp from the south
export const inCrypt = (x, z, pad = 2.5) => (Math.abs(x - CRYPT.x) < CRYPT.hx + pad && Math.abs(z - CRYPT.z) < CRYPT.hz + pad) || (Math.abs(x - CRYPT.x) < 5 && z > CRYPT.z && z < CRYPT.z + CRYPT.hz + 11);
export const BRIDGE = { x: 0, z0: 92, z1: 150, hw: 4.6 };
const X0 = -210, X1 = 210, Z0 = -250, Z1 = 250, NX = 210, NZ = 250;

const chasm = (x, z) => { const c = 121 + (fbm(x * 0.02, 5, 3) - 0.5) * 26 * smooth(8, 40, Math.abs(x)), w = 22 + (fbm(x * 0.05, 9, 2) - 0.5) * 8; return 1 - smooth(w - 5, w + 4, Math.abs(z - c)); };
function rawHeight(x, z) {
  const ax = Math.abs(x);
  let h = (fbm(x * 0.03, z * 0.03, 5) - 0.5) * 5 + (fbm(x * 0.13, z * 0.13, 3) - 0.5) * 0.9;
  // battle-scarred craters
  for (const [cx, cz, r, d] of [[18, 40, 9, 1.8], [-20, 66, 7, 1.3], [-9, 22, 6, 1], [34, 70, 8, 1.4]]) { const q = Math.hypot(x - cx, z - cz) / r; if (q < 1.6) h += q < 1 ? -d * (1 - q * q) : 0.5 * d * Math.sin(((q - 1) / 0.6) * Math.PI); }
  const da = Math.hypot(x - ARENA.x, z - ARENA.z), flatA = 1 - smooth(ARENA.r + 3, ARENA.r + 17, da);
  h = lerp(h, 0, flatA);
  const road = (1 - smooth(4, 11, Math.abs(x + Math.sin(z * 0.05) * 3 * smooth(75, 60, z) * smooth(-10, 5, z)))) * smooth(-150, -120, z); h = lerp(h, 0, road * 0.88);
  const temple = 1 - smooth(16, 24, Math.max(Math.abs(x + 56), Math.abs(z - 42))); h = lerp(h, 0.2, temple);
  const court = smooth(-104, -116, z) * (1 - smooth(60, 85, ax)); h = lerp(h, 0, court);
  // enclosing cliffs
  const edge = Math.max(smooth(78, 122, ax + (fbm(x * 0.03, z * 0.03, 3) - 0.5) * 36), smooth(192, 226, z), 0);
  const side = z < -95 ? Math.max(edge, smooth(70, 110, ax)) : edge;
  h += side * (26 + fbm(x * 0.022 + 4, z * 0.022, 5) * 62 - 14 * fbm(x * 0.09, z * 0.09, 3));
  h = lerp(h, -46 + fbm(x * 0.06, z * 0.06, 3) * 12, chasm(x, z) * (1 - side * 0.25));
  const C = CRYPT, qx = Math.abs(x - C.x), hall = (1 - smooth(C.hx + 1.6, C.hx + 4.5, qx)) * (1 - smooth(C.hz + 1.6, C.hz + 4.5, Math.abs(z - C.z))), rz = z - (C.z + C.hz);
  h = lerp(h, C.y - 0.1, hall); if (rz > 0 && rz < 12) { const y = lerp(C.y - 0.05, 0.2, smooth(1.5, 10, rz)); h = lerp(h, y, 1 - smooth(3.2, 6, qx)); }
  return h;
}

export class Terrain {
  constructor(cheap = false) {
    const W = NX + 1, P = new Float32Array(W * (NZ + 1) * 3), UV = new Float32Array(W * (NZ + 1) * 2), full = [];
    this.h = new Float32Array(W * (NZ + 1));
    for (let j = 0, k = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++, k++) {
      const x = lerp(X0, X1, i / NX), z = lerp(Z0, Z1, j / NZ), y = (this.h[k] = rawHeight(x, z));
      P[k * 3] = x; P[k * 3 + 1] = y; P[k * 3 + 2] = z; UV[k * 2] = x / 5; UV[k * 2 + 1] = z / 5;
      if (i < NX && j < NZ) full.push(k, k + W, k + 1, k + 1, k + W, k + W + 1);
    }
    const pa = new THREE.BufferAttribute(P, 3), ua = new THREE.BufferAttribute(UV, 2), all = new THREE.BufferGeometry(); all.setAttribute('position', pa); all.setIndex(full); all.computeVertexNormals(); const na = all.attributes.normal;
    this.platforms = []; const mat = groundMaterial(cheap), CX = 6, CZ = 7; this.meshes = [];
    for (let cj = 0; cj < CZ; cj++) for (let ci = 0; ci < CX; ci++) { // cullable tiles sharing one vertex buffer
      const idx = []; const box = new THREE.Box3(), v = new THREE.Vector3();
      for (let j = (cj * NZ / CZ) | 0; j < (((cj + 1) * NZ / CZ) | 0); j++) for (let i = (ci * NX / CX) | 0; i < (((ci + 1) * NX / CX) | 0); i++) { const k = j * W + i; idx.push(k, k + W, k + 1, k + 1, k + W, k + W + 1); box.expandByPoint(v.fromArray(P, k * 3)); box.expandByPoint(v.fromArray(P, (k + W + 1) * 3)); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', pa); g.setAttribute('uv', ua); g.setAttribute('normal', na); g.setIndex(idx); g.boundingBox = box; g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.matrixAutoUpdate = false; this.meshes.push(m);
    }
  }
  base(x, z) {
    const u = clamp((x - X0) / (X1 - X0)) * NX, v = clamp((z - Z0) / (Z1 - Z0)) * NZ, i = Math.min(NX - 1, u | 0), j = Math.min(NZ - 1, v | 0), fx = u - i, fz = v - j, w = NX + 1, H = this.h;
    const a = H[j * w + i], b = H[j * w + i + 1], c = H[(j + 1) * w + i], d = H[(j + 1) * w + i + 1];
    return fx + fz < 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
  }
  height(x, z) {
    let y = this.base(x, z);
    if (Math.abs(x - BRIDGE.x) < BRIDGE.hw && z > BRIDGE.z0 - 4 && z < BRIDGE.z1 + 4) y = Math.max(y, bridgeY(z));
    for (const p of this.platforms) if (Math.abs(x - p.x) < p.hx && Math.abs(z - p.z) < p.hz) y = Math.max(y, p.y);
    return y;
  }
  slope(x, z) { const e = 0.8; return Math.hypot(this.height(x + e, z) - this.height(x - e, z), this.height(x, z + e) - this.height(x, z - e)) / (2 * e); }
}
export const bridgeY = (z) => { const t = clamp((z - BRIDGE.z0) / (BRIDGE.z1 - BRIDGE.z0)); return 0.25 + Math.sin(t * Math.PI) * 2.6; };

// Inside a crater. vQ: place in the bowl (rim at 1), distance from the middle, how far it lies above the old ground.
const BOWL = /* glsl */`varying vec4 vQ; uniform float uK,uHeat,uMe,uSeed,uCold,uWarm; vec3 gV; float gN;
vec2 hh(vec2 p){ return fract(sin(vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))))*43758.5); }
vec2 cells(vec2 x){ vec2 i=floor(x),f=fract(x),mr; float m=8.,e=8.; for(int a=-1;a<=1;a++)for(int b=-1;b<=1;b++){ vec2 g=vec2(a,b),r=g+hh(i+g)-f; float d=dot(r,r); if(d<m){m=d;mr=r;} } for(int a=-1;a<=1;a++)for(int b=-1;b<=1;b++){ vec2 g=vec2(a,b),r=g+hh(i+g)-f; if(dot(mr-r,mr-r)>.0001) e=min(e,dot(.5*(mr+r),normalize(r-mr))); } return vec2(e,m); }
vec3 bake(vec3 col){ vec2 p=vQ.xy; gN=texture2D(uNoise,p*.23+uSeed*.13).r; gV=vec3(cells(p*2.7+uSeed+(vec2(texture2D(uNoise,p*.35+uSeed).r,gN)-.5)*1.1),0.); float in1=uK*smoothstep(1.1,.8,vQ.z);
  float seam=smoothstep(.09,.015,gV.x); float deep=smoothstep(.95,.1,vQ.z); return col*mix(1.,(.62-.38*deep)*(1.-.75*seam)*(.7+.6*gN),in1); } // scorched, darker with depth, black in the seams
vec3 lava(){ float r=vQ.z, w=.05+.10*gN; float seam=smoothstep(w,w*.15,gV.x)*smoothstep(1.02,.55,r+(gN-.5)*.5), near=exp(-gV.x*8.), pool=smoothstep(.62,.12,r+(gN-.5)*.7);
  float h=uHeat*uHeat, T=seam*(1.25*uHeat-.55*r*(1.6-uHeat)-(.5-gN)*.4)+pool*h*(.25+.5*near)+near*h*.16*smoothstep(1.,.4,r); T=clamp(T,0.,1.)*smoothstep(.02,.12,uHeat)*uK;
  vec3 c=mix(vec3(.30,.012,.002),vec3(2.1,.36,.035),smoothstep(.12,.55,T)); c=mix(c,vec3(3.6,1.55,.34),smoothstep(.62,1.,T))*smoothstep(.02,.22,T); c.g*=mix(.34,1.,uWarm); c.b*=mix(.9,1.,uWarm); return uCold>.5?c.bgr:c; } // the knight's blows bleed crimson, the god's run gold
`;
export function groundMaterial(cheap, bowl = null) { // bowl: uniforms of a crater, which is made of this same ground
  // Blend three baked surfaces by position and slope, with shallow black puddles.
  const m = cheap ? new THREE.MeshLambertMaterial({ map: T.rock.map, normalMap: T.rock.normalMap }) : new THREE.MeshStandardMaterial({ ...T.rock, normalScale: new THREE.Vector2(1, 1) });
  const src = { uGm: T.ground.map, uGn: T.ground.normalMap, uPm: T.paving.map, uPn: T.paving.normalMap };
  m.onBeforeCompile = (s) => {
    injectWorld(s); s.uniforms.uCrimson = shared.uCrimson; s.uniforms.uFire = shared.uFire; if (bowl) { Object.assign(s.uniforms, bowl);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 full,q; attribute vec2 dent; uniform float uK; varying vec4 vQ;')
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal=normalize(mix(normal,full,uK));').replace('#include <begin_vertex>', 'vec3 transformed=position; transformed.y+=dent.x*uK+dent.y; vQ=vec4(q,dent.x);'); } for (const k in src) s.uniforms[k] = { value: src[k] };
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWP; varying vec3 vWN; uniform sampler2D uNoise,uGm,uGn,uPm,uPn; uniform float uTime,uCrimson,uFire; vec3 gW; float gPud; float gBed=0.; vec2 gSoil=vec2(0.); vec3 gTri;
${cheap ? '' : CRATER}${bowl ? BOWL : ''}vec3 gDx,gDy;
${cheap ? '' : `vec4 plates(vec2 x){ vec2 i=floor(x),f=fract(x),at=vec2(0.); float a=8.,b=8.,id=0.; for(int j=-1;j<=1;j++)for(int k=-1;k<=1;k++){ vec2 g=vec2(j,k),c=i+g,r=g+.5+.42*sin(6.283*fract(sin(vec2(dot(c,vec2(127.1,311.7)),dot(c,vec2(269.5,183.3))))*43758.5))-f; float d=dot(r,r); if(d<a){ b=a; a=d; at=r; id=fract(sin(dot(c,vec2(41.3,289.1)))*43758.5); } else if(d<b) b=d; } return vec4(sqrt(b)-sqrt(a),id,at); }`}
vec3 RK(sampler2D t,float k){ return textureGrad(t,vWP.zy*k,gDx.zy*k,gDy.zy*k).rgb*gTri.x+textureGrad(t,vWP.xz*k,gDx.xz*k,gDy.xz*k).rgb*gTri.y+textureGrad(t,vWP.xy*k,gDx.xy*k,gDy.xy*k).rgb*gTri.z; }
vec3 RN(sampler2D t,float k){ vec2 a=textureGrad(t,vWP.zy*k,gDx.zy*k,gDy.zy*k).xy*2.-1.,b=textureGrad(t,vWP.xz*k,gDx.xz*k,gDy.xz*k).xy*2.-1.,c=textureGrad(t,vWP.xy*k,gDx.xy*k,gDy.xy*k).xy*2.-1.; return vec3(0.,a.y,a.x)*gTri.x+vec3(b.x,0.,b.y)*gTri.y+vec3(c.x,c.y,0.)*gTri.z; } // cliffs take the rock from three sides, so it never stretches
`)
      .replace('#include <map_fragment>', `
        ${cheap ? '' : `if(holed(vWP,3.,${bowl ? 'uMe' : '-1.'})) discard;`}
        { gDx=dFdx(vWP); gDy=dFdy(vWP); gTri=pow(abs(normalize(vWN)),vec3(5.)); gTri/=gTri.x+gTri.y+gTri.z; float sl=normalize(vWN).y; float nz=texture2D(uNoise,vWP.xz*.021).r, nf=texture2D(uNoise,vWP.xz*.11).r;
          float da=length(vWP.xz-vec2(${ARENA.x}.,${ARENA.z}.));
          float pav=smoothstep(45.,36.,da+(nz-.5)*22.); float road=smoothstep(5.2,2.6,abs(vWP.x+sin(vWP.z*.05)*3.*smoothstep(75.,60.,vWP.z)*smoothstep(-10.,5.,vWP.z))+(nf-.5)*6.)*step(-122.,vWP.z)*smoothstep(.42,.5,nz+.05); pav=max(pav,road); pav=max(pav,smoothstep(-102.,-112.,vWP.z)*smoothstep(62.,50.,abs(vWP.x))); pav*=smoothstep(.30,.44,nf+.12);
          float rk=smoothstep(.86,.70,sl+(nf-.5)*.15);
          ${bowl ? 'float br=uK*smoothstep(1.12,.84,vQ.z+(nf-.5)*.3); rk=max(rk,br);' : ''}
          gW=vec3(rk,(1.-rk)*pav,0.); gW.z=1.-gW.x-gW.y;
          vec2 u=vMapUv; vec3 r1=vec3(0.); if(rk>.005){ r1=RK(map,.12); ${cheap ? '' : `r1=mix(r1,RK(map,.031),.5); { float gul=textureLod(uNoise,vec2((vWP.x-vWP.z)*.021+(vWP.x+vWP.z)*.013,vWP.y*.017+vWP.x*.004),2.).g, bed=textureLod(uNoise,vec2((vWP.x+vWP.z)*.004,vWP.y*.06),2.).r; r1*=(.72+.42*smoothstep(.3,.8,gul))*(.70+.6*smoothstep(.25,.75,bed+(gul-.5)*.4));
            // beds of rock: each stands out over a dark undercut, breaks off along the wall, and is split by cracks
            float wall=smoothstep(.75,.45,sl), al=vWP.x+vWP.z*.83, blk=floor(al*.045+texture2D(uNoise,vec2(al*.004,.3)).r*3.), bn=texture2D(uNoise,vWP.xz*.0035).r, sy=vWP.y*.13+bn*2.2+al*.012+.55*fract(sin(blk*78.2)*43758.5)+1.1*texture2D(uNoise,vec2(blk*.17,vWP.y*.011)).g+.10*texture2D(uNoise,vWP.xz*.05+vWP.y*.03).r, sf=fract(sy), sid=floor(sy)+blk*7., px=clamp(length(vec2(dFdx(sy),dFdy(sy))),.001,1.);
            float brk=smoothstep(.38,.56,texture2D(uNoise,vec2(al*.013+sid*.37,sid*.19)).g), under=smoothstep(.0,.03+px,sf)*smoothstep(.22+px,.05,sf);
            float cr=abs(texture2D(uNoise,vec2(al*.030+sid*.23,vWP.y*.012+sid*.41)).r-.5), crack=smoothstep(.012,.003,cr)*smoothstep(.35,.05,px);
            r1*=mix(1.,(1.-.5*under*brk)*(.86+.34*fract(sin(sid*12.7)*917.3))*(1.-.5*crack),wall); gBed=wall*brk*(smoothstep(.88,.98,sf)-smoothstep(.01,.05,sf)*smoothstep(.2,.07,sf))*smoothstep(.5,.1,px); } `} } vec3 g1=${cheap ? 'texture2D(uGm,u*1.3).rgb' : 'mix(texture2D(uGm,u*1.7).rgb,texture2D(uGm,u*.43).rgb,.45)'}, p1=texture2D(uPm,u*.83).rgb;
          diffuseColor.rgb*=r1*gW.x+p1*gW.y+g1*gW.z*vec3(1.02,.96,.92);
          diffuseColor.rgb*=.5+1.05*nz; ${cheap ? '' : 'float ch=smoothstep(.55,.75,texture2D(uNoise,vWP.xz*.034+.3).g); diffuseColor.rgb*=1.-.45*ch*gW.z;'}
          float pd=texture2D(uNoise,vWP.xz*.0165+.61).r+(texture2D(uNoise,vWP.xz*.16+.2).r-.5)*.035-.05*smoothstep(.5,.72,nf)-.06*(1.-smoothstep(.97,.995,sl)); pd+=(texture2D(uNoise,vWP.xz*.71).r-.5)*.022-clamp(dot(p1,vec3(.4))-.2,-.12,.14)*.42*gW.y-clamp(dot(g1,vec3(.4))-.2,-.12,.14)*.12*gW.z; // the water stands in the joints and hollows first, and thins out towards its shore
          pd-=.03*smoothstep(150.,160.,vWP.z); ${cheap || bowl ? '' : `{ float cd=distance(vWP,cameraPosition), nr=gW.z*smoothstep(34.,14.,cd); if(nr>.01){ // round the water the mud has dried and split; higher up the wind has combed the sand
            float mud=smoothstep(.475,.505,pd)*smoothstep(.600,.585,pd), sand=smoothstep(.46,.43,pd)*smoothstep(.40,.52,texture2D(uNoise,vWP.xz*.027+.7).r)*smoothstep(.95,.985,sl); vec2 lo=vec2(0.); mud*=smoothstep(27.,12.,cd);
            if(mud>.01){ vec4 pl=plates(vWP.xz*1.55+(vec2(nf,texture2D(uNoise,vWP.zx*.13).g)-.5)*1.6); float gap=smoothstep(.16,.03,pl.x+(texture2D(uNoise,vWP.xz*.9).r-.5)*.10); lo=mud*(vec2(fract(pl.y*7.)-.5,fract(pl.y*13.)-.5)*.22+pl.zw*.9*smoothstep(.34,.08,pl.x)*(1.-gap)); diffuseColor.rgb*=mix(1.,(.86+.5*pl.y)*(1.-.80*gap)*(1.+.25*smoothstep(.30,.12,pl.x)),mud*nr); }
            if(sand>.01){ float ph=dot(vWP.xz,vec2(.55,1.))*11.+(nz-.5)*46.+(nf-.5)*13., aa=smoothstep(2.4,.8,fwidth(ph)), w=.5+.5*sin(ph+.7*sin(ph)); w*=aa*(.55+.9*texture2D(uNoise,vWP.xz*.19).g); lo-=sand*aa*vec2(.55,1.)*cos(ph+.7*sin(ph))*.22; diffuseColor.rgb*=1.+sand*nr*aa*(w*.75-.36); }
            gSoil=lo*nr; } }`} gPud=smoothstep(.604,.66,pd)${bowl ? '*(1.-uK*smoothstep(1.2,1.,vQ.z))' : ''}; float damp=smoothstep(.545,.62,pd)*(1.-gPud); diffuseColor.rgb*=1.-.42*damp-${cheap ? '.88' : '.56'}*gPud; ${bowl ? 'diffuseColor.rgb=bake(diffuseColor.rgb);' : ''} }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(.93-.22*gW.y,.045,smoothstep(.1,1.,gPud));')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n if(gPud>.02) reflectedLight.directSpecular=min(reflectedLight.directSpecular,vec3(1.5,1.1,.75)); /* the sun in a pool glows, but never outshines a blow */ reflectedLight.directSpecular*=1.-.85*min(1.,5.*gPud*(1.-gPud)); /* the wet rim must not burn as a white line */ reflectedLight.indirectSpecular*=mix(vec3(1.),vec3(1.25,.30,.28),uCrimson); // the water mirrors the sky as it is now
 { vec2 fq=vWP.xz-vec2(${ARENA.x}.,${ARENA.z}.); float fd=length(fq), R=${(ARENA.r + 0.8).toFixed(1)}, wn=texture2D(uNoise,vWP.xz*.09+uTime*.004).r;
   reflectedLight.indirectSpecular*=mix(1.,(.18+.34*smoothstep(.35,.7,wn))*mix(.45,1.,gPud*gPud),smoothstep(0.,.3,gPud)); // black water: the pale horizon is broken up, or a pool shines like a hole in the floor
   if(uFire>.01&&fd<R+9.){ float fl=.8+.2*sin(uTime*7.+atan(fq.y,fq.x)*23.), gl=exp(-abs(fd-R)*.42); reflectedLight.directDiffuse+=diffuseColor.rgb*vec3(1.,.34,.075)*gl*fl*uFire*2.6;
     if(gPud>.02&&fd<R){ vec3 vv=normalize(vWP-cameraPosition); vec2 rp=(vec2(texture2D(uNoise,vWP.xz*.23+uTime*.017).a,texture2D(uNoise,vWP.zx*.23-uTime*.015).a)-.5)*.16; vec3 rr=reflect(vv,normalize(vec3(rp.x,1.,rp.y))); float A=dot(rr.xz,rr.xz), B=dot(fq,rr.xz), t=(-B+sqrt(max(B*B-A*(fd*fd-R*R),0.)))/max(A,1e-4), hy=rr.y*t; vec2 hp=fq+rr.xz*t; float an=atan(hp.y,hp.x)/6.28318, tall=.5+2.6*smoothstep(.36,.70,textureLod(uNoise,vec2(an*44.,-uTime*.13),1.).r);
       reflectedLight.${cheap ? 'indirectDiffuse' : 'indirectSpecular'}+=gPud*uFire*vec3(1.,.30,.05)*smoothstep(tall*1.3,0.,hy)*(.25+.75*pow(1.-clamp(-vv.y,0.,1.),2.))*(.25+.55*smoothstep(.35,.7,wn)); } } } // the ring of fire, seen again in the pools`)
      .replace('#include <normal_fragment_maps>', `
        ${cheap ? 'if(gPud<.95){ vec2 u=vMapUv; vec3 mapN=gW.y>.5?texture2D(uPn,u*.83).xyz*2.-1.:gW.x>.5?vec3(0.,0.,1.):texture2D(uGn,u*1.3).xyz*2.-1.; mapN.xy*=1.-gPud; normal=normalize(tbn*mapN); if(gW.x>.5) normal=normalize(nonPerturbedNormal+(viewMatrix*vec4(RN(normalMap,.12),0.)).xyz); }' : `{ vec2 u=vMapUv; vec3 mg=texture2D(uGn,u*1.7).xyz*2.-1.+vec3((texture2D(uGn,u.yx*.47+.3).xy*2.-1.)*.8,0.),mp=texture2D(uPn,u*.83).xyz*2.-1.; vec3 mapN=normalize(vec3(0.,0.,1.)*gW.x+mg*gW.z+mp*gW.y); mapN.xy*=1.-gPud; 
          vec2 rp=vec2(texture2D(uNoise,vWP.xz*.12+uTime*.013).a,texture2D(uNoise,vWP.zx*.12-uTime*.011).a)-.5; mapN.xy+=rp*.05*gPud; normal=normalize(tbn*mapN); if(gW.x>.01) normal=normalize(normal+(viewMatrix*vec4(RN(normalMap,.12)*.85+RN(normalMap,.031)*1.5+vec3(0.,gBed*.55,0.),0.)).xyz*gW.x); normal=normalize(normal+(viewMatrix*vec4(gSoil.x,0.,gSoil.y,0.)).xyz); }`}`);
    if (bowl) s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=lava();');
    if (cheap) s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', `if(gPud>.02){ vec3 rv=reflect(normalize(vWP-cameraPosition),normalize(vec3((texture2D(uNoise,vWP.xz*.1+uTime*.013).a-.5)*.05,1.,0.))); float sd=max(dot(rv,vec3(${SUN_DIR.toArray().map((x) => x.toFixed(4)).join(',')})),0.); float wv=texture2D(uNoise,vWP.xz*.07+uTime*.006).r, gz=pow(1.-clamp(rv.y,0.,1.),3.); totalEmissiveRadiance+=gPud*(vec3(.022,.021,.028)*(.12+.88*gz)*(.35+1.1*smoothstep(.3,.7,wv))+vec3(1.,.6,.28)*(pow(sd,10.)*.10*smoothstep(.25,.7,wv)+pow(sd,260.)*2.6)); }`);
  };
  m.customProgramCacheKey = () => 'ground' + cheap + !!bowl; return m;
}
