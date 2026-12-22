// Where Blender runs: this machine, or a worker elsewhere (tools/studio/worker.mjs) when BLENDER_WORKER_URL is set.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { blenderVersion, generate } from '../character/engines.mjs';
import { env, limits } from './config.mjs';
import { Fault, attempt, lanes, record } from './runtime.mjs';

const remote = () => env('BLENDER_WORKER_URL').replace(/\/$/, ''), auth = () => ({ authorization: `Bearer ${env('BLENDER_WORKER_TOKEN')}` });
export async function workerStatus() {
  if (!remote()) { const b = await blenderVersion(); return { kind: 'local', ok: !!b, version: b?.version || null, problem: b ? null : 'Blender was not found. Set BLENDER_PATH, or unpack a portable copy to D:\\Blender.' }; }
  try { const r = await fetch(`${remote()}/status`, { headers: auth(), signal: AbortSignal.timeout(4000) }); if (!r.ok) throw new Error(r.status === 401 ? 'the worker refused BLENDER_WORKER_TOKEN' : `it answered ${r.status}`); return { kind: 'remote', ok: true, ...(await r.json()), problem: null }; } catch (e) { return { kind: 'remote', ok: false, version: null, problem: `The remote Blender worker is not available: ${e.name === 'TimeoutError' ? 'no answer' : e.message}.` }; }
}
async function buildRemote({ build, out, project }, on, signal) {
  let r; try { r = await fetch(`${remote()}/build`, { method: 'POST', signal, headers: { ...auth(), 'content-type': 'application/json' }, body: JSON.stringify({ build, project }) }); } catch (e) { if (signal.aborted) throw e; throw new Fault('The remote Blender worker could not be reached.', { retry: true, code: 'network' }); }
  if (!r.ok) throw new Fault(`The remote worker answered ${r.status}.`, { retry: r.status >= 500, code: r.status === 401 ? 'auth' : 'failed' });
  const dec = new TextDecoder(); let buf = '', files = null; const line = (l) => { if (!l) return; const m = JSON.parse(l); if (m.error) throw new Fault(m.error); if (m.files) files = m.files; else on(m); };
  for await (const chunk of r.body) { buf += dec.decode(chunk, { stream: true }); const L = buf.split('\n'); buf = L.pop(); L.forEach(line); } line(buf);
  if (!files) throw new Fault('The connection to the remote worker ended early.', { retry: true, code: 'network' }); for (const n of ['character.glb', 'report.json', 'spec.json']) if (files[n]) writeFileSync(join(out, n), Buffer.from(files[n], 'base64'));
}
/** Build one version into out/. Unchanged components come from the project's cache. */
export function buildModel({ project, task, build, out, cache, quality = 1 }, on, ctx) {
  return lanes.blender.run(`${project}: ${task}`, async () => {
    const t = Date.now(), kind = remote() ? 'blender-remote' : 'blender-local', row = { project, task, provider: kind, billed: false };
    try {
      await attempt((signal) => { if (remote()) return buildRemote({ build, out, project }, on, signal); mkdirSync(cache, { recursive: true }); const spec = join(out, 'request.json'); writeFileSync(spec, JSON.stringify(build)); return generate({ id: project, prompt: '', spec, engine: 'blender', out, quality, cache }, on, signal); }, { signal: ctx.signal, timeout: limits().blenderTimeout, retries: remote() ? 2 : 0, onRetry: (e, n) => ctx.log(`${e.message} Trying again (${n}).`, 'warn') });
      record({ ...row, ok: true, ms: Date.now() - t, usd: null });
    } catch (e) { record({ ...row, ok: false, error: e.message, ms: Date.now() - t }); throw e; }
  }, ctx.signal);
}
