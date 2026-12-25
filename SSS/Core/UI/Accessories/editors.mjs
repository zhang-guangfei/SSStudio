import {accessoryParents} from '../../IO/Cards/Codec/sv.mjs';
import {esc} from '../Components/icons.mjs';
import {title} from '../Components/fields.mjs';

export function accessoryControls(slot,s){
 const key='attachment:'+slot+':';
 return title('挂点与变换')+'<select class="wide" aria-label="饰物挂点" data-edit="'+key+'parentKeyType">'+
  accessoryParents.map((n,i)=>'<option value="'+i+'"'+(i===s.parentKeyType?' selected':'')+'>'+i+' · '+(i===0?'默认':esc(n.replace('a_n_','')))+'</option>').join('')+'</select>'+
  ['position','rotation','scale'].map((group,i)=>'<div class="pv-axes"><b>'+['位移 · cm','旋转 · °','缩放'][i]+'</b>'+
   ['X','Y','Z'].map(a=>'<label>'+a+'<input data-edit="'+key+group+a+'" type="number" step="'+[.1,1,.01][i]+'" min="'+(i===2?.001:-10000)+'" max="10000" value="'+Number((s[group+a]??(i===2?1:0)).toFixed(5))+'"></label>').join('')+'</div>').join('')
}
