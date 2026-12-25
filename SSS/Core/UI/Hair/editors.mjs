import {esc} from '../Components/icons.mjs';
import {slider,action} from '../Components/fields.mjs';

export function hairGloss(state){
 return state.look&&__CA_START__.looks.gloss?
  '<details class="eye-preset"><summary>高光 · '+esc(__CA_START__.looks.gloss[state.look.hair.glossId]?.name??'未收录')+'</summary>'+
  '<select class="wide" aria-label="发型高光" data-edit="sv:hair:glossId">'+__CA_START__.looks.gloss.map(r=>'<option value="'+r.selection+'"'+(r.selection===state.look.hair.glossId?' selected':'')+'>'+esc(r.name)+'</option>').join('')+'</select>'+
  slider('sv:hair:glossSize','高光大小',state.look.hair.glossSize)+
  action('copy-outfits','应用至全部搭配','hair','wide')+'</details>':'';
}
