const deps=require('../Shared/deps.cjs');
// Offline WebGL2 test of the live wardrobe adapter.
// node ../Tests/Shaders/svs-cloth.cjs <sources> [--diagnose | --report]
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=deps('playwright');
const {buildSync}=deps('esbuild');
const root=path.resolve(__dirname,'../../SSS'),library=path.join(root,'../SSS/abdata');
const registry=JSON.parse(fs.readFileSync(path.join(library,'source/manifests/svs-shaders-0000.json')));
const {cloth:db,portrait}=JSON.parse(fs.readFileSync(path.join(library,'material/shaders/'+registry.sha256+'.json')));
const {mainRGB,mainDir,sh,power}=portrait.frame.environment;
const local=process.argv[2];
if(local&&!local.startsWith('--'))assert.ok(JSON.stringify(require('../../SSS/Tools/Builtin/svs-cloth.cjs')(local))===JSON.stringify(db),'registered material drift');
const {sha256,optionId}=require('../../SSS/DefaultData/Character/0000/runtime.json');
const read=p=>fs.readFileSync(path.join(library,p));
const {catalog}=JSON.parse(read('standard/presets/'+optionId+'.json'));
const tops=catalog.filter(p=>p.slot==='top');
const wardrobe=catalog.filter(t=>db.garments[t.p.asset]);
assert.equal(wardrobe.length,34);assert.equal(wardrobe.length,Object.keys(db.garments).length);
const code=buildSync({bundle:true,write:false,stdin:{resolveDir:root,contents:`
 import * as T from 'three';
 import {Assembly} from './Core/Engine/Assembly/assembly.mjs';
 import {readRuntime} from './Core/IO/Packages/runtime-package.mjs';
 import {createSVSCloth} from './Shaders/SVS/Clothes/cloth.mjs';
 import {shadowSettings,shadowNames} from './Core/Renderer/Materials/display.mjs';
 import {svsNeutral} from './Core/Renderer/Lighting/light.mjs';
 Object.assign(globalThis,{T,Assembly,readRuntime,createSVSCloth,shadowSettings,shadowNames,svsNeutral});
`}}).outputFiles[0].text;

async function check({db,tops,wardrobe,diagnose,calibration}){
 const must=(x,v)=>{if(!x)throw Error(v)};
 const r=new T.WebGLRenderer({antialias:false,stencil:true,alpha:true,premultipliedAlpha:false});
 const rt=new T.WebGLRenderTarget(320,320,{type:T.HalfFloatType,stencilBuffer:true});
 const camera=new T.OrthographicCamera(-.48,.48,.48,-.48,.01,10);
 camera.position.set(0,1.08,2.0);camera.lookAt(0,1.08,0);
 const light=new T.Vector3(-.48,.45,.85).normalize();
 const {doc,pending}=await readRuntime(new Uint8Array(await (await fetch('/base')).arrayBuffer()));
 doc.parts=doc.parts.filter(p=>['base','head','front','back','top'].includes(p.slot));
 const part=()=>doc.parts.find(p=>p.slot==='top');
 const assembly=new Assembly({
  check(){},async file(id){
   if(pending.has(id))return pending.get(id).file;
   const response=await fetch('/assets/'+id);
   return new File([await response.blob()],id,{type:id.endsWith('.png')?'image/png':'model/gltf-binary'})
  }
 });
 const layer=await createSVSCloth(r,db);
 let latest,environment;
 const draw=(occluded=false)=>{
  r.setRenderTarget(rt);r.setClearColor(0x253245,0);r.clear();
  // A previously drawn opaque surface at the near plane must occlude all layers.
  if(occluded){
   const gl=r.getContext();gl.clearDepth(0);gl.clear(gl.DEPTH_BUFFER_BIT);gl.clearDepth(1)
  }
  layer.render(rt,camera,doc,light,environment,assembly.poseRevision);
  must(r.getRenderTarget()===rt&&r.autoClear,'render target restore');
  const a=new Uint16Array(rt.width*rt.height*4);r.readRenderTargetPixels(rt,0,0,rt.width,rt.height,a);
  must(a[0]&&a[3]===0,'background changed '+a.slice(0,4));
  let hash=17,pixels=0;
  for(let i=0;i<a.length;i+=4){
   if(!a[i+3])continue;
   // RGBA16F preserves values above 1. Test coverage before compositing.
   must(a[i+3]<=0x3c00,'cloth alpha outside [0,1] at outline '+doc.light.outline);
   pixels++;
   for(let j=0;j<3;j++)must((a[i+j]&31744)!==31744,'non-finite');
   hash=Math.imul(hash^a[i]^i,16777619)+a[i+1]+a[i+2]
  }
  must(r.getContext().getError()===0,'WebGL');
  latest=a;
  return {hash,pixels}
 };
 const skinBinding={meshes:0,proxies:0,vertexChecks:0,maxErrorMm:0};
 const result={skinBinding};
 // Inspect the actual draws after Three updates each proxy's world matrix.
 // Checking the copied inverse before render misses the 3 mm root displacement.
 function drawAndCheckSkin(unit,key){
  const render=r.render,proxies=new Map();
  r.render=function(scene,lens){
   render.call(this,scene,lens);
   for(const m of scene.children)if(m.isSkinnedMesh)proxies.set(m.name,m)
  };
  let first;
  try{first=draw()}finally{r.render=render}
  const a=new T.Vector3(),b=new T.Vector3();
  for(const source of unit.meshes){
   skinBinding.meshes++;
   for(const pass of ['surface','ink','caster']){
    const name=source.name+'_'+pass,proxy=proxies.get(name);
    must(proxy&&proxy.skeleton===source.skeleton,key+' skeleton '+name);
    must(proxy.bindMode===source.bindMode&&proxy.bindMatrixInverse.equals(source.bindMatrixInverse),key+' binding '+name);
    skinBinding.proxies++;
    // Compare the skinned surface before any intentional ink or shadow bias.
    for(let i=0;i<source.geometry.attributes.position.count;i++){
     source.getVertexPosition(i,a).applyMatrix4(source.matrixWorld);
     proxy.getVertexPosition(i,b).applyMatrix4(proxy.matrixWorld);
     skinBinding.maxErrorMm=Math.max(skinBinding.maxErrorMm,1000*a.distanceTo(b));
     skinBinding.vertexChecks++
    }
    must(skinBinding.maxErrorMm<.001,key+' skin drift '+name+' '+skinBinding.maxErrorMm+' mm')
   }
  }
  return first
 }
 try{
  const original=structuredClone(part());
  async function bind(p){
   doc.parts[doc.parts.findIndex(o=>o.slot==='top')]=structuredClone(p);
   await assembly.sync(doc);
   const unit=assembly.units.get('top'),attrs=()=>unit.meshes.map(m=>Object.keys(m.geometry.attributes).join()).join('|');
   const before=attrs();
   must(layer.bind(assembly),'binding '+p.asset);
   must(attrs()===before,'changed source geometry');
   must(layer.meshes.size===unit.meshes.length,'mesh count');
   const stats=draw();
   must(stats.pixels>5000,'empty garment');
   return stats
  }
  result.initial=await bind(original);
  const reference=latest;
  // Count only the four actual cascade renders; the surface must still draw.
  const cascades=()=>{
   const render=r.render;
   let tiles=0;
   r.render=function(scene,lens){
    if(scene.children.some(m=>m.name.endsWith('_caster')))tiles++;
    return render.call(this,scene,lens)
   };
   try{return {...draw(),tiles}}finally{r.render=render}
  };
  function checkInk(key,spec){
   const originalLight=doc.light,originalSV=doc.sv,p=doc.parts.at(-1),mat=p.materials[0];
   doc.light={...originalLight,...shadowSettings('sharp'),outline:0};
   const base=cascades(),reference=latest,widths=[base.pixels];
   try{
    for(const width of [1,2,3]){
     doc.light.outline=width;
     const sample=cascades();
     must(sample.tiles===4,key+' outline dilation did not refresh shadows');
     must(sample.hash!==base.hash,key+' outline did not change image');
     widths.push(sample.pixels)
    }
    must(widths[3]>widths[0],key+' expected an expanded silhouette');
    if(key==='top/52'){
     must(cascades().tiles===0,key+' unchanged width rebuilt shadow');
     p.materials[0]={...mat,opacity:.5};
     must(cascades().tiles===4,key+' opacity did not refresh shadows');
     p.materials[0].tints=['#223344','#667788','#ddccaa'];
     must(cascades().tiles===0,key+' RGB-only tint rebuilt shadow');
     doc.sv={slots:{top:{id:52}}};
     for(const channel of ['colorAlpha','color2Alpha','color3Alpha','color4Alpha']){
      doc.sv.slots.top[channel]=.45;
      must(cascades().tiles===4,key+' '+channel+' did not refresh shadows')
     }
     p.materials[0]=mat;doc.sv=originalSV
    }
    doc.light.outline=0;
    must(cascades().tiles===4&&reference.every((x,i)=>latest[i]===x),key+' outline reset drift');
    return {pixelsByWidth:widths,sourceWidth:spec.m[86],boundedAlpha:true,resetExact:true}
   }finally{doc.light=originalLight;doc.sv=originalSV;p.materials[0]=mat}
  }
  // Compare the garment's own lit pixels, independently of skin, hair or
  // the post-process. A changed scene hash can miss an unresponsive fabric.
  function checkBands(key){
   const old=doc.light,dir=light.clone();
   doc.light={...old,...svsNeutral};
   light.fromArray(calibration.mainDir).normalize();
   const frames={},tiles={};
   function shot(label,mode,density,shade=svsNeutral.shade){
    Object.assign(doc.light,shadowSettings(mode),{shade});
    if(density!=null)doc.light.stylize=density;
    environment={...calibration,power:calibration.power*Math.min(1.15,doc.light.stylize/svsNeutral.stylize)};
    tiles[label]=cascades().tiles;
    frames[label]=latest
   }
   const diff=(a,b)=>{
    const x=frames[a],y=frames[b],read=T.DataUtils.fromHalfFloat;
    let changed=0,covered=0;
    for(let i=0;i<x.length;i+=4){
     must(x[i+3]===y[i+3],key+' shadow changed alpha');
     if(!x[i+3])continue;
     covered++;
     for(let j=0;j<3;j++)if(Math.abs(read(x[i+j])-read(y[i+j]))>.01){changed++;break}
    }
    return {changed,covered}
   };
   try{
    shot('neutral','custom');
    for(const mode of ['sharp','blur','soft','none'])shot(mode,mode);
    shot('off','sharp',0);
    shot('sameSharp','sharp',svsNeutral.stylize);
    shot('sameBlur','blur',svsNeutral.stylize);
    shot('sameSoft','soft',svsNeutral.stylize);
    shot('tinted','custom',svsNeutral.stylize,'#568843');
    shot('restored','custom',svsNeutral.stylize);
    const metrics={tiles,sharpBlur:diff('sharp','blur'),blurSoft:diff('blur','soft'),softNone:diff('soft','none'),
     sameSharpBlur:diff('sameSharp','sameBlur'),sameBlurSoft:diff('sameBlur','sameSoft'),
     sharpZero:diff('sharp','off'),zeroNone:diff('off','none'),tint:diff('neutral','tinted')};
    must(frames.neutral.every((v,i)=>v===frames.restored[i]),key+' shadow reset drift');
    must(frames.off.every((v,i)=>v===frames.none[i]),key+' zero intensity still shadows');
    for(const [label,m] of Object.entries(metrics))if(label!=='tiles'&&label!=='zeroNone')
     must(m.changed>.02*m.covered,key+' weak band response '+label+' '+m.changed+'/'+m.covered);
    must(Object.entries(tiles).every(([name,n])=>n===(name==='neutral'?4:0)),key+' unnecessary atlas rebuild');
    console.log('shadow bands',key,JSON.stringify(metrics));
    return metrics
   }finally{doc.light=old;light.copy(dir);environment=undefined}
  }
  function checkDenim(unit){
   // A nonempty silhouette and the correct card fields cannot catch a black
   // MatCap flattening the fabric. Inspect the actual high-resolution pass.
   const dim=860,target=new T.WebGLRenderTarget(dim,dim,{type:T.HalfFloatType,samples:4});
   const lens=new T.PerspectiveCamera(32,1,.015,300);
   const mid=new T.Box3().setFromObject(unit.node,true).getCenter(new T.Vector3());
   lens.position.set(0,mid.y,.88);lens.lookAt(0,mid.y,0);
   const old=doc.light,prior=r.getRenderTarget();
   const buffer=new Uint16Array(dim*dim*4);
   try{
    doc.light={...old,...svsNeutral,outline:0};
    r.setRenderTarget(target);r.clear();
    const sun=new T.Vector3().fromArray(calibration.mainDir).normalize();
    layer.render(target,lens,doc,sun,calibration,assembly.poseRevision);
    r.readRenderTargetPixels(target,0,0,dim,dim,buffer);
    const count=(x0,y0,x1,y1,match)=>{
     let n=0;
     const channel=i=>255*T.ColorManagement.workingToColorSpace(color.setScalar(T.DataUtils.fromHalfFloat(buffer[i])),T.SRGBColorSpace).r;
     const color=new T.Color();
     for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
      const i=((dim-1-y)*dim+x)*4;
      if(buffer[i+3]&&match(channel(i),channel(i+1),channel(i+2)))n++
     }
     return n
    };
    const blue=count(315,342,395,402,(r,g,b)=>b>r+11&&b>g&&g>r);
    const gold=count(413,287,444,314,(r,g,b)=>r>125&&r>g&&g>b+5);
    const thread=count(447,325,465,459,(r,g,b)=>r>100&&r>g&&g>b+5);
    must(blue>3800&&gold>200&&thread>10,'denim fabric / button / thread: '+[blue,gold,thread]);
    return {blue,gold,thread}
   }finally{
    doc.light=old;r.setRenderTarget(prior);target.dispose()
   }
  }
  const reuse=cascades();
  must(reuse.tiles===0&&reuse.hash===result.initial.hash,'unchanged pose must reuse the atlas');
  camera.position.x=.7;camera.lookAt(0,1.08,0);
  const orbit=cascades();
  must(orbit.tiles===0&&orbit.hash!==reuse.hash,'camera-only change recomputed the atlas');
  layer.invalidate();
  const fresh=cascades();
  must(fresh.tiles===4&&fresh.hash===orbit.hash,'fresh projection differs from cache');
  camera.position.x=0;camera.lookAt(0,1.08,0);
  light.x*=-1;const relit=cascades();light.x*=-1;
  must(relit.tiles===4&&relit.hash!==reuse.hash,'light change did not refresh shadows');
  must(cascades().hash===reuse.hash,'restoring light did not restore shadows');
  const baseHeight=doc.values.body0;
  doc.values.body0=.98;assembly.apply(doc);
  const shaped=cascades();
  must(shaped.tiles===4&&shaped.hash!==reuse.hash,'shape change did not refresh shadows');
  doc.values.body0=baseHeight;assembly.apply(doc);
  must(cascades().hash===reuse.hash,'shape reset did not restore shadows');
  assembly.sample(0);
  const sampled=cascades();
  must(sampled.tiles===4,'pose sample did not refresh shadows');
  result.shadowCache={static:reuse.tiles,orbit:orbit.tiles,invalidated:fresh.tiles,light:relit.tiles,shape:shaped.tiles,sample:sampled.tiles,exact:true};
  if(diagnose){
   const shots={},shot=(name,near=.015,samples=4)=>{
    const dim=620,rt2=new T.WebGLRenderTarget(dim,dim,{type:T.HalfFloatType,stencilBuffer:true,samples});
    const lens=new T.PerspectiveCamera(32,1,near,300);
    lens.position.set(0,1.09,1.28);lens.lookAt(0,1.09,0);
    r.setRenderTarget(rt2);r.setClearColor(0xeeeeee,1);r.clear();
    layer.render(rt2,lens,doc,light,environment,assembly.poseRevision);
    const a=new Uint16Array(dim*dim*4);
    r.readRenderTargetPixels(rt2,0,0,dim,dim,a);
    const canvas=document.createElement('canvas');canvas.width=canvas.height=dim;
    const ctx=canvas.getContext('2d'),image=ctx.createImageData(dim,dim);
    const col=new T.Color();
    for(let y=0;y<dim;y++)for(let x=0;x<dim;x++){
     const i=((dim-1-y)*dim+x)*4,j=(y*dim+x)*4;
     for(let c=0;c<3;c++)image.data[j+c]=255*T.ColorManagement.workingToColorSpace(col.setScalar(T.DataUtils.fromHalfFloat(a[i+c])),T.SRGBColorSpace).r;
     image.data[j+3]=255
    }
    ctx.putImageData(image,0,0);
    if(name)shots[name]=canvas.toDataURL().split(',')[1];
    rt2.dispose();
    return canvas
   };
   shot('current');doc.light.shadowMode='sharp';shot('sharp');
   doc.light.shadowMode='soft';shot('soft');
   doc.light.shadowMode='none';shot('no-shadow');
   doc.light.outline=-1;shot('bare');
   Object.assign(doc.light,svsNeutral,{outline:0});
   light.fromArray(calibration.mainDir).normalize();
   await bind(tops.find(t=>t.selection===52).p);
   const sheet=document.createElement('canvas'),ctx=sheet.getContext('2d');
   sheet.width=1240;sheet.height=1000;
   ctx.fillStyle='#eee';ctx.fillRect(0,0,sheet.width,sheet.height);
   ctx.font='600 22px "Microsoft YaHei", sans-serif';ctx.fillStyle='#223047';ctx.textAlign='center';
   for(const [i,mode] of ['sharp','blur','soft','none'].entries()){
    Object.assign(doc.light,shadowSettings(mode));
    environment={...calibration,power:calibration.power*Math.min(1.15,doc.light.stylize/svsNeutral.stylize)};
    const x=i%2*620,y=(i>>1)*500;
    ctx.drawImage(shot(),0,100,620,444,x,y,620,444);
    ctx.fillText(shadowNames[mode],x+310,y+468)
   }
   shots['shirt-shadows']=sheet.toDataURL().split(',')[1];
   return {shots}
  }
  must(!draw(true).pixels,'depth was not preserved');
  const shadow=doc.light.shadowMode;
  doc.light.shadowMode='none';must(draw().hash!==result.initial.hash,'shadow atlas');
  doc.light.shadowMode=shadow;
  camera.position.set(2,1.08,0);camera.lookAt(0,1.08,0);
  const side=draw();must(side.pixels>500&&side.hash!==result.initial.hash,'host camera');
  camera.position.set(0,1.08,2);camera.lookAt(0,1.08,0);
  const param=doc.values.body0;
  doc.values.body0=.99;assembly.apply(doc);
  must(draw().hash!==result.initial.hash,'skeleton');
  doc.values.body0=param;assembly.apply(doc);
  doc.light.svsWet=1;must(draw().hash!==result.initial.hash,'wetness');
  delete doc.light.svsWet;
  light.x*=-1;must(draw().hash!==result.initial.hash,'light');light.x*=-1;
  part().materials[0].tints=['#f33b21','#f52a11','#fc3b41'];
  must(draw().hash!==result.initial.hash,'tint');
  part().visible=false;must(draw().pixels===0,'visibility');
  for(const t of tops){
   const stats=await bind(t.p);
   result[t.selection]=stats;
   console.log(t.selection,stats.pixels)
  }
  must((await bind(original)).hash===result.initial.hash,'rebind drift');
  must(reference.every((v,i)=>latest[i]===v),'rebind RGBA16F mismatch');
  Object.assign(result,{camera:true,depth:true,shadow:true,wetness:true,light:true,skin:true,visibility:true,tint:true,restore:true});
  const {id}=assembly.units.get('top');assembly.units.get('top').id='unknown.glb';
  must(!layer.bind(assembly)&&!layer.meshes.size,'unsupported mesh');
  assembly.units.get('top').id=id;
  const garments={};
  for(const entry of wardrobe){
   const {slot,selection,p}=entry,key=slot+'/'+selection,spec=db.garments[p.asset];
   must(key===spec.key,key+' registry');
   doc.parts[doc.parts.length-1]=structuredClone(p);
   await assembly.sync(doc);
   const unit=assembly.units.get(slot),attrs=unit.meshes.map(m=>m.geometry.getAttribute('uv1'));
   must(layer.bind(assembly)&&layer.visible.length===1&&layer.visible[0].key===key,key+' binding');
   must(unit.meshes.every((m,i)=>m.geometry.getAttribute('uv1')===attrs[i]&&layer.meshes.has(m)),key+' UV or mesh');
   const h=({top:1.1,bottom:.62,socks:.23,shoes:.08,innerTop:1.1,innerBottom:.8,gloves:.86,legwear:.46})[slot];
   camera.position.set(0,h,2);camera.lookAt(0,h,0);
   const first=drawAndCheckSkin(unit,key);
   must(first.pixels>80,key+' empty '+first.pixels);
   const cached=cascades();
   must(cached.tiles===0&&cached.hash===first.hash,key+' cached shadow drift');
   must(!draw(true).pixels,key+' occlusion');
   must(draw().hash===first.hash,key+' unstable');
   doc.parts.at(-1).visible=false;assembly.apply(doc);
   must(!layer.visible.length&&draw().pixels===0,key+' hidden');
   doc.parts.at(-1).visible=true;assembly.apply(doc);
   must(draw().hash===first.hash,key+' restore visible');
   garments[key]={...first,family:spec.family,meshes:unit.meshes.length};
   if(key==='bottom/12')garments[key].denim=checkDenim(unit);
   if(spec.m[86]*4>1)garments[key].ink=checkInk(key,spec);
   if(['top/52','top/3','socks/5','legwear/1'].includes(key))garments[key].bands=checkBands(key);
   console.log(key,spec.family,first.pixels)
  }
  result.garments=garments;
  must(Object.keys(garments).length===34,'coverage')
 }finally{
  layer.dispose();assembly.dispose();rt.dispose();r.dispose()
 }
 result.resources={...r.info.memory,programs:r.info.programs.length};
 must(!result.resources.geometries&&!result.resources.textures&&!result.resources.programs,'leak '+JSON.stringify(result.resources));
 return result
}

async function run(){
 const browser=await chromium.launch({headless:true,channel:'chrome',args:process.env.SSS_GPU==='1'?[]:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
  const p=await browser.newPage(),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error'||/texture units|GL_INVALID|WebGL:/i.test(m.text()))errors.push(m.text());console.log(m.text().slice(0,1200))});
  await p.route('**/*',route=>{
   const name=new URL(route.request().url()).pathname;
   if(name==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Cloth QA</title>'});
   if(name==='/base')return route.fulfill({body:read('bundles/'+sha256+'.sss.zip')});
   const id=name.split('/').at(-1);
   if(!/^([a-f0-9]{64})\.(glb|png)$/.test(id))return route.abort();
   return route.fulfill({body:read('standard/'+(id.endsWith('.glb')?'meshes/':'textures/')+id)})
  });
  await p.goto('https://sss.test/');await p.context().setOffline(true);
  await p.addScriptTag({content:code});
  const result=await p.evaluate(check,{db,tops,wardrobe,diagnose:process.argv.includes('--diagnose'),calibration:{mainRGB,mainDir,sh,power}});
  assert.deepEqual(errors,[]);
  const dir=path.join(root,'../Tests/Reports/sss/0000/cloth-check');
  if(result.shots){
   fs.mkdirSync(dir,{recursive:true});
   for(const [name,png] of Object.entries(result.shots))fs.writeFileSync(path.join(dir,name+'.png'),Buffer.from(png,'base64'));
   return
  }
  if(process.argv.includes('--report')){
   fs.mkdirSync(dir,{recursive:true});
   const report={shaders:registry.sha256,runtime:sha256,browser:browser.version(),tops:tops.map(t=>t.selection),result,errors};
   fs.writeFileSync(path.join(dir,'verification.json'),JSON.stringify(report,null,2)+'\n')
  }
  console.log('PASS host wardrobe',JSON.stringify(result))
 }finally{await browser.close()}
}
run().catch(err=>{console.error(err);process.exitCode=1})
