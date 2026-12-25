"""Convert the uploaded head 00 tracks into Assembly-local additive and multiplicative bindings."""
import argparse
from collections import Counter, defaultdict
from hashlib import sha256
import json
import math
from pathlib import Path
import re
import struct
import zipfile

ROOT = Path(__file__).resolve().parents[3]
LIB = ROOT / "SSS/abdata/source"
ARCHIVE = LIB / "models/0000/edited/samples.zip"
OUTPUT = LIB / "manifests/face-0000.json"
AXES = [kind + axis for kind in "PRS" for axis in "xyz"]


def require(valid, message):
    if not valid:
        raise ValueError(message)


class Reader:
    def __init__(self, data):
        self.data = data
        self.pos = 0

    def read(self, fmt):
        record = struct.Struct("<" + fmt)
        values = record.unpack_from(self.data, self.pos)
        self.pos += record.size
        return values[0] if len(values) == 1 else values

    def name(self):
        inv, length = self.read("ii")
        require(~inv == length and 0 < length < 256, "Invalid node name")
        return self.read(f"{length}s").decode("ascii")

    def records(self):
        tag, count = self.read("BI")
        require(tag == 1 and 0 < count < 1000, "Invalid record count")
        yield from range(count)
        require(self.pos == len(self.data), "Unexpected trailing data")


def mapping(data):
    r = Reader(data)
    axes = {}
    for _ in r.records():
        tag, key = r.read("Bi")
        require(tag == 5 and 0 <= key <= 50, "Invalid face index")
        name = r.name()
        for kind in "PRS":
            size, *flags = r.read("iBBB")
            require(size == 3 and set(flags) <= {0, 1}, "Invalid axis flags")
            for flag, axis in zip(flags, "xyz"):
                if flag:
                    pair = (name, kind + axis)
                    require(pair not in axes, "Duplicate source axis: " + str(pair))
                    axes[pair] = key
    return axes


def tracks(data):
    r = Reader(data)
    result = {}
    for _ in r.records():
        name = r.name()
        require(name not in result and r.read("I") == 25, "Invalid track: " + name)
        values = []
        for j in range(25):
            marker, k, *sample = r.read("Bi9f")
            require((marker, k) == (4, j) and all(map(math.isfinite, sample)), "Invalid keyframe")
            values.append(sample)
        result[name] = dict(zip(AXES, zip(*values)))
    return result


def controls(raw):
    require(struct.unpack_from("<4sII", raw) == (b"glTF", 2, len(raw)), "Invalid head.glb")
    size, tag = struct.unpack_from("<I4s", raw, 12)
    require(tag == b"JSON", "Expected GLB JSON")
    doc = json.loads(raw[20:20 + size])
    nodes = doc["nodes"]
    parent = {j: i for i, node in enumerate(nodes) for j in node.get("children", [])}
    joints = {i for skin in doc["skins"] for i in skin["joints"]}
    joint_names = {nodes[i]["name"] for i in joints}
    eligible = set(joints)
    for j in joints:
        seen = set()
        while j in parent:
            j = parent[j]
            require(j not in seen, "Cycle in head hierarchy")
            seen.add(j)
            node = nodes[j]
            path_id = node.get("extras", {}).get("transformPathID")
            if node["name"] not in joint_names and isinstance(path_id, str) and re.fullmatch(r"-?\d{1,19}", path_id):
                eligible.add(j)
    by_name = defaultdict(list)
    for i in eligible:
        by_name[nodes[i]["name"]].append(i)
    return {name: nodes[ix[0]] for name, ix in by_name.items() if len(ix) == 1}, joint_names


def load(directory):
    folder = directory / "05_Text/TextAsset/abdata/list/customshape.unity3d"
    sources = {}
    def asset(name):
        path, = folder.glob(name + "__*.bytes")
        data = path.read_bytes()
        sources[path.name] = sha256(data).hexdigest()
        return data
    axes = mapping(asset("cf_customhead"))
    keys = tracks(asset("cf_anmShapeHead_00"))
    with zipfile.ZipFile(ARCHIVE) as z:
        head = z.read("head.glb")
    sources["head.glb"] = sha256(head).hexdigest()
    nodes, joints = controls(head)
    return axes, keys, nodes, joints, sources


def rest_euler(q):
    # THREE.Euler.setFromRotationMatrix('XYZ'); none of the rest frames may be singular.
    x, y, z, w = q
    m13 = 2 * (x*z + y*w)
    require(abs(m13) < 0.9999999, "Singular rig rotation")
    return tuple(map(math.degrees, (
        math.atan2(2*(x*w - y*z), 1 - 2*(x*x + y*y)),
        math.asin(m13),
        math.atan2(2*(z*w - x*y), 1 - 2*(y*y + z*z)))))


def quat(angles, order):
    q = 0, 0, 0, 1
    for i in order:
        theta = math.radians(angles[i]) / 2
        x, y, z, w = q
        a, b, c = [math.sin(theta) if j == i else 0 for j in range(3)]
        d = math.cos(theta)
        q = (w*a + x*d + y*c - z*b, w*b - x*c + y*d + z*a,
             w*c + x*b - y*a + z*d, w*d - x*a - y*b - z*c)
    return q


def verify_angles(name, axes, keys, node, curves):
    # A Unity Z-X-Y extrinsic rotation is Y-X-Z intrinsic. For this particular
    # rig, X and Y never act simultaneously on a single node, so XYZ is exact.
    # Verify even the independently controlled pairs at all 25 x 25 settings.
    from itertools import product
    active = {axis: axes[name, axis] for axis in AXES[3:6] if (name, axis) in axes}
    ids = sorted(set(active.values()))
    rest = rest_euler(node["rotation"])
    require(len(ids) <= 2 and not ("Rx" in active and "Ry" in active), "Coupled rotation: " + name)
    require(("Rx" not in active and abs(rest[0]) < 1e-5) or
            ("Ry" not in active and abs(rest[1]) < 1e-5), "Incompatible rest: " + name)
    error, trials = 0, 0
    for indices in product(range(25), repeat=len(ids)):
        sample = dict(zip(ids, indices))
        src = [rest[0], -rest[1], -rest[2]]
        dst = list(rest)
        for axis, key in active.items():
            i = "xyz".index(axis[1])
            src[i] = keys[name][axis][sample[key]]
            dst[i] += curves[name, axis][sample[key]]
        x, y, z, w = quat(src, (1, 0, 2))
        unity_reflected = x, -y, -z, w
        three = quat(dst, (0, 1, 2))
        error = max(error, min(max(abs(a - sign*b) for a, b in zip(three, unity_reflected)) for sign in (-1, 1)))
        trials += 1
    return trials, error


def compile_face(directory):
    axes, keys, nodes, joints, sources = load(directory)
    skipped = sorted((name, axis, key) for (name, axis), key in axes.items() if name not in nodes)
    require(skipped == [("cf_J_megane_rx_ear", "Py", 30)], "Unexpected missing or ambiguous head targets")
    curves, bindings, angular = {}, [], set()
    parameters, targets = set(), set()
    error = 0
    for (name, axis), key in axes.items():
        if name not in nodes:
            continue
        node = nodes[name]
        i = "xyz".index(axis[1])
        kind = {"P": "position", "R": "rotation", "S": "scale"}[axis[0]]
        raw = keys[name][axis]
        # Absolute local samples, not offsets from key 12. Some nodes' bind
        # pose is the endpoint at key 0, e.g. the ear and several eye controls.
        if kind == "rotation":
            angular.add(name)
            rest = rest_euler(node["rotation"])[i]
            values = []
            previous = rest
            for angle in raw:
                reflected = angle if i == 0 else -angle
                previous += (reflected - previous + 180) % 360 - 180
                values.append(previous - rest)
        else:
            scale = kind == "scale"
            rest = node["scale" if scale else "translation"][i]
            require(not scale or abs(rest) > 1e-8, "Singular scale: " + name)
            expected = [(-v if axis == "Px" else v) for v in raw]
            values = [(v/rest if scale else v-rest) for v in expected]
            error = max(error, max(abs((rest*v if scale else rest+v)-s) for v, s in zip(values, expected)))
        require(all((.01 if kind == "scale" else -360) <= v <= 360 for v in values), "Invalid range: " + name)
        if max(values)-min(values) > 1e-6:
            parameters.add(key)
        targets.add(name)
        curves[name, axis] = values
        bindings.append(dict(key="face" + str(key), slot="head", kind=kind, target=name,
                             axis=axis[1], curve=[[i/24, v] for i, v in enumerate(values)]))
    require(parameters == set(range(51)), "Incomplete face coverage")
    tests = [verify_angles(name, axes, keys, nodes[name], curves) for name in sorted(angular)]
    q_error = max(v for _, v in tests)
    require(q_error < 1e-6 and error < 1e-8, "Transform round trip failed")
    pivots = sorted(targets - joints)
    stats = dict(parameters=len(parameters), bindings=len(bindings), samplesPerCurve=25, targets=len(targets),
                 byKind=dict(Counter(b["kind"] for b in bindings)), joints=len(targets & joints), pivots=len(pivots),
                 constant=sum(max(v)-min(v) <= 1e-6 for v in curves.values()),
                 rotationChecks=sum(n for n, _ in tests), maxQuaternionError=q_error, maxTransformError=error)
    return dict(format="charaAuto.FaceBindings", version=1, sources=sources, stats=stats, pivots=pivots,
                skipped=[dict(target=n, axis=a, key="face"+str(k), reason="outside head skin hierarchy")
                         for n, a, k in skipped],
                assumptions=["Unity local TRS reflected across X. YXZ intrinsic rotations verified against XYZ.",
                             "25 uniform samples with shortest-angle piecewise interpolation. No live runtime comparison."],
                bindings=bindings)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("directory", type=Path)
    report = compile_face(cli.parse_args().directory)
    OUTPUT.write_text(json.dumps(report, ensure_ascii=False, allow_nan=False, separators=(",", ":")) + "\n",
                      encoding="utf-8")
    print(OUTPUT.name, report["stats"])
