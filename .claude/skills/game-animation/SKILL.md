---
name: game-animation
description: Animate characters, monsters and bosses in this game - idle, walk, run, attacks, hit reactions, deaths, arrivals. Use when adding or fixing a clip or pose, when a move feels weightless, stiff or unfair, when feet slide, or when an attack has to match its damage window.
---

# Animation in this game

Two systems (see `game-rigging`): humanoids are posed by keyframes in JavaScript, creatures play clips baked by `tools/forge/motion.py`. In both, **the clip owns the timing**: the hit window, stride and leap are stored with it and the fight reads them from there. Never write the same number a second time in the fight code.

## Design the attack before the pose

| Phase | Length | What it must do |
|---|---|---|
| Anticipation | 0.35-0.6 s common enemy, 0.5-1.1 s heavy or boss | body goes **against** the strike; the silhouette changes enough to read at 10 m |
| Strike | 0.08-0.2 s | fastest part; the hit window opens as the limb passes the body and closes when it stops |
| Follow-through | 0.1-0.25 s | the mass overshoots, then settles |
| Recovery | 0.4-0.9 s | the player's turn; longer after stronger attacks |

- Turning towards the player stops about 0.2 s before the hit window (`track`). Otherwise the attack cannot be dodged.
- Two attacks that start alike are unfair. Give each its own first 0.2 s.
- The player's roll protects from 0.02 to 0.42 s, the short dodge only to 0.3 s. Windows longer than 0.35 s need another way out (walk aside, get behind).
- Area attacks show a ground mark (`tele` in `boss.js`) for at least 0.8 s, exactly as large as the damage.

## Make it heavy

1. **Hips first.** Move the hips, then the spine, then the arm or head, each 0.03-0.08 s later. Everything starting together looks like a puppet.
2. **Out slowly, in fast.** Ease `out` into the anticipation and hold it, `in` into the strike.
3. Before a step or leap the body goes down; on landing it goes lower than standing, then up.
4. The back foot pushes and the front foot catches. Key the feet in every attack that moves the body.
5. Tail, cloak, jaw and wings arrive last and overshoot.
6. Break the symmetry: head tilted, one shoulder lower, hands at different heights, idle movements with different phases.
7. Nothing alive stands still. Idle: breath of 2.5-4 s, a slow shift of weight, and a small head turn at another rhythm.

## Humanoids: `rig.js` and `anims.js`

`clip(base, keys, meta)`; a channel that a key leaves out keeps the previous key's value.

| Channel | Meaning |
|---|---|
| `hip` `hipR` | hip offset in metres; hip rotation (pitch, yaw, roll) |
| `sp` `hd` | spine and head rotation; the head already counters most of the spine's twist |
| `rh` `lh` | hand targets from the chest, in metres: right hand is -X, forward is +Z |
| `bd` `ax` | direction of the blade, and the axis it swings round |
| `fr` `fl` | foot: x, height, z, yaw, pitch |
| `ex` | left hand on the grip, wings open, whole-body flip |

`meta`: `hit: [from, to]`, `dmg`, `track`, `move: [[from, to, metres]]`, `cancel`, `poise`. Hands travel on an arc round the chest; add a key in the middle when an arc cuts through the body. Arms reach about 0.55 m: a target beyond that locks the elbow. Walking and running are not clips but `gait()`; feed it the real speed.

## Creatures: `motion.py`

One pose is a set of controls (`fw up pitch roll yaw spine neck head jaw tail fold flap …`, distances in body heights) plus paw positions held by IK. A new clip is one row in `CLIPS`: length, loop, function, timing. A new clip must be looked up by the same name in the actor.

- Walk: four beats, hind foot first (offsets 0, .25, .5, .75), feet on the ground 64% of the time. Gallop: hind pair, fore pair, two moments in the air.
- **Feet must not slide.** Ground speed = stride / length. The actor sets `timeScale = speed * length / stride`, so the clip fits any speed near its own. Do not play a walk at more than about 1.6 times its speed; change to the run.
- Loops: the last frame equals the first. `motion.py` samples it that way; keep every sine a whole number of turns.
- Quaternions of neighbouring keys must have the same sign, or a limb spins the long way round.
- Clips of `motion.py` stand on the ground.
- Wings stop where they would meet over the back (`ROOM`).

### A large beast: `wyrm.py`

Veyrath's clips come from `wyrm.py`: plain numpy, keyed controls, leg IK in three dimensions, about 25 seconds for all 27 clips (`--only bite,walk` for some).

- **Lag makes it alive.** Every joint along the neck, tail and wing reads the same control a little later than the one before it. One clock for all joints looks like a puppet.
- The body starts, the head arrives last; in a blow the paws take the weight first. Every attack has a wind-up the player can read, and a recovery he can use.
- The head holds its line in the world while the body rolls. In the game it also looks at the prey, within the reach of the neck.
- Fingers fold before the arm on the upstroke and open before the downstroke.
- Look at the speed of the fastest joint (printed per clip). Above about 40 rad/s something flips; it is seldom a fast move.
- Tail, wings and jaw must not go through the ground: test the lowest point of each pose, not only the paws.
- A turned body swings its tail the opposite way. Place the prey where the attack is chosen (behind him, for the tail) and measure the hit; it is easy to sweep the empty side.
- A flight path over ruins is tested against the colliders, both wing tips included, and the clearest of several is taken.

## In the actor

- Fade 0.1 s into attacks, 0.3 s between gaits. Longer fades eat the anticipation.
- Update order: position, `mixer.update` or `rig.apply`, corrections, `updateMatrixWorld`, and only then the hit test, because it reads the bones.
- Test hits along the moving segment (`segHitsPlayer`), not a circle round the enemy.
- A light hit flashes; a heavy hit or full poise staggers. A boss never flinches from light hits.
- Death needs a clip, a pause on the ground, and then the dissolve.

## Check it

1. Poses: `node tools/forge/forge.mjs <id> --from motion`, then `/tools/forge/viewer.html?model=/src/assets/<id>.glb&strip=walk,run,bite`. `check.py` measures how far planted feet slide.
2. In the game with the dev harness (`src/qa.js`): `manual()`, then `run(seconds)` and `shot()` stop the world at any instant. Look at the anticipation, the middle of the hit window and the recovery, from the player's camera.
3. For every attack, place the player inside its reach and measure: damage starts inside the hit window, once. Then place the player beside or behind it: no damage.
4. Let `bot()` fight it: every attack must occur, and the fight must be winnable. With `bot({ noDodge: true, noHeal: true })` it should be lost against a boss.
5. Say what you did not see. A picture shows a pose, not the movement.

For motion capture, control-rig baking or a loop check in Blender, open `blender-animation`. Mixamo files are licensed for use in the game but not for redistribution: keep them and `src/assets/moves.json` out of git.
