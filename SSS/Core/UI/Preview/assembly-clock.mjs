import {trackChoices} from './performance-options.mjs';
import {esc,icon} from '../Components/icons.mjs';

// The stage is the only clock. Embedded GLB clips use its AnimationMixer.
// The editor motion layer otherwise owns the timeline and fixed cloth ticks.
export function assemblyClock(stage,state,render){
 const bar=document.querySelector('#ca-clock'),toggle=document.querySelector('#ca-playback');
 const assembly=stage.assembly;
 let pausedMixer,seek,play,output;
 const embedded=()=>{
  const {playing}=assembly;
  return playing&&assembly.units.get(playing.slot)?.source.clips[playing.index]
 };
 const getPeriod=()=>embedded()?.duration??stage.period;
 const getTime=()=>assembly.mixer?assembly.mixer.time%(getPeriod()||1):stage.timeline;
 const isPaused=()=>assembly.mixer?assembly.mixer===pausedMixer:stage.paused;
 const option=(id,name)=>'<option value="'+esc(id)+'">'+esc(name)+'</option>';
 const choices=option('','静止姿态')+trackChoices(option);
 function expand(show){
  bar.hidden=!show;
  toggle.setAttribute('aria-expanded',String(show));
  toggle.title=show?'收起播放控制':'展开播放控制';
  if(show)sync()
 }
 toggle.onclick=()=>expand(bar.hidden);
 function sync(){
  const clip=embedded();
  if(assembly.mixer!==pausedMixer)pausedMixer=null;
  if(bar.hidden)return;
  const selector=clip?'<button class="small" data-ca-stop title="停止内嵌动作"><span class="truncate">'+esc(clip.name||'模型内嵌动作')+'</span>'+icon('CircleStop',16)+'</button>':
   state.look?'<select aria-label="装配动作" data-edit="track:id">'+choices+'</select>':
   '<button class="small" data-act="tab" data-ref="motion">内嵌动作</button>';
  bar.innerHTML=selector+
   '<button class="plain small" data-ca-player="toggle"></button>'+
   '<button class="plain small" data-ca-player="step" title="向前 1/60 秒">'+icon('ArrowRight',15)+'单帧</button>'+
   '<input aria-label="装配动作时间" type="range" min="0" max="1" value="0" step=".0001">'+
   '<output class="ca-time"></output>';
  const select=bar.querySelector('select');
  if(select)select.value=state.doc.clip||state.doc.motion?.id||'';
  play=bar.querySelector('[data-ca-player=toggle]');seek=bar.querySelector('input');output=bar.querySelector('output');
  play.disabled=seek.disabled=!getPeriod();
  bar.querySelector('[data-ca-player=step]').disabled=!getPeriod()&&!assembly.cloth;
  tick()
 }
 function tick(){
  if(!seek||bar.hidden)return;
  const time=getTime(),period=getPeriod(),paused=isPaused()||!period;
  const label=paused?'播放':'暂停';
  if(play.title!==label){
   play.innerHTML=icon(paused?'Play':'Pause',14)+label;play.title=label
  }
  if(document.activeElement!==seek||!seek.matches(':active')){
   seek.value=period?time/period:0;seek.style.setProperty('--at',100*seek.value+'%')
  }
  const value=time.toFixed(2)+' s';
  if(output.textContent!==value)output.textContent=value
 }
 function move(value,step=false){
  if(assembly.mixer){
   pausedMixer=assembly.mixer;assembly.animate(value-assembly.mixer.time)
  }else if(!step)stage.seek(value);
  else{
   stage.paused=true;
   stage.timeline=stage.period?value%stage.period:value;
   assembly.sample(stage.timeline,!!stage.period);
   stage.onTime?.(stage.timeline,stage.period)
  }
  stage.invalidate();tick()
 }
 bar.addEventListener('input',e=>{
  if(e.target!==seek)return;
  seek.style.setProperty('--at',100*seek.value+'%');move(seek.valueAsNumber*getPeriod())
 });
 bar.addEventListener('click',e=>{
  const button=e.target.closest('button');
  if(!button||button.disabled)return;
  if(button.hasAttribute('data-ca-stop')){
   stage.stop();render();return
  }
  if(button.dataset.caPlayer==='step')move((assembly.mixer?.time??stage.timeline)+1/60,true);
  if(button.dataset.caPlayer==='toggle'){
   if(assembly.mixer){
    pausedMixer=isPaused()?null:assembly.mixer;
    stage.frameTime=performance.now();stage.invalidate()
   }else stage.togglePlay();
   tick()
  }
 });
 return {sync,tick,get paused(){return !!assembly.mixer&&assembly.mixer===pausedMixer},
  close(){expand(false);pausedMixer=null;seek=play=output=null;bar.replaceChildren()}}
}
