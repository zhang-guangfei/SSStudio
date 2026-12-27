import {slots} from '../../Shared/document.mjs';
import {pngSource} from '../../IO/Packages/assets.mjs';
import {recipes,recipeFor} from '../../Engine/Clothes/wardrobe.mjs';
import {garmentStatus} from '../Clothes/garment-picker.mjs';
import {esc,icon} from '../Components/icons.mjs';

// Several combinations use the same source GLB. Prefer the exact selection
// when present, and never label a manually replaced unit with a stale style.
export function slotIdentity(state,slot,part){
 const [,label,symbol]=slots.find(([id])=>id===slot);
 if(!part)return {label,thumb:icon(symbol,17),file:'空槽',status:'empty'};
 const start=typeof __CA_START__==='undefined'?null:__CA_START__;
 const setting=state.look?.slots?.[slot];
 const recipe=setting&&recipeFor(start,slot,setting);
 const row=recipe?.p.asset===part.asset?recipe:recipes(start,slot).find(r=>r.p.asset===part.asset);
 const key=row&&row.slot+'/'+row.selection;
 const img=key&&start.looks.previews?.[key]?.icon;
 const name=row?.name||row?.sourceName||'';
 const file=state.lib.assets.get(part.asset)?.name||part.asset;
 const status=state.assembly.units.has(slot)?garmentStatus(state.assembly,part):'missing';
 const thumb=img?'<img alt="" loading="lazy" decoding="async" src="'+esc(pngSource(img))+'">':icon(symbol,18);
 return {label:name?label+'   '+name:label,file,thumb,status}
}

export function slotsHTML(state){
 const {doc,sel,folded,items,assemblyView}=state;
 const all=assemblyView?.empty||!doc.parts.length;
 const map=new Map(doc.parts.map(p=>[p.slot,p]));
 const tool=(action,title,symbol,key='')=>'<button class="plain small" data-act="'+action+'" data-ref="'+key+'" title="'+title+'" aria-label="'+title+'">'+icon(symbol,15)+'</button>';
 return ['主体','头发','穿戴','饰品'].map(group=>{
   const accessories=group==='饰品';
   const list=slots.filter(([slot,,,owner])=>(slot.startsWith('item')?'饰品':owner)===group);
   const count=list.filter(([key])=>map.has(key)).length;
   const length=accessories?Math.min(20,Math.max(items,1,...list.map(([id],i)=>map.has(id)||id===sel?i+1:0))):list.length;
   const entries=list.slice(0,length);
   const rows=entries.map(([key,label])=>{
    const p=map.get(key);
    const {thumb,file,status,label:name}=slotIdentity(state,key,p);
    const flag={off:'已隐藏',missing:'未装配',covered:'遮挡'}[status];
    const title=esc(name+' · '+file+(flag?' · '+flag:''));
    return '<div class="slot'+(sel===key?' active':'')+(flag?' muted':'')+'" data-slot="'+key+'" data-status="'+status+'"'+
     (!all&&!p&&key!==sel?' hidden':'')+'>'+
     '<button class="plain main-slot" data-act="select" data-ref="'+key+'" aria-pressed="'+(sel===key)+'" title="'+title+'">'+
     '<span class="ca-thumb">'+thumb+'</span><span class="grow truncate">'+esc(name)+
     '<small class="truncate">'+(flag?'<strong>'+flag+' · </strong>':'')+esc(file)+'</small></span></button>'+
     (p?tool('visible',(p.visible?'隐藏':'显示')+label,p.visible?'Eye':'EyeOff',key):'')+
     tool('slot-add',(p?'管理':'装入')+label,p?'Ellipsis':'Plus',key)+'</div>'
   }).join('');
   const foldedGroup=folded.has(group);
   return '<section class="group"><div class="row"><button data-act="fold" data-ref="'+group+'" class="group-title plain" aria-expanded="'+!foldedGroup+'">'+
    icon(foldedGroup?'ChevronRight':'ChevronDown',13)+group+'<span class="grow"></span><small>'+count+' / '+list.length+'</small></button>'+
    (accessories&&length<20?tool('more-items','增加饰品槽','CirclePlus'):'')+'</div>'+
    (foldedGroup?'':rows)+'</section>'
  }).join('')
}
