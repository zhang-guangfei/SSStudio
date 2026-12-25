# /// script
# requires-python = ">=3.10"
# dependencies = ["UnityPy==1.25.4"]
# ///
"""只做蒙皮关系计数，不保存顶点、权重、坐标、矩阵或层级树。"""
import argparse,hashlib,csv,json,math,struct
from pathlib import Path
from collections import Counter,defaultdict
from itertools import combinations
import UnityPy
from UnityPy.helpers.MeshHelper import MeshHandler
BASE=Path(__file__).resolve().parents[1]
EPS=1e-6
def check(ok,why):
    if not ok:raise ValueError(why)
def read(name,where=BASE/'data'):
    return json.loads((where/(name+'.json')).read_text('utf8'))
def weights(mesh,bones):
    data=mesh.m_VertexData
    size=data.m_VertexCount
    ch=data.m_Channels
    W,I=ch[12],ch[13]
    if I.dimension==1 and not W.dimension:
        stream=MeshHandler(mesh).get_streams(ch,size)[I.stream]
        check((I.format,I.offset,stream.stride,stream.channelMask)==(10,0,4,8192),'one-index stream')
        block=data.m_DataSize
        check(len(block)==stream.offset+size*4,'one-index bytes')
        slots=[set() for _ in bones]
        for k in range(size):
            j=struct.unpack_from('<I',block,stream.offset+4*k)[0]
            check(j<len(bones),'single index')
            slots[j].add(k)
        return slots,{1:size}
    check(W.stream==I.stream and (W.dimension,I.dimension)==(4,4) and W.format==0 and I.format in (10,11),'skin format')
    stream=MeshHandler(mesh).get_streams(ch,size)[W.stream]
    check((W.offset,I.offset,stream.stride)==(0,16,32) and stream.channelMask==12288,'separate skin stream')
    check(len(data.m_DataSize)==stream.offset+size*stream.stride,'length')
    fmt=struct.Struct('<4f4'+('I' if I.format==10 else 'i'))
    supported=[set() for _ in bones]
    hist=Counter()
    for k in range(size):
        row=fmt.unpack_from(data.m_DataSize,stream.offset+k*stream.stride)
        check(all(math.isfinite(w) and w>=0 for w in row[:4]) and abs(sum(row[:4])-1)<1e-4,'weight normalization')
        active=set()
        for value,j in zip(row[:4],row[4:]):
            if value<=EPS:continue
            check(0<=j<len(bones),'bone index')
            supported[j].add(k)
            active.add(j)
        hist[len(active)]+=1
        check(active,'unassigned vertex')
    return supported,dict(sorted(hist.items()))
def relation(objects,kind):
    gos={o.path_id:o.read().m_Name for o in objects if o.type.name=='GameObject'}
    tr={o.path_id:o.read() for o in objects if o.type.name=='Transform'}
    parents={k:t.m_Father.path_id for k,t in tr.items()}
    names={k:gos[t.m_GameObject.path_id]for k,t in tr.items()}
    reverse={t.m_GameObject.path_id:k for k,t in tr.items()}
    def above(index):
        sequence=[]
        while index:
            check(index not in sequence,'cycle')
            sequence.append(index)
            index=parents[index]
        return sequence
    grouped=defaultdict(list)
    for k,v in names.items():grouped[names[above(k)[-1]]].append(v)
    for obj in objects:
        if obj.type.name!='SkinnedMeshRenderer':continue
        sm=obj.read()
        gid=sm.m_GameObject.path_id
        if kind=='body' and gos[gid]!='o_body':continue
        top=above(reverse[gid])[-1]
        root=names[top]
        if not root.startswith('p_cf_'):continue
        mesh=sm.m_Mesh.read()
        bones=[b.path_id for b in sm.m_Bones]
        check(len(set(bones))==len(bones)==len(mesh.m_BindPose),'skin ids')
        check(all(b.file_id==0 and above(b.path_id)[-1]==top for b in sm.m_Bones),'local refs')
        supports,hist=weights(mesh,bones)
        direct=defaultdict(set)
        inherited=defaultdict(set)
        for k,v in zip(bones,supports):
            direct[names[k]].update(v)
            for idx in above(k):
                inherited[names[idx]].update(v)
        yield root,Counter(grouped[root]),direct,inherited,dict(mesh=mesh.m_Name,vertices=mesh.m_VertexData.m_VertexCount,
                    renderer=gos[gid],supportMode='singleIndex' if not mesh.m_VertexData.m_Channels[12].dimension else 'weights',
                    boneSlots=len(bones),positiveSlots=sum(bool(v)for v in supports),vertexInfluences=hist)
def run(game,out):
    inputs,flow=read('inputs'),read('flow',out)
    candidates=defaultdict(set)
    for p in flow['params']:
        if p['domain']=='body' and p['id']>=0:
            candidates['body',p['id']].update(flow['targets'][str(t)]['name']for t in p['nonFlatTargets'])
    for m in inputs['mappings']:
        if m['domain']=='face' and set(m['axes'])-set(m['flat']):
            candidates['face',m['index']].add(m['node'])
    allnames={'face':set(x['name']for x in flow['head']['names']),'body':set(x['name']for x in flow['targets'].values())}
    official={t['name']:t for t in inputs['targets']}
    params={(p['domain'],p['id']):dict(domain=p['domain'],id=p['id'],label=p['label'],name=p['name'],meshes={})for p in flow['params']if p['id']>=0}
    targets={n:{}for n in sorted(set.union(*allnames.values()))}
    meta={}
    auxiliary={}
    supports={}
    for kind,filename in [('body','body/body_00'),('face','head/head_00'),('face','head/head_01')]:
        path='abdata/chara/'+filename+'.unity3d'
        check(hashlib.sha256((game/path).read_bytes()).hexdigest()==inputs['hashes'][path],'different build')
        group={}
        key=filename.split('/')[-1]
        if kind=='face':auxiliary[key]={}
        for root,freq,direct,inherited,spec in relation(list(UnityPy.load(str(game/path)).objects),kind):
            check(all(freq[n]<=1 for n in targets),'ambiguous names')
            def support(names,src):return set().union(*(src.get(n,set()) for n in names))
            if kind=='face' and spec['renderer']!='cf_O_face':
                if root.endswith('_low'):continue
                check(spec['renderer'] not in auxiliary[key],'duplicate renderer')
                rows={}
                for idx,rec in params.items():
                    amount=len(support(candidates[idx],inherited))
                    if amount:
                        rows[rec['domain']+str(rec['id'])]=dict(direct=len(support(candidates[idx],direct)),any=amount)
                auxiliary[key][spec['renderer']]=dict(**spec,params=rows)
                continue
            for n in targets:
                if n in official:
                    check((root in official[n]['direct'])==(n in direct),'direct cross-check')
                    check((root in official[n]['parents'])==(n in inherited and n not in direct),'parent cross-check')
            group[root]=(freq,direct,inherited,spec)
        check(len(group)==2,'standard/low')
        root=next(k for k in group if not k.endswith('_low'))
        freq,direct,inherited,spec=group[root]
        low=group[root+'_low']
        agree=low[3]==spec and all((low[1].get(n),low[2].get(n))==(direct.get(n),inherited.get(n))for n in targets)
        info=dict(root=root,lowSupportSetsAgree=agree,**spec)
        meta[key]=info
        groupmetrics={}
        for area,ns in allnames.items():
            groupmetrics[area]=dict(found=sum(freq[n]>0 for n in ns),directSlots=sum(n in direct for n in ns),
                directWithSupport=sum(bool(direct.get(n)) for n in ns),anyWithSupport=sum(bool(inherited.get(n))for n in ns),
                directUnion=len(support(ns,direct)),ancestorUnion=len(support(ns,inherited)))
        info['nodes']=groupmetrics
        for n,rec in targets.items():
            if freq[n]:
                rec[key]=dict(direct=len(direct.get(n,())),any=len(inherited.get(n,())),bound=n in direct,parent=n in inherited and n not in direct)
        for i,p in params.items():
            selected=candidates[i]
            d=support(selected,direct)
            full=support(selected,inherited)
            check(d<=full,'subset')
            supports[key,i]=full
            p['meshes'][key]=dict(direct=len(d),any=len(full),viaParentsOnly=len(full-d))
        for area in allnames:
            rows=[i for i in params if i[0]==area]
            q=info['nodes'][area]
            q.update(paramsDirect=sum(bool(params[i]['meshes'][key]['direct'])for i in rows),
                paramsAny=sum(bool(supports[key,i])for i in rows),
                paramsExpand=sum(bool(params[i]['meshes'][key]['viaParentsOnly'])for i in rows),
                missingIDs=sorted([i[1] for i in rows if not supports[key,i]]))
            if kind=='face':
                q['remainingWithAux']=[num for num in q['missingIDs'] if not any(area+str(num) in x['params'] for x in auxiliary[key].values())]
    name2id={x['name']:x['id'] for x in flow['targets'].values()}
    pairs=[]
    for a,b in combinations([i for i in params if i[0]=='body'],2):
        names=candidates[a]&candidates[b]
        v=supports['body_00',a]&supports['body_00',b]
        if names or v:
            pairs.append(dict(a=a[1],b=b[1],commonTargets=sorted(name2id[n] for n in names),commonVertices=len(v)))
    summary=dict(weightThreshold=EPS,meshes=meta,bodyPairs=dict(total=780,withCommonTarget=sum(bool(x['commonTargets'])for x in pairs),
        withBodyOverlap=sum(x['commonVertices']>0 for x in pairs),
        overlapWithoutCommonTarget=sum(x['commonVertices']>0 and not x['commonTargets'] for x in pairs)))
    data=dict(summary=summary,params=list(params.values()),nodes=targets,pairs=pairs,auxiliary=auxiliary)
    (out/'reach.json').write_text(json.dumps(data,ensure_ascii=False,indent=1)+'\n','utf8')
    with (out/'reach.csv').open('w',encoding='utf-8-sig',newline='') as fp:
        w=csv.writer(fp)
        w.writerow(['区域','ID','名称','枚举']+[s+' '+k for s in meta for k in ('直接','仅经祖先新增','合并去重')])
        for p in params.values():
            w.writerow([p[k] for k in ('domain','id','label','name')]+[p['meshes'][s][k]for s in meta for k in ('direct','viaParentsOnly','any')])
    with (out/'overlap.csv').open('w',encoding='utf-8-sig',newline='') as fp:
        w=csv.writer(fp)
        w.writerow(['身体 ID A','身体 ID B','共同目标数','共同目标 ID','身体网格候选交集顶点数'])
        lookup={(r['a'],r['b']):r for r in pairs}
        for a,b in combinations(range(40),2):
            r=lookup.get((a,b),dict(commonTargets=[],commonVertices=0))
            w.writerow([a,b,len(r['commonTargets']),' '.join(map(str,r['commonTargets'])),r['commonVertices']])
    with (out/'auxiliary.csv').open('w',encoding='utf-8-sig',newline='') as fp:
        w=csv.writer(fp)
        w.writerow(['模型','附属网格','通道类型','总顶点数','有路径的参数键','直接','含祖先去重'])
        for part,items in sorted(auxiliary.items()):
            for model,spec in sorted(items.items()):
                for k,counts in spec['params'].items():
                    w.writerow([part,model,spec['supportMode'],spec['vertices'],k,counts['direct'],counts['any']])
    print(json.dumps(summary,indent=1))
if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('game',nargs='?',type=Path,default=Path(r'E:\ILLGAMES\SamabakeScramble'))
    parser.add_argument('--out',type=Path,default=BASE/'data')
    args=parser.parse_args()
    check(not args.out.resolve().is_relative_to(args.game.resolve()),'write outside installation')
    args.out.mkdir(parents=True,exist_ok=True)
    run(args.game,args.out)
