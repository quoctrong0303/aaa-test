// TRELLIS.2 image-to-3D with texture (fallback when Hunyuan3D is out of ZeroGPU quota):
//   NODE_USE_ENV_PROXY=1 node tools/weapons/trellis.mjs <image> <out.glb>
import fs from 'fs';
import { Client, handle_file } from '@gradio/client';
const [img, out] = process.argv.slice(2);
const app = await Client.connect('microsoft/TRELLIS.2', { events: ['data', 'status'] });
try { await app.predict('/start_session', {}); } catch (e) { console.log('start_session', e.message || e); }
const job = app.submit('/generate_glb', { image: handle_file(new Blob([fs.readFileSync(img)])), seed: 7, resolution: '1024', decimation_target: 120000, texture_size: 2048 });
let data;
for await (const m of job) {
  if (m.type === 'status') { console.log(m.stage, (m.message || '').slice(0, 200)); if (m.stage === 'error') process.exit(1); }
  else data = m.data;
}
console.log(JSON.stringify(data).slice(0, 600));
const f = (Array.isArray(data) ? data : [data]).flat().find(x => x && (x.path || x.url) && /glb/.test(x.path || x.url || ''));
const r = await fetch(f.url || `${app.config.root}/file=${f.path}`);
fs.writeFileSync(out, Buffer.from(await r.arrayBuffer())); console.log('saved', out, r.status);
