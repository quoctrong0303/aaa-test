// The design specification: its schema, the modelling parameters Blender obeys, and safe edits to them.
// PARAMS is the single source for the model's output schema, the critic's corrections and the editor in the page.
import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { findBlender } from '../character/engines.mjs';
import { ROOT } from './config.mjs';
import { Fault } from './runtime.mjs';

const n = (min, max, label, group, about) => ({ type: 'number', min, max, label, group, about }), c = (label, group, about) => ({ type: 'color', label, group, about }), e = (of, label, group, about) => ({ type: 'enum', of, label, group, about }), b = (label, group, about) => ({ type: 'boolean', label, group, about });
export const PARAMS = {
  'body.sex': e(['female', 'male'], 'Body type', 'Body', 'base anatomy'),
  'body.height': n(1.4, 2.3, 'Height (m)', 'Body'), 'body.muscle': n(0, 1, 'Muscle', 'Body', '0 slight, 0.45 athletic, 1 heavy'),
  'proportions.head': n(0.8, 1.6, 'Head size', 'Proportions', '1.0 is realistic (7.9 heads tall); 0.92 heroic; 1.15 anime; 1.4 chibi-like'), 'proportions.neck': n(0.75, 1.35, 'Neck length', 'Proportions'),
  'proportions.shoulders': n(0.82, 1.35, 'Shoulder width', 'Proportions'), 'proportions.chest': n(0.85, 1.3, 'Chest', 'Proportions'), 'proportions.waist': n(0.78, 1.25, 'Waist', 'Proportions'), 'proportions.hips': n(0.85, 1.25, 'Hips', 'Proportions'), 'proportions.torso_length': n(0.8, 1.15, 'Torso length', 'Proportions'),
  'proportions.arm_length': n(0.85, 1.2, 'Arm length', 'Proportions'), 'proportions.arm_girth': n(0.8, 1.45, 'Arm thickness', 'Proportions'), 'proportions.hands': n(0.8, 1.45, 'Hand size', 'Proportions'), 'proportions.leg_length': n(0.65, 1.25, 'Leg length', 'Proportions'), 'proportions.leg_girth': n(0.8, 1.4, 'Leg thickness', 'Proportions'), 'proportions.feet': n(0.8, 1.4, 'Foot size', 'Proportions'),
  'face.eye_open': n(0.6, 1.25, 'Eye opening', 'Face', '0.75 stern, 1.15 wide'), 'face.eye_tilt': n(-0.05, 0.2, 'Eye tilt', 'Face'), 'face.mouth': n(0.8, 1.25, 'Mouth width', 'Face'), 'face.lips': n(0.5, 1.5, 'Lip fullness', 'Face'), 'face.ears': e(['human', 'pointed'], 'Ears', 'Face'), 'face.skin': c('Skin', 'Face'), 'face.eyes': c('Eyes', 'Face'),
  'hair.style': e(['long', 'bob', 'short', 'ponytail', 'bald'], 'Hairstyle', 'Hair', 'a closed or open helmet hides it'), 'hair.color': c('Hair colour', 'Hair'),
  'headwear.kind': e(['none', 'closed_helmet', 'open_helmet', 'hood'], 'Headwear', 'Headwear'), 'headwear.crest': n(0, 1, 'Helmet crest', 'Headwear'), 'headwear.asymmetric': b('Asymmetric helmet', 'Headwear', 'one swept horn and a cheek plate on the left'), 'headwear.eye_glow': b('Glowing visor', 'Headwear', 'closed helmet with a glow colour'),
  'outfit.horns': b('Horns', 'Headwear', 'only without a helmet or hood'), 'outfit.crown': b('Crown', 'Headwear', 'only without a helmet or hood'),
  'outfit.kind': e(['coat', 'armor', 'robe', 'light'], 'Outfit', 'Outfit', 'coat: long split coat; armor: plate cuirass, faulds and battle skirt; robe: full length; light: short sleeveless tunic'), 'outfit.armor': b('Plate armour parts', 'Outfit', 'plate cuirass, both pauldrons and greaves; always true for armor'), 'outfit.cape': b('Cape', 'Outfit'), 'outfit.scarf': b('Scarf', 'Outfit'),
  'outfit.main': c('Main cloth', 'Colours'), 'outfit.accent': c('Accent, cape and lining', 'Colours'), 'outfit.metal': c('Armour metal', 'Colours'), 'outfit.trim': c('Trim and edges', 'Colours'), 'outfit.leather': c('Leather', 'Colours'), 'outfit.glow': { ...c('Glow', 'Colours', 'emissive lines; null for none'), optional: true },
  'weapon.kind': e(['sword', 'greatsword', 'katana', 'daggers', 'staff', 'none'], 'Weapon', 'Weapon'), 'weapon.glow': { ...c('Weapon glow', 'Weapon', 'null for none'), optional: true },
  'components.pauldrons.scale': n(0.6, 1.6, 'Shoulder armour size', 'Components'), 'components.pauldrons.sides': e(['LR', 'L', 'R'], 'Shoulder armour sides', 'Components'), 'components.bracers.scale': n(0.7, 1.5, 'Forearm guard size', 'Components'), 'components.boots.scale': n(0.8, 1.3, 'Boot size', 'Components'), 'components.weapon.scale': n(0.6, 1.6, 'Weapon size', 'Components'), 'components.headgear.scale': n(0.85, 1.3, 'Headgear size', 'Components'), 'components.coat.length': n(0.4, 1.3, 'Skirt or coat length', 'Components'),
  'materials.metal.roughness': n(0.1, 0.8, 'Metal roughness', 'Materials', '0.2 polished, 0.55 worn'), 'materials.metal.brightness': n(0.5, 1.6, 'Metal brightness', 'Materials'), 'materials.trim.roughness': n(0.1, 0.8, 'Trim roughness', 'Materials'), 'materials.cloth.roughness': n(0.4, 1, 'Cloth roughness', 'Materials'), 'materials.cloth.brightness': n(0.5, 1.6, 'Cloth brightness', 'Materials'), 'materials.leather.roughness': n(0.25, 1, 'Leather roughness', 'Materials'),
};
const DEFAULT = { body: { sex: 'female', height: 1.74, muscle: 0.45, age: 'adult' }, proportions: Object.fromEntries(Object.keys(PARAMS).filter((k) => k.startsWith('proportions.')).map((k) => [k.split('.')[1], 1])), face: { eye_open: 1, eye_tilt: 0.08, mouth: 1.05, lips: 1, ears: 'human', skin: 'cf9a7e', eyes: 'cc7a22' }, hair: { style: 'long', color: '4a2c1c' }, headwear: { kind: 'none', crest: 0.5, asymmetric: false, eye_glow: false }, outfit: { kind: 'coat', armor: false, main: '1f1c24', accent: '6d1220', metal: '6b6e7a', trim: 'a87838', leather: '3a2820', glow: null, cape: false, horns: false, crown: false, scarf: false }, weapon: { kind: 'sword', glow: null }, components: { pauldrons: { scale: 1, sides: 'LR' }, bracers: { scale: 1 }, boots: { scale: 1 }, weapon: { scale: 1 }, headgear: { scale: 1 }, coat: { length: 1 } }, materials: { metal: { roughness: 0.4, brightness: 1 }, trim: { roughness: 0.34, brightness: 1 }, cloth: { roughness: 0.85, brightness: 1 }, leather: { roughness: 0.58 } } };

export const get = (o, path) => path.split('.').reduce((a, k) => a?.[k], o);
export function set(o, path, value) { const ks = path.split('.'), last = ks.pop(); let a = o; for (const k of ks) a = a[k] = a[k] && typeof a[k] === 'object' ? a[k] : {}; a[last] = value; return o; }
/** Returns the accepted value, or throws with the reason it cannot be used. */
export function check(path, value) {
  const p = PARAMS[path]; if (!p) throw new Fault(`"${path}" is not something the modeller can change.`);
  if (p.optional && (value === null || value === '' || value === 'none')) return null;
  if (p.type === 'number') { const x = Number(value); if (value === null || value === '' || !Number.isFinite(x)) throw new Fault(`${p.label} needs a number.`); return Math.round(Math.min(p.max, Math.max(p.min, x)) * 1000) / 1000; }
  if (p.type === 'boolean') { if (value === true || value === 'true') return true; if (value === false || value === 'false') return false; throw new Fault(`${p.label} is either on or off.`); }
  if (p.type === 'enum') { if (!p.of.includes(value)) throw new Fault(`${p.label} must be one of ${p.of.join(', ')}.`); return value; }
  const h = /^#?([0-9a-f]{6})$/i.exec(String(value)); if (!h) throw new Fault(`${p.label} needs a colour such as #7a1c28.`); return h[1].toLowerCase();
}
/** Unknown or unusable values fall back to defaults and are reported, never passed on silently. */
export function normalise(build, seed) {
  const out = structuredClone(DEFAULT), fixed = [];
  for (const path in PARAMS) { const v = get(build, path); if (v === undefined) continue; try { set(out, path, check(path, v)); } catch (x) { fixed.push(`${path}: ${x.message}`); } }
  if (out.outfit.kind === 'armor') out.outfit.armor = true; out.seed = Number.isInteger(build?.seed) ? build.seed : seed; return { build: out, fixed };
}
/** Apply [{path, value, reason}] to a copy. Locked paths are left alone. */
export function patch(build, changes, locked = []) {
  const next = structuredClone(build), applied = [], refused = [];
  for (const ch of changes) {
    const hit = locked.find((l) => ch.path === l || ch.path.startsWith(l + '.')); if (hit) { refused.push({ ...ch, why: 'You locked this part.' }); continue; }
    try { const v = check(ch.path, ch.value), from = get(next, ch.path) ?? null; if (from === v) { refused.push({ ...ch, why: 'It already has this value.' }); continue; } set(next, ch.path, v); applied.push({ path: ch.path, from, to: v, reason: ch.reason || '' }); } catch (x) { refused.push({ ...ch, why: x.message }); }
  }
  if (next.outfit.kind === 'armor') next.outfit.armor = true; return { build: next, applied, refused };
}

const str = (description) => ({ type: 'string', description }), list = (description) => ({ type: 'array', items: { type: 'string' }, description }), obj = (properties, description) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false, ...(description ? { description } : {}) });
function paramSchema(p) { const d = [p.label, p.about, p.type === 'number' ? `${p.min} to ${p.max}` : p.type === 'color' ? 'sRGB hex, 6 digits' : ''].filter(Boolean).join('; '); return p.type === 'number' ? { type: 'number', description: d } : p.type === 'boolean' ? { type: 'boolean', description: d } : p.type === 'enum' ? { type: 'string', enum: p.of, description: d } : { type: p.optional ? ['string', 'null'] : 'string', description: d }; }
function buildSchema() { const tree = {}; for (const path in PARAMS) set(tree, path, { leaf: paramSchema(PARAMS[path]) }); const walk = (t) => (t.leaf ? t.leaf : obj(Object.fromEntries(Object.entries(t).map(([k, v]) => [k, walk(v)])))); return walk(tree); }
export const CATEGORIES = ['humanoid', 'creature', 'animal', 'robot', 'mech', 'weapon', 'prop', 'environment'];
/** Which categories a modeller exists for. A new generator registers itself here. */
export const MODELLERS = { humanoid: 'blender/build.py' };
export const DESIGN_SCHEMA = () => obj({
  character: obj({ name: str('short evocative name'), category: { type: 'string', enum: CATEGORIES }, style: str('rendering style'), visual_direction: str('art direction in two or three sentences'), personality: str('who this is, and how it shows'), body_proportion: str('in words, with heads tall'), silhouette: str('the outline: big shapes, negative space, what makes it recognisable in solid black') }),
  appearance: obj({ primary_colors: list('names with hex'), secondary_colors: list('names with hex'), materials: list('material and finish'), color_theory: str('harmony, value contrast and where the accent goes') }),
  design_features: obj({ helmet: str('or headwear, hair if none'), armor: str(''), shoulders: str(''), costume: str('layers from skin outwards'), accessories: str(''), weapon: str(''), face: str(''), anatomy: str('') }),
  visual_hierarchy: obj({ focal_point: str(''), secondary: str(''), rest_areas: str('where detail stays low') }),
  consistency_rules: list('facts every view and the model must respect'),
  targets: obj({ heads_tall: { type: 'number', description: 'total height divided by head height, 4.5 to 9.5; the unchanged body measures 7.6 to 7.9' }, shoulder_to_height: { type: 'number', description: 'distance between shoulder joints over height; the unchanged body measures 0.19 (female) or 0.213 (male)' }, leg_to_height: { type: 'number', description: 'hip joint height over height; 0.53 is realistic' } }, 'measured on the finished model'),
  not_buildable: list('anything asked for that the modelling parameters cannot express, in plain words; empty if none'),
  build: buildSchema(),
});
export const CHANGES = () => ({ type: 'array', items: obj({ path: { type: 'string', enum: Object.keys(PARAMS) }, value: { type: ['number', 'string', 'boolean', 'null'], description: 'new value within the allowed range' }, reason: str('one short sentence') }) });
export const describeParams = () => Object.entries(PARAMS).map(([k, p]) => `${k}: ${p.type === 'number' ? `${p.min}–${p.max}` : p.type === 'enum' ? p.of.join(' | ') : p.type === 'color' ? (p.optional ? 'hex or null' : 'hex') : 'true | false'}${p.about ? ` (${p.about})` : ''}`).join('\n');

/** Without a language model: the keyword grammar of the quick builder, clearly marked as such. */
export function keywordDesign(prompt) {
  const exe = findBlender(), py = exe && readdirSync(dirname(exe)).map((d) => join(dirname(exe), d, 'python/bin', process.platform === 'win32' ? 'python.exe' : 'python3')).find((p) => existsSync(p)) || (process.platform === 'win32' ? 'python' : 'python3');
  return new Promise((ok, no) => {
    const p = spawn(py, ['-I', join(ROOT, 'tools/character/blender/spec.py')], { windowsHide: true }); let out = '', err = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (err += d)); p.on('error', () => no(new Fault('No Python was found for the keyword reader.'))); p.stdin.end(prompt);
    p.on('close', (code) => { if (code) return no(new Fault(`The keyword reader failed: ${err.trim().split('\n').pop()}`)); const s = JSON.parse(out), { build } = normalise(s, s.seed); ok({ source: 'keywords', character: { name: prompt.split(/\s+/).slice(0, 5).join(' '), category: 'humanoid' }, targets: null, not_buildable: s.unused.length ? [`Words without effect: ${s.unused.join(', ')}`] : [], build }); });
  });
}

/** Compare what was measured on the mesh with the design targets, and derive exact corrections. */
export function geometryReview(design, version, build) {
  const m = version.report?.proportions || {}, t = design.targets, tests = [], fixes = [];
  const k = { heads_tall: ['proportions.head', 0.06, (got, want, cur) => cur * got / want], shoulder_to_height: ['proportions.shoulders', 0.06, (got, want, cur) => cur * want / got], leg_to_height: ['proportions.leg_length', 0.05, (got, want, cur) => cur * (want / (1 - Math.min(want, 0.9))) / (got / (1 - got))] };
  for (const key in t || {}) { const got = m[key], want = t[key]; if (!k[key] || !got || !want) continue; const [path, tol, f] = k[key], off = got / want - 1, ok = Math.abs(off) <= tol; tests.push({ name: key.replaceAll('_', ' '), measured: got, target: want, ok }); if (!ok) fixes.push({ path, value: Math.round(f(got, want, get(build, path) ?? 1) * 1000) / 1000, reason: `Measured ${key.replaceAll('_', ' ')} is ${got}, the design asks for ${want}.` }); }
  for (const x of version.report?.checks || []) tests.push({ name: x.name, measured: x.detail, target: 'pass', ok: x.ok });
  const s = version.metrics; if (s) {
    if (s.dark != null) tests.push({ name: 'readable in shadow', measured: `${Math.round(s.dark * 100)}% nearly black`, target: 'under 55%', ok: s.dark < 0.55 });
    if (s.dark >= 0.55) for (const p of ['materials.metal.brightness', 'materials.cloth.brightness']) fixes.push({ path: p, value: Math.min(1.6, (get(build, p) ?? 1) + 0.25), reason: `${Math.round(s.dark * 100)}% of the figure renders nearly black, so its forms do not read.` });
    if (s.overlap != null) tests.push({ name: 'outline matches the concept', measured: s.overlap, target: '0.6 or more', ok: s.overlap >= 0.6 });
  }
  return { tests, fixes, ok: tests.every((x) => x.ok) };
}
