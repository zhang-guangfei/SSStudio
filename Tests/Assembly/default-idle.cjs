const deps=require('../Shared/deps.cjs');
const preview=require('../Shared/preview.cjs');
const {chromium}=deps('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto');
const base=path.resolve(__dirname,'../..'),out=path.join(base,'Tests/Reports/sss/0000');
const codec=require('../../SSS/Core/IO/Cards/Codec/codec.js').default;
const source=codec.parse(Buffer.from(require('../../SSS/Tools/Builtin/sv-card.cjs')(),'base64'));
const sha=b=>createHash('sha256').update(b).digest('hex');
async function run(){
 const browser=await chromium.launch({headless:true,channel:'chrome'});
 try{
  const page=await browser.newPage({viewport:{width:1400,height:930},reducedMotion:'no-preference'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  const ready=()=>page.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.querySelector('#app').inert);
  const click=async s=>{await page.locator(s).first().click();await ready()};
  const track=page.locator('#pv-panel [data-edit="track:id"]');
  const seek=page.locator('[data-seek]'),play=page.locator('[data-player]');
  const value=()=>seek.evaluate(el=>el.valueAsNumber);
  const frame=async()=>sha(await page.locator('#stage canvas').screenshot());
  await page.goto((await preview.url(browser)));await ready();
  await click('#pv-open');await click('[data-pv-tab=motion]');
  for(const key of ['eyes','head'])assert.equal(await page.locator(
   '#pv-panel [data-edit-look="'+key+'"][aria-pressed=true]').getAttribute('data-value'),'camera');
  assert.equal(await track.inputValue(),'f_pose_00_01');
  assert.equal(await play.getAttribute('aria-label'),'暂停');
  const t=await value(),a=await frame();
  await page.waitForFunction(v=>Math.abs(document.querySelector('[data-seek]').valueAsNumber-v)>.15,t);
  assert.notEqual(await frame(),a);
  await seek.fill('0.94');await play.click();
  await page.waitForFunction(()=>document.querySelector('[data-seek]').valueAsNumber<.3);
  await play.click();const hold=await value();await page.waitForTimeout(120);assert.equal(await value(),hold);
  await page.mouse.move(0,0);await page.screenshot({path:path.join(out,'default-idle.png')});
  await track.selectOption('Default_Loop_000');await ready();assert.equal(await track.inputValue(),'Default_Loop_000');
  await track.selectOption('');await ready();assert.ok(await play.isDisabled());
  await click('#pv-open');await click('[data-act=maker-reset]');
  await click('#pv-open');await click('[data-pv-tab=motion]');
  assert.equal(await track.inputValue(),'');assert.ok(await play.isDisabled(),'page reset restarted the idle animation');
  await click('#pv-open');await click('#header [data-act=export]');
  const [dl]=await Promise.all([page.waitForEvent('download'),click('#popover [data-act=save-project]')]);
  const doc=JSON.parse(fs.readFileSync(await dl.path()));
  assert.ok(!doc.clip&&!doc.motion?.id);assert.equal(doc.sv.coordinate,0);
  assert.equal(source.shapes.size,97);for(const [key,v] of source.shapes)assert.equal(doc.values[key],v.v,key);
  assert.deepEqual(errors,[]);
  console.log('PASS default idle, live frames, wrap, pause, switch, stop, page reset preserves playback choice, 97 original values');
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
