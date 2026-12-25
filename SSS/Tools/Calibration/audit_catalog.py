"""Reader for the four-field asset catalog used by the registered SVS inputs."""
import struct
from io import BytesIO


def check(condition):
    if not condition:
        raise ValueError("Unrecognized table layout")


def parse(data):
    stream = BytesIO(data)

    def integer():
        return struct.unpack("<i", stream.read(4))[0]

    def string():
        length = integer()
        if length == -1:
            return None
        if length < 0:
            code_units = integer()
            length = ~length
            check(length <= 1024 * 1024)
            value = stream.read(length).decode("utf-8")
            check(len(value.encode("utf-16-le")) == code_units * 2)
            return value
        check(length <= 1024 * 1024)
        return stream.read(2 * length).decode("utf-16-le")

    check(stream.read(1) == b"\x04")
    cat, group, width = integer(), integer(), integer()
    check(0 < width < 256)
    columns = [integer() for _ in range(width)]
    check(len(set(columns)) == width)
    count = integer()
    check(0 <= count < 50000)
    rows = {}
    for _ in range(count):
        key = integer()
        check(integer() == width and key not in rows)
        row = {column: string() for column in columns}
        check(int(row[26]) == key)
        rows[key] = row
    check(not stream.read(1))
    return cat, group, rows
