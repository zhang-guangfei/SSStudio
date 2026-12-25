import {defaults,params,solveParameters} from '../Parameters/parameters.mjs';
import {checked,demand,empty,num,parseProfile,piece} from '../../Shared/document.mjs';
import {defs as sculptDefs} from '../Body/deform.mjs';

// A neutral starting point for the 97 common controls. These are not sampled
// character values. A model only deforms where the author supplied bindings.
const keys=params.map(p=>p.key);
function profileData(config){
 return config===null?{}:parseProfile(JSON.stringify(config))
}
function neutralWith(overrides){
 const values=defaults();
 for(const k of keys)if(overrides&&Object.hasOwn(overrides,k)){
  demand(num(overrides[k],0,1),'起始参数应在 0 到 1 之间 · '+k);
  values[k]=overrides[k]
 }
 return values
}

export function newFoundation(bodyId,headId,config=null,mode='world'){
 demand(bodyId!==headId,'请分别选择身体模型和头部模型。');
 demand(mode==='world'||mode==='skin','头部装配请使用场景坐标或共享骨架。');
 const doc=empty(),cfg=profileData(config);
 doc.parts=[piece('base',bodyId),{...piece('head',headId),mode}];
 doc.values={...cfg.values,...neutralWith(cfg.values)};
 Object.assign(doc.light,cfg.light);
 for(const k of ['labels','bindings','expressions','expression'])if(cfg[k]!==undefined)doc[k]=cfg[k];
 return checked(doc)
}

// Mutate only the draft passed by the editor's undo transaction. Keep custom
// channels and every non-shape setting, including the current expression.
export function resetFoundation(doc,profile=null){
 const values={...doc.values,...neutralWith(profileData(profile).values)};
 checked({...doc,values});
 doc.values=values;
 return doc
}

export function drivenKeys(doc,assembly,{brush=false}={}){
 const linked=new Set(solveParameters(doc,assembly?.rig??{}).linked);
 if(brush)for(const [slot,unit] of assembly.units)if(unit.sculpt){
  for(const [key] of sculptDefs)if(!doc.bindings.some(b=>b.key===key&&b.slot===slot))linked.add(key)
 }
 return linked
}

export function foundationStatus(doc,assembly){
 const parts=new Map(doc.parts.map(p=>[p.slot,p]));
 const loaded=slot=>{
  const part=parts.get(slot),unit=assembly?.units.get(slot);
  return part&&unit?.id===part.asset?unit:null
 };
 const visible=slot=>{
  const part=parts.get(slot),unit=loaded(slot);
  if(!part?.visible||!unit)return false;
  const hidden=new Set(part.hidden);
  return unit.meshes.some((mesh,i)=>{
   if(hidden.has(i))return false;
   for(let n=mesh;n;n=n.parent)if(!n.visible)return false;
   return true
  })
 };
 const body=visible('base'),head=visible('head');
 const present=new Set(keys.filter(key=>num(doc.values[key],0,1)));
 const linked=drivenKeys(doc,assembly);
 const ready=body&&head&&parts.get('base').asset!==parts.get('head').asset&&present.size===keys.length;
 return {body,head,values:present.size,linked:[...present].filter(k=>linked.has(k)).length,ready}
}

export function foundationReview(doc,assembly,lib){
 const {body,head,values,linked,ready}=foundationStatus(doc,assembly);
 const driven=drivenKeys(doc,assembly,{brush:true});
 const parts=doc.parts.filter(p=>['base','head'].includes(p.slot)).map(p=>{
  const asset=lib.assets.get(p.asset);
  return {slot:p.slot,id:p.asset,mode:p.mode,name:asset?.name,stats:asset?.stats}
 });
 const missing=keys.filter(k=>!num(doc.values[k],0,1));
 return {format:'charaAuto.FoundationReview',version:1,generatedAt:new Date().toISOString(),target:doc.target,
  rig:assembly.rig,
  layers:{
   L0:{body,head,parts},
   L1:{linked,rules:doc.bindings.length,unlinked:keys.filter(k=>!driven.has(k)),warnings:[...assembly.warnings]},
   L2:{values,missing,profile:doc.profile,card:doc.card},
   L3:{visible:assembly.visible,stats:assembly.stats,ready,style:doc.light.style,expression:doc.expression?.id||null}
  },
  scope:'就绪仅指头身两个分件可见且 97 项数值齐全，不代表参数已全部联动或已核实人物身份。'}
}
