import {initializeMaker,makerAppearance} from '../Engine/Character/starter.mjs';
import {clothesSlots,hairSlots,recipeFor} from '../Engine/Clothes/wardrobe.mjs';
import {newFoundation} from '../Engine/Assembly/foundation.mjs';
import {parseProfile,demand,references} from '../Shared/document.mjs';
import {openRuntime,readRuntime} from '../IO/Packages/runtime-package.mjs';

import {assetBytes,bytesOf,primeAsset} from '../IO/Packages/assets.mjs';
export {bytesOf};
// Opening a saved project can bypass installedFoundation entirely. Restore
// the built-in recipes lazily without changing the save or adding assets.
let indexed=false;
export async function ensureParts(lib,source,doc){
 if(indexed||!source?.runtime||!doc.library||lib.parts.has(doc))return;
 const data=await readRuntime(await assetBytes(source.runtime));
 lib.parts.register(data.doc);indexed=true
}

// Cards reference profiles by content hash. The previous 00 profile differs
// only in the default shader. Recover those exact bytes on a fresh install
// without rewriting the card or its library revision.
export async function restorePreviousProfile(lib,doc){
 const previous='7a5d2ad94b275ce666bf800dd59b3861b2443da2d9b1d76020ac9b40ab176062.json';
 const current='a1f84df08de1b2e89825f058f1a876f35ca9a655d3fb1fad01758c1b847b605f.json';
 if(doc.library?.id!=='samples-0000'||doc.profile!==previous||lib.assets.has(previous)||!lib.assets.has(current))return;
 const profile=JSON.parse(await (await lib.file(current,'profile')).text());
 profile.light.style='mtoon';
 const file=new File([JSON.stringify(profile,null,2)+'\n'],'0000-profile.json',{type:'application/json'});
 const entry=await lib.prepare(file,'profile');
 demand(entry.record.id===previous,'旧版 00 号配置校验失败。');
 await lib.register(entry)
}

// The site build measures exactly the file set used by the new character.
// A saved project skips this path and a populated library can skip individual files.
export function* startupOutfit(start,assets){
 const {slots}=makerAppearance(start),looks=start.looks;
 const part=slot=>slots[slot]?.id?recipeFor(start,slot,slots[slot])?.p:undefined;
 const parts=clothesSlots.map(part).filter(Boolean);
 const ids=new Set(references({parts}));
 for(const slot of hairSlots)ids.add(part(slot)?.materials[0]?.hairPigment);
 for(const id of ids)if(id&&!assets?.has(id)&&looks.files[id])yield looks.files[id];
 const top=parts.find(p=>p.slot==='top');
 if(top&&looks.hems?.[top.asset])yield looks.hems[top.asset]
}
export async function installedFoundation(lib,source){
 if(source.runtime){
  if(source.startupRuntime)for(const entry of startupOutfit(source,lib.assets))primeAsset(entry);
  const bytes=await assetBytes(source.startupRuntime??source.runtime);
  const doc=await openRuntime(bytes,lib);
  // Preserve the full verified revision's part recipes for old cards even
  // though those models and textures now load only when actually selected.
  if(source.startupRuntime)lib.parts?.register({...doc,parts:[...doc.parts,...source.startupClothes]});
  return initializeMaker(doc,source,lib)
 }
 const cfg=source.profile?parseProfile(source.profile):null;
 async function model(slot){
  const bytes=bytesOf(source[slot]);
  const file=new File([bytes],slot+'.glb',{type:'model/gltf-binary'});
  return lib.prepare(file,'model')
 }
 const body=await model('body'),head=await model('head');
 const doc=newFoundation(body.record.id,head.record.id,cfg,source.mode);
 doc.name='女性基础预设 00';
 const inputs=[body,head];
 if(cfg){
  const data=await lib.prepare(new File([source.profile],'profile.json',{type:'application/json'}),'profile');
  inputs.push(data);doc.profile=data.record.id
 }
 const parts=new Map([['base',body],['head',head]]);
 for(const target of [...doc.bindings,...(doc.expressions||[]).flatMap(p=>p.targets)]){
  const item=parts.get(target.slot);
  demand(item,'内置参数只能关联头部和身体。');
  if(!target.kind||target.kind==='morph')demand(target.target<item.record.stats.morphs,'内置形态键编号越界 · '+target.slot)
 }
 for(const input of inputs)if(!input.reused)input.record.origin='built-in';
 for(const input of inputs)await lib.register(input);
 return doc
}
