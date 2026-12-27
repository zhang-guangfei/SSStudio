import makerDefault from '../../../DefaultData/Character/0000/character.json' with {type:'json'};
import {defaultSV,defaultValues} from '../../IO/Cards/cards.mjs';
import {assetBytes,bytesOf} from '../../IO/Packages/assets.mjs';
import {readRuntime} from '../../IO/Packages/runtime-package.mjs';
import {demand,standardLight} from '../../Shared/document.mjs';
import {svsCalibration,svsOriginalDisplay} from '../../Renderer/Lighting/light.mjs';
import {attachHairMasks,clothesSlots,dress,recipeFor,undress,setGarmentPalette} from '../Clothes/wardrobe.mjs';
import {applyStartupFace,paintLook} from './styles.mjs';

// The shape profile also owns the rig bindings and expressions. Preserve
// those (and any non-SVS parameter) when replacing the 97 card values.
export function makerProfileText(text,maker){
 const profile=JSON.parse(text);
 Object.assign(profile.values,defaultValues(maker));
 return JSON.stringify(profile)+'\n'
}
export async function makerProfile(file,maker){
 return new File([makerProfileText(await file.text(),maker)],'0000-02-profile.json',{type:'application/json'})
}
// A native project refers to its original card and reset profile by hash.
// Restore only those exact built-ins, never an imported card or profile.
export async function restoreMakerSources(lib,doc,start){
 const maker=start?.maker;
 if(!maker||doc.library?.id!=='samples-0000')return;
 async function register(file,kind,id){
  const entry=await lib.prepare(file,kind);
  demand(entry.record.id===id,'默认人物资料摘要不匹配。');
  await lib.register(entry)
 }
 if(doc.card===maker.card&&!lib.assets.has(maker.card)){
  const card=new File([bytesOf(maker.svCard)],'0000-02.png',{type:'image/png'});
  await register(card,'card',maker.card)
 }
 if(doc.profile===maker.profile&&!lib.assets.has(maker.profile)){
  // A pinned project can skip installation of the original runtime.
  const file=lib.assets.has(maker.baseProfile)?await lib.file(maker.baseProfile,'profile'):
   (await readRuntime(await assetBytes(start.runtime))).pending.get(maker.baseProfile)?.file;
  demand(file,'默认人物的基础联动配置缺失。');
  await register(await makerProfile(file,maker),'profile',maker.profile)
 }
}

// New drafts and page resets use the same defaults. Other coordinates keep
// the colors and makeup of their own original card.
export function makerAppearance(start,coordinate=makerDefault.coordinate,maker=start.maker){
 const sv=defaultSV(maker??start,coordinate);
 if(coordinate!==makerDefault.coordinate)return sv;
 if(!maker&&start.looks.masks?.cheek?.[makerDefault.cheekId])sv.face.cheekId=makerDefault.cheekId;
 let legacy;
 for(const slot of clothesSlots){
  let field=sv.slots[slot];
  if(!field?.id)continue;
  let recipe=recipeFor(start,slot,field);
  // The optional extended wardrobe supplies the 02 underlayers. A reduced
  // catalog can still show the new face and body with the 00 equivalents.
  if(!recipe&&maker&&(slot==='innerTop'||slot==='innerBottom')){
   legacy??=defaultSV(start,coordinate);
   field=sv.slots[slot]=legacy.slots[slot];
   recipe=recipeFor(start,slot,field)
  }
  demand(recipe,'内置着装缺少部件 · '+slot);
  setGarmentPalette(field,recipe)
 }
 return sv
}

export async function initializeMaker(doc,start,lib){
 if(doc.library?.id!=='samples-0000')return doc;
 doc.light.background=standardLight.background;
 const portrait=start?.svsShaders?.portrait;
 // The embedded shader package normally supplies the calibrated light
 // direction. Keep the original RampID-2 display even when a reduced or
 // legacy package omits the portrait sample. Existing saved projects still
 // bypass this initializer and retain their own light record.
 Object.assign(doc.light,svsOriginalDisplay,{style:makerDefault.style});
 if(portrait)Object.assign(doc.light,svsCalibration(portrait),{style:makerDefault.style});
 if(!start?.svCard||!start.looks?.catalog||!doc.sv?.slots||
    doc.parts.find(p=>p.slot==='base')?.asset!==start.looks.base)return doc;
 const reference=doc.sv;
 if(start.maker){
  demand(doc.profile===start.maker.baseProfile,'默认人物和运行包的联动配置不匹配。');
  Object.assign(doc.values,defaultValues(start.maker));
  doc.card=start.maker.card;
  doc.profile=start.maker.profile;
  await restoreMakerSources(lib,doc,start)
 }
 doc.sv=makerAppearance(start);
 // The old maps are still the baked reference for imports and live edits.
 if(start.maker||start.looks.masks?.cheek?.[makerDefault.cheekId]){
  const head=doc.parts.find(p=>p.slot==='head');
  if(start.startupFace&&head&&head.asset===start.looks.head){
   await applyStartupFace(lib,head,start.startupFace)
  }else{
   const ref={...reference,width:start.looks.values['face-1'],height:start.looks.values['face-2']};
   await paintLook({lib,assembly:{units:new Map()}},doc,start,ref,start.maker?null:['cheekId'])
  }
 }
 await attachHairMasks(lib,doc,start);
 for(const slot of clothesSlots){
  const field=doc.sv.slots[slot];
  if(!field?.id){
   if(doc.parts.some(p=>p.slot===slot))undress(doc,slot,reference);
   continue
  }
  const recipe=recipeFor(start,slot,field);
  demand(recipe,'内置着装缺少部件 · '+slot);
  await dress(doc,slot,recipe,start,lib,reference)
 }
 return doc
}
