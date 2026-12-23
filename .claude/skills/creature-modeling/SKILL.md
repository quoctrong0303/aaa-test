---
name: creature-modeling
description: Model a monster, dragon, beast or boss for this game in Blender Python from a concept sheet, or fix one that looks wrong. Use when image-to-3D is unavailable or too soft, when a creature needs exact horns, wings, claws or scales, or when a model has to match its drawing.
---

# Modelling a creature in code

The method that works here: **measure the drawing, build it in the drawing's own coordinates, then let the drawing paint it.** Guessing sizes by eye and correcting by taste is what made the old models look like primitives.

Everything lives in `tools/forge`. Read `tools/forge/sculpt/veyrath.py` as the worked example and `sculpt/kit.py` for the shapes.

## Order of work

1. **Sheet.** Orthographic left, front and back views of one figure on plain grey, all at the same height (`forge.mjs <id> --until cut` paints one from the brief). Look at it before going on: a sheet whose views disagree cannot be matched.
2. **Measure.** Cut the sheet into enlarged parts with a ruler on them:
   ```
   blender -b --factory-startup -P tools/forge/grid.py -- --src sheet.jpg --out head.png --mid 622 --ground 1152 --tall 836 --of 2576 --box=-0.66,0.6,-0.3,1.01 --step 0.02
   ```
   Units are body heights. Do the head, body, wings and hind legs from the side, and the head, body and wings from the front. Read y and z from the side view and x from the front view **at the same z**. When both views show one joint, its two z values must agree within 0.02; if not, the wrong joint was read.
3. **Big forms.** One signed distance field: `Loft.pair` for neck, trunk, tail and skull (give both outlines and the half width), `Loft` for limbs, `egg` for muscle masses, joined with `smin`. No detail yet.
4. **Compare, every time.** `compare.py` puts sheet, model and laid-over outlines side by side in about 10 seconds. Red is missing, blue is too much. Fix the numbers of the part that is off. Do not start details while a big form is red or blue.
5. **Hard parts.** Horns, claws, teeth, spines, straps and plates are separate closed shells (`spike`, `sheet`, a swept strap laid on the skin). Name the bone each one follows.
6. **Paint.** `paint()` in the sculpt script colours what the sheet cannot show, in colours picked from the sheet. `refine.py` then projects the sheet over it. Give eyes and teeth `keep`, or the projection paints over them.
7. **Review** with the critic, fix the worst one to three things, repeat. Then rig, motion, check.

## Rules learned the hard way

- **Edit the script; never rewrite it.** One changed number per defect keeps everything else as good as it was.
- **Stop after two rounds that gain less than 2 points.** The critic is only accurate to about 2, and later rounds trade one fault for another.
- **A drawn outline is the outside of a bone**, not its centre. Move the centre line inwards by the radius.
- Bones of fingers and wings are straight between knuckles; use `poly`, not a flowing spline.
- Ask the mesh (`BVHTree`) or a small `Baked` box for points on the skin. Marching the whole field for single points takes minutes.
- Many sheets draw the far legs and the far wing shifted. That red area is perspective, not an error; judge the near side.
- Work at `--grid 0.006 --skin 26000 --tex 1024`; use the defaults only for the version that goes on.
- Look at the head from the front and the side at close range before every review. The face decides whether the creature looks alive: brow over the eye, small slanted ember eyes, uneven teeth, a clear cheek and jaw corner.
- Look at the colour map alone (`compare.py --look paint`) once. Shells turned inside out show there at once: they carry the paint of the other side.
- Render the wings and jaw in motion from the front (`poses.py`). Wings that look right from the side can cross over the back.
- A review costs 3 to 6 minutes. Correct everything you agree with first, and check each remark against the sheet: the critic mixes up the creature's left and right and invents percentages.
- Ground all four feet even if the sheet draws the hind feet higher.

## Which other skill to open

`blender-asset-qa` for holes, flipped or doubled faces; `game-rigging` for the skeleton and collapsing joints; `game-animation` for its clips; `blender-export-pipelines` for a re-import check; `blender-sculpting` for the order of forms; `blender-beauty` for presentation renders.

## Be honest about the result

Report the critic's score, every category, and what was not checked. Never call a model finished because it passed its own outline: look at the renders.
