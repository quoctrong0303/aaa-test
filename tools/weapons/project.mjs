// Textures an untextured image-to-3D mesh by projecting its concept image along the view axis.
//   node tools/weapons/project.mjs <shape.glb> <dir with tex_base/tex_mr/tex_emissive.png + bbox.txt> <out.glb>
// The concept is a near-front view, so a front orthographic projection (image silhouette box
// fitted to the mesh's x/y box) lines the paint up with the geometry. Both faces of a thin blade
// take the same pixels, as a forged blade shows the same pattern through both faces.
import fs from 'fs';
import { NodeIO } from '@gltf-transform/core';
import { dedup, prune } from '@gltf-transform/functions';
const [src, dir, out] = process.argv.slice(2);
const io = new NodeIO();
const doc = await io.read(src);
const [x0, x1, y0, y1, W, H] = fs.readFileSync(dir + '/bbox.txt', 'utf8').trim().split(/\s+/).map(Number);
const tex = (f) => doc.createTexture(f).setImage(fs.readFileSync(dir + '/' + f)).setMimeType('image/png');
const mat = doc.createMaterial('EclipseDao').setBaseColorTexture(tex('tex_base.png')).setMetallicRoughnessTexture(tex('tex_mr.png'))
  .setMetallicFactor(1).setRoughnessFactor(1).setEmissiveTexture(tex('tex_emissive.png')).setEmissiveFactor([1.4, 1.4, 1.4]);
for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) {
  const pos = p.getAttribute('POSITION').getArray();
  let mnx = Infinity, mxx = -Infinity, mny = Infinity, mxy = -Infinity;
  for (let i = 0; i < pos.length; i += 3) { mnx = Math.min(mnx, pos[i]); mxx = Math.max(mxx, pos[i]); mny = Math.min(mny, pos[i + 1]); mxy = Math.max(mxy, pos[i + 1]); }
  const uv = new Float32Array(pos.length / 3 * 2);
  for (let i = 0, j = 0; i < pos.length; i += 3, j += 2) {
    uv[j] = (x0 + (pos[i] - mnx) / (mxx - mnx) * (x1 - x0)) / W;
    uv[j + 1] = (y1 - (pos[i + 1] - mny) / (mxy - mny) * (y1 - y0)) / H;
  }
  p.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(uv)).setMaterial(mat);
}
await doc.transform(dedup(), prune());
await io.write(out, doc);
console.log('wrote', out, (fs.statSync(out).size / 1048576).toFixed(2), 'MB');
