"""Import SSStudio GLBs in a clean, headless Blender and check the result in memory.

blender -b --factory-startup --python-exit-code 1 -P verify_blender.py -- \
    samples/example.glb --report blender.json

Use --report - for stdout only. No scene, image or edited model is saved.
"""

import argparse
from collections import Counter
import json
from pathlib import Path
import struct
import sys
import traceback

import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector


def read_glb(path):
    data = path.read_bytes()
    magic, version, size, length, kind = struct.unpack_from("<4sIII4s", data)
    if (magic, version, size, kind) != (b"glTF", 2, len(data), b"JSON"):
        raise ValueError("Expected a GLB 2.0 file")
    doc = json.loads(data[20:20 + length])
    length2, kind2 = struct.unpack_from("<I4s", data, 20 + length)
    binary = memoryview(data)[28 + length:]
    if kind2 != b"BIN\0" or len(binary) != length2:
        raise ValueError("Expected embedded GLB binary data")
    return doc, binary


def array(doc, binary, accessor):
    a = doc["accessors"][accessor]
    v = doc["bufferViews"][a["bufferView"]]
    if "sparse" in a or v["buffer"] != 0:
        raise ValueError("Expected dense embedded data")
    dt = np.dtype({5121: "u1", 5123: "<u2", 5125: "<u4", 5126: "<f4"}[a["componentType"]])
    width = {"SCALAR": 1, "VEC3": 3, "VEC4": 4, "MAT4": 16}[a["type"]]
    offset = v.get("byteOffset", 0) + a.get("byteOffset", 0)
    shape = (a["count"], width)
    strides = (v.get("byteStride", dt.itemsize * width), dt.itemsize)
    values = np.ndarray(shape, dt, binary, offset, strides)
    return values / np.iinfo(dt).max if a.get("normalized") else values


def world_transforms(doc):
    nodes = doc["nodes"]
    parent = {child: i for i, n in enumerate(nodes) for child in n.get("children", [])}
    world = {}

    def resolve(i):
        if i not in world:
            n = nodes[i]
            if "matrix" in n:
                local = np.array(n["matrix"]).reshape(4, 4).T
            else:
                x, y, z, w = n.get("rotation", [0, 0, 0, 1])
                local = np.asarray(Matrix.LocRotScale(
                    Vector(n.get("translation", [0, 0, 0])), Quaternion((w, x, y, z)),
                    Vector(n.get("scale", [1, 1, 1])),
                ))
            world[i] = resolve(parent[i]) @ local if i in parent else local
        return world[i]

    return [resolve(i) for i in range(len(nodes))]


def expected_mesh(doc, binary, idx, world):
    node = doc["nodes"][idx]
    mesh = doc["meshes"][node["mesh"]]
    prims = mesh["primitives"]
    pos, = {p["attributes"]["POSITION"] for p in prims}
    count = doc["accessors"][pos]["count"]
    used = np.zeros(count, dtype=bool)
    triangles = 0
    order = []
    # Blender 5.3 gathers unique referenced indices separately for every primitive.
    for p in prims:
        if p.get("mode", 4) != 4:
            raise ValueError("Only triangle primitives are supported")
        indices = array(doc, binary, p["indices"]).ravel() if "indices" in p else np.arange(count)
        if len(indices) % 3:
            raise ValueError("Incomplete triangle")
        used[indices] = True
        triangles += len(indices) // 3
        order.append(np.unique(indices))
    order = np.concatenate(order)
    blender_count = len(order)
    referenced = int(used.sum())
    morphs, = {len(p.get("targets", [])) for p in prims}
    uvs = {k for p in prims for k in p["attributes"] if k.startswith("TEXCOORD_")}
    skin = doc["skins"][node["skin"]] if "skin" in node else None
    # Evaluate rest positions independently of Blender's armature reconstruction.
    # The exporter shares vertex attributes among submeshes and uses <=4 influences.
    xyz = None
    attributes = prims[0]["attributes"]
    if "JOINTS_1" not in attributes:
        positions = array(doc, binary, pos).astype(np.float64)
        for k, value in enumerate(node.get("weights", mesh.get("weights", []))):
            if value:
                positions += value * array(doc, binary, prims[0]["targets"][k]["POSITION"])
        if skin:
            joints = array(doc, binary, attributes["JOINTS_0"])
            weights = array(doc, binary, attributes["WEIGHTS_0"])
            if not np.isfinite(weights).all() or (weights < 0).any() or np.max(abs(weights.sum(axis=1) - 1)) > 1e-4:
                raise ValueError("Invalid source skin weights before Blender import")
            matrices = np.stack([world[i] for i in skin["joints"]])
            if "inverseBindMatrices" in skin:
                ibm = array(doc, binary, skin["inverseBindMatrices"])
                matrices = matrices @ ibm.reshape(-1, 4, 4).transpose(0, 2, 1)
            transforms = np.einsum("vi,vijk->vjk", weights, matrices[joints])
            xyz = np.einsum("vij,vj->vi", transforms[:, :3, :3], positions) + transforms[:, :3, 3]
        else:
            xyz = positions @ world[idx][:3, :3].T + world[idx][:3, 3]
        xyz = xyz[order][:, [0, 2, 1]] * [1, -1, 1]  # Y-up glTF to Z-up Blender
    return dict(
        node=node.get("name"), mesh=mesh.get("name"), vertices=count, triangles=triangles,
        unusedVertices=count - referenced, splitVertices=blender_count - referenced,
        expectedBlenderVertices=blender_count, uvLayers=len(uvs), shapeKeys=morphs,
        targetNames=mesh.get("extras", {}).get("targetNames"),
        jointNames=[doc["nodes"][j].get("name") for j in skin["joints"]] if skin else [],
    ), xyz


def positions(points):
    xyz = np.empty((len(points), 3), dtype=np.float32)
    points.foreach_get("co", xyz.ravel())
    if not np.isfinite(xyz).all():
        raise ValueError("Nonfinite coordinates")
    return xyz


def evaluated(obj):
    bpy.context.view_layer.update()
    ev = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = ev.to_mesh()
    try:
        matrix = np.asarray(ev.matrix_world)
        xyz = positions(mesh.vertices) @ matrix[:3, :3].T + matrix[:3, 3]
        if not xyz.size or not np.isfinite(xyz).all():
            raise ValueError("Invalid evaluated mesh")
        return xyz
    finally:
        ev.to_mesh_clear()


def movement(before, after):
    delta = np.linalg.norm(after - before, axis=1)
    return dict(movedVertices=int((delta > 1e-7).sum()), maxDistanceM=float(delta.max()))


def test_morph(obj, baseline):
    blocks = obj.data.shape_keys.key_blocks
    basis = positions(blocks[0].points)
    for key in list(blocks)[1:]:
        if np.max(np.abs(positions(key.points) - basis)) < 1e-6:
            continue
        original = key.value
        try:
            key.value = 0.5 if original < 0.25 else 0.0
            return dict(name=key.name, value=key.value, **movement(baseline, evaluated(obj)))
        finally:
            key.value = original
            bpy.context.view_layer.update()
    return None


def test_bone(obj, baseline, bone):
    original = bone.location.copy()
    try:
        bone.location.x += 0.01
        return dict(name=bone.name, localDeltaX=0.01, **movement(baseline, evaluated(obj)))
    finally:
        bone.location = original
        bpy.context.view_layer.update()


def check_mesh(obj, src, expected_xyz, probe):
    mesh = obj.data
    mesh.calc_loop_triangles()
    xyz = evaluated(obj)
    keys = [k.name for k in mesh.shape_keys.key_blocks][1:] if mesh.shape_keys else []
    actual = dict(
        node=obj.name, mesh=mesh.name, vertices=len(mesh.vertices), triangles=len(mesh.loop_triangles),
        shapeKeys=len(keys), uvLayers=len(mesh.uv_layers), materialSlots=len(obj.material_slots),
        worldDimensionsM=np.ptp(xyz, axis=0).tolist(),
    )
    errors, warnings = [], []
    for attr in ("triangles", "uvLayers", "shapeKeys"):
        if actual[attr] != src[attr]:
            errors.append(f"{attr} mismatch")
    for attr in ("node", "mesh"):
        if src[attr] and actual[attr] != src[attr]:
            warnings.append(f"{attr} renamed by Blender")
    if len(mesh.vertices) != src["expectedBlenderVertices"]:
        errors.append("Unexpected vertex count after import")
    elif expected_xyz is not None and xyz.shape == expected_xyz.shape:
        delta = np.linalg.norm(xyz - expected_xyz, axis=1)
        actual["maxRestPositionErrorM"] = float(delta.max())
        if float(delta.max()) > 1e-4:
            warnings.append("Evaluated positions differ from GLB by more than 0.1 mm")
    if src["unusedVertices"]:
        warnings.append(f"Blender omits {src['unusedVertices']} unreferenced vertices")
    if src["splitVertices"]:
        warnings.append(f"Blender duplicates {src['splitVertices']} vertices across primitives")
    expected_keys = src.pop("targetNames")
    if expected_keys is not None and keys != expected_keys:
        errors.append("Shape key names or order differ")
        actual["targetNames"] = keys
        src["targetNames"] = expected_keys
    if keys and probe:
        actual["morphTest"] = test_morph(obj, xyz)
        if actual["morphTest"] is None:
            warnings.append("No nonzero morph available for test")
        elif not actual["morphTest"]["movedVertices"]:
            errors.append("Morph test produced no deformation")

    joints = src.pop("jointNames")
    src["joints"] = len(joints)
    armatures = [m.object for m in obj.modifiers if m.type == "ARMATURE" and m.object]
    actual["armatures"] = [a.name for a in armatures]
    if len(armatures) != int(bool(joints)):
        errors.append("Armature modifier count mismatch")
    if joints and armatures:
        rig = armatures[0]
        names = [g.name for g in obj.vertex_groups]
        actual["groups"] = len(names)
        if len(names) != len(joints):
            errors.append("Vertex group count mismatch")
        if names != joints:
            actual["jointNameChanges"] = [[a, b] for a, b in zip(joints, names) if a != b]
            warnings.append("Joint names or order changed")
        bound = {g.index: g.name for g in obj.vertex_groups if g.name in rig.pose.bones}
        if len(bound) != len(names):
            errors.append("Some vertex groups have no matching bone")
        mass = Counter()
        unweighted = unnormalized = max_influences = 0
        worst = 0.0
        for vertex in mesh.vertices:
            weights = [g for g in vertex.groups if g.group in bound and g.weight > 0]
            total = sum(g.weight for g in weights)
            unweighted += total == 0
            unnormalized += abs(total - 1) > 1e-4
            max_influences = max(max_influences, len(weights))
            worst = max(worst, abs(total - 1))
            for g in weights:
                mass[bound[g.group]] += g.weight
        actual.update(weightedBones=len(mass), maxInfluences=max_influences,
                      unweighted=unweighted, nonNormalized=unnormalized, maxWeightError=worst)
        if unweighted or unnormalized:
            errors.append("Missing or non-normalized skin weights")
        if mass and probe:
            bone = rig.pose.bones[mass.most_common(1)[0][0]]
            actual["poseTest"] = test_bone(obj, xyz, bone)
            if not actual["poseTest"]["movedVertices"]:
                errors.append("Bone test produced no deformation")
    result = dict(source=src, blender=actual, errors=errors, warnings=warnings)
    return result, xyz.min(axis=0), xyz.max(axis=0)


def verify(path, probe, result):
    doc, binary = read_glb(path)
    world = world_transforms(doc)
    specs = [expected_mesh(doc, binary, i, world) for i, n in enumerate(doc["nodes"]) if "mesh" in n]
    if not specs or len(specs) != len(doc["meshes"]):
        raise ValueError("Expected one mesh per renderer")
    if bpy.ops.wm.read_factory_settings(use_empty=True) != {"FINISHED"}:
        raise RuntimeError("Failed to reset background scene")
    if bpy.ops.import_scene.gltf(filepath=str(path), merge_vertices=False,
                                 disable_bone_shape=True) != {"FINISHED"}:
        raise RuntimeError("Blender glTF import failed")
    result["imported"] = True
    bpy.context.view_layer.update()
    objects = list(bpy.context.scene.objects)
    remaining = [o for o in objects if o.type == "MESH"]
    result.update(sourceMeshes=len(specs), blenderMeshes=len(remaining),
                  materials=len(bpy.data.materials), meshes=[],
                  armatures={o.name: len(o.data.bones) for o in objects if o.type == "ARMATURE"})
    if len(remaining) != len(specs):
        result["errors"].append("Mesh count mismatch")
    lows, highs = [], []
    for spec, expected_xyz in specs:
        obj = next((o for o in remaining if o.name == spec["node"]), None)
        if obj is None:
            obj = next((o for o in remaining if o.data.name == spec["mesh"]), None)
        if obj is None:
            result["errors"].append(f"Missing or renamed mesh {spec['mesh']}")
            continue
        remaining.remove(obj)
        item, low, high = check_mesh(obj, spec, expected_xyz, probe)
        lows.append(low)
        highs.append(high)
        result["meshes"].append(item)
        for key in ("warnings", "errors"):
            result[key].extend(f"{obj.name} | {msg}" for msg in item[key])
    if remaining:
        result["errors"].append(f"Unmatched objects {[o.name for o in remaining]}")
    if lows:
        result["worldDimensionsM"] = (np.max(highs, axis=0) - np.min(lows, axis=0)).tolist()
    if len(result["meshes"]) == len(specs):
        for label in ("source", "blender"):
            result[label + "Totals"] = {
                k: sum(m[label][k] for m in result["meshes"]) for k in ("vertices", "triangles", "shapeKeys")
            }
        items = [m["blender"] for m in result["meshes"]]
        result["blenderTotals"].update(
            maxRestPositionErrorM=max((m.get("maxRestPositionErrorM") for m in items
                                       if "maxRestPositionErrorM" in m), default=None),
            poseTestPasses=sum(bool((m.get("poseTest") or {}).get("movedVertices")) for m in items),
            morphTestPasses=sum(bool((m.get("morphTest") or {}).get("movedVertices")) for m in items),
            unweighted=sum(m.get("unweighted", 0) for m in items),
            nonNormalized=sum(m.get("nonNormalized", 0) for m in items),
        )


def run(files, probe=True):
    if not bpy.app.background or bpy.data.filepath:
        raise RuntimeError("Use a fresh background Blender process with --factory-startup")
    report = dict(blender=bpy.app.version_string, deformationTests=probe, files=[])
    for value in files:
        path = Path(value).resolve()
        result = dict(file=path.name, imported=False, errors=[], warnings=[])
        try:
            verify(path, probe, result)
        except Exception as exc:
            traceback.print_exc()
            result["errors"].append(f"{type(exc).__name__}: {exc}")
        result["ok"] = result["imported"] and not result["errors"]
        report["files"].append(result)
    report["ok"] = all(r["ok"] for r in report["files"])
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("files", nargs="+", type=Path)
    parser.add_argument("--report", required=True, help="JSON path or - for stdout only")
    parser.add_argument("--no-probe", action="store_true", help="Skip the in-memory deformation tests")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    report = run(args.files, not args.no_probe)
    if args.report == "-":
        print("@@JSON@@" + json.dumps(report, ensure_ascii=True, allow_nan=False))
    else:
        target = Path(args.report)
        if target.suffix.lower() != ".json":
            parser.error("Choose a .json output file")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False) + "\n", "utf8")
        print("@@JSON@@" + json.dumps(dict(ok=report["ok"], files=len(report["files"]), report=str(target))))
    if not report["ok"]:
        raise RuntimeError("Some Blender import checks failed. See the JSON report.")
