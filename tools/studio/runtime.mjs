// Shared plumbing: job lanes with cancel, timeout and retry, and the usage ledger.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { dataDir } from './config.mjs';

export class Fault extends Error { constructor(message, { retry = false, code = 'failed', after = 0 } = {}) { super(message); Object.assign(this, { retry, code, after }); } }
const sleep = (ms, signal) => new Promise((ok, no) => { const t = setTimeout(ok, ms); signal?.addEventListener('abort', () => { clearTimeout(t); no(new Fault('Cancelled', { code: 'cancelled' })); }, { once: true }); });

/** Run fn(signal) with a time limit. Only faults marked as temporary are tried again. */
export async function attempt(fn, { signal, timeout, retries = 2, onRetry = () => {} }) {
  for (let i = 0; ; i++) {
    const limit = AbortSignal.timeout(timeout), both = signal ? AbortSignal.any([signal, limit]) : limit;
    try { return await fn(both); } catch (e) {
      if (signal?.aborted) throw new Fault('Cancelled', { code: 'cancelled' });
      const err = limit.aborted ? new Fault(`No answer after ${Math.round(timeout / 1000)} s.`, { code: 'timeout', retry: true }) : e;
      if (!err.retry || i >= retries) throw err; const wait = err.after || 1500 * 2 ** i; onRetry(err, i + 1, wait); await sleep(wait, signal);
    }
  }
}

/** First in, first out, with a fixed number running at once. */
export class Lane {
  constructor(name, width) { Object.assign(this, { name, width, active: new Set(), waiting: [] }); }
  run(job, fn, signal) {
    return new Promise((ok, no) => {
      const item = { job, start: () => { this.active.add(item); item.since = Date.now(); fn().then(ok, no).finally(() => { this.active.delete(item); this.next(); }); } };
      signal?.addEventListener('abort', () => { const i = this.waiting.indexOf(item); if (i >= 0) { this.waiting.splice(i, 1); no(new Fault('Cancelled', { code: 'cancelled' })); } }, { once: true });
      if (signal?.aborted) return no(new Fault('Cancelled', { code: 'cancelled' })); this.waiting.push(item); this.next();
    });
  }
  next() { while (this.active.size < this.width && this.waiting.length) this.waiting.shift().start(); }
  state() { return { name: this.name, width: this.width, running: [...this.active].map((x) => ({ job: x.job, seconds: Math.round((Date.now() - x.since) / 1000) })), waiting: this.waiting.map((x) => x.job) }; }
}
export const lanes = { ai: new Lane('ai', 2), blender: new Lane('blender', 1) };

const book = () => join(dataDir(), 'usage.jsonl');
/** One line per provider call, failures included. cost is null when the provider does not say. */
export function record(e) { mkdirSync(dataDir(), { recursive: true }); const row = { at: new Date().toISOString(), ...e }; appendFileSync(book(), JSON.stringify(row) + '\n'); return row; }
export function usage(project) {
  const rows = existsSync(book()) ? readFileSync(book(), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => !project || r.project === project) : [], by = {};
  for (const r of rows) { const t = (by[r.provider] ||= { calls: 0, failed: 0, usd: 0, unpriced: 0, seconds: 0, input: 0, output: 0, images: 0 }); t.calls++; t.failed += r.ok ? 0 : 1; t.usd += r.usd || 0; t.unpriced += r.ok && r.usd == null ? 1 : 0; t.seconds += (r.ms || 0) / 1000; t.input += r.input || 0; t.output += r.output || 0; t.images += r.images || 0; }
  return { by, usd: rows.reduce((a, r) => a + (r.billed === false ? 0 : r.usd || 0), 0) };
}
