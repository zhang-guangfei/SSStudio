import {coordinates} from '../Clothes/coordinates.mjs';
import {faceGroups,faceEditors} from '../Face/editors.mjs';
import {bodyGroups,bodyEditors} from '../Body/editors.mjs';
import {accessoryControls} from '../Accessories/editors.mjs';
import {hairGloss} from '../Hair/editors.mjs';
import {ids,title,note,action,slider,color,chips} from '../Components/fields.mjs';
export {percent} from '../Components/fields.mjs';
import {icon,esc} from '../Components/icons.mjs';
import {params,defaults} from '../../IO/Cards/cards.mjs';
import {slots,slotName} from '../../Shared/document.mjs';
import {drivenKeys} from '../../Engine/Assembly/foundation.mjs';
import {hairSlots,clothesSlots,recipes} from '../../Engine/Clothes/wardrobe.mjs';

const neutral=defaults();
export function shapes(state,area,ui){
 const {doc}=state,active=drivenKeys(doc,state.assembly,{brush:true}),face=area==='face';
 const groups=face?faceGroups:bodyGroups;
 const [group,label,subsets]=groups.find(([k])=>k===ui.groups[area])??groups[0];
 const nav=chips('maker-group',groups,group)+(!face&&state.look?
  '<button class="wide isolate" aria-pressed="'+ui.isolate+'" data-isolate>'+icon(ui.isolate?'Eye':'EyeOff',16)+(ui.isolate?'恢复穿搭':'隐藏服装 · 完整皮肤')+'</button>':'');
 const list=params.filter(p=>p.area===area);
 if(!face&&active.has('body.pose'))list.unshift({key:'body.pose',name:'手臂下垂',group:'整体比例'});
 const rows=items=>items.map(p=>{
  const v=doc.values[p.key]??neutral[p.key]??.5;
  return slider('value:'+p.key,doc.labels?.[p.key]||p.name,v,active.has(p.key)&&v>=0&&v<=1,true)
 }).join('');
 if(group==='表情'){
  if(!doc.expressions?.length)return nav+note('当前装配没有表情预设。');
  const {id='',weight=1}=doc.expression||{};
  return nav+title('表情预设')+
   '<select aria-label="表情预设" class="wide" data-edit="expression:id"><option value="">中性</option>'+
   doc.expressions.map(e=>'<option value="'+esc(e.id)+'"'+(id===e.id?' selected':'')+'>'+esc(e.name)+'</option>').join('')+'</select>'+
   slider('expression:weight','混合强度',weight,!!id)
 }
 if(group==='变形'){
  const filtered=list.filter(p=>!p.key.includes('.'));
  return nav+title(label,filtered.length+' 项')+'<div class="subtabs">'+
   action('limit-area','最小',area+':0','flat')+action('reset-area','复位',area,'flat')+
   action('limit-area','最大',area+':1','flat')+'</div>'+rows(filtered)
 }
 if(group==='快速操作')return nav+title('身体比例')+rows(list.filter(p=>[0,1,14,16,22,26,28,35].includes(p.id)))+
  action('reset-area','恢复身体参数','body','wide');
 const editing=face?faceEditors(state,ui,group):bodyEditors(state,group);
 const detail=subsets.map(g=>{
  const items=list.filter(p=>p.group===g);
  return title(g,'可调 '+items.filter(p=>active.has(p.key)).length+' / '+items.length)+rows(items)
 }).join('');
 return nav+(face?editing:'')+detail+(!face?editing:'')+
   (!editing&&!detail?note('请载入内置 00 号预设以编辑此项。'):'')+
   (detail&&!doc.parts.length?note('显示中性起点。装配头身并关联参数后可调节。'):'')
}

export function parts(state,area,ui){
 const keys=area==='hair'?hairSlots:area==='clothes'?clothesSlots:slots.map(([k])=>k).filter(k=>k.startsWith('item'));
 const slot=keys.includes(ui.groups[area])?ui.groups[area]:keys[0];
 const part=state.doc.parts.find(p=>p.slot===slot);
 const items=state.look?recipes(__CA_START__,slot):[];
 const current=state.look?.slots[slot];
 const nav=chips('maker-group',keys.map((k,i)=>[k,area==='items'?ids(i):slotName(k)]),slot,area==='items'?'subtabs item-slots':'maker-groups');
 const coord=area==='clothes'?coordinates(state.look):'';
 const gloss=area==='hair'?hairGloss(state):'';
 const itemButtons=area==='items'&&state.look?'<div class="pv-pair">'+(part?'<select aria-label="复制饰物到" data-item-destination><option value="">复制到…</option>'+
  keys.map((k,i)=>k===slot?'':'<option value="'+slot+':'+k+'">'+ids(i)+(state.doc.parts.some(p=>p.slot===k)?' · 替换':'')+'</option>').join('')+'</select>':'')+action('item-clear','全部解除')+'</div>':'';
 const row=key=>{
  const p=state.doc.parts.find(v=>v.slot===key);
  return '<div class="row maker-part">'+icon(slots.find(([k])=>k===key)[2])+'<div class="grow truncate"><b>'+esc(slotName(key))+'</b><small class="truncate">'+
   esc(p?recipes(__CA_START__,key).find(r=>r.p.asset===p.asset)?.name??state.lib.assets.get(p.asset)?.name:'未装配')+'</small></div>'+
   (p?'<button class="plain small" data-act="visible" data-ref="'+key+'" aria-label="切换显示'+esc(slotName(key))+'">'+icon(p.visible?'Eye':'EyeOff')+'</button>'+
   '<button class="plain small" data-act="remove" data-ref="'+key+'" title="卸下'+esc(slotName(key))+'，可撤销" aria-label="卸下'+esc(slotName(key))+'">'+icon('Trash2')+'</button>':'')+
   '<button class="plain small" data-slot-library="'+key+'" aria-label="选择'+esc(slotName(key))+'">'+icon('FolderOpen')+'</button></div>'
 };
 const choices=items.map((r,i)=>'<button class="recipe" aria-pressed="'+(part?.asset===r.p.asset)+'" data-act="wear" data-ref="'+slot+':'+i+'">'+
  (__CA_START__.looks.previews?.[r.slot+'/'+r.selection]?.icon?'<img class="part-thumb" alt="" src="data:image/png;base64,'+esc(__CA_START__.looks.previews[r.slot+'/'+r.selection].icon)+'">':'')+
  '<span>'+esc(r.name)+'</span><small>№ '+r.selection+'</small></button>').join('');
 let edit='';
 if(part&&current){
  const keys=area==='hair'?[['color','发色'],['startColor','发根'],['endColor','发梢'],['glossColor','高光色']]:part.materials[0]?.tints?[['color','主色'],['color2','辅色'],['color3','细节']]:[['color','颜色']];
  edit=title('颜色')+keys.map(([k,n])=>color('wear:'+slot+':'+k,n,current[k])).join('');
  if(area==='clothes'&&items.some(r=>r.p.asset===part.asset))edit+=action('wear-reset','恢复款式配色',slot,'wide');
  if(area==='hair')edit+=action('sync-hair','统一全部发色',slot,'wide')+action('copy-outfits','发型应用至全部搭配','hair','wide');
  if(area==='items'&&part.mode==='socket'){
   if(items.some(r=>r.socket&&r.p.asset===part.asset))edit+=accessoryControls(slot,current);
   else edit+=title('位置与大小')+['X','Y','Z','大小'].map((n,i)=>'<label class="row swatch">'+n+'<i class="grow"></i><input type="number" data-edit="offset:'+slot+':'+i+'" min="'+(i===3?.01:-10)+'" max="10" step="0.001" value="'+Number((i===3?part.scale:part.position[i]).toFixed(5))+'"></label>').join('')
  }
 }
 const occluded=part?.visible&&state.assembly.units.get(slot)?.meshes.every(m=>!m.visible);
 return coord+nav+itemButtons+gloss+title('当前部件')+row(slot)+(occluded?note('外层衣物遮盖了这个部件。点选款式可以单独检查内层。'):'')+choices+action('import-slot','导入 Blender 模型',slot,'wide import-slot') +edit+
  (area==='hair'?title('其他发件')+keys.filter(k=>k!==slot).map(row).join(''):'')
}
