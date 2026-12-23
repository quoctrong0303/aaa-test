---
name: ground-impacts
description: Floor-impact VFX for Three.js - broken (never circular) shock fronts, voronoi molten-crack networks with per-angle reach and blackbody cooling, scorch decals, jagged lava fissures drawn in 120 ms, and tapered floor gashes. Use for slams, landings and detonations.
---

# Ground impacts

All of these are horizontal `PlaneGeometry` quads at y = 0.006–0.032, with a stable `renderOrder`
(scorch 2, cracks 3, rings 4). `p = vUv*2-1` gives polar coordinates `r` and `a`.

## Rule: force reads through cracks, columns and debris, not neon circles

A real detonation does not draw a clean compass circle. Where you use a ring at all, break its radius
with angular noise and keep it short (≤ 0.6 s). The slam in the reference uses **no** flat ring at all:
it uses cracks, a fire column and lifted stones.

## Shock front (`groundRing`)

```glsl
float an = fbm(vec2(a*2.5+uSeed, uSeed)), n = fbm2(vec2(a*7.+uSeed, r*8.-uTime*2.));
float R = uR*(0.9+0.2*an); float d = (R - r)/uW; if (d < -.2 || d > 1.) discard;
float front = exp(-max(d,0.)*8.) * smoothstep(-.2,0.,d) * smoothstep(.25,.6, n + an*.4);   // a broken hot leading edge
float wake  = smoothstep(1.,.1,d) * smoothstep(.3,.8,n);                               // a darker smouldering wake inside
```

The radius follows `easeOut(k, 3)`, and alpha follows `(1-k)^1.5`.

## Molten cracks (voronoi network + fault lines)

The network is built from:

- **Cells.** A voronoi **edge distance** `sqrt(m2) - sqrt(m1)`, sampled at `p*6` and domain-warped by
  fbm.
- **Fault lines.** Long faults from `abs(sin(a*6 + warp))`, thinning with radius.
- **Per-angle reach.** `reach = .35 + .65*smoothstep(.25,.75, fbm2(a*1.4))`. Fingers of lava run out
  along the joints, asymmetric and with no circular border.
- **Width.** Fissures open and pinch along their length: `thick = .045 + .07*fbm2(...)*(1 - .6r)`.
- **Growth.** They grow out from the impact: `front = smoothstep(uReveal, uReveal-.15, r + warp*.2)`,
  with `uReveal = 1.3*easeOut(t/0.26, 2)`.

Colour is **lava, not light**. Heat falls with radius and with time (`uCool = ((t-hold)/dur)^0.8`):

- the hot heart is gold, with a touch of white above 0.92;
- the body is orange;
- the cooling margins are crimson;
- a faint red **halo** bleeds onto the stone beside the cut (`glow*(1-crack)`).

A `hold` keeps it fresh longer on a perfect cast.

## Scorch (normal blending)

Put a void-coloured blot under the cracks, at alpha ≤ 0.75, with a noisy reach. It grows with the same
`uReveal`, and darkens the stone so the cracks pop.

## Lava fissure (one main cut toward the viewer)

- **Shape.** A plane `L × W`, drawn from x = 0 over ~0.12 s (`uDraw = easeOut(t/0.12, 2)`).
  - The centre line is jagged, from two noise octaves: `(fbm(x*7)-.5)*.9 + (fbm2(x*23)-.5)*.35`.
  - The width pinches and opens, from `.16 + .22*fbm(x*5)`, times a taper `sin(πx)^.5`.
  - It has a molten core, crimson margins and a dark lip.
- **Fade.** It cools over 1.6 s, `((1-(t-.3)/1.7)^1.3)`, with a 37 Hz flicker of 8 %.
- **Aim.** Run it about 16° off the camera axis, and start it a hand's width to the side of the
  planted blade, so the kneeling body does not hide it.
- **Dark layer.** Put a wider normal-blended **gash** under it (void blending into blood, alpha 0.85)
  that outlives the glow. It reads as a cut in the floor, not a laser line.

## Totality blades (a star of cuts)

- **Count and spacing.** n = 12 tapered blades (`pow(sin(πx), .55)` half-width). Each one passes near
  the centre at a fresh angle (`k/n * π ± 0.1`). They are staggered by 24 ms, and each is drawn end to
  end in 70 ms.
- **Colour.** A white-orange core, crimson flanks and a gold tip.
- **Underlay.** Each sits on its own gash.
- **Vertical copies.** Every 6th blade also gets an upright copy, so the slash reads from a low camera.
- **Embers.** Each throws embers sideways and up along its length.
