import {esc as e,icon} from '../../../SSS/Core/UI/Components/icons.mjs';
import {resourceChannels} from '../../../SSS/Core/Shared/document.mjs';
import {labels,data,findEdit} from './index-model.mjs';

// Slot order is stable even if the original material omits a binding.
const names={...labels,aoMap:'环境遮蔽 AO',layerMask:'分区遮罩'};
const components={
 layerMask:'R 主色 · G 辅色 · B 细节',
 clothDetail:'R 描线 · G 褶皱阴影',
 clothExtra:'SVS 基础材质 R · MToon B',
 clothCapMask:'R 反射 1 · G 反射 2',
 metalnessMap:'B',roughnessMap:'G',aoMap:'R',alphaMap:'G'
};
const values={map:'color',metalnessMap:'metalness',roughnessMap:'roughness',alphaMap:'opacity',emissiveMap:'emissive'};
const titles={map:'颜色',alphaMap:'不透明度',emissiveMap:'自发光色'};
export function textureRows(m,k,refs,read){
 const resolve=ch=>refs.get('texture:'+read('map.'+ch,m.maps[ch],k));
 const base=resolve('map'),rows=resourceChannels.map(ch=>{
  const t=resolve(ch),label=e(names[ch]||ch);
  if(t){
   const hints=components[ch],same=resourceChannels.filter(other=>other!==ch&&resolve(other)===t);
   const detail=[hints,...same.map(x=>'与'+names[x]+'共用')].filter(Boolean).join(' · ');
   const meta=t.raw.width+' × '+t.raw.height+' · '+(t.uses>1?t.uses+' 款共用':'1 款引用');
   return '<button data-cmd="goto" class="binding" data-ref="'+e(t.key)+'" title="'+e(t.raw.name+' · '+t.id)+'">'+
    '<span>'+label+'</span><img decoding="async" loading="lazy" src="'+e(t.image)+'" alt="">'+
    '<span><b>'+(hints?'合图分量':'独立图')+' · '+e(t.id.slice(0,8))+'</b><small>'+e(meta)+'</small>'+
    (detail?'<small>'+e(detail)+'</small>':'')+'</span>'+icon('ChevronRight',14)+'</button>'
  }
  const value=values[ch]&&read(values[ch],m[values[ch]],k);
  const details=[];
  if(ch==='alphaMap'&&base?.raw.hasAlpha)details.push('基础色含 A');
  if(value!=null)details.push((typeof value==='number'?'标量 ':titles[ch]+' ')+value);
  return '<div class="binding empty-channel"><span>'+label+'</span><span>无</span><small>'+e(details.join(' · '))+'</small></div>'
 });
 return '<div class="bindings">'+rows.join('')+'</div>'
}

// Both frames are real stage captures. Dragging only clips the top frame.
// The lit component preview in the other tab remains independently editable.
export function surfacePreview(r,s){
 const showLight=r.type==='light',style=findEdit(s.edits,'light:00','style',data.lights.style);
 const a=showLight?style:'svs',b=showLight?style+'-side':'mtoon';
 const left=showLight?'校准光 · 11.86°':'SVS',right=showLight?'侧光 · −72°':'MToon';
 const selected=r.type==='shader'?r.id:'';
 const caption=(label,id)=>'<span class="'+(selected===id?'selected':'')+'">'+label+'</span>';
 return '<div class="surface-proof"><div class="proof-frame">'+
  '<img src="surface-'+a+'.png" alt="内置 00 号常服，'+left+'">'+
  '<img class="proof-right" src="surface-'+b+'.png" alt="内置 00 号常服，'+right+'">'+
  '<div class="proof-labels">'+caption(left,a)+caption(right,b)+'</div>'+
  '<i class="proof-guide"></i><input class="proof-wipe" type="range" min="0" max="100" value="50" aria-label="拖动分界线，左侧为'+left+'，右侧为'+right+'">'+
  '</div></div>'
}
if(typeof document!=='undefined'){
 document.addEventListener('input',event=>{
  const target=event.target;
  if(target.matches('.proof-wipe'))target.parentElement.style.setProperty('--cut',target.value+'%')
 });
 document.addEventListener('error',event=>{
  const frame=event.target.closest?.('.proof-frame');
  if(frame)frame.textContent='尚未生成对照图。请先运行 surface-capture.cjs。'
 },true)
}
