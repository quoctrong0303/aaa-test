// Character Studio: asks the local engine server for characters and inspects the resulting GLB.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import '@fontsource/cinzel/500.css';
import '@fontsource/spectral/400.css';
import './studio.css';
import { setupDirector } from './director.js';

const $ = (id) => document.getElementById(id), canvas = $('view');
const r = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true }); r.setPixelRatio(Math.min(devicePixelRatio, 1.5)); r.toneMapping = THREE.AgXToneMapping; r.toneMappingExposure = 1.15; r.shadowMap.enabled = true;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(28, 1, 0.02, 60), orbit = new OrbitControls(cam, canvas); orbit.enableDamping = true; orbit.minDistance = 0.25; orbit.maxDistance = 12;
scene.background = new THREE.Color(0x17171c); scene.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.42;
const light = (c, i, x, y, z) => { const l = new THREE.DirectionalLight(c, i); l.position.set(x, y, z); scene.add(l); return l; };
const key = light(0xffe6cc, 3.0, 1.6, 3.2, 3.2); light(0x9fb8ff, 0.7, -3, 1.6, 2); light(0xbfd0ff, 3.2, -1.6, 2.8, -3.2); light(0xffb890, 1.6, 2.6, 1.8, -2.6);
key.castShadow = true; key.shadow.mapSize.set(2048, 2048); Object.assign(key.shadow.camera, { left: -1.6, right: 1.6, top: 2.3, bottom: -1, near: 0.5, far: 10 }); key.shadow.normalBias = 0.012; key.shadow.bias = -0.0003;
const floor = new THREE.Mesh(new THREE.CircleGeometry(2.2, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x24242b, roughness: 0.85 })); floor.receiveShadow = true; scene.add(floor);

const S = { root: null, mixer: null, clips: {}, clip: null, mode: 'Shaded', skel: null, meshes: [], morph: {}, manual: false, id: null }; window.studio = S;
const checker = (() => { const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d'); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { g.fillStyle = `hsl(${(x * 22) % 360} ${(x + y) % 2 ? 55 : 25}% ${(x + y) % 2 ? 62 : 28}%)`; g.fillRect(x * 32, y * 32, 32, 32); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; })();
const MODES = { Shaded: null, Clay: () => new THREE.MeshStandardMaterial({ color: 0x9a938a, roughness: 0.65 }), Wireframe: () => new THREE.MeshBasicMaterial({ color: 0x9fc4ff, wireframe: true }), UVs: () => new THREE.MeshStandardMaterial({ map: checker, roughness: 0.8 }), Normals: () => new THREE.MeshNormalMaterial() };
const VIEWS = { Full: [18, 4, 4.6, 0.93], Front: [0, 2, 4.6, 0.93], Side: [90, 2, 4.6, 0.93], Back: [180, 3, 4.6, 0.93], Bust: [22, 3, 1.75, 1.42], Face: [16, 1, 0.95, 1.625], Hands: [-40, 4, 1.6, 0.95] };

export function setMode(n) { S.mode = n; for (const m of S.meshes) { m.material = MODES[n] ? (m.userData.alt?.[n] || ((m.userData.alt ||= {})[n] = Object.assign(MODES[n](), { side: m.userData.mat.side }))) : m.userData.mat; } press('modes', n); }
const height = () => S.height || 1.78;
export function view(n, t = performance.now()) { const [y, p, d, h] = VIEWS[n], k = height() / 1.78, a = THREE.MathUtils.degToRad(y), b = THREE.MathUtils.degToRad(p); orbit.target.set(0, h * k, n === 'Face' ? 0.02 : 0); const hb = n === 'Face' && S.root?.getObjectByName('head'); if (hb) orbit.target.y = hb.getWorldPosition(new THREE.Vector3()).y + 0.06 * k; const asp = cam.aspect < 0.9 ? 0.9 / cam.aspect : 1; cam.position.set(Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)).multiplyScalar(d * k * asp).add(orbit.target); orbit.update(); press('cams', n); }
export function play(n) { const a = S.clips[n]; if (!a) return; for (const k in S.clips) if (k !== n) S.clips[k].fadeOut(0.25); a.reset().fadeIn(S.clip ? 0.25 : 0).play(); S.clip = n; press('clips', n); }
const press = (box, n) => { for (const b of $(box).children) b.setAttribute('aria-pressed', b.dataset.n === n); };
const row = (box, names, fn) => { $(box).replaceChildren(...names.map((n) => { const b = document.createElement('button'); b.type = 'button'; b.dataset.n = n; b.textContent = n[0].toUpperCase() + n.slice(1); b.onclick = () => fn(n); return b; })); };

export async function load(url, meta = {}) {
  const turn = (S.turn = (S.turn || 0) + 1), g = await new GLTFLoader().loadAsync(url); if (turn !== S.turn) return S; if (S.root) { scene.remove(S.root); S.skel && scene.remove(S.skel); S.root.traverse((o) => { o.geometry?.dispose(); }); }
  Object.assign(S, { root: g.scene, meshes: [], clips: {}, clip: null, morph: {}, id: meta.id, gltf: g }); scene.add(g.scene);
  g.scene.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.frustumCulled = false; o.userData.mat = o.material; S.meshes.push(o); if (/hair|lash/.test(o.material.name)) o.receiveShadow = false; for (const k in o.morphTargetDictionary || {}) (S.morph[k] ||= []).push([o, o.morphTargetDictionary[k]]); } });
  const box = new THREE.Box3().setFromObject(g.scene); S.height = meta.report?.stats?.height_m || (box.max.y - box.min.y) || 1.78;
  S.mixer = new THREE.AnimationMixer(g.scene); for (const c of g.animations) S.clips[c.name] = S.mixer.clipAction(c); S.skel = new THREE.SkeletonHelper(g.scene); S.skel.visible = false; S.skel.material.depthTest = false; scene.add(S.skel);
  row('clips', [...Object.keys(S.clips), 'rest pose'], (n) => (n === 'rest pose' ? (S.mixer.stopAllAction(), (S.clip = null), press('clips', n)) : play(n))); setMode(S.mode); play(S.clips.idle ? 'idle' : Object.keys(S.clips)[0]);
  $('morphs').replaceChildren(...Object.keys(S.morph).map((k) => { const l = document.createElement('label'), i = Object.assign(document.createElement('input'), { type: 'range', min: 0, max: 1, step: 0.01, value: 0 }); i.oninput = () => setMorph(k, +i.value); l.append(k, i); return l; }));
  stats(meta); $('dl').href = url; $('dl').download = `${meta.id || 'character'}.glb`; $('play').hidden = !meta.report || !meta.id || meta.playable === false; $('play').href = `./index.html?hero=${encodeURIComponent(meta.id || '')}`; return S;
}
export const setMorph = (k, v) => S.morph[k]?.forEach(([m, i]) => (m.morphTargetInfluences[i] = v));
function stats(meta) {
  let tri = 0, ver = 0; for (const m of S.meshes) { tri += (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3; ver += m.geometry.attributes.position.count; }
  const joints = new Set(S.meshes.flatMap((m) => m.skeleton?.bones || [])).size, rows = { Triangles: tri.toLocaleString('en'), Vertices: ver.toLocaleString('en'), Materials: new Set(S.meshes.map((m) => m.userData.mat)).size, Joints: joints, Clips: Object.keys(S.clips).length, ...(meta.report ? { 'File size': `${meta.report.stats.glb_mb} MB`, 'Build time': `${Math.round(meta.report.seconds)} s` } : {}), ...(meta.engine ? { Engine: meta.engine } : {}) };
  $('stats').replaceChildren(...Object.entries(rows).flatMap(([k, v]) => [Object.assign(document.createElement('dt'), { textContent: k }), Object.assign(document.createElement('dd'), { textContent: v })]));
  $('checks').replaceChildren(...(meta.report?.checks || []).map((c) => Object.assign(document.createElement('li'), { textContent: c.name, title: c.detail, className: c.ok ? '' : 'bad' })));
}

// ---------- engine server ----------
const api = async (p, o) => { const x = await fetch(`/api/character/${p}`, o); const j = await x.json().catch(() => ({ error: `Server answered ${x.status}` })); if (!x.ok) throw new Error(j.error || x.statusText); return j; };
let job = null; $('modes2').addEventListener('click', () => { if (refresh.later) { refresh.later = false; refresh().catch(fail); } });
async function refresh(open) {
  let list; try { list = await api('list'); } catch { list = await fetch('./characters/index.json').then((x) => x.json()).catch(() => []); }
  $('list').replaceChildren(...list.map((c) => { const li = document.createElement('li'), b = document.createElement('button'); b.type = 'button'; b.textContent = c.prompt || c.id; b.title = `${c.engine}: ${c.prompt || c.id}`; b.onclick = () => show(c); li.append(b); return li; }));
  const c = list.find((x) => x.id === open) || (!S.root && list[0]); if (c) await show(c);
}
const show = async (c) => { try { const spec = await fetch(`./characters/${c.id}/spec.json`).then((x) => (x.ok ? x.json() : null)).catch(() => null); $('ignored').textContent = c.engine === 'blender' && spec?.unused?.length ? `Words with no effect: ${spec.unused.join(', ')}` : ''; const report = await fetch(`./characters/${c.id}/report.json`).then((x) => (x.ok ? x.json() : null)).catch(() => null); await load(`./characters/${c.id}/character.glb`, { ...c, report }); } catch (e) { fail(e); } };
const fail = (e) => { $('job').hidden = false; $('stop').hidden = true; $('stage').className = 'err'; $('stage').textContent = e.message; };
const busy = (on) => { $('go').disabled = on; $('job').hidden = !on; $('stop').hidden = !on; $('stage').className = ''; };
$('form').onsubmit = async (e) => {
  e.preventDefault(); busy(true); $('bar').value = 0; $('stage').textContent = 'Starting'; $('stage').className = '';
  try {
    const file = $('file').files[0]; let upload = null; if (file) upload = (await api('upload', { method: 'POST', headers: { 'content-type': 'model/gltf-binary' }, body: file })).upload;
    const j = await api('generate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: $('prompt').value, engine: $('engine').value, upload }) }); job = j.id;
    const done = await new Promise((ok, no) => { const es = new EventSource(`/api/character/jobs/${j.id}`); es.onmessage = (m) => { const s = JSON.parse(m.data); $('bar').value = s.progress; $('stage').textContent = s.label; if (s.state === 'done') { es.close(); ok(s); } else if (s.state === 'failed') { es.close(); no(new Error(s.error)); } }; });
    busy(false); await refresh(done.id);
  } catch (err) { busy(false); fail(err); } job = null;
};
$('stop').onclick = () => job && api(`jobs/${job}`, { method: 'DELETE' }).catch(fail);
api('status').then((s) => { $('engines').textContent = s.blender ? `Blender ${s.blender.version} is ready.` : 'Blender was not found. Set BLENDER_PATH or unpack it to D:\\Blender, then restart the dev server.'; $('go').disabled = !s.blender && $('engine').value !== 'external'; }).catch(() => { $('engines').textContent = 'Generation needs the dev server (npm run dev). Finished characters can still be inspected.'; $('go').disabled = true; });

row('modes', [...Object.keys(MODES), 'Skeleton'], (n) => { if (n === 'Skeleton') { S.skel.visible = !S.skel.visible; $('modes').lastChild.setAttribute('aria-pressed', S.skel.visible); } else setMode(n); }); row('cams', Object.keys(VIEWS), (n) => view(n));
const resize = () => { r.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); }; addEventListener('resize', resize); resize(); view('Full');
let last = performance.now(), blinkT = 2; r.setAnimationLoop((t) => { const dt = Math.min(0.05, (t - last) / 1000); last = t; if (S.manual) return; S.mixer?.update(dt); if (S.morph.blink && S.clip) { blinkT -= dt; const k = blinkT < 0 ? Math.sin(Math.min(1, -blinkT / 0.16) * Math.PI) : 0; if (blinkT < 0) setMorph('blink', k); if (blinkT < -0.16) { setMorph('blink', 0); blinkT = 2 + Math.random() * 3.5; } } orbit.update(); r.render(scene, cam); });

// Contact sheet for visual checks: cells are [clip, time, view or [yaw, pitch, dist, height], mode?].
S.sheet = (cells, cols = 4) => {
  S.manual = true; for (const id of ['make', 'look']) $(id).style.display = 'none'; const W = innerWidth, H = innerHeight, rows = Math.ceil(cells.length / cols), w = W / cols, h = H / rows; r.setScissorTest(true); const asp = cam.aspect;
  cells.forEach(([clip, time, v, mode, morphs = {}], i) => { S.mixer.stopAllAction(); if (clip) { const a = S.clips[clip]; a.reset().setEffectiveWeight(1).play(); a.time = 0; S.mixer.setTime(time); } for (const k in S.morph) setMorph(k, morphs[k] || 0); setMode(mode || 'Shaded'); cam.aspect = w / h; cam.updateProjectionMatrix(); if (Array.isArray(v)) { VIEWS._ = v; view('_'); } else view(v); const x = (i % cols) * w, y = H - (Math.floor(i / cols) + 1) * h; r.setViewport(x, y, w, h); r.setScissor(x, y, w, h); scene.updateMatrixWorld(true); r.render(scene, cam); });
  r.setScissorTest(false); r.setViewport(0, 0, W, H); cam.aspect = asp; cam.updateProjectionMatrix(); delete VIEWS._; return 'ok';
};

/** Pictures for the visual critic, in the bind pose, plus what can be measured from them. */
const SHOT = { front: 'Front', side: 'Side', back: 'Back', three_quarter: 'Full', face: 'Face' }, GW = 96, GH = 128;
function grid(px, w, h, inside) { let x0 = w, x1 = 0, y0 = h, y1 = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inside(px, (y * w + x) * 4)) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } if (y1 <= y0) return null; const g = new Uint8Array(GW * GH), k = (y1 - y0 + 1) / GH, cx = (x0 + x1) / 2; for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) { const x = Math.round(cx + (i - GW / 2 + 0.5) * k), y = Math.floor(y0 + (j + 0.5) * k); if (x >= 0 && x < w && inside(px, (y * w + x) * 4)) g[j * GW + i] = 1; } return g; }
const pixels = (src, w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(src, 0, 0, w, h); return g.getImageData(0, 0, w, h).data; };
async function capture(views, concept) {
  const keep = { bg: scene.background, ratio: r.getPixelRatio(), size: r.getSize(new THREE.Vector2()), pos: cam.position.clone(), aim: orbit.target.clone(), asp: cam.aspect, clip: S.clip, mode: S.mode, skel: S.skel.visible }, shots = [], metrics = { dark: null, overlap: null }, W = 768, H = 1024; S.manual = true;
  try {
    S.mixer.stopAllAction(); for (const k in S.morph) setMorph(k, 0); S.root.traverse((o) => o.isSkinnedMesh && o.skeleton.pose()); setMode('Shaded'); S.skel.visible = false; scene.background = new THREE.Color(0xa8a8ac); r.setPixelRatio(1); r.setSize(W, H, false); cam.aspect = W / H; cam.updateProjectionMatrix(); floor.visible = false; S.root.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(S.root, true), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3()), tan = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    for (const v of views) {
      view(SHOT[v]); if (v !== 'face') { const wide = v === 'side' ? size.z : v === 'three_quarter' ? Math.hypot(size.x, size.z) * 0.8 : size.x, away = Math.max(size.y, wide / cam.aspect) * 0.54 / tan + Math.max(size.x, size.z) * 0.25; cam.position.sub(orbit.target).setLength(away).add(mid); orbit.target.copy(mid); orbit.update(); } scene.updateMatrixWorld(true); r.render(scene, cam); shots.push({ view: v, blob: await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.9)) }); if (v !== 'front') continue;
      const seen = pixels(canvas, W / 2, H / 2), white = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, side: THREE.DoubleSide }); scene.background = new THREE.Color(0); scene.overrideMaterial = white; r.render(scene, cam); const mask = pixels(canvas, W / 2, H / 2); scene.overrideMaterial = null; scene.background = new THREE.Color(0xa8a8ac); white.dispose();
      let n = 0, dark = 0; for (let i = 0; i < mask.length; i += 4) if (mask[i] > 127) { n++; if (0.2126 * seen[i] + 0.7152 * seen[i + 1] + 0.0722 * seen[i + 2] < 30) dark++; } if (n) metrics.dark = dark / n;
      if (concept) { const im = new Image(); im.src = concept; await im.decode(); const w = 384, h = Math.round((w * im.naturalHeight) / im.naturalWidth), px = pixels(im, w, h), at = (i) => [px[i], px[i + 1], px[i + 2]], cs = [at(8 * w * 4 + 32), at((9 * w - 8) * 4)], bg = [0, 1, 2].map((k) => (cs[0][k] + cs[1][k]) / 2), A = grid(px, w, h, (p, i) => Math.abs(p[i] - bg[0]) + Math.abs(p[i + 1] - bg[1]) + Math.abs(p[i + 2] - bg[2]) > 66), B = grid(mask, W / 2, H / 2, (p, i) => p[i] > 127); if (A && B) { let and = 0, or = 0; for (let i = 0; i < A.length; i++) { and += A[i] & B[i]; or += A[i] | B[i]; } metrics.overlap = and / or; } }
    }
  } finally { floor.visible = true; scene.background = keep.bg; r.setPixelRatio(keep.ratio); r.setSize(keep.size.x, keep.size.y, false); cam.aspect = keep.asp; cam.updateProjectionMatrix(); cam.position.copy(keep.pos); orbit.target.copy(keep.aim); orbit.update(); press('cams', 'Full'); setMode(keep.mode); S.skel.visible = keep.skel; S.clip = null; if (keep.clip) play(keep.clip); S.manual = false; }
  return { shots, metrics };
}
S.load = load; S.capture = capture; const q = new URLSearchParams(location.search); setupDirector({ S, load, capture }).catch(fail); if (!q.has('project')) refresh(q.get('id')).catch(fail); else refresh.later = true;
