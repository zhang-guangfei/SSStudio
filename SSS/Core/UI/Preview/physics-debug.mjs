import {physicsOverlay} from '../../../Shaders/Debug/physics-overlay.mjs';

const toggles=[
 ['bodies','人体碰撞体','#00afca'],['bones','动态骨链','#ff9d00'],
 ['links','布料约束','#9461fd'],['hits','穿透高亮','#ff144e'],['mask','身体遮罩','#c13bfb']
];
// Developer-only transient controls. Leaving debug mode returns ownership of
// the clock to the stage without changing its previous playback preference.
export function physicsDebugPanel(stage,container){
 let overlay,options,root,paused=false,frames=0,last=0,saved;
 const controller={get paused(){return paused},suppressed:false,draw,dispose:close};
 function close(){
  if(!overlay)return;
  stage.physicsDebug=null;overlay.dispose();overlay=null;
  if(saved){
   stage.paused=saved.paused;
   stage.frameTime=saved.paused?saved.frameTime:performance.now();
   saved=null
  }
  paused=false;frames=0;last=0;
  stage.invalidate()
 }
 function mount(enabled){
  if(!enabled){close();root=null;return}
  const expanded=!!overlay;
  root=document.createElement('section');
  root.className='physics-debug';
  root.innerHTML='<button class="wide" data-physics="toggle" aria-expanded="'+expanded+'">服装物理调试<span>'+(
   expanded?'收起':'展开')+'</span></button>';
  if(expanded){
   root.insertAdjacentHTML('beforeend','<div class="physics-toggles">'+toggles.map(([key,title,color])=>
    '<button class="flat" data-physics="'+key+'" aria-pressed="'+options[key]+'"><i style="background:'+color+'"></i>'+title+'</button>').join('')+
    '</div><div class="physics-clock"><button data-physics="pause" aria-pressed="'+paused+'">'+(paused?'继续物理':'暂停物理')+
    '</button><button data-physics="step">单步 1/60 秒</button></div>'+
    '<output data-physics-stats></output><p>动作与物理同步步进。红点表示粒子与碰撞体重叠，紫色面片表示被衣物裁去的身体区域。</p>')
  }
  container.prepend(root);
  if(expanded){last=0;stage.invalidate()}
 }
 function draw(){
  if(!overlay||controller.suppressed||!root?.isConnected)return;
  const status=root.querySelector('[data-physics-stats]');
  let stats;
  try{stats=overlay.draw(stage,options)}
  catch(error){close();stage.onError('物理调试绘制失败 · '+error.message);mount(true);return}
  const now=performance.now();
  if(!paused&&last&&now-last<160)return;
  last=now;
  const {nodes,links,colliders,inside,depth,covered}=stats;
  const rows=[];
  if(options.bodies)rows.push(colliders+' 个碰撞体'+(!stage.assembly.cloth?.stats.colliders?'（基础骨架）':''));
  if(nodes)rows.push(nodes+' 个粒子 · '+links+' 条约束');
  else rows.push('当前无动态衣物，可换用水手服查看骨链。');
  if(nodes&&options.hits)rows.push(inside+' 个重叠点 · 最深 '+(depth*1000).toFixed(2)+' mm');
  if(options.mask)rows.push(covered.toLocaleString()+' 个遮罩面');
  if(paused)rows.push('已暂停 · 步进 '+frames+' 帧');
  const text=rows.join('\n');
  if(status.textContent!==text)status.textContent=text;
  status.dataset.frame=String(frames);
  status.dataset.time=String(stage.timeline);
  status.dataset.nodes=String(nodes);status.dataset.covered=String(covered)
 }
 function step(){
  const a=stage.assembly,dt=a.cloth?.inspect().step??1/60;
  if(a.mixer)a.animate(dt);
  else if(stage.period>0){
   stage.timeline=(stage.timeline+dt)%stage.period;
   a.sample(stage.timeline,true);stage.onTime?.(stage.timeline,stage.period)
  }else if(a.motionLayer){
   a.sample(stage.timeline+=dt)
  }
  frames++
 }
 container.addEventListener('click',event=>{
  const button=event.target.closest('button[data-physics]');
  if(!button||!root?.contains(button))return;
  const key=button.dataset.physics;
  if(key==='toggle'){
   if(overlay)close();
   else{
    options={bodies:true,bones:true,links:true,hits:true,mask:false};
    saved={paused:stage.paused,frameTime:stage.frameTime};
    overlay=physicsOverlay();stage.physicsDebug=controller
   }
   mount(true);root.querySelector('button').focus({preventScroll:true});return
  }
  if(key==='step'||key==='pause'){
   paused=key==='step'||!paused;
   if(key==='step')step();
   const pause=root.querySelector('[data-physics=pause]');
   pause.textContent=paused?'继续物理':'暂停物理';pause.setAttribute('aria-pressed',String(paused));
   stage.frameTime=performance.now()
  }else if(Object.hasOwn(options,key)){
   options[key]=!options[key];
   button.setAttribute('aria-pressed',String(options[key]))
  }
  last=0;stage.invalidate()
 });
 return {mount,close}
}
