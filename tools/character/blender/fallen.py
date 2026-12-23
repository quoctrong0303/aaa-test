"""The dead of the battlefield: src/assets/husk.glb (its light mesh) laid down in two poses, thinned and exported with small textures.
blender -b --factory-startup -P tools/character/blender/fallen.py -- src/assets/husk.glb src/assets/fallen.glb [preview.png]"""
import bpy, bmesh, sys, math
from mathutils import Vector, Matrix
SRC, OUT, *PRE = sys.argv[sys.argv.index('--') + 1:]
TRIS, TEX = 900, 512
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
body = next(o for o in bpy.data.objects if o.type == 'MESH' and 'far' in (o.name + o.data.name))
PB, up = arm.pose.bones, bpy.context.view_layer.update
KID = {'thigh': 'shin', 'shin': 'foot', 'upper': 'fore', 'fore': 'hand', 'spine': 'chest', 'chest': 'neck', 'neck': 'head'}
kid = lambda b: KID[b[:-1]] + b[-1] if b[:-1] in KID else KID[b]

def turn(b, q):
    p = PB[b]; h = p.head.copy(); p.matrix = Matrix.Translation(h) @ q.to_matrix().to_4x4() @ Matrix.Translation(-h) @ p.matrix; up()
def aim(b, d):  # d: where the limb points, in the standing body's frame: x out to its own side, y forward, z up
    s = 1 if PB[b].head.x > 0 else -1; k = PB[kid(b)].head - PB[b].head
    turn(b, k.rotation_difference(Vector((d[0] * s, -d[1], d[2]))))

# Limbs stay near the plane of the back or the belly, so they rest on the ground once the body lies down.
POSES = {
    'back': dict(lie=-90, aims=[('upperL', (.92, -.12, -.25)), ('foreL', (.45, -.10, .88)), ('upperR', (.55, -.05, -.80)), ('foreR', (-.75, .42, -.15)), ('thighL', (.30, .55, -.80)), ('shinL', (.18, -.62, -.78)), ('thighR', (.22, -.02, -1)), ('shinR', (.05, -.06, -1))], head=(0, -.15, .75), bend=(.05, .0, .12)),
    'face': dict(lie=90, aims=[('upperL', (.55, .16, .80)), ('foreL', (.10, .08, 1)), ('upperR', (.85, .10, -.45)), ('foreR', (.10, .10, -1)), ('thighL', (.42, .10, -.88)), ('shinL', (-.25, .04, -.95)), ('thighR', (.12, .04, -1)), ('shinR', (.10, -.02, -1))], head=(0, .1, -.9), bend=(-.04, .0, -.14)),
}
made = []
for name, P in POSES.items():
    for p in PB: p.matrix_basis = Matrix()
    up()
    from mathutils import Euler
    turn('chest', Euler(P['bend']).to_quaternion())
    for b, d in P['aims']: aim(b, d)
    turn('head', Euler(P['head']).to_quaternion())
    me = bpy.data.meshes.new_from_object(body.evaluated_get(bpy.context.evaluated_depsgraph_get())); me.name = name
    w = body.vertex_groups['weaponR'].index; bm = bmesh.new(); bm.from_mesh(me); dl = bm.verts.layers.deform.active  # his sword is left out: it would stand in the air
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v[dl].get(w, 0) > .5], context='VERTS'); bm.to_mesh(me); bm.free()
    me.transform(body.matrix_world); me.transform(Matrix.Rotation(math.radians(P['lie']), 4, 'X'))
    zs = sorted(v.co.z for v in me.vertices); low = zs[len(zs) // 25]; mid = sum((v.co for v in me.vertices), Vector()) / len(me.vertices)
    me.transform(Matrix.Translation((-mid.x, -mid.y, -low - .03)))
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    n = sum(len(f.vertices) - 2 for f in me.polygons); m = o.modifiers.new('thin', 'DECIMATE'); m.ratio = min(1, TRIS / n); up()
    thin = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); o.modifiers.clear(); o.data = thin; thin.name = name; made.append(o)
    print('FALLEN', name, n, '->', sum(len(f.vertices) - 2 for f in thin.polygons), 'size', [round(x, 2) for x in o.dimensions])
for im in bpy.data.images:
    if im.size[0] > TEX: im.scale(TEX, TEX)
mat = made[0].data.materials[0]; bsdf = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
for s in ('Emission Color', 'Metallic', 'Roughness'):
    for l in list(bsdf.inputs[s].links): mat.node_tree.links.remove(l)
bsdf.inputs['Emission Strength'].default_value = 0; bsdf.inputs['Metallic'].default_value = 0; bsdf.inputs['Roughness'].default_value = .85
if PRE:
    sc = bpy.context.scene; made[1].location.x = 2.4
    for o in bpy.data.objects: o.hide_render = o not in made
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); cam.location = (1.2, -3.6, 2.6); cam.rotation_euler = (Vector((1.2, 0, 0)) - cam.location).to_track_quat('-Z', 'Y').to_euler(); cam.data.lens = 32; sc.camera = cam
    sc.render.engine = 'BLENDER_WORKBENCH'; sc.display.shading.light = 'STUDIO'; sc.display.shading.color_type = 'TEXTURE'; sc.render.resolution_x, sc.render.resolution_y = 1100, 600; sc.render.filepath = PRE[0]; bpy.ops.render.render(write_still=True); made[1].location.x = 0
bpy.ops.object.select_all(action='DESELECT')
for o in made: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, use_selection=True, export_image_format='JPEG', export_image_quality=82, export_animations=False, export_skins=False)
