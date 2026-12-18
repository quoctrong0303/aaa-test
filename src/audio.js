// Procedural WebAudio soundscape: wind beds (indoor/outdoor), positional water drips
// synced to pool ripples, flickering-tube buzz, distant birds/creaks/thunder,
// surface-aware footsteps, door creaks and discovery chimes. No audio files needed.
import * as THREE from 'three';

export class AudioSys {
  constructor() { this.ctx = null; this.started = false; this.master = null; this.volume = 0.8; }

  start(world, water) {
    if (this.started) { this.ctx.resume(); return; }
    // iOS: play through the ringer switch like a game should (Safari 16.4+)
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* not supported */ }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.started = true;
    this.world = world; this.water = water;
    this.master = ctx.createGain(); this.master.gain.value = this.volume;
    // gentle reverb via generated impulse response (big tiled hall)
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.impulse(3.2, 2.6);
    this.revSend = ctx.createGain(); this.revSend.gain.value = 0.55;
    this.revSend.connect(this.reverb); this.reverb.connect(this.master);
    this.master.connect(ctx.destination);
    this.noise = this.noiseBuffer(4);

    // --- wind beds
    this.windOut = this.loopNoise(220, 0.6, 0.0);
    this.windIn = this.loopNoise(420, 1.8, 0.0, true);
    // positional wind through the broken facade + skylight
    this.facadeWind = this.positionalLoop(new THREE.Vector3(8, 2, 10), 700, 0.05, 6);
    this.skyWind = this.positionalLoop(new THREE.Vector3(0, 7, 0), 900, 0.04, 6);
    // pool room tone (low water lap)
    this.poolTone = this.positionalLoop(new THREE.Vector3(0, -0.4, 0), 160, 0.06, 5);
    // fluorescent tube buzz
    const f = world.flickers[0];
    if (f) this.buzz = this.positionalHum(f.pos, 0.05);
    this.nextDrip = 0.5; this.nextAmb = 6;
    this.loadSamples();
  }

  // ---------------------------------------------------------------- recorded layer
  // Sound effects generated with ElevenLabs, loudness-normalised (EBU R128) and trimmed offline.
  // They load in the background; until a buffer is ready (or if it fails) the procedural voice plays.
  // Every trigger varies pitch by a few percent so repeats never sound identical.
  loadSamples() {
    this.buf = {};
    const names = ['golem_step', 'golem_servo', 'golem_idle', 'golem_creak', 'golem_hit', 'golem_roar', 'fire_cast', 'fire_impact', 'storm_cast', 'void_cast', 'void_boom', 'frost_cast', 'steam_burst', 'combo_chime', 'glide_wind', 'wing_flap'];
    for (const n of names) {
      fetch(new URL('sfx/' + n + '.mp3', document.baseURI)).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status)))
        .then((b) => new Promise((res, rej) => this.ctx.decodeAudioData(b, res, rej))).then((d) => { this.buf[n] = d; }).catch(() => { /* procedural fallback */ });
    }
  }
  has(n) { return !!(this.buf && this.buf[n]); }
  sample(n, pos = null, { gain = 1, rate = 1, rev = 0.5, vary = 0.05, delay = 0 } = {}) {
    if (!this.started || !this.has(n)) return false;
    this.oneShot((ctx, out, t) => {
      const s = ctx.createBufferSource(); s.buffer = this.buf[n];
      s.playbackRate.value = rate * (1 + (Math.random() * 2 - 1) * vary);
      const g = ctx.createGain(); g.gain.value = gain;
      s.connect(g); g.connect(out); s.start(t + delay);
    }, pos, rev);
    return true;
  }
  // looping recorded bed with its own panner (or none), for golem cores and flight wind
  sampleLoop(n, pos, ref = 3) {
    if (!this.started || !this.has(n)) return null;
    const ctx = this.ctx, s = ctx.createBufferSource(); s.buffer = this.buf[n]; s.loop = true;
    s.loopStart = 0.15; s.loopEnd = this.buf[n].duration - 0.15;
    const g = ctx.createGain(); g.gain.value = 0;
    s.connect(g);
    let p = null;
    if (pos) { p = this.panner(pos, ref, 1.2); g.connect(p); p.connect(this.master); } else g.connect(this.master);
    s.start(ctx.currentTime, Math.random() * 2);
    return {
      src: s, g, p,
      set(gain, rate, at) {
        const t = ctx.currentTime;
        g.gain.setTargetAtTime(gain, t, 0.12); s.playbackRate.setTargetAtTime(rate, t, 0.15);
        if (p && at) { if (p.positionX) { p.positionX.setTargetAtTime(at.x, t, 0.03); p.positionY.setTargetAtTime(at.y, t, 0.03); p.positionZ.setTargetAtTime(at.z, t, 0.03); } else p.setPosition(at.x, at.y, at.z); }
      },
      stop() { const t = ctx.currentTime; g.gain.setTargetAtTime(0, t, 0.2); s.stop(t + 1); },
    };
  }
  golemServo(pos, k, s = 1) { this.sample('golem_servo', pos, { gain: 0.35 + 0.5 * k, rate: Math.pow(s, -0.5) * (0.9 + 0.25 * k), rev: 0.3 }); }
  golemCreak(pos, s = 1) { this.sample('golem_creak', pos, { gain: 0.55, rate: Math.pow(s, -0.5), rev: 0.4, vary: 0.1 }); }
  comboChime(tier = 0) { this.sample('combo_chime', null, { gain: 0.5, rate: 1 + tier * 0.06, rev: 0.6, vary: 0.02 }); }

  impulse(sec, decay) {
    const ctx = this.ctx, len = Math.floor(ctx.sampleRate * sec);
    const b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay) * (i < 400 ? i / 400 : 1);
    }
    return b;
  }
  noiseBuffer(sec) {
    const ctx = this.ctx, len = ctx.sampleRate * sec;
    const b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = w * 0.5 + last * 3; }
    return b;
  }
  loopNoise(freq, q, gain, reverb = false) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = freq; bp.Q.value = q;
    const g = ctx.createGain(); g.gain.value = gain;
    src.connect(bp); bp.connect(g); g.connect(this.master);
    if (reverb) g.connect(this.revSend);
    src.start();
    return { src, bp, g, base: freq };
  }
  panner(pos, ref = 2, rolloff = 1.4) {
    const p = this.ctx.createPanner();
    p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = ref; p.rolloffFactor = rolloff; p.maxDistance = 60;
    p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z;
    return p;
  }
  positionalLoop(pos, freq, gain, ref) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true; src.playbackRate.value = 0.7 + Math.random() * 0.6;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = freq; bp.Q.value = 1.2;
    const g = ctx.createGain(); g.gain.value = gain;
    const p = this.panner(pos, ref);
    src.connect(bp); bp.connect(g); g.connect(p); p.connect(this.master); g.connect(this.revSend);
    src.start();
    return { src, bp, g, base: freq, gain };
  }
  positionalHum(pos, gain) {
    const ctx = this.ctx;
    const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 100;
    const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = 120;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
    const g = ctx.createGain(); g.gain.value = 0;
    const p = this.panner(pos, 1.5, 2);
    o1.connect(lp); o2.connect(lp); lp.connect(g); g.connect(p); p.connect(this.master);
    o1.start(); o2.start();
    return { g, gain };
  }

  // one-shot positional or flat
  oneShot(build, pos = null, revAmt = 0.6) {
    if (!this.started) return;
    const ctx = this.ctx;
    const out = ctx.createGain(); out.gain.value = 1;
    const rv = ctx.createGain(); rv.gain.value = revAmt;
    let node = out;
    if (pos) { const p = this.panner(pos, 1.5); out.connect(p); node = p; }
    node.connect(this.master); out.connect(rv); rv.connect(this.revSend);
    build(ctx, out, ctx.currentTime);
  }

  drip(pos) {
    this.oneShot((ctx, out, t) => {
      const o = ctx.createOscillator(); o.type = 'sine';
      const f0 = 900 + Math.random() * 900;
      o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f0 * 2.4, t + 0.06);
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.2);
    }, pos, 1.2);
  }
  footstep(surface, sprint) {
    this.oneShot((ctx, out, t) => {
      const src = ctx.createBufferSource(); src.buffer = this.noise; src.playbackRate.value = 0.8 + Math.random() * 0.4;
      const f = ctx.createBiquadFilter();
      const g = ctx.createGain();
      const vol = (sprint ? 0.5 : 0.32) * (0.8 + Math.random() * 0.4);
      if (surface === 'grass') { f.type = 'bandpass'; f.frequency.value = 2500; f.Q.value = 0.6; }
      else if (surface === 'wet') { f.type = 'bandpass'; f.frequency.value = 1500; f.Q.value = 1.5; }
      else { f.type = 'lowpass'; f.frequency.value = 700 + Math.random() * 300; }
      const dur = surface === 'grass' ? 0.16 : surface === 'wet' ? 0.2 : 0.09;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f); f.connect(g); g.connect(out); src.start(t, Math.random() * 3); src.stop(t + dur + 0.05);
      if (surface !== 'grass') { // heel click / grit
        const o = ctx.createOscillator(); o.frequency.value = 90 + Math.random() * 30;
        const g2 = ctx.createGain(); g2.gain.setValueAtTime(vol * 0.6, t); g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
        o.connect(g2); g2.connect(out); o.start(t); o.stop(t + 0.06);
      }
    }, null, surface === 'grass' ? 0.05 : 0.5);
  }
  land(v) { this.footstep('tile', true); this.oneShot((ctx, out, t) => { const o = ctx.createOscillator(); o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.15); const g = ctx.createGain(); g.gain.setValueAtTime(Math.min(0.5, v * 0.06), t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2); o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.25); }); }
  click() { this.oneShot((ctx, out, t) => { const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 2200; const g = ctx.createGain(); g.gain.setValueAtTime(0.08, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03); o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.04); }, null, 0.1); }
  creak(pos) {
    this.oneShot((ctx, out, t) => {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(140, t); o.frequency.linearRampToValueAtTime(220, t + 0.35); o.frequency.linearRampToValueAtTime(160, t + 0.8);
      const lfo = ctx.createOscillator(); lfo.frequency.value = 23; const lg = ctx.createGain(); lg.gain.value = 30; lfo.connect(lg); lg.connect(o.frequency);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 3;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12, t + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
      o.connect(bp); bp.connect(g); g.connect(out); o.start(t); lfo.start(t); o.stop(t + 1); lfo.stop(t + 1);
    }, pos, 0.8);
  }
  chime() {
    this.oneShot((ctx, out, t) => {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
        const g = ctx.createGain(); const s = t + i * 0.09;
        g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(0.09, s + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, s + 2.2);
        o.connect(g); g.connect(out); o.start(s); o.stop(s + 2.3);
      });
      // low swell
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = 130.8;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.08, t + 0.5); g.gain.exponentialRampToValueAtTime(0.0001, t + 3);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + 3.1);
    }, null, 1.0);
  }
  splash(pos, s = 1) {
    this.oneShot((ctx, out, t) => {
      const src = ctx.createBufferSource(); src.buffer = this.noise;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1200; f.Q.value = 0.7;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.4 * s, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
      src.connect(f); f.connect(g); g.connect(out); src.start(t, Math.random()); src.stop(t + 0.7);
    }, pos, 1);
  }
  thud(pos) {
    this.oneShot((ctx, out, t) => {
      const o = ctx.createOscillator(); o.frequency.setValueAtTime(180, t); o.frequency.exponentialRampToValueAtTime(60, t + 0.1);
      const g = ctx.createGain(); g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.2);
    }, pos, 0.6);
  }
  // distant ambience
  bird(pos) {
    this.oneShot((ctx, out, t) => {
      const n = 2 + Math.floor(Math.random() * 4), base = 2200 + Math.random() * 1500;
      for (let i = 0; i < n; i++) {
        const s = t + i * (0.12 + Math.random() * 0.1);
        const o = ctx.createOscillator(); o.type = 'sine';
        o.frequency.setValueAtTime(base, s); o.frequency.exponentialRampToValueAtTime(base * (1.3 + Math.random() * 0.4), s + 0.05); o.frequency.exponentialRampToValueAtTime(base * 0.8, s + 0.1);
        const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(0.06, s + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, s + 0.11);
        o.connect(g); g.connect(out); o.start(s); o.stop(s + 0.12);
      }
    }, pos, 0.2);
  }
  owl(pos) {
    this.oneShot((ctx, out, t) => {
      for (const [d, f] of [[0, 380], [0.5, 360], [0.75, 370]]) {
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
        const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.06, t + d + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.35);
        o.connect(g); g.connect(out); o.start(t + d); o.stop(t + d + 0.4);
      }
    }, pos, 0.4);
  }
  metalCreak(pos) {
    this.oneShot((ctx, out, t) => {
      const o = ctx.createOscillator(); o.type = 'triangle';
      o.frequency.setValueAtTime(60 + Math.random() * 40, t); o.frequency.linearRampToValueAtTime(45, t + 2.5);
      const mod = ctx.createOscillator(); mod.frequency.value = 7 + Math.random() * 6; const mg = ctx.createGain(); mg.gain.value = 18; mod.connect(mg); mg.connect(o.frequency);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 500; bp.Q.value = 6;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16, t + 0.6); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.8);
      o.connect(bp); bp.connect(g); g.connect(out); o.start(t); mod.start(t); o.stop(t + 3); mod.stop(t + 3);
    }, pos, 1.5);
  }
  flap(a = 1) {
    if (this.sample('wing_flap', null, { gain: 0.35 * a, rev: 0.05, vary: 0.12 })) return;
    this.oneShot((ctx, out, t) => {
      const src = ctx.createBufferSource(); src.buffer = this.noise; src.playbackRate.value = 0.6 + Math.random() * 0.2;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.9;
      f.frequency.setValueAtTime(260, t); f.frequency.exponentialRampToValueAtTime(900, t + 0.12); f.frequency.exponentialRampToValueAtTime(300, t + 0.32);
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22 * a, t + 0.08); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.36);
      src.connect(f); f.connect(g); g.connect(out); src.start(t, Math.random() * 3); src.stop(t + 0.4);
    }, null, 0.05);
  }
  transform(on = true) {
    this.oneShot((ctx, out, t) => {
      const notes = on ? [392, 523.25, 659.25, 783.99, 1046.5, 1318.5] : [1046.5, 783.99, 659.25, 523.25];
      notes.forEach((fq, i) => {
        const o = ctx.createOscillator(); o.type = i % 2 ? 'triangle' : 'sine'; o.frequency.value = fq;
        const g = ctx.createGain(); const s = t + i * 0.055;
        g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(0.07, s + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, s + 1.6);
        o.connect(g); g.connect(out); o.start(s); o.stop(s + 1.7);
      });
      const src = ctx.createBufferSource(); src.buffer = this.noise;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.7;
      f.frequency.setValueAtTime(on ? 300 : 2400, t); f.frequency.exponentialRampToValueAtTime(on ? 3000 : 300, t + 0.9);
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
      src.connect(f); f.connect(g); g.connect(out); src.start(t); src.stop(t + 1.2);
    }, null, 0.8);
  }
  rumble() {
    this.oneShot((ctx, out, t) => {
      const src = ctx.createBufferSource(); src.buffer = this.noise; src.playbackRate.value = 0.3;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 120;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 1.2); g.gain.exponentialRampToValueAtTime(0.0001, t + 5);
      src.connect(f); f.connect(g); g.connect(out); src.start(t); src.stop(t + 5.2);
    }, null, 0.3);
  }

  // ---------------------------------------------------------------- spell & destruction sounds
  gate(name, gap) { const t = this.ctx ? this.ctx.currentTime : 0; this._gate = this._gate || {}; if (t - (this._gate[name] || -9) < gap) return false; this._gate[name] = t; return true; }
  nz(ctx, out, t, { type = 'bandpass', f0 = 1000, f1 = f0, q = 1, a = 0.3, att = 0.005, dur = 0.3, rate = 1, delay = 0 }) {
    const s = t + delay;
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.playbackRate.value = rate;
    const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, s); if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, s + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(a, s + att); g.gain.exponentialRampToValueAtTime(0.0001, s + dur);
    src.connect(f); f.connect(g); g.connect(out); src.start(s, Math.random() * 3); src.stop(s + dur + 0.05);
  }
  tone(ctx, out, t, { type = 'sine', f0 = 440, f1 = f0, a = 0.1, att = 0.005, dur = 0.3, delay = 0, lin = false }) {
    const s = t + delay;
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, s); if (f1 !== f0) (lin ? o.frequency.linearRampToValueAtTime(f1, s + dur) : o.frequency.exponentialRampToValueAtTime(f1, s + dur));
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(a, s + att); g.gain.exponentialRampToValueAtTime(0.0001, s + dur);
    o.connect(g); g.connect(out); o.start(s); o.stop(s + dur + 0.05);
  }
  cast(kind) {
    const rec = { fire: 'fire_cast', void: 'void_cast', frost: 'frost_cast' }[kind];
    if (rec && this.sample(rec, null, { gain: kind === 'void' ? 0.8 : 0.65, rev: 0.35 })) return;
    this.oneShot((ctx, out, t) => {
      if (kind === 'fire') {
        this.nz(ctx, out, t, { f0: 300, f1: 2200, q: 0.8, a: 0.45, att: 0.05, dur: 0.45 });
        this.tone(ctx, out, t, { f0: 140, f1: 60, a: 0.25, dur: 0.3 });
      } else if (kind === 'storm') {
        this.nz(ctx, out, t, { type: 'highpass', f0: 2500, a: 0.2, att: 0.15, dur: 0.22 });
        this.tone(ctx, out, t, { type: 'sawtooth', f0: 220, f1: 1800, a: 0.05, att: 0.15, dur: 0.2 });
      } else if (kind === 'void') {
        this.tone(ctx, out, t, { f0: 70, f1: 140, a: 0.35, att: 0.08, dur: 0.9 });
        this.tone(ctx, out, t, { type: 'triangle', f0: 73, f1: 147, a: 0.15, att: 0.08, dur: 0.9 });
        this.nz(ctx, out, t, { f0: 200, f1: 900, q: 2, a: 0.18, att: 0.2, dur: 0.6 });
      } else {
        this.nz(ctx, out, t, { type: 'highpass', f0: 4000, a: 0.25, att: 0.01, dur: 0.35 });
        [2637, 3136, 3951].forEach((f, i) => this.tone(ctx, out, t, { type: 'triangle', f0: f, a: 0.04, dur: 0.6, delay: i * 0.03 }));
      }
    }, null, 0.4);
  }
  explosion(pos, size = 1) {
    if (!this.gate('boom', 0.05)) return;
    this.sample('fire_impact', pos, { gain: Math.min(1.2, 0.9 * size), rate: 1 / Math.sqrt(size), rev: 1 });
    this.oneShot((ctx, out, t) => {
      this.nz(ctx, out, t, { type: 'highpass', f0: 1800, a: 0.6 * size, att: 0.002, dur: 0.12 });
      this.nz(ctx, out, t, { type: 'lowpass', f0: 900, f1: 90, q: 0.7, a: 0.9 * size, att: 0.01, dur: 1.8 * size, rate: 0.6 });
      this.tone(ctx, out, t, { f0: 75, f1: 28, a: 0.8 * size, att: 0.01, dur: 0.9 });
      this.nz(ctx, out, t, { f0: 600, f1: 200, q: 0.6, a: 0.25 * size, att: 0.2, dur: 2.6, rate: 0.4, delay: 0.1 }); // rolling fire
    }, pos, 1.3);
  }
  thunder(pos) {
    this.sample('storm_cast', pos, { gain: 1, rev: 1.3, vary: 0.08 });
    this.oneShot((ctx, out, t) => {
      this.nz(ctx, out, t, { type: 'highpass', f0: 1200, a: 1.0, att: 0.001, dur: 0.09 });
      this.nz(ctx, out, t, { type: 'highpass', f0: 900, a: 0.6, att: 0.001, dur: 0.07, delay: 0.09 });
      this.nz(ctx, out, t, { type: 'bandpass', f0: 3000, f1: 400, q: 0.5, a: 0.5, att: 0.003, dur: 0.5 });
      // rumble with uneven rolls
      for (let i = 0; i < 4; i++) this.nz(ctx, out, t, { type: 'lowpass', f0: 260, f1: 70, q: 0.7, a: 0.7 - i * 0.12, att: 0.08, dur: 1.6 + i * 0.6, rate: 0.35, delay: 0.12 + i * (0.25 + Math.random() * 0.3) });
    }, pos, 1.6);
  }
  zap(pos) {
    if (!this.gate('zap', 0.04)) return;
    this.oneShot((ctx, out, t) => {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 120;
      const m = ctx.createOscillator(); m.type = 'square'; m.frequency.value = 37; const mg = ctx.createGain(); mg.gain.value = 900; m.connect(mg); mg.connect(o.frequency);
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2400; f.Q.value = 0.8;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.16, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
      o.connect(f); f.connect(g); g.connect(out); o.start(t); m.start(t); o.stop(t + 0.32); m.stop(t + 0.32);
      this.nz(ctx, out, t, { type: 'highpass', f0: 5000, a: 0.25, att: 0.001, dur: 0.15 });
    }, pos, 0.5);
  }
  arcaneCharge(pos) {
    this.oneShot((ctx, out, t) => {
      this.tone(ctx, out, t, { f0: 90, f1: 720, a: 0.3, att: 0.6, dur: 0.78 });
      this.tone(ctx, out, t, { type: 'triangle', f0: 135, f1: 1080, a: 0.12, att: 0.6, dur: 0.78 });
      this.nz(ctx, out, t, { f0: 4000, f1: 300, q: 3, a: 0.25, att: 0.65, dur: 0.78 });
    }, pos, 1.0);
  }
  arcaneBoom(pos) {
    this.sample('void_boom', pos, { gain: 1.1, rev: 1.2 });
    this.explosion(pos, 1.15);
    this.oneShot((ctx, out, t) => {
      [261.6, 392, 523.3, 659.3, 784, 1046.5].forEach((f, i) => this.tone(ctx, out, t, { type: i % 2 ? 'triangle' : 'sine', f0: f * 1.01, f1: f, a: 0.07, att: 0.01, dur: 2.6, delay: 0.04 * i }));
      this.nz(ctx, out, t, { type: 'highpass', f0: 6000, a: 0.18, att: 0.3, dur: 2.2 });
    }, pos, 1.6);
  }
  iceCrack(pos, big = false) {
    if (!this.gate('ice', 0.03)) return;
    this.oneShot((ctx, out, t) => {
      this.nz(ctx, out, t, { type: 'highpass', f0: 2000, a: big ? 0.6 : 0.35, att: 0.001, dur: 0.12 });
      this.nz(ctx, out, t, { f0: 700, f1: 200, q: 1.5, a: big ? 0.5 : 0.25, att: 0.004, dur: 0.3 });
      for (let i = 0; i < 3; i++) this.tone(ctx, out, t, { type: 'triangle', f0: 2500 + Math.random() * 3000, a: 0.05, dur: 0.25, delay: Math.random() * 0.05 });
      if (big) this.tone(ctx, out, t, { f0: 90, f1: 40, a: 0.5, dur: 0.5 });
    }, pos, 0.8);
  }
  shatter(kind, pos, amt = 1) {
    if (!this.gate('shatter', 0.06)) return;
    this.oneShot((ctx, out, t) => {
      if (kind === 'ice') {
        this.nz(ctx, out, t, { type: 'highpass', f0: 3000, a: 0.4 * amt, att: 0.001, dur: 0.35 });
        for (let i = 0; i < 7; i++) this.tone(ctx, out, t, { type: 'triangle', f0: 2000 + Math.random() * 5000, a: 0.05 * amt, dur: 0.2 + Math.random() * 0.3, delay: Math.random() * 0.25 });
      } else if (kind === 'wood') {
        this.nz(ctx, out, t, { f0: 600, f1: 300, q: 1.2, a: 0.6 * amt, att: 0.002, dur: 0.35 });
        for (let i = 0; i < 6; i++) this.nz(ctx, out, t, { f0: 1400 + Math.random() * 1500, q: 4, a: 0.2 * amt, att: 0.001, dur: 0.06, delay: Math.random() * 0.2 });
        this.tone(ctx, out, t, { f0: 160, f1: 70, a: 0.3 * amt, dur: 0.25 });
      } else {
        this.nz(ctx, out, t, { f0: 900, f1: 250, q: 0.8, a: 0.7 * amt, att: 0.002, dur: 0.55 });
        this.tone(ctx, out, t, { f0: 110, f1: 45, a: 0.5 * amt, dur: 0.35 });
        for (let i = 0; i < 8; i++) this.nz(ctx, out, t, { f0: 2000 + Math.random() * 2500, q: 3, a: 0.12 * amt, att: 0.001, dur: 0.05, delay: 0.05 + Math.random() * 0.5 });
      }
    }, pos, 0.7);
  }
  debris(kind, pos, v, rad) {
    this.oneShot((ctx, out, t) => {
      const sz = Math.max(0.2, Math.min(1.5, rad * 2.5));
      if (kind === 'wood') { this.nz(ctx, out, t, { f0: 900 / sz, q: 2.5, a: 0.3 * v, att: 0.001, dur: 0.09 }); this.tone(ctx, out, t, { f0: 220 / sz, f1: 120 / sz, a: 0.15 * v, dur: 0.08 }); }
      else if (kind === 'ice') this.tone(ctx, out, t, { type: 'triangle', f0: 3200 / sz, a: 0.06 * v, dur: 0.18 });
      else { this.nz(ctx, out, t, { f0: 1500 / sz, q: 1.5, a: 0.35 * v, att: 0.001, dur: 0.07 }); this.tone(ctx, out, t, { f0: 140 / sz, f1: 60 / sz, a: 0.25 * v * sz, dur: 0.1 }); }
    }, pos, 0.3);
  }
  reform(pos) {
    this.oneShot((ctx, out, t) => {
      [1318.5, 1046.5, 784, 659.3, 523.3].forEach((f, i) => this.tone(ctx, out, t, { type: 'sine', f0: f, a: 0.05, att: 0.25, dur: 1.4, delay: i * 0.08 }));
      this.nz(ctx, out, t, { f0: 5000, f1: 800, q: 2, a: 0.1, att: 0.5, dur: 0.9 });
    }, pos, 1.0);
  }
  steam(pos) {
    if (this.sample('steam_burst', pos, { gain: 0.8, rev: 0.4, vary: 0.1 })) return;
    this.oneShot((ctx, out, t) => this.nz(ctx, out, t, { type: 'highpass', f0: 2500, a: 0.3, att: 0.02, dur: 1.4 }), pos, 0.5);
  }

  // ---------------------------------------------------------------- golems & combat
  golemStep(pos, s = 1) {
    this.sample('golem_step', pos, { gain: 0.55 * Math.min(1.7, s), rate: Math.max(0.5, 1 / s), rev: 0.35, vary: 0.08 });
    this.oneShot((ctx, out, t) => {
      this.tone(ctx, out, t, { f0: 90 / s, f1: 40 / s, a: 0.35 * Math.min(1.6, s), att: 0.004, dur: 0.22 * s });
      this.nz(ctx, out, t, { type: 'lowpass', f0: 500 / s, a: 0.25 * Math.min(1.6, s), att: 0.003, dur: 0.15 * s });
    }, pos, 0.4);
  }
  golemSwing(pos) { this.oneShot((ctx, out, t) => this.nz(ctx, out, t, { f0: 300, f1: 1400, q: 1.2, a: 0.35, att: 0.08, dur: 0.25 }), pos, 0.3); }
  golemHit(pos, k = 1) {
    if (!this.gate('ghit', 0.05)) return;
    if (this.sample('golem_hit', pos, { gain: 0.45 + 0.6 * k, rev: 0.45, vary: 0.09 })) return;
    this.oneShot((ctx, out, t) => {
      this.nz(ctx, out, t, { f0: 1800, f1: 500, q: 1, a: 0.45 * (0.5 + k), att: 0.001, dur: 0.18 });
      this.tone(ctx, out, t, { type: 'triangle', f0: 240, f1: 120, a: 0.2 * (0.5 + k), dur: 0.2 });
    }, pos, 0.5);
  }
  golemRoar(pos, s = 1) {
    if (this.sample('golem_roar', pos, { gain: 0.9, rate: Math.pow(s, -0.5), rev: 1.2 })) return;
    this.oneShot((ctx, out, t) => {
      for (const [f, a] of [[55, 0.5], [82, 0.3], [110, 0.18]]) {
        const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f / s, t); o.frequency.linearRampToValueAtTime(f * 0.8 / s, t + 1.6);
        const lfo = ctx.createOscillator(); lfo.frequency.value = 11; const lg = ctx.createGain(); lg.gain.value = f * 0.06; lfo.connect(lg); lg.connect(o.frequency);
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
        const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(a * 0.5, t + 0.25); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
        o.connect(lp); lp.connect(g); g.connect(out); o.start(t); lfo.start(t); o.stop(t + 1.9); lfo.stop(t + 1.9);
      }
      this.nz(ctx, out, t, { type: 'lowpass', f0: 400, a: 0.3, att: 0.2, dur: 1.6, rate: 0.5 });
    }, pos, 1.2);
  }
  golemRise(pos, s = 1) {
    this.oneShot((ctx, out, t) => {
      this.nz(ctx, out, t, { type: 'lowpass', f0: 300, f1: 900, a: 0.45 * s, att: 0.3, dur: 1.4, rate: 0.5 });
      for (let i = 0; i < 6; i++) this.nz(ctx, out, t, { f0: 800 + Math.random() * 1200, q: 2, a: 0.15, att: 0.002, dur: 0.08, delay: 0.2 + Math.random() * 1.1 });
    }, pos, 0.8);
  }
  golemDie(pos, s = 1) {
    this.shatter('stone', pos, 1);
    this.oneShot((ctx, out, t) => {
      [880, 1108.7, 1318.5].forEach((f, i) => this.tone(ctx, out, t, { f0: f, f1: f * 0.5, a: 0.06, att: 0.01, dur: 1.4, delay: i * 0.05 }));
      this.tone(ctx, out, t, { f0: 70 / s, f1: 30 / s, a: 0.5, dur: 0.8 });
    }, pos, 1.2);
  }
  playerHurt() {
    this.oneShot((ctx, out, t) => {
      this.tone(ctx, out, t, { f0: 160, f1: 60, a: 0.4, att: 0.003, dur: 0.25 });
      this.nz(ctx, out, t, { type: 'lowpass', f0: 1200, f1: 200, a: 0.3, att: 0.002, dur: 0.2 });
    }, null, 0.2);
  }
  trialHorn() {
    this.oneShot((ctx, out, t) => {
      for (const [f, d] of [[110, 0], [164.8, 0.6], [220, 1.2]]) {
        const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(300, t + d); lp.frequency.linearRampToValueAtTime(1400, t + d + 0.5);
        const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.12, t + d + 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 2.4);
        o.connect(lp); lp.connect(g); g.connect(out); o.start(t + d); o.stop(t + d + 2.5);
      }
    }, null, 1.2);
  }
  beamHum(on) {
    if (!this.started) return;
    const ctx = this.ctx;
    if (on && !this._beam) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 92;
      const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = 138.5;
      const lp = ctx.createBiquadFilter(); lp.type = 'bandpass'; lp.frequency.value = 900; lp.Q.value = 0.8;
      const g = ctx.createGain(); g.gain.value = 0.0001; g.gain.setTargetAtTime(0.09, ctx.currentTime, 0.08);
      o.connect(lp); o2.connect(lp); lp.connect(g); g.connect(this.master); g.connect(this.revSend);
      o.start(); o2.start(); this._beam = { o, o2, g };
    } else if (!on && this._beam) {
      const b = this._beam; this._beam = null;
      b.g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.08); b.o.stop(ctx.currentTime + 0.5); b.o2.stop(ctx.currentTime + 0.5);
    }
  }

  update(dt, cam, indoor, day, flickerOn) {
    if (!this.started) return;
    const ctx = this.ctx, l = ctx.listener, t = ctx.currentTime;
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const u = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
    if (l.positionX) {
      l.positionX.setTargetAtTime(cam.position.x, t, 0.02); l.positionY.setTargetAtTime(cam.position.y, t, 0.02); l.positionZ.setTargetAtTime(cam.position.z, t, 0.02);
      l.forwardX.setTargetAtTime(f.x, t, 0.02); l.forwardY.setTargetAtTime(f.y, t, 0.02); l.forwardZ.setTargetAtTime(f.z, t, 0.02);
      l.upX.setTargetAtTime(u.x, t, 0.02); l.upY.setTargetAtTime(u.y, t, 0.02); l.upZ.setTargetAtTime(u.z, t, 0.02);
    } else { l.setPosition(cam.position.x, cam.position.y, cam.position.z); l.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z); }

    // wind gusts
    const gust = 0.5 + 0.5 * Math.sin(t * 0.21) * Math.sin(t * 0.13 + 1.3);
    const fs = this.flightSpeed || 0;
    if (fs > 0 && !this.glide) this.glide = this.sampleLoop('glide_wind', null);
    if (this.glide) this.glide.set(fs > 0 ? Math.min(0.9, 0.08 + fs * 0.009) : 0, 0.8 + Math.min(0.5, fs / 60));
    if (fs > 0) { // rushing air in flight, rising with speed
      this.windOut.g.gain.setTargetAtTime(Math.min(0.75, 0.1 + fs * 0.0075) * (0.75 + gust * 0.5), t, 0.3);
      this.windOut.bp.frequency.setTargetAtTime(this.windOut.base * (0.8 + fs / 30), t, 0.4);
    } else {
      this.windOut.g.gain.setTargetAtTime((indoor ? 0.03 : 0.16) * (0.4 + gust), t, 0.4);
      this.windOut.bp.frequency.setTargetAtTime(this.windOut.base * (0.7 + gust * 0.8), t, 0.5);
    }
    this.windIn.g.gain.setTargetAtTime((indoor ? 0.035 : 0.01) * (0.5 + gust), t, 0.4);
    for (const w of [this.facadeWind, this.skyWind]) w.g.gain.setTargetAtTime(w.gain * (0.3 + gust * 1.4), t, 0.3);
    if (this.buzz) this.buzz.g.gain.setTargetAtTime(flickerOn ? this.buzz.gain : 0.004, t, 0.01);

    // drips from the skylight into the pool, with matching ripples
    this.nextDrip -= dt;
    if (this.nextDrip <= 0 && this.world.dripPoints.length) {
      this.nextDrip = 0.6 + Math.random() * 2.2;
      const dp = this.world.dripPoints[Math.floor(Math.random() * this.world.dripPoints.length)];
      const pos = new THREE.Vector3(dp.x + (Math.random() - 0.5) * 0.6, this.water.level, dp.z + (Math.random() - 0.5) * 0.6);
      this.drip(pos);
      this.water.addRipple(pos.x, pos.z, 0.01 + Math.random() * 0.01);
    }
    // distant ambience
    this.nextAmb -= dt;
    if (this.nextAmb <= 0) {
      this.nextAmb = 5 + Math.random() * 12;
      const a = Math.random() * Math.PI * 2;
      const far = new THREE.Vector3(Math.cos(a) * 30, 6, Math.sin(a) * 30);
      const roll = Math.random();
      if (day > 0.4 && roll < 0.55) this.bird(far);
      else if (day <= 0.4 && roll < 0.35) this.owl(far);
      else if (roll < 0.85) this.metalCreak(new THREE.Vector3((Math.random() - 0.5) * 30, 5, (Math.random() - 0.5) * 20));
      else this.rumble();
    }
  }
  setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = v; }
  suspend() { if (this.ctx) this.ctx.suspend(); }
  resume() { if (this.ctx) this.ctx.resume(); }
}
