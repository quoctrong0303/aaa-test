// Replaces zero-length or non-finite vertex normals with the area-weighted normal of the
// faces around them (falls back to +Y). A zero normal becomes NaN in the shader's normalize(),
// and bloom then smears that NaN across the whole frame.
//   node tools/characters/fixnormals.mjs in.glb out.glb
import { NodeIO } from '@gltf-transform/core';
const [, , inp, out] = process.argv;
const io = new NodeIO(); const doc = await io.read(inp);
for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) {
  const P = p.getAttribute('POSITION').getArray(), Na = p.getAttribute('NORMAL'), N = Na.getArray().slice(), I = p.getIndices().getArray();
  const bad = new Set();
  for (let i = 0; i < N.length / 3; i++) { const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]); if (!(l > 1e-6)) bad.add(i); }
  const acc = new Map([...bad].map(i => [i, [0, 0, 0]]));
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2]; if (!acc.has(a) && !acc.has(b) && !acc.has(c)) continue;
    const e1 = [P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]], e2 = [P[c * 3] - P[a * 3], P[c * 3 + 1] - P[a * 3 + 1], P[c * 3 + 2] - P[a * 3 + 2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    for (const v of [a, b, c]) if (acc.has(v)) { const s = acc.get(v); s[0] += n[0]; s[1] += n[1]; s[2] += n[2]; }
  }
  let fixed = 0;
  for (const [i, s] of acc) { let l = Math.hypot(...s); const v = l > 1e-12 ? s.map(x => x / l) : [0, 1, 0]; N.set(v, i * 3); fixed++; }
  Na.setArray(N); console.log(m.getName(), 'fixed normals:', fixed);
}
await io.write(out, doc);
