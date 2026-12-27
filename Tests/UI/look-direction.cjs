const assert=require('node:assert/strict');
const fs=require('node:fs');
const deps=require('../Shared/deps.cjs');
const {chromium}=deps('playwright');
const {PNG}=deps('pngjs');
const preview=require('../Shared/preview.cjs');
const sameFrame=require('../Shared/same-frame.cjs');

// Count only visible changes within the portrait. Button highlights and
// isolated MSAA rounding differences must not make a frozen gaze pass.
function changedPixels(before,after){
 const [a,b]=[before,after].map(bytes=>PNG.sync.read(bytes));
 assert.deepEqual([a.width,a.height],[b.width,b.height]);
 let changed=0;
 for(let i=0;i<a.data.length;i+=4){
  if(Math.abs(a.data[i]-b.data[i])+Math.abs(a.data[i+1]-b.data[i+1])+
   Math.abs(a.data[i+2]-b.data[i+2])>24)changed++
 }
 return changed
}

async function run(){
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
 try{
  for(const reducedMotion of ['reduce','no-preference']){
   const page=await browser.newPage({viewport:{width:1560,height:840},reducedMotion});
   try{await exercise(browser,page,reducedMotion==='reduce')}finally{await page.close()}
  }
 }finally{await browser.close()}
}

async function exercise(browser,page,reduced){
  const errors=[];
  page.on('dialog',d=>d.accept());
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error'||m.text().includes('GL_INVALID'))errors.push(m.text().slice(-300))});
  async function ready(){
   await page.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.querySelector('#app').inert);
   assert.deepEqual(errors,[]);
   assert.equal(await page.locator('#notice.bad:visible').count(),0,await page.textContent('#notice'))
  }
  const click=async selector=>{await page.locator(selector).click();await ready()};
  const track=async id=>{
   const input=page.locator('#pv-panel [data-edit="track:id"]');
   await input.selectOption(id);await ready();assert.equal(await input.inputValue(),id)
  };
  const group=key=>'#pv-panel button[data-edit-look="'+key+'"]';
  const choose=(key,value)=>click(group(key)+'[data-value="'+value+'"]');
  async function selected(eyes,head){
   for(const [key,value] of Object.entries({eyes,head})){
    const buttons=await page.locator(group(key)).evaluateAll(nodes=>
     nodes.map(b=>[b.dataset.value,b.getAttribute('aria-pressed')]));
    assert.deepEqual(Object.fromEntries(buttons),{camera:String(value==='camera'),
     [key==='eyes'?'front':'pose']:String(value!=='camera')},key)
   }
  }
  if(!reduced)await page.clock.install();
  await page.goto(process.argv.includes('--local')?'http://127.0.0.1:8888/':await preview.url(browser));
  await ready();await click('#pv-open');await click('#pv-panel [data-pv-tab=motion]');
  if(reduced){
   await selected('front','pose');await track('')
  }else{
   await selected('camera','pose');
   assert.ok(await page.locator('#pv-panel [data-edit="track:id"]').inputValue(),'default idle missing');
   await page.locator('#pv-panel [data-seek]').fill('0.375')
  }
  await preview.showCamera(page);await click('#maker-controls [data-camera=head]');
  await click('#maker-controls-toggle');
  const {x,y,width,height}=await page.locator('#stage canvas').boundingBox();
  const clip={x:x+width*.35,y:y+height*.16,width:width*.30,height:height*.68};
  assert.ok(clip.x+clip.width<(await page.locator('#pv-panel').boundingBox()).x);
  const portrait=async()=>{
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
   return page.screenshot({clip})
  };
  async function orbit(dx,dy){
   const a=x+width/2,b=y+height/2;
   await page.mouse.move(a,b);await page.mouse.down();
   // Integer offsets make equal and opposite drags return to the same
   // camera even when the canvas centre is between screen pixels.
   await page.mouse.move(a+Math.round(height*dx/360),b+Math.round(height*dy/360),{steps:reduced?10:1});
   await page.mouse.up();await ready()
  }
  if(!reduced){
   // Keep the real renderer, input handlers and requestAnimationFrame loop.
   // Advance browser time explicitly so a slow screenshot cannot swallow
   // the transition. The motion playhead must stay paused throughout.
   await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now())+250));
   async function after(ms){
    await page.clock.runFor(ms);
    assert.equal(await page.locator('#pv-panel [data-seek]').inputValue(),'0.375');
    assert.equal(await page.locator('#pv-panel [data-player]').getAttribute('aria-label'),'播放');
    return page.screenshot({clip})
   }
   async function turn(dx){
    await orbit(dx,0);
    const early=await after(32),middle=await after(128),late=await after(3840);
    const settled=await after(500);
    const delta=changedPixels(early,middle);
    assert.ok(delta>1500,'head did not keep moving after orbit '+dx+' ('+delta+' pixels)');
    assert.ok(changedPixels(middle,late)>60,'tracking stopped before completing turn '+dx);
    assert.ok(sameFrame(late,settled),'tracking did not settle at '+dx);
    return settled
   }
   await orbit(34,0);
   const defaultPose=await after(1000);
   await orbit(-34,0);
   await choose('head','camera');await selected('camera','camera');
   await after(4000);
   const tracked=await turn(34);
   await choose('head','pose');await selected('camera','pose');
   const start=await after(48),halfway=await after(448),posed=await after(608);
   assert.ok(sameFrame(defaultPose,posed),'default head direction differed from explicit pose after orbit');
   assert.ok(changedPixels(tracked,posed)>1500,'missing head pose change');
   assert.ok(changedPixels(start,halfway)>1500,'head switched to the pose instantly');
   assert.ok(changedPixels(halfway,posed)>1500,'head stopped moving before the second half of the transition');
   assert.ok(sameFrame(posed,await after(1000)),'return to pose took over one second');
   // The head and animation are now fixed. After the first draw only the
   // iris can move, including when input was a drag and the camera changed.
   async function eyeTransition(label,from){
    const first=await after(16),second=await after(16),near=await after(48);
    const final=await after(224);
    if(from)assert.ok(changedPixels(from,first)>60,label+' did not start');
    assert.ok(changedPixels(first,second)>60,label+' skipped the intermediate frame');
    assert.ok(changedPixels(second,near)>60,label+' did not continue after 32 ms');
    assert.ok(changedPixels(near,final)<changedPixels(first,final),label+' not converging at 80 ms');
    assert.ok(sameFrame(final,await after(240)),label+' not settled at 304 ms');
    return final
   }
   await choose('eyes','front');await selected('front','pose');
   const front=await eyeTransition('front gaze',posed);
   await choose('eyes','camera');await selected('camera','pose');
   const looking=await eyeTransition('camera gaze',front);
   assert.ok(sameFrame(looking,posed),'camera gaze did not return to the same iris position');
   await orbit(-58,0);await eyeTransition('paused camera orbit');
   await orbit(58,0);
   const returned=await eyeTransition('return orbit');
   assert.ok(changedPixels(looking,returned)<30,'return orbit left a gaze offset');
   await choose('eyes','front');await selected('front','pose');
   assert.ok(sameFrame(front,await after(304)),'front gaze drifted after orbit');
   console.log('PASS independent eye transitions and paused camera tracking with the head held still');
   await choose('head','camera');await selected('front','camera');
   await after(1500);
   // Eyes remain neutral so their motion cannot mask a stuck head.
   await turn(-68);
   await ready();
   console.log('PASS default camera gaze with posed head, optional head tracking, smooth return and reverse orbit');
   return
  }
  // All four combinations at the same oblique camera, with playback off.
  await orbit(27,7);
  const neutral=await portrait();
  await choose('eyes','camera');await selected('camera','pose');
  const eyesOnly=await portrait(),eyeDelta=changedPixels(neutral,eyesOnly);
  assert.ok(eyeDelta>60,'camera gaze changed only '+eyeDelta+' pixels');
  await choose('eyes','camera');assert.ok(sameFrame(eyesOnly,await portrait()),'gaze accumulated');
  await click('#undo');await selected('front','pose');
  assert.ok(sameFrame(neutral,await portrait()),'undo did not restore the iris');
  await click('#redo');await selected('camera','pose');
  assert.ok(sameFrame(eyesOnly,await portrait()),'redo moved the iris');
  await choose('eyes','front');await choose('head','camera');await selected('front','camera');
  const headOnly=await portrait(),headDelta=changedPixels(neutral,headOnly);
  assert.ok(headDelta>eyeDelta*2&&headDelta>1500,'head tracking did not turn the face');
  await choose('head','camera');assert.ok(sameFrame(headOnly,await portrait()),'head rotation accumulated');
  await choose('eyes','camera');await selected('camera','camera');
  console.log('PASS independent portrait changes, repeat, undo and redo',{eyeDelta,headDelta});

  // A paused camera move must produce the same result as enabling follow
  // after that move. A single fixed offset at the first angle cannot pass.
  await orbit(-51,-14);
  const followed=await portrait();
  await choose('head','pose');await choose('eyes','front');
  assert.ok(changedPixels(followed,await portrait())>1500,'head stopped following the camera');
  await choose('eyes','camera');await choose('head','camera');
  assert.ok(sameFrame(followed,await portrait()),'tracking did not update on orbit');
  await track('Default_Loop_003');await selected('camera','camera');
  await page.locator('#pv-panel [data-seek]').fill('0.375');
  await choose('head','pose');await selected('camera','pose');
  assert.equal(await page.locator('#pv-panel [data-seek]').inputValue(),'0.375');
  await choose('head','camera');await selected('camera','camera');
  await click('#header [data-act=export]');
  const [file]=await Promise.all([page.waitForEvent('download'),click('#popover [data-act=save-project]')]);
  const doc=JSON.parse(fs.readFileSync(await file.path(),'utf8'));
  assert.equal(doc.clip,'Default_Loop_003');
  assert.equal(doc.look.eyes,'camera');assert.equal(doc.look.head,'camera');
  await ready();
  console.log('PASS paused orbit, action change, retained playhead and saved look settings')
  await click('#header [data-act=export]');
  const [saved]=await Promise.all([page.waitForEvent('download'),click('#popover [data-act=save-card]')]);
  const panel=page.locator('#pv-panel');
  if(!await panel.isVisible())await click('#pv-open');
  await choose('eyes','front');await choose('head','pose');await selected('front','pose');
  await click('#header [data-act=import]');
  const [picker]=await Promise.all([page.waitForEvent('filechooser'),page.click('#popover [data-act=card]')]);
  await picker.setFiles({name:'direction.chara.png',mimeType:'image/png',buffer:fs.readFileSync(await saved.path())});
  await ready();
  if(!await panel.isVisible())await click('#pv-open');
  await click('#pv-panel [data-pv-tab=motion]');await selected('camera','camera');
  assert.equal(await panel.locator('[data-edit="track:id"]').inputValue(),'Default_Loop_003');
  console.log('PASS PNG card restores both directions and the selected action')
  const variants=await page.evaluate(async()=>{
   const c=await charaAuto.createCharacter('0000'),results=[];
   try{
    c.setPose({headYaw:8});
    async function view(eyes,head){
     c.setLook({eyes,head});
     const plan=await c.update();
     const data=await (await c.capture('side')).arrayBuffer();
     return {image:new Uint8Array(await crypto.subtle.digest('SHA-256',data)).join(','),material:plan.materialSize}
    }
    for(const id of [0,1]){
     await c.setHead(id);
     for(const style of ['svs','mtoon']){
      c.setRenderStyle(style);
      const neutral=await view('front','pose'),eyes=await view('camera','pose');
      const head=await view('front','camera'),both=await view('camera','camera');
      const reset=await view('front','pose');
      results.push({id,style,distinct:new Set([neutral.image,eyes.image,head.image,both.image]).size,
       restored:reset.image===neutral.image,manual:c.getState().pose.headYaw,material:reset.material})
     }
    }
    return results
   }finally{c.dispose()}
  });
  for(const row of variants){
   assert.equal(row.distinct,4,JSON.stringify(row));
   assert.ok(row.restored,JSON.stringify(row));
   assert.equal(row.manual,8);
   assert.equal(row.material,row.style==='svs')
  }
  await ready();
  console.log('PASS four look combinations, manual yaw and reset for heads 01 and 02 in both render styles')
}
run().catch(error=>{console.error(error);process.exitCode=1});
