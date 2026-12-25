# /// script
# requires-python = ">=3.10"
# dependencies = ["pefile==2024.8.26","capstone==5.0.6","iced-x86==1.21.0"]
# ///
"""用另一套解码器和反向来源分析交叉验证，只读本地文件。共享前置步骤是元数据与 PE 展开表定位。"""
from native import *
from flow import BODY, HEAD, BONE, TARGET, SOURCE, CORRECT, Sources
from iced_x86 import Decoder,OpKind as O,Mnemonic as M,Register as R,RegisterExt,FlowControl as FC
from functools import lru_cache
from collections import defaultdict
def decode(s,i):
    lo,hi=s.span(i)
    start=s.offset(lo)
    return list(Decoder(64,s.blob[start:start+(hi-lo)],ip=lo))
def dual(s):
    """核对两个独立解码器的指令长度和直接转移目标。无法完整解码者单列。"""
    stats=Counter()
    uncertain=[]
    agreed=set()
    for lib in ['Assembly-CSharp.dll','IL.dll']:
        for i in s.image_ids[lib]:
            if not editor(s.owners[i]) or s.coverage(i) not in ('unwind','leafCandidate'):continue
            cap=s.ops(i)
            alt=decode(s,i)
            if s.coverage(i)=='leafCandidate':
                while cap and cap[-1][2]=='int3':cap.pop()
                while alt and alt[-1].mnemonic==M.INT3:alt.pop()
            if not cap or not alt:continue
            stats['examined']+=1
            ok=all(a.ip==b[0] and a.len==b[1] for a,b in zip(alt,cap))
            first=[(pc,int(x,16)) for pc,_,m,x in cap if m in ('call','jmp') and x.startswith('0x')]
            second=[(o.ip,o.near_branch_target) for o in alt if o.flow_control in (FC.CALL,FC.UNCONDITIONAL_BRANCH)
                    and o.op0_kind==O.NEAR_BRANCH64]
            if ok and first==second and len(cap)==len(alt) and not any(q.is_invalid for q in alt):
                stats['agreed']+=1
                agreed.add(i)
                stats['directSitesBeforeFilter']+=len(first)
            else:uncertain.append(i)
    return dict(**stats,notComparable=uncertain),agreed

def publish(s,out,review,approved):
    """只发布来源通过两次解码且目标没有出现解码差异的直接引用。"""
    raw=json.loads((out/'calls.json').read_text('utf8'))
    require(raw['summary']['sources']=={s.file.name:sha(s.blob),s.cache.name:sha(s.data)},'input build mismatch')
    bad=set(review['notComparable'])
    coverage={int(i):x for i,x in raw['coverage'].items() if int(i) in approved and not x['partial']}
    rows=[e for e in raw['edges'] if e[0] in coverage and e[1] not in bad]
    require(all(i in approved and not ({i,j}&bad) and len(s.entries[s.slots[j]])==1 for i,j,m,n in rows),'edge evidence')
    needed=set(coverage)|{j for i,j,m,n in rows}
    labels={n:raw['names'][str(n)] for n in sorted(needed)}
    require(all(labels[i]==s.signature(i) for i in labels),'name agreement')
    metrics=dict(decodableSources=len(coverage),sourcesWithEdges=len({i for i,j,m,n in rows}),
        targetNames=len({j for i,j,m,n in rows}),signatures=len(needed),edges=len(rows),
        uniquePairs=len({(i,j) for i,j,m,n in rows}),sites=sum(r[3] for r in rows),
        excludedRelations=len(raw['edges'])-len(rows),excludedSites=raw['summary']['filteredSites']-sum(e[3] for e in rows),
        byKind=Counter(e[2] for e in rows),otherSites={k:sum(v[k] for v in coverage.values())for k in ('sharedDest','indirect','unnamed')})
    save(out/'verified-calls.json',dict(summary=metrics,names=labels,edges=rows,coverage=coverage))
    with (out/'verified-calls.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.writer(f)
        w.writerow(['主调标签','主调类型与方法','被调标签','唯一匹配的方法','引用形式','静态位置数','主调边界'])
        for i,j,m,n in rows:w.writerow([i,labels[i],j,labels[j],m,n,coverage[i]['state']])
    return metrics

class Backwards:
    """从每个目标写入的浮点寄存器开始，沿窗口逆查；只保留来源标签。"""
    def __init__(self,s):
        self.s=s
        self.code=decode(s,s.find(BODY,'UpdateCorrect')[0])
        self.index={a.ip:k for k,a in enumerate(self.code)}
        self.labels={};self.args={}
        self.groups={}
        self.marks=[]
        self.parts={offset+4*i:prefix+axis for k,offset in s.field_layout(BONE).items()
                     for prefix in [dict(vctPos='P',vctRot='R',vctScl='S')[k]] for i,axis in enumerate('xyz')}
        self.bound=0
        for k,o in enumerate(self.code):
            if o.mnemonic!=M.CALL:continue
            a=o.near_branch_target
            opts=s.entries.get(a,[])
            candidates=[x for x in opts if s.owners[x]==BODY]
            if len(opts)==1:name=s.method_names[opts[0]]
            elif len(candidates)==1:name=s.method_names[candidates[0]]
            else:
                pos=s.offset(a)
                mini=list(Decoder(64,s.blob[pos:pos+12],ip=a))
                name='bin' if len(mini)>1 and mini[1].mnemonic==M.RET and mini[0].mnemonic in (M.ADDSS,M.MULSS,M.SUBSS) else 'other'
            self.labels[k]=name
            if name in ('TryGetValue','GetSrc','GetCorrectBoneInfo','CheckMask'):
                self.args[k]=self.arg(k)
            if name=='CheckMask':self.marks.append((k,self.args[k]))
            if name=='TryGetValue':
                # 只在目标查找成功的直线区间内认同相邻的设置器。
                cond=next(j for j in range(k+1,k+6) if self.code[j].mnemonic!=M.MOVSS)
                branch=self.code[cond+1]
                require(branch.mnemonic==M.JE and self.code[cond].mnemonic==M.TEST,'guard')
                end=self.index[branch.near_branch_target]
                self.groups[k]=(end,self.args[k])
    def arg(self,k):
        for op in reversed(self.code[k-18:k]):
            if op.mnemonic==M.CALL:break
            if op.op0_kind==O.REGISTER and op.op0_register==R.EDX:
                if op.mnemonic==M.XOR and op.op1_register==R.EDX:return 0
                if op.mnemonic==M.MOV and op.op1_kind==O.IMMEDIATE32:return op.immediate32
        raise ValueError('unresolved enum')
    @staticmethod
    def register(r):
        return RegisterExt.full_register(r) if R.EAX<=r<=R.R15D else r
    def memory(self,index,base,disp):
        if base==R.RIP:return frozenset()
        if base in (R.RSP,R.RBP):
            for k in range(index-1,-1,-1):
                op=self.code[k]
                if op.op0_kind!=O.MEMORY or op.memory_base!=base:continue
                off=disp-op.memory_displacement
                if off==0 or (off==4 and op.mnemonic==M.MOVSD):
                    return self.operand(k,off)
            raise ValueError('undefined local')
        tags=self.trace(index,base,0)
        out=set()
        for label in tags:
            # 返回的局部向量来自隐藏返回缓冲区。沿实际输入指针定位三个元素。
            if label.startswith('vector:'):
                point=int(label.split(':')[1])
                address=next(q for q in reversed(self.code[point-9:point]) if q.mnemonic==M.LEA and q.op0_register==R.RDX)
                out.update(self.memory(point,address.memory_base,address.memory_displacement+disp))
                out.update(self.trace(point,R.XMM2,0))
            else:
                require(label.startswith(('src/','corr/')) and disp in self.parts,'non-bone read')
                out.add(label+'/'+self.parts[disp])
        return frozenset(out)
    def operand(self,k,offset=0):
        o=self.code[k]
        if o.op1_kind==O.REGISTER:return self.trace(k,self.register(o.op1_register),offset)
        if o.op1_kind==O.MEMORY:return self.memory(k,o.memory_base,o.memory_displacement+offset)
        return frozenset()
    @lru_cache(None)
    def trace(self,index,reg,offset):
        for k in range(index-1,-1,-1):
            op=self.code[k]
            if op.mnemonic==M.CALL:
                name=self.labels[k]
                if reg==R.RAX:
                    if name=='op_Multiply':return frozenset(['vector:'+str(k)])
                    require(name in ('GetSrc','GetCorrectBoneInfo'),'identity')
                    return frozenset([('src/' if name=='GetSrc' else 'corr/')+str(self.args[k])])
                if reg==R.XMM0:
                    if name=='bin':return self.trace(k,R.XMM0,0)|self.trace(k,R.XMM1,0)
                    if name.startswith('get_'):return frozenset(['aux/'+name[4:]])
                    raise ValueError('unknown float result')
                if reg in (R.RCX,R.RDX,R.R8,R.R9,R.R10,R.R11,R.XMM1,R.XMM2,R.XMM3,R.XMM4,R.XMM5):
                    raise ValueError('volatile register crossed')
                continue
            if op.op0_kind!=O.REGISTER or self.register(op.op0_register)!=reg:continue
            if op.mnemonic in (M.CMP,M.TEST):continue
            if op.mnemonic in (M.XORPS,M.XOR):
                if op.op0_register==op.op1_register:return frozenset()
                return self.trace(k,reg,offset)|self.operand(k,offset)
            if op.mnemonic==M.DIVSS:return self.trace(k,reg,offset)|self.operand(k,offset)
            require(op.mnemonic in (M.MOV,M.MOVSS,M.MOVSD,M.MOVAPS,M.MOVD),'unclassified data source')
            return self.operand(k,offset)
        raise ValueError('no definition')
    def compare(self,primary):
        expected={(v['target'],v['axis']):frozenset(v['terms'])-{'literal'} for v in primary.out}
        masks={v['target']:v['mask'] for v in primary.out}
        actual={}
        tests=0
        expected_pairs={(i,k) for k,i in self.groups.values()}
        require(len(expected_pairs)==140,'guard windows')
        for k,name in self.labels.items():
            if not name.startswith('SetLocal'):continue
            windows=[(begin,target)for begin,(end,target)in self.groups.items() if begin<k<end]
            require(len(windows)==1,'setter coverage')
            begin,t=windows[0]
            mask=next(x for j,x in reversed(self.marks) if j<begin)
            require(masks[t]==mask,'mask grouping')
            prefix=name[len('SetLocal')]
            axes=name[-1].lower() if name[-1] in 'XYZ' else 'xyz'
            for slot,axis in enumerate(axes):
                label=(t,prefix+axis)
                require(label not in actual,'output collision')
                actual[label]=self.trace(k,R.XMM1+slot,0)
            tests+=1
        diff=[key for key in set(expected)|set(actual) if expected.get(key)!=actual.get(key)]
        require(not diff,'provenance disagrees '+str(diff[:8]))
        return dict(targetGuards=len(self.groups),setterSites=tests,componentSetsMatched=len(actual),
                    tagsMatched=sum(map(len,actual.values())),maskGroups=len(self.marks),disagreements=len(diff))

if __name__=='__main__':
    args=cli()
    s=Study(args.game)
    flows=Sources(s).solve()
    review,approved=dual(s)
    results=dict(backward=Backwards(s).compare(flows),decoders=review,published=publish(s,args.out,review,approved))
    save(args.out/'verification.json',results)
    print(json.dumps(results,indent=2))

