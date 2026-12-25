"""Isolated, background conversion of a user-provided interchange model."""
import json
import math
from pathlib import Path
import sys

import bpy
import numpy as np

inp, out = [Path(x).resolve() for x in sys.argv[sys.argv.index('--') + 1:]]
if inp.parent != out.parent or out.exists() or out.suffix != '.glb':
    raise ValueError('Conversion requires a fresh scratch directory.')
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.scene.unit_settings.scale_length = 1.0
if inp.suffix == '.fbx':
    bpy.ops.import_scene.fbx(filepath=str(inp), use_image_search=False, automatic_bone_orientation=False,
                            ignore_leaf_bones=False, use_anim=True, use_custom_normals=True)
elif inp.suffix == '.obj':
    bpy.ops.wm.obj_import(filepath=str(inp), forward_axis='NEGATIVE_Z', up_axis='Y',
                          use_split_objects=True, use_split_groups=False)
else:
    raise ValueError('Unsupported input')
objects = [o for o in bpy.context.scene.objects if o.type == 'MESH']
if not objects:
    raise ValueError('No mesh')
bpy.context.view_layer.update()
facts = []
stream = out.with_suffix('.verts').open('xb')
for ordinal, obj in enumerate(objects):
    m = obj.data
    m.calc_loop_triangles()
    if not len(m.loop_triangles) or not all(math.isfinite(v) for p in m.vertices for v in p.co):
        raise ValueError('Invalid geometry ' + obj.name)
    if any(len([g for g in p.groups if g.weight > 0]) > 4 for p in m.vertices) and obj.find_armature():
        raise ValueError('More than four joint influences ' + obj.name)
    if m.users > 1:
        obj.data = m = m.copy()
        m.calc_loop_triangles()
    if m.attributes.get('_SSS_VERTEX'):
        raise ValueError('Reserved attribute _SSS_VERTEX')
    # SOURCE_VERTEX stays in the GLB. Hard edges, UV seams and material splits
    # may produce multiple output rows for a vertex. Do not infer by position.
    key = m.attributes.new(name='_SSS_VERTEX', type='FLOAT', domain='POINT')
    key.data.foreach_set('value', np.arange(len(m.vertices), dtype=np.float32))
    vertices = np.empty((len(m.vertices), 3), dtype=np.float32)
    if m.shape_keys:
        m.shape_keys.key_blocks[0].data.foreach_get('co', vertices.ravel())
    else:
        m.vertices.foreach_get('co', vertices.ravel())
    mat = np.array(obj.matrix_world, np.float64)
    positions = vertices @ mat[:3, :3].T + mat[:3, 3]
    # Blender RH Z-up -> glTF RH Y-up. The audit stream stays in scratch.
    offset = stream.tell()
    stream.write((positions[:, [0, 2, 1]] * [1, 1, -1]).astype('<f4').tobytes())
    original_slots = [slot.name if slot else '' for slot in m.materials]
    if not original_slots:
        m.materials.append(None)
    slot_names = []
    for index in range(len(m.materials)):
        neutral = bpy.data.materials.new('SSS_M%d_S%d' % (ordinal, index))
        neutral.diffuse_color = (1, 1, 1, 1)
        m.materials[index] = neutral
        slot_names.append(neutral.name)
    facts.append(dict(name=obj.name, vertices=len(m.vertices), triangles=len(m.loop_triangles),
                      offset=offset, slots=original_slots, identifiers=slot_names, colors=len(m.color_attributes),
                      usedSlots=sorted({p.material_index for p in m.polygons}),
                      targets=[dict(name=k.name, value=k.value) for k in m.shape_keys.key_blocks[1:]] if m.shape_keys else [],
                      uv=len(m.uv_layers), morphs=len(m.shape_keys.key_blocks) - 1 if m.shape_keys else 0,
                      skinned=bool(obj.find_armature()), materials=len(original_slots),
                      negativeScale=obj.matrix_world.to_3x3().determinant() < 0))
stream.close()
# Stage only scene data. Source materials are provided by the project's .mat files.
# The GLB retains material slots and does not copy external source paths.
bpy.ops.export_scene.gltf(filepath=str(out), export_format='GLB', export_yup=True, export_apply=False,
                          export_texcoords=True, export_normals=True, export_tangents=True, export_skins=True,
                          export_all_influences=True, export_morph=True, export_morph_normal=True,
                          export_animations=True, export_materials='VIEWPORT', export_extras=False,
                          export_attributes=True, export_vertex_color='ACTIVE', export_all_vertex_colors=True,
                          export_draco_mesh_compression_enable=False)
if not out.is_file():
    raise ValueError('Blender did not create a GLB')
out.with_suffix('.json').write_text(json.dumps(dict(blender=bpy.app.version_string, meshes=facts),
                                               ensure_ascii=False), 'utf8')
