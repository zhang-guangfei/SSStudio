# /// script
# requires-python = ">=3.10"
# dependencies = ["pefile==2024.8.26","capstone==5.0.6"]
# ///
"""在已通过两次解码的关系中，选取编辑、搭配、渲染和存档的观察入口。"""
from contracts import *
def size_arg(s,part):
    cls='Character.Human'+part
    owner=s.field_layout(cls)['<human>k__BackingField']
    flag=s.field_layout('Character.Human')['<hiPoly>k__BackingField']
    source=unique(s,cls,'InitBaseCustomTexture'+part,['transform'])
    init=unique(s,'Character.CustomTextureCreate','Initialize',['width','height','format'])
    win=call_window(s,source,init)
    k=next(k for k,o in enumerate(win)if o[2:] == ('cmove','esi, ecx'))
    require(any(q[2:]==('mov','rbx, rcx') for q in win[:k-3]),'receiver')
    require(win[k-3][2]=='cmp' and mem(win[k-3][3])==('rax',flag) and win[k-3][3].endswith(', 0'),'hiPoly flag')
    require(any(x[2]=='mov'and x[3].startswith('rax, qword ptr [') and mem(x[3])==('rbx',owner) for x in win[k-12:k-3]),'human link')
    require(win[k-1][3].startswith('esi, ')and win[k-2][3].startswith('ecx, '),'size candidates')
    a,b=[scalar(x[3].split(', ')[1]) for x in [win[k-1],win[k-2]]]
    require(not any(x[3].startswith(('esi, ','rsi, '))for x in win[k+1:]),'changed size')
    require(win[-1][2:]==('mov','edx, esi') and win[-2][2:]==('mov','r8d, esi'),'width and height')
    return dict(source=source,part=part,hiPoly=a,low=b,formatArgument=0 if any(o[2:]==('xor','r9d, r9d')for o in win[-5:]) else None)
def eye(s):
    face='Character.HumanFace'
    i=unique(s,face,'SetShapeFaceValue',['index','value'])
    subtype=unique(s,face,'ChangeSettingEyeTilt',[])
    ops=s.ops(i)
    at=next(j for j,o in enumerate(ops)if dest(s,o)==subtype)
    x=next(j for j,o in enumerate(ops) if o[2:] ==('movsxd','rdi, edx'))
    num=s.enum('ChaFileDefine.FaceShapeIdx')['EyeTilt']
    cond=next(j for j,o in enumerate(ops) if o[2:]==('cmp','edi, '+hex(num)))
    require(x<cond<at and all(not o[3].startswith(('edi, ','rdi, ')) for o in ops[x+1:cond] if o[2] not in ('test','cmp')),'index input')
    require(ops[cond+1][2]=='jne' and branch_index(ops)[int(ops[cond+1][3],16)]==at+1,'eye guard')
    return dict(domain='face',id=num,enum='EyeTilt',source=i,branch=subtype)
def table_routes(s,panels):
    t=unique(s,'Character.HumanBody','UpdateShapeBodyValue',['table'])
    ops=s.ops(t)
    seq=[(a,b)for _,_,a,b in ops]
    start=seq.index(('lea','ecx, [rbx + 4]'))
    normal=unique(s,'Character.HumanBody','SetShapeBodyValue',['index','value','saveShape'])
    idx=next(j for j,o in enumerate(ops) if dest(s,o)==normal)
    require(('mov','edx, ebx') in seq[idx-6:idx],'ordinary index')
    expected=[('test','ecx, ecx'),('sub','ecx, 1'),('sub','ecx, 1'),('cmp','ecx, 1')]
    result=[]
    for order,pattern in enumerate(expected):
        at=start+1+2*order
        require(seq[at]==pattern and seq[at+1][0]=='je','index test')
        branch=branch_index(ops)[int(seq[at+1][1],16)]
        refs=[dest(s,x)for x in ops[branch:branch+8] if dest(s,x) is not None]
        require(len(refs)==1,'special method')
        num=order-4
        expected_method=next(v['method']for v in panels if v['domain']=='body'and v['id']==num)
        require(s.signature(refs[0])==expected_method,'different body branch')
        result.append(dict(index=num,to=refs[0],method=expected_method))
    return dict(source=t,ordinary=normal,negative=result)
def input_evidence(s,graph):
    def check_method(i,marker,op,literal,targets):
        require(str(i) in graph['coverage'] and marker in s.signature(i),'method signature')
        seq=s.ops(i)
        calls=[s.signature(j) for x in seq if (j:=dest(s,x))is not None]
        names=[next(n for n in calls if n.startswith(prefix+'('))for prefix in targets]
        numbers=[]
        for addr,z,m,ops in seq:
            if m!=op or 'rip' not in ops:continue
            match=re.search(r'rip ([-+]) (0x[0-9a-f]+)',ops)
            off=s.offset(addr+z+(1 if match[1]=='+' else -1)*int(match[2],16))
            numbers.append(struct.unpack_from('<f',s.blob,off)[0])
        require(len(numbers)==1 and abs(numbers[0]-literal)<1e-7,'numeric signal')
        return dict(method=i,numericSignal=literal,directNames=names)
    return dict(display=check_method(9146,'ConvertTextFromRate01','mulss',100,['System.Number.FormatInt32']),
        text=check_method(9485,'<EntryUndo>','divss',100,['System.Number.TryParseInt32','CharacterCreation.HumanCustom.EntryUndo']),
        scroll=check_method(9484,'<EntryUndo>','mulss',-.01,['CharacterCreation.HumanCustom.EntryUndo']))
def report(s,out):
    graph=json.loads((out/'verified-calls.json').read_text('utf8'))
    panels=json.loads((out/'contracts.json').read_text('utf8'))['panels']
    # 序号来自本版本方法索引，与内存地址无关。必须在已发布的关系内逐条匹配。
    samples=[
     ('面部与角度',[6720,6784,28787]),('面部与采样',[6720,71594,73410]),
     ('身体与采样',[6249,6250,7790,71594,73410]),('身体帧更新',[5933,6194,6252,7790]),
     ('面部帧更新',[5933,6721,71594]),('变形更新入口',[5696,5695]),
     ('穿搭覆盖',[5933,6194,6247,6554,6248,6250]),('读取覆盖',[6251,6555,6556]),
     ('搭配重载',[5929,5925,5923,6709,6713,5757,62375]),
     ('搭配重载',[5923,6214,6212,5757,62375]),
     ('服装材质',[5559,5757,62387]),('创建脸部纹理',[6697,5745,63718]),('创建身体纹理',[6199,5745,63718]),
     ('卡片读取',[7448,7438,7439,7451]),('卡片保存',[7433,7435,7436]),
     ('头发目录核对',[7448,7367,7672]),('衣物目录核对',[7439,7368,7669]),('饰品目录核对',[7439,7369,7672]),
     ('清单路径',[7676,7669,7668]),('装备目录',[5931,7669]),
     ('面部控件',[14940,12270,8328,8329,9146]),('身体控件',[13890,12270,8328,9139,9140]),
     ('数值输入',[9140,9114]),('指针按下',[9140,102023]),('指针释放',[9140,102026]),('滚轮',[9140,102028]),
     ('文本回调',[9485,9137]),('滚动回调',[9484,9137]),
     ('撤销按钮',[9255,9247,9254]),('重做按钮',[9258,9248,9254])]
    edges=defaultdict(list)
    for i,j,m,n in graph['edges']:edges[i,j].append((m,n))
    route=table_routes(s,panels)
    samples.extend([('覆盖表独立项 '+str(x['index']),[route['source'],x['to']])for x in route['negative']])
    for key in ['.AssignedWeights','.get_lstCtrl']:
        matches=[j for a,j in edges if a==5931 and s.signature(j).split('(')[0].endswith(key)]
        require(len(matches)==1,'equipment link')
        samples.append(('载入装备',[5931,matches[0]]))
    outrows=[]
    paths=[]
    for label,ids in samples:
        for a,b in zip(ids,ids[1:]):
            require((a,b) in edges,'relationship '+str((a,b)))
            for m,n in edges[a,b]:outrows.append([label,a,s.signature(a),b,s.signature(b),m,n])
        paths.append(dict(label=label,methods=ids))
    contract=dict(eye=eye(s),textures=[size_arg(s,v)for v in ('Face','Body')],tableRoutes=route,paths=paths,input=input_evidence(s,graph))
    save(out/'lifecycle.json',contract)
    with (out/'lifecycle.csv').open('w',encoding='utf-8-sig',newline='') as fp:
        w=csv.writer(fp)
        w.writerow(['主题','主调标签','主调方法','被调标签','目标方法','关系','引用位置数'])
        w.writerows(outrows)
    print(json.dumps({**contract,'paths':len(paths)},indent=1))
if __name__=='__main__':
    args=cli()
    report(Study(args.game),args.out)
