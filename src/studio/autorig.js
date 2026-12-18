// Automatic skeleton fitting + skin binding for an arbitrary image-to-3D character mesh.
// Runs in a Web Worker (rig.worker.js) or in Node (tools/character), no three.js needed.
//
// 1. Voxelise the surface and flood-fill the outside, so "solid" = inside the body.
// 2. Find landmarks from horizontal cross-sections of the solid (connected components per slice):
//    the neck is the slice of least area in the upper body; its height gives the head-to-body
//    ratio, which blends two proportion tables: adult anthropometry (Drillis & Contini 1966,
//    segment lengths as fractions of stature) and the chibi proportions measured on Vessa.
//    Knees, ankles, elbows and wrists are the centroids of the limb components found at those
//    heights; arms raised to a T-pose are detected from the shoulder slice's width.
// 3. Bind with geodesic voxel binding (Dionne & de Lasa 2013): distance from each bone is measured
//    *through the solid* (Dijkstra, 26-neighbourhood), w = ((1-a)d + a d^2)^-lambda, top 4.
//    Tail and wing bones exist in every skeleton (the game animates them) but only bind when the
//    model actually has solid volume along them.
// Output: positions scaled to `height` metres with the feet at y = 0, joints, weights, bones.

export const BONES = [
  ['hips', null], ['spine', 'hips'], ['chest', 'spine'], ['neck', 'chest'], ['head', 'neck'],
  ['clavR', 'chest'], ['armR', 'clavR'], ['foreR', 'armR'], ['handR', 'foreR'],
  ['clavL', 'chest'], ['armL', 'clavL'], ['foreL', 'armL'], ['handL', 'foreL'],
  ['thighR', 'hips'], ['shinR', 'thighR'], ['footR', 'shinR'],
  ['thighL', 'hips'], ['shinL', 'thighL'], ['footL', 'shinL'],
  ['tail0', 'hips'], ['tail1', 'tail0'], ['tail2', 'tail1'], ['tail3', 'tail2'], ['tail4', 'tail3'],
  ['wing1R', 'chest'], ['wing2R', 'wing1R'], ['wing1L', 'chest'], ['wing2L', 'wing1L'],
];

// heights as fractions of stature, feet = 0
const HUMAN = { ankle: 0.039, knee: 0.285, hipJ: 0.53, hips: 0.56, spine: 0.63, chest: 0.72, clav: 0.81, shoulder: 0.818, elbow: 0.63, wrist: 0.485, hand: 0.108, toe: 0.152, hipW: 0.05, shW: 0.115 };
const CHIBI = { ankle: 0.086, knee: 0.254, hipJ: 0.376, hips: 0.436, spine: 0.502, chest: 0.577, clav: 0.627, shoulder: 0.592, elbow: 0.492, wrist: 0.406, hand: 0.065, toe: 0.09, hipW: 0.066, shW: 0.095 };
const HEAD_HUMAN = 0.13, HEAD_CHIBI = 0.31;
// Vessa's tail and wings relative to her hips / chest joints, in fractions of stature
const TAIL = [[0.02, -0.01, -0.075], [0.06, -0.085, -0.097], [0.125, -0.185, -0.088], [0.178, -0.286, -0.073], [0.23, -0.386, -0.035], [0.316, -0.28, -0.005]];
const WING = [[-0.04, 0.035, -0.065], [-0.175, 0.08, -0.11], [-0.316, -0.095, -0.175]];

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export function weldNormals(P, I) {
  const n = P.length / 3, key = (i) => `${Math.round(P[i * 3] * 1e5)},${Math.round(P[i * 3 + 1] * 1e5)},${Math.round(P[i * 3 + 2] * 1e5)}`;
  const map = new Map(), id = new Int32Array(n);
  for (let i = 0; i < n; i++) { const k = key(i); let v = map.get(k); if (v === undefined) { v = map.size; map.set(k, v); } id[i] = v; }
  const acc = new Float64Array(map.size * 3);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; // area-weighted
    for (const v of [I[t], I[t + 1], I[t + 2]]) { const j = id[v] * 3; acc[j] += nx; acc[j + 1] += ny; acc[j + 2] += nz; }
  }
  const N = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const j = id[i] * 3; const l = Math.hypot(acc[j], acc[j + 1], acc[j + 2]) || 1; N[i * 3] = acc[j] / l; N[i * 3 + 1] = acc[j + 1] / l; N[i * 3 + 2] = acc[j + 2] / l; }
  return N;
}

export function autoRig(P, I, opts = {}) {
  const log = opts.progress || (() => {});
  const height = opts.height || 1.15;
  const nV = P.length / 3;
  const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (let i = 0; i < nV; i++) for (let a = 0; a < 3; a++) { const v = P[i * 3 + a]; if (v < mn[a]) mn[a] = v; if (v > mx[a]) mx[a] = v; }
  const H = mx[1] - mn[1];
  const res = opts.resolution || 170;
  const h = H / res, pad = 3;

  // ---- voxelise
  log('voxelising', 0.02);
  const o = mn.map((v) => v - pad * h);
  const nx = Math.ceil((mx[0] - o[0]) / h) + pad, ny = Math.ceil((mx[1] - o[1]) / h) + pad, nz = Math.ceil((mx[2] - o[2]) / h) + pad;
  const N = nx * ny * nz, vox = new Uint8Array(N); // 0 unknown, 1 surface, 2 outside
  const vi = (x, y, z) => x + nx * (y + ny * z);
  const fx = (v) => Math.floor((v - o[0]) / h), fy = (v) => Math.floor((v - o[1]) / h), fz = (v) => Math.floor((v - o[2]) / h);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const L = Math.max(Math.hypot(P[a] - P[b], P[a + 1] - P[b + 1], P[a + 2] - P[b + 2]), Math.hypot(P[a] - P[c], P[a + 1] - P[c + 1], P[a + 2] - P[c + 2]), Math.hypot(P[b] - P[c], P[b + 1] - P[c + 1], P[b + 2] - P[c + 2]));
    const s = Math.max(1, Math.ceil(L / (h * 0.45)));
    for (let i = 0; i <= s; i++) for (let j = 0; j <= s - i; j++) {
      const u = i / s, v = j / s, w = 1 - u - v;
      vox[vi(fx(P[a] * w + P[b] * u + P[c] * v), fy(P[a + 1] * w + P[b + 1] * u + P[c + 1] * v), fz(P[a + 2] * w + P[b + 2] * u + P[c + 2] * v))] = 1;
    }
  }
  { const q = new Int32Array(N); let qh = 0, qt = 0; q[qt++] = 0; vox[0] = 2;
    while (qh < qt) { const c = q[qh++]; const x = c % nx, y = ((c / nx) | 0) % ny, z = (c / (nx * ny)) | 0;
      if (x > 0 && !vox[c - 1]) { vox[c - 1] = 2; q[qt++] = c - 1; }
      if (x < nx - 1 && !vox[c + 1]) { vox[c + 1] = 2; q[qt++] = c + 1; }
      if (y > 0 && !vox[c - nx]) { vox[c - nx] = 2; q[qt++] = c - nx; }
      if (y < ny - 1 && !vox[c + nx]) { vox[c + nx] = 2; q[qt++] = c + nx; }
      if (z > 0 && !vox[c - nx * ny]) { vox[c - nx * ny] = 2; q[qt++] = c - nx * ny; }
      if (z < nz - 1 && !vox[c + nx * ny]) { vox[c + nx * ny] = 2; q[qt++] = c + nx * ny; } } }
  const solidIdx = new Int32Array(N).fill(-1); let nS = 0;
  for (let i = 0; i < N; i++) if (vox[i] !== 2) solidIdx[i] = nS++;
  const solidAt = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < nx && y < ny && z < nz && vox[vi(x, y, z)] !== 2;

  // ---- cross-sections: connected components of the solid in one voxel layer
  const sliceCache = new Map();
  function slice(yw) {
    const iy = clamp(fy(yw), 0, ny - 1);
    if (sliceCache.has(iy)) return sliceCache.get(iy);
    const seen = new Uint8Array(nx * nz), comps = [], st = [];
    for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
      if (seen[x + nx * z] || !solidAt(x, iy, z)) continue;
      let n = 0, sx = 0, sz = 0, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; st.push(x + nx * z); seen[x + nx * z] = 1;
      while (st.length) { const k = st.pop(); const X = k % nx, Z = (k / nx) | 0; n++; sx += X; sz += Z; x0 = Math.min(x0, X); x1 = Math.max(x1, X); z0 = Math.min(z0, Z); z1 = Math.max(z1, Z);
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const XX = X + dx, ZZ = Z + dz; if (XX < 0 || ZZ < 0 || XX >= nx || ZZ >= nz) continue; const kk = XX + nx * ZZ; if (!seen[kk] && solidAt(XX, iy, ZZ)) { seen[kk] = 1; st.push(kk); } } }
      comps.push({ n, area: n * h * h, cx: o[0] + (sx / n + 0.5) * h, cz: o[2] + (sz / n + 0.5) * h, x0: o[0] + x0 * h, x1: o[0] + (x1 + 1) * h, z0: o[2] + z0 * h, z1: o[2] + (z1 + 1) * h });
    }
    sliceCache.set(iy, comps);
    return comps;
  }
  const midX = (mn[0] + mx[0]) / 2;
  const Y = (f) => mn[1] + f * H;
  // the body's own component in a slice: the one spanning the centre line, else the largest
  function central(yw, nearX = midX) {
    const cs = slice(yw); if (!cs.length) return null;
    let best = null;
    for (const c of cs) if (c.x0 <= nearX && c.x1 >= nearX && (!best || c.n > best.n)) best = c;
    if (!best) for (const c of cs) if (!best || c.n > best.n) best = c;
    return best;
  }

  // ---- landmark: neck = least cross-section area in the upper body (3-slice average)
  log('measuring proportions', 0.08);
  const pelvis = central(Y(0.5));
  const bodyX = pelvis ? pelvis.cx : midX;
  let neckF = 0.85, bestA = 1e9;
  for (let f = 0.55; f <= 0.93; f += 0.5 / res) {
    let a = 0, k = 0;
    for (const df of [-1, 0, 1]) { const c = central(Y(f + df / res), bodyX); if (c) { a += c.area; k++; } }
    if (k === 3 && a / 3 < bestA) { bestA = a / 3; neckF = f; }
  }
  const headRatio = 1 - neckF;
  const t = clamp((headRatio - HEAD_HUMAN) / (HEAD_CHIBI - HEAD_HUMAN), 0, 1);
  const R = Object.fromEntries(Object.keys(HUMAN).map((k) => [k, lerp(HUMAN[k], CHIBI[k], t)]));

  // ---- crotch: scanning up from the feet, where the two legs join into one section
  const big = (f) => slice(Y(f)).filter((c) => c.area > h * h * 8);
  const spans = (c) => c.x0 < bodyX - 0.01 * H && c.x1 > bodyX + 0.01 * H;
  let crotchF = null, legsSeen = false;
  for (let f = 0.02; f < neckF - 0.08; f += 1 / res) {
    const cs = big(f);
    const two = cs.some((c) => !spans(c) && c.cx < bodyX) && cs.some((c) => !spans(c) && c.cx > bodyX) && !cs.some(spans);
    if (two) legsSeen = true;
    else if (legsSeen && cs.some(spans)) { crotchF = f; break; }
  }
  const legs = crotchF !== null;
  if (legs) {
    // leg and torso landmarks as fractions of the measured leg and trunk lengths
    // (adult: Drillis & Contini; chibi: Vessa's hand-placed rig)
    const Lc = crotchF, T = neckF - crotchF;
    R.knee = Lc * lerp(0.606, 0.75, t); R.ankle = Lc * lerp(0.083, 0.25, t); R.hipJ = Lc * lerp(1.128, 1.1, t);
    R.hips = crotchF + T * lerp(0.225, 0.29, t); R.spine = crotchF + T * lerp(0.4, 0.49, t);
    R.chest = crotchF + T * lerp(0.625, 0.73, t); R.clav = crotchF + T * lerp(0.85, 0.88, t); R.shoulder = crotchF + T * lerp(0.87, 0.77, t);
  }
  R.neck = neckF - lerp(0.02, 0.0, t); R.head = neckF + lerp(0.02, 0.045, t); R.headEnd = neckF + (1 - neckF) * 0.8;
  R.clav = Math.min(R.clav, R.neck - 0.01); R.shoulder = Math.min(R.shoulder, R.clav - 0.004);
  R.chest = Math.min(R.chest, R.clav - 0.04);

  // ---- spine
  const at = (f, nearX = bodyX) => { const c = central(Y(f), nearX); return c ? [c.cx, Y(f), c.cz] : [bodyX, Y(f), (mn[2] + mx[2]) / 2]; };
  const J = {};
  J.hips = at(R.hips); J.spine = at(R.spine); J.chest = at(R.chest); J.neck = at(R.neck); J.head = at(R.head);
  const headEnd = at(R.headEnd);

  // ---- legs: the two leg sections at knee and ankle height
  let hipW = R.hipW * H;
  const legComp = (c) => !spans(c) && c.cz > J.hips[2] - 0.06 * H; // a tail tip near the ground is behind the hips
  if (legs) { const cs = big(R.ankle).filter(legComp); const l = cs.filter((c) => c.cx < bodyX), r = cs.filter((c) => c.cx > bodyX);
    if (l.length && r.length) hipW = (Math.min(...r.map((c) => c.cx)) - Math.max(...l.map((c) => c.cx))) / 2; }
  function sidePair(f, expect) {
    const cs = big(f).filter(legComp);
    const out = [null, null];
    for (const [k, sd] of [[0, -1], [1, 1]]) { // 0 = their right (-X)
      let best = null, bd = 1e9;
      for (const c of cs) { if ((c.cx - bodyX) * sd <= 0.15 * hipW) continue; const d = Math.abs(c.cx - (bodyX + sd * expect)); if (d < bd && d < expect * 1.6 + 0.04 * H) { bd = d; best = c; } }
      out[k] = best;
    }
    return out;
  }
  const knees = sidePair(R.knee, hipW), ankles = sidePair(R.ankle, hipW);
  for (const [k, sd, nm] of [[0, -1, 'R'], [1, 1, 'L']]) {
    const kn = knees[k] ? [knees[k].cx, Y(R.knee), knees[k].cz] : [bodyX + sd * hipW, Y(R.knee), J.hips[2]];
    const an = ankles[k] ? [ankles[k].cx, Y(R.ankle), ankles[k].cz] : [kn[0], Y(R.ankle), kn[2]];
    J['thigh' + nm] = [lerp(J.hips[0] + sd * hipW, kn[0], 0.55), Y(R.hipJ), J.hips[2]];
    J['shin' + nm] = kn; J['foot' + nm] = an;
    // toe: the most forward solid voxel under the ankle on this side
    let tz = an[2] + R.toe * H * 0.7;
    const iy0 = fy(mn[1]), iy1 = fy(an[1]), ix0 = fx(an[0] - hipW * 0.7), ix1 = fx(an[0] + hipW * 0.7);
    let best = -1e9;
    for (let z = nz - 1; z >= 0 && best < -1e8; z--) for (let y = iy0; y <= iy1 && best < -1e8; y++) for (let x = ix0; x <= ix1; x++) if (solidAt(x, y, z)) { best = o[2] + (z + 0.5) * h; break; }
    if (best > -1e8) tz = Math.max(an[2] + 0.02 * H, best - 0.01 * H);
    J['toe' + nm] = [an[0], mn[1] + 0.02 * H, tz];
  }

  // ---- arms
  const chestC = central(Y(R.shoulder), bodyX);
  const hw = chestC ? Math.min(chestC.x1 - bodyX, bodyX - chestC.x0) : hipW * 1.6;
  const shoulderOff = chestC ? Math.min(R.shW * H, Math.max(hw * 0.9, hipW)) : R.shW * H;
  // T-pose: solid all the way out along the shoulder line, in the chest's own depth (wings sit behind)
  const lineFrac = (sd) => { let k = 0, n = 0; for (let d = shoulderOff; d < shoulderOff + 0.25 * H; d += h) { n++; if (solidAt(fx(bodyX + sd * d), fy(Y(R.shoulder)), fz(J.chest[2]))) k++; } return k / n; };
  const tpose = chestC && Math.min(lineFrac(-1), lineFrac(1)) > 0.7;
  const armsFound = [];
  for (const [sd, nm] of [[-1, 'R'], [1, 'L']]) {
    const sh = [bodyX + sd * shoulderOff, Y(R.shoulder), J.chest[2]];
    J['clav' + nm] = [bodyX + sd * 0.02 * H, Y(R.clav), J.chest[2] + 0.01 * H];
    J['arm' + nm] = sh;
    let el = null, wr = null, end = null;
    if (tpose) {
      const ext = sd < 0 ? chestC.x0 : chestC.x1;
      const reach = Math.abs(ext - sh[0]);
      el = [sh[0] + sd * reach * 0.45, sh[1], sh[2]]; wr = [sh[0] + sd * reach * 0.8, sh[1], sh[2]]; end = [ext - sd * 0.01 * H, sh[1], sh[2]];
    } else {
      // follow the free-hanging arm down from the armpit: one section per slice on this side,
      // outside the trunk and not behind it, each next to the previous one
      const track = []; let prev = null, miss = 0;
      const lowF = legs ? crotchF * 0.6 : 0.15;
      for (let f = R.shoulder - 0.02; f > lowF; f -= 1 / res) {
        let best = null, bd = 1e9;
        for (const c of big(f)) {
          const off = (c.cx - bodyX) * sd;
          if (off < shoulderOff * 0.55 || spans(c) || c.cz < J.chest[2] - 0.08 * H || c.n > res * res * 0.02) continue;
          if (legs && f < crotchF && off < hipW * 1.5) continue;
          const d = prev ? Math.hypot(c.cx - prev.cx, c.cz - prev.cz) : Math.abs(off - shoulderOff);
          if (d < bd && (!prev || d < 0.06 * H)) { bd = d; best = c; }
        }
        if (best) { track.push([f, best]); prev = best; miss = 0; } else if (track.length && ++miss > 0.03 * res) break;
      }
      if (track.length >= 3) {
        const fEnd = track[track.length - 1][0], fSh = R.shoulder;
        const pt = (f) => { if (f >= track[0][0]) { const u = (fSh - f) / Math.max(1e-6, fSh - track[0][0]); const c = track[0][1]; return [lerp(sh[0], c.cx, u), Y(f), lerp(sh[2], c.cz, u)]; }
          let bi = 0; for (let i = 0; i < track.length; i++) if (Math.abs(track[i][0] - f) < Math.abs(track[bi][0] - f)) bi = i; const c = track[bi][1]; return [c.cx, Y(f), c.cz]; };
        el = pt(fSh - 0.47 * (fSh - fEnd)); wr = pt(fEnd + 0.25 * (fSh - fEnd)); end = pt(fEnd + 0.01);
        armsFound.push([nm, fSh - fEnd]);
      } else {
        // arm fused with the body all the way down: proportional placement
        el = [sh[0] + sd * 0.02 * H, Y(R.elbow), sh[2]]; wr = [sh[0] + sd * 0.035 * H, Y(R.wrist), sh[2] + 0.02 * H];
      }
    }
    J['fore' + nm] = el; J['hand' + nm] = wr;
    if (!end) { const d = wr.map((v, k) => v - el[k]); const l = Math.hypot(...d) || 1; end = wr.map((v, k) => v + d[k] / l * R.hand * H); }
    J['handEnd' + nm] = end;
  }
  // an arm that disappears into the body early (hand on the hip, sleeve merged) takes the mirror
  // image of the other arm: generated characters are built symmetric in an A-pose
  const armLen = Object.fromEntries(armsFound);
  for (const [a, b] of [['R', 'L'], ['L', 'R']]) {
    if ((armLen[b] || 0) > 0.12 && (armLen[a] || 0) < 0.6 * armLen[b]) {
      for (const j of ['fore', 'hand', 'handEnd']) { const q = J[j + b]; J[j + a] = [2 * bodyX - q[0], q[1], q[2]]; }
      armLen[a] = armLen[b]; armsFound.push([a + ' (mirrored)', 0]);
    }
  }

  // ---- tail and wings from Vessa's layout, active only where the model has volume
  const S = H;
  const tailPts = TAIL.map((p) => [J.hips[0] + p[0] * S, J.hips[1] + p[1] * S, J.hips[2] + p[2] * S]);
  const wingPts = (sd) => WING.map((p) => [J.chest[0] - sd * p[0] * S, J.chest[1] + p[1] * S, J.chest[2] + p[2] * S]);
  const wR = wingPts(-1), wL = wingPts(1);

  const bones = [];
  const add = (name, head, tail) => { const parent = BONES.find((b) => b[0] === name)[1]; bones.push({ name, parent, head, tail, active: true }); };
  add('hips', J.hips, J.spine); add('spine', J.spine, J.chest); add('chest', J.chest, J.neck); add('neck', J.neck, J.head); add('head', J.head, headEnd);
  for (const nm of ['R', 'L']) { add('clav' + nm, J['clav' + nm], J['arm' + nm]); add('arm' + nm, J['arm' + nm], J['fore' + nm]); add('fore' + nm, J['fore' + nm], J['hand' + nm]); add('hand' + nm, J['hand' + nm], J['handEnd' + nm]); }
  for (const nm of ['R', 'L']) { add('thigh' + nm, J['thigh' + nm], J['shin' + nm]); add('shin' + nm, J['shin' + nm], J['foot' + nm]); add('foot' + nm, J['foot' + nm], J['toe' + nm]); }
  for (let i = 0; i < 5; i++) add('tail' + i, tailPts[i], tailPts[i + 1]);
  add('wing1R', wR[0], wR[1]); add('wing2R', wR[1], wR[2]); add('wing1L', wL[0], wL[1]); add('wing2L', wL[1], wL[2]);
  bones.sort((a, b) => BONES.findIndex((x) => x[0] === a.name) - BONES.findIndex((x) => x[0] === b.name));

  const segPts = (a, b) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); const s = Math.max(2, Math.ceil(L / (h * 0.5))); const pts = []; for (let i = 0; i <= s; i++) pts.push(a.map((v, k) => v + (b[k] - v) * i / s)); return pts; };
  const near = (x, y, z, r) => { for (let dz = -r; dz <= r; dz++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (solidAt(x + dx, y + dy, z + dz)) return true; return false; };
  const solidFrac = (a, b) => { const pts = segPts(a, b); let k = 0; const r = Math.max(1, Math.round(0.012 * H / h)); for (const p of pts) if (near(fx(p[0]), fy(p[1]), fz(p[2]), r)) k++; return k / pts.length; };
  const want = { tail: opts.tail, wings: opts.wings };
  const hasTail = want.tail ?? (solidFrac(tailPts[1], tailPts[3]) > 0.5);
  const hasWings = want.wings ?? (Math.min(solidFrac(wR[0], wR[2]), solidFrac(wL[0], wL[2])) > 0.45);
  for (const b of bones) { if (b.name.startsWith('tail')) b.active = hasTail; if (b.name.startsWith('wing')) b.active = hasWings; }
  // no separate legs (a mermaid, a long robe, a ghost): the lower body follows the hips, so the
  // walk cycle never tears it in two
  if (!legs) for (const b of bones) if (/^(thigh|shin|foot)/.test(b.name)) b.active = false;

  // ---- geodesic distances through the solid, stored per solid voxel only
  // Dial's bucket queue on integer distances (1/8 voxel units: edge costs 8, 11, 14) instead of a
  // binary heap; the padded grid keeps every solid voxel's 26 neighbours in range
  const NB = [], NC = [];
  for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy || dz) { NB.push(dx + nx * (dy + ny * dz)); NC.push(Math.round(Math.hypot(dx, dy, dz) * 8)); }
  const UNIT = h / 8, CUT = Math.round(0.4 * H / UNIT), DN = 0.05 * H, lam = 4, alpha = 0.5, INF = 0x3fffffff;
  const dist = bones.map(() => null);
  bones.forEach((b, bi) => {
    if (!b.active) return;
    log('binding ' + b.name, 0.15 + 0.75 * bi / bones.length);
    const d = new Int32Array(nS).fill(INF);
    const buckets = Array.from({ length: 16 }, () => []);
    let count = 0;
    let seeded = 0;
    for (const p of segPts(b.head, b.tail)) { const x = fx(p[0]), y = fy(p[1]), z = fz(p[2]); if (!solidAt(x, y, z)) continue; const k = vi(x, y, z), s2 = solidIdx[k]; if (d[s2] > 0) { d[s2] = 0; buckets[0].push(k); count++; seeded++; } }
    if (!seeded) { // snap the segment midpoint to the nearest solid voxel
      const m = b.head.map((v, k) => (v + b.tail[k]) / 2); const cx = fx(m[0]), cy = fy(m[1]), cz = fz(m[2]);
      let best = -1, bd = 1e9; const r = Math.ceil(0.08 * H / h);
      for (let z = cz - r; z <= cz + r; z++) for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) if (solidAt(x, y, z)) { const dd = (x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2; if (dd < bd) { bd = dd; best = vi(x, y, z); } }
      if (best < 0) { b.active = false; return; }
      d[solidIdx[best]] = 0; buckets[0].push(best); count++;
    }
    for (let cur = 0; count > 0 && cur <= CUT; cur++) {
      const bk = buckets[cur & 15];
      while (bk.length) {
        const c = bk.pop(); count--;
        if (d[solidIdx[c]] !== cur) continue;
        for (let j = 0; j < 26; j++) { const k = c + NB[j], s2 = solidIdx[k]; if (s2 < 0) continue; const nv = cur + NC[j]; if (nv < d[s2]) { d[s2] = nv; buckets[nv & 15].push(k); count++; } }
      }
    }
    dist[bi] = d;
  });

  // ---- weights
  log('weights', 0.92);
  const JI = new Uint16Array(nV * 4), W = new Float32Array(nV * 4);
  let unbound = 0;
  const ws = [];
  for (let i = 0; i < nV; i++) {
    const x = fx(P[i * 3]), y = fy(P[i * 3 + 1]), z = fz(P[i * 3 + 2]);
    ws.length = 0;
    for (let bi = 0; bi < bones.length; bi++) { const d = dist[bi]; if (!d) continue; let dm = INF;
      for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y2 = y + dy, Z = z + dz; if (X < 0 || Y2 < 0 || Z < 0 || X >= nx || Y2 >= ny || Z >= nz) continue; const s = solidIdx[vi(X, Y2, Z)]; if (s >= 0 && d[s] < dm) dm = d[s]; }
      dm = dm >= INF ? 1e9 : dm * UNIT;
      if (dm < 1e8) { const dd = Math.max(dm, h * 0.5) / DN; ws.push([bi, Math.pow((1 - alpha) * dd + alpha * dd * dd, -lam)]); } }
    if (!ws.length) { unbound++;
      const p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]; let bb = 0, bd = 1e9;
      bones.forEach((b, bi) => { if (!b.active) return; const a = b.head, c = b.tail; const ab = c.map((v, k) => v - a[k]), ap = p.map((v, k) => v - a[k]);
        const tt = clamp((ab[0] * ap[0] + ab[1] * ap[1] + ab[2] * ap[2]) / (ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2 || 1), 0, 1);
        const dd = Math.hypot(...ap.map((v, k) => v - ab[k] * tt)); if (dd < bd) { bd = dd; bb = bi; } });
      JI[i * 4] = bb; W[i * 4] = 1; continue; }
    ws.sort((a, b) => b[1] - a[1]);
    const top = ws.slice(0, 4); const s = top.reduce((a, w) => a + w[1], 0);
    top.forEach(([bi, w], k) => { JI[i * 4 + k] = bi; W[i * 4 + k] = w / s; });
  }

  // ---- to metres, feet on the ground
  const sc = height / H, oy = -mn[1];
  const T = (p) => [p[0] * sc, (p[1] + oy) * sc, p[2] * sc];
  const P2 = new Float32Array(P.length);
  for (let i = 0; i < nV; i++) { const q = T([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]); P2[i * 3] = q[0]; P2[i * 3 + 1] = q[1]; P2[i * 3 + 2] = q[2]; }
  const outBones = bones.map((b) => ({ name: b.name, parent: b.parent, head: T(b.head), tail: T(b.tail), active: b.active }));
  log('done', 1);
  return {
    positions: P2, joints: JI, weights: W, bones: outBones,
    report: { headRatio: +headRatio.toFixed(3), legs, crotch: legs ? +crotchF.toFixed(3) : null, arms: tpose ? 2 : Object.keys(armLen).length, mirrored: armsFound.filter((a) => /mirrored/.test(a[0])).map((a) => a[0][0]), proportion: t < 0.25 ? 'adult' : t > 0.75 ? 'chibi' : 'stylised', blend: +t.toFixed(2), tpose: !!tpose, tail: hasTail, wings: hasWings, unbound, voxels: nS, scale: sc },
  };
}
