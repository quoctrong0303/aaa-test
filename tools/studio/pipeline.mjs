// The workflow: design, concept, evaluation, approval, build, render, inspection, refinement, export.
// Each step can be run, watched, cancelled and repeated by itself. Nothing expensive starts before approval unless the project is automatic.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { listCharacters } from '../character/engines.mjs';
import { ROOT, limits } from './config.mjs';
import * as store from './store.mjs';
import { check, geometryReview, get, keywordDesign, normalise, patch } from './design.mjs';
import { VIEWS, direct, drawView, interpret, judgeConcept, judgeModel, modeller, picture } from './director.mjs';
import { imaging, reasoning } from './providers.mjs';
import { Fault, usage } from './runtime.mjs';
import { buildModel } from './workers.mjs';

/** When only the critic is unavailable the work goes on, unjudged and marked as such. */
const UNJUDGED = ['auth', 'quota', 'timeout', 'network', 'schema', 'failed'];
const running = new Map(), listeners = new Map();
export const RENDERS = ['front', 'side', 'back', 'three_quarter', 'face'];
export const watch = (id, fn) => { const s = listeners.get(id) || listeners.set(id, new Set()).get(id); s.add(fn); return () => s.delete(fn); };
export const publicState = (p) => ({ ...p, running: running.has(p.id), usage: usage(p.id), limits: limits() });
const tell = (p) => { store.save(p); for (const fn of listeners.get(p.id) || []) fn(publicState(p)); };
const log = (p, text, level = 'info') => { p.log.push({ at: new Date().toISOString(), level, text }); if (p.log.length > 300) p.log.splice(0, p.log.length - 300); };
function stage(p, i, state, note = '', progress) { const s = p.stages[i - 1]; if (state === 'running' && s.state !== 'running') s.started = Date.now(); if (state !== 'running' && s.state === 'running') s.ended = Date.now(); Object.assign(s, { state, note, progress }); tell(p); }
const clearFrom = (p, i) => { for (const s of p.stages.slice(i - 1)) Object.assign(s, { state: 'pending', note: '', progress: undefined, started: undefined, ended: undefined }); };

/** Run one task for a project. A second one is refused, a failure is written to the project and can be repeated. */
export function start(p, name, fn) {
  if (running.has(p.id)) throw new Fault('This project is already working on something.'); const ctl = new AbortController(), ctx = { signal: ctl.signal, log: (t, l) => { log(p, t, l); tell(p); } };
  running.set(p.id, ctl); Object.assign(p, { state: 'running', waiting: null, error: null, task: name }); tell(p);
  fn(ctx).then((waiting) => { p.state = waiting === 'done' ? 'done' : 'waiting'; p.waiting = waiting === 'done' ? null : waiting; }, (e) => {
    const cancelled = ctl.signal.aborted; p.state = 'failed'; p.error = { message: cancelled ? 'Cancelled.' : e.message, code: cancelled ? 'cancelled' : e.code || 'failed', task: name }; log(p, p.error.message, cancelled ? 'info' : 'error'); if (!(e instanceof Fault) && !cancelled) console.error(e);
    for (const s of p.stages) if (s.state === 'running') Object.assign(s, { state: 'failed', note: p.error.message, ended: Date.now(), progress: undefined });
  }).finally(() => { running.delete(p.id); tell(p); }); return p;
}
export const cancel = (p) => { running.get(p.id)?.abort(); };
export const cancelAll = () => running.forEach((c) => c.abort());

// ---------- 1-2 design ----------
export async function designStep(p, ctx, { request, source } = {}) {
  clearFrom(p, 1); stage(p, 1, 'running', source === 'keywords' ? 'Reading keywords, without AI' : 'The art director is reading the brief');
  let d; if (source === 'keywords') { d = await keywordDesign(p.prompt); ctx.log('Specification made from keywords only. No AI took part.', 'warn'); } else d = await direct(p, ctx, request);
  stage(p, 1, 'done'); stage(p, 2, 'running'); if (p.design) p.designs.push({ at: new Date().toISOString(), design: p.design }); p.design = d; p.designs = p.designs.slice(-10); p.approved = null;
  for (const x of d.not_buildable || []) ctx.log(`Cannot be modelled: ${x}`, 'warn'); stage(p, 2, 'done', source === 'keywords' ? 'From keywords, no AI' : d.character.name);
  if (!modeller(d)) ctx.log(`There is no 3D generator for the category "${d.character.category}" yet. The design and concept steps still work.`, 'warn');
}
// ---------- 3-4 concept ----------
export const active = (p) => Object.keys(VIEWS).map((v) => p.concepts.findLast((c) => c.view === v && c.active)).filter(Boolean);
const conceptPic = (p, c) => picture(store.dir(p.id, 'concepts', c.file), `Concept, ${VIEWS[c.view].label}`, { view: c.view, concept: true });
export function addConcept(p, view, data, mime, more = {}) { if (!VIEWS[view]) throw new Fault('Unknown view.'); const id = (p.concepts.at(-1)?.id || 0) + 1, file = `${id}-${view}${mime === 'image/png' ? '.png' : mime === 'image/webp' ? '.webp' : '.jpg'}`; writeFileSync(store.dir(p.id, 'concepts', file), data); for (const c of p.concepts) if (c.view === view) c.active = false; const c = { id, view, file, active: true, created: new Date().toISOString(), ...more }; p.concepts.push(c); p.approved = null; return c; }
async function draw(p, views, notes, ctx) {
  const L = limits(), i = imaging(), price = i.p?.price?.(i.model) || 0; if (i.problem) throw new Fault(i.problem, { code: 'not_configured' });
  const spent = usage(p.id).usd; if (spent + price * views.length > L.budgetUsd) throw new Fault(`This would pass the project's budget of $${L.budgetUsd} ($${spent.toFixed(2)} used, about $${(price * views.length).toFixed(2)} needed). Raise STUDIO_BUDGET_USD to continue.`, { code: 'budget' });
  let done = 0; const one = async (v) => { const front = active(p).find((c) => c.view === 'front'), old = active(p).find((c) => c.view === v), refs = [...(front && v !== 'front' ? [conceptPic(p, front)] : []), ...(notes[v] && old ? [conceptPic(p, old)] : [])]; const r = await drawView(p, v, refs, notes[v], ctx); addConcept(p, v, r.data, r.mime, { by: i.id, model: i.model, note: notes[v] || '' }); stage(p, 3, 'running', `${++done} of ${views.length} images`); };
  stage(p, 3, 'running', `0 of ${views.length} images`); if (views.includes('front')) await one('front'); const rest = await Promise.allSettled(views.filter((v) => v !== 'front').map(one)), bad = rest.find((x) => x.status === 'rejected'); if (bad) throw bad.reason;
  stage(p, 3, 'done', `${views.length} images`);
}
export async function judgeStep(p, ctx) {
  const pics = active(p), r = reasoning(); if (!pics.length) { stage(p, 4, 'skipped', 'No concept images to judge'); return null; } if (r.problem) { stage(p, 4, 'skipped', `Not judged: ${r.problem}`); return null; }
  stage(p, 4, 'running', 'The visual critic is looking at the images'); let v; try { v = await judgeConcept(p, pics.map((c) => conceptPic(p, c)), ctx); } catch (e) { if (ctx.signal.aborted || !UNJUDGED.includes(e.code)) throw e; ctx.log(`The concept was not judged: ${e.message}`, 'warn'); stage(p, 4, 'skipped', `Not judged: ${e.message}`); return null; } p.conceptReview = { ...v, images: pics.map((c) => c.id), at: new Date().toISOString() }; ctx.log(`Concept critic: ${v.verdict}, average ${v.mean}. ${v.summary}`); stage(p, 4, 'done', `${v.verdict.replace('_', ' ').toLowerCase()}, ${v.mean} of 10`); return v;
}
export async function conceptStep(p, ctx, { views = Object.keys(VIEWS), notes = {} } = {}) {
  clearFrom(p, 3); p.conceptReview = null; const problem = imaging().problem; if (problem) { stage(p, 3, 'skipped', problem); ctx.log(`No concept art: ${problem}`, 'warn'); await judgeStep(p, ctx); return; }
  for (let round = 1; ; round++) {
    await draw(p, views, notes, ctx); const v = await judgeStep(p, ctx); if (!v || v.verdict === 'APPROVED' || round >= limits().conceptRounds || !v.revisions.length) return;
    notes = {}; for (const r of v.revisions) notes[r.view] = [notes[r.view], r.instruction].filter(Boolean).join(' '); views = notes.front ? Object.keys(VIEWS).filter((x) => active(p).some((c) => c.view === x)) : Object.keys(notes); ctx.log(`Round ${round + 1}: redrawing ${views.map((x) => VIEWS[x].label.toLowerCase()).join(', ')}.`);
  }
}
export function askApproval(p) { stage(p, 5, 'waiting', active(p).length ? '' : 'Approve the specification alone: there is no concept art'); return 'approval'; }
export function approve(p) { if (!p.design) throw new Fault('There is no design to approve yet.'); if (!modeller(p.design)) throw new Fault(`There is no 3D generator for the category "${p.design.character.category}" yet.`); p.approved = { at: new Date().toISOString(), concepts: active(p).map((c) => c.id), review: p.conceptReview?.verdict || null }; p.round = 0; stage(p, 5, 'done', p.approved.concepts.length ? 'Concept approved' : 'Specification approved, without concept art'); log(p, 'Approved for 3D.'); }

// ---------- 6-7 build ----------
const PAINT = new Set(['mesh', 'uv', 'rig', 'animation', 'export', 'validate']);
export async function buildStep(p, ctx, { build = p.design.build, changes = [], reason = 'First build' } = {}) {
  if (!p.approved) throw new Fault('Approve the design first.'); clearFrom(p, 6); if (changes.length) stage(p, 10, 'done', reason); const v = store.addVersion(p, build, changes, reason), out = store.dir(p.id, 'versions', String(v.n)); stage(p, 6, 'running', 'Waiting for a Blender worker');
  try { await buildModel({ project: p.id, task: `version ${v.n}`, build, out, cache: store.dir(p.id, 'cache') }, (m) => { if (PAINT.has(m.stage)) { if (p.stages[5].state !== 'done') stage(p, 6, 'done'); stage(p, 7, 'running', m.label, m.progress); } else stage(p, 6, 'running', m.label, m.progress); }, ctx); } catch (e) { store.dropVersion(p, v); throw e; }
  v.report = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8')); v.state = 'built'; p.current = v.n; p.undone = []; const c = v.report.components || {}; stage(p, 6, 'done', c.reused?.length ? `Rebuilt ${c.built.join(', ') || 'nothing'}; kept ${c.reused.length} parts` : `${v.report.stats.triangles?.toLocaleString('en') || ''} triangles`.trim()); stage(p, 7, 'done');
  ctx.log(`Version ${v.n} built in ${Math.round(v.report.seconds)} s.`); stage(p, 8, 'waiting', 'The 3D view in this page takes the pictures'); return 'renders';
}
// ---------- 8-10 render, inspect, refine ----------
export function addRender(p, n, view, data) { const v = store.version(p, n); if (!v || !RENDERS.includes(view)) throw new Fault('Unknown render.'); const file = `${view}.jpg`; writeFileSync(store.dir(p.id, 'versions', String(n), file), data); v.renders[view] = file; return v; }
export async function inspectStep(p, ctx, { refine = true } = {}) {
  const v = store.version(p); if (!v || !Object.keys(v.renders).length) throw new Fault('There are no renders to inspect yet.'); clearFrom(p, 9); stage(p, 8, 'done', `${Object.keys(v.renders).length} views`); stage(p, 9, 'running', 'Measuring the model');
  v.geometry = geometryReview(p.design, v, v.build); const failed = v.geometry.tests.filter((t) => !t.ok), r = reasoning(); v.review = null;
  if (r.problem) ctx.log(`No visual critique: ${r.problem}`, 'warn'); else {
    stage(p, 9, 'running', 'The visual critic compares renders and concept'); const pics = [...active(p).filter((c) => p.approved?.concepts.includes(c.id)).map((c) => conceptPic(p, c)), ...RENDERS.filter((x) => v.renders[x]).map((x) => picture(store.dir(p.id, 'versions', String(v.n), v.renders[x]), `3D render, ${x.replace('_', ' ')}`))];
    try { v.review = await judgeModel(p, v, pics, ctx); ctx.log(`Critic on version ${v.n}: ${v.review.verdict}, average ${v.review.mean}. ${v.review.summary}`); } catch (e) { if (ctx.signal.aborted || !UNJUDGED.includes(e.code)) throw e; ctx.log(`No visual critique: ${e.message}`, 'warn'); }
  }
  const good = v.geometry.ok && v.review?.verdict === 'APPROVED'; stage(p, 9, 'done', v.review ? `${v.review.verdict.replace('_', ' ').toLowerCase()}, ${v.review.mean} of 10${failed.length ? `; ${failed.length} measurements off` : ''}` : `Measurements only: ${failed.length ? `${failed.length} off` : 'all in range'}. Not judged for beauty.`);
  const fixes = [...v.geometry.fixes, ...(v.review?.corrections || []).filter((c) => !v.geometry.fixes.some((g) => g.path === c.path))];
  if (!good && refine && fixes.length && (p.round || 0) < limits().modelRounds) { const next = patch(v.build, fixes, p.locked); for (const x of next.refused) ctx.log(`Not changed, ${x.path}: ${x.why}`); if (next.applied.length) { p.round = (p.round || 0) + 1; stage(p, 10, 'running', next.applied.map((c) => c.path.split('.').slice(-2).join(' ')).join(', ')); return buildStep(p, ctx, { build: next.build, changes: next.applied, reason: `Refinement ${p.round}` }); } }
  const rated = p.versions.filter((x) => x.review && x.review.mean > (v.review?.mean ?? Infinity)); if (rated.length && v.review) { const best = rated.sort((a, b) => b.review.mean - a.review.mean)[0]; store.point(p, best.n); ctx.log(`Version ${best.n} scored higher (${best.review.mean}), so it is selected again.`); }
  if (p.stages[9].state === 'pending') stage(p, 10, 'skipped', good ? 'Nothing to correct' : fixes.length ? 'Round limit reached' : v.review ? 'No correction available' : 'Measurements ask for no change'); if (good && p.auto) return exportStep(p, ctx); return 'accept';
}
// ---------- 11-12 export ----------
export async function exportStep(p, ctx) {
  const v = store.version(p); if (!v?.report) throw new Fault('There is no finished model to export.'); stage(p, 11, 'running'); const root = join(ROOT, 'public/characters'), out = join(root, p.id), from = store.dir(p.id, 'versions', String(v.n)); mkdirSync(out, { recursive: true });
  for (const f of ['character.glb', 'report.json', 'spec.json']) if (existsSync(join(from, f))) copyFileSync(join(from, f), join(out, f)); writeFileSync(join(out, 'meta.json'), JSON.stringify({ id: p.id, engine: 'blender', prompt: p.design.character.name || p.prompt, created: new Date().toISOString(), project: p.id, version: v.n }, null, 1)); writeFileSync(join(root, 'index.json'), JSON.stringify(listCharacters(root), null, 1));
  p.exported = { version: v.n, at: new Date().toISOString() }; stage(p, 11, 'done', `Version ${v.n}`); stage(p, 12, 'done', v.review?.verdict === 'APPROVED' ? 'Passed visual inspection' : v.review ? 'Accepted by you below the quality bar' : 'Accepted by you, without a visual critique'); ctx.log(`Exported version ${v.n}.`); return 'done';
}

// ---------- what the page may ask for ----------
const idle = (p) => { if (running.has(p.id)) throw new Fault('This project is already working on something.'); };
const move = (p, n) => { idle(p); store.point(p, n); p.state = 'waiting'; p.waiting = Object.keys(store.version(p).renders).length ? 'accept' : 'renders'; p.error = null; tell(p); return p; };
async function afterDesign(p, ctx) { await conceptStep(p, ctx); if (!p.auto) return askApproval(p); if (p.conceptReview?.verdict !== 'APPROVED') { ctx.log(`Automatic mode stopped: the concept ${p.conceptReview ? 'did not pass' : 'was not judged'}.`, 'warn'); return askApproval(p); } approve(p); return buildStep(p, ctx); }
const changed = (p, build, changes, reason) => start(p, 'rebuild', (ctx) => { p.round = 0; return buildStep(p, ctx, { build, changes, reason }); });
export const ACTIONS = {
  design: (p, b) => start(p, 'design', async (ctx) => { await designStep(p, ctx, { source: b.source === 'keywords' ? 'keywords' : undefined }); if (b.source === 'keywords') { clearFrom(p, 3); stage(p, 3, 'skipped', 'Needs a specification from the art director'); stage(p, 4, 'skipped', 'No concept images to judge'); return askApproval(p); } return afterDesign(p, ctx); }),
  revise: (p, b) => { const t = String(b.request || '').trim().slice(0, 2000); if (!t) throw new Fault('Write what should change.'); return start(p, 'revise', async (ctx) => { await designStep(p, ctx, { request: t }); await conceptStep(p, ctx, active(p).length ? { notes: Object.fromEntries(active(p).map((c) => [c.view, t])) } : {}); return askApproval(p); }); },
  concept: (p, b) => { if (!p.design || p.design.source === 'keywords') throw new Fault('Concept art needs a specification from the art director.'); const views = (b.views || []).filter((v) => VIEWS[v]), note = String(b.note || '').slice(0, 1000); return start(p, 'concept', async (ctx) => { await conceptStep(p, ctx, { ...(views.length ? { views } : {}), notes: note ? Object.fromEntries((views.length ? views : Object.keys(VIEWS)).map((v) => [v, note])) : {} }); return askApproval(p); }); },
  judge: (p) => start(p, 'judge', async (ctx) => { clearFrom(p, 4); await judgeStep(p, ctx); return askApproval(p); }),
  pick: (p, b) => { idle(p); const c = p.concepts.find((x) => x.id === b.id); if (!c) throw new Fault('Unknown image.'); for (const x of p.concepts) if (x.view === c.view) x.active = x === c; p.approved = null; p.conceptReview = null; clearFrom(p, 4); p.state = 'waiting'; p.waiting = askApproval(p); tell(p); return p; },
  approve: (p) => { idle(p); approve(p); return start(p, 'build', (ctx) => buildStep(p, ctx)); },
  spec: (p, b) => { idle(p); if (!p.design) throw new Fault('There is no design yet.'); const r = patch(p.design.build, [{ path: b.path, value: b.value }]); if (r.refused[0] && !r.applied.length) throw new Fault(r.refused[0].why); p.design.build = r.build; p.approved = null; tell(p); return p; },
  change: (p, b) => { idle(p); const v = store.version(p); if (!v) throw new Fault('Build a model first.'); const r = patch(v.build, (b.changes || []).slice(0, 60), p.locked); if (!r.applied.length) throw new Fault(r.refused[0]?.why || 'Nothing to change.'); return changed(p, r.build, r.applied, 'Edited by you'); },
  request: (p, b) => { const t = String(b.request || '').trim().slice(0, 2000), v = store.version(p); if (!t) throw new Fault('Write what should change.'); if (!v) throw new Fault('Build a model first.'); return start(p, 'request', async (ctx) => { const pics = RENDERS.filter((x) => v.renders[x]).slice(0, 3).map((x) => picture(store.dir(p.id, 'versions', String(v.n), v.renders[x]), `Render, ${x}`)); stage(p, 10, 'running', 'Reading your request'); const a = await interpret(p, v, t, pics, ctx); for (const x of a.cannot) ctx.log(`Cannot be done with the modeller: ${x}`, 'warn'); const r = patch(v.build, a.changes, p.locked); for (const x of r.refused) ctx.log(`Not changed, ${x.path}: ${x.why}`); if (!r.applied.length) { stage(p, 10, 'skipped', 'The request led to no change'); return 'accept'; } p.round = 0; return buildStep(p, ctx, { build: r.build, changes: r.applied, reason: t }); }); },
  inspect: (p, b) => start(p, 'inspect', (ctx) => inspectStep(p, ctx, { refine: b.refine !== false })),
  undo: (p) => { const v = store.version(p); if (!v?.parent) throw new Fault('There is nothing to undo.'); idle(p); p.undone.push(v.n); return move(p, v.parent); },
  redo: (p) => { idle(p); const n = p.undone.at(-1); if (!n) throw new Fault('There is nothing to redo.'); p.undone.pop(); return move(p, n); },
  goto: (p, b) => { idle(p); p.undone = []; return move(p, Number(b.version)); },
  label: (p, b) => { const v = store.version(p, Number(b.version)); if (!v) throw new Fault('That version does not exist.'); v.label = String(b.label || '').slice(0, 60); tell(p); return p; },
  lock: (p, b) => { check(b.path, get(store.version(p)?.build || p.design.build, b.path)); p.locked = p.locked.includes(b.path) ? p.locked.filter((x) => x !== b.path) : [...p.locked, b.path]; tell(p); return p; },
  auto: (p, b) => { p.auto = !!b.on; tell(p); return p; },
  export: (p) => start(p, 'export', (ctx) => exportStep(p, ctx)),
  cancel: (p) => { cancel(p); return p; },
};
export function uploaded(p, view, data, mime) { idle(p); const c = addConcept(p, view, data, mime, { by: 'you', note: 'Uploaded' }); p.conceptReview = null; clearFrom(p, 3); stage(p, 3, 'done', 'Your own images'); stage(p, 4, 'skipped', 'Not judged yet: use "Judge again"'); p.state = 'waiting'; p.waiting = p.design ? askApproval(p) : null; tell(p); return c; }
export const conceptMime = (f) => ({ '.png': 'image/png', '.webp': 'image/webp' })[extname(f)] || 'image/jpeg';
export { normalise };
