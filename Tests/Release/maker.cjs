const deps=require('../Shared/deps.cjs');
const outputs=require('../../Packaging/paths.cjs');
// The two calibration solids exist only in a temporary, offline copy of the app.
// Only the unchanged empty build may produce the published UI screenshots.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawn}=require('node:child_process'),{once}=require('node:events');
const {pathToFileURL}=require('node:url');
const {createHash}=require('node:crypto');
const {chromium}=deps('playwright');
const {PNG}=deps('pngjs');
const {fixture}=require('../Fixtures/fixtures.cjs');
const probe=require('../Rendering/scene-validation.cjs');
const compile=require('../../SSS/Tools/Builtin/compile.cjs');
const root=path.resolve(__dirname,'../..'),out=path.join(root,'Tests/Reports/sss');
const entry=outputs.web,html=fs.readFileSync(entry,'utf8');
const sha=(data,format='hex')=>createHash('sha256').update(data).digest(format);
const checks=[],screenshots={},errors=[];
const pass=label=>{checks.push(label);console.log('PASS '+label)};
const desktop={width:1600,height:1000},phone={width:390,height:844};
const marker=/\/\*CA_FOUNDATION\*\/\s*null\s*\/\*CA_END\*\//g;
const base=fs.realpathSync(os.tmpdir());
let server;

function calibrationCopies(dir,profile){
 assert.equal(html.match(marker)?.length,1,'Expected a single empty foundation placeholder');
 const folder=path.join(dir,'inputs');
 fs.mkdirSync(folder);
 fs.writeFileSync(path.join(folder,'body.glb'),fixture());
 fs.writeFileSync(path.join(folder,'head.glb'),fixture({offset:1}));
 fs.writeFileSync(path.join(folder,'profile.json'),JSON.stringify(profile??{
  format:'charaAuto.Profile',version:1,values:{face0:.66},
  bindings:[{key:'face0',slot:'head',kind:'morph',target:0,low:0,center:0,high:1}]
 }));
 const payload=compile(folder);
 assert.notEqual(payload.body,payload.head);
 assert.equal(payload.mode,'world');
 const source=html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
 assert.ok(source&&source.match(marker)?.length===1,'Missing embedded script');
 const oldDigest=sha(source,'base64');
 assert.ok(html.includes("'sha256-"+oldDigest+"'"),'Invalid CSP of original build');
 const updated=source.replace(marker,()=>JSON.stringify(payload));
 const csp=text=>text.replace("'sha256-"+oldDigest+"'","'sha256-"+sha(updated,'base64')+"'");
 const file=path.join(dir,'maker-test.html');
 fs.writeFileSync(file,csp(html.replace(source,()=>updated)),{flag:'wx'});
 // Only program files listed here come from the build. All records, assets and saves
 // must be created by the app itself inside the newly allocated temporary directory.
 const local=path.join(dir,'local');
 const read=name=>fs.readFileSync(path.join(outputs.empty,name));
 function write(name,data){
  const target=path.join(local,name);
  fs.mkdirSync(path.dirname(target),{recursive:true});
  fs.writeFileSync(target,data,{flag:'wx'})
 }
 write('charaAuto.exe',read('charaAuto.exe'));
 const manifest=JSON.parse(read('assets/manifest.json'));
 for(const name of ['app/index.html','app/charaAuto.js','app/charaAuto.css','assets/THIRD_PARTY.txt']){
  let data=read(name);
  const row=manifest.files.find(f=>f.path===name);
  assert.equal(sha(data),row.sha256,name);
  if(name==='app/charaAuto.js'){
   assert.equal(sha(data),sha(source),'Windows and single-file builds differ');
   data=Buffer.from(updated)
  }
  if(name==='app/index.html')data=Buffer.from(csp(data.toString('utf8')));
  row.bytes=data.length;row.sha256=sha(data);
  write(name,data)
 }
 write('assets/manifest.json',JSON.stringify(manifest));
 return {file,local}
}

function startServer(local){
 server=spawn(path.join(local,'charaAuto.exe'),['--headless','--port','0'],{cwd:local,windowsHide:true});
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('Launcher timeout')),12000);
  const fail=e=>{clearTimeout(timer);reject(e)};
  server.once('error',fail);server.once('exit',code=>fail(Error('Launcher exited '+code)));
  server.stderr.on('data',data=>console.error(String(data)));
  let output='';
  server.stdout.on('data',chunk=>{
   output+=chunk;
   const ready=output.match(/READY (http:\/\/127\.0\.0\.1:\d+\/)/);
   if(ready){clearTimeout(timer);resolve(ready[1])}
  })
 })
}
async function open(browser,address){
 const offline=address.startsWith('file:');
 const ctx=await browser.newContext({offline,viewport:desktop,reducedMotion:'reduce',acceptDownloads:true});
 await ctx.route('**/*',route=>{
  const url=route.request().url();
  if(/^https?:/.test(url)&&(offline||!url.startsWith(address))){errors.push('Unexpected request '+url);return route.abort()}
  return route.continue()
 });
 const page=await ctx.newPage();
 ctx.on('page',()=>errors.push('Unexpected separate window'));
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,180))});
 page.on('dialog',d=>d.accept());
 page.setDefaultTimeout(12000);
 await page.goto(address);
 await page.waitForSelector('#app.maker');
 await idle(page);
 assert.equal(page.frames().length,1);
 assert.equal(await page.locator('#stage canvas').count(),1);
 assert.ok(await page.locator('#maker-view').isVisible());
 return page
}
async function idle(page){
 await page.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.querySelector('#app').inert);
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
}
async function verifyEmpty(browser){
 const page=await open(browser,pathToFileURL(entry).href);
 assert.ok(await page.locator('#statistics').isHidden());
 for(const [file,size] of [['maker.png',desktop],['maker-mobile.png',phone]]){
  await page.setViewportSize(size);await idle(page);
  assert.equal(await page.locator('[data-stat=meshes]').first().textContent(),'0');
  assert.equal(await page.locator('#asset-count').textContent(),'0 项');
  const missing=page.locator('#maker-missing');
  await missing.waitFor();
  assert.ok((await missing.innerText()).trim());
  const r=await missing.boundingBox();
  assert.ok(r.x>=-1&&r.y>=-1&&r.x+r.width<=size.width+1&&r.y+r.height<=size.height+1,file+' missing notice outside viewport');
  screenshots[file]=sha(await page.screenshot({path:path.join(out,file),animations:'disabled'}))
 }
 await probe.debugTools(page);
 await probe.empty(page,out);
 await page.context().close();
 pass('正式构建的制作视图在桌面与手机显示缺件提示，未登记模型或加载替代人物')
}
async function verifyReport(page){
 const download=page.waitForEvent('download');
 await page.locator('[data-act=maker-report]').click();
 const result=await download;
 assert.equal(await result.failure(),null);
 const report=JSON.parse(fs.readFileSync(await result.path(),'utf8'));
 assert.equal(report.format,'charaAuto.FoundationReview');
 assert.equal(report.version,1);
 const {L0,L1,L2,L3}=report.layers;
 assert.equal(L0.body,true);assert.equal(L0.head,true);
 assert.equal(L1.linked,1);assert.equal(L2.values,97);assert.equal(L3.visible,true);
 await idle(page)
}
async function verifyAssembly(browser,file){
 const page=await open(browser,pathToFileURL(file).href);
 const el=s=>page.locator(s),canvas=el('#stage canvas'),original=await canvas.elementHandle();
 const tab=name=>el('#maker-dock [data-maker-tab='+name+']').click();
 const camera=async name=>{await el('#maker-controls [data-camera='+name+']').click();await idle(page)};
 const info=async()=>el('#maker-camera-info').textContent();
 const face=el('#maker-dock [data-edit="value:face0"][type=range]');
 assert.ok(await el('#maker-missing').isHidden());
 assert.equal(await el('[data-stat=meshes]').first().textContent(),'2');
 assert.equal(await el('[data-stat=morphs]').first().textContent(),'2');
 await tab('body');await probe.debugTools(page);
 for(const level of ['L0','L1','L2','L3']){
  const row=el('#maker-dock [data-layer='+level+']');
  assert.ok(await row.isVisible(),'Missing '+level)
 }
 await verifyReport(page);
 await tab('face');await idle(page);
 assert.ok(await face.isEnabled());
 assert.equal(Number(await face.inputValue()),.66);
 pass('单文件副本无需指定页面就能自动装配两个独立校准件及配置，四层报告确认 97 项参数和 1 个联动');

 // Compare the rendered region only, excluding the parameter controls. No image is saved.
 const sample=async()=>PNG.sync.read(await canvas.screenshot({animations:'disabled'}));
 const before=await sample();
 await face.press('Home');await idle(page);
 assert.equal(Number(await face.inputValue()),0);
 const changed=await sample();
 assert.deepEqual([changed.width,changed.height],[before.width,before.height]);
 let diff=0;
 for(let y=Math.floor(before.height*.1);y<before.height*.7;y++){
  for(let x=Math.floor(before.width*.24);x<before.width*.76;x++){
   const i=(y*before.width+x)*4;
   if(Math.abs(before.data[i]-changed.data[i])+Math.abs(before.data[i+1]-changed.data[i+1])+
      Math.abs(before.data[i+2]-changed.data[i+2])>24)diff++
  }
 }
 assert.ok(diff>500,'No visible deformation in the calibration geometry');
 await el('[data-act=maker-reset]').click();await idle(page);
 assert.equal(Number(await face.inputValue()),.66);
 pass('修改已绑定的参数会改变视口像素，复位恢复配置中的 0.66');

 const states=new Set();
 await require('../Shared/preview.cjs').showCamera(page);
 for(const name of ['front','right','back','angle','head']){
  await camera(name);states.add(await info())
 }
 assert.equal(states.size,5,'Camera presets should not be identical');
 await camera('front');
 const point=await canvas.evaluate(c=>{
  const r=c.getBoundingClientRect();
  for(const fraction of [.5,.6,.7,.4]){
   const x=r.x+r.width*fraction,y=r.y+r.height*.45;
   if(document.elementFromPoint(x,y)===c)return {x,y}
  }
 });
 assert.ok(point,'No usable pointer target in canvas');
 async function motion(button){
  const {x,y}=point;
  // Do not count residual damped rotation or panning as input from the next button.
  await page.evaluate(async()=>{
   let last='',same=0;
   for(let i=0;i<180&&same<6;i++){
    await new Promise(requestAnimationFrame);
    const current=document.querySelector('#maker-camera-info').textContent;
    same=current===last?same+1:0;last=current
   }
  });
  await page.mouse.move(x,y);
  const prior=await info();
  if(button==='wheel')await page.mouse.wheel(0,135);
  else{
   await page.mouse.down({button});
   await page.mouse.move(x+65,y+74,{steps:7});
   await page.mouse.up({button})
  }
  await page.waitForFunction(value=>document.querySelector('#maker-camera-info').textContent!==value,prior);
  await idle(page)
 }
 await motion('left');
 await motion('right');
 await el('#pv-open').click();await el('[data-pv-tab=display]').click();
 await el('#maker-right').click();await el('[data-pv-close]').click();await idle(page);
 await motion('right');await motion('wheel');
 pass('正面、侧面、背面、斜面、头部取景及左右键拖动、切换右键模式、滚轮操作可用');

 await el('#settings-open').click();
 await el('#popover [data-act=advanced][data-ref=assets]').click();await idle(page);
 await el('#app:not(.maker)').waitFor();
 assert.ok(await original.evaluate(c=>c===document.querySelector('#stage canvas')));
 assert.equal(await el('[data-stat=meshes]').first().textContent(),'2');
 await el('#tools [data-act=wire]').click();
 assert.equal(await el('#tools [data-act=wire]').getAttribute('aria-pressed'),'true');
 await page.context().close();
 pass('进入高级编辑复用原有画布和两个部件，线框操作仍然可用')
}

async function verifyWindows(browser,local){
 const url=await startServer(local);
 const page=await open(browser,url);
 const el=s=>page.locator(s);
 const face=el('#maker-dock [data-edit="value:face0"][type=range]');
 const click=async s=>{await el(s).click();await idle(page)};
 const catalog=async()=>await (await page.request.get(url+'api/catalog')).json();
 const enter=async()=>{
  assert.ok(await el('#app.maker').isVisible());
  await click('#maker-dock [data-maker-tab=face]')
 };
 assert.equal(await el('[data-stat=meshes]').first().textContent(),'2');
 assert.ok(await el('#maker-missing').isHidden());
 assert.equal(Number(await face.inputValue()),.66);
 await probe.debugTools(page);
 await verifyReport(page);
 const initial=await catalog();
 assert.equal(initial.versions.length,0);
 assert.equal(initial.assets.filter(a=>a.kind==='model').length,2);
 assert.equal(initial.assets.filter(a=>a.kind==='profile').length,1);
 pass('隔离 Windows 启动器首次打开自动进入制作模式，报告确认两个可见部件、1 个联动和 97 项参数');
 await enter();
 await face.press('End');await idle(page);
 assert.equal(Number(await face.inputValue()),1);
 await click('#settings-open');
 await click('#popover [data-act=advanced][data-ref=assets]');
 await click('#save');
 assert.ok(await el('#maker-shortcut').isVisible());
 const saved=await catalog();
 assert.equal(saved.versions.length,1);
 assert.ok(saved.head);
 // Reload at the editor's base URL so a previous #maker navigation cannot
 // account for the presence of a saved assembly.
 await page.goto(url);await idle(page);
 await enter();
 assert.equal(Number(await face.inputValue()),1,'Latest save should win on reload');
 await click('#settings-open');
 await click('#popover [data-act=advanced][data-ref=assets]');
 await click('#header [data-act=new]');
 await enter();
 assert.equal(Number(await face.inputValue()),.66,'New should use the built-in parameter');
 assert.deepEqual(await catalog(),saved,'New should not add assets or change save history');
 await page.context().close();
 pass('Windows 保存后重新载入采用最新参数，新建回到 0.66 并保留原存档和登记记录')
}

(async()=>{
 fs.mkdirSync(out,{recursive:true});
 const dir=fs.mkdtempSync(path.join(base,'sss-maker-'));
 let browser;
 try{
  const {file,local}=calibrationCopies(dir);
  browser=await chromium.launch({channel:'chrome',headless:true,
   args:process.env.SSS_GPU==='1'?[]:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
  await verifyEmpty(browser);
  await verifyAssembly(browser,file);
  await verifyWindows(browser,local);
  const subdir=path.join(dir,'probe');
  fs.mkdirSync(subdir);
  const additional=calibrationCopies(subdir,probe.profile);
  const page=await open(browser,pathToFileURL(additional.file).href);
  await probe.exercise(page,out);
  pass('实测几何位移、复位与视口前景。帧比对可区分相同帧和机位变化，拒绝尺寸不同的图片');
  assert.deepEqual(errors,[]);
  assert.equal(sha(fs.readFileSync(entry)),sha(html),'Original build changed during test')
 }finally{
  await browser?.close();
  if(server?.pid&&server.exitCode===null&&server.signalCode===null){
   const closed=once(server,'exit');server.kill();await closed
  }
  const actual=fs.realpathSync(dir);
  assert.ok(actual===dir&&path.dirname(actual)===base&&/^sss-maker-[a-z0-9]{6}$/i.test(path.basename(actual)));
  fs.rmSync(actual,{recursive:true,maxRetries:4,retryDelay:200})
 }
 const result={verified:true,date:new Date().toISOString(),checks,errors,webpage:sha(html),screenshots};
 fs.writeFileSync(path.join(out,'maker.json'),JSON.stringify(result,null,2)+'\n')
})().catch(error=>{console.error(error,errors);process.exitCode=1});
