import * as THREE from 'three';
import { clamp, damp, dampAngle, lerp, Ease, wrapPi, vnoise, smooth } from './utils.js';
const V3 = THREE.Vector3;
export class GameCamera {
  constructor(G) { this.G = G; this.cam = new THREE.PerspectiveCamera(56, 1, 0.12, 1300); this.yaw = Math.PI; this.pitch = 0.18; this.dist = 5; this.pivot = new V3(); this.look = new V3(); this.trauma = 0; this.fov = 56; this.fovK = 0; this.kt = 0; this.sp = null; this.shots = null; this.t = 0; this.v = new V3(); this.lp = new V3(); this.cur = 5; this.lockK = 0; }
  snap(yaw) { this.yaw = yaw; this.pitch = 0.16; this.pivot.copy(this.G.player.pos).y += 1.5; this.cur = 5; this.lockK = 0; this.sp = null; this.G.post.first = true; }
  kick(f, t = 0.3) { this.fovK = f; this.kt = t; }
  execute(P, T) { const side = Math.random() < 0.5 ? 1 : -1, big = T.boss; this.sp = { t: 0, d: 1.55, f: (k, c, l) => { const a = P.yaw + side * lerp(2.2, 1.5, Ease.io(k)), r = (big ? 7.4 : 3.9) * lerp(1, 0.85, k); c.set(P.pos.x + Math.sin(a) * r, P.pos.y + lerp(0.6, 1.5, k) + (big ? 0.4 : 0), P.pos.z + Math.cos(a) * r); l.copy(P.pos).lerp(T.lockPoint(this.lp), big ? 0.35 : 0.5); l.y = P.pos.y + 1.1; }, fov: 46, dof: 0.7 }; }
  ascend(P) { const y0 = P.yaw; this.sp = { t: 0, d: 5.6, f: (k, c, l) => { const t = k * 5.6; if (t < 3.2) { const a = y0 + 2.6 - t * 0.42, r = lerp(5, 8.5, smooth(0, 3, t)); c.set(P.pos.x + Math.sin(a) * r, P.pos.y + lerp(1.2, -2.4, smooth(0.4, 2.2, t)), P.pos.z + Math.cos(a) * r); l.copy(P.pos); l.y += lerp(1.2, 5.5, smooth(1, 3, t)); } else { const a = y0 + Math.PI - 0.35, r = lerp(9, 17, smooth(3.2, 4.4, t)); c.set(P.pos.x + Math.sin(a) * r, P.pos.y + lerp(3, 7.5, smooth(3.2, 4.4, t)), P.pos.z + Math.cos(a) * r); l.copy(this.G.ultCenter || P.pos); l.y = 2.5; } const g = this.G.world.height(c.x, c.z) + 0.4; if (c.y < g) c.y = g; }, fov: 64, dof: 0 }; }
  play(shots, onEnd, onSkip) { this.shots = { list: shots, i: 0, t: 0, onEnd, onSkip }; this.G.post.first = true; shots[0].on?.(); }
  skip() { const s = this.shots; if (!s) return; this.shots = null; (s.onSkip || s.onEnd)?.(); }
  update(dt, rdt) {
    const G = this.G, P = G.player, c = this.cam, F = G.post.fx, I = G.input, set = G.settings; let fov = 56, dof = 0, focus = 8; this.t += rdt; this.trauma = Math.max(G.shakeFloor || 0, this.trauma - rdt * 1.6);
    if (this.shots) {
      const s = this.shots, h = s.list[s.i]; s.t += rdt; const k = clamp(s.t / h.d), e = (h.e || Ease.io)(k); const p = typeof h.p === 'function' ? h.p(k) : h.p, l = typeof h.l === 'function' ? h.l(k) : h.l, A = (a, i) => (a.length > 3 ? lerp(a[i], a[i + 3], e) : a[i]); c.position.set(A(p, 0), A(p, 1), A(p, 2)); this.look.set(A(l, 0), A(l, 1), A(l, 2)); fov = h.fov ? lerp(h.fov[0], h.fov[1] ?? h.fov[0], e) : 50; dof = h.dof || 0; focus = h.focus || c.position.distanceTo(this.look); if (h.fade) F.fade = Math.max(k < h.fade ? 1 - k / h.fade : 0, k > 1 - h.fade ? 1 - (1 - k) / h.fade : 0); else F.fade = 0; this.fov = fov;
      if (k >= 1) { s.i++; s.t = 0; F.fade = 0; if (s.i >= s.list.length) { this.shots = null; s.onEnd?.(); } else { s.list[s.i].on?.(); G.post.first = true; } }
    } else {
      const sens = 0.0021 * set.sens; if (G.state === 'play') { this.yaw -= I.dx * sens; this.pitch = clamp(this.pitch + I.dy * sens * (set.invert ? -1 : 1), -0.55, 1.2); } const wheel = I.wheel; if (wheel) this.dist = clamp(this.dist + wheel * 0.4, 3.4, 8); I.dx = I.dy = I.wheel = 0;
      const L = G.lock, sprint = P.sprint && P.speed > 5.5; this.lockK = damp(this.lockK, L ? 1 : 0, 6, rdt); const big = L?.boss; let want = this.dist + (sprint ? 0.5 : 0);
      if (L) { L.lockPoint(this.lp); const dx = this.lp.x - P.pos.x, dz = this.lp.z - P.pos.z, d = Math.hypot(dx, dz); this.yaw = dampAngle(this.yaw, Math.atan2(dx, dz), 7, rdt); this.pitch = damp(this.pitch, big ? lerp(0.02, 0.16, clamp((d - 5) / 16)) : 0.26, 5, rdt); want = big ? lerp(8.2, 6.6, clamp((d - 6) / 16)) : 5.4; }
      this.v.copy(P.pos).y += P.act?.name === 'ascend' ? 1.5 : 1.55; this.pivot.x = damp(this.pivot.x, this.v.x, 16, dt || rdt); this.pivot.z = damp(this.pivot.z, this.v.z, 16, dt || rdt); this.pivot.y = damp(this.pivot.y, this.v.y, 9, dt || rdt);
      const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch), sh = lerp(0.42, big ? 0.9 : 0.6, this.lockK); const ox = this.pivot.x - fz * sh, oz = this.pivot.z + fx * sh, oy = this.pivot.y + 0.12; // collision along the arm
      let free = want; for (let d = 0.6; d <= want; d += 0.3) if (G.world.col.solidAt(ox - fx * cp * d, oy + sp * d, oz - fz * cp * d, 0.22) || oy + sp * d > G.world.ceiling(ox - fx * cp * d, oz - fz * cp * d)) { free = Math.max(0.7, d - 0.35); break; } this.cur = free < this.cur ? damp(this.cur, free, 24, rdt) : damp(this.cur, free, 4, rdt);
      c.position.set(ox - fx * cp * this.cur, oy + sp * this.cur, oz - fz * cp * this.cur); this.look.set(ox + fx * cp * 6, oy - sp * 6, oz + fz * cp * 6); if (this.lockK > 0.01 && L) { this.v.copy(this.lp); this.v.lerp(this.pivot, big ? 0.5 : 0.55); const dl = c.position.distanceTo(this.look); this.v.sub(c.position).setLength(dl).add(c.position); this.look.lerp(this.v, this.lockK * 0.9); }
      fov = 56 + (sprint ? 6 : 0) + (big ? 6 : 0);
      if (this.sp) { const s = this.sp; s.t += dt; const k = clamp(s.t / s.d); s.f(k, this.v, this.lp2 || (this.lp2 = new V3())); const w = smooth(0, 0.1, k) * (1 - smooth(0.88, 1, k)); if (w > 0.98 || true) { c.position.lerp(this.v, w); this.look.lerp(this.lp2, w); } const gy = G.world.height(c.position.x, c.position.z) + 0.3; if (c.position.y < gy) c.position.y = gy; fov = lerp(fov, s.fov, w); dof = (s.dof || 0) * w; focus = c.position.distanceTo(P.pos); if (k >= 1) this.sp = null; }
      this.kt -= rdt; if (this.kt > 0) fov += this.fovK; this.fov = damp(this.fov, fov, 8, rdt);
    }
    c.fov = this.fov; c.lookAt(this.look); const tr = this.trauma * this.trauma * set.shake, n = (o) => (vnoise(this.t * 22 + o, o * 3.1) - 0.5) * 2; if (tr > 0.0005) { c.rotateX(n(1) * tr * 0.045); c.rotateY(n(40) * tr * 0.045); c.rotateZ(n(80) * tr * 0.05); c.position.x += n(120) * tr * 0.1; c.position.y += n(160) * tr * 0.1; }
    c.updateProjectionMatrix(); c.updateMatrixWorld(); F.dof = damp(F.dof, dof, 8, rdt); F.focus = focus;
  }
}
