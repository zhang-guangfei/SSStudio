"""Read the share-glb.cjs fixtures without the editor or the user's Blender session."""
import bpy
import json
import math
from pathlib import Path
import sys

out = Path(__file__).resolve().parents[1] / "Reports/sss/0000/advanced"
assert bpy.app.background
reports = {}
for version in ("full", "lite"):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    src = out / ("P01-" + version + ".glb")
    assert bpy.ops.import_scene.gltf(filepath=str(src), disable_bone_shape=True) == {"FINISHED"}
    objects = list(bpy.context.scene.objects)
    meshes = [o for o in objects if o.type == "MESH"]
    rig = [o for o in objects if o.type == "ARMATURE"]
    assert meshes and all(o.material_slots for o in meshes)
    for obj in meshes:
        # The lightweight writer drops unused UV sets on solid-color parts.
        if any(n.type == "TEX_IMAGE" for slot in obj.material_slots if slot.material.node_tree
               for n in slot.material.node_tree.nodes):
            assert obj.data.uv_layers, obj.name
    assert all(all(img.size) and img.packed_file for img in bpy.data.images)
    parts = {o.name: len(o.data.loop_triangles) for o in meshes}
    morphs = sum(len(o.data.shape_keys.key_blocks)-1 for o in meshes if o.data.shape_keys)
    actions = [a.name for a in bpy.data.actions]
    assert bool(rig) == bool(morphs) == bool(actions) == (version == "full")
    if rig:
        assert any("blink" in name for name in actions)
        assert any("f_pose_00_01" in name for name in actions)
    dependency_graph = bpy.context.evaluated_depsgraph_get()
    world = []
    for obj in meshes:
        current = obj.evaluated_get(dependency_graph)
        world.extend(current.matrix_world @ v.co for v in current.data.vertices)
    assert all(math.isfinite(v) for p in world for v in p)
    ranges = [[round(op(p[i] for p in world), 6) for i in range(3)] for op in (min, max)]
    data = dict(blender=bpy.app.version_string, meshes=len(meshes), triangles=sum(parts.values()),
                images=len(bpy.data.images), morphs=morphs, rigs=len(rig), actions=actions, bounds=ranges)
    print("IMPORTED", version, json.dumps(data, ensure_ascii=True))
    reports[version] = dict(data, parts=parts)
    if "--" in sys.argv:
        sys.path.insert(0, sys.argv[sys.argv.index("--")+1])
        import qa_check
        import review_shots
        qa = qa_check.run(profile="game")
        (out / (version+"-structure.json")).write_text(json.dumps(qa, indent=2), encoding="utf8")
        for mode in ("random", "wire"):
            review_shots.run(out=str(out / (version+"-"+mode+".png")), mode=mode, res=320,
                             views=["front", "right", "back", "three_quarter"])

assert reports["full"]["triangles"] == reports["lite"]["triangles"]
(out / "blender-import.json").write_text(json.dumps(reports, indent=2, ensure_ascii=False), encoding="utf8")
