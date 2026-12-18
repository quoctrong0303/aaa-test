// Builds a textured glb from bake4.py output (unwelded positions + UVs + atlas maps).
//   node tools/characters/buildglb.mjs <bakeDir> <out.glb> <name> [emissiveStrength=1.6]
import fs from 'fs';
import { Document, NodeIO } from '@gltf-transform/core';
import { weld, normals, prune } from '@gltf-transform/functions';
const [dir, out, name, emArg = '1.6'] = process.argv.slice(2);
const doc = new Document(); const buf = doc.createBuffer();
const rd = (f) => { const b = fs.readFileSync(dir + '/' + f); return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4).slice(); };
const rawPos = rd('bake.pos'), rawUv = rd('bake.uv');
// weld by exact position+uv, so atlas seams stay split but smooth shading works inside each view's region
const map = new Map(), P = [], U = [], idx = new Uint32Array(rawPos.length / 3);
for (let i = 0; i < idx.length; i++) {
  const k = rawPos[i * 3] + ',' + rawPos[i * 3 + 1] + ',' + rawPos[i * 3 + 2] + ',' + rawUv[i * 2] + ',' + rawUv[i * 2 + 1];
  let j = map.get(k);
  if (j === undefined) { j = P.length / 3; map.set(k, j); P.push(rawPos[i * 3], rawPos[i * 3 + 1], rawPos[i * 3 + 2]); U.push(rawUv[i * 2], rawUv[i * 2 + 1]); }
  idx[i] = j;
}
const pos = new Float32Array(P), uv = new Float32Array(U);
// smooth area-weighted normals, accumulated per position (not per index) so seams shade continuously
const nrm = new Float32Array(pos.length), acc = new Map();
const key = (j) => pos[j * 3] + ',' + pos[j * 3 + 1] + ',' + pos[j * 3 + 2];
for (let t = 0; t < idx.length; t += 3) {
  const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
  const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
  const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
  const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  for (const j of [idx[t], idx[t + 1], idx[t + 2]]) { const k = key(j); const s = acc.get(k) || [0, 0, 0]; s[0] += n[0]; s[1] += n[1]; s[2] += n[2]; acc.set(k, s); }
}
for (let j = 0; j < pos.length / 3; j++) { const s = acc.get(key(j)); const l = Math.hypot(...s) || 1; nrm[j * 3] = s[0] / l; nrm[j * 3 + 1] = s[1] / l; nrm[j * 3 + 2] = s[2] / l; }
const tex = (f, mime) => doc.createTexture(f).setImage(fs.readFileSync(dir + '/' + f)).setMimeType(mime);
const mat = doc.createMaterial(name)
  .setBaseColorTexture(tex('atlas_base.jpg', 'image/jpeg'))
  .setMetallicRoughnessTexture(tex('atlas_mr.jpg', 'image/jpeg')).setMetallicFactor(1).setRoughnessFactor(1)
  .setEmissiveTexture(tex('atlas_emissive.png', 'image/png')).setEmissiveFactor([+emArg, +emArg, +emArg]);
const prim = doc.createPrimitive()
  .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(pos).setBuffer(buf))
  .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(nrm).setBuffer(buf))
  .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(uv).setBuffer(buf))
  .setIndices(doc.createAccessor().setType('SCALAR').setArray(idx).setBuffer(buf))
  .setMaterial(mat);
const mesh = doc.createMesh(name).addPrimitive(prim);
doc.createScene().addChild(doc.createNode(name).setMesh(mesh));
// weld merges only vertices identical in position AND uv, so atlas seams stay split
await doc.transform(prune());
await new NodeIO().write(out, doc);
const p = doc.getRoot().listMeshes()[0].listPrimitives()[0];
console.log('wrote', out, (fs.statSync(out).size / 1048576).toFixed(2), 'MB, verts', p.getAttribute('POSITION').getCount(), 'tris', p.getIndices().getCount() / 3);
