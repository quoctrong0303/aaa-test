// Adds a skeleton and skin weights (from skin.py) to a glb whose single mesh is in rest pose.
//   node tools/characters/skin.mjs <in.glb> <skin prefix> <out.glb>
import fs from 'fs';
import { NodeIO } from '@gltf-transform/core';
import { prune } from '@gltf-transform/functions';
const [src, pre, out] = process.argv.slice(2);
const io = new NodeIO(); const doc = await io.read(src);
const buf = doc.getRoot().listBuffers()[0];
const bones = JSON.parse(fs.readFileSync(pre + '.bones.json', 'utf8'));
const rd = (f, T) => { const b = fs.readFileSync(pre + f); return new T(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };
const joints = rd('.joints', Uint16Array), weights = rd('.weights', Float32Array);
const meshNode = doc.getRoot().listNodes().find(n => n.getMesh());
const prim = meshNode.getMesh().listPrimitives()[0];
if (prim.getAttribute('POSITION').getCount() * 4 !== joints.length) throw new Error('vertex count mismatch');
if (fs.existsSync(pre + '.idx')) prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(rd('.idx', Uint32Array)).setBuffer(buf));
prim.setAttribute('JOINTS_0', doc.createAccessor().setType('VEC4').setArray(joints).setBuffer(buf));
prim.setAttribute('WEIGHTS_0', doc.createAccessor().setType('VEC4').setArray(weights).setBuffer(buf));
const nodes = bones.names.map((n, i) => {
  const h = bones.heads[i], p = bones.parents[i] === null ? [0, 0, 0] : bones.heads[bones.names.indexOf(bones.parents[i])];
  return doc.createNode(n).setTranslation([h[0] - p[0], h[1] - p[1], h[2] - p[2]]);
});
bones.names.forEach((n, i) => { const p = bones.parents[i]; if (p !== null) nodes[bones.names.indexOf(p)].addChild(nodes[i]); });
const ibm = new Float32Array(bones.names.length * 16);
bones.heads.forEach((h, i) => { const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -h[0], -h[1], -h[2], 1]; ibm.set(m, i * 16); });
const skin = doc.createSkin('ExecutionerRig').setSkeleton(nodes[0]).setInverseBindMatrices(doc.createAccessor().setType('MAT4').setArray(ibm).setBuffer(buf));
nodes.forEach(n => skin.addJoint(n));
meshNode.setSkin(skin);
doc.getRoot().listScenes()[0].addChild(nodes[0]);
await doc.transform(prune({ keepLeaves: true }));
await io.write(out, doc);
console.log('wrote', out, (fs.statSync(out).size / 1048576).toFixed(2), 'MB,', nodes.length, 'bones');
