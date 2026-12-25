"""Build inventory.json from independent evidence in data/ and a fresh filesystem scan."""
from pathlib import Path, PurePosixPath
from collections import defaultdict,Counter
from argparse import ArgumentParser
import json, re, sys
from check_install import scan, ROOT
D = Path(__file__).resolve().parents[1] / 'data'
U = 'SamabakeScramble_Data/'
I = 'BepInEx/SamabakeScramble/interop/'
def read(name):
    return json.loads((D/(name+'.json')).read_text(encoding='utf-8-sig'))
ROOT_FILES={
'SamabakeScramble.exe':'Windows 启动入口，导入 UnityMain',
'UnityPlayer.dll':'Unity 原生引擎与播放器',
'GameAssembly.dll':'IL2CPP 游戏与托管代码的本机构建产物',
'baselib.dll':'Unity 底层平台库，被 GameAssembly 导入',
'UnityCrashHandler64.exe':'Unity 崩溃报告辅助程序',
'doorstop_config.ini':'Doorstop 配置，含目标程序集与 CoreCLR 路径',
'hid.dll':'Unity .NET 预加载器候选，实载路径待验证',
'[haro]+SS+Registry+Fixer.bat':'附带批处理，仅按名称记录，未执行'}
GENERAL={
'globalgamemanagers':'构建设置、场景路径与全局管理器',
'globalgamemanagers.assets':'全局脚本引用、着色器等共享对象',
'resources.assets':'内置 Resources 对象',
'RuntimeInitializeOnLoads.json':'启动初始化方法登记表',
'ScriptingAssemblies.json':'构建脚本程序集名称与类型码',
'boot.config':'Unity 运行参数',
'app.info':'厂商与产品名称',
'global-metadata.dat':'IL2CPP 元数据文件',
'lib_burst_generated.dll':'Burst 原生代码库',
'libOni.dll':'Oni 原生插件'}
GROUPS={'action':('日常行为','行动、日程与关系'),'adv':('剧情与命令','ADV 剧情与演出'),
'chara':('角色资源','角色部件与材质'),'craft':('场景创作资源','Craft 内容包'),
'custom':('角色制作','角色编辑器资源'),'etcetra':('公共资源','帮助与共用界面'),
'gamedata':('通用动作','人物动作资源'),'h':('H 场景','H 场景动画与配置'),
'hscene':('H 场景','H 场景参数'),'list':('列表与校正','物品列表及参数校正'),
'localization':('本地化','字体、文本和本地化界面'),'map':('地图环境','地图与环境'),
'sound':('声音','音频数据与设置')}
DESC={'ao':'饰物','bo':'角色与发型部件','co':'衣物','mt':'材质与纹理','thumb':'目录缩略图',
'clothes':'服装合成','hand':'手部','body':'身体','head':'头部','list':'列表与配置',
'motion':'动作','scenario':'剧情脚本','lit':'光照','fade':'画面过渡','prefabs':'预制体',
'eventcg':'事件图像','sprite':'界面图集','map':'地图','animation':'动作片段','coorde':'搭配',
'colorsample':'色板','presets':'人物或眼部预设','ui':'操作界面','anime':'动画','info':'信息表',
'thumbnail':'缩略图','item':'物件','help':'帮助','ik':'反向运动学','animator':'动画控制',
'scene':'场景','particle':'粒子','light':'灯光','data':'地图数据','collison':'碰撞',
'lightmapsettings':'光照贴图设置','common':'共用资源','characustom':'角色物品目录',
'customshape':'头身形变、骨骼映射与采样轨道','shapecorrect':'形变校正','shakecorrect':'动态校正',
'mouthpattern':'口型','bgm':'背景音乐','pcm':'语音','systemse':'系统音效','env':'环境音','se':'音效',
'paramator':'场景参数','setting':'声音设置'}
def classify(r,levels,prefabs,plugins):
    q=r['path']; a=q.split('/'); n=a[-1]
    if len(a)==1:
        return ('扩展启动' if n in ('doorstop_config.ini','hid.dll') else '程序入口', ROOT_FILES.get(n,'根目录附加文件'))
    if a[0]=='abdata':
        if len(a)==2:return '资源清单','AssetBundleManifest 路径和直接依赖表'
        group,desc=GROUPS.get(a[1],('其他内容','其他资源包'))
        sub=a[2] if len(a)>3 else n.split('.')[0].split('_')[0]
        if a[1]=='sound' and sub=='data': sub=a[3]
        if a[1]=='localization':return group,'语言组 '+a[2]+' / '+({'ui':'界面','defdata':'预置数据','font.unity3d':'字体','info.unity3d':'语言信息'}.get(a[3],a[3]))
        part=DESC.get(sub,desc)
        if sub=='list' and len(a)>4:part+=' / '+a[3]
        if sub in ('body','head','clothes') and len(a)>4:part+=' / '+a[3]
        return group,part
    if a[0]=='SamabakeScramble_Data':
        if n in levels:return '内置场景',levels[n] or '未登记 level，使用情况未知'
        if n.endswith('.resS'):return '流式资源',n[:-5]+' 的同名资源流'
        if n.startswith('sharedassets'):return '共享资源','场景共享对象表，实际引用见场景索引'
        if n in prefabs:return 'Addressables',prefabs[n]+' 预制体包'
        if a[1]=='StreamingAssets':return 'Addressables',{'catalog.json':'位置与提供器目录','settings.json':'运行时定位配置','link.xml':'代码裁剪保留规则'}.get(n,'流式资源')
        if a[1]=='Resources':return '共享资源','Unity 内置资源库'
        return '引擎与构建',GENERAL.get(n,'IL2CPP 随附数据' if a[1]=='il2cpp_data' else 'Unity 构建文件')
    if a[0]=='dotnet':return '扩展运行时',{'coreclr.dll':'Doorstop 指定的 CoreCLR','clrjit.dll':'.NET 即时编译器'}.get(n,'.NET 运行库与辅助文件')
    if a[0]=='BepInEx':
        if q in plugins:return ('补丁组件' if a[1]=='patchers' else '已记录插件'),plugins[q]
        if a[1]=='SamabakeScramble':
            if a[2]=='interop':return '互操作元数据',('游戏类型代理，重点分析入口' if n in ('Assembly-CSharp.dll','Assembly-CSharp-firstpass.dll','IL.dll') else '互操作程序集或生成标识')
            if a[2]=='unity-libs':return '引擎参考库','Unity 托管参考程序集'
            return '互操作元数据','互操作工具随附的元数据文件'
        return {'plugins':('插件附属文件','插件依赖、配置或附加内容'),
                'core':('扩展核心','BepInEx 核心及依赖'),
                'Translation':('翻译扩展','外挂翻译、字体或替换纹理'),
                'patchers':('补丁组件','预加载补丁附属文件'),
                'config':('扩展配置与日志','插件或框架配置'),
                'cache':('扩展配置与日志','加载器缓存')}.get(a[1],('扩展配置与日志','历史日志，仅代表记录时的运行情况'))
    if a[0]=='DefaultData':
        if a[1].isdigit():
            return '预置卡片','分组 '+a[1]+' / '+('女性' if a[3]=='female' else '男性')+('角色卡' if a[2]=='chara' else '服装卡')
        return '默认设置与素材',{'url':'服务配置，未读取内容','system':'系统预置','common':'预置背景或卡框','license.txt':'随附第三方许可'}.get(a[1],'默认数据')
    if a[0]=='UserData':
        return '本地用户数据',{'chara':'自定义角色卡','coordinate':'自定义服装卡','custom':'角色制作偏好','system':'本地身份与系统设置','save':'进度与存档辅助文件'}.get(a[1],'本地设置或用户文件')
    return '未分类','路径待核对'

def assemble(base):
    scene=read('scenes'); boot=read('boot')
    levels={item['file']:item['scene_name'] for item in scene['levels']}
    prefabs={item['file']:item['address'] for item in scene['addressables']['bundles']}
    plugins={p:item['name']+' / 日志第 '+str(item['log_line'])+' 行'
             for section in boot['correlation'].values() for item in section['by_log_event']
             for p in item['candidate_paths']}
    files={r['path']:r for r in base['files']}
    sha_counts=Counter(r['sha256'] for r in files.values() if r['sha256'])
    edges=set()
    def link(src,dst,kind):
        if src in files and dst in files:edges.add((src,dst,kind))
    for item in read('manifest-index'):
        src='abdata/'+item['path']
        link('abdata/'+item['manifest'],src,'清单登记')
        for target in item['dependencies']:link(src,'abdata/'+target,'包依赖')
    for item in scene['levels']+scene['shared_assets']+list(scene['build'][n] for n in ('global_assets','global_managers','resources_assets')):
        for target in item['externals']:link(U+item['file'],U+target.replace('Library/','Resources/'),'序列化引用')
        if item.get('scene_path'):link(U+'globalgamemanagers',U+item['file'],'场景登记')
    for file in prefabs:link(U+'StreamingAssets/aa/catalog.json',U+'StreamingAssets/aa/StandaloneWindows64/'+file,'目录登记')
    link('SamabakeScramble.exe','UnityPlayer.dll','PE 导入')
    link('GameAssembly.dll','baselib.dll','PE 导入')
    for key in ('General.target_assembly','Il2Cpp.coreclr_path'):link('doorstop_config.ini',boot['static']['doorstop'][key]['path'],'启动配置')
    for item in read('modules')['assemblies']:
        for other in item['references']:link(item['path'],I+other+'.dll','代理程序集引用')
    for q in plugins:link('BepInEx/LogOutput.log',q,'日志与元数据匹配')
    for q in files:
        if q.startswith('BepInEx/plugins/') and '/abdata/' in q:
            orig='abdata/'+q.split('/abdata/')[1]
            if orig in files and files[orig]['sha256'] and files[orig]['sha256']==files[q]['sha256']:link(q,orig,'同路径后缀且同内容')
    ins=Counter(e[1] for e in edges);outs=Counter(e[0] for e in edges)
    for q,r in files.items():
        r['root']=q.split('/')[0] if '/' in q else '根目录'
        r['ext']=PurePosixPath(q).suffix.lower() or '无扩展名'
        r['category'],r['purpose']=classify(r,levels,prefabs,plugins)
        r['outgoing']=outs[q];r['incoming']=ins[q]
        r['identical']=sha_counts.get(r['sha256'],None)
    folder_counts=Counter()
    for q in files:
        for parent in PurePosixPath(q).parents:folder_counts[str(parent)]+=1
    base['emptyFolders']=[p for p in base['folders'] if not folder_counts[p] and not any(x.startswith(p+'/') for x in base['folders'])]
    base['links']=sorted(edges)
    return base
if __name__=='__main__':
    arg=ArgumentParser(description=__doc__)
    arg.add_argument('root',type=Path,nargs='?',default=ROOT)
    arg.add_argument('--snapshot',type=Path)
    arg.add_argument('--out',type=Path,default=D/'inventory.json')
    ns=arg.parse_args()
    if ns.out.resolve().is_relative_to(ns.root.resolve()):sys.exit("Output must be outside installation")
    base=scan(ns.root) if not ns.snapshot else json.loads(ns.snapshot.read_text('utf-8-sig'))
    inv=assemble(base)
    ns.out.write_text(json.dumps(inv,ensure_ascii=False,indent=1),encoding='utf8')
    print(len(inv['files']),len(inv['folders']),inv['bytes'],Counter(r[2] for r in inv['links']))
