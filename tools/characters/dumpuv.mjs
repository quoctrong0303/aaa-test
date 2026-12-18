// Dumps POSITION, TEXCOORD_0 (f32) and indices (u32) of a glb's first primitive, plus its base colour image.
import fs from 'fs';
import { NodeIO } from '@gltf-transform/core';
const [src, outPrefix] = process.argv.slice(2);
const doc = await new NodeIO().read(src);
const p = doc.getRoot().listMeshes()[0].listPrimitives()[0];
fs.writeFileSync(outPrefix + '.pos', Buffer.from(new Float32Array(p.getAttribute('POSITION').getArray()).buffer));
fs.writeFileSync(outPrefix + '.uv', Buffer.from(new Float32Array(p.getAttribute('TEXCOORD_0').getArray()).buffer));
fs.writeFileSync(outPrefix + '.idx', Buffer.from(new Uint32Array(p.getIndices().getArray()).buffer));
fs.writeFileSync(outPrefix + '.base.jpg', p.getMaterial().getBaseColorTexture().getImage());
