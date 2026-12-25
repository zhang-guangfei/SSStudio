# /// script
# requires-python = ">=3.11"
# dependencies = ["UnityPy==1.25.4", "numpy==2.4.6"]
# ///
"""Bake accessory parent transforms relative to the retained 00 body rig."""
from argparse import ArgumentParser
from contextlib import ExitStack
import json
from pathlib import Path
import struct
import sys
from zipfile import ZipFile

import numpy as np
import UnityPy

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "SSS/Tools/Calibration"))
from export_glb import transform, require


def rig_names():
    archive = ROOT / "SSS/abdata/source/models/0000/edited/samples.zip"
    with ZipFile(archive) as models:
        data = models.read("body.glb")
    doc = json.loads(data[20:20 + struct.unpack_from("<I", data, 12)[0]])
    parents = {child: i for i, node in enumerate(doc["nodes"]) for child in node.get("children", [])}
    kept = set()
    for child in doc["skins"][0]["joints"]:
        while child is not None and child not in kept:
            kept.add(child)
            child = parents.get(child)
    names = {doc["nodes"][i]["name"] for i in kept}
    require(len(names) == len(kept) and {"cf_s_headlink", "cf_j_root"} <= names, "00 rig changed")
    return names


def read_anchors(sources, section, anchors):
    parent = sources / "01_Unity/abdata/chara" / section / "bone/000.unity3d"
    main_file, = (p for p in parent.glob("CAB-*") if not p.suffix)
    with ExitStack() as stack:
        environment = UnityPy.Environment()
        environment.load_file(stack.enter_context(main_file.open("rb")), name=main_file.name)
        objects = list(environment.objects)
        transforms = {o.path_id: o.read() for o in objects if o.type.name == "Transform"}
        game_objects = {o.path_id: o.read().m_Name for o in objects if o.type.name == "GameObject"}
        names = {k: game_objects[t.m_GameObject.path_id] for k, t in transforms.items()}
        for node, name in names.items():
            if not name.startswith("a_n_"):
                continue
            chain = []
            while node:
                require(node not in chain, "Cyclic accessory node")
                chain.append(node)
                node = transforms[node].m_Father.path_id
            if names[chain[-1]] != f"p_cf_sv_{section}_bone_00":
                continue
            # Head body parts are siblings attached to the same head link.
            # Body anchors use the nearest weighted joint or upstream pivot.
            basis = np.eye(4)
            anchor = "cf_s_headlink" if section == "head" else None
            for k in chain:
                if section == "body" and names[k] in anchors:
                    anchor = names[k]
                    break
                basis = transform(transforms[k])[1] @ basis
            require(anchor in anchors, f"Unknown body anchor for {name}")
            rotation = basis[:3, :3]
            require(np.allclose(rotation.T @ rotation, np.eye(3), atol=1e-5)
                    and np.linalg.det(rotation) > 0, "Unexpected socket scale")
            # Remove import noise below one micrometre / one microradian.
            basis[np.abs(basis) < 1e-6] = 0
            row = [int(v) if v.is_integer() else v for v in basis[:3].round(9).ravel().tolist()]
            yield name, [anchor, *row]


def main():
    parser = ArgumentParser()
    parser.add_argument("sources", type=Path)
    args = parser.parse_args()
    anchors = rig_names()
    rows = dict(record for section in ("head", "body")
                for record in read_anchors(args.sources.resolve(strict=True), section, anchors))
    api = json.loads((ROOT / "SSS/Tools/Calibration/api.json").read_text("utf-8-sig"))
    enum, = [t for t in api["types"] if t["name"] == "ChaAccessoryDefine.AccessoryParentKey"]
    expected = {f["name"] for f in enum["fields"] if f.get("value", 0) >= 2}
    require(len(expected) == 54 and set(rows) == expected, "AccessoryParentKey mismatch")
    lines = ["// Derived by builtin/accessory-anchors.py. Body node and a row-major 3 x 4 local matrix.",
             "export const accessoryAnchors={"]
    for name in sorted(rows):
        lines.append(f" {name}:" + json.dumps(rows[name], separators=(",", ":")) + ",")
    lines.append("};")
    destination = ROOT / "SSS/Core/Engine/Accessories/accessory-anchors.mjs"
    destination.write_text("\n".join(lines) + "\n", encoding="utf8", newline="\n")
    print("Mapped", len(rows), "parent keys to", len({a[0] for a in rows.values()}), "00 rig anchors")


if __name__ == "__main__":
    main()
