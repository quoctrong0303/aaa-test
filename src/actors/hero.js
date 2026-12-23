// Puts a generated GLB character on the game's own IK skeleton. The model is re-posed once, at
// load, from its A-pose to the rig's bind pose, so every existing move, hitbox and effect applies.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { shared } from '../gfx/materials.js';
import knight from '../assets/knight.glb?url';
import azrael from '../assets/azrael.glb?url';
import sera from '../assets/sera.glb?url';
import thrall from '../assets/thrall.glb?url';
import husk from '../assets/husk.glb?url';

const V3 = THREE.Vector3, Q4 = THREE.Quaternion, FINGER = /^(thumb|index|middle|ring|pinky)(\d)([LR])$/;
const RIG = ['hips', 'spine', 'chest', 'neck', 'head', ...['R', 'L'].flatMap((s) => ['upper', 'fore', 'hand', 'thigh', 'shin', 'foot'].map((n) => n + s))];
const basis = (y, z) => { const a = y.clone().normalize(), c = z.clone().addScaledVector(a, -z.dot(a)).normalize(); return new Q4().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new V3().crossVectors(a, c), a, c)); };

export let hero = null, idol = null, keeper = null, guard = null;
/** Without an id: the game's own hero (tools/character/blender/eclipse_knight.py). With one: public/characters/<id>/character.glb. Resolves to null when it cannot be used, so the built-in hero remains. */
export async function loadHero(id) {
  if (id === 'classic' || !/^[\w-]{0,80}$/.test(id || '')) return null;
  return (hero = { id, cape: !id, ...(await loadModel(id ? `./characters/${id}/character.glb` : knight)) });
}
/** The last boss (eclipse_knight.py --who azrael); `classic` keeps the stand-in built from primitives. */
export async function loadIdol(id) { if (id === 'classic') return null; const m = await loadModel(azrael); m.dims.grip = -0.3; return (idol = { cape: true, idol: true, ...m }); }
/** The lantern-bearer (eclipse_knight.py --who sera). The game keeps her lantern; `classic` keeps the stand-in built from primitives. */
export async function loadKeeper(id) { return id === 'classic' ? null : (keeper = await loadModel(sera)); }
/** The common enemy, the thrall in the brass mask (--who thrall), who gets his sword from the game. `burnt` is the burnt soldier (eclipse_knight.py --who husk): he carries his own sword and has a lighter mesh for the distance. Ten walk at once, so they share one mesh and one set of textures. */
export async function loadThrall(id) { return id === 'classic' ? null : (guard = id === 'burnt' ? { shared: true, armed: true, glow: 'burnt', ...(await loadModel(husk)) } : { shared: true, ...(await loadModel(thrall)) }); }

async function loadModel(url) {
  const g = await new GLTFLoader().loadAsync(url), root = g.scene, J = {}; root.updateMatrixWorld(true); const meshes = []; root.traverse((o) => { if (o.isBone) J[o.name] = o.getWorldPosition(new V3()); if (o.isSkinnedMesh) meshes.push(o); });
  const missing = RIG.filter((n) => !J[n]); if (missing.length) throw new Error(`The model lacks the bones ${missing.join(', ')}`);
  const y = (a, b) => J[b].y - J[a].y, d = (a, b) => J[a].distanceTo(J[b]);
  const dims = { hipH: J.hips.y, spine: y('hips', 'spine'), chest: y('spine', 'chest'), neck: y('chest', 'neck'), head: y('neck', 'head'), shW: J.upperL.x, shY: y('chest', 'upperL'), upper: d('upperL', 'foreL'), fore: d('foreL', 'handL'), hipW: J.thighL.x, thigh: d('thighL', 'shinL'), shin: d('shinL', 'footL'), ankle: J.footL.y };
  return { J, dims, meshes };
}

/** Swaps the rig's stand-in mesh for the hero, keeping the Godslayer sword that `rig` was built with. */
export function dressRig(rig, H = hero) {
  if (H.fitted && H.armed) rig.mesh.visible = false; if (H.fitted) return H.fitted.map(({ g, material, bones, inverses }) => skinned(rig, H, g, material, new THREE.Skeleton(bones.map((k) => rig.mesh.skeleton.bones[k]), inverses)));
  const { J, meshes } = H, names = Object.keys(rig.b), at = {}, turn = {}; rig.group.updateMatrixWorld(true); for (const n of names) at[n] = rig.b[n].getWorldPosition(new V3()).sub(rig.group.position); const I = new Q4();
  for (const s of ['R', 'L']) {
    const k = s === 'L' ? 1 : -1, arm = J['hand' + s].clone().sub(J['upper' + s]).normalize(), fwd = new V3(0, 0, 1), flex = new V3(0, 0, -1), from = basis(arm, fwd); turn['upper' + s] = turn['fore' + s] = basis(new V3(0, -1, 0), flex).multiply(from.clone().invert());
    // the rig folds its elbows towards -Z, so that is where the front of the arm has to face
    // right fist: thumb side along the blade (+Y), knuckles towards the cutting edge (+X); left hand hangs free
    const grip = basis(new V3(1, 0, 0), new V3(0, 1, 0)).multiply(from.clone().invert()), free = basis(new V3(0, -1, 0), flex).multiply(from.clone().invert()); turn['hand' + s] = s === 'R' ? grip : free; if (s === 'L') rig.gripL = grip.clone().multiply(free.clone().invert());
    const leg = J['foot' + s].clone().sub(J['thigh' + s]).setZ(0).normalize(); if (Math.abs(leg.x) > 0.02) turn['thigh' + s] = turn['shin' + s] = new Q4().setFromUnitVectors(leg, new V3(0, -1, 0)); // modelled with his feet apart
    const curl = s === 'R' ? 1 : 0.62; for (const f of ['thumb', 'index', 'middle', 'ring', 'pinky']) { let q = turn['hand' + s], pr = 'hand' + s; for (let i = 1; i <= 3; i++) { const n = f + i + s; if (!J[n]) break; const ax = f === 'thumb' ? arm.clone().multiplyScalar(0.9).add(new V3(0, 0, -0.35)).normalize() : new V3(0, 0, -k), an = curl * (f === 'thumb' ? [0.12, 0.55, 0.65] : [1.3, 1.62, 1.05])[i - 1]; q = q.clone().multiply(new Q4().setFromAxisAngle(ax, an)); turn[n] = q; at[n] = J[n].clone().sub(J[pr]).applyQuaternion(turn[pr]).add(at[pr]); pr = n; } }
  }
  const to = (n) => (names.includes(n) ? n : (H.cape || H.armed) && n === 'weaponR' ? 'handR' : FINGER.test(n) ? 'hand' + n.at(-1) : /^cape/.test(n) ? (n === 'cape3' ? 'hips' : 'chest') : /^hair/.test(n) ? (n === 'hair2' ? 'chest' : 'head') : null);
  const out = [], fitted = [], one = new V3(1, 1, 1), p = new V3(), base = rig.mesh.skeleton;
  for (const m of meshes) {
    const src = m.skeleton.bones, A = m.geometry.attributes, n = A.position.count; if (!A.skinIndex) continue;
    // Each vertex is skinned once, straight from the pose it was modelled in: every bone of the model follows its rig bone through its own bind matrix.
    const mats = src.map((b) => { const w = to(b.name); if (!w) return null; const k = turn[b.name] || at[b.name] ? b.name : w, r = turn[k] || turn[w] || I, o = at[k] || at[w], j = J[k] || J[w]; return new THREE.Matrix4().compose(o, r, one).multiply(new THREE.Matrix4().makeTranslation(-j.x, -j.y, -j.z)); });
    const to_ = src.map((b, i) => (mats[i] ? names.indexOf(to(b.name)) : 0)), skeleton = new THREE.Skeleton(to_.map((k) => base.bones[k]), to_.map((k, i) => (mats[i] ? base.boneInverses[k].clone().multiply(mats[i]) : new THREE.Matrix4())));
    const g = m.geometry.clone(), drop = new Uint8Array(n), P = new Float32Array(n * 3), N = new Float32Array(n * 3), rest = new THREE.Matrix4().multiplyMatrices(src[0].matrixWorld, m.skeleton.boneInverses[0]).multiply(m.bindMatrix); g.morphAttributes = {};
    for (let i = 0; i < n; i++) { p.fromBufferAttribute(A.position, i).applyMatrix4(rest).toArray(P, i * 3); p.fromBufferAttribute(A.normal, i).transformDirection(rest).toArray(N, i * 3); for (let k = 0; k < 4; k++) if (A.skinWeight.getComponent(i, k) && !mats[A.skinIndex.getComponent(i, k)]) drop[i] = 1; }
    let idx = Array.from(m.geometry.index.array); if (drop.some(Boolean)) { const o = []; for (let i = 0; i < idx.length; i += 3) if (!drop[idx[i]] && !drop[idx[i + 1]] && !drop[idx[i + 2]]) o.push(idx[i], idx[i + 1], idx[i + 2]); idx = o; } if (!idx.length) continue; // its own weapon stays in the studio
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.deleteAttribute('tangent'); g.setIndex(idx);
    g.userData.far = /-far/.test(m.name); fitted.push({ g, material: m.material, bones: to_, inverses: skeleton.boneInverses }); out.push(skinned(rig, H, g, m.material, skeleton));
  }
  if (H.shared) H.fitted = fitted;
  if (H.cape || H.armed) rig.mesh.visible = false; // these bring their own swords along
  return out;
}
function skinned(rig, H, g, material, skeleton) { const mesh = new THREE.SkinnedMesh(g, combatMaterial(material, rig.u, H.idol ? 'idol' : H.glow)); mesh.name = 'hero-' + material.name; mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; rig.mesh.parent.add(mesh); mesh.bind(skeleton, new THREE.Matrix4()); return mesh; }

// The generated PBR material plus the game's hit flash, dissolve and rim light.
export function combatMaterial(src, u, glow) {
  const idol = glow === true || glow === 'idol', m = src.clone(); m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u, { uNoise: shared.uNoise, uTime: shared.uTime }); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vRest=position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest; uniform vec3 uFlashC,uEdge,uRim; uniform float uFlash,uDis,uGlowP,uTime; uniform sampler2D uNoise;')
      .replace('#include <map_fragment>', '#include <map_fragment>\n float disN=1.; if(uDis>0.){ disN=texture2D(uNoise,vec2(vRest.x+vRest.z*.7,vRest.y)*.9).r*.8+texture2D(uNoise,vRest.xy*3.).a*.2; if(disN<uDis) discard; }')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n ' + (idol ? 'totalEmissiveRadiance*=uGlowP*(.22+.06*sin(uTime*2.6+vRest.y*5.));' : glow ? 'totalEmissiveRadiance*=uGlowP*(.40+.07*sin(uTime*3.1+vRest.y*7.)+.05*sin(uTime*7.7+vRest.x*11.));' : '') + 'float fr=pow(1.-abs(dot(normalize(vViewPosition),normal)),3.); totalEmissiveRadiance+=diffuseColor.rgb*' + (idol ? 'vec3(.13,.11,.10)' : 'vec3(.09,.10,.13)') + '*(.6+.4*normal.y)+uRim*fr*.55+uFlashC*uFlash*(.07+fr*' + (glow && !idol ? '.7' : '1.3') + '); if(uDis>0.) totalEmissiveRadiance+=uEdge*9.*smoothstep(.07,0.,disN-uDis);');
  }; m.customProgramCacheKey = () => (idol ? 'idol' : glow || 'hero') + src.name; return m;
}
