const {chromium}=require('../Shared/deps.cjs')('playwright');
const preview=require('../Shared/preview.cjs');
const {resourceChannels}=require('../../SSS/Core/Shared/document.mjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const dir=path.resolve(__dirname,'../Reports/sss/0000/advanced');
fs.mkdirSync(dir,{recursive:true});
async function run(){
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio','--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:920},reducedMotion:'reduce'});
  const errors=[];
  page.setDefaultTimeout(35000);
  page.on('pageerror',err=>{errors.push(err.message);console.error(err)});
  page.on('dialog',d=>d.accept());
  const idle=async()=>{
   await page.waitForFunction(()=>document.body.dataset.ready&&!document.querySelector('#app').inert);
   assert.equal(await page.getAttribute('body','data-ready'),'yes',await page.textContent('#modal'));
   assert.deepEqual(errors,[]);
   assert.equal(await page.locator('#notice.bad:visible').count(),0,await page.textContent('#notice'))
  };
  const click=async selector=>{await page.locator(selector).first().click();await idle()};
  async function download(selector){
   const [file]=await Promise.all([page.waitForEvent('download'),click('#delivery '+selector)]);
   assert.equal(await file.failure(),null);
   const buf=fs.readFileSync(await file.path());
   console.log(file.suggestedFilename(),buf.length);
   return buf
  }
  const shot=name=>page.screenshot({path:path.join(dir,name+'.png')});
  const url=await preview.url(browser);
  await page.goto(url);await idle();
  const original=await page.locator('#stage canvas').elementHandle();
  await click('#settings-open');await shot('settings');
  await click('#popover [data-ref=delivery]');
  await page.waitForSelector('.ve-photo img');
  await shot('delivery');
  await click('[data-act=check-workspace]');
  await shot('validation');
  const report=JSON.parse(await download('[data-act=check-report][data-ref=json]'));
  console.log(report.rows.map(r=>[r.name,r.summary,r.issues.slice(0,2)]));
  assert.equal(report.rows.length,9);
  assert.equal(report.rows.filter(r=>r.status==='fail').length,0);
  assert.equal(report.stats.meshes,19,'_02 casual outfit including the visible hand nails');
  assert.match((await download('[data-act=check-report][data-ref=html]')).toString(),/角色验证/);
  for(const type of ['lite','full']){
   const model=await download('[data-act=share-model][data-ref='+type+']');
   assert.equal(model.toString('ascii',0,4),'glTF');
   const json=JSON.parse(model.toString('utf8',20,20+model.readUInt32LE(12)));
   const meshes=json.nodes.filter(n=>n.mesh!=null);
   assert.equal(meshes.length,report.stats.meshes,type+' visible meshes');
   // _02 starts without gloves and with both socks and shoes. The hand
   // overlay is exported once, while toenails remain hidden in both GLBs.
   assert.deepEqual(meshes.filter(n=>n.name?.startsWith('o_nail_')).map(n=>n.name),['o_nail_def01']);
   const hand=meshes.find(n=>n.name==='o_nail_def01');
   assert.equal(hand.skin!=null,type==='full');
   const surfaces=json.meshes[hand.mesh].primitives;
   assert.equal(surfaces.length,1);
   const [nail]=surfaces;
   assert.equal(json.accessors[nail.attributes.POSITION].count,640);
   assert.equal(json.accessors[nail.indices].count,1240*3);
   assert.match(await page.textContent('.ve-receipt'),/已回读/);
   if(type==='full')assert.match(await page.textContent('.ve-receipt'),/闭眼/);
   assert.equal(!!json.skins?.length,type==='full');
   assert.ok(json.images?.length&&!json.images.some(t=>t.uri));
   assert.equal(!!json.animations?.length,type==='full')
  }
  for(const action of ['save-card','save-original']){
   const png=await download('[data-act='+action+']');
   assert.equal(png.toString('ascii',1,4),'PNG')
  }
  await click('#delivery [data-act=showcase]');
  await page.waitForSelector('dialog.showcase img');
  await click('#dialog [data-act=close]');
  await click('#project [data-act=rename]');await page.fill('#new-name','变更 <test>');
  await click('[data-act=apply-name]');
  assert.match(await page.textContent('#delivery'),/报告已过期/);
  assert.equal(await page.locator('[data-act=check-report]:disabled').count(),2);
  await click('#undo');
  for(const width of [1024,760,390,320]){
   await page.setViewportSize({width,height:780});
   await page.locator('#delivery').evaluate(el=>el.scrollTop=0);
   assert.ok(await page.locator('#delivery').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'overflow at '+width);
   if(width===390)await shot('delivery-mobile')
  }
  await page.setViewportSize({width:1440,height:920});
  await click('#workspace-nav [data-ref=assembly]');
  await click('#tabs [data-ref=materials]');
  await page.waitForSelector('.tc-row ca-map-preview img');
  const panel=page.locator('#inspector');
  const text=await panel.innerText();
  assert.ok(text.indexOf('纹理绑定')<text.indexOf('材质参数'));
  const channels=selector=>panel.locator('[data-channel]'+selector).evaluateAll(items=>items.map(row=>row.dataset.channel));
  assert.equal(resourceChannels.length,18);
  assert.deepEqual(await channels(''),resourceChannels);
  assert.equal(await panel.locator('[data-channel=hairPigment]').getAttribute('data-empty'),'true');
  assert.ok(await panel.locator('[data-empty=true]:visible').count()===0);
  await click('#inspector [data-empty-count]');
  assert.deepEqual(await channels(':visible'),resourceChannels);
  await click('#inspector ca-map-preview button');
  await page.waitForSelector('dialog.tc-enlarge[open]');
  await page.keyboard.press('Escape');await idle();
  assert.equal(await page.locator('dialog.tc-enlarge[open]').count(),0);
  await click('#maker-shortcut');
  assert.ok(await original.evaluate(el=>el===document.querySelector('#stage canvas')));
  await click('#header [data-act=export]');await click('#popover [data-ref=delivery]');
  await page.keyboard.press('Escape');await idle();
  assert.equal(await page.locator('#app.maker').count(),1);
  await click('#header [data-ref=delivery]');
  await click('#workspace-nav [data-ref=catalog]');
  await click('#av-inspector [data-cmd=tab][data-ref="1"]');
  await page.locator('#av-inspector [data-change="tint.2"]').fill('#21649f');await idle();
  await click('#workspace-nav [data-ref=delivery]');
  assert.match(await page.textContent('#delivery'),/报告已过期/);
  await click('[data-act=check-workspace]');
  assert.match(await page.textContent('.ve-results'),/1 项草稿/);
  await page.goto(url+'#delivery');await page.reload();await idle();
  assert.ok(await page.isVisible('#delivery'));
  console.log('PASS advanced navigation, channels, current character checks, both GLBs, cards and three views')
 }finally{await browser.close()}
}
run().catch(error=>{console.error(error);process.exitCode=1})
