"""glTF metal-rough PBR materials with tileable maps synthesised here (nothing downloaded).

Colour lives in vertex colours (COLOR_0), so one set of maps serves any palette.
"""
import bpy
import numpy as np
from spec import lin

N = 512


def _noise(n, beta, seed, stretch=(1, 1)):
    """Tileable noise with a 1/f^beta spectrum, normalised to 0..1."""
    r = np.random.default_rng(seed)
    fy, fx = np.meshgrid(np.fft.fftfreq(n) * n * stretch[1], np.fft.fftfreq(n) * n * stretch[0], indexing='ij')
    f = np.sqrt(fx * fx + fy * fy)
    f[0, 0] = 1e9
    a = np.fft.ifft2(np.fft.fft2(r.standard_normal((n, n))) * f ** (-beta)).real
    lo, hi = np.percentile(a, (1, 99))
    return np.clip((a - lo) / (hi - lo), 0, 1)


def _normal(h, k):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * k
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * k
    n = np.stack([-dx, -dy, np.ones_like(h)], -1)
    return n / np.linalg.norm(n, axis=-1, keepdims=True) * 0.5 + 0.5


def _image(name, a, srgb):
    if a.ndim == 2:
        a = np.repeat(a[..., None], 3, 2)
    h, w = a.shape[:2]
    im = bpy.data.images.new(name, w, h, alpha=False)
    im.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'
    im.pixels.foreach_set(np.concatenate([a, np.ones((h, w, 1))], -1).astype(np.float32).ravel())
    im.update()
    im.pack()
    return im


def _maps(kind):
    """(albedo multiplier, height, height strength, roughness, metalness)"""
    y, x = np.mgrid[0:N, 0:N] / N
    big, fine = _noise(N, 1.6, 1), _noise(N, 0.6, 2)
    if kind == 'skin':
        pores = np.clip(_noise(N, 0.25, 3), 0, 1)
        h = pores * 0.6 + _noise(N, 1.0, 4) * 0.6
        return 0.95 + 0.05 * pores, h, 1.0, 0.50 + 0.10 * pores, 0 * x
    if kind == 'cloth':                                   # twill
        c = 64
        a = np.sin((x * c + y * c) * 2 * np.pi) * 0.5 + 0.5
        b = np.sin((x * c * 2 - y * c * 2) * 2 * np.pi) * 0.5 + 0.5
        h = a * 0.8 + b * 0.35 + fine * 0.35
        return 0.80 + 0.16 * a + 0.04 * fine, h, 1.7, 0.86 + 0.06 * fine, 0 * x
    if kind == 'leather':
        r = np.random.default_rng(5)                      # Worley cells: pebbled grain
        g = 34
        pts = (np.stack(np.mgrid[0:g, 0:g], -1) + r.random((g, g, 2))) / g
        d1, d2 = np.full((N, N), 9.0), np.full((N, N), 9.0)
        cy, cx = (y * g).astype(int), (x * g).astype(int)
        for i in (-1, 0, 1):
            for j in (-1, 0, 1):
                q = pts[(cy + i) % g, (cx + j) % g]
                e = np.hypot((y - q[..., 0] + 0.5) % 1 - 0.5, (x - q[..., 1] + 0.5) % 1 - 0.5) * g
                d2 = np.where(e < d1, d1, np.minimum(d2, e))
                d1 = np.minimum(d1, e)
        h = np.clip((d2 - d1) * 2.4, 0, 1) ** 0.6 * 0.8 + fine * 0.2
        return 0.72 + 0.26 * h, h, 1.9, 0.52 + 0.08 * fine + 0.12 * (1 - h), 0 * x
    if kind in ('metal', 'trim', 'blade'):
        s = _noise(N, 0.9, 6, (0.06, 1.6)) if kind == 'blade' else _noise(N, 0.8, 7)
        sc = np.zeros((N, N))
        r = np.random.default_rng(8)
        for _ in range(150):                              # hairline scratches
            a, L = r.uniform(0, 2 * np.pi), int(r.uniform(12, 90))
            i = np.arange(L)
            sc[(r.integers(N) + (i * np.sin(a)).astype(int)) % N, (r.integers(N) + (i * np.cos(a)).astype(int)) % N] = r.uniform(0.3, 1)
        grime = np.clip((fine - 0.60) * 2.2, 0, 1) * 0.6
        k = {'metal': 0.36, 'trim': 0.30, 'blade': 0.27}[kind]
        return 0.98 - 0.42 * grime * (0.4 if kind == 'blade' else 1) - 0.06 * s, (0.04 if kind == 'blade' else 0.35) * s - sc * 0.6 - grime * (0 if kind == 'blade' else 0.25), 0.75, np.clip(k + 0.12 * s + 0.30 * grime * (0.4 if kind == 'blade' else 1) + 0.12 * sc, 0.05, 1), 1 - 0.35 * grime
    if kind == 'hair':                                    # strands run along V
        s = 0.55 * _noise(N, 0.45, 9, (1.0, 26)) + 0.45 * _noise(N, 0.9, 10, (1.0, 40))
        return 0.52 + 0.62 * s, s, 2.6, 0.36 + 0.22 * (1 - s), 0 * x
    raise KeyError(kind)


def _eye(color):
    n = N
    y, x = np.mgrid[0:n, 0:n]
    x, y = (x + 0.5) / n * 2 - 1, (y + 0.5) / n * 2 - 1
    r, a = np.hypot(x, y), np.arctan2(y, x)
    c = np.array(lin(color)) * 0.36
    ir = 0.525
    t = np.clip(r / ir, 0, 1)
    rng = np.random.default_rng(12)
    fib = sum(np.cos(a * k + p) * w for k, p, w in zip(rng.integers(18, 90, 14), rng.uniform(0, 6.28, 14), rng.uniform(0.2, 1, 14)))
    fib = 0.5 + 0.5 * np.tanh(fib * 0.6)
    ss = lambda e0, e1, v: (lambda q: q * q * (3 - 2 * q))(np.clip((v - e0) / (e1 - e0), 0, 1))
    iris = c * (0.34 + 0.85 * fib * ss(0.36, 0.85, t))[..., None] + c * 0.9 * (np.exp(-((t - 0.52) / 0.10) ** 2))[..., None]
    iris = iris * (1 - 0.86 * ss(0.80, 1.0, t))[..., None] * (0.70 + 0.62 * ss(0.45, -0.45, y))[..., None]
    iris = iris * ss(0.36, 0.42, t)[..., None] + 0.004
    vein = np.clip(_noise(n, 1.2, 13) - 0.62, 0, 1) * ss(0.62, 1.0, r)
    scl = np.array([0.60, 0.565, 0.55]) * (1 - 0.34 * ss(0.55, 1.0, r))[..., None] - vein[..., None] * np.array([0.05, 0.28, 0.28])
    m = ss(ir + 0.018, ir - 0.018, r)[..., None]
    out = np.clip(iris * m + scl * (1 - m), 0, 1)
    return np.where(out <= 0.0031308, out * 12.92, 1.055 * out ** (1 / 2.4) - 0.055)


TILE = {'skin': 0.055, 'cloth': 0.085, 'leather': 0.075, 'metal': 0.22, 'trim': 0.16, 'blade': 0.30, 'hair': 1.0}   # metres per repeat
NORMAL = {'skin': 0.22, 'cloth': 0.55, 'leather': 0.60, 'metal': 0.35, 'trim': 0.35, 'blade': 0.20, 'hair': 0.55}


def make(name, spec, scale=1.0):
    m = bpy.data.materials.new(name)
    m.use_backface_culling = name not in ('hair', 'lash', 'cloth')
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    if name == 'eye':
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = _image('eye_albedo', _eye(spec['face']['eyes']), True)
        nt.links.new(t.outputs[0], b.inputs['Base Color'])
        b.inputs['Roughness'].default_value = 0.09
        return m
    if name == 'lash':
        b.inputs['Base Color'].default_value = (1, 1, 1, 1)
        b.inputs['Roughness'].default_value = 0.75
        return m
    if name == 'glow':
        c = lin(spec['outfit']['glow'] or '60a0ff')
        b.inputs['Base Color'].default_value = (0.05, 0.05, 0.05, 1)
        b.inputs['Emission Color'].default_value = (*c, 1)
        b.inputs['Emission Strength'].default_value = 1.35
        b.inputs['Roughness'].default_value = 0.35
        return m
    al, h, k, ro, me = _maps(name)
    ask = (spec.get('materials') or {}).get(name) or {}         # art direction: shift the finish, keep the texture's variation
    if ask.get('roughness') is not None:
        ro = np.clip(ro - ro.mean() + float(ask['roughness']), 0.05, 1)
    if ask.get('brightness') is not None:
        al = np.clip(al * float(ask['brightness']), 0, 1)
    uv = nt.nodes.new('ShaderNodeUVMap')
    uv.uv_map = 'UVMap'
    mp = nt.nodes.new('ShaderNodeMapping')
    mp.inputs['Scale'].default_value = (scale, scale, 1)
    nt.links.new(uv.outputs[0], mp.inputs[0])

    def tex(img):
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = img
        nt.links.new(mp.outputs[0], t.inputs[0])
        return t
    nt.links.new(tex(_image(name + '_albedo', np.clip(al, 0, 1), True)).outputs[0], b.inputs['Base Color'])
    orm = tex(_image(name + '_orm', np.stack([np.ones((N, N)), np.clip(ro, 0.04, 1), np.clip(me, 0, 1)], -1), False))
    sep = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(orm.outputs[0], sep.inputs[0])
    nt.links.new(sep.outputs[1], b.inputs['Roughness'])
    if name in ('metal', 'trim', 'blade'):
        nt.links.new(sep.outputs[2], b.inputs['Metallic'])
    else:
        b.inputs['Metallic'].default_value = 0
    nm = nt.nodes.new('ShaderNodeNormalMap')
    nm.inputs['Strength'].default_value = NORMAL[name]
    nt.links.new(tex(_image(name + '_normal', _normal(h, k), False)).outputs[0], nm.inputs['Color'])
    nt.links.new(nm.outputs[0], b.inputs['Normal'])
    return m
