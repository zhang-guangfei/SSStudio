# /// script
# requires-python = ">=3.10"
# dependencies = ["UnityPy==1.25.4", "msgpack==1.2.4"]
# ///
"""Audit installed catalog counts, IDs, and localization coverage. Never writes files.
This bounded reader covers the sampled four-field asset layout only. Field meanings
are hypotheses checked against resource paths, row IDs, and Chinese text tables.
"""
import argparse
import json
import re
import struct
from collections import Counter, defaultdict
from io import BytesIO
from pathlib import Path
import UnityPy
import audit_cards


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


def read_ui(root, subdir):
    tables = defaultdict(list)
    for file in sorted((root / "localization/02/ui" / subdir).glob("*.unity3d")):
        for obj in UnityPy.load(str(file)).objects:
            if obj.type.name == "MonoBehaviour":
                asset = obj.read_typetree()
                if "Params" in asset:
                    tables[asset["m_Name"]].extend(x["ID"] for x in asset["Params"])
    check(tables)
    return tables


def match_cards(game, rows):
    """Count occurrences, including repeated and empty slots. These are candidate keys only."""
    counts = defaultdict(Counter)
    unique = defaultdict(set)
    loadouts, ambiguous, incomplete = 0, 0, 0
    for group in "0123":
        for folder in ("chara", "coordinate"):
            for card in sorted((game / "DefaultData" / group / folder / "female").glob("*.png")):
                with card.open("rb") as stream:
                    audit_cards.png_header(stream)
                    sample = audit_cards.parse(stream.read())
                for clothes, accessories, _, hair, _ in sample.blocks["Coordinate"]:
                    loadouts += 1
                    matches = []
                    for kind, cat, segment in (("clothes", 105, clothes), ("hair", 101, hair),
                                               ("accessories", None, accessories)):
                        for slot, part in enumerate(segment["parts"]):
                            pair = (cat + slot if cat is not None else part["type"], part["id"])
                            unique[kind].add(pair)
                            n = rows[pair]
                            matches.append(n)
                            counts[kind]["total"] += 1
                            counts[kind]["missing" if n == 0 else "unique" if n == 1 else "ambiguous"] += 1
                            if pair == (120, 0):
                                counts[kind]["none_120_0"] += 1
                    ambiguous += int(max(matches) > 1)
                    incomplete += int(min(matches) == 0)
    check(loadouts > 0)
    for kind, keys in unique.items():
        counts[kind].update({"different_pairs": len(keys),
                             "different_ambiguous_pairs": sum(rows[k] > 1 for k in keys)})
    return dict(outfits=loadouts, with_ambiguity=ambiguous, with_missing=incomplete, slots=counts)


def audit(root):
    menu = read_ui(root, "5")
    text = read_ui(root, "10")
    zh_keys = {(int(k.split("_")[0]), i) for k, lst in text.items() for i in lst}
    tables = Counter()
    groups = Counter()
    rows = Counter()
    locations = defaultdict(set)
    kinds = defaultdict(set)
    refs = Counter()
    paths = {x.relative_to(root).as_posix().lower() for x in (root / "chara").rglob("*.unity3d")}
    files = sorted((root / "list/characustom").glob("*.unity3d"))
    check(files)
    for file in files:
        for obj in UnityPy.load(str(file)).objects:
            if obj.type.name != "TextAsset":
                continue
            asset = obj.read()
            payload = asset.m_Script.encode("utf-8", errors="surrogateescape")
            cat, group, items = parse(payload)
            tables[cat] += 1
            groups[group] += 1
            kinds[cat].add(re.split(r"\[", asset.m_Name)[0])
            for key, fields in items.items():
                rows[cat, key] += 1
                locations[cat, key].add((fields.get(31), fields.get(67)))
                for col in (31, 67):
                    path = fields.get(col)
                    if path and path.lower().endswith(".unity3d"):
                        refs[path.lower()] += 1
    def describe(name):
        ids = set(menu[name])
        return dict(rows=len(menu[name]), distinct=len(ids),
                    negative=sorted(i for i in ids if i < 0),
                    nonnegative=sorted(i for i in ids if i >= 0))
    return {
        "catalog_files": len(files), "binary_tables": sum(tables.values()),
        "group_histogram": groups, "categories": len(tables),
        "rows": sum(rows.values()), "unique_pairs": len(rows),
        "repeated_pairs": sum(v > 1 for v in rows.values()),
        "pairs_with_distinct_paths": sum(len(paths_) > 1 for paths_ in locations.values()),
        "repeated_keys": sorted([c, i] for (c, i), n in rows.items() if n > 1),
        "default_card_match": match_cards(root.parent, rows),
        "zhCN_list_pairs": len(zh_keys), "pairs_with_zhCN_id": len(zh_keys.intersection(rows)),
        "path_fields_31_67": {"distinct": len(refs), "matches_in_chara": len(set(refs) & paths),
                              "matches_in_abdata": sum((root / x).is_file() for x in refs
                                                        if re.fullmatch("[a-z0-9_/]+[.]unity3d", x))},
        "face_labels": describe("200_FaceShapeName"), "body_labels": describe("201_BodyShapeName"),
        "category_top_rows": len(menu["5_CategoryTop"]),
        "by_category": [
            {"id": cat, "kind": sorted(kinds[cat]), "tables": tables[cat],
             "rows": sum(n for (c, i), n in rows.items() if c == cat),
             "unique": sum(c == cat for c, i in rows),
             "zhCN_id_match": sum(c == cat and (c, i) in zh_keys for c, i in rows)}
            for cat in sorted(tables)
        ]
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", nargs="?", type=Path, default=Path(r"E:\ILLGAMES\SamabakeScramble"))
    print(json.dumps(audit(parser.parse_args().root / "abdata"), ensure_ascii=True, indent=2))
