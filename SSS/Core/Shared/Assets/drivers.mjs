import clips from '../../Engine/Motion/svs-pose-data.mjs';
import {rotationBytes} from '../../Engine/Motion/svs-poses.mjs';
import {params} from '../../Engine/Parameters/parameters.mjs';

// Maximum local rotation from sample zero, over the clip's stored samples.
// Quaternion signs are equivalent. Do not treat this as world-space travel.
function rotationPeaks(clip){
 const bytes=rotationBytes(clip),view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const stride=clip.joints.length*8;
 const quat=offset=>[0,2,4,6].map(k=>view.getInt16(offset+k,true));
 return clip.joints.map((_,i)=>{
  const first=quat(i*8),length=Math.hypot(...first);
  let peak=0;
  for(let k=i*8+stride;k<bytes.length;k+=stride){
   const q=quat(k),dot=first.reduce((sum,v,j)=>sum+v*q[j],0);
   const cosine=Math.abs(dot)/(length*Math.hypot(...q));
   peak=Math.max(peak,Math.acos(Math.min(1,cosine))*360/Math.PI);
  }
  return Number(peak.toFixed(4));
 });
}

const labels=new Map(params.map(p=>[p.key,p.name]));
export function drivers(doc,morphs){
 const expressions=(doc.expressions??[]).map(({id,name,targets})=>({
  id,name,targets:targets.map(({slot,target:index,value})=>({
   slot,index,value,name:slot==='head'?morphs[index]?.name??'#'+index:'#'+index
  }))
 }));
 const byKey=new Map();
 for(const rule of doc.bindings??[]){
  const {key:id,slot,target,kind,axis,curve,low,center,high}=rule;
  if(!byKey.has(id))byKey.set(id,{
   id,name:doc.labels?.[id]??labels.get(id)??id,value:doc.values[id]??.5,bindings:[]
  });
  byKey.get(id).bindings.push({slot,target,kind,axis:axis??null,points:curve??[[0,low],[.5,center],[1,high]]});
 }
 const actions=clips.map(clip=>{
  const {id,name,duration,joints,hips}=clip;
  return {id,name,duration,tracks:joints.length,joints,hips,peakDegrees:rotationPeaks(clip)};
 });
 return {parameters:[...byKey.values()],expressions,actions}
}
export const profileParameters=cfg=>Object.entries(cfg.values??{}).map(([id,value])=>({id,name:cfg.labels?.[id]??labels.get(id)??id,value}));
