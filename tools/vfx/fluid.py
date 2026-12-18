# 2D stable-fluids gas solver (Stam 1999): semi-Lagrangian advection, exact Neumann pressure projection
# (DCT Poisson), buoyancy from temperature, vorticity confinement (Fedkiw 2001), noise-driven flame
# cooling (Wrenninge). Bakes flipbook atlases for the game:  fluid.py fire|smoke OUT.png
import sys, numpy as np
from scipy.ndimage import map_coordinates, gaussian_filter
from scipy.fft import dctn, idctn
from PIL import Image
kind, out = sys.argv[1], sys.argv[2]
rng = np.random.default_rng(7)

def advect(f, u, v, dt):
    H, W = f.shape; yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    return map_coordinates(f, [yy - dt * v, xx - dt * u], order=1, mode='nearest')
def project(u, v):
    H, W = u.shape
    div = np.zeros_like(u)
    div[:, 1:-1] += 0.5 * (u[:, 2:] - u[:, :-2]); div[1:-1, :] += 0.5 * (v[2:, :] - v[:-2, :])
    ky = np.cos(np.pi * np.arange(H) / H)[:, None]; kx = np.cos(np.pi * np.arange(W) / W)[None, :]
    lam = (2 * ky - 2) + (2 * kx - 2); lam[0, 0] = 1
    ph = dctn(div, norm='ortho') / lam; ph[0, 0] = 0; p = idctn(ph, norm='ortho')
    u[:, 1:-1] -= 0.5 * (p[:, 2:] - p[:, :-2]); v[1:-1, :] -= 0.5 * (p[2:, :] - p[:-2, :])
    u[:, 0] = u[:, -1] = 0; v[0, :] = v[-1, :] = 0
    return u, v
def vort(u, v, eps, dt):
    w = np.zeros_like(u)
    w[1:-1, 1:-1] = 0.5 * (v[1:-1, 2:] - v[1:-1, :-2]) - 0.5 * (u[2:, 1:-1] - u[:-2, 1:-1])
    a = np.abs(w); gy, gx = np.gradient(a); n = np.sqrt(gx * gx + gy * gy) + 1e-6; gx /= n; gy /= n
    u += dt * eps * (gy * w); v += dt * eps * (-gx * w)
def smooth_noise(shape, s): return gaussian_filter(rng.standard_normal(shape), s)

if kind == 'fire':
    H, W, FW, FH = 256, 128, 64, 128          # sim grid; atlas cell 64x128
    u = np.zeros((H, W), np.float32); v = np.zeros_like(u); T = np.zeros_like(u)
    xs = np.arange(W); src = np.exp(-((xs - W / 2) / (W * 0.2)) ** 2)
    yy0, xx0 = np.mgrid[0:H, 0:W]; BURN = np.clip(1.2 - np.hypot((xx0 - W / 2) / (W * 0.24), (yy0 - (H - 14)) / 12.0), 0, 1)  # burner profile across the base
    frames = []; dt = 1.0
    cool_base = smooth_noise((H * 3, W), 3.0); cool_base = (cool_base - cool_base.min()) / np.ptp(cool_base)
    for step in range(60 + 128 * 2):
        # inject heat at the base, modulated by a moving noise so tongues separate
        flick = 0.6 + 0.8 * np.clip(gaussian_filter(rng.random(W), 3) * 3 - 0.9, 0, 1)
        T[:] = np.maximum(T, BURN * flick[None, :])
        v -= 0.5 * BURN
        # buoyancy: hot gas rises (array y points down)
        v -= dt * 0.09 * T
        u += dt * smooth_noise((H, W), 4) * 0.5 * T
        vort(u, v, 0.35, dt)
        u, v = project(u, v)
        u = advect(u, u, v, dt); v = advect(v, u, v, dt); u, v = project(u, v)
        T = advect(T, u, v, dt)
        # cooling field scrolled upward with the flow (Wrenninge): breaks the flame into licking tongues
        off = (step * 2) % (H * 2)
        C = cool_base[off:off + H]
        T = np.maximum(0, T - dt * (0.008 + 0.045 * C ** 2))
        if step >= 60 and (step - 60) % 2 == 0: frames.append(T.copy())
    F = np.array(frames)  # 128 frames
    N = 64; loop = np.array([F[i] * (i / N) + F[i + N] * (1 - i / N) for i in range(N)])
    loop = np.clip(loop / np.percentile(loop, 99.7), 0, 1)
    # flame = the hot part of the field; cooled strands are smoke, not fire
    loop = np.clip((loop - 0.18) / 0.62, 0, 1) ** 0.8
    atlas = np.zeros((FH * 8, FW * 8), np.uint8)
    for i in range(N):
        img = Image.fromarray((loop[i] * 255).astype(np.uint8)).resize((FW, FH), Image.LANCZOS)
        atlas[(i // 8) * FH:(i // 8 + 1) * FH, (i % 8) * FW:(i % 8 + 1) * FW] = np.array(img)
    Image.fromarray(atlas, 'L').save(out); print('fire', atlas.shape)
else:
    H = W = 160; FS = 128
    u = np.zeros((H, W), np.float32); v = np.zeros_like(u); D = np.zeros_like(u)
    yy, xx = np.mgrid[0:H, 0:W]; cy, cx = H * 0.62, W * 0.5
    cy = H * 0.5
    r = np.hypot(yy - cy, xx - cx)
    lump = gaussian_filter(rng.standard_normal((H, W)), 7); lump /= lump.std()
    D = np.clip(1.0 - r / 32 + 0.3 * lump, 0, 1) ** 0.7
    psi = gaussian_filter(rng.standard_normal((H, W)), 9); psi *= 80 / np.abs(psi).max()
    gy, gx = np.gradient(psi); u = gy.astype(np.float32); v = (-gx).astype(np.float32)
    psi2 = gaussian_filter(rng.standard_normal((H, W)), 4); psi2 *= 25 / np.abs(psi2).max(); gy, gx = np.gradient(psi2); u += gy; v -= gx
    frames = []; dt = 1.0
    for step in range(128):
        vort(u, v, 0.5, dt)
        v -= dt * 0.01 * D   # warm dust rises a little
        u *= 0.985; v *= 0.985   # air drag slows the burst
        u, v = project(u, v)
        u = advect(u, u, v, dt); v = advect(v, u, v, dt); u, v = project(u, v)
        D = advect(D, u, v, dt) * 0.997
        D = gaussian_filter(D, 0.35)
        if step % 2 == 0: frames.append(D.copy())
    atlas = np.zeros((FS * 8, FS * 8, 4), np.uint8)
    for i, d in enumerate(frames[:64]):
        d = np.clip(d, 0, None)
        # self-shadowing: light from above-left, transmittance through the column of dust toward it
        cum = np.cumsum(d, axis=0) * 0.7 + np.cumsum(d, axis=1) * 0.3
        light = np.exp(-0.05 * cum)
        col = 0.32 + 0.68 * light
        a = 1 - np.exp(-2.6 * d * (1 - i / 80))
        rgba = np.dstack([col, col, col, a]); img = Image.fromarray((np.clip(rgba, 0, 1) * 255).astype(np.uint8), 'RGBA').resize((FS, FS), Image.LANCZOS)
        atlas[(i // 8) * FS:(i // 8 + 1) * FS, (i % 8) * FS:(i % 8 + 1) * FS] = np.array(img)
    Image.fromarray(atlas, 'RGBA').save(out); print('smoke', atlas.shape)
