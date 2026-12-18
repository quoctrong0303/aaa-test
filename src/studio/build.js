// Mesh extraction, skinned-character assembly and GLB export for the Character Studio.
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

// one triangle soup from a generated scene (world transforms applied); the first textured
// material is kept: image-to-3D models bake everything into one atlas
export function extractMesh(root) {
  root.updateMatrixWorld(true);
  const parts = [];
  root.traverse((o) => { if (o.isMesh && o.geometry?.attributes.position) parts.push(o); });
  if (!parts.length) throw new Error('The file has no mesh');
  let nV = 0, nI = 0;
  for (const m of parts) { nV += m.geometry.attributes.position.count; nI += m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count; }
  const P = new Float32Array(nV * 3), UV = new Float32Array(nV * 2), I = new Uint32Array(nI);
  let vo = 0, io = 0, material = null, hasUV = false;
  const v = new THREE.Vector3();
  for (const m of parts) {
    const g = m.geometry, pos = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld); P.set([v.x, v.y, v.z], (vo + i) * 3); if (uv) { UV[(vo + i) * 2] = uv.getX(i); UV[(vo + i) * 2 + 1] = uv.getY(i); } }
    if (uv) hasUV = true;
    if (g.index) for (let i = 0; i < g.index.count; i++) I[io++] = g.index.getX(i) + vo; else for (let i = 0; i < pos.count; i++) I[io++] = i + vo;
    const mat = Array.isArray(m.material) ? m.material[0] : m.material;
    if (!material || (!material.map && mat.map)) material = mat;
    vo += pos.count;
  }
  return { positions: P, uvs: hasUV ? UV : null, indices: I, material, triangles: nI / 3, vertices: nV };
}

const DOMINANT = ['#e05a47', '#e8a23c', '#d9d24a', '#7fc04f', '#3fb6a0', '#3a8fd9', '#6a63d6', '#b45bc9', '#d95a9a'];

// the rigged character as a three.js scene, ready to view or export
export function buildCharacter(mesh, rig, name = 'Character') {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(rig.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(rig.normals, 3));
  if (mesh.uvs) geo.setAttribute('uv', new THREE.BufferAttribute(mesh.uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(rig.joints, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(rig.weights, 4));
  geo.computeBoundingSphere();

  // generated metal/roughness maps are unreliable (Hunyuan marks whole regions metal), so the
  // export keeps the roughness channel and a zero metal factor; the game re-derives materials
  const src = mesh.material || {};
  const mat = new THREE.MeshStandardMaterial({ map: src.map || null, roughnessMap: src.roughnessMap || src.metalnessMap || null, roughness: 1, metalness: 0, color: src.map ? 0xffffff : (src.color || 0xbbbbbb) });
  if (mat.map) { mat.map.colorSpace = THREE.SRGBColorSpace; mat.map.userData.mimeType = 'image/jpeg'; }
  if (mat.roughnessMap) mat.roughnessMap.userData.mimeType = 'image/jpeg';

  const bones = {}, list = [];
  for (const b of rig.bones) {
    const bone = new THREE.Bone(); bone.name = b.name;
    const ph = b.parent ? rig.bones.find((x) => x.name === b.parent).head : [0, 0, 0];
    bone.position.set(b.head[0] - ph[0], b.head[1] - ph[1], b.head[2] - ph[2]);
    bones[b.name] = bone; list.push(bone);
    if (b.parent) bones[b.parent].add(bone);
  }
  const scene = new THREE.Scene(); scene.name = name;
  const skinned = new THREE.SkinnedMesh(geo, mat); skinned.name = name;
  const rootBone = list.find((b) => !b.parent || !b.parent.isBone);
  scene.add(rootBone); scene.add(skinned);
  scene.updateMatrixWorld(true);
  skinned.bind(new THREE.Skeleton(list));
  skinned.castShadow = true; skinned.receiveShadow = true;

  // a lamp point on the chest's front surface for the game's lantern
  const chest = rig.bones.find((b) => b.name === 'chest').head, P = rig.positions;
  let zf = chest[2];
  for (let i = 0; i < P.length; i += 3) if (Math.abs(P[i + 1] - chest[1]) < 0.03 && Math.abs(P[i] - (chest[0] + 0.05)) < 0.03 && P[i + 2] > zf) zf = P[i + 2];
  scene.userData = {
    boneTails: Object.fromEntries(rig.bones.map((b) => [b.name, b.tail])),
    eclipse: { profile: 'generic', name, lantern: [0.05, 0, zf - chest[2] + 0.012], report: rig.report, bones: rig.bones.map((b) => [b.name, b.active]) },
  };

  // dominant-bone colours for the weight view
  const col = new Float32Array(rig.positions.length), c = new THREE.Color();
  for (let i = 0; i < rig.joints.length / 4; i++) {
    let k = 0; for (let j = 1; j < 4; j++) if (rig.weights[i * 4 + j] > rig.weights[i * 4 + k]) k = j;
    c.set(DOMINANT[rig.joints[i * 4 + k] % DOMINANT.length]).lerp(new THREE.Color('#ffffff'), 1 - rig.weights[i * 4 + k]);
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return { scene, skinned, bones };
}

export async function exportGLB(scene) {
  // vertex colours are a viewer aid, not part of the asset
  const g = scene.children.find((o) => o.isSkinnedMesh).geometry, colour = g.getAttribute('color');
  g.deleteAttribute('color');
  try {
    return await new GLTFExporter().parseAsync(scene, { binary: true, maxTextureSize: 2048 });
  } finally { g.setAttribute('color', colour); }
}
