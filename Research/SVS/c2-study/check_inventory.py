"""Read-only audit of the local abdata tree, with aggregate-only output.

Run with Python 3.11+ on Windows. No Unity objects or payloads are decoded.
The only output is inventory.json next to this file.
"""

from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
import csv
import hashlib
import json
import os
import stat


HERE = Path(__file__).resolve().parent
WORKSPACE = HERE.parent
ROOT = Path("E:/ILLGAMES/SamabakeScramble/abdata")


def read_json(path):
    with (WORKSPACE / path).open(encoding="utf-8-sig") as stream:
        return json.load(stream)


def read_rows(path):
    with (WORKSPACE / path).open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream))


def walk(folder):
    """Refuse reparse points so the scan cannot follow redirected folders."""
    for path in sorted(folder.iterdir()):
        info = path.lstat()
        if info.st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT:
            raise ValueError("Unexpected reparse point under abdata")
        if stat.S_ISDIR(info.st_mode):
            yield from walk(path)
        elif stat.S_ISREG(info.st_mode):
            yield path, info


def inspect_file(path):
    # Read only the public UnityFS header and hash the file in a streaming pass.
    with path.open("rb") as stream:
        header = stream.read(128)
        stream.seek(0)
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    if not header.startswith(b"UnityFS\0"):
        return digest, None, None, None
    try:
        _, version, remainder = header[12:].split(b"\0", 2)
        if len(remainder) < 8:
            raise ValueError("Short header")
        return (digest, int.from_bytes(header[8:12], "big"),
                version.decode("ascii"), int.from_bytes(remainder[:8], "big"))
    except (ValueError, UnicodeError):
        return digest, None, None, None


def audit_files():
    if not ROOT.is_dir() or ROOT.resolve() != ROOT:
        raise ValueError("Need the original local abdata directory")
    snapshot = read_json("architecture/data/inventory.json")
    baseline = {r["path"].removeprefix("abdata/"): r for r in snapshot["files"]
                if r["path"].startswith("abdata/")}
    objects = read_json("architecture/data/bundle-objects.json")
    packages = {r["包路径"]: r for r in read_rows("loading-study/data/packages.csv")}
    issues = Counter()
    digest_match = set()
    versions = Counter()
    zero_revision = Counter()
    formats = Counter()
    sizes = {}
    for path, info in walk(ROOT):
        name = path.relative_to(ROOT).as_posix()
        sizes[name] = info.st_size
        digest, fmt, version, length = inspect_file(path)
        current = path.stat()
        if (current.st_mtime_ns, current.st_size) != (info.st_mtime_ns, info.st_size):
            issues["changed_while_reading"] += 1
        formats[str(fmt)] += 1
        versions[str(version)] += 1
        if version == "0.0.0":
            zero_revision[name.split("/")[0] if "/" in name else "root_manifests"] += 1
        if fmt is None or length != info.st_size:
            issues["invalid_header_or_declared_size"] += 1
        if name not in baseline:
            issues["unexpected_files"] += 1
            continue
        old = baseline[name]
        if info.st_size != int(old["bytes"]):
            issues["size_mismatch"] += 1
        if info.st_mtime_ns != int(old["mtime_ns"]):
            issues["timestamp_mismatch"] += 1
        if digest != old["sha256"]:
            issues["sha256_mismatch"] += 1
        else:
            digest_match.add(name)
        if name in packages and info.st_size != int(packages[name]["文件字节"]):
            issues["package_index_size_mismatch"] += 1
        if name in objects and version != objects[name]["version"]:
            issues["version_mismatch"] += 1
    content = {p for p in sizes if "/" in p}
    manifests = set(sizes) - content
    issues["missing_files"] = len(baseline.keys() - sizes.keys())
    issues["package_index_path_difference"] = len(content ^ packages.keys())
    issues["object_index_path_difference"] = len(content ^ objects.keys())
    groups = {
        "root_manifests": manifests,
        "content_all": content,
        "character_all": {p for p in content if p.startswith("chara/")},
        "character_thumbnails": {p for p in content if p.startswith("chara/thumb/")},
        "custom_all": {p for p in content if p.startswith("custom/")},
        "customization_tables": {p for p in content if p.startswith("list/characustom/")},
        "shape_and_correction_lists": {p for p in content if p.startswith(
            ("list/customshape.", "list/shapecorrect/", "list/shakecorrect/", "list/mouthpattern/"))},
        "localized_female_presets": {p for p in content if p.startswith("localization/")
                                     and "/defdata/custom/presets_f_" in p},
    }
    def stats(names):
        return {"count": len(names), "bytes": sum(sizes[k] for k in names),
                "sha256_match": len(names & digest_match)}

    summary = {
        "snapshot": snapshot["scanned"], "files": len(sizes), "bytes": sum(sizes.values()),
        "expected_files": len(baseline), "expected_bytes": sum(r["bytes"] for r in baseline.values()),
        "sha256_match": len(digest_match), "unityfs_format": formats, "unity_revision": versions,
        "zero_revision_by_location": zero_revision,
        "issues": {k: n for k, n in issues.items() if n},
        "groups_overlap": {k: stats(names) for k, names in groups.items()},
    }
    return summary, sizes, packages, objects


def graph_stats(sizes, packages, objects, catalog):
    registry = read_json("architecture/data/manifest-index.json")
    registrations = Counter(r["path"] for r in registry)
    manifest_edges = {(r["path"], d) for r in registry for d in r["dependencies"]}
    edge_rows = read_rows("loading-study/data/edges.csv")
    edges = {k: {(r["发起包"], r["目标包"]) for r in edge_rows if r[k] == "1"}
             for k in ("根清单", "序列化外部表", "包内声明", "预加载表")}
    char_edges = {k: {(a, b) for a, b in es if a.startswith("chara/")} for k, es in edges.items()}
    char_tables = {p for p in packages if p.startswith("list/characustom/")}
    control = char_tables | {p for p in packages if p.startswith("custom/")} | {
        p for p in packages if p.startswith(("list/customshape.", "list/shapecorrect/",
                                             "list/shakecorrect/", "list/mouthpattern/"))}
    heads = {m["bundle"] for m in catalog["models"] if m["category"] == 100}
    bodies = {m["bundle"] for m in catalog["models"] if m["category"] == 99}
    profile = {
        "control_and_lists": control,
        "head_both_variants": heads,
        "body_shared_bundle": bodies,
        "head_and_body_roots": heads | bodies,
        "head_and_body_directories": {p for p in packages if p.startswith(("chara/head/", "chara/body/"))},
    }

    def closure(initial, pairs):
        seen, stack = set(initial), list(initial)
        links = defaultdict(set)
        for a, b in pairs:
            links[a].add(b)
        while stack:
            for b in links[stack.pop()] - seen:
                seen.add(b)
                stack.append(b)
        return seen

    def measure(group):
        return {"paths": len(group), "absent": len(group - sizes.keys()),
                "bytes_present": sum(sizes.get(p, 0) for p in group)}

    reach = {}
    for key, roots in profile.items():
        declared = closure(roots, edges["根清单"])
        external = closure(roots, edges["序列化外部表"])
        reach[key] = {"roots": measure(roots), "manifest": measure(declared),
                      "external": measure(external), "only_manifest": measure(declared - external),
                      "only_external": measure(external - declared)}

    indirect = sum(b in closure({a}, char_edges["序列化外部表"])
                   for a, b in char_edges["根清单"] - char_edges["序列化外部表"])
    independent = read_json("loading-study/data/cross-check.json")
    return {
        "registration_rows": len(registry), "registered_paths": len(registrations),
        "unregistered_by_directory": Counter(p.split("/")[0] for p in packages.keys() - registrations.keys()),
        "registration_missing_files": len(registrations.keys() - sizes.keys()),
        "duplicate_registrations": sum(n > 1 for n in registrations.values()),
        "duplicate_registrations_control": sum(registrations[p] > 1 for p in control),
        "additional_bytes_if_control_counted_by_registration": sum(
            (registrations[p] - 1) * sizes.get(p, 0) for p in control if registrations[p] > 1),
        "manifest_edges_differ_between_indexes": len(manifest_edges ^ edges["根清单"]),
        "edges_by_kind": {k: len(v) for k, v in edges.items()},
        "character_edges_by_kind": {k: len(v) for k, v in char_edges.items()},
        "character_external_equals_internal_equals_preload":
            char_edges["序列化外部表"] == char_edges["包内声明"] == char_edges["预加载表"],
        "character_manifest_only_direct": len(char_edges["根清单"] - char_edges["序列化外部表"]),
        "of_these_indirectly_reachable": indirect,
        "indexed_edge_endpoints_missing": len({p for es in edges.values() for e in es for p in e} - sizes.keys()),
        "table_text_asset_count": sum(objects[p]["objects"].get("TextAsset", 0) for p in char_tables),
        "previous_independent_check": {"packages": len(independent),
                                       "unresolved_preload_positions": sum(s["gaps"] for s in independent),
                                       "female_body_affected": any(s["femaleBodyGap"] for s in independent)},
        "closures_include_roots": reach,
    }


def catalog_stats(sizes, catalog):
    categories = {r["id"]: r for r in catalog["categories"]}
    api = read_json("editor-study/data/api.json")
    declared = {v["value"] for t in api["types"] if t["name"] == "ChaListDefine.CategoryNo"
                for v in t["fields"]}
    groups = {
        "female_preset": {0}, "male_reference": {1}, "eye_and_layout": {2, 3, 7, 8, 600},
        "body_and_head": {99, 100}, "hair": set(range(101, 105)), "clothes": set(range(105, 113)),
        "accessories": set(range(120, 131)), "face_materials": set(range(400, 419)),
        "body_materials_nails": set(range(420, 427)), "patterns_shading_gloss": set(range(430, 434)),
    }
    if set(categories) - set.union(*groups.values()):
        raise ValueError("Unclassified catalog category")
    items = read_rows("loading-study/data/items.csv")
    pairs = read_rows("engine-study/data/catalog.csv")
    grouped = {}
    for label, ids in groups.items():
        rows = [r for i, r in categories.items() if i in ids]
        stats = {"categories": len(rows), "rows": sum(r["rows"] for r in rows),
                 "keys": sum(r["unique"] for r in rows),
                 "duplicate_keys": sum(r["category"] in ids for r in catalog["conflicts"])}
        if label in ("hair", "clothes", "accessories"):
            relevant = [r for r in items if int(r["分类"]) in ids]
            by_key = defaultdict(list)
            for row in relevant:
                by_key[(row["分类"], row["条目"])].append(row)
            real = {k: v for k, v in by_key.items() if any(r["占位"] == "0" for r in v)}
            used = {k for k, v in real.items() if any(int(r["原始键命中槽数"]) for r in v)}
            changed = {(r["分类"], r["条目"]) for r in pairs
                       if int(r["分类"]) in ids and r["vertexBuffers 相同"] == "False"}
            stats["sample_check"] = {
                "indexed_rows": len(relevant), "real_keys": len(real), "used_real_keys": len(used),
                "unused_real_keys": len(real) - len(used),
                "real_keys_with_id_zero": sum(k[1] == "0" for k in real),
                "ambiguous_root_keys": sum(any(r["普通根数量"] != "1" or r["low根数量"] != "1"
                                               for r in v) for v in real.values()),
                "missing_main_packages": len({r["主包"] for v in real.values() for r in v} - sizes.keys()),
                "changed_vertex_buffer_keys": len(changed), "used_changed_keys": len(changed & used),
                "same_total_bytes_but_changed_vertex_buffer_keys": sum(
                    len({r["普通合计字节"] for r in real[k]}) == 1 for k in changed),
                "rows_with_extra_textures": sum(int(r["目录新增纹理数"] or "0") > 0 for r in relevant),
            }
        grouped[label] = stats
    source = read_json("editor-study/data/shape.json")["summary"]
    return {
        "enum_values": len(declared), "listed_categories": len(categories),
        "enum_values_without_rows": len(declared - categories.keys()),
        "rows": sum(v["rows"] for v in grouped.values()), "keys": sum(v["keys"] for v in grouped.values()),
        "groups": grouped, "sample_outfits": catalog["summary"]["outfits"],
        "shape_prior_evidence": {k: {key: source[k][key] for key in (
            "entries", "nodes", "tracks", "samplesPerTrack", "sharedNodes", "flat")} for k in ("face", "body")},
    }


def main():
    files, sizes, packages, objects = audit_files()
    catalog = read_json("editor-study/data/outfit.json")
    report = {
        "checked_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "root": str(ROOT), "runtime_tested": False,
        "live_file_checks": files,
        "snapshot_matches_live": not files["issues"],
        "prior_graph_recomputed_with_live_lengths": graph_stats(sizes, packages, objects, catalog),
        "prior_catalog_recounted": catalog_stats(sizes, catalog),
    }
    (HERE / "inventory.json").write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n",
                                         encoding="utf-8")
    print(f"SHA-256 {files['sha256_match']}/{files['files']} matched. Issues: {files['issues']}")


if __name__ == "__main__":
    main()
