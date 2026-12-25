import {accessoryParentId} from '../../IO/Cards/Codec/sv.mjs';
import {accessoryTransform} from '../Accessories/accessory-transform.mjs';
import {tintHair} from '../Hair/hair-tint.mjs';
import {changePart,demand,references} from '../../Shared/document.mjs';
import {bytesOf} from '../../App/embedded.mjs';

export const hairSlots=['front','back','side','otherHair'];
export const clothesSlots=['top','bottom','innerTop','innerBottom','gloves','legwear','socks','shoes'];
const item=slot=>slot.startsWith('item');
const current=(doc,slot)=>doc.parts.find(p=>p.slot===slot);
export const recipes=(start,slot)=>(start?.looks?.catalog??[]).filter(r=>r.slot===(item(slot)?'item0':slot));
export const recipeFor=(start,slot,sv)=>recipes(start,slot).find(r=>r.selection===sv.id&&(!item(slot)||sv.type===r.category));

export function recolor(doc,slot,reference){
 const part=current(doc,slot),setting=doc.sv.slots[slot];
 if(!part||!setting)return;
 const m=part.materials[0]??={};
 if(hairSlots.includes(slot)){
  tintHair(m,setting,reference.slots[slot])
 }else if(m.tints)m.tints=['color','color2','color3'].map((k,i)=>setting[k]??m.tints[i]);
 else if(setting.color)m.color=setting.color
}
export function placeAccessory(doc,slot,recipe){
 const part=current(doc,slot),setting=doc.sv.slots[slot];
 if(!recipe?.socket||!part||part.asset!==recipe.p.asset)return;
 const {anchor,position,rotation,scale}=accessoryTransform(setting,recipe.socket);
 Object.assign(part,{anchor,position,rotation,axisScale:scale,scale:1});
 if((setting.parentKeyType||accessoryParentId(recipe.socket))===13){
  part.position[1]-=.021;
  part.prefab='samples.glasses'
 }else if(part.prefab==='samples.glasses')part.prefab='samples.item0'
}
export async function applyGloss(doc,start,lib){
 const c=doc.sv?.hair;
 const choice=start?.looks?.gloss?.[c?.glossId];
 if(!choice)return;
 if(choice.id&&!lib.assets.has(choice.id)){
  const entry=start.looks.files[choice.id];
  demand(entry,'请先恢复 00 号预设中的高光贴图。');
  const file=new File([bytesOf(entry.content)],entry.name,{type:'image/png'});
  const {record}=await lib.add(file,'texture');
  demand(record.id===choice.id,'高光贴图摘要不符。')
 }
 for(const p of doc.parts){
  const mat=p.materials[0];
  if(!hairSlots.includes(p.slot)||mat?.role!=='hair'||!mat.hairCap)continue;
  mat.hairGloss=choice.id??null;
  if(c.glossSize===.5)delete mat.glossSize;
  else mat.glossSize=c.glossSize
 }
}
export async function dress(doc,slot,recipe,start,lib,reference){
 const p={...structuredClone(recipe.p),slot};
 const dependencies=references({...doc,card:null,profile:null,parts:[p]});
 for(const id of dependencies){
  if(lib.assets.has(id))continue;
  const f=start.looks.files[id];
  demand(f,'未找到已登记的部件，请恢复 00 号预设。');
  const file=new File([bytesOf(f.content)],f.name,{type:f.kind==='model'?'model/gltf-binary':'image/png'});
  const staged=await lib.prepare(file,f.kind);
  demand(staged.record.id===id,'部件摘要不匹配。');
  await lib.register(staged)
 }
 changePart(doc,slot,p.asset);
 doc.parts[doc.parts.findIndex(o=>o.slot===slot)]=p;
 const selection=doc.sv.slots[slot]??={};
 selection.id=recipe.selection;
 if(clothesSlots.includes(slot))p.visible=selection.visible!==false;
 if(item(slot)){
  if(selection.type===120){
   selection.color=p.materials[0]?.color??'#ffffff';
   selection.parentKeyType=accessoryParentId(recipe.socket)??0
  }
  placeAccessory(doc,slot,recipe);
  selection.type=recipe.category;
  p.visible=selection.visible!==false
 }
 recolor(doc,slot,reference);
 if(hairSlots.includes(slot))await applyGloss(doc,start,lib)
}

export function undress(doc,slot,reference){
 changePart(doc,slot,null);
 if(!reference?.slots?.[slot])return;
 doc.sv??=structuredClone(reference);
 const sel=doc.sv.slots[slot];
 sel.id=0;
 if(item(slot))sel.type=120
}

export async function wearCard(doc,start,lib,reference,missing){
 if(!reference||current(doc,'base')?.asset!==start.looks.base)return;
 for(const [slot,selection] of Object.entries(doc.sv.slots)){
  const empty=item(slot)?selection.type===120:selection.id===0&&!['front','back'].includes(slot);
  if(empty){
   if(current(doc,slot))changePart(doc,slot,null);
   continue
  }
  const recipe=recipeFor(start,slot,selection);
  if(recipe)await dress(doc,slot,recipe,start,lib,reference);
  else{
   missing.push(slot+' #'+selection.id);
   // A fallback is a preview only. Preserve the source selection for export.
   const fallback=recipes(start,slot).find(r=>r.default);
   if(fallback){
    const raw=structuredClone(selection);
    await dress(doc,slot,fallback,start,lib,reference);
    doc.sv.slots[slot]=raw
   }else if(current(doc,slot))changePart(doc,slot,null)
  }
 }
}
