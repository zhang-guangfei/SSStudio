const deps=require('../Shared/deps.cjs');
const preview=require('../Shared/preview.cjs');
// The same camera and canvas must survive dock, fullscreen and resize changes.
const assert=require('node:assert/strict'),path=require('node:path');
const {chromium}=deps('playwright');

async function run(){
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto((await preview.url(browser)));
  await page.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.querySelector('#app').inert);
  const canvas=await page.locator('#stage canvas').elementHandle();
  const dock=page.locator('#maker-camera-dock'),bar=page.locator('#maker-controls');
  const full=page.locator('#maker-fullscreen'),toggle=page.locator('#maker-controls-toggle');
  const active=async value=>{
   await page.waitForFunction(v=>document.querySelector('#maker-fullscreen').getAttribute('aria-pressed')===String(v),value);
   assert.equal(await full.getAttribute('aria-label'),value?'退出全屏':'全屏预览');
   assert.ok(await canvas.evaluate(el=>el===document.querySelector('#stage canvas')));
   if(value)assert.deepEqual(await page.locator('#viewport').boundingBox(),{x:0,y:0,...page.viewportSize()})
  };
  async function corner(){
   const box=await dock.boundingBox(),v=await page.locator('#viewport').boundingBox();
   const gapX=box.x-v.x,gapY=box.y-v.y;
   assert.ok(box.x+box.width<=v.x+v.width&&gapX>=0&&gapX<=24&&gapY>=0&&gapY<=20,JSON.stringify({v,box}));
   const blocked=await page.locator('.maker-top button:visible,.maker-top select:visible').evaluateAll(buttons=>buttons.filter(b=>{
    const r=b.getBoundingClientRect();
    const v=b.closest('#viewport').getBoundingClientRect();
    return r.right>v.right||r.left<v.left||b.scrollWidth>b.clientWidth+1||!b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
   }).map(b=>b.id||b.textContent));
   assert.deepEqual(blocked,[])
  }
  assert.ok(await bar.isHidden());
  assert.equal(await toggle.getAttribute('aria-expanded'),'false');
  assert.equal(await page.locator('.maker-hint').count(),0);
  assert.equal(await page.getAttribute('[data-camera=bust]','aria-pressed'),'true');
  await corner();await preview.showCamera(page);await corner();
  await page.click('[data-camera=head]');
  await toggle.click();assert.ok(await bar.isHidden());await corner();
  await full.click();await active(true);
  assert.ok(await page.evaluate(()=>document.fullscreenElement?.id==='viewport'));
  await page.evaluate(()=>document.exitFullscreen());await active(false);
  assert.ok(await bar.isHidden());
  await toggle.click();assert.ok(await bar.isVisible());
  assert.equal(await page.getAttribute('[data-camera=head]','aria-pressed'),'true');
  await full.click();await active(true);await full.click();await active(false);
  for(const [width,height] of [[1280,720],[820,680],[390,844],[320,650],[720,390]]){
   await page.setViewportSize({width,height});
   await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
   await corner()
  }
  // Exercise both kinds of restricted embedding without opening another editor.
  for(const denied of [true,false]){
   await page.evaluate(deny=>{
    document.querySelector('#viewport').requestFullscreen=deny?()=>Promise.reject(new Error('Blocked')):undefined
   },denied);
   await full.click();await active(true);
   assert.ok(await page.evaluate(()=>!document.fullscreenElement));
   if(denied)await page.keyboard.press('Escape');else await full.click();
   await active(false);await corner()
  }
  assert.deepEqual(errors,[]);
  console.log('PASS camera dock, collapse, native fullscreen, external exit, fallback, Esc and responsive sizing')
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
