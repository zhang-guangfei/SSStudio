const {chromium}=require('../Shared/deps.cjs')('playwright');
const {url}=require('../Shared/preview.cjs');
const {resourceChannels}=require('../../SSS/Core/Shared/document.mjs');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const out=process.argv.includes('--no-shots')?null:path.resolve(__dirname,'../Reports/sss/0000/advanced');
if(out)fs.mkdirSync(out,{recursive:true});
async function exercise(browser,empty){
 const page=await browser.newPage({viewport:{width:1500,height:950},reducedMotion:'reduce'});
 page.setDefaultTimeout(18000);
 const errors=[];
 page.on('pageerror',e=>{errors.push(e.message);console.error(e)});
 page.on('console',e=>{if(e.type()==='error'||/GL_INVALID/.test(e.text()))errors.push(e.text())});
 const idle=async()=>{
  await page.waitForFunction(()=>document.body.dataset.ready&&!document.querySelector('#app').inert);
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  assert.deepEqual(errors,[]);
  assert.equal(await page.locator('#notice.bad:visible').count(),0,await page.textContent('#notice'));
 };
 const click=async selector=>{await page.locator(selector).first().click();await idle()};
 const category=async name=>{await click('#av-categories [data-ref="'+name+'"]');assert.equal(await page.getAttribute('#av-categories .active','data-ref'),name)};
 const mode=name=>click('#av-viewport [data-cmd=mode][data-ref="'+name+'"]');
 const shot=name=>out&&page.screenshot({path:path.join(out,'assets-'+name+'.png')});
 const scene=async()=>{
  await page.waitForFunction(()=>document.querySelector('#av-scene canvas')?.style.opacity!=='0'&&document.querySelector('#av-scene canvas')?.width>40);
  await idle();
  assert.ok(await page.locator('#av-scene canvas').evaluate(c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4===3&&v)));
 };
 try{
  await page.goto((await url(browser))+'#catalog');await idle();
  await page.waitForSelector('#av-categories .active');
  assert.equal(await page.locator('#av-categories button').count(),15);
  if(empty){
   assert.equal(await page.locator('#av-categories [data-ref=model]:disabled').count(),1);
   await category('light');await category('shader');await page.waitForSelector('.surface-proof');
   await page.waitForFunction(()=>document.querySelector('.surface-proof').textContent.includes('先装配'));
   await shot('empty');
   const [chooser]=await Promise.all([page.waitForEvent('filechooser'),click('#all-assets [data-cmd=import]')]);
   await chooser.setFiles({name:'test-triangle.obj',mimeType:'text/plain',buffer:Buffer.from('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n')});
   await page.waitForSelector('#av-categories [data-ref=model]:enabled');
   await category('model');await scene();
   assert.equal(await page.locator('#av-viewport [data-cmd=mode][data-ref=mask]').count(),0);
   await page.waitForSelector('#av-inspector [data-cmd=tab]');
   await click('#av-inspector [data-cmd=tab][data-ref="2"]');
   assert.match(await page.textContent('#av-inspector'),/登记记录/);
   return
  }
  await scene();await shot('home');
  assert.deepEqual(await page.locator('#av-viewport [data-cmd=mode]').allTextContents(),['单件','线框','染色','骨骼','权重','款式图']);
  await mode('mask');await scene();
  assert.equal(await page.textContent('#av-viewport .bottomline'),'分区染色 · RGB 遮罩');
  await shot('dye');
  await mode('bone');await scene();await shot('weight');
  for(const name of ['model','material','texture','shader','bone','param','morph','expression','clip','physics','light','profile','set','card','part']){
   console.log('Inspect',name);
   await category(name);
   if(['model','material','morph','expression','physics','part'].includes(name))await scene();
   if(name==='texture'||name==='card')await page.waitForSelector('#av-viewport ca-asset-photo img');
   if(name==='card'||name==='profile'){
    const rows=page.locator('#av-results [data-cmd=select]');
    assert.equal(await rows.count(),2);
    for(const [i,id] of ['00','02'].entries())assert.ok((await rows.nth(i).textContent()).includes(id+' 号'));
    if(name==='profile'){
     const input='#av-viewport .paramview [data-ref="param:body0"]';
     const value=()=>page.textContent(input+' code');
     assert.equal(await value(),'0.402');
     await click('#av-results [data-ref="profile:02"]');
     assert.equal(await value(),'0.500');
     assert.match(await page.textContent('#av-inspector'),/内置 02 号/);
     await click(input);
     assert.match(await page.textContent('#av-inspector'),/00 号预设输入.*02 号预设值0\.5/);
     const edit=page.locator('#av-inspector input[type=number][data-change=value]');
     await edit.fill('0.625');await edit.blur();await idle();
     await click('#av-breadcrumb [data-cmd=back]');
     assert.equal(await value(),'0.500');
     await click('#av-results [data-ref="profile:00"]');
     assert.equal(await value(),'0.625');
     await click('#av-undo');
     assert.equal(await value(),'0.402')
    }
   }
   if(name==='bone'){
    await shot(name);
    for(const i of [1,2,3,4,0]){
     await click('#av-rigBrowser [data-rt-mode="'+i+'"]');
     assert.ok(await page.locator('#av-rigBrowser .rt-line').count()>0)
    }
    await mode('heat');await scene()
   }
   if(name==='light')await mode('compare');
   if(name==='light'||name==='shader'){
    await page.waitForSelector('.proof-frame canvas');
    const images=await page.locator('.proof-frame canvas').evaluateAll(list=>list.map(c=>c.toDataURL()));
    assert.equal(images.length,2);assert.notEqual(images[0],images[1]);await shot(name)
   }
  }
  await click('#av-inspector [data-cmd=tab][data-ref="1"]');
  await page.waitForFunction(()=>document.querySelectorAll('#av-inspector ca-map-preview img').length===4);
  const table=page.locator('#av-inspector .tc-table');
  assert.equal(await table.locator('[data-channel]:visible').count(),4);
  await shot('material');await click('#av-inspector [data-empty-count]');
  assert.deepEqual(await table.locator('[data-channel]:visible').evaluateAll(rows=>rows.map(r=>r.dataset.channel)),resourceChannels);
  const headers=await page.locator('#av-inspector h3').allTextContents();
  assert.ok(headers.findIndex(s=>s.startsWith('纹理绑定'))<headers.indexOf('材质参数')&&headers.indexOf('材质参数')<headers.indexOf('分区染色'));
  await click('#av-inspector [data-empty-count]');
  await click('#av-inspector [data-channel=map] [data-cmd=bind]');
  await page.locator('#av-bindRows button').nth(1).click();await idle();
  assert.equal(await page.isEnabled('#av-undo'),true);
  await click('#av-undo');
  await page.locator('#av-inspector [data-change="tint.2"]').fill('#459080');await idle();
  await click('#av-review');assert.match(await page.textContent('#av-modal'),/#459080/i);
  await click('#av-modal [data-cmd=close]');
  await click('#av-breadcrumb [data-cmd=apply]');await click('#av-modal [data-cmd=confirmApply]');
  assert.equal(await page.getAttribute('#app','data-workspace'),'assembly');
  await click('#tabs [data-ref=materials]');
  assert.equal(await page.inputValue('#inspector [data-edit="tint:0:2"]'),'#459080');
  await click('#inspector [data-act=source-recipe]');await scene();
  for(const w of [1120,870,390,320]){
   await page.setViewportSize({width:w,height:750});await idle();await shot(w);
   console.log('layout',w,await page.locator('#all-assets').evaluate(el=>[el.scrollWidth,el.clientWidth,el.scrollHeight]));
   assert.ok(await page.locator('#all-assets').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  }
 }catch(e){
  try{
   console.error('Preview:',await page.evaluate(()=>document.querySelector('#av-viewport')?.textContent.slice(0,360)),
    'Notice:',await page.evaluate(()=>document.querySelector('#notice')?.textContent));
   await shot('failure')
  }finally{throw e}
 }finally{await page.close({runBeforeUnload:false})}
}
async function run(){
 for(const empty of [false,true]){
  if(empty)process.argv.push('--empty');
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio','--enable-unsafe-swiftshader']});
  try{await exercise(browser,empty)}finally{await browser.close()}
 }
 console.log('PASS catalog, preview, bindings, lighting, character application, narrow layout and empty library')
}
run().catch(error=>{console.error(error);process.exitCode=1})
