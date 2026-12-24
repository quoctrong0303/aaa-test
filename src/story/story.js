// Quest progression, dialogue, echoes, companion cues, checkpoints and the epilogue.
import * as THREE from 'three';
import { ARENA, CRYPT, inCrypt } from '../world/terrain.js';
import { NAMES, TITLE, MEET, ARCH, EPILOGUE, HOOK, ECHOES, BARKS, GOALS } from './script.js';
import { rand, lerp, Ease, damp, wrapPi } from '../core/utils.js';
const V3 = THREE.Vector3, WARM = [1, 0.66, 0.3], KEY = 'eclipse-chapter1';
const CPS = { start: [0, 176, Math.PI], camp: [0.5, 160, Math.PI], bridge: [0, 90, Math.PI], temple: [-52, 49, -2.6], crypt: [-62, 19, Math.PI], lair: [-9, 12, Math.PI / 2], arch: [0, 3, Math.PI] };
export class Story {
  constructor(G) {
    this.G = G; this.active = false; this.ember = null; this.clear(); this.talk = null;
    this.emberMesh = new THREE.Group(); const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.13, 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 2.9, 1.1) })); this.emberMesh.add(core); G.scene.add(this.emberMesh);
    addEventListener('keydown', (e) => { if (!this.talk || G.state !== 'talk' || e.repeat) return; if (['Space', 'Enter', 'KeyG', 'KeyE'].includes(e.code)) { e.preventDefault(); this.advance(); } else if (/^(Digit|Numpad)[12]$/.test(e.code)) this.choose(+e.code.slice(-1) - 1); else if (['ArrowUp', 'KeyW', 'ArrowDown', 'KeyS'].includes(e.code)) { e.preventDefault(); G.ui.talkMove(['ArrowUp', 'KeyW'].includes(e.code) ? -1 : 1); } });
    G.canvas.addEventListener('mousedown', () => { if (this.talk && G.state === 'talk' && !this.talk.ask) this.advance(); });
  }
  clear() { this.stage = 0; this.letGo = null; this.G.world?.places.dance.fade(0); this.cp = 'start'; this.found = new Set(); this.said = new Set(); this.choice = {}; this.quiet = 0; this.met = false; this.motes = 0; this.last = null; }
  // ---------- save ----------
  save() { try { localStorage.setItem(KEY, JSON.stringify({ stage: this.stage, cp: this.cp, found: [...this.found], said: [...this.said], choice: this.choice, time: this.G.runT || 0 })); } catch { /* storage blocked */ } }
  static peek() { try { const s = JSON.parse(localStorage.getItem(KEY)); return s && Number.isInteger(s.stage) && s.stage >= 0 && s.stage < GOALS.length && (CPS[s.cp] || s.cp === 'boss') ? s : null; } catch { return null; } }
  static wipe() { try { localStorage.removeItem(KEY); } catch { /* ignore */ } }
  load(s) { this.clear(); this.met = s.cp === 'lair'; /* he is already down there, waiting */ this.stage = s.stage; this.cp = s.cp; this.found = new Set(s.found || []); this.said = new Set(s.said || []); this.choice = s.choice || {}; this.G.runT = s.time || 0; }
  checkpoint(id) { if (this.cp === id) return; this.cp = id; this.save(); this.G.ui.saved(); }
  // ---------- flow ----------
  begin() { this.clear(); Story.wipe(); this.enter(); }
  off() { this.active = false; this.endTalk(true); this.G.sera.show(false); this.G.ui.quest(null); this.G.ui.prompt(''); this.G.ui.say(null); }
  enter() { // put the world in the state this stage expects
    const G = this.G; this.active = true; this.talk = null; G.ui.say(null); for (const h of G.husks) if (h.choir && this.stage > 3) h.vanish(); if (this.stage === 3) this.stage = 2;
    if (this.stage === 0) G.sera.place(2.2, 165, 0.5); else G.sera.place(...this.beside()); G.sera.look = 0; this.refresh(true);
  }
  beside() { const [x, z, y] = CPS[this.cp] || CPS.arch; return [x + 1.9, z + 1.4, y, 'follow']; }
  spawn() { return CPS[this.cp] || CPS.arch; }
  goal() { return this.active ? GOALS[this.stage] : null; }
  choir() { return this.G.husks.filter((h) => h.choir); }
  refresh(quietly) { const g = this.goal(); if (!g) { this.G.ui.quest(null); return; } let t = g.t; if (this.stage === 3) { const c = this.choir(); t += ` (${c.filter((h) => !h.alive).length} of ${c.length})`; } if (this.stage === 5 && this.G.wyrm?.engaged) t = 'Bring down Veyrath, the Unlit Wyrm'; this.G.ui.quest(TITLE, t, quietly); if (!quietly) this.G.audio.play('quest'); }
  set(n) { if (n <= this.stage) return; this.stage = n; this.refresh(); this.save(); }
  sealed() { return this.active && this.stage < 6; }
  bark(id, delay = 0) { if (this.said.has(id)) return; this.said.add(id); const [w, t] = BARKS[id]; setTimeout(() => { if (this.active && this.G.state === 'play') this.G.ui.say(NAMES[w], t); }, delay); }
  /** The ember draws Veyrath down on the way back to the arch. After a defeat it is already waiting there. */
  wyrmDue(p) { const G = this.G, W = G.wyrm; if (!W || this.stage !== 5 || W.state !== 'away' || !W.alive || this.said.has('felled') || inCrypt(p.x, p.z, 3)) return; if (this.met) { W.settle(); for (const h of G.husks) if (h !== W && Math.hypot(h.pos.x - W.pos.x, h.pos.z - W.pos.z) < 26) h.vanish(); return; } if (p.z < 27 && Math.hypot(p.x - W.home[0], p.z - W.home[1]) < 34) { this.met = true; G.wyrmArrives(); } }
  wyrmDown() { this.said.add('felled'); this.save(); this.refresh(true); this.bark('wyrmdown', 4200); }
  onKill(h) { if (!this.active) return; if (h.choir) { if (this.stage === 2) this.set(3); if (this.stage === 3) { if (this.choir().every((x) => !x.alive)) { this.set(4); this.G.ui.note('THE CHOIR FALLS SILENT', 'gold'); this.bark('choir', 1400); } else this.refresh(true); } } }
  // ---------- per frame ----------
  update(dt) {
    const G = this.G, P = G.player, t = G.time; this.updateEmber(dt, t); this.release(dt); if (this.active) this.updateEchoes(dt, t); if (this.talk) this.updateTalk(dt); if (!this.active || G.state !== 'play' || G.gate) { if (G.gate) G.ui.quest(null); if (!this.talk) G.ui.prompt(''); G.ui.marker(null); return; }
    const p = P.pos, near = (x, z, r) => Math.hypot(p.x - x, p.z - z) < r, hunted = G.husks.some((h) => h.alive && h.state === 'fight' && h.pos.distanceTo(p) < 22); this.quiet = hunted ? 0 : this.quiet + dt;
    this.wyrmDue(p); if (G.state !== 'play') return;
    // the fire that seals the court
    if (this.sealed()) { const dx = p.x - ARENA.x, dz = p.z - ARENA.z, r = Math.hypot(dx, dz), m = ARENA.r + 1.6; if (r < m) { p.x = ARENA.x + (dx / r) * m; p.z = ARENA.z + (dz / r) * m; if ((this.warn = (this.warn || 0) - dt) <= 0) { this.warn = 4; G.ui.note(this.stage === 5 ? 'SERA HAS THE LANTERN. SPEAK WITH HER' : 'ONLY TRUE DAYLIGHT OPENS THIS FIRE', 'dim'); } } }
    // places
    if (this.stage === 0 && p.z < 138) { this.said.add('skipmeet'); G.sera.mode = 'follow'; this.set(1); G.ui.say('Sera', 'You will not get far without a light. Wait for me!'); }
    if (this.stage <= 2 && this.stage > 0) { if (p.z < 96 && this.quiet > 0.6) this.bark('bridge'); if (this.stage === 1 && near(-56, 42, 13)) { this.set(2); this.bark('temple', 900); } }
    if (this.stage >= 1 && this.stage <= 3 && inCrypt(p.x, p.z, -0.6)) { this.bark('crypt'); if (this.stage < 3) this.set(3); }
    if (G.husks.some((h) => h.alive && h.name === 'cantor' && h.state === 'fight' && h.pos.distanceTo(p) < 24)) this.bark('cantor', 600);
    if (P.hp < 170 && P.hp > 0 && P.flasks && hunted && (this.lowT = (this.lowT || 0) - dt) <= 0) { this.lowT = 25; this.said.delete('low'); this.bark('low'); }
    if (this.quiet > 1.2) { if (this.stage >= 1 && this.stage < 5) { if (near(0, 90, 5)) this.checkpoint('bridge'); if (this.stage >= 2 && near(-56, 42, 9)) this.checkpoint('temple'); if (this.stage >= 2 && near(-62, 18, 4)) this.checkpoint('crypt'); } if (this.stage === 5 && near(0, 2, 8)) this.checkpoint('arch'); }
    // interactions
    const I = this.nearest(p); G.ui.prompt(I ? I.label : ''); if (I && G.input.take(['KeyG'])) { if (hunted) G.ui.note('NOT WHILE THEY HUNT YOU', 'dim'); else I.run(); } else if (!I) G.input.take(['KeyG'], 0);
    const g = GOALS[this.stage]; let at = g?.at; if (this.stage === 3) { let b = 1e9; for (const h of this.choir()) if (h.alive) { const d = h.pos.distanceTo(p); if (d < b) { b = d; at = [h.pos.x, h.pos.z]; } } } if (at && this.stage === 2 && !inCrypt(p.x, p.z, 3) && p.z > 21 && Math.abs(p.x + 62) > 9) at = [-73, 30]; if (this.stage === 5 && inCrypt(p.x, p.z, 3)) at = [-62, 24]; /* first out by the ramp */ if (at) { const v = this.mk || (this.mk = new V3()); v.set(at[0], G.world.height(at[0], at[1]) + 2.5, at[1]); G.ui.marker(v, Math.hypot(p.x - at[0], p.z - at[1])); } else G.ui.marker(null);
  }
  nearest(p) {
    const G = this.G, S = G.sera, out = [], d = (x, z) => Math.hypot(p.x - x, p.z - z); if (S.on && d(S.pos.x, S.pos.z) < 2.7) { if (this.stage === 0) out.push({ d: 0, label: 'Speak with Sera', run: () => this.startTalk(MEET, 'meet', () => { S.mode = 'follow'; this.set(1); this.checkpoint('camp'); G.ui.area(TITLE, 'Chapter I'); }) }); else if (this.stage === 5 && d(0, -5) < 14) out.push({ d: 0, label: 'Give the ember to the lantern', run: () => this.startTalk(ARCH, 'arch', () => this.openArch()) }); }
    if (this.stage === 4) { const e = G.world.places.ember, q = d(e.x, e.z); if (q < 2.1) out.push({ d: q, label: 'Take the last ember', run: () => this.takeEmber() }); }
    for (const e of ECHOES) if (!this.found.has(e.id)) { const q = d(e.x, e.z); if (q < 2.6) out.push({ d: q, label: 'Listen to the echo', run: () => this.listen(e) }); } return out.sort((a, b) => a.d - b.d)[0] || null;
  }
  listen(e) { const G = this.G; this.found.add(e.id); this.save(); G.audio.play('echo'); G.ui.echo(e.name, e.t, `${this.found.size} of ${ECHOES.length} echoes`); G.player.ult = Math.min(100, G.player.ult + 12); const at = new V3(e.x, G.world.height(e.x, e.z) + 1.2, e.z); G.vfx.burst(at, 60, WARM, { speed: 2.4, grav: 1.4, life: 1.8, size: 0.08, r: 0.6 }); G.vfx.light(at, WARM, 30, 1.4, 12); if (this.stage > 0) setTimeout(() => { if (this.active && G.state === 'play' && this.quiet > 0) G.ui.say('Sera', e.s); }, 6200); if (this.found.size === ECHOES.length) { const P = G.player; P.flasks = Math.min(5, P.flasks + 1); setTimeout(() => G.ui.note('EVERY VOICE REMEMBERED', 'gold'), 1200); } }
  takeEmber() { const G = this.G, P = G.player, e = G.world.places.ember; this.taken = 0; P.hp = 600; P.flasks = Math.max(4, P.flasks); P.ult = 100; G.audio.play('ember'); G.vfx.burst(e, 120, WARM, { speed: 6, grav: 0.5, life: 1.8, size: 0.12 }); G.vfx.fx('ring', e.clone().setY(e.y - 1.2), { size: 12, life: 1.3, color: WARM, power: 1.8, grow: [0.05, 1] }); G.vfx.light(e, WARM, 220, 1.4, 26); G.post.fx.flash = 0.35; G.post.fx.flashC.setRGB(1, 0.8, 0.5); G.ui.area('The Last Ember', 'It remembers the morning'); this.set(5); this.checkpoint('crypt'); this.bark('ember', 4600); }
  openArch() { const G = this.G; G.sera.mode = 'stay'; this.set(6); this.checkpoint('arch'); G.audio.play('boom', 0.5); G.audio.play('ember'); G.wallFx.mesh.visible = false; G.shake(0.6); const p = new V3(0, 2, ARENA.z + ARENA.r); G.vfx.burst(p, 140, WARM, { speed: 9, life: 1.6, size: 0.14, r: 5, grav: 1 }); G.vfx.light(p, WARM, 260, 1.2, 40); G.ui.area('The way is open', 'He is waiting on the last note'); }
  release(dt) { // the dancers come apart into light
    const G = this.G, D = G.world.places.dance; if (this.letGo === null) return; this.letGo += dt; const k = Math.min(1, Math.max(0, (this.letGo - 1.6) / 2.2)); if (k < 1) { const c = G.cam.cam.position, p = new V3(); for (const m of D.list) { p.setFromMatrixPosition(m); if (p.distanceTo(c) > 26) continue; for (let i = 0; i < 3 + k * 12; i++) { const y = rand(0.1, 1.75), a = rand(6.28), r = rand(0.05, 0.45) * (1.3 - y * 0.45); G.vfx.add.emit(new V3(p.x + Math.cos(a) * r, p.y + y, p.z + Math.sin(a) * r + 0.2), new V3(rand(-0.3, 0.3), rand(0.5, 1.6), rand(-0.3, 0.3)), rand(1, 2.4), rand(0.04, 0.12), -0.4, 0.3, 0.5, [1, 0.8, 0.45], 1.5 + k * 2.5); } if (k > 0.9 && !this.gone) { this.gone = true; p.y += 1.1; G.vfx.fx('flash', p, { size: 4.5, life: 0.7, color: [1, 0.8, 0.45], power: 2 }); G.vfx.light(p, [1, 0.8, 0.5], 90, 1.2, 16); G.audio.play('echo', 0.6); } } } D.fade(k); if (k >= 1) this.letGo = null;
  }
  updateEmber(dt, t) { // on its altar, then drifting at your shoulder
    const G = this.G, m = this.emberMesh, P = G.player; m.visible = this.active && this.stage <= 5 && this.stage >= 0; if (!m.visible) return; const e = G.world.places.ember; if (this.stage < 5) { m.position.copy(e); m.position.y += Math.sin(t * 1.4) * 0.06; } else { const a = P.yaw - 1.9, v = new V3(P.pos.x + Math.sin(a) * 0.75, P.pos.y + 1.75 + Math.sin(t * 1.9) * 0.09, P.pos.z + Math.cos(a) * 0.75); if (m.position.distanceTo(v) > 20) m.position.copy(v); for (const k of ['x', 'y', 'z']) m.position[k] = damp(m.position[k], v[k], 5, dt); }
    const near = P.pos.distanceTo(m.position) < 45; m.children[0].scale.setScalar(1 + 0.12 * Math.sin(t * 6)); if (near && Math.random() < 0.5 * G.vfx.k) G.vfx.add.emit(m.position, new V3(rand(-0.35, 0.35), rand(0.2, 0.9), rand(-0.35, 0.35)), 1.1, 0.13, -0.6, 0.8, 0.4, WARM, 1.8);
  }
  updateEchoes(dt, t) { const G = this.G, P = G.player; if ((this.motes -= dt) > 0) return; this.motes = 0.09; for (const e of ECHOES) { if (this.found.has(e.id) || Math.hypot(P.pos.x - e.x, P.pos.z - e.z) > 34) continue; const a = rand(6.28), r = rand(0.5, 1), y = G.world.height(e.x, e.z); G.vfx.add.emit(new V3(e.x + Math.cos(a) * r, y + rand(0.1, 1.2), e.z + Math.sin(a) * r), new V3(-Math.sin(a) * 0.9, rand(0.4, 0.9), Math.cos(a) * 0.9), 1.6, 0.085, -0.5, 0.3, 0.1, WARM, 2.6); } }
  // ---------- dialogue ----------
  startTalk(lines, id, done) { const G = this.G, P = G.player, S = G.sera; if (P.act && !P.act.soft) P.end(0.2); G.lock = null; G.state = 'talk'; G.input.enabled = false; G.input.reset(); G.ui.setHud(false); G.ui.prompt(''); G.ui.say(null); const a = Math.atan2(S.pos.x - P.pos.x, S.pos.z - P.pos.z), d = Math.hypot(S.pos.x - P.pos.x, S.pos.z - P.pos.z); if (d < 1.7) { const k = 1.7 - d; G.world.col.move(S.pos, Math.sin(a) * k, Math.cos(a) * k, S.radius); } this.talk = { q: [...lines], id, done, face: a, side: Math.random() < 0.5 ? 1 : -1, n: 0, ask: null }; this.next(); }
  next() { const T = this.talk, G = this.G; const l = T.q.shift(); G.sera.speaking = false; if (!l) { const f = T.done; this.endTalk(); f?.(); return; } if (l.ask) { T.ask = l; G.input.unlock(); G.ui.ask(l.ask, l.opts.map((o) => o.t), (i) => this.choose(i)); this.frame('Y'); return; } const [w, t] = l; T.ask = null; T.full = t; T.shown = 0; G.sera.speaking = w === 'S'; G.ui.line(NAMES[w], t); G.audio.play('voice', 1, w === 'S' ? 1.5 : 0.75); this.frame(w); }
  advance() { const T = this.talk; if (!T) return; if (T.ask) { this.choose(this.G.ui.talkIndex()); return; } if (T.shown < T.full.length) { T.shown = T.full.length; this.G.ui.typed(T.full.length); return; } this.next(); }
  choose(i) { const T = this.talk, o = T?.ask?.opts[i]; if (!o) return; T.ask = null; this.choice[T.id] = o.id; this.G.audio.play('ui'); this.G.input.lock(); T.q.unshift(['Y', o.t], ...o.r); this.next(); }
  updateTalk(dt) { const T = this.talk, P = this.G.player; if (this.G.state !== 'talk') return; P.yaw += wrapPi(T.face - P.yaw) * (1 - Math.exp(-7 * dt)); if (T.ask || T.shown >= T.full.length) return; T.shown = Math.min(T.full.length, T.shown + dt * 52); this.G.ui.typed(Math.floor(T.shown)); }
  frame(w) { // over-the-shoulder shots that never cross the line
    const G = this.G, T = this.talk, P = G.player.pos, S = G.sera.pos, sub = w === 'S' ? S : P, oth = w === 'S' ? P : S, f = Math.atan2(sub.x - oth.x, sub.z - oth.z), wide = T.n++ === 0, side = (w === 'S' ? 1 : -1) * T.side, r = wide ? 3.4 : 0.55, sh = wide ? 1.7 : 0.62; const at = (b, s, y) => { const p = [oth.x - Math.sin(f) * b + Math.cos(f) * s * side, oth.y + y, oth.z - Math.cos(f) * b - Math.sin(f) * s * side]; let k = 1; while (k > 0.25 && G.world.col.solidAt(oth.x + (p[0] - oth.x) * k, p[1], oth.z + (p[2] - oth.z) * k, 0.15)) k -= 0.12; return [oth.x + (p[0] - oth.x) * k, p[1], oth.z + (p[2] - oth.z) * k]; };
    const eye = sub.y + (w === 'S' ? 1.5 : 1.6), a = at(r, sh, wide ? 1.75 : 1.72), b = at(r - (wide ? 0.7 : 0.18), sh, 1.7), l = wide ? [(sub.x + oth.x) / 2, eye - 0.25, (sub.z + oth.z) / 2] : [sub.x, eye - 0.06, sub.z]; G.cam.play([{ d: 14, p: [...a, ...b], l, fov: wide ? [44, 40] : [34, 31], dof: wide ? 0.15 : 0.45, focus: wide ? 3.6 : undefined, e: Ease.out }, { d: 1e6, p: b, l, fov: wide ? [40] : [31], dof: 0.3 }], () => {});
  }
  endTalk(silent) { const G = this.G; if (!this.talk) return; this.talk = null; G.sera.speaking = false; G.ui.endTalk(); G.cam.shots = null; if (silent) return; if (G.state === 'talk') { G.state = 'play'; G.ui.setHud(true); G.input.enabled = true; G.input.reset(); G.input.lock(); G.cam.snap(G.player.yaw); } }
  // ---------- epilogue ----------
  epilogue() {
    const G = this.G, P = G.player, S = G.sera, B = ARENA; this.stage = 7; Story.wipe(); G.ui.quest(null); G.ui.show(null); G.ui.say(null); G.ui.setHud(false); G.state = 'cine'; G.ui.cine(true); G.audio.setMode('waltz'); const cap = (t) => () => G.ui.caption(t), px = B.x, pz = B.z + 14; const glow = (x, z) => G.vfx.burst(new V3(x, G.world.height(x, z) + 1.1, z), 90, [1, 0.8, 0.45], { speed: 1.6, grav: 1.8, life: 3.2, size: 0.1, r: 0.8 });
    G.cam.play([
      { d: 5.5, p: [-3.4, 3.2, 113.6, -0.2, 2.7, 112.4], l: [2.8, 2.7, 109], fov: [44, 38], dof: 0.3, fade: 0.12, on: () => { G.ui.caption('All across the kingdom, the waltz reached its last note.'); glow(2.8, 109); } },
      { d: 5.5, p: [-62, 0.4, 3.5, -62, 0.7, 1], l: [-62, 0, -4], fov: [46, 40], fade: 0.1, on: () => { G.ui.caption('And one by one, the dancers let go.'); this.gone = false; this.letGo = 0; } },
    ], () => { G.ui.cine(false); G.ui.caption(''); if (P.act) P.end(0.1); P.cine = true; P.combat = 0; P.pos.set(px, 0, pz); P.grounded = true; P.yaw = Math.PI; P.cape.first = true; S.place(px + 0.5, pz - 2.1, 0); this.startTalk(EPILOGUE({ ...this.choice, echoes: this.found.size }), 'epi', () => this.hook()); });
  }
  hook() {
    const G = this.G, cap = (t) => () => G.ui.caption(t); G.state = 'cine'; G.input.enabled = false; G.ui.setHud(false); G.ui.cine(true); G.audio.setMode('dead'); G.audio.play('violin'); G.setMood('arena');
    const end = () => { G.ui.caption(''); G.ui.cine(false); this.off(); G.input.unlock(); G.state = 'win'; G.ui.show('win'); };
    G.cam.play([{ d: 6.5, p: [-0.5, 2.2, -36, -0.5, 1.6, -46], l: [0, 0.2, -58, 0, -0.6, -62], fov: [50, 40], fade: 0.08, on: cap(HOOK[0]) }, { d: 6.5, p: [0, 26, 40, 0, 60, 70], l: [0, 14, -90, 0, 40, -110], fov: [46, 56], fade: 0.1, on: () => { G.ui.caption(HOOK[1]); G.audio.play('bell', 1.4, 0.5); } }, { d: 5, p: [0, 60, 70, 0, 62, 74], l: [0, 40, -110], fov: [56], fade: 0.12, on: () => { G.ui.caption(''); G.ui.area('Eclipse: The Last Dance', 'End of Chapter I'); G.audio.play('bell', 1.4, 0.38); } }], end);
  }
}
