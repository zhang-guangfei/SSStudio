const deps=require('../Shared/deps.cjs');
// Public API only, in a blank offline document. Use the same content-addressed
// 00 package, part catalog and starting SVChara as the editor.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto'),{chromium}=deps('playwright');
const appRoot=path.resolve(__dirname,'../../SSS'),library=path.resolve(appRoot,'../SSS/abdata');
const {sha256,optionId,hair}=require('../../SSS/DefaultData/Character/0000/runtime.json');
const read=name=>fs.readFileSync(path.join(library,name));
function verified(name){
 const b=read(name);
 assert.equal(createHash('sha256').update(b).digest('hex'),path.basename(name).split('.')[0]);
 return b
}
const runtime=verified('bundles/'+sha256+'.sss.zip');
const looks=JSON.parse(verified('standard/presets/'+optionId+'.json'));
for(const [id,r] of Object.entries(looks.files))
 r.content=verified('standard/'+(r.kind==='model'?'meshes/':'textures/')+id).toString('base64');
const {digest}=JSON.parse(read('source/manifests/styles-0000.json'));
looks.masks=JSON.parse(verified('standard/presets/'+digest+'.json'));
const svCard=require('../../SSS/Tools/Builtin/coordinates.cjs')();

async function exercise(catalogOnly){
 const {createBrowserEngine}=await import('/Core/Automation/browser.mjs');
 const {readCard,svForCoordinate,defaultSV}=await import('/Core/IO/Cards/cards.mjs');
 const runtime=new Uint8Array(await (await fetch('/runtime.zip')).arrayBuffer());
 const source={runtime,...globalThis.offlineFixture};
 const a=await createBrowserEngine(source).createCharacter('0000');
 const additions=[];
 const check=(ok,msg)=>{if(!ok)throw Error(msg)};
 const eq=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
 const fails=async fn=>{try{await fn()}catch{return}throw Error('accepted invalid operation '+fn)};
 const hash=async()=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
  await (await a.capture('front')).arrayBuffer()))).join();
 const points=()=>a.getLandmarks().points;
 const diff=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
 const state=()=>a.getState(),initial=state();
 async function checkPerformance(){
  const base=await hash();
  const options=a.getPerformanceOptions(),{clips,motions,poseControls,posePresets,facialGroups}=options;
  check(clips.length===18&&motions.length===5&&poseControls.length===14&&posePresets.length===5,'catalog');
  facialGroups.eyes.pop();
  check(a.getPerformanceOptions().facialGroups.eyes.length===25,'shared options');
  for(const fn of [()=>a.setPose('missing'),()=>a.setPose({headYaw:100}),()=>a.setMotion('missing'),
   ()=>a.setMotion('wave',{speed:-1}),()=>a.setClip('missing'),()=>a.setClip(clips[0].id,{id:'wave'}),
   ()=>a.setFacials({eyes:25}),()=>a.setFacials({mouthOpen:1.1}),()=>a.sample(NaN),()=>a.setCoordinate(3)])
   await fails(fn);
  check(eq(initial,state()),'invalid edits leaked');
  const face={brow:2,eyes:1,eyeOpen:.75,mouth:2,mouthOpen:.7};
  a.setFacials(face);face.mouthOpen=0;
  await fails(()=>a.sample(1));await a.update();
  check(!state().expression&&state().facials.mouthOpen===.7&&base!==await hash(),'facials');
  a.setExpression('smile',.5);await a.update();
  check(!state().facials&&state().expression.weight===.5,'expression override');
  a.setPose('greet');await a.update();
  check(points().handRight[1]>points().shoulderRight[1]+.1,'preset hand');
  a.setPose({headYaw:-9});a.setMotion('wave',{speed:1.6,noBlink:true});await a.update();
  const neutral=points(),still=await hash(),wave=a.sample(1),raised=points(),moving=await hash();
  check(wave.period===2&&raised.handRight[1]>neutral.handRight[1]+.3&&moving!==still,'motion sampling');
  a.sample(3);check(diff(points().handRight,raised.handRight)<1e-7&&moving===await hash(),'loop');
  for(const clip of clips){
   a.setClip(clip.id,{speed:1.2});await a.update();
   const {period}=a.sample(0),first=points();
   check(!state().motion.id&&state().clip===clip.id&&period===clip.duration/1.2,'clip '+clip.id);
   a.sample(period*.4);
   check(diff(first.handLeft,points().handLeft)>1e-5,'clip hand '+clip.id);
   await fails(()=>a.sample(-1));
   a.sample(period);check(diff(first.handLeft,points().handLeft)<1e-7,'clip loop '+clip.id)
  }
  a.setMotion({id:'blink'});await a.update();
  check(!state().clip&&a.sample(1).blink===1,'return to procedural');
  a.setClip('');a.setFacials({eyes:2,mouth:1});a.setParameter('body.height',.63);
  a.setColors({top:{color:'#654321'},front:{color:'#345678'}});
  await a.setHair({back:2});await a.setAccessories({item3:{type:123,id:1}});
  await a.update();const edited=await hash();
  const change=async (index,ids)=>{
   const missing=await a.setCoordinate(index);check(!missing.length,'unknown style '+missing);
   await a.update();
   const d=state();
   check(d.sv.coordinate===index&&d.pose.headYaw===-9&&d.facials.eyes===2&&d.values.body0===.63,'lost edits');
   for(const [slot,id] of Object.entries(ids)){
    const recipe=source.looks.catalog.find(r=>r.slot===slot&&r.selection===id);
    const part=d.parts.find(p=>p.slot===slot);
    check(d.sv.slots[slot].id===id&&part?.asset===recipe.p.asset&&part.visible,'coordinate '+index+' '+slot)
   }
   return hash()
  };
  const office=await change(1,{top:6,bottom:17,socks:5,shoes:7});
  a.setColors({top:{color:'#aa7722'}}); // Switch with uncommitted edits.
  const summer=await change(2,{innerTop:3,innerBottom:2,shoes:26});
  check(!state().parts.some(p=>p.slot==='top'||p.slot==='bottom'),'stale uniform');
  a.setColors({shoes:{color:'#112233'}});
  const restored=await change(0,{top:3,bottom:12,socks:4,shoes:5,back:2});
  check(new Set([office,summer,restored]).size===3&&restored===edited,'outfit rendering drift');
  const native=await readCard(await a.exportCard());
  check(eq(native,state()),'assembly round trip');
  const game=await readCard(await a.exportSVChara()),slot=i=>svForCoordinate(game.source,i).slots;
  check(game.format==='SVChara'&&game.sv.coordinate===0&&game.values.body0===Math.fround(.63),'game card');
  check(slot(0).top.color==='#654321'&&slot(0).front.color==='#345678'&&slot(0).back.id===2&&
   slot(0).item3.type===123&&slot(1).top.color==='#aa7722'&&slot(2).shoes.color==='#112233','coordinate edits');
  a.reset();await a.update();
  check(eq(state(),initial)&&base===await hash(),'reset');
 }
 try{
  const original=defaultSV(source);
  check(original.coordinate===1&&original.slots.top.id===6&&original.slots.bottom.id===17,'original card outfit');
  check(initial.sv.coordinate===0&&initial.sv.slots.top.id===3&&initial.sv.slots.bottom.id===12,'initial casual outfit');
  const preset=await readCard(await a.exportSVChara());
  check(preset.format==='SVChara'&&eq(preset.sv,initial.sv),'default SVChara');
  const faceMap=doc=>doc.parts.find(p=>p.slot==='head').materials[0].map;
  check(original.face.cheekId===3&&initial.sv.face.cheekId===1,'maker-only blush');
  check(faceMap(initial)!==source.looks.headMaps[0].map,'stale diffuse map');
  for(const id of [0,1,2]){
   const expected=defaultSV(source,id);
   if(id===0)expected.face.cheekId=1;
   check(eq(svForCoordinate(preset.source,id),expected),'incorrect outfit '+id)
  }
  if(!catalogOnly)await checkPerformance();
  const styles=a.getStyles();
  for(const [i,{hair,clothes,items}] of [
   {hair:{front:21,back:7,side:2,otherHair:7},clothes:{top:47,bottom:30,socks:6,shoes:1},items:[48,49,33,34]},
   {hair:{front:9,back:8,side:5,otherHair:11},clothes:{top:18,bottom:4,socks:2,shoes:6},items:[52,55,36,31]}
  ].entries()){
   // Exercise a real transition before replacing the casual parts, including
   // the catalog-only run, where the performance sequence above is skipped.
   await a.setCoordinate(1);await a.update();
   check(eq(state().sv,original),'office outfit before catalog edits');
   check(faceMap(state())===source.looks.headMaps[0].map,'source makeup not restored');
   await a.setCoordinate(0);
   await a.setHair(hair);await a.setClothes(clothes);
   const accessories=Object.fromEntries(items.map((id,n)=>{
    const r=styles.find(r=>r.slot==='item0'&&r.id===id);
    check(r,'registered accessory '+id);
    return ['item'+n,{type:r.type,id}]
   }));
   await a.setAccessories(accessories);
   if(catalogOnly)await a.update();
   else{
    a.setClip('Default_Loop_002',{clearance:true});await a.update();a.sample(.5);
    const adjusted=points().handRight;
    a.setClip('Default_Loop_002',{clearance:false});await a.update();a.sample(.5);
    check(diff(adjusted,points().handRight)>1e-5,'arm clearance for new clothes')
   }
   const card=await readCard(await a.exportSVChara());
   check(card.sv.coordinate===0,'new coordinate');
   for(const [slot,value] of Object.entries({...hair,...clothes,...accessories})){
    const id=value.id??value;
    check(card.sv.slots[slot].id===id&&(!value.type||card.sv.slots[slot].type===value.type),'new part '+slot);
    const part=state().parts.find(p=>p.slot===slot);
    const recipe=source.looks.catalog.find(r=>r.slot===(slot.startsWith('item')?'item0':slot)&&r.selection===id);
    check(part.asset===recipe.p.asset,'wrong asset '+slot);
    additions.push({sample:i,slot,id,asset:part.asset})
   }
   a.reset();await a.update();
   check(eq(state(),initial),'catalog reset')
  }
  check(!document.querySelector('canvas'),'canvas mounted')
 }finally{a.dispose()}
 if(catalogOnly)return additions;
 const bare=await createBrowserEngine({runtime,hair:source.hair}).createCharacter('0000');
 try{
  await fails(()=>bare.setCoordinate(2));await fails(()=>bare.exportSVChara());
  bare.setMotion({noBlink:false});await bare.update();check(bare.sample(2.15).blink===1,'bare runtime')
 }finally{bare.dispose()}
 return additions
}

async function run(){
 const imports={'three':'/node_modules/three/build/three.module.js','three/addons/':'/node_modules/three/examples/jsm/',
  '@pixiv/three-vrm-materials-mtoon':'/node_modules/@pixiv/three-vrm-materials-mtoon/lib/three-vrm-materials-mtoon.module.js'};
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,350))});
  await page.route('**/*',r=>{
   const u=new URL(r.request().url()),file=u.pathname;
   if(u.origin!=='https://sss.test')return r.abort();
   if(file==='/')return r.fulfill({contentType:'text/html',body:'<!doctype html><script type="importmap">'+JSON.stringify({imports})+'</script>'});
   if(file==='/runtime.zip')return r.fulfill({body:runtime});
   return require('../Shared/serve-module.cjs')(r,file)
  });
  await page.goto('https://sss.test/');await page.context().setOffline(true);
  await require('../Fixtures/offline-fixture.cjs')(page,{looks,hair,svCard});
  const catalogOnly=process.argv.includes('--catalog-only');
  const additions=await page.evaluate(exercise,catalogOnly);
  assert.deepEqual(errors,[]);
  assert.equal(new Set(additions.map(p=>p.asset)).size,24);
  const report={sha256,optionId,additions,scope:catalogOnly?'catalog-only':'full'};
  fs.writeFileSync(path.join(appRoot,'../Tests/Reports/sss/0000/catalog-card.json'),JSON.stringify(report,null,2)+'\n');
  if(catalogOnly){
   console.log('PASS static catalog: default SVChara and 24 registered parts in two exported game cards');
   return
  }
  console.log('PASS 24 new registered parts, arm clearance and game card export');
  console.log('PASS offline API: facials, pose, motion, 18 clips, three coordinates, PNG assembly and SVChara')
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
