import {icon,esc} from '../Components/icons.mjs';
import svsSwatches from '../../../DefaultData/Character/0000/svs-swatches.json' with {type:'json'};

const zones=[['color','主色'],['color2','辅色'],['color3','细节'],['color4','点缀']];
const schemes=[
 ['海盐','#4775a6','#f3f5ef','#213c61','#e9ae58'],
 ['蔷薇','#ac4869','#ffe6dc','#632646','#f3bd9a'],
 ['松林','#305f54','#d3d9b9','#172f2d','#c99a64'],
 ['燕麦','#c6a17f','#fbf3e4','#604337','#936d4d'],
 ['紫藤','#9989c6','#f1e8fa','#40385f','#bcdae3'],
 ['夜色','#252937','#a7b1c5','#f5f6fb','#d85860']
];
const favorites=['#ffffff','#cfced4','#787e8b','#242632','#09090d','#713e32','#cb9157','#ffdfab',
 '#be3148','#ef8caa','#b3a3e4','#60549c','#305da4','#82bee6','#3c817c','#98bc7f'];
const swatches=(name,colors)=>'<div class="garment-swatches" role="group" aria-label="'+name+'">'+
 colors.map(c=>'<button data-swatch="'+c+'" aria-label="选用 '+c+'" aria-pressed="false" title="'+c+'" style="background:'+c+'"></button>').join('')+'</div>';
const indices=recipe=>zones.map((_,i)=>i).filter(i=>recipe.palette?
 !!recipe.palette.enabled[i]:i<(recipe.p.materials[0]?.tints?.length??1));
const hex=value=>/^#[a-f\d]{6}$/i.test(value)?value.toLowerCase():'#ffffff';

// One history entry for a coordinated scheme. Keep locked channels and
// their authored transparency intact, including on four-zone garments.
export function setGarmentScheme(setting,recipe,index){
 const colors=schemes[index];
 if(!colors)throw Error('未找到配色方案。');
 for(const i of indices(recipe))setting[zones[i][0]]=colors[i+1]
}

export function garmentColors(slot,recipe,setting){
 const active=indices(recipe);
 if(!active.length)return '<p class="garment-fixed">这件服装使用固定配色。</p>';
 const colors=active.map(i=>hex(setting[zones[i][0]]??recipe.palette?.colors[i]));
 const samples=schemes.map(([name,...swatches],index)=>{
  const chips=active.map(i=>'<i style="background:'+swatches[i]+'"></i>').join('');
  return '<button data-act="wear-scheme" data-ref="'+slot+':'+index+'" aria-label="应用'+name+'配色">'+
   '<span>'+chips+'</span>'+name+'</button>'
 }).join('');
 const channels=active.map((i,j)=>'<button data-zone="'+i+'" aria-pressed="'+(j===0)+'">'+
  '<i style="background:'+colors[j]+'"></i>'+zones[i][1]+'</button>').join('');
 const edit=active.map((i,j)=>{
  const [key,name]=zones[i];
  return '<span class="swatch row" data-picker="'+i+'"'+(j?' hidden':'')+'>'+
   '<code>'+colors[j]+'</code><i class="current-color"></i><input type="hidden" value="'+colors[j]+'" data-edit="wear:'+slot+':'+key+'" aria-label="'+name+'"></span>'
 }).join('');
 const fields=['R','G','B'].map((x,i)=>'<label>'+x+'<input type="number" min="0" max="255" step="1" inputmode="numeric" aria-label="'+x+' 通道" data-rgb="'+i+'"></label>').join('');
 return '<section class="garment-colors" aria-label="服装配色">'+
  '<div class="maker-group-title row">服装配色<button class="plain" data-act="wear-reset" data-ref="'+esc(slot)+'" title="恢复款式配色">'+icon('RotateCcw',14)+'原配色</button></div>'+
  '<div class="garment-schemes" role="group" aria-label="配色方案">'+samples+'</div>'+
  '<div class="garment-zones" role="group" aria-label="可调色区">'+channels+'</div>'+
  '<div class="garment-current row"><span>常用色</span>'+edit+'</div>'+
  swatches('常用色',favorites)+
  '<details data-section="edit"><summary>精细调色 <small>HEX / RGB</small>'+icon('ChevronDown',15)+'</summary>'+
  '<div class="garment-values"><label>HEX<input type="text" data-hex aria-label="HEX 色值" maxlength="7" autocomplete="off" spellcheck="false"></label>'+fields+'</div></details>'+
  '<details data-section="svs"><summary>SVS 色样 <small>'+svsSwatches.length+' 色</small>'+icon('ChevronDown',15)+'</summary>'+
  swatches('SVS 色样',svsSwatches)+'</details></section>'
}

export function mountGarmentColors(content,saved={}){
 const section=content.querySelector('.garment-colors');
 if(!section)return;
 const buttons=[...section.querySelectorAll('[data-zone]')],pickers=[...section.querySelectorAll('[data-picker]')];
 const rgb=[...section.querySelectorAll('[data-rgb]')],text=section.querySelector('[data-hex]');
 const samples=section.querySelectorAll('[data-act=wear-scheme]');
 let selected;
 const input=picker=>picker.querySelector('input');
 function sync(){
  const color=input(selected).value;
  for(const [j,picker] of pickers.entries()){
   const value=input(picker).value;
   buttons[j].querySelector('i').style.background=value;
   picker.querySelector('i').style.background=value;
   picker.querySelector('code').textContent=value
  }
  for(const [j,b] of samples.entries()){
   const match=pickers.every(picker=>input(picker).value===schemes[j][+picker.dataset.picker+1]);
   b.setAttribute('aria-pressed',String(match))
  }
  for(const patch of section.querySelectorAll('[data-swatch][aria-pressed=true],[data-swatch="'+color+'"]')){
   patch.setAttribute('aria-pressed',String(patch.dataset.swatch===color))
  }
  text.value=color.toUpperCase();
  rgb.forEach((el,index)=>el.value=parseInt(color.slice(1+2*index,3+2*index),16))
 }
 function select(zone){
  selected=pickers.find(p=>p.dataset.picker===zone)??pickers[0];
  for(const [i,p] of pickers.entries()){
   p.hidden=p!==selected;
   buttons[i].setAttribute('aria-pressed',String(p===selected))
  }
  sync()
 }
 function commit(value){
  const picker=input(selected);
  if(value!==picker.value){
   picker.value=value;
   picker.dispatchEvent(new Event('change',{bubbles:true}))
  }else sync()
 }
 for(const button of buttons)button.onclick=()=>select(button.dataset.zone);
 section.onclick=e=>{if(e.target.dataset.swatch)commit(e.target.dataset.swatch)};
 for(const picker of pickers)input(picker).oninput=input(picker).onchange=sync;
 for(const details of section.querySelectorAll('details'))details.open=!!saved.open?.includes(details.dataset.section);
 section.querySelector('[data-section=edit]').onkeydown=e=>{
  if(e.target.tagName!=='INPUT'||e.isComposing||!['Enter','Escape'].includes(e.key))return;
  e.preventDefault();e.stopPropagation();
  if(e.key==='Escape')sync();
  e.target.blur()
 };
 text.onchange=()=>{
  const raw=text.value.trim().replace(/^#/,'');
  if(!/^(?:[a-f\d]{3}|[a-f\d]{6})$/i.test(raw)){sync();return}
  commit('#'+(raw.length===3?[...raw].map(c=>c+c).join(''):raw).toLowerCase())
 };
 for(const field of rgb)field.onchange=()=>{
  if(!Number.isFinite(field.valueAsNumber)){sync();return}
  commit('#'+rgb.map(el=>Math.max(0,Math.min(255,Math.round(el.valueAsNumber))).toString(16).padStart(2,'0')).join(''))
 };
 select(saved.zone)
}
