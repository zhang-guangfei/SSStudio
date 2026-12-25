r"""只读统计本机 abdata 的角色资源。Python 3.10+，无需第三方库。

python tools/audit_bundles.py "E:\ILLGAMES\SamabakeScramble"

仅遍历 abdata，在 chara / custom / list 中检查本机观察到的 UnityFS 8、
SerializedFile 22、Windows 64 位布局。跳过块目录，在预期位置验证连续、
未压缩的首个序列化文件。其它打包方式或版本不保证支持。只打印 JSON 汇总，
不加载游戏或插件，不解码图像，不写出包内对象。所有对象均按包计数，含重复、
男女及共享资源。变形表数量是静态结构统计，不能等同于完整 UI 或运行时效果。
"""
import argparse
from collections import Counter, defaultdict
import json
from pathlib import Path
import struct

ROOT = Path(r"E:\ILLGAMES\SamabakeScramble")
FOCUS = {"chara", "list", "custom"}
CLASSES = {
    1: "GameObject", 4: "Transform", 20: "Camera", 21: "Material", 23: "MeshRenderer",
    28: "Texture2D", 33: "MeshFilter", 43: "Mesh", 48: "Shader", 49: "TextAsset",
    64: "MeshCollider", 74: "AnimationClip", 90: "Avatar", 91: "AnimatorController",
    95: "Animator", 114: "MonoBehaviour", 115: "MonoScript", 128: "Font",
    137: "SkinnedMeshRenderer", 142: "AssetBundle", 198: "ParticleSystem",
    199: "ParticleSystemRenderer", 213: "Sprite", 222: "CanvasRenderer",
    224: "RectTransform", 225: "CanvasGroup", 687078895: "SpriteAtlas",
}
FORMATS = {1: "Alpha8", 3: "RGB24", 4: "RGBA32", 10: "DXT1", 12: "DXT5",
           24: "BC6H", 25: "BC7", 26: "BC4", 27: "BC5", 29: "DXT5Crunched"}
EXAMPLES = {
    "chara/body/body_00", "chara/body/bone/000", "chara/head/head_00",
    "chara/head/head_01", "chara/head/bone/000", "chara/bo_hair_f_000_00",
    "chara/co_top_000_00", "chara/body/mat/create/000", "chara/head/mat/create/000",
    "chara/clothes/mat/create/000", "custom/ui", "custom/animation/f/000_00",
    "list/customshape",
}
MESH_SAMPLES = {
    "chara/body/body_00": "o_body", "chara/head/head_00": "cf_O_face",
    "chara/head/head_01": "cf_O_face",
}


def check(condition, reason="Unsupported layout"):
    if not condition:
        raise ValueError(reason)


class Reader:
    def __init__(self, buf, pos=0):
        self.buf, self.pos = buf, pos

    def read(self, fmt):
        values = struct.unpack_from(fmt, self.buf, self.pos)
        self.pos += struct.calcsize(fmt)
        return values[0] if len(values) == 1 else values

    def take(self, n):
        check(0 <= n <= len(self.buf) - self.pos)
        self.pos += n
        return self.buf[self.pos - n:self.pos]

    def align(self, n=4):
        self.pos = (self.pos + n - 1) // n * n

    def cstr(self):
        end = self.buf.index(b"\0", self.pos)
        return self.take(end - self.pos + 1)[:-1].decode("ascii")

    def unity_name(self):
        name = self.take(self.read("<I")).decode("utf-8")
        self.align()
        return name

    def shape_key(self):
        n, chars = self.read("<ii")
        check(-n - 1 == chars and 0 < chars < 256)
        return self.take(chars).decode("ascii")


def object_table(fp, length):
    header = Reader(fp.read(256))
    check(header.cstr() == "UnityFS" and header.read(">I") == 8, "UnityFS header")
    header.cstr()
    version = header.cstr()
    size, directory_size, _, flags = header.read(">QIII")
    check(size == length and flags == 0x243, "UnityFS size or flags")
    header.align(16)
    header.pos += directory_size
    header.align(16)
    base = header.pos
    fp.seek(base)
    sf = fp.read(48)
    check(len(sf) == 48 and struct.unpack_from(">I", sf, 8)[0] == 22 and sf[16] == 0,
          "Expected little-endian SerializedFile 22")
    meta_size, file_size, payload = struct.unpack_from(">IQQ", sf, 20)
    check(meta_size <= payload < min(file_size, 64 << 20) and base + file_size <= length)
    meta = Reader(fp.read(payload - 48))
    check(meta.cstr() == version == "2021.3.33f1", "Unexpected player version")
    platform, tree, type_count = meta.read("<iBI")
    check(platform == 19 and tree == 1 and type_count < 10000, "Platform or type tree")
    classes = []
    for _ in range(type_count):
        cls, _, _ = meta.read("<iBh")
        meta.pos += 16 + (16 if cls == 114 else 0)
        nodes, strings = meta.read("<II")
        meta.pos += 32 * nodes + strings
        dependencies = meta.read("<I")
        meta.pos += 4 * dependencies
        classes.append(cls)
    count = meta.read("<I")
    check(0 < count <= len(meta.buf) // 24)
    objects = []
    for _ in range(count):
        meta.align()
        _, start, size, type_index = meta.read("<qQII")
        check(type_index < len(classes) and payload + start + size <= file_size)
        objects.append((classes[type_index], base + payload + start, size))
    return version, platform, objects


def mesh_summary(fp, start, size, r):
    # 单子网格样本。跳过形态差量与逐帧数据，仅读取数量。
    check(r.read("<I") == 1)
    r.pos += 20
    vertices = r.read("<I")
    r.pos += 24

    def count_at(pos):
        check(start <= pos <= start + size - 4)
        fp.seek(pos)
        return struct.unpack("<I", fp.read(4))[0]

    delta_vertices = r.read("<I")
    shapes = count_at(start + r.pos + 40 * delta_vertices)
    channels = count_at(fp.tell() + 12 * shapes)
    check(channels < 4096)
    for _ in range(channels):
        name_size = count_at(fp.tell())
        fp.seek(((name_size + 3) // 4) * 4 + 12, 1)
    weights = count_at(fp.tell())
    bind_poses = count_at(fp.tell() + 4 * weights)
    check(fp.tell() + 64 * bind_poses <= start + size)
    return dict(vertices=vertices, blend_shape_channels=channels, bind_poses=bind_poses)


def shape_summary(texts):
    summary = {}
    for area, mapping, animation in (
        ("head", "cf_customhead", "cf_anmShapeHead_00"),
        ("body", "cf_custombody", "cf_anmShapeBody"),
    ):
        ids, nodes, tracks, samples = Counter(), set(), set(), Counter()
        r = Reader(texts[mapping])
        check(r.read("<B") == 1)
        for _ in range(r.read("<I")):
            check(r.read("<B") == 5)
            ids[r.read("<I")] += 1
            nodes.add(r.shape_key())
            for _ in range(3):
                check(r.read("<I") == 3 and all(flag in (0, 1) for flag in r.take(3)))
        check(r.pos == len(r.buf) and ids)
        r = Reader(texts[animation])
        check(r.read("<B") == 1)
        for _ in range(r.read("<I")):
            key = r.shape_key()
            check(key not in tracks)
            tracks.add(key)
            n = r.read("<I")
            samples[n] += 1
            for frame in range(n):
                check(r.read("<Bi") == (4, frame))
                r.take(9 * 4)
        check(r.pos == len(r.buf))
        summary[area] = dict(
            parameter_ids=len(ids), id_range=[min(ids), max(ids)], mapping_rows=sum(ids.values()),
            most_mappings_per_id=ids.most_common(1)[0], mapped_nodes=len(nodes),
            animation_tracks=len(tracks), unmapped_in_animation=len(nodes - tracks),
            samples_per_track_histogram=samples,
        )
    return summary


def inspect_bundle(path, stem, size):
    counts, scripts, textures, dimensions = Counter(), Counter(), Counter(), Counter()
    texts, sample = {}, {}
    with path.open("rb") as fp:
        version, platform, objects = object_table(fp, size)
        for cls, start, length in objects:
            counts[CLASSES.get(cls, str(cls))] += 1
            is_texture = cls == 28 and stem.startswith("chara/") and "/thumb/" not in stem
            if not (is_texture or (cls == 115 and stem in EXAMPLES)
                    or (cls == 43 and stem in MESH_SAMPLES)
                    or (cls == 49 and stem == "list/customshape")):
                continue
            fp.seek(start)
            r = Reader(fp.read(min(length, 512)))
            name = r.unity_name()
            if is_texture:
                _, _, w, h, _, _, fmt, _ = r.read("<8I")
                check(0 < w < 32768 and 0 < h < 32768)
                dimensions[f"{w}x{h}"] += 1
                textures[FORMATS.get(fmt, str(fmt))] += 1
            elif cls == 115:
                scripts[name] += 1
            elif cls == 43 and name == MESH_SAMPLES[stem]:
                sample["mesh"] = {name: mesh_summary(fp, start, length, r)}
            elif cls == 49:
                n = r.read("<I")
                check(n <= min(length - r.pos, 1 << 20))
                fp.seek(start + r.pos)
                texts[name] = fp.read(n)
    if stem == "list/customshape":
        sample["shape_tables"] = shape_summary(texts)
    if stem in MESH_SAMPLES:
        check("mesh" in sample, "Missing mesh sample")
    if scripts and stem != "custom/ui":
        sample["script_references"] = sorted(scripts)
    sample["objects"] = counts
    return f"{version} | platform {platform}", sample, textures, dimensions


def audit(root):
    ab = root / "abdata"
    check(ab.is_dir(), "Missing abdata")
    sizes, objects = defaultdict(Counter), defaultdict(Counter)
    headers, textures, dimensions = Counter(), Counter(), Counter()
    examples, errors = {}, {}
    largest = (0, "")
    for path in sorted(ab.rglob("*")):
        if not path.is_file():
            continue
        rel = path.relative_to(ab)
        size = path.stat().st_size
        folder = rel.parts[0] if len(rel.parts) > 1 else "(root)"
        groups = [folder]
        if folder in FOCUS and len(rel.parts) > 2:
            groups.append("/".join(rel.parts[:2]))
        elif folder == "chara":
            groups.append("chara/" + (path.stem.split("_")[0] + "_*" if "_" in path.stem else path.name))
        for key in ["abdata", *groups]:
            sizes[key].update(files=1, bytes=size)
        if folder not in FOCUS:
            continue
        stem = rel.with_suffix("").as_posix()
        largest = max(largest, (size, rel.as_posix()))
        try:
            header, sample, formats, dims = inspect_bundle(path, stem, size)
        except (OSError, ValueError, struct.error, KeyError, OverflowError) as exc:
            errors[rel.as_posix()] = str(exc)
            continue
        headers[header] += 1
        textures.update(formats)
        dimensions.update(dims)
        for group in groups:
            objects[group].update(sample["objects"])
        if stem in EXAMPLES:
            examples[rel.as_posix()] = sample
    return dict(
        scope="Static counts across bundles, including duplicates and shared assets. Not per-avatar cost.",
        abdata_inventory=sizes, largest_focus_bundle=dict(path=largest[1], bytes=largest[0]),
        serialized_files=headers, objects_by_group=objects,
        chara_textures_excluding_thumb=dict(formats=textures, dimensions=dimensions),
        samples=examples, errors=errors, missing_samples=sorted(EXAMPLES - {k[:-8] for k in examples}),
    )


def main():
    parser = argparse.ArgumentParser(description="只读检查本机角色资源包与形变表")
    parser.add_argument("root", nargs="?", type=Path, default=ROOT, help="游戏根目录")
    args = parser.parse_args()
    try:
        summary = audit(args.root)
    except (ValueError, OSError) as exc:
        parser.error(str(exc))
    print(json.dumps(summary, indent=2, sort_keys=True))
    return int(bool(summary["errors"] or summary["missing_samples"]))


if __name__ == "__main__":
    raise SystemExit(main())
