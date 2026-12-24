# Asset forge

Turns one approved concept sheet into a checked, rigged, animated GLB for the game. Development only: `npm run build` leaves it out.

```
sheet -> cut -> mesh -> marks -> refine -> review -> rig -> motion -> check
                                   ^---------|  corrections, until the score passes or no automatic remedy is left
```

| Stage | What it does | File |
|---|---|---|
| sheet | Paints a side/front/back sheet from the brief and the shared art direction (Gemini, about $0.05). An existing sheet is never painted over | `art-direction.mjs` |
| cut | One clean cut-out per view | `cutout.py` |
| mesh | Image to 3D in the cloud, or your own GLB, or a Blender script | `mesh.mjs` |
| marks | A vision model finds the same body points on the sheet and on the mesh | `landmarks.mjs` |
| refine | Bends the mesh to the points, applies the asset's corrections, adds hard parts, repaints from the sheet, makes PBR maps | `refine.py`, `attach.py` |
| review | Renders six angles, measures the outlines, and a vision model scores them against the sheet | `views.py`, `critic.mjs` |
| rig, motion | Skeleton, heat-diffused weights, procedural clips | `rig.py`, `motion.py`, or `wyrm.py` for an asset with `"motion": "wyrm.py"`; humanoids: `../character/blender/hybrid.py` |
| check | Budget, skin, clips, scale, foot sliding, read from the exported file | `check.py` |

## Run

```
node tools/forge/forge.mjs --services                      which services are ready, with price and licence
node tools/forge/forge.mjs pyrehound                       everything, from the cache where nothing changed
node tools/forge/forge.mjs pyrehound --until review        stop early
node tools/forge/forge.mjs pyrehound --from mesh --provider tripo
node tools/forge/forge.mjs pyrehound --final               larger renders for the last review
node tools/forge/forge.mjs pyrehound --accept "reason"     a person overrules a failed score; the reason is kept
```

Exit code 0: finished. 1: a stage failed. 2: the critic rejected the asset; its list is in `studio-data/forge/<id>/review.json`.
Working files are in `studio-data/forge/<id>/`, outside git. Copy the finished `<id>.glb` to `src/assets/` to ship it.
To watch the clips: `npm run dev`, then `/tools/forge/viewer.html?model=/src/assets/pyrehound.glb&strip=walk,run,bite`.

You need Blender 5.x (`BLENDER_PATH` if it is not found) and, for marks and review, the signed-in Claude Code CLI (`claude auth login`).
Keys go in `.env.local`; see `.env.example`.

## A new asset

Add `assets/<id>.json`: `kind` (`humanoid` or `creature`), `rig` (`quadruped` or `winged`; creatures only), `height` in metres, `brief`, `views` (boxes on the sheet, as fractions). Then, as the review asks for it:

- `refine`: paint strength, glow, roughness and so on. The review loop also moves these itself.
- `sculpt`: scale or move one area. `tuck`: fold an area away into the body. `cut`: part what the generator fused.
- `attach`: exact hard parts (horn, ear, spines, claws, collar, sun) placed by coordinates read off the sheet. Generators blur these.
- `mesh`: `provider`, `seed`, or `{"provider": "file", "path": "my.glb"}`.

## Scoring

Silhouette 20, proportions and anatomy 20, likeness 20, face 15, materials 10, details 10, style 5. The pass mark is 80, **and** no category may be under 65 and no defect may be critical, so a good average cannot hide a broken face.

## Image to 3D services

| Provider | Views | Cost per model | Licence of the result | State here |
|---|---|---|---|---|
| `trellis` (default) | several | free, about one a day without a token | MIT model | used for the Pyrehound |
| `trellis2` | 1 | free allowance of a Hugging Face PRO account | MIT model | connected; refused without PRO |
| `tripo` | 1 to 4 | about ¥2.80 (listed price, API v3) | paid users own the output | written from the documentation, not run: no key |
| `meshy` | 1 to 4 | 30 credits, needs a Pro plan | per plan | written from the documentation, not run: no key |
| `blender` | the sheet | free | yours | a script in `sculpt/`; used for Veyrath |
| `file` | - | - | yours | used for tests |

Hunyuan3D was left out because its community licence excludes the EU, the UK and South Korea.
A generator gives shape and colour, not a usable skeleton, metal, or exact horns; the later stages exist for that.

## Modelling in code

When no generator is available, or the horns and wings must be exact, a creature is built by a script: `"mesh": {"provider": "blender", "script": "tools/forge/sculpt/<id>.py"}`. The marks stage is skipped, because the script already knows where everything is. The method is in `.claude/skills/creature-modeling/SKILL.md`.

| File | Use |
|---|---|
| `grid.py` | enlarges part of a sheet with a ruler in body heights |
| `sculpt/kit.py` | shapes: lofts, muscle masses, spikes, thin skins, and the writer |
| `sculpt/veyrath.py` | the worked example |
| `compare.py` | sheet, model and outlines side by side in about 10 seconds; `--close`, `--look clay` or `paint` |
| `poses.py` | contact sheet of poses from a finished GLB, to look at the skin while it bends |

## Requirements for rigging

- Humanoid: one standing figure, arms clear of the body (A-pose or T-pose), facing forward. The importer measures the joints and stops with a reason if it cannot. 17 bones; idle, walk, run, guard. No fingers and no face.
- Creature: four legs on the ground, clear of each other; side view on the sheet. 27 bones (53 for Veyrath, with neck, tail and wing fingers), at most 4 per vertex. Longer necks and tails are `chains`, wing fingers are `wing` in the asset file.
- Attack windows, stride and leaps are written into the GLB (`asset.extras.clips`); the game reads them from there, so rebuilt clips stay fair.

## Results so far (23 December 2026)

| Asset | Kind | Mesh from | Reviews | Export check | State |
|---|---|---|---|---|---|
| Pyrehound | large monster | TRELLIS, 3 views | 67.9, 68.7, 69.2, 74.6, 73.2, 75.0, 72.9 | all 18 rules pass | not approved (pass mark 80); in the game only with `?beasts=on` |
| Sera | humanoid | Blender script | 69.1, 73.8, 74.7, 73.0 | all 14 rules pass | not approved by the critic; the improved model replaces the older one in the game |
| Veyrath | dragon boss | Blender script | 74.1, 72.0, 75.2, 76.1 | all 18 rules pass; 27 clips looked at in the viewer and in the game | not approved (pass mark 80); in the game as a trial boss (`src/actors/wyrm.js`) |

What the numbers say: the first corrections gained about 6 points each, then the scores moved within about 2 points either way. The critic also began to contradict itself (the same collar was "mustard" and then "olive"), so further rounds on the same mesh measure noise. The next real gain needs a better mesh (`tripo` or `trellis2`), and for Sera modelled hair and boots.

Veyrath was modelled in code and is the best score so far, but it stopped at 76: two rounds in a row gained about 1 point. What is left is the chest furnace (the sheet has a wide cracked shield, the model a narrower glowing gap), soft muscles and scales on the legs, and the broken horns' texture. The sheet curls the tail to opposite sides in its front and back views, so one of the two never matches.

Not tested: the Tripo and Meshy adapters, and a humanoid mesh from image to 3D (the humanoid importer was tested with Sera's finished mesh). Generated humanoids get 17 bones, no fingers.

## What was wrong with the old pipeline

- One parametric humanoid (`tools/character/blender/build.py`) was the only modeller. It has no concept of a creature, so every monster in the game was a humanoid built from simple shapes.
- The concept image was shown to a language model, which returned numbers for that one body. Nothing transferred shape or paint from the picture.
- An `external` and a `hybrid` engine could take a finished GLB, but no image-to-3D service was connected to them.
- The studio's critic had never been run, and it scored an average, so one good category could hide a bad face.
- Animation was made for the humanoid skeleton only.

## Skills

`.claude/skills/` holds the method in a form Claude Code loads by itself: `creature-modeling` for the model, `game-rigging` for the skeleton, `game-animation` for the clips. Its [README](../../.claude/skills/README.md) lists the general Blender skills beside them and their source.
