// Vite dev-server plugin: /api/studio/*. Same-origin and this machine only. Keys stay on this side: the page is told only whether a provider is ready.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { PARAMS } from './design.mjs';
import { VIEWS } from './director.mjs';
import { ACTIONS, RENDERS, addRender, cancelAll, conceptMime, publicState, start, inspectStep, uploaded, watch } from './pipeline.mjs';
import { providerStatus } from './providers.mjs';
import { lanes, usage } from './runtime.mjs';
import { limits } from './config.mjs';
import * as store from './store.mjs';
import { workerStatus } from './workers.mjs';

const body = async (req, max) => { const parts = []; let n = 0; for await (const c of req) { n += c.length; if (n > max) throw new Error('The upload is too large.'); parts.push(c); } return Buffer.concat(parts); };
const json = async (req) => { const t = (await body(req, 1e5)).toString('utf8'); return t ? JSON.parse(t) : {}; };
const kind = (b) => (b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b.readUInt32BE(0) === 0x89504e47 ? 'image/png' : b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' ? 'image/webp' : null);
export default function studioServer() {
  return { name: 'art-directed-studio', apply: 'serve', configureServer(server) {
    server.httpServer?.on('close', cancelAll);
    server.middlewares.use('/api/studio', async (req, res) => {
      const send = (c, o) => { res.statusCode = c; res.setHeader('content-type', 'application/json'); res.setHeader('cache-control', 'no-store'); res.end(JSON.stringify(o)); };
      const file = (path, type) => { if (!existsSync(path)) return send(404, { error: 'Not found' }); res.setHeader('content-type', type); res.setHeader('content-length', statSync(path).size); res.setHeader('cache-control', 'no-cache'); createReadStream(path).pipe(res); };
      try {
        const o = req.headers.origin; if ((o && new URL(o).host !== req.headers.host) || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host || '')) return send(403, { error: 'Only this machine may use the studio.' });
        const u = new URL(req.url, 'http://x'), [a, id, sub, x, y] = u.pathname.split('/').filter(Boolean), M = req.method;
        if (M === 'GET' && a === 'status') return send(200, { ...(await providerStatus()), worker: await workerStatus(), queue: Object.values(lanes).map((l) => l.state()), usage: usage(), limits: limits(), params: PARAMS, views: Object.fromEntries(Object.entries(VIEWS).map(([k, v]) => [k, v.label])), renders: RENDERS });
        if (a !== 'projects') return send(404, { error: 'Not found' });
        if (!id) { if (M === 'GET') return send(200, store.list()); if (M === 'POST') { const b = await json(req), prompt = String(b.prompt || '').trim().slice(0, 4000); if (prompt.length < 3) throw new Error('Describe the character first.'); return send(200, publicState(store.create(prompt, b.auto))); } }
        const p = store.open(id);
        if (!sub) { if (M === 'GET') return send(200, publicState(p)); if (M === 'DELETE') { store.remove(id); return send(200, { ok: true }); } }
        if (M === 'GET' && sub === 'events') { res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' }); const push = (s) => res.write(`data: ${JSON.stringify(s)}\n\n`); push(publicState(p)); const off = watch(id, push), beat = setInterval(() => res.write(':\n\n'), 20000); req.on('close', () => { off(); clearInterval(beat); }); return; }
        if (M === 'GET' && sub === 'concepts') { const c = p.concepts.find((c) => c.file === x); return c ? file(store.dir(id, 'concepts', c.file), conceptMime(c.file)) : send(404, { error: 'Not found' }); }
        if (M === 'GET' && sub === 'versions' && /^\d+$/.test(x || '') && /^(character\.glb|(front|side|back|three_quarter|face)\.jpg)$/.test(y || '')) return file(store.dir(id, 'versions', x, y), y.endsWith('.glb') ? 'model/gltf-binary' : 'image/jpeg');
        if (M === 'POST' && sub === 'concepts') { const b = await body(req, 20e6), t = b.length > 12 && kind(b); if (!t) throw new Error('Use a PNG, JPEG or WebP image.'); uploaded(p, u.searchParams.get('view'), b, t); return send(200, publicState(p)); }
        if (M === 'POST' && sub === 'renders') { const b = await body(req, 8e6); if (b.length < 12 || kind(b) !== 'image/jpeg') throw new Error('Renders must be JPEG.'); addRender(p, Number(x), y, b); return send(200, { ok: true }); }
        if (M === 'POST' && sub === 'rendered') { const b = await json(req), v = store.version(p, Number(b.version)); if (!v || p.waiting !== 'renders' || p.current !== v.n) return send(200, { ok: false }); const f = (k) => (Number.isFinite(b.metrics?.[k]) ? Math.round(b.metrics[k] * 1000) / 1000 : null); v.metrics = { dark: f('dark'), overlap: f('overlap') }; start(p, 'inspect', (ctx) => inspectStep(p, ctx)); return send(200, { ok: true }); }
        if (M === 'POST' && sub === 'do' && Object.hasOwn(ACTIONS, x || '')) { await ACTIONS[x](p, await json(req)); return send(200, publicState(p)); }
        send(404, { error: 'Not found' });
      } catch (e) { send(400, { error: e.message }); }
    });
  } };
}
