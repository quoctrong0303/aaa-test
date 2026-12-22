// Vite dev-server plugin: /api/character/{status,list,upload,generate,jobs/:id}. Dev only and
// same-origin only, because it starts programs on this machine.
import { mkdirSync, createWriteStream, createReadStream, rmSync, existsSync, writeFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { tmpdir } from 'node:os';
import { blenderVersion, generate, listCharacters } from './engines.mjs';

const MAX = 200e6, slug = (s) => (s.toLowerCase().match(/[a-z0-9]+/g) || ['character']).slice(0, 5).join('-').slice(0, 48);
export default function characterServer() {
  return { name: 'character-engines', apply: 'serve', configureServer(server) {
    const root = resolve(server.config.root, 'public/characters'), tmp = join(tmpdir(), 'eclipse-uploads'), jobs = new Map(); let running = null; mkdirSync(root, { recursive: true });
    const index = () => { const l = listCharacters(root); writeFileSync(join(root, 'index.json'), JSON.stringify(l, null, 1)); return l; };
    const emit = (j, s) => { Object.assign(j.s, s); for (const r of j.w) r.write(`data: ${JSON.stringify(j.s)}\n\n`); if (j.s.state !== 'running') { j.w.forEach((r) => r.end()); j.w.clear(); } };
    const routes = {
      'GET status': async () => ({ blender: await blenderVersion(), busy: !!running }), 'GET list': async () => index(),
      'POST upload': async (req) => { mkdirSync(tmp, { recursive: true }); const id = randomUUID(); let n = 0; const cap = new Transform({ transform(c, _, cb) { n += c.length; cb(n > MAX ? new Error('The file is larger than 200 MB.') : null, c); } }); await pipeline(req, cap, createWriteStream(join(tmp, id + '.glb'))); return { upload: id }; },
      'POST generate': async (req) => {
        if (running) throw new Error('Another character is still being built.'); let t = ''; for await (const c of req) { t += c; if (t.length > 2e4) throw new Error('The request is too long.'); } const b = JSON.parse(t), prompt = String(b.prompt || '').slice(0, 2000).trim(); if (!prompt && !b.upload) throw new Error('Describe the character first.');
        if (b.upload && !/^[0-9a-f-]{36}$/.test(b.upload)) throw new Error('Unknown upload.'); const model = b.upload ? join(tmp, b.upload + '.glb') : null; if (model && !existsSync(model)) throw new Error('The upload has expired. Choose the file again.');
        const id = `${slug(prompt)}-${randomUUID().slice(0, 4)}`, out = join(root, id), ctl = new AbortController(), j = { s: { id, state: 'running', progress: 0, label: 'Starting' }, w: new Set(), ctl }; mkdirSync(out); jobs.set(id, j); running = id;
        generate({ id, prompt, engine: b.engine, model, out }, (p) => emit(j, p), ctl.signal).then((m) => { index(); emit(j, { state: 'done', progress: 1, label: 'Done', engine: m.engine }); }, (e) => { rmSync(out, { recursive: true, force: true }); emit(j, { state: 'failed', error: e.message }); }).finally(() => { running = null; if (model) rmSync(model, { force: true }); });
        return { id };
      },
    };
    // Vite lists public/ once at start-up, so files made since then have to be served here.
    server.middlewares.use((req, res, next) => {
      const m = /^\/characters\/(?:([\w-]+)\/)?(character\.glb|report\.json|spec\.json|meta\.json|index\.json)$/.exec(req.url.split('?')[0]); if (!m || req.method !== 'GET') return next();
      const f = join(root, m[1] || '', m[2]); if (!existsSync(f)) { res.statusCode = 404; return res.end(); } res.setHeader('content-type', f.endsWith('.glb') ? 'model/gltf-binary' : 'application/json'); res.setHeader('content-length', statSync(f).size); res.setHeader('cache-control', 'no-cache'); createReadStream(f).pipe(res);
    });
    server.httpServer?.on('close', () => jobs.forEach((j) => j.ctl.abort()));
    server.middlewares.use('/api/character', async (req, res) => {
      const path = req.url.split('?')[0].replace(/^\/|\/$/g, ''), send = (c, o) => { res.statusCode = c; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); };
      try {
        const o = req.headers.origin; if ((o && new URL(o).host !== req.headers.host) || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host || '')) return send(403, { error: 'Only this machine may use the engine server.' });
        if (path.startsWith('jobs/')) { const j = jobs.get(path.slice(5)); if (!j) return send(404, { error: 'No such job.' }); if (req.method === 'DELETE') { j.ctl.abort(); return send(200, { ok: true }); } res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' }); res.write(`data: ${JSON.stringify(j.s)}\n\n`); if (j.s.state !== 'running') return res.end(); j.w.add(res); req.on('close', () => j.w.delete(res)); return; }
        const f = routes[`${req.method} ${path}`]; if (!f) return send(404, { error: 'Not found' }); send(200, await f(req));
      } catch (e) { send(400, { error: e.message }); }
    });
  } };
}
