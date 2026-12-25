# /// script
# requires-python = ">=3.10"
# dependencies = ["UnityPy==1.25.4","msgpack==1.2.4"]
# ///
"""按此前清单比对同号物品的两个本地候选。只写相等性、计数和目录名，不保存素材或对象树。"""
import argparse,csv,hashlib,json,gc
from pathlib import Path
from collections import Counter,defaultdict
import UnityPy
import card_validation, msgpack
BASE=Path(__file__).resolve().parents[1]
def check(ok,why):
    if not ok:raise ValueError(why)
def save(p,data):p.write_text(json.dumps(data,indent=1,ensure_ascii=False)+'\n','utf8')
def read(p):return json.loads(p.read_text('utf-8-sig'))
def baseline():
    path=BASE/'data'/'catalog-inputs.json'
    if path.exists():return read(path)
    conflicts=read(BASE.parent/'editor-study/data/outfit.json')['conflicts']
    hashes={s['path'].lower():s['sha256'] for s in read(BASE.parent/'architecture/data/inventory.json')['files']}
    data=[v for v in conflicts if all(q['rootMatch']for q in v['sources'])]
    targets={'abdata/'+s['bundle'].lower() for v in data for s in v['sources']}
    targets|={p for p in hashes if p.startswith('abdata/list/characustom/') and p.endswith('.unity3d')}
    memo=dict(pairs=data,hashes={k:hashes[k]for k in sorted(targets)})
    save(path,memo)
    return memo
def digest(buf):return hashlib.sha256(buf).digest()
def file_sha(p):
    h=hashlib.sha256()
    with p.open('rb')as f:
        for chunk in iter(lambda:f.read(2**20),b''):h.update(chunk)
    return h.hexdigest()

def compare_file(p,roots):
    objects={o.path_id:o for o in UnityPy.load(str(p)).objects}
    gameobjects={n:o.read()for n,o in objects.items()if o.type.name=='GameObject'}
    found={}
    for n,o in gameobjects.items():
        if o.m_Name not in roots:continue
        tr=objects[o.m_Component[0].component.path_id].read()
        if tr.m_Father.path_id:continue
        check(o.m_Name not in found,'duplicate root name')
        found[o.m_Name]=n
    check(found.keys()==roots,'source root')
    def analyse(gid):
        layers=defaultdict(list)
        amounts=Counter()
        seen=set()
        def walk(i):
            check(i not in seen,'unexpected scene cycle')
            seen.add(i)
            go=gameobjects[i]
            children=[]
            amounts['nodes']+=1
            for c in go.m_Component:
                pointer=c.component
                check(pointer.file_id==0,'foreign component')
                ref=objects[pointer.path_id]
                ty=ref.type.name
                layers['components'].append(ty);amounts['components']+=1
                if ty=='Transform':
                    tr=ref.read()
                    children=[objects[ch.path_id].read().m_GameObject.path_id for ch in tr.m_Children]
                    layers['hierarchy'].append((go.m_Name,len(children),go.m_IsActive,len(go.m_Component)))
                    layers['localPose'].append(tuple(tuple(getattr(u,k)for k in axes)for u,axes in [
                         (tr.m_LocalPosition,'xyz'),(tr.m_LocalScale,'xyz'),(tr.m_LocalRotation,'xyzw')]))
                if ty=='MonoBehaviour':
                    b=ref.read()
                    script=b.m_Script
                    check(script.file_id==0,'external script type')
                    s=objects[script.path_id].read()
                    layers['scripts'].append((s.m_AssemblyName,s.m_Namespace,s.m_ClassName))
                    amounts['scripts']+=1
                if ty in ('SkinnedMeshRenderer','MeshFilter'):
                    component=ref.read()
                    mesh=component.m_Mesh
                    if not mesh.path_id:
                        layers['meshes'].append(None);continue
                    check(mesh.file_id==0,'mesh not local')
                    m=objects[mesh.path_id].read()
                    check(not m.m_StreamData.size and m.m_VertexData.m_DataSize,'mesh stream outside current coverage')
                    amounts['meshBindings']+=1
                    amounts['vertices']+=m.m_VertexData.m_VertexCount
                    layers['meshes'].append((m.m_Name,m.m_VertexData.m_VertexCount,len(m.m_BindPose),len(m.m_SubMeshes),len(m.m_Shapes.channels)))
                    # 比较序列化顶点流与索引流本身，摘要仅在内存中存在。
                    layers['vertexBuffers'].append(digest(m.m_VertexData.m_DataSize))
                    layers['indexBuffers'].append(digest(bytes(m.m_IndexBuffer)))
                    if ty=='SkinnedMeshRenderer':
                        amounts['skinSlots']+=len(component.m_Bones)
                        layers['boneNames'].append(tuple(gameobjects[objects[x.path_id].read().m_GameObject.path_id].m_Name
                                           if x.path_id and not x.file_id else None for x in component.m_Bones))
                if ty in ('SkinnedMeshRenderer','MeshRenderer'):
                    mats=ref.read().m_Materials
                    for m in mats:
                        if m.file_id or not m.path_id:
                            layers['materialSlots'].append('external'if m.file_id else 'missing');amounts['unknownMaterials']+=1;continue
                        mat=objects[m.path_id].read()
                        props=mat.m_SavedProperties
                        layers['materialSlots'].append((mat.m_Name,tuple(k for k,v in props.m_TexEnvs),tuple(k for k,v in props.m_Colors),
                                                       tuple(k for k,v in props.m_Floats)))
                        amounts['localMaterials']+=1
            for child in children:walk(child)
        walk(gid)
        return dict(layers),dict(amounts)
    return {k:analyse(v)for k,v in sorted(found.items())}


def affected(game,rows):
    allpairs={(v['category'],v['id']):not all(v['same'].values()) for v in rows}
    hits=Counter()
    records=Counter()
    unique=defaultdict(set)
    for folder in ('chara','coordinate'):
        for file in sorted(game.glob('DefaultData/[0-3]/'+folder+'/female/*.png')):
            check(file.resolve().is_relative_to((game/'DefaultData').resolve()),'sample scope')
            sample=card_validation.parse(file.read_bytes())
            for parts in sample['sets']:
                data=digest(msgpack.packb(parts,use_single_float=True))
                keys=[]
                for k,start in [(0,105),(1,None),(3,101)]:
                    for slot,x in enumerate(parts[k]['parts']):
                        keys.append((slot+start if start else x['type'],x['id']))
                hits.update(keys)
                records['slots']+=len(keys)
                records['differentSlots']+=sum(allpairs.get(v,False) for v in keys)
                for group,cond in [('outfits',True),('duplicate',any(v in allpairs for v in keys)),
                                   ('different',any(allpairs.get(v,False) for v in keys))]:
                    if cond:records[group]+=1;unique[group].add(data)
    check(all(hits[r['category'],r['id']]==r['slots']for r in rows),'usage changed')
    return dict(records=records,unique={k:len(v)for k,v in unique.items()})
def run(game,out):
    src=baseline()
    pairs=src['pairs']
    for relative,h in src['hashes'].items():
        p=(game/relative).resolve()
        check(p.is_relative_to(game.resolve())and file_sha(p)==h,'build changed '+relative)
    wanted=defaultdict(set)
    for q in pairs:
        check(len(q['sources'])==2,'expected exactly two')
        for v in q['sources']:wanted[v['bundle']].add(v['asset'])
    seen={}
    for file,roots in sorted(wanted.items()):
        path=(game/'abdata'/file).resolve()
        check(path.is_relative_to(game.resolve())and 'abdata/'+file.lower() in src['hashes'],'input file')
        for k,v in compare_file(path,roots).items():seen[file,k]=v
        gc.collect()
    rows=[]
    for q in pairs:
        (a,ma),(b,mb)=[seen[s['bundle'],s['asset']]for s in q['sources']]
        eq={k:a.get(k)==b.get(k) for k in sorted(a.keys()|b.keys())}
        check('hierarchy'in eq and 'meshes'in eq and 'vertexBuffers'in eq and 'indexBuffers'in eq,'empty root')
        rows.append(dict(category=q['category'],id=q['id'],slots=q['slots'],outfits=q['outfits'],same=eq,countsA=ma,countsB=mb))
    tag={k:dict(compared=sum(k in q['same']for q in rows),different=sum(q['same'].get(k)==False for q in rows),
                     usedDifferent=sum(q['same'].get(k)==False and q['slots']>0 for q in rows))for k in sorted(set().union(*(r['same']for r in rows)))}
    stats=dict(inputs=len(src['hashes']),files=len(wanted),pairs=len(rows),used=sum(bool(r['slots'])for r in rows),
       usedSlots=sum(r['slots'] for r in rows),allComparedEqual=sum(all(r['same'].values()) for r in rows),
       usedAllComparedEqual=sum(all(r['same'].values()) and r['slots']>0 for r in rows),metrics=tag)
    stats['usage']=affected(game,rows)
    save(out/'catalog.json',dict(summary=stats,pairs=rows))
    with (out/'catalog.csv').open('w',encoding='utf-8-sig',newline='') as fp:
        w=csv.writer(fp)
        w.writerow(['分类','条目','槽位命中','搭配命中','A 表','B 表','A 清单','B 清单','A 包','B 包','A 节点','B 节点','A 网格绑定','B 网格绑定','A 引用顶点','B 引用顶点']+[s+' 相同' for s in tag])
        for r,prev in zip(rows,pairs):
            a,b=prev['sources']
            w.writerow([r['category'],r['id'],r['slots'],r['outfits']]+[t[k] for k in ('table','manifest','bundle')for t in (a,b)]+
                       [r[v].get(k,0)for k in ('nodes','meshBindings','vertices')for v in ('countsA','countsB')]+[r['same'].get(k,'')for k in tag])
    print(json.dumps(stats,indent=1))
if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('game',nargs='?',type=Path,default=Path(r'E:\ILLGAMES\SamabakeScramble'))
    parser.add_argument('--out',type=Path,default=BASE/'data')
    args=parser.parse_args()
    check(not args.out.resolve().is_relative_to(args.game.resolve()),'write outside installation')
    args.out.mkdir(parents=True,exist_ok=True)
    run(args.game,args.out)
