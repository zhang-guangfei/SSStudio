import {ids,title,note,slider,color} from '../Components/fields.mjs';

export const bodyGroups=[
 ['全身','全身',['整体比例']],['快速操作','快速操作',[]],
 ['上半身','上半身',['上半身','胸部','柔软与重量','手臂与手']],['乳头','乳头',['胸部细节','局部尺寸']],
 ['下半身','下半身',['腰腹与臀部','腿部']],['阴毛','阴毛',[]],['肉感','肉感',[]],['变形','各种变形（身体）',[]]
];
export function bodyEditors(state,group){
 if(!state.look)return '';
 const b=state.look.body;
 const ink=(k,n)=>color('sv:body:'+k,n,b[k]);
 const kind=k=>{
  const choices=__CA_START__.looks.bodyLayers?.[k]??{},v=b[k];
  return '<label class="swatch row">款式<i class="grow"></i><select data-edit="sv:body:'+k+'">'+
   (choices[v]?'':'<option selected value="'+v+'">未收录 · '+v+'</option>')+
   Object.entries(choices).map(([id,layer])=>'<option value="'+id+'"'+(+id===v?' selected':'')+'>'+
    (layer.pixels?'款式 '+ids(k==='nipId'?+id:+id-1):'无')+'</option>').join('')+'</select></label>'
 };
 const info=note('在 SVS 模式下隐藏服装可查看局部材质。款式和颜色随角色卡保存。');
 const toggle=(k,t)=>'<label class="pv-check"><input type="checkbox" data-edit="sv:body:'+k+'"'+(b[k]?' checked':'')+'>'+t+'</label>';
 if(group==='肉感'){
  const entries=__CA_START__.looks.skin.styles;
  return title('皮肤细节')+'<div class="subtabs">'+entries.map(s=>'<button class="flat" data-act="skin-detail" data-ref="'+s.id+'" aria-pressed="'+(s.id===b.detailId)+'">'+s.name+'</button>').join('')+'</div>'+
   slider('sv:body:detailPower','肉感强度',b.detailPower,b.detailId!==0)+toggle('drawAddLine','显示身体线条')+
   toggle('drawBustShadow','上身阴影')+note('通过原始法线和细节遮罩改变皮肤明暗。素模模式只预览体型。')
 }
 if(group==='上半身')return toggle('drawBustShadow','上身阴影');
 if(group==='全身')return title('肤色')+ink('skinMainColor','皮肤底色')+
  (state.doc.light.style==='svs'&&b.skinHighlightColor?ink('skinHighlightColor','皮肤高光')+
    slider('sv:body:skinHighlightColorAlpha','高光强度',b.skinHighlightColorAlpha??1):'');
 if(group==='乳头')return kind('nipId')+ink('nipColor','底色')+ink('nipColor2','辅色')+slider('sv:body:nipGlossPower','光泽',b.nipGlossPower)+info;
 if(group==='阴毛')return kind('underhairId')+ink('underhairColor','毛发颜色')+info;
 return ''
}
