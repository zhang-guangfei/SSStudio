# /// script
# requires-python = ">=3.11"
# dependencies = ["UnityPy==1.25.4", "msgpack==1.2.4"]
# ///
"""Index only the masks used by the supplied 00 preset and its active outfit."""
import argparse
import hashlib
import json
from pathlib import Path
import sqlite3
import sys

ROOT = Path(__file__).resolve().parents[3]
LIB = ROOT / 'SSS/abdata'
sys.path.insert(0, str(ROOT/'SSS/Tools/Calibration'))
from audit_catalog import parse

# slot: table, preset id, source column, texture column
TARGETS = {
    'base': ('bo_head', 0, 37, 34), 'mask': ('bo_head', 0, 5, 6),
    'eye': ('mt_eye', 9, 31, 23), 'pupil': ('mt_eyepipil', 3, 31, 18),
    'white': ('mt_eye_white', 4, 31, 24), 'brow': ('mt_eyebrow', 0, 31, 11),
    'lash': ('mt_eyeline_up', 8, 31, 17), 'lower': ('mt_eyeline_down', 6, 31, 15),
    'lid': ('mt_eyelid', 5, 31, 19), 'lip': ('mt_lip', 6, 31, 30),
    'line': ('mt_lipline', 1, 31, 29), 'cheek': ('mt_cheek', 3, 31, 2),
    'nose': ('mt_nose', 1, 31, 46), 'shadow': ('mt_eyeshadow', 5, 31, 21),
    **{key: ('mt_eye_hi_up', n, 31, 14) for key, n in zip(('hiA','hiB','hiC'), (12,5,8))}
}


def extract(root, db):
    chosen = {}
    def lookup(source, kind, name):
        row, = db.execute('SELECT output,container,path_id FROM assets WHERE source=? AND type=? AND name=?',
                          (source, kind, name))
        file = (root / row[0]).resolve(strict=True)
        tree = '05_Text/TextAsset/abdata/list' if kind=='TextAsset' else '02_Images/Texture2D/abdata/chara'
        if not file.is_relative_to(root/tree):
            raise ValueError(name)
        return file, row[1], row[2]
    def register(slot, bundle, name, table=None, number=None):
        file, cab, pid = lookup('abdata/'+bundle, 'Texture2D', name)
        data = file.read_bytes()
        if not data.startswith(b'\x89PNG\r\n\x1a\n'):
            raise ValueError(name)
        identifier = hashlib.sha256(data).hexdigest()+'.png'
        path = LIB / 'standard/textures' / identifier
        if not path.exists():
            with path.open('xb') as f:
                f.write(data)
        if path.read_bytes() != data:
            raise ValueError('Digest mismatch')
        chosen[slot] = dict(table=table, selection=number, bundle=bundle, name=name, cab=cab,
                            pathID=pid, id=identifier, source=file.relative_to(root).as_posix())
    for slot, (table, number, bp, tn) in TARGETS.items():
        catalog, _, _ = lookup('abdata/list/characustom/000_00.unity3d','TextAsset',table+'[000_00]')
        row = parse(catalog.read_bytes())[2][number]
        register(slot, row[bp], row[tn], table, number)
    # This head mask belongs to the prefab rather than the selectable makeup.
    register('flush', 'chara/head/head_00.unity3d', 'cf_t_hohoaka_00_00')
    return chosen


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('directory',type=Path)
    root = parser.parse_args().directory.resolve(strict=True)
    db = sqlite3.connect((root/'00_Index/SVS.sqlite').as_uri()+'?mode=ro&immutable=1',uri=True)
    try:
        db.execute('PRAGMA trusted_schema=OFF')
        masks = extract(root, db)
    finally:
        db.close()
    report = dict(format='charaAuto.LookSource', version=1, masks=masks)
    dest = LIB / 'source/manifests/look-0000.json'
    dest.with_suffix('.tmp').write_bytes((json.dumps(report,indent=2)+'\n').encode())
    dest.with_suffix('.tmp').replace(dest)
    print(dest.name,len(masks),'textures')
