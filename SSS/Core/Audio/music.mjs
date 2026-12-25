import {icon} from '../UI/Components/icons.mjs';

export const hasMusic=typeof __CA_START__!=='undefined'&&!!__CA_START__?.music?.content;

// One player per editor. Its state never enters the character or undo history.
export function createMusic(panel,onError){
 const key='charaAuto.music.v1',button=document.querySelector('#maker-bgm');
 if(!hasMusic){button.hidden=true;return {sync(){}}}
 const audio=new Audio();
 audio.loop=true;audio.preload='none';
 let volume=12,resume=false;
 try{
  const data=JSON.parse(localStorage.getItem(key));
  if(Number.isInteger(data?.volume)&&data.volume>=0&&data.volume<=100)volume=data.volume;
  resume=data?.enabled===true
 }catch{ /* Local files can have storage disabled. */ }
 audio.volume=volume/100;
 function remember(){
  try{localStorage.setItem(key,JSON.stringify({enabled:!audio.paused,volume}))}catch{}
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
 async function toggle(){
  document.removeEventListener('click',unlock,true);
  if(!audio.paused){audio.pause();sync();remember();return}
  if(!audio.src)audio.src='data:audio/mpeg;base64,'+__CA_START__.music.content;
  try{
   const started=audio.play();sync();await started;remember()
  }catch(error){
   if(error.name==='AbortError')return;
   audio.pause();sync();
   onError('背景音乐未能播放，请点击 BGM 重试。')
  }
 }
 // Restoring playback needs user activation, even on a local page.
 function unlock(e){
  if(!e.isTrusted||e.target.closest('#maker-bgm,[data-music],[data-volume],[data-guide-voice],#guide-settings'))return;
  toggle()
 }
 if(resume)document.addEventListener('click',unlock,true);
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
