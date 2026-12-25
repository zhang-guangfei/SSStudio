const deps=require('../Shared/deps.cjs');
// Load the original ES modules directly. No UI, persisted library or build.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=deps('playwright');
const {createHash}=require('node:crypto');
const appRoot=path.resolve(__dirname,'../../SSS');
const library=path.resolve(appRoot,'../SSS/abdata');
const {sha256,optionId,hair}=require('../../SSS/DefaultData/Character/0000/runtime.json');
const read=name=>fs.readFileSync(path.join(library,name));
const runtime=read('bundles/'+sha256+'.sss.zip');
assert.equal(createHash('sha256').update(runtime).digest('hex'),sha256);
const looks=JSON.parse(read('standard/presets/'+optionId+'.json'));
const svCard=require('../../SSS/Tools/Builtin/coordinates.cjs')();
const shaderInfo=JSON.parse(read('source/manifests/svs-shaders-0000.json'));
const shaders=read('material/shaders/'+shaderInfo.sha256+'.json');
assert.equal(createHash('sha256').update(shaders).digest('hex'),shaderInfo.sha256);
const files=new Map([['/runtime.zip',runtime],['/svs-shaders.json',shaders]]);
for(const [id,r] of Object.entries(looks.files)){
 const b=read('standard/'+(r.kind==='model'?'meshes/':'textures/')+id);
 assert.equal(createHash('sha256').update(b).digest('hex'),id.split('.')[0]);
 r.content=b.toString('base64')
}
const imports={'three':'/node_modules/three/build/three.module.js',
 'three/addons/':'/node_modules/three/examples/jsm/',
 '@pixiv/three-vrm-materials-mtoon':'/node_modules/@pixiv/three-vrm-materials-mtoon/lib/three-vrm-materials-mtoon.module.js'};

async function exercise(){
 const {looks,hair,svCard}=globalThis.offlineFixture;
 const {createBrowserEngine}=await import('/Core/Automation/browser.mjs');
 const {defaultSV}=await import('/Core/IO/Cards/cards.mjs');
 const runtime=new Uint8Array(await (await fetch('/runtime.zip')).arrayBuffer());
 const svsShaders=await (await fetch('/svs-shaders.json')).json();
 const check=(ok,what)=>{if(!ok)throw Error(what)};
 const digest=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()))).join();
 // Read embedded textures directly from a GLB exported before any capture.
 async function tintImages(blob){
  const bytes=await blob.arrayBuffer(),size=new DataView(bytes).getUint32(12,true);
  const data=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,size)));
  const result=[];
  for(const {name,source} of data.textures){
   if(name!=='TintComposite')continue;
   const image=data.images[source];
   const v=data.bufferViews[image.bufferView],start=28+size+(v.byteOffset??0);
   result.push(await digest(new Blob([bytes.slice(start,start+v.byteLength)])))
  }
  return result
 }
 const engine=createBrowserEngine({runtime,hair,looks,svCard,svsShaders});
 const a=await engine.createCharacter('0000'),initial=a.getState();
 const part=slot=>a.getState().parts.find(p=>p.slot===slot);
 try{
  check(initial.sv.coordinate===0&&initial.light.style==='svs','startup outfit and shader');
  check(Math.abs(initial.light.azimuth-11.85978)<.00001&&Math.abs(initial.light.elevation-25.16196)<.00001,'startup light');
  const casual=defaultSV({svCard},0);
  for(const slot of ['top','bottom','socks','shoes','innerTop','innerBottom']){
   const field=casual.slots[slot];
   const recipe=looks.catalog.find(r=>r.slot===slot&&r.selection===field.id);
   check(initial.sv.slots[slot].id===field.id&&part(slot)?.asset===recipe.p.asset,'casual '+slot);
   check(part(slot).materials[0].tints.every((color,i)=>color===[field.color,field.color2,field.color3][i]),'tint '+slot)
  }
  const catalog=a.getStyles();
  check(catalog.length===looks.catalog.length,'catalog size');
  const baseImages=await tintImages(await a.exportGLB());
  check(baseImages.length>=4,'missing tint images');
  const before=await digest(await a.capture('front'));
  a.setColors({top:{color:'#ff0000',color2:'#ff0000',color3:'#ff0000'}});
  await a.update();
  const colored=await tintImages(await a.exportGLB());
  check(baseImages.filter(v=>!colored.includes(v)).length===1,'expected exactly one changed tint layer');
  check(before!==await digest(await a.capture('front')),'recolor not rendered');
  let rejected=0;
  try{await a.setHair({front:null,back:99999})}catch{rejected++}
  try{await a.setClothes({top:6,side:1})}catch{rejected++}
  try{a.setColors({top:{color:'#000000'},front:{bad:'#000000'}})}catch{rejected++}
  check(rejected===3&&part('front').visible&&part('top').materials[0].tints[0]==='#ff0000','atomic edits');
  await a.setHair({front:1,back:2,side:1,otherHair:1});
  await a.setClothes({gloves:1});
  await a.setAccessories({item3:{type:123,id:1}});
  await a.update();
  for(const slot of ['front','back','side','otherHair','gloves','item3']){
   const r=looks.catalog.find(r=>!r.default&&r.slot===(slot==='item3'?'item0':slot));
   check(part(slot)?.asset===r.p.asset&&part(slot).visible&&part(slot).mode===r.p.mode,slot);
   check(a.getState().sv.slots[slot].id===r.selection,slot+' selection')
  }
  check(a.getState().sv.slots.item3.type===123,'accessory type');
  await a.setHair({front:null});await a.update();
  check(!part('front').visible,'hide hair');
  await a.setHair({front:3,back:11});await a.update();
  check(part('front').visible&&part('front').asset===initial.parts.find(p=>p.slot==='front').asset,'original hair');
  a.reset();await a.update();
  check(JSON.stringify(a.getState())===JSON.stringify(initial),'reset');
  check(before===await digest(await a.capture('front')),'reset pixels');
  check(document.querySelectorAll('canvas').length===0,'unexpected UI')
 }finally{a.dispose()}
 const b=await createBrowserEngine({runtime,hair}).createCharacter('0000');
 try{
  // Without the external catalog or shader bundle the baseline is the
  // embedded assembly. Loading that fallback must not apply the editor preset.
  const legacy=b.getState();
  check(legacy.sv.coordinate===1&&legacy.sv.slots.top.id===6&&legacy.sv.slots.bottom.id===17,'legacy outfit');
  check(legacy.light.azimuth===19&&legacy.light.elevation===32,'legacy light');
  await b.setHair({front:null});await b.update();
  check(!b.getState().parts.find(p=>p.slot==='front').visible,'legacy hide');
  await b.setHair({front:3,back:11});await b.update();
  check(JSON.stringify(b.getState())===JSON.stringify(legacy),'legacy restore')
 }finally{b.dispose()}
}

async function run(){
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,350))});
  await page.route('**/*',r=>{
   const u=new URL(r.request().url()),file=u.pathname;
   if(u.origin!=='https://sss.test')return r.abort();
   if(file==='/')return r.fulfill({contentType:'text/html',body:'<!doctype html><script type="importmap">'+JSON.stringify({imports})+'</script>'});
   if(files.has(file))return r.fulfill({body:files.get(file)});
   return require('../Shared/serve-module.cjs')(r,file)
  });
  await page.goto('https://sss.test/');await page.context().setOffline(true);
  await require('../Fixtures/offline-fixture.cjs')(page,{looks,hair,svCard});
  await page.evaluate(exercise);
  assert.deepEqual(errors,[]);
  console.log('PASS casual preset, SVS calibration, GLB tints before capture, combined edits, reset and legacy hair')
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
