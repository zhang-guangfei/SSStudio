"""无游戏文件、无第三方依赖的数据完整性检查。在解压后的任意位置运行。"""
import csv,json,itertools,math,sys
from pathlib import Path
from collections import Counter
from html.parser import HTMLParser
from urllib.parse import unquote
BASE=Path(__file__).resolve().parents[1]
D=BASE/'data'
def check(test,why):
    if not test:raise ValueError(why)
def read(n):
    return json.loads((D/(n+'.json')).read_text('utf-8-sig'))
def rows(n):
    with (D/(n+'.csv')).open('r',encoding='utf-8-sig',newline='') as f:
        header,*data=csv.reader(f)
    check(all(len(x)==len(header)for x in data),n+' widths')
    return data
def verify():
    expected=dict(acceptance=22,auxiliary=266,calls=6812,catalog=25,dispatch=97,influence=734,lifecycle=75,
        overlap=780,panels=97,parameters=97,reach=91,sampling=91,targets=140)
    expected['verified-calls']=6511
    for n,c in expected.items():check(len(rows(n))==c,n+' count')
    f=read('flow');p=read('inputs');c=read('contracts');r=read('reach');s=read('sampling');v=read('verification')
    g=read('verified-calls');raw=read('calls')
    bad=set(v['decoders']['notComparable'])
    check(len(bad)==32 and {tuple(e)for e in g['edges']}=={tuple(e)for e in raw['edges']if not bad&set(e[:2])},'graph exclusions')
    coverage=g['coverage']
    check(len(coverage)==5904 and not any(z['partial']for z in coverage.values()),'coverage')
    check(sum(e[3]for e in g['edges'])==8872,'sites')
    check(len({tuple(e[:2])for e in g['edges']})==6466 and not any(e[3]<=0 for e in g['edges']),'pairs')
    for row,e in zip(rows('verified-calls'),g['edges']):
        a,b,k,n=e
        check(row==[str(a),g['names'][str(a)],str(b),g['names'][str(b)],k,str(n),coverage[str(a)]['state']],'edge label')
    seen={tuple(x[:2])for x in g['edges']}
    signatures={x for x in g['names'].values()}
    for path in read('lifecycle')['paths']:
        check(all((a,b)in seen for a,b in itertools.pairwise(path['methods'])),'unlisted step')
    def key(x):return x['domain'],x['id']
    allkeys={('face',i)for i in range(-2,51)}|{('body',i)for i in range(-4,40)}
    regular={q for q in allkeys if q[1]>=0}
    for data,allowed in [(p['params'],allkeys),(f['params'],allkeys),(c['panels'],allkeys),(s['params'],regular),
                         (r['params'],regular),(raw['dispatch'],allkeys),(read('card-validation')['integerPercent']['params'],allkeys)]:
        check(len(data)==len(allowed) and set(map(key,data))==allowed,'parameter keys')
    for x in c['panels']:
        check(x['groupIds'][x['ordinal']-1]==x['id'],'group membership')
        check(all(x[k] in signatures for k in ('dispatcher','factory','method')),'method missing')
    called={(g['names'][str(i)],g['names'][str(j)])for i,j in seen}
    check(all((x['dispatcher'],x['method'])in called for x in c['panels']),'unverified dispatch')
    targets={x['id']:x for x in f['targets'].values()}
    check(set(targets)==set(range(141))-{16},'target set')
    check(Counter(x['mask']for x in targets.values())=={'ETC':105,'BUST_L':17,'BUST_R':18},'masks')
    check(sum(len(t['axes'])for t in targets.values())==563,'component writes')
    m={x['row']:x for x in p['mappings']if x['domain']=='body'}
    check(len(m)==186 and len(p['mappings'])==272,'mappings')
    for e in f['refs']:
        t=targets[e['target']];a=m[e['row']]
        check(e['param']in t['params']and e['targetAxis']in t['axes'],'invalid target')
        check(a['index']==e['param']and a['srcId']==e['source']and e['sourceAxis']in a['axes'],'invalid source')
        check(e['flat']==(e['sourceAxis']in a['flat']),'source variation')
    b={x['id']:x for x in f['params']if x['domain']=='body' and x['id']>=0}
    for i,row in b.items():
        relevant=[e for e in f['refs']if e['param']==i]
        check(row['targets']==sorted({e['target']for e in relevant}),'target list')
        check(row['nonFlatTargets']==sorted({e['target']for e in relevant if not e['flat']}),'active targets')
    mvals={(x['srcId'],ax)for x in m.values()for ax in x['axes']}
    check(mvals-{(x['source'],x['sourceAxis'])for x in f['refs']}=={(x['id'],x['axis'])for x in f['unmatched']},'unresolved')
    for row in r['params']:
        for k,q in row['meshes'].items():
            check(0<=q['direct']<=q['any']<=r['summary']['meshes'][k]['vertices']and q['any']==q['direct']+q['viaParentsOnly'],'mesh counts')
    vv={x['id']:x['meshes']['body_00']['any']for x in r['params'] if x['domain']=='body'}
    pairs={(x['a'],x['b']):x for x in r['pairs']}
    check(len(pairs)==320,'pair count')
    for row,(i,j) in zip(rows('overlap'),itertools.combinations(range(40),2)):
        shared=sorted(set(b[i]['nonFlatTargets'])&set(b[j]['nonFlatTargets']))
        item=pairs.get((i,j),dict(commonVertices=0,commonTargets=[]))
        check(shared==item['commonTargets'] and 0<=item['commonVertices']<=min(vv[i],vv[j]),'overlap')
        check(row==[str(i),str(j),str(len(shared)),' '.join(map(str,shared)),str(item['commonVertices'])],'pair csv')
    for u in list(s['domains'].values())+s['params']:
        check(u['thinning'][-1]['maxPct']==0 and u['active']<=u['enabled'],'anchors')
        for q in u['thinning']:check(0<=q['gt10pct']<=q['gt5pct']<=q['gt1pct']<=u['active'],'sampling limits')
    cards=read('card-validation')
    check(sum(cards['rejected'].values())==980 and cards['integerPercent']['summary']['all']['changed']==2272,'precision')
    check(read('lab-tests')['passed']==13 and read('compare-tests')['shapes']==3880,'tool tests')
    check(read('catalog')['summary']['usage']['unique']=={'outfits':54,'duplicate':21,'different':9},'catalog')
    class Links(HTMLParser):
        def __init__(self):
            super().__init__();self.links=[];self.ids=set()
        def handle_starttag(self,t,attrs):
            a=dict(attrs)
            if 'id'in a:self.ids.add(a['id'])
            if t in ('a','img','link','script'):
                val=a.get('href') or a.get('src')
                if val:self.links.append(val)
    files={}
    for n in ['index.html','report.html','lab/index.html','compare/index.html']:
        h=Links();p=BASE/n;h.feed(p.read_text('utf8'));files[p]=h
    for p,h in files.items():
        for link in h.links:
            dest,_,anchor=link.partition('#')
            dest=(p.parent/unquote(dest)).resolve() if dest else p
            check(dest.is_file()and dest.is_relative_to(BASE),'missing local link '+link)
            if anchor and dest!=BASE/'index.html':
                check(anchor in files[dest].ids,'missing anchor '+link)
    print('PASS',len(expected),'tables,',len(allkeys),'parameters,',len(f['refs']),'routes,',len(g['edges']),'method relations,',len(files),'HTML pages')
if __name__=='__main__':verify()
