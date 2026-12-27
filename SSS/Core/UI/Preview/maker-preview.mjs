import {createMusic,hasMusic} from '../../Audio/music.mjs';
import {icon,esc} from '../Components/icons.mjs';
import {slotName,standardLight,svsDefaults,lightLimits} from '../../Shared/document.mjs';
import {clothesSlots} from '../../Engine/Clothes/wardrobe.mjs';
import {fixedFacial,faceDefaults} from '../../Engine/Expression/face-pose.mjs';
import {poseControls,posePresets,lookDefaults,lookOptions} from '../../Engine/Motion/motion-data.mjs';
import {expressionOptions,facialChoices,trackChoices} from './performance-options.mjs';
import idle from '../../../DefaultData/Motion/idle.json' with {type:'json'};
import {shadowNames} from '../../Renderer/Materials/display.mjs';

import {coordinates} from '../Clothes/coordinates.mjs';
export {coordinates,coordinateNames} from '../Clothes/coordinates.mjs';
const tabs=[['face','表情','ScanFace'],['motion','动作','CirclePlay'],['clothes','服装','Shirt'],['light','打光','SunMedium'],...(hasMusic||globalThis.charaWelcome?.available?[['music','音乐','Music2']]:[]),['display','显示','Monitor'],['theme','主题','Palette']];
const header=t=>'<h4>'+t+'</h4>';
const btn=(a,label,ref='')=>'<button class="flat" data-act="'+a+'" data-ref="'+ref+'">'+label+'</button>';
const option=(k,t,v)=>'<option value="'+esc(k)+'"'+(String(v)===String(k)?' selected':'')+'>'+esc(t)+'</option>';
const select=(k,t,arr,v)=>'<label class="pv-option">'+t+'<select data-edit="'+k+'" aria-label="'+t+'">'+arr.map(([id,name])=>option(id,name,v)).join('')+'</select></label>';
function direction(doc,key,title){
 const current=doc.look?.[key]??lookDefaults[key];
 return '<div class="pv-direction" role="group" aria-label="'+title+'"><span>'+title+'</span>'+
  lookOptions[key].map(([value,label])=>'<button type="button" data-act="look" data-edit-look="'+key+
   '" data-value="'+value+'" aria-pressed="'+(value===current)+'">'+label+'</button>').join('')+'</div>'
}
function picker(key,label,noun,options){
 const step=(delta,title,arrow)=>'<button type="button" class="plain small" data-pv-step="'+delta+
  '" title="'+title+noun+'" aria-label="'+title+noun+'">'+icon(arrow,16)+'</button>';
 return '<div class="pv-picker">'+(label?'<span>'+label+'</span>':'')+step(-1,'上一个','ChevronLeft')+
  '<select aria-label="'+(label||'播放动作')+'" data-edit="'+key+'">'+options+'</select>'+step(1,'下一个','ChevronRight')+'</div>'
}
const check=(k,t,v)=>'<label class="pv-check"><input type="checkbox" data-edit="'+k+'"'+(v?' checked':'')+'>'+t+'</label>';
const color=(k,t,v)=>'<label class="pv-option">'+t+'<input aria-label="'+t+'" type="color" data-edit="'+k+'" value="'+esc(v)+'"><code>'+esc(v)+'</code></label>';
export const isLightAngle=key=>key==='light:azimuth'||key==='light:elevation';
// `custom` remains a valid serialized value for old projects and imported
// materials. It is an implementation escape hatch, rather than an SVS
// preset, so it is deliberately absent from the normal SVS selector. Keep a
// deterministic visible preset for legacy values instead of letting the
// browser silently select the first option while the document stays custom.
const shadowOptions=(style)=>Object.entries(shadowNames).filter(([id])=>style!=='svs'||id!=='custom');
const shadowDisplay=(style,mode)=>style==='svs'&&mode==='custom'?'blur':mode;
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
  select('shadow:mode','阴影的表现',shadowOptions(light.style),shadowDisplay(light.style,light.shadowMode))+
  illumination('stylize','阴影浓度')+illumination('outline','轮廓线宽度')+
  color('light:shade','阴影颜色',light.shade)+
  (light.style==='svs'?header('SVS 渲染')+
   select('light:svsSamples','抗锯齿上限',[[1,'关闭'],[2,'2× MSAA'],[4,'4× MSAA'],[8,'8× MSAA']],light.svsSamples)+
   '<p class="svs-status" data-svs-info aria-live="polite">'+esc(stage.svs?.status??'')+'</p>'+
   range('light:svsWet','湿润度',light.svsWet)+
   range('light:svsSweat','汗珠强度',light.svsSweat)+
   check('light:svsPost','Beautify 后处理',light.svsPost)+
   (light.svsPost?range('light:svsBloom','泛光强度',light.svsBloom,[0,3,.05])+range('light:svsSharpen','锐化强度',light.svsSharpen):''):'')+
  btn('reset-display','恢复预设显示')+
  header('视角操作')+'<label class="pv-check"><input type="checkbox" id="maker-right"'+(stage.rightZoom?' checked':'')+'>右键拖动缩放</label>';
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
  const face=(k,label)=>picker('facials:'+k,label,label+'型',facialChoices[k].map(([v,n])=>option(v,n,f[k])).join(''));
  const preset=doc.expression?.id??'';
  const presets=doc.expressions?.length?header('组合表情')+
   '<label class="pv-option">预设<select aria-label="组合表情" data-edit="expression:id">'+
   expressionOptions(doc)+'</select></label>'+
   (!doc.facials&&preset?range('expression:weight','混合强度',doc.expression.weight):''):'';
  return presets+header('单独调整')+face('brow','眉')+face('eyes','眼')+
   (fixedFacial('eyes',f.eyes)?
    '<p>此眼型固定显示，切回普通眼型后恢复睁眼幅度和眨眼设置。</p>':
    range('facials:eyeOpen','睁眼幅度',f.eyeOpen)+check('motion:noBlink','不眨眼',motion.noBlink??!motion.id))+
   face('mouth','口')+(fixedFacial('mouth',f.mouth)?'':range('facials:mouthOpen','张口幅度',f.mouthOpen))+
   (doc.facials?btn('reset-facial',presets?'返回表情预设':'恢复自然表情'):'')
 }
 const track=doc.clip||motion.id||'';
 return header('播放动作')+picker('track:id','','动作',option('','静止',track)+trackChoices(option,track))+
  '<div class="pv-scrub"><button class="plain" data-player="toggle" aria-label="'+(stage.paused?'播放':'暂停')+'"'+(!stage.period?' disabled':'')+'>'+icon(stage.paused?'Play':'Pause',15)+'</button>'+
  '<input aria-label="动作时间" type="range" data-seek min="0" max="1" step=".001"'+(!stage.period?' disabled':'')+'><output data-current></output></div>'+
  (state.look?direction(doc,'eyes','视线方向')+direction(doc,'head','头部方向'):'')+
  range('motion:speed','播放速度',motion.speed??(track?1:idle.speed),[.25,2,.05])+range('motion:strength','动作幅度',motion.strength??1)+
  check('motion:physics','身体、发束与服装物理',motion.physics??true)+
  check('motion:clearance','原版动作服装避让',motion.clearance??true)+
  '<details class="pv-posture"><summary>调节姿势</summary>'+
  '<div class="pv-poses">'+posePresets.map(p=>btn('set-pose',p.name,p.id)).join('')+'</div>'+
  poseControls.map(({key,name,min,max,step})=>range('pose:'+key,name,pose[key]??0,[min,max,step])).join('')+'</details>'
};
export function createPreviewPanel(stage,state,themes){
 const el=document.querySelector('#pv-panel'),open=document.querySelector('#pv-open');
 const music=createMusic(el,err=>stage.onError(err));
 let tab='face',postureOpen=false;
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
  // Preserve the disclosure across edits without storing it in the character.
  postureOpen=el.querySelector('.pv-posture')?.open??postureOpen;
  el.innerHTML='<div class="row pv-heading"><b>预览设置</b><i class="grow"></i><button class="plain small" data-pv-close aria-label="关闭预览设置">'+icon('X',17)+'</button></div>'+
   '<div class="pv-tabs">'+tabs.map(([id,name,symbol])=>'<button class="plain" data-pv-tab="'+id+'" aria-pressed="'+(id===tab)+'">'+icon(symbol,17)+name+'</button>').join('')+
   '</div>';
  if(tab==='theme'){themes.mount(el,reset);return}
  el.insertAdjacentHTML('beforeend','<div class="pv-content">'+controls(tab,state.doc,stage,state)+'</div>');
  if(tab==='motion'&&postureOpen)el.querySelector('.pv-posture').open=true;
  if(tab==='music'){music.sync();globalThis.charaWelcome?.sync()}
  el.querySelector('.pv-content').scrollTop=scroll;tick(stage.timeline,stage.period)
 }
 function show(id){
  tab=id;el.hidden=false;render(true);
  el.querySelector('[data-pv-tab][aria-pressed=true]')?.focus({preventScroll:true})
 }
 open.onclick=()=>{
  if(el.hidden)show(tab);
  else{el.hidden=true;render()}
 };
 el.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.pvStep){
   const box=b.closest('.pv-picker').querySelector('select'),count=box.options.length;
   box.selectedIndex=(box.selectedIndex+Number(b.dataset.pvStep)+count)%count;
   box.dispatchEvent(new Event('change',{bubbles:true}));
   el.querySelector('[data-edit="'+box.dataset.edit+'"]')?.closest('.pv-picker')
    ?.querySelector('[data-pv-step="'+b.dataset.pvStep+'"]')?.focus({preventScroll:true});
   return
  }
  if(b.dataset.pvTab)show(b.dataset.pvTab);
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
 return {render,restoreFocus,show}
}
