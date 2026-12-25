# /// script
# requires-python = ">=3.10"
# dependencies = ["msgpack==1.2.4"]
# ///
r"""只读审计 DefaultData/0..3 中的女性角色卡和服装卡。

uv run --script tools/audit_cards.py --probe "E:\ILLGAMES\SamabakeScramble"

仅打印汇总 JSON。--probe 在内存中试改一个脸形数值并自行重读，
不会输出卡片、展示图像、访问 UserData 或启动游戏。只覆盖已观察到的格式。
"""

import argparse
from collections import Counter
from dataclasses import dataclass
from io import BytesIO
import json
from pathlib import Path
import struct
import zlib

import msgpack


ROOT = Path(r"E:\ILLGAMES\SamabakeScramble")
PNG = b"\x89PNG\r\n\x1a\n"
CHARA = "【SVChara】"
CLOTHES = "【SVClothes】"
U32 = struct.Struct("<I")
U64 = struct.Struct("<Q")


def require(condition):
    if not condition:
        raise ValueError("Unexpected sample layout")


def take(stream, size):
    data = stream.read(size)
    require(len(data) == size)
    return data


def number(stream, fmt=U32):
    return fmt.unpack(take(stream, fmt.size))[0]


def png_header(stream):
    """核对每块的 CRC。只检查容器和尺寸，不解码像素。"""
    require(take(stream, 8) == PNG)
    dimensions = None
    types = set()
    while True:
        size, kind = struct.unpack(">I4s", take(stream, 8))
        data = take(stream, size)
        crc = struct.unpack(">I", take(stream, 4))[0]
        require(crc == zlib.crc32(data, zlib.crc32(kind)))
        types.add(kind)
        if kind == b"IHDR":
            width, height = struct.unpack(">II", data[:8])
            dimensions = f"{width}x{height}"
        if kind == b"IEND":
            require(size == 0 and dimensions and b"IDAT" in types)
            return dimensions, types == {b"IHDR", b"IDAT", b"IEND"}


def read_string(stream):
    """读取带 7 bit 长度前缀的原始字节。服装名始终保持原字节。"""
    size = 0
    for shift in range(0, 35, 7):
        byte = take(stream, 1)[0]
        size |= (byte & 127) << shift
        if byte < 128:
            return take(stream, size)
    raise ValueError("Invalid length")


def pack(data):
    return msgpack.packb(data, use_bin_type=True, use_single_float=True)


def unpack(data):
    return msgpack.unpackb(data, strict_map_key=False)


def sized(data):
    return U32.pack(len(data)) + data


def sections(data, count):
    stream = BytesIO(data)
    result = [unpack(take(stream, number(stream))) for _ in range(count)]
    require(stream.tell() == len(data))
    return result


def encode_sections(parts):
    return b"".join(sized(pack(part)) for part in parts)


@dataclass
class Sample:
    code: int
    marker: str
    version: str
    prefix: bytes
    directory: dict
    blocks: dict


def parse(tail):
    stream = BytesIO(tail)
    code = number(stream)
    marker = read_string(stream).decode("utf-8")
    version = read_string(stream).decode("utf-8")
    if marker == CLOTHES:
        take(stream, 1)
        read_string(stream)
        prefix = tail[:stream.tell()]
        outfit = sections(take(stream, number(stream)), 5)
        require(stream.tell() == len(tail))
        return Sample(code, marker, version, prefix, {}, {"Coordinate": [outfit]})

    require(marker == CHARA)
    take(stream, 4)
    prefix = tail[:stream.tell()]
    directory = unpack(take(stream, number(stream)))
    length = number(stream, U64)
    require(stream.tell() + length == len(tail))
    start = stream.tell()
    blocks = {}
    for entry in directory["lstInfo"]:
        name = entry["name"]
        require(name not in blocks and entry["pos"] == stream.tell() - start)
        data = take(stream, entry["size"])
        if name == "Custom":
            blocks[name] = sections(data, 2)
        elif name == "Coordinate":
            blocks[name] = [sections(item, 5) for item in unpack(data)]
        else:
            blocks[name] = unpack(data)
    require(stream.tell() == len(tail))
    return Sample(code, marker, version, prefix, directory, blocks)


def rebuild(sample):
    """在内存中重新编码数据，保留外层前缀，重算块目录及所有长度。"""
    if sample.marker == CLOTHES:
        return sample.prefix + sized(encode_sections(sample.blocks["Coordinate"][0]))
    payload = bytearray()
    for entry in sample.directory["lstInfo"]:
        key = entry["name"]
        value = sample.blocks[key]
        if key == "Custom":
            data = encode_sections(value)
        elif key == "Coordinate":
            data = pack([encode_sections(item) for item in value])
        else:
            data = pack(value)
        entry.update(pos=len(payload), size=len(data))
        payload.extend(data)
    return sample.prefix + sized(pack(sample.directory)) + U64.pack(len(payload)) + payload


def probe(tail):
    """仅在内存中替换一个标量，再解析并复原，要求复原后的尾部逐字节一致。"""
    test = parse(tail)
    values = test.blocks["Custom"][0]["shapeValueFace"]
    before = values[0]
    require(type(before) is float)
    after = 0.5 if before != 0.5 else 0.625
    values[0] = after
    changed = rebuild(test)
    require(len(changed) == len(tail))
    delta = sum(x != y for x, y in zip(tail, changed))
    require(1 <= delta <= 4)
    reread = parse(changed)
    values = reread.blocks["Custom"][0]["shapeValueFace"]
    require(values[0] == after)
    values[0] = before
    require(rebuild(reread) == tail)
    return delta


def audit(root, kind, run_probe):
    counts = Counter(files=0, failed=0)
    lengths, outer_sizes, codes, versions = [], Counter(), Counter(), Counter()
    layouts, shape_counts, inner_sizes, deltas = Counter(), Counter(), Counter(), Counter()
    custom_versions, coordinate_versions = Counter(), Counter()
    varies_by_outfit = Counter()
    distinct_tails, customs, bodies, heads, outfits = set(), set(), set(), set(), set()
    for group in "0123":
        folder = root / "DefaultData" / group / kind / "female"
        for path in folder.glob("*.png"):
            counts["files"] += 1
            try:
                require(path.stat().st_size <= 32 * 1024 * 1024)
                with path.open("rb") as stream:
                    dimensions, simple = png_header(stream)
                    tail = stream.read()
                outer_sizes[dimensions] += 1
                counts["outer_png_crc_ok"] += 1
                counts["outer_png_only_ihdr_idat_iend"] += int(simple)
                sample = parse(tail)
                require(sample.marker == (CHARA if kind == "chara" else CLOTHES))
                codes[sample.code] += 1
                versions[sample.version] += 1
                lengths.append(len(tail))
                distinct_tails.add(tail)
                blocks = sample.blocks
                outfits.add(pack(blocks["Coordinate"]))
                for parts in blocks["Coordinate"]:
                    clothes, accessories, _, hair, _ = parts
                    slots = [len(x["parts"]) for x in (clothes, accessories, hair)]
                    layouts["/".join(map(str, slots))] += 1
                    coordinate_versions["/".join(x["version"] for x in parts)] += 1
                if sample.marker == CHARA:
                    face, body = blocks["Custom"]
                    custom_versions[f"{face['version']}/{body['version']}"] += 1
                    for index, key in enumerate(("clothes", "accessories", "makeup", "hair", "nails_paint")):
                        variants = {pack(outfit[index]) for outfit in blocks["Coordinate"]}
                        varies_by_outfit[key] += int(len(variants) > 1)
                    customs.add(pack(blocks["Custom"]))
                    bodies.add(pack(body))
                    heads.add(face["headId"])
                    shape_counts[f"{len(face['shapeValueFace'])}/{len(body['shapeValueBody'])}"] += 1
                    counts["eight_blocks"] += int(len(blocks) == 8)
                    counts["three_coordinates"] += int(len(blocks["Coordinate"]) == 3)
                    inner = BytesIO(blocks["GameParameter_SV"]["imageData"])
                    dimensions, simple = png_header(inner)
                    require(not inner.read(1))
                    inner_sizes[dimensions] += 1
                    counts["inner_png_crc_ok"] += 1
                    counts["inner_png_only_ihdr_idat_iend"] += int(simple)
                require(rebuild(sample) == tail)
                counts["identical_tail_roundtrips"] += 1
                if run_probe and sample.marker == CHARA:
                    deltas[probe(tail)] += 1
                    counts["probe_passed"] += 1
            except (ValueError, TypeError, KeyError, IndexError, OverflowError, OSError, struct.error):
                counts["failed"] += 1
    summary = {
        "counts": counts, "outer_png_sizes": outer_sizes,
        "tail_byte_range": [min(lengths), max(lengths)] if lengths else [],
        "codes": codes, "outer_versions": versions,
        "distinct_tails": len(distinct_tails), "distinct_coordinate_sets": len(outfits),
        "clothes_accessories_hair_slots": layouts, "coordinate_versions": coordinate_versions,
    }
    if kind == "chara":
        summary.update(
            inner_png_sizes=inner_sizes, face_body_value_counts=shape_counts,
            face_body_versions=custom_versions, cards_with_differences_across_outfits=varies_by_outfit,
            distinct_custom=len(customs), distinct_body=len(bodies), distinct_head_ids=len(heads),
        )
        if run_probe:
            summary["probe_changed_byte_histogram"] = deltas
    return summary


def main():
    parser = argparse.ArgumentParser(description="只读检查 DefaultData 中的女性角色卡和服装卡")
    parser.add_argument("root", nargs="?", type=Path, default=ROOT, help="游戏根目录")
    parser.add_argument("--probe", action="store_true", help="在内存中验证单一脸形参数改动与复原")
    args = parser.parse_args()
    results = {kind: audit(args.root, kind, args.probe) for kind in ("chara", "coordinate")}
    print(json.dumps(results, indent=2))
    return int(any(not item["counts"]["files"] or item["counts"]["failed"] for item in results.values()))


if __name__ == "__main__":
    raise SystemExit(main())
