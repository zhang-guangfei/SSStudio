"""Recheck representative samples, graph reachability and all texture budget rows offline."""
from build import load,output,BASE
from collections import Counter,defaultdict
from itertools import combinations
from math import ceil
from functools import lru_cache
import json

def check(condition,label):
    if not condition:raise ValueError(label)
def report():
    d=load()
    counts=dict(packages=1205,items=641,edges=304,switches=240,fixtures=165,outfits=245,budgets=192)
    for name,count in counts.items():check(len(d[name])==count,name)
    check((BASE/'data.js').read_text(encoding='utf8')==output(d),'stale offline data')
    pkgs={r['path']:r for r in d['packages']}
    check(len(pkgs)==1205 and sum(r['objects']for r in pkgs.values())==843973,'installation')
    check(sum(r['nodes']for r in pkgs.values())==1233,'serialized files')
    check(len({(e['src'],e['dst'])for e in d['edges']})==304,'duplicate graph edge')
    for k in ('m','e','h','p'):
        g=defaultdict(set)
        for edge in d['edges']:
            check(edge['p']==edge['h']<=edge['e']<=edge['m'],'evidence')
            if edge[k]:g[edge['src']].add(edge['dst'])
        for name,v in pkgs.items():
            check(len(g[name])==v[k],'outgoing edges')
            if k not in ('m','e'):continue
            nodes=set(g[name])
            while True:
                updated=nodes.union(*(g[x]for x in nodes))
                if nodes==updated:break
                nodes=updated
            check((name in nodes)==bool(v[k+'c']),'cycle')
            nodes.add(name)
            check(len(nodes)==v[k+'n']and sum(pkgs[x]['size']for x in nodes)==v[k+'b'],'closure')
            if k=='e':
                for e in d['edges']:
                    if e['src']==name and not e['e']:check(bool(e['ind'])==(e['dst']in nodes),'indirect')
    check(sum(e['e']for e in d['edges'])==208 and sum(e['p']for e in d['edges'])==81,'graph counts')
    check(all(e['scene'] for e in d['edges']if e['e']and not e['p']),'streamed')
    verify=d['cross-check']
    check(sum(q['entries']for q in verify)==196 and sum(q['textures']for q in verify)==249,'cross-check')
    check(sum(q['gaps']for q in verify)==4 and sum(q['femaleBodyGap']for q in verify)==1,'unresolved')
    keys={}
    for row in d['items']:
        key=(row['cat'],row['id'])
        check(keys.setdefault(key,row['hits'])==row['hits'],'variant slots')
        check(row['bundle']in pkgs,'missing package')
        if row['high']is not None:check(row['main']+row['extraSize']==row['high']>=row['image'],'row sizes')
    check(sum(keys.values())==7840 and sum(x['hits']for x in d['items']if x['variant']=='A')==114,'slots')
    check(sum(x['hits']for x in d['items']if not x['id']and not x['dummy'])==60,'zero id')
    looks={r['ref']:r for r in d['outfits']}
    swaps={(r['src'],r['dst']):r for r in d['switches']}
    check(len(looks)==245 and len(swaps)==240,'id uniqueness')
    for x in looks.values():
        check(x['main']+x['extra']==x['high'] and x['minimum']<=x['high']<=x['maximum'],'outfit A')
        check(x['minimum']<=x['highB']<=x['maximum'] and x['mdisk']>=x['edisk']>=x['full'],'outfit B')
        check(sum(n for w,h,n in d['dimensions'][x['hiA']])==x['textures'],'texture count')
    for (i,j),x in swaps.items():
        y=swaps[j,i]
        check(x['start']==looks[i]['high']==x['remove']+x['retain']and x['end']==looks[j]['high']==x['add']+x['retain'],'conservation')
        check(x['both']==x['start']+x['add']==y['both'] and x['add']==y['remove'],'reverse')
        check(x['minimum']<=x['add']<=x['maximum'] and x['minimum']<=x['addB']<=x['maximum'],'range')
        check(all(x[k]==y[k] for k in ('hiA','hiB','loA','loB')),'union shapes')
    def tagset(x):
        return {t.split('@')[0]for t in (x['tags']or '').split(' | ')if t}
    proof={}
    for mode,flag in [('basic','core'),('full','extended')]:
        cfg=d['summary']['fixtures']
        goals=cfg[mode+'Goals']
        answers=[s for s in d['fixtures'] if s[flag]]
        check(cfg[mode]==[a['ref']for a in answers],'test files')
        check(set(goals)<=set().union(*(tagset(a) for a in answers)),'uncovered feature')
        possible={g:{s['ref'] for s in d['fixtures']if g in tagset(s)}for g in goals}
        distinct=[]
        for g in sorted(goals,key=lambda label:len(possible[label])):
            if not any(possible[g]&possible[n]for n in distinct):distinct.append(g)
        check(len(distinct)==len(answers),'no proven bound')
        proof[mode]=distinct
    @lru_cache(None)
    def cost(idx,cap,method,levels):
        total=0
        for w,h,n in d['dimensions'][idx]:
            start=max(0,(max(w,h).bit_length()-1)-(cap.bit_length()-1))
            if max(w,h)>>start>cap:start+=1
            for j in range(start,max(w,h).bit_length()if levels else start+1):
                x,y=max(1,w>>j),max(1,h>>j)
                total+=n*(x*y*4 if method=='RGBA8'else ceil(x/4)*ceil(y/4)*16)
        return total
    groups=dict(all=list(looks.values()),set=list({x['group']:x for x in looks.values()}.values()),
                switch=list({(x['left'],x['right']):x for x in swaps.values()}.values()))
    check([len(q)for q in groups.values()]==[245,54,60],'distinct groups')
    for b in d['budgets']:
        k=('hi'if b['root']=='main'else 'lo')+b['choice']
        ordered=sorted(cost(x[k],b['cap'],b['format'],b['mip'])for x in groups[b['scope']])
        n=len(ordered)
        check([b[f]for f in ['n','min','p50','p95','max']]==[n,ordered[0],ordered[(n-1)//2],ordered[(95*n-1)//100],ordered[-1]],'budget model')
    print(json.dumps(dict(verified=counts,disjointConditions=proof),indent=1))
if __name__=='__main__':report()
