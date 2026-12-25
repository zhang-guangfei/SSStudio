"""只读列出本机 chara 资源中含 Mesh 的包及其各个 Transform 根。

Python 3.10+，无需安装依赖。默认输出写在脚本旁的 data/ 中。
python -B model-export/inventory.py "E:\\ILLGAMES\\SamabakeScramble"

仅适配本机 Unity 2021.3.33f1 / Win64 / UnityFS 8 / SerializedFile 22。
不加载游戏，不写出几何、贴图、卡片等内容。每次只映射一个包。
"""
import argparse
import csv
import json
import mmap
import struct
import sys
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(HERE.parent / "tools"))
from audit_bundles import ROOT, Reader, check  # noqa: E402


def records(data, externals):
    """按 tools/audit_bundles.py 的布局读取对象表，额外保留有符号 pathID。"""
    r = Reader(data[:256])
    check(r.cstr() == "UnityFS" and r.read(">I") == 8, "UnityFS")
    r.cstr()
    check(r.cstr() == "2021.3.33f1", "Unity version")
    size, directory, _, flags = r.read(">QIII")
    check(size == len(data) and flags == 0x243, "bundle size/flags")
    r.align(16)
    r.pos += directory
    r.align(16)
    base = r.pos
    sf = data[base:base + 48]
    check(struct.unpack_from(">I", sf, 8)[0] == 22 and sf[16] == 0, "SerializedFile")
    meta, total, payload = struct.unpack_from(">IQQ", sf, 20)
    check(meta <= payload < min(total, 64 << 20) and base + total <= size, "metadata")
    r = Reader(data[base + 48:base + payload])
    check(r.cstr() == "2021.3.33f1" and r.read("<iB") == (19, 1), "version/platform/type tree")
    types = []
    for _ in range(r.read("<I")):
        cls, _, _ = r.read("<iBh")
        types.append(cls)
        r.pos += 32 if cls == 114 else 16
        nodes, strings = r.read("<II")
        r.pos += 32 * nodes + strings
        skip_array(r, 4)
    count = r.read("<I")
    check(0 < count <= len(r.buf) // 24, "object count")
    r.align()
    for _ in range(count):
        pid, start, n, index = r.read("<qQII")
        check(index < len(types) and payload + start + n <= total, "object bounds")
        yield types[index], pid, base + payload + start, n
    skip_array(r, 12)  # local script identifiers
    for file_id in range(1, r.read("<I") + 1):
        r.cstr()
        r.pos += 20  # GUID and type
        externals[file_id] = r.cstr()


def skip_array(r, stride):
    count = r.read("<I")
    r.pos += stride * count
    check(r.pos <= len(r.buf), "array bounds")
    return count


def mesh_counts(r):
    r.unity_name()
    triangles = vertex_end = 0
    for _ in range(r.read("<I")):
        _, count, topology, _, first, vertices = r.read("<6I")
        check(topology == 0 and count % 3 == 0, "non-triangle topology")
        triangles += count // 3
        vertex_end = max(vertex_end, first + vertices)
        r.pos += 24  # AABB
    skip_array(r, 40)  # BlendShapeVertex
    skip_array(r, 12)  # MeshBlendShape
    channels = r.read("<I")
    for _ in range(channels):
        r.unity_name()
        r.pos += 12
    skip_array(r, 4)  # m_FullWeights
    skip_array(r, 64)  # m_BindPose
    skip_array(r, 4)  # m_BoneNameHashes
    r.pos += 4
    skip_array(r, 24)  # m_BonesAABB
    skip_array(r, 4)  # m_VariableBoneCountWeights
    check(r.read("<B") == 0, "compressed mesh")
    r.pos += 7  # flags + m_IndexFormat
    skip_array(r, 1)
    r.align()
    vertices = r.read("<I")  # m_VertexData.m_VertexCount
    check(0 < vertex_end <= vertices, "invalid vertex range")
    return vertices, triangles, channels


def local_ref(r):
    file_id, pid = r.read("<iq")
    check(file_id == 0, "external hierarchy reference")
    return pid


def renderer(r, cls):
    go = local_ref(r)
    if cls == 137:
        r.pos = 68
        skip_array(r, 12)  # materials
        r.pos += 56  # static batching, probes, sorting and skinning flags
    ref = r.read("<iq")
    if cls == 137:
        skip_array(r, 12)  # bones
        skip_array(r, 4)  # blendshape weights
        r.pos += 40  # root bone, AABB and flags
    check(r.pos == len(r.buf), "renderer layout")
    return go, ref


def scan_bundle(data, bundle):
    externals = {}
    items = list(records(data, externals))
    if not any(cls == 43 for cls, *_ in items):
        return None
    names, meshes, nodes = {}, {}, {}
    components, containers = defaultdict(list), defaultdict(set)
    for cls, pid, offset, size in items:
        if cls not in (1, 4, 33, 43, 137, 142):
            continue
        r = Reader(data[offset:offset + size])
        if cls == 1:
            skip_array(r, 12)
            r.pos += 4
            names[pid] = r.unity_name()
        elif cls == 4:
            go = local_ref(r)
            r.pos += 40
            children = [local_ref(r) for _ in range(r.read("<I"))]
            parent = local_ref(r)
            check(r.pos == size, "Transform layout")
            nodes[pid] = go, children, parent
        elif cls == 43:
            meshes[pid] = mesh_counts(r)
        elif cls == 142:
            r.unity_name()
            skip_array(r, 12)
            for _ in range(r.read("<I")):
                path = r.unity_name()
                r.pos += 8
                file_id, go = r.read("<iq")
                if not file_id:
                    containers[go].add(path)
        else:
            go, mesh = renderer(r, cls)
            components[go].append((cls, mesh))

    roots = [(tid, go) for tid, (go, _, parent) in nodes.items() if not parent]
    root_ids = {go for _, go in roots}
    check({go for go, _, _ in nodes.values()} == names.keys(), "unmatched GameObject")
    check(components.keys() <= names.keys(), "renderer without GameObject")
    check(not (containers.keys() & names.keys()) - root_ids, "non-root container GameObject")
    visited, referenced = set(), set()
    rows = []
    duplicates, external_refs = [], []
    for root, root_go in roots:
        stack = [(root, (), 0)]
        paths, counts = Counter(), Counter()
        mesh_ids = []
        while stack:
            tid, prefix, expected_parent = stack.pop()
            go, children, parent = nodes[tid]
            check(tid not in visited and parent == expected_parent, "invalid transform tree")
            visited.add(tid)
            path = prefix + (names[go],)
            paths[path] += 1
            stack.extend((child, path, tid) for child in children)
            for kind, (file_id, mesh) in components[go]:
                counts[kind] += 1
                if not file_id and not mesh:
                    counts["null"] += 1
                elif file_id in externals:
                    counts["external"] += 1
                    external_refs.append(dict(bundle=bundle, game_object=names[root_go],
                                              path_id=str(root_go), file_id=file_id,
                                              target=externals[file_id], mesh_path_id=str(mesh)))
                elif file_id or mesh not in meshes:
                    counts["unresolved"] += 1
                else:
                    mesh_ids.append(mesh)
        unique = set(mesh_ids)
        referenced.update(unique)
        repeated = [p for p, number in paths.items() if number > 1]
        if repeated:
            duplicates.append(dict(bundle=bundle, path_id=str(root_go),
                                   duplicate_paths=len(repeated), example="/".join(repeated[0])))
        row = dict(bundle=bundle, game_object=names[root_go], path_id=str(root_go),
                   transform_id=str(root), container=" | ".join(sorted(containers[root_go])),
                   is_low=int(names[root_go].lower().endswith("_low")),
                   nodes=sum(paths.values()), duplicate_paths=len(repeated),
                   has_duplicate_paths=int(bool(repeated)), smr=counts[137], mesh_filters=counts[33],
                   null_mesh_refs=counts["null"], external_mesh_refs=counts["external"],
                   unresolved_mesh_refs=counts["unresolved"],
                   mesh_refs=len(mesh_ids), unique_meshes=len(unique))
        for i, field in enumerate(("vertices", "triangles", "blend_shape_channels")):
            row[field] = sum(meshes[m][i] for m in mesh_ids)
            row["unique_" + field] = sum(meshes[m][i] for m in unique)
        rows.append(row)
    check(visited == nodes.keys(), "disconnected hierarchy")
    return rows, duplicates, external_refs, len(meshes), len(meshes) - len(referenced)


def audit(game):
    base = game / "abdata"
    files = sorted((base / "chara").rglob("*.unity3d"))
    check(files, "Missing abdata/chara/*.unity3d")
    rows, skipped, failed, duplicates, stats = [], [], [], [], []
    external_refs = []
    for file in files:
        bundle = file.relative_to(base).as_posix()
        try:
            with file.open("rb") as fp, mmap.mmap(fp.fileno(), 0, access=mmap.ACCESS_READ) as data:
                result = scan_bundle(data, bundle)
        except (OSError, ValueError, struct.error, IndexError, KeyError, OverflowError) as exc:
            failed.append(dict(bundle=bundle, error=str(exc)))
            continue
        if result is None:
            skipped.append(bundle)
            continue
        found, repeated, external, meshes, unreferenced = result
        rows.extend(found)
        duplicates.extend(repeated)
        external_refs.extend(external)
        stats.append(dict(bundle=bundle, roots=len(found), meshes=meshes,
                          unreferenced_by_smr_or_filter=unreferenced))
    rows.sort(key=lambda x: (x["bundle"], x["game_object"], int(x["path_id"])))
    same_name = Counter(row["game_object"] for row in rows)
    same_local_name = Counter((row["bundle"], row["game_object"]) for row in rows)
    same_id = Counter(row["path_id"] for row in rows)
    same_path = Counter(row["container"] for row in rows if row["container"])
    for row in rows:
        row["repeated_root_name"] = int(same_name[row["game_object"]] > 1)
        row["repeated_name_in_bundle"] = int(same_local_name[row["bundle"], row["game_object"]] > 1)
        row["repeated_path_id"] = int(same_id[row["path_id"]] > 1)
        row["repeated_container"] = int(same_path[row["container"]] > 1)
    totals = dict(bundles=len(files), with_mesh=len(stats), without_mesh=len(skipped),
                  failed=len(failed), roots=len(rows), meshes=sum(b["meshes"] for b in stats),
                  roots_without_container=sum(not r["container"] for r in rows),
                  roots_without_local_mesh_ref=sum(not r["mesh_refs"] for r in rows),
                  roots_with_duplicate_paths=len(duplicates))
    for field in ("nodes", "smr", "mesh_filters", "mesh_refs", "null_mesh_refs",
                  "external_mesh_refs", "unresolved_mesh_refs", "is_low", "repeated_root_name",
                  "repeated_name_in_bundle", "repeated_path_id", "repeated_container"):
        totals[field] = sum(row[field] for row in rows)
    report = dict(
        scope="abdata/chara/**/*.unity3d，按包统计。仅列出含 Mesh 的包中父 Transform 为空的根。包括男女、共享、碰撞体和低配版本，不判断性别。",
        columns={
            "path_id": "根 GameObject 的有符号 64 位十进制 ID，按文本读取，与 bundle 合用。transform_id 是其 Transform ID。",
            "container": "AssetBundle 内对应 GameObject 的路径或别名。缺失时保留根对象。",
            "nodes": "含根。smr 是 SkinnedMeshRenderer 数，mesh_filters 是 MeshFilter 数，不按可见性筛选。",
            "mesh_refs": "可解析的 SMR 和 MeshFilter 引用数，不含空引用和外部引用。碰撞体引用不计入。",
            "external_mesh_refs": "通过文件表定位到外部资源，未读取对应几何。引用路径与 ID 见 external_refs。",
            "vertices": "vertices、triangles、blend_shape_channels 按可解析引用相加，unique_ 前缀按根内不同 Mesh 去重。不表示单个角色的实际渲染量。",
            "duplicate_paths": "同一根中出现多次的完整 Transform 名称路径种数。repeated_root_name 仅指根名在清单中重复。",
            "repeated_name_in_bundle": "同一资产包内存在同名根。repeated_path_id 和 repeated_container 分别检查根 ID、资源路径是否在全表重复。汇总值以受影响的行数计。",
            "is_low": "仅判断根 GameObject 名是否以 _low 结尾，未推断网格精度。",
        },
        totals=totals, errors=failed, duplicate_path_examples=duplicates, external_refs=external_refs,
        mesh_bundles=stats, skipped_no_mesh=skipped,
    )
    return rows, report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("game", type=Path, nargs="?", default=ROOT)
    parser.add_argument("--out", type=Path, default=HERE / "data")
    args = parser.parse_args()
    rows, report = audit(args.game)
    print(json.dumps(report["totals"], indent=2))
    for error in report["errors"][:3]:
        print(error, file=sys.stderr)
    if not rows:
        return 1
    args.out.mkdir(parents=True, exist_ok=True)
    with (args.out / "roots.csv").open("w", encoding="utf-8-sig", newline="") as fp:
        csv_out = csv.DictWriter(fp, fieldnames=list(rows[0]))
        csv_out.writeheader()
        csv_out.writerows(rows)
    (args.out / "inventory.json").write_text(
        json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return int(bool(report["errors"] or report["totals"]["unresolved_mesh_refs"]))


if __name__ == "__main__":
    raise SystemExit(main())
