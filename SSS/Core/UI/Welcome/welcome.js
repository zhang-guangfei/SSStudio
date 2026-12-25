// Runs before the model bundle. Keep the player outside both the inert editor
// and the movable welcome screen so handing off the viewport never cuts a line.
globalThis.charaWelcome=(()=>{
 const $=s=>document.querySelector(s);
 const guide=$('#guide'),audio=$('#guide-audio'),retry=$('#guide-retry');
 const key='charaAuto.welcome.auto';
 let enabled=true,available=!!audio.dataset.src,finished=false,timer,activation;
 try{enabled=localStorage.getItem(key)!=='off'}catch{}
 const stage=text=>$('#guide-status').textContent=text;
 function sync(){
  const playing=!audio.paused&&!audio.ended;
  const label=playing?'暂停欢迎语':audio.ended?'重播欢迎语':audio.currentTime?'继续播放':'播放欢迎语';
  for(const button of document.querySelectorAll('[data-guide-voice]')){
   if(button.id!=='guide-replay')button.hidden=!available;
   (button.querySelector('span')||button).textContent=label;
   button.setAttribute('aria-pressed',String(playing))
  }
  const auto=$('[data-guide-auto]');
  if(auto)auto.checked=enabled;
  const shortcut=$('#guide-replay');
  if(shortcut&&(!available||audio.ended||!enabled&&!playing))shortcut.hidden=true;
  if(!available){
   const settings=$('#guide-settings');
   if(settings)settings.hidden=true
  }
 }
 function offerReplay(){
  const shortcut=$('#guide-replay');
  if(!finished||!available||!$('#maker-missing').hidden||(!activation&&audio.paused))return;
  shortcut.hidden=false;
  clearTimeout(timer);
  timer=setTimeout(()=>shortcut.hidden=true,7000)
 }
 function cancelAuto(){
  audio.autoplay=false;
  activation?.abort();activation=null;
  document.removeEventListener('visibilitychange',startAuto)
 }
 function unavailable(){
  cancelAuto();available=false;audio.pause();sync()
 }
 // A browser can require user activation for audible media. Use the first
 // ordinary gesture synchronously, without consuming it or requiring a CTA.
 function unlock(e){
  if(!e.isTrusted||document.hidden||e.target.closest?.('[data-guide-voice],#guide-settings'))return;
  if(e.type==='pointerdown'&&e.pointerType!=='mouse')return;
  if(e.type==='keydown'&&(e.repeat||e.ctrlKey||e.altKey||e.metaKey||e.key==='Escape'))return;
  if(enabled&&audio.paused&&!audio.ended)play()
 }
 function waitForGesture(){
  if(activation||!enabled||!available||!audio.paused||audio.ended)return;
  activation=new AbortController();
  for(const type of ['pointerdown','pointerup','click','keydown']){
   window.addEventListener(type,unlock,{capture:true,passive:true,signal:activation.signal})
  }
  offerReplay()
 }
 async function play(){
  if(!available)return;
  try{await audio.play()}
  catch(error){
   if(error.name==='NotAllowedError')waitForGesture();
   else if(error.name!=='AbortError')unavailable()
  }
  sync()
 }
 function startAuto(){
  if(!enabled||!available||document.hidden)return;
  document.removeEventListener('visibilitychange',startAuto);
  audio.autoplay=true;
  play()
 }
 document.addEventListener('click',e=>{
  const button=e.target.closest('[data-guide-voice]');
  if(!button)return;
  if(button.id==='guide-replay')offerReplay();
  cancelAuto();
  if(audio.paused)play();
  else audio.pause()
 });
 document.addEventListener('change',e=>{
  if(!e.target.matches('[data-guide-auto]'))return;
  enabled=e.target.checked;
  try{localStorage.setItem(key,enabled?'on':'off')}catch{}
  if(!enabled){cancelAuto();audio.pause();sync()}
 });
 audio.addEventListener('error',unavailable);
 audio.addEventListener('play',cancelAuto);
 for(const event of ['play','pause','ended'])audio.addEventListener(event,sync);
 if(available){
  audio.src=audio.dataset.src;
  delete audio.dataset.src;
  if(enabled){
   if(document.hidden)document.addEventListener('visibilitychange',startAuto);
   else startAuto()
  }
 }
 sync();

 // A missing development bundle must not leave the page loading forever.
 function failed(e){
  if(finished||(e.target!==window&&e.target.tagName!=='SCRIPT'))return;
  stage('启动未完成，请检查开发服务后重试');
  guide.classList.add('guide-failed');retry.hidden=false
 }
 window.addEventListener('error',failed,true);
 retry.onclick=()=>location.reload();
 return {stage,sync,get available(){return available},finish(){
  finished=true;
  window.removeEventListener('error',failed,true);
  $('#maker-missing').append(guide);
  sync();
  if(document.body.dataset.ready==='yes')offerReplay();
  else{cancelAuto();audio.pause()}
 }}
})();
