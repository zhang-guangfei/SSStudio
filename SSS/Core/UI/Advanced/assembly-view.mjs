import {esc} from '../Components/icons.mjs';
import {slotName} from '../../Shared/document.mjs';
import {assemblyOverlay} from '../../../Shaders/Debug/assembly-overlay.mjs';
import {physicsOverlay} from '../../../Shaders/Debug/physics-overlay.mjs';
import {assemblyRig,jointColors} from '../Preview/assembly-rig.mjs';
import {assemblyClock} from '../Preview/assembly-clock.mjs';
import {assemblyDock} from './assembly-dock.mjs';
import {assemblyTabs} from './assembly-tabs.mjs';
import {skinInfo,sourceInfluences,visibleWeight} from './assembly-info.mjs';

const marker=color=>'<i style="--marker:'+color+'"></i>';
const fmt=n=>n.toLocaleString('zh-CN');
const fresh=()=>({texture:false,rig:false,weights:false,bones:false,bodies:false,mask:false,wire:false,hits:false,links:false});
const $=s=>document.querySelector(s);

// The selected group narrows the read-only overlay snapshot. All groups
// continue to simulate, so changing the scope cannot perturb the next frame.
function physicsScope(stage,unit,index){
 const {assembly,renderer,camera}=stage,group=unit?.cloth?.data.groups[index];
 if(!group||!assembly.cloth)return stage;
 const joints=new Set(group.nodes.map(i=>unit.cloth.bones[i]));
 const live=assembly.cloth.inspect(),points=live.points.filter(p=>joints.has(p.bone));
 const links=live.links.filter(l=>joints.has(l.a.bone)&&joints.has(l.b.bone));
 const snapshot={...live,points,links};
 const scope=Object.create(assembly);
 scope.cloth={inspect:()=>snapshot};
 return {assembly:scope,renderer,camera}
}

export function createAssemblyView(stage,state,{render,message}){
 const host=stage.mount.parentElement,panel=$('#inspector'),slots=$('#slots'),assembly=stage.assembly;
 const options=fresh(),clock=assemblyClock(stage,state,render),rig=assemblyRig(stage,pick);
 const tabs=assemblyTabs(panel),dock=assemblyDock(),legend=document.createElement('div');
 const soloButton=$('[data-ca-action=solo]'),emptyButton=$('[data-ca-action=empty]');
 legend.className='ca-legend';legend.hidden=true;
 host.append(legend);
 let active=false,physics,overlay,whole=false,empty=false,last=0,unit,skin,focus,selectedChain=-1;
 let solo=false,soloWhole=false;
 let selectedUnit,selectedBone,chainUnit,lastSlot;
 const isolated=()=>solo&&!!assembly.units.get(state.sel)?.partMeshes.size;
 const wholeRig=()=>isolated()?soloWhole:whole;
 const weighted=row=>visibleWeight(row,isolated()?assembly.units.get(state.sel).partMeshes:null);
 const chainFor=u=>chainUnit===u?selectedChain:-1;
 const currentBone=info=>(selectedUnit===assembly.units.get(state.sel)&&info.counts.get(selectedBone))||
  info.rows.find(weighted)||info.rows[0];
 const controller={draw,get paused(){return clock.paused},dispose:close,suppressed:false};

 function updateLegend(stats){
  const rows=[];
  const add=(color,text)=>rows.push('<span>'+marker(color)+esc(text)+'</span>');
  if(solo)add('var(--active)','仅显示'+slotName(state.sel)+' · Esc 退出');
  if(options.rig){
   if(focus){
    add(jointColors.parent,'父级');add(jointColors.current,'当前');add(jointColors.child,'子级')
   }
   rows.push('<span>'+esc(slotName(state.sel))+' · '+skin.rows.length+' 个有权重关节</span>')
  }
  if(options.weights&&focus)rows.push('<span class="ca-heat">0<b></b>1　'+esc(focus.name)+' · '+fmt(focus.count)+' 顶点</span>');
  if(stats){
   if(options.bones)add('#e68b00',stats.nodes+' 个模拟点');
   if(options.links)add('#9461fd',stats.links+' 条附加约束');
   if(options.bodies)add('#00abc4',stats.colliders+' 个碰撞体'+(!assembly.cloth?.stats.colliders?' · 基础定义':''));
   if(options.hits)add('#ff144e',stats.inside+' 个重叠点 · '+(stats.depth*1000).toFixed(2)+' mm');
   if(options.mask)add('#bf43e3','整套裁切 '+fmt(stats.covered)+' 面')
  }
  if(options.texture)add('#97a5b7','白模 · 无贴图');
  if(options.wire)add('#587799','仅显示线框');
  const html=rows.join('');
  if(legend.innerHTML!==html)legend.innerHTML=html;
  legend.hidden=!rows.length
 }
 function draw(){
  if(!active||controller.suppressed)return;
  try{
   clock.tick();
   if(options.weights||options.wire||options.texture){
    overlay??=assemblyOverlay();
    stage.previewGeometry(()=>overlay.draw(stage,unit,options.weights?focus?.bone:null,options.wire,options.texture))
   }
   let stats;
   if(options.bones||options.links||options.hits||options.bodies||options.mask){
    physics??=physicsOverlay();
    stats=physics.draw(physicsScope(stage,unit,chainFor(unit)),options)
   }
   if(options.rig)rig.draw(skin,focus,wholeRig());
   const now=performance.now();
   if(!last||now-last>120||stage.paused){updateLegend(stats);last=now}
  }catch(error){
   clear();message('检查图层绘制失败 · '+error.message,true)
  }
 }
 function filter(){
  const direct=panel.querySelector('[data-ca-direct]')?.checked;
  const value=kind=>panel.querySelector('[data-ca-filter="'+kind+'"]')?.value.trim().toLowerCase()??'';
  const rule=value('rule'),morph=value('morph');
  for(const item of panel.querySelectorAll('[data-ca-rule]')){
   item.hidden=!!(direct&&item.dataset.hit!=='true')||!item.dataset.caRule.toLowerCase().includes(rule)
  }
  for(const row of panel.querySelectorAll('.ca-morphs .slider'))row.hidden=!row.textContent.toLowerCase().includes(morph)
 }
 function buttons(){
  const live=assembly.cloth?.inspect();
  const disabled={weights:!weighted(focus),bones:!live?.points.length,mask:!assembly.covered,
   bodies:!assembly.physics||assembly.units.get('base')?.id!==assembly.physics.base,
   rig:!skin?.rows.length&&!assembly.stats.bones,links:!live?.links.length,hits:!live?.bodies.length,
   wire:!solo&&!assembly.visible};
  disabled.texture=disabled.wire;
  for(const [key,off] of Object.entries(disabled))if(off)options[key]=false;
  for(const b of document.querySelectorAll('[data-ca-layer]')){
   const key=b.dataset.caLayer;
   b.disabled=!!disabled[key];b.setAttribute('aria-pressed',String(key==='clear'?!Object.values(options).some(Boolean):options[key]))
  }
  if(!options.rig)rig.hide();
  last=0;stage.invalidate()
 }
 function clear(){
  Object.assign(options,fresh());
  overlay?.dispose();overlay=null;
  physics?.dispose();physics=null;
  legend.hidden=true;rig.hide();
  selectedChain=-1;chainUnit=null;
  if(active)buttons()
 }
 function toggle(key){
  if(!active)return;
  if(key==='solo'){
   solo=!solo;
   render();
   return
  }
  if(key==='clear'){
   if(state.inspect?.mode==='pbr'){state.inspect=stage.inspect=null;render()}
   clear();return
  }
  if(!Object.hasOwn(options,key))return;
  options[key]=!options[key];
  const target={rig:'rig',weights:'rig',bones:'physics',bodies:'physics',mask:'coverage'}[key];
  if(options[key]&&target&&state.tab!==target){
   state.tab=target;render(true)
  }else buttons()
 }
 function pick(row){
  if(!active||!row)return;
  selectedUnit=unit;selectedBone=row.bone;
  if(!options.rig&&!options.weights)options.weights=weighted(row);
  state.tab='rig';render();
  panel.querySelector('[data-ca-joint][aria-pressed=true]')?.scrollIntoView({block:'nearest'})
 }
 function showSource(){
  const original=panel.querySelector('[data-ca-original]'),count=panel.querySelector('[data-ca-original-count]');
  if(!original||!unit?.cloth)return;
  const name=focus?.name;
  sourceInfluences(unit,state.lib).then(result=>{
   if(!original.isConnected)return;
   original.textContent=result.joints+' 个关节 · '+result.weighted+' 个有权重';
   if(count)count.textContent=fmt(result.counts.get(name)??0)+' 顶点'
  }).catch(error=>{
   original.textContent='原件不可用';original.title=error.message;
   if(count)count.textContent='未知'
  })
 }
 function close(){
  if(!active)return;
  active=solo=whole=soloWhole=false;
  stage.isolatePart(null);
  if(stage.physicsDebug===controller)stage.physicsDebug=null;
  clear();clock.close();dock.close();lastSlot=null;
  selectedUnit=unit=skin=focus=selectedBone=null;
  $('#tools [data-act=wire]').setAttribute('aria-pressed',String(assembly.wireframe));
  stage.invalidate()
 }
 function sync(show){
  if(!show){close();return}
  active=true;stage.physicsDebug=controller;
  unit=assembly.units.get(state.sel);
  solo=isolated();
  stage.isolatePart(solo?unit:null);
  skin=skinInfo(unit);focus=currentBone(skin);
  if(unit!==chainUnit){chainUnit=null;selectedChain=-1}
  tabs.sync();
  soloButton.disabled=!unit?.partMeshes.size;
  soloButton.setAttribute('aria-pressed',String(solo));
  soloButton.title=soloButton.disabled?'请先选中已装配且有可用网格的部件':'仅显示当前部件 · 跟随选择，不影响导出。按 Esc 退出。';
  emptyButton.hidden=!state.doc.parts.length;
  emptyButton.setAttribute('aria-expanded',String(empty));
  emptyButton.textContent=empty?'隐藏空槽':'显示空槽';
  if(lastSlot!==state.sel)slots.querySelector('.slot.active')?.scrollIntoView({block:'nearest'});
  lastSlot=state.sel;
  showSource();filter();buttons();clock.sync()
 }
 $('#workbench').addEventListener('click',e=>{
  if(!active)return;
  const b=e.target.closest('button');
  if(!b||b.disabled)return;
  const d=b.dataset;
  if(d.caLayer&&!d.act)return toggle(d.caLayer);
  if(d.caJoint!=null)return pick(skin.rows[Number(d.caJoint)]);
  if(d.caWhole){
   if(solo)soloWhole=d.caWhole==='all';
   else whole=d.caWhole==='all';
   options.rig=true;render();return
  }
  if(d.caAction==='solo')return toggle('solo');
  if(d.caAction==='empty'){empty=!empty;render();return}
 });
 panel.addEventListener('input',e=>{
  if(e.target.matches('[data-ca-filter],[data-ca-direct]'))filter()
 });
 panel.addEventListener('change',e=>{
  const el=e.target;
  if(el.dataset.caSelect==='bone')pick(skin.rows[Number(el.value)]);
  if(el.dataset.caSelect==='chain'){
   selectedChain=Number(el.value);chainUnit=unit;options.bones=true;buttons()
  }
 });
 return {sync,toggle,layers:options,currentBone,chainFor,get active(){return active},get whole(){return wholeRig()},
  get solo(){return isolated()},get empty(){return empty}}
}
