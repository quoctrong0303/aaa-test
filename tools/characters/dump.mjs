// Dumps a glb's first primitive to raw POSITION (f32) and index (u32) files for offline baking.
import fs from 'fs';
import { NodeIO } from '@gltf-transform/core';
const [src, outPrefix] = process.argv.slice(2);
const doc = await new NodeIO().read(src);
const p = doc.getRoot().listMeshes()[0].listPrimitives()[0];
fs.writeFileSync(outPrefix + '.pos', Buffer.from(new Float32Array(p.getAttribute('POSITION').getArray()).buffer));
fs.writeFileSync(outPrefix + '.idx', Buffer.from(new Uint32Array(p.getIndices().getArray()).buffer));
