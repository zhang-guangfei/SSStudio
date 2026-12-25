# /// script
# requires-python = ">=3.11"
# dependencies = ["UnityPy==1.25.4", "numpy==2.4.6"]
# ///
"""Inspect one Unity prefab and convert selected renderers to a local glTF 2.0 file.

Only reads bundles under abdata/chara. With no --out, run all conversion checks
in memory. This is a prefab reader, not a card evaluator or a shader emulator.
"""
import argparse
from io import BytesIO
import json
from pathlib import Path
import struct

import numpy as np
import UnityPy
from UnityPy.helpers.MeshHelper import MeshHandler
from UnityPy.helpers.ResourceReader import get_resource_data


PRESETS = {
    "head": ("head/head_00", "p_cf_sv_head_00", [
        "cf_O_face", "cf_O_mayuge", "cf_O_eyelash_up", "cf_O_eyelid", "cf_O_hitomi_L",
        "cf_O_hitomi_R", "cf_O_canine", "cf_O_tooth", "o_tango"]),
    "body": ("body/body_00", "p_cf_sv_body_00", ["o_body"]),
    "hair": ("bo_hair_s_000_00", "p_cf_hair_s_01_00", ["hair_s_o_01_00"]),
    "top": ("co_top_005_00", "p_cf_top_dirndltops00", [
        "o_top_dirndltops00_a", "o_top_dirndltops00_a_alpha", "o_top_dirndltops00_op1"]),
}
MIRROR = np.diag([-1., 1., 1., 1.])


def require(ok, msg):
    if not ok:
        raise ValueError(msg)


def xyz(v):
    return [v.x, v.y, v.z]


def unit(v):
    n = np.linalg.norm(v, axis=-1, keepdims=True)
    require(np.isfinite(n).all() and (n > 1e-10).all(), "Invalid direction")
    return v / n


def transform(t):
    p = xyz(t.m_LocalPosition)
    p[0] *= -1
    s = xyz(t.m_LocalScale)
    q = t.m_LocalRotation
    x, y, z, w = unit([q.x, -q.y, -q.z, q.w]).tolist()
    mat = np.eye(4)
    mat[:3, :3] = np.array([
        [1-2*y*y-2*z*z, 2*x*y-2*z*w, 2*x*z+2*y*w],
        [2*x*y+2*z*w, 1-2*x*x-2*z*z, 2*y*z-2*x*w],
        [2*x*z-2*y*w, 2*y*z+2*x*w, 1-2*x*x-2*y*y],
    ]) * s
    mat[:3, 3] = p
    return dict(translation=p, rotation=[x, y, z, w], scale=s), mat


class GLB:
    def __init__(self, source):
        self.data = bytearray()
        self.doc = dict(asset=dict(version="2.0", generator="SSStudio prefab study",
                                   extras=source), scene=0, scenes=[dict(nodes=[])])

    def add(self, key, obj):
        entries = self.doc.setdefault(key, [])
        entries.append(obj)
        return len(entries) - 1

    def view(self, raw, target=None):
        desc = dict(buffer=0, byteOffset=len(self.data), byteLength=len(raw))
        if target:
            desc["target"] = target
        self.data.extend(raw)
        self.data.extend(b"\0" * (-len(self.data) % 4))
        return self.add("bufferViews", desc)

    def array(self, data, kind, fmt="f", target=34962, bounds=False, normalized=False):
        a = np.asarray(data, dtype="<" + fmt)
        width = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[kind]
        require(a.size == len(a)*width and len(a) and np.isfinite(a).all(), "Invalid accessor")
        acc = dict(bufferView=self.view(a.tobytes(), target), type=kind, count=len(a),
                   componentType={"f": 5126, "H": 5123, "I": 5125, "B": 5121}[fmt])
        if bounds:
            acc.update(min=a.min(axis=0).tolist(), max=a.max(axis=0).tolist())
        if normalized:
            acc["normalized"] = True
        return self.add("accessors", acc)

    def encode(self):
        self.doc["buffers"] = [dict(byteLength=len(self.data))]
        meta = json.dumps(self.doc, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode()
        meta += b" " * (-len(meta) % 4)
        parts = [struct.pack("<4sII", b"glTF", 2, 28+len(meta)+len(self.data)),
                 struct.pack("<I4s", len(meta), b"JSON"), meta,
                 struct.pack("<I4s", len(self.data), b"BIN\0"), self.data]
        return b"".join(parts)


def channels(mesh):
    vd = mesh.m_VertexData
    n = vd.m_VertexCount
    block = vd.m_DataSize
    external = mesh.m_StreamData
    if external.size:
        sf = mesh.object_reader.assets_file
        filename = external.path.split("/")[-1]
        require(filename in sf.parent.files and sf.environment.get_cab(filename) is not None,
                "Vertex data not found in the same bundle")
        block = get_resource_data(external.path, sf, external.offset, external.size)
        require(len(block) == external.size, "Truncated vertex stream")
    require(n and block and not mesh.m_MeshCompression, "Unsupported vertex compression")
    streams = MeshHandler(mesh).get_streams(vd.m_Channels, n)
    result = {}
    for i, ch in enumerate(vd.m_Channels):
        width = ch.dimension & 0xF
        if not width:
            continue
        fmt = {0: "<f4", 1: "<f2", 2: "u1", 10: "<u4", 11: "<i4"}.get(ch.format)
        require(fmt, f"Unsupported channel format {i}/{ch.format}")
        stream = streams[ch.stream]
        if i == 1 and width == 4:
            width = 3  # Padded half-precision normal stream
        require(ch.offset+np.dtype(fmt).itemsize*width <= stream.stride, "Bad channel stride")
        raw = np.ndarray((n, width), dtype=fmt, buffer=block,
                         offset=stream.offset+ch.offset, strides=(stream.stride, np.dtype(fmt).itemsize))
        result[i] = raw.astype(np.float32 if ch.format < 2 else np.int64)
    return result


def geometry(glb, c):
    a = {}
    for slot, label in ((0, "POSITION"), (1, "NORMAL"), (2, "TANGENT")):
        if slot not in c:
            continue
        v = c[slot]
        v[:, 0] *= -1
        if slot:
            v[:, :3] = unit(v[:, :3])
        # Reflection and V flip each reverse tangent handedness, cancelling out.
        if slot == 2:
            require((abs(v[:, 3]) == 1).all(), "Unexpected tangent sign")
        a[label] = glb.array(v, "VEC4" if slot == 2 else "VEC3", bounds=slot == 0)
    require("POSITION" in a, "No vertex positions")
    for i in range(4, 12):
        if i in c:
            require(c[i].shape[1] == 2 and (i == 4 or i-1 in c), "Unsupported UV layout")
            c[i][:, 1] = 1-c[i][:, 1]
            a[f"TEXCOORD_{i-4}"] = glb.array(c[i], "VEC2")
    # Toon vertex colours may encode masks. Do not multiply them into base colour.
    if 3 in c:
        require(c[3].dtype.kind == "i" and c[3].min() >= 0 and c[3].max() <= 255, "Colour format")
        a["_UNITY_COLOR"] = glb.array(c[3], "VEC4", "B", normalized=True)
    return a


def skin_attributes(glb, c, slots):
    j = c[13]
    require(slots <= 65535 and j.dtype.kind == "i", "Joint index format")
    if 12 not in c:
        require(j.shape[1] == 1, "No weights for multi-index stream")
        j = np.pad(j, ((0, 0), (0, 3)))
        w = np.zeros(j.shape, dtype=np.float32)
        w[:, 0] = 1
    else:
        w = c[12]
        if w.shape == j.shape and 0 < j.shape[1] < 4:
            padding = ((0, 0), (0, 4-j.shape[1]))
            j, w = np.pad(j, padding), np.pad(w, padding)
    require(w.shape == j.shape == (len(j), 4) and (w >= 0).all(), "Invalid weights")
    err = float(abs(w.sum(axis=1)-1).max())
    require(err < 1e-4, f"Unnormalised weights ({err})")
    w /= w.sum(axis=1, keepdims=True)
    j[w == 0] = 0
    require(j.min() >= 0 and j.max() < slots, "Invalid bone reference")
    attrs = dict(JOINTS_0=glb.array(j, "VEC4", "H"), WEIGHTS_0=glb.array(w, "VEC4"))
    stats = dict(
        bindSlots=slots, usedSlots=int(np.unique(j[w > 1e-6]).size), weightSumError=err,
        singleIndex=12 not in c, influenceHistogram=np.bincount((w > 1e-6).sum(axis=1), minlength=5).tolist())
    return attrs, stats, np.unique(j[w > 0])


def morphs(glb, mesh, renderer):
    shapes = mesh.m_Shapes
    names, targets, weights = [], [], []
    for i, channel in enumerate(shapes.channels):
        k = channel.frameIndex
        frame = shapes.shapes[k]
        require(channel.frameCount == 1 and shapes.fullWeights[k] > 0, "Multi-frame morph")
        rows = shapes.vertices[frame.firstVertex:frame.firstVertex+frame.vertexCount]
        ids = [r.index for r in rows]
        require(len(set(ids)) == len(rows) == frame.vertexCount, "Malformed sparse morph")
        attrs = {}
        for label, field, enabled in [("POSITION", "vertex", True), ("NORMAL", "normal", frame.hasNormals),
                                     ("TANGENT", "tangent", frame.hasTangents)]:
            if not enabled:
                continue
            delta = np.zeros((mesh.m_VertexData.m_VertexCount, 3), dtype=np.float32)
            if rows:
                delta[ids] = [xyz(getattr(row, field)) for row in rows]
            delta[:, 0] *= -1
            attrs[label] = glb.array(delta, "VEC3", bounds=label == "POSITION")
        names.append(channel.name)
        targets.append(attrs)
        initial = getattr(renderer, "m_BlendShapeWeights", None) or []
        weights.append(initial[i]/shapes.fullWeights[k] if i < len(initial) else 0.)
    return names, targets, weights


def triangles(mesh):
    require(mesh.m_IndexFormat in (0, 1), "Unsupported index format")
    raw = bytes(mesh.m_IndexBuffer)
    fmt = ("<u2", "<u4")[mesh.m_IndexFormat]
    for part in mesh.m_SubMeshes:
        require(part.topology == 0 and part.indexCount % 3 == 0, "Only triangles supported")
        idx = np.frombuffer(raw, fmt, part.indexCount, part.firstByte).astype(np.int64) + part.baseVertex
        require(idx.min() >= 0 and idx.max() < mesh.m_VertexData.m_VertexCount, "Invalid index")
        yield idx.reshape(-1, 3)[:, [0, 2, 1]].reshape(-1)


def get_ref(p):
    cab = p.assetsfile.externals[p.file_id-1].path.split("/")[-1] if p.file_id else p.assetsfile.name
    return (cab, str(p.path_id))


class Materials:
    def __init__(self, glb, ab, include_texture, head):
        self.glb, self.textured = glb, include_texture
        self.cache, self.external, self.records = {}, {}, []
        if head:
            for path in sorted((ab / "chara/head/mat").glob("*/000.unity3d")):
                if path.parent.name == "create":
                    continue
                for o in UnityPy.load(str(path)).objects:
                    if o.type.name == "Material":
                        self.external[(o.assets_file.name, str(o.path_id))] = o.read()

    def add(self, p):
        key = get_ref(p)
        if key in self.cache:
            return self.cache[key]
        mat = self.external.get(key) if p.file_id else p.read()
        record = dict(cab=key[0], pathID=key[1], resolved=bool(mat), textures={})
        name = mat.m_Name if mat else "external_" + key[1]
        pbr = dict(metallicFactor=0., roughnessFactor=.8)
        if mat:
            for slot, value in mat.m_SavedProperties.m_TexEnvs:
                tex = value.m_Texture
                if not tex.path_id:
                    continue
                cab, pid = get_ref(tex)
                rec = record["textures"][slot] = dict(cab=cab, pathID=pid)
                if tex.file_id:
                    continue
                img = tex.read()
                rec.update(name=img.m_Name, width=img.m_Width, height=img.m_Height, format=img.m_TextureFormat)
                if self.textured and slot == "_Create_main_texture":
                    stream = BytesIO()
                    img.image.save(stream, format="PNG")
                    view = self.glb.view(stream.getvalue())
                    source = self.glb.add("images", dict(name=img.m_Name, mimeType="image/png", bufferView=view))
                    pbr["baseColorTexture"] = dict(index=self.glb.add("textures", dict(source=source)))
                    rec["usedAsBaseColor"] = True
        record["name"] = name
        self.records.append(record)
        index = self.glb.add("materials", dict(name=name, pbrMetallicRoughness=pbr, extras=record))
        self.cache[key] = index
        return index


class Prefab:
    @staticmethod
    def tables(path):
        env = UnityPy.load(str(path))
        objects = {o.path_id: o for o in env.objects}
        gos = {k: o.read() for k, o in objects.items() if o.type.name == "GameObject"}
        trs = {k: o.read() for k, o in objects.items() if o.type.name == "Transform"}
        by_id = {t.m_GameObject.path_id: k for k, t in trs.items() if not t.m_Father.path_id}
        return objects, gos, trs, by_id

    def __init__(self, path, root_name, root_id, tables=None):
        objects, gos, trs, by_id = tables or self.tables(path)
        roots = [k for go_id, k in by_id.items() if (root_id is None or go_id == root_id) and
                 (root_name is None or gos[go_id].m_Name == root_name)]
        require(len(roots) == 1, f"Found {len(roots)} matching roots. Specify --root-id from roots.csv")
        self.root = roots[0]
        self.trs, self.names, self.world, self.local, self.parts = trs, {}, {}, {}, []

        def visit(key, parent, active):
            require(key not in self.names, "Cyclic transform tree")
            t = trs[key]
            go = gos[t.m_GameObject.path_id]
            self.names[key] = go.m_Name
            active = bool(active and go.m_IsActive)
            self.local[key], local = transform(t)
            self.world[key] = parent @ local
            components = [objects[c.component.path_id] for c in go.m_Component]
            for obj in components:
                if obj.type.name not in ("MeshFilter", "SkinnedMeshRenderer"):
                    continue
                component = obj.read()
                mr = component if obj.type.name == "SkinnedMeshRenderer" else next(
                    (x.read() for x in components if x.type.name == "MeshRenderer"), None)
                self.parts.append((key, component.m_Mesh, mr, bool(active and mr and mr.m_Enabled)))
            for child in t.m_Children:
                visit(child.path_id, self.world[key], active)

        visit(self.root, np.eye(4), True)

    def bake(self, glb, materials, selected):
        if selected:
            for name in selected:
                require(sum(self.names[k] == name for k, *_ in self.parts) == 1,
                        f"Missing or ambiguous renderer {name}")
        mapping, cache, rows = {}, {}, []
        scene = glb.doc["scenes"][0]["nodes"]

        def add_node(key):
            if key in mapping:
                return mapping[key]
            require(key in self.names, "Transform outside selected root")
            tr = self.trs[key]
            if key == self.root:
                children = scene
            else:
                parent = add_node(tr.m_Father.path_id)
                children = glb.doc["nodes"][parent].setdefault("children", [])
            node = dict(name=self.names[key], **self.local[key], extras=dict(transformPathID=str(key)))
            mapping[key] = glb.add("nodes", node)
            children.append(mapping[key])
            return mapping[key]

        for key, ptr, mr, active in self.parts:
            name = self.names[key]
            if selected and name not in selected:
                continue
            require(ptr.path_id and not ptr.file_id, f"{name}: mesh is not local")
            mesh = ptr.read()
            c = channels(mesh)
            attrs = geometry(glb, c)
            row = dict(renderer=name, mesh=mesh.m_Name, pathID=str(ptr.path_id), prefabEnabled=active,
                       vertices=len(c[0]), uvSets=sum(4 <= i < 12 for i in c), triangles=0)
            bones = getattr(mr, "m_Bones", None) or []
            if bones:
                require(all(b.path_id and not b.file_id for b in bones), "Non-local bone")
                require(len(bones) == len(mesh.m_BindPose), "Bind pose count")
                sk, info, used = skin_attributes(glb, c, len(bones))
                row.update(info)
                attrs.update(sk)
                joints = [add_node(b.path_id) for b in bones]
                require(len(set(joints)) == len(joints), "Duplicate skin joint")
                ibm = np.array([[[getattr(m, f"e{i}{j}") for j in range(4)] for i in range(4)]
                                for m in mesh.m_BindPose])
                ibm = MIRROR @ ibm @ MIRROR
                worlds = np.array([self.world[b.path_id] for b in bones])
                matrices = worlds @ ibm
                error = float(np.abs(matrices - self.world[key]).max())
                row["maxBindMatrixError"] = error
                if error >= 1e-3:
                    # Accessories may have a common offset in all active skin matrices.
                    # Keep it once in the skin. Never bake in the renderer transform again.
                    spread = float(np.abs(matrices[used] - matrices[used[0]]).max())
                    require(spread < 1e-5, f"{name}: rest matrices disagree ({spread:.5g})")
                    row["bindNote"] = "Renderer differs from skin. Kept original joint transforms and inverse bind matrices."
                    row["activeMatrixSpread"] = spread
                sig = tuple(joints), ibm.tobytes()
                if sig not in cache:
                    matrices = glb.array(ibm.transpose(0, 2, 1), "MAT4", target=None)
                    cache[sig] = glb.add("skins", dict(joints=joints, inverseBindMatrices=matrices,
                                                      skeleton=add_node(self.root)))
                # Skin matrices are in scene space. A parent here would be ignored by glTF.
                node = dict(name=name, skin=cache[sig])
                scene.append(glb.add("nodes", node))
            else:
                require(13 not in c, "Missing skeleton for weighted mesh")
                rigid_node = add_node(key)
                node = glb.doc["nodes"][rigid_node]
            names, targets, weights = morphs(glb, mesh, mr)
            row.update(morphs=len(names), materials=[])
            obj = dict(name=mesh.m_Name, primitives=[], extras=dict(sourceMeshID=str(ptr.path_id)))
            if targets:
                obj["extras"]["targetNames"] = names
                obj["weights"] = weights
            mats = mr.m_Materials if mr else []
            for part, idx in enumerate(triangles(mesh)):
                accessor = glb.array(idx, "SCALAR", "H" if idx.max() < 65535 else "I", 34963)
                prim = dict(attributes=attrs, indices=accessor)
                if targets:
                    prim["targets"] = targets
                if part < len(mats) and mats[part].path_id:
                    prim["material"] = materials.add(mats[part])
                    row["materials"].append(materials.records[prim["material"]]["name"])
                obj["primitives"].append(prim)
                row["triangles"] += len(idx)//3
            node["mesh"] = glb.add("meshes", obj)
            rows.append(row)
        require(rows, "No renderers found")
        if self.names[self.root] == "p_cf_sv_body_00":
            for k, name in self.names.items():
                if name == "cf_s_headlink":
                    add_node(k)
        return rows


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--game", type=Path, default=Path(r"E:\ILLGAMES\SamabakeScramble"))
    opt = ap.add_mutually_exclusive_group(required=True)
    opt.add_argument("--preset", choices=PRESETS)
    opt.add_argument("--bundle", help="Path relative to abdata, e.g. chara/head/head_00.unity3d")
    ap.add_argument("--root", help="Exact GameObject name")
    ap.add_argument("--root-id", type=int, help="GameObject path_id, signed 64-bit")
    ap.add_argument("--renderer", action="append", help="Select an exact renderer name, repeatable")
    ap.add_argument("--list", action="store_true", help="Only list renderer names and source IDs")
    ap.add_argument("--base-texture", action="store_true", help="Include local _Create_main_texture as PNG")
    ap.add_argument("--out", type=Path, help="New *.glb outside the game. Also writes *.json")
    args = ap.parse_args()
    root, selected = args.root, []
    if args.preset:
        require(root is None and args.root_id is None, "Choose a preset or supply --bundle and a root")
        stem, root, selected = PRESETS[args.preset]
        bundle = "chara/" + stem + ".unity3d"
    else:
        require(root is not None or args.root_id is not None, "Specify --root or --root-id")
        bundle = args.bundle
    game = args.game.resolve()
    ab = game / "abdata"
    path = (ab / bundle).resolve()
    require(path.is_relative_to(ab/"chara") and path.suffix == ".unity3d" and path.is_file(),
            "Must point to a file in abdata/chara")
    if args.out:
        dest = args.out.resolve()
        side = dest.with_suffix(".json")
        require(not dest.is_relative_to(game) and dest.suffix == ".glb", "Choose *.glb outside the game")
        require(not dest.exists() and not side.exists(), "Choose a new name. Output already exists")
    fab = Prefab(path, root, args.root_id)
    source = dict(bundle=path.relative_to(ab).as_posix(), root=fab.names[fab.root],
                  rootGameObjectID=str(fab.trs[fab.root].m_GameObject.path_id))
    if args.list:
        print(json.dumps(dict(**source, renderers=[
            dict(name=fab.names[k], fileID=p.file_id, meshID=str(p.path_id), prefabEnabled=active)
            for k, p, _, active in fab.parts]), indent=2, ensure_ascii=False))
        return
    glb = GLB(source)
    materials = Materials(glb, ab, args.base_texture, path.parent == ab/"chara/head")
    rows = fab.bake(glb, materials, args.renderer or selected)
    data = glb.encode()
    totals = {k: sum(r[k] for r in rows) for k in ("vertices", "triangles", "morphs")}
    totals.update({k: len(glb.doc.get(k, [])) for k in ("nodes", "meshes", "skins", "materials", "images")})
    totals["jointNodes"] = len({i for s in glb.doc.get("skins", []) for i in s["joints"]})
    report = dict(**source, totals=totals, bytes=len(data), renderers=rows, materials=materials.records)
    if args.out:
        dest.parent.mkdir(parents=True, exist_ok=True)
        with dest.open("xb") as f:
            f.write(data)
        with side.open("x", encoding="utf-8") as f:
            json.dump(report, f, ensure_ascii=False, indent=2)
            f.write("\n")
        print(dest, totals)
    else:
        print(json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
