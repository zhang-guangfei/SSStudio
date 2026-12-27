# /// script
# requires-python = ">=3.11"
# dependencies = ["UnityPy==1.25.4", "numpy==2.4.6", "msgpack==1.2.4", "scipy==1.17.1"]
# ///
"""uv run SSS/Tools/Builtin/wardrobe-hems.py <sources> — pack all 17 tops' n_in/n_out/n_skout hem variants."""
from argparse import ArgumentParser
from base64 import b64encode
from collections import defaultdict
from importlib.util import module_from_spec, spec_from_file_location
import json
from pathlib import Path
import zlib

from wardrobe import Base, GLB, LIB, Materials, Prefab, parse, require

DEST = LIB.parent / 'DefaultData/Character/0000/wardrobe-hems.json'
MODES = (('in', 'n_in'), ('out', 'n_out'), ('skout', 'n_skout'))
ATTR_NAMES = {
    'POSITION': 'position',
    'NORMAL': 'normal',
    'TANGENT': 'tangent',
    'TEXCOORD_0': 'uv',
    'TEXCOORD_1': 'uv1',
    '_UNITY_COLOR': '_unity_color',
    'JOINTS_0': 'skinIndex',
    'WEIGHTS_0': 'skinWeight',
    'INDEX': 'index',
}


def load_retarget():
    spec = spec_from_file_location('wardrobe_library', Path(__file__).with_name('wardrobe-library.py'))
    mod = module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.Retarget


def pack(glb):
    primitive, = glb.doc['meshes'][0]['primitives']
    raw = bytearray()
    layout = {}
    for name, key in {**primitive['attributes'], 'INDEX': primitive['indices']}.items():
        require(name in ATTR_NAMES, f'Unmapped primitive attribute: {name}')
        accessor = glb.doc['accessors'][key]
        view = glb.doc['bufferViews'][accessor['bufferView']]
        offset, size = view['byteOffset'], view['byteLength']
        require(not accessor.get('byteOffset') and not view.get('byteStride'), 'Packed attributes')
        layout[ATTR_NAMES[name]] = [len(raw), size]
        raw.extend(glb.data[offset:offset + size])
    return dict(layout=layout, data=b64encode(zlib.compress(raw, 9)).decode())


def build(root):
    base_w = json.loads((LIB / 'source/manifests/wardrobe-0000.json').read_text('utf-8'))['parts']
    ext_w = json.loads((LIB / 'standard/wardrobe/manifest.json').read_text('utf-8'))['parts']
    svs_reg = json.loads((LIB / 'source/manifests/wardrobe-svs-0000.json').read_text('utf-8'))

    local_by_top = {}
    for p in base_w:
        if p['slot'] == 'top':
            local_by_top[p['selection']] = p
    for p in ext_w:
        if p['slot'] == 'top':
            local_by_top[p['selection']] = p

    folder = root / '05_Text/TextAsset/abdata/list/characustom'
    tops = {}
    for f in sorted(folder.glob('*/co_*.bytes')):
        cat, _, rows = parse(f.read_bytes())
        if cat == 105:
            for i, row in rows.items():
                if i:
                    tops[i] = row

    by_bundle = defaultdict(list)
    for i, row in tops.items():
        by_bundle[row[31]].append((i, row))

    base = Base()
    retarget = load_retarget()(base)
    entries = {}
    variant_total = 0

    for bundle, rows in sorted(by_bundle.items()):
        table = Prefab.tables(root / '01_Unity/abdata' / bundle)
        for selection, row in sorted(rows):
            fab = Prefab(None, row[32], None, table)

            def ancestry(key):
                res = []
                while key in fab.names:
                    res.append(fab.names[key])
                    key = fab.trs[key].m_Father.path_id
                return res

            groups = defaultdict(list)
            for key, ptr, mr, enabled in fab.parts:
                if not enabled:
                    continue
                anc = ancestry(key)
                if {'n_top_b', 'n_bot_b', 'base_b', 'op_b'}.intersection(anc):
                    continue
                for mode, tag in MODES:
                    if tag in anc:
                        groups[mode].append((fab.names[key], mr.m_Materials[0].path_id))

            if len(groups) <= 1:
                continue

            for mode, items in groups.items():
                require(len(items) == 1, f'top/{selection} mode {mode} expected 1 renderer, got {items}')
            mat_ids = {items[0][1] for items in groups.values()}
            require(len(mat_ids) == 1, f'top/{selection} hem variants have different materials: {groups}')

            part = local_by_top[selection]
            local_names = {m['renderer'] for m in part['meshes']}
            matches = [(mode, items[0][0]) for mode, items in groups.items() if items[0][0] in local_names]
            require(len(matches) == 1, f'top/{selection} expected 1 default hem in local GLB, got {matches}')
            default_mode, replaces = matches[0]

            variants = {}
            for mode, _ in MODES:
                if mode not in groups or mode == default_mode:
                    continue
                renderer_name = groups[mode][0][0]
                glb = GLB({k: part[k] for k in ('bundle', 'root', 'rootGameObjectID') if k in part})
                mesh, = base.garment(glb, fab, renderer_name, Materials(glb, None, False, False), retarget=retarget)
                packed = pack(glb)
                variants[mode] = dict(
                    renderer=renderer_name,
                    pathID=mesh['pathID'],
                    vertices=mesh['vertices'],
                    triangles=mesh['triangles'],
                    **packed,
                )
                variant_total += 1

            entries[part['glb']] = dict(
                slot='top',
                selection=selection,
                defaultMode=default_mode,
                replaces=replaces,
                variants=variants,
            )

    require(len(entries) == 17, f'Expected 17 hem tops, got {len(entries)}')
    require(variant_total == 24, f'Expected 24 hem variants, got {variant_total}')
    payload = dict(version=1, manifest=svs_reg['sha256'], entries=dict(sorted(entries.items())))
    text = json.dumps(payload, separators=(',', ':')) + '\n'
    tmp = DEST.with_suffix('.tmp')
    tmp.write_bytes(text.encode('utf-8'))
    tmp.replace(DEST)
    print(f'Wrote {DEST}: {len(entries)} tops, {variant_total} variants, {len(text)} bytes')


if __name__ == '__main__':
    parser = ArgumentParser()
    parser.add_argument('root', type=Path)
    build(parser.parse_args().root.resolve(strict=True))
