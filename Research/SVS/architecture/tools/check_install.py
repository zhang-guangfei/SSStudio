"""Inventory or compare a local installation. No game code is executed. Python 3.10+."""
from datetime import datetime
from pathlib import Path
import argparse, hashlib, json, os, sys

ROOT = Path(r"E:\ILLGAMES\SamabakeScramble")
BASE = Path(__file__).resolve().parent.parent / 'data' / 'inventory.json'


def private_file(rel):
    return rel.startswith(('UserData/', 'DefaultData/url/', 'BepInEx/config/')) or rel.endswith('.log')


def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(2**20), b''):
            h.update(chunk)
    return h.hexdigest()


def scan(root, quick=False):
    root = root.resolve(strict=True)
    if not (root / "SamabakeScramble.exe").is_file():
        raise ValueError("Expected an installation root containing SamabakeScramble.exe")
    rows, folders, skipped = [], [], []
    def fail(error):
        raise error
    for parent, dirs, names in os.walk(root, followlinks=False, onerror=fail):
        parent = Path(parent)
        for name in list(dirs) + names:
            path = parent/name
            rel = path.relative_to(root).as_posix()
            stat = path.lstat()
            if path.is_symlink() or getattr(stat, "st_file_attributes",0) & 1024:
                if name in dirs:
                    dirs.remove(name)
                skipped.append(rel)
                continue
            if name in dirs:
                folders.append(rel)
                continue
            sha = None if quick or private_file(rel) else digest(path)
            fresh = path.stat()
            if fresh.st_size != stat.st_size or fresh.st_mtime_ns != stat.st_mtime_ns:
                raise ValueError("File changed while scanning: " + rel)
            rows.append(dict(path=rel, bytes=stat.st_size, mtime_ns=str(stat.st_mtime_ns),
                             modified=datetime.fromtimestamp(stat.st_mtime).astimezone().isoformat(timespec="seconds"),
                             sha256=sha))
    rows.sort(key=lambda r: (r["path"].count('/')!=0, r["path"].casefold()))
    return dict(root=str(root), scanned=datetime.now().astimezone().isoformat(timespec="seconds"),
                bytes=sum(r['bytes'] for r in rows),files=rows,folders=sorted(folders),skipped=skipped)


def compare(before, after):
    old = {r['path']:r for r in before['files']}
    new = {r['path']:r for r in after['files']}
    diff = dict(added=sorted(new.keys()-old.keys()),removed=sorted(old.keys()-new.keys()),
                changed=[],time_only=[],folders_added=sorted(set(after['folders'])-set(before['folders'])),
                folders_removed=sorted(set(before['folders'])-set(after['folders'])),skipped=after["skipped"])
    hashes = 0
    for key in sorted(new.keys() & old.keys()):
        a, b = old[key], new[key]
        both = bool(a['sha256'] and b['sha256'])
        hashes += int(both)
        if a['bytes'] != b['bytes'] or (both and a['sha256'] != b['sha256']):
            diff['changed'].append(key)
        elif a['mtime_ns'] != b['mtime_ns']:
            diff['time_only'].append(key)
    return dict(compared_hashes=hashes, compared_metadata_only=len(new.keys()&old.keys())-hashes,
                **diff)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', type=Path, nargs='?', default=ROOT)
    parser.add_argument('--baseline', type=Path, default=BASE)
    parser.add_argument('--quick',action='store_true',help='Compare size and modification time only')
    parser.add_argument('--snapshot',action='store_true',help='Print fresh JSON instead of comparison')
    args = parser.parse_args()
    data = scan(args.root,args.quick)
    if not args.snapshot:
        data = compare(json.loads(args.baseline.read_text(encoding='utf-8-sig')), data)
    print(json.dumps(data,ensure_ascii=True,indent=2))
    if not args.snapshot and any(isinstance(v,list) and v for v in data.values()):
        sys.exit(1)
