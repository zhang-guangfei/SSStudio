import {facialGroups,facialSourceIds} from '../../Engine/Expression/face-pose.mjs';
import {svsPoses} from '../../Engine/Motion/clip-list.mjs';
import {motions} from '../../Engine/Motion/motion-data.mjs';
import {esc} from '../Components/icons.mjs';

// Present the source order, but never write the list position to a card.
export const facialChoices=Object.fromEntries(Object.entries(facialGroups).map(([key,names])=>{
 const ids=facialSourceIds[key];
 return [key,names.map((name,value)=>[value,ids[value]+' · '+name]).sort(([a],[b])=>ids[a]-ids[b])]
}));

export function trackChoices(option,current){
 return '<optgroup label="SVS · 角色制作（'+svsPoses.length+'）">'+
  svsPoses.map(c=>option(c.id,c.sourceId+' · '+c.name,current)).join('')+
  '</optgroup><optgroup label="循环动作">'+motions.map(c=>option(c.id,c.name,current)).join('')+'</optgroup>'
}

export function expressionOptions(doc){
 const selected=doc.facials?null:doc.expression?.id??'';
 const item=(id,name)=>'<option value="'+esc(id)+'"'+(id===selected?' selected':'')+'>'+esc(name)+'</option>';
 return (doc.facials?'<option selected disabled>自定义眉眼口</option>':'')+
  item('','中性')+doc.expressions.map(e=>item(e.id,e.name)).join('')
}
