"""Index the uploaded 0000 body controller samples without assuming a rig mapping."""
import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import runpy
import zipfile


# Both serialized datasets use exactly the same string / track encoding.
face = runpy.run_path(str(Path(__file__).with_name("source-face.py")))
require = face["require"]
OUTPUT = face["LIB"] / "manifests/body-0000.json"


def read_rows(data):
    r = face["Reader"](data)
    rows = []
    for _ in r.records():
        tag, key = r.read("Bi")
        require(tag == 5 and 0 <= key < 40, "Invalid body index")
        name = r.name()
        flags = []
        for kind in "PRS":
            size, *bits = r.read("iBBB")
            require(size == 3 and set(bits) <= {0, 1}, "Invalid axis flags")
            flags += [kind + axis for axis, bit in zip("xyz", bits) if bit]
        # One source can drive multiple rows. Four shared collider channels
        # would be silently overwritten by an index keyed on (name, axis).
        rows.append(dict(key="body" + str(key), name=name, axes=flags))
    return rows


def load(directory):
    folder = directory / "05_Text/TextAsset/abdata/list/customshape.unity3d"
    sources = {}

    def asset(name):
        path, = folder.glob(name + "__*.bytes")
        data = path.read_bytes()
        sources[path.name] = sha256(data).hexdigest()
        return data

    rows = read_rows(asset("cf_custombody"))
    tracks = face["tracks"](asset("cf_anmShapeBody"))
    with zipfile.ZipFile(face["ARCHIVE"]) as z:
        body = z.read("body.glb")
    sources["body.glb"] = sha256(body).hexdigest()
    targets, _ = face["controls"](body)
    names = {r["name"] for r in rows}
    axes = Counter((r["name"], axis) for r in rows for axis in r["axes"])
    params = {r["key"] for r in rows}
    require(params == {"body" + str(i) for i in range(40)}, "Incomplete body parameter list")
    require(names <= tracks.keys(), "Missing body tracks")
    require(names.isdisjoint(targets), "Controller and bone spaces unexpectedly overlap")
    require((len(rows), len(names), len(tracks), len(axes), sum(axes.values())) == (186, 150, 170, 447, 451),
            "Unexpected 0000 shape dataset")
    active = {name: {} for name in sorted(names)}
    for name, axis in axes:
        active[name][axis] = tracks[name][axis]
    stats = dict(parameters=len(params), rows=len(rows), sources=len(names), tracks=len(tracks),
                 channels=len(axes), sharedChannels=sum(n > 1 for n in axes.values()), samplesPerCurve=25)
    return dict(format="charaAuto.BodySource", version=1, sources=sources, stats=stats,
                rows=rows, tracks=active)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("directory", type=Path)
    result = load(cli.parse_args().directory)
    OUTPUT.write_text(json.dumps(result, ensure_ascii=False, allow_nan=False, separators=(",", ":")) + "\n",
                      encoding="utf-8")
    print(OUTPUT.name, result["stats"])
