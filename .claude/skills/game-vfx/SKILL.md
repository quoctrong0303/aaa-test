---
name: game-vfx
description: Design, review and improve real-time effects in this Three.js game - fire, smoke, slashes, impacts, telegraphs, explosions, auras. Use when an effect looks weak, flat, cluttered or hard to read, when adding a skill or boss attack, or when asked to judge the game's VFX.
---

# Effects in this game

For fire and smoke technique read `fire-smoke-skill-vfx`; for judging a whole skill, body included, read `game-dev-combat-skill-polish`. This file says how to look at an effect here and what the project already has.

## 1. Film it before you judge it

An effect is timing. A single screenshot shows none of it. With `?q=high` and the test harness (`src/qa.js`):

```js
await toBoss(); G.boss.pos.set(0, 0, -100); G.boss.cool = 999; G.player.pos.set(0, 0, -80);
film(0, () => G.vfx.explode(new G.player.pos.constructor(0, .3, -40), 2.2, [1, .42, .12]), [.03, .1, .25, .55, 1.1], [0, 1.2, -40], [6, 2.4, -31]);
film(); // puts the game back
```

Two rows per call are enough on a slow machine. Film the real attack (`clk(0)`, `tap('KeyQ')`, `G.boss.pillar(...)`) as well as the bare recipe, because light, camera and body change how it reads.

## 2. Ask in this order

1. **Whose is it, and does it hurt me?** Colour and shape must answer before beauty counts. Danger gets the most saturated colour and the hardest edge; the player's own effects step back from it.
2. **Three beats.** Anticipation (something gathers, light sinks), impact (one or two frames, the largest and brightest), dissipation (long, dark, slow). Most weak effects have only the middle beat.
3. **One main shape.** Name it in a word: spear, crescent, crown, column. Everything else stays smaller and dimmer.
4. **Values.** Squint or drop the saturation. A small white-hot core, a mid body, a dark mass around it. Without the dark mass, bright fire has nothing to stand on.
5. **What does it leave?** Smoke, a scorched mark, falling ash, a cooling glow. The world must have changed for a moment.
6. **Does it hide the body?** The attacker's pose and the target's reaction must stay visible.

## 3. What the project has

| File | Holds |
|---|---|
| `src/gfx/vfx.js` | pooled shapes `fx(name, pos, {...})`, GPU particles `add` and `smoke`, recipes `burst dust impact edge explode plume` |
| `src/gfx/godfire.js`, `eclipse.js` | flames, pyre, blast, telegraph, gash, orb |
| `src/gfx/slash.js`, `strike.js` | blade trails, cuts, afterimages, burning wounds, cremation |
| `src/gfx/debris.js` | stones that fall, bounce and split |
| `src/gfx/post.js` | bloom, four pressure waves, radial blur, impact frame |

Colour tells whose it is: the knight is crimson with a rose-white edge, the god is gold. `Trail` takes `edge`, `body` and `hot`;
the flying crescent picks by its green value. `vfx.column()` is smoke lit from the fire below, `post.heat()` is hot air
(pillars and flames call it by themselves), smoke fades into the ground through the floor height `dust()` passes along,
and `settings.calm` softens flashes and turns the ink frames off. A new full-screen flash must respect it.

Reuse these before writing a new shader. Counts scale with `q.fx`; test `?q=low` too.

## 4. Traps

- **Additive only.** Light without a dark layer vanishes against the sky and burns white in a crowd. Draw flame and soot premultiplied in one pass (`PRE`).
- **Smoke as dark as the floor is no smoke.** Light its rim from the fire that made it.
- **A trail that closes into a ring reads as a portal,** not as a cut. Keep the visible arc under about 200 degrees and taper both ends.
- **Even spacing, even sizes, even timing** look like a machine. Two or three sizes, clumps and gaps.
- **A clean cell pattern on the ground reads as tiles.** Break cracks up, let them start at the point of impact and thin outwards.
- **Billboards cut the floor in a hard line.** Fade them near the ground.
- **Full-screen flashes** need their own switch and at most three a second.
- **Do not measure speed on a software renderer.** Compare with and without the effect in alternation, and say on which machine.
