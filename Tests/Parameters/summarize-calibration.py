"""Create the calibration and garment coverage summary from measured reports."""
from pathlib import Path
import argparse
import json

out=Path(__file__).resolve().parents[2]/'Tests/Reports/sss/0000'
def read(name):
    return json.loads((out/(name+'.json')).read_bytes())
body=read('body-calibration')
old_catalog=read('outfit-catalog')
catalog=read('p6-catalog')
rig=read('cloth-source')['totals']
hair=read('hair-motion-all')['counts']
old_on=read('outfit-cycles')
on=read('p6-cycles')
old_mid=read('outfit-regions')
mid=read('p6-regions')
off=read('outfit-cycles-raw')
s=['# 身体参数与动态接触实测','',
'## 身体逐项校准','',
'在 00 号身体的静置姿态下，每次只改一个参数。表中五档数值分别是全身 10,597 个顶点相对于该参数原始预设的最大位移，单位为毫米。每次恢复预设后再次测量。随身体缩放的末端也计入最大值。','',
'原始曲线的采样、轴向、重定向增益、替代节点和弹簧依据见[逐项数据](body-calibration.json)。命中列为源依赖表能定位到实际目标轴的条数除以该字段的驱动条数。另有四个参数仅近似静态响应。未取得 SVS 客户端逐档的顶点快照，表中位移不能用来推断与原版的误差。','',
'| 参数 | 名称 | 预设 | 轴命中 | 0% | 25% | 50% | 75% | 100% | 复位误差 |',
'| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |']
for r in body['rows']:
    assert len(r['samples'])==5 and r['resetMm']==0
    ratio='静态近似' if r.get('staticApproximation') else f"{r['traced']}/{r['drives']}"
    s.append('| '+' | '.join([r['key'],r['name'],f"{r['initial']:.4f}",ratio]+
        [f"{p['maxMm']:.3f}" for p in r['samples']]+[str(r['resetMm'])])+' |')
looks=dict(casual='常服',uniform='旧西装搭配',swim='泳装',knit='无袖针织衫与长裤',vest='衬衫马甲与直筒裙',sport='运动套装',
 blouse='长袖衬衫与牛仔长裤',security='安保制服',gloves='针织衫、手套与长裤',legwear='衬衫马甲与裤袜',layers='内搭分件测试',
 sportSlim='修身运动套装',hoodie='连帽卫衣与卷边短裤')

presets = ('casual', 'uniform', 'swim')
shapes = ('default', 'slim', 'tall', 'extreme0', 'extreme1')


def aligned(row):
    return any(pair['aligned'] for pair in row['pairs'].values())


def sample_keys(rows):
    return sorted((r['shape'], r['clip'], r['time'], 'bodySelf' in r) for r in rows)


def check_reports(sources, keys, phases, samples):
    """Only compare matching outfits, shapes, time points and detection thresholds."""
    for report in sources:
        audit = report['regionAudit']
        assert audit['phases'] == phases and audit['alignedDot'] == 0.15
        assert audit['clearance'] == (report is not off)
        for key in keys:
            group = report[key]
            rows = group['regions']
            assert group['samples'] == len(rows) == samples
            assert group['alignedSamples'] == sum(map(aligned, rows))
            assert group['nativeSamples'] == sum('bodySelf' in row for row in rows)
            reference = sources[0][key]
            assert group.get('selection') == reference.get('selection')
            assert sample_keys(rows) == sample_keys(reference['regions'])


def native(report, key):
    # Only original clips contain bodySelf. The additional 90 cases are shared.
    return [r for r in report[key]['regions'] if 'bodySelf' in r]


def hits(report, key):
    return sum(map(aligned, native(report, key)))


def change(before, after):
    return f"从 {before} {'降至' if before > after else '升至'} {after}" if before != after else f"仍为 {after}"


cycles = (off, old_on, on)
check_reports(cycles, presets, [0, 0.2, 0.4, 0.6, 0.8], 165)
check_reports((old_mid, mid), presets, [0.5], 57)
check_reports((old_catalog, catalog), looks, [0.5], 95)
assert old_catalog['catalog']['shapes'] == catalog['catalog']['shapes']
assert old_catalog['catalog']['parts'] == catalog['catalog']['parts'] == 34

s += ['', '## 服装避让对照（历史基线）', '',
'以下各表与动作采样保留为历史基线。旧西装搭配使用上衣 24、裙 9、袜 11、鞋 2。**当前已恢复原卡职业装，使用上衣 6、裤 17、袜 5、鞋 7。** 三套预设合计的 13/405、3/81 及全衣库的 429/1,235 均来自恢复前的测试，不能用于判定原卡职业装的贴合或动作表现。', '',
'当时的三套预设均使用默认、纤细和高挑三种体型。每段原片段在周期的 0%、20%、40%、60%、80% 各取一个样本，共 3 套 × 3 种体型 × 9 段 × 5 个时刻，合计 405 个样本。', '',
'| 搭配 | 原片段采样数 | [早期关闭](outfit-cycles-raw.json) | [早期开启](outfit-cycles.json) | [P6 开启](p6-cycles.json) |',
'| --- | ---: | ---: | ---: | ---: |']

remaining = set()
extra_hits = []
for key in presets:
    assert len(native(on, key)) == 135 and len(native(mid, key)) == 27
    counts = [hits(report, key) for report in cycles]
    s.append(f'| {looks[key]} | 135 | {counts[0]} | {counts[1]} | {counts[2]} |')
    extras = []
    for report in (on, mid):
        remaining.update((key, r['clip']) for r in native(report, key) if aligned(r))
        rows = [r for r in report[key]['regions'] if 'bodySelf' not in r]
        extras.append(sample_keys(rows))
        extra_hits.append(sum(map(aligned, rows)))
    assert extras[0] == extras[1]

raw, previous, current = [sum(hits(report, k) for k in presets) for report in cycles]
before, after = [sum(hits(report, k) for k in presets) for report in (old_mid, mid)]
mid_change = '，'.join(looks[k] + change(hits(old_mid, k), hits(mid, k)) for k in presets)
where = '、'.join(f'{looks[k]}的 `{clip}`' for k, clip in sorted(remaining))
location = ('剩余命中均来自' + where) if where else '样本均未命中'
extra_result = '均未检出同向面交叉' if not any(extra_hits) else '具体命中数见各自原始记录'

s += [f'| 合计 | 405 | {raw} | {previous} | {current} |', '',
f'[中点报告](p6-regions.json)另取每段的 50%。与[早期中点](outfit-regions.json)相比，{mid_change}，合计由 {before}/81 {"降至" if after < before else "变为"} {after}/81。P6 五个时刻与中点两组检测的{location}。', '',
f'五个时刻报告共 495 个样本，中点报告共 171 个样本。两份报告均含同一组 90 个程序动作与静态姿势样本，{extra_result}。全衣库报告同样包含部分重复样本，三份报告不可相加。', '',
'### 如何理解结果', '',
'检测使用蒙皮后保留的三角面，双向检查一侧有限边段是否与另一侧三角面相交。两个面单位法向的点积大于 0.15 时，记录为同向面交叉。每个样本即使有多处相交也只计一次。内封口、翻边和鞋内衬都可能命中，检测未测交叉深度或镜头可见性。没有命中的离散时刻也不能代表整个连续过程。', '',
f'P6 当时调整了交叉手臂时的肘部角度、小腿交叉时的膝部补偿，以及裤腰、短裤卷边、外套与裙子、泳装接缝和安保上衣的局部贴合。身体遮挡规则、资产索引与判定口径保持一致。部分衣物的静置贴合也有变化，P6 当时未重测关闭避让，因此 {raw} 与 {current} 的差值包含不同版本间的改动，不能单独归因于开关。', '',
'## 登记衣物与极端体型（历史基线）', '',
'按 13 组固定搭配轮换覆盖当时登记的 34 件衣物，包括 3 套内置搭配和 10 组装配测试。每种体型含 9 段原片段中点、5 个程序动作与 5 个静态姿势。两个极值体型分别将 44 个身体字段同时设为 0 或 1。没有穷举任意混搭。', '',
'下表按体型列出[P6 历史报告](p6-catalog.json)中每 19 个样本的命中数。每套搭配合计 95 个样本，与[早期报告](outfit-catalog.json)逐行对照。', '',
'| 组合 | 默认 | 纤细 | 高挑 | 全 0 | 全 1 | 早期合计 | P6 合计 | P6 命中最多的部件对 |',
'| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |']

delta = {}
total = 0
for key, label in looks.items():
    g = catalog[key]
    groups = [[row for row in g['regions'] if row['shape'] == shape] for shape in shapes]
    assert all(len(rows) == 19 for rows in groups)
    counts = [sum(map(aligned, rows)) for rows in groups]
    prior = old_catalog[key]['alignedSamples']
    now = sum(counts)
    delta[key] = prior - now
    total += now
    name = max(g['pairs'], key=lambda pair: g['pairs'][pair]['alignedFrames'])
    s.append('| ' + ' | '.join([label, *map(str, counts), f'{prior}/95', f'{now}/95', name]) + ' |')


def difference(n):
    return f'减少 {n} 个' if n > 0 else f'增加 {-n} 个' if n < 0 else '持平'


net = sum(delta.values())
detail = [looks[k] + difference(delta[k]) for k in sorted(looks, key=delta.get, reverse=True)
          if k not in presets and delta[k]]
detail.append('三套预设合计' + difference(sum(delta[k] for k in presets)))
shoe_hits = catalog['blouse']['pairs']['socks/shoes']['alignedFrames']
swim_hits = [r for r in catalog['swim']['regions'] if aligned(r)]
swim = (f'，泳装剩余 {len(swim_hits)} 个样本全部集中在全 1 体型'
        if {r['shape'] for r in swim_hits} == {'extreme1'} else '')
s += ['', f'全部 1,235 个样本中，命中数由 {total + net} {"降至" if net > 0 else "变为"} {total}，{difference(net)}。'
      f'{"，".join(detail)}。长袖衬衫与牛仔长裤组合的鞋袜仍有 {shoe_hits}/95 个样本命中{swim}。'
      '动作扩展已暂停。原卡职业装的动态贴合尚待单独验证。', '',
f"独立核对了 {rig['garments']} 件衣物、{rig['meshes']} 个网格、{rig['vertices']:,} 个顶点和 {rig['checkedInfluences']:,} 个非零权重对应的骨骼。静置顶点偏差最大 {rig['maxBindErrorMm']:.6f} 毫米。详见[源网格核验](cloth-source.json)。",'',
'## 发束与肩部（历史记录）','',
f"本轮未复测发束。此前 29 个发件与 11 件上装或内搭分别在三种体型、23 个姿态中检查，共 {hair['cases']:,} 个样本。统计各发件主网格进入肩部近似碰撞体的顶点次数，关闭和开启约束分别为 {hair['before']:,} 和 {hair['after']:,}。其中 {hair['improved']:,} 个样本改善，{hair['worse']:,} 个加重，{hair['unchanged']:,} 个不变。详见[完整记录和加重清单](hair-motion-all.json)。该统计不能代替对实际发丝和衣物的逐面检查。",'']

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--check', action='store_true', help='Compare to the saved report without writing it.')
args = parser.parse_args()
target = out / 'calibration-and-contact.md'
summary = '\n'.join(s)
if args.check:
    if summary != target.read_text(encoding='utf-8'):
        raise SystemExit('Generated summary differs from calibration-and-contact.md')
else:
    target.write_text(summary, encoding='utf-8')
print('PASS calibration, matched cycles and catalog', len(body['rows']), current, after, total)
