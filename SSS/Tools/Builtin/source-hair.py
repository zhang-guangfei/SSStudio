# /// script
# requires-python = ">=3.11"
# dependencies = ["UnityPy==1.25.4", "numpy==2.4.6"]
# ///
"""Normalize the two supplied 0000 hair prefabs. Run once with uv run."""
from contextlib import ExitStack
from hashlib import sha256, file_digest
from pathlib import Path
import argparse
import io
import json
import shutil
import sqlite3
import sys

ROOT = Path(__file__).resolve().parents[3]
LIB = ROOT / 'SSS/abdata'
sys.path.insert(0, str(ROOT/'SSS/Tools/Calibration'))
from export_glb import UnityPy, GLB, Materials, Prefab, require

# Hash the two halves independently. Never choose a package by its name alone.
PARTS = {
    'front': ('f', 3, 'p_cf_hair_f_03_00', 6512754609701251030, '4b1b8cc5dd3e7bc297faa09e19bbaf73',
              'f76fd28653a36eae8fa4ae2a2edfc3da2f02cd0e188fe9286095da56c874ea9a',
              '4f7df24a0fa852d8c24eb0570f2a1b8db168c16c5b4f740decb5f5e25d6b5d2d'),
    'back': ('b', 11, 'p_cf_hair_b_12_00', 8325125429430261775, '43d52aac9162f9586300ad2fc3b0c1ae',
             'b1642625cbd0906c7ae8e0946010354ab8b6ebb09d036a965b93ae770321db9e',
             'a4c32a80fb1757c1ea28f819b31214c3d9be7d87727538d78dd923ba8aaea9f1'),
}


def digest(file):
    with file.open('rb') as f:
        return file_digest(f, 'sha256').hexdigest()


def store(folder, ext, data):
    key = sha256(data).hexdigest()
    path = LIB / 'standard' / folder / (key + ext)
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        with path.open('xb') as f:
            f.write(data)
    require(digest(path) == key, 'Standard asset hash mismatch')
    return path.name


def tables(env):
    objects = {o.path_id: o for o in env.objects}
    def by_type(name):
        return {k: o.read() for k, o in objects.items() if o.type.name == name}
    transforms = by_type('Transform')
    roots = {t.m_GameObject.path_id: k for k, t in transforms.items() if not t.m_Father.path_id}
    return objects, by_type('GameObject'), transforms, roots


def external(root, db, info):
    # Two shared maps are referenced across CABs. The supplied index identifies
    # their decoded PNGs. Reject ambiguous paths or references outside the set.
    row, = db.execute("SELECT output, name FROM assets WHERE container=? AND path_id=? AND type='Texture2D'",
                      (info['cab'], info['pathID']))
    p = (root / row[0]).resolve(strict=True)
    require(p.is_relative_to(root/'02_Images/Texture2D/abdata/chara') and p.suffix == '.png', 'Image path')
    data = p.read_bytes()
    require(data.startswith(b'\x89PNG\r\n\x1a\n'), 'Invalid PNG')
    info.update(name=row[1], source=p.relative_to(root).as_posix())
    return data


def convert(slot, root, db):
    category, number, prefab, pid, cab, h1, h2 = PARTS[slot]
    bundle = 'chara/bo_hair_' + category + '_000_00.unity3d'
    folder = LIB / 'source/models/0000/original/hair' / Path(bundle).name
    folder.mkdir(parents=True, exist_ok=True)
    env = UnityPy.Environment()
    originals = []
    with ExitStack() as stack:
        for suffix, checksum in [('', h1), ('.resS', h2)]:
            name = 'CAB-' + cab + suffix
            original = root / '01_Unity/abdata' / bundle / name
            saved = folder / name
            if not saved.exists():
                require(digest(original) == checksum, 'Unexpected attachment: ' + name)
                with saved.open('xb') as target, original.open('rb') as source:
                    shutil.copyfileobj(source, target)
            require(digest(saved) == checksum, 'Wrong archived file: ' + name)
            originals.append(dict(file=saved.relative_to(LIB).as_posix(), sha256=checksum, bytes=saved.stat().st_size))
            env.load_file(stack.enter_context(saved.open('rb')), name=name)
        fab = Prefab(None, prefab, pid, tables(env))
        require(len(fab.parts) == 2 and all(active for _, _, _, active in fab.parts), 'Missing surface or outline')
        require(fab.names[fab.parts[1][0]] == fab.names[fab.parts[0][0]]+'_line', 'Renderer order')
        source = dict(bundle=bundle, root=prefab, rootGameObjectID=str(pid))
        glb = GLB(source)
        mats = Materials(glb, None, False, False)
        meshes = fab.bake(glb, mats, None)
        for mesh, (_, _, renderer, _) in zip(meshes, fab.parts):
            mesh['rendererID'] = str(renderer.object_reader.path_id)
            require(mesh['maxBindMatrixError'] < 1e-5 and mesh['weightSumError'] < 1e-5, 'Invalid skin')
        textures = {}
        for key, t in mats.records[0]['textures'].items():
            info = t.copy()
            if t['cab'] == 'CAB-' + cab:
                obj = env.files[t['cab']].objects[int(t['pathID'])]
                require(obj.type.name == 'Texture2D', 'Unexpected local texture')
                buf = io.BytesIO()
                obj.read().image.save(buf, format='PNG')
                png = buf.getvalue()
            else:
                require(key in ('_Highlight_texture', '_Lamp'), 'Unexpected external slot')
                png = external(root, db, info)
            info['id'] = store('textures', '.png', png)
            textures[key] = info
        model = store('meshes', '.glb', glb.encode())
        # Use a neutral instance transform, keeping the original inverse binds.
        pos = [-v for v in fab.local[fab.root]['translation']]
        return dict(**source, selection=number, originals=originals, glb=model, position=pos,
                    meshes=meshes, textures=textures,
                    joints=len({i for skin in glb.doc['skins'] for i in skin['joints']}))


def main():
    cli = argparse.ArgumentParser()
    cli.add_argument('sources', type=Path)
    root = cli.parse_args().sources.resolve(strict=True)
    db = sqlite3.connect((root/'00_Index/SVS.sqlite').as_uri()+'?mode=ro&immutable=1', uri=True)
    try:
        db.execute('PRAGMA trusted_schema=OFF')
        parts = {slot: convert(slot, root, db) for slot in PARTS}
    finally:
        db.close()
    preset = root/'05_Text/TextAsset/abdata/custom/presets_f_00.unity3d/ill_Default_Female__33947696230833374.bytes'
    require(digest(preset) == '8d55ef09777b52adb0c32c228a00bca51f46c429cba29afdaae23bea7ed5822f', 'Preset 00 mismatch')
    dst = LIB/'source/configurations/0000'/preset.name
    dst.parent.mkdir(parents=True, exist_ok=True)
    if not dst.exists():
        with dst.open('xb') as f:
            f.write(preset.read_bytes())
    require(digest(dst) == digest(preset), 'Archived preset mismatch')
    report = dict(format='charaAuto.HairSource', version=1, parts=parts,
                  preset=dict(file=dst.relative_to(LIB).as_posix(), sha256=digest(dst)))
    dest = LIB / 'source/manifests/hair-0000.json'
    tmp = dest.with_suffix('.tmp')
    tmp.write_bytes((json.dumps(report, indent=2)+'\n').encode())
    tmp.replace(dest)
    for slot, data in parts.items():
        print(slot, data['root'], data['joints'], 'joints', data['glb'])


if __name__ == '__main__':
    main()
