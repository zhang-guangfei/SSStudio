const deps=require('../Shared/deps.cjs');
// Exercise the live sources and an isolated browser store, never the release.
const assert=require('node:assert/strict');
const {chromium}=deps('playwright');
const {start}=require('../../SSS/dev.cjs');

const desktop={width:1440,height:900};
const screens=[desktop,{width:390,height:844},{width:320,height:568},{width:720,height:360}];
const early='#guide [data-guide-voice]',settings='#guide-settings [data-guide-voice]';
const triangle='v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n';
const emptyBundle=route=>route.fulfill({contentType:'text/javascript',body:'const __CA_START__=null;'});
async function ready(page){
 await page.waitForFunction(()=>document.body.dataset.ready&&!document.querySelector('#app').inert);
 assert.equal(await page.getAttribute('body','data-ready'),'yes',await page.textContent('#modal'));
 assert.equal(await page.locator('#guide-audio').count(),1);
 assert.equal(await page.locator('#maker-missing>#guide').count(),1);
 assert.ok(await page.isHidden('.guide-loading'))
}
async function playing(page){
 await page.waitForFunction(()=>{
  const a=document.querySelector('#guide-audio');
  return !a.paused&&a.currentTime>.05
 },null,{timeout:5000})
}
async function layout(page,loading){
 for(const size of screens){
  await page.setViewportSize(size);
  // elementFromPoint must inspect the newly painted mobile layout. A resize
  // can return while Chrome is still hit testing the previous viewport.
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  const errors=await page.evaluate(()=>{
   const failures=[];
   const rect=s=>document.querySelector(s).getBoundingClientRect();
   const bounds=rect('#guide'),art=rect('#guide-art');
   if(art.width<Math.min(bounds.width*.48,bounds.height)||Math.abs(art.width/art.height-756/1344)>.001)failures.push('portrait');
   for(const child of document.querySelectorAll('#guide-title,.guide-line,#guide button,#guide-status')){
    const r=child.getBoundingClientRect();
    if(!r.width)continue;
    if(r.left<bounds.left-1||r.top<bounds.top-1||r.right>bounds.right+1||r.bottom>bounds.bottom+1)
     failures.push('outside '+child.innerText);
    const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
    if(child.tagName==='BUTTON'&&!child.contains(hit))
     failures.push('blocked '+child.innerText+' by '+(hit?.id||hit?.className||hit?.tagName||'viewport'))
   }
   return failures
  });
  assert.deepEqual(errors,[],JSON.stringify({size,loading,errors}));
  assert.equal(await page.isVisible('.guide-import'),!loading);
  assert.equal(await page.isVisible('#guide-status'),loading);
  assert.ok(await page.isVisible(early))
 }
 await page.setViewportSize(desktop)
}
async function runPages(url,policy,...tests){
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio','--autoplay-policy='+policy]});
 try{
  // A fresh context is essential. One trusted tap must not activate later tests.
  for(const test of tests){
   const page=await browser.newPage({viewport:desktop,reducedMotion:'reduce',hasTouch:true});
   page.setDefaultTimeout(40000);
   const errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,200))});
   await test(page,url);
   assert.deepEqual(errors,[],test.name);
   await page.context().close()
  }
 }finally{await browser.close()}
}
async function silent(page){
 assert.ok(await page.locator('#guide-audio').evaluate(a=>a.paused&&a.currentTime===0))
}
async function firstClick(page,url){
 // First ordinary click while the model bundle is still in flight.
 let resume;
 const gate=new Promise(resolve=>resume=resolve);
 await page.route('**/app/foundation.js',async route=>{await gate;await emptyBundle(route)});
 try{
  await page.goto(url,{waitUntil:'commit'});
  await page.waitForSelector(early);await silent(page);
  await page.click('#guide-title');await playing(page);
  await page.click(early);
  await page.waitForSelector(early+'[aria-pressed=false]');
  await page.click('#guide-title')
 }finally{resume()}
 await ready(page);
 await page.keyboard.press('a');
 assert.ok(await page.locator('#guide-audio').evaluate(a=>a.paused&&!a.ended&&a.currentTime>0),
  'A user pause must survive later interactions and the handoff to the editor')
}
async function emptyStart(page,url){
 await page.route('**/app/foundation.js',emptyBundle);
 await page.goto(url);await ready(page);await silent(page)
}
async function firstDrag(page,url){
 await emptyStart(page,url);
 // Seed a real orbit target without a trusted picker click.
 await page.evaluate(obj=>{
  const dataTransfer=new DataTransfer();
  dataTransfer.items.add(new File([obj],'triangle.obj'));
  window.dispatchEvent(new DragEvent('drop',{dataTransfer}))
 },triangle);
 await page.waitForSelector('#maker-camera-dock');await silent(page);
 const before=await page.textContent('#maker-camera-info');
 await page.mouse.move(900,420);await page.mouse.down();
 await page.mouse.move(970,480,{steps:4});
 await playing(page); // Must unlock on the drag, before a click fires.
 await page.mouse.up();
 assert.notEqual(await page.textContent('#maker-camera-info'),before)
}
async function firstTouch(page,url){
 await page.setViewportSize({width:390,height:844});
 await emptyStart(page,url);
 await page.tap('#pv-open');await playing(page);
 assert.ok(await page.isVisible('#pv-panel'));
 await page.waitForFunction(()=>document.querySelector('#guide-audio').ended);
 await page.tap('#pv-open');await page.keyboard.press('a');
 assert.ok(await page.locator('#guide-audio').evaluate(a=>a.paused&&a.ended),
  'Finished greeting must not restart on later interactions')
}
async function firstKey(page,url){
 await emptyStart(page,url);
 await page.keyboard.press('a');await playing(page)
}
async function builtin(page,url){
 // Hold back the real bundle. Chrome should block unprompted playback and
 // leave an actionable button both before and after the model is installed.
 let resume;
 const gate=new Promise(resolve=>resume=resolve);
 await page.route('**/app/foundation.js',async route=>{await gate;await route.continue()},{times:1});
 try{
  await page.goto(url,{waitUntil:'commit'});
  await page.waitForFunction(()=>document.querySelector('#guide-art')?.naturalWidth&&
   document.querySelector('#guide-audio')?.readyState>=2&&document.querySelector('#app')?.inert);
  assert.equal(await page.locator('#stage canvas').count(),0);
  assert.equal(await page.locator('#guide-audio').evaluate(a=>a.duration),3.05);
  assert.equal(await page.getAttribute(early,'aria-pressed'),'false');
  await layout(page,true);
  await page.setViewportSize({width:320,height:568})
 }finally{resume()}
 await ready(page);
 assert.ok(await page.isHidden('#guide'));
 assert.ok(await page.isVisible('#stage canvas')&&await page.isVisible('#maker-camera-dock'));
 assert.equal(await page.inputValue('#maker-shading'),'svs');
 assert.equal(await page.textContent('#revision'),'默认人物');
 assert.ok(Number(await page.textContent('#statistics [data-stat=meshes]'))>2);
 const shortcut=await page.locator('#guide-replay').boundingBox(),hint=await page.locator('.maker-hint').boundingBox();
 assert.ok(shortcut&&hint&&(shortcut.y+shortcut.height<=hint.y||shortcut.x+shortcut.width<=hint.x),
  'The welcome shortcut must clear the touch instructions');
 await page.click('#guide-replay');await playing(page);
 await page.click('#guide-replay');
 assert.ok(await page.locator('#guide-audio').evaluate(a=>a.paused));
 await page.click('#guide-replay');await playing(page);
 await page.setViewportSize(desktop);
 await page.click('#pv-open');await page.click('[data-pv-tab=music]');
 assert.ok(await page.isChecked('[data-guide-auto]'));
 await page.waitForFunction(()=>document.querySelector('#guide-audio').ended);
 assert.ok(await page.isHidden('#guide-replay'));
 await page.click(settings);await playing(page);
 await page.uncheck('[data-guide-auto]');
 assert.equal(await page.getAttribute(settings,'aria-pressed'),'false');
 assert.equal(await page.getAttribute('#maker-bgm','aria-pressed'),'false');
 assert.ok(await page.isDisabled('#undo'));
 // Reload with the stored switch off. No need to parse the full pack twice.
 await page.route('**/app/foundation.js',emptyBundle);
 await page.reload();await ready(page);
 await page.keyboard.press('a');
 await page.click('#pv-open');await page.click('[data-pv-tab=music]');
 assert.ok(!await page.isChecked('[data-guide-auto]'));
 await silent(page);
 await page.click(settings);await playing(page)
}
async function empty(page,url){
 let resume;
 const gate=new Promise(resolve=>resume=resolve);
 await page.route('**/app/foundation.js',async route=>{await gate;await emptyBundle(route)});
 try{
  await page.goto(url,{waitUntil:'commit'});
  await page.waitForSelector(early);await playing(page); // No gesture with autoplay allowed.
  await page.click(early);
  await page.waitForSelector(early+'[aria-pressed=false]');
  assert.ok(await page.locator('#guide-audio').evaluate(a=>a.paused&&!a.ended));
  await page.click(early);await playing(page)
 }finally{resume()}
 await ready(page);
 assert.ok(await page.isVisible('#guide'));
 assert.ok(await page.isHidden('#maker-camera-dock')&&await page.isHidden('#guide-replay'));
 await layout(page,false);
 await page.waitForFunction(()=>document.querySelector('#guide-audio').ended);
 await page.click('.guide-import');
 assert.ok(await page.isVisible('#popover [data-act=card]'));
 const chooser=page.waitForEvent('filechooser');
 await page.click('#popover [data-act=whole-model]');
 await (await chooser).setFiles({name:'triangle.obj',mimeType:'text/plain',buffer:Buffer.from(triangle)});
 await page.waitForSelector('#maker-camera-dock');
 assert.ok(await page.isHidden('#guide'));
 await page.click('#settings-open');await page.click('#popover [data-act=advanced][data-ref=assets]');
 await page.click('#slots [data-act=visible][data-ref=base]');await ready(page);
 await page.click('#maker-shortcut');
 await page.waitForSelector('.guide-show');
 assert.ok(await page.isHidden('.guide-import')&&await page.isHidden('#maker-camera-dock'));
 await page.click('.guide-show');await page.waitForSelector('#maker-camera-dock');
 assert.ok(await page.isHidden('#guide'))
}
async function run(){
 const server=await start(0);
 try{
  await runPages(server.url,'user-gesture-required',firstClick,firstDrag,firstTouch,firstKey,builtin);
  await runPages(server.url,'no-user-gesture-required',empty);
  console.log('PASS welcome autoplay, first click/drag/tap/key, pause, replay, settings, 00, empty, mobile and hidden mesh recovery')
 }finally{await server.close()}
}
run().catch(error=>{console.error(error);process.exitCode=1});
