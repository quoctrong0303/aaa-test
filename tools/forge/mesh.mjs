// Image-to-3D services behind one interface: mesh({ views: { front, back?, left?, right? }, out, signal, on, opt }) writes a raw GLB.
// The rest of the forge never names a vendor. Keys come from .env.local; a service without its key says what is missing.
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { env } from '../studio/config.mjs';
import { Fault } from '../studio/runtime.mjs';

const wait = (ms, signal) => new Promise((ok, no) => { const t = setTimeout(ok, ms); signal?.addEventListener('abort', () => { clearTimeout(t); no(signal.reason); }, { once: true }); });
async function json(who, url, init) {
  let r; try { r = await fetch(url, init); } catch (e) { if (init?.signal?.aborted) throw e; throw new Fault(`${who} could not be reached.`, { retry: true, code: 'network' }); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const m = j.message || j.error?.message || j.detail || r.statusText; throw new Fault(`${who}: ${typeof m === 'string' ? m : JSON.stringify(m)}`, { code: r.status === 401 || r.status === 403 ? 'auth' : r.status === 402 || r.status === 429 ? 'quota' : 'failed', retry: r.status >= 500 }); }
  return j;
}
async function save(who, url, out, signal) { // only from an https address, and only a real GLB
  if (!/^https:\/\//.test(url || '')) throw new Fault(`${who} gave no download address.`); const r = await fetch(url, { signal }); if (!r.ok) throw new Fault(`${who}: the model could not be fetched (${r.status}).`, { retry: true });
  const b = Buffer.from(await r.arrayBuffer()); if (b.toString('latin1', 0, 4) !== 'glTF' || b.readUInt32LE(8) !== b.length) throw new Fault(`${who} did not return a valid GLB.`); writeFileSync(out, b); return b.length;
}
const poll = async (who, url, headers, read, { on, signal }) => { for (;;) { const s = read(await json(who, url, { headers, signal })); on?.(s.progress ?? 0, s.state); if (s.done) return s; if (s.failed) throw new Fault(`${who}: ${s.failed}`); await wait(5000, signal); } };
/** A Gradio 5/6 app: join its queue, then follow the event stream. One client is one session, so the app keeps its state between calls. */
export async function gradio(who, url, { on, signal }) {
  const base = url.replace(/\/$/, ''), auth = env('HF_TOKEN') ? { authorization: `Bearer ${env('HF_TOKEN')}` } : {}, session = Math.random().toString(36).slice(2, 13), cfg = await json(who, `${base}/config`, { headers: auth, signal }), api = `${base}${cfg.api_prefix || ''}`;
  return {
    who, async upload(path, type = 'image/png') { const f = new FormData(), name = type === 'image/png' ? 'view.png' : 'model.glb'; f.append('files', new Blob([readFileSync(path)], { type }), name); const [p] = await json(who, `${api}/upload`, { method: 'POST', body: f, headers: auth, signal }); return { path: p, meta: { _type: 'gradio.FileData' }, orig_name: name, mime_type: type }; },
    async call(name, data) {
      const fn = cfg.dependencies.find((d) => d.api_name === name)?.id; if (fn == null) throw new Fault(`${who}: the Space has changed its interface (${name} is gone).`);
      await json(who, `${api}/queue/join`, { method: 'POST', signal, headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ data, fn_index: fn, session_hash: session, event_data: null, trigger_id: null }) });
      const r = await fetch(`${api}/queue/data?session_hash=${session}`, { headers: auth, signal }), dec = new TextDecoder(); let buf = '';
      for await (const c of r.body) {
        buf += dec.decode(c, { stream: true }); const L = buf.split('\n\n'); buf = L.pop();
        for (const l of L) {
          if (!l.startsWith('data:')) continue; const m = JSON.parse(l.slice(5)); if (m.msg === 'estimation') on?.(0, `queue ${m.rank + 1}`); if (m.msg === 'progress') { const p = m.progress_data?.at(-1); on?.(p?.length ? p.index / p.length : 0, p?.desc || 'working'); }
          if (m.msg === 'process_completed') { if (m.success) return m.output.data; const e = String(m.output?.error || m.title || 'the Space reported an error without a reason').replace(/<[^>]+>/g, ''); throw new Fault(`${who}: ${e}`, { code: /quota|GPU/i.test(e) ? 'quota' : 'failed' }); }
        }
      }
      throw new Fault(`${who}: the connection closed early.`, { retry: true, code: 'network' });
    },
  };
}
const key = (name, where) => (env(name) ? null : `${name} is not set. Create a key at ${where} and add it to .env.local.`);

export const MESH = {
  /** Microsoft TRELLIS.2 on its public Hugging Face Space, or on your own copy (TRELLIS2_URL). MIT licence, PBR, one image. The public Space asks for more GPU time than free visitors get: set HF_TOKEN of a PRO account. */
  trellis2: {
    label: 'TRELLIS.2 (public Space)', views: 1, cutout: true, usd: 0, licence: 'MIT', ready: () => null,
    async mesh({ views, out, on, signal, opt = {} }) {
      const g = await gradio('TRELLIS.2', env('TRELLIS2_URL', 'https://microsoft-trellis-2.hf.space'), { on, signal }); await g.call('start_session', []);
      const [img] = await g.call('preprocess_image', [await g.upload(views.front)]);
      const [file] = await g.call('generate_glb', [img, opt.seed ?? 1, String(opt.resolution || 1024), 7.5, 0.7, 12, 5, 7.5, 0.5, 12, 3, 1, 0, 12, 3, opt.faces || 300000, opt.texture || 2048]);
      return { bytes: await save(g.who, (file?.value || file).url, out, signal), usd: 0 };
    },
  },
  /** The first TRELLIS on the community's Space (or your own copy, TRELLIS_URL). MIT licence, no key, several views at once, base colour only. */
  trellis: {
    label: 'TRELLIS (community Space)', views: 4, cutout: true, usd: 0, licence: 'MIT', ready: () => null,
    async mesh({ views, out, on, signal, opt = {} }) {
      const g = await gradio('TRELLIS', env('TRELLIS_URL', 'https://trellis-community-trellis.hf.space'), { on, signal }), L = ['front', 'left', 'back', 'right', 'quarter'].filter((k) => views[k]).map((k) => views[k]), many = L.length > 1; await g.call('start_session', []);
      let one = null, set = []; if (many) { await g.call('lambda_1', []); const up = []; for (const p of L) up.push({ image: await g.upload(p), caption: null }); [set] = await g.call('preprocess_images', [up]); } else [one] = await g.call('preprocess_image', [await g.upload(L[0])]);
      const r = await g.call('generate_and_extract_glb', [one, set, null, opt.seed ?? 1, 7.5, opt.steps || 12, 3, opt.steps || 12, opt.algo || 'stochastic', opt.simplify ?? 0.9, opt.texture || 2048]), file = r.at(-1)?.value || r.at(-1);
      return { bytes: await save(g.who, file.url, out, signal), usd: 0 };
    },
  },
  /** Tripo v3 API: 1 to 4 views, PBR, its own rigs for bipeds, quadrupeds, birds and more. About ¥2.80 a model; paid accounts own the output. */
  tripo: {
    label: 'Tripo', views: 4, usd: 0.4, licence: 'paid plans: yours, commercial use allowed', ready: () => key('TRIPO_API_KEY', 'https://developers.tripo3d.com/en/keys'),
    async mesh({ views, out, on, signal, opt = {} }) {
      const who = 'Tripo', base = env('TRIPO_URL', 'https://openapi.tripo3d.com/v3'), auth = { authorization: `Bearer ${env('TRIPO_API_KEY')}` };
      const up = async (p) => { const f = new FormData(); f.append('file', new Blob([readFileSync(p)], { type: 'image/png' }), 'view.png'); return (await json(who, `${base}/files`, { method: 'POST', body: f, headers: auth, signal })).data.file_token; };
      const names = ['front', 'left', 'back', 'right'].filter((k) => views[k]), many = names.length > 1, body = { model: env('TRIPO_MODEL', 'v3.5-20261108'), texture: true, pbr: true, face_limit: opt.faces || 100000 };
      if (many) { body.inputs = []; for (const k of names) body.inputs.push({ [k]: await up(views[k]) }); } else body.input = await up(views.front);
      const t = (await json(who, `${base}/generation/${many ? 'multiview' : 'image'}-to-model`, { method: 'POST', signal, headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify(body) })).data;
      const r = await poll(who, `${base}/tasks/${t.task_id}`, auth, ({ data: d }) => ({ progress: (d.progress || 0) / 100, state: d.status, done: d.status === 'success', failed: ['failed', 'cancelled', 'banned', 'expired'].includes(d.status) && (d.error_message || d.status), url: d.output?.model_url }), { on, signal });
      return { bytes: await save(who, r.url, out, signal), usd: 0.4 };
    },
  },
  /** Meshy v2 API: 1 to 4 images, PBR up to 8K. 30 credits a model; needs a Pro plan. */
  meshy: {
    label: 'Meshy', views: 4, usd: 0.6, licence: 'paid plans: commercial use allowed', ready: () => key('MESHY_API_KEY', 'https://www.meshy.ai/settings/api'),
    async mesh({ views, out, on, signal, opt = {} }) {
      const who = 'Meshy', base = env('MESHY_URL', 'https://api.meshy.ai/openapi/v2'), auth = { authorization: `Bearer ${env('MESHY_API_KEY')}` }, uri = (p) => `data:image/png;base64,${readFileSync(p).toString('base64')}`, L = ['front', 'left', 'back', 'right'].filter((k) => views[k]).map((k) => uri(views[k])), kind = L.length > 1 ? 'multi-image-to-3d' : 'image-to-3d';
      const t = await json(who, `${base}/${kind}`, { method: 'POST', signal, headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ ...(L.length > 1 ? { image_urls: L } : { image_url: L[0] }), ai_model: env('MESHY_MODEL', 'latest'), should_texture: true, enable_pbr: true, should_remesh: true, target_polycount: opt.faces || 100000 }) });
      const r = await poll(who, `${base}/${kind}/${t.id}`, auth, (d) => ({ progress: (d.progress || 0) / 100, state: d.status, done: d.status === 'SUCCEEDED', failed: ['FAILED', 'CANCELED', 'EXPIRED'].includes(d.status) && (d.task_error?.message || d.status), url: d.output?.model_urls?.glb }), { on, signal });
      return { bytes: await save(who, r.url, out, signal), usd: 0.6 };
    },
  },
  /** A model you made or licensed yourself: a base mesh, a scan, a download from any service's website. */
  file: { label: 'Own GLB file', views: 0, usd: 0, licence: 'yours to check', ready: () => null, async mesh({ out, opt = {} }) { if (!opt.path) throw new Fault('The asset needs "mesh": {"path": "model.glb"}.'); copyFileSync(opt.path, out); return { bytes: readFileSync(out).length, usd: 0 }; } },
};
