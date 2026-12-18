// Geodesic voxel binding (Dionne & de Lasa 2013): weights from geodesic distance through the solid voxelised body.
// Kept for reproducibility: the hand-placed bones.json rig that produced public/char/vessa.glb.
// Needs @gltf-transform/core and @gltf-transform/extensions (npm i -D). New characters use the
// automatic fitter in src/studio/autorig.js instead.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import fs from 'fs';
const [inp, out] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(inp);
const root = doc.getRoot();
const meshNode = root.listNodes().find(n => n.getMesh());
const prim = meshNode.getMesh().listPrimitives()[0];
const P = prim.getAttribute('POSITION').getArray(), I = prim.getIndices().getArray();
const nV = P.length / 3;

// ---- skeleton in source model units (y up, +z front, character right = -x) ----
const B = JSON.parse(fs.readFileSync(new URL('./bones.json', import.meta.url)));
const byName = Object.fromEntries(B.map((b, i) => [b.name, i]));

// ---- voxelise ----
const h = 0.0075, pad = 4;
let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
for (let i = 0; i < nV; i++) for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], P[i*3+a]); mx[a] = Math.max(mx[a], P[i*3+a]); }
const o = mn.map(v => v - pad * h);
const nx = Math.ceil((mx[0] - o[0]) / h) + pad, ny = Math.ceil((mx[1] - o[1]) / h) + pad, nz = Math.ceil((mx[2] - o[2]) / h) + pad;
const N = nx * ny * nz, vox = new Uint8Array(N); // 1 surface, 2 exterior
const vi = (x, y, z) => x + nx * (y + ny * z);
const toV = (p) => [Math.floor((p[0] - o[0]) / h), Math.floor((p[1] - o[1]) / h), Math.floor((p[2] - o[2]) / h)];
for (let t = 0; t < I.length; t += 3) {
  const A = [P[I[t]*3], P[I[t]*3+1], P[I[t]*3+2]], Bv = [P[I[t+1]*3], P[I[t+1]*3+1], P[I[t+1]*3+2]], C = [P[I[t+2]*3], P[I[t+2]*3+1], P[I[t+2]*3+2]];
  const L = Math.max(Math.hypot(...A.map((v, k) => v - Bv[k])), Math.hypot(...A.map((v, k) => v - C[k])), Math.hypot(...Bv.map((v, k) => v - C[k])));
  const s = Math.max(1, Math.ceil(L / (h * 0.4)));
  for (let i = 0; i <= s; i++) for (let j = 0; j <= s - i; j++) {
    const u = i / s, v = j / s, w = 1 - u - v;
    const [x, y, z] = toV([A[0]*w + Bv[0]*u + C[0]*v, A[1]*w + Bv[1]*u + C[1]*v, A[2]*w + Bv[2]*u + C[2]*v]);
    vox[vi(x, y, z)] = 1;
  }
}
// flood exterior
{ const q = new Int32Array(N); let qh = 0, qt = 0; q[qt++] = 0; vox[0] = 2;
  while (qh < qt) { const c = q[qh++]; const x = c % nx, y = ((c / nx) | 0) % ny, z = (c / (nx * ny)) | 0;
    for (const [dx, dy, dz] of [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]]) { const X = x+dx, Y = y+dy, Z = z+dz;
      if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz) continue; const k = vi(X, Y, Z); if (vox[k] === 0) { vox[k] = 2; q[qt++] = k; } } } }
let solid = 0; for (let i = 0; i < N; i++) if (vox[i] !== 2) solid++;
console.log('grid', nx, ny, nz, 'solid voxels', solid);

// ---- Dijkstra per bone through solid voxels (26-neighbourhood) ----
const nb = []; for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy || dz) nb.push([dx, dy, dz, Math.hypot(dx, dy, dz)]);
const dist = B.map(() => null);
function segPts(a, b) { const pts = []; const L = Math.hypot(b[0]-a[0], b[1]-a[1], b[2]-a[2]); const s = Math.max(2, Math.ceil(L / (h * 0.5)));
  for (let i = 0; i <= s; i++) pts.push(a.map((v, k) => v + (b[k] - v) * i / s)); return pts; }
for (let bi = 0; bi < B.length; bi++) {
  const b = B[bi]; const d = new Float32Array(N).fill(1e9);
  // heap
  const hk = new Int32Array(N * 2), hv = new Float32Array(N * 2); let hs = 0;
  const push = (k, v) => { let i = hs++; while (i > 0) { const p = (i - 1) >> 1; if (hv[p] <= v) break; hk[i] = hk[p]; hv[i] = hv[p]; i = p; } hk[i] = k; hv[i] = v; };
  let popK = 0, popV = 0;
  const pop = () => { popK = hk[0]; popV = hv[0]; hs--; const k = hk[hs], v = hv[hs]; let i = 0; for (;;) { const l = 2*i+1; if (l >= hs) break; let m = l; if (l + 1 < hs && hv[l+1] < hv[l]) m = l + 1; if (hv[m] >= v) break; hk[i] = hk[m]; hv[i] = hv[m]; i = m; } hk[i] = k; hv[i] = v; };
  let seeded = 0;
  for (const p of segPts(b.head, b.tail)) { const [x, y, z] = toV(p); if (x<0||y<0||z<0||x>=nx||y>=ny||z>=nz) continue; const k = vi(x, y, z); if (vox[k] !== 2 && d[k] > 0) { d[k] = 0; push(k, 0); seeded++; } }
  if (!seeded) { // snap to nearest solid voxel of the segment midpoint
    const m = toV(b.head.map((v, k) => (v + b.tail[k]) / 2)); let best = -1, bd = 1e9;
    for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const k = vi(x, y, z); if (vox[k] === 2) continue; const dd = (x-m[0])**2 + (y-m[1])**2 + (z-m[2])**2; if (dd < bd) { bd = dd; best = k; } }
    d[best] = 0; push(best, 0); console.log('snapped', b.name, Math.sqrt(bd) * h);
  }
  const CUT = 0.6;
  while (hs) { pop(); const c = popK, v = popV; if (v > d[c]) continue; if (v > CUT) break; const x = c % nx, y = ((c / nx) | 0) % ny, z = (c / (nx * ny)) | 0;
    for (const [dx, dy, dz, w] of nb) { const X = x+dx, Y = y+dy, Z = z+dz; if (X<0||Y<0||Z<0||X>=nx||Y>=ny||Z>=nz) continue; const k = vi(X, Y, Z); if (vox[k] === 2) continue; const nv = v + w * h; if (nv < d[k]) { d[k] = nv; push(k, nv); } } }
  dist[bi] = d; console.log('bone', b.name);
  if (!seeded) {}
}
// ---- weights per vertex ----
const J = new Uint16Array(nV * 4), W = new Float32Array(nV * 4);
const lam = 4.0, alpha = 0.5;
let unbound = 0;
for (let i = 0; i < nV; i++) {
  const p = [P[i*3], P[i*3+1], P[i*3+2]]; const [x, y, z] = toV(p);
  // vertex voxel may sit on the exterior side: take the min over its 3x3x3 neighbourhood
  const ws = [];
  for (let bi = 0; bi < B.length; bi++) { let dm = 1e9;
    for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x+dx, Y = y+dy, Z = z+dz; if (X<0||Y<0||Z<0||X>=nx||Y>=ny||Z>=nz) continue; const v = dist[bi][vi(X, Y, Z)]; if (v < dm) dm = v; }
    if (dm < 1e8) { const dd = Math.max(dm, h * 0.5) / 0.1; ws.push([bi, Math.pow((1 - alpha) * dd + alpha * dd * dd, -lam)]); } }
  ws.sort((a, b) => b[1] - a[1]); const top = ws.slice(0, 4); const s = top.reduce((a, w) => a + w[1], 0);
  if (!top.length) { unbound++;
    let bb = 0, bd = 1e9;
    for (let bi = 0; bi < B.length; bi++) { const a = B[bi].head, c = B[bi].tail; const ab = c.map((v, k) => v - a[k]), ap = p.map((v, k) => v - a[k]);
      const tt = Math.max(0, Math.min(1, (ab[0]*ap[0] + ab[1]*ap[1] + ab[2]*ap[2]) / (ab[0]**2 + ab[1]**2 + ab[2]**2)));
      const dd = Math.hypot(...ap.map((v, k) => v - ab[k] * tt)); if (dd < bd) { bd = dd; bb = bi; } }
    J[i*4] = bb; W[i*4] = 1; continue; }
  top.forEach(([bi, w], k) => { J[i*4+k] = bi; W[i*4+k] = w / s; });
}
console.log('unbound verts', unbound);
// ---- transform: feet to 0, scale to 1.15 m ----
const S = 1.15 / (mx[1] - mn[1]), oy = -mn[1];
const T = (p) => [p[0] * S, (p[1] + oy) * S, p[2] * S];
for (let i = 0; i < nV; i++) { const q = T([P[i*3], P[i*3+1], P[i*3+2]]); P[i*3] = q[0]; P[i*3+1] = q[1]; P[i*3+2] = q[2]; }
prim.getAttribute('POSITION').setArray(P);
const buf = root.listBuffers()[0];
prim.setAttribute('JOINTS_0', doc.createAccessor().setType('VEC4').setArray(J).setBuffer(buf));
prim.setAttribute('WEIGHTS_0', doc.createAccessor().setType('VEC4').setArray(W).setBuffer(buf));
// joints
const nodes = B.map(b => doc.createNode(b.name));
B.forEach((b, i) => {
  const wp = T(b.head), pp = b.parent ? T(B[byName[b.parent]].head) : [0, 0, 0];
  nodes[i].setTranslation(wp.map((v, k) => v - pp[k]));
  if (b.parent) nodes[byName[b.parent]].addChild(nodes[i]);
});
const ibm = new Float32Array(B.length * 16);
B.forEach((b, i) => { const wp = T(b.head); const m = [1,0,0,0, 0,1,0,0, 0,0,1,0, -wp[0],-wp[1],-wp[2],1]; ibm.set(m, i * 16); });
const skin = doc.createSkin('vessa').setInverseBindMatrices(doc.createAccessor().setType('MAT4').setArray(ibm).setBuffer(buf));
nodes.forEach(n => skin.addJoint(n));
const rootB = nodes[B.findIndex(b => !b.parent)]; skin.setSkeleton(rootB);
meshNode.setSkin(skin); meshNode.setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1]);
const scene = root.listScenes()[0]; scene.addChild(rootB);
// bone tails for runtime (end effectors, in output units)
scene.setExtras({ boneTails: Object.fromEntries(B.map(b => [b.name, T(b.tail)])) });
await io.write(out, doc);
console.log('scale', S, 'height', (mx[1] - mn[1]) * S);
