// Runs before the model bundle. The loading screen owns automatic speech.
// Resolve ready only after stopping it, so BGM cannot overlap the greeting.
globalThis.charaWelcome=(()=>{
 const $=s=>document.querySelector(s);
 const guide=$('#guide'),audio=$('#guide-audio'),retry=$('#guide-retry');
 const key='charaAuto.welcome.auto';
 let enabled=true,available=!!audio.getAttribute('src')&&!audio.error,finished=false,activation,resolveReady,playToken=0,manualPreview=false;
 const ready=new Promise(resolve=>resolveReady=resolve);
 try{enabled=localStorage.getItem(key)!=='off'}catch{}
 const stage=text=>$('#guide-status').textContent=text;
 function sync(){
  const playing=!audio.paused&&!audio.ended;
  const label=playing?'暂停欢迎语':audio.ended?'重播欢迎语':audio.currentTime?'继续播放':'播放欢迎语';
  for(const button of document.querySelectorAll('[data-guide-voice]')){
   button.hidden=!available;
   (button.querySelector('span')||button).textContent=label;
   button.setAttribute('aria-pressed',String(playing))
  }
  const auto=$('[data-guide-auto]');
  if(auto)auto.checked=enabled;
  if(!available){
   const settings=$('#guide-settings');
   if(settings)settings.hidden=true
  }
 }
 function cancelAuto(){
  activation?.abort();activation=null;
  audio.removeEventListener('canplay',startAuto);
  document.removeEventListener('visibilitychange',startAuto)
 }
 function unavailable(){
  cancelAuto();available=false;audio.pause();sync()
 }
 // The loading screen can finish while a browser is still resolving an
 // autoplay promise.  Keep the greeting a loading-only sound in that case.
 function stopFinishedAudio(){
  if(!finished)return;
  audio.pause();
  try{audio.currentTime=0}catch{}
  sync()
 }
 // A browser can require user activation for audible media. Use the first
 // ordinary gesture synchronously, without consuming it or requiring a CTA.
 function unlock(e){
  if(finished||!e.isTrusted||document.hidden||e.target.closest?.('[data-guide-voice],#guide-settings'))return;
  if(e.type==='pointerdown'&&e.pointerType!=='mouse')return;
  if(e.type==='keydown'&&(e.repeat||e.ctrlKey||e.altKey||e.metaKey||e.key==='Escape'))return;
  if(enabled&&audio.paused&&!audio.ended)play()
 }
 function waitForGesture(){
  if(finished||activation||!enabled||!available||!audio.paused||audio.ended)return;
  activation=new AbortController();
  for(const type of ['pointerdown','pointerup','click','keydown']){
   window.addEventListener(type,unlock,{capture:true,passive:true,signal:activation.signal})
  }
 }
 async function play(manual=false){
  if(!available||finished&&!manual)return;
  manualPreview=manual;
  const token=++playToken;
  try{
   await audio.play();
   if(finished&&!manual||token!==playToken){stopFinishedAudio();return}
  }
  catch(error){
   if(finished&&!manual||token!==playToken){stopFinishedAudio();return}
   if(error.name==='NotAllowedError')waitForGesture();
   else if(error.name!=='AbortError')unavailable()
  }
  sync()
 }
 function startAuto(){
  if(finished||!enabled||!available||document.hidden||!audio.paused||audio.ended)return;
  document.removeEventListener('visibilitychange',startAuto);
  play()
 }
 function waitForMedia(events,limit){
  return new Promise(resolve=>{
   const listeners=new AbortController();
   const done=()=>{clearTimeout(timeout);listeners.abort();resolve()};
   const timeout=setTimeout(done,limit);
   for(const event of events)audio.addEventListener(event,done,{signal:listeners.signal});
   document.addEventListener('visibilitychange',done,{signal:listeners.signal})
  })
 }
 // Keep the portrait out of the preload scanner until the WAV is playable.
 // A missing track or a browser that defers buffering must not block startup.
 async function prepare(){
  if(enabled&&available){
   waitForGesture();
   if(audio.readyState<audio.HAVE_FUTURE_DATA&&!document.hidden)await waitForMedia(['canplay','error'],2500);
   if(document.hidden)document.addEventListener('visibilitychange',startAuto);
   else if(audio.readyState>=audio.HAVE_FUTURE_DATA)startAuto();
   else if(available)audio.addEventListener('canplay',startAuto,{once:true})
  }
  const art=$('#guide-art');
  art.src=art.dataset.src;
  delete art.dataset.src;
  guide.removeAttribute('aria-busy')
 }
 // Keep a started greeting intact on fast loads. Never wait for permission.
 async function waitForVoice(){
  if(!available||audio.paused||audio.ended||document.hidden)return;
  stage('加载完成');
  await waitForMedia(['ended','pause','error'],4000)
 }
 document.addEventListener('click',e=>{
  const button=e.target.closest('[data-guide-voice]');
  if(!button)return;
  cancelAuto();
  if(audio.paused)play(true);
  else audio.pause()
 });
 document.addEventListener('change',e=>{
  if(!e.target.matches('[data-guide-auto]'))return;
  enabled=e.target.checked;
  try{localStorage.setItem(key,enabled?'on':'off')}catch{}
  if(!enabled){cancelAuto();audio.pause();sync()}
 });
 audio.addEventListener('error',unavailable);
 audio.addEventListener('play',()=>{if(finished&&!manualPreview)stopFinishedAudio();else cancelAuto()});
 for(const event of ['play','pause','ended'])audio.addEventListener(event,sync);
 const prepared=prepare();
 sync();

 // A missing development bundle must not leave the page loading forever.
 function failed(e){
  if(finished||(e.target!==window&&e.target.tagName!=='SCRIPT'))return;
  stage('启动未完成，请检查开发服务后重试');
  guide.classList.add('guide-failed');retry.hidden=false
 }
 window.addEventListener('error',failed,true);
 retry.onclick=()=>location.reload();
 return {stage,sync,prepared,ready,waitForVoice,get available(){return available},finish(){
  finished=true;
  manualPreview=false;
  ++playToken;
  cancelAuto();
  stopFinishedAudio();
  window.removeEventListener('error',failed,true);
  $('#maker-missing').append(guide);
  sync();
  resolveReady(document.body.dataset.ready==='yes')
 }}
})();
