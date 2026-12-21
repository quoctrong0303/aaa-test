// Cleans a Hunyuan3D shape whose base plate is fused to the boots: drops the plate's horizontal faces in its slab (-0.431..-0.417) and outside the footprint, keeps only the main island, then decimates.
// floating islands, then decimates for real-time use (meshoptimizer, error-bounded).
//   node tools/characters/clean.mjs <shape.glb> <out.glb> [plateTopY=-0.612] [targetTris=80000]
import fs from 'fs';
import { NodeIO } from '@gltf-transform/core';
import { weld, simplify, prune, dedup } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
const [src, out, cutArg = '-0.612', tgtArg = '80000'] = process.argv.slice(2);
const cut = +cutArg, target = +tgtArg;
const io = new NodeIO();
const doc = await io.read(src);
await doc.transform(weld());
for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) {
  const pos = p.getAttribute('POSITION').getArray();
  const idx = p.getIndices().getArray();
  // 1. drop triangles lying in the plate slab
  let keep = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    { const ys=[pos[a*3+1],pos[b*3+1],pos[c*3+1]]; if (ys.every(y => y > -0.4312 && y < -0.4170)) { const P=(v)=>[pos[v*3],pos[v*3+1],pos[v*3+2]]; const A=P(a),B=P(b),C=P(c); const u=[B[0]-A[0],B[1]-A[1],B[2]-A[2]], w=[C[0]-A[0],C[1]-A[1],C[2]-A[2]]; const n=[u[1]*w[2]-u[2]*w[1],u[2]*w[0]-u[0]*w[2],u[0]*w[1]-u[1]*w[0]]; const L=Math.hypot(...n)||1; if (Math.abs(n[1])/L > 0.7) continue; } if (ys.every(y => y < -0.4170) && [a,b,c].some(v => Math.abs(pos[v*3])>0.3 || Math.abs(pos[v*3+2])>0.3)) continue; }
    keep.push(a, b, c);
  }
  // 2. connected components (union-find over shared vertices); keep islands >= 0.5% of tris
  const n = pos.length / 3, par = new Int32Array(n).map((_, i) => i);
  const f = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  for (let t = 0; t < keep.length; t += 3) { const r = f(keep[t]); par[f(keep[t + 1])] = r; par[f(keep[t + 2])] = r; }
  const cnt = new Map();
  for (let t = 0; t < keep.length; t += 3) { const r = f(keep[t]); cnt.set(r, (cnt.get(r) || 0) + 1); }
  const total = keep.length / 3, big = new Set([...cnt].filter(([, c]) => c >= total * 0.05).map(([r]) => r));
  console.log('islands', cnt.size, 'kept', big.size, [...cnt.values()].sort((a, b) => b - a).slice(0, 6));
  const fin = [];
  for (let t = 0; t < keep.length; t += 3) if (big.has(f(keep[t]))) fin.push(keep[t], keep[t + 1], keep[t + 2]);
  p.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(fin)));
  console.log('tris', idx.length / 3, '->', fin.length / 3);
}
await doc.transform(prune(), dedup());
const cur = doc.getRoot().listMeshes()[0].listPrimitives()[0].getIndices().getCount() / 3;
await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: target / cur, error: 0.002 }), prune());
const p0 = doc.getRoot().listMeshes()[0].listPrimitives()[0];
console.log('simplified tris', p0.getIndices().getCount() / 3, 'verts', p0.getAttribute('POSITION').getCount());
await io.write(out, doc);
