// FLUX.1-schnell concept art via the free Hugging Face space:  NODE_USE_ENV_PROXY=1 node flux.mjs <out.webp> <seed> <prompt...>
import fs from 'fs';
import { Client } from '@gradio/client';
const [out, seed, ...p] = process.argv.slice(2);
const app = await Client.connect('black-forest-labs/FLUX.1-schnell');
const r = await app.predict('/infer', { prompt: p.join(' '), seed: +seed, randomize_seed: false, width: 768, height: 1024, num_inference_steps: 4 });
const f = r.data[0]; const url = f.url || `${app.config.root}/file=${f.path}`;
const b = await fetch(url); fs.writeFileSync(out, Buffer.from(await b.arrayBuffer())); console.log('saved', out);
