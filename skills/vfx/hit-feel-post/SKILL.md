---
name: hit-feel-post
description: Combat game-feel and impact post-processing for Three.js - hitstop on the game clock, decaying noise shake, a spring lens punch scaled by sqrt(intensity), a positional camera kick along the blow, a victim shudder during the freeze, haptics (gamepad dual-rumble / Android vibrate), and linear-HDR grade passes - radial chromatic split, two shockwave refraction rings, a detonation flash, anime speed lines, a two-tone impact frame and an ambient dim.
---

# Hit feel + impact post

## One clock

Keep two clocks:

- `rdt`: real time, used by the camera and springs;
- `dt`: the game clock, `rdt * timeScale`.

**Hitstop** sets `freeze = max(freeze, ms/1000)`. While it lasts, `dt = 0`, but the freeze itself
counts down on `rdt*ts`, so slow motion lengthens it too. Every shader, particle and light runs on the
game clock, so a hitstop truly freezes the fire mid-lick.

## The feedback record (per skill, in config)

```json
"feedback": { "hitstop_ms": 70, "camera_shake_intensity": 0.55, "camera_shake_duration_sec": 0.3 }
```

The Eclipse `camera_shake_intensity` values are 0.18 / 0.15 / 0.55 / 0.85 for skills 1–4.

```js
function feel(fb) {
  freeze = Math.max(freeze, fb.hitstop_ms / 1000);
  fovPunch.v -= 108 * Math.sqrt(Math.min(1, fb.camera_shake_intensity));   // ~1.9 deg light cut, ~4 deg finisher
  haptic(fb.hitstop_ms + 90 * fb.camera_shake_intensity, Math.min(1, fb.camera_shake_intensity * 1.4));
  if (fb.camera_shake_intensity >= shake.amp * (1 - shake.t / shake.dur)) Object.assign(shake, { amp: fb.camera_shake_intensity, dur: fb.camera_shake_duration_sec, t: 0 });
}
```

Replace the shake only when the new one is stronger than what remains. A light hit never cuts short a
heavy one.

## Shake

Shake runs on the game clock with smooth noise (not `Math.random`), and decays quadratically:

```js
k = amp * max(0, 1 - t/dur)^2;  T = simT*26 + seed;
cam.position += (nz(T)*0.05k, nz(T+31)*0.042k, 0) in camera space;  cam.rotateZ(nz(T+77)*0.028k);
```

## Springs in real time

These run in **real** time, so they still move during the freeze:

```js
fovPunch.v += (-320*x - 26*v)*h; x += v*h;                         // the lens punches in, overshoots a little, settles
camKick.v += -260*x*h; camKick.v *= exp(-22h); camKick.x += v*h;   // a few cm along the blow, springs back
camera.fov = smoothedFov + fovPunch.x;                            // apply after any FOV smoothing, or it is filtered away
```

On each hit:

```js
camKick.v += hitDir * (0.55 + push*0.5)
```

## Victim shudder

While the clock is frozen, the struck body shudders **along the blow** at about 22 Hz. The eye reads
the weight from this.

```js
t.shk = min(1.6, t.shk + 0.6 + push*0.6);   // on hit
a = shk * (freeze > 0 ? 0.03 : 0.012) * sin(realT*138); g.position += dir*a;
shk -= rdt * (freeze > 0 ? 2 : 7);
```

## Haptics

- If a gamepad is connected, use its dual motor:

  ```js
  vibrationActuator.playEffect('dual-rumble', {duration, strongMagnitude, weakMagnitude})
  ```

- Otherwise, on a touch device, use `navigator.vibrate(ms*0.6)`. This works on Android only; iOS
  Safari has none.

## Grade pass (linear HDR, before OutputPass/ACES)

| Uniform | Effect |
|---|---|
| `uAb` | radial chromatic split: R at `uv+c*uAb*.012`, B at `uv-c*uAb*.012` |
| `uW0`, `uW1` | two shockwave rings `(center.xy, radius, strength)`; a Gaussian band in radius pushes pixels outward, `uv -= dir*exp(-((r-R)/.018)²)*w*.035`, aspect-corrected |
| `uFlash` | the detonation flash `(1,.82,.55)*exp(-d*38)*1.3`, centred, HDR |
| `uSpeed` | anime speed lines converging on the action: 95 angular bins, 14 % of them on, re-drawn **24 times a second** (the hand-drawn cadence) |
| `uImp`, `uInv` | the impact frame: 2–3 frames reduced to **two tones by luminance**; the first one is inverted, so light becomes ink |
| `uDark` | ambient dim, ×0.35 (the eclipse compression drinks the light) |
| (always on) | a cool shadow tint `col*(.86,.95,1.08)` on dark pixels, and a vignette |

## Timing grammar

The phases are anticipation → contact → hold → release:

1. **Anticipation.** The FOV narrows about −4° and the ambient light dims.
2. **Contact.** Hitstop, the lens punch, the camera kick, the shudder, the flash and the impact frame
   all happen on the **same frame**.
3. **Hold.** The held frame of the finisher is about 1.3 s.
4. **Release.** The FOV springs back a little past neutral (+7°), then settles over about 0.2 s.

An on-rhythm ("perfect") input shortens the windup and scales every feedback ×1.15–1.35. Buffer an
early press so it fires the moment the window opens.
