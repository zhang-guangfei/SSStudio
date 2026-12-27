// Pure data only. No renderer, storage, PNG decoder or UI dependency.
import fields from '../../IO/Cards/Codec/fields.js';
import {calibrateBody} from './body-shape.mjs';
import {effectiveBodyValues} from './wear-values.mjs';
export {usesSVSBodySize} from './body-shape.mjs';

export const params=Object.freeze(fields.params.map(field=>Object.freeze({...field})));
const names=new Set(params.map(p=>p.key));
export const defaults=()=>Object.fromEntries(params.map(p=>[p.key,.5]));

// SSStudio.Shape v1 is the existing interchange format for normalized values.
// Only this boundary requires [0,1]. Source cards may retain out-of-range
// floats for lossless round trips. Clamp those only during evaluation.
export function shapeFile(values,mode='all'){
 const entries=Object.entries(values);
 if(!['all','changes'].includes(mode)||!entries.length||mode==='all'&&entries.length!==names.size)
  throw Error('形态参数数量或模式无效。');
 for(const [key,value] of entries){
  if(!names.has(key)||!Number.isFinite(value)||value<0||value>1)
   throw Error('形态参数无效或超出 0 到 1 · '+key)
 }
 return {format:'SSStudio.Shape',version:1,mode,values:Object.fromEntries(entries)}
}
export function exportShape(values){
 return shapeFile(Object.fromEntries(params.map(({key})=>[key,values[key]])))
}
export function mergeShape(values,shape){
 if(shape?.format!=='SSStudio.Shape'||shape.version!==1||!Object.hasOwn(shape,'mode'))
  throw Error('形态参数格式或版本错误。');
 return {...values,...shapeFile(shape.values,shape.mode).values}
}

export const lerpRule=(rule,value)=>{
 const t=Math.min(1,Math.max(0,value??.5))*2;
 if(rule.curve){
  const c=rule.curve,x=t*.5;
  for(let i=1;i<c.length;i++)if(x<=c[i][0]){
   const [a,y]=c[i-1],[b,z]=c[i];return y+(z-y)*((x-a)/(b-a))
  }
  return c.at(-1)[1]
 }
 return t<=1?rule.low*(1-t)+rule.center*t:rule.center*(2-t)+rule.high*(t-1)
};

// Input: a validated assembly and a JSON description of available targets.
// The result contains absolute morph weights and rest-relative joint
// operations. Expression blending happens *after* any external animation.
export function solveParameters(doc,rig){
 const {parts,bindings,expressions,expression}=doc;
 const values=effectiveBodyValues(doc);
 const active=new Map();
 for(const {slot,asset} of parts){
  const entry=rig[slot];
  if(entry?.asset===asset)active.set(slot,entry)
 }
 const drives=[],issues=[],blend=[],clamped=new Set(),linked=new Set();
 for(const rule of bindings){
  const {slot,key,kind,target,axis}=rule;
  const unit=active.get(slot);
  const problem=!unit?'missing-part':kind==='morph'?
   (target>=unit.morphCount?'missing-morph':null):
   unit.shared?'shared-joint':!(unit.jointIndex?.has(target)??unit.joints.includes(target))?'missing-joint':null;
  if(problem){issues.push({slot,key,target,reason:problem});continue}
  const v=values[key];
  if(v<0||v>1)clamped.add(key);
  const value=lerpRule(rule,v);
  drives.push(kind==='morph'?{slot,key,kind,target,value}:{slot,key,kind,target,axis,value});
  linked.add(key)
 }
 const preset=expression?.weight&&expression.id&&expressions?.find(p=>p.id===expression.id);
 if(preset)for(const {slot,target,value} of preset.targets){
  if(target<active.get(slot)?.morphCount)blend.push({slot,target,value,weight:expression.weight});
  else issues.push({slot,target,reason:'missing-expression'})
 }
 const body=calibrateBody(doc,active.get('base'),values,drives);
 return {...body,blend,linked:[...linked],unlinked:[...names].filter(k=>!linked.has(k)),clamped:[...clamped],issues}
}

export const blendExpression=(current,{value,weight})=>current+(value-current)*weight;
