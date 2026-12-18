// Rapier (WASM) rigid-body physics for destructible blocks and their fragments.
// Static world = the building's AABB colliders + floors/roofs/pool basin + a terrain
// triangle mesh. The player is a kinematic capsule so walking shoves debris around.
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { POOL, poolFloorY, terrainHeight } from './world.js';

export const GROUP_STATIC = 0x0001, GROUP_BODY = 0x0002, GROUP_PLAYER = 0x0004;
const groups = (member, filter) => (member << 16) | filter;
export const G_STATIC = groups(GROUP_STATIC, GROUP_BODY);
export const G_BODY = groups(GROUP_BODY, GROUP_STATIC | GROUP_BODY | GROUP_PLAYER);
export const G_PLAYER = groups(GROUP_PLAYER, GROUP_BODY);

export async function initPhysics() { await RAPIER.init(); return RAPIER; }

export class Physics {
  constructor(world) {
    this.R = RAPIER;
    this.world = new RAPIER.World({ x: 0, y: -12.5, z: 0 });
    this.world.timestep = 1 / 60;
    this.events = new RAPIER.EventQueue(true);
    this.acc = 0;
    this.handles = new Map(); // collider handle -> owner record
    this.onImpact = null;
    this.buildStatic(world);
    // player capsule (kinematic): pushes debris, never pushed back
    this.player = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -50, 0));
    this.playerCol = this.world.createCollider(RAPIER.ColliderDesc.capsule(0.55, 0.3).setCollisionGroups(G_PLAYER), this.player);
  }

  fixed(desc) { return this.world.createCollider(desc.setCollisionGroups(G_STATIC).setFriction(0.9)); }
  box(min, max) {
    const hx = (max[0] - min[0]) / 2, hy = (max[1] - min[1]) / 2, hz = (max[2] - min[2]) / 2;
    if (hx <= 0 || hy <= 0 || hz <= 0) return;
    this.fixed(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(min[0] + hx, min[1] + hy, min[2] + hz));
  }

  buildStatic(world) {
    for (const c of world.colliders) {
      if (c.barrier || c.dynamic) continue; // the pool's invisible barrier only stops the player
      this.box(c.min.toArray(), c.max.toArray());
    }
    // roofs and ceilings (the render boxes don't register colliders)
    const RY = 7;
    this.box([-12.3, RY, -10.3], [12.3, RY + 0.4, -3]); this.box([-12.3, RY, 3], [12.3, RY + 0.4, 10.3]);
    this.box([-12.3, RY, -3], [-4, RY + 0.4, 3]); this.box([4, RY, -3], [12.3, RY + 0.4, 3]);
    this.box([-12, 4, -16.3], [22.3, 4.4, -10]); this.box([12, 4, -10], [22.3, 4.4, 10.3]); this.box([-22.3, 4, -10.3], [-12, 4.4, 2.3]);
    // pool basin: stepped floor following the slope, plus inner walls
    const n = 24, w = (POOL.x1 - POOL.x0) / n;
    for (let i = 0; i < n; i++) {
      const x0 = POOL.x0 + i * w, y = poolFloorY(x0 + w / 2);
      this.box([x0, y - 0.6, POOL.z0], [x0 + w, y, POOL.z1]);
    }
    this.box([POOL.x0 - 0.4, -3.2, POOL.z0 - 0.4], [POOL.x1 + 0.4, 0, POOL.z0]);
    this.box([POOL.x0 - 0.4, -3.2, POOL.z1], [POOL.x1 + 0.4, 0, POOL.z1 + 0.4]);
    this.box([POOL.x0 - 0.4, -3.2, POOL.z0], [POOL.x0, 0, POOL.z1]);
    this.box([POOL.x1, -3.2, POOL.z0], [POOL.x1 + 0.4, 0, POOL.z1]);
    // terrain inside the fence as a triangle mesh (cut away where the building slab is)
    const S = 96, N = 80, cx = 3, cz = -3, step = S / N;
    const v = new Float32Array((N + 1) * (N + 1) * 3), idx = [];
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      const x = cx - S / 2 + i * step, z = cz - S / 2 + j * step;
      const inside = x > -22.4 && x < 22.4 && z > -16.4 && z < 10.4;
      v.set([x, inside ? -0.35 : terrainHeight(x, z), z], (j * (N + 1) + i) * 3);
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    this.fixed(RAPIER.ColliderDesc.trimesh(v, new Uint32Array(idx)));
  }

  // dynamic body with one collider; returns { body, collider }
  addBody(desc, colDesc, owner, sleeping = false) {
    if (sleeping) desc.setSleeping(true);
    const body = this.world.createRigidBody(desc);
    const collider = this.world.createCollider(colDesc.setCollisionGroups(G_BODY), body);
    collider.setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS);
    collider.setContactForceEventThreshold(owner.forceThreshold || 40);
    this.handles.set(collider.handle, owner);
    return { body, collider };
  }
  remove(rec) {
    if (!rec.body) return;
    this.handles.delete(rec.collider.handle);
    this.world.removeRigidBody(rec.body);
    rec.body = null; rec.collider = null;
  }

  setPlayer(pos, h = 0.85) { this.player.setNextKinematicTranslation({ x: pos.x, y: pos.y + h, z: pos.z }); }

  step(dt) {
    this.acc = Math.min(this.acc + dt, 1 / 20);
    let n = 0;
    while (this.acc >= 1 / 60 && n < 3) {
      this.world.step(this.events);
      this.events.drainContactForceEvents((e) => {
        if (!this.onImpact) return;
        const f = e.maxForceMagnitude();
        const a = this.handles.get(e.collider1()), b = this.handles.get(e.collider2());
        const owner = a || b;
        if (owner) this.onImpact(owner, f, a && b ? (a === owner ? b : a) : null);
      });
      this.acc -= 1 / 60; n++;
    }
    return n;
  }

  // ray query against everything but the player; returns { point, normal, owner, toi } or null
  raycast(origin, dir, maxDist, excludeBodies = false) {
    const ray = new RAPIER.Ray(origin, dir);
    const filter = excludeBodies ? groups(0xffff, GROUP_STATIC) : groups(0xffff, GROUP_STATIC | GROUP_BODY);
    const hit = this.world.castRayAndGetNormal(ray, maxDist, true, undefined, filter);
    if (!hit) return null;
    const p = ray.pointAt(hit.timeOfImpact);
    return {
      point: new THREE.Vector3(p.x, p.y, p.z), normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z),
      owner: this.handles.get(hit.collider.handle) || null, toi: hit.timeOfImpact,
    };
  }
  // every dynamic owner whose collider touches a sphere
  overlapSphere(center, radius, cb) {
    const shape = new RAPIER.Ball(radius);
    this.world.intersectionsWithShape(center, { x: 0, y: 0, z: 0, w: 1 }, shape, (col) => {
      const o = this.handles.get(col.handle);
      if (o) cb(o);
      return true;
    }, undefined, groups(0xffff, GROUP_BODY));
  }
  boxFree(center, half, rot) {
    let free = true;
    this.world.intersectionsWithShape(center, rot, new RAPIER.Cuboid(half.x * 0.96, half.y * 0.96, half.z * 0.96), () => { free = false; return false; }, undefined, groups(0xffff, GROUP_BODY | GROUP_PLAYER));
    return free;
  }
}
