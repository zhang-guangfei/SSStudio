import idle from '../../DefaultData/Motion/idle.json' with {type:'json'};
import {openReferencePanel} from '../UI/Reference/reference-panel.mjs';
import {makerActions} from '../UI/Controls/maker-actions.mjs';
import {shadowSettings} from '../Renderer/Materials/display.mjs';
import {svsPoses} from '../Engine/Motion/svs-poses.mjs';
import {lookDefaults} from '../Engine/Motion/motion-data.mjs';
import {attachHairMasks,dress,undress,recipes,placeAccessory,recipeFor,clothesSlots,restoreCatalogParts,selectGarment} from '../Engine/Clothes/wardrobe.mjs';
import {Library} from '../Storage/library.mjs';
import {createBrowserEngine} from '../Automation/browser.mjs';
import {Stage} from '../Renderer/Scene/stage.mjs';
import {createThemes,rememberedTheme,rememberTheme} from '../UI/Themes/themes.mjs';
import {createMaker} from '../UI/Layout/maker.mjs';
import {createWorkspaces} from './workspaces.mjs';
import {exportSharedGLB} from '../IO/Models/share.mjs';
import {isLightAngle,previewValue} from '../UI/Preview/maker-preview.mjs';
import {validateScene,compareFrame} from '../Automation/Validation/validation.mjs';
import {validationHTML,showComparison} from '../UI/Advanced/validation-panel.mjs';
import {restoreHead} from '../Engine/Face/heads.mjs';
import {installedFoundation,ensureParts,restorePreviousProfile} from './embedded.mjs';
import {restoreMakerSources} from '../Engine/Character/starter.mjs';
import {foundationReview} from '../Engine/Assembly/foundation.mjs';
import {empty,changePart,checked,demand,parseProject,serializeProject,parseProfile,strictJSON,snapshotHistory,slotName,standardLight,channels,references} from '../Shared/document.mjs';
import {readCard,saveCard,saveGameCard,params} from '../IO/Cards/cards.mjs';
import {mergeShape,exportShape} from '../Engine/Parameters/parameters.mjs';
import {pack,unpack} from '../IO/Packages/portable.mjs';
import {extension,shortName} from '../Automation/Validation/inspection.mjs';
import {esc,icon,fillIcons} from '../UI/Components/icons.mjs';
import {btn,inspectHTML,statsHTML,slotsHTML,percent,field,stack,note} from '../UI/Advanced/panels.mjs';
import {auditAssembly} from '../Automation/Validation/audit.mjs';
import {auditHTML,dateLabel,defaultHTML,menuHTML,libraryHTML,libraryRows,historyHTML,recordHTML,ruleHTML,targetsHTML,helpHTML} from '../UI/Components/dialogs.mjs';

// Programmatic instances are isolated from the user's working document.
globalThis.charaAuto=createBrowserEngine(__CA_START__);
const $=s=>document.querySelector(s);
const ui={app:$('#app'),panel:$('#inspector'),slots:$('#slots'),view:$('#viewport'),dialog:$('#dialog'),modal:$('#modal'),menu:$('#popover'),picker:$('#picker')};
const history=snapshotHistory(empty()),lib=new Library();
const state={lib,sel:'base',tab:'assets',items:1,material:0,folded:new Set(),mapTarget:null,paramSearch:'',openGroups:new Set(),
 developer:false,get inMaker(){return maker?.active},get isolateBody(){return !!stage?.isolateBody},
 get doc(){return history.value},get assembly(){return stage.assembly}};
const controls=makerActions(state,__CA_START__,{change,run,message,selectSlot,filePrompt});
let stage,lastAudit=null,working=false,ready=false,timer=null,menuAnchor=null,task=null,modalKind='',loadedId='',ruleIndex=-1;
let atDefault=false,defaultInfo=null,sheet=null,maker,workspaces,validation=null;
const objectURLs=[];
const part=(doc=state.doc,key=state.sel)=>doc.parts.find(p=>p.slot===key);
const nameFor=()=>state.doc.name.replace(/[\\/:*?"<>|]/g,'_').trim().replace(/[. ]+$/,'')||'charaAuto';
const safeJSON=doc=>new Blob([JSON.stringify(doc,null,2)],{type:'application/json'});
const types={'whole-model':'.glb,.gltf,.obj',model:'.glb,.gltf,.obj',card:'.png,.json',profile:'.json',texture:'.png,.jpg,.jpeg,.webp',batch:'.glb,.gltf,.obj,.png,.jpg,.jpeg,.webp,.json','open-pack':'.zip','choose-default':'.glb,.zip'};

function message(text,bad=false){
 const node=$('#notice');clearTimeout(timer);
 (ui.dialog.open?ui.dialog:document.body).append(node);
 node.className=bad?'bad':'';node.innerHTML=icon(bad?'TriangleAlert':'CircleCheck',17)+'<span>'+esc(text)+'</span>';node.hidden=false;
 timer=setTimeout(()=>node.hidden=true,bad?8000:3100)
}
function failure(err){
 const msg=err?.message||String(err);
 message(msg,true)
}
async function run(label,fn){
 if(working)return;
 working=true;ui.app.inert=true;ui.modal.inert=true;$('#wait-text').textContent=label;
 const spinner=$('#busy');(ui.dialog.open?ui.dialog:document.body).append(spinner);
 const pending=setTimeout(()=>spinner.hidden=false,200);
 try{await fn()}catch(e){failure(e)}
 finally{
  working=false;clearTimeout(pending);spinner.hidden=true;
  ui.app.inert=document.body.dataset.ready==='failed'&&!!globalThis.charaSite?.failed;ui.modal.inert=false;
  summary()
 }
}
function setDeveloper(enabled){
 state.developer=enabled;
 ui.app.classList.toggle('developer',enabled);
 $('#statistics').hidden=!enabled
}
const developerKey='charaAuto.ui.developer';
function closeMenu(){
 ui.menu.hidden=true;ui.menu.innerHTML='';
 menuAnchor?.setAttribute('aria-expanded','false');menuAnchor=null
}
function menu(node,action){
 if(menuAnchor===node&&!ui.menu.hidden){closeMenu();return}
 closeMenu();menuAnchor=node;node.setAttribute('aria-expanded','true');
 ui.menu.className=action==='settings'?'settings-menu':action==='slot-add'?'short':'';
 ui.menu.innerHTML=menuHTML(action,state);ui.menu.hidden=false;
 ui.menu.scrollTop=0;
 const r=node.getBoundingClientRect(),mw=ui.menu.offsetWidth,mh=ui.menu.offsetHeight;
 const left=action==='slot-add'?r.right+7:r.right-mw;
 const top=r.bottom+6+mh<=innerHeight-8?r.bottom+6:r.top-6-mh;
 ui.menu.style.top=Math.max(8,Math.min(top,innerHeight-mh-8))+'px';
 ui.menu.style.left=Math.max(8,Math.min(left,innerWidth-mw-8))+'px';
 if(action==='settings')ui.menu.querySelector('button')?.focus({preventScroll:true})
}
function clearURLs(){while(objectURLs.length)URL.revokeObjectURL(objectURLs.pop());sheet=null;validation=null}
function modal(kind,title,html,wide=false){
 closeMenu();if(modalKind!==kind)clearURLs();
 modalKind=kind;$('#modal-title').textContent=title;ui.modal.innerHTML=html;ui.modal.scrollTop=0;
 ui.dialog.classList.toggle('wide',wide);
 ui.dialog.classList.toggle('showcase',kind==='showcase');
 if(!ui.dialog.open)ui.dialog.showModal()
}
function close(){
 clearURLs();ui.dialog.close();ui.modal.innerHTML='';modalKind='';state.mapTarget=null;
 if($('#notice').parentElement===ui.dialog)$('#notice').hidden=true
}
function mobile(side=''){
 ui.app.classList.toggle('left-open',side==='left');ui.app.classList.toggle('right-open',side==='right');
 $('#shade').hidden=side!=='left'&&side!=='right'
}
function rotate(q){
 const axes=[['X','#cc6371',1,0,0],['Y','#279b77',0,1,0],['Z','#4284c5',0,0,1]];
 const inv=q.clone().invert();
 const points=axes.map(([label,color,x,y,z])=>{
  const v=stage.camera.position.clone().set(x,y,z).applyQuaternion(inv);
  return {label,color,x:35+v.x*24,y:35-v.y*24,z:v.z}
 }).sort((a,b)=>a.z-b.z);
 $('#axis').innerHTML='<svg viewBox="0 0 70 70">'+points.map(p=>'<line x1="35" y1="35" x2="'+p.x+'" y2="'+p.y+'" stroke="'+p.color+'" stroke-width="1.6"/>'+
  '<circle cx="'+p.x+'" cy="'+p.y+'" r="7.4" fill="'+p.color+'"/><text x="'+p.x+'" y="'+(p.y+3.6)+'" font-size="10" font-weight="600" text-anchor="middle" fill="white">'+p.label+'</text>').join('')+'</svg>';
}
let lastStatus='';
function summary(editOnly=false){
 if(!stage)return;
 const status=Number(history.dirty)+2*Number(history.undo)+4*Number(history.redo);
 if(editOnly&&lastStatus===status)return;
 lastStatus=status;
 const doc=state.doc,visible=state.assembly.visible,filled=doc.parts.length>0;
 $('#title').textContent=doc.name;
 $('#dirty').hidden=!history.dirty;
 $('#undo').disabled=!history.undo;$('#redo').disabled=!history.redo;
 $('#part-count').textContent=doc.parts.length;$('#asset-count').textContent=lib.assets.size+' 项';
 $('#save').disabled=!ready||!visible;
 $('#welcome').hidden=filled;$('#invisible').hidden=!filled||visible||!!state.assemblyView?.solo;
 ui.view.classList.toggle('filled',filled);
 $('#statistics').innerHTML=statsHTML(state.assembly.stats);
 const revision=lib.versions.find(v=>v.id===loadedId);
 $('#revision').textContent=atDefault&&!history.dirty?'默认人物':revision?'已保存 '+dateLabel(revision.date):'尚未保存版本';
 $('#storage').textContent=ready?(lib.local?'浏览器本地库':'本机资产库'):'资料库未连接';
 $('.signal').classList.toggle('off',!ready||lib.issues.length>0)
}
function filterParameters(){
 if(!$('#param-search'))return;
 let total=0;
 const q=state.paramSearch.trim().toLowerCase();
 for(const group of ui.panel.querySelectorAll('.param-group')){
  let n=0;
  for(const row of group.querySelectorAll('[data-param]')){
   row.hidden=!!q&&!row.dataset.param.toLowerCase().includes(q);
   if(!row.hidden)n++
  }
  total+=n;group.hidden=!n;group.open=!!q||state.openGroups.has(group.dataset.group)
 }
 $('#param-empty').hidden=total>0
}
function render(top=false){
 summary();if(!stage)return;
 if(state.inspect?.mode==='pbr'&&(!state.doc.parts.length||!['materials','light'].includes(state.tab))){
  state.inspect=stage.inspect=null;stage.invalidate()
 }
 const y=ui.panel.scrollTop,sy=ui.slots.scrollTop;
 $('#selection').textContent=slotName(state.sel);
 ui.slots.innerHTML=slotsHTML(state);ui.slots.scrollTop=sy;
 ui.panel.innerHTML=inspectHTML(state);filterParameters();ui.panel.scrollTop=top?0:y;
 maker?.render();workspaces?.sync()
}
function selectSlot(key){
 state.sel=key;state.material=0;
 if(state.tab==='light')state.tab='assets';
 render(true)
}
async function change(fn,{frame=false,select=null,tab=null}={}){
 history.finish();
 const next=structuredClone(state.doc);await fn(next);checked(next);
 await stage.sync(next,frame);
 history.replace(next);
 if(select){state.sel=select;state.material=0}
 if(tab)state.tab=tab;
 render(!!select||!!tab)
}
async function load(doc,id='',origin='import',startup=false){
 checked(doc);lib.check(doc);await stage.sync(doc,true);
 stage.isolateBody=false;
 if(!id&&origin==='import'){history.set(empty());history.replace(doc)}
 else history.set(doc);
 atDefault=origin==='default';
 loadedId=id;state.sel=doc.parts.find(p=>p.slot==='base')?.slot||doc.parts[0]?.slot||'base';state.tab='assets';state.material=0;
 state.folded.clear();state.items=1;state.paramSearch='';state.openGroups.clear();mobile();close();
 // Only an explicit startup link may open the advanced editor.
 if(!startup){workspaces?.leave();maker.open()}
 render(true)
}
async function travel(back){
 const previous=state.doc.light;
 if(!history.travel(back))return;
 try{await stage.sync(state.doc)}catch(error){history.travel(!back);throw error}
 if(previous.background!==state.doc.light.background||previous.backgroundColor!==state.doc.light.backgroundColor)rememberTheme(state.doc.light);
 state.material=0;render()
}
function live(fn,gesture=false){
 if(!history.update(fn,gesture))return;
 stage.update(state.doc);summary()
}
function confirmNew(){
 return !history.dirty||window.confirm('当前有未保存的更改，继续将替换当前装配。已登记的原件会保留。')
}
function filePrompt(action){
 demand(ready,'请先连接资料库。');
 closeMenu();ui.picker.value='';ui.picker.accept=types[action];ui.picker.multiple=action==='batch';task=action;ui.picker.click()
}
function download(blob,file){
 const url=URL.createObjectURL(blob),a=document.createElement('a');
 a.download=file;a.href=url;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)
}

async function openLibrary(mapTarget=null,refresh=true,choose=false){
 if(refresh)await lib.refresh();
 if(!mapTarget)await ensureParts(lib,__CA_START__,state.doc);
 state.mapTarget=mapTarget;
 state.choosePart=choose;
 modal('library',mapTarget?'为「'+channels[mapTarget.split(':')[1]]+'」选择贴图':choose?'选择'+slotName(state.sel):'资产库',
  libraryHTML(mapTarget,'',choose?'model':''),true);
 redrawLibrary()
}
function redrawLibrary(){
 const rows=$('#asset-rows');if(!rows)return;
 rows.innerHTML=libraryRows(state,$('#query').value,state.mapTarget?'texture':$('#filter').value)
}
async function showHistory(){
 await lib.refresh();clearURLs();
 for(const v of lib.versions.slice(0,15)){
  try{objectURLs.push(URL.createObjectURL(await lib.portrait(v.id)))}catch{objectURLs.push('')}
 }
 modalKind='history';modal('history','版本历史',historyHTML(state,objectURLs),true)
}
async function showDefaults(){
 await lib.refresh();clearURLs();
 let preview='',error='';defaultInfo=null;
 try{
  defaultInfo=await lib.startingPoint();
  if(!defaultInfo.file&&!defaultInfo.revision&&__CA_START__)defaultInfo.builtin=true;
  if(defaultInfo.revision){
   preview=URL.createObjectURL(await lib.portrait(defaultInfo.revision));objectURLs.push(preview)
  }
 }catch(e){error=e.message}
 modalKind='defaults';
 modal('defaults','默认人物',defaultHTML(state,defaultInfo,preview,error))
}
async function fromDefaultFile(file){
 const ext=extension(file.name);
 demand(ext==='glb'||ext==='zip','默认人物文件应为 GLB 或 SSS 资产包。');
 if(ext==='zip')return unpack(file,lib);
 const {record}=await lib.add(file,'model');
 return changePart(empty(),'base',record.id)
}
function checkDefault(doc){
 checked(doc);lib.check(doc);
 demand(doc.parts.some(p=>p.visible&&lib.assets.get(p.asset).stats.meshes>p.hidden.length),'默认人物需要至少一个可见网格。')
}
// Maker preview only. Saved projects, imported cards and automation retain
// their own motion settings. Source menu 0 is the character creator idle.
function applyMakerIdle(doc){
 if(doc.library?.id!=='samples-0000'||!__CA_START__?.looks?.base||
    !doc.parts.some(p=>p.slot==='base'&&p.asset===__CA_START__.looks.base)||
    matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 const clip=svsPoses.find(clip=>clip.sourceId===idle.sourceId);
 if(clip){
  doc.clip=clip.id;
  doc.look={eyes:'camera',head:lookDefaults.head,...doc.look};
  (doc.motion??={}).speed??=idle.speed
 }
}
async function newCharacter({requireDefault=false,startup=false}={}){
 if(!startup){
  if(!confirmNew())return;
  await lib.refresh()
 }
 const source=await lib.startingPoint();
 if(!source.revision&&!source.file){
  if(__CA_START__){
   const doc=await installedFoundation(lib,__CA_START__);
   Object.assign(doc.light,rememberedTheme());
   applyMakerIdle(doc);checkDefault(doc);await load(doc,'','default',startup);
   return
  }
  demand(!requireDefault,'未找到默认人物，请重新指定。');
  if(!startup)await load(empty(),'','blank');
  return
 }
 let doc;
 if(source.revision){
  doc=await lib.version(source.revision);
  await lib.portrait(source.revision);
  // Check the originals even when a matching mesh is already cached in the viewport.
  for(const id of references(doc))await lib.file(id)
 }else doc=await fromDefaultFile(await lib.startingFile(source));
 checkDefault(doc);
 await load(doc,source.revision,'default',startup)
}
async function setDefault(file=null){
 const previous=defaultInfo?.revision;
 if(file&&!confirmNew())return;
 if((previous||!defaultInfo)&&!window.confirm('更改默认人物？已有角色版本和原件将保留。'))return;
 if(file){
  const doc=await fromDefaultFile(file);
  checkDefault(doc);await load(doc)
 }
 demand(state.assembly.visible,'请先装入可见模型。');
 if(history.dirty||!loadedId)await save('save');
 await lib.pin(loadedId,previous);
 atDefault=true;close();render();message('已设为默认人物。下次新建将从这个版本开始。')
}
async function clearDefault(){
 if(!window.confirm('取消默认版本指定？原件和保存记录会保留。'))return;
 await lib.pin('',defaultInfo?.revision);
 atDefault=false;close();render();message('已取消默认版本指定。')
}
async function showSheet(){
 const png=await stage.showcase();
 const url=URL.createObjectURL(png);
 modal('showcase',state.doc.name+' · 人物三视图',stack(
  '<img alt="正面、右侧与背面同尺度展示" src="'+esc(url)+'">'+
  '<div class="row wrap"><small>正交视图 · 3072 × 1664</small><span class="grow"></span>'+btn('save-sheet','保存 PNG','Download','','primary')+'</div>'));
 objectURLs.push(url);sheet=png
}
async function useAsset(record,data){
 const {id,kind}=record;
 if(kind==='model'){
  const sel=state.sel,first=!state.doc.parts.length;
  if(part()?.asset!==id){
   await ensureParts(lib,__CA_START__,state.doc);
   await change(async d=>{
    const item=recipes(__CA_START__,sel).find(r=>r.p.asset===id);
    if(item&&clothesSlots.includes(sel)&&d.library?.id==='samples-0000'&&d.sv?.slots?.[sel]){
     selectGarment(d,__CA_START__,sel,item);
     d.sv.slots[sel].visible=true;
     await dress(d,sel,item,__CA_START__,lib,controls.ref);return
    }
    lib.parts.install(d,sel,id,__CA_START__?.maker);
    if(d.sv?.slots?.[sel]&&item){
     d.sv.slots[sel].id=item.selection;
     // The original runtime predates pigment maps. Complete just the
     // restored built-in prefab without touching other slots or imports.
     const installed=part(d,sel);
     if(d.library?.id==='samples-0000'&&installed.prefab&&installed.prefab===item.p.prefab)
      await attachHairMasks(lib,d,__CA_START__,[installed])
    }
   },{frame:first||sel==='base',select:sel,tab:'assets'})
  }else if(part()&&!part().visible)await change(d=>{
   part(d).visible=true;
   const setting=d.sv?.slots?.[sel];
   if(setting?.visible!==undefined)setting.visible=true
  });
  close();mobile();return
 }
 if(kind==='texture'&&state.mapTarget){
  const [i,key]=state.mapTarget.split(':');
  await change(doc=>(part(doc).materials[i]??={})[key]=id);
  close();return
 }
 if(kind==='card'){
  const card=data||await readCard(await lib.file(id,'card'));
  demand(card.format==='SVChara','请选择含外部参数的底卡。');
  state.paramSearch='';state.openGroups.clear();
  let missing=[];
  // The model-free workspace can bootstrap a real SVChara card. Upgrade
  // an older built-in rig only on explicit import, leaving saves untouched.
  const previous=state.doc;
  if(__CA_START__?.looks&&(!previous.parts.length||previous.library?.id==='samples-0000'&&
    previous.parts.some(p=>p.slot==='base'&&p.prefab==='samples.base'&&p.asset!==__CA_START__.looks.base))){
   const start=await installedFoundation(lib,__CA_START__);
   await stage.sync(start,true);
   try{
    await change(async doc=>{
     for(const key of Object.keys(doc))delete doc[key];
     Object.assign(doc,start);doc.card=id;Object.assign(doc.values,card.values);
     if(card.name.trim())doc.name=shortName(card.name,64);
     if(card.sv)missing=await controls.importAppearance(doc,card.sv)
    },{tab:'shape',frame:true})
   }catch(e){await stage.sync(previous,true);throw e}
   stage.isolateBody=false;close();workspaces?.leave();maker.open();maker.render();controls.notify(missing);return
  }
  await change(async doc=>{
   doc.card=id;doc.values={...doc.values,...card.values};
   if(card.name.trim())doc.name=shortName(card.name,64);
   if(card.sv)missing=await controls.importAppearance(doc,card.sv)
  },{tab:'shape'});
  stage.isolateBody=false;close();workspaces?.leave();maker.open();maker.render();
  if(state.look)controls.notify(missing);else message('已载入 '+Object.keys(card.values).length+' 个参数。');return
 }
 if(kind==='profile'){
  const cfg=data||parseProfile(await (await lib.file(id,'profile')).text());
  if(cfg.format==='SSStudio.Shape'){
   // A parameter edit is not a new reset baseline or a rig definition.
   await change(doc=>{doc.values=mergeShape(doc.values,cfg)},{tab:'shape'});
   const keys=Object.keys(cfg.values),active=new Set(state.assembly.plan.linked);
   close();message('已写入 '+keys.length+' 项形态参数，其中 '+keys.filter(k=>active.has(k)).length+' 项有骨骼或形态键绑定。');
   return
  }
  await change(doc=>{
   doc.profile=id;
   if(cfg.light)doc.light={...standardLight,...cfg.light};
   if(cfg.labels)doc.labels={...doc.labels,...cfg.labels};
   if(cfg.values)doc.values={...doc.values,...cfg.values};
   if(cfg.bindings)doc.bindings=structuredClone(cfg.bindings)
   if(cfg.expressions){doc.expressions=structuredClone(cfg.expressions);doc.expression=cfg.expression??{id:'',weight:1}}
  },{tab:cfg.bindings?.length||cfg.values&&!cfg.light?'shape':'light'});
  close();message(state.assembly.warnings.length?'配置已载入，部分规则尚未匹配模型。':'配置已载入。')
 }
}
async function batch(files){
 const failures=[];let imported=0,reused=0;
 for(const [i,file] of files.entries()){
  $('#wait-text').textContent='正在登记 '+(i+1)+' / '+files.length;
  try{
   const ext=extension(file.name);
   let kind=['glb','gltf','obj'].includes(ext)?'model':ext==='json'?'profile':'texture';
   if(ext==='png'&&file.size<8*1024*1024){
    const card=await readCard(file).catch(()=>null);
    if(card?.format==='SVChara')kind='card';
    if(card?.format==='charaAuto.Assembly')throw Error('请从导入菜单打开角色卡。')
   }
   const result=await lib.add(file,kind);if(result.reused)reused++;else imported++
  }catch(e){failures.push(file.name+' · '+e.message)}
 }
 if(workspaces?.current==='catalog'&&!ui.dialog.open){
  await workspaces.assets.refresh();
  if(failures.length)modal('batch','未登记的文件',note(failures.join('　'),'warn'))
 }else{
  await openLibrary(null,false);
  if(failures.length)$('#asset-rows').insertAdjacentHTML('beforebegin',note(failures.join('　'),'warn'))
 }
 message('新登记 '+imported+' 项，已存在 '+reused+' 项'+(failures.length?'，未登记 '+failures.length+' 项。':''),!!failures.length)
}
async function openFiles(files,action){
 demand(files.length&&ready,'请选择文件并确认资料库可用。');
 const file=files[0],ext=extension(file.name);
 if(action==='whole-model'){
  if(!confirmNew())return;
  const {record}=await lib.add(file,'model');
  const next=changePart(empty(),'base',record.id);
  next.name=shortName(file.name.replace(/\.[^.]+$/,''),64)||'Blender';
  await load(next);
  message('已载入整体模型。可在「设置」中编辑材质、骨骼与形态键。');return
 }
 if(action==='choose-default')return setDefault(file);
 if(action==='batch'||files.length>1)return batch(files);
 if(action==='auto'){
  action=ext==='zip'?'open-pack':ext==='png'||ext==='json'?'card':['jpg','jpeg','webp'].includes(ext)?'texture':'model';
  if(ext==='json'&&file.size<=1048576&&['charaAuto.Profile','SSStudio.Shape'].includes(strictJSON(await file.text())?.format))action='profile';
  if(ext==='png'){
   const c=await readCard(file).catch(()=>null);if(!c)action='texture'
  }
 }
 if(action==='open-pack'){
  if(!confirmNew())return;
  const doc=await unpack(file,lib);
  await load(doc);message(doc.library?'已装入资产版本 '+doc.library.revision.slice(0,10)+'，可继续调节或保存。':'已校验并装入移交包。保存后将建立本地版本。');return
 }
 if(action==='card'&&ext==='json'&&file.size<=1048576&&['charaAuto.Profile','SSStudio.Shape'].includes(strictJSON(await file.text())?.format))action='profile';
 if(action==='card'){
  const data=ext==='json'?(demand(file.size<=1048576,'装配单过大。'),parseProject(await file.text())):await readCard(file);
  if(data.format!=='SVChara'){
   await lib.refresh();
   if(!confirmNew())return;
   await restorePreviousProfile(lib,data);
   await restoreMakerSources(lib,data,__CA_START__);
   await restoreHead(lib,data,__CA_START__);
   await restoreCatalogParts(lib,data,__CA_START__);
   await controls.restoreLayers(data);
   await load(data);message('已根据装配单恢复角色。');return
  }
  const {record}=await lib.add(file,'card');await useAsset(record,data);return
 }
 const {record,data,reused}=await lib.add(file,action);
 if(action==='texture'&&!state.mapTarget){
  if(workspaces.current==='catalog'&&!ui.dialog.open)await workspaces.assets.refresh();
  else await openLibrary(null,false);
 }else await useAsset(record,data);
 if(action!=='profile')message((reused?'复用已登记原件 · ':'已登记 · ')+record.name)
}
function editInput(el,gesture=false){
 const [key,id,axis]=el.dataset.edit.split(':');
 const numeric=el.type==='number'||el.type==='range';
 if(numeric){
  demand(el.value!==''&&Number.isFinite(el.valueAsNumber),'请输入有效数值。');
  demand(el.valueAsNumber>=Number(el.min)&&el.valueAsNumber<=Number(el.max),'允许范围为 '+el.min+' 到 '+el.max+'。')
 }
 const v=numeric?el.valueAsNumber:el.type==='checkbox'?el.checked:el.value;
 if(key==='light'&&id==='style'){
  if(state.inspect?.mode==='pbr')state.inspect=stage.inspect=null;
  return run('正在切换实时材质',async()=>{
   try{await change(d=>{d.light.style=v})}finally{render()}
  })
 }
 if(key==='sv'){
  if(gesture){
   if(el.type==='range')maker.updateSlider(el);
   else if(el.type==='color')el.parentElement.querySelector('code').textContent=v;
   return
  }
  return controls.edit(el,v)
 }
 if(key==='attachment')return run('调整饰物',()=>change(d=>{
  const entry=d.sv.slots[id];
  entry[axis]=Number(v);placeAccessory(d,id,recipeFor(__CA_START__,id,entry))
 }));
 if(key==='materialIndex'){state.material=Number(v);render();return}
 if(key==='sculpt')return run('检查面部网格',async()=>{
  try{await change(d=>part(d).sculpt=Number(v)<0?null:Number(v))}finally{render()}
 });
 if(key==='mode'||key==='anchor'){
  return run('检查骨骼与挂点',async()=>{
   try{
    await change(d=>{
     const p=part(d);
     if(key==='anchor'){p.anchor=v;return}
     p.mode=v;p.anchor='';
     if(v==='socket'){
      const names=state.assembly.units.get('base')?.anchors;
      demand(names?.length,'请先导入带有命名骨骼的基础模型。');p.anchor=names[0]
     }
    })
   }finally{render()}
  })
 }
 if(['value','light','shadow'].includes(key)){
  const section=key==='value'?'values':'light';
  const fields=key==='shadow'?shadowSettings(v,state.doc.light.style):{[id]:id==='svsSamples'?Number(v):v};
  if(key==='light'&&id==='backgroundColor')fields.background='custom';
  if(history.patch(section,fields,gesture)){
   stage.update(state.doc,key==='light'&&['background','backgroundColor'].includes(id)?'background':section);summary(true)
  }
 }else live(d=>{
  const p=part(d);
  if(key==='wear')controls.wear(d,id,axis,v);
  else if(key==='offset'){
   const u=part(d,id);
   if(axis==='3')u.scale=v;else u.position[+axis]=v
  }else if(key==='morph')p.morphs[id]=v;
  else if(key==='expression'){delete d.facials;(d.expression??={id:'',weight:1})[id]=v}
  else if(key==='facials')(d.facials??={})[id]=Number(v);
  else if(key==='pose')(d.pose??={})[id]=v;
  else if(key==='look')(d.look??={})[id]=v;
  else if(key==='motion')(d.motion??={speed:idle.speed})[id]=v;
  else if(key==='track'){
   const settings=d.motion??={};
   settings.speed??=idle.speed;
   if(svsPoses.some(c=>c.id===v)){d.clip=v;settings.id=''}
   else{delete d.clip;settings.id=v}
  }
  else if(key==='tint')((p.materials[id]??={}).tints??=['#ffffff','#ffffff','#ffffff'])[Number(axis)]=v;
  else if(key==='material'){
   const m=p.materials[id]??={};m[axis]=axis==='side'?Number(v):v;
   if(axis==='alphaMode'){
    m.alphaTest=v==='mask'?m.alphaTest||.5:0;
    if(v==='opaque')m.opacity=1
   }
  }
  else if(key==='scale')p.scale=v;
  else if(key==='position'||key==='rotation')p[key][id]=v;
  else throw Error('未知的调节项。')
 },gesture);
 if(gesture){
  if(el.type==='range'){
   const row=el.closest('.pv-range');
   if(row){
    const output=row.querySelector('output'),text=previewValue(el.dataset.edit,v);
    if(output.textContent!==text)output.textContent=text;
    el.style.setProperty('--at',percent(v,+el.min,+el.max))
   }else if(el.closest('.maker-param'))maker.updateSlider(el);
   else{
    const box=el.closest('.slider').querySelector('input[type=number]');box.value=v;el.style.setProperty('--at',percent(v,+el.min,+el.max))
   }
  }else if(el.type==='color'){
   el.parentElement.querySelector('code').textContent=v;
   if(el.dataset.edit==='light:backgroundColor')maker.updateBackground()
  }
  if(key==='value'||key==='expression'){
   const u=state.assembly.units.get(state.sel);
   for(const control of ui.panel.querySelectorAll('input[type=range][data-edit^="morph:"]')){
    const target=control.dataset.edit.split(':')[1];
    if(!u?.source.morphs[target])continue;
    const weight=u.source.morphs[target].value;
    control.value=weight;control.style.setProperty('--at',percent(weight,+control.min,+control.max));
    control.closest('.slider').querySelector('input[type=number]').value=Number(weight.toFixed(5))
   }
  }
 }else render()
}
async function save(action){
 const doc=state.doc,base=nameFor();stage.stop();
 if(action==='save-project'){
  download(new Blob([serializeProject(doc)],{type:'application/json'}),base+'.assembly.json');return
 }
 if(action==='save-shape'){
  download(safeJSON(exportShape(doc.values)),base+'.shape.json');return
 }
 if(action==='save-profile'){
  download(safeJSON({format:'charaAuto.Profile',version:1,light:doc.light,values:doc.values,labels:doc.labels,bindings:doc.bindings,expressions:doc.expressions,expression:doc.expression}),base+'.profile.json');return
 }
 if(action==='save-original'){
  download(await saveGameCard(doc,lib,__CA_START__,await stage.capture(true)),base+'-SVChara.png');return

 }
 const card=await saveCard(doc,await stage.capture(true));
 if(action==='save-card'){download(card,base+'.chara.png');return}
 if(action==='save-pack'){download(await pack(lib,doc,card),base+'.sss.zip');return}
 const version=await lib.save(doc,card);loadedId=version.id;atDefault=false;
 history.mark();message('已保存 '+doc.name+' · 新版本 '+version.id.slice(0,8))
}
function openRule(index){
 ruleIndex=index;
 modal('rule',index<0?'添加参数联动':'编辑参数联动',ruleHTML(state,index));refreshRule()
}
function refreshRule(){
 const target=$('#rule-targets'),kind=$('#rule-kind').value;
 target.innerHTML=targetsHTML(state.assembly.units.get(target.dataset.slot),kind,state.doc.bindings[ruleIndex])
}
async function applyRule(){
 const kind=$('#rule-kind').value,slot=$('#rule-targets').dataset.slot;
 const b={slot,key:$('#rule-key').value,kind,target:$('#rule-target').value};
 if(kind==='morph')b.target=Number(b.target);else b.axis=$('#rule-axis').value;
 const points=$('#rule-curve').value.trim();
 if(points)b.curve=strictJSON(points);
 else for(const key of ['low','center','high'])b[key]=$('#rule-'+key).valueAsNumber;
 await change(d=>{
  const same=r=>r.slot===slot&&r.kind===kind&&r.target===b.target&&(kind==='morph'||r.axis===b.axis);
  const previous=d.bindings[ruleIndex];
  if(previous?.mix&&same(previous))b.mix=true;
  demand(!d.bindings.some((r,i)=>i!==ruleIndex&&same(r)&&!(b.mix&&r.mix&&r.key!==b.key)),'目标已有关联，请编辑已有联动。');
  d.values[b.key]??=.5;
  if(previous)d.bindings[ruleIndex]=b;
  else d.bindings.push(b)
 });
 close()
}

async function act(action,ref,node){
 if(working)return;
 if(!['settings','import','export','slot-add','developer'].includes(action))closeMenu();
 if(action==='close'){close();return}
 if(action==='import-slot')return controls.action(action,ref);
 if(action==='look'){
  const {editLook:key,value}=node.dataset;
  if((state.doc.look?.[key]??lookDefaults[key])===value)return;
  live(d=>{(d.look??={})[key]=value});
  render();
  document.querySelector('#pv-panel [data-edit-look="'+key+'"][aria-pressed=true]')?.focus({preventScroll:true});
  return
 }
 if(action==='background'){
  // Background swaps touch only the light record. Preserve the active slider,
  // palette scroll, camera and motion rather than rebuilding the assembly.
  if(history.patch('light',{background:ref})){
   stage.update(state.doc,'background');summary();maker.updateBackground();
  }
  return
 }
 if(action==='fit-reference')return openReferencePanel({assembly:stage.assembly,modal,close,change,message});
 if(action==='body-cover-preview'){
  return run('切换衣物体型修正',()=>change(d=>{
   if(d.bodyCoverPreview===false)delete d.bodyCoverPreview;
   else d.bodyCoverPreview=false
  }))
 }
 if(action==='maker-reset'||action==='reset-area'){
  const page=maker.resetScope();
  if(page)return run('重置本页参数',()=>controls.resetPage(page));
  return
 }
 if(['reset-one','limit-area','item-copy','item-clear','wear-outfit','wear-shirt','wear-option','wear-reset','wear-scheme','coordinate','wear','wear-state','copy-outfits','skin-detail','set-pose','reset-facial','reset-display','reset-light','sync-hair','head-kind','face-style','copy-eye','auto-eye','eye-preset'].includes(action))
  return run('更新人物外观',()=>controls.action(action,ref));
 if(action==='maker-open'||action==='debug-tools'){
  if(!maker)return;
  if(ui.dialog.open)close();mobile();workspaces.leave();maker.open(action==='debug-tools'?'layers':undefined);return
 }
 if(action==='advanced'||action==='workspace'||action==='source-recipe'){
  const key=action==='advanced'?'assembly':action==='source-recipe'?'catalog':ref;
  const options=action==='advanced'?{tab:ref,drawer:true}:action==='source-recipe'?{slot:ref}:{};
  return run('打开工作区',()=>workspaces.enter(key,options))
 }
 if(['check-workspace','filter-results','check-report','check-target'].includes(action)){
  return run('读取验证结果',()=>workspaces.delivery.handle(action,ref))
 }
 if(action==='share-model'){
  return run('正在生成并回读 GLB',async()=>{
   let contents;
   const blob=await exportSharedGLB(state.assembly,ref,info=>{contents=info});
   download(blob,nameFor()+'-'+ref+'.glb');
   workspaces.delivery.received(ref,blob,contents);stage.invalidate()
  })
 }
 if(action==='developer'){
  setDeveloper(!state.developer);
  render();
  node.setAttribute('aria-checked',String(state.developer));
  try{localStorage.setItem(developerKey,String(state.developer))}catch{ /* Local preferences may be disabled. */ }
  return
 }
 if(action==='mobile-left'||action==='mobile-right'||action==='mobile-close'){mobile(action.split('-')[1]);return}
 if(action==='help'){modal('help','使用 charaAuto',helpHTML(lib.local));return}
 if(action==='rename'){
  modal('rename','重命名角色',stack(field('显示名称','<input id="new-name" maxlength="64" value="'+esc(state.doc.name)+'">')+
   '<div class="row actions">'+btn('close','取消')+btn('apply-name','确定','Check','','primary')+'</div>'));
  $('#new-name').select();return
 }
 if(action==='apply-name'){
  const value=$('#new-name').value.trim();live(d=>d.name=value);close();render();return
 }
 if(action==='select'){selectSlot(ref);return}
 if(action==='fold'){
  if(state.folded.has(ref))state.folded.delete(ref);else state.folded.add(ref);
  render();return
 }
 if(action==='more-items'){
  state.folded.delete('饰品');render();state.items=Math.min(20,ui.slots.querySelectorAll('[data-slot^="item"]').length+1);
  selectSlot('item'+(state.items-1));ui.slots.scrollTop=ui.slots.scrollHeight;return
 }
 if(action==='pbr-check'){
  if(state.inMaker||!['materials','light'].includes(state.tab)||!state.doc.parts.length)return;
  state.inspect=stage.inspect=state.inspect?.mode==='pbr'?null:{mode:'pbr'};
  stage.invalidate();render();ui.panel.querySelector('[data-act=pbr-check]')?.focus({preventScroll:true});return
 }
 if(action==='tab'){state.tab=ref;render(true);return}
 if(action==='slot-add'){
  if(state.sel!==ref){
   selectSlot(ref);node=ui.slots.querySelector('[data-slot="'+ref+'"] [data-act="slot-add"]')
  }
  menu(node,action);return
 }
 if(['settings','import','export'].includes(action)){menu(node,action);return}
 if(action==='save-sheet'&&sheet){download(sheet,nameFor()+'-三视图.png');return}
 if(action==='compare-frame'&&validation){$('#validation-file').click();return}
 if(action==='frame'||action==='frame-part'){stage.frame('keep',ref||undefined);return}
 if(action==='wire'){
  if(state.assemblyView?.active)return state.assemblyView.toggle('wire');
  stage.wire();$('#tools [data-act=wire]').setAttribute('aria-pressed',state.assembly.wireframe);return
 }
 if(action==='play'){
  const play=state.assembly.playing;
  if(play?.slot===state.sel&&play.index===Number(ref))stage.stop();else stage.play(state.sel,Number(ref));
  render();return
 }
 if(action==='add-rule'||action==='edit-rule'){openRule(action==='add-rule'?-1:Number(ref));return}
 if(Object.hasOwn(types,action)){filePrompt(action);return}
 const tasks={
  'validate-scene':['测量网格与画面',async()=>{
   const check=await validateScene(stage,state.doc,atDefault&&!history.dirty,s=>$('#wait-text').textContent=s);
   modal('validation','场景验证',validationHTML(check.report),true);
   validation=check;
   if(check.report.render.pixels)$('#validation-frame').append(check.canvas)
  }],
  'save-validation':['导出验证记录',async()=>download(safeJSON(validation.report),nameFor()+'-场景验证.json')],
  'save-frame':['保存实测帧',async()=>{
   const image=await new Promise(resolve=>validation.canvas.toBlob(resolve,'image/png'));
   demand(image,'无法导出当前帧。');download(image,nameFor()+'-实测帧.png')
  }],
  'maker-report':['核对头身、参数与场景',async()=>{
   download(safeJSON(foundationReview(state.doc,state.assembly,lib)),nameFor()+'-四层检查.json')
  }],
  'open-release':['核验本机发布版本',async()=>{
   if(!confirmNew())return;
   const doc=await unpack(await lib.runtime(),lib);
   demand(doc.library,'当前版本缺少资产库标识。');
   await load(doc);message('已载入本机资产版本 '+doc.library.revision.slice(0,10)+'。')
  }],
  'builtin-00':['载入内置 00 号',async()=>{
   if(!confirmNew())return;
   const doc=await installedFoundation(lib,__CA_START__);
   applyMakerIdle(doc);checkDefault(doc);await load(doc,'','default')
  }],
  'new':['从起始装配新建',()=>newCharacter()],
  'default-settings':['读取默认人物',showDefaults],
  'use-default':['装配默认人物',()=>newCharacter({requireDefault:true})],
  'set-default':['保存默认人物',()=>setDefault()],
  'clear-default':['取消版本指定',clearDefault],
  'blank':['新建空白',async()=>{if(confirmNew())await load(empty(),'','blank')}],
  'showcase':['正在渲染人物三视图',showSheet],
  'undo':['正在撤销',()=>travel(true)],'redo':['正在重做',()=>travel(false)],
  'visible':['更新可见性',()=>change(d=>{const p=part(d,ref);p.visible=!p.visible;if(d.sv?.slots?.[ref]?.visible!==undefined)d.sv.slots[ref].visible=p.visible})],
  'show-all':['恢复显示',()=>change(d=>{for(const p of d.parts){p.visible=true;p.hidden=[];if(d.sv?.slots?.[p.slot]?.visible!==undefined)d.sv.slots[p.slot].visible=true}},{frame:true})],
  'mesh':['更新网格',()=>change(d=>{
   const p=part(d),i=Number(ref);p.hidden=p.hidden.includes(i)?p.hidden.filter(n=>n!==i):[...p.hidden,i]
  })],
  'remove':['移除部件',async()=>{
   if(ref==='base'&&state.doc.parts.some(p=>p.mode!=='world'))throw Error('其他部件仍在使用此骨架，请先将它们改为场景坐标。');
   await change(d=>undress(d,ref,state.look),{frame:true,select:ref,tab:'assets'})
  }],
  'reset-transform':['重置变换',()=>change(d=>Object.assign(part(d),{position:[0,0,0],rotation:[0,0,0],scale:1}))],
  'reset-morphs':['重置形态键',()=>change(d=>part(d).morphs={})],
  'reset-material':['重置材质',()=>change(d=>delete part(d).materials[ref])],
  'pick-map':['读取贴图',()=>openLibrary(ref)],
  'clear-map':['更新贴图',()=>change(d=>{const [i,ch]=ref.split(':'),m=part(d).materials[i]??={};m[ch]=null;
   if(ch==='map'||ch==='layerMask'){delete m.layerMask;delete m.tints}
  })],
  'apply-rule':['应用联动',applyRule],
  'delete-rule':['移除联动',()=>change(d=>d.bindings.splice(Number(ref),1))],
  'audit':['逐件核对依赖和摘要',async()=>{
   lastAudit=await auditAssembly(state.doc,lib,state.assembly);
   modal('audit','角色 '+state.doc.target+' · 来源检查',auditHTML(lastAudit),true)
  }],
  'save-audit':['导出检查表',async()=>download(safeJSON(lastAudit),nameFor()+'.audit.json')],
  'library':['读取资产库',()=>openLibrary(null,true,ref==='part')],
  'history':['读取版本',showHistory],
  'record':['读取登记表',async()=>{
   const item=await lib.record(ref);
   modal('record','资产登记详情',recordHTML(item),true)
  }],
  'download-record':['导出登记表',async()=>download(safeJSON(await lib.record(ref)),ref+'.json')],
  'source':['校验原件',async()=>{const file=await lib.file(ref);download(file,file.name)}],
  'use':['装入资源',async()=>{await useAsset(lib.assets.get(ref));render()}],
  'capture':['生成截图',async()=>download(await stage.capture(),nameFor()+'-预览.png')],
  'save-model':['正在导出并重新校验模型',async()=>{
   download(await state.assembly.export(ref),nameFor()+'.'+ref);stage.invalidate();render();message('已经回读 '+ref.toUpperCase()+' 模型。')
  }],
  'revision-card':['读取卡片',async()=>download(await lib.portrait(ref),'charaAuto-'+ref.slice(0,8)+'.png')],
  'revision':['检查版本依赖',async()=>{
   if(!confirmNew())return;
   const doc=await lib.version(ref);
   await load(doc,ref);lib.head=lib.latest;
   message('已恢复此版本。下次保存将写入新版本。')
  }]
 };
 if(['save','save-card','save-project','save-shape','save-pack','save-profile','save-original'].includes(action)){
  return run('生成并校验文件',async()=>{await save(action);render()})
 }
 if(tasks[action])return run(...tasks[action])
}

document.addEventListener('click',e=>{
 const coord=e.target.closest('[data-coordinate]');
 if(coord){act('coordinate',coord.dataset.coordinate,coord).catch(failure);return}
 const node=e.target.closest('[data-act]');
 if(!node||node.disabled){
  if(!ui.menu.contains(e.target))closeMenu();
  return
 }
 act(node.dataset.act,node.dataset.ref||'',node).catch(failure)
});
ui.dialog.addEventListener('cancel',e=>{e.preventDefault();if(!working)close()});
ui.menu.addEventListener('keydown',e=>{
 if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return;
 const buttons=[...ui.menu.querySelectorAll('button:enabled')];
 if(!buttons.length)return;
 const active=buttons.indexOf(document.activeElement);
 const index=e.key==='Home'?0:e.key==='End'?buttons.length-1:
  (active+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length;
 e.preventDefault();buttons[index].focus()
});
ui.dialog.addEventListener('click',e=>{
 if(e.target!==ui.dialog||working)return;
 const r=ui.dialog.getBoundingClientRect();
 if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close()
});
ui.picker.addEventListener('change',()=>{
 const files=Array.from(ui.picker.files);if(files.length)run('正在验证文件',()=>openFiles(files,task))
});
document.addEventListener('input',e=>{
 const el=e.target;
 if(el.id==='query'){redrawLibrary();return}
 if(el.id==='param-search'){state.paramSearch=el.value;filterParameters();return}
 if(!el.dataset.edit||!['range','color'].includes(el.type)||working)return;
 try{editInput(el,true)}catch(e){failure(e)}
});
ui.panel.addEventListener('toggle',e=>{
 const d=e.target;
 if(!d.matches('.param-group')||state.paramSearch)return;
 if(d.open)state.openGroups.add(d.dataset.group);else state.openGroups.delete(d.dataset.group)
},true);
document.addEventListener('change',e=>{
 const el=e.target;
 if(el.id==='validation-file'&&validation&&el.files.length){
  const file=el.files[0];el.value='';
  return run('比对参考图',async()=>{
   validation.report.comparison=null;
   $('#validation-diff canvas')?.remove();
   $('#validation-metrics').textContent='尚未取得比对结果。';
   const diff=await compareFrame(validation,file);
   showComparison(validation.report.comparison,diff)
  })
 }
 if(el.matches('[data-item-destination]')&&el.value)return act('item-copy',el.value,el).catch(failure);
 if(el.id==='filter'){redrawLibrary();return}
 if(el.id==='rule-kind'){refreshRule();return}
 if(!el.dataset.edit||working)return;
 try{
  if(el.dataset.edit.startsWith('sv:'))return editInput(el);
  if(['range','color'].includes(el.type)){
   editInput(el,true);history.finish();summary();
   if(el.closest('.pv-range')){
    // The angle readout is already current. Keep the slider and its focus.
    if(!isLightAngle(el.dataset.edit))maker.render();
    return
   }
   if(el.closest('.maker-param')){
    ui.panel.innerHTML=inspectHTML(state);filterParameters()
   }
  }else editInput(el)
 }catch(e){render();failure(e)}
});
window.addEventListener('resize',()=>{closeMenu();if(innerWidth>860)mobile()});
window.addEventListener('beforeunload',e=>{if(history.dirty||working){e.preventDefault();e.returnValue=true}});
window.addEventListener('keydown',e=>{
 const key=e.key.toLowerCase(),ctrl=e.ctrlKey||e.metaKey;
 if(working||e.defaultPrevented)return;
 if(ui.dialog.open){if(key==='enter'&&modalKind==='rename')act('apply-name').catch(failure);return}
 if(document.querySelector('dialog[open]'))return;
 if(key==='escape'){
  if(e.isComposing||e.defaultPrevented)return;
  if(menuAnchor){const anchor=menuAnchor;closeMenu();anchor.focus()}
  else if(maker?.active)maker.dismiss();
  else if(!$('#shade').hidden)mobile();
  else if(state.assemblyView?.solo)state.assemblyView.toggle('solo');
  else {workspaces?.leave();maker?.open()}
  return
 }
 if(['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName)&&!['range','checkbox'].includes(e.target.type))return;
 if(e.altKey)return;
 if(workspaces?.current==='catalog'&&key!=='s')return;
 if(workspaces?.current==='delivery'&&!ctrl)return;
 if(maker?.active&&!ctrl&&key==='w')return;
 const cmd=ctrl?({z:e.shiftKey?'redo':'undo',y:'redo',s:'save'})[key]:({f:'frame',w:'wire'})[key];
 if(!cmd)return;
 e.preventDefault();
 if(cmd==='save'&&$('#save').disabled)return;
 act(cmd).catch(failure)
});
let dragDepth=0;
window.addEventListener('dragenter',e=>{if(e.dataTransfer?.types.includes('Files')&&!ui.dialog.open){e.preventDefault();dragDepth++;$('#drop').hidden=false}});
window.addEventListener('dragover',e=>{e.preventDefault()});
window.addEventListener('dragleave',()=>{if(--dragDepth<=0){dragDepth=0;$('#drop').hidden=true}});
window.addEventListener('drop',e=>{
 e.preventDefault();dragDepth=0;$('#drop').hidden=true;
 const files=Array.from(e.dataTransfer.files);
 if(!working&&!ui.dialog.open&&files.length)run('正在验证文件',()=>openFiles(files,'auto'))
});
async function start(){
 const welcome=globalThis.charaWelcome,site=globalThis.charaSite;
 fillIcons();
 const themes=createThemes();
 try{setDeveloper(localStorage.getItem(developerKey)==='true')}catch{setDeveloper(false)}
 try{
  await welcome.prepared;
  welcome.stage('正在准备三维视口');
  stage=new Stage($('#stage'),lib,rotate,failure,__CA_START__);
  rotate(stage.camera.quaternion);await stage.sync(state.doc);render();
  welcome.stage('正在读取本地资料库');
  await lib.init();ready=true;
  maker=createMaker(stage,state,{themes,
   openLibrary:slot=>{selectSlot(slot);act('library','part').catch(failure)}
  });
  workspaces=createWorkspaces({stage,state,maker,source:__CA_START__,render,selectSlot,act,message,mobile,
   change,run,useAsset,filePrompt,download,nameFor,controls,getRevision:()=>loadedId,
   progress:text=>$('#wait-text').textContent=text});
  if(lib.head){
   welcome.stage('正在恢复上次保存的角色');
   try{await load(await lib.version(lib.head),lib.head,'saved',true)}
   catch(e){if(site?.failed)throw e;message('保留存档，未载入当前版本。'+e.message,true)}
  }else if(lib.issues.length)message(lib.issues[0],true);
  else{
   welcome.stage('正在装配默认角色');
   try{await newCharacter({startup:true})}
   catch(e){if(site?.failed)throw e;message('默认人物未载入。'+e.message,true)}
  }
  render();await workspaces.fromHash();
  site?.finishDownloads();
  welcome.stage('正在准备首次绘制');
  await stage.firstFrame();await welcome.waitForVoice();
  await welcome.complete();
  document.body.dataset.ready='yes'
 }catch(error){
  if(site?.failed){site.fail();return}
  site?.finishDownloads();
  document.body.dataset.ready='failed';$('.signal').classList.add('off');$('#storage').textContent='启动异常';
  const text=stage?error.message:'浏览器未能创建 WebGL 2 画布。请开启硬件加速并使用新版 Chrome 或 Edge。';
  modal('error','启动未完成',stack(note(text,'warn')+btn('close','关闭提示')))
 }finally{welcome.finish()}
}
run('载入人物与资料库',start)
