// Sky-swift: the player can turn into a large glowing bird and fly without limit over an
// endless landscape. The far terrain is displaced on the GPU (same noise as the CPU height
// query used for collision), so it can follow the camera to the horizon without rebuilds.
// Also: two cloud decks, stars, a mountain ring, lakes, instanced forests, sparkle trail.
import * as THREE from 'three';
import { U } from './materials.js';

const LAKE = -10;
const CEILING = 2200;
const fract = (x) => x - Math.floor(x);
const sstep = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

// ---------- shared noise (JS mirror of the GLSL below) ----------
function hash2(x, y) {
  let a = fract(x * 0.1031), b = fract(y * 0.1031), c = fract(x * 0.1031);
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
  a += d; b += d; c += d;
  return fract((a + b) * c);
}
function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy), b = hash2(ix + 1, iy), c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
function fbm(x, y, oct) {
  let s = 0, a = 0.5, n = 0;
  for (let i = 0; i < oct; i++) { s += a * vnoise(x, y); n += a; x = x * 2.03 + 17.1; y = y * 2.03 + 11.7; a *= 0.5; }
  return s / n;
}
function localTerrain(x, z) {
  const d = Math.hypot(x - 5, z + 3);
  const h = Math.sin(x * 0.045) * Math.cos(z * 0.05) * 3 + Math.sin(x * 0.11 + z * 0.07) * 1.2 + 2;
  return -0.02 + sstep(34, 80, d) * h * 2.2;
}
export function groundH(x, z) {
  const d = Math.hypot(x - 5, z + 3);
  const k = sstep(230, 1400, d);
  let h = localTerrain(x, z);
  if (k > 0) {
    const n = fbm(x * 0.0007, z * 0.0007, 5);
    const r = vnoise(x * 0.00035 + 5.2, z * 0.00035 + 1.3);
    const ri = 1 - Math.abs(2 * fbm(x * 0.0016 + 3.1, z * 0.0016 + 7.7, 4) - 1);
    h += k * ((n - 0.45) * 320 + sstep(0.55, 0.85, r) * ri * ri * 430);
  }
  return h;
}
function forestMask(x, z) { return vnoise(x * 0.0022 + 9.1, z * 0.0022) * 0.65 + vnoise(x * 0.009, z * 0.009 + 4.4) * 0.35; }

const GLSL_NOISE = /* glsl */`
  float gHash(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
  float gNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    float a = gHash(i), b = gHash(i+vec2(1.,0.)), c = gHash(i+vec2(0.,1.)), d = gHash(i+vec2(1.,1.));
    return a + (b-a)*f.x + (c-a)*f.y + (a-b-c+d)*f.x*f.y; }
  float gFbm(vec2 p, int oct){ float s=0., a=.5, n=0.; for(int i=0;i<6;i++){ if(i>=oct) break; s+=a*gNoise(p); n+=a; p=p*2.03+vec2(17.1,11.7); a*=.5; } return s/n; }
  float gLocal(vec2 w){ float d = length(w-vec2(5.,-3.)); float h = sin(w.x*0.045)*cos(w.y*0.05)*3.0 + sin(w.x*0.11+w.y*0.07)*1.2 + 2.0; return -0.02 + smoothstep(34.,80.,d)*h*2.2; }
  float groundH(vec2 w){
    float d = length(w-vec2(5.,-3.));
    float k = smoothstep(230., 1400., d);
    float h = gLocal(w);
    if(k > 0.0){
      float n = gFbm(w*0.0007, 5);
      float r = gNoise(w*0.00035+vec2(5.2,1.3));
      float ri = 1.0-abs(2.0*gFbm(w*0.0016+vec2(3.1,7.7), 4)-1.0);
      h += k*((n-0.45)*320.0 + smoothstep(0.55,0.85,r)*ri*ri*430.0);
    }
    return h;
  }
  float forestMask(vec2 w){ return gNoise(w*0.0022+vec2(9.1,0.))*0.65 + gNoise(w*0.009+vec2(0.,4.4))*0.35; }
`;

// grid whose spacing grows towards the edge (fine near the camera, coarse at the horizon)
function radialGrid(N, R) {
  const f = (u) => Math.sign(u) * R * (0.06 * Math.abs(u) + 0.94 * Math.abs(u) ** 5);
  const pos = [], idx = [];
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) pos.push(f(i / N * 2 - 1), 0, f(j / N * 2 - 1));
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(idx);
  return { g, snap: f(2 / N) };
}

function makeGround() {
  const { g, snap } = radialGrid(220, 26000);
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.93, metalness: 0, envMapIntensity: 0.6 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${GLSL_NOISE}\nvarying vec3 vGW; varying vec3 vGN;`)
      .replace('#include <beginnormal_vertex>', `
        vec3 wp0 = (modelMatrix*vec4(position,1.0)).xyz;
        float e = max(3.0, length(wp0.xz-cameraPosition.xz)*0.012);
        float h0 = groundH(wp0.xz);
        float hx = groundH(wp0.xz+vec2(e,0.)), hz = groundH(wp0.xz+vec2(0.,e));
        vec3 objectNormal = normalize(vec3(h0-hx, e, h0-hz));
        vGN = objectNormal;
        // sink under the detailed local terrain and the building
        if(abs(wp0.x)<151.0 && abs(wp0.z)<151.0) h0 -= 1.5;
        if(wp0.x>-25.0 && wp0.x<25.0 && wp0.z>-19.0 && wp0.z<13.0) h0 -= 6.0;
        vGW = vec3(wp0.x, h0, wp0.z);`)
      .replace('#include <begin_vertex>', 'vec3 transformed = vec3(position.x, h0, position.z);');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${GLSL_NOISE}\nvarying vec3 vGW; varying vec3 vGN;`)
      .replace('#include <color_fragment>', `
        {
          vec3 w = vGW; vec3 n = normalize(vGN); float h = w.y;
          float slope = 1.0-n.y;
          float dist = length(w.xz-cameraPosition.xz);
          float near = 1.0-smoothstep(400.0, 2500.0, dist);
          vec3 grass = vec3(0.075,0.12,0.035), grass2 = vec3(0.13,0.16,0.05);
          vec3 forest = vec3(0.022,0.05,0.022), rock = vec3(0.16,0.145,0.13);
          vec3 snow = vec3(0.8,0.83,0.88), sand = vec3(0.3,0.27,0.19);
          vec3 c = mix(grass, grass2, gNoise(w.xz*0.004));
          c *= 0.85 + 0.3*gNoise(w.xz*0.03)*near;
          vec2 fs = vec2(170.0,120.0);
          vec2 cell = floor(w.xz/fs); vec2 fr = fract(w.xz/fs);
          float hc = gHash(cell+vec2(3.0,7.0));
          float fieldMask = smoothstep(0.45,0.6,gNoise(w.xz*0.0009+vec2(3.7,0.))) * (1.0-smoothstep(0.03,0.09,slope)) * (1.0-smoothstep(60.0,110.0,h));
          vec3 fc = hc<0.25 ? vec3(0.36,0.29,0.1) : hc<0.5 ? vec3(0.16,0.21,0.055) : hc<0.75 ? vec3(0.24,0.2,0.09) : vec3(0.1,0.17,0.045);
          fc *= 0.9 + 0.1*sin((hc>0.5 ? fr.x : fr.y)*140.0)*(1.0-smoothstep(60.0, 260.0, dist));
          float edge = min(min(fr.x,1.0-fr.x), min(fr.y,1.0-fr.y));
          fc = mix(fc, forest*1.4, (1.0-smoothstep(0.0,0.03,edge))*0.85*(1.0-smoothstep(1500.0,5000.0,dist)));
          c = mix(c, fc, fieldMask);
          c = mix(c, forest, smoothstep(0.52,0.6,forestMask(w.xz)) * (1.0-smoothstep(0.3,0.5,slope)));
          c = mix(c, rock, smoothstep(0.22,0.42,slope));
          c = mix(c, snow, smoothstep(250.0,300.0,h+gNoise(w.xz*0.01)*50.0)*(1.0-smoothstep(0.45,0.65,slope)));
          c = mix(c, sand, 1.0-smoothstep(${LAKE.toFixed(1)}+0.4, ${LAKE.toFixed(1)}+3.5, h));
          diffuseColor.rgb *= c;
        }`);
  };
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.receiveShadow = false;
  return { mesh, snap };
}

function makeLake() {
  // tiny procedural wave normal map
  const S = 128, data = new Uint8Array(S * S * 4);
  const hgt = (x, y) => Math.sin((x / S) * Math.PI * 2 * 3 + Math.sin((y / S) * Math.PI * 2 * 2) * 1.5) * 0.5 + Math.sin((y / S) * Math.PI * 2 * 5 + (x / S) * Math.PI * 2) * 0.3 + vnoise(x / 8, y / 8) * 0.6;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = hgt(x + 1, y) - hgt(x - 1, y), dy = hgt(x, y + 1) - hgt(x, y - 1);
    const n = new THREE.Vector3(-dx * 1.2, -dy * 1.2, 1).normalize();
    const i = (y * S + x) * 4;
    data[i] = (n.x * 0.5 + 0.5) * 255; data[i + 1] = (n.y * 0.5 + 0.5) * 255; data[i + 2] = (n.z * 0.5 + 0.5) * 255; data[i + 3] = 255;
  }
  const nt = new THREE.DataTexture(data, S, S); nt.wrapS = nt.wrapT = THREE.RepeatWrapping; nt.repeat.set(900, 900); nt.needsUpdate = true;
  nt.generateMipmaps = true; nt.minFilter = THREE.LinearMipmapLinearFilter; nt.magFilter = THREE.LinearFilter;
  const m = new THREE.MeshStandardMaterial({ color: 0x041018, roughness: 0.07, metalness: 0, normalMap: nt, normalScale: new THREE.Vector2(0.35, 0.35), envMapIntensity: 1.6 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(60000, 60000).rotateX(-Math.PI / 2), m);
  mesh.position.y = LAKE; mesh.frustumCulled = false;
  return mesh;
}

function makeMountains() {
  const SEG = 360, rows = [[38000, -60, 0], [21000, 0, 0.02], [17500, 0.35, 0.25], [16200, 0.75, 0.55], [15600, 1, 1]];
  const pos = [], col = [], idx = [];
  const rock = new THREE.Color(0.11, 0.12, 0.14), snow = new THREE.Color(0.85, 0.88, 0.94), base = new THREE.Color(0.05, 0.08, 0.05);
  for (let i = 0; i <= SEG; i++) {
    const a = (i / SEG) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    // periodic noise along the ring
    const P = 700 + 1500 * Math.pow(fbm(ca * 3 + 10, sa * 3 + 10, 5), 1.6) * 1.6 + 380 * Math.abs(Math.sin(a * 23.0 + fbm(ca * 9, sa * 9, 3) * 6));
    rows.forEach(([r, hy, jit], k) => {
      const jr = r + (fbm(ca * 8 + k, sa * 8, 3) - 0.5) * 1200 * jit;
      const y = k === 0 ? hy : hy * P * (0.85 + 0.3 * fbm(ca * 20 + k, sa * 20, 2));
      pos.push(ca * jr, y, sa * jr);
      const c = base.clone().lerp(rock, Math.min(1, hy * 2)).lerp(snow, sstep(900, 1500, y) * (k >= 3 ? 1 : 0.4));
      col.push(c.r, c.g, c.b);
    });
  }
  const R = rows.length;
  for (let i = 0; i < SEG; i++) for (let k = 0; k < R - 1; k++) {
    const a = i * R + k, b = a + 1, c = a + R, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false;
  return mesh;
}

function makeClouds(y, scale, cover, thin, stretch) {
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
    uniforms: {
      uTime: U.uTime, uSunDir: U.uSunDir, uSunCol: U.uSunCol, uAmbient: U.uAmbient,
      uHorizon: { value: new THREE.Color() }, uSkyTint: { value: new THREE.Color() },
      uOpacity: { value: 0 }, uScale: { value: scale }, uCover: { value: cover }, uThin: { value: thin }, uStretch: { value: new THREE.Vector2(...stretch) },
      uY: { value: y },
    },
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: /* glsl */`
      ${GLSL_NOISE}
      uniform float uTime, uOpacity, uScale, uCover, uThin, uY, uAmbient; uniform vec2 uStretch;
      uniform vec3 uSunDir, uSunCol, uHorizon, uSkyTint;
      varying vec3 vW;
      void main(){
        vec2 p = vW.xz*uScale*uStretch + uTime*vec2(0.006,0.0022);
        float n = gFbm(p, 6);
        float c = smoothstep(uCover, uCover+0.22, n);
        if(c < 0.003) discard;
        float n2 = gFbm(p + uSunDir.xz*0.08, 6);
        float shade = clamp(0.6 + (n-n2)*3.5, 0.15, 1.0);
        bool below = cameraPosition.y < uY;
        vec3 V = normalize(vW - cameraPosition);
        float toSun = max(dot(V, uSunDir), 0.0);
        vec3 amb = uSkyTint*(0.25+0.75*uAmbient);
        vec3 col = amb*0.55 + uSunCol*0.16*shade;
        if(below){
          col *= mix(0.55, 1.0, 1.0-c);                 // darker, thicker bellies
          col += uSunCol*0.25*pow(toSun, 8.0)*(1.0-c)*1.5; // silver lining near the sun
        } else {
          col += uSunCol*0.05*pow(toSun, 4.0);
        }
        float d = length(vW.xz - cameraPosition.xz);
        float far = smoothstep(2500.0, 22000.0, d);
        col = mix(col, uHorizon, far*0.85);
        float a = c*uThin*uOpacity*(1.0 - smoothstep(16000.0, 28000.0, d));
        gl_FragColor = vec4(col, a);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(60000, 60000).rotateX(-Math.PI / 2), m);
  mesh.position.y = y; mesh.frustumCulled = false; mesh.renderOrder = 2;
  return mesh;
}

function makeStars() {
  const N = 5000, pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u);
    const y = Math.abs(u) * 0.98 + 0.02;
    pos.set([Math.cos(a) * r * 18000, y * 18000, Math.sin(a) * r * 18000], i * 3);
    const t = Math.random(), b = 0.4 + Math.pow(Math.random(), 6) * 3;
    col.set([b * (0.8 + t * 0.2), b * (0.85 + 0.1 * t), b * (1.0 - t * 0.2)], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = new THREE.PointsMaterial({ size: 1.8, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false, fog: false, opacity: 0 });
  const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = -1;
  return p;
}

// ---------- the bird ----------
function buildBird() {
  const root = new THREE.Group();
  const body = new THREE.MeshPhysicalMaterial({
    color: 0x16305a, roughness: 0.38, metalness: 0.1, sheen: 1, sheenColor: new THREE.Color(0x46e0d4), sheenRoughness: 0.4,
    iridescence: 0.7, iridescenceIOR: 1.4, clearcoat: 0.4, clearcoatRoughness: 0.3, emissive: 0x0c3a48, emissiveIntensity: 0.25,
  });
  const wingMat = body.clone(); wingMat.side = THREE.DoubleSide; wingMat.vertexColors = true; wingMat.color.set(0xffffff);
  wingMat.emissive.set(0x1aa6b0); wingMat.emissiveIntensity = 0.22;
  // Feather structure, drawn in the wing's own plane (x = span, z = toward the trailing edge):
  //  - trailing half: flight feathers (remiges), one per 8.5 cm of span, each with its shaft (rachis)
  //    set OFF-centre: the leading vane is narrower than the trailing one - the asymmetry that lets a
  //    primary feather act as its own aerofoil. Barbs leave the rachis at ~45 deg, sweeping toward the
  //    tip, as fine parallel ridges (~1 mm). Each feather overlaps the next: its free edge casts a soft shadow.
  //  - leading half: coverts, short rounded feathers in staggered rows like scales (overlapping arcs).
  //  - the quills carry the swift's light: a faint teal glow along every rachis.
  wingMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFP = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vFP;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float fx = vFP.x, fz = vFP.z;
        float rem = smoothstep(-0.05, 0.08, fz);                          // remiges behind, coverts in front
        // remiges
        float cw = 0.085, ci = floor(fx / cw); float u = fract(fx / cw) - 0.5;
        float sweep = fz * 0.25;                                           // feathers rake outward toward their tips
        u = fract((fx + sweep) / cw) - 0.5;
        float rach = 1.0 - smoothstep(0.0, 0.045, abs(u + 0.14));          // off-centre shaft
        float side = sign(u + 0.14);
        float barb = 0.5 + 0.5 * sin(((fz * 1.0) - side * (u + 0.14) * cw * 1.0) * 6.2831 / 0.0045);
        float vane = 0.78 + 0.22 * barb;
        float overlap = 1.0 - 0.38 * smoothstep(0.15, 0.5, u);             // shadow under the next feather's edge
        float gap = 1.0 - 0.6 * (1.0 - smoothstep(0.47, 0.5, abs(u))) * 0.0 - 0.5 * smoothstep(0.46, 0.5, abs(u));
        float remP = vane * overlap * gap * (1.0 - 0.25 * rach);
        // coverts: staggered rows of rounded tips
        vec2 cq = vec2(fx / 0.11, fz / 0.09); float row = floor(cq.y); cq.x += mod(row, 2.0) * 0.5;
        vec2 cf = fract(cq) - vec2(0.5, 0.0);
        float tipArc = length(vec2(cf.x, (cf.y - 0.15) * 0.9));
        float covP = (0.72 + 0.28 * smoothstep(0.55, 0.2, tipArc)) * (0.85 + 0.15 * sin(cf.x * 60.0 + cf.y * 20.0));
        float feather = mix(covP, remP, rem);
        diffuseColor.rgb *= feather;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(0.25, 1.1, 1.05) * rach * rem * 0.35;`);
  };
  wingMat.customProgramCacheKey = () => 'swift-feather';
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.0, 4.2, 4.0) });

  const torso = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), body); torso.scale.set(0.27, 0.24, 0.85); root.add(torso);
  const chest = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), body); chest.scale.set(0.25, 0.22, 0.4); chest.position.set(0, -0.06, -0.35); root.add(chest);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 20, 14), body); head.position.set(0, 0.07, -0.78); head.scale.set(1, 0.92, 1.1); root.add(head);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.26, 10).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xd9b25a, roughness: 0.4, emissive: 0x3a2a08 }));
  beak.position.set(0, 0.04, -1.03); root.add(beak);
  for (const s of [-1, 1]) { const eye = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), glow); eye.position.set(0.13 * s, 0.12, -0.86); root.add(eye); }

  const shapeGeo = (pts, span, cA, cB) => {
    const sh = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
    const g = new THREE.ShapeGeometry(sh, 6).rotateX(-Math.PI / 2);
    const p = g.attributes.position, c = new Float32Array(p.count * 3);
    const A = new THREE.Color(cA), B = new THREE.Color(cB), t = new THREE.Color();
    for (let i = 0; i < p.count; i++) { t.copy(A).lerp(B, Math.min(1, Math.max(0, p.getX(i) / span))); c.set([t.r, t.g, t.b], i * 3); }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    g.computeVertexNormals();
    return g;
  };
  // forked tail
  const tail = new THREE.Mesh(shapeGeo([[-0.1, -0.55], [0.1, -0.55], [0.45, -1.45], [0.16, -1.15], [0, -1.25], [-0.16, -1.15], [-0.45, -1.45]], 0.45, 0x1a3866, 0x2fb8c0), wingMat);
  tail.position.y = 0.02; root.add(tail);

  const wings = [];
  for (const side of [1, -1]) {
    const holder = new THREE.Group(); holder.scale.x = side; holder.position.set(0.12 * side, 0.08, -0.25); root.add(holder);
    const inner = new THREE.Group(); holder.add(inner);
    inner.add(new THREE.Mesh(shapeGeo([[0, 0.28], [0.7, 0.24], [1.35, 0.14], [1.35, -0.32], [0.7, -0.42], [0, -0.5]], 1.35, 0x14284e, 0x1d4f7a), wingMat));
    const outer = new THREE.Group(); outer.position.x = 1.33; inner.add(outer);
    outer.add(new THREE.Mesh(shapeGeo([[0, 0.14], [0.8, 0.04], [1.85, -0.3], [1.55, -0.38], [1.3, -0.33], [1.32, -0.47], [1.0, -0.42], [1.02, -0.52], [0.6, -0.45], [0, -0.32]], 1.85, 0x1d4f7a, 0x52f0de), wingMat));
    const tip = new THREE.Object3D(); tip.position.set(1.8, 0, 0.28); outer.add(tip);
    wings.push({ inner, outer, tip });
  }
  root.scale.setScalar(1.4);
  root.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
  return { root, wings };
}

// GPU sparkles (trail + transformation burst)
function makeSparkles(N = 600) {
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array(N * 3), life = new Float32Array(N), seed = new Float32Array(N);
  for (let i = 0; i < N; i++) seed[i] = Math.random();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('life', new THREE.BufferAttribute(life, 1).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uPR: { value: 1 } },
    vertexShader: `attribute float life; attribute float seed; varying float vL; varying float vS; uniform float uPR;
      void main(){ vL = life; vS = seed; vec4 mv = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*mv;
        gl_PointSize = life > 0.0 ? (0.07 + 0.11*seed) * life * 520.0 * uPR / max(-mv.z, 0.5) : 0.0; }`,
    fragmentShader: `varying float vL; varying float vS;
      void main(){ vec2 c = gl_PointCoord-0.5; float r = length(c); if(r>0.5) discard;
        float a = smoothstep(0.5, 0.0, r); a *= a;
        vec3 col = mix(vec3(0.35,1.0,0.92), vec3(1.0,0.85,0.5), vS);
        gl_FragColor = vec4(col*a*vL*1.4, 1.0); }`,
  });
  const p = new THREE.Points(g, m); p.frustumCulled = false;
  const vel = new Float32Array(N * 3);
  let next = 0;
  return {
    points: p,
    emit(at, v, spread = 0.6) {
      const i = next; next = (next + 1) % N;
      pos.set([at.x, at.y, at.z], i * 3);
      vel.set([v.x + (Math.random() - 0.5) * spread, v.y + (Math.random() - 0.5) * spread, v.z + (Math.random() - 0.5) * spread], i * 3);
      life[i] = 1;
    },
    update(dt) {
      for (let i = 0; i < N; i++) {
        if (life[i] <= 0) continue;
        life[i] -= dt * (0.7 + seed[i] * 0.6);
        pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
        vel[i * 3] *= 0.97; vel[i * 3 + 1] *= 0.97; vel[i * 3 + 2] *= 0.97;
      }
      g.attributes.position.needsUpdate = true; g.attributes.life.needsUpdate = true;
    },
  };
}

export class Flight {
  constructor(scene, camera, q) {
    this.scene = scene; this.camera = camera;
    this.active = false; this.t = 0;
    this.pos = new THREE.Vector3(); this.dir = new THREE.Vector3(0, 0, -1);
    this.yaw = 0; this.pitch = 0; this.bank = 0; this.speed = 0; this.vy = 0;
    this.flapPhase = 0; this.flapAmt = 0; this.lastFlapSound = 0;
    this.camPos = new THREE.Vector3(); this.fov = 72;
    this.keys = {};
    addEventListener('keydown', (e) => { this.keys[e.code] = true; });
    addEventListener('keyup', (e) => { this.keys[e.code] = false; });
    addEventListener('blur', () => { this.keys = {}; });
    this.onFlap = null;

    const bird = buildBird();
    this.bird = bird.root; this.wings = bird.wings; this.bird.visible = false;
    scene.add(this.bird);
    this.sparkles = makeSparkles();
    scene.add(this.sparkles.points);

    // the world beyond the fence (only shown in flight)
    this.env = new THREE.Group(); this.env.visible = false;
    const gr = makeGround(); this.ground = gr.mesh; this.groundSnap = gr.snap;
    this.lake = makeLake();
    this.mountains = makeMountains();
    this.clouds = makeClouds(520, 0.00042, 0.53, 0.97, [1, 1]);
    this.cirrus = makeClouds(1900, 0.00016, 0.56, 0.55, [0.35, 1.4]);
    this.stars = makeStars();
    this.env.add(this.ground, this.lake, this.mountains, this.clouds, this.cirrus, this.stars);
    // instanced forest canopies around the camera (deterministic per world cell)
    // a pine: two stacked cones and a short trunk, merged into one geometry
    const parts = [new THREE.ConeGeometry(1, 0.62, 7).translate(0, 0.42, 0), new THREE.ConeGeometry(0.72, 0.5, 7).translate(0, 0.72, 0), new THREE.CylinderGeometry(0.08, 0.1, 0.2, 5).translate(0, 0.1, 0)];
    const blob = new THREE.BufferGeometry();
    { const pos = [], nor = []; for (const g of parts) { const ng = g.toNonIndexed(); pos.push(...ng.attributes.position.array); nor.push(...ng.attributes.normal.array); }
      blob.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); blob.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); }
    this.maxTrees = q.grass > 20000 ? 6000 : 2200;
    this.forest = new THREE.InstancedMesh(blob, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), this.maxTrees);
    this.forest.count = 0; this.forest.frustumCulled = false;
    this.forest.setColorAt(0, new THREE.Color());
    this.env.add(this.forest);
    this.forestCentre = new THREE.Vector2(1e9, 1e9);
    scene.add(this.env);
  }

  floorAt(x, z) {
    // tree crowns: a rounded cap over each canopy so the swift banks over leaves, never through trunks
    let tf = -1e9;
    for (const c of this.world ? this.world.circles : []) {
      const d = Math.hypot(x - c.x, z - c.z);
      if (d < c.crown) tf = Math.max(tf, c.top - 0.6 * c.crown * (d / c.crown) ** 2 + 0.6);
    }
    const base = this._floorAt(x, z);
    return Math.max(base, tf);
  }
  _floorAt(x, z) {
    if (x > -23 && x < 23 && z > -17.5 && z < 11) return 9.2; // over the roofs
    return Math.max(groundH(x, z), LAKE) + 1.8;
  }

  start(from, yaw, cameraPos) {
    this.active = true; this.t = 0;
    this.pos.copy(from); this.pos.y = Math.max(this.pos.y, this.floorAt(from.x, from.z) - 0.5);
    this.yaw = yaw; this.pitch = 0.35; this.bank = 0; this.speed = 12; this.vy = 6;
    this.camPos.copy(cameraPos);
    if (this.camPos.distanceTo(this.pos) > 15) this.camPos.copy(this.pos).add(new THREE.Vector3(Math.sin(yaw) * 7, 2.5, Math.cos(yaw) * 7));
    this.bird.visible = true; this.env.visible = true;
    this.bird.scale.setScalar(0.01);
    for (let i = 0; i < 160; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(2 + Math.random() * 5); v.y = Math.abs(v.y) + 1;
      this.sparkles.emit(this.pos.clone().add(new THREE.Vector3(0, 0.6, 0)), v, 1);
    }
    this.camera.near = 0.3; this.camera.far = 42000; this.camera.updateProjectionMatrix();
    this.updateForest(true);
  }
  stop() {
    this.active = false;
    this.bird.visible = false; this.env.visible = false;
    for (let i = 0; i < 80; i++) this.sparkles.emit(this.pos, new THREE.Vector3().randomDirection().multiplyScalar(3), 1);
    this.camera.near = 0.05; this.camera.far = 600; this.camera.fov = 72; this.camera.updateProjectionMatrix();
  }

  updateForest(force) {
    const c = this.camPos;
    if (!force && Math.hypot(c.x - this.forestCentre.x, c.z - this.forestCentre.y) < 140) return;
    const C = 22, R = 1050;
    const cx = Math.round(c.x / C), cz = Math.round(c.z / C), n = Math.ceil(R / C);
    this.forestCentre.set(c.x, c.z);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color();
    let k = 0;
    for (let j = -n; j <= n && k < this.maxTrees; j++) for (let i = -n; i <= n && k < this.maxTrees; i++) {
      if (i * i + j * j > n * n) continue;
      const gx = cx + i, gz = cz + j;
      const r1 = hash2(gx * 1.7 + 0.3, gz * 1.3 + 0.7), r2 = hash2(gx + 41.2, gz - 13.7);
      const x = (gx + r1 - 0.5) * C, z = (gz + r2 - 0.5) * C;
      if (Math.hypot(x - 5, z + 3) < 260) continue;
      const fm = forestMask(x, z) + (r1 - 0.5) * 0.06;
      if (fm < 0.56) continue;
      const h = groundH(x, z);
      if (h < LAKE + 2 || h > 280) continue;
      const sl = Math.abs(groundH(x + 6, z) - h) + Math.abs(groundH(x, z + 6) - h);
      if (sl > 5) continue;
      const sc = 3.2 + r2 * 2.6;
      s.set(sc, sc * (3.4 + r1 * 1.6), sc);
      p.set(x, h - 0.3, z);
      q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, r1 * 6.28);
      m4.compose(p, q, s);
      this.forest.setMatrixAt(k, m4);
      col.setRGB(0.025 + r1 * 0.02, 0.055 + r2 * 0.035, 0.03 + r1 * 0.015);
      this.forest.setColorAt(k, col);
      k++;
    }
    this.forest.count = k;
    this.forest.instanceMatrix.needsUpdate = true;
    if (this.forest.instanceColor) this.forest.instanceColor.needsUpdate = true;
  }

  // player: Player (reads mouse look targets tYaw/tPitch and touch stick)
  update(dt, player, day, pr) {
    this.t += dt;
    const k = this.keys, tm = player.touch.move || { x: 0, y: 0 };
    // steering
    const turn = (k.KeyA || k.ArrowLeft ? 1 : 0) - (k.KeyD || k.ArrowRight ? 1 : 0) - (tm.x || 0);
    player.tYaw += turn * 1.25 * dt;
    player.tPitch = THREE.MathUtils.clamp(player.tPitch, -1.3, 1.25);
    const prevYaw = this.yaw;
    this.yaw += (player.tYaw - this.yaw) * Math.min(1, dt * 3.2);
    this.pitch += (player.tPitch - this.pitch) * Math.min(1, dt * 3.0);
    const yawRate = (this.yaw - prevYaw) / Math.max(dt, 1e-4);
    this.bank += (THREE.MathUtils.clamp(yawRate * 0.65, -1.15, 1.15) - this.bank) * Math.min(1, dt * 4);

    const cp = Math.cos(this.pitch);
    this.dir.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
    // speed: W faster, Shift much faster, S slow glide; diving gains speed, climbing costs it
    const fwd = (k.KeyW || k.ArrowUp ? 1 : 0) - (tm.y || 0);
    const back = k.KeyS || k.ArrowDown;
    let target = 20 + Math.max(0, fwd) * 18 + (k.ShiftLeft || k.ShiftRight || player.touch.sprint ? 42 : 0);
    if (back || (tm.y || 0) > 0.5) target = 8;
    target += -this.dir.y * 26;
    this.speed += (target - this.speed) * Math.min(1, dt * (target > this.speed ? 0.8 : 0.5));
    this.speed = Math.max(5, this.speed);
    // vertical thrust: Space flaps up, C / Ctrl dives
    const up = k.Space || player.touch.jump, down = k.KeyC || k.ControlLeft;
    if (player.touch.jump) { this.vy += 9; player.touch.jump = false; }
    const vyT = up ? 13 : down ? -16 : 0;
    this.vy += (vyT - this.vy) * Math.min(1, dt * (up || down ? 2.5 : 1.2));

    this.pos.addScaledVector(this.dir, this.speed * dt);
    this.pos.y += this.vy * dt;
    const fl = this.floorAt(this.pos.x, this.pos.z);
    if (this.pos.y < fl) {
      this.pos.y += (fl - this.pos.y) * Math.min(1, dt * 12);
      if (this.pos.y < fl - 0.5) this.pos.y = fl - 0.5;
      if (player.tPitch < 0) player.tPitch *= 1 - Math.min(1, dt * 4);
    }
    if (this.pos.y > CEILING) { this.pos.y = CEILING; player.tPitch = Math.min(player.tPitch, 0); }

    // wings: flap when climbing / accelerating / slow, glide otherwise, tuck in dives
    const working = up || this.pitch > 0.18 || this.speed < target - 3 || this.speed < 13 || this.t < 1.5;
    const dive = THREE.MathUtils.smoothstep(-this.pitch, 0.35, 0.9) * (up ? 0 : 1);
    const flapT = working ? 1 : (Math.sin(this.t * 0.6) > 0.93 ? 0.6 : 0.08);
    this.flapAmt += (flapT * (1 - dive) - this.flapAmt) * Math.min(1, dt * 3);
    const prevPh = this.flapPhase;
    this.flapPhase += dt * (2.2 + this.flapAmt * 2.4) * Math.PI * 2;
    if (Math.floor(prevPh / (Math.PI * 2)) !== Math.floor(this.flapPhase / (Math.PI * 2)) && this.flapAmt > 0.35 && this.onFlap) this.onFlap(this.flapAmt);
    for (const w of this.wings) {
      const s = Math.sin(this.flapPhase);
      w.inner.rotation.z = s * 0.75 * this.flapAmt + 0.07 * (1 - this.flapAmt);
      w.outer.rotation.z = Math.sin(this.flapPhase - 0.9) * 0.55 * this.flapAmt - 0.04;
      w.inner.rotation.y = -dive * 0.75;
      w.outer.rotation.y = -dive * 0.5;
      w.inner.rotation.x = Math.cos(this.flapPhase) * 0.12 * this.flapAmt;
    }
    const sc = Math.min(1, this.t / 0.7);
    this.bird.scale.setScalar(1.4 * (sc < 1 ? 1 - Math.pow(1 - sc, 3) * Math.cos(sc * 9) : 1));
    this.bird.position.copy(this.pos);
    this.bird.rotation.set(this.pitch * 0.85 - (up ? 0.1 : 0), this.yaw, this.bank, 'YXZ');
    this.bird.updateMatrixWorld(true);

    // sparkle trail from the wingtips (thicker at speed)
    const vel = this.dir.clone().multiplyScalar(this.speed);
    const rate = this.speed > 40 ? 3 : 1;
    for (const w of this.wings) {
      const tp = w.tip.getWorldPosition(new THREE.Vector3());
      for (let i = 0; i < rate; i++) if (Math.random() < 0.7) this.sparkles.emit(tp, vel.clone().multiplyScalar(0.15), 0.5);
    }
    this.sparkles.points.material.uniforms.uPR.value = pr;

    // chase camera: carried along with the bird, eased towards a point behind and above
    const flat = new THREE.Vector3(this.dir.x, 0, this.dir.z).normalize();
    const desired = this.pos.clone().addScaledVector(this.dir, -7.5).addScaledVector(flat, -1.5);
    desired.y += 2.4;
    this.camPos.addScaledVector(vel, dt);
    this.camPos.lerp(desired, 1 - Math.exp(-dt * 3.5));
    const cf = this.floorAt(this.camPos.x, this.camPos.z) - 0.6;
    if (this.camPos.y < cf) this.camPos.y = cf;
    const cam = this.camera;
    cam.position.copy(this.camPos);
    cam.up.set(0, 1, 0);
    cam.lookAt(this.pos.clone().addScaledVector(this.dir, 6).add(new THREE.Vector3(0, 0.6, 0)));
    cam.rotateZ(this.bank * 0.22);
    const fovT = THREE.MathUtils.clamp(68 + (this.speed - 20) * 0.38, 62, 98);
    this.fov += (fovT - this.fov) * Math.min(1, dt * 2);
    cam.fov = this.fov; cam.updateProjectionMatrix();
  }

  // runs every frame (flying or not) after the camera has moved
  updateWorld(dt, day) {
    this.sparkles.update(dt);
    if (!this.env.visible) return;
    const c = this.camera.position;
    const s = this.groundSnap;
    this.ground.position.set(Math.round(c.x / s) * s, 0, Math.round(c.z / s) * s);
    this.lake.position.set(c.x, LAKE, c.z);
    this.mountains.position.set(c.x, 0, c.z);
    this.stars.position.copy(c);
    this.clouds.position.set(c.x, this.clouds.position.y, c.z);
    this.cirrus.position.set(c.x, this.cirrus.position.y, c.z);
    this.updateForest(false);

    // horizon / aerial perspective colours that follow the time of day
    const df = day.dayFactor, sy = day.sunDir.y;
    const golden = THREE.MathUtils.smoothstep(0.45 - sy, 0, 0.4) * df;
    const hz = new THREE.Color(0x0a1322).lerp(new THREE.Color(0x9fb8d0).lerp(new THREE.Color(0xd9a27a), golden * 0.75), df);
    const tint = new THREE.Color(0x26324a).lerp(new THREE.Color(0xb9cde0).lerp(new THREE.Color(0xe6b897), golden * 0.6), df);
    for (const cl of [this.clouds, this.cirrus]) {
      const u = cl.material.uniforms;
      u.uHorizon.value.copy(hz); u.uSkyTint.value.copy(tint);
      u.uOpacity.value = Math.min(1, u.uOpacity.value + dt * 0.6);
    }
    this.stars.material.opacity = Math.pow(day.nightSky, 1.5) * 0.95;
    this.stars.visible = day.nightSky > 0.05;
    // fog thins with altitude so the whole landscape opens up
    const alt = c.y;
    const ka = THREE.MathUtils.smoothstep(alt, 4, 45);
    day.fog.density = THREE.MathUtils.lerp(day.fog.density, 0.000055, ka);
    day.fog.color.lerp(hz, ka);
    day.sky.position.copy(c);
    this.horizon = hz;
  }
  resetClouds() { for (const cl of [this.clouds, this.cirrus]) cl.material.uniforms.uOpacity.value = 0; }
}
