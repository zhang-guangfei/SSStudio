import * as T from 'three';
import {AAPipeline,AAOutput,buildSteps,capabilities,onTarget,screenMesh,relight} from './Vendor/svs.mjs';
import {bindPortrait,hasPortraitAsset} from './Shared/mesh.mjs';
import {createPortraitInputs} from './Portrait/portrait-inputs.mjs';
import {createBodyOutline} from './Outline/body-outline.mjs';
import {createBodyShadow} from './Shadow/body-shadow.mjs';
import {mainLight} from '../../Core/Renderer/Lighting/light.mjs';
import {skinLamp} from './Shared/lamps.mjs';
import {createSVSCloth} from './Clothes/cloth.mjs';
import {svsDefaults} from '../../Core/Shared/document.mjs';
import {backdrop} from '../../Core/Renderer/Materials/display.mjs';
import {normalizeBackground,studios} from '../../Core/Renderer/Lighting/studios.mjs';
import {drawScene,sceneImage} from '../../Core/Renderer/Scene/scenes.mjs';

// Stencil, covered skin, garments and additional GLB objects use one HDR buffer.
// Three normally resolves multisampling at the end of each render(). Keep the
// standard clip orientation so its depth convention matches the host objects.
const options={half:true,depth32:false,orientation:'standard',reference:false,shadowSize:1024};
import {bright,dark,finalFragment} from './PostProcess/composite.mjs';
function release(binding,pass){
 binding?.dispose();
 if(!pass)return;
 pass.sc.clear();
 for(const {mesh} of pass.cache.values())mesh.material.dispose();
 pass.cache.clear();pass.shadow.items.clear();pass.shadow.invalidate()
}
// Use the on-screen size of a metre at the torso. Do not refine the entire
// body for a face-only crop. Hysteresis avoids toggling near the threshold.
const anchor=new T.Vector3();
export function closeBody(camera,assembly,height,active){
 const base=assembly.units.get('base'),spine=base?.names.get('cf_j_spine02');
 if(!spine||camera.isOrthographicCamera)return false;
 anchor.setFromMatrixPosition(spine.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
 const depth=-anchor.z,scale=camera.projectionMatrix.elements[5];
 if(depth<=0||Math.abs(anchor.y)>depth/scale+.18)return false;
 return height*scale/(2*depth)>(active?1150:1350)&&2*depth/scale<(active?1.15:1)
}
export class SVSView{
 constructor(renderer,source,notify){
  this.r=renderer;this.source=source;this.notify=notify;this.status='';this.camera=new T.Camera()
 }
 report(message){
  if(this.status===message)return;
  this.status=message;this.notify?.(message)
 }
 async prepare(doc){
  if(doc.light.style!=='svs'){this.dispose();return}
  if(!hasPortraitAsset(doc,this.source?.looks)){
   if(this.pass)this.dispose();
   if(doc.parts.length)this.report('未匹配 00 号头身，使用基础材质');
   return
  }
  const data=this.source?.svsShaders,cap=capabilities(this.r,options);
  if(!data||!cap.ready||!cap.float){
   this.report(!data?'未安装 SVS 材质包，使用基础材质':'设备不支持浮点渲染，使用基础材质');return
  }
  const img=sceneImage(doc.light.background);if(img?.decode)await img.decode();
  if(this.pass)return;
  try{
   this.inputs=await createPortraitInputs(this.r,data.portrait,this.source.looks);
   this.cloth=await createSVSCloth(this.r,data.cloth);
   this.pass=new AAPipeline(this.r,{...options,width:16,height:16,cells:this.inputs.cells,samples:doc.light.svsSamples??svsDefaults.svsSamples});
   this.bodyShadow=createBodyShadow(this.r,this.inputs.cells);
   // Submit every portrait variant before the first blocking program lookup.
   // Three then uses the same materials and cache for the actual draw.
   const pass=this.pass,scene=pass.sc,setup=scene.onBeforeRender;
   const sync=(renderer,sc,camera,target)=>{
    setup.call(sc,renderer,sc,camera,target);
    for(const {mesh,kind} of pass.cache.values()){
     if(kind==='face'||kind==='body')skinLamp(mesh.material,this.sharp);
     if(kind==='body')this.bodyShadow.apply(mesh.material)
    }
   };
   scene.onBeforeRender=(renderer,sc,camera,target)=>{
    sync(renderer,sc,camera,target);
    sc.onBeforeRender=sync;
    renderer.compile(sc,camera);
    this.cloth.compile(camera);
    if(doc.light.svsPost??svsDefaults.svsPost){
     const steps=buildSteps(target.width,target.height,this.inputs.effect);
     for(const id of new Set(steps.map(s=>s.pass)))renderer.compile(this.finish.fx.material(id),camera,sc)
    }
   };
   this.bodyOutline=createBodyOutline();
   this.finish=new AAOutput(this.r);
   this.copy=screenMesh(finalFragment,{image:{value:null},exposure:{value:1},studio:{value:null},coverage:{value:null},neutral:{value:0}});
  }catch(e){this.dispose();throw e}
 }
 // Rebind only after the assembly replaces units. Geometry, bone and morph
 // updates during dragging are read directly from the live scene each draw.
 bind(a){
  if(a.units===this.units)return;
  if(!this.units||['head','base','front','back'].some(k=>a.units.get(k)!==this.units.get(k))){
   release(this.binding,this.pass);
   this.binding=bindPortrait(a,this.inputs.frame,this.source?.looks)
  }
  this.hasCloth=this.cloth.bind(a);
  this.units=a.units
 }
 plate(light,width,height){
  const img=sceneImage(light.background);
  if(!img||('naturalWidth' in img&&!img.naturalWidth))return new T.Color(backdrop(light)).toArray();
  // WebGL texture storage is immutable. Reallocate on viewport and capture
  // size changes instead of uploading a larger plate into the previous one.
  if(this.bg&&(this.bg.image.width!==width||this.bg.image.height!==height)){
   this.bg.dispose();this.bg=null;this.lastImage=null
  }
  if(!this.bg){
   this.bg=new T.CanvasTexture(document.createElement('canvas'));
   this.bg.colorSpace=T.SRGBColorSpace;
   this.bg.generateMipmaps=false;this.bg.minFilter=T.LinearFilter
  }
  const canvas=this.bg.image;
  if(this.lastImage!==img||canvas.width!==width||canvas.height!==height){
   canvas.width=width;canvas.height=height;
   drawScene(canvas.getContext('2d'),img,width,height);
   this.bg.needsUpdate=true;this.lastImage=img
  }
  return this.bg
 }
 render(scene,camera,a,display,basis,direction){
  const {r,inputs,pass,finish}=this;
  if(a.doc?.light.style!=='svs'||a.wireframe||!pass)return false;
  this.bind(a);
  const b=this.binding,doc=a.doc,light={...svsDefaults,...doc.light};
  light.background=normalizeBackground(light.background);
  camera.updateMatrixWorld(true);a.group.updateMatrixWorld(true);
  const {width,height}=r.domElement;
  this.refined=closeBody(camera,a,height,this.refined);
  b.sync(this.refined);
  if(!b.rows.some(row=>row.kind==='face'||row.kind==='body')){
   this.report('未匹配 00 号头身，使用基础材质');return false
  }
  const sun=direction??mainLight(light,basis),center=new T.Vector3(0,.084,.04);
  a.units.get('head')?.node.localToWorld(center);
  this.sharp=light.shadowMode==='sharp';
  inputs.update(doc,sun,b.allRows,a,basis);
  const frame={...inputs.frame,rows:b.rows,shadow:b.shadow};
  relight(frame,sun.toArray(),{center:center.toArray(),size:pass.shadow.size,span:.42,depth:.64});
  const env=frame.environment;
  const side=pass.shadow.size;
  env.shadowSize=[1/side,1/side,side,side];
  if(env.spheres)for(let i=0;i<3;i++)env.spheres[i]=center.getComponent(i);
  if(pass.requested!==light.svsSamples)pass.configureAA(light.svsSamples,'standard');
  pass.resize(width,height);
  // Stencil tests run on the live multisampled buffer. The final composite
  // samples only colour and depth. Copying stencil after each scene/garment
  // forces a particularly expensive resolve on ANGLE's D3D11 backend.
  pass.target.resolveStencilBuffer=false;
  // Only the final host draw needs to resolve colour and depth for post.
  // Unmodified Three builds ignore the flag and resolve every pass as usual.
  pass.target.svsDeferResolve=true;
  this.bodyShadow.prepare(a,b,sun,light,this.cloth);
  const target=pass.render(frame,{...inputs.resources,object:b.object},camera,{
   casters:light.shadowMode==='none'?'none':'all',coverageAlpha:true,
   shadowKey:'portrait',poseRevision:a.poseRevision
  });
  if(this.hasCloth)this.cloth.render(target,camera,doc,sun,env,a.poseRevision,inputs.resources.lamp);
  const omitted=new Map(),background=scene.background;
  const skip=m=>{omitted.set(m,m.layers.mask);m.layers.mask=0};
  try{
   b.meshes.forEach(skip);
   if(this.hasCloth)this.cloth.meshes.forEach(skip);
   scene.background=null;
   this.bodyOutline.attach(scene,b,inputs.resources,light.outline);
   target.svsDeferResolve=false;
   onTarget(r,target,()=>r.render(scene,camera))
  }finally{this.bodyOutline.detach();scene.background=background;for(const [m,mask] of omitted)m.layers.mask=mask}
  let effect=null;
  if(light.svsPost){
   const base=inputs.effect,u=base.uniforms;
   effect={...base,uniforms:{...u,_Bloom:u._Bloom.slice(),_Sharpen:u._Sharpen.slice()}};
   effect.near=Math.max(.0001,camera.near);effect.far=effect.distance=camera.far;
   // Beautify uses perspective depth. Orthographic API captures and the
   // three-view sheet must not pass their linear depth to that formula.
   if(camera.isOrthographicCamera){effect.depth=false;effect.flags&=~8}
   effect.half=true;
   effect.uniforms._Bloom[0]=light.svsBloom;
   effect.uniforms._Sharpen[0]=light.svsSharpen;
   if(light.svsBloom===0)effect.flags&=~2;
   if(light.svsSharpen===0)effect.flags&=~8
  }
  const plate=this.plate(light,width,height);
  const neutral=effect&&studios[light.background]?.css?(['night','teal'].includes(light.background)?dark:bright):null;
  const output=finish.finish(pass,effect,{noise:inputs.noise,backdrop:neutral?.input??plate});
  const mat=this.copy.material,u=mat.uniforms;
  u.image.value=output.texture;
  u.exposure.value=light.exposure;
  u.neutral.value=neutral?.output??0;
  u.studio.value=neutral?plate:output.texture;
  u.coverage.value=neutral?target.texture:output.texture;
  mat.uniformsNeedUpdate=true;
  try{r.render(this.copy,this.camera)}finally{u.image.value=u.studio.value=u.coverage.value=null}
  display?.draw(camera,target.texture);
  const garments=this.cloth.visible,top=garments.some(g=>g.slot==='top');
  const labels={top:'上衣',bottom:'下装',innerTop:'内搭上装',innerBottom:'内搭下装',gloves:'手套',
   socks:'袜子',legwear:'裤袜',shoes:'鞋'};
  const names=Object.keys(labels).filter(k=>garments.some(g=>g.slot===k)).map(k=>labels[k]);
  const count=b.rows.filter(r=>r.kind==='hairWorld'||r.kind==='hairTangent').length;
  this.info={samples:pass.samples,layers:b.rows.length,hair:count,top,garments:garments.map(g=>g.key),post:finish.fx.steps.length,
   draws:pass.shadow.drawCount,dimensions:[width,height],sun:sun.toArray(),refined:this.refined,
   lamp:inputs.resources.lamp?.name??'custom',shadowSize:side};
  this.report('实际 '+pass.samples+'× · '+b.rows.length+' 层'+(names.length?' · SVS '+names.join('、'):'')+' · 其他部件用基础材质');
  return true
 }
 invalidate(){
  this.pass?.invalidate();this.cloth?.invalidate();this.bodyShadow?.invalidate()
 }
 dispose(){
  this.bodyShadow?.dispose();this.bodyShadow=null;
  this.bodyOutline?.dispose();this.bodyOutline=null;
  this.binding?.dispose();this.cloth?.dispose();this.inputs?.dispose();
  this.pass?.dispose();this.finish?.dispose();this.copy?.dispose();this.bg?.dispose();
  this.info=this.pass=this.cloth=this.binding=this.inputs=this.finish=this.copy=this.bg=this.units=this.lastImage=null;
  this.report('')
 }
}
