// Projects on disk: studio-data/projects/<id>/{project.json, concepts/, versions/<n>/}. No database.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { dataDir } from './config.mjs';
import { Fault } from './runtime.mjs';

export const STAGES = ['Understanding prompt', 'Creating design specification', 'Generating concept art', 'Evaluating visual design', 'Awaiting your approval', 'Building 3D geometry', 'Applying materials', 'Rendering preview', 'Visual quality inspection', 'Refining model', 'Exporting GLB', 'Completed'];
const base = () => join(dataDir(), 'projects'), live = new Map();
export const dir = (id, ...p) => { if (!/^[a-z0-9-]{3,64}$/.test(id)) throw new Fault('Unknown project.'); return join(base(), id, ...p); };
export function save(p) { p.updated = new Date().toISOString(); const f = dir(p.id, 'project.json'); writeFileSync(f + '.tmp', JSON.stringify(p, null, 1)); renameSync(f + '.tmp', f); return p; }
export function create(prompt, auto) {
  const slug = (prompt.toLowerCase().match(/[a-z0-9]+/g) || ['design']).slice(0, 4).join('-').slice(0, 40), id = `${slug}-${randomUUID().slice(0, 4)}`; mkdirSync(dir(id, 'concepts'), { recursive: true }); mkdirSync(dir(id, 'versions'));
  const p = { id, prompt, auto: !!auto, created: new Date().toISOString(), state: 'idle', waiting: null, error: null, stages: STAGES.map((name) => ({ name, state: 'pending' })), design: null, designs: [], concepts: [], approved: null, versions: [], current: null, undone: [], locked: [], log: [] }; live.set(id, p); return save(p);
}
export function open(id) {
  if (live.has(id)) return live.get(id); const f = dir(id, 'project.json'); if (!existsSync(f)) throw new Fault('Unknown project.'); const p = JSON.parse(readFileSync(f, 'utf8'));
  if (p.state === 'running') { p.state = 'failed'; p.error = { message: 'The server stopped while this was running. Run the step again.', code: 'interrupted' }; for (const s of p.stages) if (s.state === 'running') s.state = 'failed'; } live.set(id, p); return p;
}
export const list = () => (existsSync(base()) ? readdirSync(base()).filter((d) => existsSync(join(base(), d, 'project.json'))).map((d) => open(d)).sort((a, b) => (a.created < b.created ? 1 : -1)).map((p) => ({ id: p.id, name: p.design?.character?.name || p.prompt, state: p.state, waiting: p.waiting, versions: p.versions.length, created: p.created })) : []);
export function remove(id) { const p = open(id); if (p.state === 'running') throw new Fault('Cancel the running step first.'); rmSync(dir(id), { recursive: true, force: true }); live.delete(id); }
export const version = (p, n = p.current) => p.versions.find((v) => v.n === n) || null;
/** Every build is kept. Undo and rollback only move the pointer, so nothing is ever lost. */
export function addVersion(p, build, changes, reason) { const v = { n: (p.versions.at(-1)?.n || 0) + 1, parent: p.current, created: new Date().toISOString(), reason, changes, build, state: 'building', renders: {}, metrics: null, geometry: null, review: null, label: '' }; mkdirSync(dir(p.id, 'versions', String(v.n)), { recursive: true }); p.versions.push(v); return v; }
export function dropVersion(p, v) { p.versions = p.versions.filter((x) => x !== v); rmSync(dir(p.id, 'versions', String(v.n)), { recursive: true, force: true }); }
export function point(p, n) { if (!version(p, n)) throw new Fault('That version does not exist.'); p.current = n; }
