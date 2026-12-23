---
name: vfx-review-loop
description: The working method behind the Eclipse VFX - break a reference video into key frames with ffmpeg, render the game headless (Playwright + SwiftShader) at matching timestamps through a REC hook, build side-by-side comparison sheets with PIL, critique by named VFX principles, fix, re-render, and keep a regression test. Use when matching VFX or animation to a concept or reference.
---

# VFX review loop

Never judge VFX from code or from gut feeling. Render it, compare it to the reference, name what is
wrong, fix it, and render again.

## 1. Reference key frames

```bash
ffmpeg -loglevel error -ss 7.4 -i reference.mp4 -frames:v 1 vid/k_7.4.png   # one per beat: windup, contact, hold, decay
```

Write down for each skill when its windup, contact, hold and decay happen in the reference, and map
those times onto the game's phase times.

## 2. A deterministic REC hook in the page

With `?rec`, the page exposes `window.__play`:

- `frame(dt)`, which steps the game manually;
- `start()`, `cur` (the current skill and its time), `rig`, `dummies`, `camera`;
- `cam = [yaw, pitch, dist]`, `slow`.

Audio is disabled in REC mode.

The headless driver:

- launches `chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })`;
- routes CDN imports to the local `node_modules`;
- steps a fixed `1/60`, and screenshots at chosen skill times from a chosen camera.

This gives the same frames every run, so a change is the only difference between two renders.

## 3. Side-by-side sheets

```python
from PIL import Image
o = Image.new('RGB', (1280, 360 * len(pairs)))
for k, (ref, game) in enumerate(pairs):
    o.paste(Image.open(ref).convert('RGB').resize((640, 360)), (0, k * 360))
    o.paste(Image.open(game).convert('RGB').resize((640, 360)), (640, k * 360))
o.save('compare.jpg', quality=85)
```

Put the reference on the left and the game on the right, one row per beat. Send the sheet to the user
often: they judge by eye.

## 4. Critique checklist (name the principle, not "looks off")

- **Silhouette.** Does the effect have the reference's shape at a glance, thick or thin, tapered or
  blunt?
- **Value hierarchy.** Only the leading edge is white-hot. Is the body darker? Is there a dark layer
  behind it?
- **Timing.** Fast in, held, slow out. Does the contact frame line up with the body's motion and the
  hitstop?
- **Physics.** Gravity on debris, drag on smoke, buoyancy on flame, cooling colour order, lean against
  the wind.
- **Edges.** No clean circles, square ends or flat decals seen edge-on. Can you see it from the gameplay
  camera, not just the hero camera?
- **Bloom.** Glow only where it is HDR. Too much is a defect.
- **Readability.** Does the character stay crisp? Does the effect hide the action?

Bone and value checks are numeric. Print bone world positions and HDR levels at a time `t`, instead
of eyeballing them.

## 5. Video for review

1. Capture frames at 30 fps: two steps of 1/60 per frame. For slow motion, also capture at ½ speed.
2. Assemble them:

   ```bash
   ffmpeg -framerate 30 -i vrec/%04d.jpg -c:v libx264 -pix_fmt yuv420p -crf 18 a.mp4
   ```

3. Concatenate the normal and slow clips with `drawtext` labels.
4. Make a contact sheet with `fps=1.2,scale=320:-1,tile=4x4` to check the whole clip in one image.

## 6. Regression

Keep a headless combo test that plays the full chain and asserts it ends on the expected frame
(`ended 185`). Run it after every VFX or animation change, before committing.

## Caveats to state honestly

- SwiftShader is CPU rendering. It is correct, but says nothing about real GPU frame times. Say so
  when you report results.
- Generated reference videos can contain impossible anatomy. Match the *read* of the shot, not its
  glitches.
