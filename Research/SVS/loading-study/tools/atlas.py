# /// script
# requires-python = ">=3.10"
# dependencies = ["UnityPy==1.25.4", "lz4==4.4.5", "msgpack==1.2.4"]
# ///
"""Rebuild structural load estimates using the installation and earlier analyses."""
import argparse
from collections import Counter, defaultdict
from pathlib import Path
import csv, json, sys, math, itertools, functools
import UnityPy
from metadata import inspect, ROOT, require

sys.path[:0]=[str(ROOT/'editor-study/tools'),str(ROOT/'engine-study/tools')]
import audit_catalog, card_validation
HERE=ROOT/'loading-study'
def read(path):
    return json.loads((ROOT/path).read_text('utf-8-sig'))
def save(path, data):
    path.write_text(json.dumps(data,ensure_ascii=False,indent=1,sort_keys=True)+'\n','utf8',newline='\n')
def table(path, rows, labels):
    with path.open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.writer(f)
        w.writerow(labels.values())
        for row in rows:
            w.writerow([row[k] for k in labels])
def pct(a):
    a=sorted(a)
    return dict(n=len(a),minimum=a[0],p50=a[math.ceil(.50*len(a))-1],
                p95=a[math.ceil(.95*len(a))-1],maximum=a[-1])
def close(graph, seeds):
    done=set()
    todo=list(seeds)
    while todo:
        k=todo.pop()
        if k in done:continue
        done.add(k)
        todo.extend(graph.get(k,()))
    return done

def registrations(ab):
    UnityPy.config.FALLBACK_UNITY_VERSION='2021.3.33f1'
    registry=defaultdict(list)
    declared=defaultdict(set)
    checks=[]
    for p in sorted(ab.iterdir()):
        if not p.is_file():continue
        require(p.resolve().is_relative_to(ab) and p.stat().st_size<2**22,'manifest path')
        heads=[o.read_typetree() for o in UnityPy.load(str(p)).objects if o.type.name=='AssetBundleManifest']
        require(len(heads)==1,'manifest count')
        names=dict(heads[0]['AssetBundleNames'])
        for key,info in heads[0]['AssetBundleInfos']:
            name=names[key]
            deps=sorted(names[t] for t in info['AssetBundleDependencies'])
            checks.append((p.name,key,name,deps))
            registry[name].append(p.name)
            declared[name].update(deps)
    earlier=read('architecture/data/manifest-index.json')
    require(sorted(checks)==sorted((r['manifest'],r['id'],r['path'],sorted(r['dependencies'])) for r in earlier),'manifest drift')
    return registry,declared

def packages(ab):
    expected=read('architecture/data/bundle-objects.json')
    inv=read('architecture/data/inventory.json')
    sizes={r['path'][7:]:r['bytes'] for r in inv['files'] if r['path'].startswith('abdata/')}
    require({p.relative_to(ab).as_posix()for p in ab.rglob('*.unity3d')}==set(expected),'installed package set')
    registry,declared=registrations(ab)
    all_edges={'manifest':declared,'external':defaultdict(set),'header':defaultdict(set),'preload':defaultdict(set)}
    kept,owners,external,preload,rows={},{},{},{},{}
    stats=Counter()
    for k,prior in sorted(expected.items()):
        file=(ab/k).resolve()
        require(file.is_relative_to(ab) and sizes[k]==file.stat().st_size,'file scope, length')
        char=k.startswith('chara/')
        q=inspect(file,char)
        if char:kept[k]=q
        h=q['header']
        require(q['counts']==prior['objects'],'object counts differ')
        for n in q['refs']:
            require(n not in owners,'ambiguous serialized file')
            owners[n]=k
        all_edges['header'][k].update(h['deps'])
        external[k]=[s for ext in q['refs'].values()for s in ext]
        src=q['refs'][h['node']]
        require(all(0<=i<=len(src) for i,j in h['preloads']),'invalid external id')
        preload[k]=[src[i-1]for i,j in h['preloads'] if i and j]
        if char:
            for node in q['textures'].values():require(node[4]==node[5]+node[8],'texture byte count')
            streams=sorted((v[-3],v[-2],v[-1])for v in q['textures'].values() if v[-1])
            for (n,a,b),(nn,c,d) in zip(streams,streams[1:]):
                require(n!=nn or a+b<=c,'overlapping streams')
            stats['textureStreams']+=len(streams)
            stats['textures']+=len(q['textures'])
            stats['charCompressed']+=int(bool(q['compressed']))
            stats['charPackages']+=1
            stats['charEntries']+=len(h['entries'])
        rows[k]=dict(path=k,registry=' | '.join(registry.get(k,[])),disk=sizes[k],
                     blocks=q['blocks'],packed=q['compressed'],nodes=len(q['refs']),objects=sum(q['counts'].values()),
                     containers=len(h['entries']),preloads=len(h['preloads']),scene=h['streamed'],inner=h['recorded'],
                     textures=q['counts']['Texture2D'],mesh=q['counts']['Mesh'])
        stats['packages']+=1
        stats['nodes']+=len(q['refs'])
        stats['objects']+=sum(q['counts'].values())
        stats['streamed']+=h['streamed']
        stats['compressed']+=int(bool(q['compressed']))
        stats['noRegistry']+=int(k not in registry)
        stats['nameMissing']+=int(not h['recorded'])
        stats['nameDifferent']+=int(bool(h['recorded']) and h['recorded']!=k)
    for label,refs in [('external',external),('preload',preload)]:
        for k,targets in refs.items():
            for n in targets:
                if n.startswith('archive:/'):
                    target=owners[n.split('/')[-1]]
                    if target!=k:all_edges[label][k].add(target)
                else:
                    require(n in ('library/unity default resources','resources/unity_builtin_extra'),'external source')
                    stats[label+'Builtins']+=1
    sets={t:{(s,d)for s,ds in g.items()for d in ds} for t,g in all_edges.items()}
    require(sets['header']==sets['preload']<=sets['external']<=sets['manifest'],'evidence subsets changed')
    edges=[]
    for s,d in sorted(sets['manifest']):
        row=dict(source=s,target=d,scene=rows[s]['scene'])
        for kind,graph in all_edges.items():row[kind]=int(d in graph.get(s,()))
        row['indirect']=int(not row['external'] and d in close(all_edges['external'],[s]))
        edges.append(row)
    for name,g in all_edges.items():
        stats[name+'Edges']=len(sets[name])
        stats[name+'Sources']=len({s for s,t in sets[name]})
        stats[name+'Char']=sum(s.startswith('chara/')for s,t in sets[name])
        for k,r in rows.items():
            reachable=close(g,[k])
            r[name]=len(g.get(k,()))
            r[name+'Closure']=len(reachable)
            r[name+'Bytes']=sum(sizes[x]for x in reachable)
            r[name+'Cycle']=int(any(k in close(g,[v])for v in g.get(k,())))
        stats[name+'CycleNodes']=sum(r[name+'Cycle']for r in rows.values())
    stats['indirect']=sum(e['indirect'] for e in edges)
    stats['overlapEdgesFromScenes']=sum(e['external'] and not e['preload'] and e['scene']for e in edges)
    return rows,edges,kept,owners,all_edges,stats


class Catalog:
    """Object keys exist only during this process. Outputs contain counts and links."""
    slots={37:34,36:35,5:6,3:4,49:48,51:50,113:114}
    def __init__(self,ab,kept,owners):
        self.idx=defaultdict(list)
        self.db=defaultdict(list)
        self.weights={}
        self.count=Counter()
        self.types={}
        self.owners=owners
        self.tex={}
        self.dim={}
        self.unresolved=set()
        self.missing_windows=set()
        for path,q in kept.items():
            h=q['header']
            node=h['node']
            for cab,objects in q['objects'].items():
                for oid,(tag,size)in objects.items():
                    key=(cab,oid)
                    self.weights[key]=size+q['textures'].get(key,(0,))[-1]
                    self.types[key]=tag
                    if key in q['textures']:
                        self.tex[key]=q['textures'][key][4]
                        self.dim[key]=q['textures'][key][:2]
            refs=q['refs'][node]
            for fid,oid in h['preloads']:
                if not fid and oid and oid not in q['objects'][node]:
                    self.unresolved.add((node,oid))
                    self.count['preloadGaps']+=1
                if fid and refs[fid-1].startswith('archive:/'):
                    other=refs[fid-1].split('/')[-1]
                    require(oid in kept[owners[other]]['objects'][other],'unresolved foreign preload')
                    self.count['resolvedForeign']+=1
            for name,start,n,i,j in h['entries']:
                require(i==0 and j in q['objects'][node],'missing asset root')
                tag=q['objects'][node][j][0]
                if tag not in ('GameObject','Texture2D'):continue
                group=set()
                for fid,oid in h['preloads'][start:start+n]:
                    if not oid:continue
                    target=node
                    if fid:
                        name2=refs[fid-1]
                        if not name2.startswith('archive:/'):continue
                        target=name2.split('/')[-1]
                    if (target,oid) in self.unresolved:
                        self.missing_windows.add((path,Path(name).stem.lower(),tag))
                        continue
                    require(oid in kept[owners[target]]['objects'][target],'bad external path id')
                    group.add((target,oid))
                require((node,j) in group,'preload missing root')
                self.idx[path,Path(name).stem.lower(),tag].append(group)
        self.count['distinctGaps']=len(self.unresolved)
        for p in sorted((ab/'list/characustom').glob('*.unity3d')):
            require(p.resolve().is_relative_to(ab),'catalog scope')
            for o in UnityPy.load(str(p)).objects:
                if o.type.name!='TextAsset':continue
                cat,group,data=audit_catalog.parse(o.read().m_Script.encode('utf8','surrogateescape'))
                if not 101<=cat<=130:continue
                for i,r in data.items():
                    self.db[cat,i].append(self.measure(p.stem,cat,i,r))
        self.rows=[]
        for k,variants in sorted(self.db.items()):
            variants.sort(key=lambda x:x['row']['table'])
            require(len(variants)<=2,'more than two variants')
            for index,v in enumerate(variants):
                row=v['row']
                row['choice']=('AB'[index] if len(variants)>1 else '—')
                row['key']='%d/%d'%k
                self.rows.append(row)

    def size(self,keys):
        return sum(self.weights[k]for k in keys)

    def measure(self,table,c,i,fields):
        path,root=fields[31].lower(),fields[32].lower()
        placeholder=root=='p_dummy'
        def roots(p,n,kind):
            require((p,n,kind) not in self.missing_windows,'unresolved references in selected item')
            keys=self.idx[p,n,kind]
            require(keys,'unresolved asset '+p+' '+n)
            return keys
        hi=roots(path,root,'GameObject')
        low=roots(path,root+'_low','GameObject') if not placeholder else []
        tex=set()
        info={path}
        for j,a in self.slots.items():
            if fields.get(j,'').lower().endswith('.unity3d'):
                t=fields[j].lower()
                keys=roots(t,fields[a].lower(),'Texture2D')
                require(len(keys)==1 and len(keys[0])==1,'texture cannot be resolved')
                tex.update(keys[0])
                info.add(t)
                self.count['texFields']+=1
        self.count['textureUsages']+=len(tex)
        self.count['textureRows']+=int(bool(tex))
        self.count['dummyRows']+=int(placeholder)
        self.count['zeroActualKeys']+=int(i==0 and not placeholder)
        self.count['catalogRows']+=1
        row=dict(category=c,id=i,table=table,manifest=fields[33],bundle=path,
                 placeholder=int(placeholder),matches=len(hi),lowMatches=len(low),textureCount=len(tex))
        item=dict(row=row,bundles=info,main=set(),high=set(),low=set(),tex=tex)
        if not placeholder and len(hi)==len(low)==1:
            main=hi[0]
            self.count['pairedRows']+=1
            self.count['missingTextureRows']+=int(bool(tex-main))
            self.count['extraTextures']+=len(tex-main)
            self.count['missingTextureBytes']+=self.size(tex-main)
            self.count['missingLowRows']+=int(bool(tex-low[0]))
            item.update(main=main,high=main|tex,low=low[0]|tex)
            self.count['lowSmaller']+=int(self.size(item['low'])<self.size(item['high']))
            self.count['lowLarger']+=int(self.size(item['low'])>self.size(item['high']))
            self.count['lowSameTextures']+=int((item['low']&self.tex.keys())==(item['high']&self.tex.keys()))
            row.update(objects=len(main),mainBytes=self.size(main),extra=len(tex-main),extraBytes=self.size(tex-main),
                       highBytes=self.size(item['high']),lowBytes=self.size(item['low']),
                       fullTextureBytes=sum(self.tex.get(x,0) for x in item['high']))
        else:
            self.count['multiName']+=int(not placeholder)
            row.update(objects=None,mainBytes=None,extra=None,extraBytes=None,highBytes=None,lowBytes=None,fullTextureBytes=None)
        return item


def samples(ab,db):
    codes=[]
    hits=Counter()
    totals=Counter()
    unique={}
    persons=[]
    fixtures={}
    existing=read('engine-study/data/catalog.json')['pairs']
    divergent={(t['category'],t['id'])for t in existing if not t['same']['vertexBuffers'] and t['slots']>0}
    for cat,prefix in [('chara','C'),('coordinate','O')]:
        for idx,f in enumerate(sorted(ab.parent.glob('DefaultData/[0-3]/'+cat+'/female/*.png')),1):
            require(f.resolve().is_relative_to((ab.parent/'DefaultData').resolve()) and f.stat().st_size<=8*1024**2,'sample scope')
            v=card_validation.parse(f.read_bytes())
            require(len(v['sets'])==(3 if cat=='chara' else 1),'sample type')
            cid=prefix+'%03d'%idx
            group=[]
            tags=defaultdict(set)
            if cat=='chara':
                tags['face'+str(len(v['fragments'][0][3]['shapeValueFace']))].add('base')
            for no,coord in enumerate(v['sets'],1):
                slots=[]
                if any(t['infoTable']for t in coord[0]['coverInfos']):tags['cover-'+prefix].add(str(no))
                if any(not t['fkInfo']['use'] and t['fkInfo']['bones'] for t in coord[1]['parts']):tags['fk-off'].add(str(no))
                for ix,base in ((0,105),(1,None),(3,101)):
                    for j,t in enumerate(coord[ix]['parts']):
                        pair=(base+j if base else t['type'],t['id'])
                        values=db[pair]
                        require(values and all(q['row']['matches']==1 for q in values),'unresolved sample key')
                        hits[pair]+=1
                        totals['slots']+=1
                        totals['multiSlots']+=int(len(values)>1)
                        if values[0]['row']['placeholder']:
                            totals['placeholderSlots']+=1
                        else:
                            slots.append(pair)
                            if not pair[1]:totals['zeroActualSlots']+=1
                            key='%d/%d'%pair
                            if not pair[1]:tags['zero-'+key].add(str(no))
                            if len(values)>1:tags[('diff-' if pair in divergent else 'dup-')+key].add(str(no))
                            if any(s['row']['lowBytes']>s['row']['highBytes']for s in values):tags['low-'+key].add(str(no))
                raw=card_validation.msgpack.packb(coord,use_single_float=True)
                sid=unique.setdefault(raw,'S%02d'%(len(unique)+1))
                entry=dict(code=cid,number=no,setId=sid,items=tuple(slots))
                group.append(entry)
                codes.append(entry)
            if len(group)==3:persons.append(group)
            fixtures[cid]=dict(path=f.relative_to(ab.parent).as_posix(),tags=tags)
    for pair,items in db.items():
        for item in items:item['row']['hits']=hits[pair]
    totals.update(dict(uniqueOutfits=len(unique),outfits=len(codes),people=len(persons),
                       distinctKeys=len(hits),usedConflicts=sum(len(db[k])>1 for k in hits)))
    require((len(codes),len(unique),totals['slots'],totals['multiSlots'])==(245,54,7840,114),'sample set')
    return codes,persons,totals,fixtures


def cover(fixtures,changes):
    for row in changes:
        if row['alwaysNoNewBundle'] and row['alwaysNew']:
            card,before=row['src'].split('-')
            fixtures[card]['tags']['object-change'].add(before+'>'+row['dest'].split('-')[1])
    all_tags=sorted(set().union(*(r['tags']for r in fixtures.values())))
    core=[s for s in all_tags if not s.startswith(('dup-','low-'))]
    def smallest(tags):
        # An exact small set cover. Order affects only the tie-breaker.
        masks={k:sum(1<<j for j,t in enumerate(tags)if t in v['tags']) for k,v in fixtures.items()}
        unique={}
        for k,mask in masks.items():
            if mask:unique.setdefault(mask,k)
        coverers=[[m for m in unique if m>>i&1]for i in range(len(tags))]
        @functools.lru_cache(maxsize=None)
        def choose(todo):
            if not todo:return ()
            branch=min((c for i,c in enumerate(coverers)if todo>>i&1),key=len)
            candidates=(tuple(sorted((unique[m],)+choose(todo&~m)))for m in branch)
            return min(candidates,key=lambda x:(len(x),x))
        picked=choose((1<<len(tags))-1)
        require(set(tags)<=set().union(*(fixtures[k]['tags']for k in picked)),'fixture coverage')
        return picked
    basic=smallest(core)
    full=smallest(all_tags)
    lines=[]
    for k,r in fixtures.items():
        lines.append(dict(ref=k,path=r['path'],basic=int(k in basic),full=int(k in full),
                          targets=' | '.join(t+'@'+','.join(sorted(where))for t,where in sorted(r['tags'].items()))))
    return lines,dict(basic=list(basic),full=list(full),basicGoals=core,fullGoals=all_tags)


def compare_sets(cat,records,persons,rows,graphs):
    hist={}
    def capture(keys):
        dims=Counter(cat.dim[k]for k in keys if k in cat.dim)
        sig=tuple(sorted((w,h,num) for (w,h),num in dims.items()))
        return hist.setdefault(sig,len(hist))
    def variants(*entries):
        keys=sorted({k for entry in entries for k in entry['items'] if len(cat.db[k])>1})
        for indices in itertools.product(range(2),repeat=len(keys)):
            yield dict(zip(keys,indices))
    disk=lambda keys:sum(rows[k]['disk'] for k in keys)
    @functools.lru_cache(maxsize=None)
    def group(items):
        comps=[cat.db[k][i]for k,i in items]
        sets={scope:frozenset().union(*(q[scope]for q in comps)) for scope in ('bundles','main','high','low')}
        bundles,high,low,main=(sets[x]for x in ('bundles','high','low','main'))
        active={cat.owners[cab]for cab,j in high}
        manifest=close(graphs['manifest'],bundles)
        external=close(graphs['external'],bundles)
        require(active<=external<=manifest,'outfit dependencies')
        measured=dict(high=cat.size(high),low=cat.size(low),extra=cat.size(high-main),
                      main=cat.size(main),perSlot=sum(cat.size(c['high'])for c in comps),
                      textures=sum(cat.tex.get(k,0)for k in high),numTextures=sum(k in cat.tex for k in high),
                      hiId=capture(high),loId=capture(low),
                      mesh=sum(cat.weights[k]for k in high if cat.types[k]=='Mesh'),
                      distinct=len(high),bundles=len(bundles),active=len(active),activeDisk=disk(active),
                      externalDisk=disk(external),manifestDisk=disk(manifest))
        return sets,measured
    def run(entry,decision):
        return group(tuple(sorted((k,decision.get(k,0))for k in entry['items'])))
    def name(entry):
        return entry['code']+'-'+str(entry['number'])
    results=[]
    unique={}
    for r in records:
        measures=[run(r,d)[1]for d in variants(r)]
        a=measures[0]
        b=measures[-1]
        summary=dict(ref=name(r),sample=r['setId'],slots=len(r['items']),choices=len(measures),
                     **a,minimum=min(x['high']for x in measures),maximum=max(x['high']for x in measures),
                     lowMin=min(x['low']for x in measures),lowMax=max(x['low']for x in measures),
                     highB=b['high'],lowB=b['low'],hiIdB=b['hiId'],loIdB=b['loId'],repeated=a['perSlot']-a['high'])
        results.append(summary)
        unique.setdefault(r['setId'],summary)
    changes=[]
    def switch(a,b,decision):
        x,m=run(a,decision)
        y,n=run(b,decision)
        added=y['high']-x['high']
        plus=cat.size(added)
        return dict(sourceBytes=m['high'],destBytes=n['high'],retain=n['high']-plus,add=plus,
                    remove=m['high']-n['high']+plus,peak=m['high']+plus,addObjects=len(added),
                    hiId=capture(x['high']|y['high']),loId=capture(x['low']|y['low']),
                    sameBundles=int(x['bundles']==y['bundles']),newBundles=len(y['bundles']-x['bundles']),
                    lowAdd=cat.size(y['low']-x['low']))
    for person in persons:
        for a,b in itertools.permutations(person,2):
            values=[switch(a,b,decision) for decision in variants(a,b)]
            p=values[0]
            changes.append(dict(src=name(a),dest=name(b),before=a['setId'],after=b['setId'],**p,
                                choices=len(values),minimum=min(x['add']for x in values),
                                maximum=max(x['add']for x in values),addB=values[-1]['add'],
                                hiIdB=values[-1]['hiId'],loIdB=values[-1]['loId'],
                                alwaysNew=int(all(x['add']for x in values)),
                                alwaysNoNewBundle=int(not any(x['newBundles']for x in values))))
    def profile(data,fields):
        return {f:pct([item[f]for item in data]) for f in fields.split()}
    def section(data):
        return dict(stats=profile(data,'high low highB lowB minimum maximum main extra textures numTextures mesh bundles active activeDisk externalDisk manifestDisk repeated distinct'),
                    extra=sum(s['extra']>0 for s in data),ambiguous=sum(s['choices']>1 for s in data),
                    changed=sum(s['maximum']!=s['minimum'] for s in data),lowSmaller=sum(s['low']<s['high'] for s in data),
                    textureShare=sum(s['textures']for s in data)/sum(s['high']for s in data),
                    maxCaseDiff=max(s['maximum']-s['minimum']for s in data))
    unique_swaps=list({(r['before'],r['after']):r for r in changes}.values())
    def transitions(data):
        return dict(stats=profile(data,'sourceBytes destBytes add remove retain peak lowAdd minimum maximum addB'),
                    sharedFraction=sum(s['retain']for s in data)/sum(s['destBytes']for s in data),
                    noNewBundle=sum(not s['newBundles'] for s in data),
                    noNewBundleButAdded=sum(not s['newBundles'] and s['add']>0 for s in data),
                    robustNoNewBundleButAdded=sum(s['alwaysNoNewBundle'] and s['alwaysNew'] for s in data),
                    sameBundlesButAdded=sum(s['sameBundles'] and s['add']>0 for s in data),
                    changed=sum(s['maximum']!=s['minimum']for s in data),
                    scopeChecks=sum(s['choices']for s in data))
    return results,changes,list(hist),dict(sets=section(results),uniqueSets=section(list(unique.values())),
                                     transitions=transitions(changes),uniqueTransitions=transitions(unique_swaps))


def gpu(hist,cap,block=False,mips=True):
    total=0
    for w,h,n in hist:
        while max(w,h)>cap:w,h=max(1,w//2),max(1,h//2)
        while True:
            total+=n*(16*((w+3)//4)*((h+3)//4) if block else 4*w*h)
            if not mips or max(w,h)==1:break
            w,h=max(1,w//2),max(1,h//2)
    return total

def budgets(looks,swaps,hist):
    result=[]
    for group,data in [('all',looks),('set',list({s['sample']:s for s in looks}.values())),
                       ('switch',list({(p['before'],p['after']):p for p in swaps}.values()))]:
        for cap,block,mips,key in itertools.product((4096,2048,1024,512),(False,True),(False,True),('hiId','loId','hiIdB','loIdB')):
            values=[gpu(hist[d[key]],cap,block,mips)for d in data]
            result.append(dict(group=group,cap=cap,format='4x4/16B' if block else 'RGBA8',mip=int(mips),
                               root='low' if key.startswith('lo')else 'main',choice='B' if key.endswith('B')else 'A',**pct(values)))
    return result


def cross_check(ab,kept):
    """Validate the manual reader against UnityPy's type tree, only metadata."""
    import gc
    cases=[]
    for name in ('ao_face_000_00','ao_head_000_00','bo_hair_b_013_00','body/body_00','co_top_000_02',
                 'co_top_013_00','head/head_00','head/head_01','mt_hairgloss_000_00','mt_ramp_000_00'):
        path='chara/'+name+'.unity3d'
        def check_one():
            meta=kept[path]
            h=meta['header']
            nd=h['node']
            src=UnityPy.load(str(ab/path))
            objs={o.path_id:o for o in src.objects}
            require({k:(o.type.name,o.byte_size) for k,o in objs.items()}==meta['objects'][nd],'UnityPy objects')
            doc=next(o.read_typetree() for o in objs.values() if o.type.name=='AssetBundle')
            refs=[(q['m_FileID'],q['m_PathID']) for q in doc['m_PreloadTable']]
            require(refs==h['preloads'] and doc['m_Dependencies']==h['deps'],'UnityPy preload or dependencies')
            entries=[(name,d['preloadIndex'],d['preloadSize'],d['asset']['m_FileID'],d['asset']['m_PathID'])
                     for name,d in doc['m_Container']]
            require(entries==h['entries'],'UnityPy container')
            missing=[(index,oid)for index,(fid,oid)in enumerate(refs)if not fid and oid and oid not in objs]
            count=0
            for oid,o in objs.items():
                if o.type.name!='Texture2D':continue
                tex=o.read_typetree()
                stream=tex['m_StreamData']
                value=(tex['m_Width'],tex['m_Height'],tex['m_TextureFormat'],tex['m_MipCount'],tex['m_CompleteImageSize'],
                       len(tex['image data']),stream['path'].lower().split('/')[-1],stream['offset'],stream['size'])
                require(value==meta['textures'][nd,oid],'UnityPy texture metadata')
                count+=1
            gap_windows={s for s,start,n,_,_ in entries if any(start<=pos<start+n for pos,oid in missing)}
            ambiguous=[(s,oid) for s,_,_,f,oid in entries if Path(s).stem=='p_acs_ear_earringheart01' and objs[oid].type.name=='GameObject']
            if name=='ao_face_000_00':
                require(len(set(s for s,i in ambiguous))==2 and len({objs[i].read().m_Name for s,i in ambiguous})==1,'same name check')
            return dict(path=path,objects=len(objs),textures=count,entries=len(entries),preloads=len(refs),
                        gaps=len(missing),gapWindows=len(gap_windows),femaleBodyGap=int(any(Path(k).stem=='p_cf_sv_body_00' for k in gap_windows)),
                        sameNameCandidates=len(ambiguous))
        cases.append(check_one())
        gc.collect()
    return cases

def run(game,out):
    ab=(game/'abdata').resolve()
    require(ab.is_relative_to(game) and not out.is_relative_to(game),'unsafe path')
    pkgs,edges,kept,owners,graphs,stats=packages(ab)
    check=cross_check(ab,kept)
    cat=Catalog(ab,kept,owners)
    samples_all,people,counts,candidates=samples(ab,cat.db)
    looks,swaps,hist,metrics=compare_sets(cat,samples_all,people,pkgs,graphs)
    selection,groups=cover(candidates,swaps)
    limits=budgets(looks,swaps,hist)
    data=dict(graph=stats,catalog=cat.count,samples=counts,fixtures=groups,**metrics)
    out.mkdir(exist_ok=True,parents=True)
    save(out/'summary.json',data)
    save(out/'cross-check.json',check)
    save(out/'dimensions.json',hist)
    table(out/'fixtures.csv',selection,dict(ref='样本',path='原厂相对路径',basic='基础集',full='扩展集',targets='特征与搭配序号'))
    table(out/'packages.csv',pkgs.values(),dict(path='包路径',registry='清单来源',disk='文件字节',blocks='数据块',packed='压缩块',nodes='序列化文件',
        objects='对象',containers='容器项',preloads='预加载项',scene='流式场景',inner='包内名称',textures='纹理',mesh='网格',
        manifest='清单出边',external='外部表出边',header='包内声明出边',preload='预加载出边',
        manifestClosure='清单闭包数含自身',externalClosure='外部表闭包数含自身',manifestBytes='清单闭包磁盘字节',
        externalBytes='外部表闭包磁盘字节',manifestCycle='清单成环',externalCycle='外部表成环'))
    table(out/'edges.csv',edges,dict(source='发起包',target='目标包',scene='源为流式场景',manifest='根清单',
        external='序列化外部表',header='包内声明',preload='预加载表',indirect='外部表仅间接可达'))
    table(out/'items.csv',cat.rows,dict(category='分类',id='条目',choice='候选',table='来源表',manifest='目录清单标记',bundle='主包',
        placeholder='占位',matches='普通根数量',lowMatches='low根数量',textureCount='目录关联纹理数',hits='原始键命中槽数',
        objects='普通根预加载对象',mainBytes='普通根预加载字节',extra='目录新增纹理数',extraBytes='目录新增对象及流字节',
        highBytes='普通合计字节',lowBytes='low合计字节',fullTextureBytes='普通图像字节'))
    table(out/'outfits.csv',looks,dict(ref='样本',sample='去重组',slots='非占位槽数',choices='枚举方案数',bundles='直接包数A',
        active='对象所在包数A',manifestDisk='清单闭包包长和A',externalDisk='外部表闭包包长和A',activeDisk='对象所在包长和A',
        main='普通根预加载A',extra='目录新增A',high='普通合计A',highB='普通合计B',minimum='普通最小',maximum='普通最大',
        low='low合计A',lowB='low合计B',lowMin='low最小',lowMax='low最大',distinct='普通对象数A',numTextures='纹理数A',
        textures='图像字节A',mesh='网格对象字节A',repeated='逐槽累加重复字节A',hiId='普通尺寸表A',hiIdB='普通尺寸表B',loId='low尺寸表A',loIdB='low尺寸表B'))
    table(out/'switches.csv',swaps,dict(src='初始',dest='切换后',before='初始去重组',after='目标去重组',choices='枚举方案数',
        sourceBytes='初始字节A',destBytes='目标字节A',retain='共用A',add='新增A',remove='退出A',peak='并集A',
        addObjects='新增对象数A',newBundles='新增直接包数A',alwaysNew='每种方案均新增对象',alwaysNoNewBundle='每种方案均无新增直接包',
        minimum='新增最小',maximum='新增最大',addB='新增B',lowAdd='low新增A',hiId='并集普通尺寸表A',hiIdB='并集普通尺寸表B',
        loId='并集low尺寸表A',loIdB='并集low尺寸表B'))
    table(out/'budgets.csv',limits,dict(group='范围',root='根',choice='选表',cap='长边上限',format='格式',mip='完整多级',
        n='记录数',minimum='最小字节',p50='P50字节',p95='P95字节',maximum='最大字节'))
    print('PASS',len(pkgs),'packages,',len(edges),'edges,',len(cat.rows),'item records,',len(looks),'outfits,',len(swaps),'switches')

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('game',type=Path,nargs='?',default=Path('E:/ILLGAMES/SamabakeScramble'))
    p.add_argument('--out',type=Path,default=HERE/'data')
    opts=p.parse_args()
    run(opts.game.resolve(strict=True),opts.out.resolve())
