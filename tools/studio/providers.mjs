// Provider-independent interfaces. A reasoning provider implements structured(); an image provider
// implements image(). Adding one means adding an entry here: nothing else in the studio names a vendor.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { env, limits } from './config.mjs';
import { Fault, attempt, lanes, record } from './runtime.mjs';

const WIN = process.platform === 'win32';
function claudePath() {
  const exe = WIN ? 'claude.exe' : 'claude', own = env('CLAUDE_PATH'); if (own) return existsSync(own) ? own : null;
  return [...(process.env.PATH || '').split(WIN ? ';' : ':').filter(Boolean).map((d) => join(d, exe)), join(homedir(), '.local/bin', exe)].find((p) => existsSync(p)) || null;
}
const run = (exe, args, { input, signal, cwd }) => new Promise((ok, no) => {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDECODE|CLAUDE_CODE_)/.test(k))); // never inherit a surrounding session
  const p = spawn(exe, args, { windowsHide: true, signal, cwd, env: clean }); let out = '', err = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (err = (err + d).slice(-2000)));
  p.on('error', no); p.on('close', (code) => ok({ code, out, err })); p.stdin.on('error', () => {}); p.stdin.end(input);
});

const SIGNED_OUT = 'Claude is signed out. Run "claude auth login" in a terminal, then try again.';
export const REASONING = {
  'claude-cli': {
    label: 'Claude Code CLI', models: 'opus', vision: true, billed: false,
    ready: () => (claudePath() ? null : 'The claude program was not found. Install Claude Code or set CLAUDE_PATH.'),
    /** Asks the CLI itself whether it is signed in; costs nothing. */
    async probe() { const r = await run(claudePath(), ['auth', 'status'], { input: '', signal: AbortSignal.timeout(15000), cwd: tmpdir() }).catch(() => null); let j; try { j = JSON.parse(r.out); } catch { return null; } return j.loggedIn === false ? SIGNED_OUT : null; },
    async structured({ system, text, images = [], schema, model, signal }) {
      const cwd = join(tmpdir(), 'eclipse-studio-ai'); mkdirSync(cwd, { recursive: true }); // an empty folder: the project is not visible to the model
      const content = [...images.flatMap((i) => [{ type: 'text', text: `${i.name}:` }, { type: 'image', source: { type: 'base64', media_type: i.mime, data: i.data.toString('base64') } }]), { type: 'text', text }];
      const args = ['-p', '--model', model, '--effort', env('STUDIO_LLM_EFFORT', 'medium'), '--tools', '', '--safe-mode', '--strict-mcp-config', '--no-session-persistence', '--system-prompt', system, '--json-schema', JSON.stringify(schema), '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'];
      const { out, err } = await run(claudePath(), args, { input: JSON.stringify({ type: 'user', message: { role: 'user', content } }) + '\n', signal, cwd });
      const res = out.split('\n').filter((l) => l.startsWith('{')).map((l) => { try { return JSON.parse(l); } catch { return {}; } }).findLast((m) => m.type === 'result');
      if (!res) throw new Fault(`The Claude CLI gave no result. ${err.trim().split('\n').pop() || ''}`, { retry: true });
      if (res.is_error) { const m = String(res.result || res.subtype); if (/authenticat|log ?in|OAuth|credential/i.test(m)) throw new Fault(SIGNED_OUT, { code: 'auth' }); if (/hit your .*limit|usage limit/i.test(m)) throw new Fault(`Claude: ${m}.`, { code: 'quota' }); throw new Fault(`Claude: ${m}`, { retry: /overload|rate|timeout|5\d\d/i.test(m) }); }
      if (!res.structured_output) throw new Fault('Claude did not return data in the requested form.', { retry: true, code: 'schema' });
      const u = res.usage || {}; return { data: res.structured_output, usd: res.total_cost_usd ?? null, input: (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0), output: u.output_tokens || 0 };
    },
  },
};

const GEMINI_USD = { 'gemini-nano-banana-3': { '1K': 0.0336, '2K': 0.0504, '4K': 0.113 }, 'gemini-nano-banana-2.1': { '1K': 0.0336, '2K': 0.0504, '4K': 0.113 }, 'gemini-3.1-flash-lite-image': { '1K': 0.0336 }, 'gemini-3.1-flash-image': { '1K': 0.067, '2K': 0.101, '4K': 0.151 }, 'gemini-3-pro-image': { '1K': 0.134, '2K': 0.134, '4K': 0.24 } }; // per output image, standard paid tier, read 2026-12-22
export const IMAGE = {
  gemini: {
    label: 'Google Gemini images', models: 'gemini-nano-banana-3', billed: true,
    ready: () => (env('GEMINI_API_KEY') ? null : 'GEMINI_API_KEY is not set. Add it to .env.local in the project folder.'),
    price: (model) => GEMINI_USD[model]?.[env('STUDIO_IMAGE_SIZE', '1K')] ?? null,
    async image({ prompt, refs = [], aspect = '3:4', model, signal }) {
      const body = { model, input: [{ type: 'text', text: prompt }, ...refs.slice(0, 8).map((r) => ({ type: 'image', mime_type: r.mime, data: r.data.toString('base64') }))], response_format: { type: 'image', mime_type: 'image/jpeg', aspect_ratio: aspect, image_size: env('STUDIO_IMAGE_SIZE', '1K') } };
      let r; try { r = await fetch(`${env('GEMINI_BASE_URL', 'https://generativelanguage.googleapis.com')}/v1beta/interactions`, { method: 'POST', signal, headers: { 'x-goog-api-key': env('GEMINI_API_KEY'), 'content-type': 'application/json', 'Api-Revision': '2026-05-20' }, body: JSON.stringify(body) }); } catch (e) { if (signal.aborted) throw e; throw new Fault('Gemini could not be reached.', { retry: true, code: 'network' }); }
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { const m = j.error?.message || r.statusText; if (r.status === 401 || r.status === 403 || /api key/i.test(m)) throw new Fault('Gemini refused the API key. Check GEMINI_API_KEY and that billing is on.', { code: 'auth' }); throw new Fault(`Gemini: ${m}`, { retry: r.status === 429 || r.status >= 500, after: 1000 * (Number(r.headers.get('retry-after')) || 0), code: r.status === 429 ? 'quota' : 'failed' }); }
      const parts = (j.steps || []).filter((s) => s.type === 'model_output').flatMap((s) => s.content || []), img = parts.find((c) => c.type === 'image' && c.data);
      if (!img) throw new Fault(`Gemini returned no image. ${parts.find((c) => c.type === 'text')?.text?.slice(0, 200) || ''}`.trim(), { code: 'refused' });
      const size = env('STUDIO_IMAGE_SIZE', '1K'); return { data: Buffer.from(img.data, 'base64'), mime: img.mime_type || 'image/jpeg', usd: GEMINI_USD[model]?.[size] ?? null };
    },
  },
};

const pick = (table, kind, first) => { const id = env(`STUDIO_${kind}`, first), p = table[id]; return { id, p, model: env(`STUDIO_${kind}_MODEL`, p?.models), problem: p ? p.ready() : `Unknown provider "${id}".` }; };
export const reasoning = () => pick(REASONING, 'LLM', 'claude-cli');
export const imaging = () => pick(IMAGE, 'IMAGE', 'gemini');
let lastFault = {};
const note = (kind, e) => { lastFault[kind] = e && { message: e.message, code: e.code }; };
export async function providerStatus() { const r = reasoning(), i = imaging(), signIn = r.problem ? null : await r.p.probe?.(); return { reasoning: { id: r.id, label: r.p?.label, model: r.model, problem: r.problem || signIn || null, warning: lastFault.reasoning?.message || null }, image: { id: i.id, label: i.p?.label, model: i.model, problem: i.problem || (lastFault.image?.code === 'auth' ? lastFault.image.message : null), warning: lastFault.image?.message || null, usdPerImage: i.p?.price?.(i.model) ?? null } }; }

async function call(kind, sel, meta, fn, timeout, ctx) {
  if (sel.problem) throw new Fault(sel.problem, { code: 'not_configured' });
  return lanes.ai.run(`${meta.project}: ${meta.task}`, async () => {
    const t = Date.now(); const base = { project: meta.project, task: meta.task, provider: sel.id, model: sel.model, billed: sel.p.billed };
    try { const r = await attempt(fn, { signal: ctx.signal, timeout, onRetry: (e, n, w) => { record({ ...base, ok: false, error: e.message, ms: Date.now() - t }); ctx.log(`${sel.p.label}: ${e.message} Trying again (${n}) in ${Math.round(w / 1000)} s.`, 'warn'); } }); note(kind, null); record({ ...base, ok: true, ms: Date.now() - t, usd: r.usd, input: r.input, output: r.output, images: kind === 'image' ? 1 : 0 }); return r; } catch (e) { note(kind, e); record({ ...base, ok: false, error: e.message, ms: Date.now() - t }); throw e; }
  }, ctx.signal);
}
export const think = (req, meta, ctx) => { const s = reasoning(); return call('reasoning', s, meta, (signal) => s.p.structured({ ...req, model: s.model, signal }), limits().llmTimeout, ctx).then((r) => r.data); };
export const paint = (req, meta, ctx) => { const s = imaging(); return call('image', s, meta, (signal) => s.p.image({ ...req, model: s.model, signal }), limits().imageTimeout, ctx); };
