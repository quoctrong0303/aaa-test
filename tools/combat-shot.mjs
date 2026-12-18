// usage: node shot.mjs <name> "<image prompt>" "<motion prompt>" [seconds]
import { Client, handle_file } from '@gradio/client';
import fs from 'node:fs';
const [name, imgPrompt, motion, secs = '5'] = process.argv.slice(2);
const OUT = '/tmp/claude-0/s/182656798301/scratchpad/combat/';
const token = 'hf_dummy';
const t0 = Date.now();
const get = async (u) => Buffer.from(await (await fetch(u)).arrayBuffer());
let img = OUT + name + '.webp';
if (!fs.existsSync(img)) {
  const fl = await Client.connect('black-forest-labs/FLUX.1-schnell', { token });
  const r = await fl.predict('/infer', { prompt: imgPrompt, seed: 0, randomize_seed: true, width: 1024, height: 576, num_inference_steps: 4 });
  fs.writeFileSync(img, await get(r.data[0].url));
  console.log('frame', ((Date.now() - t0) / 1000).toFixed(1) + 's');
}
const wan = await Client.connect('zerogpu-aoti/wan2-2-fp8da-aoti-faster', { token });
const r = await wan.predict('/generate_video', { input_image: handle_file(new Blob([fs.readFileSync(img)])), prompt: motion, steps: 6,
  negative_prompt: 'static, still image, blurry, low quality, deformed, extra limbs, fused fingers, text, watermark, subtitles, overexposed', duration_seconds: +secs, guidance_scale: 1, guidance_scale_2: 1, seed: 42, randomize_seed: true });
const v = r.data.find(d => d && (d.video || d.url)); const url = v.video ? v.video.url : v.url;
fs.writeFileSync(OUT + name + '.mp4', await get(url));
console.log('video', name, ((Date.now() - t0) / 1000).toFixed(1) + 's');
process.exit(0);
