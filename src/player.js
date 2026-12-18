// First-person controller: pointer-lock mouse look with smoothing, WASD/sprint/jump,
// gravity, capsule-vs-AABB collision with step-up, head bob, and touch controls.
import * as THREE from 'three';
import { terrainHeight } from './world.js';

const RADIUS = 0.32, HEIGHT = 1.72, EYE = 1.62, STEP = 0.38;

export class Player {
  constructor(camera, dom, world) {
    this.camera = camera; this.dom = dom; this.world = world;
    this.pos = new THREE.Vector3(-8.5, 0, -13.2);
    this.vel = new THREE.Vector3();
    this.yaw = -Math.PI * 0.5 - 0.35; this.pitch = 0;
    this.tYaw = this.yaw; this.tPitch = this.pitch;
    this.keys = {};
    this.onGround = false;
    this.bob = 0; this.bobAmt = 0;
    this.stepDist = 0;
    this.distance = 0;
    this.enabled = false;
    this.locked = false;
    this.wake = 0; // 0..1 wake-up animation progress
    this.landKick = 0;
    this.touch = { move: new THREE.Vector2(), lookId: null, moveId: null, sprint: false, jump: false };
    this.onStep = null; this.onLand = null;
    this.sensitivity = 0.0022;
    // third-person: over-the-shoulder spring arm (V toggles first person)
    this.third = true;
    this.camDist = 1.2;
    this.pivot = null;

    addEventListener('keydown', (e) => { this.keys[e.code] = true; });
    addEventListener('keyup', (e) => { this.keys[e.code] = false; });
    addEventListener('blur', () => { this.keys = {}; });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked || !this.enabled) return;
      this.tYaw -= e.movementX * this.sensitivity;
      this.tPitch -= e.movementY * this.sensitivity;
      this.tPitch = THREE.MathUtils.clamp(this.tPitch, -1.5, 1.5);
    });
  }

  // ---- touch: left half = move stick, right half = look
  bindTouch(stickEl, knobEl) {
    const el = this.dom;
    const start = new Map();
    el.addEventListener('touchstart', (e) => {
      for (const t of e.changedTouches) {
        if (t.clientX < innerWidth * 0.45 && this.touch.moveId === null) {
          this.touch.moveId = t.identifier; start.set(t.identifier, [t.clientX, t.clientY]);
          stickEl.style.left = t.clientX - 60 + 'px'; stickEl.style.top = t.clientY - 60 + 'px'; stickEl.classList.add('on');
        } else if (this.touch.lookId === null) {
          this.touch.lookId = t.identifier; start.set(t.identifier, [t.clientX, t.clientY]);
        }
      }
      e.preventDefault();
    }, { passive: false });
    el.addEventListener('touchmove', (e) => {
      for (const t of e.changedTouches) {
        const s = start.get(t.identifier); if (!s) continue;
        if (t.identifier === this.touch.moveId) {
          const dx = t.clientX - s[0], dy = t.clientY - s[1];
          const l = Math.min(1, Math.hypot(dx, dy) / 55);
          const a = Math.atan2(dy, dx);
          this.touch.move.set(Math.cos(a) * l, Math.sin(a) * l);
          knobEl.style.transform = `translate(${Math.cos(a) * l * 40}px, ${Math.sin(a) * l * 40}px)`;
        } else if (t.identifier === this.touch.lookId) {
          this.tYaw -= (t.clientX - s[0]) * 0.006; this.tPitch -= (t.clientY - s[1]) * 0.006;
          this.tPitch = THREE.MathUtils.clamp(this.tPitch, -1.5, 1.5);
          s[0] = t.clientX; s[1] = t.clientY;
        }
      }
      e.preventDefault();
    }, { passive: false });
    const end = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.touch.moveId) { this.touch.moveId = null; this.touch.move.set(0, 0); knobEl.style.transform = ''; stickEl.classList.remove('on'); }
        if (t.identifier === this.touch.lookId) this.touch.lookId = null;
        start.delete(t.identifier);
      }
    };
    el.addEventListener('touchend', end); el.addEventListener('touchcancel', end);
  }

  groundAt(x, z, feetY) {
    let g = terrainHeight(x, z);
    const inside = x > -22.2 && x < 22.2 && z > -16.2 && z < 10.2;
    if (inside) g = Math.max(g, -10);
    for (const c of this.world.colliders) {
      if (x + RADIUS * 0.6 < c.min.x || x - RADIUS * 0.6 > c.max.x || z + RADIUS * 0.6 < c.min.z || z - RADIUS * 0.6 > c.max.z) continue;
      if (c.max.y <= feetY + STEP && c.max.y > g) g = c.max.y;
    }
    return g;
  }

  collide(p) {
    // resolve horizontal penetration against every box that overlaps the body's vertical span
    for (let iter = 0; iter < 3; iter++) {
      let pushed = false;
      for (const c of this.world.colliders) {
        if (c.max.y <= p.y + STEP || c.min.y >= p.y + HEIGHT) continue;
        const cx = THREE.MathUtils.clamp(p.x, c.min.x, c.max.x);
        const cz = THREE.MathUtils.clamp(p.z, c.min.z, c.max.z);
        let dx = p.x - cx, dz = p.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= RADIUS * RADIUS) continue;
        if (d2 < 1e-8) {
          // centre inside box: push out along the shallowest axis
          const ox = Math.min(p.x - c.min.x, c.max.x - p.x), oz = Math.min(p.z - c.min.z, c.max.z - p.z);
          if (ox < oz) p.x = (p.x - c.min.x < c.max.x - p.x) ? c.min.x - RADIUS : c.max.x + RADIUS;
          else p.z = (p.z - c.min.z < c.max.z - p.z) ? c.min.z - RADIUS : c.max.z + RADIUS;
        } else {
          const d = Math.sqrt(d2), k = (RADIUS - d) / d;
          p.x += dx * k; p.z += dz * k;
          const n = new THREE.Vector2(dx / d, dz / d);
          const vn = this.vel.x * n.x + this.vel.z * n.y;
          if (vn < 0) { this.vel.x -= n.x * vn; this.vel.z -= n.y * vn; }
        }
        pushed = true;
      }
      if (!pushed) break;
    }
    // vertical cylinders: tree trunks and live bodies (golems, heavy debris)
    for (let iter = 0; iter < 2; iter++) {
      for (const c of this.world.circles) {
        if (c.y1 <= p.y + STEP || c.y0 >= p.y + HEIGHT) continue;
        const dx = p.x - c.x, dz = p.z - c.z, rr = RADIUS + c.r, d2 = dx * dx + dz * dz;
        if (d2 >= rr * rr) continue;
        const d = Math.sqrt(d2) || 1e-4, nx = d2 > 1e-8 ? dx / d : 1, nz = d2 > 1e-8 ? dz / d : 0, pen = rr - d;
        // momentum split by mass: a 80 kg body shoves light debris, a 900 kg golem barely moves
        const w = c.mass ? c.mass / (c.mass + 80) : 1;
        p.x += nx * pen * w; p.z += nz * pen * w;
        if (c.mass && c.push) c.push(-nx * pen * (1 - w), -nz * pen * (1 - w));
        const vn = this.vel.x * nx + this.vel.z * nz;
        if (vn < 0) { this.vel.x -= nx * vn * w; this.vel.z -= nz * vn * w; }
      }
    }
    // ceiling
    for (const c of this.world.colliders) {
      if (p.x < c.min.x || p.x > c.max.x || p.z < c.min.z || p.z > c.max.z) continue;
      if (c.min.y > p.y + 0.5 && c.min.y < p.y + HEIGHT && this.vel.y > 0) { this.vel.y = 0; p.y = c.min.y - HEIGHT; }
    }
    // soft world boundary (fence ring)
    const dx = p.x - 3, dz = p.z + 3, d = Math.hypot(dx, dz);
    if (d > 39.3) { p.x = 3 + dx / d * 39.3; p.z = -3 + dz / d * 39.3; }
  }

  update(dt, input) {
    const k = this.keys;
    // wake-up: lying on the floor, slowly getting up
    if (this.wake < 1) this.wake = Math.min(1, this.wake + dt / 4.5);
    const wk = THREE.MathUtils.smootherstep(this.wake, 0, 1);

    const sm = 1 - Math.exp(-dt * 28);
    this.yaw += (this.tYaw - this.yaw) * sm;
    this.pitch += (this.tPitch - this.pitch) * sm;

    let mx = 0, mz = 0;
    if (this.enabled && wk > 0.85) {
      if (k.KeyW || k.ArrowUp) mz += 1;
      if (k.KeyS || k.ArrowDown) mz -= 1;
      if (k.KeyA || k.ArrowLeft) mx -= 1;
      if (k.KeyD || k.ArrowRight) mx += 1;
      mx += this.touch.move.x; mz -= this.touch.move.y;
    }
    const len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }
    const sprint = (k.ShiftLeft || k.ShiftRight || this.touch.sprint) && mz > 0;
    this.sprinting = sprint && len > 0.1;
    const speed = sprint ? 5.6 : 2.9;
    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const wish = fwd.multiplyScalar(mz).add(right.multiplyScalar(mx)).multiplyScalar(speed);
    const accel = this.onGround ? 12 : 2.5;
    this.vel.x += (wish.x - this.vel.x) * Math.min(1, accel * dt);
    this.vel.z += (wish.z - this.vel.z) * Math.min(1, accel * dt);

    if (this.enabled && (k.Space || this.touch.jump) && this.onGround && wk > 0.95) {
      this.vel.y = 4.6; this.onGround = false; this.touch.jump = false;
    }
    this.vel.y -= 14.5 * dt;

    // integrate in substeps for stable collision
    const sub = Math.max(1, Math.ceil(Math.hypot(this.vel.x, this.vel.z) * dt / 0.12));
    const p = this.pos;
    const wasGround = this.onGround;
    const vyBefore = this.vel.y;
    for (let i = 0; i < sub; i++) {
      const h = dt / sub;
      const ox = p.x, oz = p.z;
      p.x += this.vel.x * h; p.z += this.vel.z * h;
      this.collide(p);
      p.y += this.vel.y * h;
      const g = this.groundAt(p.x, p.z, p.y);
      if (p.y <= g) {
        if (g - p.y < STEP + 0.05 || this.vel.y < 0) { p.y = g; this.vel.y = Math.max(0, this.vel.y); this.onGround = true; }
      } else if (p.y - g > 0.06 && this.vel.y <= 0) {
        // snap down small steps while walking, otherwise fall
        if (this.onGround && p.y - g < STEP) p.y = g; else this.onGround = false;
      }
      const moved = Math.hypot(p.x - ox, p.z - oz);
      this.distance += moved;
      if (this.onGround) this.stepDist += moved;
    }
    if (!wasGround && this.onGround && vyBefore < -3) { this.landKick = Math.min(0.12, -vyBefore * 0.015); this.onLand && this.onLand(-vyBefore); }

    // footsteps + head bob
    const hs = Math.hypot(this.vel.x, this.vel.z);
    const stride = sprint ? 0.85 : 0.68;
    // in third person the character's own foot contacts trigger the footsteps
    if (this.stepDist > stride) { this.stepDist = 0; if (!this.third) this.onStep && this.onStep(p, sprint); }
    this.bobAmt += ((this.onGround ? Math.min(hs / 5, 1) : 0) - this.bobAmt) * Math.min(1, dt * 8);
    this.bob += dt * hs * (sprint ? 2.3 : 2.6);
    this.landKick *= Math.exp(-dt * 7);

    if (this.third) { this.thirdCamera(dt, wk); return; }
    // camera
    const bobY = Math.abs(Math.sin(this.bob * Math.PI / 2 * 1.0)) * 0.05 * this.bobAmt;
    const bobX = Math.sin(this.bob * Math.PI / 2) * 0.03 * this.bobAmt;
    const eye = THREE.MathUtils.lerp(0.22, EYE, wk);
    const c = this.camera;
    c.position.set(p.x + Math.cos(this.yaw) * bobX, p.y + eye + bobY - this.landKick, p.z - Math.sin(this.yaw) * bobX);
    const roll = (1 - wk) * 0.9 + Math.sin(this.bob * Math.PI / 2) * 0.006 * this.bobAmt - mx * 0.012;
    c.rotation.set(this.pitch + (1 - wk) * 0.5, this.yaw, roll, 'YXZ');
  }

  // over-the-shoulder camera. The arm is cast from the pivot (just above her head) to the
  // shoulder offset, then backwards; any hit shortens it at once, recovery is eased.
  thirdCamera(dt, wk) {
    const p = this.pos;
    if (!this.pivot) this.pivot = p.clone().add(new THREE.Vector3(0, 1.0, 0));
    const pv = this.pivot;
    pv.x = p.x; pv.z = p.z;
    const ty = p.y + THREE.MathUtils.lerp(0.55, 1.0, wk) - this.landKick * 0.5;
    pv.y += (ty - pv.y) * (1 - Math.exp(-dt * 10));
    if (Math.abs(ty - pv.y) > 1.2) pv.y = ty;
    this.pitch = THREE.MathUtils.clamp(this.pitch, -1.25, 1.1);
    this.tPitch = THREE.MathUtils.clamp(this.tPitch, -1.25, 1.1);
    const cp = Math.cos(this.pitch);
    const f = new THREE.Vector3(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const sh = this.rayLen(pv, right, 0.42);
    const o = pv.clone().addScaledVector(right, sh);
    const want = this.camOverride || THREE.MathUtils.lerp(1.5, 2.45, wk) * (1 - 0.18 * Math.max(0, -Math.sin(this.pitch)));
    const back = f.clone().negate();
    const hit = this.rayLen(o, back, want);
    if (hit < this.camDist) this.camDist = hit;
    else this.camDist += (hit - this.camDist) * (1 - Math.exp(-dt * 3.5));
    const c = this.camera;
    c.position.copy(o).addScaledVector(back, this.camDist);
    const gy = this.groundAt(c.position.x, c.position.z, c.position.y + 0.3);
    if (c.position.y < gy + 0.15) c.position.y = gy + 0.15;
    c.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    if (this.debugCam) { c.position.copy(this.debugCam.pos); c.lookAt(this.debugCam.target); }
    this.camNear = !this.debugCam && this.camDist < 0.45;
  }
  // distance along a ray before the camera (radius 0.18) would touch a collider
  rayLen(o, d, max) {
    const pad = 0.18;
    let t = max;
    for (const c of this.world.colliders) {
      if (c.barrier) continue;
      let t0 = 0, t1 = t + pad, ok = true;
      for (const ax of ['x', 'y', 'z']) {
        const lo = c.min[ax] - pad, hi = c.max[ax] + pad, oa = o[ax], da = d[ax];
        if (Math.abs(da) < 1e-6) { if (oa < lo || oa > hi) { ok = false; break; } continue; }
        let a = (lo - oa) / da, b = (hi - oa) / da;
        if (a > b) { const tmp = a; a = b; b = tmp; }
        t0 = Math.max(t0, a); t1 = Math.min(t1, b);
        if (t0 > t1) { ok = false; break; }
      }
      if (ok && t0 > 0.02) t = Math.min(t, t0);
    }
    for (const c of this.world.circles || []) {
      const ox = o.x - c.x, oz = o.z - c.z, r = c.r + pad;
      const a = d.x * d.x + d.z * d.z; if (a < 1e-6) continue;
      const b = ox * d.x + oz * d.z, cc = ox * ox + oz * oz - r * r;
      const disc = b * b - a * cc; if (disc < 0 || cc < 0) continue;
      const tt = (-b - Math.sqrt(disc)) / a;
      if (tt > 0 && tt < t) { const y = o.y + d.y * tt; if (y > c.y0 && y < c.y1) t = tt; }
    }
    return Math.max(0.05, t);
  }

  lookDir() { return new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion); }
}
