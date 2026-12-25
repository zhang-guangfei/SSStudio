"""从同目录五份 JSON 和 SVG 生成单文件离线页面，验证当前快照的交叉引用。"""
import json, csv, re
from pathlib import Path
from xml.etree import ElementTree
from collections import Counter

base=Path(__file__).resolve().parents[1]
def read(name):return (base/name).read_text(encoding='utf-8-sig')
def require(condition,what):
    if not condition:raise ValueError('快照不一致，请复核 '+what)

data={n:json.loads(read('data/'+n+'.json')) for n in ['scene','shape','api','cards','outfit']}
u,s,a,c,o=data.values()
require(len(u['prefabs'])==46 and len(u['sceneNodes'])==364 and sum(len(x['binders']) for x in u['prefabs'])==62,'面板')
require(len(a['types'])==752 and sum(len(x['methods']) for x in a['types'])==3383,'代理缓存')
require(len(c['fields'])==424 and sum(c['probes'].values())==4865 and c['summary']['roundtrips']==165,'卡片和内存测试')
require(len(s['params'])==97 and len(s['mappings'])==272 and len(s['targets'])==141,'变形表')
require(o['summary']['pairsChecked']==o['summary']['rootsMatched']==632 and o['summary']['multiOutfits']==102 and o['summary']['anchorComparison']['matchAfterTrim']==480,'目录与挂点')
ids={(p['domain'],p['id']):p for p in u['shapes']}
fields={f['path'] for f in c['fields']}
observed={p['path']:p for p in c['shapes']}
for p in s['params']:
    ident=(p['domain'],p['id'])
    require(ids[ident]['label']==p['label'],str(ident))
    if p['id']>=0:
        stat=observed[p['path']]
        require(all(stat[k]==p[k] for k in ('count','min','max','distinct')) and p['refs'],p['path'])
    else:require(p['path'] in fields and not p['refs'],p['name'])
for name,n in [('cards',424),('parameters',97),('destinations',141),('mappings',272),('conflicts',60)]:
    with (base/'data'/(name+'.csv')).open(encoding='utf-8-sig',newline='') as f:
        require(len(list(csv.reader(f)))==n+1,name)
svg=read('character-chain.svg')
ElementTree.fromstring(svg)
out=read('tools/page.html').replace('%%SVG%%',svg).replace('%%DATA%%',json.dumps(data,ensure_ascii=False,separators=(',',':')).replace('<',r'\u003c'))
require('%%' not in out and out.strip().endswith('</html>'),'HTML 未完成')
(base/'index.html').write_text(out,encoding='utf-8')
print('OK',len(out.encode('utf-8')),'bytes')

