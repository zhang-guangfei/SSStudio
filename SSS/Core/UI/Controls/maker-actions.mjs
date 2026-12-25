import {accessoryParentId} from '../../IO/Cards/Codec/sv.mjs';
import {paintSkin} from '../../Engine/Body/skin.mjs';
import {posePresets} from '../../Engine/Motion/motion-data.mjs';
import {defaultSV,switchCoordinate,copyCoordinates} from '../../IO/Cards/cards.mjs';
import {parseProfile,demand,standardLight} from '../../Shared/document.mjs';
import {svsCalibration,svsNeutral,svsSharp} from '../../Renderer/Lighting/light.mjs';
import {selectHead} from '../../Engine/Face/heads.mjs';
import {paintLook} from '../../Engine/Character/styles.mjs';
import {applyGloss,undress,dress,recipes,hairSlots,clothesSlots,recipeFor,wearCard,recolor} from '../../Engine/Clothes/wardrobe.mjs';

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
 const ensure=d=>{
  demand(ref,'当前版本没有内置外观库。');
  if(!d.sv)d.sv=structuredClone(ref);
  return d.sv
 };
 function setFace(doc,k,v,side){
  const f=ensure(doc).face;
  const changes=[k];
  f[k]=v;
  if(/^(left|right)/.test(k)){
   f.pupilEditType=side==='both'?0:1;
   if(side==='both'){
    const other=k.replace(/^left/,'right');f[other]=v;changes.push(other)
   }
  }
  return changes
 }
 async function paint(doc,keys,missing=[]){
  if(!reference||doc.sv?.face?.eyebrowId===undefined)return;
  if(!keys||keys.includes('skinMainColor'))await paintSkin(doc,start,lib,missing);
  await paintLook(state,doc,start,reference,keys,missing)
 }
 async function importAppearance(d,sv){
  d.sv=sv;
  const missing=[];
  if(sv?.face?.eyebrowId!==undefined&&ref&&d.library?.id==='samples-0000'){
   await selectHead(lib,d,start,sv.face.headId,missing);
   for(const [field,name] of [['nipId','乳头'],['underhairId','阴毛']]){
    const catalog=start.looks.bodyLayers?.[field];
    if(catalog&&!catalog[sv.body[field]])missing.push(name+' #'+sv.body[field])
   }
   await wearCard(d,start,lib,ref,missing);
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
 async function action(act,id){
  const [k,index,side]=id.split(':');
  if(act==='import-slot'){selectSlot(k);filePrompt('model');return}
  if(act==='limit-area'){
   await change(d=>{for(const key of Object.keys(d.values))if(key.startsWith(k)&&!key.includes('.'))d.values[key]=Number(index)});
   return
  }
  if(act==='reset-one'||act==='reset-area'){
   const cfg=state.doc.profile?parseProfile(await (await lib.file(state.doc.profile,'profile')).text()):null;
   await change(d=>{
    for(const key of Object.keys(d.values))if(act==='reset-one'?key===k:key.startsWith(k))d.values[key]=cfg?.values?.[key]??.5
   });return
  }
  if(act==='copy-outfits'){
   const {file,sv}=await copyCoordinates(state.doc,lib,start,k);
   const {record}=await lib.add(file,'card');
   await change(d=>{d.card=record.id;d.sv=sv});
   message('已复制到其他两套搭配。');return
  }
  if(act==='coordinate'){
   if(state.look.coordinate===Number(k))return;
   const {file,sv}=await switchCoordinate(state.doc,lib,start,Number(k));
   const {record}=await lib.add(file,'card');
   let missing;
   await change(async d=>{d.card=record.id;missing=await importAppearance(d,sv)});
   notify(missing);return
  }
  if(act==='reset-light'&&start?.svsShaders?.portrait){
   const light=svsCalibration(start.svsShaders.portrait);
   await change(d=>Object.assign(d.light,light));
   return
  }
  if(['reset-display','reset-light','set-pose','reset-facial'].includes(act)){
   const cfg=state.doc.profile?parseProfile(await (await lib.file(state.doc.profile,'profile')).text()):null;
   await change(d=>{
    if(act==='set-pose')d.pose={...posePresets.find(p=>p.id===k).pose};
    else if(act==='reset-facial')delete d.facials;
    else{
     const fields=act==='reset-light'?['keyColor','fillColor','rimColor','key','rim','environment','fill','azimuth','elevation','exposure']:['shadowMode','outline','shade','softness','threshold','stylize','style'];
     if(act==='reset-display')for(const k of Object.keys(d.light))if(k.startsWith('svs'))delete d.light[k];
     for(const name of fields)d.light[name]=cfg?.light?.[name]??standardLight[name]
     if(act==='reset-display'&&d.library?.id==='samples-0000'&&start?.svsShaders?.portrait)
      Object.assign(d.light,svsSharp,{shade:svsNeutral.shade,style:'svs'})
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
   if(act==='wear-reset'){
    const recipe=recipeFor(start,k,sv.slots[k]);
    demand(recipe,'请先选择内置款式。');
    const swatches=recipe.p.materials[0].tints??[recipe.p.materials[0].color];
    for(const [i,c] of swatches.entries())if(c)wear(d,k,i?'color'+(i+1):'color',c);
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
    if(sv.slots[k]?.visible!==undefined)sv.slots[k].visible=true;
    if(k.startsWith('item')&&recipe.socket)sv.slots[k].parentKeyType=accessoryParentId(recipe.socket)??0;
    await dress(d,k,recipe,start,lib,ref);
    // Give a newly chosen inner layer priority until the outer one is shown.
    for(const slot of ({innerTop:['top'],innerBottom:['bottom'],legwear:['bottom','socks']}[k]??[])){
     const outer=d.parts.find(p=>p.slot===slot);if(outer){outer.visible=false;sv.slots[slot].visible=false}
    }
   }else if(act==='sync-hair'){
    for(const slot of hairSlots)for(const c of ['color','startColor','endColor','glossColor'])wear(d,slot,c,sv.slots[k][c])
   }else if(act==='face-style')await paint(d,setFace(d,k,Number(index),side));
   else if(act==='auto-eye'||act==='eye-preset'){
    const eyes=index==='both'?['left','right']:[index];
    sv.face.pupilEditType=index==='both'?0:1;
    for(const eye of eyes){
     if(act==='eye-preset'){
      const values=k==='default'?ref.face:start.looks.eyes[k];
      for(const [field,v] of Object.entries(values))if(field.startsWith('left')&&(side==='1'||!field.includes('Color')))
       sv.face[eye+field.slice(4)]=v
     }else{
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
    if(section==='body'&&!/^(nip|underhair|skinHighlightColor)/.test(key))await paintSkin(d,start,lib);
    if(key==='skinMainColor')await paintLook(state,d,start,reference,[key])
   }
  }))
 }
 return {ref,wear,edit,importAppearance,notify,action}
}
