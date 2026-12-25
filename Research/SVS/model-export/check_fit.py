# /// script
# requires-python = ">=3.10"
# dependencies = ["UnityPy==1.25.4", "msgpack==1.2.4"]
# ///
"""复核原厂人物卡、模型目录和女性基础头身的静态颈口接缝。

uv run --script model-export/check_fit.py "E:\\ILLGAMES\\SamabakeScramble"

仅解析 abdata 和 DefaultData。只写脚本旁的 data/fit.json，不保存卡片、
图像、顶点、索引或骨骼数组。依赖同级工作区 tools 下的两份只读解析器。
"""
from collections import Counter, defaultdict
from pathlib import Path
import argparse
import json
import math
import sys

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "tools"))
import UnityPy
from UnityPy.helpers.MeshHelper import MeshHandler
import audit_cards
import audit_catalog


def require(ok, message):
    if not ok:
        raise ValueError(message)


def one(items, what):
    items = list(items)
    require(len(items) == 1, f"{what}: expected one, found {len(items)}")
    return items[0]


def asset(base, relative):
    path = (base / relative).resolve()
    require(path.is_relative_to(base) and path.suffix == ".unity3d", "Invalid asset path")
    return UnityPy.load(str(path))


def catalog(base):
    records = {}
    for path in sorted((base / "list/characustom").glob("*.unity3d")):
        table = path.relative_to(base).as_posix()
        for obj in asset(base, table).objects:
            if obj.type.name != "TextAsset":
                continue
            category, group, rows = audit_catalog.parse(
                obj.read().m_Script.encode("utf8", "surrogateescape"))
            if category not in (99, 100):
                continue
            for item, row in rows.items():
                require((category, item) not in records, "Ambiguous body or head catalog entry")
                records[category, item] = dict(
                    category=category, id=item, label=row[42], table=table, group=group,
                    catalogSex=int(row[60]) if 60 in row else None, manifest=row[33],
                    bundle=row[31], prefab=row[32], shapeBundle=row[138], shapeAsset=row[61],
                    textureBundle=row[37], texture=row[34], mask=row.get(6))
    return records


def card_counts(defaults, folder, records):
    pairs = Counter()
    for file in sorted(defaults.glob(f"[0-3]/chara/{folder}/*.png")):
        require(file.resolve().is_relative_to(defaults) and file.stat().st_size < 8 << 20,
                "Unexpected card path or size")
        with file.open("rb") as stream:
            audit_cards.png_header(stream)
            blocks = audit_cards.parse(stream.read()).blocks
        pairs[blocks["Parameter"]["sex"], blocks["Custom"][0]["headId"]] += 1
    require(pairs, f"No {folder} samples")
    return [dict(parameterSex=sex, headId=head, count=count, headPrefab=records[100, head]["prefab"])
            for (sex, head), count in sorted(pairs.items())]


def apply(tr, point):
    """Unity local TRS, including nonuniform scaling. Rotation uses q * v * inverse(q)."""
    pos, s, q = tr.m_LocalPosition, tr.m_LocalScale, tr.m_LocalRotation
    x, y, z, w = q.x, q.y, q.z, q.w
    a, b, c = point[0] * s.x, point[1] * s.y, point[2] * s.z
    u, v, t = 2 * (y*c - z*b), 2 * (z*a - x*c), 2 * (x*b - y*a)
    return (pos.x + a + w*u + y*t - z*v, pos.y + b + w*v + z*u - x*t,
            pos.z + c + w*t + x*v - y*u)


def world(chain, point):
    for tr in reversed(chain):
        point = apply(tr, point)
    return point


def matrix(chain):
    origin = world(chain, (0, 0, 0))
    axes = [world(chain, basis) for basis in ((1, 0, 0), (0, 1, 0), (0, 0, 1))]
    return [[p[i] - origin[i] for p in axes] + [origin[i]] for i in range(3)] + [[0, 0, 0, 1]]


def tree(root):
    """Yield path, transform chain, GameObject for this one exact prefab root."""
    stack = [(root.deref().read().m_Component[0].component, (), ())]
    visited = set()
    while stack:
        ref, path, chain = stack.pop()
        require(ref.path_id not in visited, "Non-tree transform hierarchy")
        visited.add(ref.path_id)
        tr = ref.deref().read()
        go = tr.m_GameObject.deref().read()
        path, chain = path + (go.m_Name,), chain + (tr,)
        yield path, chain, go
        stack.extend((child, path, chain) for child in tr.m_Children)


def inspect(base, entry, node):
    env = asset(base, entry["bundle"])
    root = one((ptr for _, ptr in env.container.items()
                if ptr.deref().type.name == "GameObject" and ptr.deref().peek_name() == entry["prefab"]),
               entry["prefab"])
    nodes = list(tree(root))
    path, chain, go = one((x for x in nodes if x[0][-1] == node), node)
    smr = one((r.component.deref().read() for r in go.m_Component
               if r.component.deref().type.name == "SkinnedMeshRenderer"), "renderer")
    mesh = smr.m_Mesh.deref().read()
    handler = MeshHandler(mesh)
    handler.process()
    verts = handler.m_Vertices
    materials = [p.deref().peek_name() for p in smr.m_Materials]
    entry.update(rootPathId=str(root.path_id), rendererPath="/".join(path),
                 mesh=mesh.m_Name, meshPathId=str(smr.m_Mesh.path_id), materials=materials,
                 vertices=len(verts), triangles=sum(len(sub) for sub in handler.get_triangles()),
                 boneSlots=len(smr.m_Bones), bindPoses=len(mesh.m_BindPose),
                 blendShapeChannels=len(mesh.m_Shapes.channels),
                 localSizeXYZ=[max(column) - min(column) for column in zip(*verts)],
                 unityVersion=smr.m_Mesh.deref().assets_file.unity_version)
    return handler, chain, nodes


def texture_sizes(base, entry):
    env = asset(base, entry["textureBundle"])
    sizes = {}
    for name in filter(None, (entry["texture"], entry["mask"])):
        tex = one((o.read() for o in env.objects
                   if o.type.name == "Texture2D" and o.peek_name() == name), name)
        sizes[name] = [tex.m_Width, tex.m_Height]
    return sizes


def neck(mesh, chain, body):
    # Weld coincident positions only to identify topological edges. Measure raw vertices.
    keys = [tuple(round(v, 5) for v in p) for p in mesh.m_Vertices]
    edges = Counter()
    for sub in mesh.get_triangles():
        for a, b, c in sub:
            for i, j in ((a, b), (b, c), (c, a)):
                if keys[i] != keys[j]:
                    edges[tuple(sorted((keys[i], keys[j])))] += 1
    graph = defaultdict(set)
    for (a, b), count in edges.items():
        if count == 1:
            graph[a].add(b)
            graph[b].add(a)
    loops, seen = [], set()
    for start in graph:
        if start in seen:
            continue
        component, stack = set(), [start]
        while stack:
            v = stack.pop()
            if v in component:
                continue
            component.add(v)
            stack.extend(graph[v])
        seen.update(component)
        if all(len(graph[k]) == 2 for k in component):
            loops.append(component)
    require(loops, "No closed mesh boundary")
    ring = (max if body else min)(loops, key=lambda c: sum(p[1] for p in c) / len(c))
    points = [world(chain, p) for k, p in zip(keys, mesh.m_Vertices) if k in ring]
    unique = sorted(set(points))
    require(len(unique) == len(ring), "Boundary tolerance merged distinct positions")
    return points, unique


def compare(source, target):
    distances = [min(math.dist(p, q) for q in target) for p in source]
    return dict(max=max(distances), mean=sum(distances) / len(distances),
                rms=math.sqrt(sum(x*x for x in distances) / len(distances)))


def audit(game):
    base = (game / "abdata").resolve()
    records = catalog(base)
    samples = {s: card_counts((game / "DefaultData").resolve(), s, records)
               for s in ("female", "male")}
    require([(x["parameterSex"], x["headId"]) for x in samples["female"]] == [(1, 0)],
            "Female samples differ from the validated head selection")
    require(records[99, 1]["label"] == "体(女)" and records[99, 0]["label"] == "体(男)",
            "Body catalog has changed")
    for key in ((99, 0), (100, 1)):
        inspect(base, records[key], "o_body" if key[0] == 99 else "cf_O_face")
    body, body_chain, nodes = inspect(base, records[99, 1], "o_body")
    face, face_chain, _ = inspect(base, records[100, 0], "cf_O_face")
    for key in ((99, 1), (100, 0)):
        records[key]["inputTextureSizeWH"] = texture_sizes(base, records[key])
    path, mount, _ = one((x for x in nodes if x[0][-1] == "cf_s_headlink"), "cf_s_headlink")
    coincident = [p[-1] for p, chain, _ in nodes if p[-1] in ("cf_j_head", "cf_s_head")
                  and matrix(chain) == matrix(mount)]
    b, u = neck(body, body_chain, True)
    h, v = neck(face, mount + face_chain, False)
    forward = [min(range(len(v)), key=lambda j: math.dist(p, v[j])) for p in u]
    reverse = [min(range(len(u)), key=lambda j: math.dist(p, u[j])) for p in v]
    reciprocal = len(u) == len(v) and all(reverse[j] == i for i, j in enumerate(forward))
    b2h, h2b = compare(b, h), compare(h, b)
    gap = max(b2h["max"], h2b["max"])
    require(reciprocal and len(u) == 24 and gap < 1e-4, "Unexpected neck alignment")
    return dict(
        scope="本机 abdata 目录、普通根与 DefaultData/[0-3]/chara 原厂卡。静态基础姿势，未套用人物卡形变。",
        cards=samples, catalog=[records[k] for k in sorted(records)],
        mapping="身体由目录 99 的日文标签识别。头由卡片 Custom[0].headId 查询目录 100。"
                "Parameter.sex 与目录 Sex 编码不同。样本对应关系不能证明游戏限制。",
        mount=dict(path="/".join(path), unityMatrixRows=matrix(mount), coincidentInRestPose=coincident,
                   definition="以列向量、Unity 原始坐标表达。女头预制件根保留局部变换，作为此节点的子级。"
                              "同矩阵节点在静止姿势无法区分，未验证引擎实际挂点。"),
        neck=dict(bodyVertices=len(b), headVertices=len(h), bodyDistinct=len(u), headDistinct=len(v),
                  reciprocalNearest=reciprocal, bodyToHead=b2h, headToBody=h2b,
                  maxGapUnity=gap, maxGapMmIfMeter=1000*gap,
                  boundary="按网格局部 XYZ 四舍五入到小数点后五位合并位置，取只被一个三角形引用的边，"
                           "取闭环中身体平均 Y 最高、头部平均 Y 最低的环。",
                  distance="将未舍入的全部边界顶点变换到同一空间，逐点求到另一环顶点的最近欧氏距离。"
                           "maxGapUnity 取双向最大值。去重位置另查最近邻是否双向一一对应。"
                           "此值不衡量法线、贴图接缝或动画。毫米数按一单位等于一米换算。"))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("game", type=Path, nargs="?", default=audit_cards.ROOT)
    result = audit(parser.parse_args().game.resolve())
    out = HERE / "data" / "fit.json"
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(result, ensure_ascii=False, allow_nan=False, indent=2) + "\n", encoding="utf-8")
    print(f"Verified {result['neck']['bodyDistinct']} neck pairs, max gap {result['neck']['maxGapUnity']:.9g} Unity units.")
