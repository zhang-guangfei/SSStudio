import {params} from './parameters.mjs';

// Keep the full source code (BodyShoulderW and ShoulderW are different).
// Expand terminal W/H for public names, but never infer a binding by name.
const keys=new Map();
const fields=params.map(({key,area,id:sourceId,code,...rest})=>{
 const short=area+'.'+code[0].toLowerCase()+code.slice(1);
 const id=short.replace(/W$/,'Width').replace(/H$/,'Height');
 for(const alias of [key,id,short]){
  if(keys.has(alias)&&keys.get(alias)!==key)throw Error('参数名称重复 · '+alias);
  keys.set(alias,key)
 }
 return {key,id,area,code,sourceId,...rest,min:0,max:1}
});

export function resolveParameter(name){
 const key=keys.get(name);
 if(!key)throw Error('未知的形态参数 · '+String(name));
 return key
}

// Report original card values even when they exceed the editing interval.
// linked reflects targets actually found by solveParameters on this rig.
export function getParameterDefinitions(doc,plan){
 const linked=new Set(plan.linked);
 return fields.map(field=>({
  ...field,
  name:doc.labels?.[field.key]??field.name,
  value:doc.values[field.key]??.5,
  linked:linked.has(field.key)
 }))
}
