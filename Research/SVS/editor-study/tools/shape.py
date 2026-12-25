# /// script
# requires-python = ">=3.10"
# dependencies = ["UnityPy==1.25.4", "msgpack==1.2.4"]
# ///
"""只读取指定安装的表、卡与模型结构。输出索引与统计，不输出顶点、曲线、图像或角色卡。"""
import argparse, csv, hashlib, json, math, struct
from collections import Counter, defaultdict
from pathlib import Path
import UnityPy
import audit_cards as ac

DATA = Path(__file__).resolve().parents[1] / 'data'
AXES = [x+y for x in ('P','R','S') for y in 'xyz']
# 使用名称语义建立候选关系，未解析委托。不得通过负下标访问数组。
SPECIAL = {'EyebrowWidth':('eyebrowWidth','ChangeSettingEyebrowWidth'),
           'EyebrowHeight':('eyebrowHeight','ChangeSettingEyebrowHeight'),
           'BustSoftness1':('bustSoftness','ChangeBustSpring'),
           'BustSoftness2':('bustSoftness2','ChangeBustSpring2'),
           'BustWeight':('bustWeight','ChangeBustGravity'),
           'AreolaSize':('areolaSize','ChangeSettingAreolaSize')}

def check(ok, context):
    if not ok:
        raise ValueError(context)

class Reader:
    def __init__(self, buf):
        self.buf, self.pos = buf, 0
    def read(self, fmt):
        x = struct.unpack_from('<'+fmt,self.buf,self.pos)
        self.pos += struct.calcsize('<'+fmt)
        return x[0] if len(x)==1 else x
    def name(self):
        length, n = self.read('ii')
        check(~length==n and 0<n<256,'name')
        return self.read(f'{n}s').decode('ascii')
    def count(self):
        check(self.read('B')==1, 'header')
        return range(self.read('I'))
    def done(self):
        check(self.pos==len(self.buf),'trailing bytes')

def mapping(data):
    r = Reader(data)
    rows = []
    for seq in r.count():
        check(r.read('B')==5,'row')
        num, name = r.read('i'), r.name()
        flags=[]
        for _ in range(3):
            check(r.read('i')==3,'flags')
            flags.extend(r.read('BBB'))
        check(set(flags)<={0,1},'invalid flag')
        rows.append(dict(row=seq+1, index=num, node=name,
                         axes=[a for a,b in zip(AXES,flags) if b]))
    r.done()
    return rows

def animation(data):
    r, tracks = Reader(data), {}
    for _ in r.count():
        name, n = r.name(),r.read('I')
        check(name not in tracks and n==25,'track')
        values=[]
        for k in range(n):
            check(r.read('Bi')==(4,k),'key')
            values.append(r.read('9f'))
        check(all(math.isfinite(x) for row in values for x in row),'float')
        # 只保留是否变化，不输出任何采样点。
        tracks[name]=[a for a,v in zip(AXES,zip(*values)) if max(v)-min(v)>1e-6]
    r.done()
    return tracks

def topology(objects, part):
    """Only count Transform references in a female root, without spatial matrices."""
    gos={o.path_id:o.read().m_Name for o in objects if o.type.name=='GameObject'}
    tr={o.path_id:o.read() for o in objects if o.type.name=='Transform'}
    parent={k:t.m_Father.path_id for k,t in tr.items()}
    name={k:gos[t.m_GameObject.path_id] for k,t in tr.items()}
    go2tr={t.m_GameObject.path_id:k for k,t in tr.items()}
    def lineage(k):
        seen=set()
        while k:
            check(k not in seen,'cycle')
            seen.add(k)
            yield k
            k=parent[k]
    root={k:name[list(lineage(k))[-1]] for k in tr}
    result={rt:dict(names={name[k] for k in tr if root[k]==rt},direct=set(),parents=set())
            for rt in sorted(set(root.values())) if rt.startswith('p_cf_')}
    for o in objects:
        if o.type.name!='SkinnedMeshRenderer':continue
        s=o.read()
        go=s.m_GameObject.path_id
        rt=root[go2tr[go]]
        if rt not in result or gos[go]!=('cf_O_face' if part=='face' else 'o_body'):continue
        mesh=s.m_Mesh.read()
        direct={b.path_id for b in s.m_Bones}
        check(all(b.file_id==0 and root[b.path_id]==rt for b in s.m_Bones),rt)
        above={p for k in direct for p in lineage(k)}-direct
        m=result[rt]
        check('mesh' not in m,rt)
        m['direct']={name[k] for k in direct}
        m['parents']={name[k] for k in above}-m['direct']
        m['mesh']=dict(name=mesh.m_Name,vertices=mesh.m_VertexData.m_VertexCount,
            binds=len(mesh.m_BindPose),boneRefs=len(s.m_Bones),channels=len(mesh.m_Shapes.channels),
            channelFamilies=dict(Counter(c.name.split('_')[0] for c in mesh.m_Shapes.channels)))
    check(result,'root')
    return result

def textasset(o):
    t=o.read()
    return t.m_Name,t.m_Script.encode('utf-8','surrogateescape')

def audit(game,out):
    evidence={}
    def assets(stem):
        p=game/'abdata'/(stem+'.unity3d')
        evidence[p.relative_to(game).as_posix()]=hashlib.sha256(p.read_bytes()).hexdigest()
        return UnityPy.load(str(p)).objects
    enums=defaultdict(dict)
    with (out/'enums.csv').open(encoding='utf-8-sig') as fp:
        for row in csv.DictReader(fp):
            enums[row['enum']][row['name']]=int(row['index'])
    api={t['name']:t for t in json.loads((out/'api.json').read_text('utf-8-sig'))['types']}
    def props(t):return {x['name'] for x in api[t]['properties']}
    raw=dict(textasset(o) for o in assets('list/customshape') if o.type.name=='TextAsset')
    labels=defaultdict(list)
    for suffix in ['100_00','100_01']:
        for o in assets('localization/02/ui/5/'+suffix):
            if o.type.name!='MonoBehaviour': continue
            t=o.read_typetree()
            for key,domain in [('200_FaceShapeName','face'),('201_BodyShapeName','body')]:
                if t['m_Name']==key:
                    for item in t['Params']:
                        labels[domain,item['ID']].append(item['Text'])
    customs=[]
    for f in sorted(game.glob('DefaultData/[0-3]/chara/female/*.png')):
        with f.open('rb') as stream:
            ac.png_header(stream)
            customs.append(ac.parse(stream.read()).blocks['Custom'])
    check(len(customs)==40,'card baseline changed')
    rigs={}
    for domain,files in [('face',['head/bone/000','head/head_00','head/head_01']),
                         ('body',['body/bone/000','body/body_00'])]:
        for file in files:
            for rt,graph in topology(assets('chara/'+file),domain).items():
                graph.update(part=domain,file='abdata/chara/'+file+'.unity3d')
                rigs[rt]=graph
    body='Character.ShapeBodyInfoFemale.'
    dst=enums[body+'DstName']
    correct=enums[body+'CorrectKeyName']
    targets=[]
    for name,no in sorted(dst.items(),key=lambda kv:kv[1]):
        targets.append(dict(name=name,id=no,correct=correct.get(name),
            roots=[k for k,v in rigs.items() if name in v['names']],
            direct=[k for k,v in rigs.items() if name in v['direct']],
            parents=[k for k,v in rigs.items() if name in v['parents']]))
    stats,params,rows={},[],[]
    for domain,mappingName,trackName,enumName,root,ci in [
       ('face','cf_customhead','cf_anmShapeHead_00','Character.ShapeHeadInfoFemale.BoneName','p_cf_sv_head_00',0),
       ('body','cf_custombody','cf_anmShapeBody',body+'SrcName','p_cf_sv_body_00',1)]:
        part=domain.title()
        standard=enums['ChaFileDefine.'+part+'ShapeIdx']
        extra=enums['ChaFileDefine.'+part+'ShapeDummyDefine.ID']
        src=enums[enumName]
        tr=animation(raw[trackName])
        entries=mapping(raw[mappingName])
        nodes={r['node'] for r in entries}
        check(nodes<=tr.keys() and nodes<=src.keys(),domain)
        check({x['index'] for x in entries}==set(standard.values()),'shape ids')
        skin=rigs[root]
        active=defaultdict(set)
        for row in entries:
            for a in row['axes']:active[row['node'],a].add(row['index'])
        for row in entries:
            n=row['node']
            row.update(domain=domain,srcId=src[n],samples=25,
                flat=[a for a in row['axes'] if a not in tr[n]],
                shared={a:sorted(active[n,a]-{row['index']}) for a in row['axes'] if len(active[n,a])>1},
                match='direct' if n in skin['direct'] else 'parent' if n in skin['parents']
                    else 'transform' if n in skin['names'] else 'source')
        rows.extend(entries)
        targetNames=set(dst) if domain=='body' else nodes
        for rt,rig in rigs.items():
            if rig['part']==domain:
                rig.update(mappedMatches=len(nodes & rig['names']),targetMatches=len(targetNames & rig['names']),
                    directTarget=len(targetNames & rig['direct']),parentTarget=len(targetNames & rig['parents']))
        stats[domain]=dict(mapping=mappingName,animation=trackName,entries=len(entries),nodes=len(nodes),
            enumName=enumName,srcCount=len(src),unusedSource=sorted(src.keys()-nodes),srcNoTrack=sorted(src.keys()-tr.keys()),
            tracks=len(tr),trackOnly=len(tr.keys()-nodes),samplesPerTrack=25,
            sharedNodes=sum(v>1 for v in Counter(r['node'] for r in entries).values()),
            enabled=sum(len(r['axes']) for r in entries),flat=sum(len(r['flat']) for r in entries),
            zeroRows=[r['row'] for r in entries if not r['axes']],
            collisions=[dict(node=n,axis=a,ids=sorted(ids)) for (n,a),ids in active.items() if len(ids)>1],
            matches=dict(Counter(next(r['match'] for r in entries if r['node']==n) for n in sorted(nodes))))
        for name,i in sorted({**standard,**extra}.items(),key=lambda x:(x[1]<0,abs(x[1]))):
            if i>=0:
                field='shapeValue'+part
                method='SetShape'+part+'Value'
                sub=f'[{i}]'
                values=[s[ci][field][i] for s in customs]
            else:
                field,method=SPECIAL[name]
                sub=''
                values=[s[ci][field] for s in customs]
            check(field in props('Character.HumanData'+part),field)
            check(method in {m['name'] for m in api['Character.Human'+part]['methods']},method)
            check(all(type(v) is float and math.isfinite(v) for v in values),field)
            cn=labels[domain,i]
            params.append(dict(domain=domain,id=i,name=name,label=cn[0],alternative=cn[1:],
                path=f'Custom[{ci}].{field}{sub}',property=f'HumanData{part}.{field}',
                api='Human'+part+'.'+method,confidence='按编号关联' if i>=0 else '独立字段候选',
                count=len(values),distinct=len(set(values)),min=min(values),max=max(values),
                refs=[r['row'] for r in entries if r['index']==i]))
    check(len(params)==len(labels)==97,'labels')
    for rig in rigs.values():
        rig['transformNames']=len(rig['names'])
        for k in ['names','direct','parents']:del rig[k]
    materials=[]
    for part in ('head','body','clothes'):
        path=f'chara/{part}/mat/create/000'
        for o in assets(path):
            if o.type.name!='Material':continue
            t=o.read_typetree()
            saved=t['m_SavedProperties']
            materials.append(dict(file='abdata/'+path+'.unity3d',name=t['m_Name'],
                textureSlots=[k for k,_ in saved['m_TexEnvs']],
                scalarCount=len(saved['m_Floats']),colorCount=len(saved['m_Colors'])))
    cc=dict(textasset(o) for o in assets('list/shapecorrect/shapecorrect') if o.type.name=='TextAsset')['shapecorrect']
    count=struct.unpack_from('<i',cc)[0]
    check(len(cc)==4+36*count,'correct layout')
    shakes=[o.read_typetree() for o in assets('list/shakecorrect/shakecorrect') if o.type.name=='MonoBehaviour']
    shake=next(t for t in shakes if t['m_Name']=='ShakeCorrectData')
    correction=dict(length=len(cc),firstInt=count,keys=len(correct),outsideDst=sorted(correct.keys()-dst.keys()),
                    shakeFields=sorted(k for k in shake if k.startswith('_')))
    return dict(summary=stats,params=params,mappings=rows,targets=targets,rigs=rigs,materials=materials,
                correction=correction,sources=evidence)

def export(result,out):
    (out/'shape.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    rows=result['mappings']
    def write(name,header,values):
        with (out/(name+'.csv')).open('w',encoding='utf-8-sig',newline='') as f:
            w=csv.writer(f)
            w.writerow(header.split())
            w.writerows(values)
    cn={'face':'脸部','body':'身体'}
    write('parameters','域 ID 简中名称 异文 枚举 常用卡路径 数据属性 候选方法 关系 样本数 不同值数 观察最小 观察最大 映射行数 映射行序号 节点',
        ([cn[p['domain']],p['id'],p['label'],' / '.join(p['alternative']),p['name'],p['path'],p['property'],
           p['api'],p['confidence'],p['count'],p['distinct'],p['min'],p['max'],len(p['refs']),
           ' '.join(map(str,p['refs'])),' | '.join(r['node'] for r in rows if r['domain']==p['domain'] and r['index']==p['id'])]
          for p in result['params']))
    write('mappings','域 域内行号 参数ID 源节点 源枚举ID 分量推断 轨道样本 极差不高于1e-6的分量 同分量其他ID 参考模型同名关系',
        ([cn[r['domain']],r['row'],r['index'],r['node'],r['srcId'],' '.join(r['axes']),r['samples'],
          ' '.join(r['flat']),json.dumps(r['shared']) if r['shared'] else '',r['match']] for r in rows))
    write('destinations','目标枚举ID 目标名 校正键号 同名Transform所在根 蒙皮引用所在根 蒙皮祖先所在根',
        ([t['id'],t['name'],t['correct'],' '.join(t['roots']),' '.join(t['direct']),' '.join(t['parents'])]
         for t in result['targets']))

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('game',type=Path,nargs='?',default=ac.ROOT)
    parser.add_argument('--out',type=Path,default=DATA)
    args=parser.parse_args()
    if args.out.resolve().is_relative_to(args.game.resolve()): parser.error('Keep outputs outside game directory')
    result=audit(args.game,args.out)
    export(result,args.out)
    print(json.dumps(result['summary'],ensure_ascii=False,indent=2))



