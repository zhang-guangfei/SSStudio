import {esc,icon} from '../Components/icons.mjs';
import {slotName,renderStyles} from '../../Shared/document.mjs';
import {slotIdentity} from './slot-tree.mjs';
import {skinInfo,textureCount,hitRules,jointName,maskSize,visibleWeight} from './assembly-info.mjs';

// Inspector navigation is independent of the engine's assembly order.
export const tabInfo={
 assets:['模型与网格','Box','模型网格'],
 materials:['材质与贴图','Palette','材质贴图'],
 rig:['骨骼与蒙皮','Bone','骨骼蒙皮'],
 coverage:['可见性与身体遮罩','Layers','身体遮罩'],
 drivers:['参数联动','SlidersVertical'],
 shape:['形态键与表情','Blend','形态表情'],
 motion:['姿势与动作','CirclePlay','姿势动作'],
 physics:['骨链与碰撞','Workflow','骨链碰撞'],
 light:['灯光与着色器','SunMedium','灯光着色']
};
const fmt=n=>n.toLocaleString('zh-CN');
const pair=(name,v)=>'<div class="kv"><span>'+name+'</span><span>'+esc(v)+'</span></div>';
const button=(layer,name,on,disabled=false)=>'<button class="small" data-ca-layer="'+layer+'" aria-pressed="'+!!on+'"'+(disabled?' disabled':'')+'>'+name+'</button>';
const jump=(slot,title)=>'<button class="link" data-act="select" data-ref="'+esc(slot)+'">'+esc(title)+icon('ArrowRight',14)+'</button>';

export function checklist(state,p,u,content){
 const {assembly,sel,doc}=state,skin=skinInfo(u);
 const {label,file,thumb}=slotIdentity(state,sel,p);
 const open=state.tab;
 const details={
  assets:(u?.meshes.length||0)+' 个网格',
  rig:skin.rows.length+' 个有权重关节',
  materials:(u?.settings.length||0)+' 材质 · '+textureCount(p,u)+' 绑定',
  coverage:fmt(assembly.covered??0)+' 面 · 整套',
  drivers:hitRules(doc,sel,skin).length+' / '+doc.bindings.length+' 条',
  shape:(u?.source.morphs.length||0)+' 个形态键',
  motion:assembly.mixer?'内嵌动作':doc.clip||doc.motion?.id?'角色动作':'静止',
  physics:(u?.cloth?.data.groups.length||0)+' 组骨链',
  light:renderStyles[doc.light.style]+' · 场景'
 };
 const header='<div class="row ca-identity"><span class="ca-thumb">'+thumb+'</span>'+
  '<span class="grow truncate" title="'+esc(label)+'">'+esc(label)+'<small class="truncate" title="'+esc(file)+'">'+esc(file)+'</small></span>'+
  '<div class="ca-tab-meta">'+(p?'<button class="link" data-act="source-recipe" data-ref="'+esc(sel)+'">定位源配方'+icon('ArrowUpRight',13)+'</button>':'')+
  '<small class="truncate">'+esc(details[open])+'</small></div></div>';
 const tabs=Object.entries(tabInfo).map(([key,[name,,compact=name]])=>{
  const selected=key===open;
  return '<button class="plain ca-step" role="tab" id="ca-tab-'+key+'" data-act="tab" data-ref="'+key+'" aria-selected="'+selected+
   '" aria-controls="ca-tab-body" tabindex="'+(selected?0:-1)+'" title="'+esc(name+' · '+details[key])+
   '" aria-label="'+esc(name)+'"><span>'+esc(name)+'</span><span>'+esc(compact)+'</span></button>'
 }).join('');
 return header+'<div id="tabs" role="tablist" aria-label="部件属性">'+tabs+'</div>'+
  '<div class="ca-step-body" role="tabpanel" id="ca-tab-body" aria-labelledby="ca-tab-'+esc(open)+'" data-step="'+esc(open)+'">'+content+'</div>'
}

export function rigPanel(state,p,u){
 const info=skinInfo(u),view=state.assemblyView;
 const row=view?.currentBone(info),whole=!!view?.whole;
 const mode=p?.mode==='skin'?'共享身体骨架':p?.mode==='socket'?'挂点 · '+p.anchor:p?'独立坐标':'无部件';
 const labels=info.joints.size+' 个关节 · '+info.rows.length+' 个有权重';
 const stats=pair('绑定方式',mode)+
  (u?.cloth?'<div class="kv"><span>原始网格</span><span data-ca-original>正在读取原件…</span></div>':pair('原始网格',labels))+
  pair('当前装配',labels)+(u?.cloth?pair('物理附加节点',u.cloth.bones.length+' 个'):'');
 const scope='<div class="ca-switch row"><button class="small" data-ca-whole="all" aria-pressed="'+whole+'">整副骨架</button>'+
  '<button class="small" data-ca-whole="part" aria-pressed="'+!whole+'">仅部件关节</button></div>';
 const weighted=visibleWeight(row,view?.solo?u.partMeshes:null);
 const head='<section class="section stack"><div>'+stats+'</div>'+scope;
 if(!row)return head+'<p class="hint">此槽位没有直接影响顶点的关节。</p>'+
  (state.sel!=='base'&&state.assembly.units.has('base')?jump('base','查看基础骨架'):'')+'</section>';
 const buttons=info.rows.map((r,i)=>'<button class="plain small" data-ca-joint="'+i+'" aria-pressed="'+(row===r)+'" title="'+esc(r.name)+'">'+
  '<span class="truncate">'+esc(r.name)+'</span><i><b style="width:'+100*r.count/info.rows[0].count+'%"></b></i><small>'+fmt(r.count)+'</small></button>').join('');
 return head+'<select aria-label="角色绑定关节" data-ca-select="bone">'+info.rows.map((r,i)=>
  '<option value="'+i+'"'+(r===row?' selected':'')+'>'+esc(r.name)+' · '+fmt(r.count)+' 顶点</option>').join('')+'</select>'+
  (!weighted?'<p class="hint">当前关节影响的网格已隐藏或被衣物遮挡，可开启「仅显示当前部件」或在源配方查看原始权重。</p>':'')+
  '<div>'+pair('父节点',jointName(row.bone.parent)||'根节点')+
  (u.cloth?'<div class="kv"><span>原始影响</span><span data-ca-original-count>…</span></div>':'')+
  pair('当前影响',fmt(row.count)+' 顶点')+pair('最大权重',row.max.toFixed(4))+'</div>'+
  '<div class="ca-joints scroll">'+buttons+'</div></section>'
}

export function coveragePanel(state,p,u){
 const {assembly,assemblyView:view}=state;
 const own=maskSize(assembly,p),total=assembly.covered||0;
 const list=state.doc.parts.map(part=>{
  const count=maskSize(assembly,part);
  if(!count)return '';
  const visible=assembly.units.get(part.slot)?.meshes.some(m=>m.visible);
  return '<button class="plain small" data-act="select" data-ref="'+esc(part.slot)+'" aria-pressed="'+(p===part)+'">'+
   slotName(part.slot)+'<span class="grow"></span><small>'+(visible?'':'已隐藏 · ')+fmt(count)+' 面</small></button>'
 }).join('');
 return '<section class="section stack"><div>'+pair('可见网格',(u?.meshes.filter(m=>m.visible).length||0)+' / '+(u?.meshes.length||0))+
  pair('本部件遮罩定义',own==null?'无':fmt(own)+' 面')+pair('整套实际裁切并集',fmt(total)+' 面')+'</div>'+
  button('mask','身体遮罩',view?.layers.mask,!total)+
  '<p class="hint">紫色表示身体上被裁去的面。单件定义可能重叠，实际裁切按可见搭配合并。</p>'+
  (list?'<h3>遮罩来源</h3><div class="item-list">'+list+'</div>':'')+'</section>'
}

export function physicsPanel(state,p,u){
 const {assembly,assemblyView:view}=state;
 const groups=u?.cloth?.data.groups||[],live=assembly.cloth?.inspect();
 const options=view?.layers??{},allGroups=[...assembly.units.values()].filter(v=>v.cloth);
 const colliders=assembly.physics?.base===assembly.units.get('base')?.id?assembly.physics?.colliders.length||0:0;
 const links=allGroups.filter(v=>v!==u).map(v=>jump(v.slot,'查看'+slotName(v.slot)+' · '+v.cloth.data.groups.length+' 组骨链')).join('');
 const scope=groups.length?'<label>骨链范围<select aria-label="骨链范围" data-ca-select="chain"><option value="-1">整套装配</option>'+
  groups.map((g,i)=>'<option value="'+i+'"'+(view?.chainFor(u)===i?' selected':'')+'>'+slotName(u.slot)+' '+(i+1)+' · '+esc(g.type)+' · '+g.nodes.length+' 节点</option>').join('')+
  '</select></label>':'<p class="hint">当前部件未挂接动态服装骨链。</p>';
 return '<section class="section stack"><div>'+pair('本件骨链',groups.length+' 组 · '+groups.reduce((n,g)=>n+g.nodes.length,0)+' 节点')+
  pair('整套模拟点 / 附加约束',(live?.points.length??0)+' / '+(live?.links.length??0))+
  pair('碰撞体定义 / 启用',colliders+' / '+(live?.bodies.length??0))+'</div>'+
  scope+'<div class="ca-switch row">'+button('bones','动态骨链',options.bones,!live?.points.length)+button('bodies','碰撞体',options.bodies,!colliders)+'</div>'+
  '<div class="ca-switch row">'+button('links','附加约束',options.links,!live?.links.length)+button('hits','穿透高亮',options.hits,!live?.bodies.length)+'</div>'+
  '<p class="hint">橙色显示模拟骨链，青色显示碰撞体。红点标出模拟粒子与碰撞体重叠的位置。</p>'+
  (links?'<div class="stack">'+links+'</div>':'')+'</section>'
}
