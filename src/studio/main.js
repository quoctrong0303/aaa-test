// Character Studio: description -> FLUX concept -> Hunyuan3D-2.1 mesh -> auto-rig -> GLB -> game.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { extractMesh, buildCharacter, exportGLB } from './build.js';
import { saveCharacter, clearCharacter } from '../charstore.js';

const $ = (id) => document.getElementById(id);
const inViewer = !!window.claude || /(^|\.)claude(usercontent)?\.(ai|com)$/.test(location.hostname);
if (inViewer) $('sandboxNote').hidden = false;

// ---------------------------------------------------------------- viewer
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setClearColor(0x000000, 0);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.VSMShadowMap;
const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;
const camera = new THREE.PerspectiveCamera(32, 1, 0.02, 50);
camera.position.set(1.4, 1.0, 2.6);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.target.set(0, 0.55, 0); controls.minDistance = 0.4; controls.maxDistance = 8;
// three-point light: warm key with soft shadows, cool rim from behind, low fill
const key = new THREE.DirectionalLight(0xfff1dc, 2.6); key.position.set(2.2, 3.4, 2.4);
key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 6; key.shadow.blurSamples = 16; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.01;
Object.assign(key.shadow.camera, { left: -1.4, right: 1.4, top: 2, bottom: -0.4, near: 0.5, far: 9 });
const rim = new THREE.DirectionalLight(0x9fdcff, 2.2); rim.position.set(-2.4, 2.2, -2.8);
const fill = new THREE.HemisphereLight(0xcfe6ff, 0x2a2420, 0.35);
scene.add(key, rim, fill);
const ground = new THREE.Mesh(new THREE.CircleGeometry(3, 64).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.45 }));
ground.receiveShadow = true; scene.add(ground);
const ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.635, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x6cc9c3, transparent: true, opacity: 0.35 }));
ring.position.y = 0.001; scene.add(ring);
const stage = new THREE.Group(); scene.add(stage);

function resize() {
  const r = canvas.getBoundingClientRect();
  renderer.setSize(r.width, r.height, false);
  camera.aspect = r.width / Math.max(1, r.height); camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(canvas);

// ---------------------------------------------------------------- state
const S = { image: null, raw: null, rawName: 'character', mesh: null, rig: null, char: null, rigged: false, glb: null, view: 'tex', bones: false, pose: false, spin: true, helper: null };
let current = null; // object on the stage
const clay = new THREE.MeshStandardMaterial({ color: 0xb9b4aa, roughness: 0.62 });

function frame(obj) {
  const box = new THREE.Box3().setFromObject(obj), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const h = Math.max(size.y, size.x * 0.8);
  controls.target.set(c.x, c.y, c.z);
  const d = h / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) * 1.25;
  camera.position.set(c.x + d * 0.42, c.y + h * 0.12, c.z + d * 0.9);
  ring.scale.setScalar(Math.max(0.5, Math.max(size.x, size.z) * 0.85));
  key.shadow.camera.top = h * 1.3; key.shadow.camera.left = -h; key.shadow.camera.right = h; key.shadow.camera.updateProjectionMatrix();
}

function show(obj, fit = true) {
  if (current) stage.remove(current);
  if (S.helper) { scene.remove(S.helper); S.helper = null; }
  current = obj; stage.add(obj); stage.rotation.y = 0;
  obj.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.userData.mat ??= o.material; if (o.isSkinnedMesh && !o.geometry.attributes.color) weightColours(o.geometry); } });
  // a model off the ground or off centre is moved onto the turntable
  const box = new THREE.Box3().setFromObject(obj), c = box.getCenter(new THREE.Vector3());
  obj.position.x -= c.x; obj.position.z -= c.z; obj.position.y -= box.min.y;
  applyView();
  if (S.bones && S.char) toggleBones(true);
  if (fit) frame(obj);
  $('hint').hidden = true;
  stats();
}

const PALETTE = ['#e05a47', '#e8a23c', '#d9d24a', '#7fc04f', '#3fb6a0', '#3a8fd9', '#6a63d6', '#b45bc9', '#d95a9a'].map((c) => new THREE.Color(c));
function weightColours(g) {
  const J = g.attributes.skinIndex, W = g.attributes.skinWeight, n = J.count, col = new Float32Array(n * 3), c = new THREE.Color(), white = new THREE.Color(1, 1, 1);
  for (let i = 0; i < n; i++) { let k = 0; for (let j = 1; j < 4; j++) if (W.getComponent(i, j) > W.getComponent(i, k)) k = j;
    c.copy(PALETTE[J.getComponent(i, k) % PALETTE.length]).lerp(white, 1 - W.getComponent(i, k)); col.set([c.r, c.g, c.b], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

function applyView() {
  if (!current) return;
  current.traverse((o) => {
    if (!o.isMesh) return;
    const base = o.userData.mat;
    if (S.view === 'tex') o.material = base;
    else if (S.view === 'clay') o.material = o.isSkinnedMesh ? Object.assign(clay.clone(), { vertexColors: false }) : clay;
    else o.material = new THREE.MeshStandardMaterial({ vertexColors: !!o.geometry.attributes.color, color: o.geometry.attributes.color ? 0xffffff : 0x888888, roughness: 0.8 });
  });
}

function stats() {
  let tris = 0, verts = 0, tex = new Set(), skinned = false, bones = 0;
  current?.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3; verts += g.attributes.position.count;
    const m = o.userData.mat || o.material; for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap']) if (m[k]) tex.add(m[k].image?.width + '²');
    if (o.isSkinnedMesh) { skinned = true; bones = o.skeleton.bones.length; }
  });
  const size = current ? new THREE.Box3().setFromObject(current).getSize(new THREE.Vector3()) : null;
  $('stats').textContent = current ? `${Math.round(tris).toLocaleString()} triangles · ${verts.toLocaleString()} vertices · textures ${[...tex].join(', ') || 'none'} · ${size.y.toFixed(2)} high${skinned ? ` · ${bones} joints` : ''}` : '';
}

for (const b of document.querySelectorAll('.seg [data-v]')) b.onclick = () => {
  S.view = b.dataset.v;
  for (const x of document.querySelectorAll('.seg [data-v]')) x.setAttribute('aria-pressed', x === b);
  applyView();
};
function toggleBones(on) {
  S.bones = on; $('tBones').setAttribute('aria-pressed', on);
  if (S.helper) { scene.remove(S.helper); S.helper = null; }
  const sk = findSkinned();
  if (on && sk) { S.helper = new THREE.SkeletonHelper(sk.skeleton.bones[0]); S.helper.material.depthTest = false; S.helper.material.linewidth = 2; scene.add(S.helper); }
}
$('tBones').onclick = () => toggleBones(!S.bones);
$('tPose').onclick = () => { S.pose = !S.pose; $('tPose').setAttribute('aria-pressed', S.pose); if (!S.pose) resetPose(); };
$('tSpin').onclick = () => { S.spin = !S.spin; $('tSpin').setAttribute('aria-pressed', S.spin); };
const findSkinned = () => { let s = null; current?.traverse((o) => { if (o.isSkinnedMesh) s = o; }); return s; };

// ---- pose test: a walk cycle on the fitted joints (rest rotations are identity)
function resetPose() { const sk = findSkinned(); sk?.skeleton.bones.forEach((b) => b.quaternion.identity()); }
function pose(t) {
  const sk = findSkinned(); if (!sk) return;
  const B = Object.fromEntries(sk.skeleton.bones.map((b) => [b.name, b]));
  const w = t * 5.2, s = Math.sin(w), c = Math.cos(w);
  const set = (n, x, y, z) => B[n]?.rotation.set(x, y, z);
  set('thighR', -0.5 * s, 0, 0); set('thighL', 0.5 * s, 0, 0);
  set('shinR', 0.55 * Math.max(0, c), 0, 0); set('shinL', 0.55 * Math.max(0, -c), 0, 0);
  set('footR', 0.25 * s, 0, 0); set('footL', -0.25 * s, 0, 0);
  set('armR', 0.45 * s, 0, -0.35); set('armL', -0.45 * s, 0, 0.35);
  set('foreR', -0.3 - 0.2 * Math.max(0, s), 0, 0); set('foreL', -0.3 - 0.2 * Math.max(0, -s), 0, 0);
  set('spine', 0.04, 0.12 * s, 0); set('chest', 0.03, 0.1 * s, 0); set('head', -0.05, -0.2 * s + 0.25 * Math.sin(t * 0.9), 0.05 * c);
  set('hips', 0, -0.08 * s, 0.03 * c);
  ['tail0', 'tail1', 'tail2', 'tail3', 'tail4'].forEach((n, i) => set(n, 0.06, 0.22 * Math.sin(w * 0.5 - i * 0.7), 0));
  set('wing1R', 0, 0.2, -0.4 * Math.sin(t * 7)); set('wing1L', 0, -0.2, 0.4 * Math.sin(t * 7));
  set('wing2R', 0, 0, -0.3 * Math.sin(t * 7 - 0.6)); set('wing2L', 0, 0, 0.3 * Math.sin(t * 7 - 0.6));
}

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;
  if (S.spin && current) stage.rotation.y += dt * 0.35;
  if (S.pose) pose(t);
  controls.update();
  renderer.render(scene, camera);
});

// ---------------------------------------------------------------- steps
const loader = new GLTFLoader();
const parse = (buf) => new Promise((res, rej) => loader.parse(buf.slice(0), '', res, rej));
const mark = (id, st) => { $(id).classList.toggle('done', st === 'done'); $(id).classList.toggle('busy', st === 'busy'); };
const status = (id, txt, err = false) => { $(id).textContent = txt; $(id).classList.toggle('err', err); };
const token = () => $('token').value.trim() || undefined;
const sandboxMsg = 'Hugging Face cannot be reached from inside the Claude viewer. Run the studio from npm run dev or any web server, or open a GLB.';

function setImage(blob) {
  S.image = blob;
  const url = URL.createObjectURL(blob);
  $('drop').innerHTML = ''; const img = new Image(); img.src = url; img.alt = 'Reference image'; $('drop').append(img);
  mark('sImg', 'done'); $('bGen').disabled = false;
}
$('drop').onclick = () => $('imgFile').click();
$('drop').onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('imgFile').click(); } };
$('imgFile').onchange = () => { const f = $('imgFile').files[0]; if (f) setImage(f); };
for (const ev of ['dragover', 'dragenter']) $('drop').addEventListener(ev, (e) => { e.preventDefault(); $('drop').classList.add('over'); });
for (const ev of ['dragleave', 'drop']) $('drop').addEventListener(ev, () => $('drop').classList.remove('over'));
$('drop').addEventListener('drop', (e) => { e.preventDefault(); const f = [...e.dataTransfer.files].find((x) => x.type.startsWith('image/')); if (f) setImage(f); });

const hfLabel = (m, what) => m.queue && m.position != null ? `${what}: queued, position ${m.position + 1}${m.eta ? `, about ${Math.round(m.eta)} s` : ''}` : (m.progress_data?.[0]?.desc ? `${what}: ${m.progress_data[0].desc}` : `${what}: running on the GPU…`);

$('bConcept').onclick = async () => {
  const desc = $('desc').value.trim(); if (!desc) return status('conceptStatus', 'Describe the character first.', true);
  $('bConcept').disabled = true; mark('sDesc', 'busy'); status('conceptStatus', 'Connecting to FLUX.1 [schnell]…');
  try {
    const { generateConcept } = await import('./hf.js');
    const blob = await generateConcept(desc, { token: token(), onStatus: (m) => status('conceptStatus', hfLabel(m, 'Drawing')) });
    setImage(blob); mark('sDesc', 'done'); status('conceptStatus', 'Reference drawn. Check it shows the whole body from the front, then generate.');
  } catch (e) { mark('sDesc'); status('conceptStatus', inViewer ? sandboxMsg : 'Drawing failed: ' + e.message, true); }
  $('bConcept').disabled = false;
};

let genTimer = 0;
$('bGen').onclick = async () => {
  if (!S.image) return;
  $('bGen').disabled = true; mark('sGen', 'busy'); status('genStatus', 'Connecting to Hunyuan3D-2.1…');
  const t0 = performance.now(); $('genBar').style.width = '2%';
  clearInterval(genTimer); genTimer = setInterval(() => { const s = (performance.now() - t0) / 1000; $('genBar').style.width = Math.min(95, s / 1.4) + '%'; }, 500);
  try {
    const { imageTo3D } = await import('./hf.js');
    const r = await imageTo3D(S.image, { token: token(), steps: +$('steps').value, guidance: +$('guid').value, seed: +$('seed').value, octree: +$('oct').value, onStatus: (m) => status('genStatus', hfLabel(m, 'Generating')) });
    await loadRaw(r.glb, 'generated');
    status('genStatus', `Model ready in ${Math.round((performance.now() - t0) / 1000)} s. Next: rig it.`);
    mark('sGen', 'done');
  } catch (e) { mark('sGen'); status('genStatus', inViewer ? sandboxMsg : 'Generation failed: ' + e.message, true); }
  clearInterval(genTimer); $('genBar').style.width = '100%'; $('bGen').disabled = false;
};

$('bOpen').onclick = () => $('glbFile').click();
$('glbFile').onchange = async () => {
  const f = $('glbFile').files[0]; if (!f) return;
  try { await loadRaw(await f.arrayBuffer(), f.name.replace(/\.(glb|gltf)$/i, '')); mark('sGen', 'done'); status('genStatus', `Opened ${f.name}.`); }
  catch (e) { status('genStatus', 'Could not read that file: ' + e.message, true); }
};

async function loadRaw(buf, name) {
  const g = await parse(buf);
  let skinned = null; g.scene.traverse((o) => { if (o.isSkinnedMesh) skinned = o; });
  const ours = skinned && ['hips', 'head', 'handR', 'footL'].every((n) => skinned.skeleton.getBoneByName(n));
  S.raw = buf; S.rawName = name; S.char = null; S.glb = null; S.rigged = !!ours;
  if (ours) { S.glb = buf; S.char = g.scene; mark('sRig', 'done'); status('rigStatus', 'This file already has the game skeleton.'); }
  else { S.mesh = extractMesh(g.scene); mark('sRig'); status('rigStatus', ''); $('rigReport').hidden = true; }
  show(g.scene);
  $('bRig').disabled = !!ours; $('bUse').disabled = !ours; $('bDl').disabled = false;
}

$('bRig').onclick = () => {
  if (!S.mesh) return;
  $('bRig').disabled = true; mark('sRig', 'busy'); status('rigStatus', 'Starting…'); $('rigBar').style.width = '0';
  const ex = $('extra').value;
  const opts = { height: +$('height').value || 1.15, tail: ex === 'auto' ? undefined : ex === 'tail' || ex === 'both', wings: ex === 'auto' ? undefined : ex === 'wings' || ex === 'both' };
  const worker = new Worker(new URL('./rig.worker.js', import.meta.url), { type: 'module' });
  const t0 = performance.now();
  worker.onmessage = (e) => {
    const m = e.data;
    if (m.type === 'progress') { status('rigStatus', m.stage[0].toUpperCase() + m.stage.slice(1) + '…'); $('rigBar').style.width = m.p * 100 + '%'; return; }
    worker.terminate(); $('bRig').disabled = false;
    if (m.type === 'error') { mark('sRig'); return status('rigStatus', 'Rigging failed: ' + m.message, true); }
    const r = m.result; S.rig = r;
    const built = buildCharacter(S.mesh, r, S.rawName);
    S.char = built.scene; S.glb = null; S.rigged = true;
    built.skinned.userData.mat = built.skinned.material;
    show(built.scene);
    mark('sRig', 'done');
    status('rigStatus', `Rigged in ${((performance.now() - t0) / 1000).toFixed(1)} s. Try the pose test.`);
    const rep = r.report, active = r.bones.filter((b) => b.active).length;
    $('rigReport').hidden = false;
    $('rigReport').innerHTML = '';
    for (const [k, v] of [['Proportions', `${rep.proportion}, head ${Math.round(rep.headRatio * 100)}% of height`], ['Legs', rep.legs ? `separate, crotch at ${Math.round(rep.crotch * 100)}% of height` : 'none found: the lower body follows the hips'], ['Arms', (rep.tpose ? 'T-pose' : 'A-pose or relaxed') + (rep.mirrored.length ? `, ${rep.mirrored.map((x) => x === 'R' ? 'right' : 'left').join(' and ')} arm mirrored from the other` : '')], ['Tail, wings', `${rep.tail ? 'tail' : 'no tail'}, ${rep.wings ? 'wings' : 'no wings'}`], ['Joints bound', `${active} of ${r.bones.length}`], ['Unbound vertices', String(rep.unbound)]]) {
      const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = k; dd.textContent = v; $('rigReport').append(dt, dd);
    }
    $('bUse').disabled = false; $('bDl').disabled = false;
    if (!S.pose) $('tPose').click();
  };
  const P = S.mesh.positions.slice(), I = S.mesh.indices.slice();
  worker.postMessage({ positions: P, indices: I, opts }, [P.buffer, I.buffer]);
};

async function finalGLB() {
  if (S.glb) return S.glb;
  if (!S.char) return S.raw;
  resetPose();
  const was = S.view; S.view = 'tex'; applyView();
  try { S.glb = await exportGLB(S.char); } finally { S.view = was; applyView(); }
  return S.glb;
}

$('bUse').onclick = async () => {
  try {
    status('outStatus', 'Packing the character…');
    const glb = await finalGLB();
    await saveCharacter(glb, S.rawName);
    mark('sOut', 'done');
    status('outStatus', 'Saved in this browser. Opening the game…');
    setTimeout(() => { location.href = './index.html'; }, 600);
  } catch (e) { status('outStatus', 'Could not save: ' + e.message, true); }
};

$('bDl').onclick = async () => {
  try {
    const glb = await finalGLB(); const filename = (S.rawName || 'character').replace(/[^\w-]+/g, '_') + (S.rigged ? '_rigged' : '') + '.glb';
    const dl = window.claude ? await window.claude.use('downloads') : null;
    if (dl) { await dl.save({ filename, data: new Blob([glb], { type: 'model/gltf-binary' }) }); }
    else if (inViewer) { return status('outStatus', 'Downloads are not available in this view of the studio.', true); }
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([glb], { type: 'model/gltf-binary' })); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
    status('outStatus', `${filename}, ${(glb.byteLength / 1048576).toFixed(1)} MB.`);
  } catch (e) { status('outStatus', 'Download refused or failed: ' + e.message, true); }
};

$('bReset').onclick = async () => {
  try { await clearCharacter(); status('outStatus', 'Vessa is back. The game will load her next time.'); } catch (e) { status('outStatus', 'Could not reset: ' + e.message, true); }
};

$('bVessa').onclick = async () => {
  const r = await fetch(new URL('char/vessa.json', document.baseURI)); if (!r.ok) return;
  await loadRaw(await r.arrayBuffer(), 'vessa');
  status('genStatus', 'Vessa, generated with Hunyuan3D-2.1 and rigged for the game.');
};
