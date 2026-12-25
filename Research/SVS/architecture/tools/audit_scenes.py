# /// script
# requires-python = ">=3.10"
# dependencies = ["UnityPy==1.25.4"]
# ///
r"""只读生成当前 Unity 安装的场景索引和 AssetBundleManifest 路径索引。

uv run --script architecture/tools/audit_scenes.py "E:\ILLGAMES\SamabakeScramble"

默认写入本脚本上级的 data 目录，可通过 --out 修改。输入限于上述安装的
内置序列化文件、Addressables 元数据与包、abdata 根目录清单及包路径。
不执行程序、游戏程序集或插件，不读取 UserData，不输出图片和资源内容。
按 Unity 2021.3 与 Addressables 1.19.19 的实测结构读取，不支持任意版本。
"""
import argparse
from base64 import b64decode
from collections import Counter, defaultdict
import json
from pathlib import Path
import re
import struct
import warnings

import UnityPy

ROOT = Path(r"E:\ILLGAMES\SamabakeScramble")
OUT = Path(__file__).resolve().parents[1] / "data"


def require(condition, hint):
    if not condition:
        raise ValueError(hint)


def read_json(file):
    return json.loads(file.read_text(encoding="utf-8-sig"))


def load(file):
    # Bytes input prevents implicit dependency resolution against unrelated files.
    env = UnityPy.load(file.read_bytes())
    require(len(env.assets) == 1, f"{file.name}: expected a single SerializedFile")
    return env.assets[0]


def single(asset, name):
    matches = [obj for obj in asset.objects.values() if obj.type.name == name]
    require(len(matches) == 1, f"Expected exactly one {name}")
    return matches[0].read_typetree()


def summary(asset, path):
    return {
        "file": path.name,
        "bytes": path.stat().st_size,
        "resS_bytes": path.with_name(path.name + ".resS").stat().st_size
        if path.with_name(path.name + ".resS").is_file() else 0,
        "unity_version": str(asset.unity_version),
        "platform_id": int(asset.target_platform),
        "externals": [x.path for x in asset.externals],
        "objects": Counter(o.type.name for o in asset.objects.values()),
        "object_count": len(asset.objects),
    }


def short_type(ns, cls):
    return ".".join(filter(None, [ns, cls]))


def built_in(data):
    global_file = data / "globalgamemanagers"
    global_data = load(global_file)
    settings = single(global_data, "BuildSettings")
    player = single(global_data, "PlayerSettings")
    paths = settings["scenes"]
    build = {
        "company": player["companyName"],
        "product": player["productName"],
        "player_bundle_version": player["bundleVersion"],
        "unity_version": settings["m_Version"],
        "graphics_api_ids": settings["m_GraphicsAPIs"],
        "debug_build": settings["isDebugBuild"],
        "scene_paths": paths,
        "scene_count": len(paths),
        "global_managers": summary(global_data, global_file),
    }
    global_assets_file = data / "globalgamemanagers.assets"
    global_assets = load(global_assets_file)
    build["global_assets"] = summary(global_assets, global_assets_file)
    scripts = {}
    for obj in global_assets.objects.values():
        if obj.type.name == "MonoScript":
            script = obj.read()
            scripts[obj.path_id] = (
                script.m_AssemblyName, short_type(script.m_Namespace, script.m_ClassName),
            )
    resources = data / "resources.assets"
    build["resources_assets"] = summary(load(resources), resources)
    levels, shared = [], []
    for file in data.glob("level*"):
        match = re.fullmatch(r"level(\d+)", file.name)
        if not match:
            continue
        index = int(match[1])
        path = paths[index] if index < len(paths) else None
        asset = load(file)
        info = summary(asset, file)
        objects, roots = {}, set()
        classes, assemblies = Counter(), Counter()
        unresolved = 0
        for obj in asset.objects.values():
            if obj.type.name == "GameObject":
                objects[obj.path_id] = obj.read().m_Name
            elif obj.type.name in ("Transform", "RectTransform"):
                transform = obj.read()
                if not transform.m_Father.m_PathID:
                    roots.add(transform.m_GameObject.m_PathID)
            elif obj.type.name == "MonoBehaviour" and path:
                # Only read standard header fields: no parsing of game-defined component payloads.
                ref = obj.read(check_read=False).m_Script
                if not (0 < ref.m_FileID <= len(info["externals"])
                        and info["externals"][ref.m_FileID - 1] == global_assets_file.name
                        and ref.m_PathID in scripts):
                    unresolved += 1
                    continue
                assembly, cls = scripts[ref.m_PathID]
                assemblies[assembly] += 1
                if assembly in ("Assembly-CSharp.dll", "Assembly-CSharp-firstpass.dll", "IL.dll"):
                    classes[cls] += 1
        info.update(
            index=index, scene_path=path, scene_name=Path(path).stem if path else None,
            roots=[objects[k] for k in sorted(roots)],
            registered=path is not None, game_scripts=classes if path else None,
            script_assemblies=assemblies if path else None,
            unresolved_scripts=unresolved if path else None,
        )
        levels.append(info)
    levels.sort(key=lambda level: level["index"])
    build["unregistered_level_files"] = [v["file"] for v in levels if not v["registered"]]
    build["missing_level_indices"] = sorted(set(range(len(paths))) - {v["index"] for v in levels})
    for file in data.glob("sharedassets*.assets"):
        match = re.fullmatch(r"sharedassets(\d+)\.assets", file.name)
        if not match:
            continue
        info = summary(load(file), file)
        info["index"] = int(match[1])
        info["direct_level_references"] = [
            level["file"] for level in levels if file.name in level["externals"]
        ]
        shared.append(info)
    shared.sort(key=lambda entry: entry["index"])
    return build, levels, shared


def assemblies(data):
    raw = read_json(data / "ScriptingAssemblies.json")
    calls = read_json(data / "RuntimeInitializeOnLoads.json")["root"]
    entries = dict(zip(raw["names"], raw["types"], strict=True))
    require(len(entries) == len(raw["names"]), "Duplicate assembly name")
    return {
        "count": len(entries), "type_code_counts": Counter(entries.values()),
        "by_name": entries, "runtime_init_count": len(calls),
        "runtime_init": [{
            "assembly": c["assemblyName"],
            "method": short_type(c["nameSpace"], c["className"]) + "." + c["methodName"],
            "load_type": c["loadTypes"],
        } for c in calls],
    }


def catalog_entries(catalog):
    # Unity Addressables 1.19 uses 7 signed little-endian integers per location.
    entries, key_data, bucket_data = [
        b64decode(catalog[f"m_{k}DataString"], validate=True) for k in ("Entry", "Key", "Bucket")
    ]
    integer = struct.Struct("<i")
    number = integer.unpack_from(entries)[0]
    require(len(entries) == number * 28 + 4, "Invalid catalog entry size")
    keys = []
    p = 4
    require(integer.unpack_from(bucket_data) == integer.unpack_from(key_data), "Catalog key mismatch")
    for _ in range(integer.unpack_from(bucket_data)[0]):
        offset, n = struct.unpack_from("<ii", bucket_data, p)
        p += 8
        require(0 <= n <= number and 0 <= offset < len(key_data), "Invalid bucket")
        p += n * 4
        kind = key_data[offset]
        size = integer.unpack_from(key_data, offset + 1)[0]
        if kind == 0:
            require(0 <= size <= len(key_data) - offset - 5, "Invalid ASCII key")
            keys.append(key_data[offset + 5:offset + 5 + size].decode("ascii"))
        elif kind == 4:
            keys.append(size)
        else:
            raise ValueError(f"Unsupported catalog key type {kind}")
    require(p == len(bucket_data), "Trailing bucket data")
    locations = []
    for internal, provider, dependency, _, _, key, typ in struct.iter_unpack("<7i", entries[4:]):
        name = catalog["m_InternalIds"][internal].replace("\\", "/")
        compressed = re.fullmatch(r"(\d+)#(.*)", name)
        if compressed:
            name = catalog["m_InternalIdPrefixes"][int(compressed[1])] + compressed[2]
        locations.append({
            "address": keys[key], "internal_id": name,
            "provider": catalog["m_ProviderIds"][provider].rsplit(".", 1)[-1],
            "type": catalog["m_resourceTypes"][typ]["m_ClassName"],
            "dependency_key": keys[dependency] if dependency >= 0 else None,
        })
    return locations, len(keys)


def addressables(aa, scene_paths):
    settings = read_json(aa / "settings.json")
    catalog = read_json(aa / "catalog.json")
    target = settings["m_buildTarget"]
    require(target == "StandaloneWindows64" and settings["m_AddressablesVersion"] == "1.19.19",
            "Unexpected Addressables target/version")
    locations, key_count = catalog_entries(catalog)
    counts = Counter()
    catalog_scenes = {}
    sources, prefabs = {}, {}
    for entry in locations:
        provider = entry["provider"]
        if entry["type"].endswith(".SceneInstance"):
            catalog_scenes[entry["address"]] = "Assets/" + entry["internal_id"] + ".unity"
            provider = provider or "SceneInstance (empty provider)"
        elif provider == "AssetBundleProvider":
            sources[entry["address"]] = Path(entry["internal_id"]).name
        elif provider == "BundledAssetProvider" and entry["type"] == "UnityEngine.GameObject":
            prefabs[entry["dependency_key"]] = entry
        counts[provider] += 1
    require(set(sources) == set(prefabs), "Expected one GameObject entry per bundle")
    bundles = []
    for key, filename in sorted(sources.items(), key=lambda item: item[1]):
        file = aa / target / filename
        asset = load(file)
        bundle = single(asset, "AssetBundle")
        prefab = prefabs[key]
        containers = [k for k, _ in bundle["m_Container"]]
        require([prefab["internal_id"].lower()] == [k.lower() for k in containers],
                f"Prefab mismatch for {filename}")
        bundles.append({
            "file": filename, "bytes": file.stat().st_size,
            "address": prefab["address"], "prefab": prefab["internal_id"],
            "streamed_scene": bundle["m_IsStreamedSceneAssetBundle"],
            "dependencies": bundle["m_Dependencies"], "object_count": len(asset.objects),
            "objects": Counter(obj.type.name for obj in asset.objects.values()),
            "catalog_locations": sum(e["dependency_key"] == key for e in locations),
        })
    return {
        "build_target": target, "version": settings["m_AddressablesVersion"],
        "locator": catalog["m_LocatorId"], "settings_catalogs": [
            v["m_InternalId"] for v in settings["m_CatalogLocations"]
        ],
        "internal_id_count": len(catalog["m_InternalIds"]), "key_count": key_count,
        "location_count": len(locations), "provider_counts": counts,
        "catalog_scene_paths": catalog_scenes,
        "build_scene_path_difference": sorted(set(catalog_scenes.values()) ^ set(scene_paths)),
        "bundles": bundles, "bundle_count": len(bundles),
        "uncataloged_bundle_files": sorted(
            {p.name for p in (aa / target).glob("*.bundle")} - set(sources.values())
        ),
    }


def manifests(ab, fallback_version):
    indexed = []
    claims, by_manifest = defaultdict(list), {}
    on_disk = {p.relative_to(ab).as_posix() for p in ab.rglob("*.unity3d") if p.is_file()}
    UnityPy.config.FALLBACK_UNITY_VERSION = fallback_version
    for file in sorted(ab.iterdir()):
        if not file.is_file() or file.suffix:
            continue
        # Some craft manifests intentionally have no Unity revision in their headers.
        with file.open("rb") as fp:
            revision = fp.read(64)[18:].split(b"\0", 1)[0].decode("ascii")
        with warnings.catch_warnings():
            warnings.filterwarnings("ignore", message=".*[Ff]allback.*")
            asset = load(file)
        obj = single(asset, "AssetBundleManifest")
        names = dict(obj["AssetBundleNames"])
        info = dict(obj["AssetBundleInfos"])
        require(names.keys() == info.keys(), f"Manifest IDs mismatch: {file.name}")
        n_edges = 0
        for key, path in sorted(names.items()):
            deps = [names[value] for value in info[key]["AssetBundleDependencies"]]
            n_edges += len(deps)
            claims[path].append(file.name)
            indexed.append({
                "manifest": file.name, "id": key, "path": path,
                "dependencies": deps, "exists": path in on_disk,
            })
        by_manifest[file.name] = {
            "revision_in_header": revision, "entries": len(names), "edges": n_edges,
            "categories": Counter(path.split("/")[0] for path in names.values()),
        }
    edges = [(r["path"], dep) for r in indexed for dep in r["dependencies"]]
    edges_set = set(edges)
    targets = Counter(dep for _, dep in edges)
    unlisted = sorted(on_disk - claims.keys())
    return {
        "count": len(by_manifest), "by_manifest": by_manifest,
        "manifest_index_file": "manifest-index.json", "record_count": len(indexed),
        "unique_paths": len(claims), "on_disk_unity3d": len(on_disk),
        "duplicates": {k: v for k, v in claims.items() if len(v) > 1},
        "missing_files": sorted(claims.keys() - on_disk),
        "unlisted_count": len(unlisted), "unlisted_files": unlisted,
        "unlisted_categories": Counter(path.split("/")[0] for path in unlisted),
        "entries_with_dependencies": sum(bool(r["dependencies"]) for r in indexed),
        "edges": len(edges), "distinct_edges": len(edges_set),
        "source_categories": Counter(r["path"].split("/")[0] for r in indexed if r["dependencies"]),
        "direct_mutual_pairs": sorted((a, b) for a, b in edges_set if a < b and (b, a) in edges_set),
        "top_dependency_targets": targets.most_common(12),
    }, indexed


def audit(root):
    data = root / "SamabakeScramble_Data"
    build, levels, shared = built_in(data)
    aa = addressables(data / "StreamingAssets" / "aa", build["scene_paths"])
    manifest, records = manifests(root / "abdata", build["unity_version"])
    report = {
        "schema": 1, "parser": f"UnityPy {UnityPy.__version__}",
        "notes": [
            "BuildSettings 提供场景索引，Addressables 提供另一组场景路径。索引顺序不能直接当作运行时跳转顺序。",
            "level 的 externals 来自序列化文件引用表。同编号的 sharedassets 未必在表内。",
            "仅对登记场景匹配当前构建的 MonoScript 引用。game_scripts 限 Assembly-CSharp、Assembly-CSharp-firstpass、IL 三个程序集。",
            "仅统计磁盘记录和声明依赖，不推断插件加载、运行时动态寻址、重复路径优先级、补丁版本或许可证状态。",
            "部分 craft 清单头为 0.0.0，读包时以 BuildSettings 的 Unity 版本回退。manifest-index.json 中 id 仅在相应 manifest 中有效。",
            "清单文件匹配仅按 abdata 相对路径检查存在性，未核验内容哈希。依赖仅来自各清单的 AssetBundleDependencies。",
        ],
        "build": build, "levels": levels, "shared_assets": shared,
        "assemblies": assemblies(data), "addressables": aa, "manifests": manifest,
    }
    return report, records


def main():
    parser = argparse.ArgumentParser(description="只读索引内置场景、Addressables 和 abdata 清单")
    parser.add_argument("root", type=Path, nargs="?", default=ROOT, help="游戏根目录")
    parser.add_argument("--out", type=Path, default=OUT, help="JSON 输出目录")
    args = parser.parse_args()
    root, out = args.root.resolve(), args.out.resolve()
    if out.is_relative_to(root):
        parser.error("输出目录必须位于游戏安装目录之外")
    report, records = audit(root)
    out.mkdir(parents=True, exist_ok=True)
    for name, obj in (("scenes.json", report), ("manifest-index.json", records)):
        text = json.dumps(obj, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
        (out / name).write_text(text, encoding="utf-8", newline="\n")
        print(f"{name}  {len(text.encode('utf-8'))} bytes")


if __name__ == "__main__":
    main()
