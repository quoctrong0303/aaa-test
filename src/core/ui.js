import '@fontsource/cinzel/latin-400.css'; import '@fontsource/cinzel/latin-600.css'; import '@fontsource/spectral/latin-400.css'; import '@fontsource/spectral/latin-400-italic.css'; import './ui.css';
import * as THREE from 'three';
import { clamp } from './utils.js';
import { Story } from '../story/story.js';
const ICON = {
  q: '<path d="M4 20C7 9 17 4 29 5 20 9 14 14 12 25 10 21 8 20 4 20Z"/><path d="M13 28C16 18 22 13 30 12" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  f: '<path d="M16 2l2.6 4v14h-5.2V6z"/><path d="M8 20h16v2.4H8zM14.8 22.4h2.4V29h-2.4z"/><path d="M4 9c3 1 5 3 6 6M28 9c-3 1-5 3-6 6" fill="none" stroke="currentColor" stroke-width="1.4"/>',
  c: '<path d="M16 3c4 6 8 9 8 15a8 8 0 0 1-16 0c0-4 3-5 4-9 2 2 3 3 3 6 2-3 2-7 1-12z"/>',
  r: '<path d="M16 3l1.4 3v9h-2.8V6zM7 7l1.2 2.6v7.4H5.8V9.6zM25 7l1.2 2.6v7.4h-2.4V9.6z"/><path d="M16 17a7 7 0 1 0 0.01 0zM16 19.2a4.8 4.8 0 1 1-.01 0z" fill-rule="evenodd"/>',
};
const KEYS = [['W A S D', 'Move'], ['Mouse', 'Look'], ['Left click', 'Light attack, chains four strikes'], ['Right click', 'Heavy attack. Each light opens a different one'], ['L R', 'Rising cut'], ['L L R', 'Whirl'], ['L L L R', 'Blood crescent'], ['Shift, L', 'Dash cut, and the chain goes on'], ['Shift', 'Dodge or roll. Hold to sprint'], ['Space', 'Jump. Click in the air to plunge'], ['E', 'Lock on or release. Strike pale songs to turn them back'], ['Q', 'Blood Moon Slash'], ['F', 'Divine Execution'], ['R', 'Eclipse Ascension, when full'], ['C', 'Drink an ember'], ['G', 'Speak, listen, take'], ['Z', 'Toggle walk'], ['Esc', 'Pause']];
const el = (h) => { const t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstChild; };
export class UI {
  constructor(G, root) {
    this.G = G; this.root = root; const slot = (k, key) => `<div class="slot" data-k="${k}"><svg viewBox="0 0 32 32" fill="currentColor">${ICON[k]}</svg><i class="cd"></i><b class="cdn"></b><kbd>${key}</kbd></div>`;
    root.innerHTML = `
    <div id="load"><div class="eclipse"></div><p id="loadmsg">Kindling</p><div class="lbar"><i id="loadbar"></i></div></div>
    <div id="hud" class="off"><div class="vitals"><div class="bar hp"><i class="gh"></i><i class="fl"></i></div><div class="bar st"><i class="fl"></i></div></div>
      <div class="skills">${slot('c', 'C')}${slot('q', 'Q')}${slot('f', 'F')}<div class="slot ult" data-k="r"><svg viewBox="0 0 32 32" fill="currentColor">${ICON.r}</svg><kbd>R</kbd></div></div>
      <div class="boss off"><h2>Azrael, the Fallen Sun God</h2><div class="bar bhp"><i class="gh"></i><i class="fl"></i><s style="left:50%"></s><s style="left:20%"></s></div><div class="bar poise"><i class="fl"></i></div></div>
      <div id="lock"><i></i></div><div id="bars"></div><div id="nums"></div><div id="notes"></div><div id="abil"></div><p id="hint"></p><div id="quest"><b></b><p></p></div><div id="marker"><i></i><span></span></div><p id="prompt"></p><aside id="echo"><b></b><p></p><small></small></aside><p id="saved">The road remembers you</p></div>
    <p id="say" aria-live="polite"><b></b> <span></span></p><div id="talk" class="off"><b></b><p></p><div class="opts"></div><kbd></kbd></div>
    <div id="cap"></div><div id="area"></div><button id="skip" class="off">Skip <kbd>Space</kbd></button>
    <section id="menu" class="screen off"><h1><span>Eclipse</span><small>The Last Dance</small></h1><p class="tag">Every journey has an ending. Not every ending is the last dance.</p><nav><button data-a="continue" hidden>Continue</button><button data-a="new">New Game</button><button data-a="boss">Face Azrael</button><button data-a="wyrm" hidden>Face Veyrath</button><button data-a="settings">Settings</button><button data-a="controls">Controls</button></nav></section>
    <section id="pause" class="screen dim off"><h2>Paused</h2><nav><button data-a="resume">Resume</button><button data-a="settings">Settings</button><button data-a="controls">Controls</button><button data-a="title">Return to title</button></nav></section>
    <section id="controls" class="screen dim off"><h2>Controls</h2><dl>${KEYS.map(([k, d]) => `<div><dt>${k}</dt><dd>${d}</dd></div>`).join('')}</dl><nav><button data-a="back">Back</button></nav></section>
    <section id="settings" class="screen dim off"><h2>Settings</h2><form></form><nav><button data-a="back">Back</button></nav></section>
    <section id="dead" class="screen off"><h2>You have fallen</h2><nav><button data-a="retry">Rise again</button><button data-a="title">Return to title</button></nav></section>
    <section id="win" class="screen off"><h2>The music has stopped</h2><p class="stats"></p><nav><button data-a="again">Fight again</button><button data-a="title">Return to title</button></nav></section>
    <div id="err" class="off" role="alert"></div>`;
    this.$ = (s) => root.querySelector(s); this.hud = this.$('#hud'); this.cur = null; this.back = null; root.addEventListener('click', (e) => { const b = e.target.closest('button[data-a]'); if (b) { G.audio.init(); G.audio.play(['new', 'continue', 'boss', 'wyrm', 'retry', 'again'].includes(b.dataset.a) ? 'select' : 'ui'); this.act(b.dataset.a); } }); root.addEventListener('mouseover', (e) => { if (e.target.closest?.('button') && !e.target._h) G.audio.play('ui', 0.5); }); this.$('#skip').onclick = () => G.cam.skip();
    addEventListener('keydown', (e) => { if (!this.cur) return; const bs = [...this.$('#' + this.cur).querySelectorAll('button:not([hidden])')]; const i = bs.indexOf(document.activeElement); if (e.code === 'ArrowDown' && document.activeElement?.tagName !== 'INPUT') bs[(i + 1) % bs.length]?.focus(); if (e.code === 'ArrowUp' && document.activeElement?.tagName !== 'INPUT') bs[(i - 1 + bs.length) % bs.length]?.focus(); });
    this.nums = Array.from({ length: 26 }, () => { const n = el('<span></span>'); this.$('#nums').append(n); return { n, t: 9, p: new THREE.Vector3(), x: 0 }; }); this.hb = Array.from({ length: this.G.enemyBars || 16 }, () => { const n = el('<div class="ebar"><i></i></div>'); this.$('#bars').append(n); return n; });
    this.e = { hp: this.$('.hp .fl'), hg: this.$('.hp .gh'), st: this.$('.st .fl'), stb: this.$('.st'), bh: this.$('.bhp .fl'), bg: this.$('.bhp .gh'), bp: this.$('.poise .fl'), lock: this.$('#lock'), ult: this.$('.ult'), hpb: this.$('.hp') }; this.sl = {}; for (const s of root.querySelectorAll('.slot')) this.sl[s.dataset.k] = { s, cd: s.querySelector('.cd'), n: s.querySelector('.cdn') }; this.v = new THREE.Vector3(); this.cache = {}; this.buildSettings();
  }
  buildSettings() {
    const G = this.G, S = G.settings, f = this.$('#settings form'); f.onsubmit = (e) => e.preventDefault(); const row = (l, h, note = '') => `<label><span>${l}${note ? `<small>${note}</small>` : ''}</span>${h}</label>`; const rg = (k, a, b, s) => `<input type="range" name="${k}" min="${a}" max="${b}" step="${s}" value="${S[k]}">`;
    f.innerHTML = row('Graphics', `<select name="quality">${['low', 'medium', 'high'].map((q) => `<option value="${q}" ${S.quality === q ? 'selected' : ''}>${{ low: 'Performance', medium: 'Balanced', high: 'Cinematic' }[q]}</option>`).join('')}</select>`, 'Reloads the game to apply') + row('Adaptive resolution', `<input type="checkbox" name="adaptive" ${S.adaptive ? 'checked' : ''}>`) + row('Mouse sensitivity', rg('sens', 0.2, 3, 0.05)) + row('Invert vertical look', `<input type="checkbox" name="invert" ${S.invert ? 'checked' : ''}>`) + row('Camera shake', rg('shake', 0, 1.5, 0.05)) + row('Reduce flashes', `<input type="checkbox" name="calm" ${S.calm ? 'checked' : ''}>`, 'Softens bright flashes and turns off ink frames') + row('Master volume', rg('master', 0, 1, 0.02)) + row('Music', rg('music', 0, 1, 0.02)) + row('Effects', rg('sfx', 0, 1, 0.02));
    f.oninput = (e) => { const t = e.target, k = t.name; S[k] = t.type === 'checkbox' ? t.checked : t.type === 'range' ? +t.value : t.value; G.saveSettings(); if (['master', 'music', 'sfx'].includes(k)) G.audio.setVol(k, S[k]); if (k === 'quality') location.reload(); };
  }
  act(a) { const G = this.G; ({ new: () => G.newGame(), continue: () => G.continueGame(), boss: () => G.faceBoss(), wyrm: () => G.faceWyrm(), settings: () => this.open('settings', true), controls: () => this.open('controls', true), back: () => this.show(this.back), resume: () => G.resume(), title: () => G.toTitle(), retry: () => G.retry(), again: () => (G.checkpoint === 'wyrm' ? G.faceWyrm(false) : G.faceBoss()) })[a]?.(); }
  open(id) { this.back = this.cur; this.show(id); }
  show(id) { if (id === 'menu') this.$('[data-a=continue]').hidden = !Story.peek(); for (const s of this.root.querySelectorAll('.screen')) s.classList.toggle('off', s.id !== id); this.cur = id || null; if (id) this.$('#' + id).querySelector('button:not([hidden]),select,input')?.focus({ preventScroll: true }); }
  progress(k, m) { this.$('#loadbar').style.transform = `scaleX(${k})`; if (m) this.$('#loadmsg').textContent = m; }
  loaded() { this.$('#load').classList.add('gone'); }
  error(m) { const e = this.$('#err'); e.textContent = m; e.classList.remove('off'); }
  setHud(on) { this.hud.classList.toggle('off', !on); } bossBar(on, name = 'Azrael, the Fallen Sun God') { const b = this.$('.boss'); b.classList.toggle('off', !on); if (on) { b.firstElementChild.textContent = name; b.querySelector('s:last-of-type').hidden = this.G.foe !== this.G.boss; } }
  wyrm(on) { this.$('[data-a=wyrm]').hidden = !on; }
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
    const G = this.G, P = G.player, e = this.e, q = (v) => Math.round(clamp(v) * 1000) / 1000; if (this.hud.classList.contains('off')) return; this.set(e.hp, 'hp', q(P.hp / 600)); this.set(e.hg, 'hg', q(P.ghost / 600)); this.set(e.st, 'st', q(P.st / 100)); const B = G.foe; if (B) { this.set(e.bh, 'bh', q(B.hp / B.maxHp)); this.set(e.bg, 'bg', q(B.ghost / B.maxHp)); this.set(e.bp, 'bp', q(B.poise / (B.poiseMax || 330))); }
    const u = Math.round(P.ult); if (this.cache.u !== u) { this.cache.u = u; e.ult.style.setProperty('--u', u / 100); e.ult.classList.toggle('full', u >= 100); }
    for (const [k, m] of [['q', 9], ['f', 17]]) { const c = P.cd[k], s = this.sl[k], n = c > 0 ? String(Math.ceil(c)) : ''; if (this.cache['c' + k] !== n) { this.cache['c' + k] = n; s.n.textContent = n; s.s.classList.toggle('ready', !n); } if (c > 0 || this.cache['d' + k]) { s.cd.style.transform = `scaleY(${c / m})`; this.cache['d' + k] = c > 0; } } if (this.cache.fl !== P.flasks) { this.cache.fl = P.flasks; this.sl.c.n.textContent = P.flasks; this.sl.c.s.classList.toggle('ready', P.flasks > 0); }
    const o = {}; for (const n of this.nums) { if (n.t > 1) continue; n.t += dt; if (n.t > 1) { n.n.style.opacity = 0; continue; } this.project(n.p, o); const k = n.t, s = (n.crit ? 1.25 : 0.95) * (k < 0.1 ? 1.7 - k * 7 : 1); n.n.style.transform = `translate(${o.x + n.x * k * 1.6}px,${o.y - 70 * Math.sqrt(k)}px) translate(-50%,-50%) scale(${s})`; n.n.style.opacity = o.vis ? (k > 0.6 ? (1 - k) / 0.4 : 1) : 0; }
    const L = G.lock; if (L && G.state === 'play') { this.project(L.lockPoint(this.v2 || (this.v2 = new THREE.Vector3())), o); e.lock.style.transform = `translate(${o.x}px,${o.y}px)`; e.lock.style.opacity = o.vis ? 1 : 0; } else e.lock.style.opacity = 0;
    G.husks.forEach((h, i) => { const b = this.hb[i]; if (!b) return; const on = h.alive && !h.boss && (h.barT > 0 || G.lock === h) && h.rig.group.visible; if (on) { this.project(this.v3 ? this.v3.copy(h.pos).setY(h.pos.y + (h.tall || 2.1)) : (this.v3 = h.pos.clone()), o); b.style.transform = `translate(${o.x}px,${o.y}px) translate(-50%,0)`; b.firstChild.style.transform = `scaleX(${clamp(h.hp / h.maxHp)})`; } b.style.opacity = on && o.vis ? 1 : 0; });
  }
  // ---------- story ----------
  quest(title, text, quiet) { const q = this.$('#quest'); q.classList.toggle('on', !!title); if (!title) { q.classList.remove('new'); return; } q.children[0].textContent = title; q.children[1].textContent = text; if (!quiet) { q.classList.remove('new'); void q.offsetWidth; q.classList.add('new'); } }
  saved() { const s = this.$('#saved'); s.classList.remove('on'); void s.offsetWidth; s.classList.add('on'); }
  prompt(t) { if (this.pt === t) return; this.pt = t; const p = this.$('#prompt'); p.classList.toggle('on', !!t); if (t) { p.innerHTML = '<kbd>G</kbd><span></span>'; p.lastChild.textContent = t; } }
  marker(v, d) { const m = this.$('#marker'); if (!v || d < 4) { if (this.mOn !== false) { m.style.opacity = 0; this.mOn = false; } return; } this.mOn = true; const o = this.mo || (this.mo = {}); this.project(v, o); let x = o.x, y = o.y; if (!o.vis) { x = innerWidth - x; y = innerHeight; } const px = innerWidth * 0.12, py = innerHeight * 0.14; x = clamp(x, px, innerWidth - px); y = clamp(y, py, innerHeight - py * 1.7); m.style.transform = `translate(${x}px,${y}px)`; m.style.opacity = clamp((d - 4) / 4) * 0.9; const t = Math.round(d) + ' m'; if (this.mt !== t) { this.mt = t; m.lastChild.textContent = t; } }
  say(name, text) { const s = this.$('#say'); clearTimeout(this.sayT); if (!name) { s.classList.remove('on'); return; } s.children[0].textContent = name; s.children[1].textContent = text; s.classList.add('on'); this.sayT = setTimeout(() => s.classList.remove('on'), 2200 + text.length * 48); }
  echo(name, text, sub) { const e = this.$('#echo'); e.children[0].textContent = name; e.children[1].textContent = text; e.children[2].textContent = sub; e.classList.add('on'); clearTimeout(this.echoT); this.echoT = setTimeout(() => e.classList.remove('on'), 4200 + text.length * 42); }
  line(name, text) { const t = this.$('#talk'); t.classList.remove('off', 'asking'); t.children[0].textContent = name; t.children[1].innerHTML = '<span></span><i></i>'; t.children[1].lastChild.textContent = text; this.full = text; t.children[2].replaceChildren(); t.children[3].textContent = ''; }
  typed(n) { const p = this.$('#talk').children[1]; if (!p.lastChild) return; p.firstChild.textContent = this.full.slice(0, n); p.lastChild.textContent = this.full.slice(n); if (n >= this.full.length) this.$('#talk').children[3].textContent = 'Space'; }
  ask(text, opts, pick) { const t = this.$('#talk'); t.classList.remove('off'); t.classList.add('asking'); t.children[0].textContent = ''; t.children[1].textContent = text; t.children[3].textContent = ''; t.children[2].replaceChildren(...opts.map((o, i) => { const b = document.createElement('button'); b.textContent = o; b.onclick = () => pick(i); b.onmouseenter = () => this.talkPick(i); return b; })); this.talkPick(0); }
  talkPick(i) { this.ti = i; [...this.$('#talk .opts').children].forEach((b, k) => b.classList.toggle('on', k === i)); }
  talkMove(d) { const n = this.$('#talk .opts').children.length; if (n) { this.talkPick((this.ti + d + n) % n); this.G.audio.play('ui'); } }
  talkIndex() { return this.ti || 0; }
  endTalk() { this.$('#talk').classList.add('off'); this.$('#talk .opts').replaceChildren(); }
  victory(s, t = 'The music has stopped') { this.$('#win h2').textContent = t; this.$('#win .stats').textContent = s; }
}
