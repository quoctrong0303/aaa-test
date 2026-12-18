// Hugging Face Spaces used by the Character Studio (gradio client, runs in the browser).
//   concept: FLUX.1 [schnell]  (Apache-2.0)            text -> front-view A-pose reference image
//   mesh:    Hunyuan3D-2.1     (tencent-hunyuan-community) image -> shape (DiT flow matching)
//                                                        -> PBR texture (Paint-v2.1) -> GLB
// Both run on ZeroGPU: a Hugging Face access token (read) raises the free quota. The token is
// held in memory only and sent to huggingface.co / *.hf.space, nowhere else.
import { Client, handle_file } from '@gradio/client';

export const SPACES = {
  concept: { id: 'black-forest-labs/FLUX.1-schnell', license: 'Apache-2.0' },
  mesh: { id: 'tencent/Hunyuan3D-2.1', license: 'Tencent Hunyuan Community License (not valid in the EU, UK or South Korea)' },
};

// image-to-3D works best from one centred character, front view, limbs clear of the body,
// flat light and a plain background (Hunyuan3D / TRELLIS model cards)
export const conceptPrompt = (desc) =>
  `Full-body 3D character model reference, single character, front view, standing straight in a relaxed A-pose with arms angled away from the body and legs slightly apart, whole figure visible from head to feet, centred, plain white background, soft even studio lighting, no cast shadows, high-quality stylized game character render, ${desc.trim()}`;

const clients = new Map();
async function client(id, token) {
  const k = id + '|' + (token || '');
  if (!clients.has(k)) clients.set(k, Client.connect(id, token ? { token, events: ['data', 'status'] } : { events: ['data', 'status'] }));
  return clients.get(k);
}

async function run(app, endpoint, payload, onStatus) {
  const job = app.submit(endpoint, payload);
  let data = null;
  for await (const m of job) {
    if (m.type === 'status') {
      if (m.stage === 'error') throw new Error(m.message || 'The Space returned an error');
      onStatus?.(m);
    } else if (m.type === 'data') data = m.data;
  }
  if (!data) throw new Error('No result from the Space');
  return data;
}

// a file the Space returned: try its URL, then the older /file= route
async function fetchFile(fd, root) {
  const urls = [];
  if (fd?.url) { urls.push(fd.url); urls.push(fd.url.replace('/gradio_api/file=', '/file=')); }
  if (fd?.path) urls.push(`${root}/gradio_api/file=${fd.path}`, `${root}/file=${fd.path}`);
  for (const u of urls) { try { const r = await fetch(u); if (r.ok) return await r.arrayBuffer(); } catch { /* next */ } }
  throw new Error('Could not download the result file');
}

export async function generateConcept(desc, { token, seed = 0, onStatus } = {}) {
  const app = await client(SPACES.concept.id, token);
  const data = await run(app, '/infer', { prompt: conceptPrompt(desc), seed, randomize_seed: !seed, width: 768, height: 1024, num_inference_steps: 4 }, onStatus);
  const buf = await fetchFile(data[0], app.config.root);
  return new Blob([buf], { type: 'image/webp' });
}

export async function imageTo3D(image, { token, steps = 30, guidance = 5, seed = 1234, octree = 256, onStatus } = {}) {
  const app = await client(SPACES.mesh.id, token);
  const data = await run(app, '/generation_all', {
    image: handle_file(image), mv_image_front: null, mv_image_back: null, mv_image_left: null, mv_image_right: null,
    steps, guidance_scale: guidance, seed, octree_resolution: octree, check_box_rembg: true, num_chunks: 8000, randomize_seed: false,
  }, onStatus);
  // returns [white mesh, textured mesh, html viewer, mesh stats, seed]
  let glb;
  try { glb = await fetchFile(data[1], app.config.root); } catch (e) {
    // the HTML preview names the textured file under /static/
    const m = typeof data[2] === 'string' && data[2].match(/static\/[^"' ]+\.glb/);
    if (!m) throw e;
    const r = await fetch(`${app.config.root}/${m[0].replace(/white_mesh/, 'textured_mesh')}`);
    if (!r.ok) throw e;
    glb = await r.arrayBuffer();
  }
  return { glb, stats: data[3], seed: data[4] };
}
