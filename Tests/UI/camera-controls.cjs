const deps=require('../Shared/deps.cjs');
const preview=require('../Shared/preview.cjs');
// Real pointer events in a disposable offline profile. No captures or file exports.
const assert=require('node:assert/strict'),path=require('node:path');
const {chromium}=deps('playwright');

async function test(){
 const browser=await chromium.launch({channel:'chrome',headless:true,
  args:process.env.SSS_GPU==='0'?['--enable-unsafe-swiftshader','--use-angle=swiftshader']:[]});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  const errors=[];
  page.setDefaultTimeout(45000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',e=>{if(e.type()==='error'||/GL_INVALID|WebGL:/.test(e.text()))errors.push(e.text().slice(0,400))});
  const frames=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  async function ready(){
   await page.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.querySelector('#app').inert);
   await frames();
   assert.deepEqual(errors,[]);
   const bad=page.locator('#notice.bad:visible');
   if(await bad.count())throw Error(await bad.textContent())
  }
  const click=async selector=>{await page.click(selector);await ready()};
  await page.goto((await preview.url(browser)));
  await ready();
  const canvas=await page.locator('#stage canvas').elementHandle();
  const size=()=>canvas.evaluate(c=>[c.clientWidth,c.clientHeight,c.width,c.height]);
  const initialSize=await size();
  const center=()=>canvas.evaluate(c=>{
   if(c!==document.querySelector('#stage canvas'))throw Error('Camera switched to a different canvas');
   const r=c.getBoundingClientRect(),x=Math.round(r.x+r.width/2),y=Math.round(r.y+r.height/2);
   if(document.elementFromPoint(x,y)!==c)throw Error('Canvas center is obstructed');
   return {x,y}
  });
  const read=()=>page.textContent('#maker-camera-info');
  function parse(text){
   const m=/^H (-?\d+)°\s+V (-?\d+)°\s+D ([\d.]+)\s+\[([^\]]+)\]$/.exec(text);
   assert.ok(m,'Missing camera readout: '+text);
   return {angles:[+m[1],+m[2]],distance:+m[3],target:m[4].split(',').map(Number)}
  }
  async function focus(name){
   const selector='#maker-controls [data-camera='+name+']';
   await click(selector);
   assert.equal(await page.getAttribute(selector,'aria-pressed'),'true');
   return parse(await read())
  }
  async function gesture(button,dx,dy,advanced=false){
   const {x,y}=await center(),beforeSize=await size();
   const state=advanced?()=>page.locator('#axis').innerHTML():read;
   await page.mouse.move(x,y);
   const before=await state();
   if(button==='wheel')await page.mouse.wheel(0,dy);
   else{
    await page.mouse.down({button});
    try{
     await page.mouse.move(x+dx,y+dy,{steps:5});
     await frames();
     assert.notEqual(await state(),before,button+' did not move the camera while held');
     assert.deepEqual((await size()).slice(0,2),beforeSize.slice(0,2),'drag resized the layout')
    }finally{await page.mouse.up({button})}
   }
   // Wheel events may arrive asynchronously. Sample after their first display frame.
   if(button==='wheel')await page.waitForFunction(v=>document.querySelector('#maker-camera-info').textContent!==v,before);
   await frames();
   const released=await state();
   assert.notEqual(released,before,button+' did not move the camera');
   await page.waitForTimeout(300);await frames();
   assert.equal(await state(),released,button+' drifted after input ended');
   assert.deepEqual(await size(),beforeSize,button+' left the viewport at a different size');
   assert.deepEqual(errors,[]);
   if(!advanced)return [parse(before),parse(released)]
  }
  const mode='#maker-shading';
  assert.equal(await page.inputValue(mode),'svs');
  const initial=parse(await read());
  assert.ok(await page.isHidden('#maker-controls'));
  assert.equal(await page.getAttribute('[data-camera=bust]','aria-pressed'),'true');
  await preview.showCamera(page);
  assert.deepEqual(initial,await focus('bust'));
  const full=await focus('front'),head=await focus('head');
  assert.deepEqual(initial.angles,[0,0]);
  assert.ok(head.distance<initial.distance&&initial.distance<full.distance);
  assert.deepEqual(full.angles,[0,5]);
  assert.deepEqual(head.angles,[0,0]);
  assert.ok(head.distance<full.distance,'head preset did not zoom in');
  assert.notDeepEqual(head.target,full.target);
  for(const key of ['hair','face']){
   await focus('front');
   await click('[data-maker-tab='+key+']');
   assert.deepEqual(parse(await read()),head);
   assert.equal(await page.getAttribute('[data-camera=head]','aria-pressed'),'true')
  }
  assert.deepEqual(await focus('front'),full);
  const [start,turned]=await gesture('left',86,46);
  assert.notDeepEqual(turned.angles,start.angles);
  assert.deepEqual(turned.target,start.target);
  assert.equal(turned.distance,start.distance);
  const [a,b]=await gesture('right',72,55);
  assert.notDeepEqual(a.target,b.target);
  assert.deepEqual(a.angles,b.angles);
  assert.equal(a.distance,b.distance);
  const [c,d]=await gesture('wheel',0,146);
  assert.ok(d.distance>c.distance);
  assert.deepEqual(d.target,c.target);
  async function toggleRight(){
   await click('#pv-open');await click('[data-pv-tab=display]');
   await click('#maker-right');await click('[data-pv-close]')
  }
  await toggleRight();
  const [e,f]=await gesture('right',0,-62);
  assert.ok(f.distance<e.distance);
  assert.deepEqual(f.target,e.target);
  await toggleRight();
  assert.deepEqual(await focus('head'),head);
  await page.selectOption(mode,'mtoon');await ready();
  assert.equal(await page.inputValue(mode),'mtoon');
  assert.deepEqual(parse(await read()),head);
  await gesture('left',-68,-44);
  await page.selectOption(mode,'svs');await ready();
  assert.equal(await page.inputValue(mode),'svs');
  assert.deepEqual(await focus('front'),full);
  assert.deepEqual(await size(),initialSize);
  // The advanced workspace reuses the same canvas and exposes the axis instead.
  await click('#settings-open');await click('#popover [data-act=advanced][data-ref=assets]');
  await page.locator('#app:not(.maker) #axis').waitFor();
  await gesture('left',86,50,true);
  await click('#maker-shortcut');
  assert.equal(await page.inputValue(mode),'svs');
  assert.deepEqual(await size(),initialSize);
  assert.deepEqual(await focus('front'),full);
  console.log('PASS camera presets, rotate, pan, wheel, right zoom, no drift, SVS/MToon, advanced and return',initialSize)
 }finally{await browser.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1});
