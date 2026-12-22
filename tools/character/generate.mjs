// npm run character -- --prompt "..." [--engine auto|blender|hybrid|external] [--model file.glb] [--id name] [--quality 1] [--blend]
import { mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { generate, listCharacters } from './engines.mjs';

const { values: a } = parseArgs({ options: { prompt: { type: 'string', default: '' }, engine: { type: 'string', default: 'auto' }, model: { type: 'string' }, spec: { type: 'string' }, id: { type: 'string' }, quality: { type: 'string', default: '1' }, blend: { type: 'boolean' } } });
if (!a.prompt && !a.model && !a.spec) { console.error('Usage: npm run character -- --prompt "..." [--engine auto|blender|hybrid|external] [--model file.glb] [--id name] [--blend]'); process.exit(1); }
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../public/characters'), id = (a.id || a.prompt || 'character').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'character', out = join(root, id), fresh = !existsSync(out); mkdirSync(out, { recursive: true }); let last = '';
try { const m = await generate({ ...a, id, out, model: a.model && resolve(a.model), spec: a.spec && resolve(a.spec), quality: +a.quality || 1 }, (p) => { const l = `${String(Math.round(p.progress * 100)).padStart(3)}%  ${p.label}`; if (l !== last) console.log((last = l)); }); writeFileSync(join(root, 'index.json'), JSON.stringify(listCharacters(root), null, 1)); console.log(`${m.engine}: ${join(out, 'character.glb')}`); } catch (e) { if (fresh) rmSync(out, { recursive: true, force: true }); console.error(e.message); process.exit(1); }
