# /// script
# requires-python = ">=3.10"
# dependencies = ["pefile==2024.8.26","capstone==5.0.6"]
# ///
"""校验特定界面分组、参数分支、搭配刷新及保存标志。只记录接口契约证据。"""
from flow import *
def unique(s,ty,name,args):
    candidates=[j for j in s.find(ty,name) if s.arguments(j)==args]
    require(len(candidates)==1,ty+' '+name+' missing overload')
    return candidates[0]
def signed(x):return (x+2**31)%2**32-2**31
def dest(s,op):
    pc,sz,m,o=op
    if m not in ('call','jmp') or not o.startswith('0x'):return
    ids=s.entries.get(int(o,16),[])
    return ids[0] if len(ids)==1 else None

def panels():
    p=BASE/'data'/'panels.json'
    if p.exists():return json.loads(p.read_text('utf8'))
    previous=BASE.parent/'editor-study'/'data'
    sc=json.loads((previous/'scene.json').read_text('utf8'))
    api=json.loads((previous/'api.json').read_text('utf8'))
    ty={x['name']:x for x in api['types']}
    mapping={}
    for pf in sc['prefabs']:
        if pf['group'] not in ('身体','面部'):continue
        for f in ty[pf['script']]['properties']:
            if f['type'].startswith(('CharacterCreation.UI.View.Face.','CharacterCreation.UI.View.Body.')) and f['name'] in pf['fields']:
                mapping[f['type']]=dict(panel=pf['script'],caption=pf['title'],field=f['name'],prefab=pf['name'],editor=f['type'])
    save(p,mapping)
    return mapping

def groups(s,data):
    links=panels()
    t='CharacterCreation.HumanCustom.TitleIndex'
    title_ctors={}
    for j in s.find(t,'.ctor'):
        m=s.methods[j]
        if m[-1]!=1:continue
        title_ctors[j]=s.names[s.by_type[s.params[m[3]][2]]]
    require(len(title_ctors)==4,'four enum overloads')
    assignments={}
    direct=0
    for n,js in s.by_owner.items():
        if not n.startswith(('CharacterCreation.UI.View.Face.','CharacterCreation.UI.View.Body.','CharacterCreation.HumanCustom.')):continue
        for j in js:
            if '<.cctor>' not in s.method_names[j]:continue
            seq=s.ops(j);vals=[];used=set()
            for k,o in enumerate(seq):
                to=dest(s,o)
                if to not in title_ctors:continue
                arg=imm(seq,k)
                require(arg is not None,'constructor uses another expression')
                vals.append(signed(arg));used.add(title_ctors[to])
            if not vals:continue
            require(len(used)==1,'mixed')
            e=next(iter(used));domain='face' if '.Face' in e else 'body'
            owner=n.split('.<>c')[0]
            fields=[(field,x) for field,x in s.field_layout(owner).items() if field.endswith('Indexs') and not field.startswith('_')]
            order=int(s.method_names[j].split('_')[-1])
            if vals[0]>=0:
                require(owner in links and len(fields)>order,'unknown shape panel')
                ui=links[owner]
                # 名称与分支的顺序关联另作标示，不能由此推导运行 UI 顺序。
                member=sorted(fields,key=lambda x:x[1])[order][0]
                direct+=len(vals)
            else:
                ui=dict(panel='',caption='独立参数',field='',prefab='',editor=owner)
                member=''
            for rank,v in enumerate(vals,1):
                key=domain,v
                require(key not in assignments and v in s.enum(e).values(),'duplicate group member')
                assignments[key]=dict(**ui,memberCandidate=member,factory=s.signature(j),groupIds=vals,ordinal=rank,enum=e)
    require(direct==91 and len(assignments)==97,'coverage of ordinary and separate IDs')
    output=[]
    for p in data['params']:
        key=p['domain'],p['id']
        group=assignments[key]
        output.append({k:p[k] for k in ['domain','id','name','path','label','method','dispatcher']}|group)
    return output

def call_window(s,caller,target):
    ops=s.ops(caller)
    sites=[k for k,o in enumerate(ops) if dest(s,o)==target]
    require(len(sites)==1,s.signature(caller)+' -> '+s.signature(target))
    k=sites[0]
    return ops[:k]
def boolean_arg(ops,reg):
    for _,_,m,op in reversed(ops[-14:]):
        if m in ('call','jmp'):break
        if op==reg+'d, '+reg+'d' and m=='xor':return False
        if op==reg+'b, 1' and m=='mov':return True
        if op.startswith((reg+'b, ',reg+'d, ',reg+', ')):break
    raise ValueError(reg+' literal flag not found')
def cover(s):
    ty='Character.HumanBody'
    get=unique(s,ty,'GetShapeBodyValue',['index','original','useCover'])
    set_=unique(s,ty,'SetShapeBodyValue',['index','value','saveShape'])
    common='CharacterCreation.UI.View.'
    specials=[]
    for part in ['Face','Body']:
        name=common+part+'.ShapeAllEdit'
        g=next(j for j in s.find(name) if s.method_names[j].startswith('<Setting>') and s.arguments(j)==['index'])
        table=s.field_layout('Character.HumanData'+part)
        fieldNames={v:k for k,v in table.items() if k in ('eyebrowWidth','eyebrowHeight','bustSoftness','bustSoftness2','bustWeight','areolaSize')}
        loads=[(k,mem(op)[1]) for k,(_,_,mn,op) in enumerate(s.ops(g)) if mn=='movss' and op.startswith('xmm0, dword ptr [')
              and re.search(r'\[(?:rdi|rbx) \+ ',op)]
        values=[fieldNames[v] for k,v in loads if v in fieldNames]
        require(set(values)==set(fieldNames.values()),'property cross reference')
        specials.append(dict(domain=part.lower(),getter=s.signature(g),fields=values))
        if part=='Body':
            win=call_window(s,g,get)
            joint=dict(original=boolean_arg(win,'r8'),useCover=boolean_arg(win,'r9'))
    cases=[]
    for name,args in [('SetShapeBodyValueInBody',['index','value']),('UpdateShapeBodyValue',[]),('UpdateShapeBodyValue',['table'])]:
        i=unique(s,ty,name,args)
        win=call_window(s,i,set_)
        cases.append(dict(caller=s.signature(i),saveShape=boolean_arg(win,'r9')))
    require([c['saveShape'] for c in cases]==[True,True,False] and not any(joint.values()),'cover call flags')
    return dict(uiGet=joint,callers=cases,checkedFields=specials)
def reload(s):
    ty='Character.Human.ReloadParameter'
    field=s.field_layout(ty)['Coordinate']
    cctor=s.ops(s.find(ty,'.cctor')[0])
    ms=[k for k,(_,_,mn,op) in enumerate(cctor) if mn=='mov' and op.startswith('qword ptr [rcx + ') and mem(op)[1]==field]
    require(len(ms)==1,'coordinate static')
    k=ms[0]
    require(cctor[k-1][3].startswith('rax, qword ptr [rsp + ') and cctor[k-2][3].startswith('dword ptr [rsp + ') and mem(cctor[k-2][3])==mem(cctor[k-1][3]),'static flag load')
    literal=int(cctor[k-2][3].split(', ')[1],0)
    flags=s.enum('Character.Human.ReloadFlags')
    noarg=unique(s,'Character.Human','ReloadCoordinate',[])
    parameter=unique(s,'Character.Human','Reload',['parameter'])
    seq=call_window(s,noarg,parameter)
    require(any(mn=='add' and op=='rdx, '+hex(field) for pc,z,mn,op in seq[-6:]),'default preset')
    overload=unique(s,'Character.Human','ReloadCoordinate',['flags'])
    reload_ops=s.ops(overload)
    methods=[]
    for k,(_,_,mn,op) in enumerate(reload_ops):
        if mn!='test' or not op.startswith('dil, '):continue
        value=int(op.split(', ')[1],0)
        ctrl=reload_ops[k+1]
        require(ctrl[2].startswith('j'),'reload flag branch')
        end=branch_index(reload_ops)[int(ctrl[3],16)]
        targets=[dest(s,t) for t in reload_ops[k+2:end]]
        targets=[s.signature(j) for j in targets if j is not None]
        methods.append(dict(mask=value,flag=invert(flags)[value],methods=targets))
    require(literal==flags['All'] and len(methods)==5,'coordinate reload')
    return dict(enumCoorde=flags['Coorde'],coordinatePreset=literal,flags=methods)
def save_flags(s):
    ty='Character.HumanData'
    r=s.enum(ty+'.LoadFileInfo.Flags');w=s.enum(ty+'.SaveFileInfo.Flags')
    before=unique(s,ty,'SaveCharaFileBeforeAction',['path','action'])
    stream=unique(s,ty,'SaveFile',['st','flags'])
    win=call_window(s,before,stream)
    written=imm(win,len(win),'r8d')
    require(written==w['Default']==511,'file path save')
    reader=unique(s,ty,'LoadFile',['br','flags'])
    ops=s.ops(reader)
    # 验证寄存器参数被保留到局部，再由位检查分支决定是否到达 Status.Copy。
    home=mem(ops[0][3])[1]
    stack=home+8*sum(x[2]=='push' for x in ops[:10])+int(ops[9][3].split(', ')[1],0)
    require(ops[0][3].endswith(', r8d') and ops[9][2]=='sub','flags source')
    st=next(k for k,(_,_,mn,op) in enumerate(ops) if mn=='test' and op=='dil, '+hex(r['Status']))
    require(mem(ops[st-1][3])==('rsp',stack) and ops[st-1][3].startswith('edi, '),'status flag')
    branch=ops[st+1]
    require(branch[2] in ('jbe','je'),'status branch')
    stop=branch_index(ops)[int(branch[3],16)]
    copy=[dest(s,x) for x in ops[st+2:stop]]
    require(any(j is not None and s.owners[j]=='Character.HumanDataStatus' and s.method_names[j]=='Copy' for j in copy),'status Copy')
    writer=s.ops(unique(s,ty,'SaveFile',['bw','flags']))
    writer_bits=[int(op.split(', ')[1],0) for _,_,mn,op in writer if mn=='test' and re.fullmatch(r'r14[bd], (0x[0-9a-f]+|\d+)',op)]
    require(sorted(writer_bits)==[1<<q for q in range(9)],'writer bits')
    return dict(defaultRead=r['Default'],editRead=r['Edit'],defaultWrite=w['Default'],observedPathWrite=written,
                copyGuard=r['Status'],writerBits=writer_bits)

def report(s,out):
    d=json.loads((out/'flow.json').read_text('utf8'))
    panels_=groups(s,d)
    results=dict(panels=panels_,cover=cover(s),reload=reload(s),save=save_flags(s))
    save(out/'contracts.json',results)
    with (out/'panels.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.writer(f)
        w.writerow('区域 编号 中文名 枚举 组构造器 组内构造顺序 同组编号 预制体 脚本字段 编辑器 分组成员候选 读卡路径候选 编辑总面板回调分支'.split())
        for v in panels_:
            w.writerow([v['domain'],v['id'],v['label'],v['name'],v['factory'],v['ordinal'],' '.join(map(str,v['groupIds'])),v['prefab'],v['field'],v['editor'],v['memberCandidate'],v['path'],v['method']])
    return {k:v for k,v in results.items()if k!='panels'}
if __name__=='__main__':
    args=cli()
    print(json.dumps(report(Study(args.game),args.out),indent=1))
