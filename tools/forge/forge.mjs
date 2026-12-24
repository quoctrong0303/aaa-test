// The asset forge: one command takes a written brief to a reviewed, rigged, animated GLB.
//   node tools/forge/forge.mjs <asset> [--from stage] [--until stage] [--rounds n] [--provider name] [--final]
//   node tools/forge/forge.mjs --services        what is connected, what it costs, what is missing
// Stages: sheet, cut, mesh, marks, refine, review, rig, motion, check. Each one is cached under studio-data/forge/<asset>/ and runs again only when its input changes.
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { ROOT, dataDir, env } from '../studio/config.mjs';
import { imaging, paint, reasoning } from '../studio/providers.mjs';
import { Fault } from '../studio/runtime.mjs';
import { findBlender } from '../character/engines.mjs';
import { sheetPrompt } from './art-direction.mjs';
import { KNOBS, review } from './critic.mjs';
import { POINTS, locate } from './landmarks.mjs';
import { MESH } from './mesh.mjs';

const HERE = join(ROOT, 'tools/forge'), STAGES = ['sheet', 'cut', 'mesh', 'marks', 'refine', 'review', 'rig', 'motion', 'check'];
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; }, flag = (n) => process.argv.includes('--' + n);
const say = (...a) => console.log(new Date().toLocaleTimeString('en-GB'), ...a), ctx = { signal: undefined, log: (m) => say(' ', m) };
const sha = (...x) => { const h = createHash('sha1'); for (const v of x) h.update(typeof v === 'string' && existsSync(v) ? readFileSync(v) : JSON.stringify(v ?? null)); return h.digest('hex').slice(0, 12); };
function blender(script, args, dir = HERE) {
  return new Promise((ok, no) => {
    const exe = findBlender(); if (!exe) return no(new Fault('Blender was not found. Set BLENDER_PATH.')); const out = [], p = spawn(exe, ['-b', '--factory-startup', '--python-exit-code', '3', '-P', join(dir, script), '--', ...args.map(String)], { windowsHide: true }); let tail = '';
    const take = (d) => { tail = (tail + d).slice(-3000); for (const l of String(d).split(/\r?\n/)) if (l.startsWith('@@')) out.push(l.slice(2)); }; p.stdout.on('data', take); p.stderr.on('data', take);
    p.on('error', no); p.on('close', (c) => (c ? no(new Fault(`${script} failed: ${(tail.match(/^\S*(Error|Exit|Exception).*/gm) || tail.trim().split('\n').slice(-3)).join(' | ')}`)) : ok(out)));
  });
}

export async function forge(id, o = {}) {
  const file = join(HERE, 'assets', `${id}.json`); if (!/^[a-z0-9-]+$/.test(id) || !existsSync(file)) throw new Fault(`There is no asset "${id}" in tools/forge/assets.`);
  const A = JSON.parse(readFileSync(file, 'utf8')), D = join(dataDir(), 'forge', id), at = (...n) => join(D, ...n), S = existsSync(at('state.json')) ? JSON.parse(readFileSync(at('state.json'), 'utf8')) : { done: {}, rounds: [] }; mkdirSync(D, { recursive: true });
  const keep = () => writeFileSync(at('state.json'), JSON.stringify(S, null, 1)), from = STAGES.indexOf(o.from || 'sheet'), until = STAGES.indexOf(o.until || 'check'); if (from < 0 || until < 0) throw new Fault(`Stages are ${STAGES.join(', ')}.`);
  /** Runs fn unless the same input already gave the same files. --from forces a stage and what follows. */
  const step = async (name, key, files, fn) => { const i = STAGES.indexOf(name); if (i > until) return false; if (S.done[name] === key && files.every(existsSync) && !(o.from && i >= from)) { say(name, 'unchanged'); return true; } const t = Date.now(); say(name, '...'); await fn(); S.done[name] = key; keep(); say(name, `done in ${((Date.now() - t) / 1000).toFixed(0)} s`); return true; };
  const code = (n) => join(HERE, n), sheet = existsSync(at('sheet.jpg')) || !A.sheet ? at('sheet.jpg') : resolve(ROOT, A.sheet);
  const views = A.views || (A.kind === 'humanoid' ? { front: [0, 0, 0.36, 1], left: [0.36, 0, 0.64, 1], back: [0.64, 0, 1, 1] } : { left: [0, 0, 0.5, 1], front: [0.5, 0, 0.75, 1], back: [0.75, 0, 1, 1] }), refs = Object.fromEntries(Object.keys(views).map((v) => [v, at(`${v}.png`)]));

  // an approved sheet is never painted over: delete the file to ask for a new one
  if (!existsSync(sheet)) await step('sheet', sha(sheetPrompt(A)), [sheet], async () => { process.env.STUDIO_IMAGE_SIZE = '2K'; const r = await paint({ prompt: sheetPrompt(A), aspect: '16:9' }, { project: id, task: 'forge sheet' }, ctx); writeFileSync(sheet, r.data); });
  if (!await step('cut', sha(sheet, views, !!A.floor, code('cutout.py')), Object.values(refs), async () => { for (const [v, b] of Object.entries(views)) await blender('cutout.py', ['--src', sheet, '--out', refs[v], '--box', b.join(','), ...(A.floor ? ['--floor'] : [])]); })) return S;

  // corrections and scores belong to one version of the asset: when its recipe changes, the loop starts over
  const recipe = sha(A.mesh, A.refine, A.sculpt, A.tuck, A.cut, A.attach, A.grooves, A.cracks, A.bone, A.script, ...(A.mesh?.script ? [resolve(ROOT, A.mesh.script)] : [])); if (S.recipe !== recipe) { S.old = [...(S.old || []), ...S.rounds.map(({ total, at }) => ({ total, at }))]; S.recipe = recipe; S.rounds = []; delete S.knobs; keep(); }
  const raw = at('raw.glb'), built = !!A.script, coded = A.mesh?.provider === 'blender'; let knobs = { ...Object.fromEntries(Object.keys(KNOBS).map((k) => [k, ({ roughness: 0.72, bend: 0.9 })[k] ?? 1])), ...Object.fromEntries(Object.entries(A.refine || {}).filter(([k]) => KNOBS[k])), ...S.knobs };
  if (!await step('mesh', built ? sha(A.script, ...(A.script.sources || []).map((f) => resolve(ROOT, f))) : coded ? sha(resolve(ROOT, A.mesh.script), code('sculpt/kit.py'), code('attach.py')) : sha(A.mesh, Object.values(refs).map((f) => sha(f))), [raw], async () => {
    if (built) { say(' ', (await blender(A.script.file, ['--out', at('build'), ...A.script.args], join(ROOT, 'tools/character/blender'))).at(-1)); copyFileSync(at('build', 'character.glb'), raw); return; }
    if (coded && !o.provider) { for (const l of await blender(basename(A.mesh.script), ['--out', raw, '--tex', A.tex || 2048], dirname(resolve(ROOT, A.mesh.script)))) say(' ', l); writeFileSync(at('marks-on-sheet.json'), '{}'); return; } // modelled in code from measurements of the sheet: its joints are known, nothing has to be found
    const want = o.provider || A.mesh?.provider || env('FORGE_MESH', 'trellis'), s = MESH[want]; if (!s) throw new Fault(`Unknown image-to-3D service "${want}".`); const why = s.ready(); if (why) throw new Fault(`${s.label}: ${why}`, { code: 'not_configured' });
    let last = ''; const r = await s.mesh({ views: refs, out: raw, opt: { ...A.mesh, ...(A.mesh?.path ? { path: resolve(ROOT, A.mesh.path) } : {}) }, signal: AbortSignal.timeout(15 * 60000), on: (p, m) => { if (m !== last) say(' ', s.label, (last = m)); } }); say(' ', s.label, r.bytes, 'bytes, about $' + r.usd);
  })) return S;

  const marks = at('marks.json'), marked = !built && !coded && POINTS[A.rig] && refs.left; if (marked && !await step('marks', sha(raw, refs.left, code('landmarks.mjs')), [marks], async () => {
    await blender('views.py', ['--model', raw, '--out', at('marking'), '--views', 'left', '--px', 900, '--samples', 3]); const pic = (f) => ({ data: readFileSync(f), mime: 'image/png' });
    writeFileSync(marks, JSON.stringify(await locate({ asset: A, images: [{ name: 'CONCEPT', ...pic(refs.left) }, { name: 'MODEL', ...pic(at('marking', 'left.png')) }] }, ctx), null, 1));
  })) return S;
  const model = built ? raw : at('refined.glb'), refine = () => (built ? true : step('refine', sha(raw, A.refine, A.height, A.turn, knobs, code('refine.py'), marked ? marks : 0, A.sculpt, A.tuck, A.cut, A.attach, A.grooves, A.cracks, A.bone, code('attach.py')), [model], async () => { writeFileSync(at('asset.json'), JSON.stringify({ ...A, refine: { ...A.refine, ...knobs } })); const l = await blender('refine.py', ['--model', raw, '--asset', at('asset.json'), '--refs', D, '--out', model, '--tex', A.tex || 2048, ...(marked ? ['--marks', marks] : [])]); say(' ', l.at(-1)); }));
  const max = Number(o.rounds ?? env('FORGE_ROUNDS', 3)), names = ['front', 'left', 'back', 'quarter', ...(A.kind === 'creature' ? ['headside', 'headfront'] : ['headfront'])];
  for (let n = 1; ; n++) {
    if (!await refine()) return S; const pics = at('views'); let result;
    if (!await step('review', sha(model, code('views.py'), code('critic.mjs'), code('art-direction.mjs')), [at('review.json')], async () => {
      const halves = [names.filter((_, i) => i % 2), names.filter((_, i) => !(i % 2))], got = await Promise.all(halves.map((v) => blender('views.py', ['--model', model, '--out', pics, '--views', v.join(','), '--px', o.final ? 720 : 420, '--refs', D, ...(A.head ? ['--head', A.head.join(',')] : [])]))), info = got.map((g) => JSON.parse(g.at(-1)));
      const measured = { triangles: info[0].triangles, size_in_metres: info[0].size, outline_overlap: Object.assign({}, ...info.map((x) => x.overlap)), ...(existsSync(at('refined.json')) && !built ? JSON.parse(readFileSync(at('refined.json'), 'utf8')) : {}) };
      const images = [{ name: 'APPROVED CONCEPT SHEET', data: readFileSync(sheet), mime: 'image/jpeg' }, ...names.map((v) => ({ name: `MODEL ${v}`, data: readFileSync(join(pics, v + '.png')), mime: 'image/png' }))];
      result = await review({ asset: A, images, measured, knobs: built ? null : knobs, past: S.rounds.slice(-3).map((r) => ({ total: r.total, adjust: r.adjust })) }, ctx); Object.assign(result, { measured, knobs, at: new Date().toISOString() }); S.rounds.push({ at: result.at, total: result.total, passed: result.passed, scores: result.scores, adjust: result.adjust, knobs }); writeFileSync(at('review.json'), JSON.stringify(result, null, 1)); writeFileSync(at(`review-${(S.old || []).length + S.rounds.length}.json`), JSON.stringify(result, null, 1));
    })) return S;
    result ||= JSON.parse(readFileSync(at('review.json'), 'utf8')); say(`score ${result.total} of 100, ${result.passed ? 'PASSED' : 'not passed'}${result.blocked.length ? ' (' + result.blocked.join('; ') + ')' : ''}`); for (const d of result.defects) say(`   [${d.severity}] ${d.part}: ${d.problem} -> ${d.fix}`);
    if (result.passed) break;
    if (o.accept) { S.accepted = { score: result.total, reason: o.accept, at: new Date().toISOString() }; keep(); say(`accepted by hand at ${result.total}: ${o.accept}`); break; }
    const next = { ...knobs, ...Object.fromEntries(result.adjust.map((x) => [x.knob, x.value])) }, moved = JSON.stringify(next) !== JSON.stringify(knobs);
    if (built || !moved || n >= max) { // no automatic remedy is left: keep the best round and hand the written list to a person
      const best = S.rounds.reduce((a, b) => (b.total > a.total ? b : a)); if (!built && best.total > result.total) { knobs = S.knobs = best.knobs; o = { ...o, from: undefined }; await refine(); } keep(); throw new Fault(`"${A.name}" stopped at ${best.total}. ${result.regenerate ? 'The critic asks for a new mesh: change "seed" or the provider. ' : ''}The corrections are in ${at('review.json')}.`, { code: 'rejected' });
    }
    for (const x of result.adjust) say(`   ${x.knob}: ${knobs[x.knob]} -> ${x.value} (${x.reason})`); knobs = S.knobs = next; o = { ...o, from: undefined }; keep();
  }

  const rigged = at('rigged.glb'), final = at(`${id}.glb`);
  if (built) copyFileSync(raw, final);
  else if (A.kind === 'humanoid') { // the importer of the character tools measures the joints, skins and animates any standing figure
    const dir = join(ROOT, 'tools/character/blender'); mkdirSync(at('human'), { recursive: true });
    if (!await step('rig', sha(model, A.height, join(dir, 'hybrid.py'), join(dir, 'rigging.py'), join(dir, 'anim.py')), [final], async () => { const l = (await blender('hybrid.py', ['--model', model, '--out', at('human'), '--height', A.height], dir)).map((x) => JSON.parse(x)); for (const x of l) if (x.joints) say('  joints', JSON.stringify(x.joints)); copyFileSync(at('human', 'character.glb'), final); })) return S;
  } else {
    if (!await step('rig', sha(model, A.rig, A.joints, ...(A.chains || A.wing ? [A.chains, A.wing] : []), code('rig.py')), [rigged], async () => { writeFileSync(at('asset.json'), JSON.stringify(A)); say(' ', (await blender('rig.py', ['--model', model, '--asset', at('asset.json'), '--marks', at('marks-on-sheet.json'), '--out', rigged])).at(-1)); })) return S;
    const mover = A.motion === 'wyrm.py' ? A.motion : 'motion.py'; // a big winged beast has a script of its own
    if (!await step('motion', sha(rigged, A.rig, A.motion, A.motion === 'wyrm.py' ? at('asset.json') : 0, code(mover)), [final], async () => say(' ', (await blender(mover, ['--model', rigged, '--asset', at('asset.json'), '--out', final])).at(-1)))) return S;
  }
  await step('check', sha(final, code('check.py')), [at('check.json')], async () => { const l = await blender('check.py', ['--model', final, '--asset', file, '--out', at('check.json')]); for (const x of l) say(' ', x); });
  say('finished:', final); return S;
}

if (resolve(process.argv[1] || '') === resolve(HERE, 'forge.mjs')) {
  try {
    if (flag('services')) { const i = imaging(), r = reasoning(); say('concept sheets:', i.p?.label, i.problem || 'ready'); say('critic:', r.p?.label, r.problem || await r.p.probe?.() || 'ready'); for (const [k, s] of Object.entries(MESH)) say(`mesh ${k}: ${s.label}; ${s.views} view(s); about $${s.usd}; licence ${s.licence}; ${s.ready() || 'ready'}`); }
    else await forge(process.argv[2] || '', { from: arg('from'), until: arg('until'), rounds: arg('rounds'), provider: arg('provider'), final: flag('final'), accept: arg('accept') });
  } catch (e) { say('STOPPED:', e.message); process.exitCode = e.code === 'rejected' ? 2 : 1; }
}
