const deps=require('../Shared/deps.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {build}=deps('esbuild'),{chromium}=deps('playwright');
const {createHash}=require('node:crypto');
const pointer=require('../../SSS/DefaultData/Character/0000/runtime.json'),root=path.resolve(__dirname,'../..');
const source=fs.readFileSync(path.join(root,'SSS/abdata/bundles',pointer.sha256+'.sss.zip'));
assert.equal(pointer.sha256,createHash('sha256').update(source).digest('hex'));

async function check(data){
 const engine=createEngine(data),model=await engine.createCharacter('0000'),example=await engine.createCharacter('0000');
 const must=(v,msg)=>{if(!v)throw Error(msg)};
 const pick=(o,keys)=>Object.fromEntries(keys.map(k=>[k,o[k]]));
 const pair=(o,keys)=>['Left','Right'].flatMap(s=>keys.map(k=>k+s));
 const record=await model.getSurfaceLandmarks(),before=model.getState(),initial=model.getMeasurements();
 const tests=[];
 try{
  const reference=model.projectLandmarks('front');
  const pixels=pick(reference.points,['chin','crown','earLeft','earRight']);
  const camera=model.calibrateView('front',pixels);
  must(Math.abs(camera.scale-reference.scale)<1e-8&&Math.hypot(...camera.origin.map((x,i)=>x-reference.origin[i]))<1e-8,'calibration');
  const front=model.projectLandmarks('front'),side=model.projectLandmarks('side');
  must(front.points.earLeft[0]>front.points.earRight[0]&&side.points.noseTip[0]<side.points.earRight[0],'orientation');
  const head={face0:.45,face9:.28,face16:.64,face30:.62,face31:.37,face35:.79,face37:.25,face39:.3,face40:.85};
  const body={body0:.83,body14:.4,body22:.635};
  for(const kind of ['front','multiview','measurements','calibrated']){
   const hidden=kind==='front'||kind==='calibrated'?head:kind==='measurements'?{body0:.72,face31:.62,body14:.52}:
    {...head,...body,face10:.77,face36:.34,face41:.21};
   example.reset();example.setParameters(hidden);await example.update();
   const target={},parameters=Object.keys(hidden);
   if(kind==='measurements')target.measurements=pick(example.getMeasurements(),['height','eyeSpacing','shoulderSpan']);
   else{
    const camera=kind==='calibrated'?{scale:4000,origin:[512,6230]}:undefined;
    const front=example.projectLandmarks('front',camera);
    if(kind==='calibrated'){
     target.views={front:{anchors:pick(front.points,['crown','chin']),points:pick(front.points,
      ['chin','mouth','noseTip','crown',...pair(front,['eyeInner','eyeOuter','mouth','cheek','temple','chin','jaw'])])}}
    }else target.views={front};
    if(kind==='multiview')target.views.side=example.projectLandmarks('side')
   }
   const opts={parameters,iterations:10,toleranceMm:.001},start=performance.now();
   if(kind==='front'){
    const trial=await model.fitReference(target,{...opts,apply:false});
    must(trial.errorMm<trial.initialErrorMm&&JSON.stringify(before)===JSON.stringify(model.getState())&&
     JSON.stringify(record)===JSON.stringify(model.getSurfaceLandmarks()),'trial modified state')
   }
   const result=await model.fitReference(target,opts);
   const maxDelta=Math.max(...parameters.map(k=>Math.abs(model.getState().values[k]-hidden[k])));
   tests.push({kind,...result,maxDelta,milliseconds:performance.now()-start});
   console.log(kind,JSON.stringify(tests.at(-1)));
   must(result.errorMm<result.initialErrorMm*.025&&maxDelta<.035,'fit not accurate enough '+kind);
   must(result.trace.every((v,i,a)=>i===0||v<a[i-1]),'residual did not decrease');
   if(kind==='multiview'){
    const values=model.getState().values;
    const recovered=await readCard(await model.exportCard());
    must(JSON.stringify(values)===JSON.stringify(recovered.values),'native card round trip');
    example.reset();example.setParameters(model.exportShape().values);await example.update();
    must(JSON.stringify(model.getSurfaceLandmarks())===JSON.stringify(example.getSurfaceLandmarks()),'model replay')
   }
   model.reset();await model.update();
   must(JSON.stringify(model.getMeasurements())===JSON.stringify(initial),'reset drift')
  }
  for(const [target,opts] of [[{},{}],[{views:{front:{points:{bad:[0,0]}}}},{}],
    [{measurements:{height:-1}},{}],[{measurements:{height:2}},{parameters:['body0','body.height']}]]){
   let caught=false;
   try{await model.fitReference(target,opts)}catch{caught=true}
   must(caught,'accepted invalid target')
  }
  must(JSON.stringify(before)===JSON.stringify(model.getState()),'invalid input changed character');
  return {tests,landmarks:Object.keys(record.points).length,calibration:true,replay:true,roundTrip:true,invalidRejected:4}
 }finally{model.dispose();example.dispose()}
}
async function main(){
 const bundle=await build({bundle:true,write:false,stdin:{resolveDir:path.join(__dirname,'../../SSS'),contents:
  "import {createBrowserEngine} from './Core/Automation/browser.mjs';import {readCard} from './Core/IO/Cards/cards.mjs';globalThis.createEngine=createBrowserEngine;globalThis.readCard=readCard"}});
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const p=await browser.newPage(),errors=[];
  p.on('pageerror',e=>errors.push(e.message));p.on('console',msg=>{if(msg.type()==='log')console.log(msg.text())});
  await p.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><title>Test</title>'}));
  await p.goto('https://sss.test/');await p.context().setOffline(true);
  await p.addScriptTag({content:bundle.outputFiles[0].text});
  const result=await p.evaluate(check,{runtime:source.toString('base64'),hair:pointer.hair});
  assert.deepEqual(errors,[]);
  assert.equal(result.landmarks,42);
  const dir=path.join(root,'Tests/Reports/sss/0000/automation');
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(dir,'fit-reference.json'),JSON.stringify({...result,source:pointer.sha256},null,2)+'\n');
  console.log('PASS fitting, dry run, projection, measurements, export, replay and input validation')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})

