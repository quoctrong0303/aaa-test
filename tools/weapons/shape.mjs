// Hunyuan3D-2.1 shape-only run (cheaper on ZeroGPU quota than shape + texture):
//   NODE_USE_ENV_PROXY=1 node tools/weapons/shape.mjs <image> <out.glb> [octree=384]
import fs from 'fs';
import { Client, handle_file } from '@gradio/client';
const [img, out, oct = '384'] = process.argv.slice(2);
const app = await Client.connect('tencent/Hunyuan3D-2.1', { events: ['data', 'status'] });
const job = app.submit('/shape_generation', { image: handle_file(new Blob([fs.readFileSync(img)])), mv_image_front: null, mv_image_back: null, mv_image_left: null, mv_image_right: null, steps: 30, guidance_scale: 5, seed: 1234, octree_resolution: +oct, check_box_rembg: true, num_chunks: 8000, randomize_seed: false });
let data;
for await (const m of job) {
  if (m.type === 'status') { console.log(m.stage, m.message || '', m.position ?? ''); if (m.stage === 'error') process.exit(1); }
  else data = m.data;
}
const fd = data[0]?.value || data[0];
const r = await fetch(`${app.config.root}/file=${fd.path}`);
if (!r.ok) throw new Error('download ' + r.status);
fs.writeFileSync(out, Buffer.from(await r.arrayBuffer()));
console.log('saved', out);
