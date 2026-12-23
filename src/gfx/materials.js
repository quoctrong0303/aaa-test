import * as THREE from 'three';
import { bakeTextures } from './textures.js';

export const SUN_DIR = new THREE.Vector3(-0.2, 0.42, -1).normalize();
const sd = `vec3(${SUN_DIR.x.toFixed(4)},${SUN_DIR.y.toFixed(4)},${SUN_DIR.z.toFixed(4)})`;

// Height fog with sun in-scatter replaces the stock fog for every lit material.
export function installFog() {
  const C = THREE.ShaderChunk;
  C.fog_pars_vertex = '#ifdef USE_FOG\nvarying vec3 vFogW;\n#endif';
  C.fog_vertex = `#ifdef USE_FOG
  { vec4 fw=vec4(transformed,1.);
  #ifdef USE_INSTANCING
   fw=instanceMatrix*fw;
  #endif
  vFogW=(modelMatrix*fw).xyz; }
  #endif`;
  C.fog_pars_fragment = `#ifdef USE_FOG
  uniform vec3 fogColor; uniform float fogDensity; varying vec3 vFogW;
  vec3 applyFog(vec3 c){ vec3 r=vFogW-cameraPosition; float d=length(r); vec3 v=r/max(d,.001);
    float k=.045; float hy=abs(r.y)<.01?1.:(1.-exp(-k*r.y))/(k*r.y);
    float od=d*fogDensity*(.35+1.5*exp(-k*max(cameraPosition.y,-10.))*clamp(hy,0.,6.));
    float f=1.-exp(-od*od*.6-od*.35); float s=max(dot(v,${sd}),0.);
    vec3 fc=fogColor*(.55+.5*smoothstep(-.1,.5,v.y))+fogColor*vec3(1.9,1.25,.85)*(pow(s,5.)*.9+pow(s,40.)*1.3);
    return mix(c,fc,clamp(f,0.,1.)); }
  #endif`;
  C.fog_fragment = '#ifdef USE_FOG\n gl_FragColor.rgb=applyFog(gl_FragColor.rgb);\n#endif';
}

export const MAXCR = 6; // open craters at once: see crater.js
export const shared = { uCrN: { value: 0 }, uCrC: { value: new THREE.Vector3() }, uCrA: { value: Array.from({ length: MAXCR }, () => new THREE.Vector4()) }, uCrB: { value: Array.from({ length: MAXCR }, () => new THREE.Vector4()) }, uTime: { value: 0 }, uNoise: { value: null }, uCrimson: { value: 0 }, uFire: { value: 0 } /* the ring of fire is burning */, uPlayer: { value: new THREE.Vector3() }, uWind: { value: new THREE.Vector2(1, 0.4) } };

export let T = null;
export const mats = {};

// uCrA: x, z, radius of the hole, order of birth. uCrB: ground height, depth now, full radius.
export const CRATER = `uniform int uCrN; uniform vec3 uCrC; // uCrC: a circle round them all, x, z and radius squared, so everything else skips the search
bool nearCr(vec3 w){ vec2 d=w.xz-uCrC.xy; return dot(d,d)<uCrC.z; }
uniform vec4 uCrA[${MAXCR}],uCrB[${MAXCR}];
bool holed(vec3 w,float up,float me){ if(!nearCr(w)) return false; for(int i=0;i<${MAXCR};i++){ if(i>=uCrN) break; vec2 d=w.xz-uCrA[i].xy; if(uCrA[i].w>me&&dot(d,d)<uCrA[i].z*uCrA[i].z&&abs(w.y-uCrB[i].x)<up) return true; } return false; }
float sunk(vec3 w){ float s=0.,id=-1.; if(!nearCr(w)) return s; for(int i=0;i<${MAXCR};i++){ if(i>=uCrN) break; float q=length(w.xz-uCrA[i].xy); if(q<uCrA[i].z&&uCrA[i].w>id&&abs(w.y-uCrB[i].x)<.9){ id=uCrA[i].w; s=uCrB[i].y*(1.-smoothstep(.12,.93,q/uCrB[i].z)); } } return s; }
`;
export const craterUniforms = (s) => { for (const k of ['uCrN', 'uCrC', 'uCrA', 'uCrB']) s.uniforms[k] = shared[k]; };
// Loose things that stand where a crater opens go down with the ground.
const SINK = `#include <project_vertex>
#ifdef USE_INSTANCING
 { float sk=sunk((modelMatrix*vec4(instanceMatrix[3].xyz,1.)).xyz); if(sk>0.){ mvPosition.xyz-=viewMatrix[1].xyz*sk; gl_Position=projectionMatrix*mvPosition; } }
#endif`;
export function sinkWorld(s) { craterUniforms(s); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + CRATER).replace('#include <project_vertex>', SINK); }

export function injectWorld(s) {
    sinkWorld(s);
    s.uniforms.uNoise = shared.uNoise; s.uniforms.uTime = shared.uTime;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN;')
      .replace('#include <fog_vertex>', `#include <fog_vertex>
       { vec4 q=vec4(transformed,1.); vec3 wn=objectNormal;
       #ifdef USE_INSTANCING
        q=instanceMatrix*q; wn=mat3(instanceMatrix)*wn;
       #endif
       vWP=(modelMatrix*q).xyz; vWN=normalize(mat3(modelMatrix)*wn); }`);
}

// Breaks up tiling, lays ash on top faces and grime in low areas.
function weather(mat, { ash = 0.7, wet = 0, sway = 0, laid = false } = {}) { // laid: also used for inlays in the floor, which break with it
  mat.onBeforeCompile = (s) => {
    injectWorld(s);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN; uniform sampler2D uNoise; float gAsh; float gWet;' + (laid ? CRATER : ''))
      .replace('#include <map_fragment>', `${laid ? 'if(holed(vWP-vec3(0.,.045,0.),.03,-1.)) discard;' : ''}\n#include <map_fragment>
       { vec4 n1=texture2D(uNoise,vWP.xz*.013+vWP.y*.009); vec4 n2=texture2D(uNoise,vec2(vWP.x+vWP.z,vWP.y*.35)*.05);
         diffuseColor.rgb*=.55+.95*n1.r; diffuseColor.rgb*=mix(vec3(1.08,.98,.9),vec3(.9,.98,1.1),n1.a);
         float streak=smoothstep(.5,.75,n2.r)*(1.-abs(vWN.y)); diffuseColor.rgb*=1.-.5*streak;
         gAsh=smoothstep(.45,.9,vWN.y+(n1.a-.5)*.7)*${ash.toFixed(2)}*smoothstep(.3,.6,n1.g*.5+n2.a*.6);
         diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.20,.19,.185)*(.6+.6*n2.a),gAsh);
         gWet=${wet.toFixed(2)}*smoothstep(.52,.66,n1.r); diffuseColor.rgb*=1.-.55*gWet; }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor=mix(roughnessFactor,.96,gAsh); roughnessFactor=mix(roughnessFactor,.3,gWet);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n normal=normalize(mix(normal,nonPerturbedNormal,gWet*.85));');
  };
  mat.customProgramCacheKey = () => `w${ash}${wet}${laid}${mat.type}`;
  return mat;
}

let lowCost = false;
export function initMaterials(renderer, texSize, cheap = false) {
  lowCost = cheap;
  const std = (k, o = {}, ns = 1) => { const c = cheap && !o.metalness, p = { ...T[k], normalScale: new THREE.Vector2(ns, ns), ...o }; if (c) { delete p.roughnessMap; return new THREE.MeshLambertMaterial(p); } return new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, ...p }); };
  T = bakeTextures(renderer, texSize);
  shared.uNoise.value = T.noise;
  mats.brick = weather(std('brick'), { ash: 0.6 });
  mats.rock = weather(std('rock'), { ash: 0.8 });
  mats.block = weather(std('rock', { color: 0xece6dd }, 1.1), { ash: 0.62 }); // single dressed stones, toned to the brick
  mats.statue = weather(std('rock', { color: 0xcfc6ba }, 0.6), { ash: 0.55 });
  mats.paving = weather(std('paving'), { ash: 0.45, wet: 0.8 });
  mats.bark = weather(std('bark', {}, 1.2), { ash: 0.25 });
  mats.bone = weather(std('rock', { color: 0xf5e6cc }, 0.45), { ash: 0.4 });
  mats.iron = weather(std('metal', { color: 0x4a4644, metalness: 0.85 }), { ash: 0.35, laid: true });
  mats.gold = weather(std('metal', { color: 0x9c7436, metalness: 0.95, roughness: 0.9 }), { ash: 0.3, laid: true });
  mats.glowWindow = new THREE.MeshStandardMaterial({ color: 0x0a0503, emissive: 0xff7a2a, emissiveIntensity: 1.5, roughness: 0.6 });
}

// One material drives a whole character: per-vertex colour + (metal, rough, emissive).
export function characterMaterial({ glow = 0xff1830, glowPower = 5, edge = 0xff3a20 } = {}) {
  const u = { uGlow: { value: new THREE.Color(glow) }, uGlowP: { value: glowPower }, uFlash: { value: 0 }, uFlashC: { value: new THREE.Color(0xffffff) }, uDis: { value: 0 }, uEdge: { value: new THREE.Color(edge) }, uRim: { value: new THREE.Color(0x3a4660) } };
  const m = new THREE.MeshStandardMaterial({ map: T.metal.map, normalMap: T.metal.normalMap, roughnessMap: T.metal.roughnessMap, vertexColors: true, roughness: 1, metalness: 1, normalScale: new THREE.Vector2(0.45, 0.45), side: THREE.DoubleSide });
  if (lowCost) { m.normalMap = m.roughnessMap = null; m.roughness = 0.62; }
  m.userData.u = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u, { uNoise: shared.uNoise, uTime: shared.uTime });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 pbr; varying vec3 vPbr; varying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vPbr=pbr; vRest=position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPbr; varying vec3 vRest; uniform vec3 uGlow,uFlashC,uEdge,uRim; uniform float uGlowP,uFlash,uDis,uTime; uniform sampler2D uNoise;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float disN=1.; if(uDis>0.){ disN=texture2D(uNoise,vec2(vRest.x+vRest.z*.7,vRest.y)*.9).r*.8+texture2D(uNoise,vRest.xy*3.).a*.2; if(disN<uDis) discard; }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor=clamp(roughnessFactor*vPbr.y*1.35,.08,1.);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor=vPbr.x;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float pulse=.75+.25*sin(uTime*2.6+vRest.y*5.); totalEmissiveRadiance+=uGlow*vPbr.z*uGlowP*pulse;
        float fr=pow(1.-abs(dot(normalize(vViewPosition),normal)),3.); totalEmissiveRadiance+=uRim*fr*.55;
        totalEmissiveRadiance+=uFlashC*uFlash*(.07+fr*1.3); // the light runs round the outline, the armour stays readable
        if(uDis>0.) totalEmissiveRadiance+=uEdge*9.*smoothstep(.07,0.,disN-uDis);`);
  };
  m.customProgramCacheKey = () => 'char';
  return m;
}
