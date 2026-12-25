# /// script
# requires-python = ">=3.10"
# dependencies = ["UnityPy==1.25.4"]
# ///
"""CustomScene、编辑器 UI 预制件和本地化的只读索引。限 Unity 2021.3.33f1 这一构建。"""
from collections import defaultdict
from pathlib import Path
from hashlib import sha256
import argparse
import json
import re
import struct
import UnityPy

GROUPS = dict(zip("00_face 01_body 02_hair 03_clothes 04_accessory 05_easycustom 06_copy 07_profile editwindow file".split(),
                  "面部 身体 发型 服装 饰物 快速制作 复制搭配 角色设定 编辑窗 文件管理".split()))
TITLES = dict(zip("00_Fusion 01_FusionV2 02_ImageCustom CaptureFrame CategoryTop CharaGraphic ColorPicker ConfirmDialog MoveCorrectWindow ParameterWindow ThumbnailWindow charaFileControl cosFileControl 00_AcsSlot 00_Clothes 00_Hair".split(),
                  "快速融合 详细融合 通过形象制作 拍摄与保存 分类菜单 角色图像 颜色选择 确认对话框 位置校正 参数窗口 缩略图窗口 角色文件 搭配文件 饰物槽 服装槽 发型分区".split()))


def scripts(a):
    result = {}
    for o in a.objects.values():
        if o.type.name == 'MonoScript':
            t = o.read()
            result[o.path_id] = (t.m_AssemblyName, ".".join(filter(None,[t.m_Namespace,t.m_ClassName])))
    return result


def scan(a, sc, builtin=False):
    """按 Transform 和 m_GameObject 还原父子关系，路径只供显示，ID 是字符串。"""
    nodes, parents, owners, comps, trees = {}, {}, {}, {}, {}
    for i,o in a.objects.items():
        if o.type.name == 'GameObject':
            t = o.read()
            nodes[i] = dict(id=str(i), name=t.m_Name, activeSelf=bool(t.m_IsActive), scripts=[])
        elif o.type.name in ('Transform','RectTransform'):
            t = o.read()
            owners[i] = t.m_GameObject.m_PathID
            parents[owners[i]] = t.m_Father.m_PathID
        elif o.type.name == 'MonoBehaviour':
            t = o.read_typetree(check_read=not builtin)
            ref = t['m_Script']
            assert ref['m_FileID']==int(builtin)
            assembly, script = sc[ref['m_PathID']]
            owner = owners[i] = t['m_GameObject']['m_PathID']
            if not owner: continue
            comps[i] = dict(id=str(i), script=script, assembly=assembly, scriptId=str(ref['m_PathID']), enabled=bool(t['m_Enabled']))
            trees[i] = t
    assert nodes.keys()==parents.keys()
    for i,v in comps.items():
        nodes[owners[i]]['scripts'].append(v)
    roots = {}
    for i,n in nodes.items():
        line = [i]
        while parents[line[-1]]:
            p = owners[parents[line[-1]]]
            assert p not in line
            line.append(p)
        roots[i] = line[-1]
        n['parent'] = str(line[1]) if len(line)>1 else None
        n['path'] = '/'.join(nodes[p]['name'] for p in reversed(line))
    return nodes, comps, trees, owners, roots


def string_pairs(raw):
    # 只匹配相邻两段 4 字节对齐、长度前缀的短 ASCII 字符串。
    def short(pos):
        n, = struct.unpack_from('<i', raw, pos)
        if not (0<n<=80 and pos+4+n<=len(raw)):
            return '',pos
        s = raw[pos+4:pos+4+n]
        return (s.decode() if re.fullmatch(rb'[a-zA-Z0-9_./]+',s) else ''), (pos+7+n)&~3
    for pos in range(32,len(raw)-7,4):
        key,end = short(pos)
        if key.endswith('.unity3d') and end+4<len(raw):
            target,_ = short(end)
            if target:
                yield dict(offset=pos, key=key, target=target)


def audit(root):
    sources = []
    def load(relative):
        data = (root/relative).read_bytes()
        sources.append(dict(file=relative,bytes=len(data),sha256=sha256(data).hexdigest()))
        env = UnityPy.load(data)
        assert len(env.assets)==1
        return env.assets[0]
    d = 'SamabakeScramble_Data/'
    global_scripts = scripts(load(d+'globalgamemanagers.assets'))
    scene = load(d+'level3')
    assert scene.externals[0].path=='globalgamemanagers.assets'
    ns,cs,ts,os,rs = scan(scene, global_scripts, True)
    hc, = [i for i,c in cs.items() if c['script']=='CharacterCreation.HumanCustom']
    raw_human=scene.objects[hc].get_raw_data()
    human = dict(**cs[hc], gameObject=str(os[hc]), path=ns[os[hc]]['path'],
                 pairs=list(string_pairs(raw_human)),candidateRefs=[])
    # 仅记录能填满 12 字节并解析为场景内 CharacterCreation 组件的候选 PPtr。
    for pos in range(32,len(raw_human)-11,4):
        f,j=struct.unpack_from('<iq',raw_human,pos)
        if f==0 and j in cs and cs[j]['script'].startswith('CharacterCreation.'):
            human['candidateRefs'].append(dict(offset=pos,id=str(j),script=cs[j]['script'],path=ns[os[j]]['path']))
    # 通过编辑器包的同类字段布局检查内置场景的本地化指针和长度。
    loc = {}
    for rev in ['100_00','100_01']:
        a = load('abdata/localization/02/ui/5/'+rev+'.unity3d')
        for o in a.objects.values():
            if o.type.name=='MonoBehaviour':
                t=o.read_typetree()
                if 'Params' in t:
                    cid=int(t['m_Name'].split('_')[0])
                    loc[rev,cid]={p['ID']:p['Text'] for p in t['Params']}
    shapes=[dict(domain=domain,id=idx,label=label,alternative=loc.get(('100_01',cat),{}).get(idx))
            for domain,cat in [('face',200),('body',201)] for idx,label in sorted(loc['100_00',cat].items())]
    decorations=[]
    for i,c in cs.items():
        if c['script']!='Localize.Translate.UIBinder':continue
        raw=scene.objects[i].get_raw_data()
        sid,cat,n=struct.unpack_from('<iii',raw,32)
        assert (sid,cat)==(5,0) and len(raw)==44+n*12
        for file,bid in struct.iter_unpack('<iq',raw[44:]):
            assert not file and cs[bid]['script']=='Localize.Translate.UIBindData'
            child=scene.objects[bid].get_raw_data()
            idx,f,target=struct.unpack('<iiq',child[32:])
            assert not f and (not target or target in ns)
            decorations.append(dict(binder=str(i),binding=str(bid),target=str(target),path=ns[os[bid]]['path'],
                                    localId=idx,label=loc['100_00',cat].get(idx)))
    ui=load('abdata/custom/ui.unity3d')
    nodes,comps,trees,owners,roots=scan(ui,scripts(ui))
    byfile={p.m_PathID:k.split('/ui/')[-1] for k,p in sorted(ui.container.items())}
    assert set(roots.values())==set(byfile)
    names={nodes[k]['name']:k for k in byfile}
    assert len(names)==len(byfile)
    direct={p['target']:p for p in human['pairs']}
    assert direct.keys()<=names.keys()
    for p in human['pairs']:
        p['file']=byfile[names[p['target']]]
    def path(i):
        return nodes[owners[i]]['path']
    def component(i):
        return dict(id=str(i),path=path(i),script=comps[i]['script'])
    def unique(s):
        i,=[i for i,c in comps.items() if c['script']==s]
        return i
    top=names['CategoryTop']
    mt=next(trees[i] for i,c in comps.items() if owners[i]==top and c['script']=='Localize.Translate.UIBinder')
    assert (mt['_sceneID'],mt['_category'])==(5,5)
    labels=defaultdict(list)
    for ref in mt['_binds']:
        bid=ref['m_PathID']
        if not bid:continue
        idx=trees[bid]['ID']
        ancestor=nodes[owners[bid]]['parent']
        while ancestor:
            labels[int(ancestor)].append((idx,loc['100_00',5].get(idx)))
            ancestor=nodes[int(ancestor)]['parent']
    bindings=defaultdict(list)
    for i,c in comps.items():
        if c['script'] not in ('CharacterCreation.CategoryViewBinder','CharacterCreation.CategoryViewBinderUnion'):continue
        assert roots[owners[i]]==top
        related=labels[owners[i]]
        key=trees[i]['file']
        assert key in names
        bindings[key].append(dict(**component(i),fileKey=key,bundle=trees[i].get('_bundle'),labels=related))
    assert set(bindings).isdisjoint(direct)
    prefabs=[]
    for index,file in byfile.items():
        name=nodes[index]['name']
        members=[i for i,c in comps.items() if roots[owners[i]]==index]
        ctrl=[i for i in members if owners[i]==index and comps[i]['script'].startswith('CharacterCreation.')]
        fields={comps[i]['script']:[k for k in trees[i] if not k.startswith('m_')] for i in ctrl}
        ids=[trees[i]['_category'] for i in members if comps[i]['script']=='Localize.Translate.UIBinder']
        binders=sorted(bindings.get(name,[]), key=lambda b:re.sub(r'\d+',lambda m:m[0].zfill(4),b['path']))
        titles=[t for b in binders for _,t in b['labels'] if t]
        title=TITLES.get(name,titles[0] if titles else name)
        prefabs.append(dict(file=file,rootId=str(index),name=name,group=GROUPS.get(file.split('/')[0],'通用'),title=title,
            script=next((k for k in fields if not k.endswith('.HairCommon')),None),fields=list(dict.fromkeys(k for ks in fields.values() for k in ks)),
            rootFields=fields,objects=sum(k==index for k in roots.values()),behaviours=len(members),categories=ids,
            sliders=sum(comps[i]['script']=='UnityEngine.UI.Slider' for i in members),binders=binders,
            source='CategoryTop' if binders else 'HumanCustom' if name in direct else 'EditWindow'))
    param=unique('CharacterCreation.UI.ParameterWindow')
    original=trees[param]['_inputSliderButtonPool']['_original']['m_PathID']
    assert comps[original]['script']=='CharacterCreation.InputSliderButton'
    targets={k:component(v['m_PathID']) for k,v in trees[original].items() if k.startswith('_')}
    slider=trees[int(targets['_slider']['id'])]
    pool=dict(window=component(param),template=component(original),targets=targets,
              slider={k:slider[k] for k in ('m_MinValue','m_MaxValue','m_WholeNumbers','m_Value')},
              persistentCalls=len(slider['m_OnValueChanged']['m_PersistentCalls']['m_Calls']))
    focus=[]
    for s in ['Face_07','Body_09']:
        cid=unique('CharacterCreation.UI.'+s)
        edit=trees[cid]['_shapeAllEdit']
        def lookup(v):
            idx=v['m_PathID']
            return dict(id=str(idx),path=path(idx),type=comps[idx]['script'] if idx in comps else ui.objects[idx].type.name)
        focus.append(dict(**component(cid),refs={k:lookup(v.get('_root',v)) for k,v in edit.items()}))
    summary=dict(sceneObjects=len(ns),sceneBehaviours=len(cs),sceneLabels=len(decorations),uiObjects=len(nodes),
                 uiBehaviours=len(comps),prefabs=len(prefabs),humanPairs=len(direct),boundPrefabs=len(bindings),
                 binders=sum(map(len,bindings.values())),uiSliders=sum(p['sliders'] for p in prefabs),
                 uiInputSliderButtons=sum(c['script']=='CharacterCreation.InputSliderButton' for c in comps.values()),
                 shapeLabels=len(shapes))
    return dict(summary=summary,files=sources,human=human,pool=pool,shapePanels=focus,prefabs=prefabs,shapes=shapes,
                sceneNodes=sorted(ns.values(),key=lambda n:n['path']),sceneLabels=decorations)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('game',nargs='?',type=Path,default=Path(r'E:\ILLGAMES\SamabakeScramble'))
    p.add_argument('--out',type=Path,default=Path(__file__).resolve().parents[1]/'data'/'scene.json')
    args=p.parse_args()
    if args.out.resolve().is_relative_to(args.game.resolve()):p.error('输出必须位于游戏安装目录之外')
    result=audit(args.game)
    args.out.parent.mkdir(exist_ok=True,parents=True)
    args.out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8',newline='\n')
    print(result['summary'])

