"""Register the maker's FaceBlendShape channels and special eye materials.

python -B Tools/Builtin/face-expressions.py "E:/ILLGAMES/svs package/sources"
"""
from hashlib import sha256
import json
from pathlib import Path
import struct
import sys

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "Tools/Calibration"))
from audit_catalog import parse

LIB = ROOT / "abdata"
MANIFESTS = LIB / "source/manifests"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def patterns(src, head):
    # heads.py reordered the second head to match the first. Translate each
    # renderer's original indices back into canonical *names* before comparing.
    data = (LIB / "standard/meshes" / head["asset"]).read_bytes()
    require(sha256(data).hexdigest() + ".glb" == head["asset"], "Head GLB changed")
    glb = json.loads(data[20:20 + struct.unpack_from("<I", data, 12)[0]])
    names = {m["name"]: m["extras"].get("targetNames", []) for m in glb["meshes"]}
    source = head["source"]
    path = src / "08_Structure/abdata" / (source["bundle"] + ".jsonl")
    raw = path.read_bytes()
    objects = {i: v for _, _, i, v in map(json.loads, raw.splitlines())}
    (key, controller), = [(i, v) for i, v in objects.items() if "MouthCtrl" in v and
                          str(v["m_GameObject"]["m_PathID"]) == source["rootGameObjectID"]]
    groups = {}
    for channel, ctrl, count in [("brow", "EyebrowCtrl", 11), ("eyes", "EyesCtrl", 25), ("mouth", "MouthCtrl", 28)]:
        rows = [[] for _ in range(count)]
        for target in controller[ctrl]["FBSTarget"]:
            renderer = objects[target["ObjTarget"]["m_PathID"]]["m_Name"]
            require(len(target["PtnSet"]) == count, "Unexpected pattern count")
            if renderer in ("cf_O_namida_L", "cf_O_namida_M", "cf_O_namida_S"):
                continue  # Tear overlays are not in either registered head.
            keys = names[renderer]
            order = head["sourceMorphIndices"].get(renderer, list(range(len(keys))))
            for row, ptn in zip(rows, target["PtnSet"], strict=True):
                row.append([keys[order.index(ptn[axis])] for axis in ("Close", "Open")])
        groups[channel] = rows
    return groups, dict(asset=head["asset"], source=path.relative_to(src).as_posix(),
                        sha256=sha256(raw).hexdigest(), controller=str(key))


def register(src):
    heads = json.loads((MANIFESTS / "heads-0000.json").read_bytes())["heads"]
    (groups, first), (other, second) = [patterns(src, h) for h in heads]
    require(groups == other, "Different blend patterns on head 00 and 01")
    path, = (src / "05_Text/TextAsset/abdata/list/characustom/000_00.unity3d").glob("cha_eyeset*.bytes")
    table = path.read_bytes()
    rows = parse(table)[2]
    require(set(rows) == set(range(len(groups["eyes"]))), "Unexpected eye count")
    textures, styles = {}, []

    def texture(bundle, name):
        require(bundle == "chara/mt_eye_000_00.unity3d" and
                name in [f"cf_t_gageye_{i:02}" for i in range(11)], "Unexpected eye texture")
        if name not in textures:
            file, = (src / "02_Images/Texture2D/abdata" / bundle).glob(name + "__*.png")
            png = file.read_bytes()
            width, height, depth, color = struct.unpack_from(">IIBB", png, 16)
            require(png.startswith(b"\x89PNG\r\n\x1a\n") and (depth, color) == (8, 6), "Expected RGBA PNG")
            require((width, height) == ((256, 2048) if name.endswith("10") else (1024, 1024)), "Eye size")
            asset = sha256(png).hexdigest() + ".png"
            dest = LIB / "standard/textures" / asset
            if not dest.exists():
                dest.write_bytes(png)
            require(dest.read_bytes() == png, "Corrupt texture " + asset)
            textures[name] = dict(name=name, width=width, height=height, encoding="srgb",
                                  asset=asset, source=file.relative_to(src).as_posix())
        return name

    for index, row in sorted(rows.items()):
        require(row[22] == str(index) and row[10] == row[13], "Eye visibility mismatch")
        if row[20] != "1":
            continue
        require(row[118] == row[119] and row[120] == row[121] and row[122] == row[123], "Eye animation")
        styles.append(dict(id=index, name=row[42], overlay=row[10] == "1",
                           left=texture(row[37], row[34]), right=texture(row[116], row[117]),
                           tile=list(map(int, row[118].split("/"))), rotation=[int(row[124]), int(row[125])],
                           pulse=[int(row[120]), int(row[122])]))
    require([s["id"] for s in styles] == list(range(12, 25)) and len(textures) == 11, "Special eyes")
    # One line per pattern. Each pair is [closed, open] on a single renderer.
    text = "{\n" + ",\n".join('  "' + key + '": [\n    ' +
                             ",\n    ".join(json.dumps(row) for row in rows) + "\n  ]"
                             for key, rows in groups.items()) + "\n}\n"
    (ROOT / "DefaultData/Expression/patterns.json").write_bytes(text.encode())
    record = dict(version=1, heads=[first, second], source=path.relative_to(src).as_posix(),
                  sha256=sha256(table).hexdigest(), patterns=sha256(text.encode()).hexdigest(),
                  styles=styles, textures=textures)
    (MANIFESTS / "expressions-0000.json").write_bytes((json.dumps(record, indent=2, ensure_ascii=False)+"\n").encode())
    print({key: len(rows) for key, rows in groups.items()}, len(styles), "special eyes,", len(textures), "textures")


if __name__ == "__main__":
    register(Path(sys.argv[1]).resolve(strict=True))
