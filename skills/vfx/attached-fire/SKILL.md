---
name: attached-fire
description: Fire and marks that ride moving things in Three.js - stable-fluids flipbook bake (Python), instanced anchored flame tongues that lean by relative wind (bent quadratically, spring-smoothed), the blade-edge flame and heated steel, the cape-hem "darkness flame" on skinned hem vertices with buoyant torn-off embers, burning residue that sticks to struck targets in their local frame, and SDF boot footprints that dry out.
---

# Attached fire, sticky burns, footprints

## 1. Bake the fire offline (stable fluids → flipbook)

Use `tools/vfx/fluid.py`. It is a 2D stable-fluids gas solver:

- Stam 1999: semi-Lagrangian advection and exact Neumann pressure projection (a DCT Poisson solve);
- buoyancy from temperature;
- vorticity confinement (Fedkiw 2001);
- noise-driven flame cooling (Wrenninge).

It bakes 8×8 flipbook atlases:

- `fire.png`: R = flame intensity, a looping burn;
- `smoke.png`: RGB = self-shadowed light, A = density.

Real fluid motion in a 64-frame loop costs one texture fetch at runtime. Give each instance its own
phase so the neighbours never sync.

## 2. Anchored tongue (instanced quad, root fixed, tip trails)

Each tongue's **root** is set every frame by its owner. Its **lean** is a relative-wind vector,
applied in view space and bent **quadratically** up the tongue. The root stays put and the tip trails
behind:

```glsl
vec4 base = viewMatrix*vec4(iP,1.); vec3 leanV = (viewMatrix*vec4(iL,0.)).xyz;
vec3 p = base.xyz + vec3(position.x*iS.x, (position.y-.08)*iS.y, 0.) + leanV*position.y*position.y;
```

The lean is `-velocity * 0.045`, clamped to 0.28 and smoothed with `lerp(want, 1-exp(-25dt))`. A resting
flame burns straight up, and a fast cut drags it out behind.

The fragment shader:

- samples the flipbook through a rising domain warp, so the edge frays into wisps;
- gives it a **soft root** (`smoothstep(0,.32,y)`), with no hard base line;
- uses a 3-step temperature ramp: a thin hot sheath (HDR) over a body and a near-black **core** where
  the flame is densest;
- uses normal blending, so the core *darkens* what is behind it. Only the sheath goes above 1.0, so
  bloom outlines the flame instead of flooding it.

A rhythm cue (the "now" moment of a combo window) flares the whole ramp toward gold
(`mix(body, gold, uCue)`).

## 3. Blade-edge flame

- **Placement.** 9 roots along the edge, in **hand space** (they ride every swing). They grow toward
  the middle of the blade: `h = .07 + .05*sin(π(k+.5)/K)`. A 9 Hz breathing varies each one.
- **Embers.** Above 2.5 m/s, tongues tear off as embers with probability `dt*speed*1.6`.
- **Light.** A small light sits on the blade.
- **Heated steel** (the blade driven into the floor). Two crossed additive quads hug the blade. A
  blackbody ramp runs crimson → orange → gold toward the tip, where the energy enters, with an 11 Hz
  shimmer.

## 4. Cape-hem darkness flame (signature)

- **Placement.** Split the body into 28 sectors. In each sector, take the lowest hem vertex driven by
  the bottom cape bone, and **skin it every frame** so the fire rides the cloth. Place one tongue per
  sector, so the neighbours overlap into one continuous band.
- **Shape.** The ends of the hem burn lower than its middle. Use low, wide licks, each breathing on its
  own phase.
- **Wind.** The flames trail against the body's velocity, through a spring:

  ```js
  leanV += (target - lean)*60*dt; leanV *= exp(-9dt)
  ```

  They spring back when the body stops.
- **Embers.** Torn-off embers rise by buoyancy (+1.2 m/s²), take sideways drag `exp(-3.5dt)` and play
  the flipbook through their burn-out. They tear off faster when the hem moves fast, so a running
  character leaves a trail.
- **Palette** (the darkness variant): a thin bright lilac rim where the flame is thinnest, a saturated
  violet body and a black-violet core.

## 5. Fire that sticks to what was hit

- On a hit, scatter 3–6 spots across the **struck face** (on the target's skin radius). Store each
  one's offset **in the target's local frame**, so it rides the target's rocking and knock-back.
- Each spot flares up in 0.12 s, then burns down: `h * min(1, age*8) * (1 - u²)` over a few seconds.
  It sheds embers, and each target gets one small violet light.
- When the target breaks, its fire goes with the rubble. Never leave flames floating in air.

## 6. Footprints (instanced SDF decals)

Each boot print is a sole silhouette built from three ellipse SDFs:

- a forefoot pad;
- a heel pad;
- a narrow waist offset outward, because the arch eats the inner side.

The silhouette mirrors with the foot side.

- **Outline and tread.** A grainy, broken outline (`hash(floor(p*40))`), and transverse tread lugs on
  the pads.
- **Colour.** It **darkens** the stone (compacted damp dust) and leaves a faint lighter **rim** of
  pushed-out dust.
- **Depth and drying.** Prints are deeper when running (depth 0.75 → 1.15). They dry out between
  4 and 10 s.
- **Stamping.** Stamp each print at heel-strike, moved forward along the foot (the ankle sits over the
  back third of the sole). Use `polygonOffset` and a ring buffer of 64 instances.
