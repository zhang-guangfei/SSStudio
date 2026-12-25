import makerDefault from '../../../DefaultData/Character/0000/character.json' with {type:'json'};
import {defaultSV} from '../../IO/Cards/cards.mjs';
import {demand,standardLight} from '../../Shared/document.mjs';
import {svsCalibration} from '../../Renderer/Lighting/light.mjs';
import {clothesSlots,dress,recipeFor,undress} from '../Clothes/wardrobe.mjs';
import {paintLook} from './styles.mjs';

// Editor defaults are applied to a new instance only. The original 00 card
// and versioned bundle keep the source game's active coordinate (office).
export async function initializeMaker(doc,start,lib){
 if(doc.library?.id!=='samples-0000')return doc;
 doc.light.background=standardLight.background;
 const portrait=start?.svsShaders?.portrait;
 if(portrait)Object.assign(doc.light,svsCalibration(portrait),{style:makerDefault.style});
 if(!start?.svCard||!start.looks?.catalog||!doc.sv?.slots||
    doc.parts.find(p=>p.slot==='base')?.asset!==start.looks.base)return doc;
 const reference=doc.sv;
 doc.sv=defaultSV(start,makerDefault.coordinate);
 // Use the short strokes of cf_cheek_00 on new drafts only. Keep the
 // diffuse map used by MToon and exported models in sync with the SVS decal.
 if(start.looks.masks?.cheek?.[makerDefault.cheekId]){
  doc.sv.face.cheekId=makerDefault.cheekId;
  await paintLook({lib,assembly:{units:new Map()}},doc,start,reference,['cheekId'])
 }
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
