"""Compare the submitted GLBs with a local SVS metadata index.

Only the numeric rig comparison, renderer identifiers and camera metadata
enter the build. Never read mesh, texture, animation or shader payloads.
"""
import argparse
import hashlib
import json
import math
import sqlite3
import struct
import zipfile
from pathlib import Path

workspace = Path(__file__).resolve().parents[3]
library = workspace / "SSS/abdata/source"
upload = library / "models/0000/edited/samples.zip"
destination = library / "manifests/rig-0000.json"
references = workspace / "SSS/Tools/Calibration/references.json"


def check(condition, message):
    if not condition:
        raise ValueError(message)


class GeometryIndex:
    def __init__(self, directory):
        self.root = directory.resolve(strict=True)
        self.metadata = (self.root / "08_Structure").resolve(strict=True)
        db = (self.root / "00_Index/SVS.sqlite").resolve(strict=True)
        check(db.is_relative_to(self.root) and self.metadata.is_relative_to(self.root), "Unexpected source directory")
        self.connection = sqlite3.connect(db.as_uri() + "?mode=ro&immutable=1", uri=True)
        self.connection.row_factory = sqlite3.Row
        self.connection.execute("PRAGMA trusted_schema=OFF")
        self.connection.execute("PRAGMA query_only=ON")
        self.handles = {}

    def rows(self, source, kind, container=None):
        query = "SELECT * FROM assets WHERE source=? AND type=?"
        args = [source, kind]
        if container:
            query += " AND container=?"
            args.append(container)
        return self.connection.execute(query, args)

    def read(self, row):
        filename = row["output"]
        if filename not in self.handles:
            p = (self.root / filename).resolve(strict=True)
            check(p.is_relative_to(self.metadata) and p.suffix == ".jsonl", "Expected structure record")
            self.handles[filename] = p.open("rb")
        file = self.handles[filename]
        check(0 <= row["output_offset"] and 0 < row["output_size"] <= 4194304, "Invalid record size")
        file.seek(row["output_offset"])
        cab, kind, pid, data = json.loads(file.read(row["output_size"]))
        check((cab, kind, str(pid)) == (row["container"], row["type"], row["path_id"]), "Structure index mismatch")
        return data

    def close(self):
        for file in self.handles.values():
            file.close()
        self.connection.close()


def validate_part(db, archive, part, index):
    raw = archive.read(part + ".glb")
    glb = json.loads(raw[20:20 + struct.unpack_from("<I", raw, 12)[0]])
    side = json.loads(archive.read(part + ".json"))
    source = "abdata/" + side["bundle"]
    cab = glb["materials"][0]["extras"]["cab"]
    file = index["files"][cab.lower()]
    check(file["bundle"] == side["bundle"], "Bundle mismatch: " + part)
    root, = [r for r in index["roots"] if r["cab"] == cab.lower() and r["id"] == side["rootGameObjectID"]]
    root_renderers = {r["id"] for r in root["renderers"]}
    containers = [cab.lower(), *file["external"]]
    material_ids = []
    for mat in glb["materials"]:
        m = mat["extras"]
        key = m["cab"].lower()
        origin = "abdata/" + index["files"][key]["bundle"]
        matches = [r for r in db.rows(origin, "Material", m["cab"]) if r["path_id"] == m["pathID"]]
        check(len(matches) == 1 and matches[0]["name"] == mat["name"], "Material mismatch: " + mat["name"])
        material_ids.append((key, m["pathID"]))
    nodes = glb["nodes"]
    ids = {i: n["extras"]["transformPathID"] for i, n in enumerate(nodes) if "transformPathID" in n.get("extras", {})}
    parent = {j: i for i, n in enumerate(nodes) for j in n.get("children", [])}
    transforms = {r["path_id"]: r for r in db.rows(source, "Transform", cab)}
    error = 0
    for i, pid in ids.items():
        tr = db.read(transforms[pid])
        check(tr["m_Father"]["m_FileID"] == 0, "Unexpected external hierarchy")
        if not tr["m_Father"]["m_PathID"]:
            check(str(tr["m_GameObject"]["m_PathID"]) == root["id"], "Wrong prefab root: " + part)
        check(str(tr["m_Father"]["m_PathID"]) == ids.get(parent.get(i), "0"), "Hierarchy mismatch: " + nodes[i]["name"])
        # Unity to glTF reflection about X. Quaternions q and -q are equivalent.
        for attr, field, signs in (("translation", "m_LocalPosition", (-1, 1, 1)),
                                   ("rotation", "m_LocalRotation", (1, -1, -1, 1)),
                                   ("scale", "m_LocalScale", (1, 1, 1))):
            a = [s * tr[field][k] for s, k in zip(signs, "xyzw")]
            b = nodes[i][attr]
            check(len(a) == len(b) and all(map(math.isfinite, a+b)), "Invalid transform")
            if attr == "rotation" and sum(x*y for x, y in zip(a, b)) < 0:
                a = [-x for x in a]
            error = max(error, max(abs(x-y) for x, y in zip(a, b)))
    check(error < 1e-5, "Rest transform drift in " + part)
    renders = [(r["path_id"], db.read(r)) for r in db.rows(source, "SkinnedMeshRenderer", cab)
               if r["path_id"] in root_renderers]
    meshes = {r["path_id"] for r in db.rows(source, "Mesh", cab)}
    render_ids = [None] * len(glb["meshes"])
    joints = set()
    slots = 0
    for n in nodes:
        if "mesh" not in n:
            continue
        mesh = n["mesh"]
        indices = glb["skins"][n["skin"]]["joints"]
        joints.update(indices)
        slots += len(indices)
        palette = [ids[i] for i in indices]
        materials = [material_ids[p["material"]] for p in glb["meshes"][mesh]["primitives"]]
        mesh_id = side["renderers"][mesh]["pathID"]
        check(mesh_id in meshes, "Mesh missing from its source container")
        candidates = [pid for pid, r in renders if r["m_Mesh"]["m_FileID"] == 0 and str(r["m_Mesh"]["m_PathID"]) == mesh_id
                      and all(b["m_FileID"] == 0 for b in r["m_Bones"])
                      and [str(b["m_PathID"]) for b in r["m_Bones"]] == palette
                      and all(0 <= m["m_FileID"] < len(containers) for m in r["m_Materials"])
                      and [(containers[m["m_FileID"]], str(m["m_PathID"])) for m in r["m_Materials"]] == materials]
        check(len(candidates) == 1, "Ambiguous renderer in " + part)
        render_ids[mesh] = candidates[0]
    check(all(render_ids) and len(set(render_ids)) == len(render_ids), "Incomplete renderer set")
    # A palm, shoulder or facial pivot may have no weights of its own.
    ancestors = set()
    for i in joints:
        while i in parent and parent[i] not in ancestors:
            i = parent[i]
            ancestors.add(i)
    return dict(transforms=len(ids), weightedJoints=len(joints), paletteSlots=slots,
                materials=len(material_ids), externalMaterials=sum(c != cab.lower() for c, _ in material_ids),
                renderers=render_ids, maxRestError=error, verifiedPivots=sorted((ancestors-joints) & ids.keys()))


def editor(db):
    root = "SamabakeScramble_Data/"
    build, = db.rows(root + "globalgamemanagers", "BuildSettings")
    level, = [i for i, f in enumerate(db.read(build)["scenes"]) if f.endswith("/CustomScene.unity")]
    scene = root + "level" + str(level)
    cameras = []
    for source, wanted in [(scene, ("MainCamera",)), ("abdata/custom/ui.unity3d", ("FaceCamera", "FaceCameraEffect"))]:
        objects = {(r["container"], r["path_id"]): r for r in db.rows(source, "GameObject")}
        for row in db.rows(source, "Camera"):
            camera = db.read(row)
            obj = db.read(objects[row["container"], str(camera["m_GameObject"]["m_PathID"])])
            if obj["m_Name"] in wanted:
                check(not camera["orthographic"], "Editor camera projection changed")
                cameras.append(dict(name=obj["m_Name"], fov=camera["field of view"], active=bool(obj["m_IsActive"]),
                                    near=round(camera["near clip plane"], 6), far=camera["far clip plane"]))
    check(len(cameras) == 3 and len({c["fov"] for c in cameras}) == 1, "Editor cameras disagree")
    lights = [db.read(r) for r in db.rows(scene, "Light")]
    return dict(level=level, cameras=cameras, fov=cameras[0]["fov"],
                directionalLights=sum(light["m_Type"] == 1 for light in lights))


def run(directory):
    digest = hashlib.sha256(upload.read_bytes()).hexdigest()
    check(digest == "9b7e3498d2f91bcf5d114a1508b69ab8c74f91ca6495d307fd74fc8514a4ae5e", "Unexpected sample release")
    db = GeometryIndex(directory)
    try:
        index = json.loads(references.read_bytes())
        with zipfile.ZipFile(upload) as archive:
            parts = {part: validate_part(db, archive, part, index) for part in ("body", "head", "hair", "top")}
        report = dict(format="charaAuto.RigCheck", version=1, sampleDigest=digest, parts=parts, editor=editor(db))
    finally:
        db.close()
    temp = destination.with_suffix(".tmp")
    temp.write_text(json.dumps(report, indent=2) + "\n", encoding="utf8")
    temp.replace(destination)
    print(destination.name, sum(x["transforms"] for x in parts.values()), "transforms,", report["editor"]["fov"], "degrees")


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("directory", type=Path)
    run(cli.parse_args().directory)
