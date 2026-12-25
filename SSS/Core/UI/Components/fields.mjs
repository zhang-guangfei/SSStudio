import {icon,esc} from '../Components/icons.mjs';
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
export const color=(path,label,c)=>'<label class="swatch row">'+esc(label)+'<i class="grow"></i><code>'+esc(c)+'</code><input type="color" value="'+esc(c)+'" data-edit="'+esc(path)+'" aria-label="'+esc(label)+'"></label>';
export const chips=(key,items,selected,cls='maker-groups')=>'<div class="'+cls+'">'+items.map(([k,n])=>'<button class="flat" data-'+key+'="'+esc(k)+'" aria-pressed="'+(selected===k)+'">'+esc(n)+'</button>').join('')+'</div>';
