import {esc} from '../Components/icons.mjs';
import {slider,action,styleGrid,color} from '../Components/fields.mjs';

export function hairColors(slot,current,part){
 const path=k=>'wear:'+slot+':'+k;
 const ink=(k,label)=>color(path(k),label,current[k]);
 const use=(k,label)=>'<label class="pv-check"><input type="checkbox" data-edit="'+path(k)+'"'+(current[k]?' checked':'')+'>'+label+'</label>';
 const tie=Object.entries(part.materials).some(([i,m])=>+i>1&&m.role!=='hair');
 return ink('outlineColor','描边颜色')+ink('shadowColor','阴影颜色')+
  use('useMesh','启用挑染')+ink('meshColor','挑染颜色')+use('useInner','启用内层颜色')+ink('innerColor','内层颜色')+
  (tie?ink('accessoryColor1','发饰颜色')+action('sync-hair','恢复发饰颜色',slot+':reset','wide'):'')+
  action('sync-hair','发色应用到眉毛与体毛',slot+':brow','wide')
}

export function hairGloss(state){
 return state.look&&__CA_START__.looks.gloss?
  '<details class="eye-preset"><summary>高光 · '+esc(__CA_START__.looks.gloss[state.look.hair.glossId]?.name??'未收录')+'</summary>'+
  styleGrid('gloss','发型高光',__CA_START__.looks.gloss.map(r=>({id:r.selection,name:r.name})),state.look.hair.glossId,{path:'sv:hair:glossId'})+
  slider('sv:hair:glossSize','高光大小',state.look.hair.glossSize)+
  action('copy-outfits','应用至全部搭配','hair','wide')+'</details>':'';
}
