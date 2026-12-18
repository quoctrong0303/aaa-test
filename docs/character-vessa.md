# Vessa — the Starwyrm (player character)

Replaces the earlier "Rune Warden" brief. The user asked for a chibi, alien, female, dragon character.

## Role in the world
The rune spring under the Aldermere Baths was seeded by something that fell from the sky. Vessa is its
last living hatchling: half dragon, half not-from-here. The golems are built from the same rune metal
as her bracer and the shard in her tail, which is why they wake when she arrives and why she can bend
their elements.

## Principles the design follows

| Principle | Source | How it is applied |
|---|---|---|
| Chibi proportion | Super-deformed figure conventions (2–3.5 heads) | About 3 heads tall: the head carries the expression, short limbs keep poses readable at third-person distance |
| Baby-schema appeal | Lorenz, *Kindchenschema* | Large head and eyes, rounded cheeks, small nose: instantly likeable |
| Shape language | Bancroft, *Creating Characters with Personality* | **Circles** for the face and body (friendly), **triangles** for the horns, wing tips and tail spikes (dragon, danger). The mix says "cute, but don't touch" |
| Silhouette readability | "Read it in black" test | Horns, wings and tail give a unique outline from every angle. The tail breaks the leg line, so facing and turning read clearly |
| Alien cues | Defamiliarisation of familiar anatomy | Lavender-grey skin, bioluminescent freckles, slit pupils, fin ears. Human enough to emote, strange enough to feel alien |
| Value hierarchy 60 / 30 / 10 | Notan | 60 % dark slate/teal, 30 % rust and leather, 10 % cyan rune light plus gold eyes. The brightest values sit on the face and the casting arm |
| Palette from the environment | Gurney, *Color and Light* | Slate-teal jacket echoes the pool and concrete; rust scarf echoes the rusted window frames. The rune accent changes per element (fire #ff8a3a, storm #8fb8ff, void #c27bff, frost #9fe8ff) on the horn grooves, wing veins, bracer and tail shard |
| Costume follows function | Costume design practice | Cropped jacket: clears the wings. Satchel: holds the five Traces. Lantern charm: the diegetic flashlight. Brass toe caps: grip on wet tile |

## Body and motion
- Height about 1.15 m, mass about 30 kg. The game camera and capsule scale to her height.
- Light, bouncy gait: shorter stride, higher cadence. Froude scaling keeps the walk-to-run switch near Fr ≈ 0.5.
- Secondary motion, all on damped springs: the tail swings against the hips (counter-rotation), the
  scarf tail and hair lag, and the wings twitch open on jumps and landings.
- The sky-swift transformation now reads as her own wings unfolding.

## Pipeline
1. Turnaround concept sheet (front, three-quarter, side, back).
2. Front A-pose render on a plain background, then image-to-3D with PBR textures.
3. Auto-rig as a biped, then retarget idle, walk, run, jump and slash.
4. In game: third-person camera, an animation state machine, spell casts layered on the right arm,
   and the element colour on the rune channels.
