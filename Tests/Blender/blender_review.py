"""Independent GLB re-import of the FBX calibration fixture. Workbench only."""
from pathlib import Path
import bpy
import json
import sys

src, out, *scripts = [Path(v).resolve() for v in sys.argv[sys.argv.index('--') + 1:]]
assert bpy.app.background and src.name == 'Prism.glb'
assert src.parent.name.startswith('fbx-') and out == src.parent.parent
bpy.ops.wm.read_factory_settings(use_empty=True)
assert 'FINISHED' in bpy.ops.import_scene.gltf(filepath=str(src), disable_bone_shape=True)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
assert len(meshes) == 1
obj = meshes[0]
assert len(obj.data.uv_layers) == 2 and len(obj.data.color_attributes) == 1
assert len(obj.material_slots) == 2 and obj.find_armature()
assert len(obj.find_armature().data.bones) == 2
assert obj.data.shape_keys.key_blocks.get('Expand')
assert bpy.data.actions
# View the basis geometry. This does not change the temporary input GLB.
rig = obj.find_armature()
rig.data.pose_position = 'REST'
keys = obj.data.shape_keys
keys.animation_data_clear()
keys.key_blocks['Expand'].value = 0
bpy.context.view_layer.update()
print('REVIEW ' + json.dumps(dict(meshes=len(meshes), bones=len(rig.data.bones),
    vertices=len(obj.data.vertices), faces=len(obj.data.polygons), animations=len(bpy.data.actions),
    shapeKeys=[k.name for k in keys.key_blocks], uv=len(obj.data.uv_layers),
    slots=[s.name for s in obj.material_slots])))
if scripts:
    sys.path.insert(0, str(scripts[0]))
    import qa_check
    import review_shots
    # Splits at UV seams and sharp edges create disconnected vertex islands in
    # GLB. Report these observations alongside structural/numerical checks.
    report = qa_check.run(profile='game')
    (out/'fbx-qa.json').write_text(json.dumps(report, indent=2, ensure_ascii=False) + '\n', encoding='utf8')
    for mode in ['solid', 'wire']:
        review_shots.run(out=str(src.parent / ('fbx-' + mode + '.png')), mode=mode, res=352,
                          views=['front', 'right', 'top', 'three_quarter'])
