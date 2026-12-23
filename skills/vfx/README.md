# Eclipse VFX skills

Real-time, studio-style VFX for a Three.js (WebGL 2) game, extracted from the Eclipse executioner
combat sandbox (`viewer/vfx-eclipse.js`, `viewer/play.js`). Everything is procedural: GLSL
`ShaderMaterial`s, procedural meshes and textures painted on canvases at load time. Nothing is
downloaded, and it runs on an iPhone 11 Pro Max class GPU.

Read `vfx-foundations` first: the other skills assume its layering, palette, noise texture and
game clock.

| Skill | Use it for |
|---|---|
| [vfx-foundations](vfx-foundations/SKILL.md) | The rules and plumbing every effect shares: 3-layer stack, palette, noise texture, game clock, lifecycle, selective bloom, phone budget |
| [slash-arc](slash-arc/SKILL.md) | Sword cuts: curved arc ribbons with a hot rim, a crimson body and a smoke shadow |
| [particles](particles/SKILL.md) | Velocity-stretched embers, lit smoke billows, flying rock chunks, levitating pebbles |
| [ground-impacts](ground-impacts/SKILL.md) | Shock rings, voronoi molten cracks, scorch, lava fissures, floor gashes |
| [fire-volumes](fire-volumes/SKILL.md) | Flame cards, fire pillars and walls, a needle light shaft, twisted vortex ribbons, mist rings |
| [eclipse-totality](eclipse-totality/SKILL.md) | A black-disc eclipse with a Fresnel limb and corona: compression, then detonation |
| [attached-fire](attached-fire/SKILL.md) | Fire that rides things: blade-edge flames, the cape-hem darkness flame, burning residue on hit targets, footprints |
| [hit-feel-post](hit-feel-post/SKILL.md) | Hitstop, shake, lens punch, camera kick, victim shudder, haptics; impact frames, chromatic split, shockwave refraction, speed lines |
| [vfx-review-loop](vfx-review-loop/SKILL.md) | The working method: match a reference frame by frame, render headless, compare side by side, iterate |
