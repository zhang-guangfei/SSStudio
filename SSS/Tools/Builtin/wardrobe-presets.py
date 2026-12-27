# /// script
# requires-python = ">=3.11"
# dependencies = ["UnityPy==1.25.4", "numpy==2.4.6", "msgpack==1.2.4"]
# ///
"""Extract each high-resolution prefab's ChaClothesComponent and the shared color samples."""
from argparse import ArgumentParser
from collections import Counter, defaultdict
from pathlib import Path
from hashlib import sha256
import json
from wardrobe import LIB, Prefab, parse, require

SLOTS = ('top','bottom','innerTop','innerBottom','gloves','legwear','socks','shoes')
DEST = LIB.parent / 'DefaultData/Character/0000'


def hex_color(color):
    return '#' + ''.join('%02x' % round(min(1, max(0, color[k]))*255) for k in 'rgb')


def load_local_meshes():
    base = json.loads((LIB/'source/manifests/wardrobe-0000.json').read_bytes())
    ext = json.loads((LIB/'standard/wardrobe/manifest.json').read_bytes())
    local = {}
    for p in base['parts']:
        if p['slot'] in SLOTS:
            local[(p['slot'], p['selection'])] = [m['renderer'] for m in p['meshes']]
    for p in ext['parts']:
        local[(p['slot'], p['selection'])] = [m['renderer'] for m in p['meshes']]
    return local


def resolve_option_renderers(objects, gos, trs, children_map, refs, local_names):
    found = set()
    for ref in refs or []:
        pid = ref.get('m_PathID', 0) if isinstance(ref, dict) else getattr(ref, 'path_id', 0)
        if not pid or pid not in gos:
            continue
        go = gos[pid]
        tr_pid = next((c.component.path_id for c in go.m_Component if c.component.path_id in trs), None)
        if tr_pid is None:
            found.add(go.m_Name)
            continue
        stack = [tr_pid]
        while stack:
            cur = stack.pop()
            cur_go = gos[trs[cur].m_GameObject.path_id]
            has_ren = any(
                objects[c.component.path_id].type.name in ('SkinnedMeshRenderer', 'MeshRenderer')
                for c in cur_go.m_Component if c.component.path_id in objects
            )
            if has_ren:
                found.add(cur_go.m_Name)
            stack.extend(children_map.get(cur, ()))
    return [name for name in local_names if name in found]


def preset(table, row, slot, local_names, children_map):
    objects, gos, trs, roots = table
    root, = [gos[k] for k in roots if gos[k].m_Name == row[32]]
    props = []
    for ref in root.m_Component:
        obj = objects[ref.component.path_id]
        if obj.type.name == 'MonoBehaviour':
            data = obj.read_typetree()
            if 'defMainColor01' in data:
                require(obj.read().m_Script.read().m_ClassName == 'ChaClothesComponent', row[32])
                props.append((str(obj.path_id),data))
    require(len(props)==1, 'Expected one clothes component: '+row[32])
    path, data = props[0]
    fields = ['0'+str(i) for i in range(1,5)]
    raw = [data['defMainColor'+f] for f in fields]
    palette = dict(colors=[hex_color(c) for c in raw],
                   alpha=[min(1,max(0,c['a'])) for c in raw],
                   enabled=[bool(data['useColorN'+f]) for f in fields],
                   accessory=[bool(data['useColorA'+f]) for f in fields])
    # Shared shoes and socks use the cm prefix even in the female starter.
    male = '男' in row[42] or (slot in ('top','bottom') and row[32].startswith('p_cm_'))
    entry = dict(root=row[32],bundle=row[31],component=path,male=male,palette=palette,
                 flags={str(i):int(row[i]) for i in [7,62,104,105,128,136] if i in row})
    raw_opt1, raw_opt2 = data.get('objOpt01') or [], data.get('objOpt02') or []
    opt1 = resolve_option_renderers(objects, gos, trs, children_map, raw_opt1, local_names)
    opt2 = resolve_option_renderers(objects, gos, trs, children_map, raw_opt2, local_names)
    if raw_opt1:
        require(opt1, f'objOpt01 missing in local GLB: {slot} {row[32]}')
    if raw_opt2:
        require(opt2, f'objOpt02 missing in local GLB: {slot} {row[32]}')
    if opt1 or opt2:
        remaining = set(local_names) - set(opt1) - set(opt2)
        require(remaining, f'All local meshes marked optional: {slot} {row[32]}')
        entry['options'] = [opt1, opt2]
    if slot == 'top':
        root_tr = next(c.component.path_id for c in root.m_Component if c.component.path_id in trs)
        tags = set()
        stack = [(root_tr, ())]
        while stack:
            cur, anc = stack.pop()
            cur_go = gos[trs[cur].m_GameObject.path_id]
            cur_anc = anc + (cur_go.m_Name,)
            if {'n_top_b', 'n_bot_b', 'base_b', 'op_b'}.intersection(cur_anc):
                continue
            for c in cur_go.m_Component:
                obj = objects.get(c.component.path_id)
                if obj and obj.type.name == 'SkinnedMeshRenderer' and obj.read().m_Enabled:
                    for mode, tag in (('in', 'n_in'), ('out', 'n_out'), ('skout', 'n_skout')):
                        if tag in cur_anc:
                            tags.add(mode)
            for child in children_map.get(cur, ()):
                stack.append((child, cur_anc))
        if len(tags) > 1:
            entry['hemModes'] = [m for m in ('in', 'out', 'skout') if m in tags]
    return entry


def write(filename, value):
    file = DEST / filename
    tmp = file.with_suffix('.tmp')
    tmp.write_bytes((json.dumps(value, ensure_ascii=False, indent=1)+'\n').encode())
    tmp.replace(file)


def main():
    cli = ArgumentParser()
    cli.add_argument('sources', type=Path)
    root = cli.parse_args().sources.resolve(strict=True)
    folder = root/'05_Text/TextAsset/abdata'
    samples, = (folder/'custom/colorsample.unity3d').glob('ColorPresets__*.txt')
    swatches = json.loads(samples.read_bytes())
    colors = [hex_color(c) for c in swatches['_colorSamples']]
    require(len(colors)==75, 'Unexpected color table')
    choices, groups = {}, defaultdict(list)
    for f in sorted((folder/'list/characustom').glob('*/co_*.bytes')):
        category, _, rows = parse(f.read_bytes())
        if category in range(105,113):
            for i, row in rows.items():
                if i:
                    choices[(SLOTS[category-105],i)] = row
    for key, row in choices.items():
        groups[row[31]].append((key,row))
    local_meshes = load_local_meshes()
    entries = {}
    for bundle, rows in sorted(groups.items()):
        base = root/'01_Unity/abdata'
        path = (base/bundle).resolve(strict=True)
        require(path.is_relative_to(base),'Invalid clothing path')
        table = Prefab.tables(path)
        children_map = defaultdict(list)
        for tk, t in table[2].items():
            children_map[t.m_Father.path_id].append(tk)
        for (slot, i), row in rows:
            entries[f'{slot}/{i}'] = preset(table,row,slot,local_meshes[(slot, i)],children_map)
    require(len(entries)==241, 'Incomplete SVS wardrobe')
    opt_counts = Counter(sum(1 for g in x['options'] if g) for x in entries.values() if 'options' in x)
    hem_counts = Counter(tuple(x['hemModes']) for x in entries.values() if 'hemModes' in x)
    print('Styles',len(entries),'color zones',Counter(sum(x['palette']['enabled']) for x in entries.values()))
    print('Options',sum(opt_counts.values()),dict(sorted(opt_counts.items())))
    print('Hems',sum(hem_counts.values()),{','.join(k):v for k,v in sorted(hem_counts.items())})
    print('Male only',[k for k,v in entries.items() if v['male']])
    print('Samples',len(colors),'lists',[len(swatches[f'_lstColor{i}']) for i in range(1,6)])
    write('svs-swatches.json',colors)
    write('wardrobe-presets.json',dict(version=1,source=samples.relative_to(root).as_posix(),
          samplesSHA256=sha256(samples.read_bytes()).hexdigest(),entries=dict(sorted(entries.items()))))


if __name__=='__main__':
    main()
