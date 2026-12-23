---
name: fire-volumes
description: Volumetric-looking fire built from cards and procedural meshes in Three.js - camera-yawed flame sheets with rising two-layer noise, a needle light shaft with a white core, gold sheath and crimson halo, cylindrical fire walls, twisted conical helix ribbons for vortex spins, and a counter-rotating dark mist annulus.
---

# Fire volumes

## Flame sheet (`FLAME_FRAG`)

Use a vertical card whose pivot sits at its base: `PlaneGeometry(1,1).translate(0,.5,0)`.

- **Noise.** Two noises rise at different speeds: `p.y*2.6 - t*uRise` and `p.y*5.5 - t*uRise*1.6`.
- **Tongue width.** `mix(.85, .12, y) * (.7 + .6n)`. It narrows with height, and the tongue wanders
  sideways with `n2*y`.
- **Top edge.** The top is torn: `smoothstep(1., .25, y + (n-.5)*.55)`.
- **Heat.** `f*(1 - .6y)*(.6 + .6n2)`, mapped through a crimson → orange → gold ramp.
- **Plume use.** Turn the card to the camera about **Y only** (`rotation.y = camYaw(pos)`), so it
  stays upright. Stack 2–3 layers, staggered by 25 ms, each smaller, with a random yaw offset ±0.24.
  Each grows in 0.12 s and falls while it fades.
- **Wall use** (`uWrap = 1`). Bend the same shader round an open `CylinderGeometry(1,1,1,96,1,true)`.
  - A **burst wall** expands with `easeOut(k, 2.6)` and loses height as it fades.
  - A **steady crown** snaps out in 25 % of its life, burns with a 23 Hz height flicker, then gutters.

## Light shaft: the needle of fire from a planted blade

The half-width profile is `prof = (1-y)^0.55 * (0.78 + 0.22*e^{-5y})`: full width through the lower
half, then tapering to a point. The column leans a little in its own updraft (`x - .18y²`).

It has three nested falloffs, in normalised distance from the axis `ax`:

- **core:** `exp(-ax²*14)`, white-gold;
- **sheath:** `exp(-ax²*2.2)`, multiplied by a torn edge mask;
- **halo:** `exp(-ax*1.4)*.22`, crimson.

Heat streaks rise fast (`y*3 - t*5`).

It shoots up in about 70 ms (`easeOut(t/0.07, 3)`). Alpha is `smooth01(t/.03)`, faded over the last
70 % of its life, with a 61 Hz shimmer of 12 %.

## Vortex ribbon (twisted helix band)

- **Geometry.** A band follows a **conical helix**: radius `r0 → r1` and height `y0 → y1` change along
  it. Its width direction rolls round the path (`twist`), so it reads as a twisting 3D strip, not a
  flat ring. Width tapers with `sin(πu)^.45`.
- **Shader.** Streaks are stretched along the band: noise sampled at 26× along and 2× across, scrolling
  at 9 per second. Down the middle runs a continuous hot **spine**, `exp(-((v-.5)/.1)²)`, gold over
  crimson. The ends are ragged.
- **Spin recipe** (for a waist-height spin attack):
  - one thick loop (0.92 turns, w 0.3) spinning at 19 rad/s;
  - a thinner echo just inside it at 17 rad/s;
  - both on a slightly tilted ellipse (tilt 0.26, −0.08).
- **Extras.**
  - Embers thrown off the rim *tangentially*, like a grinding wheel.
  - Embers pulled in by a swirl attractor (swirl 11, pull 10).
  - Dark smoke rolled round the feet.
  - A crimson light circling at 40 rad/s.
  - **No floor ring.** The floor only takes the band's light.

## Mist ring (normal blending)

A floor annulus of void mist turns **against** the vortex (`uRot = rot*t`, with rot opposite in sign).
The band is `smoothstep(r0, r0+.2, r) * smoothstep(r1, r1-.3, r + noise)`. Its inner radius widens over
its life.
