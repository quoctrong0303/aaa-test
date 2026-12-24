// Puts a generated GLB character on the game's own IK skeleton. The model is re-posed once, at
// load, from its A-pose to the rig's bind pose, so every existing move, hitbox and effect applies.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { shared, SEE_KNIGHT, VEIL, lowCost } from '../gfx/materials.js';
import { lighten, shrink } from '../gfx/geo.js';
import knight from '../assets/knight.glb?url';
import azrael from '../assets/azrael.glb?url';
import sera from '../assets/sera.glb?url';
import seraFace from '../assets/sera-face.glb?url';
import thrall from '../assets/thrall.glb?url';
import husk from '../assets/husk.glb?url';
import cantor from '../assets/cantor.glb?url';

const V3 = THREE.Vector3, Q4 = THREE.Quaternion, FINGER = /^(thumb|index|middle|ring|pinky)(\d)([LR])$/;
const RIG = ['hips', 'spine', 'chest', 'neck', 'head', ...['R', 'L'].flatMap((s) => ['upper', 'fore', 'hand', 'thigh', 'shin', 'foot'].map((n) => n + s))];
const basis = (y, z) => { const a = y.clone().normalize(), c = z.clone().addScaledVector(a, -z.dot(a)).normalize(); return new Q4().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new V3().crossVectors(a, c), a, c)); };

export let hero = null, idol = null, keeper = null, guard = null, choir = null;
/** Without an id: the game's own hero (tools/character/blender/eclipse_knight.py). With one: public/characters/<id>/character.glb. Resolves to null when it cannot be used, so the built-in hero remains. */
export async function loadHero(id) {
  if (id === 'classic' || !/^[\w-]{0,80}$/.test(id || '')) return null;
  return (hero = { id, cape: !id, ...(await loadModel(id ? `./characters/${id}/character.glb` : knight)) });
}
/** The last boss (eclipse_knight.py --who azrael); `classic` keeps the stand-in built from primitives. */
export async function loadIdol(id) { if (id === 'classic') return null; const m = await loadModel(azrael); m.dims.grip = -0.3; return (idol = { cape: true, idol: true, ...m }); }
/** The lantern-bearer (eclipse_knight.py --who sera). The game keeps her lantern; `classic` keeps the stand-in built from primitives. */
export async function loadKeeper(id) {
  if (id === 'classic') return null; const [m, f] = await Promise.all([loadModel(sera), id === 'bare' ? loadModel(seraFace) : null]);
  if (f) m.meshes = [...m.meshes.filter((o) => o.material.name !== 'mask'), ...f.meshes]; // a trial: the face behind the mask (sera_face.py)
  return (keeper = { cut: true, ...m });
}
/** The common enemy, the thrall in the brass mask (--who thrall), who gets his sword from the game. `burnt` is the burnt soldier (eclipse_knight.py --who husk): he carries his own sword and has a lighter mesh for the distance. Ten walk at once, so they share one mesh and one set of textures. */
export async function loadThrall(id) { return id === 'classic' ? null : (guard = id === 'burnt' ? { shared: true, armed: true, glow: 'burnt', ...(await loadModel(husk)) } : { shared: true, ...(await loadModel(thrall)) }); }
/** The singer at range (--who cantor): brings his own bell staff, shares one mesh between the three of them, and his robe moves (`sway`). `classic` keeps the stand-in built from primitives. */
export async function loadCantor(id) { return id === 'classic' ? null : (choir = { shared: true, armed: true, sway: true, glow: 'song', drape: { cape1: { of: 'foreL' }, cape2: { of: 'foreR' }, hair1: { of: 'head', loose: true } }, ...(await loadModel(cantor)) }); }

const KEEP = { [knight]: 0.34, [azrael]: 0.36, [sera]: 0.32, [thrall]: 0.27, [husk]: 0.27, [cantor]: 0.27 };
async function loadModel(url) {
  const g = await new GLTFLoader().loadAsync(url), root = g.scene, J = {}; root.updateMatrixWorld(true); const meshes = []; root.traverse((o) => { if (o.isBone) J[o.name] = o.getWorldPosition(new V3()); if (o.isSkinnedMesh) meshes.push(o); }); if (lowCost) await Promise.all([lighten(meshes, KEEP[url] ?? 0.35), shrink(root)]);
  const missing = RIG.filter((n) => !J[n]); if (missing.length) throw new Error(`The model lacks the bones ${missing.join(', ')}`);
  const y = (a, b) => J[b].y - J[a].y, d = (a, b) => J[a].distanceTo(J[b]);
  const dims = { hipH: J.hips.y, spine: y('hips', 'spine'), chest: y('spine', 'chest'), neck: y('chest', 'neck'), head: y('neck', 'head'), shW: J.upperL.x, shY: y('chest', 'upperL'), upper: d('upperL', 'foreL'), fore: d('foreL', 'handL'), hipW: J.thighL.x, thigh: d('thighL', 'shinL'), shin: d('shinL', 'footL'), ankle: J.footL.y };
  return { J, dims, meshes };
}

/** Swaps the rig's stand-in mesh for the hero, keeping the Godslayer sword that `rig` was built with. */
export function dressRig(rig, H = hero) {
  if (H.drape) for (const [n, { of }] of Object.entries(H.drape)) { const b = (rig.b[n] = new THREE.Bone()); b.name = n; rig.b[of].add(b); H.J[n] = H.J[of]; } // hanging sleeves and the loose splinters of the halo: bones of their own, on forearms and head
  const all = Object.values(rig.b); if (H.fitted && H.armed) rig.mesh.visible = false; if (H.fitted) return H.fitted.map(({ g, material, bones, inverses }) => skinned(rig, H, g, material, new THREE.Skeleton(bones.map((k) => all[k]), inverses)));
  const { J, meshes } = H, names = Object.keys(rig.b), at = {}, turn = {}; rig.group.updateMatrixWorld(true); for (const n of names) at[n] = rig.b[n].getWorldPosition(new V3()).sub(rig.group.position); const I = new Q4();
  for (const s of ['R', 'L']) {
    const k = s === 'L' ? 1 : -1, arm = J['hand' + s].clone().sub(J['upper' + s]).normalize(), fwd = new V3(0, 0, 1), flex = new V3(0, 0, -1), from = basis(arm, fwd); turn['upper' + s] = turn['fore' + s] = basis(new V3(0, -1, 0), flex).multiply(from.clone().invert());
    // the rig folds its elbows towards -Z, so that is where the front of the arm has to face
    // right fist: thumb side along the blade (+Y), knuckles towards the cutting edge (+X); left hand hangs free
    const grip = basis(new V3(1, 0, 0), new V3(0, 1, 0)).multiply(from.clone().invert()), free = basis(new V3(0, -1, 0), flex).multiply(from.clone().invert()); turn['hand' + s] = s === 'R' ? grip : free; if (s === 'L') rig.gripL = grip.clone().multiply(free.clone().invert());
    const leg = J['foot' + s].clone().sub(J['thigh' + s]).setZ(0).normalize(); if (Math.abs(leg.x) > 0.02) turn['thigh' + s] = turn['shin' + s] = new Q4().setFromUnitVectors(leg, new V3(0, -1, 0)); // modelled with his feet apart
    const curl = s === 'R' ? 1 : 0.62; for (const f of ['thumb', 'index', 'middle', 'ring', 'pinky']) { let q = turn['hand' + s], pr = 'hand' + s; for (let i = 1; i <= 3; i++) { const n = f + i + s; if (!J[n]) break; const ax = f === 'thumb' ? arm.clone().multiplyScalar(0.9).add(new V3(0, 0, -0.35)).normalize() : new V3(0, 0, -k), an = curl * (f === 'thumb' ? [0.12, 0.55, 0.65] : [1.3, 1.62, 1.05])[i - 1]; q = q.clone().multiply(new Q4().setFromAxisAngle(ax, an)); turn[n] = q; at[n] = J[n].clone().sub(J[pr]).applyQuaternion(turn[pr]).add(at[pr]); pr = n; } }
  }
  for (const n in H.drape) turn[n] = turn[H.drape[n].of] || I;
  const to = (n) => (names.includes(n) ? n : (H.cape || H.armed) && n === 'weaponR' ? 'handR' : FINGER.test(n) ? 'hand' + n.at(-1) : /^cape/.test(n) ? (n === 'cape3' ? 'hips' : 'chest') : /^hair/.test(n) ? (n === 'hair2' ? 'chest' : 'head') : null);
  const out = [], fitted = [], one = new V3(1, 1, 1), p = new V3(), base = rig.mesh.skeleton, inverse = names.map((n, i) => base.boneInverses[i] || base.boneInverses[names.indexOf(H.drape[n].of)]);
  for (const m of meshes) {
    const src = m.skeleton.bones, A = m.geometry.attributes, n = A.position.count; if (!A.skinIndex) continue;
    // Each vertex is skinned once, straight from the pose it was modelled in: every bone of the model follows its rig bone through its own bind matrix.
    const mats = src.map((b) => { const w = to(b.name); if (!w) return null; const k = turn[b.name] || at[b.name] ? b.name : w, r = turn[k] || turn[w] || I, o = at[k] || at[w], j = J[k] || J[w]; return new THREE.Matrix4().compose(o, r, one).multiply(new THREE.Matrix4().makeTranslation(-j.x, -j.y, -j.z)); });
    const to_ = src.map((b, i) => (mats[i] ? names.indexOf(to(b.name)) : 0)), skeleton = new THREE.Skeleton(to_.map((k) => all[k]), to_.map((k, i) => (mats[i] ? inverse[k].clone().multiply(mats[i]) : new THREE.Matrix4())));
    const g = m.geometry.clone(), drop = new Uint8Array(n), P = new Float32Array(n * 3), N = new Float32Array(n * 3), rest = new THREE.Matrix4().multiplyMatrices(src[0].matrixWorld, m.skeleton.boneInverses[0]).multiply(m.bindMatrix), moves = m.geometry.morphAttributes.position; g.morphAttributes = {};
    if (moves) g.morphAttributes.position = moves.map((d, k) => { const D = new Float32Array(n * 3), e = new THREE.Matrix3().setFromMatrix4(rest), names = Object.keys(m.morphTargetDictionary); for (let i = 0; i < n; i++) p.fromBufferAttribute(d, i).applyMatrix3(e).toArray(D, i * 3); const a = new THREE.BufferAttribute(D, 3); a.name = names[k]; return a; }); // glTF stores them as offsets
    for (let i = 0; i < n; i++) { p.fromBufferAttribute(A.position, i).applyMatrix4(rest).toArray(P, i * 3); p.fromBufferAttribute(A.normal, i).transformDirection(rest).toArray(N, i * 3); for (let k = 0; k < 4; k++) if (A.skinWeight.getComponent(i, k) && !mats[A.skinIndex.getComponent(i, k)]) drop[i] = 1; }
    for (const d in H.drape) { if (H.drape[d].loose) continue; const j = src.findIndex((b) => b.name === d), c = new V3(); for (let i = 0; i < n; i++) if (A.skinIndex.getX(i) === j && A.skinWeight.getX(i) > 0.95) c.add(p.fromArray(P, i * 3).sub(J[d])); c.applyQuaternion(turn[d]); H.drape[d].at ??= Math.atan2(c.x, c.z); } // which way each sleeve hangs from the arm as modelled
    let idx = Array.from(m.geometry.index.array); if (drop.some(Boolean)) { const o = []; for (let i = 0; i < idx.length; i += 3) if (!drop[idx[i]] && !drop[idx[i + 1]] && !drop[idx[i + 2]]) o.push(idx[i], idx[i + 1], idx[i + 2]); idx = o; } if (!idx.length) continue; // its own weapon stays in the studio
    if (H.sway) { const S = new Float32Array(n), staff = src.findIndex((b) => b.name === 'weaponR'); for (let i = 0; i < n; i++) { let held = 0; for (let k = 0; k < 4; k++) if (A.skinIndex.getComponent(i, k) === staff) held += A.skinWeight.getComponent(i, k); S[i] = held > 0.5 ? 0 : Math.min(1, Math.max(0, (1.02 - P[i * 3 + 1]) / 0.95)); } g.setAttribute('sway', new THREE.BufferAttribute(S, 1)); } // how freely the cloth hangs: not at all at the belt, fully at the hem
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.deleteAttribute('tangent'); g.setIndex(idx);
    g.userData.far = /-far/.test(m.name); fitted.push({ g, material: m.material, bones: to_, inverses: skeleton.boneInverses }); out.push(skinned(rig, H, g, m.material, skeleton));
  }
  if (H.shared) H.fitted = fitted;
  if (H.cape || H.armed) rig.mesh.visible = false; // these bring their own swords along
  return out;
}
function skinned(rig, H, g, material, skeleton) { const live = FACE[material.name], mesh = new THREE.SkinnedMesh(g, live ? live(material, rig.u) : combatMaterial(material, rig.u, H.idol ? 'idol' : H.glow, H.sway || H.cut, H === hero)); mesh.name = 'hero-' + material.name; mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; if (live && /eye|wet/.test(material.name)) mesh.castShadow = false; if ((H.sway || H.cut) && mesh.castShadow) mesh.customDepthMaterial = clothDepth(H.sway && rig.u, material.roughnessMap); rig.mesh.parent.add(mesh); mesh.bind(skeleton, new THREE.Matrix4()); return mesh; }

// Loose cloth: it drifts by itself and trails behind the wearer. uSway.xyz is how far the hem lags in his own space, w sets him apart from his brothers.
const swayGLSL = (s, u) => { Object.assign(s.uniforms, { uSway: u.uSway, uTime: shared.uTime }); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float sway; varying float vSway; uniform vec4 uSway; uniform float uTime;').replace('#include <begin_vertex>', `#include <begin_vertex>
  vSway=sway; { float w=sway*sway,t=uTime+uSway.w; vec3 q=position; transformed+=uSway.xyz*w; transformed.x+=w*(.030*sin(t*1.5+q.y*5.+q.z*6.)+.012*sin(t*3.3+q.y*11.+q.x*9.)); transformed.z+=w*(.034*sin(t*1.2+q.y*4.5+q.x*7.)+.012*sin(t*2.9-q.y*10.+q.x*5.)); }`); };
// Torn hems, fringes and the gaps between strands of hair are cut out of the cloth: the painter leaves no occlusion there (red channel, never below .35 on cloth).
const CUT = (tex) => `if(${tex}.r<.2) discard;`;
const clothDepth = (u, cut) => { const m = new THREE.MeshDepthMaterial(); m.onBeforeCompile = (s) => { if (u) swayGLSL(s, u); s.uniforms.tCut = { value: cut }; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tCut;').replace('#include <map_fragment>', '#ifdef USE_MAP\n ' + CUT('texture2D(tCut,vMapUv)') + '\n#endif'); }; m.customProgramCacheKey = () => (u ? 'sway' : 'cut') + '-depth'; return m; };

// A bare face. Skin: light that enters it comes out again a little further on, red furthest, so shadows end softly and warm, and the pores show in the shine more than in the colour.
const DIFFUSE = 'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );', GLARE = 'float glare=1./(1.+.22*max(max(max(directLight.color.r,directLight.color.g),directLight.color.b)-2.6,0.));'; // her own lantern hangs very near: a face would burn out where cloth does not
const DULL = THREE.ShaderChunk.lights_physical_pars_fragment.replace(DIFFUSE, `{ ${GLARE} reflectedLight.directDiffuse += irradiance*glare*.75*diffuseBRDF*(1.-F); }`), SOFT = THREE.ShaderChunk.lights_physical_pars_fragment.replace(DIFFUSE, `{ ${GLARE} vec3 wrap=vec3(.38,.15,.09); vec3 nl=vec3(dot(normalize(vNormal)*faceDirection_,directLight.direction),vec2(dot(normalize(mix(normalize(vNormal)*faceDirection_,geometryNormal,.55)),directLight.direction)));
  vec3 soft=clamp((nl+wrap)/(1.+wrap),0.,1.); reflectedLight.directDiffuse += soft*soft*(1.+wrap*.5)*directLight.color*glare*diffuseBRDF*(1.-F); }`);
// Hair and the ball of the eye keep the game's material without most of that outline, and without metal: the compressed sheet bleeds some along every cut edge.
const quiet = (rim, cut) => (src, u) => { const m = combatMaterial(src, u, false, cut), base = m.onBeforeCompile; m.onBeforeCompile = (s, r) => { base(s, r); s.fragmentShader = s.fragmentShader.replace('uRim*fr*.55', `uRim*fr*${rim}`).replace('#include <lights_physical_pars_fragment>', cut ? '#include <lights_physical_pars_fragment>' : DULL).replace('#include <lights_physical_fragment>', 'metalnessFactor=0.;\n#include <lights_physical_fragment>'); }; m.customProgramCacheKey = () => 'face-' + src.name; return m; };
const FACE = {
  hair: quiet('.10', true), eye: quiet('0.', false),
  skin: (src, u) => { const m = combatMaterial(src, u), base = m.onBeforeCompile; m.onBeforeCompile = (s, r) => { base(s, r); s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_pars_fragment>', 'const float faceDirection_=1.;\n' + SOFT)
    .replace('#include <map_fragment>', 'if(vMapUv.y<.0125&&length(dFdx(vViewPosition.xy))>.0007) discard;\n#include <map_fragment>') // single lashes and brow hairs only where they are wider than a pixel; the sheet has them painted too
    .replace('#include <lights_physical_fragment>', 'metalnessFactor=0.;\n#include <lights_physical_fragment>')
    .replace('uRim*fr*.55', 'uRim*fr*.06') // the outline of light that suits armour makes a face look like wax
    .replace('#include <aomap_fragment>', '{ float o=clamp((texelRoughness.r-.3)/.7,0.,1.); vec3 o3=pow(vec3(o),vec3(.84,1.,1.05)); reflectedLight.indirectDiffuse*=o3; totalEmissiveRadiance*=o3; reflectedLight.indirectSpecular*=o*o; reflectedLight.directDiffuse*=mix(vec3(1.),o3,.3); if(vMapUv.y<.0125){ reflectedLight.indirectSpecular*=0.; reflectedLight.directSpecular*=0.; } }'); }; m.customProgramCacheKey = () => 'face-skin'; return m; },
  // The eyeball itself is dull; its shine belongs to the clear shell in front of it (`wet`), which is drawn as light alone. Both are darkened under the lids by their vertex colour.
  wet: (src, u) => { const m = src.clone(); Object.assign(m, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, envMapIntensity: 1.3 }); m.color.set(0); m.onBeforeCompile = (s) => { s.uniforms.uDis = u.uDis; s.uniforms.uVeil = u.uVeil || { value: 0 }; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uDis,uVeil;').replace('#include <opaque_fragment>', '{ vec3 V=normalize(vViewPosition); float a=max(dot(normal,normalize(V+vec3(-.42,.62,.55))),0.), b=max(dot(normal,normalize(V+vec3(.55,.25,.6))),0.); outgoingLight+=vec3(.95,.92,.88)*smoothstep(.9935,.9965,a)*.55+vec3(1.,.72,.42)*smoothstep(.996,.998,b)*.16; } outgoingLight*=vColor.r*step(uDis,0.)*(1.-clamp(uVeil*1.4,0.,1.));\n#include <opaque_fragment>'); }; m.customProgramCacheKey = () => 'face-wet'; return m; },
};

// The generated PBR material plus the game's hit flash, dissolve and rim light.
// What shows between his plates is painted almost black and reads as a hole in an empty shell. Give it the look of riveted mail that takes the light.
const MAIL = ` float mail=1.-smoothstep(.006,.03,dot(diffuseColor.rgb,vec3(.3,.6,.1))); vec3 rn=abs(cross(dFdx(vRest),dFdy(vRest))), rw=fwidth(vRest); vec2 q=(rn.y>max(rn.x,rn.z)?vRest.xz:rn.x>rn.z?vRest.zy:vRest.xy)*vec2(62.,74.); float w=max(rw.x,max(rw.y,rw.z))*70.; if(mail>0.){ q.x+=.5*mod(floor(q.y),2.); vec2 f=fract(q)-.5; float d=length(f*vec2(1.,1.15)), far=smoothstep(.25,.9,w), ring=mix(smoothstep(.17,.1,abs(d-.33)),.42,far); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.10,.105,.125)*(.35+1.1*ring),mail); }`;
export function combatMaterial(src, u, glow, cut, mail) {
  const idol = glow === true || glow === 'idol', m = src.clone(); m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u, { uNoise: shared.uNoise, uTime: shared.uTime, uSee: u.uWindow ? shared.uSee : { value: 0 }, uKnight: shared.uPlayer }); if (u.uSway) swayGLSL(s, u); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vRest=position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + (u.uSway ? 'varying float vSway; ' : '') + 'varying vec3 vRest; uniform vec3 uKnight; uniform float uSee,uVeil; uniform vec3 uFlashC,uEdge,uRim; uniform float uFlash,uDis,uGlowP,uTime; uniform sampler2D uNoise;')
      .replace('#include <map_fragment>', '#include <map_fragment>\n ' + SEE_KNIGHT + VEIL + (mail ? MAIL : '') + ' float disN=1.; if(uDis>0.){ disN=texture2D(uNoise,vec2(vRest.x+vRest.z*.7,vRest.y)*.9).r*.8+texture2D(uNoise,vRest.xy*3.).a*.2; if(disN<uDis) discard; }')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + (cut ? '#ifdef USE_ROUGHNESSMAP\n ' + CUT('texelRoughness') + '\n#endif\n' : '') + (mail ? ' roughnessFactor=mix(roughnessFactor,.5,mail);\n' : ''))
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n' + (mail ? ' metalnessFactor=mix(metalnessFactor,.35,mail);\n' : ''))
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n ' + (idol ? 'totalEmissiveRadiance*=uGlowP*(.22+.06*sin(uTime*2.6+vRest.y*5.));' : glow ? 'totalEmissiveRadiance*=uGlowP*(.40+.07*sin(uTime*3.1+vRest.y*7.)+.05*sin(uTime*7.7+vRest.x*11.));' : '') + 'float fr=pow(1.-abs(dot(normalize(vViewPosition),normal)),3.)' + (u.uSway ? '*(1.-.9*smoothstep(0.,.25,vSway))' : '') + '; totalEmissiveRadiance+=diffuseColor.rgb*' + (idol ? 'vec3(.13,.11,.10)' : 'vec3(.09,.10,.13)') + '*(.6+.4*normal.y)+uRim*fr*.55+uFlashC*uFlash*(.17+fr*' + (glow && !idol ? '.7' : '1.3') + '); if(uDis>0.) totalEmissiveRadiance+=uEdge*9.*smoothstep(.07,0.,disN-uDis);');
  }; m.customProgramCacheKey = () => (idol ? 'idol' : glow || 'hero') + (cut ? '-cut' : '') + (mail ? '-mail' : '') + src.name; return m;
}
