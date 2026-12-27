import {assetBytes} from '../../IO/Packages/assets.mjs';
import {demand} from '../../Shared/document.mjs';

export const knownHead=(looks,asset)=>!!asset&&(asset===looks?.head||!!looks?.heads?.some(h=>h.asset===asset));

// A charaAuto PNG stores file references. Resolve a built-in alternate head
// on a fresh install without replacing either its card data or its materials.
export async function restoreHead(lib,doc,start){
 if(doc.library?.id!=='samples-0000')return;
 const asset=doc.parts.find(p=>p.slot==='head')?.asset;
 if(!knownHead(start?.looks,asset)||lib.assets.has(asset))return;
 const f=start.looks.files[asset];
 demand(f?.kind==='model','请先载入内置 00 号头部。');
 const entry=await lib.prepare(new File([await assetBytes(f)],f.name,{type:'model/gltf-binary'}),'model');
 demand(entry.record.id===asset,'头部模型摘要不匹配。');
 await lib.register(entry)
}

// The two source geometries share the same canonical material and morph
// indices. Retain the user's bindings, edits, pose and expression channels.
export async function selectHead(lib,doc,start,id,missing){
 const head=doc.parts.find(p=>p.slot==='head'),looks=start?.looks;
 if(doc.library?.id!=='samples-0000'||!knownHead(looks,head?.asset)||!looks.heads){
  demand(missing,'请选择内置 00 号人物。');return
 }
 const selected=looks.heads.find(h=>h.id===id);
 if(!selected){
  demand(missing,'未登记的头型。');
  missing.push('头型 #'+id);return
 }
 if(head.asset!==selected.asset){
  head.asset=selected.asset;
  await restoreHead(lib,doc,start)
 }
 doc.sv.face.headId=id
}
