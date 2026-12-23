"""The fallen colossus' stone head: blender -b -P colossus_head.py -- thrall.glb OUT.glb [preview.png]
It wears the face of the thralls' mask, the god they were made to serve, broken halo and all. One unit tall, centred, face towards -Y."""
import bpy, sys, math, bmesh
from mathutils import Vector, noise
SRC, OUT, *PRE = sys.argv[sys.argv.index('--') + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=SRC)
src = next(o for o in bpy.data.objects if o.type == 'MESH' and 'head' in o.vertex_groups); g = src.vertex_groups['head'].index
me = src.data.copy(); me.transform(src.matrix_world); bm = bmesh.new(); bm.from_mesh(me); dl = bm.verts.layers.deform.active
bmesh.ops.delete(bm, geom=[v for v in bm.verts if v[dl].get(g, 0) < .5], context='VERTS')
lo = Vector([min(v.co[k] for v in bm.verts) for k in range(3)]); hi = Vector([max(v.co[k] for v in bm.verts) for k in range(3)]); H = hi.z - lo.z; mid = (lo + hi) / 2
for v in bm.verts: v.co = (v.co - mid) / H
seen = set()  # the thin iron halo goes: stone would never carry it
for v0 in list(bm.verts):
    if v0 in seen: continue
    part, todo = [], [v0]; seen.add(v0)
    while todo:
        v = todo.pop(); part.append(v)
        for e in v.link_edges:
            w = e.other_vert(v)
            if w not in seen: seen.add(w); todo.append(w)
    if max(max(abs(v.co.x) - .27, v.co.z - .31) for v in part) > 0:
        for v in part: v.tag = True
bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.tag], context='VERTS')
bm.to_mesh(me); bm.free(); me.materials.clear()
for o in list(bpy.data.objects): bpy.data.objects.remove(o)
o = bpy.data.objects.new('head', me); bpy.context.collection.objects.link(o)
def mod(kind, **k):
    m = o.modifiers.new('m', kind)
    for a, v in k.items(): setattr(m, a, v)
    dg = bpy.context.evaluated_depsgraph_get(); dg.update(); new = bpy.data.meshes.new_from_object(o.evaluated_get(dg)); o.modifiers.clear(); o.data = new
mod('WELD', merge_threshold=.0008); mod('SOLIDIFY', thickness=.03, offset=-1)  # veil and mask are thin sheets: stone is not
b = bmesh.new(); b.from_mesh(o.data)
from mathutils import Matrix
for c, r in (((0, .08, .03), (.215, .19, .255)), ((0, .10, -.22), (.17, .16, .2)), ((0, .12, -.42), (.15, .14, .16))): bmesh.ops.create_icosphere(b, subdivisions=4, radius=1, matrix=Matrix.Translation(c) @ Matrix.Diagonal((*r, 1)))  # solid within, with the stump of a neck
# a sun disc behind the head instead: one slab with a raised rim and stubby rays, a third of it broken away
def slab(pts, y0, y1):
    f = [b.verts.new((x, y0, z)) for x, z in pts]; k = [b.verts.new((x, y1, z)) for x, z in pts]; n = len(pts); b.faces.new(f); b.faces.new(k[::-1])
    for i in range(n): b.faces.new((f[i], k[i], k[(i + 1) % n], f[(i + 1) % n]))
def arc(r0, r1, a0, a1, n=48): return [(math.cos(a0 + (a1 - a0) * i / n) * r1, math.sin(a0 + (a1 - a0) * i / n) * r1 + .06) for i in range(n + 1)] + [(math.cos(a1 - (a1 - a0) * i / n) * r0, math.sin(a1 - (a1 - a0) * i / n) * r0 + .06) for i in range(n + 1)]
A0, A1 = math.radians(78), math.radians(345)
slab(arc(.05, .40, A0, A1), .13, .19); slab(arc(.335, .385, A0 + .05, A1 - .04), .095, .2)
for k in range(24):
    a = math.radians(k * 15 + 7); 
    if a < A0 + .06 or a > A1 - .06: continue
    r = .60 if k % 2 else .5; r *= (1, 1, .86, 1, .8, 1, 1)[k % 7]; w = .042
    slab([(math.cos(a - w / .4) * .38, math.sin(a - w / .4) * .38 + .06), (math.cos(a - .012) * r, math.sin(a - .012) * r + .06), (math.cos(a + .012) * r, math.sin(a + .012) * r + .06), (math.cos(a + w / .4) * .38, math.sin(a + w / .4) * .38 + .06)], .135, .185)
bmesh.ops.recalc_face_normals(b, faces=b.faces[:])
b.to_mesh(o.data); b.free()
mod('REMESH', mode='VOXEL', voxel_size=.0062); mod('SMOOTH', factor=.5, iterations=3)
bm = bmesh.new(); bm.from_mesh(o.data); seen, keep = set(), set()  # crumbs that hang in the air go
for v0 in bm.verts:
    if v0 in seen: continue
    part, todo = [], [v0]; seen.add(v0)
    while todo:
        v = todo.pop(); part.append(v)
        for e in v.link_edges:
            w = e.other_vert(v)
            if w not in seen: seen.add(w); todo.append(w)
    if len(part) > len(bm.verts) * .04: keep.update(part)
bmesh.ops.delete(bm, geom=[v for v in bm.verts if v not in keep], context='VERTS'); bm.to_mesh(o.data); bm.free()
SEAMS = [((.08, 0, .1), (.75, .1, .55), .06), ((0, 0, -.2), (.15, .1, 1), .05), ((-.17, 0, .1), (1, .2, -.25), .05)]
at_rest = [(v.co.copy(), v.normal.copy()) for v in o.data.vertices]; moved = []
for c, n in at_rest:
    deep = 0
    for at, nn, wob in SEAMS:
        nn = Vector(nn).normalized(); d = abs((c - Vector(at)).dot(nn) + (noise.noise(c * 9) + noise.noise(c * 27) * .35) * wob); deep = max(deep, math.exp(-(d / .0055) ** 2))
    chip = max(0, noise.noise(c * 15 + Vector((3, 7, 1))) - .36)
    moved.extend(c + n * (noise.noise(c * 6) * .005 + noise.noise(c * 38) * .0022 + noise.noise(c * 90) * .001 - deep * .014 - chip * .04))
o.data.vertices.foreach_set('co', moved); o.data.update()
tri = sum(len(f.vertices) - 2 for f in o.data.polygons); mod('DECIMATE', ratio=min(1, 16000 / tri))
for f in o.data.polygons: f.use_smooth = True
print('STONE', tri, '->', sum(len(f.vertices) - 2 for f in o.data.polygons), [round(x, 2) for x in o.dimensions])
if PRE:
    sc = bpy.context.scene; cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.lens = 50; me = o.data
    two = bpy.data.objects.new('b', me); sc.collection.objects.link(two); two.location.x = 1.25; two.rotation_euler.z = -.9
    cam.location = (.6, -3.9, 0); cam.rotation_euler = (math.pi / 2, 0, 0); sc.render.engine = 'BLENDER_WORKBENCH'; s = sc.display.shading; s.light = 'STUDIO'; s.show_cavity = True; sc.render.resolution_x, sc.render.resolution_y = 1100, 560; sc.render.filepath = PRE[0]; bpy.ops.render.render(write_still=True); bpy.data.objects.remove(two)
bpy.ops.object.select_all(action='DESELECT'); o.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, use_selection=True, export_materials='NONE', export_texcoords=False, export_animations=False)
