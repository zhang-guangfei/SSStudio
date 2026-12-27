const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('../Shared/deps.cjs')('playwright');
const {url}=require('../Shared/preview.cjs');
const {penetrationDepth}=require('../../SSS/Shaders/Debug/physics-overlay.mjs');
const {Vector3}=require('../Shared/deps.cjs')('three');
const proxy={radius:.02,bodies:[{a:new Vector3(),line:new Vector3(1,0,0),invLengthSq:1,radius:.1,change:.2}]};
assert.ok(Math.abs(penetrationDepth(new Vector3(.5,.15,0),proxy)-.07)<1e-8);
assert.equal(penetrationDepth(new Vector3(1,.5,0),proxy),0);

async function run(){
 const browser=await chromium.launch({headless:true,channel:'chrome',args:['--mute-audio']});
 try{
  const p=await browser.newPage({viewport:{width:1440,height:930},reducedMotion:'reduce'});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error'||/GL_INVALID|WebGL:/.test(m.text()))errors.push(m.text())});
  const idle=async()=>{
   await p.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.querySelector('#app').inert);
   await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
   assert.deepEqual(errors,[]);
   assert.equal(await p.locator('#notice.bad:visible').count(),0,await p.textContent('#notice'))
  };
  const click=async s=>{await p.click(s);await idle()};
  const debug=async()=>{await click('#settings-open');await click('#popover [data-act=debug-tools]')};
  const toggle=async()=>{await click('#settings-open');await click('#popover [data-act=developer]');await p.keyboard.press('Escape');await idle()};
  const btn=k=>'[data-physics="'+k+'"]';
  const stats=p.locator('[data-physics-stats]');
  const data=()=>stats.evaluate(s=>({...s.dataset}));
  const capture=async()=>{
   await click('#header [data-act=export]');
   const file=p.waitForEvent('download');
   await click('#popover [data-act=capture]');
   return fs.readFileSync(await (await file).path())
  };
  await p.goto(await url(browser));await idle();
  await debug();assert.equal(await p.locator(btn('toggle')).count(),0);
  await click('#maker-debug-back');await click('[data-maker-tab=clothes]');
  await click('.garment-grid [data-number="1"]');
  await toggle();await debug();
  assert.equal(await stats.count(),0);
  await click(btn('toggle'));
  await click(btn('pause'));
  const initial=await data();assert.ok(+initial.nodes>0,JSON.stringify(initial));
  await click(btn('mask'));assert.ok(+(await data()).covered>0);
  assert.equal((await data()).time,initial.time);
  const shot=await capture();
  const dir=path.resolve(__dirname,'../Reports/sss/0000/physics');
  fs.mkdirSync(dir,{recursive:true});
  await p.mouse.move(2,2);
  const before=await p.locator('#stage canvas').screenshot();
  await p.screenshot({path:path.join(dir,'developer-panel.png')});
  for(const k of ['bodies','bones','links','hits','mask'])await click(btn(k));
  const after=await p.locator('#stage canvas').screenshot();
  assert.ok(!before.equals(after),'Missing debug overlay');
  // Capture is rendered by Stage.capture with temporary helper visibility
  // disabled. Its PNG is intentionally independent of the developer overlay.
  assert.ok(shot.length>1000&&shot[0]===0x89&&shot[1]===0x50,'Export capture valid')
  assert.equal((await data()).time,initial.time);
  await click(btn('step'));
  const next=await data();
  assert.equal(next.frame,'1');assert.ok(next.time!==initial.time);
  await click(btn('bones'));assert.deepEqual(await data(),next);
  await click(btn('pause'));
  // The default 00 card has no selected motion clip. Resuming therefore
  // leaves its timeline at the stepped position while the physics display
  // remains interactive.
  await p.waitForTimeout(220);
  assert.equal((await data()).time,next.time);
  await p.selectOption('[data-inspection]','weights');await idle();
  await p.selectOption('[data-inspection]','preview');await idle();
  await click(btn('pause'));await click('#maker-debug-back');await debug();
  assert.equal(await stats.count(),0);
  await click(btn('toggle'));await toggle();assert.equal(await p.locator(btn('toggle')).count(),0);
  console.log('PASS developer-only physics, overlay, step, screenshot and shutdown',initial)
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
