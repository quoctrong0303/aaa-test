// Generation backends. Every engine turns a request into <out>/character.glb and reports only
// progress it has really made. Used by the dev server and by the command line.
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, copyFileSync, writeFileSync, readFileSync, openSync, readSync, closeSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url)), SCRIPTS = join(HERE, 'blender'), WIN = process.platform === 'win32';
const LABEL = { spec: 'Reading the prompt', head: 'Sculpting the head', hair: 'Growing hair', clothing: 'Cutting clothing', armour: 'Fitting armour', weapon: 'Forging the weapon', mesh: 'Assembling meshes', uv: 'Unwrapping UVs', rig: 'Binding the skeleton', animation: 'Keying animation', export: 'Exporting GLB', validate: 'Checking the result', import: 'Reading the external model', refine: 'Cleaning the mesh' };

let found;
export function findBlender() {
  if (found !== undefined) return found;
  const exe = WIN ? 'blender.exe' : 'blender', list = []; if (process.env.BLENDER_PATH) list.push(process.env.BLENDER_PATH, join(process.env.BLENDER_PATH, exe));
  const roots = WIN ? ['D:\\Blender', 'C:\\Blender', 'C:\\Program Files\\Blender Foundation'] : ['/Applications/Blender.app/Contents/MacOS', '/opt/blender'];
  for (const r of roots) if (existsSync(r)) { list.push(join(r, exe)); for (const d of readdirSync(r).sort().reverse()) list.push(join(r, d, exe)); }
  for (const p of (process.env.PATH || '').split(WIN ? ';' : ':')) if (p) list.push(join(p, exe));
  return (found = list.find((p) => existsSync(p) && statSync(p).isFile()) || null);
}
export const blenderVersion = () => new Promise((ok) => { const b = findBlender(); if (!b) return ok(null); const p = spawn(b, ['--version'], { windowsHide: true }); let s = ''; p.stdout.on('data', (d) => (s += d)); p.on('error', () => ok(null)); p.on('close', () => { const m = s.match(/Blender (\d+\.\d+\.\d+)/); ok(m ? { path: b, version: m[1] } : null); }); });

export function isGlb(path) { const f = openSync(path, 'r'), b = Buffer.alloc(12); readSync(f, b, 0, 12, 0); closeSync(f); return b.toString('latin1', 0, 4) === 'glTF' && b.readUInt32LE(4) === 2; }

function blender(script, args, on, signal) {
  return new Promise((ok, no) => {
    const exe = findBlender(); if (!exe) return no(new Error('Blender was not found. Set BLENDER_PATH to blender.exe, or unpack a portable copy to D:\\Blender.'));
    const p = spawn(exe, ['-b', '--factory-startup', '--python-exit-code', '3', '-P', join(SCRIPTS, script), '--', ...args], { windowsHide: true, signal }); let buf = '', tail = '', error = null, report = null;
    const line = (l) => { if (!l.startsWith('@@')) { tail = (tail + l + '\n').slice(-2000); return; } const m = JSON.parse(l.slice(2)); if (m.error) error = m.error; else { report = m.report || report; on({ stage: m.stage, progress: m.progress, label: LABEL[m.stage] || m.stage }); } };
    p.stdout.on('data', (d) => { buf += d; const L = buf.split(/\r?\n/); buf = L.pop(); L.forEach(line); }); p.stderr.on('data', (d) => (tail = (tail + d).slice(-2000)));
    p.on('error', (e) => no(e.name === 'AbortError' ? new Error('Cancelled') : e)); p.on('close', (c) => (c === 0 && report ? ok(report) : no(new Error(error || `Blender stopped with code ${c}. ${tail.trim().split('\n').pop() || ''}`))));
  });
}

export const ENGINES = {
  blender: { needsBlender: true, run: ({ prompt, spec, out, quality = 1, blend, cache }, on, sig) => blender('build.py', ['--prompt', prompt || '', '--out', out, '--quality', String(quality), ...(spec ? ['--spec', spec] : []), ...(cache ? ['--cache', cache] : []), ...(blend ? ['--blend'] : [])], on, sig) },
  hybrid: { needsBlender: true, needsModel: true, run: ({ prompt, model, out, quality = 1 }, on, sig) => blender('hybrid.py', ['--prompt', prompt || '', '--model', model, '--out', out, '--quality', String(quality)], on, sig) },
  external: { needsModel: true, run: async ({ model, out }, on) => { on({ stage: 'import', progress: 0.5, label: LABEL.import }); copyFileSync(model, join(out, 'character.glb')); on({ stage: 'import', progress: 1, label: LABEL.import }); return null; } },
};

/** auto: a supplied model is rigged by Blender when possible, a bare prompt is built procedurally. */
export function choose(want, { model, hasBlender }) {
  const e = want && want !== 'auto' ? want : model ? (hasBlender ? 'hybrid' : 'external') : 'blender', d = ENGINES[e]; if (!d) throw new Error(`Unknown engine "${e}"`);
  if (d.needsModel && !model) throw new Error(`The ${e} engine needs a GLB file.`); if (d.needsBlender && !hasBlender) throw new Error('Blender was not found. Set BLENDER_PATH to blender.exe, or unpack a portable copy to D:\\Blender.'); return e;
}
export async function generate(req, on = () => {}, signal) {
  if (req.model && !isGlb(req.model)) throw new Error('That file is not a binary glTF 2.0 (.glb) model.'); const engine = choose(req.engine, { model: req.model, hasBlender: !!findBlender() });
  await ENGINES[engine].run(req, on, signal); const glb = join(req.out, 'character.glb'); if (!existsSync(glb) || !isGlb(glb)) throw new Error('The engine finished without writing a valid GLB.');
  const meta = { id: req.id, engine, prompt: req.prompt || '', created: new Date().toISOString() }; writeFileSync(join(req.out, 'meta.json'), JSON.stringify(meta, null, 1)); return meta;
}
export function listCharacters(root) { if (!existsSync(root)) return []; return readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(root, d.name, 'meta.json'))).map((d) => JSON.parse(readFileSync(join(root, d.name, 'meta.json'), 'utf8'))).sort((a, b) => (a.created < b.created ? 1 : -1)); }
