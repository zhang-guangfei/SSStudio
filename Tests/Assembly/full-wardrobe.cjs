// Exercise the public engine in Chrome with the same delivery path as the UI.
const {chromium}=require('../Shared/deps.cjs')('playwright');
const preview=require('../Shared/preview.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const labels=require('../../SSS/DefaultData/Character/0000/wardrobe-zh.json');
const out=path.resolve(__dirname,'../Reports/sss/0000/wardrobe');
async function run(){
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
 const errors=[],results=[];
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,300))});
  page.on('response',r=>{if(r.status()>=400)errors.push(r.url()+' '+r.status())});
  page.setDefaultTimeout(120000);
  await page.goto(await preview.url(browser));
  await page.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.querySelector('#app').inert);
  const groups=await page.evaluate(async()=>{
   const engine=await charaAuto.createCharacter('0000');
   const groups={};
   for(const {slot,id} of engine.getStyles()){
    if(['top','bottom','innerTop','innerBottom','gloves','legwear','socks','shoes'].includes(slot))
     (groups[slot]??=[]).push(id)
   }
   engine.dispose();return groups
  });
  assert.deepEqual(Object.entries(groups).flatMap(([slot,ids])=>ids.map(id=>slot+'/'+id)).sort(),Object.keys(labels).sort());
  for(const [slot,ids] of Object.entries(groups)){
   const rows=await page.evaluate(async({slot,ids})=>{
    const engine=await charaAuto.createCharacter('0000'),rows=[];
    try{
     for(const id of ids){
      try{
       await engine.setClothes({[slot]:id});
       await engine.update();
       const doc=engine.getState(),part=doc.parts.find(p=>p.slot===slot);
       if(!part?.visible||doc.sv.slots[slot].id!==id||part.mode!=='skin')throw Error('Selection mismatch');
       const image=await engine.capture('front');
       if(image.size<1000)throw Error('Invalid preview');
       rows.push({id,slot,asset:part.asset,materials:Object.keys(part.materials).length,png:image.size})
      }catch(error){rows.push({slot,id,error:error.message});engine.reset();await engine.update()}
     }
    }finally{engine.dispose()}
    return rows
   },{slot,ids});
   const failures=rows.filter(r=>r.error);
   results.push(...rows);
   console.log(slot,rows.length-failures.length,'/',ids.length,failures.slice(0,5));
   fs.mkdirSync(out,{recursive:true});
   fs.writeFileSync(path.join(out,process.argv.includes('--release')?'offline.json':'dev.json'),JSON.stringify({results,errors},null,2)+'\n')
  }
  assert.deepEqual(results.filter(r=>r.error),[]);
  assert.deepEqual(errors,[])
 }finally{await browser.close()}
}
run().catch(error=>{console.error(error);process.exitCode=1});
