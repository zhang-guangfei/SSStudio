import {assetBytes} from '../IO/Packages/assets.mjs';
import {readRuntime} from '../IO/Packages/runtime-package.mjs';
import {readCard,svForCoordinate} from '../IO/Cards/cards.mjs';
import {mimeFor,extension} from '../Automation/Validation/inspection.mjs';
import {sha} from '../Storage/library.mjs';
import {checkLighting,empty,parseProfile,resourceChannels,svsDefaults,demand,piece} from '../Shared/document.mjs';
import {drivers,profileParameters} from '../Shared/Assets/drivers.mjs';
import {svsCalibration} from '../Renderer/Lighting/light.mjs';
import {recipeFor} from '../Engine/Clothes/wardrobe.mjs';
import {makerProfile} from '../Engine/Character/starter.mjs';

function describePart(source,r,index){
 const {p,slot}=r,id=slot+'/'+r.selection,model=p.asset,info=index.models[model];
 const groups=index.rigPhysics.rigs[model]??[];
 const materials=info.materials.map((defaults,i)=>{
  const m=p.materials[i]??{};
  const maps=Object.fromEntries(resourceChannels.filter(k=>m[k]).map(k=>[k,m[k]]));
  return {...defaults,...m,maps,tints:m.tints??[]}
 });
 return {id,p,recipe:r,slot,model,name:r.name,sourceName:r.sourceName??'',anchor:r.socket||p.anchor,mode:p.mode,
  ...info,materials,icon:source.looks.previews[id]?.icon,physics:groups.map(g=>g.names.length),
  coverage:index.coverage[model]??null,male:!!r.male,chains:groups.map(g=>g.names),hem:r.hemModes??[],dye:r.palette?.enabled??[]}
}
function describeOutfit(source,outfit){
 const parts=Object.entries(outfit.slots).filter(([,s])=>s.id).map(([slot,s])=>slot+'/'+s.id);
 for(const a of outfit.accessories??[]){
  const recipe=recipeFor(source,'item0',a);
  if(recipe)parts.push('item0/'+recipe.selection)
 }
 return {...outfit,id:outfit.code,accessories:outfit.accessories??[],parts}
}
async function describeCard(source,file,id){
 const raw=await readCard(file);
 demand(raw.format==='SVChara','未识别的底卡。');
 const sets=[],missing=[];
 for(let i=0;i<3;i++){
  const sv=svForCoordinate(raw.source,i),ids=[];
  for(const [slot,value] of Object.entries(sv.slots)){
   const accessory=slot.startsWith('item');
   if(accessory?value.type===120:!value.id&&!['front','back'].includes(slot))continue;
   const r=recipeFor(source,slot,value);
   if(r)ids.push(r.slot+'/'+r.selection);else missing.push(slot+'/'+value.id)
  }
  sets.push(ids)
 }
 return {id,name:raw.name||file.name,values:raw.values,sets,missing:[...new Set(missing)]}
}
function builtinProfile(id,file,cfg){
 return {id,file,name:id+' 号联动配置',builtin:true,parameters:profileParameters(cfg),
  rules:cfg.bindings.length,expressions:cfg.expressions?.length??0,hasLight:!!cfg.light}
}
function personalModel(record,info){
 const {id:model,name,stats}=record;
 const meshes=(info?.meshes??[]).map(m=>({...m,material:m.materials[0]}));
 const materials=(info?.materials??[]).map(m=>({...m,embedded:m.maps,maps:{},tints:[]}));
 return {model,id:model,name,file:name,p:piece('base',model),personal:true,stats,info,meshes,materials,
  morphs:stats.morphs,joints:stats.bones,bones:[],physics:[],chains:[],dye:[],mode:'world'}
}

// Read-through preview library. A visit never registers an original, writes a
// save or touches the live units. The commit path promotes explicit references.
export function assetSession({state:{lib},source}){
 let opened;
 const files=new Map(),cache=new Map();
 async function file(id,kind){
  if(lib.assets.has(id))return lib.file(id,kind);
  if(files.has(id))return files.get(id);
  const entry=source?.looks?.files[id];
  demand(entry&&(!kind||entry.kind===kind),'未找到登记的文件 · '+id.slice(0,10));
  const bytes=await assetBytes(entry),f=new File([bytes],entry.name,{type:mimeFor(extension(id))});
  demand(await sha(f)===id.slice(0,64),'登记文件摘要不一致 · '+f.name);
  return f
 }
 const library={file,check(){}};
 async function register(id,kind){
  if(!lib.assets.has(id)){
   const f=await file(id,kind),input=await lib.prepare(f,kind);
   demand(input.record.id===id,'登记文件与所选内容不一致。');
   await lib.register(input)
  }
  return lib.assets.get(id)
 }
 async function foundation(){
  const looks=source?.looks,index=looks?.assetIndex,items=[],outfits=[],cards=[],profiles=[],textures=[];
  let doc=empty(),revision='',morphs=[],skeleton=[],rigPhysics={rigs:{},colliders:[]};
  if(source?.runtime){
   const runtime=await readRuntime(await assetBytes(source.runtime));
   doc=runtime.doc;revision=doc.library.revision;
   for(const [id,r] of runtime.pending)files.set(id,r.file);
   if(doc.profile)profiles.push(builtinProfile('00',doc.profile,doc));
   const {maker}=source;
   if(maker&&maker.profile!==doc.profile){
    demand(doc.profile&&doc.profile===maker.baseProfile,'内置 02 号联动配置的基础版本不匹配。');
    const profile=await makerProfile(files.get(doc.profile),maker);
    demand(await sha(profile)+'.json'===maker.profile,'内置 02 号联动配置摘要不匹配。');
    files.set(maker.profile,profile);
    profiles.push(builtinProfile('02',maker.profile,parseProfile(await profile.text())))
   }
  }
  if(index){
   ({morphs,skeleton,rigPhysics}=index);
   for(const r of looks.catalog)items.push(describePart(source,r,index));
   for(const p of doc.parts.filter(q=>['base','head'].includes(q.slot))){
    const r={slot:p.slot,selection:0,p,name:p.slot==='head'?'00 号头部':'00 号身体',foundation:true};
    items.push(describePart(source,r,index))
   }
   for(const [id,t] of Object.entries(index.textures))textures.push({...t,id});
   for(const row of looks.outfits??[])outfits.push(describeOutfit(source,row))
  }
  for(const [id,preset] of [['00',source],['02',source?.maker]]){
   if(!preset?.svCard)continue;
   const card=new File([await assetBytes(preset.svCard)],id+'.png',{type:'image/png'});
   const file=await sha(card)+'.png';
   if(id==='02')demand(file===preset.card,'内置 02 号底卡摘要不匹配。');
   if(cards.some(c=>c.file===file))continue;
   files.set(file,card);
   const data=await describeCard(source,card,id);
   cards.push({...data,file,name:id+' 号 · '+data.name})
  }
  const calibration=source?.svsShaders?.portrait?svsCalibration(source.svsShaders.portrait):{};
  const lights={...svsDefaults,...checkLighting({...doc.light,...calibration})};
  return {items,outfits,cards,profiles,lights,textures,skeleton,morphs,rigPhysics,revision,...drivers(doc,morphs)}
 }
 async function index(){
  const data=await (opened??=foundation().catch(e=>{opened=null;throw e}));
  const profiles=[...data.profiles],cards=[...data.cards],textures=[...data.textures],personal=[],issues=[];
  const seen=new Set([...textures.map(t=>t.id),...data.items.map(a=>a.model),...cards.map(c=>c.file),...profiles.map(p=>p.file)]);
  for(const r of lib.assets.values()){
   if(seen.has(r.id))continue;
   if(r.kind==='texture')textures.push({id:r.id,name:r.name,...r.stats,bytes:r.bytes});
   else if(r.kind==='model')personal.push(personalModel(r,cache.get(r.id)));
   else if(r.kind==='card'||r.kind==='profile')try{
    if(!cache.has(r.id)){
     const f=await file(r.id,r.kind);
     if(r.kind==='card')cache.set(r.id,{...await describeCard(source,f,r.id),file:r.id});
     else {
      const cfg=parseProfile(await f.text());
      cache.set(r.id,{id:r.id,file:r.id,name:r.name,parameters:profileParameters(cfg),rules:cfg.bindings?.length??0,
       expressions:cfg.expressions?.length??0,hasLight:!!cfg.light,format:cfg.format})
     }
    }
    (r.kind==='card'?cards:profiles).push(cache.get(r.id))
   }catch(e){issues.push(r.name+' · '+e.message)}
  }
  return {...data,profiles,cards,textures,personal,issues,library}
 }
 async function describe(model){
  if(!model.personal||model.info)return;
  const {info}=await lib.record(model.model);
  cache.set(model.model,info);Object.assign(model,personalModel(lib.assets.get(model.model),info))
 }
 return {library,index,register,describe}
}
