const deps=require('../Shared/deps.cjs');
const preview=require('../Shared/preview.cjs');
// Real pointer drags on the development maker. The readout must never resize the track.
const {chromium}=deps('playwright'),assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs');
const samples=[];
const sha=f=>require('node:crypto').createHash('sha256').update(fs.readFileSync(f)).digest('hex');

async function run(){
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const p=await browser.newPage({viewport:{width:1920,height:1080},reducedMotion:'reduce'});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(60000);
  const ready=async()=>{
   await p.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.querySelector('#app').inert);
   await p.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))));
   assert.deepEqual(errors,[])
  };
  await p.goto((await preview.url(browser)));await ready();
  await p.click('#pv-open');await p.click('[data-pv-tab=light]');
  const reset=async()=>{await p.click('#pv-panel [data-act=reset-light]');await ready()};
  for(const [width,height] of [[1920,1080],[900,720],[390,844]]){
   await p.setViewportSize({width,height});await ready();
   for(const [key,angle] of [['azimuth',11.85977871476356],['elevation',25.161963244091197]]){
    const input=p.locator('#pv-panel [data-edit="light:'+key+'"]');
    const read=()=>input.evaluate(el=>{
     const out=el.closest('.pv-range').querySelector('output');
     const scroll=el.closest('.pv-content').scrollTop;
     const rect=node=>{const {x,y,width,height}=node.getBoundingClientRect();return [x,y+scroll,width,height]};
     return {value:el.valueAsNumber,text:out.textContent.trim(),track:rect(el),box:rect(out),scroll,overflow:out.scrollWidth>out.clientWidth}
    });
    await input.scrollIntoViewIfNeeded();
    const initial=await read(),[x,top,w,h]=initial.track,y=top-initial.scroll,rows=[initial];
    assert.ok(Math.abs(initial.value-angle)<1e-8);
    await p.mouse.move(x+2,y+h/2);await p.mouse.down();
    for(let i=0;i<=20;i++){
     await p.mouse.move(x+2+(w-4)*i/20,y+h/2);
     rows.push(await read())
    }
    await p.mouse.up();await ready();rows.push(await read());
    assert.equal(rows[1].value,key==='azimuth'?-180:-90);
    assert.equal(rows.at(-1).value,-rows[1].value);
    // Clicking reset in a short panel can scroll its content. No scroll
    // or movement is allowed during the actual pointer drag.
    for(const r of rows)assert.equal(r.scroll,initial.scroll);
    await input.fill('0');await ready();rows.push(await read());
    assert.equal(rows.at(-1).value,0);
    await reset();rows.push(await read());
    assert.equal(rows.at(-1).value,initial.value);
    console.log(width,key,'track widths',...new Set(rows.map(s=>s.track[2])),'sample',rows[3].text);
    for(const r of rows){
     assert.deepEqual(r.track,initial.track);assert.deepEqual(r.box,initial.box);
     assert.ok(!r.overflow);assert.match(r.text,/^-?\d{1,3}\.\d°$/);
     assert.ok(Math.abs(parseFloat(r.text)-r.value)<.050001)
    }
    samples.push({width,height,key,initial:initial.value,trackWidth:w,outputWidth:initial.box[2],steps:rows.length});
    if(width===1920&&key==='azimuth'){
     const number=-124.255744255744;
     await input.fill(String(number));await ready();
     const actual=await read();assert.equal(actual.text,'-124.3°');assert.equal(actual.value,number);
     await input.focus();await input.press('ArrowLeft');await ready();
     assert.ok(await input.evaluate(el=>el===document.activeElement));
     assert.ok((await read()).value<number);
     await input.fill(String(number));await ready();
     await p.keyboard.press('Escape');await ready();
     await p.click('#header [data-act=export]');
     const [download]=await Promise.all([p.waitForEvent('download'),p.click('#popover [data-act=save-project]')]);
     assert.equal(JSON.parse(fs.readFileSync(await download.path())).light.azimuth,number);
     await download.delete();
     await p.click('#pv-open');await p.click('[data-pv-tab=light]');await reset()
    }
   }
  }
  const dir=path.resolve(__dirname,'../../Tests/Reports/sss/0000/eyes');
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(dir,'light-slider.json'),JSON.stringify({webpage:preview.fingerprint(),samples,precisionSaved:true,errors},null,2)+'\n');
  console.log('PASS lighting angle layout, display precision and calibrated reset')
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
