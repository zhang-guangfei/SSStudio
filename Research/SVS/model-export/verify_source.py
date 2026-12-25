# /// script
# requires-python = ">=3.11"
# dependencies = ["UnityPy==1.25.4", "numpy==2.4.6"]
# ///
"""Compare the four GLBs directly with UnityPy's decoded source meshes.

Run with uv run --offline --script verify_source.py [GAME_ROOT].
No exporter imports, rendering, geometry edits, or writes to the game installation.
"""
import argparse
import hashlib
import json
from pathlib import Path
import struct

import numpy as np
import UnityPy
from UnityPy.helpers.MeshHelper import MeshHandler


BASE = Path(__file__).resolve().parent
LIMIT = dict(uvTwiceArea=1e-12, faceArea=1e-10, edgeLength=1e-7,
             planeDistance=1e-5, normalDot=0.999, insideTolerance=1e-9)


def require(test, detail):
    if not test:
        raise ValueError(detail)


def parse_glb(blob):
    magic, version, size, n, kind = struct.unpack_from("<4sIII4s", blob)
    require((magic, version, size, kind) == (b"glTF", 2, len(blob), b"JSON"), "Not a GLB 2.0 file")
    doc = json.loads(blob[20:20 + n])
    require(struct.unpack_from("<I4s", blob, 20 + n) == (len(blob) - 28 - n, b"BIN\0"), "Bad BIN")

    def read(index):
        a = doc["accessors"][index]
        v = doc["bufferViews"][a["bufferView"]]
        require(v["buffer"] == 0 and "sparse" not in a and "byteStride" not in v, "Dense packed data required")
        fmt = {5121: "u1", 5123: "<u2", 5125: "<u4", 5126: "<f4"}[a["componentType"]]
        width = {"VEC2": 2, "VEC3": 3, "SCALAR": 1}[a["type"]]
        offset = 28 + n + v.get("byteOffset", 0) + a.get("byteOffset", 0)
        return np.frombuffer(blob, fmt, width * a["count"], offset).reshape(-1, width)

    return doc, read


def metrics(xyz, indices, uv0):
    # Same thresholds as Blender game QA. UV area is measured before division by two.
    a, b, c = xyz.astype(float)[indices].transpose(1, 0, 2)
    areas = np.linalg.norm(np.cross(b - a, c - a), axis=1) / 2
    edges = np.vstack([indices[:, [i, (i + 1) % 3]] for i in range(3)])
    i, j = np.unique(np.sort(edges, axis=1), axis=0).T
    lengths = np.linalg.norm(xyz[i].astype(float) - xyz[j], axis=1)
    u, v = uv0.astype(float)[indices].transpose(2, 0, 1)
    uv_area2 = abs(np.sum(u * np.roll(v, -1, axis=1) - v * np.roll(u, -1, axis=1), axis=1))
    return dict(uv_zero_area_faces=int((uv_area2 < LIMIT["uvTwiceArea"]).sum()),
                degenerate_faces=int((areas < LIMIT["faceArea"]).sum()),
                zero_length_edges=int((lengths < LIMIT["edgeLength"]).sum()))


def compare(mesh, item, read, qa):
    require(mesh.m_Name == item["name"], "Source mesh name mismatch")
    raw = MeshHandler(mesh)
    raw.process()
    xyz = np.asarray(raw.m_Vertices, dtype=np.float32)
    uvs = {f"TEXCOORD_{k}": np.asarray(getattr(raw, f"m_UV{k}"), dtype=np.float32)
           for k in range(8) if getattr(raw, f"m_UV{k}") is not None}
    parts = raw.get_triangles()
    require(len(parts) == len(item["primitives"]), "Submesh count mismatch")
    errors, source, glb = [], [], []
    attrs = item["primitives"][0]["attributes"]
    for k, prim in enumerate(item["primitives"]):
        require(prim["attributes"] == attrs and prim.get("mode", 4) == 4, "Expected shared triangle attributes")
        source.append(np.array(parts[k], dtype=np.int64) + mesh.m_SubMeshes[k].baseVertex)
        glb.append(read(prim["indices"]).reshape(-1, 3))
        if not np.array_equal(source[-1], glb[-1][:, [0, 2, 1]]):
            errors.append(f"Index order or reflected winding differs in primitive {k}")
    source, glb = np.vstack(source), np.vstack(glb)
    positions = read(attrs["POSITION"])
    if not np.array_equal(xyz, positions * [-1, 1, 1]):
        errors.append("X-reflected positions differ")
    require(set(uvs) == {a for a in attrs if a.startswith("TEXCOORD_")}, "UV set mismatch")
    for key, uv in uvs.items():
        encoded = read(attrs[key])
        if not np.array_equal(uv[:, 0], encoded[:, 0]) or not np.array_equal(1 - uv[:, 1], encoded[:, 1]):
            errors.append(f"{key} differs after V flip")
    raw_metrics = metrics(xyz, source, uvs["TEXCOORD_0"])
    out_metrics = metrics(positions, glb, read(attrs["TEXCOORD_0"]))
    blender_metrics = {k: qa[k] for k in raw_metrics}
    result = dict(mesh=mesh.m_Name, pathID=item["extras"]["sourceMeshID"], vertices=len(xyz),
                  triangles=len(source), uvSets=len(uvs), exactAfterConversion=not errors,
                  errors=errors, source=raw_metrics, glb=out_metrics, blender=blender_metrics,
                  qaCountsMatch=raw_metrics == out_metrics == blender_metrics)
    return result, xyz[source].astype(float)


def close_pairs(left, right):
    # Check projected triangle centroids and three points 60% towards the corners.
    # The teeth meshes are tiny, so we can enumerate pairs without Blender's BVH.
    def normals(t):
        n = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
        return n / np.linalg.norm(n, axis=1)[:, None]

    n = normals(right)
    i, j = np.nonzero(normals(left) @ n.T >= LIMIT["normalDot"])
    center = left[i].mean(axis=1, keepdims=True)
    p = np.concatenate((center, center * 0.4 + left[i] * 0.6), axis=1)
    distance = np.einsum("ijk,ik->ij", p - right[j, 0, None], n[j])
    q = p - distance[:, :, None] * n[j, None]
    inside = abs(distance) <= LIMIT["planeDistance"]
    for k in range(3):
        edge = right[j, (k + 1) % 3] - right[j, k]
        side = np.cross(edge[:, None], q - right[j, k, None])
        inside &= np.einsum("ijk,ik->ij", side, n[j]) >= -LIMIT["insideTolerance"]
    for k in np.flatnonzero(inside.any(axis=1)):
        yield int(i[k]), int(j[k]), float(abs(distance[k, inside[k]]).min())


def teeth(parts, qa):
    canine, tooth = parts["cf_O_canine"], parts["cf_O_tooth"]
    require(canine[1] == tooth[1], "Different dental binding spaces")
    left, right = canine[0], tooth[0]
    unique = lambda t: {tuple(sorted(map(tuple, tri))) for tri in t}
    exact = len(unique(left) & unique(right))
    hits = {(i, j): d for i, j, d in close_pairs(left, right)}
    for j, i, d in close_pairs(right, left):
        hits[i, j] = min(d, hits.get((i, j), d))
    n = sum(r["tri_pairs"] for r in qa["zfighting"]
            if set(r["where"].split("<->")) == set(parts))
    return dict(sharedSingleJointAndBindPose=True, matchingTrianglesExact=exact,
                sourceNearPairs=len(hits), blenderNearPairs=n, qaCountMatches=n == len(hits),
                sourcePairs=[dict(canineIndex=i, toothIndex=j, minProbePlaneDistanceM=d)
                             for (i, j), d in sorted(hits.items())])


def sample(ab, name, qa):
    blob = (BASE / "samples" / (name + ".glb")).read_bytes()
    doc, read = parse_glb(blob)
    info = doc["asset"]["extras"]
    path = (ab / info["bundle"]).resolve()
    require(path.is_relative_to(ab / "chara") and path.suffix == ".unity3d", "Expected a character bundle")
    objects = {o.path_id: o for o in UnityPy.load(str(path)).objects}
    root = objects[int(info["rootGameObjectID"])].read()
    require(root.m_Name == info["root"], "Prefab mismatch")
    renderers, rows, dental = {}, [], {}

    def walk(go):
        for entry in go.m_Component:
            obj = objects[entry.component.path_id]
            if obj.type.name == "Transform":
                for child in obj.read().m_Children:
                    walk(objects[objects[child.path_id].read().m_GameObject.path_id].read())
            elif obj.type.name == "SkinnedMeshRenderer":
                renderers[go.m_Name] = obj.read()

    walk(root)
    nodes = [n for n in doc["nodes"] if "mesh" in n]
    require({n["name"] for n in nodes} == set(qa["objects"]), "QA object list mismatch")
    for node in nodes:
        key = node["name"]
        item = doc["meshes"][node["mesh"]]
        renderer = renderers[key]
        ptr = renderer.m_Mesh
        require(not ptr.file_id and str(ptr.path_id) == item["extras"]["sourceMeshID"], "Renderer reference")
        mesh = objects[ptr.path_id].read()
        result, tris = compare(mesh, item, read, qa["objects"][key])
        rows.append(result)
        if key in ("cf_O_tooth", "cf_O_canine"):
            bone, = renderer.m_Bones
            pose, = mesh.m_BindPose
            require(not any(renderer.m_BlendShapeWeights or []), "Expected neutral teeth")
            matrix = tuple(getattr(pose, f"e{i}{j}") for i in range(4) for j in range(4))
            dental[key] = tris, (bone.file_id, bone.path_id, matrix)
    report = dict(bundle=info["bundle"], root=info["root"], glbSHA256=hashlib.sha256(blob).hexdigest(),
                  meshes=rows, blenderQAPass=qa["pass"])
    if dental:
        report["teeth"] = teeth(dental, qa)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("game", nargs="?", type=Path, default=Path(r"E:\ILLGAMES\SamabakeScramble"))
    args = parser.parse_args()
    qa = json.loads((BASE / "data/mesh-qa.json").read_text("utf-8-sig"))
    samples = {k: sample((args.game / "abdata").resolve(), k, qa[k]) for k in ("body", "hair", "head", "top")}
    rows = [row for s in samples.values() for row in s["meshes"]]
    summary = dict(meshes=len(rows), vertices=sum(r["vertices"] for r in rows),
                   triangles=sum(r["triangles"] for r in rows), uvSets=sum(r["uvSets"] for r in rows),
                   allExactAfterConversion=all(r["exactAfterConversion"] for r in rows),
                   qaCountsMatch=all(r["qaCountsMatch"] for r in rows) and samples["head"]["teeth"]["qaCountMatches"])
    output = BASE / "data/source.json"
    require(not output.resolve().is_relative_to(args.game.resolve()), "Output must be outside installation")
    report = dict(summary=summary, thresholds=LIMIT, samples=samples)
    output.write_text(json.dumps(report, indent=2, ensure_ascii=False, allow_nan=False) + "\n", "utf8")
    print(json.dumps(summary))
    return int(not (summary["allExactAfterConversion"] and summary["qaCountsMatch"]))


if __name__ == "__main__":
    raise SystemExit(main())
