import {materialKey,findEdit,colorContext,modelRecipe} from '../Shared/Assets/index-model.mjs';
import {demand,resourceChannels,slotName,slots} from '../Shared/document.mjs';
import {dress,selectGarment,wearOutfit,clothesSlots} from '../Engine/Clothes/wardrobe.mjs';
import {ensureParts} from './embedded.mjs';

export function projectedMaterials(item,g,s,p,context){
 const colors=context?.colors;
 for(let i=0;i<item.materials.length;i++){
  const key=materialKey(item.id,i);
  for(const edit of s.edits.values()){
   if(edit.key!==key)continue;
   const [prop,idx]=edit.prop.split('.'),m=p.materials[i]??={};
   if(prop==='map'&&resourceChannels.includes(idx))m[idx]=edit.after;
   if(prop==='tint'&&m.tints&&!colors)m.tints[idx]=edit.after;
   if(['roughness','normalScale','metalness','opacity','alphaTest','color','emissive','emissiveIntensity'].includes(prop))m[prop]=edit.after
  }
  const m=p.materials[i];
  if(colors&&m?.tints)m.tints=colors.slice(0,3)
 }
 return p
}
export function projectedSet(r,g,s){
 const outfit=structuredClone(r.raw);
 for(const id of r.parts){
  const {slot,recipe}=g.assets.get('part:'+id).raw;
  if(!outfit.slots[slot])continue;
  const field=outfit.slots[slot];
  field.id=recipe.selection;
  if(field.colors)field.colors=field.colors.map((c,j)=>findEdit(s.edits,r.key,'palette.'+slot+'.'+j,c))
 }
 return outfit
}
export function selectedItem(r,g,s){
 return r.type==='model'?modelRecipe(r,g,s):r.type==='material'?r.raw.item:['part','physics'].includes(r.type)?r.raw:null
}
export function wornSlot(doc,item){
 if(!item)return;
 return doc.parts.find(p=>{
  if(p.asset!==item.model)return false;
  if(item.personal||item.recipe.foundation)return true;
  const sv=doc.sv?.slots?.[p.slot];
  return (!sv||sv.id===item.recipe.selection)&&(p.slot===item.slot||p.slot.startsWith('item')&&item.slot==='item0')
 })?.slot
}
export const applyLabel={part:'装配部件',model:'装配模型',material:'应用材质',set:'应用套装',card:'应用底卡',profile:'应用配置',param:'应用数值',expression:'应用表情',clip:'应用动作',morph:'应用形态键',light:'应用灯光',shader:'应用着色器'};
export function planApply(doc,r,g,s,sel){
 const item=selectedItem(r,g,s),worn=wornSlot(doc,item);
 if(item){
  const slot=item.personal?sel:item.slot==='item0'?(worn||(/^item/.test(sel)?sel:slots.find(([k])=>k.startsWith('item')&&!doc.parts.some(p=>p.slot===k))?.[0])):item.slot;
  if(!slot)throw Error('饰物槽已满，请先在角色装配中选中要替换的槽位。');
  const prior=doc.parts.find(p=>p.slot===slot),from=prior?g.assets.get('model:'+prior.asset)?.raw.name||prior.asset.slice(0,12):'空槽';
  if(r.type==='material'&&!worn)throw Error('请先装配对应部件，再应用单个材质。');
  return {slot,text:r.type==='material'?slotName(slot)+' · 材质槽 '+r.raw.i+' · '+r.name:
   slotName(slot)+' · '+from+' → '+item.name+(item.personal?' · 使用角色当前所选槽位':'')};
 }
 return {text:{
  set:'替换当前搭配的八个穿戴槽，沿用该套装的色区和随套饰物。已有手动饰物保留。',
  card:'载入底卡的角色名、形态参数和当前搭配。未收录款式将保留编号或使用预览替代。',
  profile:r.raw.format==='SSStudio.Shape'?'合并形态参数，保留灯光和联动。':'应用文件内的参数、联动、表情和灯光。文件未提供的项目保留原值。',
  param:r.name+' · '+(doc.values[r.id]??'未设置')+' → '+findEdit(s.edits,r.key,'value',r.raw.value),
  morph:'头部形态键 #'+r.id+' · '+r.name+' → '+s.morph,
  expression:'更新此表情的目标值并启用，退出当前手动表情。',
  clip:'将当前动作替换为 '+r.name+'，从第一帧开始。',
  light:'应用灯光方案及渲染模式，保留机位和背景。',shader:'切换全局渲染模式为 '+r.name+'，保留灯光。'
 }[r.type]}
}
export async function applySelection(env,session,r,g,s,plan){
 const {state,source,change,showAssembly,controls,useAsset,message}=env,{lib}=state;
 const {slot}=plan,item=selectedItem(r,g,s);
 if(r.type==='profile'||r.type==='card'){
  await useAsset(await session.register(r.raw.file,r.type));
  if(r.type==='profile')showAssembly(state.sel);
  return
 }
 const registerMaps=async p=>{
  for(const m of Object.values(p.materials))for(const key of resourceChannels)if(m[key])await session.register(m[key],'texture')
 };
 let skipped=0;
 await change(async d=>{
  const part=key=>d.parts.find(p=>p.slot===key);
  if(item){
   const current=part(slot);
   if(item.personal){
    await ensureParts(lib,source,d);
    demand(lib.parts.accepts(d,slot,item.model),'此模型需要原配方的槽位。');
    if(current?.asset!==item.model)lib.parts.install(d,slot,item.model,source?.maker);
    part(slot).visible=true;
    return
   }
   const context=colorContext(item,g,s);
   if(r.type==='material'){
    demand(wornSlot(d,item)===slot,'角色部件已经更换，请重新选择。');
    const next=projectedMaterials(item,g,s,structuredClone(item.p),context);
    current.materials[r.raw.i]=next.materials[r.raw.i]??{};
    await registerMaps(current);return
   }
   if(item.recipe.foundation){
    demand(current?.asset===item.model,'请先从内置人物新建，或选择已装配此模型的角色。');
    current.visible=true;
    projectedMaterials(item,g,s,current);await registerMaps(current);return
   }
   demand(d.library?.id==='samples-0000'&&d.sv?.slots?.[slot],'此配方需要内置 00 号骨架和人物卡槽位。');
   if(clothesSlots.includes(slot))selectGarment(d,source,slot,item.recipe);
   const setting=d.sv.slots[slot];
   if(setting.visible!==undefined)setting.visible=true;
   await dress(d,slot,item.recipe,source,lib,controls.ref);
   const p=projectedMaterials(item,g,s,part(slot),context);
   const tints=p.materials[0]?.tints;
   if(tints&&clothesSlots.includes(slot))tints.forEach((v,i)=>setting[i?'color'+(i+1):'color']=v);
   await registerMaps(p);return
  }
  if(r.type==='set'){
   demand(d.library?.id==='samples-0000'&&d.sv?.slots?.top,'套装需要内置 00 号骨架和人物卡槽位。');
   const outfit=projectedSet(r,g,s);
   skipped=await wearOutfit(d,outfit,source,lib,controls.ref);
   for(const id of r.parts){
    const a=g.assets.get('part:'+id).raw,p=part(a.slot);
    if(!p||p.asset!==a.model||!outfit.slots[a.slot])continue;
    projectedMaterials(a,g,s,p,outfit.slots[a.slot]);await registerMaps(p)
   }
  }else if(r.type==='param')d.values[r.id]=findEdit(s.edits,r.key,'value',r.raw.value);
  else if(r.type==='morph'){
   demand(part('head')?.asset===source?.looks?.head,'此形态键需要 00 号头部。');
   part('head').morphs[r.id]=s.morph
  }else if(r.type==='expression'){
   demand(part('head')?.asset===source?.looks?.head,'此表情需要 00 号头部。');
   const targets=r.raw.targets.map(t=>({slot:t.slot,target:t.index,value:findEdit(s.edits,r.key,'weight.'+t.index,t.value)}));
   d.expressions=[...(d.expressions??[]).filter(p=>p.id!==r.id),{id:r.id,name:r.name,targets}];
   d.expression={id:r.id,weight:1};delete d.facials
  }else if(r.type==='clip'){
   demand(part('base')?.asset===source?.looks?.base,'此动作需要 00 号身体骨架。');
   d.clip=r.id;delete d.motion
  }else if(r.type==='light'){
   for(const [k,v] of Object.entries(r.raw))if(!['background','backgroundColor','fov'].includes(k))d.light[k]=findEdit(s.edits,r.key,k,v)
  }else if(r.type==='shader')d.light.style=r.id
 },{frame:!state.doc.parts.length,select:slot||(['expression','morph'].includes(r.type)?'head':null)});
 showAssembly(slot||state.sel);
 message(skipped?'已应用套装，缺少空槽，跳过 '+skipped+' 件饰物。':'已应用到当前角色，可撤销。',!!skipped)
}
