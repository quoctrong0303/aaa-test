// Anatomy Codex: the golems assembled on a turntable, in five acts, with the same model, materials and
// numbers the fighters use in the Trial (so the "film" and the game cannot drift apart).
//
//  I   Quarry     the parts hang exploded around the plinth
//  II  Assembly   bottom-up (feet first, as a mason would), each part flies home on a critically damped
//                 path x(t) = 1 - (1 + w t) e^(-w t) (no overshoot: stone does not bounce), seats with a
//                 thud, and its seams light as the binding current reaches it; every hinge then gets
//                 its iron axle driven in: depth d -> rotation theta = 2 pi d / pitch (pitch 50 mm)
//  III Ignition   the core crystal builds itself layer by layer: nucleus, Bohr shells, FCC lattice, habit
//  IV  Anatomy    the camera walks the body top to bottom; callouts give the construction and the physics
//  V   Awakening  the limbs are re-jointed, the golem breathes and scans
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { golemModel, GOLEM_TYPES, BODY, JOINT } from './enemies.js';
import { blockMaterial } from './destruct.js';
import { makeCrystal } from './crystal.js';
import { U } from './materials.js';

const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const ORDER = ['footL', 'footR', 'shinL', 'shinR', 'thighL', 'thighR', 'hips', 'torso', 'plate', 'uarmL', 'uarmR', 'farmL', 'farmR', 'fistL', 'fistR', 'pauldronL', 'pauldronR', 'head'];
const crit = (t, w) => (t <= 0 ? 0 : 1 - (1 + w * t) * Math.exp(-w * t));
const ease = (t) => t * t * (3 - 2 * t);
const T_ASM = 2.2, SLOT = 0.58, T_IGN = T_ASM + ORDER.length * SLOT + 1.4, T_ANA = T_IGN + 3.4;
const STOP = 2.6;

const FLOOR_FS = /* glsl */`
  uniform vec3 uRune; uniform float uTime, uRing; varying vec3 vP;
  float grid(vec2 p, float s){ vec2 q = p / s; vec2 g = abs(fract(q - 0.5) - 0.5) / fwidth(q); return 1.0 - min(min(g.x, g.y), 1.0); }
  void main(){
    float r = length(vP.xz);
    // blueprint: 0.1 m minor and 1 m major lines (anti-aliased with screen-space derivatives)
    float g = grid(vP.xz, 0.1) * 0.12 + grid(vP.xz, 1.0) * 0.35;
    vec3 col = vec3(0.018, 0.024, 0.03) + vec3(0.35, 0.5, 0.55) * g * 0.22;
    // engraved rune ring under the golem: two circles and 24 radial ticks
    float ring = (1.0 - smoothstep(0.0, 0.012, abs(r - 1.55))) + (1.0 - smoothstep(0.0, 0.008, abs(r - 1.42)));
    float a = atan(vP.z, vP.x) / 6.2831853 * 24.0;
    float tick = (1.0 - smoothstep(0.0, 0.05, abs(fract(a) - 0.5) * 2.0 - 0.9)) * step(1.42, r) * step(r, 1.55);
    col += uRune * (ring + tick * 0.6) * uRing * (0.75 + 0.25 * sin(uTime * 2.0 - r * 4.0));
    // pool of key light under the figure, falling off as 1/(1 + r^2) - and the floor fades into the dark
    col *= 0.55 + 0.9 / (1.0 + r * r * 0.8);
    gl_FragColor = vec4(col * (1.0 - smoothstep(4.0, 9.0, r)), 1.0);
  }`;
const SKY_FS = /* glsl */`
  varying vec3 vP;
  void main(){ vec3 d = normalize(vP); float h = d.y;
    vec3 c = mix(vec3(0.012, 0.016, 0.022), vec3(0.04, 0.05, 0.06), smoothstep(-0.1, 0.25, 1.0 - abs(h - 0.08) * 2.0));
    gl_FragColor = vec4(c, 1.0); }`;
const PV = /* glsl */`varying vec3 vP; void main(){ vP = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }`;

export class Codex {
  constructor(renderer, T, audio) {
    this.T = T; this.audio = audio;
    const sc = this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, innerWidth / innerHeight, 0.05, 80);
    const pm = new THREE.PMREMGenerator(renderer);
    sc.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    sc.environmentIntensity = 0.25;
    // three-point lighting (key : fill ~ 4 : 1, rim from behind to cut the silhouette out of the dark)
    const key = new THREE.DirectionalLight(0xffe9d0, 2.6); key.position.set(-3, 5.5, 4);
    key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0005; key.shadow.normalBias = 0.02;
    Object.assign(key.shadow.camera, { left: -3, right: 3, top: 6, bottom: -1, near: 0.5, far: 20 });
    const rim = new THREE.DirectionalLight(0x9fd2ff, 3.2); rim.position.set(3.5, 3.5, -4.5);
    const fill = new THREE.HemisphereLight(0x3a4a5c, 0x0a0806, 0.65);
    sc.add(key, rim, fill);
    this.floorU = { uRune: { value: new THREE.Color() }, uTime: U.uTime, uRing: { value: 0 } };
    const floor = new THREE.Mesh(new THREE.CircleGeometry(12, 96).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ uniforms: this.floorU, vertexShader: PV, fragmentShader: FLOOR_FS }));
    const shadowCatcher = new THREE.Mesh(new THREE.CircleGeometry(4, 64).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.55 }));
    shadowCatcher.position.y = 0.002; shadowCatcher.receiveShadow = true;
    sc.add(floor, shadowCatcher);
    sc.add(new THREE.Mesh(new THREE.SphereGeometry(40, 32, 16), new THREE.ShaderMaterial({ vertexShader: PV, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false })));
    this.ui();
  }

  ui() {
    const el = this.el = document.createElement('div');
    el.id = 'codex';
    el.innerHTML = `
      <div class="cx-title"><div class="kick">Anatomy Codex</div><h2 id="cxName"></h2><div class="cx-sub" id="cxSub"></div></div>
      <div class="cx-act"><b id="cxAct"></b><span id="cxActT"></span><i><u id="cxBar"></u></i></div>
      <svg class="cx-lead"><line id="cxLine"/><circle id="cxDot" r="4"/></svg>
      <div class="cx-card" id="cxCard"><h4 id="cxH"></h4><div id="cxB"></div></div>
      <div class="cx-btns"><button data-t="sentinel">Sentinel</button><button data-t="caster">Acolyte</button><button data-t="warden">Warden</button><button id="cxReplay">Replay</button><button id="cxBack" class="pri">Back</button></div>`;
    document.body.appendChild(el);
    el.querySelectorAll('[data-t]').forEach((b) => (b.onclick = () => this.open(b.dataset.t)));
    el.querySelector('#cxReplay').onclick = () => this.open(this.type);
    this.$ = (id) => el.querySelector('#' + id);
  }

  open(type = 'sentinel') {
    if (this.g) { this.scene.remove(this.g.root); this.g.root.traverse((o) => { if (o.geometry && o.geometry !== this.pinGeo) o.geometry.dispose(); }); }
    this.type = type; this.t = 0; this.fired = {};
    const d = GOLEM_TYPES[type];
    // one material per part, so each part's seams can light the moment it is seated
    this.mats = {};
    const perPart = (name) => (this.mats[name] = blockMaterial(this.T.concrete, 'rune', { tint: d.tint, inner: [1.08, 1.1, 1.14], texScale: 0.9 / d.scale, golem: true, seam: 0.15 / d.scale, weather: { sentinel: 0.5, caster: 0.3, warden: 0.95 }[type] }));
    const g = this.g = golemModel(this.T, type, perPart);
    this.pinGeo = g.constructor.pinGeo;
    // detail meshes (brow, fingers, caps, horns) take their part's material
    for (const n in g.parts) for (const c of g.parts[n].grp.children) if (c.isMesh && c.material === g.mat) c.material = this.mats[n];
    for (const n in this.mats) { const u = this.mats[n].userData.u; u.uRune.value.setRGB(0, 0, 0); u.uRim.value.setRGB(...d.rune).multiplyScalar(0.12); }
    // replace the in-game core with a codex crystal whose layers can be pulled apart
    g.core.parent.remove(g.core);
    this.cx = makeCrystal({ color: new THREE.Color(...d.rune), size: 0.12, stretch: 1.25, omega: 11 });
    this.cx.group.position.set(0, 0.45, 0.36); g.parts.torso.grp.add(this.cx.group);
    this.cx.group.visible = false;
    g.eyeMat.color.setRGB(0, 0, 0);
    this.floorU.uRune.value.setRGB(...d.rune); this.floorU.uRing.value = 0;
    const root = g.root; this.scene.add(root); root.position.set(0, 0, 0); root.rotation.y = 0;
    root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    root.updateMatrixWorld(true);
    // flatten the skeleton: every part becomes a free body at its rest transform
    this.rest = {};
    for (const [name] of BODY) {
      const grp = g.parts[name].grp;
      root.attach(grp);
      this.rest[name] = { p: grp.position.clone(), q: grp.quaternion.clone() };
    }
    // exploded layout: radial from the spine, lifted, with a tumble that resolves on arrival
    let k = 0;
    this.ex = {};
    for (const name of ORDER) {
      const r = this.rest[name], h = Math.sin(++k * 12.9898) * 43758.5453 % 1;
      const out = v3(r.p.x * 2.6 + (Math.abs(r.p.x) < 0.05 ? (k % 2 ? 0.7 : -0.7) : 0), (r.p.y - 1.1) * 0.55 + 0.6, 0.55 + (h - 0.5) * 0.8);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler((h - 0.5) * 1.4, (k % 3 - 1) * 0.9, (0.5 - h) * 1.1));
      // heavier (larger) parts travel on a slower path: w ~ 1/sqrt(size), as for a spring of fixed stiffness
      const geo = g.parts[name].mesh.geometry; geo.boundingSphere || geo.computeBoundingSphere();
      this.ex[name] = { p: r.p.clone().add(out), q, w: 6.5 / Math.sqrt(Math.max(0.4, geo.boundingSphere.radius * 3)) };
    }
    // pins: driven along their axis once both members of the hinge are seated
    this.pins = [];
    for (const n in g.parts) for (const c of g.parts[n].grp.children) if (c.geometry === this.pinGeo) {
      const side = Math.sign(c.position.x) || 1;
      const child = n === 'torso' ? (side > 0 ? 'uarmL' : 'uarmR') : n === 'hips' ? (side > 0 ? 'thighL' : 'thighR') : n;
      this.pins.push({ m: c, p0: c.position.clone(), q0: c.quaternion.clone(), side, at: Math.max(this.seatT(n), this.seatT(child)) + 0.15 });
    }
    this.place(0);
    this.$('cxName').textContent = d.name;
    this.$('cxSub').textContent = { sentinel: 'Granite on an earthed iron frame', caster: 'Fire-bearing stone, alight within', warden: 'Volcanic glass bound by the void' }[type];
    this.el.querySelectorAll('[data-t]').forEach((b) => b.classList.toggle('on', b.dataset.t === type));
    this.stops = this.makeStops(d);
    this.cam = { p: v3(0, 1.6, 6.5).multiplyScalar(d.scale > 1.5 ? 1.6 : 1), l: v3(0, 1.1 * d.scale, 0), vp: v3(), vl: v3() };
    this.el.classList.add('on');
    this.card(null);
  }
  close() { this.el.classList.remove('on'); }
  seatT(name) { return T_ASM + ORDER.indexOf(name) * SLOT + 0.75; }

  place(t) {
    const g = this.g;
    for (const name of ORDER) {
      const grp = g.parts[name].grp, r = this.rest[name], e = this.ex[name];
      const t0 = T_ASM + ORDER.indexOf(name) * SLOT;
      const k = crit(t - t0, e.w);
      const bob = (1 - k) * Math.sin(U.uTime.value * 1.3 + ORDER.indexOf(name)) * 0.03;
      grp.position.lerpVectors(e.p, r.p, k).y += bob + Math.sin(Math.PI * Math.min(1, k * 1.1)) * 0.18 * (1 - k * 0.4);
      grp.quaternion.slerpQuaternions(e.q, r.q, k);
    }
  }

  makeStops(d) {
    const s = d.scale, mass = Math.round(1200 * s * s * s), L = 1.1 * s, Fr = (d.speed * d.speed / (9.81 * L)).toFixed(2);
    const aff = Object.entries(d.aff).filter(([, v]) => v !== 1).map(([k, v]) => `${k} ×${v}`).join(' · ');
    const J = JOINT.farmL;
    const burn = d.burnK > 0 ? `Joint grease flashes at ≈220 °C: the only thing on this body that burns (burn factor ${d.burnK}).` : `Nothing on this body burns (burn factor 0): fire only heats it, and the heat leaves through the seams.`;
    return [
      { part: 'head', at: v3(0, 0.17, 0.2), h: 'Cranium', b: 'Hewn basalt with a heavy brow ridge. Two V-cut optic slits leak the binding current as light.' },
      { part: 'torso', core: true, at: v3(0, 0.45, 0.38), h: 'Binding core: four layers', b: `<ol><li><b>Habit</b>: octahedron bounded by the dense {111} faces (Fresnel F₀ = 0.04)</li><li><b>Lattice</b>: face-centred cubic, 12 bonds per atom, {111} layers stacked A·B·C</li><li><b>Shells</b>: Bohr r ∝ n², 2n² electrons (2·8·18), ω ∝ 1/n³</li><li><b>Nucleus</b>: 12 nucleons, r = r₀·N^⅓</li></ol>` },
      { part: 'pauldronL', at: v3(0.04, 0.1, 0), h: 'Pauldron (armour)', b: 'A loose plate over the shoulder. Posture damage strips it first, and it falls away as its own rigid body.' },
      { part: 'torso', pin: true, at: v3(0.66, 0.56, 0), h: 'Iron axle pin', b: `Hex head, driven home in ${(0.22 / 0.05).toFixed(1)} turns (50 mm pitch). ${burn}` },
      { part: 'torso', at: v3(-0.25, 0.25, 0.28), h: 'Seam network', b: 'Voronoi plates: the seams lie where F₂ − F₁ = 0, the thinnest stone. The current, heat (as blackbody glow) and Superconduct arcs all escape there first.' },
      { part: 'farmL', at: v3(0.12, 0, 0), h: 'Elbow: spring-damper', b: `θ̈ = ω²(θ* − θ) − 2ζωθ̇, with ω = ${J[0]} rad/s and ζ = ${J[1]}. It is underdamped, so a hit swings the arm and it settles back.` },
      ...(this.g.sword ? [{ part: 'fistR', at: new THREE.Vector3(0, 0.62, 0).applyEuler(this.g.sword.group.rotation).add(this.g.sword.group.position), h: 'Greatsword', b: 'Diamond-section blade whose distal taper (20 → 8 mm) moves the balance toward the hand. The bevel is polished bare steel (F₀ 0.6, rough 0.18) and the flats are forge-black (F₀ 0.09). Dust settles where n·up > 0 and shakes off in the swing. The vein in the fuller beats with the core.' }] : []),
      { part: 'shinL', at: v3(0.13, -0.05, 0.1), h: 'Weathering', b: 'Iron dowels bind the plates. Rain carries Fe²⁺ off them, and it oxidises to rust (FeOOH, then Fe₂O₃) in tails below each one. A water film darkens the stone to ×0.6 and dries as e^(−kt).' },
      { part: 'footL', at: v3(0, -0.04, 0.2), h: `Sole · ≈${mass.toLocaleString()} kg`, b: `Each step lands at v = √(2gh) ≈ 1.5 m/s. In water that throws a splash, and the wet soles leave prints. Gait Froude number v²/gL = ${Fr}. Affinity: ${aff}.` },
    ];
  }

  card(s) {
    const c = this.$('cxCard');
    if (!s) { c.classList.remove('on'); this.el.querySelector('.cx-lead').style.opacity = 0; this.cardS = null; return; }
    if (this.cardS !== s) { this.$('cxH').textContent = s.h; this.$('cxB').innerHTML = s.b; c.classList.remove('on'); void c.offsetWidth; c.classList.add('on'); this.cardS = s; }
  }

  update(dt) {
    if (!this.g) return;
    this.t += dt;
    const t = this.t, g = this.g, d = g.def, sc = d.scale, au = this.audio;
    const once = (k, fn) => { if (!this.fired[k]) { this.fired[k] = 1; fn(); } };
    const wp = (part, at) => g.parts[part].grp.localToWorld(at.clone());
    // ---- II assembly
    if (t < T_IGN + 0.5) this.place(t);
    for (const name of ORDER) {
      const ts = this.seatT(name), u = this.mats[name].userData.u;
      if (t >= ts) once('seat' + name, () => { au && au.golemStep && au.golemStep(wp(name, v3()), 0.55 * sc); });
      // current reaches the part: a flash (x2.2) that decays to the steady glow, tau = 0.25 s
      const a = t - ts;
      const k = a < 0 ? 0 : 1 + 1.2 * Math.exp(-a / 0.25);
      u.uRune.value.setRGB(...d.rune).multiplyScalar(Math.min(k, 2.2) * (t > T_IGN ? 0.7 : 0.45));
    }
    for (const P of this.pins) {
      const a = THREE.MathUtils.clamp((t - P.at) / 0.7, 0, 1);
      const depth = 0.22 * (1 - ease(a));
      P.m.position.copy(P.p0); P.m.position.x += P.side * depth;
      P.m.quaternion.copy(P.q0).multiply(new THREE.Quaternion().setFromAxisAngle(v3(0, 1, 0), (2 * Math.PI * (0.22 - depth)) / 0.05));
      P.m.visible = t > P.at - 0.4;
      if (a > 0) once('pin' + P.at + P.side, () => au && au.golemServo && au.golemServo(P.m.getWorldPosition(v3()), 0.6, 0.6));
      if (a >= 1) once('pinE' + P.at + P.side, () => au && au.golemCreak && au.golemCreak(P.m.getWorldPosition(v3()), 0.7));
    }
    // ---- III ignition: nucleus -> shells -> lattice -> habit, then eyes and floor ring
    const ig = t - T_IGN;
    const L = this.cx.layers;
    this.cx.group.visible = ig > 0;
    if (ig > 0) {
      const grow = (o, t0) => { const k = crit(ig - t0, 9); o.scale.setScalar(Math.max(0.001, k)); o.visible = ig > t0; };
      grow(L.nucleus, 0); L.shells.forEach((s, i) => grow(s, 0.45 + i * 0.35)); grow(L.lattice, 1.6); grow(L.habit, 2.2);
      once('ign', () => au && au.arcaneCharge && au.arcaneCharge(wp('torso', v3(0, 0.45, 0.4))));
      if (ig > 2.4) once('eyes', () => au && au.comboChime && au.comboChime(2));
      g.eyeMat.color.set(d.eye).multiplyScalar(4 * THREE.MathUtils.clamp((ig - 2.4) / 0.4, 0, 1));
      this.floorU.uRing.value = THREE.MathUtils.clamp((ig - 2.6) / 0.8, 0, 1);
    }
    this.cx.update(dt, ig > 2.2 ? 1.2 : 0.8);
    if (g.sword) { const tau = U.uTime.value % 1.1; g.sword.update(dt, t > T_IGN ? Math.exp(-Math.pow(tau / 0.07, 2)) + 0.6 * Math.exp(-Math.pow((tau - 0.28) / 0.08, 2)) : 0, 0); }
    // ---- IV anatomy walk, top to bottom
    const ai = Math.floor((t - T_ANA) / STOP), stops = this.stops;
    const S = t >= T_ANA && ai < stops.length ? stops[ai] : null;
    // the core's layers pull apart along the camera's right axis while its callout is up
    const camR = v3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const spread = S && S.core ? ease(THREE.MathUtils.clamp(((t - T_ANA) % STOP) / 0.6, 0, 1)) * (1 - ease(THREE.MathUtils.clamp(((t - T_ANA) % STOP - 2.1) / 0.45, 0, 1))) : 0;
    const local = this.cx.group.parent ? camR.clone().transformDirection(new THREE.Matrix4().copy(this.cx.group.parent.matrixWorld).invert()) : camR;
    const lay = [L.habit, L.lattice, ...L.shells, L.nucleus];
    lay.forEach((o, i) => o.position.copy(local).normalize().multiplyScalar(spread * (2.4 - i * 0.48)));
    // ---- V awakening: re-joint the skeleton and breathe
    const T_AWK = T_ANA + stops.length * STOP;
    if (t >= T_AWK) {
      once('rejoint', () => { for (const [name, parent] of BODY) if (parent) g.parts[parent].grp.attach(g.parts[name].grp); g.root.updateMatrixWorld(true); this.joint = {}; for (const n in g.parts) this.joint[n] = g.parts[n].grp.quaternion.clone(); au && au.golemRoar && au.golemRoar(wp('head', v3()), sc); });
      const w = t - T_AWK, br = Math.sin(w * 1.7);
      const rot = (n, x, y, z) => g.parts[n].grp.quaternion.copy(this.joint[n]).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z)));
      rot('torso', 0.03 * br, 0.12 * Math.sin(w * 0.45), 0); rot('head', -0.05 * br, 0.4 * Math.sin(w * 0.6 + 1), 0);
      rot('uarmL', 0.05 * br, 0, -0.06 * br); rot('uarmR', 0.05 * br, 0, 0.06 * br);
    }
    // ---- camera: a critically damped follow of a scripted target (omega 3)
    const want = { p: v3(), l: v3() };
    if (t < T_IGN) { const a = t * 0.18 + 0.4; want.l.set(0, 1.0 * sc, 0); want.p.set(Math.sin(a) * 4.6, 1.7, Math.cos(a) * 4.6).multiplyScalar(sc > 1.5 ? 1.55 : 1); }
    else if (t < T_ANA) { want.l.copy(wp('torso', v3(0, 0.45, 0.36))); want.p.copy(want.l).add(v3(0.25, 0.08, 0.95 * sc)); }
    else if (S) { const at = wp(S.part, S.at); want.l.copy(at); const side = at.x >= 0 ? 1 : -1; want.p.copy(at).add(v3(0.55 * side * sc, 0.12 * sc, (S.core ? 0.95 : 1.25) * sc)); }
    else { const w = t - T_AWK; want.l.set(0, 1.2 * sc, 0); want.p.set(-2.1 + Math.sin(w * 0.1) * 0.3, 0.55, 3.4).multiplyScalar(sc > 1.5 ? 1.7 : 1); }
    const c = this.cam, om = 3;
    for (const [x, v, tgt] of [[c.p, c.vp, want.p], [c.l, c.vl, want.l]]) {
      const acc = tgt.clone().sub(x).multiplyScalar(om * om).addScaledVector(v, -2 * om);
      v.addScaledVector(acc, dt); x.addScaledVector(v, dt);
    }
    this.camera.position.copy(c.p); this.camera.lookAt(c.l);
    this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix(); this.camera.updateMatrixWorld();
    // ---- HUD: act, progress, callout with a leader line from the anchor
    const acts = [[0, 'I', 'Quarry'], [T_ASM, 'II', 'Assembly'], [T_IGN, 'III', 'Ignition'], [T_ANA, 'IV', 'Anatomy'], [T_AWK, 'V', 'Awakening']];
    const act = acts.filter((a) => t >= a[0]).pop();
    this.$('cxAct').textContent = act[1]; this.$('cxActT').textContent = act[2];
    this.$('cxBar').style.width = Math.min(100, (t / (T_AWK + 3)) * 100).toFixed(1) + '%';
    const lc = (t - T_ANA) % STOP;
    this.card(S && lc > 0.35 && lc < STOP - 0.2 ? S : null);
    if (this.cardS) {
      const pr = wp(S.part, S.at).project(this.camera);
      const x = (pr.x * 0.5 + 0.5) * innerWidth, y = (-pr.y * 0.5 + 0.5) * innerHeight;
      const cr = this.$('cxCard').getBoundingClientRect();
      const cxp = cr.left, cyp = cr.top + 22;
      const ln = this.$('cxLine'), dot = this.$('cxDot');
      ln.setAttribute('x1', x); ln.setAttribute('y1', y); ln.setAttribute('x2', cxp); ln.setAttribute('y2', cyp);
      dot.setAttribute('cx', x); dot.setAttribute('cy', y);
      this.el.querySelector('.cx-lead').style.opacity = 1;
    }
  }
}
