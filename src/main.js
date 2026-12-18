// Eclipse – bootstrap, quality presets, main loop, UI state machine, adaptive resolution.
import * as THREE from 'three';
import { buildTextures } from './textures.js';
import { buildMaterials, U } from './materials.js';
import { World, LAYER_POOL, LAYER_FX, LAYER_FAR } from './world.js';
import { buildNature } from './nature.js';
import { DayNight } from './sky.js';
import { PoolWater } from './water.js';
import { Post } from './post.js';
import { Player } from './player.js';
import { AudioSys } from './audio.js';
import { Game, ITEMS, buildDust } from './game.js';
import { Flight } from './flight.js';
import { initPhysics, Physics, G_BODY } from './physics.js';
import { Enemies } from './enemies.js';
import { FX } from './fx.js';
import { Destruction } from './destruct.js';
import { Spells, SPELLS } from './spells.js';
import { Codex } from './codex.js';
import { installPCSS } from './pcss.js';
import { Vessa } from './vessa.js';
let codex = null, TEX = null;

const QUALITY = {
  low: { texSize: 512, aniso: 4, sunShadow: 1024, spotShadow: 0, reflection: 0, aoSamples: 0, volSteps: 8, ssr: false, ssrSteps: 0, bloom: false, msaa: 0, grass: 12000, trees: 16, litter: 1200, moss: 120, dust: 1200, maxPR: 0.75 },
  medium: { taa: true, texSize: 512, aniso: 8, sunShadow: 2048, spotShadow: 512, reflection: 0.35, aoSamples: 6, volSteps: 8, ssr: false, ssrSteps: 0, bloom: true, msaa: 0, grass: 30000, trees: 24, litter: 2500, moss: 200, dust: 2500, maxPR: 1 },
  high: { pcss: [10, 16], taa: true, texSize: 1024, aniso: 8, sunShadow: 2048, spotShadow: 1024, reflection: 0.5, aoSamples: 8, volSteps: 10, ssr: true, ssrSteps: 20, bloom: true, msaa: 0, grass: 55000, trees: 32, litter: 4000, moss: 280, dust: 4000, maxPR: 1.25 },
  // phones: every effect stays on (SSR, volumetrics, bloom, reflections, soft shadows); only the
  // pixel count drops, and a contrast-adaptive sharpen restores edge crispness on dense screens
  mobile: { taa: true, texSize: 1024, aniso: 4, sunShadow: 2048, spotShadow: 512, reflection: 0.4, aoSamples: 6, volSteps: 8, ssr: true, ssrSteps: 14, bloom: true, msaa: 0, grass: 30000, trees: 28, litter: 3000, moss: 240, dust: 2500, maxPR: 1.25, sharpen: 0.6, mobile: true },
  ultra: { pcss: [16, 28], taa: true, texSize: 1024, aniso: 16, sunShadow: 4096, spotShadow: 1024, reflection: 0.75, aoSamples: 12, volSteps: 14, ssr: true, ssrSteps: 32, bloom: true, msaa: 0, grass: 80000, trees: 40, litter: 5000, moss: 350, dust: 6000, maxPR: 1.5 },
};
const $ = (id) => document.getElementById(id);
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
if (isTouch) document.body.classList.add('touch');
let qName = (() => { try { return localStorage.getItem('eclipse.q') || (isTouch ? 'mobile' : 'high'); } catch { return isTouch ? 'mobile' : 'high'; } })();
if (!QUALITY[qName]) qName = 'high';
let q = QUALITY[qName];
// contact-hardening sun shadows on the GPUs that can afford ~32 extra taps per lit pixel
if (q.pcss) installPCSS({ blockerSamples: q.pcss[0], filterSamples: q.pcss[1] });

const tick = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
const setLoad = (p, msg) => {
  $('bar').firstElementChild.style.width = (p * 100).toFixed(0) + '%'; $('loadmsg').textContent = msg;
  $('loading').style.setProperty('--p', p.toFixed(3)); $('ldPct').textContent = Math.round(p * 100) + '%';
};
const LOAD_TIPS = [
  'The baths closed in the winter the boiler failed. Nobody came back for the lockers.',
  'Sunlight through the broken skylight moves across the pool as the day turns. Press T to let an hour pass.',
  'The stone circle in the garden is older than the building. Touch its crystal when you are ready.',
  'Fire burns, frost slows, lightning stuns and the void pulls. Frost first, then fire: the thermal shock hits harder.',
  'Jump when the Warden slams the ground. The shockwave runs along the earth, not the air.',
];
{ let k = Math.floor(Math.random() * LOAD_TIPS.length); const el = $('ldTip'); el.textContent = LOAD_TIPS[k];
  const iv = setInterval(() => { if (!$('loading').classList.contains('on')) return clearInterval(iv); el.style.opacity = 0; setTimeout(() => { k = (k + 1) % LOAD_TIPS.length; el.textContent = LOAD_TIPS[k]; el.style.opacity = 1; }, 600); }, 5200); }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let renderer, scene, camera, world, day, nature, water, post, player, audio, game, dust, flash, flashTarget, flight;
let physics, fx, destruct, spells, enemies;
let hp = 100, lastHurt = -99, hurtFx = 0;
let state = 'loading';
let qPending = null, prPending = false, govHold = 6, slowTicks = 0, resScale = 0.85, ftAvg = 1 / 60, ftTimer = 0, frames = 0, fpsShow = 0;
let vessa = null;
let exposure = 1.05, fade = 0, playTime = 0, completeShown = false;
const flashState = { on: false, pos: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1) };
const lagDir = new THREE.Vector3(0, 0, -1);
let hot = null, toastT = 0;
let dragLook = false;

async function boot() {
  const testCtx = document.createElement('canvas').getContext('webgl2');
  if (!testCtx) { $('err').style.display = 'grid'; $('loading').classList.remove('on'); return; }
  renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, q.maxPR));
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.info.autoReset = false;
  document.body.prepend(renderer.domElement);

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.05, 600);
  camera.layers.enable(LAYER_POOL); camera.layers.enable(LAYER_FX); camera.layers.enable(LAYER_FAR);
  scene.add(camera);

  setLoad(0.05, 'Weathering surfaces…'); await tick();
  const T = buildTextures(q); TEX = T;
  setLoad(0.35, 'Raising walls…'); await tick();
  const M = buildMaterials(T, q);
  world = new World(scene, M, T, q);
  setLoad(0.5, 'Letting the light in…'); await tick();
  day = new DayNight(renderer, scene, q);
  setLoad(0.6, 'Growing weeds…'); await tick();
  nature = buildNature(scene, world, M, T, q);
  setLoad(0.75, 'Filling the pool…'); await tick();
  water = new PoolWater(renderer, scene, camera, q);
  audio = new AudioSys();
  game = new Game(scene, world, M, water, audio);
  dust = buildDust(scene, q.dust);
  setLoad(0.8, 'Opening the sky…'); await tick();
  flight = new Flight(scene, camera, q); flight.world = world;
  flight.onFlap = (a) => audio.flap(a);
  setLoad(0.84, 'Waking the elements…'); await tick();
  await initPhysics();
  physics = new Physics(world);
  fx = new FX(scene, camera, audio);
  destruct = new Destruction(scene, physics, T, world, fx, audio, water);
  spells = new Spells({ scene, camera, fx, ph: physics, destruct, audio, water, game, world, flight });
  spells.onSelect = (i) => { updateSpellBar(true); vessa && vessa.setElement(SPELLS[i].color); };
  buildSpellBar();

  // flashlight with a light cookie and its own shadow
  flash = new THREE.SpotLight(0xfff0da, 0, 30, 0.46, 0.55, 2);
  flash.map = T.cookie;
  flash.castShadow = q.spotShadow > 0;
  flash.shadow.mapSize.set(q.spotShadow || 512, q.spotShadow || 512);
  flash.shadow.bias = -0.0006; flash.shadow.normalBias = 0.02;
  flash.shadow.camera.near = 0.15; flash.shadow.camera.far = 30;
  flash.layers.enableAll();
  flashTarget = new THREE.Object3D();
  scene.add(flash, flashTarget); flash.target = flashTarget;

  player = new Player(camera, renderer.domElement, world);
  vessa = new Vessa(scene);
  vessa.setElement(SPELLS[spells.sel].color);
  spells.charHand = () => (player.third && !flight.active ? vessa.handWorld() : null);
  syncView();
  player.onStep = (p, sprint) => audio.footstep(surfaceAt(p), sprint);
  vessa.onStep = (p, sprint) => audio.footstep(surfaceAt(p), sprint);
  player.onLand = (v) => audio.land(v);
  if (isTouch) bindTouchUI();
  enemies = new Enemies({ scene, ph: physics, fx, destruct, audio, T, world, camera, groupBody: G_BODY, groundAt: (x, z, y) => player.groundAt(x, z, y) });
  spells.enemies = enemies;
  enemies.fireField = spells;
  enemies.onPlayerHit = playerHit;
  enemies.onBanner = banner;
  enemies.onBoss = (w) => { $('boss').classList.toggle('on', !!w); if (w) { $('bossName').children[1].textContent = w.def.name; hud.bossGh = 1; } };
  enemies.onDamage = (dmg, crit) => { const c = $('cross'); c.classList.remove('hit', 'big'); void c.offsetWidth; c.classList.add('hit'); if (crit) c.classList.add('big'); comboHit(1); };
  enemies.onReaction = (rx) => comboReact(rx);
  setTimeout(cutVideos, 4000); // start fetching the cut-in clips once the game is up
  enemies.onAffinity = (e, el, k) => {
    const name = { fire: 'Fire', storm: 'Storm', frost: 'Frost', void: 'Void' }[el];
    toast(k > 1 ? `${e.def.name} is weak to ${name}` : `${e.def.name} resists ${name}`);
  };
  enemies.onShock = (c, p, r) => spells.shockwave(c, p, r);
  spells.onHitStop = (s) => { hitStop = Math.max(hitStop, s); };
  spells.onPlayerShock = (dir, e) => {
    if (flight.active) return;
    const v = Math.min(6, e * 0.45);
    player.vel.x += dir.x * v; player.vel.z += dir.z * v;
    if (player.onGround) player.vel.y += Math.min(2.6, e * 0.12);
  };
  enemies.onVictory = (secs) => {
    banner('Trial complete', `The Warden falls · ${Math.floor(secs / 60)} min ${Math.floor(secs % 60)} s`, '#8fe3d6');
    audio.chime(); hp = 100;
    try { const b = +localStorage.getItem('eclipse.trialBest') || 0; if (!b || secs < b) localStorage.setItem('eclipse.trialBest', String(secs)); } catch { /* storage unavailable */ }
  };

  post = new Post(renderer, scene, camera, q, T);
  water.resize(...drawSize());
  setLoad(0.9, 'Compiling shaders…'); await tick();
  camera.position.set(-9.2, 2.3, -6.5); camera.lookAt(2.5, 1.4, 6.5);
  renderer.compile(scene, camera);
  post.render(0.016, postState());
  setLoad(1, 'Ready'); await tick();
  T.puddleData = T.puddle.image.data;
  world.T = T;

  window.__eclipse = { vessa, renderer, scene, camera, post, day, water, world, game, player, flight, physics, fx, destruct, spells, enemies, get hp() { return hp; }, set hp(v) { hp = v; }, castSpell: () => castSpell(), simulate: (sec) => { const dt = 1 / 30; for (let i = 0; i < sec * 30; i++) { U.uTime.value += dt; player.update(dt); physics.setPlayer(player.pos); physics.step(dt); destruct.update(dt, player.pos); spells.update(dt, true); enemies.update(dt, player.pos, hp > 0, !player.onGround); fx.update(dt, camera); } }, toggleFly: () => toggleFly(), openCodex: (t) => openCodex(t), get codex() { return codex; }, get state() { return state; } };
  // keep progress across live page updates
  const hot = window.claude && window.claude.hot;
  const restore = (d) => {
    if (!d || !Array.isArray(d.found)) return;
    for (const id of d.found) { const it = game.items.find((i) => i.id === id); if (it) { game.found.add(id); it.group.visible = false; } }
    if (typeof d.time === 'number') day.time = d.time;
    buildTracker();
  };
  if (hot) {
    try { hot.snapshot(() => ({ found: [...game.found], time: day.time })); } catch { /* not available */ }
    try { if (hot.ready) hot.ready(restore); else restore(hot.data); } catch { /* not available */ }
  }
  buildTracker();
  bindUI();
  $('sQuality').value = $('sQuality2').value = qName;
  // totality: hold the diamond ring for a beat, then dissolve through black into the menu
  $('loading').classList.add('total'); $('loadmsg').textContent = 'Totality';
  await wait(1500);
  setState('menu');
  addEventListener('resize', onResize);
  requestAnimationFrame(loop);
  $('loading').classList.add('out');
  await wait(1000);
  $('loading').classList.remove('on', 'out', 'total');
  $('fade').style.opacity = 0;
}

function drawSize() { const v = renderer.getDrawingBufferSize(new THREE.Vector2()); return [v.x, v.y]; }
function onResize() {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  post.resize(); water.resize(...drawSize());
}
function applyPixelRatio() {
  renderer.setPixelRatio(Math.min(devicePixelRatio, q.maxPR) * resScale);
  post.resize(); water.resize(...drawSize());
}

function applyQuality(name, persist = true) {
  qName = name; q = QUALITY[name]; govHold = 6;
  if (persist) try { localStorage.setItem('eclipse.q', name); } catch { /* storage unavailable */ }
  $('sQuality').value = $('sQuality2').value = name;
  resScale = 0.85;   // start a little under the ceiling; the governor climbs if there is headroom
  renderer.setPixelRatio(Math.min(devicePixelRatio, q.maxPR) * resScale);
  // shadows
  const S = day.sun.shadow;
  if (S.mapSize.x !== q.sunShadow) { S.mapSize.set(q.sunShadow, q.sunShadow); if (S.map) { S.map.dispose(); S.map = null; } S.needsUpdate = true; }
  flash.castShadow = q.spotShadow > 0;
  if (q.spotShadow && flash.shadow.mapSize.x !== q.spotShadow) { flash.shadow.mapSize.set(q.spotShadow, q.spotShadow); if (flash.shadow.map) { flash.shadow.map.dispose(); flash.shadow.map = null; } }
  water.setQuality(q);
  post.build(q);
  water.resize(...drawSize());
  dust.geometry.setDrawRange(0, Math.min(q.dust, dust.geometry.attributes.position.count));
  nature.grass.count = Math.min(q.grass, nature.grass.instanceMatrix.count);
}

function surfaceAt(p) {
  if (!indoor(p)) return 'grass';
  const d = world.T.puddleData;
  const u = (((p.x / 24) % 1) + 1) % 1, v = (((p.z / 24) % 1) + 1) % 1;
  const i = (Math.floor(v * 256) * 256 + Math.floor(u * 256)) * 4;
  return d[i] > 60 ? 'wet' : 'tile';
}
function indoor(p) {
  return p.x > -22 && p.x < 22 && p.z > -16 && p.z < 10 && !(p.x < -12 && (p.z > 2 || p.z < -10));
}

function postState() {
  return {
    flashOn: flashState.on, flashPos: flashState.pos, flashDir: flashState.dir,
    fogCol: day.fog.color, volStrength: flight && flight.active ? 0 : 1, exposure, fade: 1, punch: cine.punch,
  };
}

// ---------------- UI ----------------
function setState(s) {
  state = s;
  $('menu').classList.toggle('on', s === 'menu');
  $('pause').classList.toggle('on', s === 'paused');
  $('complete').classList.toggle('on', s === 'complete');
  $('hud').classList.toggle('on', s === 'playing' || s === 'inspect');
  $('touch').classList.toggle('on', s === 'playing' || s === 'inspect');
  player.enabled = s === 'playing';
  if (s === 'paused') { $('sTime').value = day.time.toFixed(1); updateTimeLabel(); $('cFreeze').checked = day.paused; }
}
function lockPointer() {
  if (isTouch) return;
  const el = renderer.domElement;
  try {
    const p = el.requestPointerLock({ unadjustedMovement: false });
    if (p && p.catch) p.catch(() => { dragLook = true; });
  } catch { dragLook = true; }
}
function openCodex(type) {
  audio.start(world, water); audio.setVolume(+$('sVol').value);
  codex = codex || new Codex(renderer, TEX, audio);
  codex.$('cxBack').onclick = closeCodex;
  post.renderPass.scene = codex.scene; post.renderPass.camera = codex.camera; post.camera = codex.camera;
  codex.open(type);
  setState('codex');
}
function closeCodex() {
  codex.close();
  post.renderPass.scene = scene; post.renderPass.camera = camera; post.camera = camera;
  setState('menu');
}
const CODEX_FOG = new THREE.Color(0.02, 0.026, 0.032);
function startGame(fresh) {
  audio.start(world, water);
  audio.setVolume(+$('sVol').value);
  if (fresh) resetGame();
  setState('playing');
  lockPointer();
  if (fresh) {
    toast(isTouch ? 'Drag on the right to look. Tap Light for the flashlight.' : 'Press F to switch on the flashlight', 6);
  }
}
function resetGame() {
  if (flight.active) landNow();
  player.pos.set(-8.5, 0, -13.2); player.vel.set(0, 0, 0);
  player.yaw = player.tYaw = -Math.PI * 0.5 - 0.35; player.pitch = player.tPitch = -0.05;
  player.wake = 0; player.distance = 0;
  game.found.clear();
  for (const it of game.items) { it.group.visible = true; it.group.position.copy(it.home); it.group.rotation.set(0, it.homeRot, 0); it.group.scale.setScalar(1); it.glint.visible = true; }
  game.inspecting = null;
  spells.reset();
  enemies.clear(); hp = 100;
  playTime = 0; completeShown = false;
  flashState.on = false;
  day.time = 16.6;
  buildTracker();
  $('fade').style.transition = 'none'; $('fade').style.opacity = 1;
  requestAnimationFrame(() => { $('fade').style.transition = 'opacity 3s'; $('fade').style.opacity = 0; });
}
function buildTracker() {
  const n = game.found.size;
  $('tCount').textContent = `${n} / 5`;
  $('tList').innerHTML = ITEMS.map((it) => `<li class="${game.found.has(it.id) ? 'done' : ''}"></li>`).join('');
  [...$('tList').children].forEach((li, i) => { li.textContent = game.found.has(ITEMS[i].id) ? ITEMS[i].name : ITEMS[i].hint; });
}
function toast(msg, sec = 3) { $('toast').textContent = msg; $('toast').classList.add('on'); toastT = sec; }
function showCard(item) {
  const c = $('card');
  c.querySelector('h4').textContent = item.def.name;
  c.querySelector('.n').textContent = `Trace ${game.found.size} of 5`;
  c.querySelector('p').textContent = item.def.text;
  c.classList.add('on');
}
function updateTimeLabel() {
  const t = +$('sTime').value, h = Math.floor(t), m = Math.floor((t - h) * 60);
  $('tLabel').textContent = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
function bindUI() {
  $('bStart').onclick = () => startGame(true);
  $('bCodex').onclick = () => openCodex('sentinel');
  $('bResume').onclick = () => { setState('playing'); lockPointer(); audio.resume(); };
  $('bRestart').onclick = () => startGame(true);
  $('bQuit').onclick = () => { if (flight.active) landNow(); setState('menu'); $('bStart').textContent = 'Begin again'; };
  $('bKeep').onclick = () => { setState('playing'); lockPointer(); };
  $('bMenu').onclick = () => setState('menu');
  for (const id of ['sQuality', 'sQuality2']) $(id).onchange = (e) => applyQuality(e.target.value);
  for (const id of ['sVol', 'sVol2']) $(id).oninput = (e) => { $('sVol').value = $('sVol2').value = e.target.value; audio.setVolume(+e.target.value); };
  $('sTime').oninput = () => { day.time = +$('sTime').value; day.update(0, true); updateTimeLabel(); };
  $('cFreeze').onchange = (e) => { day.paused = e.target.checked; };
  $('cStats').onchange = (e) => $('stats').classList.toggle('on', e.target.checked);

  document.addEventListener('pointerlockchange', () => {
    player.locked = document.pointerLockElement === renderer.domElement;
    if (!player.locked && (state === 'playing' || state === 'inspect') && !dragLook) { if (state === 'inspect') closeInspect(); setState('paused'); }
  });
  document.addEventListener('pointerlockerror', () => { dragLook = true; toast('Drag with the mouse to look around', 4); });
  // drag-look fallback when pointer lock is unavailable (e.g. embedded frames)
  renderer.domElement.addEventListener('mousemove', (e) => {
    if (!dragLook || player.locked || state !== 'playing' || !(e.buttons & 1)) return;
    player.tYaw -= e.movementX * 0.004; player.tPitch = THREE.MathUtils.clamp(player.tPitch - e.movementY * 0.004, -1.5, 1.5);
  });
  renderer.domElement.addEventListener('mousedown', (e) => {
    if (state === 'inspect') { closeInspect(); return; }
    if (state !== 'playing') return;
    if (!player.locked && !dragLook) { lockPointer(); return; }
    if (!player.locked && !dragLook) return;
    if (e.button === 0) { if (hot) interact(); else if (player.locked || isTouch) castSpell(); }
    else if (e.button === 2) castSpell();
  });
  renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('wheel', (e) => { if (state === 'playing' && Math.abs(e.deltaY) > 2) spells.select(spells.sel + Math.sign(e.deltaY)); }, { passive: true });
  $('spellbar').addEventListener('pointerdown', (e) => { const el = e.target.closest('.slot'); if (el && state === 'playing') { e.stopPropagation(); spells.select(+el.dataset.i); } });
  addEventListener('keydown', (e) => {
    if (state === 'loading') return;
    if (e.code === 'Escape' && dragLook) { if (state === 'playing') setState('paused'); else if (state === 'paused') setState('playing'); }
    if (state === 'inspect' && (e.code === 'KeyE' || e.code === 'Space' || e.code === 'Enter')) { closeInspect(); return; }
    if (state !== 'playing') return;
    if (e.code === 'KeyF') toggleFlash();
    if (e.code === 'KeyE' && !flight.active) interact();
    if (e.code === 'KeyG') toggleFly();
    if (e.code === 'KeyV') toggleView();
    if (e.code === 'KeyQ') castSpell();
    const dg = /^Digit([1-4])$/.exec(e.code);
    if (dg) spells.select(+dg[1] - 1);
    if (e.code === 'KeyT') { day.time = (day.time + 1) % 24; day.update(0, true); toast(`Time passes… ${clockStr()}`, 2); }
    if (e.code === 'KeyP') $('stats').classList.toggle('on');
  });
  addEventListener('visibilitychange', () => { if (document.hidden && state === 'playing') setState('paused'); });
}
function bindTouchUI() {
  player.bindTouch($('stick'), $('knob'));
  const tap = (id, fn) => $(id).addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); fn(); }, { passive: false });
  tap('tbUse', () => (state === 'inspect' ? closeInspect() : interact()));
  tap('tbJump', () => { player.touch.jump = true; });
  tap('tbLight', toggleFlash);
  tap('tbRun', () => { player.touch.sprint = !player.touch.sprint; $('tbRun').classList.toggle('act', player.touch.sprint); });
  tap('tbPause', () => setState('paused'));
  tap('tbFly', toggleFly);
  tap('tbView', toggleView);
  tap('tbCast', castSpell);
  tap('tbSpell', () => spells.select(spells.sel + 1));
}
// ---------- spells ----------
const ICONS = {
  fire: '<path d="M7 25c-3-4-1-9 4-12 0 3 2 4 3 4-1-5 2-9 6-11-1 4 1 7 3 9 3 3 3 8 0 11-3 3-11 3-16-1z"/><path d="M13 22c0-3 2-4 3-6 1 3 3 4 3 6 0 2-1.5 3-3 3s-3-1-3-3z"/>',
  storm: '<path d="M19 3L8 17h7l-3 12 12-16h-7l2-10z"/>',
  void: '<circle cx="16" cy="16" r="5"/><ellipse cx="16" cy="16" rx="12" ry="5" transform="rotate(-25 16 16)"/><circle cx="16" cy="16" r="10" stroke-dasharray="2 4"/>',
  frost: '<path d="M16 3v26M5 9.5l22 13M27 9.5l-22 13M12 5l4 3 4-3M12 27l4-3 4 3M5 14l4.6-1.2L8.5 8.4M27 14l-4.6-1.2 1.1-4.4M5 18l4.6 1.2-1.1 4.4M27 18l-4.6 1.2 1.1 4.4"/>',
};
function buildSpellBar() {
  $('spellbar').innerHTML = SPELLS.map((s, i) => `<div class="slot" data-i="${i}" style="--c:${s.color}"><div class="sp"><span class="k">${i + 1}</span><svg viewBox="0 0 32 32">${ICONS[s.id]}</svg><div class="cd"></div><span class="t"></span></div><span class="nm">${s.short}</span><i class="pip"></i></div>`).join('');
  updateSpellBar(false);
}
let spellNameT = 0;
function updateSpellBar(announce) {
  [...$('spellbar').children].forEach((el, i) => el.classList.toggle('sel', i === spells.sel));
  const s = SPELLS[spells.sel];
  if (announce) { $('spellname').innerHTML = `<b style="color:${s.color}">${s.name}</b> · ${s.blurb}`; $('spellname').classList.add('on'); spellNameT = 2.4; }
  if ($('tbCast')) { $('tbCast').style.borderColor = s.color; $('tbCast').style.color = s.color; }
  $('cross').style.setProperty('--sc', s.color);
}
// ---------- combat ----------
let bannerT = 0;
function banner(title, sub, color) {
  if (title) $('bnTitle').textContent = title;
  $('banner').style.setProperty('--bc', color || (/Warden/.test(title) ? '#c496ff' : /fall/.test(title) ? '#ff7a5c' : '#e7c77c'));
  if (title) { $('banner').classList.remove('on'); void $('banner').offsetWidth; }
  $('bnSub').textContent = sub || '';
  $('banner').classList.toggle('sub', !title);
  $('banner').classList.add('on'); bannerT = title ? 3.2 : 2;
}
function playerHit(dmg, from, knock = 3) {
  if (state !== 'playing' || flight.active || hp <= 0) return;
  hp -= dmg; lastHurt = U.uTime.value; hud.hpHit = 0.3; hurtFx = Math.min(1, hurtFx + 0.35 + dmg / 40);
  audio.playerHurt(); fx.shake(0.25 + dmg / 60);
  const away = player.pos.clone().sub(from).setY(0);
  if (away.lengthSq() > 1e-4) { away.normalize(); player.vel.x += away.x * knock; player.vel.z += away.z * knock; player.vel.y = Math.max(player.vel.y, knock * 0.35); player.onGround = false; }
  if (hp <= 0) playerDown();
}
function playerDown() {
  hp = 0;
  $('fade').style.transition = 'opacity .8s'; $('fade').style.opacity = 1;
  setTimeout(() => {
    enemies.clear(); spells.reset();
    player.pos.set(18, 0, 14); player.pos.y = player.groundAt(18, 14, 5); player.vel.set(0, 0, 0);
    player.yaw = player.tYaw = Math.PI; player.pitch = player.tPitch = 0;
    hp = 100; hurtFx = 0;
    $('fade').style.transition = 'opacity 2.2s'; $('fade').style.opacity = 0;
    banner('You fall', 'The circle sleeps again. Touch the altar to retry.');
  }, 900);
}
// ---------- HUD (Aldermere style) ----------
const hud = { hpShown: 100, hpGh: 100, ghT: 0, hpHit: 0, bossGh: 1, bossGhT: 0, trial: false, txt: -1 };
let hpEls = null;
function updateHud(dt, live) {
  if (!hpEls) { const r = $('hp'); hpEls = { r, gh: r.querySelector('.gh'), fl: r.querySelector('.fl'), moon: r.querySelector('.moon'), num: r.querySelector('.info b') }; }
  if (hud.trial !== enemies.active) { hud.trial = enemies.active; document.body.classList.toggle('trial', hud.trial); }
  const showHp = enemies.active || hp < 100;
  hpEls.r.classList.toggle('on', showHp && live);
  const h = Math.max(0, hp);
  hud.hpShown += (h - hud.hpShown) * Math.min(1, dt * 14);
  if (h < hud.hpGh) { hud.ghT -= dt; if (hud.ghT <= 0) hud.hpGh = Math.max(h, hud.hpGh - dt * 45); } else { hud.hpGh = h; hud.ghT = 0.55; }
  if (hud.hpHit > 0) { hud.ghT = Math.max(hud.ghT, 0.45); hpEls.r.classList.remove('hit'); void hpEls.r.offsetWidth; hpEls.r.classList.add('hit'); hud.hpHit = 0; }
  if (showHp) {
    hpEls.fl.setAttribute('stroke-dasharray', `${hud.hpShown.toFixed(2)} 120`);
    hpEls.gh.setAttribute('stroke-dasharray', `${hud.hpGh.toFixed(2)} 120`);
    hpEls.moon.setAttribute('cx', (40 + 44 * hud.hpShown / 100).toFixed(2));
    const n = Math.ceil(h);
    if (n !== hud.txt) { hud.txt = n; hpEls.num.innerHTML = `${n}<small>/100</small>`; }
    hpEls.r.classList.toggle('low', h < 35);
  }
  const b = enemies.boss;
  if (b) {
    const f = Math.max(0, b.hp / b.maxHp);
    if (f < hud.bossGh) { hud.bossGhT -= dt; if (hud.bossGhT <= 0) hud.bossGh = Math.max(f, hud.bossGh - dt * 0.35); } else hud.bossGh = f;
    if (f < (hud._bf ?? 1)) hud.bossGhT = Math.max(hud.bossGhT, 0.5);
    hud._bf = f;
    $('bossHp').style.width = (f * 100).toFixed(2) + '%';
    $('bossGh').style.width = (hud.bossGh * 100).toFixed(2) + '%';
    const stag = b.state === 'stagger', post = stag ? 100 : Math.min(100, b.posture);
    $('bossPostL').style.width = $('bossPostR').style.width = (post / 2).toFixed(1) + '%';
    $('boss').classList.toggle('stag', stag);
    const ticks = $('boss').querySelectorAll('.tick');
    ticks[0].classList.toggle('gone', f < 0.66); ticks[1].classList.toggle('gone', f < 0.33);
    const phase = stag ? 'Staggered · strike now' : f < 0.6 ? 'Phase II · Wrath of the Warden' : '';
    if ($('bossPhase').textContent !== phase) $('bossPhase').textContent = phase;
  }
}
// third person: the spell mote and its light ride in her right hand; first person: in front of the view
function toggleView() { player.third = !player.third; syncView(); toast(player.third ? 'Third-person view' : 'First-person view', 1.6); }
function syncView() {
  const em = spells.hand.emitter;
  if (player.third) {
    vessa.handR.add(em); em.position.set(0, -0.05, 0.015);
    vessa.handR.add(spells.handLight); spells.handLight.position.copy(em.position);
  } else {
    camera.add(em); em.position.set(0.3, -0.25, -0.62);
    camera.add(spells.handLight); spells.handLight.position.copy(em.position);
    vessa.setVisible(false);
  }
}
function castSpell() {
  if (state !== 'playing') return;
  const sel = spells.sel;
  if (spells.cast()) { vessa.cast(new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion)); rec.v += (RECOIL[sel] || 1.5) * (player.third ? 0.5 : 1); const el = $('spellbar').children[sel]; el.classList.remove('fire'); void el.offsetWidth; el.classList.add('fire'); }
}
// ---------- sky-swift transformation ----------
function toggleFly() {
  if (state !== 'playing') return;
  if (flight.active) { landNow(true); return; }
  const from = player.pos.clone();
  if (indoor(from)) {
    // no room to spread wings inside: burst out above the garden
    from.set(5, 1.5, 16);
    $('fade').style.transition = 'none'; $('fade').style.opacity = 0.85;
    requestAnimationFrame(() => { $('fade').style.transition = 'opacity 1.2s'; $('fade').style.opacity = 0; });
  }
  from.y += 0.9;
  player.tYaw = player.yaw; player.tPitch = 0.3;
  flight.start(from, player.yaw, camera.position);
  document.body.classList.add('flying');
  audio.transform(true);
  $('tbFly') && $('tbFly').classList.add('act');
  toast(isTouch ? 'Sky-swift! Stick to steer and speed up · Jump to climb · Fly again to land'
    : 'Sky-swift! Mouse steers · W faster · Shift soar · Space climb · C dive · G to land', 7);
}
function landNow(fx = false) {
  const p = flight.pos.clone();
  let x = p.x, z = p.z;
  const overRoof = x > -23 && x < 23 && z > -17.5 && z < 11;
  const dx = x - 3, dz = z + 3, d = Math.hypot(dx, dz);
  if (overRoof) { x = 5; z = 15; } else if (d > 36) { x = 3 + dx / d * 36; z = -3 + dz / d * 36; }
  const far = overRoof || d > 36 || p.y > 40;
  if (fx && far) {
    $('fade').style.transition = 'none'; $('fade').style.opacity = 1;
    requestAnimationFrame(() => { $('fade').style.transition = 'opacity 1.4s'; $('fade').style.opacity = 0; });
  }
  flight.stop();
  flight.resetClouds();
  document.body.classList.remove('flying');
  day.sky.position.set(0, 0, 0);
  player.pos.set(x, player.groundAt(x, z, 60), z); player.vel.set(0, 0, 0);
  player.yaw = player.tYaw = flight.yaw; player.pitch = player.tPitch = 0;
  audio.flightSpeed = 0;
  if (fx) { audio.transform(false); toast(far ? 'You glide home and fold your wings.' : 'You fold your wings.', 3); }
  $('tbFly') && $('tbFly').classList.remove('act');
}
function toggleFlash() {
  flashState.on = !flashState.on;
  audio.click();
}
function interact() {
  if (!hot) return;
  if (hot.type === 'door') {
    const d = hot.door; d.target = d.target > 0.3 ? 0 : 1.6; d.moving = true; audio.creak(d.grp.position.clone().add(new THREE.Vector3(0, 1, 0)));
  } else if (hot.type === 'prop') {
    game.kick(hot.prop, player.lookDir().setY(0).normalize());
  } else if (hot.type === 'altar') {
    if (enemies.startTrial()) { hp = 100; toast('Survive three waves, then defeat the Warden. Spells: 1–4, cast with Q or click.', 6); }
  } else if (hot.type === 'item') {
    game.beginInspect(hot.item, camera);
    buildTracker();
    showCard(hot.item);
    setState('inspect');
    hot = null;
  }
}
function closeInspect() {
  if (state !== 'inspect') return;
  game.endInspect();
  $('card').classList.remove('on');
  setState('playing');
}
function clockStr() { const h = Math.floor(day.time), m = Math.floor((day.time - h) * 60); return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`; }

// ---------------- loop ----------------
let last = performance.now(), menuT = 0, hitStop = 0;
// cast recoil: the release is an angular impulse on the view (omega0 = J / I), returned by a damped
// spring (w = 15 rad/s, z = 0.5) so it kicks, overshoots slightly and settles in ~0.35 s
const rec = { x: 0, v: 0 }, RECOIL = [2.3, 1.2, 3.1, 1.6];
function stepRecoil(dt) {
  const n = Math.max(1, Math.ceil(dt * 15 / 0.35)), h = dt / n;
  for (let i = 0; i < n; i++) { rec.v += (-225 * rec.x - 15 * rec.v) * h; rec.x += rec.v * h; }
}

// ---------------------------------------------------------------- combo chain
// Every hit refreshes a 3 s window; a reaction counts as 3 hits. The chain adds +2 % damage per step
// (capped at +50 %), and each reaction refunds 30 % of every spell's remaining cooldown so weaving
// elements is how a chain is kept alive.
const COMBO_WINDOW = 3;
const TIERS = [[0, ''], [6, 'Kindled'], [14, 'Surging'], [26, 'Tempest'], [40, 'Totality']];
const combo = { n: 0, t: 0, tier: 0, best: 0, rx: [] };
function comboHit(w) {
  if (!live()) return;
  combo.n += w; combo.t = COMBO_WINDOW; combo.best = Math.max(combo.best, combo.n);
  enemies.comboMult = 1 + Math.min(0.5, combo.n * 0.02);
  const el = $('combo'); el.classList.add('on'); el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
  $('cbN').textContent = combo.n;
  let tier = 0; for (let i = 0; i < TIERS.length; i++) if (combo.n >= TIERS[i][0]) tier = i;
  if (tier !== combo.tier) { combo.tier = tier; el.dataset.tier = tier; $('cbTier').textContent = TIERS[tier][1]; if (tier > 0) audio.chime(); }
}
// Cinematic beat on every elemental reaction (film grammar, not decoration):
//  - time ramp: the world slows to 30 % and back over ~1 s, s(t) = 1 - 0.7 sin(pi t / T)^0.6 - a "speed
//    ramp", so the reaction is seen, not missed
//  - lens punch: a spring-driven zoom-in (x'' = -w^2 x - 2 zeta w x', w 9, zeta 0.45) plus radial blur
//  - letterbox: from Tempest up, 2.39:1 bars close in for the beat
const cine = { t: 9, dur: 1, zx: 0, zv: 0, punch: 0, bars: 0 };
// Live obstacles for the player's capsule: golems (mass ~ 900 kg * scale^3) and any debris
// big enough to stumble into (bounding radius >= 0.22 m). Pushes are momentum-split by mass.
function syncLiveCircles() {
  const C = world.circles;
  for (let i = C.length - 1; i >= 0; i--) if (C[i].live) C.splice(i, 1);
  for (const e of enemies.list || []) {
    if (!e.alive || !e.alive() || e.state === 'rise') continue;
    const s = e.height / 2.3;
    C.push({ live: true, x: e.pos.x, z: e.pos.z, r: e.radius * 0.9, y0: e.pos.y, y1: e.pos.y + e.height, mass: 900 * s * s * s,
      push: (dx, dz) => { e.pos.x += dx; e.pos.z += dz; } });
  }
  for (const f of destruct.frags) {
    if (!f.body || f.dying > 0 || !(f.rad >= 0.22)) continue;
    const t = f.body.translation(), m = f.mass || 50;
    C.push({ live: true, x: t.x, z: t.z, r: f.rad * 0.8, y0: t.y - f.rad, y1: t.y + f.rad, mass: m,
      push: (dx, dz) => { f.body.wakeUp(); f.body.applyImpulse({ x: dx * m * 40, y: 0, z: dz * m * 40 }, true); } });
  }
}
function cineKick(tier) {
  cine.t = 0; cine.dur = tier >= 2 ? 1.25 : 0.9;
  cine.zv += 1.4 + 0.35 * tier; cine.punch = Math.min(1, 0.6 + 0.15 * tier);
  if (tier >= 2) { const b = $('cine'); b.classList.add('on'); clearTimeout(cine.bars); cine.bars = setTimeout(() => b.classList.remove('on'), 1700); }
}
function cineScale(dt0) {
  if (cine.t >= cine.dur) return 1;
  cine.t += dt0;
  return 1 - 0.7 * Math.pow(Math.max(0, Math.sin(Math.PI * Math.min(1, cine.t / cine.dur))), 0.6);
}
function cineCamera(dt0) {
  // sprinting widens the view a touch (speed reads through peripheral flow); the punch zooms in
  const base = player.sprinting && !flight.active ? -0.06 : 0;
  const w = 9, z = 0.45;
  cine.zv += (-w * w * (cine.zx - 0) - 2 * z * w * cine.zv) * dt0; cine.zx += cine.zv * dt0;
  cine.punch *= Math.exp(-dt0 / 0.22);
  const zoom = 1 + cine.zx * 0.1 + (cine.base = (cine.base || 0) + (base - (cine.base || 0)) * Math.min(1, dt0 * 4));
  if (Math.abs(camera.zoom - zoom) > 1e-4) { camera.zoom = zoom; camera.updateProjectionMatrix(); }
}
function comboReact(rx) {
  comboHit(2);
  cineKick(combo.tier);
  audio.comboChime(combo.tier);
  cutIn(rx);
  for (let i = 0; i < spells.cool.length; i++) spells.cool[i] *= 0.7;
  const box = $('cbRx'), tag = document.createElement('div');
  tag.className = 'rx'; tag.style.setProperty('--rc', rx.color); tag.textContent = rx.name;
  box.prepend(tag); while (box.children.length > 3) box.lastChild.remove();
  setTimeout(() => tag.classList.add('old'), 1600);
}
// One clip per reaction, never shared, so each reads as its own event. Muted: the game's own
// mixed sound plays underneath. Shown at most once every 6 s per reaction and never two at once.
const CUT = {
  shock: ['Thermal Shock', 'σ = E·α·ΔT — the stone splits'],
  steam: ['Steam Burst', 'water flashes to steam, ×1600 volume'],
  plasma: ['Plasma Arc', 'ionised flame carries the current'],
  super: ['Superconduct', 'zero resistance, joints seized'],
  collapse: ['Collapse', 'every element falls inward'],
};
const cutLast = {}; let cutBusy = 0, cutVids = null;
function cutVideos() {
  if (cutVids) return cutVids;
  cutVids = {};
  const vf = $('cutin').querySelector('.vf'); vf.textContent = '';
  for (const k in CUT) {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.style.display = 'none';
    const ext = v.canPlayType('video/mp4; codecs="avc1.4D401F"') ? 'mp4' : 'webm'; // H.264 where available, VP9 otherwise
    v.src = new URL('cutin/' + k + '.' + ext, document.baseURI).href;
    vf.appendChild(v); cutVids[k] = v;
  }
  return cutVids;
}
function cutIn(rx) {
  const key = rx.key, now = performance.now() / 1000;
  if (!CUT[key] || now - (cutLast[key] || -99) < 6 || now < cutBusy) return;
  const box = $('cutin'), v = cutVideos()[key];
  if (!v || v.readyState < 2) return; // not loaded yet: skip rather than show a black frame
  for (const k in cutVids) cutVids[k].style.display = k === key ? 'block' : 'none';
  cutLast[key] = now; cutBusy = now + 2.2;
  box.style.setProperty('--rc', rx.color);
  box.querySelector('b').textContent = rx.name; box.querySelector('span').textContent = CUT[key][1];
  try { v.currentTime = 0; } catch { /* not loaded yet */ }
  const p = v.play(); if (p && p.catch) p.catch(() => {});
  box.classList.remove('on'); void box.offsetWidth; box.classList.add('on');
}
function comboUpdate(dt) {
  if (combo.n <= 0) return;
  combo.t -= dt;
  $('cbT').style.transform = `scaleX(${Math.max(0, combo.t / COMBO_WINDOW)})`;
  if (combo.t <= 0) {
    combo.n = 0; combo.tier = 0; enemies.comboMult = 1;
    const el = $('combo'); el.classList.remove('on'); el.dataset.tier = 0; $('cbRx').textContent = '';
  }
}
function live() { return state === 'playing' || state === 'inspect'; }
function loop(now) {
  requestAnimationFrame(loop);
  if (qPending) { applyQuality(qPending, false); qPending = null; resScale = 0.8; prPending = true; }
  if (prPending) { prPending = false; applyPixelRatio(); }
  const rawDt = (now - last) / 1000; last = now;
  const dt0 = Math.min(0.05, rawDt);
  // hit-stop: on a heavy impact the world freezes for a few frames (to 6 % speed) while the camera and
  // input stay live, the same trick fighting games use to sell mass on contact
  if (hitStop > 0) hitStop -= dt0;
  const dt = (hitStop > 0 ? dt0 * 0.06 : dt0) * (state === 'playing' ? cineScale(dt0) : 1);
  U.uTime.value += dt;
  renderer.info.reset();
  if (state === 'codex') {
    codex.update(dt0);
    post.render(dt0, { flashOn: false, flashPos: flashState.pos, flashDir: flashState.dir, fogCol: CODEX_FOG, volStrength: 0, exposure: 1.1, fade: 1 });
    audio.update(dt0, codex.camera, true, 1, false);
    return;
  }
  day.update(state === 'paused' ? 0 : dt);

  if (state === 'playing' || state === 'inspect') {
    playTime += dt;
    if (flight.active) flight.update(dt0, player, day, renderer.getPixelRatio());
    else { syncLiveCircles(); player.update(dt0); stepRecoil(dt0); camera.rotation.x += rec.x * 0.4; }
    camera.updateMatrixWorld();
    const showV = player.third && !flight.active;
    if (vessa.visible !== showV) vessa.setVisible(showV);
    if (showV) {
      const look = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      vessa.update(dt0, { pos: player.pos, vel: player.vel, onGround: player.onGround, aimYaw: player.yaw, aimPitch: player.pitch, aimDir: look, sprint: player.sprinting, wake: player.wake, cam: camera });
    }
    cineCamera(dt0);
  } else if (state === 'menu') {
    // slow cinematic drift through the pool hall
    menuT += dt * 0.025;
    const a = menuT * Math.PI * 2;
    camera.position.set(-9.2 + Math.sin(a) * 1.6, 2.3 + Math.sin(a * 2) * 0.25, -7.4 + Math.cos(a) * 0.9);
    camera.lookAt(2.5 + Math.sin(a * 0.7) * 2.5, 1.4, 6.5);
  }
  camera.updateMatrixWorld();
  flight.updateWorld(dt, day);

  // rigid bodies, spells and particle effects
  const live = state === 'playing' || state === 'inspect';
  if (live) {
    if (flight.active) physics.setPlayer(new THREE.Vector3(0, -60, 0)); else physics.setPlayer(player.pos);
    physics.step(dt);
    destruct.update(dt, player.pos);
    spells.update(dt, state === 'playing');
    enemies.update(dt, player.pos, state === 'playing' && !flight.active && hp > 0, !player.onGround);
    if (U.uTime.value - lastHurt > 5 && hp < 100 && hp > 0) hp = Math.min(100, hp + dt * 8);
    // standing in a ground fire: radiant + contact heat, scaled by the patch intensity
    const fI = flight.active ? 0 : spells.fireAt(player.pos);
    if (fI > 0.15 && hp > 0) {
      hp -= 10 * fI * dt; lastHurt = U.uTime.value; hurtFx = Math.min(1, hurtFx + dt * 1.5);
      if (!hud.fireWarned) { hud.fireWarned = true; toast('Burning ground. Step out of the flames'); }
      if (hp <= 0) playerDown();
    }
  } else spells.update(0, false);
  if (state !== 'paused') fx.update(live ? dt : 0, camera);
  comboUpdate(live ? dt0 : 0);

  // doors
  let shadowDirty = false;
  for (const d of world.doors) if (d.moving) { if (!world.updateDoor(d, dt)) d.moving = false; shadowDirty = true; }
  // props physics
  if (state === 'playing' || state === 'inspect') {
    game.stepProps(dt, player, (x, z, y) => player.groundAt(x, z, y));
    if (game.props.some((p) => p.sleep < 0.5) && (frames % 4 === 0)) shadowDirty = true;
  }
  if (destruct.awake > 0 && frames % 2 === 0) shadowDirty = true;
  if (shadowDirty) day.sun.shadow.needsUpdate = true;

  // flashlight follows view with a little lag
  const look = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  lagDir.lerp(look, 1 - Math.exp(-dt * 14)).normalize();
  if (player.third && vessa.visible) vessa.lanternWorld(flash.position).addScaledVector(lagDir, 0.05);
  else flash.position.copy(new THREE.Vector3(0.16, -0.18, 0.05).applyMatrix4(camera.matrixWorld));
  flashTarget.position.copy(flash.position).addScaledVector(lagDir, 6);
  const on = flashState.on && state !== 'menu';
  flash.intensity += ((on ? 46 : 0) - flash.intensity) * Math.min(1, dt * 18);
  flash.visible = flash.intensity > 0.05;
  flashState.pos.copy(flash.position); flashState.dir.copy(lagDir);
  const fsOn = { on, pos: flash.position, dir: lagDir };

  // flickering tube
  for (const f of world.flickers) {
    const tt = U.uTime.value;
    const lit = (Math.sin(tt * 1.7) > 0.3 && Math.random() > 0.08) || Math.random() > 0.985;
    f.on = lit;
    f.mesh.material.emissiveIntensity = lit ? 2.2 : 0.02;
    f.light.intensity = lit ? 3.5 : 0;
  }

  const res = game.update(dt, camera, fsOn);
  if (res === 'closed' && game.found.size === 5 && !completeShown) {
    completeShown = true;
    setTimeout(() => {
      $('cTime').textContent = `${Math.floor(playTime / 60)} min ${Math.floor(playTime % 60)} s`;
      $('cDist').textContent = `${Math.round(player.distance)} m`;
      if (document.pointerLockElement) document.exitPointerLock();
      setState('complete');
    }, 1600);
  }
  nature.updateWaterLeaves(U.uTime.value, dt, water.level);
  nature.grass.update(camera.position);

  // interaction target
  if (state === 'playing' && !flight.active) {
    hot = game.pick(camera);
    $('cross').classList.toggle('hot', !!hot);
    $('prompt').classList.toggle('on', !!hot);
    if (hot) $('prompt').lastElementChild.textContent = hot.label();
    $('prompt').firstElementChild.style.display = isTouch ? 'none' : '';
  } else { hot = null; $('prompt').classList.remove('on'); $('cross').classList.remove('hot'); }

  // shader uniforms that depend on the camera / flashlight
  const wu = water.uniforms;
  wu.uFlashOn.value = on ? 1 : 0; wu.uFlashPos.value.copy(flash.position); wu.uFlashDir.value.copy(lagDir);
  wu.uFogCol.value.copy(day.fog.color);
  wu.uSkyCol.value.copy(day.fog.color).lerp(new THREE.Color(0.45, 0.55, 0.65), day.dayFactor * 0.6);
  const du = dust.material.uniforms;
  du.uFlashOn.value = on ? 1 : 0; du.uFlashPos.value.copy(flash.position); du.uFlashDir.value.copy(lagDir);
  du.uPR.value = renderer.getPixelRatio();

  // eye adaptation (exposure follows indoor/outdoor and day/night)
  const inside = !flight.active && indoor(camera.position);
  const df = day.dayFactor;
  // interiors now receive only the sky they can see through openings (form-factor IBL), so the
  // eye opens ~1 stop indoors by day, as a photographer would (EV ~12 interior vs ~15 sunlit)
  const target = inside ? THREE.MathUtils.lerp(2.6, 1.75, df) : THREE.MathUtils.lerp(1.8, 0.95, df);
  exposure += (target - exposure) * Math.min(1, dt * 0.8);
  // her slit pupils open in the dark, as a cat's do (they follow the same adaptation)
  vessa.pupil = 0.1 + 0.8 * THREE.MathUtils.clamp((exposure - 0.9) / 1.6, 0, 1) * (flashState.on ? 0.7 : 1);
  vessa.M.lamp.color.setRGB(1, 0.62, 0.25).multiplyScalar(flashState.on ? 3 : 0.6);

  water.render([dust]);
  const ps = postState();
  post.render(dt, ps);

  audio.flightSpeed = flight.active ? flight.speed : 0;
  audio.update(dt, camera, inside, df, world.flickers[0] && world.flickers[0].on);

  // HUD
  if (toastT > 0) { toastT -= dt; if (toastT <= 0) $('toast').classList.remove('on'); }
  if (frames % 15 === 0) $('clock').textContent = clockStr();
  if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) $('banner').classList.remove('on'); }
  hurtFx = Math.max(0, hurtFx - dt * 1.2);
  $('hurt').style.opacity = (hurtFx * 0.9 + (hp < 35 ? 0.25 + 0.1 * Math.sin(U.uTime.value * 5) : 0)).toFixed(3);
  updateHud(dt, live);
  if (spellNameT > 0) { spellNameT -= dt; if (spellNameT <= 0) $('spellname').classList.remove('on'); }
  if (live) {
    const bar = $('spellbar').children;
    for (let i = 0; i < SPELLS.length; i++) {
      const p = spells.cool[i] / SPELLS[i].cd;
      if (bar[i]._p !== p) {
        if (bar[i]._p > 0 && p === 0) { bar[i].classList.remove('ready'); void bar[i].offsetWidth; bar[i].classList.add('ready'); }
        bar[i]._p = p; bar[i].style.setProperty('--p', p.toFixed(3)); bar[i].classList.toggle('cool', p > 0);
        const t = Math.ceil(spells.cool[i] * 10) / 10;
        bar[i].querySelector('.t').textContent = p > 0 ? (t >= 1 ? Math.ceil(t) : t.toFixed(1)) : '';
      }
    }
  }

  // adaptive resolution (keeps ~60 FPS)
  frames++;
  ftAvg += (rawDt - ftAvg) * 0.05;
  ftTimer += rawDt; if (state === 'playing') govHold -= rawDt;
  if (ftTimer > 1.2 && state !== 'loading') {
    ftTimer = 0;
    const fps = 1 / ftAvg;
    let ns = resScale;
    const minS = q.mobile ? 0.6 : 0.5;
    // react fast when the frame rate collapses, recover slowly so the scale doesn't oscillate
    if (fps < 40 && resScale > minS) ns = Math.max(minS, resScale - 0.15);
    else if (fps < 52 && resScale > minS) ns = Math.max(minS, resScale - 0.07);
    else if (fps > 58 && resScale < 1) ns = Math.min(1, resScale + 0.04);
    // applied at the start of the next frame: resizing the canvas after this frame's draw
    // clears it, which showed as a black flash every time the scale moved
    if (ns !== resScale) { resScale = ns; prPending = true; }
    // still slow at the lowest resolution: step the preset down once (and say so)
    // (not right after a load or a preset change, while shaders compile; not persisted, so a
    // passing hitch doesn't lower the saved setting)
    slowTicks = (govHold <= 0 && resScale <= minS + 1e-3 && fps < 45 && state === 'playing') ? slowTicks + 1 : 0;
    if (slowTicks >= 3) {
      slowTicks = 0;
      const down = { ultra: 'high', high: 'medium', mobile: 'medium', medium: 'low' }[qName];
      if (down) { qPending = down; toast(`Graphics lowered to ${down[0].toUpperCase() + down.slice(1)} to keep the game smooth`, 4); }
    }
    if ($('stats').classList.contains('on')) {
      const i = renderer.info;
      $('stats').textContent = `${fps.toFixed(0)} fps · ${(ftAvg * 1000).toFixed(1)} ms · res ${(resScale * 100).toFixed(0)}% · ${i.render.calls} calls · ${(i.render.triangles / 1000).toFixed(0)}k tris · ${qName}`;
    }
  }
}

boot().catch((e) => {
  console.error(e);
  $('loadmsg').textContent = 'Something went wrong while building the world: ' + e.message;
});
