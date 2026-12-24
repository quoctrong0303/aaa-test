// Keyboard + mouse. Buffered presses so inputs made during recovery frames still land.
export class Input {
  constructor(el) {
    this.el = el; this.keys = new Set(); this.presses = []; this.now = 0; this.dx = 0; this.dy = 0; this.wheel = 0;
    this.enabled = false; this.onEscape = null; this.locked = false; this.onLockLost = null; this.lockWorks = false; this.want = false; this.lockAt = -1e9;
    addEventListener('keydown', (e) => {
      if (e.code === 'Escape') { this.onEscape?.(); return; }
      this.keys.add(e.code); // kept even while a menu, a talk or a scene has the floor: a key still held afterwards goes on working
      if (!this.enabled) return;
      if (['Space', 'Tab', 'KeyQ', 'KeyE', 'KeyR', 'KeyF', 'KeyC', 'KeyG'].includes(e.code) && !e.ctrlKey) e.preventDefault();
      if (!e.repeat) { if (this.want && !this.locked && !this.lockWorks) this.lock(); this.press(e.code); }
    });
    addEventListener('keyup', (e) => { if (e.code.startsWith('Meta')) this.keys.clear(); /* a Mac reports no release while Cmd is down */ else this.keys.delete(e.code); });
    addEventListener('blur', () => this.keys.clear());
    el.addEventListener('mousedown', (e) => {
      if (!this.enabled) return;
      if (!this.locked) { this.lock(); if (this.lockWorks) { e.preventDefault(); return; } } // the click that takes the mouse back is not a blow
      const c = ['Mouse0', 'Mouse1', 'Mouse2'][e.button]; if (c) { this.keys.add(c); this.press(c); }
      e.preventDefault();
    });
    addEventListener('mouseup', (e) => { const c = ['Mouse0', 'Mouse1', 'Mouse2'][e.button]; this.keys.delete(c); });
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('mousemove', (e) => {
      if (!this.enabled || (!this.locked && this.lockWorks)) return;
      // Some browsers emit a huge delta just after the lock; later on a fast flick is a fast flick.
      if (performance.now() - this.lockAt < 150 && Math.abs(e.movementX) + Math.abs(e.movementY) > 300) return;
      const lim = (v) => Math.max(-700, Math.min(700, v)); this.dx += lim(e.movementX); this.dy += lim(e.movementY);
    });
    el.addEventListener('wheel', (e) => { if (this.enabled) this.wheel += Math.sign(e.deltaY); }, { passive: true });
    document.addEventListener('pointerlockchange', () => {
      const was = this.locked; this.locked = document.pointerLockElement === el;
      if (this.locked) { this.lockWorks = true; this.lockAt = performance.now(); if (!this.want) document.exitPointerLock(); }
      if (was && !this.locked) this.onLockLost?.();
    });
    document.addEventListener('pointerlockerror', () => { this.lockWorks = false; }); // refused, as just after Esc: the free mouse turns the camera until a key or a click gets the lock
  }
  lock() { this.want = true; try { const p = this.el.requestPointerLock?.(); p?.catch?.(() => {}); } catch { /* unsupported: free-mouse camera still works */ } }
  unlock() { this.want = false; if (document.pointerLockElement) document.exitPointerLock(); }
  // The buffer runs on the game's clock, slowed with it: a press made while a hit holds the world still is not lost.
  step(dt) { this.now += dt * 1000; while (this.presses.length && this.now - this.presses[0].t > 700) this.presses.shift(); }
  press(code) { this.presses.push({ code, t: this.now }); if (this.presses.length > 6) this.presses.shift(); }
  // Take the newest buffered press of any of these codes made within `ms`; older ones of the same codes go with it, so mashing never queues a second blow.
  take(codes, ms = 260) {
    const p = this.presses.findLast((q) => codes.includes(q.code) && this.now - q.t <= ms); if (!p) return null;
    this.presses = this.presses.filter((q) => !codes.includes(q.code)); return p.code;
  }
  down(c) { return this.keys.has(c); }
  clear() { this.presses.length = 0; this.dx = this.dy = this.wheel = 0; }
  reset() { this.clear(); }
}
