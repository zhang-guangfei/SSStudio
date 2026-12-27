import {auditAssembly} from './audit.mjs';
import {checked,lightLimits,renderStyles,resourceChannels,slotName} from '../../Shared/document.mjs';

const group=(name,tab)=>({name,tab,status:'pass',summary:'',issues:[]});
function issue(row,message,slot,asset){
 row.status='fail';
 row.issues.push({message,slot,asset})
}
function skip(row,message){row.summary=message;row.status='skip'}
const label=n=>n.toLocaleString('zh-CN');

export function checkSkin(mesh){
 const {skinIndex:indices,skinWeight:weights,position}=mesh.geometry.attributes;
 if(!indices||!weights||!mesh.skeleton||indices.count!==position.count||weights.count!==position.count||
    indices.itemSize!==4||weights.itemSize!==4)return {count:0,problem:'缺失或不匹配的蒙皮属性'};
 const {bones,boneInverses}=mesh.skeleton;
 if(!bones.length||bones.length!==boneInverses.length||boneInverses.some(m=>!m?.elements.every(Number.isFinite)))
  return {count:0,problem:'逆绑定矩阵不完整'};
 let bad=0,first;
 for(let i=0;i<weights.count;i++){
  let sum=0,invalid=false;
  for(let k=0;k<4;k++){
   const w=weights.getComponent(i,k),j=indices.getComponent(i,k);
   sum+=w;
   if(!Number.isFinite(w)||w<0||w>1||!Number.isInteger(j)||!bones[j])invalid=true
  }
  if(invalid||Math.abs(sum-1)>.001){bad++;first??=i}
 }
 return {count:weights.count,problem:bad?label(bad)+' 个顶点的关节或权重异常，首个顶点 #'+first:null}
}

function checkCatalog(row,looks,lib,drafts){
 const index=looks?.assetIndex;
 if(!index&&!drafts.length)return skip(row,'当前版本没有内置资产索引');
 const choices=new Set(),sets=new Set();
 for(const {p,slot,selection,name} of index?looks.catalog:[]){
  choices.add(slot+'/'+selection);
  const key='part:'+slot+'/'+selection;
  const model=index.models[p.asset];
  if(!model?.meshes.length||model.meshes.some(m=>m.vertices<=0||m.triangles<=0||!model.materials[m.material]))
   issue(row,name+' · 模型或网格材质槽不完整',null,key);
  for(const [k,m] of Object.entries(p.materials)){
   if(!model?.materials[k])issue(row,name+' · 材质槽 '+k+' 缺失',null,key);
   for(const ch of resourceChannels)if(m[ch]){
    const t=index.textures[m[ch]];
    if(!t?.width||!t?.height)issue(row,name+' · '+ch+' 贴图未解析',null,key)
   }
  }
 }
 for(const outfit of looks?.outfits??[]){
  const key='set:'+outfit.code;
  if(sets.has(outfit.id))issue(row,outfit.code+' · 套装重复',null,key);
  sets.add(outfit.id);
  for(const [slot,v] of Object.entries(outfit.slots))if(v.id&&!choices.has(slot+'/'+v.id))
   issue(row,outfit.code+' · '+slotName(slot)+'款式 #'+v.id+' 不存在',null,key)
 }
 for(const {key,prop,before,after} of drafts){
  const [type,field]=prop.split('.');
  const fail=reason=>issue(row,'草稿 '+key+' · '+reason,null,key);
  if(type==='map'&&(!resourceChannels.includes(field)||(!index?.textures[after]&&lib.assets.get(after)?.kind!=='texture')))fail('纹理引用缺失');
  if(type==='part'&&(!choices.has(after)||before.split('/')[0]!==after.split('/')[0]))fail('部件与槽位不匹配');
  if(type==='style'&&!renderStyles[after])fail('未知着色器');
  if(typeof after==='number'&&!Number.isFinite(after))fail('数值无效');
  if(['color','palette','tint'].includes(type)&&!/^#[0-9a-f]{6}$/i.test(after))fail('颜色无效')
 }
 row.summary=label(choices.size)+' 款 · '+sets.size+' 套 · '+label(Object.keys(index?.textures??{}).length)+' 张贴图'+
  (drafts.length?' · '+drafts.length+' 项草稿':'')
}

function checkPhysics(row,assembly,index){
 const info=index?.rigPhysics;
 if(!info&&!assembly.cloth)return skip(row,'当前角色没有动态服装配置');
 let chains=0;
 for(const [id,groups] of Object.entries(info?.rigs??{})){
  if(!index.models[id])issue(row,'骨链未关联到模型 · '+id.slice(0,10));
  for(const chain of groups){
   chains++;
   if(!chain.names.length||chain.names.length!==chain.parents.length||chain.parents.some((p,i)=>!Number.isInteger(p)||p< -1||p>=i))
    issue(row,'骨链节点或顺序异常 · '+(chain.names[0]||id.slice(0,10)))
  }
 }
 for(const body of info?.colliders??[])if(!body.anchor||body.radii.some(r=>!(r>0)))issue(row,'碰撞体参数异常 · '+body.hit);
 for(const [slot,u] of assembly.units)if(u.cloth?.bones.some(b=>!b.matrixWorld.elements.every(Number.isFinite)))
  issue(row,'服装节点矩阵异常',slot);
 row.summary=chains+' 条骨链 · 碰撞体定义 '+(info?.colliders.length??0)+'，当前启用 '+(assembly.cloth?.stats.colliders??0)
}

export async function checkWorkspace({doc,lib,assembly},looks,revision,stage,progress=()=>{},drafts=[]){
 const rows=[],tasks=[];
 const add=(name,tab,fn,needsParts=true)=>tasks.push(async()=>{
  const row=group(name,tab);rows.push(row);
  progress('正在检查 '+rows.length+' / '+tasks.length+' · '+name);
  if(!doc.parts.length&&needsParts)return skip(row,'尚未装入角色');
  try{await fn(row)}catch(error){issue(row,error.message||String(error))}
 });
 const report={format:'charaAuto.WorkspaceCheck',version:1,generated:new Date().toISOString(),name:doc.name,target:doc.target,
  revision:revision||null,library:doc.library,stats:assembly.stats,clip:doc.clip??doc.motion?.id??null,time:stage.timeline,
  camera:{position:stage.camera.position.toArray(),target:stage.controls.target.toArray(),fov:stage.camera.fov},
  scope:'目录检查内置款式、套装和草稿引用，当前装配校验原件并检查运行数据。未应用的配方草稿不计入角色。穿模、闪烁和遮罩边缘需在视口复核。',rows};
 add('内置款式与草稿','catalog',r=>checkCatalog(r,looks,lib,drafts),false);
 add('装配单与原件','assets',async r=>{
  checked(doc);
  const audit=await auditAssembly(doc,lib,assembly);
  report.digest=audit.assemblyDigest;report.files=audit.files;report.warnings=audit.warnings;
  for(const {id,reason} of audit.problems){
   const entry=audit.slots.find(p=>p.source===id||p.textures.includes(id));
   issue(r,reason+' · '+id.slice(0,12),entry?.slot)
  }
  r.summary=audit.files.length+' 份文件 · 逐件核对大小与 SHA-256'
 });
 add('槽位与网格','assets',r=>{
  for(const p of doc.parts){
   const u=assembly.units.get(p.slot);
   if(!u||u.id!==p.asset||!u.meshes.length||p.hidden.some(i=>!u.meshes[i]))issue(r,'槽位内容与原件不符',p.slot);
   else if(u.meshes.some(m=>!m.geometry.attributes.position?.count))issue(r,'缺少顶点',p.slot)
  }
  if(!assembly.visible||!report.stats.triangles)issue(r,'没有可导出的可见网格');
  r.summary=doc.parts.length+' 个部件 · 可见 '+report.stats.meshes+' 个网格 · '+label(report.stats.triangles)+' 面'
 });
 add('骨架与蒙皮','rig',r=>{
  let count=0;
  for(const [slot,u] of assembly.units)for(const mesh of u.meshes)if(mesh.isSkinnedMesh){
   const result=checkSkin(mesh);count+=result.count;
   if(result.problem)issue(r,(mesh.name||slotName(slot))+' · '+result.problem,slot)
  }
  r.summary=report.stats.bones+' 根骨骼 · '+label(count)+' 个蒙皮顶点';
  if(!count&&!r.issues.length)skip(r,'静态模型没有蒙皮数据')
 });
 add('形态与参数联动','drivers',r=>{
  for(const item of assembly.plan?.issues??[])issue(r,(item.key||'表情')+' 未绑定到 '+item.target,item.slot);
  for(const [slot,u] of assembly.units)if(u.source.morphs.some(m=>!Number.isFinite(m.value)))issue(r,'形态键值异常',slot);
  r.summary=report.stats.morphs+' 个形态键 · '+doc.bindings.length+' 条规则 · '+(assembly.plan?.linked.length??0)+' 项已联动'
 });
 add('动作与表情','motion',r=>{
  let clips=0;
  for(const [slot,u] of assembly.units)for(const clip of u.source.clips){
   clips++;
   if(!Number.isFinite(clip.duration)||clip.duration<0||!clip.tracks.length)issue(r,'无效的动作片段 · '+clip.name,slot)
  }
  for(const expr of doc.expressions??[])for(const t of expr.targets)
   if(!assembly.units.get(t.slot)?.source.morphs[t.target])issue(r,expr.name+' · 缺少形态键 #'+t.target,t.slot);
  if(stage.period>0)clips++;
  r.summary=clips+' 个可用片段 · '+(doc.expressions?.length??0)+' 个表情预设';
  if(!clips&&!doc.expressions?.length)skip(r,'没有可检查的动作或表情预设')
 });
 add('骨链与碰撞体','physics',r=>checkPhysics(r,assembly,looks?.assetIndex),false);
 add('材质与纹理','materials',r=>{
  let materials=0,textures=0;
  for(const p of doc.parts){
   const u=assembly.units.get(p.slot);
   for(const [i,m] of Object.entries(p.materials)){
    if(!u?.settings[i])issue(r,'缺少材质槽 #'+i,p.slot);
    for(const key of resourceChannels)if(m[key]){
     textures++;
     const binding=assembly.textures.get([p.slot,i,key].join('|'));
     if(binding?.id!==m[key]||!binding.texture.image?.width)issue(r,'通道未加载 · '+key,p.slot)
    }
   }
   for(const m of u.settings){
    materials++;
    for(const [mesh,original] of u.originals)if([original].flat().includes(m.source)){
     for(const key of resourceChannels){
      const tex=m.active[key];if(!tex?.isTexture)continue;
      const uv='uv'+(tex.channel||'');
      if(!mesh.geometry.attributes[uv])issue(r,m.name+' · 缺少 '+uv,p.slot)
     }
    }
   }
  }
  r.summary=materials+' 个材质槽 · '+textures+' 项外部纹理绑定'
 });
 add('灯光与着色器','light',r=>{
  for(const [key,[min,max]] of Object.entries(lightLimits)){
   const n=doc.light[key];
   if(!Number.isFinite(n)||n<min||n>max)issue(r,'灯光参数超出范围 · '+key)
  }
  if(!renderStyles[doc.light.style])issue(r,'未识别的着色器');
  r.summary=renderStyles[doc.light.style]+' · 曝光 '+doc.light.exposure+' · 视角 '+doc.light.fov+'°'
 },false);
 for(const task of tasks)await task();
 return report
}
