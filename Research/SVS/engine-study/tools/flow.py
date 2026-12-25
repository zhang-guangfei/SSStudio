# /// script
# requires-python = ">=3.10"
# dependencies = ["pefile==2024.8.26","capstone==5.0.6"]
# ///
"""只分析本机特定版本的角色更新方法。来源污点只保留集合，丢弃表达式、常量与运算顺序。
输出是静态可达关联，既不是运行轨迹，也不包含数值变换实现。"""
from native import *
from collections import defaultdict

BODY='Character.ShapeBodyInfoFemale'
SOURCE=BODY+'.SrcName'
CORRECT=BODY+'.CorrectKeyName'
TARGET=BODY+'.DstName'
MASK='Character.HumanBody.UpdateMask'
BONE='ILLGames.Unity.ShapeInfoBase.BoneInfo'
HEAD='Character.ShapeHeadInfoFemale'
def invert(d):
    require(len(set(d.values()))==len(d),'duplicate enum')
    return {v:k for k,v in d.items()}

def token(v):return frozenset([v])
def just(x):
    require(len(x)==1,'ambiguous value '+str(x))
    return next(iter(x))

def reg(x):
    if x in ('eax','ebx','ecx','edx','edi','esi','ebp','esp'):return 'r'+x[1:]
    if re.fullmatch('r[0-9]+d',x):return x[:-1]
    return x
def mem(op):
    m=re.search(r'\[([a-z0-9]+)(?: ([+-]) (0x[0-9a-f]+|\d+))?\]',op)
    if m:return m[1],(int(m[3],0)*(-1 if m[2]=='-' else 1)) if m[3] else 0
    require('[' not in op,'unsupported addressing')
def scalar(x):
    require(re.fullmatch(r'0x[0-9a-f]+|\d+',x),'expected immediate')
    return int(x,0)
def imm(ops,k,rd='edx',limit=20):
    for _,_,mn,op in reversed(ops[max(0,k-limit):k]):
        if mn=='call':break
        if op.startswith(rd+', '):
            if mn=='xor' and op==rd+', '+rd:return 0
            if mn=='mov' and re.fullmatch(r'0x[0-9a-f]+|\d+',op.split(', ')[1]):return scalar(op.split(', ')[1])
            return None
    return None
def branch_index(ops):return {pc:k for k,(pc,*_) in enumerate(ops)}

class Sources:
    """在本构建已核验的无循环更新方法中跟踪来源标签。结果没有运算符、系数或可执行指令。"""
    def __init__(self,study):
        self.s=study
        self.ops=study.ops(study.find(BODY,'UpdateCorrect')[0])
        require(self.ops[0][2:]==('mov','rax, rsp') and self.ops[1][2]=='mov'
                and self.ops[1][3].endswith(', rcx') and self.ops[7][2]=='lea'
                and self.ops[7][3].startswith('rbp, '),'unexpected prologue')
        self.base_shift=mem(self.ops[7][3])[1]
        self.mark=branch_index(self.ops)
        self.by_name={k:invert(study.enum(n)) for k,n in [('src',SOURCE),('dst',TARGET),('corr',CORRECT),('mask',MASK)]}
        layout=study.field_layout(BONE)
        self.components={layout[k]+4*n:axis+t for k,axis in [('vctPos','P'),('vctRot','R'),('vctScl','S')] for n,t in enumerate('xyz')}
        self.context=study.field_layout(BODY)
        self.locate=defaultdict(Counter)
        self.out=[]
        self.reads=[]
        self.unknown=Counter()
        self.calls=Counter()
        self.helper=Counter()
        self.blocks=[]
    def key(self,state,operand,shift=0):
        loc=mem(operand)
        if not loc:return reg(operand)+('~'+str(shift) if shift else '')
        base,offset=loc
        offset+=shift
        if base=='rax' and self.k<9:return 'rbp@'+str(offset-self.base_shift)
        if base in ('rsp','rbp'):return base+'@'+str(offset)
        if base=='rip':return 'constant'
        return (base,offset)
    def read(self,state,op,shift=0):
        if not shift and re.fullmatch(r'0x[0-9a-f]+|\d+',op):return token('literal')
        key=self.key(state,op,shift)
        if key=='constant':return token('literal')
        if isinstance(key,str):return state.get(key,token('?'))
        base,offset=key
        values=set()
        for source in state.get(base,token('?')):
            if source.startswith(('src/','corr/')) and offset in self.components:
                values.add(source+'/'+self.components[offset])
            elif source.startswith('ptr/'):
                p,n=source[4:].split('@')
                values.update(state.get(p+'@'+str(int(n)+offset),token('?')))
            else:values.add('?')
        return frozenset(values)
    def write(self,state,op,value,shift=0):
        key=self.key(state,op,shift)
        if isinstance(key,str) and key!='constant':state[key]=value
        elif isinstance(key,tuple):
            # 仅有函数序言保存的寄存器。没有模型字段通过这些写入被追踪。
            require(self.k<20,'unexpected indirect store')
    def solve_call(self,state,op):
        s=self.s
        addr=int(op,16)
        candidates=s.entries.get(addr,[])
        tag='guest'
        if len(candidates)==1:
            v=candidates[0];tag=s.method_names[v]
            scope=s.owners[v]
            require(scope.startswith('ILLGames.Extensions.Transform') or scope in (BODY,'UnityEngine.Vector3'),'unexpected callee')
        if len(candidates)>1:
            matches=[j for j in candidates if s.owners[j]==BODY]
            if len(matches)==1:
                v=matches[0];tag=s.method_names[v]
                # 不是凭共享入口名称认定方法。额外验证字段与 this 以及直接读操作。
                seq=s.ops(v)
                if tag.startswith('get_'):
                    expected=self.context['<'+tag[4:]+'>k__BackingField']
                    require(mem(seq[0][3])==('rcx',expected) and seq[1][2]=='ret' and state.get('rcx')==token('this'),'shared member mismatch')
                elif tag=='CheckMask':
                    require(seq[0][2]=='test' and seq[0][3]=='edx, ecx','mask test')
            else:self.unknown['alias']+=1
        if not candidates:
            start=s.offset(addr)
            body=list(s.cs.disasm_lite(s.blob[start:start+20],addr))
            if len(body)>1 and body[1][2]=='ret' and body[0][2] in ('addss','subss','mulss') and body[0][3]=='xmm0, xmm1':
                tag='two-input'
            elif [x[2] for x in body[:5]]==['sub','test','je','add','ret'] and body[1][3]=='rcx, rcx':
                tag='guard'
            else:self.unknown['no unique name']+=1
        self.calls[tag]+=1
        ret={};rd=lambda x:self.read(state,x)
        if tag in ('TryGetValue','GetSrc','GetCorrectBoneInfo','CheckMask'):
            kind={'TryGetValue':'dst','GetSrc':'src','GetCorrectBoneInfo':'corr','CheckMask':'mask'}[tag]
            arg=imm(self.ops,self.k)
            require(arg in self.by_name[kind],'id outside enum')
            label=kind+'/'+str(arg)
            if tag!='CheckMask':require(rd('rcx')==token('this'),'receiver mismatch')
            self.locate[kind][arg]+=1
            self.reads.append((self.k,kind,arg))
            if kind=='dst':
                ptr=just(rd('r8'))
                require(ptr.startswith('ptr/'),'missing out pointer')
                state[ptr[4:]]=token(label)
                state['context-dst']=token(label)
            elif kind=='mask':state['context-mask']=token(label)
            else:ret['rax']=token(label)
        elif tag.startswith('get_'):
            ret['rax' if tag=='get_getUpdateMask' else 'xmm0']=token('aux/'+tag[4:])
        elif tag=='two-input':
            ret['xmm0']=rd('xmm0')|rd('xmm1')
        elif tag=='op_Multiply':
            require(s.owners[v]=='UnityEngine.Vector3','vector call')
            dest,src=just(rd('rcx')),just(rd('rdx'))
            require(src.startswith('ptr/') and dest.startswith('ptr/'),'multiply operands')
            ret['rax']=rd('rcx')
            for add in (0,4,8):
                origin,n=dest[4:].split('@')
                state[origin+'@'+str(int(n)+add)]=self.read(state,'[rdx]',add)|rd('xmm2')
        elif tag.startswith('SetLocal'):
            match=re.fullmatch(r'SetLocal(Position|Rotation|Scale)([XYZ]?)',tag)
            require(match and s.arguments(v)[0]=='transform','setter')
            dst=just(rd('rcx'))
            require(dst.startswith('dst/') and rd('rcx')==state['context-dst'],'transform provenance')
            dst_id=int(dst.split('/')[1])
            mask=int(just(state['context-mask']).split('/')[1])
            args=s.arguments(v)[1:]
            require(''.join(args)==(match[2].lower() or 'xyz'),'argument order')
            for j,axis in enumerate(args,1):
                labels=rd('xmm'+str(j))
                self.out.append(dict(target=dst_id,axis=match[1][0]+axis,mask=mask,terms=sorted(labels)))
        # Windows x64 的易失寄存器在调用后作废，不假设匿名调用保留结果。
        for r in ('rax','rcx','rdx','r8','r9','r10','r11',*(f'xmm{i}' for i in range(6))):
            state.pop(r,None);state.pop(r+'~4',None)
        state.update(ret)
    def solve(self):
        branches={}
        state={'rcx':token('this')}
        for k,(pc,size,mn,op) in enumerate(self.ops):
            self.k=k
            if k in branches:
                others=branches.pop(k)
                if state is not None:others.append(state)
                state={w:frozenset.union(*(st.get(w,token('?')) for st in others)) for w in set().union(*others)}
            if state is None:continue
            if mn in ('je','jne','jmp'):
                dest=self.mark[int(op,16)]
                require(dest>k,'unexpected update loop')
                branches.setdefault(dest,[]).append(state.copy())
                if mn=='jmp':state=None
                continue
            if mn in ('test','cmp','push','pop','ret','add','sub'):continue
            if mn=='call':
                self.solve_call(state,op);continue
            dst,src=op.split(', ',1)
            if mn=='lea':
                key=self.key(state,src)
                state[dst]=token('ptr/'+key) if isinstance(key,str) else token('?')
            elif mn.startswith('mov'):
                raw=self.read(state,src)
                if mn=='movsd':
                    high=self.read(state,src,4)
                    self.write(state,dst,high,4)
                self.write(state,dst,raw)
            elif mn in ('xor','xorps'):
                if dst==src:self.write(state,dst,token('literal'))
                else:require(self.read(state,src)==token('literal'),'xor operand')
            elif mn=='divss':self.write(state,dst,self.read(state,dst)|self.read(state,src))
            else:raise ValueError('new operation, revise coverage')
        require(not branches,'unresolved paths')
        return self


def head_evidence(s):
    """Get 方法含有两处字典查找。在内联段找同一对调用、两个不同表字段及相同编号。"""
    ops=s.ops(s.find(HEAD,'Update')[0])
    get=s.find(HEAD,'Get')[0]
    helper=s.ops(get)
    names=invert(s.enum(HEAD+'.BoneName'))
    layout=s.field_layout('ILLGames.Unity.ShapeInfoBase')
    table_fields=[layout['<dictDst>k__BackingField'],layout['<dictSrc>k__BackingField']]
    counter=Counter(int(op,16) for _,_,mn,op in ops if mn=='call' and op.startswith('0x'))
    generic={int(op,16) for _,_,mn,op in helper if mn=='call' and op.startswith('0x')}
    pair={k for k,n in counter.items() if n==24 and k in generic}
    require(len(pair)==2,'paired lookup')
    detail={}
    for k,(_,_,mn,op) in enumerate(ops):
        if mn!='call' or not op.startswith('0x'):continue
        target=int(op,16)
        if s.entries.get(target)==[get]:
            v=imm(ops,k)
            require(v in names and v not in detail,'head direct')
            detail[v]='Get'
        elif target in pair:
            v=imm(ops,k,'r9d')
            require(v in names,'head inline ID')
            slot=next((mem(instr[3]) for instr in reversed(ops[max(0,k-11):k]) if instr[2]=='mov' and instr[3].startswith('r8, qword ptr [')),None)
            require(slot and slot[1] in table_fields,'head table')
            if slot[1]==table_fields[0]:
                require(v not in detail,'duplicate inline destination')
                detail[v]='first'
            else:
                require(detail[v]=='first','unmatched source')
                detail[v]='paired'
    require(set(names)==set(detail) and 'first' not in detail.values(),'head lookup coverage')
    return dict(names=[dict(id=k,name=n,mode=detail[k]) for k,n in sorted(names.items())],
                modes=Counter(detail.values()),indirect=s.inspect(s.find(HEAD,'Update')[0])['indirect'])

def snapshot():
    """打包上轮可复核的结构证据摘录，排除卡片数值与动画采样。"""
    here=BASE/'data'/'inputs.json'
    if here.exists():return json.loads(here.read_text('utf8'))
    previous=BASE.parent/'editor-study'/'data'
    r=json.loads((previous/'shape.json').read_text('utf8'))
    ap=json.loads((previous/'api.json').read_text('utf8'))
    enums={t['name']:{e['name']:e['value'] for e in t['fields'] if 'value' in e} for t in ap['types']
           if t['name'] in {SOURCE,CORRECT,TARGET,MASK,HEAD+'.BoneName','ChaFileDefine.BodyShapeIdx','ChaFileDefine.FaceShapeIdx',
                            'ChaFileDefine.BodyShapeDummyDefine.ID','ChaFileDefine.FaceShapeDummyDefine.ID'}}
    inputs=dict(hashes={**r['sources'],**{'BepInEx/SamabakeScramble/interop/'+t['file']:t['sha256'].lower() for t in ap['sources']}},
        enums=enums,params=[{k:p[k] for k in ['domain','id','name','label','alternative','path']} for p in r['params']],
        mappings=r['mappings'],targets=r['targets'])
    save(here,inputs)
    return inputs

def analyse(s,root,out):
    inputs=snapshot()
    for p,h in inputs['hashes'].items():
        path=(root/p).resolve()
        require(path.is_relative_to(root.resolve()),'baseline path outside game root')
        require(sha(path.read_bytes())==h,'baseline differs '+p)
    for name,values in inputs['enums'].items():require(s.enum(name)==values,'enum conflict '+name)
    flow=Sources(s).solve()
    heads=head_evidence(s)
    calls=json.loads((out/'calls.json').read_text('utf8'))
    require(sha(s.blob)==calls['summary']['sources'][s.file.name],'calls build mismatch')
    routes={(p['domain'],p['id']):p for p in calls['dispatch']}
    mapping=inputs['mappings']
    mates=defaultdict(list)
    for m in mapping:
        name=inputs['enums'][SOURCE if m['domain']=='body' else HEAD+'.BoneName']
        require(name[m['node']]==m['srcId'],'source enum mismatch')
        if m['domain']!='body':continue
        for ax in m['axes']:mates[m['srcId'],ax].append(m)
    refs=[]
    linked=defaultdict(set)
    destinations={}
    axes=defaultdict(list)
    for r in flow.out:
        target=r['target']
        require(not any('?' in t for t in r['terms']),'unknown operand dependency')
        item=destinations.setdefault(target,dict(name=flow.by_name['dst'][target],id=target,mask=flow.by_name['mask'][r['mask']],
            params=set(),nonFlatParams=set(),sources=set(),corrections=set(),context=set(),axes=[],constantOnlyAxes=[]))
        item['axes'].append(r['axis'])
        if r['terms']==['literal']:item['constantOnlyAxes'].append(r['axis'])
        for t in r['terms']:
            if t=='literal':continue
            terms=t.split('/')
            if terms[0]=='aux':
                item['context'].add(terms[1]);continue
            if terms[0]=='corr':
                item['corrections'].add(int(terms[1]));continue
            require(terms[0]=='src' and len(terms)==3,'unknown label')
            src,ax=int(terms[1]),terms[2]
            item['sources'].add(src)
            axes[src,ax].append((target,r['axis']))
            for entry in mates.get((src,ax),()):
                param=entry['index']
                flat=ax in entry['flat']
                item['params'].add(param)
                if not flat:item['nonFlatParams'].add(param)
                refs.append(dict(param=param,source=src,sourceAxis=ax,target=target,targetAxis=r['axis'],flat=flat,row=entry['row']))
                linked[param].add(target)
    desc={}
    for t in inputs['targets']:
        i=t['id']
        if i in destinations:
            d={k:sorted(v) if isinstance(v,set) else v for k,v in destinations[i].items()}
            require(d['name']==t['name'],'target')
            d.update(skin='direct' if t['direct'] else 'ancestor' if t['parents'] else 'rigOnly')
            desc[i]=d
    enum=flow.by_name
    missing=[]
    for pair,items in mates.items():
        if pair not in axes:
            missing.append(dict(id=pair[0],name=enum['src'][pair[0]],axis=pair[1],params=sorted({m['index'] for m in items}),
                                 flat=pair[1] in items[0]['flat']))
    params=[]
    for item in inputs['params']:
        k=item['domain'],item['id']
        route=routes[k]
        require(route['name']==item['name'],'enum alignment')
        rows=[m for m in mapping if m['domain']==k[0] and m['index']==k[1]]
        targets=sorted(linked[k[1]]) if k[0]=='body' else []
        active=sorted(t for t in targets if k[1] in desc[t]['nonFlatParams'])
        params.append(dict(**item,method=route['method'],dispatcher=route['dispatcher'],rowCount=len(rows),targets=targets,nonFlatTargets=active,
            sourceIds=sorted({m['srcId'] for m in rows})))
    slots=Counter(x['mask'] for x in desc.values())
    stats=dict(verifiedInputs=len(inputs['hashes']),verifiedEnums=len(inputs['enums']),verifiedEnumValues=sum(len(x) for x in inputs['enums'].values()),
        calls={k:sum(v.values()) for k,v in flow.locate.items()},uniqueCalls={k:len(v) for k,v in flow.locate.items()},
        notRead={k:[{'id':j,'name':v} for j,v in enum[k].items() if j not in flow.locate[k]] for k in ('src','dst','corr')},
        masks=slots,setterSites=sum(v for k,v in flow.calls.items() if k.startswith('SetLocal')),
        outputs=len(flow.out),distinctScalarTargets=len({(x['target'],x['axis']) for x in flow.out}),
        constantsOnly=sum(x['terms']==['literal'] for x in flow.out),sourceContributions=sum(t.startswith('src/') for r in flow.out for t in r['terms']),
        correctionContributions=sum(t.startswith('corr/') for r in flow.out for t in r['terms']),
        uniqueSourcesUsed=len({src for src,axis in axes}),sourceComponents=len(axes),maskComponents=len(mates),
        matchedComponents=len(set(axes)&set(mates)),unmatchedComponents=len(missing),
        observedNonFlat=len({(k,ax) for (k,ax),items in mates.items() if ax not in items[0]['flat']}),
        observedNonFlatMatches=len({(k,ax) for (k,ax),items in mates.items() if ax not in items[0]['flat'] and (k,ax) in axes}),
        parametersWithTargets=sum(bool(t['targets']) for t in params),parametersWithNonFlatTargets=sum(bool(t['nonFlatTargets']) for t in params),
        reachableTargets=len({r['target'] for r in refs}),nonFlatTargets=len({r['target'] for r in refs if not r['flat']}),
        totalPaths=len(refs),distinctPairs=len({(r['param'],r['target'])for r in refs}),
        distinctNonFlatPairs=len({(r['param'],r['target'])for r in refs if not r['flat']}),
        indirectHelpersNotAttributed=flow.calls['guest'],head=heads['modes'])
    require(stats['outputs']==stats['distinctScalarTargets'],'overlapping disjoint writes')
    with (out/'parameters.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.writer(f);w.writerow('区域 ID 名称 枚举 卡内候选位置 面板回调分支 映射行数 目标数 非平坦目标数 身体目标列表'.split())
        for p in params:
            b=p['domain']=='body' and p['id']>=0
            w.writerow([p['domain'],p['id'],p['label'],p['name'],p['path'],p['method'],p['rowCount'],
                      len(p['targets']) if b else '',len(p['nonFlatTargets']) if b else '',' '.join(desc[x]['name'] for x in p['targets'])])
    with (out/'influence.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.writer(f);w.writerow('身体ID 枚举 表行 源名称 源分量 目标名称 目标分量 掩码组 源采样极差不超过1e-6'.split())
        for t in sorted(refs,key=lambda x:(x['param'],x['row'],x['target'],x['targetAxis'])):
            d=desc[t['target']]
            w.writerow([t['param'],routes['body',t['param']]['name'],t['row'],enum['src'][t['source']],t['sourceAxis'],d['name'],t['targetAxis'],d['mask'],t['flat']])
    with (out/'targets.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.writer(f);w.writerow('目标编号 目标名 掩码组 位移旋转缩放分量 来源名 校正项 外部量 参数编号'.split())
        for i,t in sorted(desc.items()):
            w.writerow([i,t['name'],t['mask'],' '.join(t['axes']),' '.join(enum['src'][k]for k in t['sources']),
                        ' '.join(enum['corr'][k]for k in t['corrections']),' '.join(t['context']),' '.join(str(j)for j in t['params'])])
    save(out/'flow.json',dict(summary=stats,params=params,targets=desc,head=heads,unmatched=missing,
         refs=sorted(refs,key=lambda x:(x['param'],x['row'],x['target'],x['targetAxis'])),calls=flow.calls))
    return stats
if __name__=='__main__':
    args=cli()
    print(json.dumps(analyse(Study(args.game),args.game,args.out),indent=2))

