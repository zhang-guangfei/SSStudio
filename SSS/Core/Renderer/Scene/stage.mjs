import {SVSView} from '../../../Shaders/SVS/view.mjs';
import {mainLight,studioOrientation} from '../Lighting/light.mjs';
import {shaderFor} from '../../../Shaders/Registry/index.mjs';
import {normalizeBackground,studios} from '../Lighting/studios.mjs';
import {sceneImage,drawScene} from './scenes.mjs';
import {bodyInspection,partInspection,outlinePass,backdrop} from '../Materials/display.mjs';
import {inspectView} from '../../../Shaders/Debug/inspection-views.mjs';
import {createPedestal,pedestalRadius} from './pedestal.mjs';
import {poseBounds} from '../../Engine/Measurement/geometry.mjs';
import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {Assembly} from '../../Engine/Assembly/assembly.mjs';
import {HeadFollow} from '../../Engine/Motion/head-follow.mjs';
import {GarmentCache} from '../../Engine/Clothes/garment-cache.mjs';
import {Compositor} from '../Materials/compositor.mjs';
import {demand} from '../../Shared/document.mjs';

const V=T.Vector3,deg=T.MathUtils.degToRad;
import {directions,fov,fullBodyFront,fitDistance,portraitNear} from '../Camera/framing.mjs';
const tones={aces:T.ACESFilmicToneMapping,neutral:T.NeutralToneMapping,none:T.LinearToneMapping};

const blobPNG=canvas=>new Promise((ok,fail)=>canvas.toBlob(blob=>blob?ok(blob):fail(Error('画布导出失败。')),'image/png'));

const columns=[['front','正面'],['right','右侧'],['back','背面']];
const panelWidth=1024,panelHeight=1536;
function sheetCanvas(background){
 const canvas=document.createElement('canvas');
 canvas.width=panelWidth*columns.length;canvas.height=panelHeight+128;
 const ctx=canvas.getContext('2d'),dark=new T.Color(background).getHSL({}).l<.2;
 demand(ctx,'无法创建展示图画布。');
 ctx.fillStyle=background;ctx.fillRect(0,0,canvas.width,panelHeight);
 ctx.fillStyle=dark?'#26313f':'#ffffff';ctx.fillRect(0,panelHeight,canvas.width,128);
 ctx.fillStyle=dark?'#627282':'#d3dee6';ctx.fillRect(0,panelHeight,canvas.width,2);
 ctx.textAlign='center';ctx.textBaseline='middle';
 ctx.font='600 38px "Microsoft YaHei UI","PingFang SC",sans-serif';
 for(const [i,[,label]] of columns.entries()){
  const x=(i+.5)*panelWidth;
  ctx.fillStyle=dark?'#64d9cb':'#10877f';ctx.fillRect(x-32,panelHeight-2,64,6);
  ctx.fillStyle=dark?'#f5f8fa':'#1b3040';ctx.fillText(label,x,panelHeight+64)
 }
 ctx.font='600 32px "Segoe UI",sans-serif';ctx.textAlign='right';
 ctx.fillStyle=dark?'#93cfc9':'#126e70';ctx.fillText('charaAuto',canvas.width-56,panelHeight+64);
 return ctx
}

export class Stage {
 constructor(mount,lib,rotate,onError,source){
  this.onError=onError;
  this.outlines=outlinePass();this.paused=false;this.timeline=0;
  this.mount=mount;this.assembly=new Assembly(lib,source?.looks);this.scene=new T.Scene();
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)this.assembly.headFollow=new HeadFollow();
  this.scene.add(this.assembly.group);
  // Assembly.apply, sample and animate already finish the live pose, including
  // hair contacts. The stage has an identity root. Update lights, grid and
  // any temporary drawing helpers without walking every joint again on
  // camera-only frames or repeating that work for the outline pass.
  this.scene.matrixWorldAutoUpdate=false;
  this.scene.onBeforeRender=()=>{
   for(const child of this.scene.children)if(child!==this.assembly.group)child.updateMatrixWorld()
  };
  this.camera=new T.PerspectiveCamera(fov,1,.001,1000);this.camera.position.z=5;
  const renderer=this.renderer=new T.WebGLRenderer({alpha:true,antialias:true,powerPreference:'high-performance',preserveDrawingBuffer:false});
  this.assembly.compositor=new Compositor(renderer);this.assembly.cachePalettes=true;
  const catalog=source?.looks?.catalog?Object.fromEntries(source.looks.catalog
   .filter(r=>r.p.mode==='skin').map(r=>[r.p.asset,r])):source?.svsShaders?.cloth?.garments;
  if(catalog)this.assembly.garments=new GarmentCache(catalog,navigator.deviceMemory>=8?512*1024**2:96*1024**2);
  this.svs=new SVSView(renderer,source,status=>{
   const notice=document.querySelector('[data-svs-info]');
   if(notice)notice.textContent=status
  });
  renderer.outputColorSpace=T.SRGBColorSpace;
  renderer.setClearColor(0,0);
  renderer.domElement.setAttribute('aria-label','三维模型视口');
  renderer.domElement.addEventListener('webglcontextlost',e=>{e.preventDefault();onError('显卡上下文已丢失，请保存装配单，等待浏览器恢复。')});
  renderer.domElement.addEventListener('webglcontextrestored',()=>{
   this.svs.invalidate();this.pedestal.invalidate();
   this.assembly.compositor.reset();if(this.assembly.doc)this.assembly.apply(this.assembly.doc);this.invalidate()
  });
  mount.prepend(renderer.domElement);
  const controls=this.controls=new OrbitControls(this.camera,renderer.domElement);
  // OrbitControls applies pointer deltas synchronously. Queue one frame per
  // burst of changes, without accumulating a tail of damped camera motion.
  controls.enableDamping=false;controls.screenSpacePanning=true;
  this.rotate=rotate;
  controls.addEventListener('change',()=>{this.cameraChanged=true;this.invalidate()});
  const hemisphere=new T.HemisphereLight(0xf7fbff,0xf1e7df,1);
  const [key,fill,rim]=Array.from({length:3},()=>new T.DirectionalLight());
  renderer.shadowMap.type=T.PCFSoftShadowMap;
  key.shadow.mapSize.set(1024,1024);
  Object.assign(key.shadow.camera,{left:-.23,right:.23,top:.23,bottom:-.23,near:.04,far:2});
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.bias=-.0004;key.shadow.normalBias=.0007;
  this.scene.add(key.target);
  this.lights={hemisphere,key,fill,rim};this.sun=new V();this.lightBasis=new T.Matrix3();
  this.scene.add(hemisphere,key,fill,rim);
  const grid=this.grid=new T.GridHelper(6,48,0x7ba5b5,0x8fa7ba);
  grid.material.transparent=true;grid.material.opacity=.32;grid.material.depthWrite=false;grid.visible=false;
  this.scene.add(grid);
  this.pedestal=createPedestal(renderer);
  this.resizeObserver=new ResizeObserver(()=>this.size());
  this.resizeObserver.observe(mount);this.size();
  this.frameTime=performance.now()
 }
 invalidate(){
  if(this.raf||this.disposed||this.suspended)return;
  this.raf=requestAnimationFrame(now=>{
   this.raf=null;
   if(this.suspended)return;
   const dt=Math.max(0,Math.min((now-this.frameTime)/1000,.1));this.frameTime=now;
   const sampling=!this.physicsDebug?.paused&&!this.assembly.mixer&&!this.paused&&this.period>0;
   this.assembly.setViewpoint((this.solo?.camera??this.camera).position,sampling,dt);
   if(this.physicsDebug?.paused){/* The developer panel owns the fixed step. */}
   else if(this.assembly.mixer){this.assembly.animate(dt);this.invalidate()}
   else if(sampling){
    this.timeline=(this.timeline+dt)%this.period;
    this.assembly.sample(this.timeline,true,dt);this.onTime?.(this.timeline,this.period);this.invalidate()
   }
   // Finish both eye and head motion after input stops, even on pause.
   if(this.assembly.lookActive&&!this.assembly.mixer)this.invalidate();
   if(this.cameraChanged){
    this.cameraChanged=false;
    if(this.cameraFeedback)this.cameraFeedback();
    else this.rotate(this.camera.quaternion)
   }
   this.previewGeometry(()=>{
    const render=()=>this.renderer.render(this.scene,this.camera);
    if(this.isolateBody)bodyInspection(this.assembly,()=>this.draw(this.camera,this.controls.target,undefined,true));
    else if(this.inspect){
     try{inspectView(this.scene,this.assembly,this.inspect,render)}
     catch(e){this.inspect=null;render()}
    }else this.draw(this.camera,this.controls.target,this.solo?.unit.slot)
   });
   this.physicsDebug?.draw()
  })
 }
 previewGeometry(draw){
  const unit=this.solo?.unit;
  return unit&&this.assembly.units.get(unit.slot)===unit?partInspection(this.assembly,unit,draw):draw()
 }
 async firstFrame(){
  if(this.suspended||this.disposed||!this.assembly.units.size)return;
  if(this.svs.pass){
   this.suspended=true;
   try{
    this.camera.updateMatrixWorld(true);
    const basis=studioOrientation(this.camera,this.lightBasis);
    this.orientLights(this.assembly.doc.light,basis);
    await this.svs.warmup(this.scene,this.camera,this.assembly,basis,this.sun)
   }catch(e){this.fallback(e)}
   finally{this.suspended=false}
   this.size()
  }
  this.invalidate();
  // Insert a fence after the scheduled draw. Poll without blocking or
  // delaying the next frame. Background tabs can stop receiving frames.
  const gl=this.renderer.getContext();
  if(document.hidden||gl.isContextLost())return;
  await new Promise(resolve=>{
   let id,fence;
   const done=()=>{
    document.removeEventListener('visibilitychange',done);
    clearTimeout(timeout);
    if(fence)gl.deleteSync(fence);
    cancelAnimationFrame(id);resolve()
   };
   const poll=()=>{
    if(fence&&!gl.isContextLost()&&gl.clientWaitSync(fence,0,0)===gl.TIMEOUT_EXPIRED){
     id=requestAnimationFrame(poll)
    }else done()
   };
   const timeout=setTimeout(done,5000);
   document.addEventListener('visibilitychange',done);
   id=requestAnimationFrame(()=>{
    fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
    if(fence)gl.flush();
    id=requestAnimationFrame(poll)
   })
  })
 }
 // Keep the original orbit for screenshots and for returning to the outfit.
 isolatePart(unit){
  if(this.solo?.unit===unit)return;
  const {camera,controls}=this;
  if(unit){
   this.solo??={camera:camera.clone(),target:controls.target.clone(),trackHead:this.trackHead,
    min:controls.minDistance,max:controls.maxDistance};
   this.solo.unit=unit;
   this.frame('keep')
  }else if(this.solo){
   const {camera:previous,target,trackHead,min,max}=this.solo;
   this.solo=null;
   this.trackHead=trackHead;
   controls.minDistance=min;controls.maxDistance=max;controls.target.copy(target);
   camera.position.copy(previous.position);camera.near=previous.near;camera.far=previous.far;
   camera.updateProjectionMatrix();controls.update();controls.saveState()
  }
  this.invalidate()
 }
 draw(camera=this.camera,target=this.controls.target,soloSlot,bodyOnly=false){
  if(camera.isPerspectiveCamera&&this.hasPortrait()){
   const scale=this.assembly.units.get('base')?.node.scale.x||1;
   const near=portraitNear(camera.position.distanceTo(target),scale);
   if(Math.abs(near-camera.near)>1e-7){
    camera.near=near;camera.updateProjectionMatrix()
   }
  }
  camera.updateMatrixWorld(true);
  const basis=studioOrientation(camera,this.lightBasis);
  if(this.assembly.doc)this.orientLights(this.assembly.doc.light,basis);
  const studio=normalizeBackground(this.assembly.doc?.light.background);
  const display=!soloSlot&&!this.inspect&&!this.assembly.wireframe&&this.hasPortrait()&&
   this.pedestal.prepare(this.assembly,studio,camera,basis,bodyOnly)?this.pedestal:null;
  if(shaderFor(this.assembly.doc?.light.style).portrait){
   try{if(this.svs.render(this.scene,camera,this.assembly,display,basis,this.sun,soloSlot))return}
   catch(e){this.fallback(e)}
  }
  this.outlines.draw(this.renderer,this.scene,camera,this.assembly);
  display?.draw(camera)
 }
 fallback(error){
  this.svs.dispose();
  const msg='SVS 渲染异常，已使用基础材质 · '+(error.message||error);
  this.svs.report(msg);this.onError(msg)
 }
 size(){
  // Keep the last actual viewport for captures while a workspace covers it.
  if(this.suspended)return;
  const w=Math.max(1,this.mount.clientWidth),h=Math.max(1,this.mount.clientHeight);
  this.renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2,Math.sqrt(4800000/w/h)));
  this.renderer.setSize(w,h,false);this.camera.aspect=w/h;this.camera.updateProjectionMatrix();
  if(this.lastAspect&&this.assembly.units.size&&Math.abs(this.lastAspect-w/h)>.3){
   const portrait=this.trackHead&&this.hasPortrait()&&this.mount.closest('#app.maker');
   this.frame('keep',portrait?this.trackHead:undefined)
  }
  this.lastAspect=w/h;this.invalidate()
 }
 orientLights(s,basis){
  const {key,fill,rim}=this.lights;
  mainLight(s,basis,this.sun);
  key.position.copy(this.sun).add(key.target.position);
  fill.position.set(.8,.24,.55).applyMatrix3(basis);
  rim.position.set(.24,.71,-1).applyMatrix3(basis);
  shaderFor(s.style).orient?.(this.assembly.units,this.sun,fill.position)
 }
 light(s){
  const {hemisphere,key,fill,rim}=this.lights;
  if(s.fov!==this.camera.fov){
   const toCamera=this.camera.position.clone().sub(this.controls.target);
   const ratio=Math.tan(deg(this.camera.fov/2))/Math.tan(deg(s.fov/2));
   this.camera.fov=s.fov;this.camera.updateProjectionMatrix();
   this.camera.position.copy(this.controls.target).addScaledVector(toCamera,ratio);
   this.controls.update()
  }
  hemisphere.intensity=s.environment;
  const head=this.assembly.units.get('head'),hair=['front','back'].map(k=>this.assembly.units.get(k));
  const shadow=!!(s.shadowMode!=='none'&&this.hasPortrait()&&head&&
   hair.some(u=>u?.meshes[0]?.visible&&u.settings[0]?.active?.map));
  this.renderer.shadowMap.enabled=key.castShadow=shadow;
  key.target.position.set(0,0,0);
  if(shadow){
   head.node.getWorldPosition(key.target.position);key.target.position.y+=.105;
  }
  for(const unit of hair)if(unit?.meshes[0])unit.meshes[0].castShadow=shadow;
  if(head?.meshes[0])head.meshes[0].receiveShadow=shadow;
  this.camera.updateMatrixWorld(true);this.orientLights(s,studioOrientation(this.camera,this.lightBasis));
  for(const [k,l] of Object.entries({key,fill,rim})){l.intensity=s[k];l.color.set(s[k+'Color'])}
  this.renderer.toneMapping=tones[s.tone];this.renderer.toneMappingExposure=s.exposure;
  this.updateBackdrop(s)
 }
 updateBackdrop(s){
  const background=normalizeBackground(s.background);
  this.mount.parentElement.dataset.background=background;
  this.background=backdrop(s);
  this.mount.parentElement.style.setProperty('--ca-background',this.background);
  const image=sceneImage(background);
  if(image!==this.backImage){
   this.backImage=image;
   if(image?.decode&&!image.naturalWidth)image.decode().then(()=>{
    if(this.backImage===image)this.invalidate()
   }).catch(()=>this.onError('场景图片未能载入。'));
   const viewport=this.mount.parentElement;
   viewport.classList.toggle('with-scene',!!image);
   viewport.classList.toggle('with-studio',image instanceof HTMLCanvasElement);
   viewport.style.setProperty('--ca-image',studios[background]?.css??(image?'url("'+image.src+'")':'none'))
  }
  this.grid.visible=!!this.assembly.units.size&&!image&&!this.mount.closest('#app:not(.maker)');
  this.controls.enabled=!!this.assembly.units.size;
  this.invalidate()
 }
 bounds(slot){
  const root=slot?this.assembly.units.get(slot)?.node:this.assembly.group;
  const bounds=new T.Box3(),temp=new T.Box3();
  if(!root)return bounds;
  root.updateWorldMatrix(true,true);
  root.traverseVisible(m=>{
   if(!m.isMesh)return;
   if(m.isSkinnedMesh||m.isInstancedMesh){
    m.computeBoundingBox();temp.copy(m.boundingBox)
   }else{
    if(!m.geometry.boundingBox)m.geometry.computeBoundingBox();
    temp.copy(m.geometry.boundingBox)
   }
   bounds.union(temp.applyMatrix4(m.matrixWorld))
  });
  return bounds
 }
 // A full model import may not have a separate head. Preserve fit-to-model
 // framing there and in the advanced workspace.
 initialView(){return this.hasPortrait()&&this.mount.closest('#app.maker')?'bust':'front'}
 hasPortrait(){
  const doc=this.assembly.doc;
  return doc?.library?.id==='samples-0000'&&doc.parts.some(p=>p.slot==='head'&&p.visible)
 }
 portraitAnchor(){
  if(!this.trackHead||!this.hasPortrait())return;
  const head=this.assembly.units.get('head')?.node;
  const joint=head?.parent;
  if(!joint||joint===this.assembly.group)return;
  return {joint,position:joint.getWorldPosition(new V())}
 }
 followPortrait(previous){
  if(!previous)return;
  const next=this.portraitAnchor();
  if(next?.joint!==previous.joint)return;
  // Translate the orbit as a whole. Keep the user's angle, distance and pan.
  const shift=next.position.sub(previous.position);
  if(shift.lengthSq()<1e-16)return;
  this.controls.target.add(shift);this.camera.position.add(shift);
  this.controls.update()
 }
 frame(view='front',slot=this.solo?.unit.slot){
  if(view==='bust'||slot==='bust'){
   const head=this.bounds('head');
   if(!head.isEmpty()){
    const center=head.getCenter(new V()),size=head.getSize(new V());
    const {camera,controls}=this,span=Math.max(size.y,size.x,1e-5);
    center.y-=span*.42;
    const half=Math.max(span*1.14,span*.68/camera.aspect);
    const distance=half/Math.tan(deg(camera.fov/2))+size.z*.5;
    // Keep enough depth precision for thin facial decals at portrait distance.
    camera.near=span*.025;camera.far=span*800;
    const dir=view==='keep'?camera.position.clone().sub(controls.target).normalize():new V(0,0,1);
    camera.position.copy(center).addScaledVector(dir,distance);
    camera.lookAt(center);camera.updateProjectionMatrix();
    controls.target.copy(center);controls.minDistance=span*.03;controls.maxDistance=span*240;
    this.trackHead='bust';
    controls.update();controls.saveState();this.invalidate();return
   }
  }
  const box=this.previewGeometry(()=>this.bounds(slot));if(box.isEmpty())return;
  this.trackHead=slot==='head'?'head':null;
  const center=box.getCenter(new V()),size=box.getSize(new V());
  const camera=this.camera,controls=this.controls;
  const dir=view==='keep'?camera.position.clone().sub(controls.target).normalize():new V(...(directions[view]||directions.front)).normalize();
  const portrait=this.hasPortrait();
  const fullPreview=portrait&&!slot&&this.mount.closest('#app.maker');
  if(fullPreview&&view==='front')fullBodyFront(dir);
  let fit=fitDistance(camera,size,dir,camera.aspect)*(portrait&&slot==='head'?1.1:1);
  if(fullPreview){
   // Keep the near rim of the studio plinth visible on short screens.
   const height=Math.max(1,this.mount.clientHeight);
   const bottom=Math.min(.29,(height<560?77:115)/height),tan=Math.tan(deg(camera.fov/2));
   const rim=pedestalRadius+.05; // Include the foot-to-model centre offset.
   // Fit the head and rim inside the portrait viewport as well.
   const tilt=Math.max(0,dir.y),flat=Math.hypot(dir.x,dir.z);
   const above=.5-Math.min(.18,65/height),below=.5-bottom;
   const head=size.y/2,foot=head+.061;
   const top=(head+.14*tilt)/(2*tan*above)+.12;
   const low=(foot*flat+rim*tilt)/(2*tan*below)+rim*flat-foot*tilt;
   const drop=Math.max(0,(low-top)*2*tan*above*below/(above+below));
   fit=Math.max(fit,top+drop/(2*tan*above),low-drop/(2*tan*below));
   const widthFit=Math.hypot(pedestalRadius,(rim+.04)/(camera.aspect*tan));
   fit=Math.max(fit,widthFit);
   center.y-=drop;
  }
  const span=Math.max(size.x,size.y,size.z,1e-7);
  camera.near=span/(portrait?100:5000);camera.far=span*200;
  camera.position.copy(center).addScaledVector(dir,fit);
  camera.lookAt(center);camera.updateProjectionMatrix();
  controls.target.copy(center);controls.minDistance=span*.025;controls.maxDistance=span*50;
  controls.update();controls.saveState();
  if(!slot){
   this.grid.position.set(center.x,box.min.y-span*.003,center.z);
   this.grid.scale.setScalar(span*.75)
  }
  this.invalidate()
 }
 get period(){return this.assembly.motionLayer?.period||0}
 seek(time){
  this.paused=true;
  this.timeline=T.MathUtils.clamp(time,0,this.period);
  this.assembly.sample(this.timeline);this.onTime?.(this.timeline,this.period);this.invalidate()
 }
 togglePlay(){
  this.paused=!this.paused;this.frameTime=performance.now();this.invalidate()
 }
 motionChanged(doc,reframe){
  const track=doc.clip||doc.motion?.id||'';
  if(reframe||track!==this.track){
   this.paused=false;this.timeline=0;this.track=track;this.frameTime=performance.now()
  }
  if(this.timeline&&this.period)this.assembly.sample(this.timeline);
  if(!this.period)this.timeline=0
 }
 async sync(doc,reframe=false){
  const before=this.assembly.units.size;
  if(reframe){
   this.assembly.headFollow?.reset();
   this.assembly.viewpoint=null
  }
  const anchor=reframe||this.assembly.doc?.look?.head!==doc.look?.head?null:this.portraitAnchor();
  await this.assembly.sync(doc);this.motionChanged(doc,reframe);
  try{await this.svs.prepare(doc)}catch(e){this.fallback(e)}
  this.followPortrait(anchor);
  this.light(doc.light);
  if(reframe||!before){
   const view=this.initialView();
   this.frame(view);this.onReframe?.(view)
  }
  this.invalidate()
 }
 update(doc,section){
  if(section==='background'){
   this.assembly.doc=doc;this.updateBackdrop(doc.light);return
  }
  if(section==='light'){
   this.assembly.stop();this.assembly.relight(doc);this.light(doc.light);return
  }
  const anchor=this.assembly.doc?.look?.head!==doc.look?.head?null:this.portraitAnchor();
  this.assembly.stop();this.assembly.apply(doc,undefined,section==='values');this.motionChanged(doc,false);
  this.followPortrait(anchor);this.light(doc.light)
 }
 play(slot,index){this.assembly.play(slot,index);this.frameTime=performance.now();this.invalidate()}
 stop(){this.assembly.stop();this.invalidate()}
 wire(){this.assembly.setWire(!this.assembly.wireframe);this.invalidate()}
 async showcase(){
  const {assembly,renderer,scene,grid}=this;
  demand(assembly.visible,'没有可见网格，请检查部件的显示状态。');
  const box=poseBounds(assembly.group),center=box.getCenter(new V()),span=box.getSize(new V());
  const extent=Math.max(span.y,Math.max(span.x,span.z)*panelHeight/panelWidth);
  demand(Number.isFinite(extent)&&extent>0,'当前模型没有有效的展示范围。');
  // All three orthographic views share a single scale and world-space center.
  const halfH=extent/.9/2,halfW=halfH*panelWidth/panelHeight;
  const camera=new T.OrthographicCamera(-halfW,halfW,halfH,-halfH,0,extent*4);
  const ctx=sheetCanvas(this.background);
  if(this.backImage){
   const image=this.backImage;
   if(image.decode)await image.decode();
   if(!(image instanceof HTMLCanvasElement))drawScene(ctx,image,ctx.canvas.width,panelHeight)
  }
  const size=renderer.getSize(new T.Vector2()),ratio=renderer.getPixelRatio();
  const viewport=renderer.getViewport(new T.Vector4()),show=grid.visible,wire=assembly.wireframe;
  try{
   if(this.physicsDebug)this.physicsDebug.suppressed=true;
   grid.visible=false;if(wire)assembly.setWire(false);
   renderer.setDrawingBufferSize(panelWidth,panelHeight,1);
   // Finish every view synchronously before the next animation tick.
   for(const [i,[key]] of columns.entries()){
    camera.position.copy(center).addScaledVector(new V(...directions[key]),extent*2);
    camera.lookAt(center);this.draw(camera);
    demand(!renderer.getContext().isContextLost(),'显卡上下文已丢失，请稍后再试。');
    if(this.backImage instanceof HTMLCanvasElement){
     ctx.save();ctx.translate(i*panelWidth,0);drawScene(ctx,this.backImage,panelWidth,panelHeight);ctx.restore()
    }
    ctx.drawImage(renderer.domElement,i*panelWidth,0)
   }
  }finally{
   if(this.physicsDebug)this.physicsDebug.suppressed=false;
   grid.visible=show;if(wire)assembly.setWire(true);
   renderer.setDrawingBufferSize(size.x,size.y,ratio);renderer.setViewport(viewport);
   this.invalidate()
  }
  return blobPNG(ctx.canvas)
 }
 async capture(card=false){
  const backgroundImage=this.backImage;
  if(backgroundImage?.decode)await backgroundImage.decode();
  demand(this.assembly.visible,'没有可见网格，请检查部件的显示状态。');
  const {renderer,grid,scene,assembly}=this,size=renderer.getSize(new T.Vector2()),ratio=renderer.getPixelRatio();
  const show=grid.visible,camera=(this.solo?.camera??this.camera).clone();
  let target=this.solo?.target??this.controls.target;
  if(this.solo){
   camera.aspect=this.camera.aspect;camera.fov=this.camera.fov;camera.updateProjectionMatrix()
  }
  const canvas=document.createElement('canvas');
  try{
   if(this.physicsDebug)this.physicsDebug.suppressed=true;
   if(card){
    const box=this.bounds(),dir=camera.position.clone().sub(target).normalize(),center=box.getCenter(new V());
    target=center;
    camera.aspect=.8;camera.position.copy(center).addScaledVector(dir,fitDistance(camera,box.getSize(new V()),dir,camera.aspect));
    camera.lookAt(center);camera.updateProjectionMatrix();
    renderer.setPixelRatio(1);renderer.setSize(640,800,false)
   }
   grid.visible=false;
   this.draw(camera,target);
   const from=renderer.domElement;
   canvas.width=from.width;canvas.height=from.height;
   const ctx=canvas.getContext('2d');ctx.fillStyle=this.background;ctx.fillRect(0,0,canvas.width,canvas.height);
   drawScene(ctx,backgroundImage,canvas.width,canvas.height);
   ctx.drawImage(from,0,0)
  }finally{
   if(this.physicsDebug)this.physicsDebug.suppressed=false;
   if(card){renderer.setPixelRatio(ratio);renderer.setSize(size.x,size.y,false)}
   grid.visible=show;this.invalidate()
  }
  return blobPNG(canvas)
 }
 dispose(){
  this.disposed=true;this.physicsDebug?.dispose();cancelAnimationFrame(this.raf);this.resizeObserver.disconnect();this.svs.dispose();this.outlines.dispose();
  this.controls.dispose();this.grid.dispose();this.pedestal.dispose();this.lights.key.shadow.dispose();this.assembly.dispose();this.renderer.dispose()
 }
}
