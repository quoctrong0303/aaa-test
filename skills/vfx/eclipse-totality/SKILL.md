---
name: eclipse-totality
description: A total-solar-eclipse finisher VFX in Three.js - an opaque black void sphere, an additive Fresnel limb shell, a camera-facing corona (thin white limb, gold inner glow, exponential orange halo, faint swirl streamers), a floor bounce light, a compression phase with inward-spiralling embers and smoke, then a held detonation, implosion, soot skirt, cracks, a main fissure and totality blades.
---

# Eclipse / totality finisher

Model it on **photographed totality**:

- the moon is a true black disc;
- a thin white-gold limb sits on its edge;
- a gold inner glow surrounds it;
- an orange halo falls off exponentially;
- faint streamers swirl round it.

There are **no flame tongues**.

## Pieces

| Piece | Material | What it does |
|---|---|---|
| Void sphere | opaque, `#020102`, `FrontSide`, `transparent: false`, renderOrder 1 | swallows the character, so from any angle it reads as the moon's silhouette |
| Limb shell | additive, sphere ×1.03, Fresnel `f = 1-|N·V|`, `rim = f^4.5 * (.6+.9n)` | burns only at the limb, crimson → orange → gold at `f^6` |
| Corona | additive camera-facing quad (`quaternion.copy(cam.quaternion)`) | `limb = e^{-55|d|}` (white, ×2.6), `inner = e^{-16d}` (gold), `halo = e^{-(9-3·burst)d}` (gold → orange), swirl streaks ×0.25 |
| Floor bounce | additive ellipse on the floor in front of the disc | the corona's light continues onto the stone instead of stopping at the floor line |

Where the disc meets the floor, add a soft-particle fade: `smoothstep(0., .32, vW.y)`. The corona then
sinks into the stone instead of being cut by a straight depth line.

Placement: keep the disc **behind** the character as seen from the camera, offset along the camera's
back vector by `0.32 + r*0.95`. Lift it so it rests on the floor.

## Phase 1: compression (≈ 0.25 s)

1. The radius grows with `easeOut(t/dur, 2)`. The shell alpha ramps up over the first 60 %, and the
   corona alpha over the whole phase.
2. Embers spawn on a sphere 1.8–2.6 r away and are **pulled in** (swirl 3, pull 6), so it "drinks the
   light". Dark smoke rolls round its foot.
3. A gold light ramps up slowly, with attack at 80 % of the duration.
4. Gameplay side (`hit-feel-post`):
   - the ambient light dims by about 50 %;
   - the camera FOV zooms in slightly;
   - the camera pulls back and down so the whole disc stands in frame.
5. While visible, the limb throws sparks **tangentially**, so they curl round the disc.

## Phase 2: detonation

1. **Hold the disc 1.3 s** while the fissure runs out (the held frame), then implode over 0.3 s. The
   burst reads through the corona alone: its halo widens with `uBurst`, and the shell rim is set to 0.
2. **Ground blast.** It is not neon circles. Throw a **skirt of soot and dust** outward along the
   ground: 44–56 puffs at 2.4–3.6 m/s, hard-braked by drag 3.2. Add one broad, broken heat front that
   fades within 0.6 s.
3. **Under the impact.** Lay molten cracks and the main lava fissure toward the camera, with a short
   light shaft on the blade.
4. **Embers.** 150 of them in a hemisphere at 2–6.5 m/s. Add a void smoke ring and 9 rocks.
5. **On totality** (full marks or a perfect chain), add 12 totality blades in a star.
6. **Post.** Use the screen flash, two shockwave refraction rings, a chromatic split and the two-tone
   impact frame (see `hit-feel-post`).
