// Rebuilds viewer/executioner-rig-v2.json from the pristine 90k-tri sculpted Hunyuan3D mesh (viewer/executioner-real.json):
// - 100% symmetric 27-bone heroic skeleton (clavicles, head crown, hand tips, toes, 4-bone cape)
// - Grounded cleanly at y = 0.000 (scale K = 1.42 -> commanding 1.094m Executioner height)
// - Surgical separation of forearms/hands from the crimson cloak BEFORE Laplacian weight smoothing (ZERO bat-wing webbing!)
// - Zero external PIL/Python dependencies (decodes embedded JPEG baseColor texture via Playwright canvas).
import fs from 'fs';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { chromium } = require('/usr/local/share/bun-global/node_modules/playwright-core');

const SRC = 'viewer/executioner-real.json';
const OUT = 'viewer/executioner-rig-v2.json';
const GROUND_Y = -0.6141;
const SCALE = 1.42; // 0.770 * 1.42 = 1.094m heroic dark-fantasy stature

// ---------------------------------------------------------------- 1. Read unskinned sculpted GLTF
const g = JSON.parse(fs.readFileSync(SRC, 'utf8'));
const rawBuf = Buffer.from(g.buffers[0].uri.split(',')[1], 'base64');
const posAcc = g.accessors[0];
const idxAcc = g.accessors[3];
const N = posAcc.count;
const nTris = idxAcc.count / 3;

const P = new Float32Array(N * 3);
const NORM = new Float32Array(N * 3);
const UV = new Float32Array(N * 2);
for (let i = 0; i < N; i++) {
  const o = i * 32;
  P[i * 3] = rawBuf.readFloatLE(o);
  P[i * 3 + 1] = rawBuf.readFloatLE(o + 4);
  P[i * 3 + 2] = rawBuf.readFloatLE(o + 8);
  NORM[i * 3] = rawBuf.readFloatLE(o + 12);
  NORM[i * 3 + 1] = rawBuf.readFloatLE(o + 16);
  NORM[i * 3 + 2] = rawBuf.readFloatLE(o + 20);
  UV[i * 2] = rawBuf.readFloatLE(o + 24);
  UV[i * 2 + 1] = rawBuf.readFloatLE(o + 28);
}
const idxBv = g.bufferViews[idxAcc.bufferView];
const idxOff = idxBv.byteOffset || 0;
const I = new Uint32Array(idxAcc.count);
for (let i = 0; i < idxAcc.count; i++) I[i] = rawBuf.readUInt32LE(idxOff + i * 4);

// ---------------------------------------------------------------- 2. Decode embedded baseColor JPEG
const imgUri = g.images[0].uri;
const browser = await chromium.launch({
  executablePath: '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell',
  headless: true,
  args: ['--no-sandbox'],
});
const page = await browser.newPage();
const texData = await page.evaluate(async (uri) => {
  const im = new Image();
  im.src = uri;
  await im.decode();
  const cv = document.createElement('canvas');
  cv.width = im.width; cv.height = im.height;
  const ctx = cv.getContext('2d');
  ctx.drawImage(im, 0, 0);
  const d = ctx.getImageData(0, 0, im.width, im.height).data;
  // downsample to 512x512 for fast transfer while keeping exact color accuracy
  const S = 512;
  const c2 = document.createElement('canvas'); c2.width = c2.height = S;
  c2.getContext('2d').drawImage(cv, 0, 0, S, S);
  const d2 = c2.getContext('2d').getImageData(0, 0, S, S).data;
  // pack RGB as base64
  const rgb = new Uint8Array(S * S * 3);
  for (let i = 0, j = 0; i < d2.length; i += 4, j += 3) {
    rgb[j] = d2[i]; rgb[j + 1] = d2[i + 1]; rgb[j + 2] = d2[i + 2];
  }
  let bin = '';
  for (let i = 0; i < rgb.length; i += 8192) bin += String.fromCharCode(...rgb.subarray(i, i + 8192));
  return { w: S, h: S, b64: btoa(bin) };
}, imgUri);
await browser.close();
const RGB = Buffer.from(texData.b64, 'base64');
const TW = texData.w, TH = texData.h;

// ---------------------------------------------------------------- 3. Define 100% Symmetric 27-Bone Skeleton (in original unscaled mesh units)
// Measured directly from executioner-real.json rest pose (ground = -0.6141, hood peak = +0.156)
const BONES = [
  // [name, parentName, [x, y, z], [tailX, tailY, tailZ]]
  ['root', null, [0, GROUND_Y, 0], [0, GROUND_Y + 0.05, 0]],
  ['hips', 'root', [0, -0.210, -0.010], [0, -0.145, -0.012]],
  ['spine', 'hips', [0, -0.145, -0.012], [0, -0.072, -0.014]],
  ['chest', 'spine', [0, -0.072, -0.014], [0, -0.002, -0.010]],
  ['neck', 'chest', [0, -0.002, -0.010], [0, 0.038, 0.002]],
  ['head', 'neck', [0, 0.038, 0.002], [0, 0.148, 0.010]],
  ['head_top', 'head', [0, 0.148, 0.010], [0, 0.160, 0.010]],

  // Symmetric Left Arm (+X) — aligned to exact sculpted dark-armor centerline (pauldron -> elbow -> bracer -> gauntlet)
  ['clavicle_L', 'chest', [0.028, -0.012, -0.008], [0.102, -0.025, -0.010]],
  ['upperarm_L', 'clavicle_L', [0.102, -0.025, -0.010], [0.128, -0.138, -0.016]],
  ['forearm_L', 'upperarm_L', [0.128, -0.138, -0.016], [0.138, -0.228, -0.012]],
  ['hand_L', 'forearm_L', [0.138, -0.228, -0.012], [0.132, -0.292, 0.010]],
  ['hand_tip_L', 'hand_L', [0.132, -0.292, 0.010], [0.128, -0.314, 0.018]],

  // Symmetric Right Arm (-X)
  ['clavicle_R', 'chest', [-0.028, -0.012, -0.008], [-0.102, -0.025, -0.010]],
  ['upperarm_R', 'clavicle_R', [-0.102, -0.025, -0.010], [-0.128, -0.138, -0.016]],
  ['forearm_R', 'upperarm_R', [-0.128, -0.138, -0.016], [-0.138, -0.228, -0.012]],
  ['hand_R', 'forearm_R', [-0.138, -0.228, -0.012], [-0.132, -0.292, 0.010]],
  ['hand_tip_R', 'hand_R', [-0.132, -0.292, 0.010], [-0.128, -0.314, 0.018]],

  // Symmetric Left Leg (+X)
  ['thigh_L', 'hips', [0.056, -0.235, -0.008], [0.068, -0.402, 0.004]],
  ['shin_L', 'thigh_L', [0.068, -0.402, 0.004], [0.076, -0.568, -0.004]],
  ['foot_L', 'shin_L', [0.076, -0.568, -0.004], [0.076, -0.600, 0.064]],
  ['toe_L', 'foot_L', [0.076, -0.600, 0.064], [0.076, -0.606, 0.085]],

  // Symmetric Right Leg (-X)
  ['thigh_R', 'hips', [-0.056, -0.235, -0.008], [-0.068, -0.402, 0.004]],
  ['shin_R', 'thigh_R', [-0.068, -0.402, 0.004], [-0.076, -0.568, -0.004]],
  ['foot_R', 'shin_R', [-0.076, -0.568, -0.004], [-0.076, -0.600, 0.064]],
  ['toe_R', 'foot_R', [-0.076, -0.600, 0.064], [-0.076, -0.606, 0.085]],

  // 4-Bone Flowing Cloak Chain (completely isolated from arms & legs)
  ['cape1', 'chest', [0, -0.018, -0.066], [0, -0.170, -0.088]],
  ['cape2', 'cape1', [0, -0.170, -0.088], [0, -0.330, -0.105]],
  ['cape3', 'cape2', [0, -0.330, -0.105], [0, -0.485, -0.118]],
  ['cape4', 'cape3', [0, -0.485, -0.118], [0, -0.595, -0.125]],
];

const BI = {};
BONES.forEach((b, i) => { BI[b[0]] = i; });
const NB = BONES.length;

// ---------------------------------------------------------------- 4. Weld UV seams by quantized 3D position
const keyMap = new Map();
const inv = new Uint32Array(N);
let nU = 0;
for (let i = 0; i < N; i++) {
  const k = `${Math.round(P[i * 3] * 1e5)},${Math.round(P[i * 3 + 1] * 1e5)},${Math.round(P[i * 3 + 2] * 1e5)}`;
  let id = keyMap.get(k);
  if (id === undefined) { id = nU++; keyMap.set(k, id); }
  inv[i] = id;
}

// Helper: distance from point to 3D bone segment
function segDist(x, y, z, a, b) {
  const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
  const ab2 = Math.max(abx * abx + aby * aby + abz * abz, 1e-10);
  const t = Math.max(0, Math.min(1, ((x - a[0]) * abx + (y - a[1]) * aby + (z - a[2]) * abz) / ab2));
  const dx = x - (a[0] + t * abx), dy = y - (a[1] + t * aby), dz = z - (a[2] + t * abz);
  return Math.hypot(dx, dy, dz);
}

// ---------------------------------------------------------------- 5. Per-vertex Color & Anatomical Region Classification
// Sample baseColorTexture per vertex to detect crimson cloak/hood/tabard accurately
const isCrimson = new Uint8Array(N);
for (let i = 0; i < N; i++) {
  const u = Math.max(0, Math.min(0.9999, UV[i * 2]));
  const v = Math.max(0, Math.min(0.9999, UV[i * 2 + 1]));
  const px = Math.floor(u * TW), py = Math.floor(v * TH);
  const o = (py * TW + px) * 3;
  const r = RGB[o] / 255, gr = RGB[o + 1] / 255, b = RGB[o + 2] / 255;
  const mx = Math.max(r, gr, b), mn = Math.min(r, gr, b);
  const sat = mx > 1e-4 ? (mx - mn) / mx : 0;
  // Detect bright AND shadowed crimson velvet (down to dark maroon mx > 0.085!)
  if (r >= gr * 1.45 && r > b * 1.20 && sat > 0.32 && mx > 0.085) isCrimson[i] = 1;
}

// Smooth crimson flag over welded unique vertices (2 light passes to fill micro-shading creases)
const uCrim = new Float32Array(nU);
const uCnt = new Uint32Array(nU);
for (let i = 0; i < N; i++) { uCrim[inv[i]] += isCrimson[i]; uCnt[inv[i]]++; }
for (let u = 0; u < nU; u++) uCrim[u] /= Math.max(1, uCnt[u]);

// Build initial adjacency for light color smoothing
const adj = Array.from({ length: nU }, () => []);
for (let t = 0; t < nTris; t++) {
  const a = inv[I[t * 3]], b = inv[I[t * 3 + 1]], c = inv[I[t * 3 + 2]];
  adj[a].push(b, c); adj[b].push(a, c); adj[c].push(a, b);
}
for (let it = 0; it < 2; it++) {
  const nxt = new Float32Array(nU);
  for (let u = 0; u < nU; u++) {
    const nb = adj[u];
    let s = uCrim[u];
    for (let k = 0; k < nb.length; k++) s += uCrim[nb[k]];
    nxt[u] = s / (nb.length + 1);
  }
  uCrim.set(nxt);
}

// Compute unique-vertex average position for region classification
const uPos = new Float32Array(nU * 3);
for (let i = 0; i < N; i++) {
  const u = inv[i];
  uPos[u * 3] += P[i * 3]; uPos[u * 3 + 1] += P[i * 3 + 1]; uPos[u * 3 + 2] += P[i * 3 + 2];
}
for (let u = 0; u < nU; u++) {
  const c = Math.max(1, uCnt[u]);
  uPos[u * 3] /= c; uPos[u * 3 + 1] /= c; uPos[u * 3 + 2] /= c;
}

// Region IDs:
// 0 = TORSO/HEAD, 1 = ARM_L, 2 = ARM_R, 3 = LEG_L, 4 = LEG_R, 5 = CAPE (back & side hanging cloak!)
const REGION = new Uint8Array(nU);
for (let u = 0; u < nU; u++) {
  const x = uPos[u * 3], y = uPos[u * 3 + 1], z = uPos[u * 3 + 2];
  const crim = uCrim[u] > 0.38;

  // Distances to left/right arm chains (upperarm -> forearm -> hand -> tip)
  const dArmL = Math.min(
    segDist(x, y, z, BONES[BI.upperarm_L][2], BONES[BI.upperarm_L][3]),
    segDist(x, y, z, BONES[BI.forearm_L][2], BONES[BI.forearm_L][3]),
    segDist(x, y, z, BONES[BI.hand_L][2], BONES[BI.hand_L][3]),
    segDist(x, y, z, BONES[BI.hand_tip_L][2], BONES[BI.hand_tip_L][3])
  );
  const dArmR = Math.min(
    segDist(x, y, z, BONES[BI.upperarm_R][2], BONES[BI.upperarm_R][3]),
    segDist(x, y, z, BONES[BI.forearm_R][2], BONES[BI.forearm_R][3]),
    segDist(x, y, z, BONES[BI.hand_R][2], BONES[BI.hand_R][3]),
    segDist(x, y, z, BONES[BI.hand_tip_R][2], BONES[BI.hand_tip_R][3])
  );
  const dLegL = Math.min(
    segDist(x, y, z, BONES[BI.thigh_L][2], BONES[BI.thigh_L][3]),
    segDist(x, y, z, BONES[BI.shin_L][2], BONES[BI.shin_L][3]),
    segDist(x, y, z, BONES[BI.foot_L][2], BONES[BI.foot_L][3])
  );
  const dLegR = Math.min(
    segDist(x, y, z, BONES[BI.thigh_R][2], BONES[BI.thigh_R][3]),
    segDist(x, y, z, BONES[BI.shin_R][2], BONES[BI.shin_R][3]),
    segDist(x, y, z, BONES[BI.foot_R][2], BONES[BI.foot_R][3])
  );

  // 1. Head & Hood (strictly above collar y > 0.018)
  if (y > 0.018) { REGION[u] = 0; continue; }

  // 2. COMPLETE SCULPTED ARMS (FIRST — before cape! Every dark armored pauldron, bicep, elbow guard, bracer & gauntlet!)
  //    Measured arm X span: |x| >= 0.084 at shoulder, >= 0.095 below elbow; Z span: [-0.078, +0.082]; Y span: [-0.325, +0.018]
  const armMinX = y > -0.12 ? 0.084 : 0.096;
  const inArmY = y <= 0.018 && y >= -0.325;
  // Back of elbow guard extends to z = -0.078 at |x| > 0.102; keep it solid on the arm!
  const inArmZ = z > (y > -0.24 && Math.abs(x) > 0.102 ? -0.078 : -0.068);
  // Right upper bicep has a crimson scarf wrapped tightly over the front (y in [-0.138, 0.018], z > -0.032): keep it WITH ARM_R so zero hollow bicep gap!
  const isRightBicepDrape = crim && x < -0.088 && y > -0.138 && y <= 0.018 && z > -0.032 && dArmR < 0.068;
  if (inArmY && inArmZ && (!crim || isRightBicepDrape)) {
    if (x > armMinX && dArmL < 0.085 && !crim) { REGION[u] = 1; continue; }
    if (x < -armMinX && dArmR < 0.085) { REGION[u] = 2; continue; }
  }

  // 3. CAPE:
  //    a) All crimson velvet below collar EXCEPT front center tabard (and right upper bicep drape)
  //    b) Shadowed dark back-of-cloak strictly behind the torso/arms (z <= -0.068) — never chewing into the dark boots!
  //    c) Lower hanging cloak curtains outside the boots (y < -0.325 && |x| > 0.112)
  const inFrontTabard = crim && Math.abs(x) <= 0.072 && z > 0.015 && y > -0.44;
  const isCrimsonCloak = crim && y < -0.018 && !inFrontTabard;
  const isBackCloakShadow = z <= -0.068 && y < -0.032 && !(y < -0.34 && Math.abs(x) < 0.092 && z > -0.096);
  const isOuterLowerCloak = y < -0.325 && Math.abs(x) > 0.112;

  if (isCrimsonCloak || isBackCloakShadow || isOuterLowerCloak) {
    REGION[u] = 5;
    continue;
  }

  // 4. LEGS (complete solid dark leather thigh armor, shin greaves & boots below hips y < -0.225!)
  if (y < -0.225 && !inFrontTabard) {
    if (x >= 0 && dLegL < 0.105) { REGION[u] = 3; continue; }
    if (x < 0 && dLegR < 0.105) { REGION[u] = 4; continue; }
  }

  // 5. Fallback: TORSO (chestplate, cross-straps, waist belt, bronze medallion, front tabard)
  REGION[u] = 0;
}

// ---------------------------------------------------------------- 6. Cut ONLY Web/Seam Triangles Bridging Detached Parts!
// Specifically:
// - Cut any triangle joining ARM_L/R (below armpit/deltoid y < -0.102) to CAPE (5), LEGS (3,4), or lower TORSO (y < -0.125)
// - Cut any triangle joining CAPE (5) (below hips y < -0.235) to LEGS (3,4)
// - Cut any triangle joining LEG_L (3) to LEG_R (4) below crotch (y < -0.275)
const keepTris = [];
let cutArmCape = 0, cutArmBody = 0, cutLegLeg = 0, cutCapeLeg = 0;
for (let t = 0; t < nTris; t++) {
  const i0 = I[t * 3], i1 = I[t * 3 + 1], i2 = I[t * 3 + 2];
  const u0 = inv[i0], u1 = inv[i1], u2 = inv[i2];
  const r0 = REGION[u0], r1 = REGION[u1], r2 = REGION[u2];
  if (r0 === r1 && r1 === r2) { keepTris.push(i0, i1, i2); continue; }

  const yc = (uPos[u0 * 3 + 1] + uPos[u1 * 3 + 1] + uPos[u2 * 3 + 1]) / 3;
  const has = (r) => r0 === r || r1 === r || r2 === r;
  const hasArm = has(1) || has(2);

  // Detach arm-to-cloak webbing below the armpit/shoulder deltoid!
  if (hasArm && has(5) && yc < -0.102) { cutArmCape++; continue; }
  // Detach forearm/hand from hips/thigh/lower torso!
  if (hasArm && (has(3) || has(4) || (has(0) && yc < -0.125))) { cutArmBody++; continue; }
  // Detach inner leg seam below crotch!
  if (has(3) && has(4) && yc < -0.275) { cutLegLeg++; continue; }
  // Detach hanging crimson cloak curtains cleanly from dark boots/greaves!
  if (has(5) && (has(3) || has(4)) && yc < -0.235) { cutCapeLeg++; continue; }

  keepTris.push(i0, i1, i2);
}

// Remove tiny floating confetti islands (< 30 triangles) left by web cutting
const par = new Int32Array(nU);
for (let u = 0; u < nU; u++) par[u] = u;
const find = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
const nKeep = keepTris.length / 3;
for (let t = 0; t < nKeep; t++) {
  const ra = find(inv[keepTris[t * 3]]), rb = find(inv[keepTris[t * 3 + 1]]), rc = find(inv[keepTris[t * 3 + 2]]);
  par[rb] = ra; par[rc] = ra;
}
const compTris = new Uint32Array(nU);
for (let t = 0; t < nKeep; t++) compTris[find(inv[keepTris[t * 3]])]++;
const finalIdxList = [];
let droppedConfetti = 0;
for (let t = 0; t < nKeep; t++) {
  if (compTris[find(inv[keepTris[t * 3]])] >= 30) {
    finalIdxList.push(keepTris[t * 3], keepTris[t * 3 + 1], keepTris[t * 3 + 2]);
  } else droppedConfetti++;
}
const finalIdx = new Uint32Array(finalIdxList);

// ---------------------------------------------------------------- 7. Compute Clean Region-Gated Skin Weights
const Wu = new Float32Array(nU * NB);
const boneAllowRegion = (bi, reg, y) => {
  const n = BONES[bi][0];
  if (n === 'root' || n === 'head_top' || n.startsWith('hand_tip_')) return false;
  if (reg === 5) {
    // CAPE: ONLY cape1..cape4 (plus chest smoothly at the very top collar y > -0.075!)
    if (n.startsWith('cape')) return true;
    if (n === 'chest' && y > -0.085) return true;
    return false;
  }
  if (reg === 1) return n === 'clavicle_L' || n === 'upperarm_L' || n === 'forearm_L' || n === 'hand_L' || (n === 'chest' && y > -0.065);
  if (reg === 2) return n === 'clavicle_R' || n === 'upperarm_R' || n === 'forearm_R' || n === 'hand_R' || (n === 'chest' && y > -0.065);
  if (reg === 3) return n === 'thigh_L' || n === 'shin_L' || n === 'foot_L' || n === 'toe_L' || (n === 'hips' && y > -0.28);
  if (reg === 4) return n === 'thigh_R' || n === 'shin_R' || n === 'foot_R' || n === 'toe_R' || (n === 'hips' && y > -0.28);
  // reg === 0 (TORSO / HEAD / FRONT TABARD)
  if (n === 'hips' || n === 'spine' || n === 'chest' || n === 'neck' || n === 'head') return true;
  if ((n === 'clavicle_L' || n === 'clavicle_R') && y > -0.06 && y < 0.01) return true;
  if ((n === 'thigh_L' || n === 'thigh_R') && y < -0.21) return true; // gentle front tabard follow
  return false;
};

for (let u = 0; u < nU; u++) {
  const x = uPos[u * 3], y = uPos[u * 3 + 1], z = uPos[u * 3 + 2];
  const reg = REGION[u];
  const row = u * NB;

  // Rigid head/hood above neck
  if (y > 0.048) {
    Wu[row + BI.head] = 1.0;
    continue;
  }

  let sum = 0;
  for (let b = 0; b < NB; b++) {
    if (!boneAllowRegion(b, reg, y)) continue;
    const d = segDist(x, y, z, BONES[b][2], BONES[b][3]);
    // Sharper falloff on limbs so forearms/hands/feet deform crisply without rubbery stretch
    const p = (reg === 1 || reg === 2 || reg === 3 || reg === 4) ? 5.0 : 4.0;
    const w = 1.0 / (Math.pow(d, p) + 1e-8);
    Wu[row + b] = w;
    sum += w;
  }
  if (sum <= 1e-12) { Wu[row + BI.hips] = 1.0; sum = 1.0; }
  for (let b = 0; b < NB; b++) Wu[row + b] /= sum;

  // Smooth neck -> head blend (y in 0.005..0.048)
  if (y > 0.005 && y <= 0.048 && reg === 0) {
    const k = (y - 0.005) / (0.048 - 0.005);
    for (let b = 0; b < NB; b++) Wu[row + b] *= (1 - k);
    Wu[row + BI.head] += k;
  }
}

// Build post-cut adjacency (so Laplacian smoothing NEVER crosses cut arm-to-cloak or leg-to-leg seams!!)
const cleanAdj = Array.from({ length: nU }, () => []);
for (let t = 0; t < finalIdx.length; t += 3) {
  const a = inv[finalIdx[t]], b = inv[finalIdx[t + 1]], c = inv[finalIdx[t + 2]];
  cleanAdj[a].push(b, c); cleanAdj[b].push(a, c); cleanAdj[c].push(a, b);
}

// Smooth weights gently INSIDE connected surfaces (6 iterations -> buttery joints, ZERO cross-part bleeding!)
const WuTmp = new Float32Array(nU * NB);
for (let it = 0; it < 6; it++) {
  for (let u = 0; u < nU; u++) {
    const y = uPos[u * 3 + 1];
    const row = u * NB;
    if (y > 0.052) { // keep hood/head crisp
      for (let b = 0; b < NB; b++) WuTmp[row + b] = Wu[row + b];
      continue;
    }
    const nb = cleanAdj[u];
    const deg = nb.length;
    if (deg === 0) {
      for (let b = 0; b < NB; b++) WuTmp[row + b] = Wu[row + b];
      continue;
    }
    for (let b = 0; b < NB; b++) {
      let acc = 0;
      for (let k = 0; k < deg; k++) acc += Wu[nb[k] * NB + b];
      WuTmp[row + b] = 0.52 * Wu[row + b] + 0.48 * (acc / deg);
    }
  }
  Wu.set(WuTmp);
}

// Quantize to Top-4 joints/weights per vertex
const JOINTS = new Uint16Array(N * 4);
const WEIGHTS = new Float32Array(N * 4);
const domCount = new Uint32Array(NB);
const pairs = new Array(NB);
for (let i = 0; i < N; i++) {
  const u = inv[i], row = u * NB;
  for (let b = 0; b < NB; b++) pairs[b] = [b, Wu[row + b]];
  pairs.sort((a, b) => b[1] - a[1]);
  let sum = 0;
  for (let k = 0; k < 4; k++) {
    const w = pairs[k][1] < 0.01 ? 0 : pairs[k][1];
    JOINTS[i * 4 + k] = pairs[k][0];
    WEIGHTS[i * 4 + k] = w;
    sum += w;
  }
  if (sum <= 1e-8) { JOINTS[i * 4] = BI.hips; WEIGHTS[i * 4] = 1; sum = 1; }
  for (let k = 0; k < 4; k++) WEIGHTS[i * 4 + k] /= sum;
  domCount[JOINTS[i * 4]]++;
}

// ---------------------------------------------------------------- 8. Scale Heroically & Ground Cleanly at y = 0.000
const tfPos = (x, y, z) => [x * SCALE, (y - GROUND_Y) * SCALE, z * SCALE];
const outP = new Float32Array(N * 3);
const pMin = [Infinity, Infinity, Infinity], pMax = [-Infinity, -Infinity, -Infinity];
for (let i = 0; i < N; i++) {
  const [x, y, z] = tfPos(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
  outP[i * 3] = x; outP[i * 3 + 1] = y; outP[i * 3 + 2] = z;
  if (x < pMin[0]) pMin[0] = x; if (x > pMax[0]) pMax[0] = x;
  if (y < pMin[1]) pMin[1] = y; if (y > pMax[1]) pMax[1] = y;
  if (z < pMin[2]) pMin[2] = z; if (z > pMax[2]) pMax[2] = z;
}

// Scale bone heads & build local translations + inverseBindMatrices (column-major MAT4)
const headsW = BONES.map(b => tfPos(...b[2]));
const IBM = new Float32Array(NB * 16);
for (let b = 0; b < NB; b++) {
  const m = b * 16;
  IBM[m + 0] = 1; IBM[m + 5] = 1; IBM[m + 10] = 1; IBM[m + 15] = 1;
  IBM[m + 12] = -headsW[b][0];
  IBM[m + 13] = -headsW[b][1];
  IBM[m + 14] = -headsW[b][2];
}

// ---------------------------------------------------------------- 9. Assemble Clean Self-Contained GLTF JSON
// Pack interleaved vertex buffer (32B stride: pos, norm, uv) + joints (8B) + weights (16B) + indices (4B) + IBM (64B * NB)
const vBytes = N * 32;
const jBytes = N * 8;
const wBytes = N * 16;
const iBytes = finalIdx.length * 4;
const mBytes = NB * 64;
const totalBytes = vBytes + jBytes + wBytes + iBytes + mBytes;
const outBuf = Buffer.alloc(totalBytes);

for (let i = 0; i < N; i++) {
  const o = i * 32;
  outBuf.writeFloatLE(outP[i * 3], o);
  outBuf.writeFloatLE(outP[i * 3 + 1], o + 4);
  outBuf.writeFloatLE(outP[i * 3 + 2], o + 8);
  outBuf.writeFloatLE(NORM[i * 3], o + 12);
  outBuf.writeFloatLE(NORM[i * 3 + 1], o + 16);
  outBuf.writeFloatLE(NORM[i * 3 + 2], o + 20);
  outBuf.writeFloatLE(UV[i * 2], o + 24);
  outBuf.writeFloatLE(UV[i * 2 + 1], o + 28);
}
let curOff = vBytes;
const jOff = curOff;
for (let i = 0; i < JOINTS.length; i++) outBuf.writeUInt16LE(JOINTS[i], jOff + i * 2);
curOff += jBytes;

const wOff = curOff;
for (let i = 0; i < WEIGHTS.length; i++) outBuf.writeFloatLE(WEIGHTS[i], wOff + i * 4);
curOff += wBytes;

const iOff = curOff;
for (let i = 0; i < finalIdx.length; i++) outBuf.writeUInt32LE(finalIdx[i], iOff + i * 4);
curOff += iBytes;

const mOff = curOff;
for (let i = 0; i < IBM.length; i++) outBuf.writeFloatLE(IBM[i], mOff + i * 4);

// Build node hierarchy: node 0 = mesh, nodes 1..NB = bones
const nodes = [{ name: 'ExecutionerMesh', mesh: 0, skin: 0 }];
const kids = Array.from({ length: NB }, () => []);
for (let b = 0; b < NB; b++) {
  const pName = BONES[b][1];
  if (pName !== null) kids[BI[pName]].push(b + 1);
}
for (let b = 0; b < NB; b++) {
  const pName = BONES[b][1];
  const h = headsW[b];
  const ph = pName !== null ? headsW[BI[pName]] : [0, 0, 0];
  const node = {
    name: BONES[b][0],
    translation: [+(h[0] - ph[0]).toFixed(6), +(h[1] - ph[1]).toFixed(6), +(h[2] - ph[2]).toFixed(6)],
  };
  if (kids[b].length) node.children = kids[b];
  nodes.push(node);
}

const outGltf = {
  asset: { version: '2.0', generator: 'Eclipse-Executioner-RigV2' },
  scene: 0,
  scenes: [{ name: 'Scene', nodes: [0, 1] }],
  nodes,
  skins: [{
    name: 'ExecutionerSkeleton',
    inverseBindMatrices: 6,
    skeleton: 1,
    joints: Array.from({ length: NB }, (_, b) => b + 1),
  }],
  meshes: [{
    name: 'Executioner',
    primitives: [{
      attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2, JOINTS_0: 3, WEIGHTS_0: 4 },
      indices: 5,
      material: 0,
    }],
  }],
  materials: [{
    name: 'executioner',
    doubleSided: true,
    pbrMetallicRoughness: {
      baseColorTexture: { index: 0 },
      metallicRoughnessTexture: { index: 1 },
      metallicFactor: 1.0,
      roughnessFactor: 1.0,
    },
  }],
  textures: g.textures,
  images: g.images,
  samplers: g.samplers,
  buffers: [{ uri: 'data:application/octet-stream;base64,' + outBuf.toString('base64'), byteLength: totalBytes }],
  bufferViews: [
    { buffer: 0, byteOffset: 0, byteLength: vBytes, byteStride: 32, target: 34962 },
    { buffer: 0, byteOffset: jOff, byteLength: jBytes, target: 34962 },
    { buffer: 0, byteOffset: wOff, byteLength: wBytes, target: 34962 },
    { buffer: 0, byteOffset: iOff, byteLength: iBytes, target: 34963 },
    { buffer: 0, byteOffset: mOff, byteLength: mBytes },
  ],
  accessors: [
    { bufferView: 0, byteOffset: 0, componentType: 5126, count: N, type: 'VEC3', min: pMin, max: pMax },
    { bufferView: 0, byteOffset: 12, componentType: 5126, count: N, type: 'VEC3' },
    { bufferView: 0, byteOffset: 24, componentType: 5126, count: N, type: 'VEC2' },
    { bufferView: 1, byteOffset: 0, componentType: 5123, count: N, type: 'VEC4' },
    { bufferView: 2, byteOffset: 0, componentType: 5126, count: N, type: 'VEC4' },
    { bufferView: 3, byteOffset: 0, componentType: 5125, count: finalIdx.length, type: 'SCALAR' },
    { bufferView: 4, byteOffset: 0, componentType: 5126, count: NB, type: 'MAT4' },
  ],
};

fs.writeFileSync(OUT, JSON.stringify(outGltf));
console.log(`Built ${OUT} (${(fs.statSync(OUT).size / 1e6).toFixed(2)} MB)`);
console.log(`Height: ${pMin[1].toFixed(4)} .. ${pMax[1].toFixed(4)} m | Tris kept: ${finalIdx.length / 3} / ${nTris}`);
console.log(`Web cuts -> arm-cape:${cutArmCape}, arm-body:${cutArmBody}, leg-leg:${cutLegLeg}, cape-leg:${cutCapeLeg}, confetti:${droppedConfetti}`);
console.log('Ankle Y:', headsW[BI.foot_L][1].toFixed(4));
const summary = {};
BONES.forEach((b, i) => { if (domCount[i] > 0) summary[b[0]] = domCount[i]; });
console.log('Dominant verts per bone:', JSON.stringify(summary));
