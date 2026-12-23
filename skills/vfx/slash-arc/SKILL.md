---
name: slash-arc
description: Studio-style sword-cut VFX in Three.js - a curved arc-ribbon mesh (rise/bulge/cone/wave), a slash shader with a needle head, a razor white-gold rim, a torn crimson body and noise erosion, a void-smoke shadow underneath, plus the blade-tip trail ribbon (Catmull-Rom densified). Use for any melee cut, crescent or cleave.
---

# Slash arc

A cut is **a curved sheet of air swept by the edge**, not a flat neon decal.

## 1. Geometry: an annular sector that is not flat

`u` runs along the sweep (0 at the start, 1 at the end). `v` runs across it (0 at the inner edge,
1 on the blade path, the outer edge).

```js
function arcGeo(r0, r1, span, { segs = 96, rows = 10, rise = 0, bulge = 0, cone = 0, wave = 0 } = {}) {
  for (j<=rows) for (i<=segs) { const u = i/segs, v = j/rows, a = u*span;
    const r = (r0 + (r1-r0)*v) * (1 + bulge*Math.sin(u*Math.PI));           // the middle swells outward
    const y = rise*(u-0.5) + cone*v + wave*Math.sin(u*Math.PI*2.2)*v;       // tilt, cone, ripple
    pos.push(Math.sin(a)*r, y, Math.cos(a)*r); uv.push(u, v); }
}
```

**Lift the outer edge into a cone** (about 14 cm). A flat ring at waist height is seen almost edge-on
from a camera ~17° above it and collapses to a hairline. The cone keeps about 2× the projected width.

## 2. Slash shader (additive)

Drive it with these uniforms:

- `uHead`: how far the head has swept, `1.25 * easeOut(t/sweep, 2.2)`. It is fast and decelerates.
- `uLen`: the tail length.
- `uFade`: rises after 70 % of the sweep.
- `uBoost`: overall strength.

What it draws:

- **Needle head and taper.** The band opens from the blade path over the first stretch behind the
  head, and tapers to a point where the sweep began. No sector ends in a square cut.
- **Three bands across `v`:**
  1. A razor rim at the outer edge (white-gold, HDR ~2.4). This is the only part that blooms.
  2. A crimson body.
  3. An inner edge eaten by noise into the smoke below.
- **Torn grain.** Multiply two scrolling noises and push the product through `smoothstep`. Add
  "strokes" streaked along the sweep, so it reads as a bundle of fire lines.
- **Erosion out.** Use `smoothstep(uFade-0.1, uFade+0.05, flame*0.55 + tr*0.6)`: it burns away from
  the tail, it does not fade uniformly.
- **Near-camera fade.** Use `smoothstep(0.55, 1.25, distance to camera)`, so a cut sweeping past the
  lens does not fill the frame.

```glsl
float d = uHead - vUv.x; if (d < -0.002) discard;
float tr = clamp(1.0 - d / uLen, 0.0, 1.0);               // 1 at the head, 0 at the tail
float open = smoothstep(0.,.16,d)*smoothstep(0.,.16,vUv.x)*smoothstep(1.,.85,vUv.x);
if (vUv.y < 1.0 - open*1.05) discard;  float v = 1.0 - (1.0 - vUv.y)/max(open,1e-3);
vec2 q = vec2(vUv.x*5.0 - d*6.0, v*9.0);
float flame = smoothstep(.03,.34, fbm(q+vec2(-uTime*2.6,uTime*.35)) * fbm2(q*vec2(2.1,1.7)+vec2(uTime*3.9,-uTime*.7)))*1.2;
float edge = smoothstep(1.0-rimW*2.2, 1.0-rimW, v) * smoothstep(1.0, .985, v);
float head = exp(-max(d,0.)*40.) * smoothstep(.25,.95,v);
col = crimson body * pow(tr,.7) + orange*flame + gold*strokes + mix(gold*1.4, hot*2.4, ...)*edge + hot*head*2.6;
```

## 3. The shadow (normal blending)

Drag a second, narrower arc of void smoke (`#120A0E`, alpha ~0.9) along the **inner** side, 2.5 cm
lower. Tear it with two noises into wisps that dissolve behind the head. The fire then reads by
contrast against dark, not by brightness.

## 4. Layering a cut (the "Crescent Cleave" recipe)

- **Main band:** `r0 = 0.5R` to `r1 = 0.88R`, with `boost` 1.35.
- **Two thinner strokes,** one just above the band and one just below. They are delayed 30 ms and
  60 ms, have boost ~0.4 and no shadow.
- **A low standing "curtain",** with `r0 == r1` so it is vertical, on the blade path. It gives the cut
  height from any angle.
- **A pool light that rides the blade path,** using the same easing as the head.
- **Embers spawned along the arc at the head's arrival time** (invert the easing to get each delay).
  They fly tangent to the arc, plus a bit outward and up, with g ≈ 3.5 and drag 1.3. Dark smoke
  spawns every third ember.
- **A "perfect" (on-rhythm) cast** scales the boost by ×1.35 and the ember count by ×1.3. It is the
  same shape, just hotter.

A vertical cleave uses the same function with `vertical: true` (the plane faces the camera), and with
`from` flipped for the sword side.

## 5. Blade-tip trail ribbon

- **Record** the root and tip in world space each frame while the edge is active. Keep at most 24
  samples or 0.16 s.
- **Densify** with 4 Catmull-Rom steps per segment, or a 30 fps swing draws a polygon.
- **Shape:**
  - The visible width narrows toward the tip path as it ages: `w = 0.55 * (1-age)^0.6`. The root
    moves too slowly to streak.
  - Alpha-erode it from the inside with noise as it ages.
  - Use a three-step ramp: white-hot cutting edge, saturated body, a thin dark rim on the inner side.
  - Comb the streaks along the sweep.
  - Fade where it passes close to the camera.
- Set `mat.userData.bloom = true` so the selective bloom sees it, even though it is normal-blended.
