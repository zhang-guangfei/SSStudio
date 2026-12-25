# /// script
# requires-python = ">=3.10"
# dependencies = ["UnityPy==1.25.4", "lz4==4.4.5"]
# ///
r"""只读统计 abdata 内 .unity3d 包，输出 bundle-objects.json 和 bundle-scenes.json。

uv run --script architecture/tools/audit_objects.py "E:\ILLGAMES\SamabakeScramble"

基于本机 UnityFS 8、SerializedFile 22 和小端序 StandaloneWindows64。
只读块目录、对象表与 AssetBundle 元数据。压缩包只解压覆盖元数据的块。
0.0.0 保留为包头的原始版本号，按序列化文件格式版本解析，无需补写版本。
同一个包中的多个序列化文件合并计数。不同包之间保留重复的对象记录。
不执行程序、插件或游戏代码，不输出资源内容。失败的包记录错误并设置非零退出码。
"""
import argparse
from bisect import bisect_right
from collections import Counter
from io import BytesIO
import json
from pathlib import Path
import struct

from lz4.block import decompress
from UnityPy.enums import ClassIDType

ROOT = Path(r"E:\ILLGAMES\SamabakeScramble")
OUT = Path(__file__).resolve().parents[1] / "data"
LIMIT = 64 << 20


def require(ok, message):
    if not ok:
        raise ValueError(message)


def unpack(stream, layout):
    return struct.unpack(layout, stream.read(struct.calcsize(layout)))


def cstring(stream):
    v = bytearray()
    while len(v) < 1024:
        c = stream.read(1)
        if c == b"\0":
            return v.decode("ascii")
        if not c:
            break
        v.extend(c)
    raise ValueError("Invalid UnityFS string")


def align(stream, n):
    stream.seek((stream.tell() + n - 1) // n * n)


def directory(fp, disk_size):
    size, packed, raw, flags = unpack(fp, ">QIII")
    require(size == disk_size and flags == 0x243, "Unexpected archive size or flags")
    require(0 < raw <= LIMIT and 0 < packed <= LIMIT, "Invalid archive directory size")
    align(fp, 16)
    table = BytesIO(decompress(fp.read(packed), uncompressed_size=raw))
    align(fp, 16)
    table.seek(16)
    n, = unpack(table, ">I")
    require(0 < n <= min(500_000, raw // 10), "Invalid block count")
    starts, blocks = [], []
    logical, physical = 0, fp.tell()
    for _ in range(n):
        plain, compressed, code = unpack(table, ">IIH")
        codec = code & 0x3F
        require(plain > 0 and compressed > 0, "Empty data block")
        if codec == 0:
            require(plain == compressed, "Raw block size mismatch")
        else:
            require(codec in (2, 3) and max(plain, compressed) <= LIMIT, "Unsupported block")
        starts.append(logical)
        blocks.append((physical, plain, compressed, codec))
        logical += plain
        physical += compressed
    require(physical <= disk_size, "Archive data exceeds file size")
    count, = unpack(table, ">I")
    require(0 < count <= raw // 21, "Invalid number of nodes")
    nodes = []
    for _ in range(count):
        start, length, flag = unpack(table, ">QQI")
        cstring(table)
        require(start + length <= logical, "Node exceeds archive data")
        if flag & 4:
            nodes.append((start, length))
    require(nodes and table.tell() == raw, "Invalid serialized node table")
    return starts, blocks, nodes


def span(fp, starts, blocks, pos, length):
    """Return only the desired logical byte range without expanding the archive."""
    require(0 < length <= LIMIT, "Unexpected metadata size")
    chunks = bytearray()
    index = bisect_right(starts, pos) - 1
    while length:
        physical, plain, packed, codec = blocks[index]
        inner = pos - starts[index]
        count = min(plain - inner, length)
        require(count > 0, "Invalid block offset")
        if codec:
            fp.seek(physical)
            block = decompress(fp.read(packed), uncompressed_size=plain)
            require(len(block) == plain, "Bad LZ4 block length")
            chunks.extend(block[inner:inner + count])
        else:
            fp.seek(physical + inner)
            chunk = fp.read(count)
            require(len(chunk) == count, "Truncated metadata")
            chunks.extend(chunk)
        pos += count
        length -= count
        index += 1
    return chunks


def bundle_header(data):
    """Read the AssetBundle class's container and scene flag, not any referenced object."""
    stream = BytesIO(data)

    def string():
        n, = unpack(stream, "<I")
        require(n <= len(data) - stream.tell(), "Invalid AssetBundle string")
        value = stream.read(n).decode("utf-8")
        align(stream, 4)
        return value

    name = string()
    entries, = unpack(stream, "<I")
    stream.seek(12 * entries, 1)  # m_PreloadTable
    paths = []
    for _ in range(unpack(stream, "<I")[0]):
        key = string()
        if key.lower().endswith(".unity"):
            paths.append(key)
        stream.seek(20, 1)  # AssetInfo
    stream.seek(24, 1)  # m_MainAsset and m_RuntimeCompatibility
    string()  # m_AssetBundleName
    for _ in range(unpack(stream, "<I")[0]):
        string()
    flag, = unpack(stream, "<B")
    require(flag in (0, 1), "Invalid streamed scene flag")
    return {"bundle_name": name, "scene_paths": paths, "streamed_scene": bool(flag)}


def count_objects(fp, starts, blocks, start, length, revision, headers):
    header = span(fp, starts, blocks, start, 48)
    require(struct.unpack_from(">I", header, 8)[0] == 22 and header[16] == 0,
            "Expected little-endian SerializedFile 22")
    meta_size, extent, data_offset = struct.unpack_from(">IQQ", header, 20)
    require(0 < meta_size <= data_offset - 48 and data_offset <= extent <= length,
            "Unexpected SerializedFile extent")
    meta = BytesIO(span(fp, starts, blocks, start + 48, meta_size))
    require(cstring(meta) == revision, "Inner version differs from header")
    platform, has_tree, types = unpack(meta, "<iBI")
    require(platform == 19 and has_tree == 1 and types < 10000, "Unexpected type table")
    names = []
    for _ in range(types):
        cls, _, _ = unpack(meta, "<iBh")
        meta.seek(32 if cls == 114 else 16, 1)
        node_count, string_bytes = unpack(meta, "<II")
        meta.seek(node_count * 32 + string_bytes, 1)
        dependencies, = unpack(meta, "<I")
        meta.seek(4 * dependencies, 1)
        name = ClassIDType._value2member_map_.get(cls)
        names.append(name.name if name is not None else f"ClassID_{cls}")
    count, = unpack(meta, "<I")
    align(meta, 4)
    require(meta.tell() + count * 24 <= meta_size, "Invalid object count")
    by_type = Counter()
    for _, offset, size, index in struct.iter_unpack("<qQII", meta.read(count * 24)):
        require(data_offset + offset + size <= extent and index < types, "Invalid object entry")
        by_type[names[index]] += 1
        if names[index] == "AssetBundle":
            headers.append(bundle_header(span(fp, starts, blocks, start + data_offset + offset, size)))
    return by_type


def audit(path, ab, scenes):
    result = {"version": None, "objects": {}, "error": None}
    try:
        with path.open("rb") as fp:
            require(cstring(fp) == "UnityFS" and unpack(fp, ">I") == (8,), "Not UnityFS 8")
            cstring(fp)
            result["version"] = cstring(fp)
            starts, blocks, nodes = directory(fp, path.stat().st_size)
            counts = Counter()
            headers = []
            for start, length in nodes:
                counts.update(count_objects(fp, starts, blocks, start, length, result["version"], headers))
            require(len(headers) == 1, "Expected one AssetBundle object")
            header = headers[0]
            if header["streamed_scene"] or header["scene_paths"]:
                scenes[path.relative_to(ab).as_posix()] = header
            result["objects"] = counts
    except Exception as exc:
        result["error"] = f"{type(exc).__name__}: {exc}"
    return result


def main():
    parser = argparse.ArgumentParser(description="只读检查 abdata 资源包的 Unity 对象表")
    parser.add_argument("root", type=Path, nargs="?", default=ROOT, help="游戏根目录")
    parser.add_argument("--out", type=Path, default=OUT, help="JSON 输出目录")
    args = parser.parse_args()
    root, out = args.root.resolve(), args.out.resolve()
    if out.is_relative_to(root):
        parser.error("输出目录必须位于游戏安装目录之外")
    ab = root / "abdata"
    if not ab.is_dir():
        parser.error("未发现 abdata")
    scenes = {}
    index = {p.relative_to(ab).as_posix(): audit(p, ab, scenes)
             for p in sorted(ab.rglob("*.unity3d")) if p.is_file()}
    if not index:
        parser.error("未发现 Unity 资源包")
    errors = Counter(v["error"] for v in index.values() if v["error"])
    out.mkdir(parents=True, exist_ok=True)
    for name, data in (("bundle-objects.json", index), ("bundle-scenes.json", scenes)):
        text = json.dumps(data, ensure_ascii=False, indent=2, sort_keys=True)
        (out / name).write_text(text + "\n", encoding="utf-8", newline="\n")
    print(f"Bundles: {len(index)}. Scene bundles: {len(scenes)}. Errors: {sum(errors.values())}.")
    if errors:
        print(errors.most_common(10))
    return int(bool(errors))


if __name__ == "__main__":
    raise SystemExit(main())
