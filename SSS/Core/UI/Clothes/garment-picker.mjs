import {esc,icon} from '../Components/icons.mjs';
import {pngSource} from '../../IO/Packages/assets.mjs';
import {slotName} from '../../Shared/document.mjs';
import {mountGarmentColors} from './garment-colors.mjs';

// Several SVS selections can use the same GLB with different materials.
export function wornGarment(items,setting,part){
 if(!part)return;
 const match=items.find(r=>r.selection===setting?.id);
 return match?.p.asset===part.asset?match:items.find(r=>r.p.asset===part.asset)
}

export function garmentStatus(assembly,part){
 if(!part?.visible)return 'off';
 const meshes=assembly.units.get(part.slot)?.meshes;
 if(part.hidden.length===meshes?.length)return 'off';
 return meshes?.length&&meshes.every(m=>!m.visible)?'covered':'worn'
}

export function garmentHem(slot,recipe,setting){
 if(slot!=='top'||!recipe?.hemModes?.includes('in'))return '';
 const current=setting?.shirtType??0;
 const buttons=[[0,'扎进下装'],[1,'自然外放']].map(([value,label])=>
  '<button class="flat" data-act="wear-shirt" data-ref="'+value+'" aria-pressed="'+(current===value)+
  '" title="切换为'+label+'">'+label+'</button>'
 ).join('');
 return '<section class="garment-hem" aria-label="衣摆样式">'+
  '<div class="maker-group-title row">衣摆样式</div>'+
  '<div class="garment-option-list" role="group" aria-label="衣摆模式">'+buttons+'</div></section>'
}

export function garmentOptions(slot,recipe,setting){
 const options=recipe?.options;
 if(!options?.some(list=>list.length))return '';
 const buttons=options.map((list,i)=>{
  if(!list.length)return '';
  const n=i+1,shown=!setting?.['hideOpt'+n];
  return '<button class="flat" data-act="wear-option" data-ref="'+esc(slot)+':'+n+'" aria-pressed="'+shown+
   '" title="'+(shown?'点击隐藏':'点击显示')+'选项 '+n+'">'+icon(shown?'Eye':'EyeOff',14)+'<span>选项 '+n+'</span></button>'
 }).join('');
 return '<section class="garment-options" aria-label="服装选项">'+
  '<div class="maker-group-title row">服装选项</div>'+
  '<div class="garment-option-list" role="group" aria-label="可选部件">'+buttons+'</div></section>'
}

const normalize=text=>text.normalize('NFKC').toLowerCase().replace(/\s+/g,'');
export function garmentGrid(slot,items,active,previews,developer,status){
 if(!items.length)return '';
 // Keep the source index in data-ref. The action dispatcher indexes the
 // original catalog even when the view is sorted or filtered.
 const choices=items.map((recipe,index)=>({recipe,index}))
  .filter(({recipe})=>!recipe.male)
  .sort((a,b)=>a.recipe.selection-b.recipe.selection)
  .map(({recipe:r,index})=>{
   const key=slot+'/'+r.selection;
   const name=r.name||r.sourceName||slotName(slot);
   const label=r.sourceName&&r.sourceName!==name?name+' · '+r.sourceName:name;
   const selected=r===active,shown=selected&&status==='worn';
   const hint=shown?'点击脱下':selected?'点击穿回':'点击穿上';
   const number=developer?' · № '+r.selection:'';
   const image=previews?.[key]?.icon?
    '<img class="part-thumb" alt="" width="54" height="54" loading="lazy" decoding="async" data-thumb="'+esc(key)+'">':
    icon('Shirt',32);
   return '<button class="recipe" data-act="wear" data-ref="'+slot+':'+index+'" data-number="'+r.selection+
    '" data-search="'+esc(normalize(label))+'" title="'+esc(label)+number+' · '+hint+'" aria-pressed="'+shown+'"'+
    (selected?' data-worn="'+status+'"':'')+'>'+
    image+'<span class="truncate">'+esc(name)+'</span>'+(developer?'<small>№ '+r.selection+'</small>':'')+'</button>'
  }).join('');
 const name=esc(slotName(slot));
 return '<section class="garment-picker" data-garments="'+slot+'" aria-label="'+name+'款式">'+
  '<div class="row garment-search"><label class="grow">'+icon('Search',15)+
  '<input type="search" placeholder="名称或编号" title="中文、日文或编号" aria-label="搜索'+name+'款式" autocomplete="off" maxlength="80"></label>'+
  '<output aria-live="polite"></output></div>'+
  '<div class="garment-grid" role="group" aria-label="'+name+'列表">'+choices+'</div>'+
  '<p hidden>未找到匹配款式，请更换名称或编号。</p></section>'
}

const outfitCategories=[['all','全部'],['uniform','制服'],['theme','主题'],['casual','日常'],['swim','泳装'],['inner','内搭']];
export function outfitGrid(outfits,doc,accessories,developer){
 if(!outfits?.length)return '';
 const byId=new Map(outfits.map(o=>[o.id,o]));
 const itemNames=new Map(accessories.map(r=>[r.category+'/'+r.selection,r.name]));
 const catButtons=outfitCategories.map(([k,label])=>
  '<button class="flat" data-outfit-cat="'+k+'" aria-pressed="'+(k==='all')+'">'+label+'</button>'
 ).join('');
 const choices=outfits.map((o,index)=>{
  const label=o.sourceName&&!o.name.includes(o.sourceName)?o.name+' · '+o.sourceName:o.name;
  const main=byId.get(o.variantOf);
  const variant=main?' · '+main.name+'的变体':'';
  const extras=o.accessories?.length?' · 配饰 '+o.accessories.map(a=>itemNames.get(a.type+'/'+a.id)).join('、'):'';
  const search=[label,o.code,main?.name,main?.sourceName,main?'变体':'',extras].filter(Boolean).join('|');
  const selected=clothesSlotsMatch(doc,o);
  const number=developer?' · № '+(index+1)+' · '+o.code:'';
  const image='<img class="part-thumb" alt="" width="80" height="112" loading="lazy" decoding="async" data-outfit-thumb="'+index+'">';
  return '<button class="recipe" data-act="wear-outfit" data-ref="'+index+'" data-number="'+(index+1)+
   '" data-cat="'+esc(o.category)+'" data-search="'+esc(normalize(search))+'" title="'+esc(label+variant+extras+number)+' · 点击换装" aria-pressed="'+selected+'">'+
   image+'<span>'+esc(o.name)+'</span>'+(developer?'<small>№ '+(index+1)+' · '+esc(o.code)+'</small>':'')+'</button>'
 }).join('');
 return '<section class="garment-picker outfit-picker" data-garments="outfit" aria-label="套装款式">'+
  '<div class="outfit-cats" role="group" aria-label="套装分类">'+catButtons+'</div>'+
  '<div class="row garment-search"><label class="grow">'+icon('Search',15)+
  '<input type="search" placeholder="名称或编号" title="中日文名称、配饰、序号或套装编号，可搜「变体」" aria-label="搜索套装" autocomplete="off" maxlength="80"></label>'+
  '<output aria-live="polite"></output></div>'+
  '<div class="garment-grid outfit-grid" role="group" aria-label="套装列表">'+choices+'</div>'+
  '<p hidden>未找到匹配套装，请更换名称或编号。</p></section>'
}

function clothesSlotsMatch(doc,outfit){
 for(const [slot,item] of Object.entries(outfit.slots)){
  const want=item?.id??0,setting=doc.sv?.slots?.[slot];
  if((setting?.id??0)!==want)return false;
  if(want){
   const part=doc.parts.find(p=>p.slot===slot);
   if(!part?.visible||!!setting.hideOpt1!==!!item.hideOpt1||!!setting.hideOpt2!==!!item.hideOpt2)return false;
   if(slot==='top'&&(setting.shirtType??0)!==(outfit.shirtType??0))return false
  }
 }
 return true
}

function filter(section,query){
 const text=normalize(query),id=/^(?:no\.?|#)?(\d+)$/.exec(text)?.[1];
 // A variant also indexes its parent's name. A numbered card query should
 // only return that card, even when another card is one of its variants.
 const numbered=section.dataset.garments==='outfit'&&/^私服(\d{1,3})$/.exec(text);
 const series=numbered&&Number(numbered[1])?'私服'+numbered[1].padStart(3,'0'):'';
 const cat=section.querySelector('[data-outfit-cat][aria-pressed=true]')?.dataset.outfitCat??'all';
 const choices=section.querySelectorAll('[data-number]');
 let count=0;
 for(const button of choices){
  const catOk=cat==='all'||button.dataset.cat===cat;
  const queryOk=series?button.dataset.search.startsWith(series):
   id===undefined?button.dataset.search.includes(text):Number(button.dataset.number)===Number(id);
  button.hidden=!(catOk&&queryOk);
  if(!button.hidden)count++
 }
 const unit=section.dataset.garments==='outfit'?' 套':' 款';
 section.querySelector('output').textContent=(cat!=='all'||text?count+' / ':'')+choices.length+unit;
 section.querySelector('p').hidden=!!count;
 section.querySelector('.garment-grid').hidden=!count
}

export function createGarmentPicker(content,previews,outfits){
 const history=new Map();
 let observer;
 function remember(){
  observer?.disconnect();observer=null;
  const section=content.querySelector('[data-garments]');
  if(!section)return;
  const zone=content.querySelector('[data-zone][aria-pressed=true]')?.dataset.zone;
  const open=Array.from(content.querySelectorAll('.garment-colors details[open]'),d=>d.dataset.section);
  const cat=section.querySelector('[data-outfit-cat][aria-pressed=true]')?.dataset.outfitCat??'all';
  history.set(section.dataset.garments,{query:section.querySelector('input').value,top:section.querySelector('.garment-grid').scrollTop,zone,open,cat})
 }
 function mount(){
  const section=content.querySelector('[data-garments]');
  if(!section)return;
  const saved=history.get(section.dataset.garments)??{};
  const {query='',top=0,cat='all'}=saved;
  mountGarmentColors(content,saved);
  const catButtons=section.querySelectorAll('[data-outfit-cat]');
  for(const btn of catButtons)btn.setAttribute('aria-pressed',String(btn.dataset.outfitCat===cat));
  const grid=section.querySelector('.garment-grid'),search=section.querySelector('input');
  search.value=query;filter(section,query);grid.scrollTop=top;
  const update=()=>{filter(section,search.value);grid.scrollTop=0};
  for(const btn of catButtons)btn.onclick=()=>{
   for(const b of catButtons)b.setAttribute('aria-pressed',String(b===btn));
   update()
  };
  search.oninput=update;
  search.onkeydown=e=>{
   if(e.key==='Escape'&&search.value&&!e.isComposing){
    e.preventDefault();search.value='';update()
   }
  };
  // Do not even put the base64 into src until a thumbnail approaches view.
  const load=image=>{
   const iconData=image.dataset.outfitThumb!=null?outfits?.[Number(image.dataset.outfitThumb)]?.icon:previews?.[image.dataset.thumb]?.icon;
   if(iconData)image.src=pngSource(iconData)
  };
  if(typeof IntersectionObserver!=='undefined'){
   const watcher=observer=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries)if(isIntersecting&&target.isConnected){
     watcher.unobserve(target);load(target)
    }
   },{root:grid,rootMargin:'105px 0px'})
  }
  for(const image of grid.querySelectorAll('[data-thumb],[data-outfit-thumb]')){
   if(observer)observer.observe(image);else load(image)
  }
 }
 return {remember,mount}
}
