"""Contact sheet of poses, to look at the skin while it bends.

blender -b --factory-startup -P poses.py -- model.glb out.png flap:0.25:0 breath:0.5 walk:0.25:90     clip : moment 0-1 : view in degrees
"""
import bpy,sys,math,numpy as np
from mathutils import Vector
A=sys.argv[sys.argv.index('--')+1:]
for o in list(bpy.data.objects): bpy.data.objects.remove(o)
bpy.ops.import_scene.gltf(filepath=A[0])
rig=[o for o in bpy.data.objects if o.type=='ARMATURE'][0]
print('@@',[(a.name,[round(x) for x in a.frame_range]) for a in bpy.data.actions])
for m in bpy.data.materials:
    for n in m.node_tree.nodes:
        if n.type=='BSDF_PRINCIPLED' and n.inputs['Base Color'].links:
            m.node_tree.nodes.active=n.inputs['Base Color'].links[0].from_node if n.inputs['Base Color'].links[0].from_node.type=='TEX_IMAGE' else next(x for x in m.node_tree.nodes if x.type=='TEX_IMAGE')
sc=bpy.context.scene; sc.render.engine='BLENDER_WORKBENCH'
sh=sc.display.shading; sh.light='STUDIO'; sh.color_type='TEXTURE'
sc.view_settings.view_transform='Standard'; sc.render.resolution_x=sc.render.resolution_y=460
c=bpy.data.objects.new('c',bpy.data.cameras.new('c')); sc.collection.objects.link(c); sc.camera=c; c.data.type='ORTHO'
ms=[o for o in bpy.data.objects if o.type=='MESH' and o.find_armature()]
b=np.array([o.matrix_world@Vector(v) for o in ms for v in o.bound_box]); H=np.ptp(b[:,2]); mid=(b.min(0)+b.max(0))/2
for o in bpy.data.objects:
    if o.type=='MESH' and o not in ms: o.hide_render=True
c.data.ortho_scale=H*1.75
ims=[]
rig.animation_data_create()
for tr in list(rig.animation_data.nla_tracks): rig.animation_data.nla_tracks.remove(tr)
for x in A[2:]:
    n,f,*v=x.split(':'); ang=math.radians(float(v[0]) if v else 55)
    a=next(k for k in bpy.data.actions if k.name.split('.')[0].lower().startswith(n.lower()))
    rig.animation_data.action=a
    if a.slots: rig.animation_data.action_slot=a.slots[0]
    r=a.frame_range; sc.frame_set(round(r[0]+(r[1]-r[0])*float(f)))
    d=Vector((math.sin(ang),-math.cos(ang),.22)).normalized()
    c.location=Vector(mid)+Vector((0,0,H*.08))+d*H*6; c.rotation_euler=d.to_track_quat('Z','Y').to_euler(); c.data.clip_end=H*20
    sc.render.filepath=A[1]+'.t.png'; bpy.ops.render.render(write_still=True)
    i=bpy.data.images.load(sc.render.filepath,check_existing=False); q=np.array(i.pixels[:],np.float32).reshape(460,460,4); bpy.data.images.remove(i); ims.append(q)
while len(ims)%5: ims.append(np.ones_like(ims[0]))
R=np.concatenate([np.concatenate(ims[k:k+5],1) for k in range(0,len(ims),5)][::-1],0)
i=bpy.data.images.new('o',R.shape[1],R.shape[0]); i.pixels=R.ravel(); i.filepath_raw=A[1]; i.file_format='PNG'; i.save()
