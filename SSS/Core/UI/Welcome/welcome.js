// Runs before the model bundle. The loading screen owns automatic speech.
// Resolve ready only after stopping it, so BGM cannot overlap the greeting.
globalThis.charaWelcome=(()=>{
 const $=s=>document.querySelector(s);
 const guide=$('#guide'),audio=$('#guide-audio'),retry=$('#guide-retry');
 const key='charaAuto.welcome.auto';
 let enabled=true,available=!!audio.getAttribute('src')&&!audio.error,finished=false,activation,resolveReady,playToken=0,manualPreview=false;
 const ready=new Promise(resolve=>resolveReady=resolve);
 try{enabled=localStorage.getItem(key)!=='off'}catch{}
 const status=$('#guide-status'),bar=$('#guide-progress'),percent=$('#guide-percent');
 const size=$('#guide-size'),eta=$('#guide-eta'),hint=$('#guide-hint');
 // The deployed site measures its startup assets. Offline and development
 // builds have no transfer manifest, so use only actual startup milestones.
 const milestones={
  '正在准备三维视口':[15,87],'正在读取本地资料库':[35,89],
  '正在恢复上次保存的角色':[60,92],'正在装配默认角色':[60,92],
  '正在准备首次绘制':[97,97],'正在播放欢迎语':[99,99]
 };
 let value=0,measured=false,downloading=false,sampleTime,sampleBytes=0,rate=0;
 function write(el,text){
  if(el.textContent!==text)el.textContent=text
 }
 function advance(next){
  if(next<=value)return;
  value=next;
  write(percent,value+'%');
  bar.setAttribute('aria-valuenow',value);
  bar.style.setProperty('--progress',value/100)
 }
 function stage(text){
  if(finished||value===100)return;
  write(status,text);
  if(!downloading&&milestones[text])advance(milestones[text][measured?1:0])
 }
 function remaining(seconds){
  const s=Math.max(1,Math.ceil(seconds));
  if(s<60)return s+' 秒';
  const m=Math.floor(s/60);
  return m+' 分'+(s%60?' '+s%60+' 秒':'钟')
 }
 function progress({loaded,total,network,cache=0,stage:text,retrying,stalled}){
  if(finished||value===100||!(total>0))return;
  measured=true;
  downloading=loaded<total;
  if(text)stage(text);
  advance(Math.floor(85*Math.min(1,loaded/total)));
  const mb=bytes=>(bytes/1e6).toFixed(1);
  write(size,mb(Math.min(loaded,total))+' / '+mb(total)+' MB');
  write(hint,retrying?'连接中断，正在重试…':stalled?'网络较慢，仍在等待资源…':
   cache?'已从本地缓存读取 '+mb(cache)+' MB':downloading?'首次加载可能需要几分钟，请稍候':'');
  // Measure the network separately. Cached bytes would otherwise produce
  // wildly optimistic estimates. Restart the sample after a stalled transfer.
  const now=performance.now();
  if(sampleTime===undefined||retrying||stalled){
   sampleTime=now;sampleBytes=network;rate=0
  }else if(now-sampleTime>=800&&network>sampleBytes){
   const speed=(network-sampleBytes)*1000/(now-sampleTime);
   rate=rate?rate*.7+speed*.3:speed;
   sampleTime=now;sampleBytes=network
  }
  write(eta,!downloading?'资源已就绪':retrying||stalled?'':rate?
   '预计还需 '+remaining((total-loaded)/rate):'正在估算…')
 }
 async function complete(){
  if(finished||value===100)return;
  stage('加载完成');
  write(eta,'');write(hint,'');
  advance(100);
  await new Promise(resolve=>setTimeout(resolve,150))
 }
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
   if(finished)return;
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
  stage('正在播放欢迎语');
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

 function fail(message){
  if(finished)return;
  write(status,message||'启动未完成，请检查网络后重试');
  guide.removeAttribute('aria-busy');
  guide.classList.add('guide-failed');retry.hidden=false;
  stop();
  resolveReady(false)
 }
 // A missing development bundle must not leave the page loading forever.
 function failed(e){
  if(finished||(e.target!==window&&e.target.tagName!=='SCRIPT'))return;
  fail()
 }
 window.addEventListener('error',failed,true);
 retry.onclick=()=>location.reload();
 function stop(){
  finished=true;
  manualPreview=false;
  ++playToken;
  cancelAuto();
  stopFinishedAudio();
  window.removeEventListener('error',failed,true)
 }
 return {stage,progress,complete,fail,sync,prepared,ready,waitForVoice,get available(){return available},finish(){
  if(finished)return;
  stop();
  $('#maker-missing').append(guide);
  sync();
  resolveReady(document.body.dataset.ready==='yes')
 }}
})();
