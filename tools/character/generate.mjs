// Command-line version of the studio's generation steps (Node 22+):
//   node tools/character/generate.mjs --desc "a chibi knight in silver armour" --out knight.glb
//   node tools/character/generate.mjs --image ref.png --out hero.glb [--rig]
// Set HF_TOKEN to a Hugging Face read token for ZeroGPU quota. Behind a proxy, run with
// NODE_USE_ENV_PROXY=1. --rig also fits the game skeleton and writes <out>.rig.json
// (bones, joints and weights) for inspection; the studio page writes the rigged GLB itself.
import fs from 'fs';
import { generateConcept, imageTo3D } from '../../src/studio/hf.js';

const arg = (k) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : undefined; };
const token = process.env.HF_TOKEN || undefined;
const out = arg('out') || 'character.glb';
const log = (m) => console.log(m.stage, m.queue && m.position != null ? `queue ${m.position + 1}` : '', m.progress_data?.[0]?.desc || '');

let image;
if (arg('image')) image = new Blob([fs.readFileSync(arg('image'))]);
else if (arg('desc')) {
  image = await generateConcept(arg('desc'), { token, seed: +(arg('seed') || 0), onStatus: log });
  fs.writeFileSync(out.replace(/\.glb$/, '') + '.concept.webp', Buffer.from(await image.arrayBuffer()));
} else { console.error('give --desc or --image'); process.exit(1); }

const r = await imageTo3D(image, { token, octree: +(arg('detail') || 384), seed: +(arg('seed') || 1234), onStatus: log });
fs.writeFileSync(out, Buffer.from(r.glb));
console.log('wrote', out, (r.glb.byteLength / 1048576).toFixed(1), 'MB');

if (process.argv.includes('--rig')) {
  const { NodeIO } = await import('@gltf-transform/core');
  const { autoRig } = await import('../../src/studio/autorig.js');
  const doc = await new NodeIO().readBinary(new Uint8Array(r.glb));
  const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
  const res = autoRig(prim.getAttribute('POSITION').getArray(), prim.getIndices().getArray());
  fs.writeFileSync(out.replace(/\.glb$/, '') + '.rig.json', JSON.stringify({ report: res.report, bones: res.bones }, null, 1));
  console.log(res.report);
}
