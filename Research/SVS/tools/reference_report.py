"""Validate the offline object survey against prior studies and render it without the game."""
import csv
import hashlib
import json
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT.parents[1] / 'Tests/Reports/sss/unity-references'
FILES = ['references.json', 'roots.csv', 'links.csv', 'catalog.csv', 'materials.csv', 'sample.csv',
         'checks.json', 'index.html', 'README.md']


def data(path):
    return json.loads((ROOT / path).read_text('utf-8-sig'))


def rows(path):
    with (ROOT / path).open(encoding='utf-8-sig', newline='') as stream:
        return list(csv.DictReader(stream))


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def write_csv(name, headers, values):
    def safe(value):
        if isinstance(value, str) and value.startswith(('=', '+', '-', '@', '\t', '\r')) and not value.lstrip('-').isdigit():
            return "'" + value
        return value
    with (OUT / name).open('w', encoding='utf-8-sig', newline='') as fp:
        writer = csv.writer(fp)
        writer.writerow(headers.split())
        for record in values:
            require(len(record) == len(headers.split()), 'unexpected CSV columns ' + name)
            writer.writerow([safe(x) for x in record])
    require(len(rows(OUT / name)) == len(values), 'CSV readback ' + name)


def split(k):
    return k.rsplit(':', 1) if k else ('', '')


def root_id(r):
    return r['cab'] + ':' + r['id']


def asset_key(a):
    return a['cab'].lower() + ':' + a['pathID']


def filled(m):
    return [v for v in m.get('slots', []) if v['texture']]


def regular(e):
    return e['kind'] in ('MeshRenderer', 'SkinnedMeshRenderer')


def verify(db):
    files, objects, roots, catalog = (db[k] for k in ('files', 'objects', 'roots', 'catalog'))
    previous = rows('model-export/data/roots.csv')
    by_id = {(files[x['cab']]['bundle'], x['id']): x for x in roots}
    keys = {root_id(r) for r in roots}
    require(len(by_id) == len(roots) == len(keys), 'root identity collision')
    require({(x['bundle'], x['path_id']) for x in previous} ==
            {k for k, r in by_id.items() if files[r['cab']]['counts'].get('Mesh')}, 'root set')
    for x in previous:
        r = by_id[x['bundle'], x['path_id']]
        refs = [e for e in r['renderers'] if regular(e)]
        local = [e['mesh'] for e in refs if e['mesh'] in objects]
        require((r['name'], r['nodes'], r['low'], ' | '.join(r['paths'])) ==
                (x['game_object'], int(x['nodes']), bool(int(x['is_low'])), x['container']), 'root mismatch')
        require((len(refs), len(local), len(set(local)), sum('filterId' in e for e in refs)) ==
                (int(x['smr']) + int(x['mesh_filters']), int(x['mesh_refs']), int(x['unique_meshes']),
                 int(x['mesh_filters'])), 'mesh count mismatch')
        r['counts'] = {k: int(x[k]) for k in ('vertices', 'triangles', 'blend_shape_channels')}
    samples = Counter()
    for label in ['head', 'body', 'hair', 'top']:
        report = data('model-export/samples/' + label + '.json')
        r = by_id[report['bundle'], report['rootGameObjectID']]
        for old in report['renderers']:
            matches = [e for e in r['renderers'] if regular(e) and e['node'] == old['renderer']
                       and e['mesh'] == r['cab'] + ':' + old['pathID']]
            require(len(matches) == 1 and objects[matches[0]['mesh']]['name'] == old['mesh'], 'sample mesh')
            found = matches[0]
            require([objects[m]['name'] for m in found['materials']] == old['materials'], 'material names')
            samples['meshes'] += 1
            for m in found['materials']:
                old_mat = next(y for y in report['materials'] if asset_key(y) == m)
                expected = {slot: asset_key(tex) for slot, tex in old_mat['textures'].items()}
                require({v['slot']: v['texture'] for v in filled(objects[m])} == expected, 'texture pointer')
                samples['materialLinks'] += 1
                samples['textureLinks'] += len(expected)
                samples['previouslyUnnamed'] += sum('name' not in tex for tex in old_mat['textures'].values())
    parts = [e for r in roots for e in r['renderers']]
    mats = [m for e in parts for m in e['materials']]
    unsupported = [e['mesh'] for e in parts if e['mesh'] and e['mesh'] not in objects]
    require(Counter(unsupported) == Counter({'library/unity default resources:10208': 2}), 'unexpected built-in')
    require(all(objects[m]['kind'] == 'Material' for m in mats), 'missing material')
    require(all(objects[k]['kind'] == 'Mesh' for e in parts for k in [e['mesh'], *e.get('moreMeshes', [])]
                if k and k not in unsupported), 'wrong mesh type')
    tex = [v['texture'] for m in mats for v in filled(objects[m])]
    slots = [v for obj in objects.values() for v in filled(obj)]
    require(all(objects[v['texture']]['kind'] == 'Texture2D' for v in slots), 'missing texture')
    require(all(c['normal'] and set(c['normal'] + c['low']) <= keys for c in catalog), 'bad catalog target')
    inputs = [t for c in catalog for t in c['inputs']]
    require(all(len(t['candidates']) == 1 and objects[t['candidates'][0]]['kind'] == 'Texture2D'
                for t in inputs), 'ambiguous texture target')
    lookup = Counter((c['category'], c['id']) for c in catalog)
    old_rows = rows('loading-study/data/outfits.csv')[:3]
    for group, prior in zip(db['example']['outfits'], old_rows, strict=True):
        require(prior['样本'] == 'C001-' + str(group['number']) and
                len(group['parts']) == int(prior['非占位槽数']), 'sample wardrobe slot count')
        pairs = {(v['category'], v['id']) for v in group['parts']}
        require(2 ** sum(lookup[k] == 2 for k in pairs) == int(prior['枚举方案数']), 'sample choices')
    return dict(bundleCount=len(files), roots=len(roots), rootsChecked=len(previous),
                kinds=Counter(x['kind'] for x in objects.values()), components=Counter(e['kind'] for e in parts),
                unmappedBuiltinMeshRefs=len(unsupported), localRegularMeshRefs=sum(regular(e) and e['mesh'] in objects for e in parts),
                noMaterial=sum(regular(e) and not e['materials'] for e in parts),
                offInPrefab=sum(regular(e) and not (e['enabled'] and e['active']) for e in parts),
                materialRefs=len(mats), boundMaterials=len(set(mats)), unboundMaterials=len(objects) - sum(
                    x['kind'] != 'Material' for x in objects.values()) - len(set(mats)),
                allAssignedSlots=len(slots), textureLinks=len(tex), boundTextures=len(set(tex)),
                crossBundleTextureLinks=sum(v['fileId'] > 0 for m in mats for v in filled(objects[m])),
                catalogRows=len(catalog), catalogKeys=len(lookup), duplicatedKeys=sum(v > 1 for v in lookup.values()),
                catalogInputs=len(inputs), ambiguousRows=sum(len(c['normal']) > 1 for c in catalog),
                samples=samples, verified=True)


def exports(db):
    roots, objects, files, catalog = (db[k] for k in ('roots', 'objects', 'files', 'catalog'))
    lookup = {root_id(r): r for r in roots}
    def bundle(k):
        cab = split(k)[0]
        return files[cab]['bundle'] if cab in files else cab
    def label(k):
        return objects[k]['name'] if k in objects else ('Unity 内置资源' if k else '')
    def image(k):
        t = objects.get(k, {})
        return [label(k), bundle(k), split(k)[1], t.get('width'), t.get('height'), t.get('format')]
    infos, links, materials, entries, sample = [], [], [], [], []
    by_root = defaultdict(list)
    for c in catalog:
        for k in c['normal'] + c['low']:
            by_root[k].append(c)
        for i in c['inputs'] or [{}]:
            tex = next(iter(i.get('candidates', [])), '')
            entries.append([c['category'], c['id'], c['table'], c['bundle'], c['main'],
                            ' | '.join(split(k)[1] for k in c['normal']), ' | '.join(split(k)[1] for k in c['low']),
                            i.get('role'), '/'.join(map(str, i.get('fields', []))), *image(tex)])
    for r in roots:
        rid = root_id(r)
        ids = ' | '.join('%s/%s' % (c['category'], c['id']) for c in by_root[rid])
        prefix = [r['name'], bundle(rid), r['id'], int(r['low']), ids]
        ms = {m for e in r['renderers'] for m in e['materials']}
        textures = {s['texture'] for m in ms for s in filled(objects[m])}
        mesh = {e['mesh'] for e in r['renderers'] if regular(e) and e['mesh']}
        infos.append([*prefix, r['paths'][0], r['cab'], r['nodes'], len(mesh), len(ms), len(textures),
                      sum(regular(e) for e in r['renderers']), sum(e['kind'] == 'ParticleSystemRenderer' for e in r['renderers']),
                      sum(e['kind'] == 'MeshCollider' for e in r['renderers']),
                      *[r.get('counts', {}).get(k) for k in ('vertices', 'triangles', 'blend_shape_channels')]])
        for e in r['renderers']:
            for n, m in enumerate(e['materials'] or [None]):
                q = e['mesh']
                rec = [*prefix, e['kind'], e['node'], e['path'], e['id'], e['gameObject'], e.get('filterId'),
                       int(e['active']), int(e['enabled']), label(q), bundle(q), split(q)[1], e.get('bones'),
                       n if m else None, label(m), bundle(m), split(m)[1]]
                for s in filled(objects.get(m, {})) or [{}]:
                    tex = s.get('texture')
                    flag = ('跨包' if s.get('fileId') else '同包') if tex else (
                        '碰撞体' if e['kind'] == 'MeshCollider' else '无材质槽' if not m else '无非空贴图引用')
                    links.append([*rec, s.get('slot'), *image(tex), flag, s.get('fileId')])
    for k, m in objects.items():
        if m['kind'] != 'Material':
            continue
        for i, s in enumerate(m['slots'] or [{}]):
            materials.append([label(k), bundle(k), split(k)[1], i if s else '', s.get('slot'), s.get('fileId'),
                              *image(s.get('texture'))])
    for group in db['example']['outfits']:
        for part in group['parts']:
            candidates = [c for c in catalog if c['category'] == part['category'] and c['id'] == part['id']]
            for c in candidates:
                for k in c['normal']:
                    sample.append([db['example']['file'], group['number'], part['group'], part['slot'],
                                   c['category'], c['id'], len(candidates), c['table'], lookup[k]['name'], bundle(k), split(k)[1]])
    base = '预制体 所在包 根PathID low 目录键'
    image_cols = '贴图 贴图包 贴图PathID 宽 高 格式'
    write_csv('roots.csv', base + ' 容器路径 CAB 层级节点 普通网格去重 材质去重 直接贴图去重 普通渲染器 粒子渲染器 碰撞体 顶点 三角形 形态通道', infos)
    write_csv('links.csv', base + ' 组件 节点 节点路径 组件PathID 节点PathID FilterPathID 层级激活 组件启用 网格 网格包 网格PathID 骨骼槽 材质序号 材质 材质包 材质PathID 贴图槽 ' + image_cols + ' 材质到贴图 fileID', links)
    write_csv('materials.csv', '材质 材质包 材质PathID 属性序号 贴图槽 fileID ' + image_cols, materials)
    write_csv('catalog.csv', '分类 条目 来源表 主包 目录根 普通根PathID low根PathID 用途 字段 ' + image_cols, entries)
    write_csv('sample.csv', '样本 搭配 组 槽序 分类 条目 来源候选数 来源表 普通根 主包 根PathID', sample)
def build_page(db, checks):
    page = (ROOT / 'tools/reference_explorer.html').read_text('utf8')
    payload = json.dumps(dict(**db, checks=checks), ensure_ascii=False, separators=(',', ':'))
    require(page.count('__SURVEY__') == 1, 'missing data insertion')
    (OUT / 'index.html').write_text(page.replace('__SURVEY__', payload.replace('<', '\\u003c')), 'utf8', newline='\n')
    (OUT / 'checks.json').write_text(json.dumps(checks, indent=2, ensure_ascii=False) + '\n', 'utf8', newline='\n')
def document(db, checks):
    objects, files, roots, catalog = (db[k] for k in ('objects', 'files', 'roots', 'catalog'))
    def label(k):
        return objects.get(k, {}).get('name', '—')
    def root_for(name):
        matches = [r for r in roots if r['name'] == name]
        require(len(matches) == 1, 'expected unique example')
        return matches[0]
    def link(r):
        return '[`' + r['name'] + '`](index.html#' + quote(root_id(r)) + ')'
    def table(headings, records):
        return '\n'.join('| ' + ' | '.join(str(v) for v in record) + ' |' for record in
                         [headings, ['---'] * len(headings), *records])
    lines = [
        '# SamabakeScramble 角色预制体引用调查',
        '**[打开离线查询](index.html)**　·　[全部引用](links.csv)　·　[根对象](roots.csv)　·　[材质含空槽](materials.csv)　·　[目录关联](catalog.csv)　·　[样本搭配](sample.csv)　·　[JSON](references.json)　·　[核对记录](checks.json)',
        '女头主脸的直接链为 `p_cf_sv_head_00 → cf_O_face → cf_m_head_00`。该材质有 9 个非空贴图槽。角色目录 100/0 还指定了脸部底图 `cf_face_00_t` 和颜色遮罩 `cf_face_00_mc`。这两项需要单独查表。将一张底图直接当作最终脸部效果，会漏掉鼻、唇、眼部件和其他输入。',
        '离线页面内置数据。搜索框支持多个空格分隔的条件。点对象名可按 CAB 与 PathID 反查，按 Esc 返回。点“显示全部 ID”查看每层指针。头发、上衣快捷入口采用下文的原厂卡案例。使用 Excel 导入 CSV 时，请将 PathID 列指定为文本，避免 64 位整数被截断。JSON 中的 PathID 始终是十进制字符串。',
        '![预制体引用检索](preview.png)',
        '## 静态引用与目录关联',
        '查询范围为本机 Windows 版 Unity 2021.3.33f1 的 `abdata/chara`，另检查了 `list/characustom` 与一张原厂卡。范围包含女性、男性、共用、辅助和 low 资源。没有启动游戏，也没有访问个人存档。表中仅保存元数据，不含网格数据、贴图图像、角色卡文件或着色器程序。',
        table(['范围','发现'],[
            ['资源包及层级',f"{checks['bundleCount']} 个包，{checks['roots']:,} 个根。旧清单只统计含网格的包，覆盖 {checks['rootsChecked']:,} 个根。另 5 个是 4 个骨架根及 p_dummy。"],
            ['组件','2,139 个 SkinnedMeshRenderer、336 对 MeshRenderer 与 MeshFilter，另有 14 个粒子渲染器和 30 个 MeshCollider。'],
            ['网格','1,165 个 Mesh 对象。普通或蒙皮渲染器有 2,473 条本地网格引用，另有 2 条指向引擎内置对象 10208。碰撞体不计入普通渲染器。'],
            ['材质','1,371 个材质中有 1,366 个直接绑定到渲染器，含粒子。另 5 个未直接绑定。30 个蒙皮渲染器没有材质槽。'],
            ['贴图','4,695 个 Texture2D 中有 2,734 个经过渲染器材质被直接引用。按组件与属性展开共 11,632 条路径，其中 976 条为材质指向其他包的贴图。所有非空材质与贴图指针均已定位。'],
            ['目录','分类 99 至 130 有 645 行，620 个不同分类键、25 个重号键。594 个输入字段可唯一定位贴图。123/4 存在同包同短名的两个普通根和两个 low 根。'],
        ]),
        '1. 先用资源包及根 GameObject 的 PathID 确定预制体，沿 Transform 层级找组件。SkinnedMeshRenderer 持有网格及材质数组，静态 MeshRenderer 通过同一 GameObject 上的 MeshFilter 对应网格。材质由渲染器选择。网格本身不能确定材质。',
        '2. 对每个材质，在保存的纹理属性 `m_SavedProperties.m_TexEnvs` 中读取非空 `m_Texture`。fileID 为 0 时使用本文件，非零时按当前文件的外部表找到目标 CAB。用目标 CAB 和完整 PathID 定位对象。空槽另存于 materials.csv。字段名保留原有拼写，包括 `_Pipil_texture`。',
        '3. 目录用分类、条目、来源表、主包和容器名关联。目录贴图可以与直接引用相同，也可额外提供输入。标签中的目录字段用途依据既有结构研究，保留数字列供复核。相同包名、相同文件名或预加载关系不能单独证明渲染器绑定。',
        '4. 普通或蒙皮渲染器中有 199 个组件或祖先在预制体内未激活。层级激活和组件启用分列记录。即使两者均开启也无法确定运行时可见性。纹理是否由实际的 shader 分支读取、程序如何合成或切换及最终灯光，均不由此表推断。',
        '## 女头、女体和样本分件',
        '以下为普通版预制体整根统计。头部含眼泪和特殊眼型，身体含辅助对象。表中的网格、材质和直接贴图分别按对象去重。点击预制体名可查看全部组件。'
    ]
    chosen = [root_for(name) for name in ['p_cf_sv_head_00','p_cf_sv_body_00','p_cf_hair_f_25_01',
                'p_cf_hair_b_04_00','p_cf_hair_s_07_00','p_top_scknitvest00','p_bot_pleated_skirt02']]
    summary = []
    for r in chosen:
        mats = {m for e in r['renderers'] for m in e['materials']}
        textures = {v['texture'] for m in mats for v in filled(objects[m])}
        related = [i['name'] for c in catalog if root_id(r) in c['normal'] for i in c['inputs']]
        summary.append([link(r), files[r['cab']]['bundle'], len({x['mesh'] for x in r['renderers']}),
                        len(mats), len(textures), '、'.join(related) or '—'])
    lines.append(table(['预制体','资源包','网格','材质','直接贴图','角色目录输入'], summary))
    lines.extend(['## 具体网格与材质',
        '主脸的节点路径是 `p_cf_sv_head_00/N_tonn_face/N_cf_haed/cf_O_face`，身体主网格路径是 `p_cf_sv_body_00/cf_01/cf_o_root/n_body/o_body`。女头整根有 131 个形态通道，主脸占 53 个。旧研究只选取女头的 9 个网格，共 107 个通道。不能据此将通道与捏脸参数逐项等同。'])
    shown = []
    for r in chosen:
        for e in r['renderers']:
            if r == chosen[1] and e['node'] != 'o_body':
                continue
            for m in e['materials']:
                shown.append([r['name'],label(e['mesh']),label(m),'、'.join(label(v['texture']) for v in filled(objects[m])) or '—'])
    lines.append(table(['根','Mesh','Material','直接引用的 Texture2D'], shown))
    lines.append('## 主脸、左眼和身体的逐槽来源')
    props = []
    for r in chosen[:2]:
        for e in r['renderers']:
            if e['node'] not in ('cf_O_face','cf_O_hitomi_L','o_body'):
                continue
            for m in e['materials']:
                for v in filled(objects[m]):
                    t = v['texture']
                    tex = objects[t]
                    props.append([label(m), '`' + v['slot'] + '`', label(t),
                                  str(tex['width']) + '×' + str(tex['height']),files[split(t)[0]]['bundle']])
    lines.append(table(['材质','属性','贴图','尺寸','包路径'], props))
    lines.extend(['## 原厂卡 000 核对',
        '样本 C001 为 `' + db['example']['file'] + '`，其 headId 为 0。三套搭配分别有 14、11、7 个非占位槽，均使用 103/7 侧发。第一套上衣是 105/39。附加发件 104/4 有两个来源，第二套上衣 105/37 也有两个来源。[候选表](sample.csv)保留全部来源，未假定覆盖顺序。40 张原厂女卡均使用 headId 0，但文件编号与分组无法证明新建页面自动加载的是 C001。',
        '旧样本 `p_cf_hair_s_01_00` 和 `p_cf_top_dirndltops00` 仅供格式研究。后者在 `co_top_000_00` 与 `co_top_005_00` 两包中同名且根 PathID 相同。两个包里实际都有 5 个渲染器使用同名材质。旧样本只选了其中一包的 3 个。前发 102/35 中，轮廓材质的 `_md_01` 指向 `cf_hair_f_24_00_md1`，与主体使用的 `cf_hair_f_25_00_md1` 不同，说明用命名猜测指针很容易出错。',
        '## 复核',
        '扫描结果与[既有清单](../../../../Research/SVS/model-export/data/roots.csv)逐根比对名称、路径、层级节点、网格个数及 MeshFilter 数。复核四份 JSON 研究样本中的 14 个网格、14 条材质关系、59 条贴图路径，补全其中 21 条先前只有对象标识的贴图名称。原厂卡三个搭配的槽位数和候选组合数也与[已有统计](../../../../Research/SVS/loading-study/data/outfits.csv)一致。',
        '在工作区根目录可运行以下命令复查。第一步仅生成独立研究数据。第二步可只凭现有研究文件重建网页及各表，第三步离线检验检索功能。SSS 正式程序不加载这些报告。',
        '```powershell\nuv run --offline --script Research/SVS/tools/prefab_links.py "E:\\ILLGAMES\\SamabakeScramble\\abdata"\npython -B Research/SVS/tools/reference_report.py\nnpm.cmd --prefix SSS run test:references\n```'])
    (OUT / 'README.md').write_text('\n\n'.join(lines) + '\n', 'utf8', newline='\n')


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    target = OUT / 'references.json'
    if not target.exists():
        target.write_bytes((ROOT.parents[1] / 'SSS/Tools/Calibration/references.json').read_bytes())
    db = data(target)
    result = verify(db)
    exports(db)
    document(db, result)
    build_page(db, result)
    (OUT / 'SHA256SUMS').write_text(''.join(hashlib.sha256((OUT / p).read_bytes()).hexdigest() + '  ' + p + '\n'
                                             for p in FILES), 'utf8', newline='\n')
    print(json.dumps(result, ensure_ascii=False))
