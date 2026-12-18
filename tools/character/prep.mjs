import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, textureCompress } from '@gltf-transform/functions';
import sharp from 'sharp';
const [inp, out] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(inp);
const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
const P = prim.getAttribute('POSITION').getArray(), I = prim.getIndices().getArray();
const n = P.length / 3;
// smooth normals across UV seams: accumulate area-weighted face normals per unique position
const key = (i) => `${Math.round(P[i*3]*1e5)},${Math.round(P[i*3+1]*1e5)},${Math.round(P[i*3+2]*1e5)}`;
const map = new Map(), id = new Int32Array(n);
for (let i = 0; i < n; i++) { const k = key(i); if (!map.has(k)) map.set(k, map.size); id[i] = map.get(k); }
const acc = new Float64Array(map.size * 3);
for (let t = 0; t < I.length; t += 3) {
  const a = I[t]*3, b = I[t+1]*3, c = I[t+2]*3;
  const ux = P[b]-P[a], uy = P[b+1]-P[a+1], uz = P[b+2]-P[a+2], vx = P[c]-P[a], vy = P[c+1]-P[a+1], vz = P[c+2]-P[a+2];
  const nx = uy*vz-uz*vy, ny = uz*vx-ux*vz, nz = ux*vy-uy*vx;
  for (const v of [I[t], I[t+1], I[t+2]]) { const j = id[v]*3; acc[j] += nx; acc[j+1] += ny; acc[j+2] += nz; }
}
const N = new Float32Array(n * 3);
for (let i = 0; i < n; i++) { const j = id[i]*3; const l = Math.hypot(acc[j], acc[j+1], acc[j+2]) || 1; N[i*3] = acc[j]/l; N[i*3+1] = acc[j+1]/l; N[i*3+2] = acc[j+2]/l; }
const na = doc.createAccessor().setType('VEC3').setArray(N).setBuffer(doc.getRoot().listBuffers()[0]);
prim.setAttribute('NORMAL', na);
console.log('tris', I.length/3, 'verts', n, 'unique pos', map.size);
await doc.transform(dedup(), prune(), textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 90 }));
await io.write(out, doc);
