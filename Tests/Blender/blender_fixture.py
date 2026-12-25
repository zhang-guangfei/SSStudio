"""FBX calibration fixture with two UV sets, vertex colours, two materials and a two-joint skin."""
import bpy
from pathlib import Path
import sys
import math

assert bpy.app.background
out = Path(sys.argv[sys.argv.index('--') + 1]).resolve()
assert not out.exists() and out.name == 'Prism.fbx' and out.parent.name == 'Assets'
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.unit_settings.scale_length = 1.0
bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.32, depth=1.2, location=(0, 0, 0.6),
                                    end_fill_type='TRIFAN', calc_uvs=True)
obj = bpy.context.object
obj.name = obj.data.name = 'Prism'
bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)
bevel = obj.modifiers.new('Bevel', 'BEVEL')
bevel.width = 0.045
bevel.segments = 2
bevel.angle_limit = math.radians(45.0)
bpy.ops.object.modifier_apply(modifier=bevel.name)
m = obj.data
for name, color in [('Lower', (0.04, 0.59, 0.49, 1.0)), ('Upper', (0.92, 0.35, 0.16, 1.0))]:
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = color
    m.materials.append(mat)
for f in m.polygons:
    f.material_index = int(f.center.z > 0.8)
layer = m.uv_layers.new(name='UV_2')
for i, val in enumerate(layer.data):
    uv = m.uv_layers[0].data[i].uv
    val.uv = (uv.x * 0.55 + 0.125, uv.y * 0.6 + 0.125)
color = m.color_attributes.new(name='Tint', type='FLOAT_COLOR', domain='CORNER')
for loop in m.loops:
    v = m.vertices[loop.vertex_index]
    color.data[loop.index].color = (0.5 + v.co.x, 0.4 + v.co.y, 0.25 + v.co.z * 0.5, 1.0)
obj.shape_key_add(name='Basis')
shape = obj.shape_key_add(name='Expand')
for v in shape.data:
    v.co.x *= 1.0 + v.co.z * 0.15
    v.co.y *= 1.0 + v.co.z * 0.15
bpy.ops.object.armature_add(enter_editmode=True)
armature = bpy.context.object
armature.name = 'TestRig'
bones = armature.data.edit_bones
root = bones[0]
root.name = 'Axis'
root.tail = (0, 0, 0.6)
tip = bones.new('Cap')
tip.head, tip.tail, tip.parent, tip.use_connect = root.tail, (0, 0, 1.2), root, True
bpy.ops.object.mode_set(mode='OBJECT')
obj.parent = armature
obj.modifiers.new('Skin', 'ARMATURE').object = armature
a, b = (obj.vertex_groups.new(name=name) for name in ['Axis', 'Cap'])
for v in m.vertices:
    u = min(1, max(0, v.co.z / 1.2))
    if u < 1:
        a.add([v.index], 1-u, 'REPLACE')
    if u > 0:
        b.add([v.index], u, 'REPLACE')
cap = armature.pose.bones['Cap']
cap.rotation_mode = 'XYZ'
scene.frame_start, scene.frame_end = 1, 21
for frame, angle in [(1, 0), (11, 0.25), (21, 0)]:
    cap.rotation_euler.x = angle
    cap.keyframe_insert(data_path='rotation_euler', frame=frame)
scene.frame_set(1)
bpy.context.view_layer.update()
assert 'FINISHED' in bpy.ops.export_scene.fbx(filepath=str(out), object_types={'MESH', 'ARMATURE'},
    use_mesh_modifiers=False, add_leaf_bones=False, apply_unit_scale=True, axis_forward='-Z',
    axis_up='Y', use_tspace=True, bake_anim=True, bake_anim_use_all_actions=False,
    bake_anim_use_nla_strips=False, bake_anim_simplify_factor=0.0)
print('Source vertices', len(m.vertices), 'UV sets', len(m.uv_layers), 'colors', len(m.color_attributes))
