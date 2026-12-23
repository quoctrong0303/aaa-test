---
name: particles
description: GPU-instanced VFX particles for Three.js with real physics - velocity-stretched teardrop embers that cool white-gold-orange-crimson, lit normal-blended smoke billows from a lobed canvas atlas with domain-warped churn, flying hex-stone debris with glowing undersides, and levitating pebbles held by a critically damped spring. Fixed pools, ring buffers, phone-friendly.
---

# Particles

All four systems share one pattern:

- one `InstancedBufferGeometry` (a quad) with fixed-size typed arrays;
- per-instance attributes with `DynamicDrawUsage`;
- a ring-buffer index for spawning, with the oldest slot reused;
- CPU integration on the **game clock**;
- `frustumCulled = false`.

## Embers: teardrop sparks

The vertex shader orients a quad along the **view-space velocity**:

- **Head:** a round white-hot bead.
- **Tail:** the distance travelled in ~45 ms, `len = w*1.5 + speed*0.045`. Fast sparks streak, slow
  ones are beads.

```glsl
vec4 c = viewMatrix*vec4(iP,1.); vec3 vv = (viewMatrix*vec4(iV,0.)).xyz; vec2 d = normalize(vv.xy);
float w = iA.y, len = w*1.5 + length(vv.xy)*0.045; vR = w/(len+w);
c.xy += vec2(-d.y,d.x)*position.x*2.*w + d*(w - position.y*(len+w));
```

In the fragment shader, colour comes from the heat left, `h = heat*(1-life)`:

- above 0.66: gold → white
- 0.33 to 0.66: orange → gold
- below 0.33: crimson → orange

Brightness is `0.5 + 3.2*h²`, so only fresh sparks go HDR.

The CPU integrates each ember:

- gravity `g` (3–6, below 9.8 because air holds small sparks);
- exponential drag `v *= exp(-drag*dt)`;
- an optional **swirl attractor**: an inward pull plus a tangential spin about a vertical axis, for
  vortices and implosions;
- a floor bounce (`vy *= -0.35`, friction 0.6).

The alpha envelope is `(u<0.06 ? u/0.06 : 1) * (1-u²)`.

## Smoke: lit billows (normal blending, `#120A0E`)

- **Shape.** A 2×2 canvas atlas of lobed puffs: 9–13 overlapping radial gradients, a cauliflower
  outline rather than a disc. Each particle picks a cell.
- **Churn.** Erode the outline with domain-warped noise that scrolls downward as the puff rises, so it
  churns.
- **Fake lighting.** Take the gradient of the noise as a normal: `lit = 0.5 - dNy*7 - dNx*2.5`. The
  billow tops catch light.
- **Optional under-glow.** Tint the bottom with crimson to orange, for smoke over fire:
  `col += mix(cCrimson,cOrange,n) * glow * smoothstep(.3,-.8,p.y)`.
- **Growth and spin.** Size grows as `0.5 + 0.85*sqrt(u)`, and the quad turns slowly.
- **Motion.** Drag of 1.2–3.2 and a rise of 0.05–0.15 m/s². A swirl option rolls smoke round the feet.
- Use `discard` below 0.004 alpha.

Use smoke as the **dark layer** of every effect. A "darkSmoke" helper presets alpha 0.6, life
0.9–1.5 s, drag 1.8 and size ×1.5.

## Rock debris: broken hex flagstones

- **Geometry.** A `CylinderGeometry(1, .92, .55, 6)`, made non-indexed, with jittered corners keyed by
  position. Shade it flat.
- **Material.** `MeshStandardMaterial` patched with `onBeforeCompile`: a per-instance `iHeat` lights
  **only the fractured underside** (`smoothstep(.05,-.3, localY)`), cooling over 0.9 s. The walked face
  stays stone.
- **Physics.** g = 9.8, restitution 0.32 only when the impact speed is above 0.6 m/s (otherwise it
  rests), floor friction 0.6, and spin damped ×0.55 on each bounce.
- **Exit.** After 3.2 s the rocks sink into the floor and are removed at 4.5 s. They never pop out.
- Turn on `castShadow`.

## Levitating pebbles (held by energy)

1. Basalt-dark icospheres rise to their own hover height on a **critically damped spring**
   (ω = 6):

   ```js
   v.y += (w0*w0*(want - y) - 2*w0*v.y) * dt;
   ```

   They add a slow bob, `0.03*sin(2.1t)`, and their horizontal drift dies out.
2. When the hold ends they fall under 9.8 m/s² and settle.
3. A thin Fresnel rim (`pow(1-|N·V|, 3)²`) carries a warm glow that cools over the hold. The stones
   read as black, not as lava balls.

## Counts used (one combo, peak)

| Item | Count |
|---|---|
| Embers per slam | ~150–400 |
| Smoke puffs | 18–56 |
| Rocks | 9–22 |
| Pebbles | 36–44 |

The pools are 1600 embers, 320 smoke, 48 rocks and 44 pebbles. This holds 60 fps on a phone.
