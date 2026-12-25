"""Validate temporary geometry exports in an independent importer, in background mode only."""
import json
import pathlib
import sys
import bpy

paths = [pathlib.Path(arg).resolve() for arg in sys.argv[sys.argv.index("--") + 1:]]
assert bpy.app.background, "Use a new background process for this test"
assert len(paths) == 3
result = {"blender": bpy.app.version_string, "files": {}}
for file in paths:
    assert file.is_file() and file.parent.name.startswith("run-")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if file.suffix == ".glb":
        assert "FINISHED" in bpy.ops.import_scene.gltf(filepath=str(file), disable_bone_shape=True)
    else:
        assert "FINISHED" in bpy.ops.wm.obj_import(filepath=str(file))
    meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    rigs = [obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE"]
    report = {
        "meshes": len(meshes),
        "faces": sum(len(obj.data.polygons) for obj in meshes),
        "armatures": len(rigs),
        "bones": sum(len(obj.data.bones) for obj in rigs),
        "morphs": [len(obj.data.shape_keys.key_blocks) - 1 if obj.data.shape_keys else 0 for obj in meshes],
        "images": len([i for i in bpy.data.images if i.type == "IMAGE" and i.size[0] > 0]),
        "animations": len(bpy.data.actions),
    }
    result["files"][file.name] = report
    count = 2 if file.stem == "shared" else 1
    assert len(meshes) == count and report["faces"] == 12 * count, report
    if file.suffix == ".glb":
        assert report["images"] >= 1, report
        assert len(rigs) == 1 and report["bones"] == 2, report
        assert report["morphs"] == [1] * count, report
        for mesh in meshes:
            assert mesh.find_armature() == rigs[0], report
            assert mesh.vertex_groups.get("Origin") and mesh.vertex_groups.get("Pivot"), report
            assert any(node.type == 'TEX_IMAGE' and node.image for node in mesh.active_material.node_tree.nodes), report
        if count == 1:
            assert report["animations"] > 0, report
print("CHARAAUTO_CHECK " + json.dumps(result))
