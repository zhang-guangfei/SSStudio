import {renderStyles} from '../../Shared/document.mjs';
import {createPreviewPanel} from '../Preview/maker-preview.mjs';
import {icon,esc} from '../Components/icons.mjs';
import {shapes,parts,percent} from '../Controls/maker-controls.mjs';
import {makerCamera} from '../Preview/maker-camera.mjs';
import {foundationStatus} from '../../Engine/Assembly/foundation.mjs';

const categories=[
 ['face','面部','ScanFace'],['body','身体','Move3d'],['hair','发型','Scissors'],
 ['clothes','服装','Shirt'],['items','饰物','Gem']
];
const $=s=>document.querySelector(s);
function inspection(state){
 const names=[];
 const base=state.assembly.units.get('base');
 const m=base?.meshes.find(m=>m.isSkinnedMesh);
 if(m){
  const used=new Set();
  const {skinIndex:a,skinWeight:w}=m.geometry.attributes;
  for(let i=0;i<a.array.length;i++)if(w.array[i]>0)used.add(a.array[i]);
  for(const i of used){const bone=m.skeleton.bones[i];if(bone&&base.names.get(bone.name)===bone)names.push(bone.name)}
 }
 const selected=state.inspect?.mode??'preview';
 return '<div class="maker-group-title row">网格检查</div><select class="wide" aria-label="检查模式" data-inspection>'+
  [['preview','材质预览'],['solid','素模'],['wireframe','线框'],['skeleton','骨骼'],...(names.length?[['weights','蒙皮权重']]:[])].map(([k,n])=>'<option value="'+k+'"'+(selected===k?' selected':'')+'>'+n+'</option>').join('')+'</select>'+
  (selected==='weights'?'<select class="wide" aria-label="权重骨骼" data-weight>'+names.sort().map(n=>'<option'+(state.inspect?.bone===n?' selected':'')+'>'+esc(n)+'</option>').join('')+'</select>':'')+
  '<p class="occlusion">衣物遮挡已裁去 '+(state.assembly.covered||0).toLocaleString()+' 个身体三角面</p>'
}
function layers(state){
 const {assembly,doc}=state,s=foundationStatus(doc,assembly),n=assembly.stats;
 const section=(key,title,text,ok,actions='')=>'<section class="maker-layer" data-layer="'+key+'"><h3><span>'+key+'</span>'+title+
  '<i class="grow"></i>'+icon(ok?'CircleCheck':'CircleDashed')+'</h3><p>'+esc(text)+'</p>'+actions+'</section>';
 const tool=(key,label)=>'<button class="link" data-act="'+key+'">'+label+icon('ChevronRight',13)+'</button>';
 return inspection(state)+'<button class="primary wide" data-act="validate-scene">'+icon('ScanEye')+'验证当前场景</button>'+
  section('L0','头部与身体','头部'+(s.head?'可见':'未就绪')+' · 身体'+(s.body?'可见':'未就绪')+'。共 '+n.meshes+' 个网格，'+n.bones+' 根骨骼。',s.head&&s.body,tool('audit','检查来源'))+
  section('L1','形变驱动',s.linked+' 个通用参数已关联到骨骼或形态键，共 '+n.morphs+' 个形态通道。'+(assembly.warnings[0]||''),s.linked>0&&!assembly.warnings.length,tool('profile','载入联动配置'))+
  section('L2','参数预设',s.values+' / 97 项已写入当前装配。'+(doc.profile?'复位时读取关联配置。':'缺省参数使用中性值 50。'),s.values===97,tool('default-settings','默认人物设置'))+
  section('L3','人物实例',s.ready?'头身及参数已装配。'+n.triangles.toLocaleString()+' 个三角面。':assembly.visible?'视口已显示部件，完整头身与参数仍待核对。':'尚无可见的人物网格。',s.ready,assembly.visible?tool('showcase','查看三视图'):'')+
  '<button class="wide" data-act="maker-report">'+icon('Download')+'导出四层检查记录</button>'
}

export function createMaker(stage,state,{openLibrary,themes}){
 const app=$('#app'),dock=$('#maker-dock'),content=$('#maker-content'),cam=makerCamera(stage,$('#maker-view'));
 const compact=matchMedia('(max-width:780px), (max-height:520px)');
 let active=null,debugging=false,tab='face';
 const ui={groups:{},colors:true,eye:'both',layer:'',palette:''};
 const shading=$('#maker-shading');
 shading.replaceChildren(...Object.entries(renderStyles).map(([id,name])=>new Option(name,id)));
 const preview=createPreviewPanel(stage,state,themes);
 const resetButton=dock.querySelector('[data-act=maker-reset]'),back=$('#maker-debug-back');
 const toggle=$('#maker-panel-toggle'),previewPanel=$('#pv-panel');
 const palette=$('#maker-palette'),wide=matchMedia('(min-width:1150px) and (min-height:600px)');
 $('#maker-nav').innerHTML=categories.map(([id,name,symbol])=>
  '<button class="flat" data-maker-tab="'+id+'"><span class="maker-symbol">'+icon(symbol,22)+'</span>'+name+'</button>').join('');
 function fold(hide){
  app.classList.toggle('maker-folded',hide);
  toggle.setAttribute('aria-expanded',String(!hide))
 }
 function render(reset=false){
  themes.update(state.doc.light);
  if(!active)return;
  const top=reset?0:content.scrollTop;
  const keepPreset=tab==='hair'&&!reset&&content.querySelector('.eye-preset')?.open;
  for(const b of dock.querySelectorAll('[data-maker-tab]'))b.setAttribute('aria-pressed',String(!debugging&&b.dataset.makerTab===tab));
  const [,label,symbol]=categories.find(([id])=>id===tab);
  $('#maker-badge').innerHTML=icon(debugging?'ScanEye':symbol,21);
  $('#maker-caption').textContent=debugging?'开发调试':label+(tab==='face'||tab==='body'?'调整':'部件');
  if(debugging||tab!=='body'||!state.look)stage.isolateBody=false;
  ui.isolate=!!stage.isolateBody;
  preview.render();
  ui.palette='';
  content.innerHTML=debugging?layers(state):['face','body'].includes(tab)?shapes(state,tab,ui):parts(state,tab,ui);
  if(keepPreset&&content.querySelector('.eye-preset'))content.querySelector('.eye-preset').open=true;
  const side=!!ui.palette&&wide.matches;
  app.classList.toggle('has-picks',side);
  palette.hidden=!side;
  const old=palette.scrollTop;
  palette.innerHTML=side?ui.palette:'';
  if(side)palette.scrollTop=reset?0:old;
  else if(ui.palette)content.querySelector('.inline-picks').innerHTML=ui.palette;
  content.scrollTop=top;
  resetButton.hidden=debugging;resetButton.disabled=!state.doc.parts.length;
  back.hidden=!debugging;
  const visible=state.assembly.visible;
  const missing=$('#maker-missing');
  missing.hidden=visible;
  missing.classList.toggle('has-parts',!!state.doc.parts.length);
  shading.value=state.doc.light.style;
  shading.hidden=!visible;
  cam.update()
 }
 function hidePreview(){
  previewPanel.hidden=true;
  preview.render()
 }
 // Diagnostics borrow the drawer, keeping the selected editing category and its groups intact.
 function setDebug(value){
  debugging=value;app.classList.toggle('maker-debug',value);
  state.inspect=stage.inspect=null;stage.isolateBody=false;
  const name=value?'调试':'制作';
  toggle.querySelector('span').textContent=name;
  toggle.title='切换'+name+'面板';toggle.setAttribute('aria-label',toggle.title)
 }
 function sync(request){
  const next=location.hash!=='#advanced',switching=next!==active;
  const debug=next&&request==='layers';
  if(!switching&&debug===debugging&&!request)return;
  if(request&&!debug&&categories.some(([id])=>id===request))tab=request;
  if(switching||debug!==debugging){
   hidePreview();setDebug(debug)
  }
  if(switching){
   active=next;app.classList.toggle('maker',active);
   if(active){
    app.classList.remove('focus','left-open','right-open');
    $('#shade').hidden=true;
    const expand=$('[data-act=expand]');
    expand.innerHTML=icon('Maximize');expand.setAttribute('aria-pressed','false');
    if(stage.assembly.wireframe){
     stage.assembly.setWire(false);$('[data-act=wire]').setAttribute('aria-pressed','false')
    }
    fold(compact.matches&&!request);stage.stop()
   }else app.classList.remove('maker-folded','has-picks');
   stage.size();cam.enable(active);
   if(stage.backImage)stage.grid.visible=false
  }
  if(active){
   if(request)fold(false);
   render(true);
   if(switching&&state.assembly.visible)cam.focus(stage.initialView())
  }
  stage.invalidate()
 }
 function open(request){
  if(location.hash==='#advanced')history.replaceState(null,'','#maker');
  sync(request)
 }
 function close(){
  if(!active)return;
  history.replaceState(null,'','#advanced');sync()
 }
 function dismiss(){
  if(!active)return false;
  if(!previewPanel.hidden){hidePreview();preview.restoreFocus()}
  else if(cam.exitScreen())return true;
  else if(debugging)open();
  else if(!app.classList.contains('maker-folded')){fold(true);toggle.focus()}
  else return false;
  return true
 }
 function updateSlider(el){
  const row=el.closest('.maker-param');
  row.querySelector('[data-maker-number]').value=percent(el.valueAsNumber);
  el.style.setProperty('--at',100*el.valueAsNumber+'%');
 }
 const pairedRange=box=>box.closest('.maker-param').querySelector('input[type=range]');
 content.addEventListener('change',({target:box})=>{
  if(box.matches('[data-inc-color]')){ui.colors=box.checked;return}
  if(box.matches('[data-inspection],[data-weight]')){
   const mode=content.querySelector('[data-inspection]').value;
   state.inspect=stage.inspect=mode==='preview'?null:{mode,bone:content.querySelector('[data-weight]')?.value??'cf_s_arm02_L'};
   render();stage.invalidate();return
  }
  if(!box.matches('[data-maker-number]:enabled'))return;
  const range=pairedRange(box);
  if(!Number.isFinite(box.valueAsNumber)){updateSlider(range);return}
  range.value=String(Math.max(0,Math.min(1000,Math.round(box.valueAsNumber*10)))/1000);
  // Use the same commit and undo transaction as dragging the slider.
  range.dispatchEvent(new Event('change',{bubbles:true}))
 });
 content.addEventListener('keydown',e=>{
  const box=e.target;
  if(!box.matches('[data-maker-number]')||e.isComposing||!['Enter','Escape'].includes(e.key))return;
  e.preventDefault();e.stopPropagation();
  if(e.key==='Escape')updateSlider(pairedRange(box));
  box.blur()
 });
 dock.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.makerTab)open(b.dataset.makerTab);
  if(b.hasAttribute('data-isolate')){stage.isolateBody=!stage.isolateBody;render();stage.invalidate()}
  if(b.dataset.makerGroup){
   ui.groups[tab]=b.dataset.makerGroup;ui.layer='';render(true);
   if(tab==='face'&&state.assembly.units.has('head'))cam.focus('head');
   if(tab==='body'&&state.assembly.visible)cam.focus('front')
  }
  if(b.dataset.styleLayer){ui.layer=b.dataset.styleLayer;render()}
  if(b.dataset.eyeSide){
   const side=b.dataset.eyeSide;
   ui.eye=side;ui.layer=ui.layer.replace(/^(left|right)/,side==='both'?'left':side);render()
  }

  if(b.dataset.slotLibrary)openLibrary(b.dataset.slotLibrary)
 });
 $('#maker-panel-hide').onclick=()=>fold(true);
 toggle.onclick=()=>fold(!app.classList.contains('maker-folded'));
 back.onclick=()=>open();
 wide.addEventListener('change',()=>render());
 compact.addEventListener('change',()=>{if(active)fold(compact.matches)});
 window.addEventListener('hashchange',()=>sync());
 sync();
 return {open,close,dismiss,render,updateSlider,updateBackground:()=>themes.update(state.doc.light,true),get active(){return active},get debugging(){return debugging}}
}
