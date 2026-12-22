// Server-side settings. Keys are read from .env.local / .env or the environment and never leave this process.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const file = {};
/** Re-read on every call, so adding a key does not need a restart. */
export function env(name, fallback = '') {
  for (const k in file) delete file[k];
  for (const f of ['.env', '.env.local']) { const p = join(ROOT, f); if (existsSync(p)) for (const l of readFileSync(p, 'utf8').split(/\r?\n/)) { const m = /^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(l); if (m) file[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2'); } }
  return process.env[name] || file[name] || fallback;
}
const num = (n, d, lo, hi) => { const x = Number(env(n, d)); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
export const limits = () => ({
  conceptRounds: num('STUDIO_CONCEPT_ROUNDS', 2, 1, 6), modelRounds: num('STUDIO_MODEL_ROUNDS', 3, 0, 8), passScore: num('STUDIO_PASS_SCORE', 7.5, 1, 10), floorScore: num('STUDIO_FLOOR_SCORE', 6, 1, 10),
  budgetUsd: num('STUDIO_BUDGET_USD', 2, 0, 1000), llmTimeout: num('STUDIO_LLM_TIMEOUT', 240, 20, 1800) * 1000, imageTimeout: num('STUDIO_IMAGE_TIMEOUT', 180, 20, 1800) * 1000, blenderTimeout: num('STUDIO_BLENDER_TIMEOUT', 900, 60, 7200) * 1000,
});
export const dataDir = () => resolve(ROOT, env('STUDIO_DATA', 'studio-data'));
