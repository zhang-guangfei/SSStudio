# /// script
# requires-python = ">=3.10"
# dependencies = ["dnfile==0.18.0", "pefile==2024.8.26"]
# ///
"""Read-only startup inventory. Does not load native libraries or execute game code.

uv run --script architecture/tools/audit_boot.py [GAME_ROOT] --out architecture/data/boot.json
"""

import argparse
from collections import Counter
import configparser
import json
import logging
from pathlib import Path
import re
import sys

import dnfile
import pefile

DEFAULT = Path(r"E:\ILLGAMES\SamabakeScramble")
LOG = "BepInEx/LogOutput.log"
PRELOADER = "BepInEx/core/BepInEx.Unity.IL2CPP.dll"
FOLDERS = [
    "dotnet", "BepInEx/core", "BepInEx/patchers", "BepInEx/plugins",
    "BepInEx/SamabakeScramble/interop", "BepInEx/SamabakeScramble/unity-libs",
]
NATIVE = ["SamabakeScramble.exe", "UnityPlayer.dll", "GameAssembly.dll",
          "baselib.dll", "hid.dll", "dotnet/coreclr.dll"]
INTERESTING_EXPORTS = {"UnityMain", "il2cpp_init", "coreclr_initialize"}
REFERENCES = {
    "BepInEx.Core", "BepInEx.Preloader.Core", "BepInEx.Unity.IL2CPP",
    "BepInEx.Unity.Common", "Il2CppInterop.Runtime", "Il2CppInterop.Generator",
    "Il2CppInterop.HarmonySupport", "Il2CppInterop.Common", "0Harmony",
    "Assembly-CSharp", "UnityEngine.CoreModule", "UnityEngine.UI", "IL",
    "Cpp2IL.Core", "LibCpp2IL",
}


def read_config(root):
    cfg = configparser.ConfigParser(interpolation=None)
    cfg.read(root / "doorstop_config.ini", encoding="utf-8-sig")
    values = {}
    for section, field in [
        ("General", "enabled"), ("General", "target_assembly"),
        ("Il2Cpp", "coreclr_path"), ("Il2Cpp", "corlib_dir"),
    ]:
        raw = cfg.get(section, field, fallback="").strip()
        key = section + "." + field
        if field == "enabled":
            values[key] = cfg.getboolean(section, field, fallback=None)
            continue
        # Limit output to installation-relative paths, never inspect an external path.
        path = (root / raw.replace("\\", "/")).resolve()
        if not raw or not path.is_relative_to(root):
            values[key] = None
            continue
        values[key] = {"path": path.relative_to(root).as_posix(), "exists": path.exists()}
    return values


def scan_native(file):
    pe = pefile.PE(str(file), fast_load=True)
    try:
        pe.parse_data_directories(directories=[0, 1, 2, 13])
        name = file.name
        symbols = {s.name.decode("ascii", "replace")
                   for s in getattr(getattr(pe, "DIRECTORY_ENTRY_EXPORT", None), "symbols", [])
                   if s.name}
        imports = {}
        candidates = {Path(p).name.lower() for p in NATIVE}
        for kind in ("IMPORT", "DELAY_IMPORT"):
            for desc in getattr(pe, "DIRECTORY_ENTRY_" + kind, []):
                dependency = desc.dll.decode("ascii", "replace")
                if dependency.lower() in candidates:
                    imports[dependency] = {
                        "table": kind,
                        "count": len(desc.imports),
                        "selected_symbols": sorted(
                            i.name.decode("ascii", "replace") for i in desc.imports
                            if i.name and i.name.decode("ascii", "replace") in INTERESTING_EXPORTS
                        ),
                    }
        result = {
            "machine": pefile.MACHINE_TYPE.get(pe.FILE_HEADER.Machine, hex(pe.FILE_HEADER.Machine)),
            "has_clr_directory": bool(pe.OPTIONAL_HEADER.DATA_DIRECTORY[14].Size),
            "selected_imports": imports,
            "selected_exports": sorted(symbols & INTERESTING_EXPORTS),
        }
        for group in getattr(pe, "FileInfo", []):
            for record in group:
                for table in getattr(record, "StringTable", []):
                    for key in ("ProductName", "FileDescription", "ProductVersion"):
                        raw = table.entries.get(key.encode())
                        if raw:
                            result[key] = raw.decode("utf-8", "replace").split(" @Commit")[0]
        if name.lower() in {"unityplayer.dll", "hid.dll"}:
            data = file.read_bytes().lower()
            markers = ["GameAssembly.dll", "il2cpp_init", "doorstop_config.ini", "coreclr_initialize"]
            result["literal_markers_only"] = [
                s for s in markers if any(s.lower().encode(enc) in data for enc in ("ascii", "utf-16-le"))
            ]
        return result
    finally:
        pe.close()


def plugin_metadata(blob):
    """Decode only the three fixed SerString arguments of BepInEx.BepInPlugin."""
    if blob[:2] != b"\x01\x00":
        raise ValueError
    p = 2
    values = []
    for _ in range(3):
        start = blob[p]
        width = 1 if start < 128 else 2 if start < 192 else 4 if start < 224 else 0
        if not width:
            raise ValueError
        length = int.from_bytes(blob[p:p+width], "big") & {1: 127, 2: 16383, 4: 536870911}[width]
        p += width
        if not 0 < length <= 256 or p + length > len(blob):
            raise ValueError
        values.append(blob[p:p+length].decode("utf-8"))
        p += length
    return dict(zip(("guid", "name", "version"), values))


def scan_managed(file, kind):
    pe = dnfile.dnPE(str(file), clr_lazy_load=True)
    try:
        if pe.net is None:
            return []
        t = pe.net.mdtables
        assembly = t.Assembly.rows[0]
        if kind == "patchers":
            version = ".".join(str(getattr(assembly, part)) for part in
                               ("MajorVersion", "MinorVersion", "BuildNumber", "RevisionNumber"))
            return [{"name": str(assembly.Name), "version": version}]
        refs = {str(row.Name) for row in t.AssemblyRef or []}
        selected = sorted(refs & REFERENCES)
        if kind == "core":
            return [{
                "name": str(assembly.Name), "IL_only": pe.net.Flags.CLR_ILONLY,
                "requires_32bit": pe.net.Flags.CLR_32BITREQUIRED,
                "selected_references": selected,
            }]
        entries = []
        for attr in t.CustomAttribute or []:
            parent = getattr(attr.Type.row, "Class", None)
            if parent and str(getattr(parent.row, "TypeName", "")) == "BepInPlugin" and \
                    str(getattr(parent.row, "TypeNamespace", "")) == "BepInEx":
                info = plugin_metadata(attr.Value.value)
                info["selected_references"] = selected
                entries.append(info)
        return entries
    finally:
        pe.close()


def static_inventory(root):
    folders = {
        folder: sorted((root / folder).rglob("*.dll"), key=lambda f: f.as_posix().lower())
        for folder in FOLDERS
    }
    result = {
        "config_file": "doorstop_config.ini",
        "doorstop": read_config(root),
        "native_pe": {key: scan_native(root / key) for key in NATIVE if (root / key).is_file()},
        "dll_counts_recursive": {key: len(items) for key, items in folders.items()},
        "core": [], "patchers": [], "plugins": [], "dlls_without_plugin_declaration": [],
        "metadata_read_failed": [],
    }
    for kind in ("core", "patchers", "plugins"):
        files = [root / PRELOADER] if kind == "core" else folders["BepInEx/" + kind]
        for file in files:
            relative = file.relative_to(root).as_posix()
            try:
                rows = scan_managed(file, kind)
            except (OSError, IndexError, AttributeError, ValueError, TypeError, pefile.PEFormatError):
                result["metadata_read_failed"].append(relative)
                continue
            if not rows and kind == "plugins":
                result["dlls_without_plugin_declaration"].append(relative)
            for row in rows:
                result[kind].append({"path": relative, **row})
    return result


def log_summary(root):
    """Extract allowlisted lifecycle events only. Do not copy arbitrary log text."""
    observed = {
        "file": LOG, "exists": (root / LOG).is_file(), "events": {},
        "patchers_loaded": [], "plugins_loading": [],
        "interop_registration_lines": 0, "slider_success_lines": 0,
        "errors_by_source": Counter(), "warnings_by_source": Counter(),
    }
    if not observed["exists"]:
        return observed
    events = [
        ("Preloader", "bepinex", r"BepInEx ([0-9a-zA-Z.\-+]+) - SamabakeScramble.*"),
        ("BepInEx", "bitness", r"Process bitness: (\d+-bit \(x\w+\))"),
        ("BepInEx", "unity", r"Running under Unity ([0-9a-z.]+)"),
        ("BepInEx", "runtime", r"Runtime information: (\.NET [0-9.]+)"),
        ("Preloader", "patcher_count", r"(\d+) patcher plugins loaded"),
        ("Preloader", "assemblies_discovered", r"(\d+) assemblies discovered"),
        ("AssemblyPatcher", "assembly_patches_executing", r"Executing (\d+) patch\(es\)"),
        ("BepInEx", "chainloader_initialized", "Chainloader initialized"),
        ("BepInEx", "planned_plugin_count", r"(\d+) plugins to load"),
        ("BepInEx", "chainloader_startup_complete", "Chainloader startup complete"),
        ("SVS_SliderUnlock", "slider_unlock_self_report", "Plugin SVS_SliderUnlock is loaded!"),
        ("SVS_SliderUnlock", "slider_character_creation_undo", r"\[CharacterCreation\.HumanCustom\..*EntryUndo.*\] Success!"),
    ]
    sources = {"Unity", "BGM Loader", "Il2CppInterop", "HarmonyX", "XUnity.AutoTranslator", "BepInEx"}
    with (root / LOG).open(encoding="utf-8-sig", errors="replace") as log:
        for line, raw in enumerate(log, 1):
            match = re.fullmatch(r"\[(\w+)\s*:\s*([^\]]+)\]\s*(.*)", raw.strip())
            if not match:
                continue
            level, source, message = match.groups()
            source = source.strip()
            if level in ("Warning", "Error"):
                observed[level.lower() + "s_by_source"][source if source in sources else "other"] += 1
                continue
            for src, key, pattern in events:
                event = re.fullmatch(pattern, message) if source == src else None
                if event:
                    value = event[1] if event.groups() else True
                    if isinstance(value, str) and value.isdigit():
                        value = int(value)
                    observed["events"][key] = {"line": line, "value": value}
            if source == "Il2CppInterop" and message.startswith("Registered mono type "):
                observed["interop_registration_lines"] += 1
            if source == "SVS_SliderUnlock" and message.endswith("] Success!"):
                observed["slider_success_lines"] += 1
            if source in ("BepInEx", "AssemblyPatcher"):
                pattern = r"(?:Loading|Loaded \d+ patcher types? from) \[([\w. \-+]{1,128}) ([\d.]+)\]"
                plugin = re.fullmatch(pattern, message)
                if plugin:
                    key = "plugins_loading" if source == "BepInEx" else "patchers_loaded"
                    observed[key].append({"line": line, "name": plugin[1], "version": plugin[2]})
    return observed


def normalized_version(value):
    return value.split(".") + ["0"] * max(0, 4 - len(value.split(".")))


def compare(inventory, observed):
    result = {}
    for group, event in (("plugins", "plugins_loading"), ("patchers", "patchers_loaded")):
        items = []
        for row in observed[event]:
            candidates = [m["path"] for m in inventory[group]
                          if m["name"] == row["name"] and
                          normalized_version(m["version"]) == normalized_version(row["version"])]
            items.append({"log_line": row["line"], "name": row["name"], "candidate_paths": candidates})
        result[group] = {"unique_matches": sum(len(v["candidate_paths"]) == 1 for v in items),
                         "by_log_event": items}
    return result


def main():
    parser = argparse.ArgumentParser(description="静态检查 Unity 启动组件和现有 BepInEx 日志")
    parser.add_argument("root", type=Path, nargs="?", default=DEFAULT, help="游戏根目录")
    parser.add_argument("--out", type=Path, help="可选的 JSON 输出路径，默认写标准输出")
    args = parser.parse_args()
    root = args.root.resolve()
    if not (root / "SamabakeScramble.exe").is_file():
        parser.error("游戏根目录中未找到 SamabakeScramble.exe")
    logging.disable(logging.WARNING)
    inventory = static_inventory(root)
    history = log_summary(root)
    results = {
        "scope": "SamabakeScramble。仅检查本机安装文件和既有日志，未启动游戏、插件或运行时。路径均相对于游戏目录。",
        "static": inventory,
        "log_observed": history,
        "correlation": compare(inventory, history),
        "reading_notes": [
            "PE 仅列出相关模块和符号。导入表显示所需模块名，字符串和版本资源只能支持候选关系，无法确定进程实际加载的完整路径。",
            "Doorstop 配置显示本地 CoreCLR 和 BepInEx 目标。IL2CPP 游戏代码与 .NET 插件运行环境分列。配置生效状态仍取决于该次启动。",
            "插件目录递归统计含依赖和翻译适配库。插件身份取自 BepInEx.BepInPlugin 特性，补丁程序集用 Assembly 名和版本。",
            "候选路径按日志中名称及版本匹配，版本缺位补零。唯一匹配仍非运行时模块路径追踪。程序集引用不等于方法实际执行。",
            "日志行号从 1 开始，记录一次既有文件中的事件。Loading 表示加载尝试。Chainloader 完成不能证明每项功能可用。",
            "patcher 加载数与 AssemblyPatcher 执行数是两个指标。后者不能衡量插件后续的运行时行为。错误和警告按日志头计数。",
        ],
    }
    text = json.dumps(results, ensure_ascii=False, indent=2) + "\n"
    if args.out:
        dest = args.out.resolve()
        if dest.is_relative_to(root) or dest.suffix.lower() != ".json":
            parser.error("请使用游戏目录外的 JSON 输出路径")
        dest.write_text(text, encoding="utf-8")
    else:
        sys.stdout.buffer.write(text.encode("utf-8"))


if __name__ == "__main__":
    main()
