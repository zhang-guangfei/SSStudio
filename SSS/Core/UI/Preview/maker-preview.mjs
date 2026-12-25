import {createMusic,hasMusic} from '../../Audio/music.mjs';
import {icon,esc} from '../Components/icons.mjs';
import {slotName,standardLight,svsDefaults,lightLimits} from '../../Shared/document.mjs';
import {clothesSlots} from '../../Engine/Clothes/wardrobe.mjs';
import {facialGroups,faceDefaults} from '../../Engine/Expression/face-pose.mjs';
import {motions,poseControls,posePresets} from '../../Engine/Motion/motion-data.mjs';
import {svsPoses} from '../../Engine/Motion/svs-poses.mjs';
import {shadowNames} from '../../Renderer/Materials/display.mjs';

import {coordinates} from '../Clothes/coordinates.mjs';
export {coordinates,coordinateNames} from '../Clothes/coordinates.mjs';
const tabs=[['face','表情','ScanFace'],['motion','动作','CirclePlay'],['clothes','服装','Shirt'],['light','打光','SunMedium'],...(hasMusic||globalThis.charaWelcome?.available?[['music','音乐','Music2']]:[]),['display','显示','Monitor'],['theme','主题','Palette']];
const header=t=>'<h4>'+t+'</h4>';
const btn=(a,label,ref='')=>'<button class="flat" data-act="'+a+'" data-ref="'+ref+'">'+label+'</button>';
const option=(k,t,v)=>'<option value="'+esc(k)+'"'+(String(v)===String(k)?' selected':'')+'>'+esc(t)+'</option>';
const select=(k,t,arr,v)=>'<label class="pv-option">'+t+'<select data-edit="'+k+'" aria-label="'+t+'">'+arr.map(([id,name])=>option(id,name,v)).join('')+'</select></label>';
const check=(k,t,v)=>'<label class="pv-check"><input type="checkbox" data-edit="'+k+'"'+(v?' checked':'')+'>'+t+'</label>';
const color=(k,t,v)=>'<label class="pv-option">'+t+'<input aria-label="'+t+'" type="color" data-edit="'+k+'" value="'+esc(v)+'"><code>'+esc(v)+'</code></label>';
export const isLightAngle=key=>key==='light:azimuth'||key==='light:elevation';
// Keep calibration and pointer precision in the input. Round only its readout.
export const previewValue=(key,v)=>isLightAngle(key)
 ?(Math.abs(v)<.05?0:v).toFixed(1)+'°':String(Number(v.toFixed(3)));
const range=(k,t,v,limits=[0,1,.01])=>{
 const [min,max,step]=limits;
 return '<label class="pv-range"><span>'+t+'</span><input type="range" data-edit="'+k+'" aria-label="'+t+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+v+'" style="--at:'+100*(v-min)/(max-min)+'%"><output>'+previewValue(k,v)+'</output></label>'
};
const controls=(t,doc,stage,state)=>{
 const {motion={},pose={}}=doc,light={...standardLight,...svsDefaults,...doc.light};
 const illumination=(k,n)=>{
  const [lo,hi,step]=lightLimits[k];
  // The fitted direction cannot be represented by an integer angle slider.
  const key='light:'+k,exact=light.style==='svs'&&isLightAngle(key);
  return range(key,n,light[k],[lo,hi,exact?'any':step])
 };
 if(t==='display')return header('显示方式')+
  select('shadow:mode','阴影的表现',Object.entries(shadowNames),light.shadowMode)+
  illumination('stylize','阴影浓度')+illumination('outline','轮廓线宽度')+
  color('light:shade','阴影颜色',light.shade)+
  (light.style==='svs'?header('SVS 渲染')+
   select('light:svsSamples','抗锯齿上限',[[1,'关闭'],[2,'2× MSAA'],[4,'4× MSAA'],[8,'8× MSAA']],light.svsSamples)+
   '<p class="svs-status" data-svs-info aria-live="polite">'+esc(stage.svs?.status??'')+'</p>'+
   range('light:svsWet','湿润度',light.svsWet)+
   range('light:svsSweat','汗珠强度',light.svsSweat)+
   check('light:svsPost','Beautify 后处理',light.svsPost)+
   (light.svsPost?range('light:svsBloom','泛光强度',light.svsBloom,[0,3,.05])+range('light:svsSharpen','锐化强度',light.svsSharpen):''):'')+
  btn('reset-display','恢复预设显示');
 if(t==='light'){
  const reset=btn('reset-light','恢复预设打光');
  return header('光源设置')+color('light:keyColor','主光颜色',light.keyColor)+
   [['azimuth','水平角度'],['elevation','垂直角度'],['key','主光强度'],['environment','环境光'],['fill','补光'],['rim','轮廓光'],['exposure','曝光']].map(([k,n])=>illumination(k,n)).join('')+
   reset
 }
 if(t==='music')return (hasMusic?header('背景音乐')+
   '<div class="pv-music row"><b>SVS · 人物制作</b><button data-music></button></div>'+
   '<label class="pv-range"><span>音量</span><input data-volume type="range" min="0" max="100" aria-label="背景音乐音量"><output></output></label>':'')+
   (globalThis.charaWelcome?.available?'<div id="guide-settings">'+header('欢迎语')+
    '<div class="pv-music row"><label class="pv-check"><input type="checkbox" data-guide-auto>启动时播放</label><button data-guide-voice></button></div></div>':'');
 if(t==='clothes'){
  const part=k=>doc.parts.find(p=>p.slot===k);
  return coordinates(state.look)+header('显示衣物')+'<div class="pv-visibility">'+clothesSlots.map(k=>'<button data-act="visible" data-ref="'+k+'"'+(!part(k)?' disabled':'')+' aria-pressed="'+!!part(k)?.visible+'">'+icon(part(k)?.visible?'Eye':'EyeOff',15)+slotName(k)+'</button>').join('')+'</div>'+
   '<div class="pv-pair">'+btn('wear-state','全部显示','all')+btn('wear-state','隐藏外衣','outer')+'</div>'+
   btn('wear-state','切换饰物显隐','items')+header('复制到其他两套')+
   '<div class="pv-pair">'+btn('copy-outfits','服装','clothes')+btn('copy-outfits','饰物','accessories')+'</div>'
 }
 if(t==='face'){
  const f={...faceDefaults,...doc.facials};
  const face=k=>select('facials:'+k,({brow:'眉',eyes:'眼',mouth:'口'})[k],facialGroups[k].map((v,i)=>[i,i+' · '+v]),f[k]);
  return header('切换表情')+face('brow')+face('eyes')+
   (stage.assembly?.units.get('head')?.gagActive?
    '<p>夸张眼型固定为「&gt; &lt;」，切回普通眼型后恢复睁眼幅度和眨眼设置。</p>':
    range('facials:eyeOpen','睁眼幅度',f.eyeOpen)+check('motion:noBlink','不眨眼',motion.noBlink??!motion.id))+
   face('mouth')+range('facials:mouthOpen','张口幅度',f.mouthOpen)+
   (doc.facials?btn('reset-facial','返回表情预设'):'<p>当前使用面部表情预设。调整任一通道后独立控制眉、眼、口。</p>')
 }
 const track=doc.clip||motion.id||'';
 return header('播放动作')+'<select class="wide" aria-label="播放动作" data-edit="track:id">'+option('','静止',track)+
  '<optgroup label="SVS · 站姿">'+svsPoses.map(c=>option(c.id,c.sourceId+' · '+c.name,track)).join('')+'</optgroup>'+
  '<optgroup label="循环动作">'+motions.map(c=>option(c.id,c.name,track)).join('')+'</optgroup></select>'+
  '<div class="pv-scrub"><button class="plain" data-player="toggle" aria-label="'+(stage.paused?'播放':'暂停')+'"'+(!stage.period?' disabled':'')+'>'+icon(stage.paused?'Play':'Pause',15)+'</button>'+
  '<input aria-label="动作时间" type="range" data-seek min="0" max="1" step=".001"'+(!stage.period?' disabled':'')+'><output data-current></output></div>'+
  range('motion:speed','播放速度',motion.speed??1,[.25,2,.05])+range('motion:strength','动作幅度',motion.strength??1)+
  check('motion:physics','发束惯性与肩部约束',motion.physics??true)+
  check('motion:clearance','原版动作服装避让',motion.clearance??true)+header('调节姿势')+
  '<div class="pv-poses">'+posePresets.map(p=>btn('set-pose',p.name,p.id)).join('')+'</div>'+
  poseControls.map(({key,name,min,max,step})=>range('pose:'+key,name,pose[key]??0,[min,max,step])).join('')
};
export function createPreviewPanel(stage,state,themes){
 const el=document.querySelector('#pv-panel'),open=document.querySelector('#pv-open');
 const music=createMusic(el,err=>stage.onError(err));
 let tab='face';
 function restoreFocus(){open.focus({preventScroll:true})}
 function tick(t,d){
  const slider=el.querySelector('[data-seek]');
  if(!slider||el.hidden)return;
  slider.value=d?t/d:0;slider.style.setProperty('--at',100*slider.value+'%');
  el.querySelector('[data-current]').textContent=t.toFixed(2)+'s';
 }
 stage.onTime=tick;
 function render(reset=false){
  open.setAttribute('aria-expanded',String(!el.hidden));
  if(el.hidden)return;
  const scroll=reset?0:el.querySelector('.pv-content')?.scrollTop??0;
  el.innerHTML='<div class="row pv-heading"><b>预览设置</b><i class="grow"></i><button class="plain small" data-pv-close aria-label="关闭预览设置">'+icon('X',17)+'</button></div>'+
   '<div class="pv-tabs">'+tabs.map(([id,name,symbol])=>'<button class="plain" data-pv-tab="'+id+'" aria-pressed="'+(id===tab)+'">'+icon(symbol,17)+name+'</button>').join('')+
   '</div>';
  if(tab==='theme'){themes.mount(el,reset);return}
  el.insertAdjacentHTML('beforeend','<div class="pv-content">'+controls(tab,state.doc,stage,state)+'</div>');
  if(tab==='music'){music.sync();globalThis.charaWelcome?.sync()}
  el.querySelector('.pv-content').scrollTop=scroll;tick(stage.timeline,stage.period)
 }
 open.onclick=()=>{
  el.hidden=!el.hidden;render(true);
  if(!el.hidden)el.querySelector('[data-pv-tab][aria-pressed=true]')?.focus()
 };
 el.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.pvTab){tab=b.dataset.pvTab;render(true);el.querySelector('[data-pv-tab][aria-pressed=true]').focus({preventScroll:true})}
  if(b.hasAttribute('data-pv-close')){el.hidden=true;render();restoreFocus()}
  if(b.dataset.player){stage.togglePlay();render()}
 });
 el.addEventListener('input',e=>{
  const box=e.target;
  if(box.hasAttribute('data-seek')){
   stage.seek(box.valueAsNumber*stage.period);
   const play=el.querySelector('[data-player]');play.innerHTML=icon('Play',15);play.setAttribute('aria-label','播放')
  }
 });
 return {render,restoreFocus}
}
