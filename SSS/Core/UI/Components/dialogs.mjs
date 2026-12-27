import {esc,icon} from './icons.mjs';
import {btn,plain,field,options,emptyMsg,note,stack,kindIcon,kindName,statusBadge,paramName} from '../Advanced/panels.mjs';
import {visibleSize,extension} from '../../Automation/Validation/inspection.mjs';
import {slotName,lerpRule} from '../../Shared/document.mjs';
import {params} from '../../IO/Cards/cards.mjs';
export const dateLabel=value=>new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date(value));
const entry=(act,symbol,title,subtitle='',ref='',disabled=false)=>'<button class="flat menu-entry" data-act="'+act+'" data-ref="'+esc(ref)+'"'+(disabled?' disabled':'')+'>'+icon(symbol,18)+'<span>'+esc(title)+(subtitle?'<small>'+esc(subtitle)+'</small>':'')+'</span></button>';
const divider='<div class="menu-line"></div>';
export function menuHTML(action,{doc,sel,assembly,lib,developer}){
 const has=assembly.visible;
 if(action==='settings')return '<div class="settings-caption">高级工具</div>'+
  entry('workspace','Database','全部资产','查找原件、配方与引用','catalog')+
  entry('advanced','Layers','角色装配','部件、骨骼与实时检查图层','assets')+
  entry('workspace','FileDown','验证与导出','检查角色，导出 GLB、人物卡与图像','delivery')+divider+
  '<div class="settings-caption">快捷入口</div><div class="ws-shortcuts">'+
  entry('library','FolderOpen','选取原件')+entry('advanced','Bone','形态键','','shape')+
  entry('advanced','Palette','材质','','materials')+entry('advanced','SunMedium','灯光','','light')+
  entry('debug-tools','ScanEye','场景调试')+'</div>'+divider+
  '<button class="flat menu-entry" data-act="developer" role="switch" aria-label="开发者模式" aria-checked="'+developer+'">'+
   icon('Braces')+'<span>开发者模式<small>显示款式编号、网格统计与机位参数</small></span><i class="developer-switch" aria-hidden="true"></i></button>'+
  divider+entry('help','CircleHelp','操作帮助');
 if(action==='import')return (matchMedia('(max-width:420px)').matches?entry('new','FilePlus2','新建角色')+divider:'')+entry('model','Box','模型部件','装入'+slotName(sel)+' · GLB / glTF / OBJ')+
  entry('whole-model','FileBox','Blender 整体模型','打开为独立装配 · GLB / glTF / OBJ')+
  (typeof __CA_START__!=='undefined'&&__CA_START__?.looks?entry('builtin-00','ScanFace','载入内置 00 号','保留已保存的版本'):'')+
  entry('default-settings','ScanFace','默认人物','设置或恢复新建角色的起点')+
  entry('fit-reference','ScanFace','参考图拟合','手动标注正面或侧面，拟合人物参数','',!has)+
  entry('card','FileImage','角色卡、形态参数或装配单','PNG / JSON')+entry('open-pack','PackageOpen','运行包或移交包','ZIP · 校验并装入整套资产')+
  (lib?.local?'':entry('open-release','Package','打开本机发布版','读取 samabaka 资产库的当前版本'))+divider+
  entry('batch','FolderPlus','批量登记资产','添加到库中，保留当前装配')+
  entry('texture','ImagePlus','贴图','PNG / JPEG / WebP')+entry('profile','FileJson','联动与灯光配置','charaAuto.Profile · JSON');
 if(action==='export')return entry('workspace','FileDown','验证与导出','GLB 完整版、极简版与全部格式','delivery')+divider+
  (doc.card||doc.library?.id==='samples-0000'&&typeof __CA_START__!=='undefined'&&__CA_START__?.svCard?entry('save-original','FileImage','SVS 互通角色卡','SVChara PNG · 形态、外观与三套搭配'):'')+
  entry('save-card','Copy','charaAuto 工程卡','含动作与灯光设置，依赖本地原件','',!has)+
  entry('save-shape','SlidersHorizontal','形态参数','97 项数值 · 不含模型、姿势和灯光','',
   !params.every(({key})=>doc.values[key]>=0&&doc.values[key]<=1))+
  entry('save-project','FileJson','装配单','JSON 参数与资源编号')+
  entry('save-pack','Package','完整移交包','ZIP · 包含当前引用的全部原件','',!has)+
  entry('audit','ListChecks','来源与缺件检查','按原件摘要核对 11 项需求')+
  entry('save-profile','SlidersHorizontal','参数与灯光配置','JSON · 可用于其他装配')+
  divider+
  entry('save-model','Box','基础 GLB',doc.parts.length===1&&!doc.parts[0].hidden.length?'可见模型、蒙皮、形态键及内嵌动作':'可见装配、蒙皮及形态键，不含动作','glb',!has)+
  entry('save-model','Triangle','导出 OBJ','当前形状与 UV，仅静态网格','obj',!has)+
  entry('showcase','LayoutGrid','人物三视图','同一比例 · 正面、右侧、背面','',!has)+
  entry('capture','Camera','视口截图','PNG · 隐藏辅助线','',!has);
 if(action==='slot-add')return entry('model','FileUp','导入到'+slotName(sel))+entry('library','FolderOpen','从资产库装入')+
  (assembly.units.has(sel)?divider+entry('remove','Trash2','移除当前部件','原件将保留在库中',sel):'');
 return ''
}
export function defaultHTML(state,info,url,error){
 const {lib,assembly}=state;
 const version=lib.versions.find(v=>v.id===info?.revision);
 const available=!!(version||info?.file||info?.builtin);
 const title=version?.name||info?.file||(info?.builtin?'女性基础预设 00':error?'默认人物暂时不可用':'尚未指定默认人物');
 const subtitle=version?'固定版本 · '+dateLabel(version.date):info?.file?'本机文件 · '+visibleSize(info.bytes):info?.builtin?'开发内置 · 头部与身体':'角色 0000';
 const preview=url?'<img alt="默认人物卡片" src="'+esc(url)+'">':icon('ScanFace',30);
 return stack('<div class="starting-point"><div>'+preview+'</div><div class="grow"><b>'+esc(title)+'</b><small>'+esc(subtitle)+'</small></div>'+
  (available?btn('use-default','从默认新建','FilePlus2','','tinted'):'')+'</div>'+
  (error?note(error,'warn'):'')+
  '<p>新建角色会从这里开始。重启时优先恢复上次保存的版本。修改或另存角色不会改变已指定的起点。</p>'+
  (state.inMaker?'':btn('maker-open','进入角色制作','ScanFace','','wide'))+
  btn('choose-default','导入并设为默认人物','FileUp','','primary wide')+
  '<small>选择内嵌贴图的 GLB 或完整的 SSS 运行包、移交包。导入成功会保存一个新版本。</small>'+
  (assembly.visible?btn('set-default','将当前人物设为默认','ScanFace','','wide'):'')+
  (lib.local?'':'<details class="subtle-box"><summary>本机默认文件</summary><p>也可在 <code>UserData/library/characters/0000/</code> 中提供 <code>default.glb</code> 或 <code>default.sss.zip</code>，只放一个。已指定的保存版本优先。</p></details>')+
  '<div class="row wrap">'+(version||error?btn('clear-default','取消版本指定','','','flat'):'')+'<span class="grow"></span>'+btn('blank','新建空白','FilePlus2')+'</div>')
}
export function libraryHTML(texture,query='',kind=''){
 return '<div class="sticky"><div class="row"><input class="grow" id="query" placeholder="搜索文件名或编号" aria-label="检索资产" value="'+esc(query)+'">'+
 (texture?'':'<select id="filter" aria-label="资产类型" style="max-width:105px">'+options([['','全部类型'],['model','模型'],['texture','贴图'],['card','底卡'],['profile','配置']],kind)+'</select>')+
 btn(texture?'texture':'batch',texture?'导入贴图':'批量登记','Plus','','primary')+'</div></div><div id="asset-rows" class="assets-list"></div>'
}
function assetInfo(r){
 const s=r.stats;
 return extension(r.id).toUpperCase()+' · '+visibleSize(r.bytes)+' · '+
  (r.kind==='model'?s.meshes+' 网格 / '+s.bones+' 骨骼 / '+s.morphs+' 形态':r.kind==='texture'?s.width+' × '+s.height:r.kind==='profile'?s.rules+' 条规则':s.parameters+' 项参数')
}
export function libraryRows(state,query='',kind=''){
 const {lib,sel,doc}=state;
 const rows=[...lib.assets.values()].filter(r=>(!kind||r.kind===kind)&&
  (!state.choosePart||r.kind!=='model'||lib.parts.accepts(doc,sel,r.id))&&
  (r.name.toLowerCase().includes(query.trim().toLowerCase())||r.id.includes(query.trim().toLowerCase()))).sort((a,b)=>(b.created||'').localeCompare(a.created||''));
 const messages=lib.issues.length?note(lib.issues.join('，'),'warn'):'';
 if(!rows.length)return messages+emptyMsg('PackageOpen',query||kind&&lib.assets.size?'没有匹配的资产':'资产库为空',
  query?'试试输入文件名的一部分。':state.mapTarget?'先导入一张 PNG、WebP 或 JPEG 贴图。':'登记后可反复装配同一份原件。使用本机文件开始，不会自动扫描其他目录。');
 return messages+rows.map(r=>{
  const used=doc.parts.filter(p=>p.asset===r.id).map(p=>slotName(p.slot));
  const label=r.kind==='model'?'装入'+slotName(sel):r.kind==='texture'?state.mapTarget?'绑定贴图':'':'应用';
  return '<div class="asset-row"><span class="asset-tile '+r.kind+'">'+icon(kindIcon(r.kind),21)+'</span>'+
   '<div class="grow"><div class="asset-title"><b class="truncate" title="'+esc(r.name)+'">'+esc(r.name)+'</b>'+
   (used.length?statusBadge('已装入 '+used.length,'good'):'')+'</div><small>'+esc(assetInfo(r))+'</small></div>'+
   '<div class="row">'+plain('record','ClipboardList','登记详情',r.id)+plain('source','Download','下载原件',r.id)+
   (label?btn('use',label,'',r.id,'small tinted'):'')+'</div></div>'
 }).join('')
}
export function historyHTML(state,urls){
 const {lib}=state;
 const tip=lib.latest!==lib.head?note('检测到其他窗口保存的版本。打开最新版本后可以继续保存。','warn'):'';
 if(!lib.versions.length)return emptyMsg('History','还没有保存记录','装入模型并保存后，可在这里查看每个版本的角色卡并恢复。');
 return tip+lib.versions.map((v,i)=>'<div class="asset-row">'+(urls[i]?'<img class="tiny" alt="" src="'+esc(urls[i])+'">':'<span class="asset-tile">'+icon('FileImage',18)+'</span>')+
  '<div class="grow"><div class="asset-title"><b class="truncate">'+esc(v.name)+'</b>'+(i===0?statusBadge('最新','good'):'')+'</div><small>'+esc(dateLabel(v.date))+' · '+esc(v.id.slice(0,8))+'</small></div>'+
  '<div class="row">'+plain('revision-card','Download','下载该版角色卡',v.id)+btn('revision','打开','',v.id,'small tinted')+'</div></div>').join('')
}
export function recordHTML(record){
 const {info:r,stats:s,id}=record;
 const parts=record.kind==='model'?
  '<div class="form2">'+[['网格',s.meshes],['顶点',s.vertices],['三角面',s.triangles],['骨骼',s.bones],['蒙皮网格',s.skinned],['形态键',s.morphs],['材质',s.materials],['贴图通道源',s.textures],['相机',s.cameras],['灯光',s.lights],['动作',s.animations]].map(([k,v])=>'<div class="kv"><span>'+k+'</span><b>'+v+'</b></div>').join('')+'</div>'+
   (r.limitations||[]).map(v=>note(v,'warn')).join('')+
   (r.meshes||[]).map(m=>'<details class="subtle-box"><summary>'+esc(m.name)+' · '+m.vertices+' 顶点</summary><div class="stack">'+
     '<small>'+esc(m.attributes.join(' / '))+'</small>'+(m.skin?'<p class="hint">使用 '+m.skin.weights.jointsUsed+' 个关节，每个顶点最多 '+m.skin.weights.maxInfluences+' 个影响。解码后未加权顶点 '+m.skin.weights.unweighted+' 个。</p>':'')+
     (m.targets.length?'<p class="hint">形态键　'+m.targets.map(t=>esc(t.name)+' '+t.value).join('、')+'</p>':'')+'</div></details>').join('')+
   (r.materials||[]).map(m=>'<details class="subtle-box"><summary>'+esc(m.name)+' · '+esc(m.type)+'</summary><div class="stack">'+
     '<small>基础色 '+esc(m.color)+'　不透明度 '+esc(m.opacity)+'</small>'+Object.entries(m.maps).map(([key,i])=>{
      const t=r.textures[i];return '<small>'+esc(key)+' · '+t.width+' × '+t.height+' · UV '+t.uv+' · '+esc(t.colorSpace)+'</small>'
     }).join('')+'</div></details>').join(''):'';
 return stack('<p style="overflow-wrap:anywhere"><b>'+esc(record.name)+'</b> · '+kindName(record.kind)+' · '+visibleSize(record.bytes)+'</p>'+
  '<code class="subtle-box">'+esc(id)+'</code>'+(record.origin==='built-in'?note('开发期内置的基础预设文件。'):'')+
  (r.provenance?'<details class="subtle-box" open><summary>标准化来源 · '+esc(r.provenance.library)+'</summary><div class="stack" style="overflow-wrap:anywhere"><small>'+esc(r.provenance.revision)+'</small>'+r.provenance.sources.map(p=>'<small>'+esc(p)+'</small>').join('')+'</div></details>':'')+parts+
  '<div class="row wrap">'+btn('library','资产库','ArrowLeft')+'<span class="grow"></span>'+btn('source','下载原件','Download',id)+btn('download-record','登记表','FileJson',id,'primary')+'</div>')
}
export function ruleHTML(state,idx){
 const existing=state.doc.bindings[idx];
 const slot=existing?.slot||state.sel,u=state.assembly.units.get(slot);
 if(!u)throw Error('请先重新装入'+slotName(slot)+'。');
 const kind=existing?.kind||(u.source.morphs.length?'morph':'rotation');
 const all=[...new Set([...Object.keys(state.doc.values),...params.map(p=>p.key),...(existing?[existing.key]:[])])];
 return stack('<div class="row">'+statusBadge(slotName(slot),'good')+'<span class="hint">按相邻采样点线性插值</span></div>'+
  field('输入参数','<select id="rule-key">'+options(all.map(k=>[k,paramName(k)+' · '+k]),existing?.key||all[0])+'</select>')+
  field('驱动方式','<select id="rule-kind">'+options([...(u.source.morphs.length?[['morph','形态键权重']]:[]),...(u.anchors.length&&!u.linked.length?[['position','骨骼位置偏移'],['rotation','骨骼旋转（度）'],['scale','骨骼缩放倍率']]:[])],kind)+'</select>')+
  '<div id="rule-targets" data-slot="'+slot+'" class="stack"></div>'+
  '<div class="row actions">'+btn('close','取消')+btn('apply-rule','确定联动','Check',idx,'primary')+'</div>')
}
export function targetsHTML(unit,kind,b){
 const morph=kind==='morph',scale=kind==='scale',list=morph?unit.source.morphs.map((m,i)=>[i,m.name]):unit.anchors.map(name=>[name,name]);
 const edit=b?.kind===kind?b:null;
 return field(morph?'形态键':'骨骼','<select id="rule-target">'+options(list,edit?.target??list[0]?.[0])+'</select>')+
  (morph?'':field('局部轴','<select id="rule-axis">'+options(['x','y','z'].map(k=>[k,k.toUpperCase()]),edit?.axis||'x')+'</select>'))+
  '<div class="form3">'+['low','center','high'].map((k,i)=>field(['下限','中点','上限'][i],'<input id="rule-'+k+'" type="number" step="any" value="'+(edit?lerpRule(edit,i*.5):(morph?[0,.5,1]:scale?[.8,1,1.2]:kind==='rotation'?[-10,0,10]:[-.01,0,.01])[i])+'">')).join('')+'</div>'+
  '<details class="subtle-box" '+(edit?.curve?'open':'')+'><summary>多点曲线</summary><div class="stack">'+field('采样点 [输入, 输出]','<input type="text" id="rule-curve" placeholder="[[0,0],[0.25,0.1],[1,1]]" value="'+esc(edit?.curve?JSON.stringify(edit.curve):'')+'">')+'<small>填写后优先使用曲线。输入从 0 递增到 1。清空后使用上方三点。</small></div></details>'
}
export function helpHTML(local){
 return stack('<div class="help stack"><h3>角色制作</h3><p>用面部、身体、发型、服装和饰物调整人物。在「预览设置 → 主题」中切换背景、展台和界面配色。预览设置也可以调整表情、动作与灯光。Esc 可关闭弹层或收起制作面板。</p>'+
  '<h3>默认人物与展示</h3><p>在「导入 → 默认人物」中指定一个起始版本。新建角色会恢复这个版本，重新打开时优先恢复上次保存的版本。选择「导出 → 人物三视图」同步查看当前姿态的正面、右侧和背面。</p>'+
  '<h3>高级工具</h3><p>在「全部资产」查找配方和原件。在「角色装配」选中左侧槽位，查看绑定或装入 GLB、自包含 glTF 或静态 OBJ。OBJ 不读取外部 MTL。模型单件 128 MiB 以内，OBJ 48 MiB 以内。「验证与导出」可检查装配、导出人物卡和通用模型。开发者模式显示网格统计与机位参数。</p>'+
  '<h3>标准化运行包</h3><p>选择「导入 → 运行包或移交包」打开离线转换生成的 ZIP。程序将校验版本、依赖和摘要，再试装部件。'+(local?'':'也可以从本机资料库打开当前发布版本。')+'</p>'+
  '<h3>绑定与调节</h3><p>装入基础模型后，饰品可选骨骼挂点。共享骨架要求同名骨骼的父级、初始姿态和逆绑定矩阵一致。形态页可添加参数联动。</p>'+
  '<h3>操作</h3><p>左键旋转，右键平移，滚轮缩放，按 F 居中。在「角色装配」中按 W 切换纯线框，点击「贴图」切换无贴图白模。点击「骨骼」查看关节连线，蓝、紫、橙依次标出父级、当前关节和子级。需要截图时，展开「导出」菜单，选择「视口截图」。Ctrl Z 撤销，Ctrl Shift Z 重做，Ctrl S 保存版本。</p>'+
  '<h3>保存与移交</h3><p>'+(local?'当前文件使用浏览器本地存储。清除浏览器数据可能丢失版本。':'本机版把原件与装配保存在程序旁的 UserData/library，角色卡写入 UserData/chara/female。')+
  ' 原生 PNG 卡和装配单仅记录引用。换电脑或切换运行方式时，请用「完整移交包」转移原件。保存和模型导出会停止动作预览。</p>'+
  '<p>兼容底卡只提供字段。参数需要先和模型关联，才会驱动三维外观。无映射时保留原值。</p></div>')
}
export function auditHTML(a){
 const rows=a.groups.map(g=>'<details class="subtle-box"><summary>'+esc(g.label)+'　'+
   statusBadge(g.assets.length?'有资料 · 待核实':'缺少来源',g.assets.length?'good':'')+'</summary>'+
   stack('<p class="hint">'+esc(g.observation)+'</p><small>'+esc(g.description)+'</small><small>'+esc(g.expected)+'</small>'+
   g.assets.map(id=>'<div class="row">'+icon('File',14)+'<span class="truncate">'+esc(a.files.find(f=>f.id===id)?.name)+'</span><code>'+id.slice(0,10)+'</code></div>').join(''))+'</details>').join('');
 return stack('<div class="row"><h3>来源覆盖 '+a.evidenceCount+' / '+a.totalGroups+'</h3><span class="grow"></span>'+btn('save-audit','导出检查表','Download','','primary')+'</div>'+
   note(a.scope)+a.problems.map(p=>note(p.id.slice(0,12)+' · '+p.reason,'warn')).join('')+
   (a.warnings.length?note(a.warnings.slice(0,6).join('　'),'warn'):'')+
   '<div class="kv"><span>核对通过的原件</span><b>'+(a.files.length-a.problems.length)+' / '+a.files.length+'</b></div>'+rows)
}
