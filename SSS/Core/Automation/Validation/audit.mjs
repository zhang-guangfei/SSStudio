import plan from '../../../Tools/Library/requirements-0000.json' with {type:'json'};
import {references,slotName,renderStyles,resourceChannels,standardLight,serializeProject,parseProfile} from '../../Shared/document.mjs';
import {drivenKeys} from '../../Engine/Assembly/foundation.mjs';
import {sha} from '../../Storage/library.mjs';

const unique=list=>Array.from(new Set(list));
export async function auditAssembly(doc,lib,assembly){
 const files=[],problems=[],warnings=[...assembly.warnings],records=new Map();
 let originalLight=false;
 for(const id of references(doc)){
  try{
   const record=await lib.record(id),file=await lib.file(id);
   if(file.size!==record.bytes)throw Error('文件大小不一致。');
   if(id===doc.profile)originalLight=!!parseProfile(await file.text()).light;
   records.set(id,record);files.push({id,name:record.name,bytes:file.size,kind:record.kind,stats:record.stats,integrity:'ok'});
   for(const msg of record.info?.limitations||[])warnings.push(record.name+' · '+msg)
  }catch(err){problems.push({id,reason:err.message});files.push({id,integrity:'failed'})}
 }
 const slots=doc.parts.map(p=>({
  slot:p.slot,label:slotName(p.slot),source:p.asset,mode:p.mode,anchor:p.anchor||null,visible:p.visible,
  hidden:p.hidden.length,sculpt:p.sculpt??null,matOverrides:Object.keys(p.materials).length,
  prefab:p.prefab,textures:unique(Object.values(p.materials).flatMap(m=>resourceChannels.map(k=>m[k]).filter(Boolean)))
 }));
 const valid=(...ids)=>ids.filter(id=>records.has(id));
 const byMetric=k=>unique(slots.filter(s=>records.get(s.source)?.stats?.[k]>0).map(s=>s.source));
 const models=byMetric('meshes'),shapes=byMetric('morphs'),lamps=byMetric('lights');
 const tex=unique([...byMetric('textures'),...valid(...slots.flatMap(s=>s.textures))]);
 const controls=drivenKeys(doc,assembly,{brush:true});
 const unmatched=Object.keys(doc.values).filter(k=>!controls.has(k));
 if(unmatched.length)warnings.push(unmatched.length+' 项参数未设置模型联动。');
 const groups={
  identity:[valid(doc.card),doc.card?'已登记底卡，尚未核对初始预设。':'未登记外部底卡。'],
  mesh:[models,slots.length+' 个装配槽位，'+models.length+' 个独立模型原件。'],
  rig:[byMetric('bones'),assembly.stats.bones+' 根运行时骨骼。'],
  skin:[byMetric('skinned'),slots.filter(s=>s.mode==='skin').length+' 个部件使用基础骨架。'],
  shapes:[shapes,assembly.stats.morphs+' 个形态键，'+doc.bindings.length+' 条显式联动，'+slots.filter(s=>s.sculpt!==null).length+' 个手动调形网格。'],
  materials:[byMetric('materials'),slots.reduce((n,v)=>n+v.matOverrides,0)+' 项材质覆盖。'],
  textures:[tex,tex.length+' 个含贴图的模型或独立贴图文件。'],
  camera:[byMetric('cameras'),'视口垂直视角 '+doc.light.fov+'°。内嵌相机只作登记。'],
  lights:[unique([...lamps,...(originalLight?valid(doc.profile):[])]),lamps.length+' 个模型含灯光。'+(originalLight?'外观配置包含灯光。':'工作室默认灯光只作为预览。')],
  surface:[[],'没有核实同一镜头下的原作渲染参照。当前使用 '+renderStyles[doc.light.style]+'。'],
  animation:[byMetric('animations'),'可在各部件中独立播放内嵌动作。']
 };
 const items=plan.groups.map(({key,label,description,expected})=>{
  const [assets,observation]=groups[key];
  return {key,label,description,expected,observation,assets,status:assets.length?'present-unverified':'missing'}
 });
 return {
  format:'charaAuto.Audit',version:1,generatedAt:new Date().toISOString(),target:doc.target,name:doc.name,
  sourceIdentityVerified:false,scope:'只验证当前装配与原件摘要，不判定具体角色身份或视觉还原程度。',
  library:doc.library,expression:doc.expression,assemblyDigest:await sha(new Blob([serializeProject(doc)])),files,slots,groups:items,
  evidenceCount:items.filter(g=>g.assets.length).length,totalGroups:items.length,runtime:assembly.stats,
  parameters:{values:Object.keys(doc.values).length,rules:doc.bindings.length,unlinked:unmatched},
  previewLight:doc.light,usesDefaultPreview:JSON.stringify(standardLight)===JSON.stringify(doc.light),
  warnings:unique(warnings),problems
 }
}
