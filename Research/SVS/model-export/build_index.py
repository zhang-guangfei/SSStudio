"""Build a portable, read-only asset finder. No local server required."""
import csv
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = HERE / "data"


def main():
    with (DATA / "roots.csv").open(encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))
    groups = {"body": "头身", "head": "头身", "bo": "头发", "co": "服装", "ao": "饰品"}
    coverage = json.loads((DATA / "coverage.json").read_text("utf8"))
    checks = {(r["bundle"], r["path_id"]): r for r in coverage["samples"]}
    samples = {}
    for name in ("head", "body", "hair", "top"):
        obj = json.loads((HERE / f"samples/{name}.json").read_text("utf8"))
        samples[obj["bundle"], obj["rootGameObjectID"]] = [name, obj["totals"]]
    data = []
    for r in rows:
        bundle = r["bundle"]
        group = groups[bundle.split("/")[1].split("_")[0]]
        nums = [int(r[k]) for k in ("is_low", "nodes", "smr", "mesh_filters", "mesh_refs",
                "vertices", "triangles", "blend_shape_channels", "repeated_name_in_bundle",
                "external_mesh_refs")]
        key = bundle, r["path_id"]
        check = checks[key]
        status = "offset" if check.get("bind_notes") else check["status"]
        data.append([group, r["game_object"], bundle, r["path_id"], r["container"], *nums,
                     *samples.get(key, ["", None]), status, check.get("reason", "")])
    data.sort(key=lambda row: (["head", "body", "hair", "top", ""].index(row[15]),
                                list(groups.values()).index(row[0]), row[5], row[2], row[1]))
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", r"\u003c")
    page = (HERE / "finder.template").read_text("utf8").replace("/*ROOTS*/", payload)
    (HERE / "index.html").write_text(page, "utf8")


if __name__ == "__main__":
    main()
