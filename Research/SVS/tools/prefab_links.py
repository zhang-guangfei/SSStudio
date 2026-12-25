# /// script
# requires-python = ">=3.11"
# dependencies = ["UnityPy==1.25.4", "lz4==4.4.5", "msgpack==1.2.4"]
# ///
"""Read-only audit of prefab object links. No images, geometry, transforms or shader payloads written."""
import argparse
import csv
import gc
import json
import os
import struct
import sys
from collections import Counter, defaultdict
from pathlib import Path

import UnityPy
from UnityPy.files import SerializedFile
from UnityPy.streams import EndianBinaryReader

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
OUT = ROOT.parents[1] / 'Tests/Reports/sss/unity-references'
sys.path.insert(0, str(ROOT / 'loading-study/tools'))
from metadata import nodes, texture, require
from audit_bundles import FORMATS
import audit_catalog


def source(relative):
    return json.loads((ROOT / relative).read_text('utf-8-sig'))


def table(relative):
    with (ROOT / relative).open(encoding='utf-8-sig', newline='') as f:
        return list(csv.DictReader(f))


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'), allow_nan=False)


class Region:
    """Seek within the serialized file, never mapping texture streams into the audit."""
    def __init__(self, fp, base, length):
        self.fp, self.base, self.length = fp, base, length
        self.seek(0)

    def seek(self, at, whence=0):
        pos = (0, self.tell(), self.length)[whence] + at
        require(0 <= pos <= self.length, 'file boundary')
        self.fp.seek(self.base + pos)
        return pos

    def tell(self):
        return self.fp.tell() - self.base

    def read(self, n):
        require(0 <= n <= self.length - self.tell(), 'metadata extent')
        data = self.fp.read(n)
        require(len(data) == n, 'short read')
        return data

    def at(self, pos, n):
        self.seek(pos)
        return self.read(n)


def target(path):
    path = path.replace('\\', '/').lower()
    return path.rsplit('/', 1)[-1] if path.startswith('archive:/') else path


def key(cab, pid):
    return f'{cab}:{pid}'


def scan(path, bundle, expected, db):
    with path.open('rb') as fp:
        version, starts, blocks, table0, parts = nodes(fp, path.stat().st_size)
        require(version == expected['version'] == '2021.3.33f1', 'version mismatch')
        require(len(table0) == 1 and all(b[3] == 0 and b[0] - starts[i] == blocks[0][0]
                                         for i, b in enumerate(blocks)), 'unsupported file layout')
        cab, begin, length = table0[0]
        stream = Region(fp, blocks[0][0] + begin, length)
        sf = SerializedFile(EndianBinaryReader(stream), name=cab)
        counts = Counter(o.type.name for o in sf.objects.values())
        require(counts == expected['objects'] and cab not in db['files'], 'object count / CAB mismatch')
        refs = [cab] + [target(x.path) for x in sf.externals]
        db['files'][cab] = dict(bundle=bundle, external=refs[1:], counts=dict(counts))

        def ref(ptr):
            if ptr is None or not ptr.path_id:
                return None
            require(0 <= ptr.file_id < len(refs), 'external reference range')
            return key(refs[ptr.file_id], ptr.path_id)

        def local(ptr):
            require(ptr.file_id == 0, 'non-local hierarchy')
            return str(ptr.path_id)

        labels = defaultdict(list)
        for label, info in sf.assetbundle.m_Container:
            labels[local(info.asset)].append(label)

        transforms, names, filters, renderers = {}, {}, {}, []
        for obj in sf.objects.values():
            tag = obj.type.name
            oid = str(obj.path_id)
            if tag in ('Mesh', 'Texture2D', 'Material'):
                record = dict(kind=tag, paths=sorted(labels[oid]))
                if tag == 'Material':
                    mat = obj.read()
                    record.update(name=mat.m_Name, slots=[
                        dict(slot=slot, fileId=entry.m_Texture.file_id, texture=ref(entry.m_Texture))
                        for slot, entry in mat.m_SavedProperties.m_TexEnvs])
                else:
                    require(obj.byte_size >= 4, 'missing object name')
                    size, = struct.unpack('<I', stream.at(obj.byte_start, 4))
                    require(size <= min(obj.byte_size - 4, 4096), 'name length')
                    record['name'] = stream.read(size).decode('utf-8')
                    if tag == 'Texture2D':
                        w, h, fmt, *_ = texture(stream.at, obj.byte_start, obj.byte_size, parts)
                        record.update(width=w, height=h, format=FORMATS.get(fmt, str(fmt)), formatId=fmt)
                    else:
                        n, = struct.unpack('<I', stream.at(obj.byte_start + 4 + ((size + 3) & ~3), 4))
                        record['submeshes'] = n
                db['objects'][key(cab, oid)] = record
            elif tag == 'GameObject':
                go = obj.read()
                names[oid] = (go.m_Name, bool(go.m_IsActive))
            elif tag == 'Transform':
                tr = obj.read()
                transforms[oid] = (local(tr.m_GameObject), local(tr.m_Father), [local(p) for p in tr.m_Children])
            elif tag in ('MeshRenderer', 'SkinnedMeshRenderer', 'MeshFilter', 'ParticleSystemRenderer', 'MeshCollider'):
                component = obj.read()
                go = local(component.m_GameObject)
                if tag == 'MeshFilter':
                    require(go not in filters, 'ambiguous MeshFilter')
                    filters[go] = (oid, ref(component.m_Mesh))
                    continue
                mesh = ref(getattr(component, 'm_Mesh', None))
                entry = dict(kind=tag, id=oid, gameObject=go, enabled=bool(component.m_Enabled), mesh=mesh,
                             materials=[ref(p) for p in getattr(component, 'm_Materials', [])])
                if tag == 'SkinnedMeshRenderer':
                    entry['bones'] = len(component.m_Bones)
                if tag == 'ParticleSystemRenderer':
                    entry['moreMeshes'] = [ref(getattr(component, 'm_Mesh' + str(i), None)) for i in range(1, 4)]
                renderers.append(entry)

        components = defaultdict(list)
        for entry in renderers:
            if entry['kind'] == 'MeshRenderer':
                entry['filterId'], entry['mesh'] = filters.pop(entry['gameObject'])
            components[entry['gameObject']].append(entry)
        require(not filters, 'unpaired MeshFilter')
        visited = set()
        for tid, (go, parent, _) in transforms.items():
            if parent != '0':
                continue
            root = dict(cab=cab, id=go, name=names[go][0], paths=sorted(labels[go]),
                        low=names[go][0].lower().endswith('_low'), renderers=[], nodes=0)
            pending = [(tid, '0', '', True)]
            while pending:
                child, parent_id, prefix, active = pending.pop()
                node, up, children = transforms[child]
                require(child not in visited and up == parent_id, 'invalid transform tree')
                visited.add(child)
                root['nodes'] += 1
                name, enabled = names[node]
                full = prefix + name
                active = active and enabled
                for entry in components.pop(node, []):
                    root['renderers'].append(dict(**entry, node=name, path=full, active=active))
                pending.extend((k, child, full + '/', active) for k in reversed(children))
            db['roots'].append(root)
        require(len(visited) == len(names) == len(transforms) and not components, 'incomplete hierarchy')


# Separately recorded catalog associations, never treated as renderer PPtrs.
INPUTS = {37: (34, '主纹理'), 36: (35, '第二纹理'), 5: (6, '颜色遮罩'),
          3: (4, '第二颜色遮罩'), 49: (48, '遮罩 49/48'), 51: (50, '遮罩 51/50'), 113: (114, 'DentTex')}


def catalog(ab, db):
    idx = defaultdict(set)
    for k, asset in db['objects'].items():
        if asset['kind'] != 'Texture2D':
            continue
        bundle = db['files'][k.split(':')[0]]['bundle']
        for name in asset['paths']:
            idx[bundle.lower(), Path(name).stem.lower(), 'tex'].add(k)
    for root in db['roots']:
        bundle = db['files'][root['cab']]['bundle']
        for name in root['paths']:
            idx[bundle.lower(), Path(name).stem.lower(), 'go'].add(key(root['cab'], root['id']))
    for p in sorted((ab / 'list/characustom').glob('*.unity3d')):
        require(p.resolve().is_relative_to(ab), 'catalog scope')
        for obj in UnityPy.load(str(p)).objects:
            if obj.type.name != 'TextAsset':
                continue
            cat, group, rows = audit_catalog.parse(obj.read().m_Script.encode('utf8', 'surrogateescape'))
            if not 99 <= cat <= 130:
                continue
            for number, fields in rows.items():
                bundle, main = fields[31].lower(), fields[32].lower()
                normal = sorted(idx[bundle, main, 'go'])
                low = sorted(idx[bundle, main + '_low', 'go'])
                inputs = []
                for j, (a, role) in INPUTS.items():
                    if (fields.get(j) or '').lower().endswith('.unity3d'):
                        path, label = fields[j].lower(), fields[a].lower()
                        inputs.append(dict(fields=[j, a], role=role, name=fields[a], bundle=path,
                                           candidates=sorted(idx[path, label, 'tex'])))
                db['catalog'].append(dict(category=cat, id=number, group=group, table=p.relative_to(ab).as_posix(),
                                          bundle=bundle, main=fields[32], normal=normal, low=low, inputs=inputs))
    db['catalog'].sort(key=lambda x: (x['category'], x['id'], x['table']))


def collect(ab):
    db = dict(schema='SSS.PrefabReferenceStudy/1', files={}, roots=[], objects={}, catalog=[])
    expected = {k: v for k, v in source('architecture/data/bundle-objects.json').items() if k.startswith('chara/')}
    paths = sorted((ab / 'chara').rglob('*.unity3d'))
    require(set(expected) == {p.relative_to(ab).as_posix() for p in paths}, 'bundle set differs from prior study')
    for i, p in enumerate(paths, 1):
        bundle = p.relative_to(ab).as_posix()
        require(p.resolve().is_relative_to(ab), 'bundle scope')
        try:
            scan(p, bundle, expected[bundle], db)
        except Exception:
            print('metadata check failed', bundle)
            raise
        if i % 25 == 0 or i == len(paths):
            gc.collect()
            print('metadata', i, '/', len(paths), 'roots', len(db['roots']), flush=True)
    db['roots'].sort(key=lambda r: (db['files'][r['cab']]['bundle'], r['name'], int(r['id'])))
    catalog(ab, db)
    # A single stock reference case. No card images, colors or shape data are retained.
    sys.path.insert(0, str(ROOT / 'engine-study/tools'))
    import card_validation
    sample = table('loading-study/data/fixtures.csv')[0]
    sample_id, sample_path = list(sample.values())[:2]
    card = (ab.parent / sample_path).resolve(strict=True)
    require(sample_id == 'C001' and card.is_relative_to(ab.parent / 'DefaultData') and
            card.stat().st_size < 8 << 20, 'reference sample scope')
    report = card_validation.parse(card.read_bytes())
    example = dict(code=sample_id, file=sample_path, headId=report['fragments'][0][3]['headId'], outfits=[])
    for number, outfit in enumerate(report['sets'], 1):
        parts = []
        for index, base, tag in [(3, 101, '头发'), (0, 105, '服装'), (1, None, '饰品')]:
            for pos, part in enumerate(outfit[index]['parts']):
                cat = base + pos if base else part['type']
                choices = [x for x in db['catalog'] if x['category'] == cat and x['id'] == part['id']]
                require(choices and all(x['normal'] for x in choices), 'catalog coverage')
                if any(x['main'] != 'p_dummy' for x in choices):
                    parts.append(dict(group=tag, slot=pos, category=cat, id=part['id']))
        example['outfits'].append(dict(number=number, parts=parts))
    db['example'] = example
    return db


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('abdata', type=Path)
    ab = args.parse_args().abdata.resolve(strict=True)
    require(not OUT.resolve().is_relative_to(ab.parent), 'report location')
    db = collect(ab)
    OUT.mkdir(parents=True, exist_ok=True)
    outfile = OUT / 'references.json'
    tmp = outfile.with_suffix('.json.tmp')
    tmp.write_text(encode(db) + '\n', encoding='utf8', newline='\n')
    os.replace(tmp, outfile)
    print('files, roots, objects, catalog', *(len(db[k]) for k in ('files','roots','objects','catalog')))


if __name__ == '__main__':
    main()
