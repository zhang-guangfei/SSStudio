import * as T from 'three';
import {drawScene,sceneImage} from '../Renderer/Scene/scenes.mjs';
import {backdrop,outlinePass} from '../Renderer/Materials/display.mjs';
import {SVSView} from '../../Shaders/SVS/view.mjs';
import {selectHead} from '../Engine/Face/heads.mjs';
import {initializeMaker} from '../Engine/Character/starter.mjs';
import {createEngine} from '../Engine/Character/character.mjs';
import {inspectView} from '../../Shaders/Debug/inspection-views.mjs';
import {poseBounds,getLandmarks,getMeasurements} from '../Engine/Measurement/geometry.mjs';
import {getSurfaceLandmarks,projectLandmarks,referenceCamera,calibrateView,fitReference} from '../Engine/Measurement/fit.mjs';
import {readRuntime} from '../IO/Packages/runtime-package.mjs';
import {assetBytes} from '../IO/Packages/assets.mjs';
import {Assembly} from '../Engine/Assembly/assembly.mjs';
import {Compositor} from '../Renderer/Materials/compositor.mjs';
import {demand,references,isObject} from '../Shared/document.mjs';
import {sha} from '../Storage/library.mjs';
import {extension} from './Validation/inspection.mjs';
import {defaultSV,saveCard,saveGameCard,switchCoordinate} from '../IO/Cards/cards.mjs';
import {dress,recolor,recipeFor,hairSlots,clothesSlots,wearCard,selectGarment} from '../Engine/Clothes/wardrobe.mjs';
import {paintLook} from '../Engine/Character/styles.mjs';
import {paintSkin} from '../Engine/Body/skin.mjs';


// No editor state, catalog writes or UI event handlers. The byte source
// can be the embedded package or a Uint8Array supplied by a web client.
export function createBrowserEngine(source){
 let cached;
 return createEngine({
  async loadPreset(id){
   demand(id==='0000'&&source?.runtime,'当前版本没有这个内置人物 · '+id);
   cached??=assetBytes(source.runtime).then(bytes=>readRuntime(bytes)).catch(error=>{cached=null;throw error});
   const raw=await cached,pending=new Map(raw.pending);
   const doc=await initializeMaker(structuredClone(raw.doc),source,memoryLibrary(pending));
   return {doc,pending,hair:source.hair,looks:source.looks,svCard:source.svCard,startupFace:source.startupFace,svsShaders:source.svsShaders}
  },
  createBackend
 })
}

function wardrobe(start,lib,reference){
 const {looks}=start;
 const item=slot=>/^item(?:[0-9]|1[0-9])$/.test(slot);
 const groups={hair:slot=>hairSlots.includes(slot),clothes:slot=>clothesSlots.includes(slot),items:item};
 const current=(d,slot)=>d.parts.find(p=>p.slot===slot);
 function visible(d,slot,on){
  const p=current(d,slot);
  if(!p)return;
  p.visible=on;
  const setting=d.sv.slots[slot];
  if(setting?.visible!==undefined)setting.visible=on
 }
 return {
  getStyles:()=>looks.catalog.map(({slot,selection,name,category,default:initial})=>
   ({slot,id:selection,name,default:!!initial,...(item(slot)?{type:category}:{})})),
  async style(d,group,selection){
   if(group==='head'){
    await selectHead(lib,d,start,selection.id);return
   }
   // Validate all IDs before decoding a model or changing the draft.
   const changes=Object.entries(selection).map(([slot,id])=>{
    demand(groups[group](slot),'部件槽位不匹配 · '+slot);
    if(id===null)return {slot};
    const recipe=recipeFor(start,slot,item(slot)?id:{id});
    demand(recipe,'当前预设未登记该款式 · '+slot);
    return {slot,recipe}
   });
   for(const {slot,recipe} of changes){
    if(!recipe){visible(d,slot,false);continue}
    if(group==='clothes')selectGarment(d,start,slot,recipe);
    if(current(d,slot)?.asset!==recipe.p.asset||d.sv.slots[slot]?.id!==recipe.selection||
      item(slot)&&d.sv.slots[slot]?.type!==recipe.category)
     await dress(d,slot,recipe,start,lib,reference);
    visible(d,slot,true);
   }
  },
  colors(d,selection){
   for(const [slot,colors] of Object.entries(selection)){
    const p=current(d,slot),setting=d.sv.slots[slot];
    demand(p&&setting&&isObject(colors),'请先装配对应部件 · '+slot);
    const allowed=hairSlots.includes(slot)?['color','startColor','endColor','glossColor']:
     p.materials[0]?.tints?['color','color2','color3','color4']:['color'];
    for(const [key,color] of Object.entries(colors)){
     demand(allowed.includes(key)&&typeof color==='string'&&/^#[0-9a-f]{6}$/i.test(color),'部件颜色无效 · '+slot+'.'+key);
     setting[key]=color
    }
    recolor(d,slot,reference)
   }
  }
 }
}

// Reuse wardrobe.dress() with an in-memory, per-instance file registry.
function memoryLibrary(pending){
 return {
  assets:pending,
  async prepare(file,kind){return {file,kind,record:{id:await sha(file)+'.'+extension(file.name)}}},
  register(entry){pending.set(entry.record.id,entry)},
  async add(file,kind){
   const entry=await this.prepare(file,kind);
   this.register(entry);return entry
  },
  check(d){for(const id of references(d))demand(pending.has(id),'缺少资产 · '+id)},
  async file(id,kind){
   const entry=pending.get(id);demand(entry?.kind===kind,'资产类型错误 · '+id);
   return entry.file
  }
 }
}
async function createBackend(start,doc){
 const {pending,looks}=start;
 const lib=memoryLibrary(pending);
 const assembly=new Assembly(lib,looks);
 const hasLooks=looks?.catalog&&doc.sv?.slots&&looks.base===doc.parts.find(p=>p.slot==='base')?.asset;
 async function coordinate(d,index){
  // Save edits into an instance-local card copy before loading another
  // outfit. Keep the original values in the draft at full JS precision.
  const {file,sv}=await switchCoordinate(d,lib,start,index);
  // Compiled maps belong to the source card, before maker preset changes.
  const missing=[],ref=defaultSV(start);
  d.sv=sv;
  await wearCard(d,start,lib,ref,missing);
  await paintSkin(d,start,lib,missing);
  await paintLook({lib,assembly},d,start,{...ref,width:looks.values['face-1'],height:looks.values['face-2']},null,missing);
  d.card=(await lib.add(file,'card')).record.id;
  return [...new Set(missing)]
 }
 let renderer,framing,svs,outlines;
 function initRenderer(){
  if(renderer)return;
  renderer=new T.WebGLRenderer({antialias:true,alpha:true});
  renderer.setSize(768,1024,false);outlines=outlinePass();
  renderer.toneMapping=({aces:T.ACESFilmicToneMapping,neutral:T.NeutralToneMapping,none:T.LinearToneMapping})[doc.light.tone];
  renderer.toneMappingExposure=doc.light.exposure;
  assembly.compositor=new Compositor(renderer);svs=new SVSView(renderer,start)
 }
 async function sync(candidate){
  // Tint layers are part of the exported diffuse textures. They also need
  // a compositor when the first operation is exportGLB(), without capture().
  if(candidate.parts.some(p=>Object.values(p.materials).some(m=>m.layerMask)))initRenderer();
  await assembly.sync(candidate);
  demand(!assembly.warnings.length,assembly.warnings.join('，'));
  // A full reset still references the initial card after a coordinate change.
  for(const [id,entry] of pending)if(entry.kind==='card'&&id!==candidate.card&&id!==doc.card)pending.delete(id);
  return assembly.plan
 }
 const scene=new T.Scene();
 scene.add(assembly.group);
 const fill=new T.HemisphereLight(0xf7fbff,0xf1e7df,doc.light.environment);
 scene.add(fill);
 const az=T.MathUtils.degToRad(doc.light.azimuth),el=T.MathUtils.degToRad(doc.light.elevation);
 const dirs={key:[-Math.cos(el)*Math.sin(az),Math.sin(el),Math.cos(el)*Math.cos(az)],
  fill:[.8,.24,.55],rim:[.24,.71,-1]};
 for(const [key,dir] of Object.entries(dirs)){
  const lamp=new T.DirectionalLight(doc.light[key+'Color'],doc.light[key]);
  lamp.position.fromArray(dir);scene.add(lamp)
 }
 const dispose=()=>{
  outlines?.dispose();svs?.dispose();assembly.dispose();scene.clear();renderer?.dispose();renderer?.forceContextLoss()
 };
 try{
  await sync(doc);
  framing=poseBounds(assembly.group)
 }catch(error){dispose();throw error}
 const directions={front:0,side:1,right:1,back:2,left:3};
 async function capture(view,{mode='preview',slot,bone}={}){
  demand(Object.hasOwn(directions,view),'未知机位 · '+view);
  demand(['preview','solid','wireframe','skeleton','weights'].includes(mode),'未知检查模式 · '+mode);
  initRenderer();
  // Freeze scale and centre at creation so before/after renders can be
  // measured without camera auto-fit cancelling a change in height.
  const center=framing.getCenter(new T.Vector3()),s=framing.getSize(new T.Vector3());
  const half=Math.max(s.y,Math.max(s.x,s.z)*4/3)*.61;
  const cam=new T.OrthographicCamera(-half*.75,half*.75,half,-half,.001,half*10);
  const angle=directions[view]*Math.PI/2;
  cam.position.copy(center).addScaledVector(new T.Vector3(Math.sin(angle),0,Math.cos(angle)),half*5);
  cam.lookAt(center);
  const bg=mode==='preview'&&sceneImage(assembly.doc.light.background);
  let output=renderer.domElement;
  renderer.setClearColor(bg?0:backdrop(assembly.doc.light),bg?0:1);
  const draw=()=>renderer.render(scene,cam);
  assembly.setViewpoint(cam.position);
  try{
   if(mode==='preview'){
    await svs.prepare(assembly.doc);
    if(!svs.render(scene,cam,assembly)){
     if(bg?.decode)await bg.decode();
     outlines.draw(renderer,scene,cam,assembly);
     if(bg){
      output=document.createElement('canvas');output.width=768;output.height=1024;
      const ctx=output.getContext('2d');drawScene(ctx,bg,768,1024);
      ctx.drawImage(renderer.domElement,0,0)
     }
    }
   }else inspectView(scene,assembly,{mode,slot,bone},draw);
  }finally{assembly.setViewpoint(null)}
  demand(!renderer.getContext().isContextLost(),'无法生成检查图。');
  return new Promise((ok,fail)=>output.toBlob(
   blob=>blob?ok(blob):fail(Error('无法生成 PNG。')),'image/png'))
 }
 return {
  get rig(){return assembly.rig},
  ...(hasLooks?wardrobe(start,lib,doc.sv):{}),
  ...(hasLooks&&start.svCard?{coordinate}:{}),
  sync,
  apply:(candidate,plan)=>assembly.apply(candidate,plan),
  sample:seconds=>({...assembly.sample(seconds),seconds,period:assembly.motionLayer.period}),
  getLandmarks:()=>getLandmarks(assembly),getMeasurements:()=>getMeasurements(assembly),
  getSurfaceLandmarks:()=>getSurfaceLandmarks(assembly),
  projectLandmarks:(view,calibration)=>projectLandmarks(assembly,view,calibration??referenceCamera(framing,view)),
  calibrateView:(view,points)=>calibrateView(assembly,view,points),
  fitReference:(target,options)=>fitReference(assembly,target,options),
  capture,exportCard:async d=>saveCard(d,await capture('front')),
  exportSVChara:async d=>{
   demand(d.card||start.svCard,'当前预设未提供 SVChara 底卡。');
   return saveGameCard(d,lib,start,await capture('front'))
  },
  exportModel:format=>assembly.export(format),dispose
 }
}
