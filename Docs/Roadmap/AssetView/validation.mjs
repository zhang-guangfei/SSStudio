import {esc as e,icon} from '../../../SSS/Core/UI/Components/icons.mjs';
import {checkLighting,references} from '../../../SSS/Core/Shared/document.mjs';
import {lerpRule} from '../../../SSS/Core/Engine/Parameters/parameters.mjs';
import {data,findEdit,format,labels,materialKey,slotNames} from './index-model.mjs';
import {skinStats} from './character-scene.mjs';

const manual='画面需人工复核，包括穿模、远近闪烁、遮罩边界和动作中的碰撞效果。';
const limits='检查内置资产索引与本页草稿的引用和数据，未逐文件解码原件。角色检查使用已加载的装配，资产草稿不会写入该角色。';
const cache=new WeakMap();
const between=(v,max=1)=>Number.isFinite(v)&&v>=0&&v<=max;
const hex=v=>/^#[0-9a-f]{6}$/i.test(v);
const linked=(row,key,pin)=>row.out.some(x=>x.key===key&&(pin===undefined||pin===x.pin));
const signature=({edits,role})=>JSON.stringify([[...edits],role?.doc]);

// The graph omits edges whose targets cannot be resolved. Check the source
// slots as well as both directions of the resulting graph.
function run({g,edits,role}){
 const start=performance.now(),{assets,lists}=g,checks=[];
 const read=(r,k,v)=>findEdit(edits,r.key,k,v);
 function group(name,verify){
  const issues=[],row={name,issues};
  const fail=(owner,message,layer)=>issues.push({message,key:owner?.key,name:owner?.name,slot:owner?.slot,layer});
  try{row.detail=verify(fail)}catch(error){fail(null,'检查未能完成 · '+error.message)}
  row.status=issues.length?'failed':row.detail?'passed':'skipped';
  if(!row.detail)row.detail=issues.length?'检查中断':'未加载角色，已跳过';
  checks.push(row)
 }
 group('资产索引与双向引用',fail=>{
  const edges=new Map();let total=0;
  for(const r of assets.values()){
   for(const side of ['out','in'])for(const x of r[side]){
    const out=side==='out',id=JSON.stringify(out?[r.key,x.key,x.pin]:[x.key,r.key,x.pin]);
    edges.set(id,(edges.get(id)||0)+(out?1:-1));if(out)total++;
    if(!assets.has(x.key))fail(r,'引用不存在 · '+x.key)
   }
  }
  for(const [id,n] of edges)if(n){
   const [from,to]=JSON.parse(id);fail(assets.get(from)||assets.get(to),'正反向引用次数不一致 · '+from+' → '+to)
  }
  for(const x of edits.values())if(!assets.has(x.key))fail(null,'草稿目标已失效 · '+x.key);
  return format(assets.size)+' 项资产 · '+format(total)+' 条引用'
 });
 group('模型与材质槽',fail=>{
  let meshes=0;
  for(const r of lists.part){
   const a=r.raw;
   if(!linked(r,'model:'+a.model)||!a.meshes.length)fail(r,'模型引用或网格缺失');
   for(const m of a.meshes){
    meshes++;
    if(!a.materials[m.material]||!linked(r,materialKey(a.id,m.material)))fail(r,m.name+' 缺少材质槽 '+m.material);
    if(!(m.vertices>0&&m.triangles>0))fail(r,m.name+' 网格为空')
   }
  }
  return lists.part.length+' 个部件 · '+format(meshes)+' 处网格绑定'
 });
 group('贴图通道与材质参数',fail=>{
  let n=0;
  for(const r of lists.material){
   const {m}=r.raw;
   for(const [ch,id] of Object.entries(m.maps)){
    const key='texture:'+read(r,'map.'+ch,id),t=assets.get(key)?.raw;n++;
    if(!linked(r,key,ch)||!t?.path||!(t.width>0&&t.height>0&&t.bytes>0))fail(r,(labels[ch]||ch)+' 引用或贴图元数据无效 · '+key)
   }
   for(const [k,max] of [['normalScale',4],['roughness',1]])if(m[k]!=null&&!between(read(r,k,m[k]),max))fail(r,k+' 超出范围');
   m.tints.forEach((v,i)=>{if(!hex(read(r,'tint.'+i,v)))fail(r,'染色区 '+(i+1)+' 颜色无效')})
  }
  return format(n)+' 处通道引用 · '+lists.material.length+' 个材质实例'
 });
 group('套装槽位与底卡搭配',fail=>{
  for(const r of lists.set){
   const used=new Set();
   if(!r.parts.length||r.parts.length!==r.raw.parts.length)fail(r,'部件数量与配方不符');
   r.parts.forEach((id,i)=>{
    const key='part:'+id,slot=assets.get(key)?.raw.slot;
    if(!linked(r,key,i)||!slot||slot!==r.raw.parts[i]?.split('/')[0])fail(r,'第 '+(i+1)+' 项缺失或槽位不兼容 · '+id);
    if(slot!=='item0'&&used.has(slot))fail(r,'槽位重复 · '+slot);
    used.add(slot)
   });
   for(const [slot,item] of Object.entries(r.raw.slots))item.colors?.forEach((c,i)=>{
    if(!hex(read(r,'palette.'+slot+'.'+i,c)))fail(r,slot+' 配色 '+(i+1)+' 无效')
   })
  }
  let n=0;
  for(const r of lists.card)for(const ids of r.raw.sets){
   n++;for(const id of ids)if(!linked(r,'part:'+id))fail(r,'底卡部件缺失 · '+id)
  }
  return lists.set.length+' 套配方 · '+n+' 组底卡搭配'
 });
 group('骨架层级与蒙皮目标',fail=>{
  for(const r of lists.bone){
   const seen=new Set();let b=r;
   while(b.raw.parent){
    if(seen.has(b.key)){fail(r,'父节点成环');break}
    seen.add(b.key);const key='bone:'+b.raw.slot+'/'+b.raw.parent;
    if(!linked(b,key)||!assets.has(key)){fail(r,'缺少父节点 · '+key);break}
    b=assets.get(key)
   }
  }
  let n=0;
  for(const r of lists.model)if(r.raw.mode==='skin'){
   n++;
   if(!r.raw.bones.length)fail(r,'没有蒙皮目标');
   for(const b of r.raw.bones)if(!linked(r,'bone:base/'+b.name)||!(b.count>0))fail(r,'无效的权重目标 · '+b.name)
  }
  return lists.bone.length+' 个节点 · '+n+' 个共享骨架模型'
 });
 group('参数曲线、表情与动作',fail=>{
  let n=0;
  for(const r of lists.param){
   const v=read(r,'value',r.raw.value);
   if(!between(v))fail(r,'参数输入超出 0–1');
   for(const {slot,target,points,kind,axis} of r.raw.bindings){
    n++;
    if(!linked(r,'bone:'+slot+'/'+target)||!['scale','position','rotation'].includes(kind)||!['x','y','z'].includes(axis))fail(r,'规则无效 · '+target);
    if(points.length<2||points.some(([x,y],i)=>!Number.isFinite(x)||!Number.isFinite(y)||(i&&x<=points[i-1][0]))||
        !Number.isFinite(lerpRule({curve:points},v)))fail(r,'采样点或输出无效 · '+target)
   }
  }
  for(const r of lists.expression)for(const t of r.raw.targets){
   if(t.slot!=='head'||!linked(r,'morph:'+t.index)||!between(read(r,'weight.'+t.index,t.value)))fail(r,'形态键或权重无效 · #'+t.index)
  }
  for(const r of lists.clip){
   const a=r.raw;
   if(a.joints.length!==a.tracks||!(a.duration>0))fail(r,'轨道数或时长无效');
   for(const j of a.joints)if(!linked(r,'bone:base/'+j))fail(r,'动作缺少目标骨骼 · '+j)
  }
  return format(n)+' 条规则 · '+lists.expression.length+' 个表情 · '+lists.clip.length+' 段动作'
 });
 group('物理骨链与碰撞体',fail=>{
  const {rigs,colliders}=data.rigPhysics;let chains=0;
  for(const r of lists.physics){
   const a=r.raw,groups=rigs[a.model]||[];
   if(groups.length!==a.physics.length)fail(r,'物理组数不符');
   groups.forEach(({parents,anchors,fixed},i)=>{
    chains++;
    if(parents.length!==a.physics[i]||parents.length!==a.chains[i]?.length||parents.length!==fixed.length||
       parents.some((p,j)=>!Number.isInteger(p)||p< -1||p>=j))fail(r,'第 '+(i+1)+' 组父节点或点数无效');
    for(const x of anchors)if(!assets.has('bone:base/'+x))fail(r,'缺少身体锚点 · '+x)
   })
  }
  for(const c of colliders){
   const bone=assets.get('bone:base/'+c.anchor);
   if(!bone||!c.radii.length||c.radii.some(v=>!(v>0&&Number.isFinite(v))))fail(bone,'碰撞体锚点或半径无效 · '+c.hit)
  }
  return chains+' 组骨链 · '+colliders.length+' 个碰撞体'
 });
 group('灯光与着色器',fail=>{
  for(const r of lists.light){
   const {source,...light}=r.raw;
   for(const k of Object.keys(light))light[k]=read(r,k,light[k]);
   if(!linked(r,'shader:'+light.style))fail(r,'着色器引用无效');
   try{checkLighting(light)}catch(error){fail(r,error.message)}
  }
  return lists.light.length+' 份灯光配置 · 渲染模式与参数范围'
 });
 group('当前角色装配与顶点权重',fail=>{
  if(!role)return;
  const {doc,source,assembly}=role,ids=references(doc);
  for(const id of ids)if(!source.files[id]?.content)fail(null,'装配缺少资源 · '+id);
  let vertices=0;
  if(assembly.units.size!==doc.parts.length)fail(null,'装配数量与角色文档不符');
  for(const {slot,asset} of doc.parts){
   const unit=assembly.units.get(slot),owner={slot,name:slotNames[slot]||slot};
   if(unit?.id!==asset||!unit.meshes.length){fail(owner,'槽位未装配对应网格','none');continue}
   const skin=skinStats(unit);vertices+=skin.vertices;
   if(skin.invalid)fail(owner,format(skin.invalid)+' 个顶点权重异常或骨骼无效','weights')
  }
  return doc.parts.length+' 个部件 · '+ids.length+' 个文件引用 · '+format(vertices)+' 个蒙皮顶点'
 });
 const failed=checks.reduce((sum,x)=>sum+x.issues.length,0);
 const skipped=checks.filter(x=>x.status==='skipped').length;
 const summary=checks.filter(x=>x.status==='passed').length+' 项通过'+(failed?' · '+failed+' 个问题':'')+(skipped?' · '+skipped+' 项跳过':'');
 return {summary,revision:data.revision,generatedAt:new Date().toISOString(),elapsedMs:Math.round(performance.now()-start),
  assetCount:assets.size,draftCount:edits.size,character:role?.doc.parts.map(({slot,asset})=>({slot,asset}))??null,
  failed,skipped,checks,limits,manual}
}

const statuses={failed:'异常',passed:'通过',skipped:'跳过'};
const stamp=r=>new Date(r.generatedAt).toLocaleString('zh-CN',{hour12:false})+' · '+r.elapsedMs+' ms';
function results(r,interactive){
 return r.checks.map((x,i)=>'<div class="av-test '+x.status+'"><b>'+e(x.name)+'</b><span>'+e(x.detail)+'</span><strong>'+statuses[x.status]+'</strong></div>'+
  x.issues.map((v,j)=>'<div class="av-issue">'+e([v.name,v.key||v.slot,v.message].filter(Boolean).join(' · '))+
   (interactive&&(v.key||v.slot)?'<button data-locate="'+i+','+j+'">定位 '+icon('ArrowRight',14)+'</button>':'')+'</div>').join('')
 ).join('')
}
function download(r,html){
 const body=html?'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>资产验证报告</title>'+
  '<style>body{font:15px/1.7 sans-serif;color:#192e4a;max-width:940px;padding:24px;margin:auto;overflow-wrap:anywhere}.av-test{display:flex;gap:16px;border-top:1px solid #dae3ef;padding:10px 0}.av-test span{flex:1}.failed,.av-issue{color:#af3124}.passed strong{color:#087f72}.skipped{color:#90610c}</style>'+
  '<h1>资产验证报告</h1><h2>'+e(r.summary)+'</h2><p>'+e(stamp(r))+' · 内置 0000 · '+r.assetCount+' 项资产 · '+r.draftCount+' 项草稿修改<br>版本 '+e(r.revision)+'</p>'+
  results(r,false)+'<p>'+e(limits)+'</p><p>'+e(manual)+'</p></html>':JSON.stringify(r,null,2);
 const link=document.createElement('a');
 link.href=URL.createObjectURL(new Blob([body],{type:html?'text/html;charset=utf-8':'application/json;charset=utf-8'}));
 link.download='asset-check-0000-'+r.generatedAt.replace(/[:.]/g,'-')+(html?'.html':'.json');
 link.click();setTimeout(()=>URL.revokeObjectURL(link.href),10000)
}
export function showValidation(container,ctx){
 const previous=cache.get(container),r=previous?.report,stale=r&&previous.signature!==signature(ctx);
 const disabled=r&&!stale?'':' disabled';
 container.innerHTML='<div class="av-panel"><div class="av-title"><h1>自动验证</h1>'+
  '<button class="primary" data-verify="run">'+icon('Play',16)+(r?'重新验证':'一键验证')+'</button>'+
  '<button class="outline" data-verify="html"'+disabled+'>'+icon('FileDown',16)+'导出 HTML</button>'+
  '<button class="outline" data-verify="json"'+disabled+'>'+icon('FileJson',16)+'导出 JSON</button></div>'+
  '<div class="av-run"><div class="av-state" role="status">'+icon(r?.failed?'TriangleAlert':'ListChecks',21)+
  '<b>'+(stale?'输入已变化，请重新验证':r?e(r.summary):'准备就绪')+'</b>'+(r&&!stale?'<small>'+e(stamp(r))+'</small>':'')+'</div>'+
  '<p>内置 0000 · '+format(ctx.g.assets.size)+' 项资产 · '+ctx.edits.size+' 项草稿修改 · '+
  (ctx.role?'含当前角色装配':ctx.unavailable?'示例载入失败，已跳过角色装配':'将自动载入 00 号示例装配')+'</p>'+
  (r&&!stale?results(r,true):'<p>自动检查引用、网格、材质与贴图、套装、骨架、驱动、物理和灯光。完成后可导出可读报告或结构化数据。</p>')+
  '</div><div class="av-note">'+e(limits)+'<br>'+e(manual)+'</div></div>';
 container.onclick=ev=>{
  const btn=ev.target.closest('button');if(!btn||btn.disabled)return;
  const {verify,locate}=btn.dataset;
  if(verify==='run'){
   btn.disabled=true;btn.textContent='正在验证…';
   requestAnimationFrame(async()=>{
    if(!ctx.role&&ctx.loadRole){
     btn.textContent='载入角色并验证…';
     ctx.role=await ctx.loadRole();
     ctx.unavailable=!ctx.role
    }
    if(!container.contains(btn))return;
    cache.set(container,{signature:signature(ctx),report:run(ctx)});showValidation(container,ctx)
   })
  }else if(verify==='html'||verify==='json')download(r,verify==='html');
  else if(locate){
   const [i,j]=locate.split(','),target=r.checks[i].issues[j];
   if(target.slot)ctx.openRole(target.slot,target.layer);else ctx.openAsset(target.key)
  }
 }
}
