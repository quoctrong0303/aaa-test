---
name: vfx-foundations
description: Rules and shared plumbing for studio-grade procedural VFX in Three.js - the additive-HDR + dark-smoke + light-pool layer stack, palette as GLSL constants, one noise texture instead of hash noise, game-clock time, effect lifecycle, selective bloom before ACES, and a phone GPU budget. Read before building any effect.
---

# VFX foundations

## The rules (what reviewers reject)

- **No "colourful light only".** Glow and coloured light alone looks cheap. Every effect needs a real
  *shape* (silhouette), *timing* (anticipation → strike → decay), *physical behaviour* (gravity, drag,
  buoyancy, cooling) and *contrast* against something dark.
- **Hierarchy of brightness.** Only the hottest leading edge goes above 1.0 (HDR 2.5–4×). The body
  stays below 1.0, so bloom picks out the edge, not the mass. Excessive bloom is a defect.
- **Physically plausible.** Fire cools white → gold → orange → crimson → dark. Debris falls under
  g = 9.8 m/s² and bounces with restitution of 0.25–0.35. Lights fall off with inverse square. Smoke
  rises and drags. Flames lean against the relative wind.
- **Never a clean geometric primitive.** No compass-perfect circles, square cut ends or flat decals.
  Break every edge with noise, taper every end to a point, and curve every sheet.
- **Signature over generic.** Tie colour to one palette and give each skill a distinct silhouette.

## The three-layer stack

Every effect is built from three layers:

1. **Additive HDR layer**: a white-gold leading edge at 2.5–4×, with a crimson body below 1×. This is
   the only thing the selective bloom sees.
2. **Normal-blended dark layer**: void smoke `#120A0E` and scorch, so the fire reads against the floor
   by contrast instead of washing out the frame.
3. **A short orange point light from a fixed pool**, so the floor and body pick up the fire.

```js
// fixed pool: the light count never changes, so no material recompiles mid-combo
const lightPool = Array.from({ length: 4 }, () => {
  const l = new THREE.PointLight(orange, 0, 3, 2); // decay 2 = inverse square
  l.position.set(0, -50, 0); scene.add(l); return { l, t: 1, dur: 1, i0: 0, atk: 0.03 };
});
function light({ pos, color, intensity = 6, dist = 3, dur = 0.4, atk = 0.03 }) {
  let s = lightPool[0]; for (const L of lightPool) if (L.l.intensity < s.l.intensity) s = L; // steal the dimmest
  s.l.color.copy(color); s.l.distance = dist; s.l.position.copy(pos); Object.assign(s, { t: 0, dur, i0: intensity, atk });
}
// per frame: fast linear attack, quadratic release, a little flicker
s.l.intensity = s.i0 * (t < s.atk ? t / s.atk : Math.max(0, 1 - (t - s.atk) / (s.dur - s.atk)) ** 2) * (0.88 + 0.12 * Math.sin(simT * 53));
```

## Palette as GLSL constants

Keep the colours in a config file (`skills_config.json`), then inject them into every shader:

```js
const g3 = c => c.toArray().map(x => x.toFixed(4)).join(',');
const PAL = `const vec3 cCrimson=vec3(${g3(C.crimson_core)}); const vec3 cBlood=vec3(${g3(C.blood_dark)});
  const vec3 cShadow=vec3(${g3(C.shadow_void)}); const vec3 cGold=vec3(${g3(C.eclipse_gold_hot)});
  const vec3 cOrange=vec3(${g3(C.eclipse_orange)}); const vec3 cHot=vec3(${g3(C.ember_white_core)});`;
```

The Eclipse palette:

| Name | Hex |
|---|---|
| crimson | `#B81D24` |
| blood | `#5A0A10` |
| void | `#120A0E` |
| gold | `#FFB347` |
| orange | `#FF5E00` |
| white core | `#FFF3D6` |
| cyan (arena contrast only) | `#2DE2E6` |

## One noise texture, not hash noise

Paint a tileable 256² noise texture once on a canvas:

- **R:** 4-octave fbm (lattices of 8/16/32/64 cells, amplitude halving, periodic wrap).
- **G:** one-octave value noise.
- **B:** a second fbm with another seed.

Then in GLSL:

```glsl
uniform sampler2D uNoise;
float fbm(vec2 p){ return texture2D(uNoise, p * 0.125).r; }
float fbm2(vec2 p){ return texture2D(uNoise, p * 0.125).b; }
float vn(vec2 p){ return texture2D(uNoise, p * 0.125).g; }
```

One texture fetch replaces ~16 hash evaluations per fbm. This is what makes full-screen fire
affordable on a phone. Set `RepeatWrapping` and `NoColorSpace`.

The **product of two scrolling noises** (`n1*n2` passed through a `smoothstep`) gives torn,
high-contrast flame grain. A single noise gives soft mush.

## Material factory

Give every effect the same uniforms and the same varyings:

```js
const mat = (frag, uniforms, { blend = 'add', side = THREE.DoubleSide, vert = null } = {}) => new THREE.ShaderMaterial({
  uniforms: { uTime: T, uNoise: NOISE_TEX, ...uniforms }, transparent: true, depthWrite: false, side,
  blending: blend === 'add' ? THREE.AdditiveBlending : THREE.NormalBlending,
  vertexShader: vert || `varying vec2 vUv; varying vec3 vW; void main(){ vUv=uv; vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `uniform float uTime; varying vec2 vUv; varying vec3 vW; ${NOISE} ${PAL} ${frag}`,
});
```

- Additive shaders write `gl_FragColor = vec4(col, 1.0)`: the alpha is ignored, so brightness *is*
  opacity.
- Use `discard` early for empty pixels, which saves fill rate.
- Order the draws with `renderOrder`: floor decals 2–4, smoke 5–6, cuts 7, fire 8–9.

## Game clock

Effects run on the **game clock** handed to `update(dt)`. They never read `performance.now()`.
Slow motion, hitstop and pause then stretch shader time, particle physics, lights and fades
together:

```js
const T = { value: 0 }; // shared uTime
api.update = dt => { simT += dt; T.value = simT; /* timers, live effects, particles, lights */ };
function setTimeoutGame(delay, fn) { timers.push({ t: simT + delay, fn }); } // never window.setTimeout
```

## Lifecycle

```js
const live = [];
function spawn(obj, dur, update) { scene.add(obj); live.push({ obj, t: 0, dur, update }); }
// per frame: e.t += dt; e.update(e.t / e.dur, e.t, dt); when e.t >= e.dur, remove the object and dispose its geometry and material
```

Use these easing helpers:

```js
smooth01 = x => x*x*(3-2*x)
easeOut = (x, p = 3) => 1 - (1 - x)^p
```

Use the following envelope for alpha:

```js
smooth01(u / 0.12) * (1 - smooth01((u - 0.6) / 0.4))
```

It fades in fast, holds, and fades out long.

## Selective bloom → grade → ACES

Use a second, half-resolution composer:

1. Swap every opaque material for black, so it still occludes.
2. Hide every non-additive transparent object.
3. Render.
4. Run `UnrealBloomPass` on that render alone (threshold 0.85 on linear HDR, strength 1.2,
   radius 0.55).
5. Add the result back before grading.

Only the HDR cores glow, and the character stays crisp. Grading (chromatic split, vignette, flash,
impact frame) runs in linear HDR **before** `OutputPass` (ACES tone mapping and sRGB).

## Phone budget (iPhone 11 Pro Max at 60 fps)

- Particles are instanced, with fixed pools and ring-buffer allocation:
  - embers: 1600
  - smoke: 320
  - rocks: 48
  - pebbles: 44

  Use `DynamicDrawUsage` attributes and `frustumCulled = false` on the instanced mesh.
- There are no runtime texture loads, and the light count stays constant.
- Fade out near the camera, so a cut sweeping past the lens doesn't fill the frame with overdraw:

  ```glsl
  col *= smoothstep(0.55, 1.25, length(vW - cameraPosition));
  ```

- Bake expensive simulations offline into flipbooks (see `attached-fire`).
