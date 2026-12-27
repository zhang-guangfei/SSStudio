const assert=require('node:assert/strict');
const deps=require('../Shared/deps.cjs'),preview=require('../Shared/preview.cjs');
const {chromium}=deps('playwright');

async function run(){
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
 const errors=[],requests=[];
 try{
  const page=await browser.newPage({viewport:{width:1360,height:840},reducedMotion:'reduce'});
  const validator=await deps('esbuild').build({write:false,bundle:true,stdin:{
   resolveDir:require('node:path').resolve(__dirname,'../../SSS'),
   contents:'globalThis.validateClothGLB=require("gltf-validator").validateBytes'
  }});
  await page.addInitScript({content:validator.outputFiles[0].text});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,300))});
  page.on('response',r=>{if(r.status()>=400)errors.push(r.url()+' '+r.status())});
  page.on('request',r=>requests.push(r.url()));
  page.setDefaultTimeout(120000);
  await page.goto(await preview.url(browser));
  await page.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.querySelector('#app').inert);
  const urls=await page.evaluate(()=>Object.values(__CA_START__.looks.physics.rigs).map(r=>r.url));
  const physicsRequests=()=>requests.filter(path=>urls.some(url=>path.endsWith(url)));
  assert.equal(urls.length,35);
  assert.equal(physicsRequests().length,0,'no cloth payload on initial load');
  const result=await page.evaluate(async()=>{
   const c=await charaAuto.createCharacter('0000'),result=[];
   try{
    for(const choice of [{top:1,bottom:1},{top:27,bottom:null}]){
     await c.setClothes(choice);
     c.setClip('Default_Loop_001',{physics:true});await c.update();
     for(let frame=0;frame<=90;frame++)c.sample(frame/60);
     const state=c.sample(91/60).cloth;
     const moving=await c.capture('front');
     const model=await c.exportGLB();
     const bytes=await model.arrayBuffer();
     const length=new DataView(bytes).getUint32(12,true);
     const gltf=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,length)));
     const {issues}=await validateClothGLB(new Uint8Array(bytes));
     const problems=issues.messages.filter(m=>m.severity<=1);
     if(issues.numErrors||issues.numWarnings)throw Error(JSON.stringify(problems.slice(0,5)));
     const bones=gltf.nodes.filter(n=>n.extras?.svsBone).length;
     c.setClip('Default_Loop_001',{physics:false});await c.update();
     const rigid=c.sample(91/60).cloth;
     const still=await c.capture('front');
     const digest=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await b.arrayBuffer()))).join();
     result.push({state,rigid,bones,changed:await digest(moving)!==await digest(still)});
     const fields=c.getParameterDefinitions().filter(p=>p.id.startsWith('body.'));
     if(!fields.length)throw Error('No body parameters');
     c.setClip('Default_Loop_001',{physics:true});
     for(const v of [0,1]){
      c.setParameters(Object.fromEntries(fields.map(p=>[p.id,v])));await c.update();
      for(let i=0;i<90;i++){
       const {cloth}=c.sample(i/60);
       if(!Number.isFinite(cloth.maxOffset)||cloth.maxOffset>.7)throw Error('Unstable extreme body '+v)
      }
     }
     c.reset();await c.update()
    }
    return result
   }finally{c.dispose()}
  });
  console.log(result);
  for(const [i,row] of result.entries()){
   assert.equal(row.state.colliders,i?27:34);
   assert.equal(row.state.chains,i?8:9);
   assert.ok(row.state.enabled&&row.state.maxOffset>0&&row.changed);
   assert.ok(!row.rigid.enabled&&!row.rigid.steps&&row.rigid.contacts>0);
   assert.equal(row.bones,i?65:73)
  }
  if(!process.argv.includes('--release'))assert.equal(new Set(physicsRequests()).size,3);
  assert.deepEqual(errors,[])
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
