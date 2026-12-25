import {icon,esc} from '../Components/icons.mjs';
import {slots,slotName,channels,lightLimits,texKeys,standardLight,roles,renderStyles} from '../../Shared/document.mjs';
import {asHex,visibleSize,indexed,extension} from '../../Automation/Validation/inspection.mjs';
import {params} from '../../IO/Cards/cards.mjs';
import {defs as sculptDefs} from '../../Engine/Body/deform.mjs';

export const paramName=k=>params.find(v=>v.key===k)?.name||k;
export const tabInfo={assets:['资源','Box'],shape:['形态','SlidersVertical'],materials:['材质','Palette'],light:['灯光','SunMedium']};
export const views={front:'正视图',right:'右视图',left:'左视图',back:'后视图',top:'俯视图',angle:'透视角度'};
const attr=(k,v)=>' '+k+'="'+esc(v)+'"';
export function btn(act,label,symbol='',ref='',cls='',disabled=false,title=''){
 return '<button'+attr('data-act',act)+attr('data-ref',ref)+attr('class',cls)+
  (title?attr('aria-label',title)+attr('title',title):'')+(disabled?' disabled':'')+'>'+
  (symbol?icon(symbol,cls.includes('small')?15:17):'')+esc(label)+'</button>'
}
export const plain=(act,symbol,title,ref='',disabled=false)=>btn(act,'',symbol,ref,'plain small',disabled,title);
export const opt=(value,label,current)=>'<option value="'+esc(value)+'"'+(String(value)===String(current)?' selected':'')+'>'+esc(label)+'</option>';
export const options=(choices,value)=>choices.map(c=>opt(c[0],c[1],value)).join('');
const dropdown=(edit,choices,value,label)=>'<select data-edit="'+esc(edit)+'" aria-label="'+esc(label)+'">'+options(choices,value)+'</select>';
export const field=(name,html)=>'<label><span class="control-label">'+esc(name)+'</span>'+html+'</label>';
export const block=(title,body,action='')=>'<section class="section">'+(title?'<h3>'+esc(title)+(action?'<span class="grow"></span>'+action:'')+'</h3>':'')+body+'</section>';
export const stack=html=>'<div class="stack">'+html+'</div>';
const kv=(a,b)=>'<div class="kv"><span>'+esc(a)+'</span><span>'+esc(b)+'</span></div>';
export const note=(text,style='')=>'<div class="note '+style+'">'+icon(style==='warn'?'TriangleAlert':'Info',15)+'<span>'+esc(text)+'</span></div>';
export const emptyMsg=(symbol,title,copy,actions='')=>'<div class="empty-message"><div class="symbol">'+icon(symbol,23)+'</div><h3>'+esc(title)+'</h3><p>'+esc(copy)+'</p>'+actions+'</div>';
const count=n=>n?.toLocaleString('zh-CN')??'0';
const typeLabels={model:'模型',texture:'贴图',profile:'联动配置',card:'底卡'};
export const kindName=k=>typeLabels[k]??'文件';
export const kindIcon=k=>({model:'Box',texture:'Image',profile:'FileJson',card:'FileImage'}[k]||'File');
export const statusBadge=(text,cls='')=>'<span class="chip '+cls+'">'+esc(text)+'</span>';
export const percent=(value,min,max)=>Math.min(100,Math.max(0,(value-min)/(max-min)*100))+'%';
const rounded=value=>Number(Number(value).toFixed(5));
const numBox=(key,value,min,max,step,label,lock=false)=>'<input type="number" data-edit="'+esc(key)+'" aria-label="'+esc(label)+' 数值" min="'+min+'" max="'+max+'" step="'+step+'" value="'+rounded(value)+'"'+(lock?' disabled':'')+'>';
const range=(key,text,value,min=0,max=1,step=.01,lock=false)=>{
 const label=esc(text);
 return '<div class="slider'+(lock?' locked':'')+'"><span class="truncate" title="'+label+'">'+(lock?icon('Lock',12)+' ':'')+label+'</span>'+
 numBox(key,value,min,max,step,text,lock)+'<input type="range" aria-label="'+label+'" data-edit="'+esc(key)+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+value+'" style="--at:'+percent(value,min,max)+'"'+(lock?' disabled':'')+'></div>'
};
const toggle=(key,label,value)=>'<label class="checkrow"><input type="checkbox" data-edit="'+esc(key)+'"'+(value?' checked':'')+'><span>'+esc(label)+'</span></label>';
const color=(key,name,value)=>'<label class="kv"><span>'+esc(name)+'</span><div class="row"><code>'+esc(value)+'</code><input type="color" aria-label="'+esc(name)+'" data-edit="'+key+'" value="'+esc(value)+'"></div></label>';
const selectRow=(key,label,list,current)=>'<label class="kv"><span>'+esc(label)+'</span>'+dropdown(key,list,current,label)+'</label>';
const link=(act,label,ref='',symbol='')=>btn(act,label,symbol,ref,'link');
const grid=(key,values)=>'<div class="xyz">'+values.map((v,i)=>'<label><span>'+'XYZ'[i]+'</span>'+numBox(key+':'+i,v,-10000,10000,key==='position'?.01:1,(key==='position'?'位置':'旋转')+'XYZ'[i])+'</label>').join('')+'</div>';
export const tabsHTML=current=>Object.entries(tabInfo).map(([id,[label,symbol]])=>
 '<button class="plain" data-act="tab" data-ref="'+id+'" aria-selected="'+(id===current)+'">'+icon(symbol,18)+label+'</button>').join('');
export const statsHTML=stats=>[['meshes','网格','Box'],['triangles','三角面','Triangle'],['bones','骨骼','Bone'],['morphs','形态键','Blend']].map(([k,label,i])=>
 '<span class="stat">'+icon(i,13)+label+'<b data-stat="'+k+'">'+count(stats[k])+'</b></span>').join('');

export function slotsHTML({doc,sel,lib,folded,items}){
 const map=new Map(doc.parts.map(p=>[p.slot,p]));
 const groups=['主体','头发','穿戴','饰品'];
 return groups.map(group=>{
  let entries=slots.filter(([id,,_,g])=>(id.startsWith('item')?'饰品':g)===group);
  const n=entries.filter(([id])=>map.has(id)).length;
  if(group==='饰品'){
   const length=Math.min(20,Math.max(items,1,...entries.map(([id],i)=>map.has(id)||id===sel?i+1:0)));
   entries=entries.slice(0,length)
  }
  const rows=entries.map(([id,name,symbol])=>{
   const p=map.get(id),file=p&&lib.assets.get(p.asset)?.name;
   return '<div class="slot'+(sel===id?' active':'')+(p&&!p.visible?' muted':'')+'" data-slot="'+id+'">'+
    '<button class="plain main-slot" data-act="select" data-ref="'+id+'" aria-pressed="'+(sel===id)+'">'+icon(symbol,17)+
    '<span class="grow truncate">'+name+(p?'<small class="truncate" title="'+esc(file)+'">'+esc(file)+'</small>':'')+'</span></button>'+
    (p?plain('visible',p.visible?'Eye':'EyeOff',p.visible?'隐藏'+name:'显示'+name,id):'')+
    plain('slot-add',p?'Ellipsis':'Plus',p?'管理'+name:'装入'+name,id)+'</div>'
  }).join('');
  return '<section class="group"><div class="row"><button data-act="fold" data-ref="'+group+'" class="group-title plain" aria-expanded="'+!folded.has(group)+'">'+
   icon(folded.has(group)?'ChevronRight':'ChevronDown',13)+group+'<span class="grow"></span>'+(n?'<small>'+n+'</small>':'')+'</button>'+
   (group==='饰品'&&entries.length<20?plain('more-items','CirclePlus','增加饰品槽'):'')+'</div>'+
   (folded.has(group)?'':rows)+'</section>'
 }).join('')
}

function requirements({doc,lib}){
 const models=doc.parts.map(p=>lib.assets.get(p.asset)?.stats||{});
 const any=key=>models.some(s=>s[key]>0);
 const rows=[
  ['Box','模型网格',any('meshes')],['Bone','骨骼与蒙皮',any('skinned')],
  ['Blend','形态键',any('morphs')],['Palette','材质与贴图',any('materials')&&(any('textures')||doc.parts.some(p=>Object.values(p.materials).some(m=>texKeys.some(k=>m[k]))))],
  ['SlidersVertical','参数联动',doc.bindings.length>0],['SunMedium','灯光配置',any('lights')||!!doc.profile&&JSON.stringify(doc.light)!==JSON.stringify(standardLight)]
 ];
 const n=rows.filter(r=>r[2]).length;
 return block('装配清单','<div class="requirements">'+rows.map(([i,label,yes])=>'<div class="req'+(yes?' done':'')+'">'+icon(i,16)+'<span>'+label+'</span><b>'+(yes?'已载入':'待载入')+'</b></div>').join('')+'</div>'+
  (n?'<p class="hint">按当前装配统计，仅反映资源类型。</p>':note('模型可包含骨骼、形态键和贴图。建议优先导入带内嵌资源的 GLB。'))+
  '<div style="margin-top:12px">'+link('audit','检查全部来源与缺件','','ListChecks')+'</div>',statusBadge(n+' / '+rows.length,n===rows.length?'good':''))
}
function appearance({doc}){
 return block('角色数据',stack(
  '<div>'+kv('角色编号','0000')+(doc.library?kv('资产版本',doc.library.revision.slice(0,12)):'')+kv('角色参数',Object.keys(doc.values).length+' 项')+kv('联动规则',doc.bindings.length+' 条')+'</div>'+
  btn('card','导入角色卡','FileImage','','wide')+link('profile','载入参数与灯光配置','','FileJson')))
}
function partMode({doc,sel,assembly},p){
 const base=assembly.units.get('base'),anchors=base?.anchors||[];
 const actions=sel==='base'?'':selectRow('mode','坐标系',[['world','场景坐标'],['socket','骨骼挂点'],['skin','共享骨架']],p.mode);
 const anchor=p.mode==='socket'?field('跟随挂点',dropdown('anchor',anchors.map(v=>[v,v]),p.anchor,'跟随挂点')):'';
 const body=p.mode==='skin'?note('跟随基础模型的骨骼和整体变换。'):
  field('位置',grid('position',p.position))+field('旋转（度）',grid('rotation',p.rotation))+range('scale','缩放',p.scale,.01,Math.max(4,p.scale),.01);
 return block('装配变换',stack(actions+anchor+body),p.mode!=='skin'?link('reset-transform','重置'):'')
}
function assetsTab(state,p,u){
 const {sel,lib,assembly}=state;
 let top='';
 if(!p){
  top=block('当前槽位',stack('<div class="subtle-box"><div class="row">'+icon(slots.find(s=>s[0]===sel)?.[2],18)+'<b>'+slotName(sel)+'</b><span class="grow"></span>'+statusBadge('空槽')+'</div></div>'+
   btn('model','选择模型','Plus','','wide')));
  return top+requirements(state)+appearance(state)
 }
 const record=lib.assets.get(p.asset),stats=record.stats;
 top=block('源文件',stack('<div class="row"><span class="asset-tile">'+icon('Box',20)+'</span><div class="grow truncate"><b title="'+esc(record.name)+'">'+esc(record.name)+'</b><br><small>'+extension(p.asset).toUpperCase()+' · '+visibleSize(record.bytes)+'</small></div>'+
  plain('remove','Trash2','移除当前部件',sel)+'</div>'+
  '<div>'+kv('顶点 / 三角面',count(stats.vertices)+' / '+count(stats.triangles))+kv('骨骼 / 蒙皮网格',stats.bones+' / '+stats.skinned)+
  kv('形态键 / 贴图',stats.morphs+' / '+stats.textures)+'</div>'+
  '<div class="row">'+btn('record','登记详情','ClipboardList',p.asset,'small grow')+btn('library','更换部件','RefreshCcw','','small grow')+'</div>'),link('frame-part','定位',sel,'Focus'));
 const meshList=block('网格显示','<div class="item-list">'+u.meshes.map((m,i)=>'<button class="plain small" data-act="mesh" data-ref="'+i+'">'+icon(p.hidden.includes(i)?'EyeOff':'Eye',15)+'<span class="truncate">'+esc(indexed(m.name,'网格',i))+'</span></button>').join('')+'</div>',statusBadge(u.meshes.length));
 const clips=u.source.clips;
 const actions=clips.length?block('动作预览',stack(clips.map((c,i)=>{
  const playing=assembly.playing?.slot===sel&&assembly.playing.index===i;
  return btn('play',(playing?'停止 · ':'')+indexed(c.name,'动作',i).slice(0,20),playing?'CircleStop':'CirclePlay',i,'small wide',!!u.linked.length)
 }).join(''))+(u.linked.length?'<p class="hint">请通过基础模型播放动作。</p>':'')):'';
 return top+partMode(state,p)+meshList+actions+requirements(state)+appearance(state)
}
function parameterControls(state,keys){
 const title=k=>state.doc.labels?.[k]||paramName(k);
 const create=k=>range('value:'+k,title(k)===k?k:title(k)+' · '+k,state.doc.values[k]??.5,0,1,.001);
 if(keys.length<=10)return keys.map(create).join('');
 const groups=new Map();
 for(const k of keys){
  const f=params.find(o=>o.key===k);
  const name=f?(f.area==='face'?'面部':'身体')+' · '+f.group:'自定义';
  if(!groups.has(name))groups.set(name,[]);
  groups.get(name).push(k)
 }
 const rows=[...groups.entries()].map(([label,list])=>{
  const id=esc(label);
  const open=state.openGroups.has(label)||state.paramSearch;
  return '<details class="param-group" data-group="'+id+'"'+(open?' open':'')+'><summary>'+id+' '+statusBadge(list.length)+'</summary><div class="stack">'+
   list.map(k=>'<div data-param="'+esc(k+' '+title(k)+' '+label)+'">'+create(k)+'</div>').join('')+'</div></details>'
 });
 return '<input type="search" id="param-search" placeholder="搜索参数名称或编号" aria-label="搜索角色参数" value="'+esc(state.paramSearch)+'">'+
  rows.join('')+'<p class="hint" id="param-empty" hidden>未找到匹配的参数。</p>'
}
function shapeTab(state,p,u){
 const {doc,sel,assembly}=state,keys=Array.from(new Set([...Object.keys(doc.values),...doc.bindings.map(b=>b.key)]));
 const morph=u?.source.morphs||[];
 const expr=doc.expression,active=doc.expressions?.find(e=>e.id===expr?.id);
 const expression=doc.expressions?.length?block('表情',stack(
  selectRow('expression:id','预设',[['','中性'],...doc.expressions.map(p=>[p.id,p.name])],expr?.id??'')+
  (active?range('expression:weight','混合强度',expr.weight)+note('表情叠加在人物调形和动作之后，切回中性可恢复基础形状。'):'')
 ),statusBadge(doc.expressions.length)):'';
 const list=morph.map((m,i)=>{
  const bound=doc.bindings.some(b=>b.slot===sel&&b.kind==='morph'&&b.target===i)||active?.targets.some(t=>t.slot===sel&&t.target===i);
  return range('morph:'+i,m.name,m.value,Math.min(0,Math.floor(m.value)),Math.max(1,Math.ceil(m.value)),.01,bound)
 }).join('');
 const links=doc.bindings.map((b,i)=>'<div class="row"><span class="grow truncate" title="'+esc(b.key)+'">'+esc(doc.labels?.[b.key]||paramName(b.key))+
  ' → '+esc(slotName(b.slot))+'<small class="truncate" style="display:block">'+esc(b.kind==='morph'?(assembly.units.get(b.slot)?.source.morphs[b.target]?.name||'#'+b.target):b.target+' · '+b.kind+' '+b.axis)+'</small></span>'+
  plain('edit-rule','Pencil','编辑规则',i)+plain('delete-rule','X','删除规则',i)+'</div>').join('');
 const sculpt=p?.sculpt!=null;
 const localKeys=sculpt?sculptDefs.filter(([k])=>!doc.bindings.some(b=>b.slot===sel&&b.key===k)):[];
 const hasSculpt=k=>sculptDefs.some(([key])=>k===key)&&doc.parts.some(p=>p.sculpt!=null&&!doc.bindings.some(b=>b.slot===p.slot&&b.key===k));
 const pending=keys.filter(k=>!doc.bindings.some(b=>b.key===k)&&!hasSculpt(k)).length;
 const manual=u?block('手动调形',stack(
  field('选择独立面部网格',dropdown('sculpt',[[-1,'关闭'],...u.meshes.map((m,i)=>[i,indexed(m.name,'网格',i)])],p.sculpt??-1,'选择独立面部网格'))+
  (sculpt?note('按局部坐标计算，正面朝 +Z，向上为 +Y。已有联动优先，关闭可撤销本层变形。')+
   localKeys.map(([key,label])=>range('value:'+key,label,doc.values[key]??.5,0,1,.001)).join(''):
   '<p class="hint">没有形态键时，可手动指定面部网格。整身连成一个网格的模型不适合此功能。</p>'))):'';
 const rest=keys.filter(k=>!localKeys.some(([v])=>v===k));
 const extras=parameterControls(state,rest);
 return expression+block('形态键',morph.length?stack(list):emptyMsg('Blend',u?'当前部件没有形态键':'尚未装入部件','选择带有形态键的 GLB 或 glTF 文件。',btn('model','选择模型','Plus','','small')),
  list?link('reset-morphs','重置'):'')+
  manual+block('参数联动',stack((links||'<p class="hint">一项参数可同时驱动多个形态键或骨骼轴。</p>')+
   (assembly.warnings.length?note(assembly.warnings.join('、'),'warn'):'')+
   btn('add-rule','添加联动','Link2','','wide',!u||!morph.length&&!u.anchors.length)+link('profile','导入联动配置','','FileJson')),statusBadge(doc.bindings.length))+
  block('角色参数',stack((pending?note(pending+' 项尚未关联模型，修改后仅影响参数记录。','warn'):'')+
   btn('card','导入角色卡','FileImage','','wide')+extras),statusBadge(rest.length))
}
function materialCheck(state){
 if(!state.doc.parts.length)return '';
 const active=state.inspect?.mode==='pbr';
 return block('模型原件',stack('<button class="wide" data-act="pbr-check" aria-pressed="'+active+'">'+icon('SunMedium',17)+
  (active?'退出物理光照检查':'物理光照 · 检查原始材质')+'</button>'+
  (active?note('正在查看模型自带材质。关闭检查可查看编辑效果，截图与导出仍使用原来的设置。'):'')
 ))
}
function materialsTab(state,p,u){
 if(!u)return block('',emptyMsg('Palette','尚未载入材质','装入模型后，可以检查材质通道、调整颜色，或替换单独的贴图。',
  btn('model','导入模型','Upload','','small')))+block('贴图资源',btn('texture','登记贴图','ImagePlus','','wide'));
 const i=Math.min(state.material,u.settings.length-1),m=u.settings[i],a=m.active,edits=p.materials[i]||{};
 const edit=k=>'material:'+i+':'+k;
 const body=dropdown('materialIndex',u.settings.map(t=>[t.id,p.materials[t.id]?.label||t.name]),i,'材质')+
  selectRow(edit('role'),'材质用途',Object.entries(roles),edits.role||'standard')+
  color(edit('color'),'基础色',asHex(a.color))+
  toggle(edit('unlit'),'无光照材质',!!a.isMeshBasicMaterial)+
  (a.isMeshStandardMaterial?range(edit('roughness'),'粗糙度',a.roughness)+range(edit('metalness'),'金属度',a.metalness)+
    (a.normalMap?range(edit('normalScale'),'法线强度',Math.min(4,Math.abs(a.normalScale.x)),0,4):'')+
    (a.emissiveMap?color(edit('emissive'),'自发光色',asHex(a.emissive))+range(edit('emissiveIntensity'),'自发光强度',Math.min(16,a.emissiveIntensity),0,16):''):'')+
  selectRow(edit('alphaMode'),'透明模式',[['opaque','不透明'],['mask','裁切'],['blend','混合']],edits.alphaMode||(a.transparent?'blend':a.alphaTest?'mask':'opaque'))+
  range(edit('opacity'),'不透明度',a.opacity)+range(edit('alphaTest'),'透明裁切',a.alphaTest)+
  selectRow(edit('side'),'可见面',[[0,'正面'],[1,'背面'],[2,'双面']],a.side);
 const maps=texKeys.filter(key=>key in a).map(k=>{
  const name=edits[k]?state.lib.assets.get(edits[k])?.name:a[k]?'模型内嵌':'未指定';
  const sampler=edits.sampling?.[k],uv=a[k]?' · UV'+a[k].channel:'';
  const title=name+uv+(sampler?' · 平铺 '+sampler.scale.join(', ')+' · 偏移 '+sampler.offset.join(', ')+' · '+sampler.filter:'');
  return '<div class="row"><div class="grow truncate"><span>'+channels[k]+'</span><small style="display:block" class="truncate" title="'+esc(title)+'">'+esc(name+uv)+'</small></div>'+
   (a[k]?plain('clear-map','X','清除'+channels[k],i+':'+k):'')+plain('pick-map','ImagePlus','选择'+channels[k]+'贴图',i+':'+k)+'</div>'
 }).join('');
 const tint=a.map?block('分区染色',stack(
  (edits.layerMask?'<div class="row"><span class="grow truncate">'+esc(state.lib.assets.get(edits.layerMask)?.name)+'</span>'+plain('clear-map','X','移除分区遮罩',i+':layerMask')+'</div>'+
   ['红通道','绿通道','蓝通道'].map((label,k)=>color('tint:'+i+':'+k,label,edits.tints?.[k]??'#ffffff')).join(''):
   note('选择与基础色同尺寸或宽高均为其两倍的 RGB 遮罩，分别调整三块区域。'))+btn('pick-map',edits.layerMask?'更换分区遮罩':'选择分区遮罩','ImagePlus',i+':layerMask','wide')
 )):'';
 return block('材质参数',stack(body),link('reset-material','重置',i))+tint+block('纹理通道',stack(maps+note('基础色与自发光使用 sRGB。其他贴图按线性数据读取。')),link('texture','登记贴图'))
}
function lightTab({doc}){
 const s=doc.light,k=v=>'light:'+v,r=(id,title)=>range(k(id),title,s[id],...lightLimits[id]);
 return block('预览环境',stack(selectRow(k('tone'),'色调映射',[['neutral','Neutral'],['aces','ACES'],['none','线性']],s.tone)+r('fov','垂直视角（度）')+r('exposure','曝光')+r('environment','环境光')+
  toggle(k('embedded'),'启用模型内置灯光',s.embedded)),link('reset-light','重置'))+
  block('着色方式',stack(selectRow(k('style'),'材质预览',Object.entries(renderStyles),s.style)+
   color(k('shade'),'暗部颜色',s.shade)+r('stylize','混合强度')+r('threshold','明暗分界')+r('softness','过渡宽度')+r('edge','边缘亮度')+
    note('SVS 和 MToon 用于预览、截图和角色卡。GLB 采用标准 glTF 材质。')))+
  block('三点布光',stack(color(k('keyColor'),'主光颜色',s.keyColor)+r('key','主光强度')+r('azimuth','方位角')+r('elevation','仰角')+
  color(k('fillColor'),'补光颜色',s.fillColor)+r('fill','补光强度')+color(k('rimColor'),'轮廓光颜色',s.rimColor)+r('rim','轮廓光强度')))+
  block('配置',stack(note('默认值为通用工作室布光。场景灯光会随角色卡和装配单保存。')+btn('profile','导入配置','FileJson','','wide')+btn('save-profile','导出配置','Download','','wide')))
}
export function inspectHTML(state){
 const p=state.doc.parts.find(p=>p.slot===state.sel),u=state.assembly.units.get(state.sel);
 const check=['materials','light'].includes(state.tab)?materialCheck(state):'';
 return check+({assets:assetsTab,shape:shapeTab,materials:materialsTab,light:lightTab})[state.tab](state,p,u)
}
