"""The fallen colossus' stone hand, reaching out of the ash: blender -b -P colossus_hand.py -- OUT.glb [preview.png]
Bones of the hand are laid as tapered limbs, fused by a voxel remesh, then broken, cracked and weathered. Metres, wrist at the origin, palm towards -Y."""
import bpy, sys, math, bmesh
from mathutils import Vector, Matrix, noise
OUT, *PRE = sys.argv[sys.argv.index('--') + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1); BV = [v.co.copy() for v in bm.verts]; BF = [[v.index for v in f.verts] for f in bm.faces]; bm.free(); VS, FS = [], []
def ball(c, r, s=(1, 1, 1), rot=None):
    m = Matrix.Translation(c) @ (rot or Matrix()) @ Matrix.Diagonal((r * s[0], r * s[1], r * s[2], 1)); n = len(VS); VS.extend(m @ v for v in BV); FS.extend([i + n for i in f] for f in BF)
def limb(a, b, ra, rb, flat=.94):
    a, b = Vector(a), Vector(b); n = max(3, int((b - a).length / .09))
    for i in range(n + 1):
        t = i / n; r = ra + (rb - ra) * t; r *= 1 - .07 * math.sin(t * math.pi)  # thinner between the joints
        ball(a.lerp(b, t), r, (1, flat, 1))
# palm: heel, the two pads and the row of knuckles
limb((0, 0, -2.6), (0, 0, -.2), 1.02, 1.0, .74)
for x, z, r, y in [(-.95, 2.95, .66, 0), (-.32, 3.1, .68, .06), (.34, 3.0, .66, .05), (.98, 2.72, .6, 0)]: limb((x * .62, 0, .3), (x, y, z), .8, r, .72)
limb((-.7, -.22, .35), (-1.35, -.36, 1.5), .72, .62, .85)   # pad of the thumb
limb((.85, -.2, .4), (1.05, -.16, 1.8), .55, .5, .9)         # outer edge of the palm
def finger(x, z, side, length, r, curls, keep=3):
    p = Vector((x, .02, z)); ang = math.radians(side); pitch = 0
    ball(p + Vector((0, .1, 0)), r * 1.14)
    for k, f in enumerate((.46, .30, .24)[:keep]):
        pitch += math.radians(curls[k]); d = Vector((math.sin(ang) * math.cos(pitch), -math.sin(pitch), math.cos(ang) * math.cos(pitch)))
        q = p + d * length * f * (.62 if keep == k + 1 and keep < 3 else 1); limb(p, q, r * (1 - .1 * k), r * (.92 - .1 * k)); ball(q, r * (1.0 - .1 * k)); p = q
    return p, d
finger(-1.05, 3.2, -9, 3.5, .47, (4, 14, 12)); stump = finger(-.34, 3.4, -2, 3.9, .49, (10, 20, 10), 1)
finger(.38, 3.3, 5, 3.6, .46, (22, 34, 26)); finger(1.05, 2.95, 14, 2.8, .40, (30, 40, 30))
limb((-1.3, -.35, 1.2), (-2.35, -.8, 2.35), .56, .5); ball((-2.35, -.8, 2.35), .54); limb((-2.35, -.8, 2.35), (-2.75, -1.25, 3.4), .48, .42); limb((-2.75, -1.25, 3.4), (-2.72, -1.6, 4.1), .43, .33)
me = bpy.data.meshes.new('hand'); me.from_pydata(VS, [], FS); o = bpy.data.objects.new('hand', me); bpy.context.collection.objects.link(o); bpy.context.view_layer.objects.active = o
def mod(kind, **k):
    m = o.modifiers.new('m', kind)
    for a, v in k.items(): setattr(m, a, v)
    dg = bpy.context.evaluated_depsgraph_get(); dg.update(); new = bpy.data.meshes.new_from_object(o.evaluated_get(dg)); o.modifiers.clear(); o.data = new
mod('REMESH', mode='VOXEL', voxel_size=.055); mod('SMOOTH', factor=.6, iterations=7)
def snap(at, axis, n, wide):  # break one finger off along a rough plane; its neighbours stay whole
    n = Vector(n).normalized()
    for v in o.data.vertices:
        q = v.co - at; off = q.dot(n) - noise.noise(v.co * 3.1) * .22
        if off > 0 and (q - axis * q.dot(axis)).length < wide: v.co -= n * off
# a bracelet of the statue's armour, and the snapped middle finger
def ring(z, r, h, w):
    b = bmesh.new(); N = 72; rows = [(-h, 0), (-h, w), (-h * .55, w * 1.25), (h * .55, w * 1.25), (h, w), (h, 0)]; V = [[b.verts.new((math.cos(i / N * math.tau) * (r + q), math.sin(i / N * math.tau) * (r * .74 + q), z + y)) for i in range(N)] for y, q in rows]
    for a in range(len(V)):
        c = (a + 1) % len(V)
        for i in range(N): b.faces.new((V[a][i], V[a][(i + 1) % N], V[c][(i + 1) % N], V[c][i]))
    bmesh.ops.recalc_face_normals(b, faces=b.faces[:]); m2 = bpy.data.meshes.new('r'); b.to_mesh(m2); b.free(); return m2
p, d = stump; snap(p - d * .1, d, d + Vector((.45, -.3, 0)), .56)
b = bmesh.new(); b.from_mesh(o.data)
for z, r, h, w in ((-.55, .9, .26, .24), (-1.15, .92, .16, .17)): b.from_mesh(ring(z, r, h, w))
b.to_mesh(o.data); b.free(); mod('REMESH', mode='VOXEL', voxel_size=.05); mod('SMOOTH', factor=.4, iterations=2)
# cracks that run right through, joints between the blocks it was carved from, chips and wear
SEAMS = [((0, 0, 1.55), (.12, .1, 1), .5), ((-1.1, 0, 4.7), (.35, .2, 1), .35), ((.55, 0, 4.2), (-.3, .3, 1), .4), ((.2, 0, 2.2), (1, .1, .35), .9), ((-2.4, -.9, 2.7), (-.5, 0, 1), .3)]
o.data.update()
at_rest = [(v.co.copy(), v.normal.copy()) for v in o.data.vertices]; moved = []  # all read first: touching a vertex makes Blender work out every normal anew
for c, n in at_rest:
    deep = 0
    for at, nn, wob in SEAMS:
        nn = Vector(nn).normalized(); dist = abs((c - Vector(at)).dot(nn) + (noise.noise(c * .9) * .5 + noise.noise(c * 2.7) * .16) * wob); deep = max(deep, math.exp(-(dist / .045) ** 2))
    big = noise.noise(c * .8 + Vector((9, 2, 4))); chip = max(0, noise.noise(c * 1.9 + Vector((3, 7, 1))) - .34); moved.extend(c + n * (big * .07 + noise.noise(c * 4.5) * .028 + noise.noise(c * 11) * .012 - deep * .11 - chip * .42))
o.data.vertices.foreach_set('co', moved); o.data.update()
N0 = len(o.data.polygons); tri = sum(len(f.vertices) - 2 for f in o.data.polygons); mod('DECIMATE', ratio=min(1, 9000 / tri))
for f in o.data.polygons: f.use_smooth = True
o.data.name = 'hand'; print('HAND', tri, '->', sum(len(f.vertices) - 2 for f in o.data.polygons), [round(x, 2) for x in o.dimensions])
if PRE:
    sc = bpy.context.scene; cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.lens = 40
    sc.render.engine = 'BLENDER_WORKBENCH'; s = sc.display.shading; s.light = 'STUDIO'; s.show_cavity = True; s.cavity_type = 'BOTH'; sc.render.resolution_x, sc.render.resolution_y = 560, 640
    for i, a in enumerate((-90, -40, 60)):
        a = math.radians(a); cam.location = (math.cos(a) * 14, math.sin(a) * 14, 2.6); cam.rotation_euler = (Vector((-.3, 0, 2.6)) - cam.location).to_track_quat('-Z', 'Y').to_euler(); sc.render.filepath = PRE[0].replace('.png', f'{i}.png'); bpy.ops.render.render(write_still=True)
bpy.ops.object.select_all(action='DESELECT'); o.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, use_selection=True, export_materials='NONE', export_texcoords=False, export_animations=False)
