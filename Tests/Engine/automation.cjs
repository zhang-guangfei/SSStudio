const deps=require('../Shared/deps.cjs');
const preview=require('../Shared/preview.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto');
const {chromium}=deps('playwright'),{build}=deps('esbuild'),{PNG}=deps('pngjs');
const root=path.resolve(__dirname,'../..'),out=path.join(root,'Tests/Reports/sss/0000/automation');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const pointer=require('../../SSS/DefaultData/Character/0000/runtime.json');
const source=fs.readFileSync(path.join(root,'SSS/abdata/bundles',pointer.sha256+'.sss.zip'));
assert.equal(pointer.sha256,digest(source));

async function exercise(makerValues){
 const check=(ok,msg)=>{if(!ok)throw Error(msg)};
 const engine=globalThis.charaAuto;
 const a=await engine.createCharacter('0000'),b=await engine.createCharacter('0000');
 const original=a.getState(),definitions=a.getParameterDefinitions(),baseline=a.getMeasurements();
 const landmarks=a.getLandmarks();
 check(definitions.length===97&&definitions.filter(d=>d.linked).length===97,'parameters');
 check(!landmarks.missing.length&&Object.keys(landmarks.points).length===18,'landmarks');
 check(baseline.height>1&&!baseline.missing.length,'missing body surfaces '+JSON.stringify(baseline));
 const encode=async blob=>new Promise(resolve=>{
  const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.readAsDataURL(blob)
 });
 try{
  let rejected=0;
  try{a.setParameters({'face.eyeWidth':.85,'body.height':-1})}catch{rejected++}
  try{await a.setHair({front:null,back:99999})}catch{rejected++}
  check(rejected===2&&JSON.stringify(a.getState())===JSON.stringify(original),'batch atomicity');
  a.setParameter('face.eyeWidth',.65);
  a.setParameter('face.chinWidth',.32);
  a.setParameter('body.height',.58);
  await a.setHair({front:3,back:11});
  a.setExpression('smile',.5);
  const plan=await a.update(),edited=a.getMeasurements(),state=a.getState();
  check(edited.height>baseline.height&&state.values.face35===.65&&state.values.face9===.32,'geometry change');
  check(JSON.stringify(b.getState())===JSON.stringify(original),'instances share edits');
  const files={};
  for(const view of ['front','side','back'])files[view+'.png']=await encode(await a.capture(view));
  for(const mode of ['solid','wireframe','skeleton','weights'])
   files[mode+'.png']=await encode(await a.capture('front',{mode,bone:'cf_s_arm02_L'}));
  check(new Set(Object.values(files)).size===7,'diagnostic captures');
  check(files['front.png']===await encode(await a.capture('front')),'diagnostic mode leaked into preview');
  a.setLook({eyes:'camera'});a.setLook({head:'camera'});await a.update();
  check(a.getState().look.eyes==='camera'&&a.getState().look.head==='camera','independent look options');
  const fixed=a.getLandmarks();
  check(files['side.png']!==await encode(await a.capture('side')),'camera follow missing from capture');
  check(JSON.stringify(fixed)===JSON.stringify(a.getLandmarks()),'capture changed the live pose');
  a.setLook({eyes:'front',head:'pose'});await a.update();
  check(files['side.png']===await encode(await a.capture('side')),'camera follow reset');
  files['sample.chara.png']=await encode(await a.exportCard());
  files['sample.glb']=await encode(await a.exportGLB());
  await a.setHair({front:null});await a.update();
  check(!a.getState().parts.find(p=>p.slot==='front').visible,'hide hair');
  a.reset();await a.update();
  check(JSON.stringify(a.getState())===JSON.stringify(original),'reset state');
  check(JSON.stringify(a.getMeasurements())===JSON.stringify(baseline),'reset geometry');
  let seed=37;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  for(let i=0;i<18;i++){
   a.setParameters(Object.fromEntries(definitions.map(d=>[d.id,i<2?i:random()])));
   const result=await a.update(),m=a.getMeasurements();
   check(!result.issues.length&&result.drives.every(d=>Number.isFinite(d.value))&&!m.missing.length&&
    m.height>0&&m.headWidth>0,'invalid combined parameters')
  }
  a.reset();await a.update();
  check(JSON.stringify(a.getMeasurements())===JSON.stringify(baseline),'combined reset drift');
  // The bare runtime keeps its original defaults. Independently apply the
  // card values on that rig for comparison with the full editor build.
  a.setParameters(makerValues);await a.update();
  return {baseline,makerBaseline:a.getMeasurements(),edited,landmarks,definitions,files,plan,reset:true,combined:18,weightBone:'cf_s_arm02_L'}
 }finally{a.dispose();b.dispose()}
}
async function run(){
 fs.mkdirSync(out,{recursive:true});
 const browser=await chromium.launch({channel:'chrome',headless:true}),errors=[];
 try{
  // A secure blank document, with no application UI, storage or network.
  const bundle=await build({bundle:true,write:false,stdin:{resolveDir:path.resolve(__dirname,'../../SSS'),
   contents:"import {createBrowserEngine} from './Core/Automation/browser.mjs';globalThis.createEngine=createBrowserEngine"}})
  const page=await browser.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,450))});
  await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><title>Test</title>'}));
  await page.goto('https://sss.test/');await page.context().setOffline(true);
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  await page.evaluate(data=>{globalThis.charaAuto=createEngine(data)},{runtime:source.toString('base64'),hair:pointer.hair});
  const cardFile=fs.readFileSync(path.join(root,'SSS/abdata/source/configurations/0000/ill_Default_Female__-8049414255271642089.bytes'));
  const {values}=await require('../../SSS/Core/IO/Cards/cards.mjs').readCard(new Blob([cardFile]));
  const {files,plan,definitions,...report}=await page.evaluate(exercise,values);
  assert.equal(await page.locator('canvas').count(),0);
  assert.equal(plan.issues.length,0);
  const {unzipSync}=deps('three/addons/libs/fflate.module.js');
  const bindings=JSON.parse(Buffer.from(unzipSync(source)['assembly.json'])).bindings;
  assert.ok(plan.bodySprings);
  assert.equal(plan.drives.filter(d=>d.key==='body9').length,33);
  assert.deepEqual(new Set(plan.linked),new Set(bindings.map(b=>b.key)));
  assert.equal(plan.drives.filter(d=>d.slot!=='base').length,bindings.filter(b=>b.slot!=='base').length);
  assert.equal(new Set([files['front.png'],files['side.png'],files['back.png']]).size,3);
  const hashes={};
  for(const [name,encoded] of Object.entries(files)){
   const bytes=Buffer.from(encoded,'base64');
   if(name.endsWith('.glb')){
    const {issues}=await deps('gltf-validator').validateBytes(bytes);
    report.glb={errors:issues.numErrors,warnings:issues.numWarnings};
    assert.equal(issues.numErrors,0)
   }else{
    const png=PNG.sync.read(bytes);
    assert.equal(png.width,768);assert.equal(png.height,1024);
    if(name==='sample.chara.png'){
     const card=await require('../../SSS/Core/IO/Cards/cards.mjs').readCard(new File([bytes],name));
     assert.deepEqual([card.values.face35,card.values.face9,card.values.body0,card.expression.weight],[.65,.32,.58,.5])
    }
   }
   hashes[name]=digest(bytes);fs.writeFileSync(path.join(out,name),bytes)
  }
  // Public API includes maker defaults and the three original coordinates.
  await page.unrouteAll();await page.context().setOffline(false);await page.goto((await preview.url(browser)));
  await page.waitForSelector('#app.maker',{timeout:20000});
  const check=await page.evaluate(async()=>{
   const ch=await globalThis.charaAuto.createCharacter('0000');
   try{
    const original=ch.getState(),measurements=ch.getMeasurements();
    const defaults=ch.getParameterDefinitions();
    const missing=await ch.setCoordinate(1);await ch.update();
    ch.reset();await ch.update();
    return {measurements,defaults,missing,restored:JSON.stringify(ch.getState())===JSON.stringify(original)}
   }finally{ch.dispose()}
  });
  assert.deepEqual(check.measurements,report.makerBaseline);
  assert.deepEqual(check.defaults,definitions.map(d=>({...d,value:values[d.key]})));
  assert.deepEqual(check.missing,[]);assert.ok(check.restored);assert.deepEqual(errors,[]);
  fs.writeFileSync(path.join(out,'parameters.json'),JSON.stringify(definitions,null,2)+'\n');
  fs.writeFileSync(path.join(out,'verification.json'),JSON.stringify({...report,source:pointer.sha256,hashes,
   uiIndependent:true,drives:plan.drives.length,errors},null,2)+'\n');
  console.log('PASS automation',report.baseline.height,report.edited.height,report.glb)
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
