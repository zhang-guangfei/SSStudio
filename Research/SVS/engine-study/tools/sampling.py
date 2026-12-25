# /// script
# requires-python = ">=3.10"
# dependencies = ["UnityPy==1.25.4"]
# ///
"""将原有 25 个采样点作为离散参照，测量抽稀后插值的误差。仅输出聚合统计。"""
import argparse,csv,json,math,struct,hashlib,statistics
from pathlib import Path
from collections import defaultdict,Counter
import UnityPy
BASE=Path(__file__).resolve().parents[1]
A=[k+j for k in 'PRS' for j in 'xyz']
def check(value,why):
    if not value:raise ValueError(why)
def tracks(data):
    p=0
    def read(fmt):
        nonlocal p
        v=struct.unpack_from('<'+fmt,data,p)
        p+=struct.calcsize('<'+fmt)
        return v
    marker,count=read('BI')
    check(marker==1 and 0<count<1000,'header')
    result={}
    for _ in range(count):
        inv,n=read('ii')
        check(~inv==n and 0<n<256,'name')
        name=read(str(n)+'s')[0].decode('ascii')
        check(name not in result and read('I')==(25,),'count')
        values=[]
        for j in range(25):
            a,b,*v=read('Bi9f')
            check((a,b)==(4,j) and all(map(math.isfinite,v)),'sample')
            values.append(v)
        for ax,v in zip(A,zip(*values)):
            check((name,ax)not in result,'collision')
            result[name,ax]=v
    check(p==len(data),'residue')
    return result

def delta(a,b,angle):
    x=b-a
    if not angle:return x
    return x-360*math.floor((x+180)/360)
def measure(raw,axis):
    angle=axis[0]=='R'
    steps=[delta(a,b,angle)for a,b in zip(raw,raw[1:])]
    wrap=angle and any(abs(b-a)>180 for a,b in zip(raw,raw[1:]))
    values=[raw[0]]
    for increment in steps:values.append(values[-1]+increment)
    span=max(values)-min(values)
    visible=span>1e-6
    errors={}
    for step in (24,12,6,4,3,2,1):
        residual=[]
        for i,value in enumerate(raw):
            first=min(i//step*step,24-step)
            est=raw[first]+delta(raw[first],raw[first+step],angle)*(i-first)/step
            residual.append(abs(delta(value,est,angle)))
        worst=max(residual)
        errors[1+24//step]=worst/span if visible else 0
    check(errors[25]<1e-7,'anchor interpolation')
    return dict(angle=angle,wrap=wrap,active=visible,errors=errors,literalFlat=max(raw)-min(raw)<=1e-6,
                reversing=min(steps)<-1e-6 and max(steps)>1e-6,changedEndpoints=abs(delta(raw[0],raw[-1],angle))>1e-6)
def summary(rows):
    active=[x for x in rows if x['active']]
    stats=[]
    for n in (2,3,5,7,9,13,25):
        errors=sorted(x['errors'][n] for x in active)
        def pc(v):return round(100*v,6)
        stats.append(dict(keys=n,gt1pct=sum(e>.01 for e in errors),gt5pct=sum(e>.05 for e in errors),
                     gt10pct=sum(e>.1 for e in errors),medianPct=pc(statistics.median(errors))if errors else None,
                     p95Pct=pc(errors[math.ceil(.95*len(errors))-1]) if errors else None,maxPct=pc(max(errors)) if errors else None))
    return dict(enabled=len(rows),rawFlat=sum(x['literalFlat'] for x in rows),active=len(active),
        angular=sum(x['angle']for x in rows),wrap=sum(x['wrap'] for x in rows),
        reversals=sum(x['reversing'] for x in active),sameEndpoint=sum(not x['changedEndpoints'] for x in active),
        thinning=stats)
def run(root,out):
    i=json.loads((BASE/'data'/'inputs.json').read_text('utf8'))
    path='abdata/list/customshape.unity3d'
    p=root/path
    check(hashlib.sha256(p.read_bytes()).hexdigest()==i['hashes'][path],'wrong build')
    blobs={}
    for o in UnityPy.load(str(p)).objects:
        if o.type.name!='TextAsset':continue
        obj=o.read()
        if obj.m_Name in ('cf_anmShapeHead_00','cf_anmShapeBody'):
            blobs[obj.m_Name]=obj.m_Script.encode('utf8','surrogateescape')
    report={'input':path,'sha256':i['hashes'][path],'domains':{},'params':[]}
    for domain,track in [('face','cf_anmShapeHead_00'),('body','cf_anmShapeBody')]:
        raw=tracks(blobs[track])
        ref={}
        keys=defaultdict(set)
        for r in i['mappings']:
            if r['domain']!=domain:continue
            for a in r['axes']:
                pair=(r['node'],a)
                obs=ref.setdefault(pair,measure(raw[pair],a))
                check(obs['literalFlat']==(a in r['flat']),'flat classification')
                keys[r['index']].add(pair)
        detail=summary(list(ref.values()))
        detail.update(tracks=len(raw)//9,byAxis={a:summary([v for (_,axis),v in ref.items() if axis.startswith(a)]) for a in 'PRS'})
        report['domains'][domain]=detail
        for param in i['params']:
            if param['domain']!=domain or param['id']<0:continue
            row=summary([ref[k] for k in sorted(keys[param['id']])])
            report['params'].append(dict(domain=domain,id=param['id'],name=param['name'],label=param['label'],**row))
        detail['parametersOver5pct']=[x['id']for x in report['params'] if x['domain']==domain and x['thinning'][0]['gt5pct']]
    check(len(report['params'])==91,'parameter count')
    (out/'sampling.json').write_text(json.dumps(report,ensure_ascii=False,allow_nan=False,indent=1)+'\n','utf8')
    with (out/'sampling.csv').open('w',encoding='utf-8-sig',newline='') as fp:
        w=csv.writer(fp)
        w.writerow('区域 编号 名称 枚举 启用分量数 有变化分量数 旋转跨界分量数 非单调分量数 首尾近同但有变化分量数 2点超5%数 3点超5%数 5点超5%数 7点超5%数 9点超5%数 13点超5%数 25点超5%数'.split())
        for item in report['params']:
            w.writerow([item[k]for k in ('domain','id','label','name','enabled','active','wrap','reversals','sameEndpoint')]+[e['gt5pct']for e in item['thinning']])
    print(json.dumps({k:{f:o for f,o in v.items()if f!='byAxis'} for k,v in report['domains'].items()},indent=1))
if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('game',nargs='?',type=Path,default=Path(r'E:\ILLGAMES\SamabakeScramble'))
    parser.add_argument('--out',type=Path,default=BASE/'data')
    args=parser.parse_args()
    check(not args.out.resolve().is_relative_to(args.game.resolve()),'write outside game')
    args.out.mkdir(parents=True,exist_ok=True)
    run(args.game,args.out)
