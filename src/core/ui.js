import '@fontsource/cinzel/latin-400.css'; import '@fontsource/cinzel/latin-600.css'; import '@fontsource/spectral/latin-400.css'; import '@fontsource/spectral/latin-400-italic.css'; import './ui.css';
import * as THREE from 'three';
import { clamp } from './utils.js';
const ICON = {
  q: '<path d="M4 20C7 9 17 4 29 5 20 9 14 14 12 25 10 21 8 20 4 20Z"/><path d="M13 28C16 18 22 13 30 12" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  f: '<path d="M16 2l2.6 4v14h-5.2V6z"/><path d="M8 20h16v2.4H8zM14.8 22.4h2.4V29h-2.4z"/><path d="M4 9c3 1 5 3 6 6M28 9c-3 1-5 3-6 6" fill="none" stroke="currentColor" stroke-width="1.4"/>',
  c: '<path d="M16 3c4 6 8 9 8 15a8 8 0 0 1-16 0c0-4 3-5 4-9 2 2 3 3 3 6 2-3 2-7 1-12z"/>',
  r: '<path d="M16 3l1.4 3v9h-2.8V6zM7 7l1.2 2.6v7.4H5.8V9.6zM25 7l1.2 2.6v7.4h-2.4V9.6z"/><path d="M16 17a7 7 0 1 0 0.01 0zM16 19.2a4.8 4.8 0 1 1-.01 0z" fill-rule="evenodd"/>',
};
const KEYS = [['W A S D', 'Move'], ['Mouse', 'Look'], ['Left click', 'Light attack, chains four strikes'], ['Right click', 'Heavy attack, chains from lights'], ['Shift', 'Dodge or roll. Hold to sprint'], ['Space', 'Jump. Click in the air to plunge'], ['E', 'Lock on or release'], ['Q', 'Blood Moon Slash'], ['F', 'Divine Execution'], ['R', 'Eclipse Ascension, when full'], ['C', 'Drink an ember'], ['Z', 'Toggle walk'], ['Esc', 'Pause']];
const el = (h) => { const t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstChild; };
export class UI {
  constructor(G, root) {
    this.G = G; this.root = root; const slot = (k, key) => `<div class="slot" data-k="${k}"><svg viewBox="0 0 32 32" fill="currentColor">${ICON[k]}</svg><i class="cd"></i><b class="cdn"></b><kbd>${key}</kbd></div>`;
    root.innerHTML = `
    <div id="load"><div class="eclipse"></div><p id="loadmsg">Kindling</p><div class="lbar"><i id="loadbar"></i></div></div>
    <div id="hud" class="off"><div class="vitals"><div class="bar hp"><i class="gh"></i><i class="fl"></i></div><div class="bar st"><i class="fl"></i></div></div>
      <div class="skills">${slot('c', 'C')}${slot('q', 'Q')}${slot('f', 'F')}<div class="slot ult" data-k="r"><svg viewBox="0 0 32 32" fill="currentColor">${ICON.r}</svg><kbd>R</kbd></div></div>
      <div class="boss off"><h2>Azrael, the Fallen Sun God</h2><div class="bar bhp"><i class="gh"></i><i class="fl"></i><s style="left:50%"></s><s style="left:20%"></s></div><div class="bar poise"><i class="fl"></i></div></div>
      <div id="lock"><i></i></div><div id="bars"></div><div id="nums"></div><div id="notes"></div><div id="abil"></div><p id="hint"></p></div>
    <div id="cap"></div><div id="area"></div><button id="skip" class="off">Skip <kbd>Space</kbd></button>
    <section id="menu" class="screen off"><h1><span>Eclipse</span><small>The Last God</small></h1><nav><button data-a="new">New Game</button><button data-a="boss">Face Azrael</button><button data-a="settings">Settings</button><button data-a="controls">Controls</button></nav></section>
    <section id="pause" class="screen dim off"><h2>Paused</h2><nav><button data-a="resume">Resume</button><button data-a="settings">Settings</button><button data-a="controls">Controls</button><button data-a="title">Return to title</button></nav></section>
    <section id="controls" class="screen dim off"><h2>Controls</h2><dl>${KEYS.map(([k, d]) => `<div><dt>${k}</dt><dd>${d}</dd></div>`).join('')}</dl><nav><button data-a="back">Back</button></nav></section>
    <section id="settings" class="screen dim off"><h2>Settings</h2><form></form><nav><button data-a="back">Back</button></nav></section>
    <section id="dead" class="screen off"><h2>You have fallen</h2><nav><button data-a="retry">Rise again</button><button data-a="title">Return to title</button></nav></section>
    <section id="win" class="screen off"><h2>The God has fallen</h2><p class="stats"></p><nav><button data-a="again">Fight again</button><button data-a="title">Return to title</button></nav></section>
    <div id="err" class="off" role="alert"></div>`;
    this.$ = (s) => root.querySelector(s); this.hud = this.$('#hud'); this.cur = null; this.back = null; root.addEventListener('click', (e) => { const b = e.target.closest('button[data-a]'); if (b) { G.audio.init(); G.audio.play(['new', 'boss', 'retry', 'again'].includes(b.dataset.a) ? 'select' : 'ui'); this.act(b.dataset.a); } }); root.addEventListener('mouseover', (e) => { if (e.target.closest?.('button') && !e.target._h) G.audio.play('ui', 0.5); }); this.$('#skip').onclick = () => G.cam.skip();
    addEventListener('keydown', (e) => { if (!this.cur) return; const bs = [...this.$('#' + this.cur).querySelectorAll('button')]; const i = bs.indexOf(document.activeElement); if (e.code === 'ArrowDown' && document.activeElement?.tagName !== 'INPUT') bs[(i + 1) % bs.length]?.focus(); if (e.code === 'ArrowUp' && document.activeElement?.tagName !== 'INPUT') bs[(i - 1 + bs.length) % bs.length]?.focus(); });
    this.nums = Array.from({ length: 26 }, () => { const n = el('<span></span>'); this.$('#nums').append(n); return { n, t: 9, p: new THREE.Vector3(), x: 0 }; }); this.hb = Array.from({ length: 8 }, () => { const n = el('<div class="ebar"><i></i></div>'); this.$('#bars').append(n); return n; });
    this.e = { hp: this.$('.hp .fl'), hg: this.$('.hp .gh'), st: this.$('.st .fl'), stb: this.$('.st'), bh: this.$('.bhp .fl'), bg: this.$('.bhp .gh'), bp: this.$('.poise .fl'), lock: this.$('#lock'), ult: this.$('.ult'), hpb: this.$('.hp') }; this.sl = {}; for (const s of root.querySelectorAll('.slot')) this.sl[s.dataset.k] = { s, cd: s.querySelector('.cd'), n: s.querySelector('.cdn') }; this.v = new THREE.Vector3(); this.cache = {}; this.buildSettings();
  }
  buildSettings() {
    const G = this.G, S = G.settings, f = this.$('#settings form'); f.onsubmit = (e) => e.preventDefault(); const row = (l, h, note = '') => `<label><span>${l}${note ? `<small>${note}</small>` : ''}</span>${h}</label>`; const rg = (k, a, b, s) => `<input type="range" name="${k}" min="${a}" max="${b}" step="${s}" value="${S[k]}">`;
    f.innerHTML = row('Graphics', `<select name="quality">${['low', 'medium', 'high'].map((q) => `<option value="${q}" ${S.quality === q ? 'selected' : ''}>${{ low: 'Performance', medium: 'Balanced', high: 'Cinematic' }[q]}</option>`).join('')}</select>`, 'Reloads the game to apply') + row('Adaptive resolution', `<input type="checkbox" name="adaptive" ${S.adaptive ? 'checked' : ''}>`) + row('Mouse sensitivity', rg('sens', 0.2, 3, 0.05)) + row('Invert vertical look', `<input type="checkbox" name="invert" ${S.invert ? 'checked' : ''}>`) + row('Camera shake', rg('shake', 0, 1.5, 0.05)) + row('Master volume', rg('master', 0, 1, 0.02)) + row('Music', rg('music', 0, 1, 0.02)) + row('Effects', rg('sfx', 0, 1, 0.02));
    f.oninput = (e) => { const t = e.target, k = t.name; S[k] = t.type === 'checkbox' ? t.checked : t.type === 'range' ? +t.value : t.value; G.saveSettings(); if (['master', 'music', 'sfx'].includes(k)) G.audio.setVol(k, S[k]); if (k === 'quality') location.reload(); };
  }
  act(a) { const G = this.G; ({ new: () => G.newGame(), boss: () => G.faceBoss(), settings: () => this.open('settings', true), controls: () => this.open('controls', true), back: () => this.show(this.back), resume: () => G.resume(), title: () => G.toTitle(), retry: () => G.retry(), again: () => G.faceBoss() })[a]?.(); }
  open(id) { this.back = this.cur; this.show(id); }
  show(id) { for (const s of this.root.querySelectorAll('.screen')) s.classList.toggle('off', s.id !== id); this.cur = id || null; if (id) this.$('#' + id).querySelector('button,select,input')?.focus({ preventScroll: true }); }
  progress(k, m) { this.$('#loadbar').style.transform = `scaleX(${k})`; if (m) this.$('#loadmsg').textContent = m; }
  loaded() { this.$('#load').classList.add('gone'); }
  error(m) { const e = this.$('#err'); e.textContent = m; e.classList.remove('off'); }
  setHud(on) { this.hud.classList.toggle('off', !on); } bossBar(on) { this.$('.boss').classList.toggle('off', !on); }
  cine(on) { this.$('#skip').classList.toggle('off', !on); }
  caption(t) { const c = this.$('#cap'); c.classList.remove('on'); clearTimeout(this.ct); if (t) this.ct = setTimeout(() => { c.textContent = t; c.classList.add('on'); }, 260); }
  area(t, s = '') { const a = this.$('#area'); a.innerHTML = `<b>${t}</b><span>${s}</span>`; a.classList.remove('on'); void a.offsetWidth; a.classList.add('on'); }
  hint(t) { this.$('#hint').textContent = t || ''; }
  note(t, c = '') { const box = this.$('#notes'); if ([...box.children].some((n) => n.textContent === t && !n.old)) return; const n = el(`<p class="${c}">${t}</p>`); box.append(n); while (box.children.length > 3) box.firstChild.remove(); setTimeout(() => { n.old = true; }, 700); setTimeout(() => n.remove(), 1900); }
  ability(t) { const a = this.$('#abil'); a.textContent = t; a.classList.remove('on'); void a.offsetWidth; a.classList.add('on'); }
  deny(k) { const s = this.sl[k].s; s.classList.remove('deny'); void s.offsetWidth; s.classList.add('deny'); this.G.audio.play('ui'); }
  starve() { this.e.stb.classList.remove('deny'); void this.e.stb.offsetWidth; this.e.stb.classList.add('deny'); }
  hurt() { this.e.hpb.classList.remove('deny'); void this.e.hpb.offsetWidth; this.e.hpb.classList.add('deny'); }
  num(p, v, crit) { const o = this.nums.reduce((a, b) => (a.t > b.t ? a : b)); o.t = 0; o.p.copy(p); o.x = (Math.random() - 0.5) * 60; o.crit = crit; o.n.textContent = Math.round(v); o.n.className = crit ? 'crit' : ''; }
  project(p, out) { const c = this.G.cam.cam; this.v.copy(p).project(c); out.x = (this.v.x * 0.5 + 0.5) * innerWidth; out.y = (-this.v.y * 0.5 + 0.5) * innerHeight; out.vis = this.v.z < 1; return out; }
  set(n, k, v) { if (this.cache[k] !== v) { this.cache[k] = v; n.style.transform = `scaleX(${v})`; } }
  update(dt) {
    const G = this.G, P = G.player, e = this.e, q = (v) => Math.round(clamp(v) * 1000) / 1000; if (this.hud.classList.contains('off')) return; this.set(e.hp, 'hp', q(P.hp / 600)); this.set(e.hg, 'hg', q(P.ghost / 600)); this.set(e.st, 'st', q(P.st / 100)); if (G.fighting) { const B = G.boss; this.set(e.bh, 'bh', q(B.hp / B.maxHp)); this.set(e.bg, 'bg', q(B.ghost / B.maxHp)); this.set(e.bp, 'bp', q(B.poise / 330)); }
    const u = Math.round(P.ult); if (this.cache.u !== u) { this.cache.u = u; e.ult.style.setProperty('--u', u / 100); e.ult.classList.toggle('full', u >= 100); }
    for (const [k, m] of [['q', 9], ['f', 17]]) { const c = P.cd[k], s = this.sl[k], n = c > 0 ? String(Math.ceil(c)) : ''; if (this.cache['c' + k] !== n) { this.cache['c' + k] = n; s.n.textContent = n; s.s.classList.toggle('ready', !n); } if (c > 0 || this.cache['d' + k]) { s.cd.style.transform = `scaleY(${c / m})`; this.cache['d' + k] = c > 0; } } if (this.cache.fl !== P.flasks) { this.cache.fl = P.flasks; this.sl.c.n.textContent = P.flasks; this.sl.c.s.classList.toggle('ready', P.flasks > 0); }
    const o = {}; for (const n of this.nums) { if (n.t > 1) continue; n.t += dt; if (n.t > 1) { n.n.style.opacity = 0; continue; } this.project(n.p, o); const k = n.t, s = (n.crit ? 1.25 : 0.95) * (k < 0.1 ? 1.7 - k * 7 : 1); n.n.style.transform = `translate(${o.x + n.x * k * 1.6}px,${o.y - 70 * Math.sqrt(k)}px) translate(-50%,-50%) scale(${s})`; n.n.style.opacity = o.vis ? (k > 0.6 ? (1 - k) / 0.4 : 1) : 0; }
    const L = G.lock; if (L && G.state === 'play') { this.project(L.lockPoint(this.v2 || (this.v2 = new THREE.Vector3())), o); e.lock.style.transform = `translate(${o.x}px,${o.y}px)`; e.lock.style.opacity = o.vis ? 1 : 0; } else e.lock.style.opacity = 0;
    G.husks.forEach((h, i) => { const b = this.hb[i]; if (!b) return; const on = h.alive && (h.barT > 0 || G.lock === h) && h.rig.group.visible; if (on) { this.project(this.v3 ? this.v3.copy(h.pos).setY(h.pos.y + 2.1) : (this.v3 = h.pos.clone()), o); b.style.transform = `translate(${o.x}px,${o.y}px) translate(-50%,0)`; b.firstChild.style.transform = `scaleX(${clamp(h.hp / h.maxHp)})`; } b.style.opacity = on && o.vis ? 1 : 0; });
  }
  victory(s) { this.$('#win .stats').textContent = s; }
}
