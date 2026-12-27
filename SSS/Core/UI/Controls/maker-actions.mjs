import {accessoryParentId} from '../../IO/Cards/Codec/sv.mjs';
import {paintSkin} from '../../Engine/Body/skin.mjs';
import {posePresets} from '../../Engine/Motion/motion-data.mjs';
import {defaultSV,switchCoordinate,copyCoordinates} from '../../IO/Cards/cards.mjs';
import {parseProfile,demand,standardLight} from '../../Shared/document.mjs';
import {svsCalibration,svsNeutral,svsOriginalDisplay} from '../../Renderer/Lighting/light.mjs';
import {selectHead} from '../../Engine/Face/heads.mjs';
import {visibleShape} from '../Body/editors.mjs';
import {eyeSettings} from '../Face/editors.mjs';
import {missingFaceLayers,paintLook} from '../../Engine/Character/styles.mjs';
import {makerAppearance} from '../../Engine/Character/starter.mjs';
import {garmentStatus} from '../Clothes/garment-picker.mjs';
import {setGarmentScheme} from '../Clothes/garment-colors.mjs';
import {applyGloss,undress,dress,recipes,hairSlots,clothesSlots,recipeFor,wearCard,wearOutfit,resetWearPage,recolor,selectGarment,applyGarmentPalette,leaveCoordinate,enterCoordinate,bindBodyCovers} from '../../Engine/Clothes/wardrobe.mjs';

export function makerActions(state,start,{change,run,message,selectSlot,filePrompt}){
 const ref=start?.looks?defaultSV(start):null;
 const reference=ref&&{...ref,width:start.looks.values['face-1'],height:start.looks.values['face-2']};
 const {lib}=state;
 const getLook=doc=>{
  if(!ref||doc.library?.id!=='samples-0000')return null;
  if(doc.sv?.face?.eyebrowId!==undefined&&doc.sv?.slots?.front?.color)return doc.sv;
  return ref
 };
 Object.defineProperty(state,'look',{get:()=>getLook(state.doc)});
 const makerFor=doc=>start?.maker&&(doc?.profile===start.maker.profile||doc?.card===start.maker.card)?start.maker:null;
 const makerFace=start?.maker&&defaultSV(start.maker,0).face;
 Object.defineProperty(state,'defaultFace',{get:()=>makerFor(state.doc)?makerFace:ref?.face});
 const ensure=d=>{
  demand(ref,'当前版本没有内置外观库。');
  if(!d.sv)d.sv=structuredClone(ref);
  return d.sv
 };
 function setFace(doc,k,v,side){
  const f=ensure(doc).face;
  const changes=[k];
  f[k]=k.startsWith('foreground')||k==='detailId'?Number(v):v;
  if(/^(left|right)/.test(k)){
   f.pupilEditType=side==='both'?0:1;
   if(side==='both'){
    const other=k.replace(/^left/,'right');f[other]=v;changes.push(other)
   }
  }
  return changes
 }
 async function paint(doc,keys,missing=[],restoring=false){
  if(!reference||doc.sv?.face?.eyebrowId===undefined)return;
  if(!keys||keys.includes('skinMainColor'))await paintSkin(doc,start,lib,missing);
  await paintLook(state,doc,start,reference,keys,missing,restoring)
 }
 async function restoreLayers(doc){
  if(!reference||doc.library?.id!=='samples-0000'||doc.sv?.face?.eyebrowId===undefined||!doc.sv.body)return;
  const keys=missingFaceLayers(doc.parts.find(p=>p.slot==='head'),lib);
  const skin=doc.parts.find(p=>p.slot==='base')?.materials[0]?.map;
  if(skin&&!lib.assets.has(skin))keys.push('skinMainColor');
  // The imported references remain authoritative. load() still verifies all
  // hashes, so a custom texture cannot silently be replaced by a generated one.
  if(keys.length)await paint(structuredClone(doc),keys,[],true)
 }
 async function importAppearance(d,sv,switching=false){
  if(switching)await leaveCoordinate(d);
  else {delete d.inactiveAccessories;delete d.bodyCoverPreview}
  d.sv=sv;
  const missing=[];
  if(sv?.face?.eyebrowId!==undefined&&ref&&d.library?.id==='samples-0000'){
   await selectHead(lib,d,start,sv.face.headId,missing);
   for(const [field,name] of [['nipId','乳头'],['underhairId','阴毛']]){
    const catalog=start.looks.bodyLayers?.[field];
    if(catalog&&!catalog[sv.body[field]])missing.push(name+' #'+sv.body[field])
   }
   await wearCard(d,start,lib,ref,missing);
   if(switching)await enterCoordinate(d);
   await paint(d,null,missing)
  }
  return missing
 }
 const notify=missing=>message(missing.length?'原卡已保留。未收录的款式使用预览替代或留空 · '+[...new Set(missing)].join('、'):'已应用 97 项形态和当前搭配。',!!missing.length);
 function wear(d,slot,key,value){
  const sv=ensure(d);
  sv.slots[slot][key]=value;
  recolor(d,slot,ref)
 }
 const profile=async()=>state.doc.profile?parseProfile(await (await lib.file(state.doc.profile,'profile')).text()):null;
 async function resetPage({area,slot,shapes,fields,expression,eye,eyePreset,name}){
  const before=state.doc;
  const cfg=shapes.length||expression?await profile():null;
  const defaults=state.look&&(slot||fields.size)?makerAppearance(start,state.look.coordinate,makerFor(before)):null;
  // All changes, including geometry and baked layers, form one undo entry.
  await change(async d=>{
   for(const key of shapes)d.values[key]=cfg?.values?.[key]??.5;
   if(expression){
    delete d.facials;
    const initial=cfg?.expression;
    if(initial&&(!initial.id||d.expressions.some(e=>e.id===initial.id)))d.expression=structuredClone(initial);
    else delete d.expression
   }
   if(!defaults)return;
   const sv=ensure(d);
   if(slot)await resetWearPage(d,slot,defaults,start,lib,ref);
   if(!fields.size)return;
   const target=sv[area],source=defaults[area],keys=new Set();
   const single=eye&&eye!=='both';
   for(const key of fields){
    if(eye&&/^(left|right)/.test(key)){
     if(eye!=='right')keys.add(key.replace(/^right/,'left'));
     if(eye!=='left')keys.add(key.replace(/^left/,'right'))
    }else keys.add(key)
   }
   // The open preset drawer owns all its layers. Only a two-eye preset
   // includes the shared controls beyond those displayed in the active layer.
   if(eyePreset){
    for(const key of Object.keys(source)){
     if(single?key.startsWith(eye):/^(left|right)/.test(key))keys.add(key)
    }
    if(!single)for(const key of ['eyeX','eyeY','eyeWidth','eyeHeight','pupilWidth','pupilHeight','pupilEditType'])keys.add(key)
   }
   const changed=[];
   for(const key of keys){
    if(!Object.hasOwn(source,key))continue;
    if(typeof source[key]==='string'&&source[key].startsWith('#'))keys.add(key+'Alpha');
    if(target[key]===source[key])continue;
    if(key==='headId')await selectHead(lib,d,start,source[key]);
    else target[key]=source[key];
    changed.push(key)
   }
   if(!changed.length)return;
   if(area==='face')await paint(d,changed);
   if(area==='hair')await applyGloss(d,start,lib);
   if(area==='body'){
    if(changed.some(k=>!/^(nip|underhair|skinHighlightColor)/.test(k)))await paintSkin(d,start,lib);
    if(changed.includes('skinMainColor'))await paintLook(state,d,start,reference,['skinMainColor'])
   }
  });
  message(before===state.doc?'「'+name+'」已是默认值。':'已重置「'+name+'」，可撤销。')
 }
 async function action(act,id){
  const [k,index,side]=id.split(':');
  if(act==='import-slot'){selectSlot(k);filePrompt('model');return}
  if(act==='limit-area'){
   await change(d=>{for(const key of Object.keys(d.values))if(key.startsWith(k)&&!key.includes('.')&&visibleShape(key,state.isolateBody))d.values[key]=Number(index)});
   return
  }
  if(act==='reset-one'){
   const cfg=await profile();
   await change(d=>{d.values[k]=cfg?.values?.[k]??.5});return
  }
  if(act==='copy-outfits'){
   const {file,sv}=await copyCoordinates(state.doc,lib,start,k);
   // Re-reading the card must not opt an older project into a new
   // deformation on the current coordinate while copying to other ones.
   if(state.doc.sv?.bodyCovers)bindBodyCovers(sv,start);
   else delete sv.bodyCovers;
   const {record}=await lib.add(file,'card');
   await change(d=>{
    d.card=record.id;d.sv=sv;
    if(k==='accessories'||k==='all')delete d.inactiveAccessories
   });
   message('已复制到其他两套搭配。');return
  }
  if(act==='coordinate'){
   if(state.look.coordinate===Number(k))return;
   const {file,sv}=await switchCoordinate(state.doc,lib,start,Number(k));
   const {record}=await lib.add(file,'card');
   let missing;
   await change(async d=>{d.card=record.id;missing=await importAppearance(d,sv,true)});
   notify(missing);return
  }
  if(act==='wear-outfit'){
   const outfit=start?.looks?.outfits?.[Number(k)];
   demand(outfit,'套装不可用。');
   let skipped;
   await change(async d=>{
    ensure(d);
    skipped=await wearOutfit(d,outfit,start,lib,ref)
   });
   if(skipped)message('已换装，保留原有饰物。'+skipped+' 件配饰未能戴上，缺少可用的空槽。');
   return
  }
  if(act==='reset-light'&&start?.svsShaders?.portrait){
   const light=svsCalibration(start.svsShaders.portrait);
   await change(d=>Object.assign(d.light,light));
   return
  }
  if(['reset-display','reset-light','set-pose','reset-facial'].includes(act)){
   const cfg=await profile();
   await change(d=>{
    if(act==='set-pose')d.pose={...posePresets.find(p=>p.id===k).pose};
    else if(act==='reset-facial')delete d.facials;
    else{
     const fields=act==='reset-light'?['keyColor','fillColor','rimColor','key','rim','environment','fill','azimuth','elevation','exposure']:['shadowMode','outline','shade','softness','threshold','stylize','style'];
     if(act==='reset-display')for(const k of Object.keys(d.light))if(k.startsWith('svs'))delete d.light[k];
     for(const name of fields)d.light[name]=cfg?.light?.[name]??standardLight[name]
     if(act==='reset-display'&&d.library?.id==='samples-0000'&&start?.svsShaders?.portrait)
      Object.assign(d.light,svsOriginalDisplay,{shade:svsNeutral.shade,style:'svs'})
    }
   });
   return
  }
  await change(async d=>{
   const sv=ensure(d);
   if(act==='head-kind'){
    await selectHead(lib,d,start,Number(k));
    await paint(d,['headId']);return
   }
   if(act==='item-clear'){
    for(const key of Object.keys(sv.slots))if(key.startsWith('item'))undress(d,key,ref);
    return
   }
   if(act==='item-copy'){
    const src=sv.slots[k],slot=index;
    const recipe=recipeFor(start,k,src);
    demand(recipe&&slot.startsWith('item')&&sv.slots[slot],'请选择已装配的饰物和目标槽位。');
    sv.slots[slot]=structuredClone(src);await dress(d,slot,recipe,start,lib,ref);
    return
   }
   if(act==='wear-shirt'){
    const type=Number(k),recipe=recipeFor(start,'top',sv.slots.top);
    demand((type===0||type===1)&&recipe?.hemModes?.includes('in'),'当前上装不支持衣摆切换。');
    sv.slots.top.shirtType=type;
    return
   }
   if(act==='wear-option'){
    const n=Number(index),recipe=recipeFor(start,k,sv.slots[k]);
    demand(recipe&&(n===1||n===2)&&recipe.options?.[n-1]?.length,'当前款式没有该服装选项。');
    const field='hideOpt'+n;
    sv.slots[k][field]=!sv.slots[k][field];
    return
   }
   if(act==='wear-reset'||act==='wear-scheme'){
    const recipe=recipeFor(start,k,sv.slots[k]);
    demand(recipe,'请先选择内置款式。');
    if(act==='wear-reset')applyGarmentPalette(d,k,recipe);
    else{
     setGarmentScheme(sv.slots[k],recipe,+index);
     recolor(d,k,ref)
    }
    return
   }
   if(act==='skin-detail'){sv.body.detailId=Number(k);await paintSkin(d,start,lib);return}
   if(act==='wear-state'){
    const items=k==='items',on=!items||!d.parts.some(p=>p.slot.startsWith('item')&&p.visible);
    if(k==='outer')for(const slot of ['innerTop','innerBottom']){
     const setting=sv.slots[slot];
     const recipe=setting&&recipeFor(start,slot,setting);
     if(recipe&&!d.parts.some(p=>p.slot===slot))await dress(d,slot,recipe,start,lib,ref)
    }
    for(const p of d.parts)if(items?p.slot.startsWith('item'):clothesSlots.includes(p.slot)){
     p.visible=k==='outer'?['innerTop','innerBottom'].includes(p.slot):on;
     if(sv.slots[p.slot]?.visible!==undefined)sv.slots[p.slot].visible=p.visible
    }
    return
   }
   if(act==='wear'){
    const recipe=recipes(start,k)[+index];demand(recipe,'款式不可用。');
    const part=d.parts.find(p=>p.slot===k);
    if(clothesSlots.includes(k)&&part?.asset===recipe.p.asset&&sv.slots[k].id===recipe.selection){
     // Toggling the same selection must not replace edited materials or
     // lose the selection on the card. Reveal occluded layers on re-wear.
     const show=garmentStatus(state.assembly,part)!=='worn';
     if(show){
      selectGarment(d,start,k,recipe);
      if(part.hidden.length===state.assembly.units.get(k)?.meshes.length)part.hidden=[]
     }
     part.visible=sv.slots[k].visible=show;
     return
    }
    if(sv.slots[k]?.visible!==undefined)sv.slots[k].visible=true;
    if(k.startsWith('item')&&recipe.socket)sv.slots[k].parentKeyType=accessoryParentId(recipe.socket)??0;
    if(clothesSlots.includes(k))selectGarment(d,start,k,recipe);
    await dress(d,k,recipe,start,lib,ref);
   }else if(act==='sync-hair'){
    if(k==='brow'){
     sv.body.underhairColor=sv.face.eyebrowColor;
     for(const slot of hairSlots)wear(d,slot,'color',sv.face.eyebrowColor)
    }else if(index==='brow'){
     sv.body.underhairColor=sv.face.eyebrowColor=sv.slots[k].color;
     await paint(d,['eyebrowColor'])
    }else if(index==='reset')wear(d,k,'accessoryColor1',ref.slots[k].accessoryColor1);
    else for(const slot of hairSlots)for(const c of ['color','startColor','endColor','glossColor','outlineColor','meshColor','innerColor','shadowColor','useMesh','useInner']){
     if(sv.slots[k][c]!==undefined)wear(d,slot,c,sv.slots[k][c])
    }
   }else if(act==='face-style')await paint(d,setFace(d,k,Number(index),side));
   else if(act==='auto-eye'||act==='eye-preset'){
    const eyes=index==='both'?['left','right']:[index];
    sv.face.pupilEditType=index==='both'?0:1;
    if(act==='eye-preset'){
     Object.assign(sv.face,eyeSettings(start.looks,state.defaultFace,k,index,side==='1'))
    }else{
     for(const eye of eyes){
      // Fit the two auxiliary swatches from the user's current primary colour.
      const primary=sv.face[eye+'Eye01Color'];
      const ramp=(a,b)=>'#'+[1,3,5].map(i=>Math.min(255,Math.round(parseInt(primary.slice(i,i+2),16)*a+b)).toString(16).padStart(2,'0')).join('');
      if(k==='Pupil')sv.face[eye+'Pupil01Color']=ramp(.27,4);
      sv.face[eye+k+'02Color']=k==='Pupil'?ramp(.75,16):ramp(.42,6);
      sv.face[eye+k+'03Color']=ramp(.7,76)
     }
    }
    await paint(d,eyes)
   }
   else if(act==='copy-eye'){
    const other=k==='left'?'right':'left';
    for(const key of Object.keys(sv.face))if(key.startsWith(k))sv.face[other+key.slice(k.length)]=sv.face[key];
    await paint(d,[other+'Id'])
   }
  })
 }
 function edit(el,value){
  const [,section,key,side]=el.dataset.edit.split(':');
  return run('合成外观图层',()=>change(async d=>{
   if(section==='face')await paint(d,setFace(d,key,value,side));
   else{
    ensure(d)[section][key]=key.endsWith('Id')?Number(value):value;
    if(section==='hair')await applyGloss(d,start,lib);
    if(section==='body'&&!/^(nip|underhair|skinHighlightColor|skinShadowColor|handNail|footNail)/.test(key))await paintSkin(d,start,lib);
    if(key==='skinMainColor')await paintLook(state,d,start,reference,[key])
   }
  }))
 }
 return {ref,wear,edit,resetPage,importAppearance,restoreLayers,notify,action}
}
