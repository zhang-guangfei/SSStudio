import bpy,sys
from pathlib import Path
assert bpy.app.background
base=Path(sys.argv[-1]).resolve()
bpy.ops.wm.read_factory_settings(use_empty=True)
assert bpy.ops.import_scene.gltf(filepath=str(base/'charaAuto-0000.glb'),disable_bone_shape=True)=={'FINISHED'}
assert bpy.ops.export_scene.gltf(filepath=str(base/'blender-return.glb'),export_format='GLB',export_animations=False,export_skins=True,export_morph=True)=={'FINISHED'}
print('PASS Blender GLB export')
