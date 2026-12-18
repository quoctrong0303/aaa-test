# The Rune Warden — character design

## Role in the world
The Aldermere Baths were built over an old rune spring. The stone-and-iron golems were its
guardians; left without a keeper they went feral. The Warden is the last keeper of the spring:
he wears the same rune metal as the golems (one design family), but tamed into a gauntlet he
controls. That gives the player a visual reason to fight them and to cast elemental magic.

## Principles the design follows

| Principle | Source | How it is applied |
|---|---|---|
| Silhouette readability | Blizzard / Riot character art practice, "read it in black" test | Asymmetry that reads from every angle: half-cape and pauldron on the **left**, glowing gauntlet on the **right**; four coat tails break the leg line; blade across the back of the belt |
| Shape language | Bancroft, *Creating Characters with Personality* | Dominant **rectangle / inverted trapezoid** (stable, protective: broad shoulders, straight coat), secondary **triangles** (coat tails, pauldron edge, hood point: capable, dangerous), **circles** used only on the rune disc (magic = the one soft, glowing shape) |
| Heroic proportion | Loomis, *Figure Drawing for All It's Worth* | 7.5 heads tall (grounded hero, not 8-head idealised); shoulders ≈ 2.3 head widths; legs ≈ 4 heads; hands and boots slightly enlarged (+5 %) for readability in third person |
| Value hierarchy 60 / 30 / 10 | Notan; interior-design 60-30-10 rule | 60 % dark slate coat, 30 % mid warm leather and rust wool, 10 % brightest: cyan rune light + worn steel edges. The brightest value sits on the casting arm, so the eye goes where the gameplay is |
| Palette from the environment | Colour harmony with the set (Gurney, *Color and Light*) | Slate-teal coat (#2b3a3f) sits in the concrete/pool-water key; rust-ochre hood (#8a5a2b) echoes the rusted steel window frames; leather (#4a3324–#6b4a32); rune accent switches per element (fire #ff8a3a, storm #8fb8ff, void #c27bff, frost #9fe8ff) |
| Costume follows function | "Every piece answers why" (costume design practice) | Waxed canvas: weather and splash proof (pool hall). Split tails: stride and climbing rubble. Knee guards: kneeling on broken tile. Hobnail boots: grip on wet tile. Chest lamp: the in-game flashlight (F) is diegetic. Satchel: where the five Traces go. Gauntlet: insulation and channel for the rune current |
| Wear tells a story | Environmental storytelling | Pale seams and dried tide marks at the coat hem (he has waded the pool), mud on the boot toes, bright edges on the pauldron where it is touched, a scar over the left eye |

## Body and motion
- Height 1.85 m, mass ≈ 82 kg (+ 9 kg of gear): heavy, planted movement, matching the player
  capsule (radius 0.32 m, height 1.72 m to the eyes' plane + head).
- Walk 1.4 m/s, run 4.2 m/s, sprint 6.0 m/s (Froude number v²/gL ≈ 0.2 / 1.8 / 3.7 with
  leg length L ≈ 1.0 m, so walk → run transition sits near Fr ≈ 0.5, as in human gait).
- Coat tails and hood lag the body with a damped spring (secondary motion), never stiff.

## Pipeline
1. Turnaround concept sheet (front, three-quarter, side, back).
2. Front A-pose render on a plain background → image-to-3D (PBR textures).
3. Auto-rig as a biped (Mixamo bone names) → retargeted idle / walk / run / jump / slash.
4. In game: third-person camera, animation state machine driven by the player controller,
   spell casts layered on the right arm, element colour on the gauntlet.
