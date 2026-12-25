"""Check existing static statistics only. No game, geometry or image input."""
import csv
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
STUDY = ROOT / "Tests/Fixtures/Engine"
REFS = ROOT / "Tests/Fixtures/Unity"
OUTPUT = ROOT / "Tests/Reports/sss/validation/reference.json"


def read_table(path):
    with path.open(encoding="utf-8-sig", newline="") as source:
        return list(csv.DictReader(source))


def require(condition, message):
    if not condition:
        raise ValueError(message)


def body_report():
    source = json.loads((STUDY / "reach.json").read_text(encoding="utf-8"))
    mesh = source["summary"]["meshes"]["body_00"]
    summary = mesh["nodes"]["body"]
    controls = [r for r in read_table(STUDY / "parameters.csv")
                if r["区域"] == "body" and int(r["ID"]) >= 0]
    csv_coverage = [r for r in read_table(STUDY / "reach.csv") if r["区域"] == "body"]
    params = [r for r in source["params"] if r["domain"] == "body"]
    ids = list(range(40))
    for rows, key in [(controls, "ID"), (csv_coverage, "ID"), (params, "id")]:
        require(sorted(int(r[key]) for r in rows) == ids, "身体参数编号缺失或重复")

    by_id = {int(r["ID"]): r for r in csv_coverage}
    groups = {"directOnly": [], "directAndParent": [], "parentOnly": [], "uncovered": []}
    for p in sorted(params, key=lambda p: p["id"]):
        idx, counts = p["id"], p["meshes"]["body_00"]
        direct, parent, total = counts["direct"], counts["viaParentsOnly"], counts["any"]
        expected = tuple(int(by_id[idx]["body_00 " + k]) for k in ("直接", "仅经祖先新增", "合并去重"))
        require((direct, parent, total) == expected and min(direct, parent) >= 0
                and direct + parent == total <= mesh["vertices"], f"参数 {idx} 的顶点覆盖统计不一致")
        if direct:
            category = "directAndParent" if parent else "directOnly"
        else:
            category = "parentOnly" if parent else "uncovered"
        groups[category].append(idx)
    require(summary["paramsDirect"] == len(groups["directOnly"]) + len(groups["directAndParent"])
            and summary["paramsAny"] == len(ids) - len(groups["uncovered"])
            and summary["paramsExpand"] == len(groups["parentOnly"]) + len(groups["directAndParent"])
            and summary["missingIDs"] == groups["uncovered"], "逐项统计与汇总不符")
    require(0 <= summary["directUnion"] <= summary["ancestorUnion"] <= mesh["vertices"],
            "顶点并集计数超出范围")
    targets = read_table(STUDY / "targets.csv")
    return {
        "controls": len(controls), "mappingRows": sum(int(c["映射行数"]) for c in controls),
        "targetsWithCorrection": sum(bool(r["校正项"]) for r in targets),
        "targetsWithExternalInput": sum(bool(r["外部量"]) for r in targets),
        "weightThreshold": source["summary"]["weightThreshold"],
        "vertices": mesh["vertices"], "positiveSlots": mesh["positiveSlots"],
        "directVertexUnion": summary["directUnion"], "withParentsVertexUnion": summary["ancestorUnion"],
        "controlIds": groups,
        "scope": "女性身体主网格的静态蒙皮可达性。父级新增按参数去重，覆盖不代表已实测位移。"
    }


def sampling_report():
    # Domain totals count each component once even when several controls use it.
    body = json.loads((STUDY / "sampling.json").read_text(encoding="utf-8"))["domains"]["body"]
    samples = {r["keys"]: r for r in body["thinning"]}
    for n in [5, 25]:
        s = samples[n]
        require(0 <= s["gt10pct"] <= s["gt5pct"] <= s["gt1pct"] <= body["active"]
                and 0 <= s["medianPct"] <= s["p95Pct"] <= s["maxPct"], f"{n} 点抽稀统计异常")
    require(samples[25]["maxPct"] == 0 and samples[25]["gt1pct"] == 0, "25 点自对照应为零")
    return {
        "activeComponents": body["active"], "sameEndpoint": body["sameEndpoint"],
        "five": samples[5], "reference": samples[25],
        "scope": "复核已有曲线抽稀误差统计。分母为去重后的有变化分量。五档功能测试不能代替完整轨道，百分比不表示人物顶点或画面误差。"
    }


def materials_report():
    catalog = read_table(REFS / "catalog.csv")
    links = read_table(REFS / "links.csv")
    materials = read_table(REFS / "materials.csv")
    selection = {
        "body": ("99/1", "o_body"), "face": ("100/0", "cf_O_face"),
        "leftEye": ("100/0", "cf_O_hitomi_L"), "rightEye": ("100/0", "cf_O_hitomi_R"),
        "frontHairCandidate": ("102/3", "hair_f_o_03_00"), "backHairCandidate": ("101/11", "hair_b_o_12_00")
    }
    slots = {}
    for name, (key, mesh) in selection.items():
        roots = {r["普通根PathID"] for r in catalog if r["分类"] + "/" + r["条目"] == key}
        refs = [r for r in links if r["目录键"] == key and r["根PathID"] in roots
                and r["low"] == "0" and r["网格"] == mesh]
        # Identifiers are local to a bundle, not globally unique.
        selected = {(r["材质包"], r["材质PathID"]) for r in refs}
        require(len(selected) == 1, f"{name} 找不到唯一的主材质统计")
        rows = [r for r in materials if (r["材质包"], r["材质PathID"]) in selected]
        require(rows and len({r["属性序号"] for r in rows}) == len(rows), f"{name} 属性统计缺失或重复")
        def assigned(records):
            return sorted((r["贴图槽"], r["贴图包"], r["贴图PathID"]) for r in records if r["贴图PathID"])
        require(assigned(rows) == assigned(refs), f"{name} 材质表和直接引用表不一致")
        slots[name] = {"bound": len(assigned(rows)), "total": len(rows)}
    dimensions = {}
    for r in catalog:
        key = r["分类"] + "/" + r["条目"]
        if key in {"99/1", "100/0"} and r["贴图PathID"]:
            role = "body" if key == "99/1" else "face"
            dimensions.setdefault(role, {})[r["用途"]] = [int(r["宽"]), int(r["高"])]
    return {
        "slots": slots, "catalogDimensions": dimensions,
        "scope": "普通预制体主体材质的静态槽位数，含 Unity 保留槽。目录输入另计。空槽可能可选或在运行时填充，不能推断缺失文件。发型是候选项，未验证默认选择、合成顺序、动态覆盖或最终画面。"
    }


if __name__ == "__main__":
    result = {
        "source": ["Tests/Fixtures/Engine/" + name for name in
                   ("reach.csv", "reach.json", "parameters.csv", "targets.csv", "sampling.json")]
                  + ["Tests/Fixtures/Unity/" + name for name in
                     ("catalog.csv", "links.csv", "materials.csv")],
        "body": body_report(), "sampling": sampling_report(), "materials": materials_report(),
        "statisticsConsistent": True, "runtimeVerified": False
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("PASS static report consistency:", OUTPUT.relative_to(ROOT))
