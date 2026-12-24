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
    // far off, the air takes the colour of the sky behind it, or the spires cut the glow into hard shards
    float far=smoothstep(140.,430.,d); if(far>0.){ float sr=s>0.?sqrt(max(1.-s*s,0.)):1.-dot(v,${sd}); vec3 glow=min(fogColor*vec3(17.,10.9,4.4),vec3(1.)); fc=mix(fc,fogColor*vec3(1.5,1.3,1.15)+glow*(.30*exp(-sr*3.4)+.13*exp(-sr*1.3)),far*.72); }
    // the citadel: its front planes stand clear of the haze, and lit haze gathers low before the gate, behind whoever holds the court
    float cit=(1.-smoothstep(-126.,-112.,vFogW.z))*smoothstep(-215.,-190.,vFogW.z)*(1.-smoothstep(85.,105.,abs(vFogW.x)));
    if(cit>0.){ f*=1.-cit*(.16+.30*smoothstep(-135.5,-129.5,vFogW.z)); float cx=vFogW.x/24.; fc+=cit*fogColor*vec3(2.6,1.35,.62)*exp(-max(vFogW.y,0.)*.075)*(.35+.9*exp(-cx*cx)); }
    return mix(c,fc,clamp(f,0.,1.)); }
  #endif`;
  C.fog_fragment = '#ifdef USE_FOG\n gl_FragColor.rgb=applyFog(gl_FragColor.rgb);\n#endif';
}

export const MAXCR = 6; // open craters at once: see crater.js
export const shared = { uCrN: { value: 0 }, uCrC: { value: new THREE.Vector3() }, uCrA: { value: Array.from({ length: MAXCR }, () => new THREE.Vector4()) }, uCrB: { value: Array.from({ length: MAXCR }, () => new THREE.Vector4()) }, uTime: { value: 0 }, uNoise: { value: null }, uCrimson: { value: 0 }, uFire: { value: 0 } /* the ring of fire is burning */, uSee: { value: 0 } /* the camera follows the knight, so nothing may hide him */, uPlayer: { value: new THREE.Vector3() }, uAim: { value: new THREE.Vector4() } /* from the lens towards the foe in the knight's sights, no further than the fight; w: how wide he is there */, uRib: { value: new Array(16).fill(0) } /* 0-1: how far each rib of the road has gone out */, uWind: { value: new THREE.Vector2(1, 0.4) } };

export let T = null;
export const mats = {};

// A sieve of pixels for whatever stands between the lens and the knight. IGN: an even grain that the eye reads as glass.
const IGN = 'float ign=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));';
/** For giants: opens a window round the knight in any part of them that is nearer to the camera than he is. v: the fragment in view space. */
const seeKnight = (r) => `if(uSee>0.){ vec3 kn=(viewMatrix*vec4(uKnight+vec3(0.,1.,0.),1.)).xyz, fr=-vViewPosition; float kt=dot(fr,kn)/dot(kn,kn); ${r > 1 ? 'if(length(fr)+.9*(texture2D(uNoise,vWP.xz*.13+vWP.y*.11).r-.5)<3.7*uSee) discard; ' : ''}if(kt<${r > 1 ? '.91' : '.86'}){ vec3 off=fr-kn*kt; off.y*=.62; float gone=smoothstep(${(1.05 * r).toFixed(2)}*kt,${((r > 1 ? 0.98 : 0.72) * r).toFixed(2)}*kt,length(off)${r > 1 ? '*(1.+1.1*(texture2D(uNoise,vWP.xz*.11+vWP.y*.17).r-.5)+.1*(texture2D(uNoise,vWP.xy*.43+vWP.z*.31).a-.5))' : ''})*smoothstep(${r > 1 ? '.91,.88' : '.86,.74'},kt)*uSee; ${r > 1 ? 'if(gone>.5) discard;' : IGN + ' if(gone*1.05>ign) discard;'} } }`;
export const SEE_KNIGHT = seeKnight(1);
/** Men of the knight's size go out whole, by uVeil (camera.js): half a person is worse than none. */
/** Gap between a pole (p from the lens, axis a) and the part 0..m of a line of sight b that widens to r. */
export const SIGHT = `uniform vec4 uAim; float sightGap(vec3 p,vec3 a,vec3 b,float m,float r){ float aa=dot(a,a),bb=max(dot(b,b),1e-3),ab=dot(a,b),ap=dot(a,p),bp=dot(b,p),den=aa*bb-ab*ab; float t=clamp(den>1e-4?(aa*bp-ab*ap)/den:0.,0.,m); float s=clamp((ab*t-ap)/aa,0.,1.); t=clamp((ab*s+bp)/bb,0.,m); return length(p+a*s-b*t)-r*t; }`;
/** 0-1: how squarely a bit of light lies over the man in the knight's sights (v: its place seen from the lens). Giants need no such care. */
export const FOE = `uniform vec4 uAim; float onFoe(vec3 v){ if(uAim.w<.05||uAim.w>.51) return 0.; vec3 a=mat3(viewMatrix)*uAim.xyz; float s=uAim.w*2.; vec2 d=(v.xy*(a.z/min(v.z,-.1))-a.xy)/(vec2(.55,1.05)*s); return smoothstep(1.25,.55,length(d-vec2(0.,-.25)))*smoothstep(a.z*1.5,a.z*1.2,v.z); }`;
export const VEIL = `if(uVeil>0.){ ${IGN} if(uVeil*1.1>ign) discard; }`;
// Loose things (stones, spears, trees) melt as one piece when the lens is about to run into them.
export const NEAR_LENS = `
 if(vLoose*uSee>0.){ ${IGN} if(vLoose*uSee*1.2>ign) discard; }
`;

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
// bond: every row of the texture's tile starts somewhere else, or one tile stacked up a tall wall reads as vertical ribs.
const shifted = (chunk) => THREE.ShaderChunk[chunk].replace(/texture2D\( (\w+), (v\w+Uv) \)/g, 'textureGrad($1,$2+vec2(gRow,0.),dFdx($2),dFdy($2))');
// Old bone: grain and long splits run with it, the shell has flaked off in places over dark spongy marrow, and the foot is stained by the ground.
const OLD_BONE = `{ vec2 q=vMapUv; float lum=diffuseColor.g/max(textureLod(map,q,7.).g,.004)*.5; float fine=smoothstep(26.,9.,distance(vWP,cameraPosition));
  float fib=texture2D(uNoise,vec2(q.x*4.,q.y*.22)).r*.6+texture2D(uNoise,vec2(q.x*9.,q.y*.5+.3)).g*.4, big=texture2D(uNoise,vec2(q.x,q.y*.42)+.17).r, ed=texture2D(uNoise,vec2(q.x*3.,q.y*2.1)).r;
  float fl=big+(ed-.5)*.30, flake=smoothstep(.635,.675,fl), lip=smoothstep(.57,.635,fl)*(1.-flake);
  float c1=abs(texture2D(uNoise,vec2(q.x*2.,q.y*.17+.6)).r-.5), c2=abs(texture2D(uNoise,vec2(q.x*5.+.4,q.y*.6)).g-.5), crack=max(smoothstep(.022,.004,c1),.7*smoothstep(.024,.004,c2)*smoothstep(.45,.6,ed))*(.35+.65*fine);
  float foot=smoothstep(5.,-.4,vWP.y+(big-.5)*7.); vec3 b=mix(vec3(.37,.345,.30),vec3(.20,.172,.14),clamp(2.8*(.60-fib),0.,1.)); b=mix(b,vec3(.135,.108,.085)*(.6+.8*ed),flake*.8); b*=(.62+.5*lum)*(1.+.3*lip)*(1.-.75*crack)*mix(vec3(1.),vec3(.58,.54,.50),foot);
  diffuseColor.rgb=b*diffuse; }`;
function weather(mat, { ash = 0.7, wet = 0, sway = 0, laid = false, bond = false, reach = 1, see = 0, tall = 0, grain = false, relief = 0, near = false, whole = false, ribs = false, old = false } = {}) { // relief: long smooth things get a second, broader set of furrows // tall: a pole; its nearest point counts, not its foot
  // see: long merged things (roots, ribs) open a wide window round the knight
  // whole: a loose stone goes altogether when it crowds the lens or stands between it and the knight; a bitten one looks broken
  // ribs: one rib of the beast on the road goes out whole when it crowds the lens (World.cull says which); its shadow stays
  // near: a pillar beside the lens is left out whole, for it would fill a third of the picture
  // reach: how far the thing extends from its origin at scale 1
  // laid: also used for inlays in the floor, which break with it
  mat.onBeforeCompile = (s) => {
    injectWorld(s); s.uniforms.uFire = shared.uFire; s.uniforms.uSee = shared.uSee; s.uniforms.uKnight = shared.uPlayer; if (tall) s.uniforms.uAim = shared.uAim; if (ribs) s.uniforms.uRib = shared.uRib; // three tells only the vertex shader that a mesh is instanced
    if (grain) s.vertexShader = s.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_INSTANCING\n { float gs=max(1.,length(instanceMatrix[0].xyz)); vMapUv*=gs;\n#ifdef USE_NORMALMAP\n vNormalMapUv*=gs;\n#endif\n#ifdef USE_ROUGHNESSMAP\n vRoughnessMapUv*=gs;\n#endif\n }\n#endif'); // big stones carry more of the pattern, not a stretched one
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vLoose;' + (whole ? 'varying float vWhole; uniform vec3 uKnight;' : '') + (tall ? 'uniform vec3 uKnight;' + SIGHT : '')).replace('#include <begin_vertex>', '#include <begin_vertex>\n#ifdef USE_INSTANCING\n vec3 io=(modelMatrix*vec4(instanceMatrix[3].xyz,1.)).xyz; float ir=length(instanceMatrix[0].xyz)*' + reach.toFixed(2) + '; ' + (tall ? 'vec3 ax=mat3(instanceMatrix)[1]*' + tall.toFixed(2) + '; io+=ax*clamp(dot(cameraPosition-io,ax)/dot(ax,ax),0.,1.); ' : '') + 'vLoose=smoothstep(2.3,2.18,distance(io,cameraPosition)-ir)*step(cameraPosition.y-1.2,io.y+ir);' + (tall ? ' { vec3 ft=(modelMatrix*vec4(instanceMatrix[3].xyz,1.)).xyz-cameraPosition; vLoose=max(vLoose,smoothstep(.12,0.,min(sightGap(ft,ax,uKnight+vec3(0.,1.,0.)-cameraPosition,.88,.5),sightGap(ft,ax,uAim.xyz,1.,uAim.w)))); }' : '') + (whole ? ' vWhole=1.; { vec3 kn=uKnight+vec3(0.,1.,0.)-cameraPosition, c=io-cameraPosition; float t=clamp(dot(c,kn)/dot(kn,kn),0.,.86); vLoose=max(vLoose,smoothstep(ir*.95+.3,ir*.95,length(c-kn*t))); }' : '') + '\n#else\n vLoose=0.;' + (whole ? ' vWhole=0.;' : '') + '\n#endif');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN; uniform sampler2D uNoise; uniform vec3 uKnight; uniform float uFire,uTime,uSee; float gAsh; float gWet; float gRow; float gFar; varying float vLoose;' + (whole ? 'varying float vWhole;' : '') + (ribs ? 'uniform float uRib[16];' : '') + (laid ? CRATER : ''))
      .replace('#include <map_fragment>', `${laid ? 'if(holed(vWP-vec3(0.,.045,0.),.03,-1.)) discard;' : ''}\n${NEAR_LENS}\n${near ? 'if(length((vWP-cameraPosition).xz)+.8*(texture2D(uNoise,vWP.xz*.17+vWP.y*.13).r-.5)<3.3*uSee) discard;' : ''}${ribs ? `if(abs(vWP.x)<15.){ float rz=(62.9-vWP.z)/5.2, ri=floor(rz); if(ri>=0.&&ri<8.&&(rz-ri)*5.2<4.1){ ${IGN} if(uRib[int(ri)*2+(vWP.x>0.?1:0)]*uSee*1.05>ign) discard; } }` : ''}${whole ? 'if(vWhole<.5){' : ''}${see ? seeKnight(see) : ''}${whole ? '}' : ''}\n${bond ? 'gRow=fract(sin(floor(vMapUv.y)*12.9898)*43758.5453);\n' + shifted('map_fragment') : '#include <map_fragment>'}
${old ? OLD_BONE : ''}
${grain ? ` { float g1=texture2D(map,vMapUv*2.7+.31).g, g2=texture2D(map,vMapUv.yx*.61+.17).g; diffuseColor.rgb*=vec3(.93,1.,.97)*(.45+.65*smoothstep(.07,.24,g1)+.55*smoothstep(.08,.22,g2)); } // a finer and a coarser grain over the baked one, or a big facet reads as folded paper` : ''}
${relief ? ` { float f=texture2D(map,vMapUv*${relief.toFixed(2)}+.17).g/max(textureLod(map,vMapUv,7.).g,.004), sc=texture2D(uNoise,vWP.xz*.31+vWP.y*.23).r; diffuseColor.rgb*=(.42+1.25*smoothstep(.55,1.35,f))*(.72+.56*sc); }` : ''}
${laid ? `       if(vWN.y>.95&&abs(vWP.y-.05)<.02){ vec4 a=texture2D(uNoise,vWP.xz*.21), b=texture2D(uNoise,vWP.xz*.83+.3); float wear=a.r*.62+b.g*.38; if(wear>.53) discard; diffuseColor.rgb*=mix(.62,.26,smoothstep(.38,.53,wear)); } // the inlay of the court: trodden thin, chipped, gone in places` : ''}
${bond ? `       gFar=smoothstep(24.,75.,distance(vWP,cameraPosition)); if(gFar>0.){ vec3 mean=textureLod(map,vMapUv,6.).rgb; vec2 u2=vMapUv*.27; u2.x+=fract(sin(floor(u2.y)*12.9898)*43758.5453); vec3 big=textureGrad(map,u2,dFdx(vMapUv)*.27,dFdy(vMapUv)*.27).rgb;
         float soot=texture2D(uNoise,vec2(vWP.x+vWP.z,vWP.y*.45)*.0085+.2).r, damp=texture2D(uNoise,vec2((vWP.x+vWP.z)*.030,vWP.y*.0045)).g;
         diffuseColor.rgb=mix(diffuseColor.rgb,mix(mean,big,.55)*(.45+1.15*smoothstep(.25,.75,soot))*(.72+.5*damp),gFar*.85); } // from afar a wall is great blocks, soot and damp, not a carpet of small bricks` : ''}
       { vec4 n1=texture2D(uNoise,vWP.xz*.013+vWP.y*.009); vec4 n2=texture2D(uNoise,vec2(vWP.x+vWP.z,vWP.y*.35)*.05);
         diffuseColor.rgb*=.55+.95*n1.r; diffuseColor.rgb*=mix(vec3(1.08,.98,.9),vec3(.9,.98,1.1),n1.a);
         float streak=smoothstep(.5,.75,n2.r)*(1.-abs(vWN.y))*${bond ? 'smoothstep(.40,.62,texture2D(uNoise,vec2(vWP.x+vWP.z,vWP.y*1.3)*.017+.4).r)' : '1.'}; diffuseColor.rgb*=1.-.5*streak;
         gAsh=smoothstep(.45,.9,vWN.y+(n1.a-.5)*.7)*${ash.toFixed(2)}*smoothstep(.3,.6,n1.g*.5+n2.a*.6);
         diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.20,.19,.185)*(.6+.6*n2.a),gAsh);
         gWet=${wet.toFixed(2)}*smoothstep(.52,.66,n1.r); diffuseColor.rgb*=1.-.55*gWet; }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
       if(vWP.z<-112.&&vWP.z>-150.){ float fl=.86+.14*sin(uTime*5.+vWP.x*.35)*sin(uTime*3.1+vWP.x*.11); totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.36,.10)*(.45+.55*uFire)*fl*exp(-max(vWP.y,0.)*.085)*(.18+.82*clamp(vWN.z,0.,1.))*smoothstep(-137.,-130.5,vWP.z)*1.5; } // the ring of fire climbs the citadel's foot and leaves the recesses dark`)
      .replace('#include <roughnessmap_fragment>', (bond ? shifted('roughnessmap_fragment') : '#include <roughnessmap_fragment>') + '\n roughnessFactor=mix(roughnessFactor,.96,gAsh); roughnessFactor=mix(roughnessFactor,.3,gWet);')
      .replace('#include <normal_fragment_maps>', (bond ? shifted('normal_fragment_maps') + '\n normal=normalize(mix(normal,nonPerturbedNormal,gFar*.65));' : '#include <normal_fragment_maps>') + (relief ? `\n#ifdef USE_NORMALMAP_TANGENTSPACE\n { vec3 bn=texture2D(normalMap,vNormalMapUv*${relief.toFixed(2)}+.17).xyz*2.-1.; normal=normalize(normal+tbn*vec3(bn.xy*2.6,0.)); }\n#endif` : '') + '\n normal=normalize(mix(normal,nonPerturbedNormal,gWet*.85));');
  };
  mat.customProgramCacheKey = () => `w${ash}${wet}${laid}${bond}${reach}${see}_${tall}${grain}${relief}${near}${whole}${ribs}${old}${mat.type}`;
  return mat;
}

/** The dead of the battlefield (fallen.glb), dusted with the same ash as the ground they lie on. */
/** One thing standing at c, about r wide, goes out whole while it is between the lens and the knight. Takes a plain copy of the material. */
export function vanish(mat, c, r) {
  const m = mat.clone(), C = `vec3(${c.map((v) => v.toFixed(2)).join()})`;
  m.onBeforeCompile = (s) => { s.uniforms.uSee = shared.uSee; s.uniforms.uKnight = shared.uPlayer;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 uKnight; varying float vLoose;').replace('#include <begin_vertex>', `#include <begin_vertex>\n { vec3 a=uKnight+vec3(0.,1.,0.)-cameraPosition, d=${C}-cameraPosition; float t=dot(d,a)/dot(a,a); vLoose=smoothstep(${(r + 0.5).toFixed(2)},${(r - 0.2).toFixed(2)},length(d-a*clamp(t,0.,1.)))*smoothstep(1.1,.85,t); }`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uSee; varying float vLoose;').replace('#include <map_fragment>', NEAR_LENS + '\n#include <map_fragment>'); };
  m.customProgramCacheKey = () => 'vanish' + C + r; return m;
}
export const deadMaterial = ({ map, normalMap }) => weather(lowCost ? new THREE.MeshLambertMaterial({ map, color: 0xffffff, side: THREE.DoubleSide }) : new THREE.MeshStandardMaterial({ map, normalMap, roughness: 0.85, metalness: 0, side: THREE.DoubleSide }), { ash: 0.85 });
export let lowCost = false;
export function initMaterials(renderer, texSize, cheap = false) {
  lowCost = cheap;
  const std = (k, o = {}, ns = 1) => { const c = cheap && !o.metalness, p = { ...T[k], normalScale: new THREE.Vector2(ns, ns), ...o }; if (c) { delete p.roughnessMap; return new THREE.MeshLambertMaterial(p); } return new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, ...p }); };
  T = bakeTextures(renderer, texSize);
  shared.uNoise.value = T.noise;
  mats.brick = weather(std('brick'), { ash: 0.6, bond: true });
  mats.rock = weather(std('rock', {}, 1.7), { ash: 0.8, reach: 1.4, grain: true, see: 1.5, whole: true });
  mats.block = weather(std('rock', { color: 0xece6dd }, 1.1), { ash: 0.62, reach: 0.7 }); // single dressed stones, toned to the brick
  mats.rubble = weather(std('rock', { color: 0xd8d2c8 }, 1.8), { ash: 0.7, reach: 0.7, grain: true, relief: 2.3 }); // the same stone lying loose and broken, seen from a step away
  mats.statue = weather(std('rock', { color: 0xcfc6ba }, 0.6), { ash: 0.55 }); mats.pillar = weather(std('rock', { color: 0xcfc6ba }, 0.6), { ash: 0.55, near: true });
  mats.relic = weather(std('rock', { color: 0xfff4e4 }, 0.7), { ash: 0.8, reach: 0.42 }); // the great head: one unit tall, so its reach is a share of its scale
  mats.paving = weather(std('paving'), { ash: 0.45, wet: 0.8 });
  mats.bark = weather(std('bark', {}, 1.2), { ash: 0.25, reach: 0.4, see: 2.6, relief: 0.37 });
  mats.bone = weather(std('rock', { color: 0xf5e6cc }, 0.45), { ash: 0.4, see: 1.8, ribs: true, old: !cheap });
  mats.iron = weather(std('metal', { color: 0x4a4644, metalness: 0.85 }), { ash: 0.35, laid: true });
  mats.shield = weather(std('metal', { color: 0x4a2822, metalness: 0.4 }), { ash: 0.18 }); // painted boards: dusted iron lies on sand unseen
  mats.pole = weather(std('metal', { color: 0x4a4644, metalness: 0.85 }), { ash: 0.35, reach: 0.3, tall: 5.6 });
  mats.spear = weather(std('metal', { color: 0x4a4644, metalness: 0.85 }), { ash: 0.35, reach: 0.3, tall: 3 });
  mats.gold = weather(std('metal', { color: 0x9c7436, metalness: 0.95, roughness: 0.9 }), { ash: 0.3, laid: true });
  mats.glowWindow = new THREE.MeshStandardMaterial({ color: 0x0a0503, emissive: 0xff7a2a, emissiveIntensity: 1.5, roughness: 0.6 });
  mats.roseWindow = mats.glowWindow.clone(); // the great one over the gate: it burns low during the last fight, or it outshines the god's face in front of it
}

// One material drives a whole character: per-vertex colour + (metal, rough, emissive).
export function characterMaterial({ glow = 0xff1830, glowPower = 5, edge = 0xff3a20 } = {}) {
  const u = { uGlow: { value: new THREE.Color(glow) }, uGlowP: { value: glowPower }, uFlash: { value: 0 }, uFlashC: { value: new THREE.Color(0xffffff) }, uDis: { value: 0 }, uVeil: { value: 0 }, uEdge: { value: new THREE.Color(edge) }, uRim: { value: new THREE.Color(0x3a4660) } };
  const m = new THREE.MeshStandardMaterial({ map: T.metal.map, normalMap: T.metal.normalMap, roughnessMap: T.metal.roughnessMap, vertexColors: true, roughness: 1, metalness: 1, normalScale: new THREE.Vector2(0.45, 0.45), side: THREE.DoubleSide });
  if (lowCost) { m.normalMap = m.roughnessMap = null; m.roughness = 0.62; }
  m.userData.u = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u, { uNoise: shared.uNoise, uTime: shared.uTime });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 pbr; varying vec3 vPbr; varying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vPbr=pbr; vRest=position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPbr; varying vec3 vRest; uniform vec3 uGlow,uFlashC,uEdge,uRim; uniform float uGlowP,uFlash,uDis,uTime,uVeil; uniform sampler2D uNoise;').replace('#include <map_fragment>', VEIL + '\n#include <map_fragment>')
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
