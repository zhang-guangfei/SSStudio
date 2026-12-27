const deps=require('../Shared/deps.cjs');
const preview=require('../Shared/preview.cjs');
// Runs the current source against the registered offline 0000 pack, without writing the release.
const fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {createHash}=require('node:crypto'),assert=require('node:assert/strict');
const {chromium}=deps('playwright'),{PNG}=deps('pngjs');
const here=path.resolve(__dirname,'../../SSS'),out=path.resolve(here,'../Tests/Reports/sss/0000/studio');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
// Keep the MToon calibration fixed across both frames, including geometry errors.
function compare(root,bundle){
 const ref=fs.readFileSync(path.join(root,'15_RenderCalibration','front.png'));
 const a=PNG.sync.read(ref);
 assert.ok(a.width>=1580&&a.height>=762);
 const roi={x:1180,y:302,width:200,height:300},alignment={height:532,x:8,y:50};
 function mae(name){
  const b=PNG.sync.read(fs.readFileSync(path.join(out,name+'.png')));
  let sum=0;
  for(let j=0;j<roi.height;j++)for(let i=0;i<roi.width;i++){
   const x=Math.floor((i+roi.x+.5-1280-alignment.x)*b.height/alignment.height+b.width/2);
   const y=Math.floor((j+roi.y+.5-162-alignment.y)*b.height/alignment.height);
   assert.ok(x>=0&&x<b.width&&y>=0&&y<b.height);
   const p=4*((j+roi.y)*a.width+i+roi.x),q=4*(y*b.width+x);
   for(let k=0;k<3;k++)sum+=Math.abs(a.data[p+k]-b.data[q+k])
  }
  return sum/(3*roi.width*roi.height)
 }
 const rgb8MAE={mtoon:mae('mtoon-head'),svs:mae('svs-head')};
 const check=path.join(out,'../svs/verification.json');
 if(fs.existsSync(check)){
  const svs=JSON.parse(fs.readFileSync(check));
  if(svs.webpage===bundle&&!svs.errors.length&&svs.screenshots.head===sha(fs.readFileSync(path.join(out,'svs-head.png')))){
   for(const [key,name] of Object.entries({svs8:'msaa',calibrated8:'calibrated'})){
    assert.equal(sha(fs.readFileSync(path.join(out,'../svs',name+'.png'))),svs.screenshots[name]);
    rgb8MAE[key]=mae('../svs/'+name)
   }
  }
 }
 return {reference:sha(ref),roi,alignment,rgb8MAE}
}
const idle=async page=>{
 await page.waitForFunction(()=>document.body.dataset.ready&&!document.querySelector('#app').inert);
 assert.equal(await page.getAttribute('body','data-ready'),'yes',await page.locator('#modal').textContent());
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
};
async function run(){
 fs.mkdirSync(out,{recursive:true});
 const release=process.argv.includes('--release'),reference=process.argv.slice(2).find(a=>a!=='--release');
 const entry=require('../../Packaging/paths.cjs').web;
 let browser;
 try{
  const errors=[],screenshots={},bundle=release?sha(fs.readFileSync(entry)):preview.fingerprint();
  browser=await chromium.launch({channel:'chrome',headless:true,args:process.env.SSS_GPU==='1'?[]:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
  const page=await browser.newPage({offline:release,viewport:{width:1600,height:1000},reducedMotion:'reduce',acceptDownloads:true});
  const error=m=>{errors.push(String(m));if(errors.length<=3)console.error(String(m).slice(0,3000))};
  page.on('pageerror',error);page.on('console',m=>{if(m.type()==='error')error(m.text())});
  await page.goto(release?pathToFileURL(entry).href:await preview.url(browser));await idle(page);
  const click=async selector=>{await page.click(selector);await idle(page)};
  const style=async mode=>{await page.selectOption('#maker-shading',mode);await idle(page);assert.equal(await page.inputValue('#maker-shading'),mode)};
  const frame=async()=>{
   const pending=page.waitForEvent('download');
   await page.locator('[data-act=capture]').first().evaluate(button=>button.click());
   const bytes=fs.readFileSync(await (await pending).path());
   await idle(page);assert.deepEqual(errors,[]);
   return bytes
  };
  const capture=async name=>{
   const bytes=await frame();
   screenshots[name]=sha(bytes);
   fs.writeFileSync(path.join(out,name+'.png'),bytes);
   console.log(name,bytes.length,screenshots[name])
  };
  const styles=await page.locator('#maker-shading option').evaluateAll(nodes=>nodes.map(el=>el.value));
  assert.deepEqual(styles,['svs','mtoon']);
  const initialStyle=await page.inputValue('#maker-shading');
  assert.equal(initialStyle,'svs');
  await preview.showCamera(page);
  await click('#maker-controls [data-camera=head]');
  await capture('svs-head');await style('mtoon');await capture('mtoon-head');
  assert.notEqual(screenshots['mtoon-head'],screenshots['svs-head']);
  await style('svs');assert.equal(sha(await frame()),screenshots['svs-head'],'restore startup SVS');
  await style('mtoon');await capture('restored-head');
  assert.equal(screenshots['mtoon-head'],screenshots['restored-head']);
  await style('svs');await click('#maker-controls [data-camera=front]');await capture('svs-full');
  await click('[data-act=export]');
  const pending=page.waitForEvent('download');
  await click('#popover [data-act=save-model][data-ref=glb]');
  const glb=fs.readFileSync(await (await pending).path());
  const {issues}=await deps('gltf-validator').validateBytes(glb,{maxIssues:100});
  const model=JSON.parse(glb.toString('utf8',20,20+glb.readUInt32LE(12)));
  const exported={bytes:glb.length,errors:issues.numErrors,warnings:issues.numWarnings,skins:model.skins.length,images:model.images.length};
  assert.equal(exported.errors,0);assert.ok(exported.skins&&exported.images);
  await click('#pv-open');await click('[data-pv-tab=clothes]');
  assert.equal(await page.getAttribute('#pv-panel [data-coordinate="0"]','aria-pressed'),'true');
  for(const [coordinate,id] of [[1,'office'],[2,'swim'],[0,'casual']]){
   await click('#pv-panel [data-coordinate="'+coordinate+'"]');await capture('svs-'+id)
  }
  assert.equal(screenshots['svs-full'],screenshots['svs-casual'],'restore startup casual outfit');
  assert.equal(new Set(['casual','swim','office'].map(id=>screenshots['svs-'+id])).size,3);
  await click('[data-pv-tab=light]');
  assert.equal(await page.locator('[data-act=svs-calibrate]').count(),0);
  for(const [key,angle] of [['azimuth',11.85978],['elevation',25.16196]]){
   const value=Number(await page.inputValue('#pv-panel [data-edit="light:'+key+'"]'));
   assert.ok(Math.abs(value-angle)<.00001,'default light '+key)
  }
  await page.locator('#pv-panel [data-edit="light:azimuth"]').fill('-72');await idle(page);
  await capture('svs-light');assert.notEqual(screenshots['svs-casual'],screenshots['svs-light']);
  await click('#undo');assert.equal(sha(await frame()),screenshots['svs-casual'],'restore calibrated light');
  await click('[data-pv-tab=display]');const modes=['none','soft','blur','sharp'];
  for(const mode of modes){
   await page.selectOption('#pv-panel [data-edit="shadow:mode"]',mode);await idle(page);
   assert.equal(await page.inputValue('#maker-shading'),'svs');await capture('svs-'+mode)
  }
  assert.equal(new Set(modes.map(m=>screenshots['svs-'+m])).size,modes.length);
  const result={bundle,styles,initialStyle,screenshots,exported,errors,browser:browser.version(),time:new Date().toISOString()};
  if(release)result.webpage=bundle;
  if(reference)console.log(result.comparison=compare(reference,bundle));
  fs.writeFileSync(path.join(out,'verification.json'),JSON.stringify(result,null,2)+'\n')
 }finally{
  if(browser)await browser.close();
 }
}
run().catch(e=>{console.error(e);process.exitCode=1})

