'use strict';
// Run against the local charaAuto preview. A fresh, reduced-motion context
// keeps the original 00 outfit, pose and camera fixed across all four captures.
const {chromium}=require('../../../Tests/Shared/deps.cjs')('playwright');
const {showCamera}=require('../../../Tests/Shared/preview.cjs');
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const output=path.resolve(__dirname,'../../../Tests/Reports/sss/0000/asset-view');
async function capture(){
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
 try{
  const page=await browser.newPage({viewport:{width:1250,height:1000},reducedMotion:'reduce',acceptDownloads:true});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const response=await page.goto('http://127.0.0.1:8888/');
  assert.equal(response.headers()['x-sss-preview'],'charaAuto');
  const idle=async()=>{
   await page.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.querySelector('#app').inert);
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   assert.deepEqual(errors,[]);
  };
  const click=async s=>{await page.click(s);await idle()};
  const frame=async()=>{
   const download=page.waitForEvent('download');
   await page.locator('[data-act=capture]').first().evaluate(b=>b.click());
   const png=fs.readFileSync(await (await download).path());
   await idle();
   return png;
  };
  await idle();
  await showCamera(page);
  await click('#maker-controls [data-camera=bust]');
  await click('#pv-open');
  await click('[data-pv-tab=clothes]');
  assert.equal(await page.getAttribute('#pv-panel [data-coordinate="0"]','aria-pressed'),'true');
  await click('[data-pv-tab=light]');
  const azimuth='#pv-panel [data-edit="light:azimuth"]';
  assert.ok(Math.abs(+await page.inputValue(azimuth)-11.85978)<.001);
  const files={};
  for(const mode of ['svs','mtoon']){
   await page.selectOption('#maker-shading',mode);await idle();
   assert.equal(await page.inputValue('#maker-shading'),mode);
   const baseline=await page.inputValue(azimuth);
   console.log(mode,'azimuth',baseline);
   files[mode]=await frame();
   await page.locator(azimuth).fill('-72');await idle();
   files[mode+'-side']=await frame();
   assert.ok(!files[mode].equals(files[mode+'-side']));
   await click('#undo');
   assert.equal(await page.inputValue(azimuth),baseline);
   assert.ok(files[mode].equals(await frame()),'Camera or outfit changed');
  }
  assert.ok(!files.svs.equals(files.mtoon));
  fs.mkdirSync(output,{recursive:true});
  for(const [name,png] of Object.entries(files)){
   fs.writeFileSync(path.join(output,'surface-'+name+'.png'),png);
   console.log(name,png.readUInt32BE(16),png.readUInt32BE(20),png.length);
  }
 }finally{await browser.close()}
}
capture().catch(error=>{console.error(error);process.exitCode=1});
