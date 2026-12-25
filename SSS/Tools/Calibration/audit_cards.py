"""Shared PNG and MessagePack readers for conversion and interoperability tests."""
from dataclasses import dataclass
from io import BytesIO
import struct
import zlib

import msgpack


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
