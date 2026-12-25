import bpy,sys,json
from pathlib import Path
assert bpy.app.background
f=Path(sys.argv[-1]).resolve()
bpy.ops.wm.read_factory_settings(use_empty=True)
assert bpy.ops.import_scene.gltf(filepath=str(f),disable_bone_shape=True)=={'FINISHED'}
meshes=[o for o in bpy.context.scene.objects if o.type=='MESH']
rigs=[o for o in bpy.context.scene.objects if o.type=='ARMATURE']
ev=bpy.context.evaluated_depsgraph_get()
def bounds(o):
    ob=o.evaluated_get(ev)
    pts=[ob.matrix_world@v.co for v in ob.data.vertices]
    return [[round(fun(p[i] for p in pts),6) for i in range(3)] for fun in (min,max)]
d=dict(blender=bpy.app.version_string,meshes=len(meshes),rigs=[len(o.data.bones) for o in rigs],morphs=sum(len(o.data.shape_keys.key_blocks)-1 for o in meshes if o.data.shape_keys),triangles=sum(len(o.data.loop_triangles) for o in meshes),materials=len(bpy.data.materials),images=len(bpy.data.images),bounds={o.name:bounds(o) for o in meshes})
assert rigs and all(0.0<b[0][2]<b[1][2]<1.8 for b in d['bounds'].values())
assert all(img.size[0]>0 for img in bpy.data.images)
print('CHECK '+json.dumps(d))
