import {accessoryParentId} from '../../IO/Cards/Codec/sv.mjs';
import {accessoryTransform} from '../Accessories/accessory-transform.mjs';
import {tintHair} from '../Hair/hair-tint.mjs';
import {changePart,demand,references} from '../../Shared/document.mjs';
import {assetBytes} from '../../IO/Packages/assets.mjs';
import {sha} from '../../Storage/library.mjs';

export const hairSlots=['front','back','side','otherHair'];
export const clothesSlots=['top','bottom','innerTop','innerBottom','gloves','legwear','socks','shoes'];
const item=slot=>slot.startsWith('item');
const current=(doc,slot)=>doc.parts.find(p=>p.slot===slot);
const catalogs=new WeakMap();
export function recipes(start,slot){
 const rows=start?.looks?.catalog;
 if(!rows)return [];
 let groups=catalogs.get(rows);
 if(!groups){
  groups=new Map();
  for(const row of rows){
   if(!groups.has(row.slot))groups.set(row.slot,[]);
   groups.get(row.slot).push(row)
  }
  catalogs.set(rows,groups)
 }
 return groups.get(item(slot)?'item0':slot)??[]
}
export const recipeFor=(start,slot,sv)=>recipes(start,slot).find(r=>r.selection===sv.id&&(!item(slot)||sv.type===r.category));

export function setGarmentPalette(setting,recipe){
 const palette=recipe.palette;
 const colors=palette?.colors??recipe.p.materials[0]?.tints;
 if(!colors)return;
 for(const [i,value] of colors.entries()){
  const key=i?'color'+(i+1):'color';
  setting[key]=value;
  if(palette)setting[key+'Alpha']=palette.alpha[i]
 }
}
export function applyGarmentPalette(doc,slot,recipe){
 setGarmentPalette(doc.sv.slots[slot],recipe);
 if(current(doc,slot)?.asset===recipe.p.asset)recolor(doc,slot)
}

// Only an explicit change in the editor/API adjusts layer visibility. Import
// keeps the card's choices, including the hidden layers of one-piece outfits.
export function selectGarment(doc,start,slot,recipe){
 const setting=doc.sv.slots[slot];
 if(setting.id!==recipe.selection){
  applyGarmentPalette(doc,slot,recipe);
  if(setting.hideOpt1)setting.hideOpt1=false;
  if(setting.hideOpt2)setting.hideOpt2=false
 }
 const active=key=>recipeFor(start,key,doc.sv.slots[key]);
 const hide=new Set(({innerTop:['top'],legwear:['socks']})[slot]);
 for(const outer of hide)if(active(outer)?.layerOver?.includes(recipe.p.asset))hide.delete(outer);
 if((slot==='innerBottom'||slot==='legwear')&&!active('bottom')?.openHem)hide.add('bottom');
 if(slot==='innerTop'&&recipe.coversBottom)hide.add('bottom');
 if(slot==='bottom'||slot==='innerBottom'){
  for(const upper of ['top','innerTop']){
   const outer=active(upper);
   if(outer?.coversBottom&&(slot==='bottom'||!outer.openHem))hide.add(upper)
  }
 }
 for(const key of hide){
  const part=current(doc,key);
  if(part){part.visible=false;doc.sv.slots[key].visible=false}
 }
}

export function recolor(doc,slot,reference){
 const part=current(doc,slot),setting=doc.sv.slots[slot];
 if(!part||!setting)return;
 const m=part.materials[0]??={};
 if(hairSlots.includes(slot)){
  const ref=reference?.slots?.[slot];
  for(const [i,mat] of Object.entries(part.materials)){
   if(mat.role==='hair')tintHair(mat,setting,ref);
   else if(i==='1'&&mat.unlit&&setting.outlineColor)
    mat.color=setting.outlineColor===ref?.outlineColor?'#352027':setting.outlineColor;
   else if(+i>1&&setting.accessoryColor1)
    mat.color=setting.accessoryColor1===ref?.accessoryColor1?'#4a3044':setting.accessoryColor1
  }
 }else if(m.tints){
  for(const material of Object.values(part.materials))if(material.tints){
   material.tints=['color','color2','color3'].map((k,i)=>setting[k]??material.tints[i])
  }
 }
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
export async function applyGloss(doc,start,lib,parts=doc.parts){
 const c=doc.sv?.hair;
 const choice=start?.looks?.gloss?.[c?.glossId];
 if(!choice)return;
 if(choice.id&&!lib.assets.has(choice.id)){
  const entry=start.looks.files[choice.id];
  demand(entry,'请先恢复 00 号预设中的高光贴图。');
  const file=new File([await assetBytes(entry)],entry.name,{type:'image/png'});
  const {record}=await lib.add(file,'texture');
  demand(record.id===choice.id,'高光贴图摘要不符。')
 }
 for(const p of parts){
  if(!hairSlots.includes(p.slot))continue;
  for(const mat of Object.values(p.materials)){
   if(mat.role!=='hair'||!mat.hairCap)continue;
   mat.hairGloss=choice.id??null;
   if(c.glossSize===.5)delete mat.glossSize;
   else mat.glossSize=c.glossSize
  }
 }
}
// A native PNG/JSON references the exact assets, including the user's edits.
// Only resolve registered files. Never replace a customized part with a recipe.
async function registerParts(lib,start,ids){
 const prepare=async id=>{
  const f=start.looks.files[id];
  demand(f,'未找到已登记的部件，请恢复 00 号预设。');
  const file=new File([await assetBytes(f)],f.name,{type:f.kind==='model'?'model/gltf-binary':'image/png'});
  const staged=await lib.prepare(file,f.kind);
  demand(staged.record.id===id,'部件摘要不匹配。');
  return staged
 };
 const missing=ids.filter(id=>!lib.assets.has(id));
 for(let i=0;i<missing.length;i+=6){
  const inputs=await Promise.all(missing.slice(i,i+6).map(prepare));
  for(const staged of inputs)await lib.register(staged)
 }
}
export async function attachHairMasks(lib,doc,start,parts=doc.parts){
 for(const p of parts){
  if(!hairSlots.includes(p.slot))continue;
  const recipe=recipeFor(start,p.slot,doc.sv.slots[p.slot]);
  const pigment=recipe?.p.materials[0]?.hairPigment;
  if(!pigment||p.asset!==recipe.p.asset)continue;
  const unbound=Object.values(p.materials).filter(m=>m.role==='hair'&&m.hairPigment===undefined);
  if(!unbound.length)continue;
  await registerParts(lib,start,[pigment]);
  for(const m of unbound)m.hairPigment=pigment
 }
}
export async function restoreCatalogParts(lib,doc,start){
 const files=start?.looks?.files;
 if(doc.library?.id!=='samples-0000'||!files)return;
 await registerParts(lib,start,references({parts:doc.parts}).filter(id=>Object.hasOwn(files,id)))
}
export async function dress(doc,slot,recipe,start,lib,reference){
 const p={...structuredClone(recipe.p),slot};
 await registerParts(lib,start,references({parts:[p]}));
 // Bindings and expression targets remain valid on the same geometry.
 if(current(doc,slot)?.asset!==p.asset)changePart(doc,slot,p.asset);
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
 if(hairSlots.includes(slot))await applyGloss(doc,start,lib,[p])
}

export function undress(doc,slot,reference){
 changePart(doc,slot,null);
 if(!reference?.slots?.[slot])return;
 doc.sv??=structuredClone(reference);
 const sel=doc.sv.slots[slot];
 sel.id=0;
 if(item(slot))sel.type=120
}

// Keep ownership on the native part. Replacing, copying or importing an
// SVChara accessory creates a fresh part without this marker. Both the
// advanced editor and the maker can edit items, in different data layers.
const accessoryDigest=({outfitAccessory,...part},setting)=>sha(new Blob([JSON.stringify([part,setting])]));
const controlled=(doc,slot)=>doc.bindings.some(b=>b.slot===slot)||doc.expressions?.some(e=>e.targets.some(t=>t.slot===slot));
// Only the active coordinate has assembled parts. Keep the other coordinates'
// ownership records in native projects, never in the SVChara payload.
export async function leaveCoordinate(doc){
 const index=doc.sv?.coordinate;
 if(index==null)return;
 for(const part of doc.parts){
  const {slot,outfitAccessory:source}=part;
  if(!source||controlled(doc,slot)||source.digest!==await accessoryDigest(part,doc.sv.slots[slot]))continue;
  const saved=doc.inactiveAccessories??={};
  (saved[index]??={})[slot]=source
 }
}
export async function enterCoordinate(doc){
 const saved=doc.inactiveAccessories,index=doc.sv.coordinate;
 if(!saved?.[index])return;
 for(const [slot,source] of Object.entries(saved[index])){
  const part=current(doc,slot);
  if(part&&source.digest===await accessoryDigest(part,doc.sv.slots[slot]))part.outfitAccessory=source
 }
 delete saved[index];
 if(!Object.keys(saved).length)delete doc.inactiveAccessories
}
async function fitAccessories(doc,accessories,start,lib,reference){
 const {slots}=doc.sv;
 const keys=Object.keys(slots).filter(item);
 for(const slot of keys){
  const part=current(doc,slot),source=part?.outfitAccessory;
  if(!source)continue;
  delete part.outfitAccessory;
  if(controlled(doc,slot)||source.digest!==await accessoryDigest(part,slots[slot]))continue;
  changePart(doc,slot,null);
  slots[slot]=source.previous
 }
 let skipped=0;
 for(const selection of accessories){
  if(keys.some(k=>slots[k].type===selection.type&&slots[k].id===selection.id))continue;
  // Visibility is shared by the three coordinates. Older cards can also
  // lack optional transform fields that the SV writer cannot introduce.
  const fields=Object.keys(selection);
  const slot=keys.find(k=>slots[k].type===120&&slots[k].visible!==false&&!current(doc,k)&&
   !controlled(doc,k)&&fields.every(field=>Object.hasOwn(slots[k],field)));
  const recipe=recipeFor(start,'item0',selection);
  if(!slot||!recipe){skipped++;continue}
  const previous=slots[slot];
  slots[slot]={...previous,...selection};
  await dress(doc,slot,recipe,start,lib,reference);
  const part=current(doc,slot);
  part.outfitAccessory={previous,digest:await accessoryDigest(part,slots[slot])}
 }
 return skipped
}

export async function wearOutfit(doc,outfit,start,lib,reference){
 if(doc.sv?.slots?.top)doc.sv.slots.top.shirtType=outfit.shirtType??0;
 for(const slot of clothesSlots){
  const item=outfit.slots[slot],svSlot=doc.sv.slots[slot];
  if(!item?.id){
   undress(doc,slot,reference);
   if(svSlot){svSlot.visible=true;svSlot.hideOpt1=false;svSlot.hideOpt2=false}
   continue
  }
  const recipe=recipeFor(start,slot,{id:item.id});
  demand(recipe,'套装缺少部件 · '+slot+'/'+item.id);
  svSlot.id=item.id;
  svSlot.visible=true;
  svSlot.hideOpt1=!!item.hideOpt1;
  svSlot.hideOpt2=!!item.hideOpt2;
  for(let i=0;i<4;i++){
   const key=i?'color'+(i+1):'color';
   if(item.colors?.[i])svSlot[key]=item.colors[i];
   if(item.alpha?.[i]!==undefined)svSlot[key+'Alpha']=item.alpha[i]
  }
  await dress(doc,slot,recipe,start,lib,reference)
 }
 return fitAccessories(doc,outfit.accessories??[],start,lib,reference)
}

// Reset the selected slot directly. selectGarment would also toggle the
// visibility of other layers, which are owned by other pages.
export async function resetWearPage(doc,slot,defaults,start,lib,reference){
 const slots=slot==='outfit'?clothesSlots:[slot];
 for(const key of slots){
  const selection=defaults.slots[key];
  demand(selection,'当前部件没有预设。');
  doc.sv.slots[key]=structuredClone(selection);
  if(emptySelection(key,selection)){
   if(current(doc,key))changePart(doc,key,null);
   continue
  }
  const recipe=recipeFor(start,key,selection);
  demand(recipe,'预设缺少部件 · '+key);
  await dress(doc,key,recipe,start,lib,reference)
 }
 // Only remove automatically fitted, untouched accessories from an outfit.
 if(slot==='outfit')await fitAccessories(doc,[],start,lib,reference)
}
const emptySelection=(slot,selection)=>item(slot)?selection.type===120:selection.id===0&&slot!=='back';
// Match by both selection and asset. A missing style may be displayed by
// another mesh while the card still carries the original selection number.
export function bindBodyCovers(sv,start){
 for(const [slot,cover] of Object.entries(sv.bodyCovers??{})){
  const recipe=recipeFor(start,slot,cover);
  if(recipe)cover.asset=recipe.p.asset;
  else delete cover.asset
 }
}
export async function wearCard(doc,start,lib,reference,missing){
 if(!reference||current(doc,'base')?.asset!==start.looks.base)return;
 bindBodyCovers(doc.sv,start);
 for(const [slot,selection] of Object.entries(doc.sv.slots)){
  if(emptySelection(slot,selection)){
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
