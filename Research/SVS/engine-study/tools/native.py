# /// script
# requires-python = ">=3.10"
# dependencies = ["pefile==2024.8.26","capstone==5.0.6"]
# ///
"""只读、面向本机 Unity 2021.3.33f1 x64 制作器的静态引用统计。

只读取现有的标准化元数据缓存及本机 PE 文件，不加载 DLL、不运行方法或接触进程。
结果不输出地址、机器码、汇编、源代码及素材。更换构建后必须重核结构和证据。
"""
from __future__ import annotations
import argparse,bisect,csv,hashlib,json,math,re,struct
from collections import Counter,defaultdict
from pathlib import Path
import pefile,capstone

BASE=Path(__file__).resolve().parents[1]
ROOT=Path(r'E:\ILLGAMES\SamabakeScramble')
def require(ok,why):
    if not ok:raise ValueError(why)
def save(file,obj):
    file.write_text(json.dumps(obj,indent=1,ensure_ascii=False,allow_nan=False)+'\n',encoding='utf-8')
def sha(data):return hashlib.sha256(data).hexdigest()
def editor(n):
    return n.startswith(('Character.','CharacterCreation.','ChaFileDefine','ChaAccessoryDefine','ChaListDefine',
                         'ILLGames.Unity.ShapeInfo','ILLGames.Unity.AnimationKeyInfo'))
def is_detail(n):
    return n.startswith(('Character.ShapeBodyInfoFemale','Character.ShapeHeadInfoFemale','Character.HumanBody',
        'Character.HumanFace','Character.HumanData','Character.HumanCloth','Character.HumanCoordinate',
        'Character.CustomTexture','Character.Extention.ShapeInfoExtention',
        'CharacterCreation.UI.View.Face.ShapeAllEdit','CharacterCreation.UI.View.Body.ShapeAllEdit',
        'CharacterCreation.InputSlider','CharacterCreation.HumanCustom',
        'ILLGames.Unity.ShapeInfo','ILLGames.Unity.AnimationKeyInfo'))

class Metadata:
    def __init__(self,root):
        self.cache=root/'BepInEx/SamabakeScramble/decrypted_global-metadata.dat'
        b=self.data=self.cache.read_bytes()
        require(struct.unpack_from('<II',b)==(0xfab11baf,29),'expected existing metadata cache v29')
        self.blocks=list(struct.iter_unpack('<II',b[8:256]))
        require(self.blocks[0][0]==256 and all(i+n<=len(b) for i,n in self.blocks),'header')
        self.images=self.table(20,'10i')
        self.types=self.table(19,'16i8HII')
        self.methods=self.table(5,'6i4H')
        self.params=self.table(10,'3i')
        self.fields=self.table(11,'3i')
        self.strings={}
        self.by_type={t[2]:j for j,t in enumerate(self.types)}
        require(len(self.by_type)==len(self.types),'type map')
        self.names=[self.type_name(j) for j in range(len(self.types))]
        start,size=self.blocks[7]
        size_used=size//12*12
        require(not any(b[start+size_used:start+size]),'field table padding')
        self.constants={i:(t,d) for i,t,d in struct.iter_unpack('<iii',b[start:start+size_used])}
        self.method_names=[self.string(t[0]) for t in self.methods]
        self.owners=[self.names[t[1]] for t in self.methods]
        self.by_owner=defaultdict(list)
        for j,n in enumerate(self.owners):self.by_owner[n].append(j)
        self.assemblies={self.string(t[0]):t for t in self.images}
        self.image_ids={}
        for name,x in self.assemblies.items():
            indices=[]
            for typ in range(x[2],x[2]+x[3]):
                t=self.types[typ]
                for j in range(t[9],t[9]+t[16]):
                    require(self.methods[j][1]==typ,'owner')
                    indices.append(j)
            require({self.methods[j][5] for j in indices}==set(range(0x06000001,0x06000001+len(indices))),'method numbering')
            self.image_ids[name]=indices
        require(sum(map(len,self.image_ids.values()))==len(self.methods),'image coverage')
    def table(self,i,fmt):
        pos,len_=self.blocks[i];fmt='<'+fmt
        require(len_%struct.calcsize(fmt)==0,'table size')
        return list(struct.iter_unpack(fmt,self.data[pos:pos+len_]))
    def string(self,i):
        if i not in self.strings:
            off,size=self.blocks[2];require(0<=i<size,'invalid metadata name')
            pos=off+i
            self.strings[i]=self.data[pos:self.data.index(0,pos,off+size)].decode()
        return self.strings[i]
    def type_name(self,j):
        t=self.types[j]
        parent=self.type_name(self.by_type[t[3]]) if t[3]>=0 else self.string(t[1])
        return (parent+'.'+self.string(t[0])).lstrip('.')
    def arguments(self,j):
        m=self.methods[j]
        return [self.string(self.params[k][0]) for k in range(m[3],m[3]+m[-1])]
    def signature(self,j):
        return self.owners[j]+'.'+self.method_names[j]+'('+','.join(self.arguments(j))+')'
    def find(self,name,method=''):
        return [i for i in self.by_owner[name] if not method or self.method_names[i]==method]
    def fields_for(self,n):
        i=self.names.index(n)
        typ=self.types[i]
        return [(k,self.string(self.fields[k][0])) for k in range(typ[8],typ[8]+typ[18])]
    def enum(self,n):
        # 对本专题的 Int32 枚举只需一、两字节长度及可选四字节形式。
        result={}
        for k,key in self.fields_for(n):
            if k not in self.constants:continue
            typ,d=self.constants[k]
            require(d>=0 and d<self.blocks[8][1],'constant data')
            p=self.blocks[8][0]+d
            b=self.data[p]
            if b<128:v=b
            elif b<192:v=int.from_bytes(self.data[p:p+2],'big')&0x3fff
            elif b<224:v=int.from_bytes(self.data[p:p+4],'big')&0x1fffffff
            else:raise ValueError('constant layout not covered')
            result[key]=(v>>1)^-(v&1)
        return result

class Study(Metadata):
    def __init__(self,root=ROOT):
        super().__init__(root)
        self.file=root/'GameAssembly.dll'
        self.blob=self.file.read_bytes()
        self.pe=pefile.PE(data=self.blob,fast_load=True)
        require(self.pe.FILE_HEADER.Machine==0x8664,'requires current x64 layout')
        self.base=self.pe.OPTIONAL_HEADER.ImageBase
        self.sections=self.pe.sections
        self.exec_ranges=[(self.base+s.VirtualAddress,self.base+s.VirtualAddress+s.SizeOfRawData)
                           for s in self.sections if s.Characteristics&0x20000000]
        self.slots=[None]*len(self.methods)
        self.entries=defaultdict(list)
        self.modules={}
        self._align()
        token=struct.pack('<Q',len(self.types))
        offsets=[m.start() for m in re.finditer(re.escape(token),self.blob)
                 if self.q(m.start()+16)==len(self.types)]
        require(len(offsets)==1,'field metadata array')
        self.member_table=self.offset(self.q(offsets[0]+8))
        self.unwind={}
        self.chains={}
        pd=self.pe.OPTIONAL_HEADER.DATA_DIRECTORY[3]
        start=self.offset(self.base+pd.VirtualAddress)
        for a,b,x in struct.iter_unpack('<III',self.blob[start:start+pd.Size]):
            if a and b>a:
                self.unwind[self.base+a]=self.base+b
                if x&1:continue
                p=self.offset(self.base+x)
                if (self.blob[p]>>3)&4:
                    at=p+4+((self.blob[p+2]+1)//2)*4
                    self.chains[self.base+a]=self.base+self.u(at)
        self.parents={}
        for segment,parent in self.chains.items():
            seen={segment}
            while parent in self.chains:
                require(parent not in seen,'bad unwind chain')
                seen.add(parent)
                parent=self.chains[parent]
            self.parents[segment]=parent
        self.starts=sorted(set(self.entries)|set(self.unwind))
        self.cs=capstone.Cs(capstone.CS_ARCH_X86,capstone.CS_MODE_64)
    def offset(self,va):
        for s in self.sections:
            gap=va-self.base-s.VirtualAddress
            if 0<=gap<s.SizeOfRawData:return s.PointerToRawData+gap
        raise IndexError('outside file-backed image')
    def virtual(self,off):return self.base+self.pe.get_rva_from_offset(off)
    def refs(self,va):
        return [m.start() for m in re.finditer(re.escape(struct.pack('<Q',va)),self.blob)]
    def q(self,off):return struct.unpack_from('<Q',self.blob,off)[0]
    def u(self,off):return struct.unpack_from('<I',self.blob,off)[0]
    def _align(self):
        # 已知此构建的模块数组按 ASCII 模块名排序，用全部模块的名称和表长双重核对。
        first='Assembly-CSharp.dll'
        candidates=[]
        for m in re.finditer(re.escape(first.encode()+b'\0'),self.blob):
            for x in self.refs(self.virtual(m.start())):
                if self.u(x+8)!=len(self.image_ids[first]):continue
                for at in self.refs(self.virtual(x)):
                    table=at-8*sorted(self.assemblies).index(first)
                    if any(self.u(j-8)==len(self.images) for j in self.refs(self.virtual(table))):candidates.append(table)
        require(len(candidates)==1,'module table matching failed')
        self.module_table=candidates[0]
        for i in range(len(self.images)):
            m=self.offset(self.q(self.module_table+8*i))
            n=self.offset(self.q(m))
            name=self.blob[n:self.blob.index(0,n)].decode()
            indices=self.image_ids[name]
            require(name not in self.modules and len(indices)==self.u(m+8),'module count')
            self.modules[name]=m
            if not indices:continue
            pv=self.q(m+16)
            try:arr=self.offset(pv)
            except IndexError:
                # 表完全在 PE 虚拟零填充段，无法从文件恢复单体条目。
                require(any(s.VirtualAddress+s.SizeOfRawData<=pv-self.base and
                       pv-self.base+len(indices)*8<=s.VirtualAddress+s.Misc_VirtualSize for s in self.sections),'invalid virtual array')
                continue
            for k in indices:
                code=self.q(arr+((self.methods[k][5]&0xffffff)-1)*8)
                self.slots[k]=code
                if code:
                    require(any(l<=code<h for l,h in self.exec_ranges),'non-executable entry')
                    self.entries[code].append(k)
        require(self.modules.keys()==self.image_ids.keys(),'module set')
    def coverage(self,i):
        a=self.slots[i]
        if a is None:return 'virtual'
        if not a:return 'empty'
        if len(self.entries[a])>1:return 'shared'
        return 'unwind' if a in self.unwind else 'leafCandidate'
    def field_layout(self,n):
        idx=self.names.index(n)
        start=self.offset(self.q(self.member_table+8*idx))
        return {name:self.u(start+i*4) for i,(k,name) in enumerate(self.fields_for(n))}
    def span(self,i):
        a=self.slots[i]
        if not a:return (0,0)
        j=bisect.bisect_right(self.starts,a)
        limit=self.starts[j] if j<len(self.starts) else a
        b=min(self.unwind.get(a,limit),limit)
        # 仅拼接与起点同属一条展开链、连续且没有独立方法入口的分段。
        while b not in self.entries and b in self.unwind and self.parents.get(b)==a:
            b=self.unwind[b]
        return a,b
    def ops(self,i):
        a,b=self.span(i)
        if not a or b<=a:return []
        start=self.offset(a)
        return list(self.cs.disasm_lite(self.blob[start:start+(b-a)],a))
    def inspect(self,i):
        state=self.coverage(i)
        if state not in ('leafCandidate','unwind'):return dict(state=state,edges=[])
        a,b=self.span(i)
        ops=self.ops(i)
        if not ops:return dict(state='unread',edges=[])
        # 无展开记录的紧邻入口只认连续的短直线叶子或尾调用。排除陷阱填充。
        if state=='leafCandidate':
            while ops and ops[-1][2]=='int3':ops.pop()
            if not ops or len(ops)>128 or ops[-1][2] not in ('jmp','ret') or any(o[2] in ('call','int3')for o in ops):
                return dict(state='unbounded',edges=[])
            state='leaf'
        edges=Counter();indirect=ambiguous=unknown=0
        for pc,size,mn,opr in ops:
            if mn not in ('call','jmp'):continue
            if not opr.startswith('0x'):
                indirect+=1
                continue
            target=int(opr,16)
            if a<=target<b:continue
            options=self.entries.get(target,())
            if len(options)==1:
                edges[(options[0],mn)]+=1
            elif len(options)>1:ambiguous+=1
            else:unknown+=1
        return dict(state=state,edges=[(t,m,n) for (t,m),n in edges.items()],sharedDest=ambiguous,indirect=indirect,
             unnamed=unknown,partial=bool(state=='unwind' and ops[-1][0]+ops[-1][1]!=b))


def signals(s):
    """Report sampling fingerprints and static evidence for the two UI dispatchers."""
    ac='ILLGames.Unity.AnimationKeyInfo.Controller'
    def find(ty,m,params=None):
        ids=[i for i in s.find(ty,m) if params is None or s.arguments(i)==params]
        require(len(ids)==1,ty+'.'+m)
        return ids[0]
    def intcalls(ops):
        return [int(op,16) for pc,z,m,op in ops if m in ('call','jmp') and op.startswith('0x')]
    def get_targets(ty,m):
        return set(intcalls(s.ops(find(ty,m))))
    floor=get_targets('System.Math','Floor')
    floor&=get_targets('UnityEngine.Mathf','FloorToInt')
    require(len(floor)==1,'floor target')
    rot=get_targets('UnityEngine.Mathf','LerpAngle')
    idx=find(ac,'GetInfo',['name','rate','pos','rot','scale','flags'])
    ops=s.ops(idx)
    constants=Counter()
    for addr,size,mn,op in ops:
        if mn!='movss' or 'rip' not in op:continue
        match=re.search(r'rip ([-+]) (0x[0-9a-f]+)',op)
        off=s.offset(addr+size+(1 if match[1]=='+' else -1)*int(match[2],16))
        f=struct.unpack_from('<f',s.blob,off)[0]
        if f in (180.0,360.0,1.0):constants[int(f)]+=1
    near=Counter(intcalls(ops))
    linked=0
    for va,n in near.items():
        if n!=3 or va not in s.unwind:continue
        sz=s.unwind[va]-va
        if not 0<sz<=256:continue
        off=s.offset(va)
        wrapped=list(s.cs.disasm_lite(s.blob[off:off+sz],va))
        if floor.intersection(intcalls(wrapped)) and any(t[2]=='cvttsd2si' for t in wrapped):linked+=n
    sampler=dict(rateMethod=s.signature(idx),floorCallsViaWrapper=linked,
                 angleHelperMatches=sum(n for va,n in near.items() if va in rot),
                 constants=constants,scalarMultiplications=sum(t[2]=='mulss' for t in ops),
                 scalarSubtractions=sum(t[2]=='subss' for t in ops))
    require(linked==3 and sampler['angleHelperMatches']>=1 and {180,360,1}<=constants.keys(),'sampling fingerprints')
    ui=[]
    for part in ['Face','Body']:
        owner='CharacterCreation.UI.View.'+part+'.ShapeAllEdit'
        setter=next(i for i in s.find(owner) if '<Setting>' in s.method_names[i] and s.arguments(i)==['index','value'])
        instructions=s.ops(setter)
        # 仅模拟以 index 为输入的整数分支，其他判定按两条路径分别检查。
        # 不运行任何目标文件，不解读保护、解锁或网络功能。
        require(not s.methods[setter][6]&16,'non-static')
        refs={t[0]:k for k,t in enumerate(instructions)}
        def dispatch(v):
            found=set()
            visited=set()
            stack=[(0,{'edx':v},None)]
            while stack:
                index,regs,zero=stack.pop()
                if index>=len(instructions):continue
                ident=(index,tuple(sorted(regs.items())),zero)
                if ident in visited:continue
                visited.add(ident)
                pc,z,mn,op=instructions[index]
                if mn in ('int3','ret'):continue
                if mn in ('je','jne','jmp','call') and op.startswith('0x'):
                    dest=int(op,16)
                    if mn in ('call','jmp') and dest not in refs:
                        targets=s.entries.get(dest,[])
                        if len(targets)==1 and s.owners[targets[0]]=='Character.Human'+part:
                            found.add(targets[0])
                        if mn=='jmp':continue
                        for r in ('eax','ecx','edx','r8d','r9d','r10d','r11d'):regs.pop(r,None)
                        zero=None
                    else:
                        require(dest in refs,'dispatch branch')
                        take=True if mn=='jmp' else None if zero is None else zero==(mn=='je')
                        if take is not False:stack.append((refs[dest],regs.copy(),zero))
                        if take:continue
                elif ', ' in op:
                    dst,src=op.split(', ',1)
                    known=regs.get(src)
                    if re.fullmatch(r'-?(0x[0-9a-f]+|\d+)',src):known=int(src,0)
                    if mn=='mov':
                        if known is not None:regs[dst]=known
                        else:regs.pop(dst,None)
                    elif mn=='lea':
                        expr=re.fullmatch(r'\[(rsi|rbx) \+ (\d+)\]',src)
                        origin=regs.get('e'+expr[1][1:]) if expr else None
                        if origin is not None:regs[dst]=origin+int(expr[2])
                        else:regs.pop(dst,None)
                    elif mn in ('cmp','sub','test','add'):
                        v0=regs.get(dst)
                        val=None if v0 is None or known is None else (v0&known if mn=='test' else v0+known if mn=='add' else v0-known)
                        zero=val==0 if val is not None else None
                        if mn in ('add','sub'):
                            if val is not None:regs[dst]=val
                            else:regs.pop(dst,None)
                    elif mn=='xor':
                        if dst==src:regs[dst]=0;zero=True
                        else:regs.pop(dst,None);zero=None
                stack.append((index+1,regs,zero))
            require(len(found)==1,'non-unique shape dispatch')
            return next(iter(found))
        for kind,t in [('ordinary','Idx'),('independent','DummyDefine.ID')]:
            for name,num in s.enum('ChaFileDefine.'+part+'Shape'+t).items():
                method=dispatch(num)
                ui.append(dict(domain=part.lower(),id=num,name=name,route=kind,dispatcher=s.signature(setter),method=s.signature(method)))
    require(len(ui)==97,'shape ids')
    return dict(sampling=sampler,dispatch=ui)

def inventory(s,out):
    selected=[j for mod in ['Assembly-CSharp.dll','IL.dll'] for j in s.image_ids[mod] if editor(s.owners[j])]
    def counts(ids):return dict(Counter(s.coverage(i) for i in ids))
    mods={nam:dict(records=len(ids),states=counts(ids)) for nam,ids in sorted(s.image_ids.items())}
    ptr=Counter()
    refs=[]
    observed=set()
    status={}
    label={}
    for j in selected:
        rec=s.inspect(j)
        tag=rec['state']
        ptr[tag]+=1
        if tag not in ('unwind','leaf'):continue
        observed.add(j)
        for dest,m,n in rec.pop('edges'):
            if not s.owners[dest].startswith(('Character.','CharacterCreation.','ChaFileDefine','ChaAccessoryDefine',
                      'ChaListDefine','ILLGames.Unity.','ILLGames.Extensions.Transform','UnityEngine.','System.IO.',
                      'MagicaCloth','UniRx.','AssetBundleManager','PngFile','BlockHeader','BlockData')):continue
            if s.owners[dest].startswith(('UnityEngine.Input','UnityEngine.Networking')):continue
            refs.append([j,dest,m,n])
            observed.add(dest)
        status[j]=rec
    for i in sorted(observed):label[i]=s.signature(i)
    detail=signals(s)
    detailsCounter=Counter()
    for k in status:
        for key in ['sharedDest','indirect','unnamed','partial']:
            detailsCounter[key]+=int(status[k][key])
    summary=dict(sources={s.file.name:sha(s.blob),s.cache.name:sha(s.data)},metadataVersion=29,images=len(s.images),
                 types=len(s.types),methods=len(s.methods),states=counts(range(len(s.methods))),distinctEntries=len(s.entries),
                 moduleCountsMatched=len(mods),unwindSegments=len(s.unwind),chainedSegments=len(s.parents),
                 editorScope=len(selected),editorCoverage=ptr,filteredPairs=len(refs),filteredSites=sum(r[3] for r in refs),
                 otherSites=detailsCounter)
    data=dict(summary=summary,modules=mods,names=label,edges=refs,coverage=status,**detail)
    save(out/'calls.json',data)
    with (out/'calls.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.writer(f)
        w.writerow(['主调标签','主调类型与方法','被调标签','唯一匹配的方法','引用形式','静态位置数','主调边界'])
        for i,j,m,n in refs:w.writerow([i,label[i],j,label[j],m,n,status[i]['state']])
    with (out/'dispatch.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.writer(f);w.writerow(['区域','ID','枚举名','分组','面板回调','同一回调中的方法分支'])
        for r in detail['dispatch']:w.writerow([r['domain'],r['id'],r['name'],r['route'],r['dispatcher'],r['method']])
    return summary

def cli():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('game',type=Path,nargs='?',default=ROOT)
    ap.add_argument('--out',type=Path,default=BASE/'data')
    args=ap.parse_args()
    require(not args.out.resolve().is_relative_to(args.game.resolve()),'write outside game installation')
    args.out.mkdir(exist_ok=True,parents=True)
    return args
if __name__=='__main__':
    args=cli()
    print(json.dumps(inventory(Study(args.game),args.out),indent=2))

