// Remote Blender worker. On the machine that has Blender:
//   BLENDER_WORKER_TOKEN=<long random text> node tools/studio/worker.mjs [--port 8790] [--host 127.0.0.1]
// Put it behind HTTPS (or an SSH tunnel) when it is reached over a network: the token travels with every request.
import { createServer } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { blenderVersion, generate } from '../character/engines.mjs';
import { env } from './config.mjs';
import { normalise } from './design.mjs';
import { Lane } from './runtime.mjs';

const { values: a } = parseArgs({ options: { port: { type: 'string', default: '8790' }, host: { type: 'string', default: '127.0.0.1' } } }), token = env('BLENDER_WORKER_TOKEN');
if (token.length < 16) { console.error('Set BLENDER_WORKER_TOKEN to at least 16 characters.'); process.exit(1); }
const sha = (s) => createHash('sha256').update(s).digest(), lane = new Lane('blender', 1), cacheRoot = join(tmpdir(), 'eclipse-worker-cache');
createServer(async (req, res) => {
  const json = (c, o) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (!timingSafeEqual(sha(req.headers.authorization || ''), sha(`Bearer ${token}`))) return json(401, { error: 'Unauthorised' });
  if (req.method === 'GET' && req.url === '/status') { const b = await blenderVersion(); return b ? json(200, { version: b.version, queue: lane.state() }) : json(503, { error: 'Blender was not found on the worker.' }); }
  if (req.method !== 'POST' || req.url !== '/build') return json(404, { error: 'Not found' });
  let t = ''; for await (const c of req) { t += c; if (t.length > 1e5) return json(413, { error: 'Too large' }); }
  let q; try { q = JSON.parse(t); } catch { return json(400, { error: 'Not JSON' }); } const { build } = normalise(q.build, 1), name = /^[a-z0-9-]{3,64}$/.test(q.project) ? q.project : 'shared', stop = new AbortController(); res.on('close', () => stop.abort());
  res.writeHead(200, { 'content-type': 'application/x-ndjson' }); const say = (o) => res.write(JSON.stringify(o) + '\n'), out = mkdtempSync(join(tmpdir(), 'eclipse-build-'));
  try {
    await lane.run(name, async () => { const spec = join(out, 'request.json'), cache = join(cacheRoot, name); mkdirSync(cache, { recursive: true }); writeFileSync(spec, JSON.stringify(build)); await generate({ id: name, prompt: '', spec, engine: 'blender', out, cache }, say, stop.signal); }, stop.signal);
    say({ files: Object.fromEntries(['character.glb', 'report.json', 'spec.json'].filter((f) => existsSync(join(out, f))).map((f) => [f, readFileSync(join(out, f)).toString('base64')])) });
  } catch (e) { say({ error: e.message }); } finally { res.end(); rmSync(out, { recursive: true, force: true }); }
}).listen(+a.port, a.host, () => console.log(`Blender worker on http://${a.host}:${a.port}`));
