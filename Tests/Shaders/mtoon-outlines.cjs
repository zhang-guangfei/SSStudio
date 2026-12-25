const deps=require('../Shared/deps.cjs');
// GPU regression for screen-space outlines, using the actual 00 casual
// assembly. Keep all surfaces in the depth buffer when isolating one edge.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {buildSync}=deps('esbuild'),{chromium}=deps('playwright');

async function test(){
 const check=(ok,msg)=>{if(!ok)throw Error(msg)};
 const {doc,pending}=await readRuntime(new Uint8Array(await (await fetch('/preset')).arrayBuffer()));
 const start=await (await fetch('/start')).json(),reference=doc.sv;
 const lib={assets:pending,check(){},file:id=>pending.get(id).file,
  prepare:async file=>({file,record:{id:await sha(file)+'.'+file.name.split('.').pop()}}),
  register:entry=>pending.set(entry.record.id,entry)};
 await initializeMaker(doc,start,lib);
 await dress(doc,'item0',start.looks.catalog.find(r=>r.slot==='item0'&&r.selection===1),start,lib,reference);
 doc.light.style='mtoon';doc.light.outline=0;
 const renderer=new T.WebGLRenderer({antialias:true}),scene=new T.Scene(),pass=outlinePass();
 const width=720,height=1080,cam=new T.OrthographicCamera(-.6,.6,.9,-.9,.01,10);
 cam.position.set(0,.85,2);cam.lookAt(0,.85,0);
 renderer.setSize(width,height);renderer.setClearColor(0x8896a8);
 const rig=new Assembly(lib,start.looks);rig.compositor=new Compositor(renderer);
 const gl=renderer.getContext();
 function frame(n){
  doc.light.outline=n;
  const before=[];scene.traverseVisible(m=>{if(m.isMesh)before.push([m,m.material])});
  pass.draw(renderer,scene,cam,rig);
  check(before.every(([m,mat])=>m.material===mat),'surface material leaked');
  check(renderer.autoClear&&renderer.shadowMap.autoUpdate&&!scene.overrideMaterial,'renderer state leaked');
  const data=new Uint8Array(width*height*4);
  gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,data);
  check(gl.getError()===0,'WebGL error');return data
 }
 function diff(a,b,bottom=0,top=height){
  let pixels=0;
  for(let i=4*width*bottom;i<4*width*top;i+=4)
   if(Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]))>2)pixels++;
  return pixels
 }
 try{
  await rig.sync(doc);
  const key=new T.DirectionalLight(0xffffff,2);key.position.set(-.35,.68,1);
  scene.add(rig.group,key,new T.HemisphereLight(0xf7fbff,0xf1e7df,1.2));
  check(doc.sv.slots.top.id===3,'expected casual shirt');
  const top=rig.units.get('top').settings[0].active;
  check(top.isMToonMaterial&&top.alphaTest>0&&top.map,'expected masked MToon shirt');
  const base=frame(0),all=frame(3),counts={};
  check(diff(base,all)>500,'empty hull');
  for(const slot of ['top','bottom','shoes','base','front','back','item0']){
   const other=[];
   for(const [id,u] of rig.units)if(slot!==id)
    for(const {active:m} of u.settings)if(!m.caSkipOutline){m.caSkipOutline=true;other.push(m)}
   const thin=diff(base,frame(1)),thick=diff(base,frame(3));
   counts[slot]={thin,thick};
   check(thick>thin&&thin>5,slot+' outline: '+JSON.stringify(counts[slot]));
   for(const m of other)m.caSkipOutline=false
  }
  check(!diff(base,frame(0)),'zero width drift');
  doc.light.style='svs';rig.apply(doc);doc.light.style='mtoon';rig.apply(doc);
  check(!diff(all,frame(3)),'shader switch drift');
  if(start.all){
   // Isolate each registered garment, including normally covered layers.
   const tested=[];
   for(const r of start.looks.catalog.filter(r=>r.p.materials[0]?.role==='clothes')){
    const slot=r.slot,id=slot+'/'+r.selection;
    await dress(doc,slot,r,start,lib,reference);await rig.sync(doc);
    for(const [key,u] of rig.units)for(const mesh of u.meshes)mesh.visible=key===slot;
    const garment=rig.units.get(slot);garment.node.visible=true;
    check(garment.settings[0].active.alphaTest>0,id+' expected mask');
    const off=frame(0),thin=diff(off,frame(1)),thick=diff(off,frame(3));
    check(thick>thin&&thin>5,id+' isolated outline '+thin+' '+thick);
    tested.push(id)
   }
   counts.registered=tested.length
  }
  // A texture with a fully clipped upper half must leave no ink there.
  // Also exercise independent UV1 alphaMap, material arrays and lens blends.
  scene.remove(rig.group);
  const geom=new T.SphereGeometry(.37,64,48);
  geom.setAttribute('uv1',geom.attributes.uv.clone());
  geom.addGroup(0,geom.index.count,0);
  const mask=new T.DataTexture(new Uint8Array([255,255,255,255,255,0,255,0]),1,2);
  mask.needsUpdate=true;
  const mat=new T.MeshBasicMaterial({side:T.DoubleSide,alphaTest:.45});
  const mesh=new T.Mesh(geom,[mat]);mesh.position.y=.85;scene.add(mesh);
  try{
   for(const channel of ['map','alphaMap']){
    mask.channel=channel==='map'?0:1;mat[channel]=mask;mat.needsUpdate=true;
    const off=frame(0),on=frame(3);
    check(diff(off,on,0,height/2-8)>100,channel+' visible region');
    check(!diff(off,on,height/2+8,height),channel+' leaked into cutout');
    mat[channel]=null
   }
   mat.transparent=true;mat.opacity=.12;mat.alphaTest=0;mat.needsUpdate=true;
   check(!diff(frame(0),frame(3)),'opaque fill on transparent lens')
  }finally{geom.dispose();mat.dispose();mask.dispose()}
  return counts
 }finally{pass.dispose();rig.dispose();renderer.dispose()}
}

async function run(){
 const root=path.resolve(__dirname,'../../SSS/abdata');
 const {sha256,optionId}=require('../../SSS/DefaultData/Character/0000/runtime.json');
 const looks=JSON.parse(fs.readFileSync(path.join(root,'standard/presets',optionId+'.json')));
 const selected=['top/3','bottom/12','socks/4','shoes/5','innerTop/7','innerBottom/4','item0/1'];
 const all=process.argv.includes('--all');
 looks.catalog=looks.catalog.filter(r=>selected.includes(r.slot+'/'+r.selection)||all&&r.p.materials[0]?.role==='clothes');
 const needed=JSON.stringify(looks.catalog);
 for(const [id,r] of Object.entries(looks.files))if(needed.includes(id))
  r.content=fs.readFileSync(path.join(root,'standard',r.kind==='model'?'meshes':'textures',id)).toString('base64');
 const assets={'/preset':{path:path.join(root,'bundles',sha256+'.sss.zip')},
  '/start':{json:{looks,svCard:require('../../SSS/Tools/Builtin/coordinates.cjs')(),all}}};
 const code=buildSync({bundle:true,write:false,stdin:{resolveDir:path.resolve(__dirname,'../../SSS'),contents:`
  import * as T from 'three';
  import {Assembly} from './Core/Engine/Assembly/assembly.mjs';
  import {Compositor} from './Core/Renderer/Materials/compositor.mjs';
  import {sha} from './Core/Storage/library.mjs';
  import {dress} from './Core/Engine/Clothes/wardrobe.mjs';
  import {initializeMaker} from './Core/Engine/Character/starter.mjs';
  import {outlinePass} from './Core/Renderer/Materials/display.mjs';
  import {readRuntime} from './Core/IO/Packages/runtime-package.mjs';
  Object.assign(window,{T,Assembly,Compositor,sha,dress,initializeMaker,outlinePass,readRuntime});
 `}}).outputFiles[0].text;
 const browser=await chromium.launch({channel:'chrome',headless:true,args:process.env.SSS_GPU==='1'?[]:
  ['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
  const p=await browser.newPage({offline:true}),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error'||/GL_INVALID|WebGL:/i.test(m.text()))errors.push(m.text().slice(0,500))});
  await p.route('**/*',route=>route.fulfill(assets[new URL(route.request().url()).pathname]??
   {contentType:'text/html',body:'<!doctype html>'}));
  await p.goto('https://sss.test/');await p.addScriptTag({content:code});
  const result=await p.evaluate(test).finally(()=>assert.deepEqual(errors,[]));
  if(all){
   assert.equal(result.registered,34);
   if(process.argv.includes('--report')){
    const dir=path.resolve(__dirname,'../../Tests/Reports/sss/0000/ambience');fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,'mtoon.json'),JSON.stringify({sha256,optionId,result,errors},null,2)+'\n')
   }
  }
  console.log('PASS MToon outlines',result)
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
