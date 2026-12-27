import {icon} from '../UI/Components/icons.mjs';

const music=typeof __CA_START__!=='undefined'&&__CA_START__?.music;
export const hasMusic=!!(music?.content||music?.url);

// One player per editor. Its state never enters the character or undo history.
export function createMusic(panel,onError){
 const key='charaAuto.music.v1',button=document.querySelector('#maker-bgm');
 if(!hasMusic){button.hidden=true;return {sync(){}}}
 const audio=new Audio(),voice=document.querySelector('#guide-audio');
 audio.loop=true;audio.preload='none';
 let volume=12,enabled=true,activation,previewing=false;
 try{
  const data=JSON.parse(localStorage.getItem(key));
  if(Number.isInteger(data?.volume)&&data.volume>=0&&data.volume<=100)volume=data.volume;
  enabled=data?.enabled!==false
 }catch{ /* Local files can have storage disabled. */ }
 audio.volume=volume/100;
 function remember(){
  try{localStorage.setItem(key,JSON.stringify({enabled,volume}))}catch{}
 }
 function sync(){
  const playing=!audio.paused,label=playing?'暂停背景音乐':'播放背景音乐';
  button.setAttribute('aria-label',label);button.setAttribute('aria-pressed',String(playing));
  button.title=label+' · SVS · 人物制作 · 在「预览设置 › 音乐」调节音量';
  button.innerHTML=icon(playing?'Pause':'Music2',16)+'<span>BGM</span>';
  const toggle=panel.querySelector('[data-music]');
  if(!toggle)return;
  toggle.innerHTML=icon(playing?'Pause':'Play',14)+(playing?'暂停':'播放');
  toggle.setAttribute('aria-pressed',String(playing));toggle.setAttribute('aria-label',label);
  syncVolume(panel.querySelector('[data-volume]'))
 }
 function syncVolume(slider){
  slider.value=volume;
  slider.style.setProperty('--at',volume+'%');
  slider.nextElementSibling.textContent=volume+'%'
 }
 function cancelUnlock(){activation?.abort();activation=null}
 function unlock(e){
  if(!e.isTrusted||document.hidden||e.target.closest?.('#maker-bgm,[data-music],[data-volume],[data-guide-voice],#guide-settings'))return;
  if(e.type==='pointerdown'&&e.pointerType!=='mouse')return;
  if(e.type==='keydown'&&(e.repeat||e.ctrlKey||e.altKey||e.metaKey||e.key==='Escape'))return;
  play()
 }
 function waitForGesture(){
  if(activation||!enabled)return;
  activation=new AbortController();
  for(const type of ['pointerdown','pointerup','click','keydown']){
   window.addEventListener(type,unlock,{capture:true,passive:true,signal:activation.signal})
  }
 }
 async function play(){
  if(!enabled||!audio.paused||!voice.paused)return;
  if(!audio.src)audio.src=music.url??'data:audio/mpeg;base64,'+music.content;
  try{
   const started=audio.play();sync();await started;cancelUnlock()
  }catch(error){
   if(error.name==='AbortError')return;
   audio.pause();sync();
   if(error.name==='NotAllowedError'){waitForGesture();return}
   cancelUnlock();
   onError('背景音乐未能播放，请点击 BGM 重试。')
  }
 }
 function toggle(){
  cancelUnlock();
  enabled=audio.paused;
  remember();
  if(!enabled){audio.pause();sync();return}
  voice.pause();play()
 }
 // Browser autoplay refusal and a manual voice preview are transient. Only
 // a deliberate change to the BGM controls updates the stored preference.
 globalThis.charaWelcome.ready.then(ok=>{
  if(!ok)return;
  voice.addEventListener('play',()=>{
   if(voice.paused)return;
   previewing=true;audio.pause();sync()
  });
  voice.addEventListener('pause',()=>{
   if(!previewing)return;
   previewing=false;play()
  });
  play()
 });
 button.onclick=toggle;
 panel.addEventListener('click',e=>{if(e.target.closest('[data-music]'))toggle()});
 panel.addEventListener('input',e=>{
  if(!e.target.matches('[data-volume]'))return;
  volume=e.target.valueAsNumber;audio.volume=volume/100;syncVolume(e.target)
 });
 panel.addEventListener('change',e=>{if(e.target.matches('[data-volume]'))remember()});
 sync();
 return {sync}
}
