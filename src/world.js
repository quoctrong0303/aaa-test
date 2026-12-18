// The abandoned aquatic centre: architecture, props, colliders and interactables.
// Static geometry is merged per material/layer bucket to keep draw calls low.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { worldUV, APERTURES, SKY_OPENINGS, syncApertures } from './materials.js';

export const LAYER_POOL = 1;   // seen by main + refraction cameras
export const LAYER_FX = 2;     // grass, dust, particles: main camera only
export const LAYER_FAR = 3;    // distant forest: main camera only (not in the pool mirror)

export const POOL = { x0: -8, x1: 8, z0: -4, z1: 4, level: -0.45 };
// open ground kept clear of trees (destructible block arenas)
export const CLEARINGS = [[18, 24, 6.5], [-7, 21, 4], [4, 26, 3.5]];
export const poolFloorY = (x) => THREE.MathUtils.lerp(-2.4, -1.25, THREE.MathUtils.smoothstep(x, -2, 4));

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

export function terrainHeight(x, z) {
  const d = Math.hypot(x - 5, z + 3);
  const h = Math.sin(x * 0.045) * Math.cos(z * 0.05) * 3 + Math.sin(x * 0.11 + z * 0.07) * 1.2 + 2;
  return -0.02 + THREE.MathUtils.smoothstep(d, 34, 80) * h * 2.2;
}

export class World {
  constructor(scene, M, T, q) {
    this.scene = scene; this.M = M; this.T = T; this.q = q;
    this.buckets = new Map();
    this.colliders = [];
    // vertical cylinders (tree trunks, golems are handled live): { x, z, r, y0, y1, top, crown }
    this.circles = [];
    this.interactables = [];
    this.doors = [];
    this.collectibles = [];
    this.dripPoints = [];
    this.flickers = [];
    this.windowCells = [];
    this.root = new THREE.Group();
    scene.add(this.root);
    this.r = rng(1234);
    this.build();
  }

  // ---------- low level helpers ----------
  bucket(mat, layerPool = false, opts = {}) {
    const key = mat.uuid + (layerPool ? ':p' : '') + (opts.noShadow ? ':ns' : '');
    if (!this.buckets.has(key)) this.buckets.set(key, { mat, layerPool, geos: [], noShadow: !!opts.noShadow });
    return this.buckets.get(key);
  }
  add(geo, mat, matrix, { uv = 0, pool = false, noShadow = false } = {}) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (uv) worldUV(g, uv, matrix);
    g.applyMatrix4(matrix);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    this.bucket(mat, pool, { noShadow }).geos.push(g);
  }
  // axis-aligned box by min/max
  box(min, max, mat, { collide = true, uv = 2, pool = false } = {}) {
    const sx = max[0] - min[0], sy = max[1] - min[1], sz = max[2] - min[2];
    const g = new THREE.BoxGeometry(sx, sy, sz);
    const m = new THREE.Matrix4().makeTranslation((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
    this.add(g, mat, m, { uv, pool });
    if (collide) this.colliders.push({ min: new THREE.Vector3(...min), max: new THREE.Vector3(...max) });
  }
  // transformed primitive
  prim(geo, mat, pos, rot = [0, 0, 0], scl = [1, 1, 1], opts = {}) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...scl));
    this.add(geo, mat, m, Object.assign({ uv: 1 }, opts));
    if (!geo.boundingBox) geo.computeBoundingBox();
    // world-space bounds of every prim, used by the collision audit (window.__eclipse.world.primBoxes)
    (this.primBoxes || (this.primBoxes = [])).push({ box: geo.boundingBox.clone().applyMatrix4(m) });
    return m;
  }
  // Solid prim: the oriented box is cut into n slices along its longest local axis and each
  // slice's world AABB becomes a collider, so leaning / tilted shapes block (and ramp) tightly.
  solid(geo, mat, pos, rot = [0, 0, 0], scl = [1, 1, 1], opts = {}, n = 4) {
    const m = this.prim(geo, mat, pos, rot, scl, opts);
    this.solidFrom(geo, m, n);
    return m;
  }
  solidFrom(geo, m, n = 4) {
    if (!geo.boundingBox) geo.computeBoundingBox();
    const b = geo.boundingBox, size = b.getSize(new THREE.Vector3());
    const ax = size.x >= size.y && size.x >= size.z ? 'x' : size.y >= size.z ? 'y' : 'z';
    const v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const lo = b.min.clone(), hi = b.max.clone();
      lo[ax] = b.min[ax] + size[ax] * i / n; hi[ax] = b.min[ax] + size[ax] * (i + 1) / n;
      const mn = new THREE.Vector3(1e9, 1e9, 1e9), mx = new THREE.Vector3(-1e9, -1e9, -1e9);
      for (let c = 0; c < 8; c++) {
        v.set(c & 1 ? hi.x : lo.x, c & 2 ? hi.y : lo.y, c & 4 ? hi.z : lo.z).applyMatrix4(m);
        mn.min(v); mx.max(v);
      }
      // a slab thinner than 6 cm still blocks a 0.32 m capsule: give it a minimum thickness
      for (const k of ['x', 'z']) if (mx[k] - mn[k] < 0.06) { const c = (mx[k] + mn[k]) / 2; mn[k] = c - 0.03; mx[k] = c + 0.03; }
      this.colliders.push({ min: mn, max: mx });
    }
  }
  collider(min, max, barrier = false) { this.colliders.push({ min: new THREE.Vector3(...min), max: new THREE.Vector3(...max), barrier }); }

  // Wall along X (fixed z) or Z (fixed x), split around openings {a,b,y0,y1}
  wall(axis, fixed, from, to, y0, y1, th, mat, openings = [], uv = 2) {
    if (mat === this.M.plaster) uv = 3.6;
    const seg = (a, b, ya, yb) => {
      if (b - a < 1e-3 || yb - ya < 1e-3) return;
      if (axis === 'x') this.box([a, ya, fixed - th / 2], [b, yb, fixed + th / 2], mat, { uv });
      else this.box([fixed - th / 2, ya, a], [fixed + th / 2, yb, b], mat, { uv });
    };
    let cur = from;
    for (const o of openings.sort((p, q) => p.a - q.a)) {
      seg(cur, o.a, y0, y1);
      seg(o.a, o.b, y0, o.y0);
      seg(o.a, o.b, o.y1, y1);
      cur = o.b;
    }
    seg(cur, to, y0, y1);
  }

  finalize() {
    for (const b of this.buckets.values()) {
      const geo = mergeGeometries(b.geos, false);
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, b.mat);
      mesh.castShadow = !b.noShadow; mesh.receiveShadow = true;
      if (b.layerPool) { mesh.layers.set(0); mesh.layers.enable(LAYER_POOL); }
      mesh.matrixAutoUpdate = false;
      this.root.add(mesh);
    }
    this.buckets.clear();
  }

  // ---------- construction ----------
  build() {
    const M = this.M, r = this.r;
    const TH = 0.3;

    // ===== Floors & roofs =====
    // Pool hall deck around pool hole
    this.box([-12, -0.3, -10], [12, 0, POOL.z0 - 0.35], M.deckTile, { uv: 2.4 });
    this.box([-12, -0.3, POOL.z1 + 0.35], [12, 0, 10], M.deckTile, { uv: 2.4 });
    this.box([-12, -0.3, POOL.z0 - 0.35], [POOL.x0 - 0.35, 0, POOL.z1 + 0.35], M.deckTile, { uv: 2.4 });
    this.box([POOL.x1 + 0.35, -0.3, POOL.z0 - 0.35], [12, 0, POOL.z1 + 0.35], M.deckTile, { uv: 2.4 });
    // Coping stones
    const cop = M.concrete;
    this.box([POOL.x0 - 0.35, -0.3, POOL.z0 - 0.35], [POOL.x1 + 0.35, 0.05, POOL.z0], cop, { uv: 1 });
    this.box([POOL.x0 - 0.35, -0.3, POOL.z1], [POOL.x1 + 0.35, 0.05, POOL.z1 + 0.35], cop, { uv: 1 });
    this.box([POOL.x0 - 0.35, -0.3, POOL.z0], [POOL.x0, 0.05, POOL.z1], cop, { uv: 1 });
    this.box([POOL.x1, -0.3, POOL.z0], [POOL.x1 + 0.35, 0.05, POOL.z1], cop, { uv: 1 });
    this.buildPool();

    // Other rooms floors
    this.box([-12, -0.3, -16], [22, 0, -10], M.floorTile, { uv: 2.4 });      // lobby
    this.box([12, -0.3, -10], [22, 0, 10], M.floorTile, { uv: 2.4 });        // locker + office
    this.box([-22, -0.3, -10], [-12, 0, 2], M.concreteFloor, { uv: 3 });     // mechanical

    // Roofs / ceilings
    // pool hall roof with skylight hole x[-4,4] z[-3,3]
    const RY = 7;
    this.box([-12.3, RY, -10.3], [12.3, RY + 0.4, -3], M.ceiling, { uv: 3, collide: false });
    this.box([-12.3, RY, 3], [12.3, RY + 0.4, 10.3], M.ceiling, { uv: 3, collide: false });
    this.box([-12.3, RY, -3], [-4, RY + 0.4, 3], M.ceiling, { uv: 3, collide: false });
    this.box([4, RY, -3], [12.3, RY + 0.4, 3], M.ceiling, { uv: 3, collide: false });
    // roof beams
    for (const bx of [-9, -5, 5, 9]) this.box([bx - 0.25, RY - 0.7, -10], [bx + 0.25, RY, 10], M.concrete, { uv: 2, collide: false });
    this.box([-4.15, RY - 0.35, -3.15], [4.15, RY, -2.85], M.concrete, { uv: 2, collide: false });
    this.box([-4.15, RY - 0.35, 2.85], [4.15, RY, 3.15], M.concrete, { uv: 2, collide: false });
    // low rooms
    this.box([-12, 4, -16.3], [22.3, 4.4, -10], M.ceiling, { uv: 3, collide: false });
    this.box([12, 4, -10], [22.3, 4.4, 10.3], M.ceiling, { uv: 3, collide: false });
    this.box([-22.3, 4, -10.3], [-12, 4.4, 2.3], M.ceiling, { uv: 3, collide: false });

    // ===== Walls =====
    const C = M.concrete, P = M.plaster;
    // Pool hall north (shared with lobby): double door at x[-7,-4.6]
    this.wall('x', -10, -12.15, 12.15, 0, 4, TH, C, [{ a: -7, b: -4.6, y0: 0, y1: 2.5 }]);
    this.wall('x', -10, -12.15, 12.15, 4, 7.4, TH, C, []);
    // Pool hall west (to mechanical) door at z[-5,-3.8]; high clerestory band
    this.wall('z', -12, -10, 10, 0, 7.4, TH, C, [{ a: -5.2, b: -4.0, y0: 0, y1: 2.2 }]);
    // Pool hall east: locker door z[-6,-4.8], office door z[5,6.2]
    this.wall('z', 12, -10, 10, 0, 7.4, TH, C, [{ a: -6.2, b: -5.0, y0: 0, y1: 2.2 }, { a: 5.0, b: 6.2, y0: 0, y1: 2.2 }]);
    // Pool hall south facade: glazed curtain wall
    this.buildFacade();

    // Lobby: north wall with 3 windows, west wall entrance, east wall
    this.wall('x', -16, -12.15, 22.15, 0, 4.4, TH, P, [
      { a: -2, b: 1, y0: 1.2, y1: 3 }, { a: 5, b: 8, y0: 1.2, y1: 3 }, { a: 15, b: 18, y0: 1.2, y1: 3 }]);
    this.wall('z', -12, -16, -10, 0, 4.4, TH, P, [{ a: -14.4, b: -11.8, y0: 0, y1: 2.6 }]);
    this.wall('z', 22, -16, -10, 0, 4.4, TH, P, []);
    // Locker / office block
    this.wall('x', -10, 12.15, 22.15, 0, 4.4, TH, P, [{ a: 14, b: 15.4, y0: 0, y1: 2.2 }]); // overlaps lobby south side (doorway)
    this.wall('x', 0, 12.15, 22, 0, 4, 0.2, P, [{ a: 19.5, b: 20.7, y0: 0, y1: 2.2 }]); // locker/office divider
    this.wall('z', 22, -10, 10, 0, 4.4, TH, P, [{ a: 2, b: 8, y0: 1, y1: 3 }]);  // east, office windows
    this.wall('x', 10, 12, 22.15, 0, 4.4, TH, P, []);
    // Mechanical room
    this.wall('x', -10, -22.15, -12, 0, 4.4, TH, C, []);
    this.wall('x', 2, -22.15, -12, 0, 4.4, TH, C, []);
    this.wall('z', -22, -10, 2, 0, 4.4, TH, C, [{ a: -3, b: -1.2, y0: 0, y1: 2.4 }]); // rear service door (blocked by debris)
    this.collider([-22.5, 0, -3], [-21.6, 3, -1.2]);

    // Lobby wall where corridor meets pool hall north: lobby south wall already = pool hall north (x[-12,12])
    // Window glazing for lobby north + office east (dirty glass, partly broken)
    for (const [a, b] of [[-2, 1], [5, 8], [15, 18]]) this.glassPane('x', -16, a, b, 1.2, 3, M.dirtyGlass, true);
    this.glassPane('z', 22, 2, 8, 1, 3, M.dirtyGlass, true, 3);
    APERTURES.push({
      c: new THREE.Vector3(22, 2, 5), u: new THREE.Vector3(0, 0, 3), v: new THREE.Vector3(0, 1, 0),
      grid: new THREE.Vector2(3, 1), min: new THREE.Vector3(12, -0.5, 0), max: new THREE.Vector3(22, 4, 10),
    });

    this.buildSkylight();
    // openings to the sky for the indoor IBL form factor: the three sun apertures (pool facade,
    // office windows, skylight; frames + grime pass ~70 %), lobby windows and the entrance
    for (const ap of APERTURES) SKY_OPENINGS.push({ c: ap.c.clone(), u: ap.u.clone(), v: ap.v.clone(), t: 0.7 });
    for (const [a, b] of [[-2, 1], [5, 8], [15, 18]]) SKY_OPENINGS.push({ c: new THREE.Vector3((a + b) / 2, 2.1, -16), u: new THREE.Vector3((b - a) / 2, 0, 0), v: new THREE.Vector3(0, 0.9, 0), t: 0.55 });
    SKY_OPENINGS.push({ c: new THREE.Vector3(-12, 1.3, -13.1), u: new THREE.Vector3(0, 0, 1.3), v: new THREE.Vector3(0, 1.3, 0), t: 0.9 });
    syncApertures();

    // Columns in pool hall
    for (let x = -12; x <= 12; x += 6) {
      for (const z of [-9.75, 9.75]) this.box([x - 0.3, 0, z - 0.3], [x + 0.3, 7, z + 0.3], C, { uv: 2 });
    }

    // ===== Props =====
    this.props();
    this.finalize();
  }

  buildPool() {
    const M = this.M;
    // Sloped pool bottom
    const nx = 48, nz = 16;
    const g = new THREE.PlaneGeometry(POOL.x1 - POOL.x0, POOL.z1 - POOL.z0, nx, nz);
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, poolFloorY(p.getX(i)));
    g.computeVertexNormals();
    this.add(g, M.poolTile, new THREE.Matrix4(), { uv: 1, pool: true });
    // lane stripes
    const stripe = new THREE.MeshStandardMaterial({ color: 0x1d2b33, roughness: 0.3 });
    this.stripeMat = stripe;
    for (const z of [-2, 0, 2]) {
      const sg = new THREE.PlaneGeometry(POOL.x1 - POOL.x0 - 2, 0.25, 40, 1);
      sg.rotateX(-Math.PI / 2);
      const sp = sg.attributes.position;
      for (let i = 0; i < sp.count; i++) sp.setY(i, poolFloorY(sp.getX(i)) + 0.006);
      sg.computeVertexNormals();
      this.add(sg, stripe, new THREE.Matrix4().makeTranslation(0, 0, z), { pool: true, noShadow: true });
    }
    // walls
    const T = M.poolTile, y0 = -2.6, y1 = 0.0;
    this.box([POOL.x0 - 0.35, y0, POOL.z0 - 0.35], [POOL.x1 + 0.35, y1 - 0.3, POOL.z0], T, { uv: 1, pool: true, collide: false });
    this.box([POOL.x0 - 0.35, y0, POOL.z1], [POOL.x1 + 0.35, y1 - 0.3, POOL.z1 + 0.35], T, { uv: 1, pool: true, collide: false });
    this.box([POOL.x0 - 0.35, y0, POOL.z0], [POOL.x0, y1 - 0.3, POOL.z1], T, { uv: 1, pool: true, collide: false });
    this.box([POOL.x1, y0, POOL.z0], [POOL.x1 + 0.35, y1 - 0.3, POOL.z1], T, { uv: 1, pool: true, collide: false });
    // inner tile faces of the coping (visible above waterline)
    for (const [a, b] of [[[POOL.x0, -0.3, POOL.z0 - 0.02], [POOL.x1, 0.0, POOL.z0]], [[POOL.x0, -0.3, POOL.z1], [POOL.x1, 0.0, POOL.z1 + 0.02]],
      [[POOL.x0 - 0.02, -0.3, POOL.z0], [POOL.x0, 0.0, POOL.z1]], [[POOL.x1, -0.3, POOL.z0], [POOL.x1 + 0.02, 0.0, POOL.z1]]]) {
      this.box(a, b, T, { uv: 1, pool: true, collide: false });
    }
    // Barrier colliders so the player can't fall into the deep water
    const bh = 1.2;
    this.collider([POOL.x0 - 0.1, 0, POOL.z0 - 0.1], [POOL.x1 + 0.1, bh, POOL.z0 + 0.05], true);
    this.collider([POOL.x0 - 0.1, 0, POOL.z1 - 0.05], [POOL.x1 + 0.1, bh, POOL.z1 + 0.1], true);
    this.collider([POOL.x0 - 0.1, 0, POOL.z0], [POOL.x0 + 0.05, bh, POOL.z1], true);
    this.collider([POOL.x1 - 0.05, 0, POOL.z0], [POOL.x1 + 0.1, bh, POOL.z1], true);
    // Stanchions + sagging rope with warning flags
    const post = new THREE.CylinderGeometry(0.03, 0.035, 0.95, 8);
    const base = new THREE.CylinderGeometry(0.14, 0.16, 0.05, 16);
    const pts = [];
    const ring = [];
    for (let x = POOL.x0; x <= POOL.x1 + 0.01; x += 2) ring.push([x, POOL.z0 - 0.55]);
    for (let z = POOL.z0 + 2; z <= POOL.z1 + 0.01; z += 2) ring.push([POOL.x1 + 0.55, z]);
    for (let x = POOL.x1 - 2; x >= POOL.x0 - 0.01; x -= 2) ring.push([x, POOL.z1 + 0.55]);
    for (let z = POOL.z1 - 2; z >= POOL.z0 + 1.99; z -= 2) ring.push([POOL.x0 - 0.55, z]);
    ring.forEach(([x, z], i) => {
      if (i === 9) return; // one stanchion knocked over
      this.prim(post, this.M.chrome, [x, 0.5, z]);
      this.prim(base, this.M.darkMetal, [x, 0.03, z]);
      pts.push(new THREE.Vector3(x, 0.92, z));
    });
    this.prim(post, this.M.chrome, [ring[9][0] + 0.3, 0.06, ring[9][1] + 0.4], [Math.PI / 2, 0, 0.6]);
    const ropeMat = new THREE.MeshStandardMaterial({ color: 0x7a1d17, roughness: 0.8 });
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      if (a.distanceTo(b) > 4.5) continue;
      const mid = a.clone().lerp(b, 0.5); mid.y -= 0.22;
      const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
      this.add(new THREE.TubeGeometry(curve, 12, 0.012, 5), ropeMat, new THREE.Matrix4(), { noShadow: true });
    }
    // Ladders at shallow and deep ends
    const ladder = (x, z, dir) => {
      for (const off of [-0.25, 0.25]) {
        const c = new THREE.CatmullRomCurve3([
          new THREE.Vector3(x + dir * 0.45, 0.0, z + off), new THREE.Vector3(x + dir * 0.45, 0.85, z + off),
          new THREE.Vector3(x + dir * 0.05, 0.95, z + off), new THREE.Vector3(x - dir * 0.15, 0.4, z + off), new THREE.Vector3(x - dir * 0.15, -1.6, z + off)]);
        this.add(new THREE.TubeGeometry(c, 24, 0.022, 8), this.M.chrome, new THREE.Matrix4(), { pool: true });
      }
      for (let y = -1.4; y < -0.1; y += 0.35) this.prim(new THREE.BoxGeometry(0.06, 0.03, 0.5), this.M.chrome, [x - dir * 0.15, y, z], [0, 0, 0], [1, 1, 1], { pool: true });
    };
    ladder(POOL.x0 + 0.15, -2.4, 1);  // x-ish deep end left
    ladder(POOL.x1 - 0.15, 2.4, -1);
    // Starting blocks at deep end (x0)
    for (let i = 0; i < 4; i++) {
      const z = -3 + i * 2;
      this.prim(new THREE.BoxGeometry(0.5, 0.06, 0.5), this.M.plastic, [POOL.x0 - 0.15, 0.72, z], [0, 0, -0.12]);
      this.solid(new THREE.BoxGeometry(0.35, 0.7, 0.35), this.M.paintMetal, [POOL.x0 - 0.25, 0.35, z], [0, 0, 0], [1, 1, 1], { uv: 1 }, 1);
    }
    // Sunken debris on pool floor
    const chair = new THREE.BoxGeometry(0.45, 0.04, 0.45);
    this.prim(chair, this.M.plastic, [-4, poolFloorY(-4) + 0.25, 1.2], [0.4, 0.6, 1.2], [1, 1, 1], { pool: true });
    this.prim(new THREE.BoxGeometry(1.2, 0.08, 0.6), this.M.concrete, [-6, poolFloorY(-6) + 0.05, -2.3], [0, 0.4, 0.05], [1, 1, 1], { pool: true });
    this.prim(new THREE.DodecahedronGeometry(0.25), this.M.concrete, [-1.5, poolFloorY(-1.5) + 0.12, -1], [0.3, 0.2, 0], [1, 0.6, 1], { pool: true });
  }

  // Large glazed south facade with mullion grid matching the volumetric aperture
  buildFacade() {
    const M = this.M, r = this.r;
    const z = 10, x0 = -11, x1 = 11, y0 = 1, y1 = 6, nx = 11, ny = 3;
    const cw = (x1 - x0) / nx, ch = (y1 - y0) / ny;
    const breach = 9; // cell index with collapsed sill → walkable opening
    // solid wall parts
    this.box([-12.15, 0, z - 0.15], [x0, 7.4, z + 0.15], M.concrete);
    this.box([x1, 0, z - 0.15], [12.15, 7.4, z + 0.15], M.concrete);
    this.box([x0, y1, z - 0.15], [x1, 7.4, z + 0.15], M.concrete, { collide: false });
    for (let i = 0; i < nx; i++) {
      const a = x0 + i * cw, b = a + cw;
      if (i === breach) continue;
      this.box([a, 0, z - 0.2], [b, y0, z + 0.2], M.concrete);
    }
    // rubble pile at breach
    const bx = x0 + breach * cw;
    for (let k = 0; k < 14; k++) {
      const s = 0.15 + r() * 0.35;
      this.solid(new THREE.DodecahedronGeometry(s, 0), M.concrete, [bx + r() * cw, s * 0.4, z - 0.8 + r() * 1.8], [r() * 3, r() * 3, r() * 3], [1, 0.6, 1.2], {}, 1);
    }
    // window colliders
    this.collider([x0, 0, z - 0.2], [bx, 7, z + 0.2]);
    this.collider([bx + cw, 0, z - 0.2], [x1, 7, z + 0.2]);
    this.collider([bx, y0 + ch, z - 0.2], [bx + cw, 7, z + 0.2]);
    // mullions (rusted steel) – widths match shader grid (4% each side of the cell edge)
    const mw = cw * 0.08, mh = ch * 0.08;
    for (let i = 0; i <= nx; i++) {
      const x = x0 + i * cw;
      this.box([x - mw / 2, y0, z - 0.08], [x + mw / 2, y1, z + 0.08], M.rust, { collide: false, uv: 1 });
    }
    for (let j = 0; j <= ny; j++) {
      const y = y0 + j * ch;
      for (let i = 0; i < nx; i++) {
        if (j === 0 && i === breach) continue;
        const a = x0 + i * cw;
        this.box([a, y - mh / 2, z - 0.08], [a + cw, y + mh / 2, z + 0.08], M.rust, { collide: false, uv: 1 });
      }
    }
    // glass panes: intact / dirty / broken shards / missing
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if (i === breach && j === 0) continue;
      const a = x0 + i * cw, b = a + cw, ya = y0 + j * ch, yb = ya + ch;
      const t = r();
      const cx = (a + b) / 2, cy = (ya + yb) / 2;
      if (t < 0.35) this.prim(new THREE.PlaneGeometry(cw - mw, ch - mh), M.glass, [cx, cy, z], [0, 0, 0], [1, 1, 1], { noShadow: true, uv: 0 });
      else if (t < 0.6) this.prim(new THREE.PlaneGeometry(cw - mw, ch - mh), M.dirtyGlass, [cx, cy, z], [0, 0, 0], [1, 1, 1], { noShadow: true, uv: 0 });
      else if (t < 0.85) this.shards(a + mw / 2, b - mw / 2, ya + mh / 2, yb - mh / 2, z);
      this.windowCells.push({ x: cx, y: cy, broken: t >= 0.6 });
    }
    APERTURES.push({
      c: new THREE.Vector3(0, (y0 + y1) / 2, z), u: new THREE.Vector3((x1 - x0) / 2, 0, 0), v: new THREE.Vector3(0, (y1 - y0) / 2, 0),
      grid: new THREE.Vector2(nx, ny), min: new THREE.Vector3(-12, -3, -10), max: new THREE.Vector3(12, 7, 10),
    });
  }

  // jagged glass remaining in a broken frame
  shards(a, b, ya, yb, z) {
    const r = this.r;
    const pos = [];
    const edge = Math.floor(r() * 4);
    const N = 3 + Math.floor(r() * 3);
    for (let k = 0; k < N; k++) {
      let p1, p2, p3;
      const t0 = k / N, t1 = (k + 1) / N, tm = (t0 + t1) / 2;
      const depth = 0.15 + r() * 0.5;
      if (edge === 0) { p1 = [a + (b - a) * t0, ya]; p2 = [a + (b - a) * t1, ya]; p3 = [a + (b - a) * tm, ya + (yb - ya) * depth]; }
      else if (edge === 1) { p1 = [a + (b - a) * t0, yb]; p2 = [a + (b - a) * t1, yb]; p3 = [a + (b - a) * tm, yb - (yb - ya) * depth]; }
      else if (edge === 2) { p1 = [a, ya + (yb - ya) * t0]; p2 = [a, ya + (yb - ya) * t1]; p3 = [a + (b - a) * depth, ya + (yb - ya) * tm]; }
      else { p1 = [b, ya + (yb - ya) * t0]; p2 = [b, ya + (yb - ya) * t1]; p3 = [b - (b - a) * depth, ya + (yb - ya) * tm]; }
      pos.push(p1[0], p1[1], z, p2[0], p2[1], z, p3[0], p3[1], z);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    this.add(g, this.M.glass, new THREE.Matrix4(), { noShadow: true });
  }

  glassPane(axis, fixed, a, b, y0, y1, mat, mullion = true, n = 1) {
    const w = (b - a) / n;
    for (let i = 0; i < n; i++) {
      const c = a + w * (i + 0.5), cy = (y0 + y1) / 2;
      const broken = this.r() < 0.4;
      const g = new THREE.PlaneGeometry(w - 0.1, y1 - y0 - 0.1);
      if (axis === 'x') {
        if (broken) this.shardsAxis('x', fixed, a + w * i, a + w * (i + 1), y0, y1);
        else this.prim(g, mat, [c, cy, fixed], [0, 0, 0], [1, 1, 1], { noShadow: true, uv: 0 });
        this.box([a + w * i - 0.04, y0, fixed - 0.06], [a + w * i + 0.04, y1, fixed + 0.06], this.M.rust, { collide: false, uv: 1 });
      } else {
        if (broken) this.shardsAxis('z', fixed, a + w * i, a + w * (i + 1), y0, y1);
        else this.prim(g, mat, [fixed, cy, c], [0, Math.PI / 2, 0], [1, 1, 1], { noShadow: true, uv: 0 });
        this.box([fixed - 0.06, y0, a + w * i - 0.04], [fixed + 0.06, y1, a + w * i + 0.04], this.M.rust, { collide: false, uv: 1 });
      }
    }
    if (axis === 'x') this.box([a, y0 - 0.05, fixed - 0.2], [b, y0, fixed + 0.2], this.M.concrete, { collide: false, uv: 1 });
    else this.box([fixed - 0.2, y0 - 0.05, a], [fixed + 0.2, y0, b], this.M.concrete, { collide: false, uv: 1 });
  }
  shardsAxis(axis, fixed, a, b, y0, y1) {
    if (axis === 'x') { this.shards(a, b, y0, y1, fixed); return; }
    const before = this.bucket(this.M.glass, false, { noShadow: true }).geos.length;
    this.shards(a, b, y0, y1, 0);
    const g = this.bucket(this.M.glass, false, { noShadow: true }).geos[before];
    g.applyMatrix4(new THREE.Matrix4().makeRotationY(-Math.PI / 2));
    // after rotation x->z mapping: shift to fixed x
    g.applyMatrix4(new THREE.Matrix4().makeTranslation(fixed, 0, 0));
  }

  buildSkylight() {
    const M = this.M, r = this.r;
    const y = 7.2;
    const x0 = -4, x1 = 4, z0 = -3, z1 = 3, nx = 4, nz = 3;
    const cw = (x1 - x0) / nx, cd = (z1 - z0) / nz;
    const mw = cw * 0.08, md = cd * 0.08;
    for (let i = 0; i <= nx; i++) { const x = x0 + i * cw; this.box([x - mw / 2, y - 0.1, z0], [x + mw / 2, y + 0.1, z1], M.rust, { collide: false, uv: 1 }); }
    for (let j = 0; j <= nz; j++) { const z = z0 + j * cd; this.box([x0, y - 0.1, z - md / 2], [x1, y + 0.1, z + md / 2], M.rust, { collide: false, uv: 1 }); }
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const t = r();
      if (t < 0.45) this.prim(new THREE.PlaneGeometry(cw - mw, cd - md), M.dirtyGlass, [x0 + (i + 0.5) * cw, y, z0 + (j + 0.5) * cd], [-Math.PI / 2, 0, 0], [1, 1, 1], { noShadow: true, uv: 0 });
      else this.dripPoints.push(new THREE.Vector3(x0 + (i + 0.3 + r() * 0.4) * cw, y, z0 + (j + 0.3 + r() * 0.4) * cd));
    }
    APERTURES.push({
      c: new THREE.Vector3(0, y, 0), u: new THREE.Vector3((x1 - x0) / 2, 0, 0), v: new THREE.Vector3(0, 0, (z1 - z0) / 2),
      grid: new THREE.Vector2(nx, nz), min: new THREE.Vector3(-12, -3, -10), max: new THREE.Vector3(12, 7.1, 10),
    });
  }

  // ========== Props ==========
  props() {
    const M = this.M, r = this.r;
    const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
    const cyl = (rt, rb, h, s = 12) => new THREE.CylinderGeometry(rt, rb, h, s);

    // --- Pool hall benches along north wall
    const bench = (x, z, ry, toppled = false) => {
      const g = new THREE.Group();
      const parts = [];
      for (let k = 0; k < 3; k++) parts.push([B(2, 0.04, 0.12), M.wood, [0, 0.45, -0.15 + k * 0.15]]);
      for (const sx of [-0.85, 0.85]) { parts.push([B(0.05, 0.45, 0.05), M.darkMetal, [sx, 0.22, -0.15]]); parts.push([B(0.05, 0.45, 0.05), M.darkMetal, [sx, 0.22, 0.15]]); }
      const base = new THREE.Matrix4().compose(new THREE.Vector3(x, toppled ? 0.25 : 0, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(toppled ? Math.PI / 2 : 0, ry, 0, 'YXZ')), new THREE.Vector3(1, 1, 1));
      for (const [geo, mat, p] of parts) this.add(geo, mat, base.clone().multiply(new THREE.Matrix4().makeTranslation(...p)), { uv: 1 });
      if (!toppled) this.collider([x - 1, 0, z - 0.25], [x + 1, 0.5, z + 0.25]);
    };
    bench(-9, -8.6, 0); bench(-3, -8.6, 0); bench(3, -8.6, 0, true); bench(8.5, -8.6, 0);

    // --- Lifeguard chair (east side of pool)
    {
      const x = 0, z = 5.6;
      const legs = [[-0.4, -0.35], [0.4, -0.35], [-0.4, 0.35], [0.4, 0.35]];
      for (const [lx, lz] of legs) this.prim(cyl(0.03, 0.03, 1.9, 8), M.chrome, [x + lx, 0.95, z + lz], [lz > 0 ? 0.12 : -0.05, 0, 0]);
      this.prim(B(0.9, 0.06, 0.6), M.wood, [x, 1.72, z + 0.05]);
      this.prim(B(0.9, 0.5, 0.05), M.wood, [x, 2.0, z + 0.38], [-0.15, 0, 0]);
      for (let k = 0; k < 5; k++) this.prim(B(0.8, 0.03, 0.08), M.chrome, [x, 0.3 + k * 0.32, z - 0.37]);
      this.collider([x - 0.5, 0, z - 0.45], [x + 0.5, 2.2, z + 0.45]);
    }
    // --- planter with a young tree in the NE corner of the hall is created in nature.js (tree positions exported)
    this.planter = new THREE.Vector3(9.5, 0, 7.8);
    this.prim(B(2.2, 0.6, 2.2), M.concrete, [9.5, 0.3, 7.8], [0, 0, 0], [1, 1, 1], { uv: 1 });
    this.collider([8.4, 0, 6.7], [10.6, 0.6, 8.9]);

    // --- Fallen ceiling slabs and concrete debris
    const chunk = new THREE.DodecahedronGeometry(1, 0);
    const scatter = (cx, cz, rad, n, maxS = 0.25, mat = M.concrete) => {
      for (let k = 0; k < n; k++) {
        const a = r() * Math.PI * 2, d = Math.sqrt(r()) * rad, s = 0.04 + r() * r() * maxS;
        const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
        if (x > POOL.x0 - 0.6 && x < POOL.x1 + 0.6 && z > POOL.z0 - 0.6 && z < POOL.z1 + 0.6) continue;
        this.prim(chunk, mat, [x, s * 0.35, z], [r() * 3, r() * 3, r() * 3], [s, s * 0.6, s * (0.7 + r() * 0.6)]);
      }
    };
    scatter(6, 6, 3, 30); scatter(-9, 6, 2.5, 20); scatter(-6, -12.5, 3, 25); scatter(18, -13, 3, 20);
    scatter(-17, -4, 4, 30); scatter(17, 5, 3, 15); scatter(10, -6, 1.5, 12);
    // fallen ceiling panels
    for (const [x, z, ry, rz] of [[-8, -13.5, 0.3, 0.08], [-4.5, -12, 1.2, -0.05], [16, 6, 0.7, 0.04], [19, -6, 2.2, 0.06]]) {
      this.prim(B(1.2, 0.03, 0.6), M.paper, [x, 0.06, z], [0, ry, rz]);
    }
    // broken concrete slab leaning in the hall
    this.prim(B(2.2, 0.18, 1.1), M.concrete, [-10.6, 0.7, 2.5], [0, 0.3, 0.75], [1, 1, 1], { uv: 1 });
    this.collider([-11.6, 0, 1.6], [-9.6, 1.3, 3.4]);

    // --- Lobby: reception desk, toppled vending machine, chairs, notice board
    this.prim(B(4, 1.1, 0.7), M.wood, [6, 0.55, -14.6], [0, 0, 0], [1, 1, 1], { uv: 1 });
    this.prim(B(4.2, 0.06, 0.9), M.concrete, [6, 1.13, -14.6], [0, 0, 0], [1, 1, 1], { uv: 1 });
    this.prim(B(0.7, 1.1, 1.8), M.wood, [3.65, 0.55, -15.0], [0, 0, 0], [1, 1, 1], { uv: 1 });
    this.collider([3.3, 0, -15.95], [8.1, 1.15, -14.2]);
    // vending machine on its side
    this.prim(B(0.9, 1.9, 0.8), M.paintMetal, [11.2, 0.4, -11.1], [Math.PI / 2 - 0.08, 0, 0.4], [1, 1, 1], { uv: 1 });
    this.prim(B(0.7, 1.4, 0.02), M.dirtyGlass, [11.05, 0.82, -11.25], [Math.PI / 2 - 0.08, 0, 0.4], [1, 1, 1], { noShadow: true, uv: 0 });
    this.collider([10.4, 0, -12.2], [12.0, 0.85, -10.15]);
    // plastic chairs
    const chair = (x, z, ry, fallen) => {
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x, fallen ? 0.24 : 0, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(fallen ? -Math.PI / 2 : 0, ry, 0, 'YXZ')), new THREE.Vector3(1, 1, 1));
      const parts = [[B(0.45, 0.04, 0.42), M.plastic, [0, 0.45, 0]], [B(0.45, 0.42, 0.04), M.plastic, [0, 0.68, -0.2]]];
      for (const [lx, lz] of [[-0.2, -0.18], [0.2, -0.18], [-0.2, 0.18], [0.2, 0.18]]) parts.push([cyl(0.012, 0.012, 0.45, 6), M.chrome, [lx, 0.22, lz]]);
      for (const [g, mat, p] of parts) this.add(g, mat, m.clone().multiply(new THREE.Matrix4().makeTranslation(...p)), { uv: 1 });
    };
    chair(-2, -14.8, 0.2); chair(-1.3, -14.9, -0.1); chair(-0.4, -14.6, 0.5, true); chair(1.4, -12.3, 2.4, true);
    chair(14.5, -3, 1.4); chair(16.8, 4, 2.1, true);
    // notice board
    this.prim(B(2, 1.2, 0.04), M.wood, [-6, 1.8, -15.8], [0, 0, 0], [1, 1, 1], { uv: 1 });
    for (let k = 0; k < 7; k++) this.prim(B(0.21 + r() * 0.1, 0.3, 0.005), M.paper, [-6.8 + r() * 1.6, 1.4 + r() * 0.8, -15.77], [0, 0, (r() - 0.5) * 0.4]);
    // exit sign (emissive) over entrance
    const exitMat = new THREE.MeshStandardMaterial({ color: 0x0a2010, emissive: 0x2cff6a, emissiveIntensity: 0.9 });
    this.prim(B(0.05, 0.22, 0.5), exitMat, [-11.8, 2.9, -13.1], [0, 0, 0], [1, 1, 1], { noShadow: true });
    this.exitSignPos = new THREE.Vector3(-11.5, 2.8, -13.1);

    // --- Locker room: two rows of lockers, benches
    const lockerRow = (x0, z, n, facing, openIdx) => {
      for (let i = 0; i < n; i++) {
        const x = x0 + i * 0.42;
        const open = openIdx.includes(i);
        // body (back + sides + top) as a slightly hollow box
        this.prim(B(0.4, 1.85, 0.03), M.paintMetal, [x, 0.95, z - facing * 0.24], [0, 0, 0], [1, 1, 1], { uv: 1 });
        this.prim(B(0.02, 1.85, 0.5), M.paintMetal, [x - 0.2, 0.95, z], [0, 0, 0], [1, 1, 1], { uv: 1 });
        this.prim(B(0.4, 0.02, 0.5), M.paintMetal, [x, 1.87, z], [0, 0, 0], [1, 1, 1], { uv: 1 });
        this.prim(B(0.4, 0.02, 0.5), M.paintMetal, [x, 1.2, z], [0, 0, 0], [1, 1, 1], { uv: 1 });
        this.prim(B(0.4, 0.1, 0.5), M.darkMetal, [x, 0.05, z]);
        const dm = new THREE.Matrix4().compose(new THREE.Vector3(x - 0.19, 0.95, z + facing * 0.25), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, open ? facing * 1.9 : r() * 0.06, 0)), new THREE.Vector3(1, 1, 1));
        this.add(B(0.38, 1.75, 0.02), M.paintMetal, dm.clone().multiply(new THREE.Matrix4().makeTranslation(0.19, 0, 0)), { uv: 1 });
        for (let s = 0; s < 4; s++) this.add(B(0.2, 0.012, 0.005), M.darkMetal, dm.clone().multiply(new THREE.Matrix4().makeTranslation(0.19, 0.6 + s * 0.04, facing * 0.012)), {});
      }
      this.prim(B(0.02, 1.85, 0.5), M.paintMetal, [x0 + n * 0.42 - 0.2, 0.95, z], [0, 0, 0], [1, 1, 1], { uv: 1 });
      this.collider([x0 - 0.22, 0, z - 0.26], [x0 + n * 0.42 - 0.2, 1.9, z + 0.26]);
    };
    lockerRow(13.2, -9.5, 20, 1, [3, 11]);
    lockerRow(13.2, -1.6, 18, -1, [6, 7, 15]);
    this.lockerPhotoPos = new THREE.Vector3(13.2 + 11 * 0.42, 1.25, -9.48);
    for (const z of [-6.8, -4.2]) {
      this.prim(B(5, 0.05, 0.35), M.wood, [17, 0.45, z], [0, 0, 0], [1, 1, 1], { uv: 1 });
      for (const x of [15, 19]) this.prim(B(0.06, 0.45, 0.3), M.darkMetal, [x, 0.22, z]);
      this.collider([14.5, 0, z - 0.2], [19.5, 0.5, z + 0.2]);
    }
    // shower stalls tiles on east wall of locker room
    this.box([21.8, 0, -9.8], [21.85, 2.4, -2.5], M.poolTile, { collide: false, uv: 1 });
    for (let k = 0; k < 4; k++) this.prim(cyl(0.02, 0.02, 0.4, 8), M.chrome, [21.6, 2.1, -9 + k * 1.8], [0, 0, Math.PI / 2]);

    // --- Office: desk, chair, filing cabinets, shelves
    this.prim(B(1.8, 0.05, 0.8), M.wood, [17.5, 0.76, 6.5], [0, 0.1, 0], [1, 1, 1], { uv: 1 });
    for (const [lx, lz] of [[-0.85, -0.35], [0.85, -0.35], [-0.85, 0.35], [0.85, 0.35]]) this.prim(B(0.05, 0.74, 0.05), M.darkMetal, [17.5 + lx, 0.37, 6.5 + lz], [0, 0.1, 0]);
    this.prim(B(0.5, 0.6, 0.7), M.paintMetal, [18.1, 0.42, 6.55], [0, 0.1, 0], [1, 1, 1], { uv: 1 });
    this.collider([16.5, 0, 6.0], [18.5, 0.8, 7.0]);
    this.officeDeskTop = new THREE.Vector3(17.2, 0.79, 6.45);
    // papers on desk + floor
    for (let k = 0; k < 14; k++) this.prim(B(0.21, 0.002, 0.3), M.paper, [16 + r() * 4, 0.004 + (k % 5) * 0.001, 4.5 + r() * 4], [0, r() * 3, 0], [1, 1, 1], { noShadow: true });
    for (let k = 0; k < 3; k++) this.prim(B(0.21, 0.002, 0.3), M.paper, [17.6 + r() * 0.5, 0.79, 6.3 + r() * 0.3], [0, r() * 3, 0]);
    // filing cabinets
    for (let k = 0; k < 3; k++) {
      this.prim(B(0.5, 1.3, 0.6), M.paintMetal, [12.6, 0.65, 2.0 + k * 0.55], [0, 0, 0], [1, 1, 1], { uv: 1 });
      for (let d = 0; d < 4; d++) this.prim(B(0.01, 0.03, 0.15), M.chrome, [12.86, 0.3 + d * 0.3, 2.0 + k * 0.55]);
    }
    this.prim(B(0.5, 0.25, 0.55), M.paintMetal, [13.1, 0.6, 3.4], [0, 0, 0], [1, 1, 1], { uv: 1 }); // drawer pulled out
    this.collider([12.3, 0, 1.7], [12.9, 1.3, 3.35]);
    // shelves
    for (let s = 0; s < 4; s++) this.prim(B(1.6, 0.03, 0.35), M.wood, [19.5, 0.4 + s * 0.45, 9.75], [0, 0, s === 2 ? 0.15 : 0], [1, 1, 1], { uv: 1 });
    for (const x of [18.7, 20.3]) this.prim(B(0.03, 1.8, 0.35), M.wood, [x, 0.9, 9.75], [0, 0, 0], [1, 1, 1], { uv: 1 });
    for (let k = 0; k < 10; k++) this.prim(B(0.05, 0.25, 0.2), new THREE.MeshStandardMaterial({ color: [0x4a2f22, 0x2a3a4a, 0x55503a][k % 3], roughness: 0.85 }), [18.8 + k * 0.12, 0.55 + (k % 2) * 0.45, 9.75], [0, 0, (r() - 0.5) * 0.4]);
    this.collider([18.6, 0, 9.5], [20.4, 1.8, 10]);

    // --- Mechanical room: boilers, pump, pipes, valves, electrical panel
    for (const [x, z] of [[-19.5, -7.5], [-19.5, -3.8]]) {
      this.prim(cyl(1.1, 1.1, 3.0, 24), M.rust, [x, 1.6, z], [0, 0, 0], [1, 1, 1], { uv: 1 });
      this.prim(new THREE.SphereGeometry(1.1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), M.rust, [x, 3.1, z], [0, 0, 0], [1, 0.35, 1], { uv: 1 });
      for (const lx of [-0.7, 0.7]) this.prim(B(0.15, 0.1, 1.6), M.darkMetal, [x + lx, 0.05, z]);
      this.collider([x - 1.1, 0, z - 1.1], [x + 1.1, 3.5, z + 1.1]);
      this.prim(cyl(0.12, 0.12, 1.2, 12), M.rust, [x + 1.6, 3.3, z], [0, 0, Math.PI / 2], [1, 1, 1], { uv: 1 });
    }
    // pump block
    this.prim(B(1.4, 0.9, 0.9), M.paintMetal, [-15.5, 0.45, -8.5], [0, 0, 0], [1, 1, 1], { uv: 1 });
    this.prim(cyl(0.35, 0.35, 0.9, 20), M.paintMetal, [-16.5, 0.6, -8.5], [0, 0, Math.PI / 2], [1, 1, 1], { uv: 1 });
    this.collider([-17, 0, -9], [-14.8, 1, -8]);
    this.pumpTop = new THREE.Vector3(-15.4, 0.92, -8.5);
    // pipe runs
    const pipeRun = (pts, rad, mat = M.rust) => {
      for (let i = 0; i < pts.length - 1; i++) {
        const a = new THREE.Vector3(...pts[i]), b = new THREE.Vector3(...pts[i + 1]);
        const len = a.distanceTo(b), mid = a.clone().lerp(b, 0.5);
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
        this.add(cyl(rad, rad, len, 12), mat, new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1)), { uv: 0.5 });
        if (i > 0) this.prim(new THREE.SphereGeometry(rad * 1.15, 12, 8), mat, pts[i]);
        // flanges
        for (let f = 1; f < len / 2; f++) {
          const pf = a.clone().lerp(b, f / Math.floor(len / 2 + 1));
          this.add(cyl(rad * 1.35, rad * 1.35, 0.05, 12), mat, new THREE.Matrix4().compose(pf, q, new THREE.Vector3(1, 1, 1)), { uv: 0.5 });
        }
      }
    };
    pipeRun([[-18.4, 3.3, -7.5], [-12.6, 3.3, -7.5], [-12.6, 3.3, 1.2]], 0.12);
    pipeRun([[-18.4, 3.3, -3.8], [-14, 3.3, -3.8], [-14, 0.7, -3.8], [-14, 0.7, -8.0]], 0.1);
    pipeRun([[-21.7, 0.4, 1.5], [-21.7, 3.7, 1.5], [-12.2, 3.7, 1.5]], 0.07, M.paintMetal);
    pipeRun([[-21.7, 0.4, -9.5], [-21.7, 3.6, -9.5], [-21.7, 3.6, 1.2]], 0.08);
    // lobby ceiling pipes
    pipeRun([[-12, 3.6, -15.5], [21.8, 3.6, -15.5]], 0.09, M.paintMetal);
    pipeRun([[-12, 3.75, -15.2], [21.8, 3.75, -15.2]], 0.06);
    // pool hall high conduit
    pipeRun([[-11.7, 6.2, -9.7], [11.7, 6.2, -9.7]], 0.1);
    // valve wheels
    for (const [x, y, z] of [[-14, 1.4, -3.8], [-12.6, 2.4, -2]]) {
      this.prim(new THREE.TorusGeometry(0.18, 0.02, 6, 16), M.rust, [x + 0.15, y, z], [0, Math.PI / 2, 0]);
    }
    // electrical panel
    this.solid(B(0.9, 1.3, 0.25), M.paintMetal, [-16, 1.6, 1.75], [0, 0, 0], [1, 1, 1], { uv: 1 }, 1);
    this.solid(B(0.85, 1.25, 0.03), M.paintMetal, [-15.2, 1.6, 1.3], [0, -1.1, 0], [1, 1, 1], { uv: 1 }, 3);
    // pallets & drums
    for (let k = 0; k < 3; k++) {
      this.prim(cyl(0.3, 0.3, 0.9, 16), M.rust, [-21 + k * 0.65, 0.45, -0.3 + (k % 2) * 0.3], [0, 0, 0], [1, 1, 1], { uv: 1 });
    }
    this.solid(cyl(0.3, 0.3, 0.9, 16), M.rust, [-17.5, 0.3, 0.6], [Math.PI / 2, 0, 0.4], [1, 1, 1], { uv: 1 }, 3);
    this.collider([-21.4, 0, -0.7], [-19.3, 0.9, 0.4]);

    // --- Dead fluorescent fixtures (some hanging), one flickering in locker room
    const fixture = (x, y, z, hang = 0, len = 1.25) => {
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y - hang * 0.4, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, hang)), new THREE.Vector3(1, 1, 1));
      this.add(B(len, 0.08, 0.22), M.paintMetal, m, { uv: 1 });
      this.add(B(len - 0.05, 0.01, 0.18), M.paper, m.clone().multiply(new THREE.Matrix4().makeTranslation(0, -0.045, 0)), { noShadow: true });
    };
    for (let x = -9; x <= 19; x += 4) fixture(x, 3.95, -13, x === 3 ? 0.6 : 0);
    for (let x = -20; x <= -14; x += 3) fixture(x, 3.95, -2);
    fixture(16, 3.95, 5); fixture(17, 3.95, -7, 0.3);
    {
      const fx = new THREE.Mesh(B(1.2, 0.03, 0.16), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xdff4ff, emissiveIntensity: 0 }));
      fx.position.set(17, 3.9, -3.4);
      this.root.add(fx);
      this.add(B(1.25, 0.08, 0.22), M.paintMetal, new THREE.Matrix4().makeTranslation(17, 3.96, -3.4), { uv: 1 });
      const pl = new THREE.PointLight(0xdff0ff, 0, 9, 2);
      pl.position.set(17, 3.6, -3.4);
      this.root.add(pl);
      this.flickers.push({ mesh: fx, light: pl, pos: pl.position.clone() });
    }

    // --- Doors (interactive, hinged)
    this.makeDoor(new THREE.Vector3(12, 0, -6.2), 'z', 1.2, 0, 'Locker room door');
    this.makeDoor(new THREE.Vector3(12, 0, 5.0), 'z', 1.2, 0.35, 'Office door');
    this.makeDoor(new THREE.Vector3(-12, 0, -5.2), 'z', 1.2, 0, 'Plant room door');
    this.makeDoor(new THREE.Vector3(14, 0, -10), 'x', 1.4, 0.2, 'Corridor door');
    this.makeDoor(new THREE.Vector3(20.7, 0, 0), 'x', -1.2, 0, 'Office side door');
    // pool hall double door frame (open, one leaf off its hinges lying on floor)
    this.prim(B(1.1, 0.05, 2.2), M.wood, [-5.4, 0.03, -11.2], [0, 0.25, 0], [1, 1, 1], { uv: 1 });
    // door frames
    const frame = (axis, fixed, a, b, h) => {
      if (axis === 'x') { this.box([a - 0.05, 0, fixed - 0.18], [a, h, fixed + 0.18], M.darkMetal, { collide: false, uv: 1 }); this.box([b, 0, fixed - 0.18], [b + 0.05, h, fixed + 0.18], M.darkMetal, { collide: false, uv: 1 }); this.box([a - 0.05, h, fixed - 0.18], [b + 0.05, h + 0.05, fixed + 0.18], M.darkMetal, { collide: false, uv: 1 }); }
      else { this.box([fixed - 0.18, 0, a - 0.05], [fixed + 0.18, h, a], M.darkMetal, { collide: false, uv: 1 }); this.box([fixed - 0.18, 0, b], [fixed + 0.18, h, b + 0.05], M.darkMetal, { collide: false, uv: 1 }); this.box([fixed - 0.18, h, a - 0.05], [fixed + 0.18, h + 0.05, b + 0.05], M.darkMetal, { collide: false, uv: 1 }); }
    };
    frame('x', -10, -7, -4.6, 2.5); frame('z', 12, -6.2, -5.0, 2.2); frame('z', 12, 5.0, 6.2, 2.2);
    frame('z', -12, -5.2, -4.0, 2.2); frame('x', -10, 14, 15.4, 2.2); frame('x', 0, 19.5, 20.7, 2.2);
    frame('z', -12, -14.4, -11.8, 2.6);
    // entrance: broken glass doors
    this.shardsAxis('z', -12, -14.3, -13.1, 0.1, 2.5);
    this.solid(B(0.05, 2.4, 1.15), M.dirtyGlass, [-12.6, 0.6, -12.3], [0, 0.9, 1.3], [1, 1, 1], { noShadow: true, uv: 0 }, 6);

    // --- Exterior: garden bench beyond the facade breach, old lamp posts, fence
    this.prim(B(1.8, 0.05, 0.45), M.wood, [6.5, 0.45, 17.5], [0, 0.3, 0], [1, 1, 1], { uv: 1 });
    this.solid(B(1.8, 0.4, 0.05), M.wood, [6.45, 0.7, 17.72], [0.15, 0.3, 0], [1, 1, 1], { uv: 1 }, 4);
    for (const lx of [-0.8, 0.8]) this.prim(B(0.06, 0.45, 0.4), M.darkMetal, [6.5 + lx * Math.cos(0.3), 0.22, 17.5 - lx * Math.sin(0.3)], [0, 0.3, 0]);
    this.collider([5.6, 0, 17.0], [7.4, 0.5, 18.0]);
    this.gardenBench = new THREE.Vector3(6.2, 0.48, 17.45);
    for (const [x, z, tilt] of [[-4, 16, 0], [14, 15, 0.12], [-16, -20, 0.05], [26, -12, 0]]) {
      this.prim(cyl(0.06, 0.08, 4, 10), M.darkMetal, [x, 2, z], [tilt, 0, tilt * 0.5]);
      this.prim(B(0.5, 0.15, 0.25), M.darkMetal, [x + 0.2, 4, z + tilt * 2], [0, 0, 0]);
      this.collider([x - 0.1, 0, z - 0.1], [x + 0.1, 4, z + 0.1]);
    }
    // perimeter fence (chain posts)
    for (let a = 0; a < Math.PI * 2; a += 0.08) {
      const R = 40, x = 3 + Math.cos(a) * R, z = -3 + Math.sin(a) * R;
      if (r() < 0.15) continue;
      this.prim(cyl(0.04, 0.04, 2, 6), M.rustRaw, [x, 0.9 + terrainHeight(x, z), z], [(r() - 0.5) * 0.2, 0, (r() - 0.5) * 0.2]);
    }
  }

  makeDoor(hinge, axis, width, openAmount, name) {
    const grp = new THREE.Group();
    grp.position.copy(hinge);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(width) - 0.04, 2.15, 0.05), this.M.wood);
    worldUV(panel.geometry, 1);
    const sign = Math.sign(width);
    panel.position.set(sign * (Math.abs(width) / 2), 1.08, 0);
    panel.castShadow = panel.receiveShadow = true;
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.14, 8), this.M.chrome);
    handle.rotation.z = Math.PI / 2;
    handle.position.set(sign * (Math.abs(width) - 0.12), 1.0, 0.05);
    const handle2 = handle.clone(); handle2.position.z = -0.05;
    const leaf = new THREE.Group();
    leaf.add(panel, handle, handle2);
    grp.add(leaf);
    if (axis === 'z') grp.rotation.y = -Math.PI / 2;
    this.root.add(grp);
    const col = { min: new THREE.Vector3(), max: new THREE.Vector3(), door: true };
    const door = { grp, leaf, panel, angle: openAmount * 1.6, target: openAmount * 1.6, col, name, moving: true };
    this.colliders.push(col);
    this.doors.push(door);
    this.updateDoor(door, 0);
    this.interactables.push({ mesh: panel, type: 'door', door, label: () => (door.target > 0.3 ? 'Close ' : 'Open ') + name.toLowerCase() });
  }
  updateDoor(d, dt) {
    const prev = d.angle;
    d.angle += (d.target - d.angle) * Math.min(1, dt * 3.5);
    if (Math.abs(d.angle - d.target) < 1e-3) d.angle = d.target;
    d.leaf.rotation.y = d.angle;
    d.grp.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(d.panel);
    d.col.min.copy(box.min); d.col.max.copy(box.max);
    // shrink so the player can squeeze past an ajar leaf
    d.col.min.x += 0.02; d.col.max.x -= 0.02; d.col.min.z += 0.02; d.col.max.z -= 0.02;
    return Math.abs(prev - d.angle) > 1e-4;
  }
}
