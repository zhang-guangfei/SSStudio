import {resourceChannels} from '../../Shared/document.mjs';
import {indexScene} from '../../Automation/Validation/inspection.mjs';
import {readModel} from '../../IO/Models/models.mjs';

export const jointName=b=>b?.userData?.name||b?.name||'';
const skinCache=new WeakMap(),sourceCache=new WeakMap();

// A garment can rebind to the very same skeleton under a new weight patch.
// Cache by live skeleton and attributes, never by slot, filename or pose.
export function skinInfo(unit){
 const meshes=unit?.meshes.filter(m=>m.isSkinnedMesh)??[];
 const before=skinCache.get(unit);
 if(before&&before.refs.length===meshes.length&&before.refs.every((r,i)=>{
  const m=meshes[i],a=m.geometry.attributes;
  return r.mesh===m&&r.skeleton===m.skeleton&&a.skinIndex===r.index&&a.skinWeight===r.weights
 }))return before;
 const counts=new Map(),joints=new Set(),refs=[];
 for(const mesh of meshes){
  const {skinIndex:index,skinWeight:weights}=mesh.geometry.attributes;
  const {skeleton}=mesh;
  refs.push({mesh,skeleton,index,weights});
  if(!skeleton||!weights||!index)continue;
  for(const b of skeleton.bones)joints.add(b);
  for(let i=0;i<weights.count;i++){
   for(let k=0;k<weights.itemSize;k++){
    const w=weights.getComponent(i,k);
    if(!(w>0))continue;
    const bone=skeleton.bones[index.getComponent(i,k)];
    if(!bone)continue;
    let row=counts.get(bone);
    if(!row){row={bone,name:jointName(bone),count:0,max:0,meshes:new Set()};counts.set(bone,row)}
    if(row.mesh!==mesh||row.last!==i){
     row.count++;row.mesh=mesh;row.last=i;row.sum=0;row.meshes.add(mesh)
    }
    row.sum+=w;row.max=Math.max(row.max,row.sum)
   }
  }
 }
 const rows=[...counts.values()].sort((a,b)=>b.count-a.count);
 const result={refs,joints,rows,counts};
 if(unit)skinCache.set(unit,result);
 return result
}

// A physics patch changes a subset of the live JOINTS/WEIGHTS attributes.
// Decode the original only on demand for such a unit. Retain counts, never
// another graph or decoded texture. A failed source read can be retried.
export function sourceInfluences(unit,lib){
 if(!sourceCache.has(unit)){
  const pending=(async()=>{
   const model=await readModel(await lib.file(unit.id,'model'));
   try{
    const {rows,joints}=skinInfo(indexScene(model));
    return {joints:joints.size,weighted:rows.length,counts:new Map(rows.map(r=>[r.name,r.count]))}
   }finally{model.dispose()}
  })();
  sourceCache.set(unit,pending);
  pending.catch(()=>sourceCache.delete(unit))
 }
 return sourceCache.get(unit)
}

export function visibleWeight(row,partMeshes){
 return !!row&&Array.from(row.meshes).some(m=>partMeshes?partMeshes.has(m):m.visible)
}

export function hitRules(doc,slot,skin){
 const part=doc.parts.find(p=>p.slot===slot);
 if(!part)return [];
 const host=part.mode==='skin'?'base':slot;
 const names=new Set(skin.rows.map(row=>row.name));
 return doc.bindings.filter(b=>b.kind==='morph'?b.slot===slot:b.slot===host&&names.has(b.target))
}

export function textureCount(p,unit){
 return unit?.settings.reduce((n,{source,active,id})=>{
  const edit=p.materials[id]||{};
  return n+resourceChannels.filter(k=>edit[k]===undefined?source[k]||active[k]:edit[k]).length
 },0)??0
}

// A mask rule is a bit field for a single asset. Its face count differs
// from the live union whenever garments overlap or are currently hidden.
export function maskSize(assembly,part){
 const base=assembly.units.get('base');
 const spec=base?.source.sourceJSON?.asset?.extras?.charaAutoCoverage;
 if(!part||spec?.version!==1)return null;
 const custom=assembly.coverage;
 const extension=custom?.base===base.id&&custom.triangles===spec.triangles?custom.rules:[];
 const rule=[...spec.rules??[],...extension].findLast(r=>r.asset===part.asset&&r.slot===part.slot);
 if(!rule?.mask||rule.mask.length!==4*Math.ceil(spec.triangles/24))return null;
 let count=0;
 try{
  for(const byte of atob(rule.mask)){
   let b=byte.charCodeAt(0);
   while(b){count++;b&=b-1}
  }
 }catch{return null}
 return count
}
