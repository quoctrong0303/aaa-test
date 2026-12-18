// Destructible blocks: Voronoi fracture by half-space clipping (no pre-cut meshes),
// Rapier convex-hull bodies for every chunk, glowing freshly broken faces, recursive
// re-fracture of large chunks, water buoyancy, impact sounds and magical reassembly.
import * as THREE from 'three';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';
import { U } from './materials.js';
import { POOL } from './world.js';

const EPS = 1e-5;
const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// ---------------------------------------------------------------- convex polytope maths
// plane: { n: Vector3 (unit), d: number, outer: bool }  — inside where n·x <= d
export function boxPlanes(hx, hy, hz) {
  return [[1, 0, 0, hx], [-1, 0, 0, hx], [0, 1, 0, hy], [0, -1, 0, hy], [0, 0, 1, hz], [0, 0, -1, hz]]
    .map(([x, y, z, d]) => ({ n: v3(x, y, z), d, outer: true }));
}
// tapered prism (ice spike / crystal): `sides` side planes leaning inwards, flat base, pointed tip
function spikePlanes(r, h, sides = 6, lean = 0.32) {
  const P = [{ n: v3(0, -1, 0), d: 0, outer: true }];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    const n = v3(Math.cos(a), lean, Math.sin(a)).normalize();
    P.push({ n, d: r * n.x * Math.cos(a) + r * n.z * Math.sin(a), outer: true });
  }
  P.push({ n: v3(0, 1, 0), d: h, outer: true });
  return P;
}
function inter3(a, b, c) {
  const bc = new THREE.Vector3().crossVectors(b.n, c.n);
  const det = a.n.dot(bc);
  if (Math.abs(det) < 1e-9) return null;
  const ca = new THREE.Vector3().crossVectors(c.n, a.n), ab = new THREE.Vector3().crossVectors(a.n, b.n);
  return bc.multiplyScalar(a.d).addScaledVector(ca, b.d).addScaledVector(ab, c.d).divideScalar(det);
}
export function polyVerts(planes) {
  const out = [];
  const n = planes.length;
  for (let i = 0; i < n - 2; i++) for (let j = i + 1; j < n - 1; j++) for (let k = j + 1; k < n; k++) {
    const p = inter3(planes[i], planes[j], planes[k]);
    if (!p) continue;
    let ok = true;
    for (let m = 0; m < n; m++) if (planes[m].n.dot(p) > planes[m].d + 1e-4) { ok = false; break; }
    if (!ok) continue;
    if (out.some((q) => q.distanceToSquared(p) < 1e-8)) continue;
    out.push(p);
  }
  return out;
}
function insidePlanes(p, planes) { for (const pl of planes) if (pl.n.dot(p) > pl.d - 1e-4) return false; return true; }

// split a convex polytope into Voronoi cells around seeds (optionally anisotropic metric)
function voronoi(planes, seeds, aniso) {
  const cells = [];
  const A = aniso || v3(1, 1, 1);
  for (let i = 0; i < seeds.length; i++) {
    const P = planes.slice();
    const si = seeds[i];
    for (let j = 0; j < seeds.length; j++) {
      if (i === j) continue;
      const sj = seeds[j];
      // bisector in the scaled metric, mapped back: normal = A²(sj - si)
      const n = sj.clone().sub(si).multiply(A).multiply(A);
      const len = n.length(); if (len < 1e-6) continue;
      const mid = si.clone().add(sj).multiplyScalar(0.5);
      n.divideScalar(len);
      P.push({ n, d: n.dot(mid), outer: false });
    }
    const verts = polyVerts(P);
    if (verts.length < 4) continue;
    // keep only planes that actually bound the cell
    const used = P.filter((pl) => verts.filter((v) => Math.abs(pl.n.dot(v) - pl.d) < 1e-4).length >= 3);
    cells.push({ verts, planes: used });
  }
  return cells;
}

// ---------------------------------------------------------------- block material
const NOISE = /* glsl */`
  float dh3(vec3 p){ p = fract(p*0.3183099+0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
  float dn3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
    return mix(mix(mix(dh3(i),dh3(i+vec3(1,0,0)),f.x), mix(dh3(i+vec3(0,1,0)),dh3(i+vec3(1,1,0)),f.x),f.y),
               mix(mix(dh3(i+vec3(0,0,1)),dh3(i+vec3(1,0,1)),f.x), mix(dh3(i+vec3(0,1,1)),dh3(i+vec3(1,1,1)),f.x),f.y), f.z); }
`;
export function blockMaterial(set, kind, o = {}) {
  const ice = kind === 'ice';
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, envMapIntensity: ice ? 1.4 : o.golem ? 0.32 : 0.3 });
  m.userData.u = {
    tAlb: { value: set ? set.map : null }, tOrm: { value: set ? set.orm : null }, tNor: { value: set ? set.normal : null },
    uTexScale: { value: o.texScale || 1.2 }, uTint: { value: new THREE.Color(...(o.tint || [1, 1, 1])) },
    uInnerTint: { value: new THREE.Color(...(o.inner || [1.2, 1.18, 1.12])) }, uRune: { value: new THREE.Color(0.2, 1.3, 1.9) },
    uTime: U.uTime, uHit: { value: new THREE.Color(0, 0, 0) }, uFrost: { value: 0 }, uRim: { value: new THREE.Color(0, 0, 0) }, uHeat: { value: new THREE.Color(0, 0, 0) },
    // weathering (0 = fresh-cut, 1 = centuries outdoors) and the live water film:
    // uWet = film coverage 0..1, uWetH = waterline height (m, world) above uFootY (world Y of the soles)
    uWeather: { value: o.weather || 0 }, uWet: { value: 0 }, uWetH: { value: 0 }, uFootY: { value: -1e4 },
    // golem bodies only: uCharge = residual current after Superconduct (0..1), uSeam = Voronoi plate size (m)
    uCharge: { value: 0 }, uSeam: { value: o.seam || 0.15 }, uCoreY: { value: 0 }, uVein: { value: o.vein || 1 },
  };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, m.userData.u);
    s.defines = s.defines || {};
    s.defines['KIND_' + kind.toUpperCase()] = 1;
    if (o.golem) s.defines.GOLEM = 1;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 aBlock; attribute float aInner; attribute float aBreak; attribute vec3 aGlow; attribute vec2 aSpan;
        varying vec3 vB; varying vec3 vBN; varying float vInner; varying float vBreak; varying vec3 vGlowC; varying vec3 vTx; varying vec3 vTy; varying vec3 vTz;
        varying vec2 vSpan; varying vec3 vUpW; varying float vWY;`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        vB = aBlock; vBN = normal; vInner = aInner; vBreak = aBreak; vGlowC = aGlow; vSpan = aSpan;
        // current gravity in block space: row 1 of the model matrix = M^T * worldUp (rotation + uniform scale)
        vUpW = normalize(vec3(modelMatrix[0].y, modelMatrix[1].y, modelMatrix[2].y));
        vWY = (modelMatrix * vec4(position, 1.0)).y;
        vTx = normalize(normalMatrix*vec3(1.,0.,0.)); vTy = normalize(normalMatrix*vec3(0.,1.,0.)); vTz = normalize(normalMatrix*vec3(0.,0.,1.));`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        ${NOISE}
        uniform sampler2D tAlb, tOrm, tNor; uniform float uTexScale, uTime, uFrost, uWeather, uWet, uWetH, uFootY, uCharge, uSeam, uCoreY, uVein; uniform vec3 uTint, uInnerTint, uRune, uHit, uRim, uHeat;
        varying vec3 vB; varying vec3 vBN; varying float vInner; varying float vBreak; varying vec3 vGlowC; varying vec3 vTx; varying vec3 vTy; varying vec3 vTz;
        varying vec2 vSpan; varying vec3 vUpW; varying float vWY;
        vec3 bw3(){ vec3 b = pow(abs(normalize(vBN)), vec3(4.0)); return b/dot(b, vec3(1.0)); }
        vec4 tri(sampler2D t, vec3 p, vec3 b){ return texture2D(t, p.zy)*b.x + texture2D(t, p.xz)*b.y + texture2D(t, p.xy)*b.z; }
        #ifdef GOLEM
        // Worley/Voronoi cellular noise (Worley 1996). Feature points are jittered one per unit cell;
        // F1, F2 = distances to the nearest and second-nearest point. The bisector between two cells is
        // the set where F1 = F2, so F2 - F1 is ~0 exactly on the plate boundaries and grows linearly
        // inside a plate (|grad(F2 - F1)| ~ 2 sin(theta) <= 2) - a distance field to the seam network.
        vec3 h33(vec3 p){ return vec3(dh3(p), dh3(p + 17.31), dh3(p + 41.77)); }
        vec3 vor3(vec3 x){
          vec3 i = floor(x), f = fract(x); float F1 = 8.0, F2 = 8.0, id = 0.0;
          for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int q = -1; q <= 1; q++) {
            vec3 g = vec3(float(q), float(j), float(k));
            vec3 o = 0.15 + 0.7 * h33(i + g);          // jitter kept off the cell walls: no slivers
            float d = length(g + o - f);
            if (d < F1) { F2 = F1; F1 = d; id = dh3(i + g + 5.3); } else if (d < F2) F2 = d;
          }
          return vec3(F1, F2, id);
        }
        #endif`)
      .replace('#include <map_fragment>', `
        vec3 bw = bw3(); vec3 tp = vB*uTexScale;
        float inner = vInner;
        float gRust = 0.0, gPin = 0.0, gPit = 0.0, gWet = 0.0, gMetal = 0.0, gMetalR = 0.5;
        #ifdef KIND_ICE
          float fz = dn3(vB*6.0);
          vec3 alb = mix(vec3(0.42,0.62,0.74), vec3(0.75,0.9,0.98), fz) ;
        #else
          vec3 alb = tri(tAlb, tp, bw).rgb * uTint;
          #ifdef GOLEM
            // hewn plates: seam distance in metres, s = (F2 - F1) * cell / 2 (gradient magnitude ~2)
            vec3 vr = vor3(vB / uSeam);
            float sd = (vr.y - vr.x) * uSeam * 0.5;
            float sw = fwidth(sd) + 1e-4;                                          // 1-pixel AA width
            float gSeamCore = 1.0 - smoothstep(0.0, 0.0045 + sw, sd);              // the lit fissure itself (~9 mm)
            float gSeam = 1.0 - smoothstep(0.0, 0.016 + 2.0 * sw, sd);             // its chamfered lips
            // ambient occlusion of a V-groove of half-angle a: visible sky fraction = sin(a); here a ~ 25 deg
            // at the bottom, opening to 90 deg at the lips -> darken 0.42..1 across the groove
            float gAO = mix(0.42, 1.0, smoothstep(0.0, 0.03, sd));
            // each plate is a separately quarried stone: +-8 % value variation, slightly warmer/cooler
            alb *= (0.92 + 0.16 * vr.z) * mix(vec3(1.0), vec3(1.04, 1.0, 0.95), step(0.5, fract(vr.z * 7.0)));
            alb *= mix(gAO * 0.58, 1.0, inner);   // charcoal-dark weathered face, fresh stone inside
            // GLOWING VEINS. The binding current runs in vessels under the skin, not in the plate seams
            // (light in every seam reads as a circuit board). Vessels are drawn from ridged noise,
            // r(p) = 1 - |2 n(p) - 1|, whose crest lines form a connected meandering network; a domain
            // warp p + 0.55 w(p) bends them organically. Trunks come from a low frequency, branches from a
            // 2.3x higher one and exist only beside a trunk (they sprout from it). Murray's law,
            // r_parent^3 = sum r_child^3, sets a branch to 2^(-1/3) ~ 0.79 of its parent's width.
            vec3 vp = vB / uSeam * 0.42;
            vec3 wq = vec3(dn3(vp * 0.8), dn3(vp * 0.8 + 5.2), dn3(vp * 0.8 + 9.7)) - 0.5;
            vp += 0.55 * wq / 0.42;
            float r1 = 1.0 - abs(2.0 * dn3(vp) - 1.0);
            float r2 = 1.0 - abs(2.0 * dn3(vp * 2.3 + 17.0) - 1.0);
            float a1 = fwidth(r1) * 0.8, a2 = fwidth(r2) * 0.8;
            float trunk = smoothstep(0.968 - a1, 0.984 + a1, r1);
            float branch = smoothstep(0.976 - a2, 0.988 + a2, r2) * smoothstep(0.78, 0.93, r1);
            float gMajor = max(trunk, branch * 0.79) * uVein * (1.0 - inner);
            // the vessel's glow diffuses into the stone around it (subsurface): a soft halo
            float sdM = (1.0 - max(r1, mix(0.0, r2, smoothstep(0.78, 0.93, r1)))) * 0.06;
            // iron-ore stone: the body is hewn from specular hematite / magnetite, minerals with a true
            // metallic lustre (Mohs 5.5-6.5). Metals have no diffuse albedo, only a Fresnel F0, so the plate
            // face is a dark, partly metallic grey (F0 ~0.2, metalness ~0.6, rough 0.5); where plates rub
            // at their lips the oxide skin is worn off to bright bare iron (F0 ~0.5, metalness 0.95, rough
            // 0.28); oxide (FeOOH ochre) settles in the low pits, which are rough and non-metallic.
            float wear = (1.0 - smoothstep(0.0, 0.022, sd)) * (1.0 - smoothstep(0.0, 0.004, sd) * 0.0) * (0.55 + 0.45 * dn3(vB * 30.0));
            float pits = smoothstep(0.8, 0.9, dn3(vB * 22.0 + 3.0)) * (1.0 - wear) * gAO;
            float face = 0.85 + 0.3 * dn3(vB * 4.0 + vr.z * 9.0);              // tempering variation per plate
            // seams are recesses: they collect grime, they are not polished - wear only darkens them further
            vec3 iron = vec3(0.075, 0.074, 0.073) * face * (1.0 - 0.45 * wear);
            iron = mix(iron, vec3(0.13, 0.06, 0.025), pits * (0.3 + 0.5 * uWeather));
            gMetal = (1.0 - inner) * 0.42 * (1.0 - pits) * (1.0 - wear * 0.6);
            alb = mix(alb, iron, (1.0 - inner) * 0.85);
            gMetalR = mix(mix(0.5, 0.8, wear) + 0.1 * dn3(vB * 9.0), 0.88, pits);
          #else
            float gSeam = 0.0, gSeamCore = 0.0, sd = 1.0, sdM = 1.0, gMajor = 0.0;
          #endif
          #ifdef KIND_CRATE
            // planks: dark seams every 0.18 m plus a frame around each face
            float pl = abs(fract(vB.y/0.18 + 0.5) - 0.5);
            float seam = 1.0 - smoothstep(0.0, 0.035, pl);
            vec3 ab = abs(vB); float frame = step(0.29, max(min(ab.x, ab.z), 0.0)) * (1.0 - step(0.3, ab.y)); // corner posts
            alb *= 1.0 - seam*0.55*(1.0-inner);
            alb = mix(alb, alb*0.7, frame*(1.0-inner)*0.5);
          #endif
          alb = mix(alb, alb*uInnerTint + 0.02, inner);
          // ---------------- weathering: where water lingers and runs, stone stains and iron rusts.
          // Stains are a record of decades standing upright, so they are written in the block's own
          // frame (+Y = rest orientation) and ride with a swinging limb instead of sliding over it.
          if (uWeather > 0.0) {
            vec3 Nw = normalize(vBN);
            float W = uWeather * (1.0 - inner);                  // fresh fracture faces are clean
            float dTop = max(vSpan.y - vB.y, 0.0);                // fall distance below the cap / drip edge
            float sideW = 1.0 - smoothstep(0.55, 0.85, abs(Nw.y));
            vec2 hz = Nw.xz; float hl = max(length(hz), 1e-3);
            float sL = dot(vB.xz, vec2(-hz.y, hz.x) / hl);        // horizontal coordinate across this face
            float fid = dot(floor(Nw * 1.5 + 0.5), vec3(3.1, 5.7, 1.3));
            // rain runoff: the cap collects water, it spills over the edge and runs down in rivulets.
            // anisotropic noise (26 /m across, 1.5 /m along gravity) gives streaks; the film thins as
            // it spreads and evaporates on the way down -> load ~ exp(-d / 0.45 m)
            float rv = dn3(vec3(sL * 26.0, vB.y * 1.5, fid));
            float riv = smoothstep(0.42, 0.78, rv) * (0.55 + 0.45 * dn3(vec3(sL * 7.0, vB.y * 4.0, fid + 9.0)));
            float runoff = riv * exp(-dTop / 0.45) * sideW;
            // iron pins (dowels that bind the courses): a few per face, 0.2 m apart, upper part of the block
            float cs = floor(sL / 0.2); float hp = dh3(vec3(cs, fid, 7.0));
            #ifdef GOLEM
            float pinOn = step(0.9, hp) * sideW;      // a golem's plates are keyed, not dowelled: few pins
            #else
            float pinOn = step(0.62, hp) * sideW;
            #endif
            float pdx = sL - (cs + 0.3 + 0.4 * fract(hp * 7.3)) * 0.2;
            float pdy = (vSpan.y - 0.07 - 0.3 * fract(hp * 13.1) * (vSpan.y - vSpan.x)) - vB.y;   // >0 below the pin
            float pinD = length(vec2(pdx, pdy));
            gPin = pinOn * (1.0 - smoothstep(0.013, 0.019, pinD));
            // dissolved Fe2+ is carried down by the water and oxidises as the film dries: a tail that
            // widens with fall distance (spreading film) and fades as the iron is deposited
            float wd = 0.008 + 0.05 * max(pdy, 0.0);
            float tail = step(0.0, pdy) * exp(-pdy / 0.55) * exp(-pdx * pdx / (wd * wd)) * (0.55 + 0.45 * riv);
            gRust = pinOn * max(tail, 0.75 * (1.0 - smoothstep(0.018, 0.045, pinD)));
            // granite's biotite holds iron too: faint ochre along the ordinary rain streaks
            gRust = max(gRust, runoff * 0.22);
            #if defined(KIND_RUNE) && !defined(GOLEM)
              // the carved channels are lined with iron; water draining down them concentrates rust
              // toward the foot of the channel (dissolved load accumulates with flow length)
              vec2 fcw = abs(Nw.z) > 0.5 ? vB.xy : vB.zy;
              float chan = (1.0 - smoothstep(0.075, 0.105, abs(fcw.x))) * step(0.5, max(abs(Nw.x), abs(Nw.z)));
              gRust = max(gRust, chan * (0.15 + 0.55 * (1.0 - exp(-dTop / 0.6))) * (0.6 + 0.4 * riv));
            #endif
            // horizontal tops: standing water etches pits (and rust settles in them); crustose lichen
            float topW = smoothstep(0.6, 0.9, Nw.y);
            if (topW > 0.0) {
              gPit = smoothstep(0.74, 0.86, dn3(vB * 38.0)) * topW;
              gRust = max(gRust, gPit * 0.5);
              float li = smoothstep(0.58, 0.78, dn3(vB * 4.5 + 11.0)) * topW;
              alb = mix(alb, vec3(0.30, 0.32, 0.24) * (0.8 + 0.4 * rv), li * 0.55 * W);
            }
            gRust *= W; gPit *= W; gPin *= uWeather;
            alb *= 1.0 - 0.38 * runoff * W - 0.35 * gPit;          // grime carried by the runoff
            // iron oxide palette (linear): goethite FeOOH dark brown -> hematite Fe2O3 #7a3b1e..#b5652b
            float rn = dn3(vB * 17.0 + 3.0);
            vec3 rustC = mix(vec3(0.075, 0.03, 0.01), mix(vec3(0.195, 0.044, 0.012), vec3(0.462, 0.13, 0.024), rn), smoothstep(0.15, 0.75, gRust + rn * 0.3));
            alb = mix(alb, rustC, smoothstep(0.0, 0.9, gRust) * 0.85);
            alb = mix(alb, vec3(0.05, 0.045, 0.04), gPin);          // the iron head itself
          }
        #endif
        // ---------------- live water film: waterline (soft, ragged band) + drips running down
        if (uWet > 0.001) {
          float hRel = vWY - uFootY;
          float tn = dn3(vB * 9.0 + 5.0);
          float line = 1.0 - smoothstep(uWetH - 0.04, uWetH + 0.04, hRel + (tn - 0.5) * 0.09);
          // rivulets above the line follow the *current* gravity (vUpW) and thin out with height
          float hg = dot(vB, vUpW);
          vec3 lat = vB - vUpW * hg;
          float dr = dn3(lat * 34.0 + vUpW * hg * 2.5);
          float drip = smoothstep(0.7, 0.86, dr) * exp(-max(hRel - uWetH, 0.0) / 0.22);
          gWet = uWet * max(line, drip);
        }
        // water fills the pores: less internal scattering, so porous stone darkens (~0.6x for granite)
        alb *= 1.0 - 0.4 * gWet;
        alb = mix(alb, vec3(0.55, 0.75, 0.9), uFrost * 0.7);
        diffuseColor.rgb *= alb;`)
      .replace('#include <roughnessmap_fragment>', `
        #ifdef KIND_ICE
          float roughnessFactor = 0.05 + 0.25*smoothstep(0.6, 0.9, dn3(vB*14.0));
        #else
          float roughnessFactor = mix(tri(tOrm, tp, bw).g, 0.95, inner);
          roughnessFactor = mix(roughnessFactor, 0.92, smoothstep(0.0, 0.8, gRust));   // oxide crust is matte
          roughnessFactor = mix(roughnessFactor, 0.5, gPin);
          roughnessFactor = mix(roughnessFactor, gMetalR, gMetal);
        #endif
        roughnessFactor = mix(roughnessFactor, 0.15, gWet);                                  // a water film is smooth`)
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = max(gPin * 0.6, gMetal);')
      .replace('#include <normal_fragment_maps>', `
        #ifndef KIND_ICE
        {
          vec3 N0 = normalize(vBN);
          vec3 tx = texture2D(tNor, tp.zy).xyz*2.0-1.0, ty = texture2D(tNor, tp.xz).xyz*2.0-1.0, tz = texture2D(tNor, tp.xy).xyz*2.0-1.0;
          float k = mix(0.7, 0.35, inner);
          tx.xy *= k; ty.xy *= k; tz.xy *= k;
          tx = vec3(tx.xy + N0.zy, abs(tx.z)*N0.x); ty = vec3(ty.xy + N0.xz, abs(ty.z)*N0.y); tz = vec3(tz.xy + N0.xy, abs(tz.z)*N0.z);
          vec3 nL = normalize(tx.zyx*bw.x + ty.xzy*bw.y + tz.xyz*bw.z);
          nL = normalize(mix(nL, N0, gWet * 0.6));   // the film fills the fine relief
          normal = normalize(mat3(vTx, vTy, vTz)*nL);
          #ifdef GOLEM
          // groove relief as a bump map, h(sd) = -depth * (1 - smoothstep(0, w, sd)); perturbed normal by
          // Mikkelsen (2010) "Bump Mapping Unparametrized Surfaces on the GPU": N' = N - (dhdx R1 + dhdy R2)/det
          if (inner < 0.5) {
            float hgt = -0.012 * (1.0 - smoothstep(0.0, 0.02, sd));
            vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
            vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
            float det = dot(dpx, r1);
            vec3 grad = sign(det) * (dFdx(hgt) * r1 + dFdy(hgt) * r2);
            normal = normalize(abs(det) * normal - grad);
          }
          #endif
        }
        #endif`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += uHit + vec3(0.1, 0.35, 0.6) * uFrost * 0.25;
        #ifndef KIND_ICE
        // heated stone: incandescence (blackbody colour from JS) concentrated in pits and cracks, where
        // the surface is thinnest and hottest, with slow convective flicker
        #ifndef GOLEM
        if (uHeat.r + uHeat.g > 0.001) {
          // ridged noise -> a network of thin thermal cracks; wider and brighter as the heat rises
          float hm = max(uHeat.r, 0.0);
          float rn = abs(dn3(vB * 2.6) - 0.5) + 0.35 * abs(dn3(vB * 7.0 + 3.1) - 0.5);
          float crack = 1.0 - smoothstep(0.0, 0.035 + 0.03 * min(hm, 1.0), rn);
          float fl = 0.6 + 0.4 * dn3(vB * 3.5 + vec3(0.0, uTime * 0.7, 0.0));
          totalEmissiveRadiance += uHeat * (0.035 + crack * 2.2) * fl;
        }
        #endif
        #endif
        // silhouette rim in the creature's rune colour: separates figure from ground
        totalEmissiveRadiance += uRim * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.5);
        {
          float age = uTime - vBreak;
          float glowT = age >= 0.0 ? exp(-age*1.1) : 0.0;
          float ridge = 1.0 - abs(2.0*dn3(vB*7.0) - 1.0);
          float veins = smoothstep(0.7, 0.97, ridge);
          totalEmissiveRadiance += vGlowC * glowT * inner * (0.1 + 1.5*veins);
          #ifdef KIND_RUNE
            // carved glyph column on the broad faces + crystal veins, slowly pulsing
            vec2 fc = abs(vBN.z) > 0.5 ? vB.xy : vB.zy;
            vec2 cell = floor(fc/vec2(0.16,0.2)); vec2 f = fract(fc/vec2(0.16,0.2)) - 0.5;
            float h = dh3(vec3(cell, 3.0));
            float glyph = 0.0;
            glyph = max(glyph, (h > 0.25 ? 1.0 : 0.0) * (1.0 - smoothstep(0.03, 0.06, abs(f.x))));
            glyph = max(glyph, (fract(h*7.0) > 0.4 ? 1.0 : 0.0) * (1.0 - smoothstep(0.03, 0.06, abs(f.y - 0.2))));
            glyph = max(glyph, (fract(h*13.0) > 0.55 ? 1.0 : 0.0) * (1.0 - smoothstep(0.03, 0.06, abs(f.x - f.y))));
            glyph *= step(abs(fc.x), 0.085) * step(abs(fc.y), 1.0) * (1.0 - inner) * step(0.5, max(abs(vBN.x), abs(vBN.z)));
            float pulse = 0.65 + 0.35*sin(uTime*1.6 + vB.y*2.5);
            float cv = smoothstep(0.94, 0.995, 1.0 - abs(2.0*dn3(vB*5.0 + 7.0) - 1.0));
            #ifdef GOLEM
              // the binding current runs in the seams: brightest in the fissure core, a soft bleed onto the
              // lips (inverse-square-ish falloff 1/(1+(sd/w)^2)), and a slow wave travelling up the body
              // at ~0.6 m/s like a heartbeat. Heat (blackbody, from JS) and a residual Superconduct
              // current also escape through the seams first: they are the thinnest section of stone.
              float bleed = 1.0 / (1.0 + pow(sdM / 0.006, 2.0)) * (1.0 - inner);
              gSeamCore = gMajor;
              // heartbeat: lub-dub every 1.1 s (~55 bpm), two Gaussian pressure pulses 0.28 s apart, that
              // travel out from the core at a finite pulse-wave speed (~2.5 m/s), so the chest lights first
              // and the feet a beat later: tau = t - |y - y_core| / c
              float tau = mod(uTime - abs(vWY - uCoreY) / 2.5, 1.1);
              float wave = 0.35 + 1.1 * (exp(-pow(tau / 0.07, 2.0)) + 0.6 * exp(-pow((tau - 0.28) / 0.08, 2.0)));
              float sOut = (1.0 - inner);
              // the binding glow is quenched as the stone heats (the rune current needs cold stone)
              float hq = 1.0 - clamp(max(uHeat.r, uHeat.g) * 0.9, 0.0, 0.85);
              totalEmissiveRadiance += uRune * ((gSeamCore * 0.75 + bleed * 0.06) * wave * sOut + inner * 0.08) * hq;
              totalEmissiveRadiance += uHeat * (gSeamCore * 1.5 + bleed * 0.18) * sOut;
              float arc = step(0.82, dn3(vB * 9.0 + vec3(uTime * 23.0, -uTime * 17.0, uTime * 11.0)));
              totalEmissiveRadiance += vec3(0.25, 1.0, 1.9) * uCharge * (gSeamCore * (0.6 + 1.4 * arc) + bleed * 0.1) * sOut;
            #else
            totalEmissiveRadiance += uRune * (glyph*1.3 + cv*0.12 + inner*0.08) * pulse;
            #endif
          #endif
          #ifdef KIND_ICE
            float fres = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 3.0);
            totalEmissiveRadiance += vec3(0.2, 0.7, 1.0) * (fres*0.9 + 0.12 + 0.6*veins*inner);
          #endif
        }`);
  };
  m.customProgramCacheKey = () => 'block-' + kind + (o.golem ? '-golem' : '');
  return m;
}

// geometry for a convex cell with block-space attributes
export function cellGeometry(verts, centre, offset, outerPlanes, breakT, glow) {
  const g = new ConvexGeometry(verts.map((v) => v.clone().sub(centre)));
  const pos = g.attributes.position, nor = g.attributes.normal, n = pos.count;
  const aBlock = new Float32Array(n * 3), aInner = new Float32Array(n), aBreak = new Float32Array(n), aGlow = new Float32Array(n * 3);
  const p = v3(), fnrm = v3();
  // vertical extent of the ORIGINAL block (from its outer planes) in aBlock space: rain-runoff stains
  // are measured from the block's cap, so a fragment keeps the stains it had before it broke off
  let lo = Infinity, hi = -Infinity;
  const ov = outerPlanes && outerPlanes.length >= 4 ? polyVerts(outerPlanes) : [];
  for (const v of (ov.length >= 4 ? ov : verts)) { lo = Math.min(lo, v.y); hi = Math.max(hi, v.y); }
  lo += offset.y; hi += offset.y;
  const aSpan = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { aSpan[i * 2] = lo; aSpan[i * 2 + 1] = hi; }
  for (let t = 0; t < n; t += 3) {
    // a face is "outer" when it lies on one of the original surfaces
    fnrm.set(nor.getX(t), nor.getY(t), nor.getZ(t));
    p.set(pos.getX(t), pos.getY(t), pos.getZ(t)).add(centre);
    let outer = false;
    for (const pl of outerPlanes) if (pl.n.dot(fnrm) > 0.995 && Math.abs(pl.n.dot(p) - pl.d) < 2e-3) { outer = true; break; }
    for (let k = 0; k < 3; k++) {
      const i = t + k;
      aBlock[i * 3] = pos.getX(i) + centre.x + offset.x; aBlock[i * 3 + 1] = pos.getY(i) + centre.y + offset.y; aBlock[i * 3 + 2] = pos.getZ(i) + centre.z + offset.z;
      aInner[i] = outer ? 0 : 1; aBreak[i] = breakT; aGlow[i * 3] = glow.r; aGlow[i * 3 + 1] = glow.g; aGlow[i * 3 + 2] = glow.b;
    }
  }
  g.setAttribute('aBlock', new THREE.BufferAttribute(aBlock, 3));
  g.setAttribute('aInner', new THREE.BufferAttribute(aInner, 1));
  g.setAttribute('aBreak', new THREE.BufferAttribute(aBreak, 1));
  g.setAttribute('aGlow', new THREE.BufferAttribute(aGlow, 3));
  g.setAttribute('aSpan', new THREE.BufferAttribute(aSpan, 2));
  g.computeBoundingSphere();
  return g;
}
function volumeOf(verts) {
  const b = new THREE.Box3().setFromPoints(verts); const s = b.getSize(v3());
  return s.x * s.y * s.z * 0.55;
}

export const ELEMENT_GLOW = {
  fire: new THREE.Color(5.5, 1.6, 0.25), storm: new THREE.Color(1.4, 2.4, 6.0),
  void: new THREE.Color(3.6, 0.8, 5.2), frost: new THREE.Color(0.6, 2.4, 4.2), none: new THREE.Color(0, 0, 0),
};

const KINDS = {
  concrete: { density: 2.2, pieces: 7, tex: 'concrete', tint: [0.92, 0.9, 0.86], inner: [1.15, 1.12, 1.08], sound: 'stone', minR: 0.11, weather: 0.3 },
  crate: { density: 0.55, pieces: 9, tex: 'wood', tint: [1.0, 0.82, 0.62], inner: [1.25, 1.12, 0.95], aniso: v3(1, 3.2, 1), sound: 'wood', minR: 0.09, texScale: 1.6 },
  rune: { density: 2.6, pieces: 16, tex: 'concrete', tint: [0.42, 0.45, 0.5], inner: [1.08, 1.1, 1.14], sound: 'stone', minR: 0.13, texScale: 0.9, weather: 0.6 },
  ice: { density: 0.9, pieces: 6, tex: null, sound: 'ice', minR: 0.08 },
};

export class Destruction {
  constructor(scene, physics, T, world, fx, audio, water) {
    this.scene = scene; this.ph = physics; this.R = physics.R; this.world = world; this.fx = fx; this.audio = audio; this.water = water;
    this.mats = {};
    for (const [k, def] of Object.entries(KINDS)) this.mats[k] = blockMaterial(def.tex ? T[def.tex] : null, k, def);
    this.blocks = []; this.frags = [];
    this.maxFrags = 320;
    this.sndBudget = 0;
    physics.onImpact = (owner, force) => this.impact(owner, force);
    this.buildLayout();
  }

  // ------------------------------------------------------------ layout
  groundY(x, z, y0 = 1.6) {
    const h = this.ph.raycast(v3(x, y0, z), v3(0, -1, 0), 8, true);
    return h ? h.point.y : 0;
  }
  buildLayout() {
    // garden: a ring of carved rune stones
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + 0.3;
      const x = 18 + Math.cos(a) * 4.4, z = 24 + Math.sin(a) * 4.4;
      const h = 2.1 + (i % 3) * 0.25;
      this.addBlock('rune', [0.95, h, 0.5], v3(x, this.groundY(x, z) + h / 2 + 0.01, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -a + Math.PI / 2, 0)));
    }
    // garden: a wall of concrete blocks (running bond)
    let wb = -9;
    for (let c = 0; c < 6; c++) wb = Math.max(wb, this.groundY(-9.2 + c * 0.81, 21));
    for (let row = 0; row < 5; row++) for (let c = 0; c < 6; c++) {
      const off = row % 2 ? 0.4 : 0;
      if (row % 2 && c === 5) continue;
      this.addBlock('concrete', [0.8, 0.4, 0.4], v3(-9.2 + c * 0.81 + off, wb + 0.2 + row * 0.401, 21));
    }
    // crate pyramids: garden, lobby, pool-hall corner
    const pyramid = (x, z, yaw = 0) => {
      const s = 0.72, q = new THREE.Quaternion().setFromAxisAngle(v3(0, 1, 0), yaw), r = v3(1, 0, 0).applyQuaternion(q);
      const base = Math.max(this.groundY(x + r.x * 0.75, z + r.z * 0.75), this.groundY(x - r.x * 0.75, z - r.z * 0.75));
      for (let row = 0; row < 3; row++) for (let c = 0; c < 3 - row; c++) {
        const off = (c - (2 - row) / 2) * (s + 0.02);
        this.addBlock('crate', [s, s, s], v3(x + r.x * off, base + s / 2 + row * (s + 0.005), z + r.z * off), q);
      }
    };
    pyramid(4, 26, 0.2);
    pyramid(-1.5, -15.1, 0);
    pyramid(-10.4, 8.6, Math.PI / 2);
    // pool deck: a heap of concrete blocks against the wall
    for (let i = 0; i < 4; i++) {
      const x = 9.2 + (i % 2) * 0.85, z = -9.3;
      this.addBlock('concrete', [0.8, 0.4, 0.4], v3(x, this.groundY(x, z) + 0.2 + Math.floor(i / 2) * 0.401, z));
    }
    this.settle();
  }
  // let everything come to rest before the player arrives, then remember that pose
  settle() {
    for (const b of this.blocks) b.body.wakeUp();
    for (let i = 0; i < 240; i++) this.ph.world.step();
    for (const b of this.blocks) {
      const t = b.body.translation(), r = b.body.rotation();
      b.homePos.set(t.x, t.y, t.z); b.homeQuat.set(r.x, r.y, r.z, r.w);
      b.mesh.position.copy(b.homePos); b.mesh.quaternion.copy(b.homeQuat); b.mesh.updateMatrixWorld();
      this.updateAabb(b);
      b.body.sleep();
    }
  }

  addBlock(kind, size, pos, quat = new THREE.Quaternion()) {
    const def = KINDS[kind];
    const half = v3(size[0] / 2, size[1] / 2, size[2] / 2);
    const planes = boxPlanes(half.x, half.y, half.z);
    const rec = { kind, def, planes, half, homePos: pos.clone(), homeQuat: quat.clone(), alive: false, deadT: 0, isBlock: true, forceThreshold: 120 };
    rec.aabb = { min: v3(), max: v3(), dynamic: true };
    this.world.colliders.push(rec.aabb);
    this.blocks.push(rec);
    this.spawnBlock(rec, false);
    return rec;
  }
  spawnBlock(rec, animate) {
    const verts = polyVerts(rec.planes);
    const geo = cellGeometry(verts, v3(), v3(), rec.planes, -1000, ELEMENT_GLOW.none);
    const mesh = new THREE.Mesh(geo, this.mats[rec.kind]);
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.position.copy(rec.homePos); mesh.quaternion.copy(rec.homeQuat);
    this.scene.add(mesh);
    rec.mesh = mesh;
    const R = this.R;
    const { body, collider } = this.ph.addBody(
      R.RigidBodyDesc.dynamic().setTranslation(rec.homePos.x, rec.homePos.y, rec.homePos.z).setRotation(rec.homeQuat).setCanSleep(true),
      R.ColliderDesc.cuboid(rec.half.x, rec.half.y, rec.half.z).setDensity(rec.def.density).setFriction(0.85).setRestitution(0.05), rec, !animate);
    rec.body = body; rec.collider = collider; rec.alive = true;
    rec.grow = animate ? 0 : 1;
    rec.lastSnd = 0;
    rec.mass = body.mass();
    mesh.updateMatrixWorld();
    this.updateAabb(rec);
  }
  updateAabb(rec) {
    const a = rec.aabb;
    if (!rec.alive) { a.min.set(1e6, 1e6, 1e6); a.max.set(1e6, 1e6, 1e6); return; }
    const box = new THREE.Box3(rec.half.clone().negate(), rec.half.clone());
    box.applyMatrix4(rec.mesh.matrixWorld);
    // shrink slightly so the player can brush past
    a.min.copy(box.min).addScalar(0.04); a.max.copy(box.max).subScalar(0.04);
    a.max.y = box.max.y;
  }

  // ------------------------------------------------------------ fracture
  // rec: block or fragment record; hitWorld: impact point; element: glow element key
  fracture(rec, hitWorld, element, center, power) {
    if (!rec.body) return [];
    const body = rec.body;
    const t = body.translation(), r = body.rotation();
    const pos = v3(t.x, t.y, t.z), quat = new THREE.Quaternion(r.x, r.y, r.z, r.w);
    const lin = body.linvel(), ang = body.angvel();
    const inv = quat.clone().invert();
    const local = hitWorld.clone().sub(pos).applyQuaternion(inv);
    const def = rec.def;
    const planes = rec.planes;
    // seeds: clustered around the impact for fine chunks there, the rest spread out
    const verts = polyVerts(planes);
    const bb = new THREE.Box3().setFromPoints(verts), size = bb.getSize(v3());
    const scale = Math.max(size.x, size.y, size.z);
    const nSeeds = rec.pieces || (rec.isBlock ? def.pieces : Math.max(3, Math.round(def.pieces * 0.5)));
    const seeds = [];
    let guard = 0;
    local.clamp(bb.min, bb.max);
    while (seeds.length < nSeeds && guard++ < 400) {
      const s = seeds.length < nSeeds * 0.4
        ? local.clone().add(v3().randomDirection().multiplyScalar(Math.random() * scale * 0.35))
        : v3(THREE.MathUtils.lerp(bb.min.x, bb.max.x, Math.random()), THREE.MathUtils.lerp(bb.min.y, bb.max.y, Math.random()), THREE.MathUtils.lerp(bb.min.z, bb.max.z, Math.random()));
      if (insidePlanes(s, planes) && !seeds.some((q) => q.distanceToSquared(s) < (scale * 0.08) ** 2)) seeds.push(s);
    }
    if (seeds.length < 2) return [];
    const cells = voronoi(planes, seeds, def.aniso);
    const glow = (ELEMENT_GLOW[element] || ELEMENT_GLOW.none).clone();
    if (rec.kind === 'rune') glow.lerp(new THREE.Color(0.3, 1.6, 2.2), 0.25);
    const now = U.uTime.value;
    const outerPlanes = (rec.outerPlanes || planes.filter((p) => p.outer));
    const offset = rec.offset || v3();
    // remove the parent
    this.ph.remove(rec);
    if (rec.isBlock) { rec.alive = false; rec.deadT = now; this.scene.remove(rec.mesh); rec.mesh.geometry.dispose(); this.updateAabb(rec); }
    else { this.killFrag(rec); }
    const out = [];
    let chips = 0;
    for (const c of cells) {
      const centre = c.verts.reduce((a, b) => a.add(b), v3()).divideScalar(c.verts.length);
      const rad = Math.max(...c.verts.map((v) => v.distanceTo(centre)));
      const worldC = centre.clone().applyQuaternion(quat).add(pos);
      if (rad < def.minR * 0.5) { chips++; continue; }
      if (this.frags.length >= this.maxFrags) this.retireOldest();
      // child planes are expressed around the child's centre
      const cPlanes = c.planes.map((pl) => ({ n: pl.n.clone(), d: pl.d - pl.n.dot(centre), outer: pl.outer }));
      const cOuter = outerPlanes.map((pl) => ({ n: pl.n.clone(), d: pl.d - pl.n.dot(centre), outer: true }));
      const geo = cellGeometry(c.verts, centre, offset, outerPlanes, now, glow);
      const mesh = new THREE.Mesh(geo, this.mats[rec.kind]);
      mesh.castShadow = rad > 0.07; mesh.receiveShadow = true;
      mesh.position.copy(worldC); mesh.quaternion.copy(quat);
      this.scene.add(mesh);
      const hull = new Float32Array(c.verts.length * 3);
      c.verts.forEach((v, i) => hull.set([v.x - centre.x, v.y - centre.y, v.z - centre.z], i * 3));
      const cd = this.R.ColliderDesc.convexHull(hull);
      if (!cd) { this.scene.remove(mesh); geo.dispose(); continue; }
      const f = {
        kind: rec.kind, def, planes: cPlanes, outerPlanes: cOuter, offset: offset.clone().add(centre), mesh, rad,
        born: now, life: 16 + Math.random() * 10, dying: 0, inWater: false, lastSnd: 0, depth: (rec.depth || 0) + 1, forceThreshold: 25,
      };
      // velocity of the parent at this point (v + w × r)
      const rv = worldC.clone().sub(pos);
      const w = v3(ang.x, ang.y, ang.z);
      const vel = v3(lin.x, lin.y, lin.z).add(new THREE.Vector3().crossVectors(w, rv));
      const { body: b, collider } = this.ph.addBody(
        this.R.RigidBodyDesc.dynamic().setTranslation(worldC.x, worldC.y, worldC.z).setRotation(quat)
          .setLinvel(vel.x, vel.y, vel.z).setAngvel(ang).setCcdEnabled(rad < 0.25).setLinearDamping(0.05).setAngularDamping(0.15),
        cd.setDensity(def.density).setFriction(0.8).setRestitution(rec.kind === 'ice' ? 0.25 : 0.12), f);
      f.body = b; f.collider = collider; f.mass = b.mass();
      this.frags.push(f); out.push(f);
    }
    // dust + chips at the break
    const dustPos = pos.clone();
    if (rec.kind !== 'ice') this.fx.play('dust', dustPos, { scale: Math.min(1.6, 0.5 + scale) });
    if (chips > 0 || rec.isBlock) this.fx.play('chips', dustPos, { scale: Math.min(1.5, 0.4 + scale) });
    if (rec.kind === 'ice') { this.fx.play('iceShards', dustPos); this.fx.play('snow', dustPos); }
    this.audio.shatter && this.audio.shatter(rec.def.sound, dustPos, Math.min(1, 0.4 + scale * 0.4));
    if (rec.isBlock && this.onBlockBroken) this.onBlockBroken(rec);
    // push the pieces apart
    if (center) this.blast(out, center, power, 99);
    return out;
  }

  // radial impulse on a list of records (fragments or blocks)
  blast(list, center, power, radius, upBias = 0.35) {
    for (const o of list) {
      if (!o.body) continue;
      const t = o.body.translation();
      const d = v3(t.x - center.x, t.y - center.y, t.z - center.z);
      const dist = Math.max(0.3, d.length());
      if (dist > radius) continue;
      d.normalize(); d.y += upBias; d.normalize();
      const fall = 1 / (1 + dist * dist * 0.18);
      const m = o.mass || o.body.mass();
      const imp = power * m * fall;
      o.body.applyImpulse({ x: d.x * imp, y: d.y * imp, z: d.z * imp }, true);
      const tq = v3().randomDirection().multiplyScalar(imp * 0.08 * Math.min(1, o.rad || 0.4));
      o.body.applyTorqueImpulse({ x: tq.x, y: tq.y, z: tq.z }, true);
    }
  }

  // explosion: fracture what is close, shove the rest
  explode(center, { radius, power, element, breakRadius = radius * 0.75, refracture = true }) {
    const hits = new Set();
    this.ph.overlapSphere(center, radius, (o) => hits.add(o));
    const shove = [];
    const broken = [];
    for (const o of hits) {
      if (!o.body) continue;
      const t = o.body.translation();
      const pos = v3(t.x, t.y, t.z);
      const d = pos.distanceTo(center);
      const big = o.isBlock || (refracture && o.rad > 0.22 && o.depth < 3);
      if (big && d < breakRadius + (o.isBlock ? Math.max(o.half.x, o.half.y, o.half.z) * 0.6 : 0)) {
        // impact point = closest point of its bounding sphere towards the blast
        const hit = pos.clone().add(center.clone().sub(pos).clampLength(0, 0.4));
        broken.push(...this.fracture(o, hit, element, center, power));
      } else shove.push(o);
    }
    this.blast(shove, center, power * 0.8, radius);
    return broken.length;
  }

  // pull (vortex) towards a point – used by the void nova's implosion
  pull(center, radius, strength, dt) {
    this.ph.overlapSphere(center, radius, (o) => {
      if (!o.body) return;
      const t = o.body.translation();
      const d = v3(center.x - t.x, center.y + 0.6 - t.y, center.z - t.z);
      const dist = Math.max(0.5, d.length());
      d.normalize();
      const tang = v3(-d.z, 0, d.x).multiplyScalar(0.6);
      const k = strength * (o.mass || 1) * dt * (1 - dist / radius);
      o.body.applyImpulse({ x: (d.x + tang.x) * k, y: (d.y + 0.25) * k, z: (d.z + tang.z) * k }, true);
    });
  }

  // nearest intact blocks to a point, for chain lightning
  nearestBlocks(p, maxDist, exclude = new Set()) {
    return this.blocks.filter((b) => b.alive && !exclude.has(b) && b.mesh.position.distanceTo(p) < maxDist)
      .sort((a, b) => a.mesh.position.distanceTo(p) - b.mesh.position.distanceTo(p));
  }

  // a convex part (e.g. a golem limb) becomes a loose fragment; returns the record
  detach(kind, planes, mesh, vel, angVel, life = 14) {
    const def = KINDS[kind];
    const verts = polyVerts(planes);
    const pos = mesh.getWorldPosition(v3()), quat = mesh.getWorldQuaternion(new THREE.Quaternion());
    const scl = mesh.getWorldScale(v3()).x;
    const sp = planes.map((pl) => ({ n: pl.n.clone(), d: pl.d * scl, outer: pl.outer }));
    const sv = verts.map((v) => v.clone().multiplyScalar(scl));
    if (this.frags.length >= this.maxFrags) this.retireOldest();
    const geo = cellGeometry(sv, v3(), v3(), sp, -1000, ELEMENT_GLOW.none);
    const m = new THREE.Mesh(geo, this.mats[kind]);
    m.castShadow = true; m.receiveShadow = true; m.position.copy(pos); m.quaternion.copy(quat);
    this.scene.add(m);
    const hull = new Float32Array(sv.length * 3); sv.forEach((v, i) => hull.set([v.x, v.y, v.z], i * 3));
    const rad = Math.max(...sv.map((v) => v.length()));
    const f = { kind, def, planes: sp, outerPlanes: sp, offset: v3(), mesh: m, rad, born: U.uTime.value, life, dying: 0, inWater: false, lastSnd: 0, depth: 1, forceThreshold: 25 };
    const { body, collider } = this.ph.addBody(this.R.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y, pos.z).setRotation(quat)
      .setLinvel(vel.x, vel.y, vel.z).setAngvel(angVel || { x: 0, y: 0, z: 0 }).setCcdEnabled(true).setAngularDamping(0.2),
      this.R.ColliderDesc.convexHull(hull).setDensity(def.density).setFriction(0.8).setRestitution(0.1), f);
    f.body = body; f.collider = collider; f.mass = body.mass();
    this.frags.push(f);
    return f;
  }

  killFrag(f) {
    this.ph.remove(f);
    this.scene.remove(f.mesh); f.mesh.geometry.dispose();
    const i = this.frags.indexOf(f); if (i >= 0) this.frags.splice(i, 1);
  }
  retireOldest() {
    const f = this.frags.find((x) => !x.dying) || this.frags[0];
    if (f) this.killFrag(f);
  }

  impact(owner, force) {
    if (!owner.def) return;
    const now = U.uTime.value;
    if (now - owner.lastSnd < 0.15 || this.sndBudget <= 0 || !owner.body) return;
    const m = owner.mass || 1;
    const v = force / (m * 60); // approx velocity change scale
    if (v < 0.35) return;
    owner.lastSnd = now; this.sndBudget--;
    const t = owner.body.translation();
    this.audio.debris && this.audio.debris(owner.def.sound, v3(t.x, t.y, t.z), Math.min(1, v * 0.25) * Math.min(1, 0.3 + (owner.rad || 0.5)), owner.rad || 0.5);
  }

  update(dt, playerPos) {
    this.sndBudget = Math.min(14, this.sndBudget + dt * 30);
    const now = U.uTime.value;
    const wl = this.water ? this.water.level : -0.45;
    let awake = 0;
    // blocks
    for (const b of this.blocks) {
      if (b.alive) {
        if (b.grow < 1) { b.grow = Math.min(1, b.grow + dt * 1.6); const s = THREE.MathUtils.smootherstep(b.grow, 0, 1); b.mesh.scale.setScalar(0.02 + 0.98 * s); }
        if (!b.body.isSleeping()) {
          awake++;
          const t = b.body.translation(), r = b.body.rotation();
          b.mesh.position.set(t.x, t.y, t.z); b.mesh.quaternion.set(r.x, r.y, r.z, r.w);
          b.mesh.updateMatrixWorld(); this.updateAabb(b);
          if (t.y < -20) { this.ph.remove(b); this.scene.remove(b.mesh); b.alive = false; b.deadT = now; this.updateAabb(b); }
        }
        this.waterForces(b, wl, dt);
      } else if (now - b.deadT > 40) {
        // magical reassembly once the spot is clear and the player isn't standing in it
        if (playerPos.distanceTo(b.homePos) > 2.5 && this.ph.boxFree(b.homePos, b.half, b.homeQuat)) {
          this.spawnBlock(b, true);
          b.mesh.scale.setScalar(0.02);
          this.fx.play('reform', b.homePos, { scale: Math.max(0.6, b.half.length()) });
          this.audio.reform && this.audio.reform(b.homePos);
        } else b.deadT = now - 30;
      }
    }
    // fragments
    for (let i = this.frags.length - 1; i >= 0; i--) {
      const f = this.frags[i];
      if (!f.body) { this.frags.splice(i, 1); continue; }
      if (!f.body.isSleeping() || f.dying > 0) awake++;
      if (!f.body.isSleeping()) {
        const t = f.body.translation(), r = f.body.rotation();
        f.mesh.position.set(t.x, t.y, t.z); f.mesh.quaternion.set(r.x, r.y, r.z, r.w);
        if (t.y < -25) { this.killFrag(f); continue; }
      }
      this.waterForces(f, wl, dt);
      const age = now - f.born;
      const lifeK = f.kind === 'ice' ? 0.35 : 1;
      if (age > f.life * lifeK) {
        f.dying += dt / (f.kind === 'ice' ? 1.6 : 1.0);
        const s = Math.max(0.001, 1 - THREE.MathUtils.smoothstep(f.dying, 0, 1));
        f.mesh.scale.setScalar(s);
        if (f.dying >= 1) this.killFrag(f);
      }
    }
    this.awake = awake;
  }

  waterForces(o, wl, dt) {
    if (!o.body || o.body.isSleeping()) return;
    const t = o.body.translation();
    const inPool = t.x > POOL.x0 && t.x < POOL.x1 && t.z > POOL.z0 && t.z < POOL.z1;
    const under = inPool && t.y < wl;
    if (under && !o.inWater) {
      const v = o.body.linvel();
      const sp = Math.hypot(v.x, v.y, v.z);
      if (sp > 2) {
        this.water && this.water.addRipple(t.x, t.z, Math.min(0.06, 0.01 + sp * 0.004));
        this.fx.play('splash', v3(t.x, wl, t.z), { scale: Math.min(1.2, 0.3 + (o.rad || 0.4) * 1.5) });
        this.audio.splash && this.audio.splash(v3(t.x, wl, t.z), Math.min(1.5, 0.3 + sp * 0.08));
      }
    }
    o.inWater = under;
    if (under) {
      const m = o.mass || o.body.mass();
      const depth = Math.min(1, (wl - t.y) / 0.3);
      // buoyancy (wood floats, stone sinks slowly) + water drag
      const g = 12.5, rho = 1.0 / (o.def.density);
      const up = g * m * rho * depth * dt;
      const v = o.body.linvel();
      const drag = Math.min(1, dt * 3.2);
      o.body.applyImpulse({ x: -v.x * m * drag, y: up - v.y * m * drag, z: -v.z * m * drag }, true);
      if (Math.random() < dt * 2) this.water && this.water.addRipple(t.x, t.z, 0.004);
    }
  }

  // ------------------------------------------------------------ ice spikes (frost spell)
  makeSpike(base, height, radius, tilt) {
    const def = KINDS.ice;
    const planes = spikePlanes(radius, height);
    const verts = polyVerts(planes);
    const centre = verts.reduce((a, b) => a.add(b), v3()).divideScalar(verts.length);
    const cPlanes = planes.map((pl) => ({ n: pl.n.clone(), d: pl.d - pl.n.dot(centre), outer: true }));
    const geo = cellGeometry(verts, centre, v3(), planes, U.uTime.value, ELEMENT_GLOW.frost);
    const mesh = new THREE.Mesh(geo, this.mats.ice);
    mesh.castShadow = true; mesh.receiveShadow = true;
    const quat = new THREE.Quaternion().setFromEuler(tilt);
    const top = centre.clone().applyQuaternion(quat).add(base);
    mesh.position.copy(top); mesh.quaternion.copy(quat);
    this.scene.add(mesh);
    const hull = new Float32Array(verts.length * 3);
    verts.forEach((v, i) => hull.set([v.x - centre.x, v.y - centre.y, v.z - centre.z], i * 3));
    const R = this.R;
    // kinematic while it erupts: it lifts and shoves whatever stands on it
    const start = base.clone().addScaledVector(v3(0, 1, 0).applyQuaternion(quat), -height * 1.05).add(centre.clone().applyQuaternion(quat));
    const { body, collider } = this.ph.addBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(start.x, start.y, start.z).setRotation(quat),
      R.ColliderDesc.convexHull(hull).setDensity(def.density).setFriction(0.3), {});
    const s = {
      kind: 'ice', def, planes: cPlanes, outerPlanes: cPlanes, offset: centre.clone(), mesh, body, collider, rad: Math.max(radius, height / 2),
      start, end: top, t: 0, depth: 1, isSpike: true, pieces: 6, lastSnd: 0, mass: 1,
    };
    this.ph.handles.set(collider.handle, s);
    mesh.position.copy(start);
    return s;
  }
  // shatter a spike: convert it to a dynamic body first so the pieces inherit nothing odd
  shatterSpike(s, center, power) {
    if (!s.body) return;
    s.isBlock = false; s.dying = 0; s.born = U.uTime.value; s.life = 6;
    this.frags.push(s);
    this.fracture(s, s.mesh.position.clone(), 'frost', center, power);
  }
}
