# /// script
# requires-python = ">=3.11"
# dependencies = ["UnityPy==1.25.4", "numpy==2.4.6"]
# ///
"""逐根验证 export_glb 的完整预制体转换，仅写出统计 JSON。

uv run --offline --script model-export/coverage.py
读取同目录 data/roots.csv，检查全部本地网格根，逐包释放。
"""
import argparse
from collections import Counter, defaultdict
import csv
import gc
import hashlib
import json
from pathlib import Path
import struct
import sys

sys.dont_write_bytecode = True
import export_glb as ex


HERE = Path(__file__).resolve().parent


def sample(ab, row, tables):
    path = (ab / row["bundle"]).resolve()
    ex.require(path.is_relative_to(ab / "chara") and path.suffix == ".unity3d", "Invalid bundle path")
    fab = ex.Prefab(path, row["game_object"], int(row["path_id"]), tables)
    source = dict(bundle=row["bundle"], root=fab.names[fab.root],
                  rootGameObjectID=str(fab.trs[fab.root].m_GameObject.path_id))
    glb = ex.GLB(source)
    materials = ex.Materials(glb, ab, False, path.parent == ab / "chara/head")
    renderers = fab.bake(glb, materials, [])
    data = glb.encode()
    magic, version, size, length, tag = struct.unpack_from("<4sIII4s", data)
    ex.require((magic, version, size, tag) == (b"glTF", 2, len(data), b"JSON"), "GLB header")
    doc = json.loads(data[20:20 + length])
    binary, tag = struct.unpack_from("<I4s", data, 20 + length)
    ex.require(tag == b"BIN\0" and binary == doc["buffers"][0]["byteLength"] == size - 28 - length,
               "GLB buffer length")
    ex.require(not doc.get("images"), "Unexpected image data")
    meshes, acc = doc["meshes"], doc["accessors"]
    checks = dict(mesh_refs=len(meshes),
                  vertices=sum(acc[m["primitives"][0]["attributes"]["POSITION"]]["count"] for m in meshes),
                  triangles=sum(acc[p["indices"]]["count"] // 3 for m in meshes for p in m["primitives"]),
                  blend_shape_channels=sum(len(m["primitives"][0].get("targets", [])) for m in meshes))
    for key, value in checks.items():
        ex.require(value == int(row[key]), f"Inventory mismatch {key}: {value} vs {row[key]}")
    return dict(**checks, bytes=size, skins=len(doc.get("skins", [])),
                disabled=sum(not part["prefabEnabled"] for part in renderers),
                bind_notes=sum("bindNote" in part for part in renderers),
                unresolved_materials=sum(not mat["resolved"] for mat in materials.records))


def eligible(row):
    return (int(row["mesh_refs"]) > 0
            and not any(int(row[k]) for k in ("null_mesh_refs", "external_mesh_refs", "unresolved_mesh_refs")))


def reason(message):
    if "rest matrices disagree" in message:
        return "rest matrices disagree"
    if message.startswith("Unnormalised weights"):
        return "Unnormalised weights"
    return message


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--game", type=Path, default=Path(r"E:\ILLGAMES\SamabakeScramble"))
    args = parser.parse_args()
    game = args.game.resolve()
    ab = game / "abdata"
    out = HERE / "data" / "coverage.json"
    ex.require(ab.is_dir() and not out.resolve().is_relative_to(game), "Check game path")
    by_bundle = defaultdict(list)
    with (HERE / "data" / "roots.csv").open(encoding="utf-8-sig", newline="") as fp:
        for row in csv.DictReader(fp):
            by_bundle[row["bundle"]].append(row)
    results, errors = [], Counter()
    digest = hashlib.sha256(Path(ex.__file__).read_bytes()).hexdigest()
    for i, (bundle, roots) in enumerate(sorted(by_bundle.items()), 1):
        path = (ab / bundle).resolve()
        ex.require(path.is_relative_to(ab/"chara") and path.suffix == ".unity3d", "Invalid path")
        tables = ex.Prefab.tables(path)
        for choice in roots:
            result = dict(bundle=bundle, game_object=choice["game_object"], path_id=choice["path_id"],
                          low=bool(int(choice["is_low"])))
            results.append(result)
            if not eligible(choice):
                result.update(status="skipped", reason="No local mesh or external reference")
                continue
            try:
                result.update(status="ok", **sample(ab, choice, tables))
            except Exception as exc:
                msg = str(exc) or type(exc).__name__
                result.update(status="failed", error=type(exc).__name__, reason=msg)
                errors[reason(msg)] += 1
        del tables
        gc.collect()
        if i % 10 == 0 or i == len(by_bundle):
            print(f"{i}/{len(by_bundle)} bundles, {errors.total()} failed", flush=True)
    passed = [r for r in results if r["status"] == "ok"]
    totals = dict(bundles=len(by_bundle), roots=len(results), eligible_roots=len(passed)+errors.total(),
                  ok=len(passed), failed=errors.total(), skipped=sum(r["status"] == "skipped" for r in results),
                  ok_with_bind_notes=sum(r["bind_notes"] > 0 for r in passed),
                  ok_with_unresolved_materials=sum(r["unresolved_materials"] > 0 for r in passed))
    report = dict(
        scope="逐根测试，含 _low 和禁用渲染器。跳过无本地 Mesh、空或外部或未解析 Mesh 引用。未按性别筛选。",
        checks="调用 export_glb.Prefab.bake 和 GLB.encode，仅在内存中生成，再读取头、JSON 和二进制块长。网格、顶点、三角和形态通道数与 roots.csv 逐项核对。未生成图像、未渲染、未检查运行时外观。失败仅表示所选完整根未通过，其他渲染器或子集可能可用。",
        exporter_sha256=digest, totals=totals, failure_reasons=dict(errors.most_common()), samples=results)
    out.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(totals, errors)


if __name__ == "__main__":
    main()
