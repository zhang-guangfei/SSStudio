// Render each registered outfit component on the real body rig in WebGL2.
// Optional arguments restrict the run, e.g. node svs-wardrobe.cjs top/4 socks/9
const deps=require('../Shared/deps.cjs'),assert=require('node:assert/strict');
const {chromium}=deps('playwright'),{buildSync}=deps('esbuild'),path=require('node:path');
const {selectedFoundation}=require('../../SSS/editor-inputs.cjs');
const root=path.resolve(__dirname,'../../SSS');
const code=buildSync({bundle:true,write:false,stdin:{resolveDir:root,contents:`
 import * as T from 'three';
 import {Assembly} from './Core/Engine/Assembly/assembly.mjs';
 import {readRuntime} from './Core/IO/Packages/runtime-package.mjs';
 import {createSVSCloth} from './Shaders/SVS/Clothes/cloth.mjs';
 Object.assign(globalThis,{T,Assembly,readRuntime,createSVSCloth});
`}}).outputFiles[0].text;

async function render({db,items,coverage}){
 const must=(x,msg)=>{if(!x)throw Error(msg)};
 const r=new T.WebGLRenderer({alpha:true,premultipliedAlpha:false});
 const rt=new T.WebGLRenderTarget(160,160,{type:T.HalfFloatType});
 const pixel=new Uint16Array(160*160*4);
 const camera=new T.OrthographicCamera(-.8,.8,.8,-.8,.01,10);
 const sun=new T.Vector3(-.48,.45,.85).normalize();
 const {doc,pending}=await readRuntime(new Uint8Array(await (await fetch('/base')).arrayBuffer()));
 const body=doc.parts.find(p=>p.slot==='base');
 const a=new Assembly({check(){},async file(id){
  if(pending.has(id))return pending.get(id).file;
  return new File([await (await fetch('/'+id)).blob()],id,{type:id.endsWith('.png')?'image/png':'model/gltf-binary'})
 }},{coverage});
 const cloth=await createSVSCloth(r,db);
 let materials=0,meshes=0,fourth=false;
 const types={},failures=[];
 function draw(key,close=false,opaque=false){
  r.setRenderTarget(rt);r.setClearColor(0,opaque?1:0);r.clear();
  cloth.render(rt,camera,doc,sun,undefined,a.poseRevision,undefined,close);
  r.readRenderTargetPixels(rt,0,0,160,160,pixel);
  let count=0,hash=0;
  if(opaque)for(let i=3;i<pixel.length;i+=4)must(pixel[i]>=0x3bfe,key+' punched through opaque background');
  for(let i=0;i<pixel.length;i+=4)if(pixel[i+3]){
   count++;hash=Math.imul(hash^pixel[i]^i,16777619)+pixel[i+1]+pixel[i+2];
   for(let j=0;j<4;j++)must((pixel[i+j]&31744)!==31744,key+' nonfinite');
   must(pixel[i+3]<=0x3c00,key+' invalid alpha')
  }
  must(!r.getContext().getError(),key+' GL error');
  return {count,hash}
 }
 // Check the actual WebGL draw meshes across near/far changes. The
 // assembled source must keep its original geometry for card export.
 function checkZoom(key,unit){
  const render=r.render,source=unit.meshes[0],original=source.geometry;
  let drawn;
  r.render=function(scene,lens){
   const proxy=scene.children.find(m=>m.name===source.name+'_surface');
   if(proxy)drawn=proxy.geometry;
   return render.call(this,scene,lens)
  };
  try{
   draw(key,true);
   const close=drawn;
   must(close?.index.count>original.index.count,key+' missing close-up surface');
   draw(key,false);
   must(drawn===original,key+' did not restore source geometry');
   draw(key,true);
   must(drawn===close&&source.geometry===original,key+' zoom cache or source changed')
  }finally{r.render=render}
 }
 try{
  for(const [i,{slot,selection,p,palette}] of items.entries()){
   const key=slot+'/'+selection;
   doc.parts=[body,p];p.visible=true;
   const entry=doc.sv.slots[slot];
   entry.id=selection;entry.color4=palette?.colors?.[3]??'#ffffff';
   await a.sync(doc);
   const u=a.units.get(slot);
   must(cloth.bind(a)&&cloth.visible[0]?.key===key,key+' route');
   const routes=new Set(u.meshes.map(m=>cloth.byMesh.get(m)));
   must(!routes.has(undefined)&&routes.size===Object.keys(p.materials).length,key+' material map');
   for(const spec of routes){
    const idx=spec.index??0;
    must(u.settings[idx].source.name===spec.material,key+' wrong material '+spec.material);
    types[spec.family]=(types[spec.family]??0)+1;materials++
   }
   meshes+=u.meshes.length;
   const y=({top:1,bottom:.65,socks:.29,shoes:.15,innerTop:1.1,innerBottom:.8,gloves:.9,legwear:.46})[slot];
   camera.position.set(0,y,2);camera.lookAt(0,y,0);
   const first=draw(key);
   if(!first.count)failures.push(key);
   if(['legwear/1','legwear/3','legwear/4'].includes(key)){
    must(a.covered===0,key+' removed legs under sheer tights');
    const originalAlpha=entry.colorAlpha;
    entry.colorAlpha=.1288;
    draw(key,false,true);
    entry.colorAlpha=originalAlpha
   }
   if(['legwear/1','legwear/5','legwear/6','legwear/10','socks/13','socks/19'].includes(key))checkZoom(key,u);
   if(!fourth&&(!palette||palette.enabled[3])){
    entry.color4='#010203';fourth=draw(key).hash!==first.hash;
   }
   if(i%30===0)console.log('Rendered',i+1,items.length,key)
  }
  return {garments:items.length,materials,meshes,types,fourth,failures}
 }finally{cloth.dispose();a.dispose();rt.dispose();r.dispose()}
}
async function run(){
 const source=selectedFoundation(),db=source.svsShaders.cloth,args=process.argv.slice(2);
 const items=source.looks.catalog.filter(r=>db.garments[r.p.asset]&&(!args.length||args.includes(r.slot+'/'+r.selection)));
 assert.equal(items.length,args.length||241);
 const browser=await chromium.launch({headless:true,channel:'chrome',args:process.env.SSS_GPU==='1'?[]:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
  const p=await browser.newPage(),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{
   if(m.type()==='error'||/texture units|GL_INVALID|WebGL:/i.test(m.text()))errors.push(m.text());
   console.log(m.text().slice(0,1100))
  });
  await p.route('**/*',route=>{
   const id=new URL(route.request().url()).pathname.slice(1);
   if(!id)return route.fulfill({contentType:'text/html',body:'<!doctype html><title>SVS</title>'});
   if(id==='base')return route.fulfill({body:Buffer.from(source.runtime,'base64')});
   const file=source.looks.files[id];
   if(!file)return route.abort();
   return route.fulfill({body:file.readBytes?.()??Buffer.from(file.content,'base64')})
  });
  await p.goto('https://sss.test/');await p.context().setOffline(true);
  await p.addScriptTag({content:code});
  const report=await p.evaluate(render,{db,items,coverage:source.looks.coverage});
  console.log(report);assert.deepEqual(errors,[]);assert.deepEqual(report.failures,[]);
  if(!args.length){assert.equal(report.materials,254);assert.ok(report.fourth)}
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
