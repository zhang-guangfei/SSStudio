// Exercise the maker in a fresh browser profile. --local uses the live
// preview without touching its owner's browser data or stopping the service.
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {chromium}=require('../Shared/deps.cjs')('playwright');
const preview=require('../Shared/preview.cjs');
const sameFrame=require('../Shared/same-frame.cjs');
const {svsPoses}=require('../../SSS/Core/Engine/Motion/svs-poses.mjs');
const {facialGroups,facialSourceIds}=require('../../SSS/Core/Engine/Expression/face-pose.mjs');

async function run(){
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
 try{
  const page=await browser.newPage({viewport:{width:1560,height:840},reducedMotion:'reduce'});
  const errors=[];
  page.on('dialog',d=>d.accept());
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url())});
  page.on('console',m=>{if(m.type()==='error'||m.text().includes('GL_INVALID'))errors.push(m.text().slice(-300))});
  async function ready(){
   await page.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.querySelector('#app').inert);
   assert.deepEqual(errors,[]);
   assert.equal(await page.locator('#notice.bad:visible').count(),0,await page.textContent('#notice'))
  }
  const click=async selector=>{await page.locator(selector).click();await ready()};
  const tab=key=>click('#pv-panel [data-pv-tab="'+key+'"]');
  const field=key=>page.locator('#pv-panel [data-edit="'+key+'"]');
  const choose=async(key,value)=>{
   await field(key).selectOption(String(value));await ready();
   assert.equal(await field(key).inputValue(),String(value),key)
  };
  // The clip excludes the controls and live time readout. Compare only
  // within this run, keeping no screenshots or GPU-specific baselines.
  const capture=async()=>{
   // A seek schedules a draw for the next frame. Wait for the browser to
   // submit it before reading the composited canvas.
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
   const {x,y,width,height}=await page.locator('#stage canvas').boundingBox();
   const clip={x:x+width*.35,y:y+height*.16,width:width*.30,height:height*.68};
   assert.ok(clip.x+clip.width<(await page.locator('#pv-panel').boundingBox()).x);
   return page.screenshot({clip})
  };
  const frame=async()=>createHash('sha256').update(await capture()).digest('hex');
  await page.goto(process.argv.includes('--local')?'http://127.0.0.1:8888/':await preview.url(browser));
  await ready();await click('#pv-open');await tab('motion');
  const posture='#pv-panel .pv-posture',preset=page.locator(posture+' [data-act=set-pose][data-ref=neutral]');
  const joints=page.locator(posture+' input[type=range]');
  assert.ok(await joints.count()>0);
  assert.ok(await preset.isHidden()&&await joints.first().isHidden());
  assert.ok(await field('motion:physics').isVisible()&&await field('motion:clearance').isVisible());
  await click(posture+' summary');
  await click(posture+' [data-act=set-pose][data-ref=neutral]');
  assert.ok(await preset.isVisible()&&await joints.first().isVisible());
  await tab('face');await tab('motion');
  assert.ok(await preset.isVisible());
  await click(posture+' summary');
  assert.ok(await preset.isHidden()&&await joints.first().isHidden());
  console.log('PASS pose controls start collapsed and preserve the user choice across edits and tabs');
  assert.deepEqual(svsPoses.map(c=>c.sourceId),Array.from({length:18},(_,i)=>i));
  const tracks=await field('track:id').locator('option').evaluateAll(options=>options.map(o=>o.value));
  const seek=page.locator('#pv-panel [data-seek]'),play=page.locator('#pv-panel [data-player]');
  const speed=Number(await field('motion:speed').inputValue());
  assert.equal(speed,.5);
  const poses=new Set();
  for(const {id,duration} of svsPoses){
   assert.equal(tracks.filter(v=>v===id).length,1,id);
   await choose('track:id',id);
   assert.ok(await seek.isEnabled(),id);
   await seek.fill('0.375');
   assert.equal(await play.getAttribute('aria-label'),'播放',id);
   const time=parseFloat(await page.locator('#pv-panel [data-current]').innerText());
   assert.ok(Math.abs(time-.375*duration/speed)<.006,id+' time '+time);
   const first=await frame();
   poses.add(first);
   assert.equal(await seek.inputValue(),'0.375',id+' paused');
   await seek.fill('0.75');
   assert.notEqual(await frame(),first,id+' is frozen')
  }
  assert.equal(poses.size,svsPoses.length,'different SVS poses must render different frames');
  await click('#undo');assert.equal(await field('track:id').inputValue(),svsPoses.at(-2).id);
  await click('#redo');assert.equal(await field('track:id').inputValue(),svsPoses.at(-1).id);
  await choose('track:id',svsPoses[12].id);
  await click('#pv-panel [aria-label="上一个动作"]');assert.equal(await field('track:id').inputValue(),svsPoses[11].id);
  await click('#pv-panel [aria-label="下一个动作"]');assert.equal(await field('track:id').inputValue(),svsPoses[12].id);
  console.log('PASS',poses.size,'SVS actions, duration, seek, pause, undo, redo and previous/next');

  // Hold a neutral pose and disable autonomous movement before comparing
  // nearby expressions. Subtle lip shapes need a partially open mouth.
  await choose('track:id','');assert.ok(await seek.isDisabled());
  await preview.showCamera(page);await click('#maker-controls [data-camera=head]');await tab('face');
  const combos=await field('expression:id').locator('option').evaluateAll(list=>list.map(o=>o.value));
  assert.deepEqual(combos,['','blink','smile','joy','wink','wonder']);
  for(const key of combos)await choose('expression:id',key);
  await field('expression:weight').fill('0.72');await ready();
  await choose('facials:eyes',10);
  assert.equal(await field('facials:eyeOpen').count(),0);
  await click('#pv-panel [data-act="reset-facial"]');
  assert.equal(await field('expression:id').inputValue(),'wonder');
  assert.equal(await field('expression:weight').inputValue(),'0.72');
  console.log('PASS preset selection, blend and restoration');
  await field('facials:eyeOpen').fill('0.86');await ready();
  await field('facials:mouthOpen').fill('0.58');await ready();
  for(const [key,count] of Object.entries({brow:11,eyes:25,mouth:28})){
   const name='facials:'+key,labels=facialGroups[key];
   assert.equal(labels.length,count,key);
   const options=await field(name).locator('option').evaluateAll(list=>list.map(o=>Number(o.value)));
   assert.deepEqual(options.map(id=>facialSourceIds[key][id]),labels.map((_,i)=>i),key+' source order');
   const frames=new Map();
   for(const i of options){
    await choose(name,i);
    const hash=await frame();
    // In the first source head, vo_a and def_op have identical vertex
    // deltas. Both menu choices are required, though their frames can match.
    const other=frames.get(hash);
    if(other!==undefined)assert.ok(key==='mouth'&&other===0&&i===8,
     key+' '+labels[i]+' repeats '+labels[other]);
    frames.set(hash,i)
   }
   await choose(name,0);
   assert.equal(await field('facials:eyeOpen').inputValue(),'0.86');
   assert.equal(await field('facials:mouthOpen').inputValue(),'0.58');
   console.log('PASS',options.length,key,'selections,',frames.size,'distinct frames and return to neutral')
  }
  for(const id of [18,21,22]){
   await choose('facials:eyes',id);await tab('motion');
   assert.ok(await seek.isEnabled(),'missing eye timeline '+id);
   await seek.fill('0');const start=await capture();
   await seek.fill('0.4');assert.ok(!sameFrame(start,await capture()),'static eye effect '+id);
   await seek.fill('1');assert.ok(sameFrame(start,await capture()),'eye loop '+id);
   await tab('face')
  }
  await choose('facials:eyes',0);await tab('motion');assert.ok(await seek.isDisabled());
  console.log('PASS standalone eye animation, loop and restore');
  await choose('track:id','action_f_00_22');
  await click('[data-pv-close]');await click('[data-maker-tab=face]');await click('[data-maker-group="表情"]');
  await click('[data-open-facials]');
  await choose('facials:brow',10);await choose('facials:eyes',22);await choose('facials:mouth',27);
  const left=page.locator('#maker-content [data-edit="expression:id"]');
  assert.equal(await left.inputValue(),'自定义眉眼口');
  await click('[data-pv-close]');await click('#header [data-act=export]');
  const [saved]=await Promise.all([page.waitForEvent('download'),click('#popover [data-act=save-card]')]);
  await click('[data-act=maker-reset]');
  assert.equal(await left.inputValue(),'smile');
  await click('#header [data-act=import]');
  const [picker]=await Promise.all([page.waitForEvent('filechooser'),page.click('#popover [data-act=card]')]);
  await picker.setFiles({name:'performance.chara.png',mimeType:'image/png',buffer:require('node:fs').readFileSync(await saved.path())});
  await ready();await click('#pv-open');await tab('face');
  for(const [key,id] of Object.entries({brow:10,eyes:22,mouth:27}))assert.equal(await field('facials:'+key).inputValue(),String(id));
  await tab('motion');assert.equal(await field('track:id').inputValue(),'action_f_00_22');
  console.log('PASS face shortcut, preset reset and new facial / motion PNG round trip');
  await ready()
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
