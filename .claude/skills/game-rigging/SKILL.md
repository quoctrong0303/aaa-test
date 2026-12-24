---
name: game-rigging
description: Build, fit or repair a skeleton and skin weights for a character or creature in this game. Use when adding a humanoid, a four-legged or winged monster, a new bone or a carried weapon, or when a joint collapses, cloth tears off, armour bends like rubber or a limb pulls the other side.
---

# Skeletons and skin in this game

There are two rigs. Choose first; everything else follows from it.

| | Humanoid | Creature |
|---|---|---|
| Runtime | `src/actors/rig.js` `Humanoid`: poses are solved by IK in the browser | `src/actors/beast.js` `ClipRig`: baked clips from the GLB |
| Skeleton made by | `tools/character/blender/rigging.py` | `tools/forge/rig.py` |
| Weights | analytic, from joint planes | heat diffusion on a welded copy |
| Animation | keyframes in JavaScript (`anims.js`), nothing in the GLB | `tools/forge/motion.py` (Veyrath: `wyrm.py`), exported in the GLB |
| Example | `sera_dress.py`, `azrael_armor.py` | `sculpt/veyrath.py` |

## Humanoid

**Bones, exact names:** `hips spine chest neck head`, and with suffix `L` or `R`: `upper fore hand thigh shin foot`. `loadModel` in `src/actors/hero.js` refuses a model that lacks one. Optional: `thumb1L`…`pinky3R`, `cape1-3`, `hair1-2`, `weaponL/R`. Any other bone is ignored, and triangles weighted to an ignored bone are dropped.

**Rest pose:** A-pose, feet on 0, facing -Y in Blender, which becomes +Z in the game. The character's own left is +X. `dressRig` turns the arms from this pose to the rig's, so the arms must hang clear of the body.

**Proportions come from the model.** `loadModel` measures the joints and returns `dims`; give them to `new Humanoid(dims, ...)`. A model on a rig with other dimensions has short arms or sunken feet.

**Weights:**
- Every layer of clothing uses `rigging.body_weights`, the same function as the skin below it. That is why layers do not poke through. Do not solve heat for clothes.
- Rigid things follow one bone: `rigging.rigid(n, 'head')` for masks and helmets, `'chest'` for a breastplate, `'hips'` for pouches and buckles. A plate that bends looks like rubber.
- An open coat or loincloth: `outfit.skirt_weights`. A hood: head fading to chest below the jaw. A shoulder plate: chest fading to `upper` towards its tip, never fully `upper`.
- A small part at a joint (elbow cop, knee plate) samples the weight of the joint's centre for all its points, so it moves as one piece.
- `rigging.limit` keeps four bones and normalises. Always last.

**One-sided design:** build the left half and mirror only what is symmetric (`both`). Mirroring swaps bones through `rigging.SWAP`; forgetting that ties the right plate to the left arm.

## Creature

**Joints are marks on the side view**, `[y, z]` in body heights, in the asset file under `joints` (`veyrath.json` is complete; `rig.py` lists what is missing). x is found from the mesh.

- The joint lies inside the flesh. The outline is the outside of the limb.
- Knee and elbow need a visible bend at rest. The IK takes its bending direction from it; a straight leg can fold either way.
- `hock` is the backward-pointing joint of the hind leg, not the knee.
- `jawhinge` sits below and behind the eye. Too far forward and the mouth opens like a drawer.
- Wings: `wingbase wingelbow wingwrist wingtip`, and name the bones of a wing skin in its part (`bones`), so it is shared between them by distance.
- A wing that must open and shut needs its fingers: `wing` in the asset file (`fingers`, `arm`, `parts`) gives `fa1L`…`fd2R` under `wing2`, and each strip of skin is shared between the two fingers it hangs from. One stiff sheet only flaps.
- A long neck or tail: `chains`, a list of points per chain (`neck` 5 points = 4 bones, `tail` 9 = 8). Two or three bones bend like a broken stick.

**Parts:** horns, claws and teeth are rigid and name their `bone`; without one they follow the skin at their foot. Heat runs on the body only.

**Heat fails silently** on open or doubled surfaces. `rig.py` prints `weighted_by_distance`: a few hundred loose points are normal, thousands mean the mesh is not one connected surface. Repair the mesh, not the weights.

## Test every rig before animating it

1. `check.py` (last stage of the forge): four bones, sums of 1, one skeleton.
2. Bend it and look. Creatures: `poses.py`. Humanoids: run the game and use the extremes that occur there: arms overhead, deep lunge, knocked down, running.
3. Look at the armpit, groin, elbow inside, back of the knee, jaw corner, wing root, and the edge of every plate.

| You see | Cause | Remedy |
|---|---|---|
| Elbow or knee pinched like a hose | blend too short, or the pivot at the surface | move the joint inside, widen the blend to about the limb's thickness |
| Skin of the other leg follows | weights crossed the middle | zero the other side beyond the centre line, as `rig.py` does |
| Armour bends | body weights on a plate | `rigid`, or sample one point |
| Cloth goes through the thigh | rigid to `hips` | `skirt_weights` |
| Long spikes from one vertex | unweighted vertex, or a bone the game ignores | check the sums and the bone names |
| Whole model twisted | rest pose or facing differs | fix the export; never patch it with a rotation in the game |

For Rigify, weight painting or another skeleton standard, open `blender-character-rigging`; for clothes over a changing body, `blender-clothing`.
