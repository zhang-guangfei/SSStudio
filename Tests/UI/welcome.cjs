const deps=require('../Shared/deps.cjs');
// Exercise the live sources and an isolated browser store, never the release.
const assert=require('node:assert/strict');
const {chromium}=deps('playwright');
const {start}=require('../../SSS/dev.cjs');

const desktop={width:1440,height:900};
const screens=[desktop,{width:1920,height:1080},{width:2560,height:1080},{width:768,height:1024},
 {width:390,height:844},{width:320,height:568},{width:720,height:360}];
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
   const image=document.querySelector('#guide-art');
   if(image.naturalWidth<941||art.height<Math.min(bounds.width,bounds.height)*.5||
      Math.abs(art.width/art.height-image.naturalWidth/image.naturalHeight)>.001)failures.push('portrait');
   if(art.left<bounds.left-1||art.right>bounds.right+1||art.top<bounds.top-1||art.bottom>bounds.bottom+1)
    failures.push('cropped portrait');
   const copy=rect('.guide-copy');
   if(copy.left<art.right&&copy.right>art.left+1&&copy.top<art.bottom-1)failures.push('overlapping copy');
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
  assert.equal(await page.isVisible(early),!loading)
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
   await page.addInitScript(()=>{
    window.tracks=[];
    window.Audio=class extends Audio{
     constructor(...args){super(...args);window.track=this}
     play(){
      const request=super.play();
      request.catch(error=>console.info('music-autoplay-'+error.name));
      return request
     }
    };
    document.addEventListener('play',e=>{
     if(e.target.id==='guide-audio')tracks.push(document.body.dataset.ready??'loading')
    },true)
   });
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
async function background(page){
 await page.waitForFunction(()=>!window.track?.paused&&window.track?.currentTime>.05,null,{timeout:7000});
 assert.equal(await page.getAttribute('#maker-bgm','aria-pressed'),'true')
}
async function firstClick(page,url){
 // First ordinary click while the model bundle is still in flight.
 let resume;
 const gate=new Promise(resolve=>resume=resolve);
 await page.route('**/app/foundation.js',async route=>{await gate;await emptyBundle(route)});
 try{
  // Wait outside the page until the initial play attempt has run. Browser
  // automation inspecting the DOM too early can grant temporary activation.
  const portrait=page.waitForRequest('**/art/welcome/guide-hd.png');
  await page.goto(url,{waitUntil:'commit'});
  await portrait;
  await page.waitForSelector('#guide-title');await silent(page);
  assert.ok(await page.isHidden(early));
  await page.click('#guide-title');await playing(page);
  assert.ok(await page.isHidden(early))
 }finally{resume()}
 await ready(page);
 await page.keyboard.press('a');
 await silent(page);
 assert.deepEqual(await page.evaluate(()=>tracks),['loading'])
}
async function blockedStart(page,url){
 // Playwright evaluation can grant temporary user activation. Wait outside
 // the page for Chrome's actual rejection before querying any DOM state.
 const blocked=page.waitForEvent('console',msg=>msg.text()==='music-autoplay-NotAllowedError');
 await page.goto(url);await blocked;await ready(page);await silent(page);
 assert.ok(await page.evaluate(()=>window.track.paused));
 assert.equal(await page.getAttribute('#maker-bgm','aria-pressed'),'false')
}
async function firstDrag(page,url){
 await blockedStart(page,url);
 await page.waitForSelector('#maker-camera-dock');await silent(page);
 const before=await page.textContent('#maker-camera-info');
 await page.mouse.move(900,420);await page.mouse.down();
 await page.mouse.move(970,480,{steps:4});
 await background(page); // BGM unlocks on the drag, before a click fires.
 await silent(page);
 await page.mouse.up();
 assert.notEqual(await page.textContent('#maker-camera-info'),before)
}
async function firstTouch(page,url){
 await page.setViewportSize({width:390,height:844});
 await blockedStart(page,url);
 await page.tap('#pv-open');await background(page);await silent(page);
 assert.ok(await page.isVisible('#pv-panel'));
 await page.tap('#pv-open');await page.keyboard.press('a');
 assert.deepEqual(await page.evaluate(()=>tracks),[],'No late greeting after a gesture in the editor')
}
async function firstKey(page,url){
 await blockedStart(page,url);
 await page.keyboard.press('a');await background(page);await silent(page)
}
async function builtin(page,url){
 // Hold back the real bundle. Chrome should block unprompted playback and
 // offer speech on the loading page, and hand the gesture over to BGM on entry.
 let resume;
 const gate=new Promise(resolve=>resume=resolve);
 await page.route('**/app/foundation.js',async route=>{await gate;await route.continue()},{times:1});
 try{
  const portrait=page.waitForRequest('**/art/welcome/guide-hd.png');
  await page.goto(url,{waitUntil:'commit'});
  await portrait;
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
 assert.ok(await page.isHidden('#guide-replay')&&await page.isHidden('#maker-controls'));
 await silent(page);
 await page.setViewportSize(desktop);
 await page.click('#pv-open');await background(page);await silent(page);
 await page.click('[data-pv-tab=music]');
 assert.ok(await page.isChecked('[data-guide-auto]'));
 assert.deepEqual(await page.evaluate(()=>tracks),[]);
 await page.click(settings);await playing(page);
 assert.ok(await page.evaluate(()=>track.paused),'BGM paused during a deliberate greeting preview');
 await page.waitForFunction(()=>document.querySelector('#guide-audio').ended);
 await background(page);
 await page.click(settings);await playing(page);
 await page.uncheck('[data-guide-auto]');
 assert.equal(await page.getAttribute(settings,'aria-pressed'),'false');
 await background(page);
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
async function completeVoice(page,url){
 await page.route('**/app/foundation.js',emptyBundle);
 let release;
 const gate=new Promise(resolve=>release=resolve);
 await page.route('**/art/welcome/greeting.wav',async route=>{await gate;await route.continue()});
 const pending=page.waitForRequest('**/art/welcome/greeting.wav');
 const requests=[];
 page.on('request',r=>{if(r.url().includes('/art/welcome/'))requests.push(r.url().split('/').pop())});
 // A natural pause precedes "ended". The editor rewinds on entry.
 await page.addInitScript(()=>document.addEventListener('pause',e=>{
  if(e.target.id==='guide-audio'&&e.target.ended)window.greeted=e.target.played.end(0)
 },true));
 try{
  await page.goto(url,{waitUntil:'domcontentloaded'});
  await pending;
  assert.deepEqual(requests,['greeting.wav']);
  assert.ok(await page.isHidden('#guide-title'));
  assert.equal(await page.locator('#stage canvas').count(),0)
 }finally{release()}
 await page.waitForSelector('#guide-title');
 assert.ok(await page.locator('#guide-audio').evaluate(a=>a.readyState>=a.HAVE_FUTURE_DATA));
 await playing(page);
 await ready(page);
 assert.deepEqual(requests,['greeting.wav','guide-hd.png']);
 assert.deepEqual(await page.evaluate(()=>tracks),['loading']);
 assert.equal(await page.evaluate(()=>window.greeted),3.05);
 await silent(page)
}
async function brokenVoice(page,url){
 await page.route('**/app/foundation.js',emptyBundle);
 await page.route('**/art/welcome/greeting.wav',route=>route.fulfill({contentType:'audio/wav',body:'invalid'}));
 await page.goto(url);await ready(page);
 assert.ok(await page.isVisible('#guide-art'));
 assert.ok(await page.isHidden(early));
 assert.deepEqual(await page.evaluate(()=>tracks),[])
}
async function stalledVoice(page,url){
 await page.route('**/app/foundation.js',emptyBundle);
 let release;
 const gate=new Promise(resolve=>release=resolve);
 await page.route('**/art/welcome/greeting.wav',async route=>{await gate;await route.continue()});
 try{
  await page.goto(url,{waitUntil:'domcontentloaded'});
  await ready(page);
  assert.ok(await page.isVisible('#guide-art'))
 }finally{release()}
 await page.waitForFunction(()=>document.querySelector('#guide-audio').readyState>=3);
 await silent(page);
 assert.deepEqual(await page.evaluate(()=>tracks),[])
}
async function empty(page,url){
 let resume;
 const gate=new Promise(resolve=>resume=resolve);
 await page.route('**/app/foundation.js',async route=>{await gate;await emptyBundle(route)});
 try{
  await page.goto(url,{waitUntil:'commit'});
  await playing(page); // No gesture with autoplay allowed.
  assert.ok(await page.isHidden(early))
 }finally{resume()}
 await ready(page);
 assert.ok(await page.isVisible('#guide'));
 assert.ok(await page.isHidden('#maker-camera-dock')&&await page.isHidden('#guide-replay'));
 await layout(page,false);
 await silent(page);
 await page.click(early);await playing(page);
 await page.click(early);
 await page.waitForSelector(early+'[aria-pressed=false]');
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
  await runPages(server.url,'no-user-gesture-required',completeVoice,brokenVoice,stalledVoice,empty);
  console.log('PASS loading-only speech, BGM gesture fallback, settings preview, 00, empty, mobile and hidden mesh recovery')
 }finally{await server.close()}
}
run().catch(error=>{console.error(error);process.exitCode=1});
