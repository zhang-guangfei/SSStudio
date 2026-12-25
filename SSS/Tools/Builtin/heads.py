# /// script
# requires-python = ">=3.11"
# dependencies = ["UnityPy==1.25.4", "numpy==2.4.6", "msgpack==1.2.4", "pillow==13.0.0"]
# ///
"""Register the two source head types with the 00 rig's expression indices.

uv run --offline --script builtin/heads.py "E:/ILLGAMES/svs package"
"""
import argparse
import base64
import json
import sqlite3
import sys
from hashlib import sha256
from io import BytesIO
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
LIB = ROOT / "SSS/abdata"
MANIFESTS = LIB / "source/manifests"
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT / "SSS/Tools/Calibration"))
from export_glb import GLB, Materials, PRESETS, Prefab, require
from audit_catalog import parse


def digest(data):
    return sha256(data).hexdigest()


def source_asset(db, root, bundle, kind, name):
    row, = db.execute("SELECT output, output_offset, output_size FROM assets "
                      "WHERE source=? AND type=? AND name=?", ("abdata/" + bundle, kind, name))
    path = (root / row[0]).resolve(strict=True)
    require(path.is_relative_to(root), "Unexpected source path")
    if kind == "MonoBehaviour":
        with path.open("rb") as src:
            src.seek(row[1])
            return json.loads(src.read(row[2]))[3]
    return path.read_bytes()


def joints(doc, mesh_index):
    node, = [n for n in doc["nodes"] if n.get("mesh") == mesh_index]
    return [doc["nodes"][i]["name"] for i in doc["skins"][node["skin"]]["joints"]]


def detail_map(db, src, bundle, objects, binding):
    # Keep the indexed PNG top-down. Stage 25 samples detail1 (face3) in
    # Unity UVs, so the portrait loader reverses rows at upload time.
    obj = objects[int(binding["pathID"])]
    require(obj.type.name == "Texture2D" and obj.assets_file.name == binding["cab"], "Wrong head mask")
    tex = obj.read()
    size = tex.m_Width, tex.m_Height
    require(tex.m_Name == binding["name"] and size == (binding["width"], binding["height"])
            and tex.m_ColorSpace == 1, "Head mask metadata mismatch")
    data = source_asset(db, src, bundle, "Texture2D", tex.m_Name)
    with Image.open(BytesIO(data)) as png:
        require(png.format == "PNG" and png.size == size, "Invalid mask PNG")
        require(png.convert("RGBA").tobytes() == tex.image.convert("RGBA").tobytes(), "Mask pixels differ")
    asset = digest(data) + ".png"
    path = LIB / "standard/textures" / asset
    if not path.exists():
        with path.open("xb") as stream:
            stream.write(data)
    require(path.read_bytes() == data, "Head mask content mismatch")
    return dict(asset=asset, encoding="srgb", width=size[0], height=size[1])


def align_head(doc, reference, bindings):
    # The same channel names occur in a different order on four renderers.
    # Move the accessor references and weights together, preserving every delta.
    require(len(doc["meshes"]) == len(reference["meshes"]) == 9, "Head mesh count")
    require(len(doc["materials"]) == len(reference["materials"]) == 8, "Head material count")
    remap = {}
    for i, (m, ref) in enumerate(zip(doc["meshes"], reference["meshes"])):
        name = m["name"]
        require(name == ref["name"], "Head mesh order")
        p, = m["primitives"]
        r, = ref["primitives"]
        require(p["material"] == r["material"], "Material slot " + name)
        require(p["attributes"].keys() >= r["attributes"].keys(), "Missing vertex attribute " + name)
        require(sorted(joints(doc, i)) == sorted(joints(reference, i)), "Skin layout " + name)
        names = m["extras"].get("targetNames", [])
        expected = ref["extras"].get("targetNames", [])
        require(sorted(names) == sorted(expected) and len(set(names)) == len(names), "Morph names " + name)
        if names != expected:
            order = [names.index(n) for n in expected]
            remap[name] = order
            p["targets"] = [p["targets"][j] for j in order]
            m["weights"] = [m["weights"][j] for j in order]
            m["extras"]["targetNames"] = list(expected)
        require(m.get("weights") == ref.get("weights"), "Expression defaults " + name)

    def rig(g):
        return {n["name"]: n for n in g["nodes"] if "transformPathID" in n.get("extras", {})}

    def hierarchy(g):
        return {g["nodes"][child]["name"]: n["name"] if n["name"] != g["asset"]["extras"]["root"]
                else "root" for n in g["nodes"] for child in n.get("children", [])}

    nodes, old = rig(doc), rig(reference)
    require(hierarchy(doc) == hierarchy(reference), "Rig hierarchy differs")
    require(all(rule["target"] in nodes for rule in bindings), "Unresolved head binding")
    offsets = {}
    for name in hierarchy(doc):
        node, base = nodes[name], old[name]
        require(all(node[k] == base[k] for k in ("scale", "rotation")), "Rig orientation " + name)
        delta = [v - w for v, w in zip(node["translation"], base["translation"])]
        if any(delta):
            offsets[name] = delta
    for rule in bindings:
        if rule["kind"] == "position" and rule["target"] in offsets:
            require(offsets[rule["target"]]["xyz".index(rule["axis"])] == 0,
                    "A driven rest axis requires a new curve " + rule["target"])
    return remap, offsets


def build(package):
    src = (package / "sources").resolve(strict=True)
    ab = (package / "SamabakeScramble/abdata").resolve(strict=True)
    catalog = "list/characustom/000_00.unity3d"
    localization = "localization/02/ui/10/100_00.unity3d"
    face = json.loads((MANIFESTS / "face-0000.json").read_bytes())
    db = sqlite3.connect((src / "00_Index/SVS.sqlite").as_uri() + "?mode=ro&immutable=1", uri=True)
    try:
        db.execute("PRAGMA trusted_schema=OFF")
        table = source_asset(db, src, catalog, "TextAsset", "bo_head[000_00]")
        cat, _, rows = parse(table)
        labels = source_asset(db, src, localization, "MonoBehaviour", "100_list_bo_head")
        names = {v["ID"]: v["Text"] for v in labels["Params"]}
        require(cat == 100 and set(rows) == set(names) == {0, 1}, "Unexpected head catalog")
        base = rows[0]
        heads = []
        for i, row in sorted(rows.items()):
            require(all(base[k] == row[k] for k in (5, 6, 34, 37, 61, 138)), "Head inputs differ")
            require(row[31] == f"chara/head/head_{i:02}.unity3d" and row[32] == f"p_cf_sv_head_{i:02}",
                    "Unexpected head source")
            path = ab / row[31]
            tables = Prefab.tables(path)
            fab = Prefab(path, row[32], None, tables)
            source = dict(bundle=row[31], root=row[32], rootGameObjectID=str(fab.trs[fab.root].m_GameObject.path_id))
            glb = GLB(source)
            report = fab.bake(glb, Materials(glb, ab, False, True), PRESETS["head"][2])
            if i == 0:
                reference = glb.doc
            order, offsets = align_head(glb.doc, reference, face["bindings"])
            data = glb.encode()
            asset = digest(data) + ".glb"
            dest = LIB / "standard/meshes" / asset
            if i == 0:
                require(asset == face["sources"]["head.glb"] + ".glb", "00 head changed")
            elif not dest.exists():
                with dest.open("xb") as stream:
                    stream.write(data)
            require(dest.read_bytes() == data, "Head content mismatch")
            thumb = source_asset(db, src, row[67], "Texture2D", row[68])
            require(thumb.startswith(b"\x89PNG\r\n\x1a\n"), "Invalid head thumbnail")
            main = glb.doc["materials"][0]
            textures = main["extras"]["textures"]
            mask = detail_map(db, src, row[31], tables[0], textures["_Detail_mask_01"])
            heads.append(dict(
                id=i, name=names[i], asset=asset, bytes=len(data),
                detailMap=mask,
                thumbnail="data:image/png;base64," + base64.b64encode(thumb).decode("ascii"),
                source={**source, "sha256": digest(path.read_bytes()), "preset": row[126],
                        "thumbnail": row[68], "thumbnailBundle": row[67]},
                material=main["name"], textures={k: v["name"] for k, v in textures.items() if "name" in v},
                vertices=sum(v["vertices"] for v in report), triangles=sum(v["triangles"] for v in report),
                morphs=sum(v["morphs"] for v in report), skins=len(glb.doc["skins"]),
                sourceMorphIndices=order, restTranslationDelta=offsets, renderers=report))
    finally:
        db.close()
    return dict(version=1, heads=heads, catalog=catalog, catalogSHA256=digest(table), localization=localization,
                shape=base[61], shapeBundle=base[138], albedo=base[34], albedoBundle=base[37],
                mask=base[6], maskBundle=base[5])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("package", type=Path)
    result = build(parser.parse_args().package)
    output = MANIFESTS / "heads-0000.json"
    output.write_bytes((json.dumps(result, ensure_ascii=False, indent=2) + "\n").encode())
    for entry in result["heads"]:
        print(entry["name"], entry["asset"], entry["vertices"], entry["morphs"])
