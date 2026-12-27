import {icon,esc} from '../Components/icons.mjs';
import samples from '../../../DefaultData/Character/0000/svs-swatches.json' with {type:'json'};
export const ids=n=>String(n+1).padStart(2,'0');
export const title=(name,n='')=>'<div class="maker-group-title row">'+esc(name)+'<small>'+esc(n)+'</small></div>';
export const note=text=>'<div class="maker-footnote">'+icon('Info',14)+'<span>'+esc(text)+'</span></div>';
export const action=(act,label,ref='',css='')=>'<button class="'+css+'" data-act="'+act+'" data-ref="'+esc(ref)+'">'+esc(label)+'</button>';
export const percent=v=>Math.round(v*1000)/10;
export function slider(edit,label,v,enabled=true,reset=false){
 const disabled=enabled?'':' disabled';
 return '<div class="maker-param">'+
  '<span>'+(enabled?'':icon('Lock',12))+esc(label)+'</span>'+
  (reset?'<button class="plain reset-one" data-act="reset-one" data-ref="'+esc(edit.slice(6))+'" title="恢复预设值" aria-label="复位'+esc(label)+'"'+disabled+'>'+icon('RotateCcw',13)+'</button>':'<i></i>')+
  '<input type="number" data-maker-number min="0" max="100" step="0.1" inputmode="decimal" value="'+percent(v)+'" aria-label="'+esc(label)+' 数值"'+disabled+'>'+
  '<input type="range" min="0" max="1" step="0.001" data-edit="'+esc(edit)+'" value="'+v+'" style="--at:'+100*v+'%" aria-label="'+esc(label)+'"'+disabled+'></div>'
}
const binding=(path,value)=>'<input type="hidden" data-edit="'+esc(path)+'" value="'+esc(value)+'">';
// A style ID is the catalog key, independent of position or the displayed number.
export function styleGrid(slot,label,items,current,{path,action,ref=id=>id}={}){
 const buttons=items.map(({id,name,src,colors})=>{
  const image=src??__CA_START__.looks.makerThumbs?.[slot]?.[id];
  const attrs=action?'data-act="'+action+'" data-ref="'+esc(ref(id))+'"':'data-choice="'+esc(id)+'"';
  const strip=colors?'<span class="style-strip">'+colors.map(c=>'<i style="background:'+esc(c)+'"></i>').join('')+'</span>':'';
  return '<button type="button" '+attrs+' data-style-id="'+esc(id)+'" aria-label="'+esc(label+' '+name)+'" aria-pressed="'+(id===current)+'">'+
   (image?'<img src="'+esc(image)+'" alt="">':'')+strip+'<span>'+esc(name)+'</span></button>'
 }).join('');
 return '<div class="style-grid" role="group" aria-label="'+esc(label)+'" data-style-grid="'+slot+'">'+
  (path?binding(path,current):'')+buttons+'</div>'
}
const warm=[0,2,4,9,13,5,6,7],general=[73,21,74,50,53,69,26,62];
export function color(path,label,c){
 if(!/^(sv|wear):/.test(path))return '<label class="swatch row">'+esc(label)+'<i class="grow"></i><code>'+esc(c)+'</code><input type="color" value="'+esc(c)+'" data-edit="'+esc(path)+'" aria-label="'+esc(label)+'"></label>';
 const hex=/^#[a-f\d]{6}$/i.test(c)?c.toLowerCase():'#ffffff';
 const quick=/^sv:body:skin/.test(path)?warm:general;
 const patches=list=>'<div class="garment-swatches">'+list.map(v=>
  '<button type="button" data-choice="'+v+'" aria-label="'+esc(label)+' '+v+'" aria-pressed="'+(v===hex)+'" title="'+v+'" style="background:'+v+'"></button>').join('')+'</div>';
 return '<section class="maker-colors" aria-label="'+esc(label)+'">'+binding(path,hex)+
  '<div class="swatch row">'+esc(label)+'<i class="grow"></i><code>'+hex+'</code><i class="current-color" style="background:'+hex+'"></i></div>'+
  patches(quick.map(i=>samples[i]))+
  '<details data-colors="'+esc(path)+'"><summary>全部 SVS 色样 <small>'+samples.length+' 色</small>'+icon('ChevronDown',15)+'</summary>'+
  patches(samples)+'<label class="custom-hex">HEX<input type="text" data-custom-hex maxlength="7" value="'+hex+'" aria-label="'+esc(label)+' HEX" spellcheck="false" autocomplete="off"></label></details></section>'
}
export const chips=(key,items,selected,cls='maker-groups')=>'<div class="'+cls+'">'+items.map(([k,n])=>'<button class="flat" data-'+key+'="'+esc(k)+'" aria-pressed="'+(selected===k)+'">'+esc(n)+'</button>').join('')+'</div>';
