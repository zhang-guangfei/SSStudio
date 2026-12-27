"""Register thumbnails and eye combinations used by the character editor."""
import hashlib
import json
import sqlite3
import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "Calibration"))
from audit_catalog import parse

library = Path(__file__).resolve().parents[2] / "abdata"
manifests = library / "source/manifests"


def read(name):
    return json.loads((manifests / (name + "-0000.json")).read_text("utf8"))


def require(condition, message):
    if not condition:
        raise ValueError(message)


def pupil_presets(data):
    # Character.PupilPreset.PupilPresetData, PupilInfo and PupilColorInfo.
    # Only this version, with two identical eyes and three highlights per side.
    require(data[:5] == struct.pack("<Bi", 1, 13) and len(data) == 5 + 13*675, "PupilPresets layout")
    masks = read("styles")["catalog"]
    result = {}
    for i in range(13):
        row = data[5+i*675:5+(i+1)*675]
        require(struct.unpack_from("<BiiiBi", row) == (10, 4, 0, 0, 0, -1) and row[42:47] == b"\0\2\0\0\0", "PupilPreset version")
        require(row[47:159] == row[159:271] and row[271:275] == b"\2\0\0\0" and row[275:475] == row[475:], "Asymmetric eyes")
        shared = ["eyeX", "eyeY", "eyeWidth", "eyeHeight", "pupilWidth", "pupilHeight"]
        fields = dict(zip(shared, struct.unpack_from("<6f", row, 18)))
        names = ["Id", "OverId", "GradMaskId", "GradBlend", "GradOffsetY", "GradScale", "EyeGradPosition", "EyeGradSize"]
        require(row[47] == 9 and struct.unpack_from("<i", row, 80)[0] == 3, "PupilInfo layout")
        fields.update(zip(("left"+n for n in names), struct.unpack_from("<3i5f", row, 48)))
        require(fields["leftId"] == i, "Unmatched preset index")
        colors = ["Base", "Sub", "EyeGrad", "Eye01", "Eye02", "Eye03", "Pupil01", "Pupil02", "Pupil03"]
        require(row[275] == 10 and struct.unpack_from("<i", row, 420)[0] == 3, "PupilColorInfo layout")
        def color(name, offset):
            rgba = struct.unpack_from("<4f", row, offset)
            require(all(0 <= v <= 1 for v in rgba), "Invalid eye color")
            fields["left"+name+"Color"] = "#" + "".join(f"{int(v*255+.5):02x}" for v in rgba[:3])
            fields["left"+name+"ColorAlpha"] = rgba[3]
        for j, name in enumerate(colors):
            color(name, 276+16*j)
        for j in range(3):
            prefix = "Highlight" + str(j+1)
            require(row[84+25*j] == 6 and row[424+17*j] == 1, "Highlight layout")
            fields.update(zip(("left"+prefix+n for n in ["Id", "X", "Y", "Width", "Height", "Rotation"]),
                              struct.unpack_from("<i5f", row, 85+25*j)))
            color(prefix, 425+17*j)
        for key, value in fields.items():
            if key.endswith("Id"):
                slot = {"leftId": "eye", "leftOverId": "pupil", "leftGradMaskId": "grade"}.get(key, "hiA")
                require(str(value) in masks[slot], f"Missing {slot} {value}")
            elif isinstance(value, float):
                require(0 <= value <= 1, key)
        result[i] = fields
    return result


def register(src):
    text = src / "05_Text/TextAsset/abdata"
    preset, = (text / "custom/presets_eyes.unity3d").glob("PupilPresets__*.bytes")
    raw = preset.read_bytes()
    eyes = pupil_presets(raw)
    tables = {
        "nipId": ("mt_nip", read("body-layers")["slots"]["nipId"]),
        "underhairId": ("mt_underhair", read("body-layers")["slots"]["underhairId"]),
        "skin": ("mt_body_detail", [s["id"] for s in read("skin")["styles"]]),
        "gloss": ("mt_hairgloss", [s["selection"] for s in read("gloss")]),
        "eyePreset": ("preset_eyepipil", eyes),
    }
    db = sqlite3.connect((src / "00_Index/SVS.sqlite").as_uri()+"?mode=ro&immutable=1", uri=True)
    thumbs, images = {}, {}
    for key, (table, ids) in tables.items():
        source, = (text / "list/characustom").glob("*/"+table+"*.bytes")
        rows = parse(source.read_bytes())[2]
        thumbs[key] = {}
        for index in sorted(map(int, ids)):
            row = rows[index]
            (path,), = db.execute("SELECT output FROM assets WHERE source=? AND type='Texture2D' AND name=?",
                                  ("abdata/"+row[67], row[68]))
            image = (src / path).resolve()
            require(image.is_relative_to(src / "02_Images/Texture2D/abdata/chara"), path)
            png = image.read_bytes()
            require(png.startswith(b"\x89PNG\r\n\x1a\n"), path)
            asset = hashlib.sha256(png).hexdigest()+".png"
            images[asset] = png
            thumbs[key][index] = {"table": table, "source": path, "asset": asset}
    db.close()
    for asset, png in images.items():
        dest = library / "standard/textures" / asset
        if dest.exists():
            require(dest.read_bytes() == png, asset)
        else:
            dest.write_bytes(png)
    record = {"version": 1, "thumbnails": thumbs, "eyePresets": eyes,
              "source": preset.relative_to(src).as_posix(), "sha256": hashlib.sha256(raw).hexdigest()}
    (manifests / "maker-previews-0000.json").write_text(json.dumps(record, indent=2)+"\n", "utf8", newline="\n")
    print({k: len(rows) for k, rows in thumbs.items()}, len(images), "unique PNGs,", sum(map(len, images.values())), "bytes")


if __name__ == "__main__":
    register(Path(sys.argv[1]).resolve())
