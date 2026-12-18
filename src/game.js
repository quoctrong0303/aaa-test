// Gameplay: five hidden traces (collectibles) with inspect animation, a light rigid-body
// system for kickable props (spheres vs AABBs, buoyancy in the pool), dust motes lit by
// the same aperture function as the volumetrics, and interaction raycasting.
import * as THREE from 'three';
import { U, GLSL_COMMON } from './materials.js';
import { POOL, LAYER_FX } from './world.js';

export const ITEMS = [
  {
    id: 'tape', name: 'Cassette recorder', hint: 'A voice left behind in the office',
    text: 'Voice memo, 14 March: "Pump three is screaming again. The council says the money is gone. If they shut us, the water stays in. Nobody is paying to drain it."',
  },
  {
    id: 'log', name: "Lifeguard's logbook", hint: "The lifeguard's last watch",
    text: 'Last entry: "Lane two closed. Hairline crack along the deep end, level dropping two centimetres a day. Reported. Again." The ink has run where water reached it.',
  },
  {
    id: 'photo', name: 'Polaroid photograph', hint: 'A memory kept in a locker',
    text: 'Staff photo, summer. Seven people squinting into the sun on the pool deck. On the back, in biro: "Same time next year?"',
  },
  {
    id: 'key', name: 'Brass valve key', hint: 'Down among the machines',
    text: 'The tag reads MAIN DRAIN · DO NOT OPEN WITHOUT SUPERVISOR. No one came back to open it. That is why the pool is still full.',
  },
  {
    id: 'medal', name: 'Bronze medal', hint: 'Somewhere under open sky',
    text: 'Junior gala, third place. Left face-up on the garden bench, it has been watching the sky ever since the doors were chained.',
  },
];

function photoTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, '#c9b28a'); gr.addColorStop(0.55, '#a8a78f'); gr.addColorStop(0.56, '#6f9ea0'); gr.addColorStop(1, '#4f7b7d');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 7; i++) {
    const x = 14 + i * 15, h = 34 + (i * 37 % 9);
    g.fillStyle = `rgba(${60 + i * 9},${45 + i * 5},${38},0.85)`;
    g.beginPath(); g.ellipse(x, 70 - h * 0.62, 5, 6, 0, 0, 7); g.fill();
    g.fillRect(x - 6, 70 - h * 0.5, 12, h * 0.5);
  }
  const v = g.createRadialGradient(64, 64, 20, 64, 64, 90); v.addColorStop(0, 'rgba(255,240,210,0)'); v.addColorStop(1, 'rgba(120,90,60,0.55)');
  g.fillStyle = v; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function glintTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,250,235,1)'); r.addColorStop(0.15, 'rgba(255,240,210,0.5)'); r.addColorStop(1, 'rgba(255,230,200,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  g.strokeStyle = 'rgba(255,245,225,0.7)'; g.lineWidth = 1.2;
  g.beginPath(); g.moveTo(32, 4); g.lineTo(32, 60); g.moveTo(4, 32); g.lineTo(60, 32); g.stroke();
  return new THREE.CanvasTexture(c);
}

export class Game {
  constructor(scene, world, M, water, audio) {
    this.scene = scene; this.world = world; this.M = M; this.water = water; this.audio = audio;
    this.found = new Set();
    this.items = [];
    this.props = [];
    this.inspecting = null;
    this.ray = new THREE.Raycaster();
    this.ray.far = 2.7;
    this.time = 0;
    this.buildItems();
    this.buildProps();
  }

  buildItems() {
    const M = this.M, w = this.world;
    const glintTex = glintTexture();
    const mk = (id, group, pos, rotY = 0) => {
      group.position.copy(pos); group.rotation.y = rotY;
      group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      const glint = new THREE.Sprite(new THREE.SpriteMaterial({ map: glintTex, color: 0xfff1d6, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }));
      glint.scale.setScalar(0.22);
      glint.position.set(0, 0.08, 0);
      glint.layers.set(LAYER_FX);
      group.add(glint);
      // invisible hit volume makes small objects easy to target
      const hit = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), new THREE.MeshBasicMaterial({ visible: false }));
      group.add(hit);
      this.scene.add(group);
      const def = ITEMS.find((i) => i.id === id);
      const item = { id, def, group, glint, home: pos.clone(), homeRot: rotY, phase: Math.random() * 6 };
      this.items.push(item);
      w.interactables.push({ mesh: hit, type: 'item', item, label: () => 'Examine ' + def.name.toLowerCase() });
    };
    const plastic = new THREE.MeshStandardMaterial({ color: 0x1c1c1e, roughness: 0.45 });
    const silver = new THREE.MeshStandardMaterial({ color: 0x9a9a9a, roughness: 0.35, metalness: 0.9 });
    // 1 cassette recorder
    {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.055, 0.13), plastic); body.position.y = 0.028; g.add(body);
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.002, 0.06), new THREE.MeshStandardMaterial({ color: 0x3a3022, roughness: 0.1, metalness: 0.2 })); win.position.set(-0.02, 0.056, 0); g.add(win);
      for (let i = 0; i < 5; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.01, 0.02), silver); b.position.set(-0.07 + i * 0.026, 0.06, 0.05); g.add(b); }
      const grill = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.004, 20), silver); grill.position.set(0.065, 0.056, -0.01); g.add(grill);
      mk('tape', g, w.officeDeskTop.clone(), 0.4);
    }
    // 2 logbook on the lifeguard chair seat
    {
      const g = new THREE.Group();
      const cover = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.035, 0.3), new THREE.MeshStandardMaterial({ color: 0x6e1a16, roughness: 0.8 })); cover.position.y = 0.018; g.add(cover);
      const pages = new THREE.Mesh(new THREE.BoxGeometry(0.205, 0.028, 0.29), M.paper); pages.position.set(0.006, 0.018, 0); g.add(pages);
      mk('log', g, new THREE.Vector3(0.1, 1.75, 5.62), 0.3);
    }
    // 3 polaroid inside the open locker
    {
      const g = new THREE.Group();
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.003, 0.108), new THREE.MeshStandardMaterial({ color: 0xe8e2d2, roughness: 0.8 }));
      const pic = new THREE.Mesh(new THREE.PlaneGeometry(0.078, 0.078), new THREE.MeshStandardMaterial({ map: photoTexture(), roughness: 0.4 }));
      pic.rotation.x = -Math.PI / 2; pic.position.set(0, 0.0018, -0.008);
      g.add(frame, pic);
      g.rotation.x = 0;
      mk('photo', g, w.lockerPhotoPos.clone().add(new THREE.Vector3(0.0, -0.035, 0.03)), 0.2);
    }
    // 4 brass key on the pump
    {
      const g = new THREE.Group();
      const brass = new THREE.MeshStandardMaterial({ color: 0xb08d4a, metalness: 1, roughness: 0.3 });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.006, 8, 20), brass); ring.rotation.x = Math.PI / 2; ring.position.y = 0.006; g.add(ring);
      const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.008, 0.014), brass); shaft.position.set(0.09, 0.006, 0); g.add(shaft);
      for (const x of [0.12, 0.14]) { const t = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.008, 0.025), brass); t.position.set(x, 0.006, 0.012); g.add(t); }
      const tag = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.003, 0.08), new THREE.MeshStandardMaterial({ color: 0xc23a22, roughness: 0.7 })); tag.position.set(-0.05, 0.004, 0.04); tag.rotation.y = 0.4; g.add(tag);
      mk('key', g, w.pumpTop.clone(), 1.1);
    }
    // 5 medal on the garden bench
    {
      const g = new THREE.Group();
      const bronze = new THREE.MeshStandardMaterial({ color: 0x8c5a2b, metalness: 1, roughness: 0.38 });
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.005, 28), bronze); disc.position.y = 0.004; g.add(disc);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.003, 6, 28), bronze); rim.rotation.x = Math.PI / 2; rim.position.y = 0.005; g.add(rim);
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.002, 0.16), new THREE.MeshStandardMaterial({ color: 0x23406e, roughness: 0.9 })); rib.position.set(0, 0.002, -0.1); g.add(rib);
      mk('medal', g, w.gardenBench.clone(), 0.6);
    }
  }

  buildProps() {
    const r = () => Math.random();
    const ballMat = new THREE.MeshStandardMaterial({ color: 0xb0302a, roughness: 0.55 });
    const can = new THREE.MeshStandardMaterial({ color: 0x8a8f8a, metalness: 0.9, roughness: 0.4 });
    const add = (mesh, pos, radius, mass, kind) => {
      mesh.position.copy(pos); mesh.castShadow = true; mesh.receiveShadow = true;
      this.scene.add(mesh);
      const p = { mesh, radius, mass, kind, vel: new THREE.Vector3(), ang: new THREE.Vector3(), inWater: false, sleep: 0 };
      this.props.push(p);
      this.world.interactables.push({ mesh, type: 'prop', prop: p, label: () => 'Kick ' + (kind === 'ball' ? 'ball' : 'can') });
    };
    // striped ball
    const bg = new THREE.SphereGeometry(0.11, 24, 16);
    const cols = new Float32Array(bg.attributes.position.count * 3);
    for (let i = 0; i < bg.attributes.position.count; i++) {
      const x = bg.attributes.position.getX(i), z = bg.attributes.position.getZ(i);
      const s = Math.floor((Math.atan2(z, x) / Math.PI + 1) * 3) % 2;
      cols.set(s ? [1, 1, 1] : [0.85, 0.85, 0.3], i * 3);
    }
    bg.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    add(new THREE.Mesh(bg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, color: 0xd04030 })), new THREE.Vector3(4, 0.11, -6.2), 0.11, 0.4, 'ball');
    add(new THREE.Mesh(new THREE.SphereGeometry(0.1, 20, 14), ballMat), new THREE.Vector3(-14, 0.1, -12), 0.1, 0.3, 'ball');
    const cg = new THREE.CylinderGeometry(0.033, 0.033, 0.12, 14);
    for (const p of [[-6, -9.2], [-5.8, -9.4], [16, -5.5], [18.5, 4.2], [-16, -1], [2, -14.5]]) {
      const m = new THREE.Mesh(cg, can);
      m.rotation.set(Math.PI / 2, r() * 6, 0);
      add(m, new THREE.Vector3(p[0], 0.033, p[1]), 0.04, 0.05, 'can');
    }
  }

  // ---------- physics ----------
  stepProps(dt, player, groundAt) {
    const g = 9.8;
    for (const p of this.props) {
      const pos = p.mesh.position;
      // player push
      const dx = pos.x - player.pos.x, dz = pos.z - player.pos.z, d = Math.hypot(dx, dz);
      const reach = 0.32 + p.radius;
      if (d < reach && pos.y < player.pos.y + 1.0) {
        const nx = dx / (d || 1), nz = dz / (d || 1);
        const pv = player.vel.x * nx + player.vel.z * nz;
        const imp = Math.max(pv, 0.4) * (p.kind === 'can' ? 1.6 : 1.3);
        p.vel.x += nx * imp; p.vel.z += nz * imp; p.vel.y += p.kind === 'ball' ? imp * 0.25 : 0.4;
        pos.x = player.pos.x + nx * reach; pos.z = player.pos.z + nz * reach;
        p.sleep = 0;
        if (p.kind === 'can') this.audio.thud(pos.clone());
      }
      if (p.sleep > 1.2) continue;
      const sub = 3, h = dt / sub;
      for (let s = 0; s < sub; s++) {
        p.vel.y -= g * h;
        // water
        const inPool = pos.x > POOL.x0 && pos.x < POOL.x1 && pos.z > POOL.z0 && pos.z < POOL.z1;
        if (inPool && pos.y < this.water.level + p.radius * 0.3) {
          if (!p.inWater && p.vel.y < -1) { this.water.addRipple(pos.x, pos.z, Math.min(0.05, -p.vel.y * 0.01)); this.audio.splash(pos.clone(), Math.min(1, -p.vel.y * 0.2)); }
          p.inWater = true;
          const sub2 = THREE.MathUtils.clamp((this.water.level - pos.y) / p.radius + 0.5, 0, 1);
          p.vel.y += (p.kind === 'can' ? 14 : 22) * sub2 * h;
          p.vel.multiplyScalar(1 - 2.2 * h);
          p.vel.x += Math.sin(this.time * 0.3 + pos.z) * 0.02 * h;
        } else if (!inPool) p.inWater = false;
        pos.addScaledVector(p.vel, h);
        // ground
        const gy = inPool ? -3 : groundAt(pos.x, pos.z, pos.y - p.radius + 0.1);
        if (pos.y - p.radius < gy) {
          pos.y = gy + p.radius;
          if (p.vel.y < -1.2) { p.vel.y *= -(p.kind === 'ball' ? 0.55 : 0.25); if (p.kind === 'ball') this.audio.thud(pos.clone()); }
          else p.vel.y = 0;
          p.vel.x *= 1 - (p.kind === 'can' ? 2.5 : 0.9) * h; p.vel.z *= 1 - (p.kind === 'can' ? 2.5 : 0.9) * h;
        }
        // boxes
        for (const c of this.world.colliders) {
          if (pos.y + p.radius < c.min.y || pos.y - p.radius > c.max.y) continue;
          const cx = THREE.MathUtils.clamp(pos.x, c.min.x, c.max.x), cy = THREE.MathUtils.clamp(pos.y, c.min.y, c.max.y), cz = THREE.MathUtils.clamp(pos.z, c.min.z, c.max.z);
          const ex = pos.x - cx, ey = pos.y - cy, ez = pos.z - cz;
          const d2 = ex * ex + ey * ey + ez * ez;
          if (d2 >= p.radius * p.radius || d2 < 1e-10) continue;
          const dd = Math.sqrt(d2), n = new THREE.Vector3(ex / dd, ey / dd, ez / dd);
          pos.addScaledVector(n, p.radius - dd);
          const vn = p.vel.dot(n);
          if (vn < 0) { p.vel.addScaledVector(n, -vn * (1 + (p.kind === 'ball' ? 0.6 : 0.3))); if (-vn > 1.5) this.audio.thud(pos.clone()); }
        }
      }
      // rolling visual
      const hv = Math.hypot(p.vel.x, p.vel.z);
      if (hv > 0.01) {
        const axis = new THREE.Vector3(p.vel.z, 0, -p.vel.x).normalize();
        const q = new THREE.Quaternion().setFromAxisAngle(axis, hv * dt / p.radius);
        p.mesh.quaternion.premultiply(q);
      }
      if (p.kind === 'can' && !p.inWater) { // keep cans lying on their side
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(p.mesh.quaternion);
        if (Math.abs(up.y) > 0.2) p.mesh.quaternion.slerp(new THREE.Quaternion().setFromUnitVectors(up, new THREE.Vector3(up.x, 0, up.z).normalize()).multiply(p.mesh.quaternion), Math.min(1, dt * 4));
      }
      if (p.vel.lengthSq() < 0.0004 && !p.inWater) p.sleep += dt; else p.sleep = 0;
    }
  }

  kick(prop, dir) {
    prop.vel.addScaledVector(dir, prop.kind === 'ball' ? 6 : 4.5);
    prop.vel.y += prop.kind === 'ball' ? 2.8 : 1.5;
    prop.sleep = 0;
    this.audio.thud(prop.mesh.position.clone());
  }

  // ---------- items ----------
  pick(camera) {
    this.ray.setFromCamera(new THREE.Vector2(0, 0), camera);
    const meshes = this.world.interactables.filter((i) => !(i.type === 'item' && this.found.has(i.item.id))).map((i) => i.mesh);
    const hits = this.ray.intersectObjects(meshes, false);
    if (!hits.length) return null;
    return this.world.interactables.find((i) => i.mesh === hits[0].object) || null;
  }

  beginInspect(item, camera) {
    this.inspecting = { item, t: 0, from: item.group.position.clone(), fromQ: item.group.quaternion.clone() };
    this.found.add(item.id);
    item.glint.visible = false;
    this.audio.chime();
  }
  endInspect() {
    if (!this.inspecting) return;
    this.inspecting.closing = this.inspecting.t;
  }

  update(dt, camera, flash) {
    this.time += dt;
    for (const it of this.items) {
      if (this.found.has(it.id)) continue;
      // subtle, periodic glint – stronger when the flashlight touches the object
      const pulse = Math.pow(Math.max(0, Math.sin(this.time * 1.4 + it.phase)), 12);
      let f = 0;
      if (flash.on) {
        const L = it.group.position.clone().sub(flash.pos); const dl = L.length();
        f = THREE.MathUtils.smoothstep(L.normalize().dot(flash.dir), 0.9, 0.98) * THREE.MathUtils.clamp(1.4 - dl / 12, 0, 1);
      }
      it.glint.material.opacity = Math.min(1, pulse * 0.55 + f * 0.9);
      it.glint.material.rotation = this.time * 0.4;
      it.glint.scale.setScalar(0.12 + pulse * 0.12 + f * 0.1);
    }
    const ins = this.inspecting;
    if (ins) {
      ins.t += dt;
      const g = ins.item.group;
      const target = new THREE.Vector3(0, -0.02, -0.42).applyMatrix4(camera.matrixWorld);
      if (ins.closing === undefined) {
        const k = THREE.MathUtils.smootherstep(Math.min(ins.t / 0.9, 1), 0, 1);
        g.position.lerpVectors(ins.from, target, k);
        g.position.y += Math.sin(k * Math.PI) * 0.15;
        const spin = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.6 + Math.sin(ins.t * 0.7) * 0.15, ins.t * 0.6, 0));
        const camQ = camera.quaternion.clone().multiply(spin);
        g.quaternion.slerpQuaternions(ins.fromQ, camQ, k);
        g.scale.setScalar(1 + k * 0.6);
      } else {
        const k = Math.min((ins.t - ins.closing) / 0.5, 1);
        g.position.copy(target).add(new THREE.Vector3(0, -k * 0.3, 0).applyQuaternion(camera.quaternion));
        g.scale.setScalar((1.6) * (1 - k) + 0.0001);
        if (k >= 1) { g.visible = false; this.inspecting = null; return 'closed'; }
      }
    }
    return null;
  }
}

// Dust motes: GPU-animated points, brightness from sun apertures + flashlight cone
export function buildDust(scene, count) {
  const pos = new Float32Array(count * 3), seed = new Float32Array(count);
  const boxes = [[-12, 0, -10, 12, 7, 10, 0.6], [-12, 0, -16, 22, 4, -10, 0.15], [12, 0, -10, 22, 4, 10, 0.15], [-22, 0, -10, -12, 4, 2, 0.1]];
  for (let i = 0; i < count; i++) {
    let r = Math.random(), b = boxes[0];
    for (const bb of boxes) { if (r < bb[6]) { b = bb; break; } r -= bb[6]; }
    pos[i * 3] = b[0] + Math.random() * (b[3] - b[0]);
    pos[i * 3 + 1] = b[1] + Math.random() * (b[4] - b[1]);
    pos[i * 3 + 2] = b[2] + Math.random() * (b[5] - b[2]);
    seed[i] = Math.random();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const uniforms = Object.assign({}, U, { uFlashPos: { value: new THREE.Vector3() }, uFlashDir: { value: new THREE.Vector3() }, uFlashOn: { value: 0 }, uPR: { value: 1 } });
  const m = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      ${GLSL_COMMON}
      attribute float seed; uniform vec3 uFlashPos, uFlashDir; uniform float uFlashOn, uPR;
      varying float vB;
      void main(){
        vec3 p = position;
        float t = uTime*0.12 + seed*40.0;
        p += vec3(sin(t*1.3+seed*7.0), sin(t*0.7+seed*3.0)*0.6 - fract(uTime*0.004+seed)*0.6, cos(t*1.1+seed*5.0))*0.35;
        float sun = apertureLight(p);
        float fl = 0.0;
        if(uFlashOn>0.5){ vec3 L=p-uFlashPos; float d=length(L); fl = smoothstep(0.86,0.97,dot(L/d,uFlashDir)) * 3.0/(1.0+d*d*0.35); }
        // Mie scattering off ~50 um motes is strongly forward-peaked (Henyey-Greenstein g~0.7):
        // they glitter when you look toward the beam's source and nearly vanish looking away.
        vec3 vd = normalize(p - cameraPosition);
        float cth = dot(vd, uSunDir), g = 0.7;
        float hgp = (1.0 - g*g) / pow(1.0 + g*g - 2.0*g*cth, 1.5) * 0.08 + 0.15;
        vB = sun*length(uSunCol)*0.25*hgp + fl + 0.0015;
        vec4 mv = modelViewMatrix*vec4(p,1.0);
        float d = -mv.z;
        // a mote is far below a pixel: draw it as a 2-4 px glint; defocused near motes spread
        // the same energy over a larger disc (1/area), and motes inside 0.5 m are skipped
        float px = (0.012 + seed*0.014) * 900.0 * uPR / d;
        float sz = clamp(px, 1.5 * uPR, 5.0 * uPR);
        vB *= clamp(px / sz, 0.25, 1.0) * smoothstep(0.5, 1.4, d);
        gl_PointSize = sz;
        gl_Position = projectionMatrix*mv;
      }`,
    fragmentShader: /* glsl */`
      varying float vB;
      void main(){ vec2 c = gl_PointCoord-0.5; float a = smoothstep(0.5,0.0,length(c)); gl_FragColor = vec4(vec3(1.0,0.95,0.85)*vB*a*0.6, 1.0); }`,
  });
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;
  pts.layers.set(LAYER_FX);
  scene.add(pts);
  return pts;
}
