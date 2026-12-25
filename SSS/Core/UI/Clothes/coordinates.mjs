import {icon,esc} from '../Components/icons.mjs';
import outfits from '../../../DefaultData/Coordinate/outfits.json' with {type:'json'};

export const coordinateNames=outfits.map(o=>o.name);
export const coordinates=look=>!look?'':'<div class="outfits">'+coordinateNames.map((v,i)=>
 '<button data-coordinate="'+i+'" aria-pressed="'+(i===look.coordinate)+'">'+icon(outfits[i].icon,16)+esc(v)+'</button>').join('')+'</div>';
