import {ids,title,note,slider,color,styleGrid,action,percent} from '../Components/fields.mjs';
import {params} from '../../Engine/Parameters/parameters.mjs';
import {bodyCoverState} from '../../Engine/Parameters/wear-values.mjs';
import {slotName} from '../../Shared/document.mjs';
import {pngSource} from '../../IO/Packages/assets.mjs';

const allGroups=[
 ['全身','全身',['整体比例']],['快速操作','快速操作',[]],
 ['上半身','上半身',['上半身','胸部','柔软与重量','手臂与手']],['下半身','下半身',['腰腹与臀部','腿部']],
 ['身体化妆','身体化妆',[]],['变形','各种变形（身体）',[]],
 ['乳头','乳头',['胸部细节','局部尺寸'],true],['阴毛','阴毛',[],true],['肉感','肉感',[],true]
];
// Keep the aggregate sliders and their bulk actions in sync with the tabs.
const dressedGroups=allGroups.filter(([, , ,isolateOnly])=>!isolateOnly);
const detailGroups=allGroups.filter(([, , ,isolateOnly])=>isolateOnly).flatMap(([, ,groups])=>groups);
const detailKeys=new Set(params.filter(p=>p.area==='body'&&detailGroups.includes(p.group)).map(p=>p.key));
export const bodyGroups=isolated=>isolated?allGroups:dressedGroups;
export const visibleShape=(key,isolated)=>isolated||!detailKeys.has(key);

export function bodyCoverPanel(doc,isolated){
 if(!doc.sv?.bodyCovers)return '';
 const {applied,conflicts}=bodyCoverState(doc);
 if(!applied.size&&!conflicts.size)return '';
 const enabled=doc.bodyCoverPreview!==false;
 const details=params.filter(p=>visibleShape(p.key,isolated)&&applied.has(p.key)).map(({key,name})=>{
  const {slot,value}=applied.get(key);
  return note(slotName(slot)+' · '+name+' '+percent(value))
 }).join('');
 return (applied.size?
  action('body-cover-preview',enabled?'切到基础体型':'恢复衣物体型修正','','wide')+
  note(enabled?'滑块编辑基础值。当前穿着按衣物修正预览。':'正在预览基础体型。原卡的衣物修正仍保留。')+
  (details?'<details><summary>查看衣物修正值</summary>'+details+'</details>':''):'')+
  (conflicts.size?note('有 '+conflicts.size+' 项衣物修正互相冲突，已使用基础值。'):'')
}

function makeup(b,library){
 if(!library)return '';
 const path=k=>'sv:body:'+k;
 const grid=(k,label,rows)=>styleGrid(k,label,Object.entries(rows).map(([id,r])=>({
  id:+id,name:+id===0&&k.startsWith('paint')?'无':r.name??'款式 '+ids(+id),src:pngSource(r.icon)
 })),b[k]??0,{path:path(k)});
 const adjust=(k,label)=>slider(path(k),label,b[k]??.5);
 const nails=[['hand','手指甲'],['foot','脚趾甲']].map(([key,label])=>{
  const k=key+'Nail';
  return title(label)+grid(k+'Id',label,library.nails[key])+color(path(k+'Color1'),'甲面颜色',b[k+'Color1'])+
   adjust(k+'Color1Alpha','颜色浓度')+adjust(k+'Gloss','光泽')
 }).join('');
 const locations=['胸部','腹部','背部','腰部','右臀','左臀','右腿','右小腿','右脚','左腿','左小腿','左脚','右肩','右臂','右手背','左肩','左臂','左手背'];
 return nails+[1,2,3].map(i=>{
  const k='paint'+i;
  return title('身体彩绘 '+i,b[k+'Id']?library.paint[b[k+'Id']]?.name:'无')+
   '<details class="body-stamps" data-colors="body-'+i+'"><summary>图案 · '+Object.keys(library.paint).length+' 款</summary>'+
   grid(k+'Id','身体彩绘 '+i,library.paint)+'</details>'+
   (!b[k+'Id']?'':'<label class="row">位置<select class="wide" data-edit="'+path(k+'LayoutId')+'">'+
    Object.keys(library.layouts).map(id=>'<option value="'+id+'"'+(+id===b[k+'LayoutId']?' selected':'')+'>'+locations[id]+'</option>').join('')+
    '</select></label>'+color(path(k+'Color'),'图案颜色',b[k+'Color'])+
    adjust(k+'ColorAlpha','不透明度')+adjust(k+'X','左右')+adjust(k+'Y','上下')+
    adjust(k+'Rotation','旋转')+adjust(k+'Size','大小'))
 }).join('')
}

export function bodyEditors(state,group){
 if(!state.look)return '';
 const b=state.look.body;
 if(group==='身体化妆')return makeup(b,__CA_START__.looks.female);
 const ink=(k,n)=>color('sv:body:'+k,n,b[k]);
 const kind=k=>{
  const choices=__CA_START__.looks.bodyLayers?.[k]??{},v=b[k];
  const items=Object.entries(choices).map(([id,layer])=>({id:+id,name:layer.pixels?'款式 '+ids(k==='nipId'?+id:+id-1):'无'}));
  return title('款式',choices[v]?items.length+' 款':'未收录 · '+v)+styleGrid(k,group+'款式',items,v,{path:'sv:body:'+k})
 };
 const info=note('款式和颜色随角色卡保存。');
 const toggle=(k,t)=>'<label class="pv-check"><input type="checkbox" data-edit="sv:body:'+k+'"'+(b[k]?' checked':'')+'>'+t+'</label>';
 if(group==='肉感'){
  const entries=__CA_START__.looks.skin.styles;
  return title('皮肤细节')+styleGrid('skin','皮肤细节',entries,b.detailId,{action:'skin-detail'})+
   slider('sv:body:detailPower','肉感强度',b.detailPower,b.detailId!==0)+toggle('drawAddLine','显示身体线条')+
   toggle('drawBustShadow','上身阴影')+note('通过原始法线和细节遮罩改变皮肤明暗。素模模式只预览体型。')
 }
 if(group==='上半身')return toggle('drawBustShadow','上身阴影');
 if(group==='全身')return title('肤色')+ink('skinMainColor','皮肤底色')+ink('skinShadowColor','皮肤阴影')+
  (state.doc.light.style==='svs'&&b.skinHighlightColor?ink('skinHighlightColor','皮肤高光')+
    slider('sv:body:skinHighlightColorAlpha','高光强度',b.skinHighlightColorAlpha??1):'');
 if(group==='乳头')return kind('nipId')+ink('nipColor','底色')+ink('nipColor2','辅色')+slider('sv:body:nipGlossPower','光泽',b.nipGlossPower)+info;
 if(group==='阴毛')return kind('underhairId')+ink('underhairColor','毛发颜色')+info;
 return ''
}
