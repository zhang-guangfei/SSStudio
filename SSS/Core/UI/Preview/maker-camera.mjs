import {MathUtils,MOUSE} from 'three';
import {icon} from '../Components/icons.mjs';

export function makerCamera(stage,root){
 const {controls}=stage;
 const hint=root.querySelector('#maker-camera-info');
 const buttons=[...root.querySelectorAll('[data-camera]')];
 const viewport=root.closest('#viewport'),app=root.closest('#app');
 const bar=root.querySelector('#maker-controls'),toggle=root.querySelector('#maker-controls-toggle');
 const dock=root.querySelector('#maker-camera-dock'),full=root.querySelector('#maker-fullscreen');
 let active=false,showing=false;
 function label(button,text,symbol){
  button.title=text;button.setAttribute('aria-label',text);
  button.innerHTML=icon(symbol)
 }
 toggle.onclick=()=>{
  bar.hidden=!bar.hidden;
  toggle.setAttribute('aria-expanded',String(!bar.hidden));
  label(toggle,bar.hidden?'展开视角栏':'收起视角栏',bar.hidden?'ChevronRight':'ChevronLeft')
 };
 // Fullscreen the existing viewport so the view presets and preview panel
 // remain usable. Embedded browsers may deny the native API.
 let fallback=false;
 function syncScreen(){
  const on=fallback||document.fullscreenElement===viewport;
  app.classList.toggle('is-maker-fullscreen',on);
  full.setAttribute('aria-pressed',String(on));
  label(full,on?'退出全屏':'全屏预览',on?'Minimize':'Maximize')
 }
 function exitScreen(){
  if(document.fullscreenElement===viewport)document.exitFullscreen().catch(syncScreen);
  else if(fallback){fallback=false;syncScreen()}
  else return false;
  return true
 }
 document.addEventListener('fullscreenchange',syncScreen);
 full.onclick=async()=>{
  if(exitScreen()||!showing)return;
  if(document.fullscreenEnabled&&viewport.requestFullscreen){
   try{
    await viewport.requestFullscreen();
    if(!showing)exitScreen();
    return
   }catch{/* Use the entire window when the host refuses fullscreen. */}
  }
  if(showing){fallback=true;syncScreen()}
 };
 function feedback(){
  const p=controls.target;
  const angle=v=>Math.round(MathUtils.radToDeg(v));
  const text='H '+angle(controls.getAzimuthalAngle())+'°   V '+(90-angle(controls.getPolarAngle()))+'°   D '+controls.getDistance().toFixed(2)+
   '   ['+p.toArray().map(x=>x.toFixed(2)).join(', ')+']';
  if(hint.textContent!==text)hint.textContent=text
 }
 function select(k){for(const b of buttons)b.setAttribute('aria-pressed',String(k===b.dataset.camera))}
 function focus(key){
  if(!showing||buttons.find(b=>b.dataset.camera===key)?.disabled)return;
  stage.frame(key==='head'?'front':key,key==='head'?'head':undefined);
  select(key);feedback()
 }
 function update(){
  if(!active)return;
  const wasShowing=showing;
  showing=stage.assembly.visible;
  controls.enabled=showing;
  stage.grid.visible=showing&&!stage.backImage;
  // Hide the dock as a whole without losing its collapsed state or mouse mode.
  dock.hidden=hint.hidden=!showing;
  stage.cameraFeedback=showing?feedback:null;
  if(!showing){
   if(wasShowing)exitScreen();
   stage.invalidate();return
  }
  const head=stage.assembly.units.get('head');
  const hasHead=head&&head.node.visible&&!stage.bounds('head').isEmpty();
  buttons.find(b=>b.dataset.camera==='head').disabled=!hasHead;
  buttons.find(b=>b.dataset.camera==='bust').hidden=!hasHead;
  if(!wasShowing)select(stage.initialView());
  feedback();stage.invalidate()
 }
 function setRight(){
  const zoom=active&&stage.rightZoom;
  controls.mouseButtons.RIGHT=zoom?MOUSE.DOLLY:MOUSE.PAN;
  controls.mouseButtons.MIDDLE=zoom?MOUSE.PAN:MOUSE.DOLLY
 }
 root.addEventListener('change',e=>{
  if(e.target.id==='maker-right'){stage.rightZoom=e.target.checked;setRight()}
 });
 for(const b of buttons)b.onclick=()=>focus(b.dataset.camera);
 controls.addEventListener('start',()=>{if(showing)select('')});
 return {update,focus,exitScreen,enable(value){
  active=value;stage.onReframe=active?select:null;setRight();
  stage.cameraChanged=true;
  if(active)update();
  else{
   showing=false;stage.cameraFeedback=null;
   exitScreen();
   controls.enabled=!!stage.assembly.units.size;stage.grid.visible=false;
   stage.invalidate()
  }
 }}
}
