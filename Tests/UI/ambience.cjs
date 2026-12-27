const deps=require('../Shared/deps.cjs');
const preview=require('../Shared/preview.cjs');
// Smoke test the installed offline artifact. Fresh profile, muted test browser.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=deps('playwright'),{PNG}=deps('pngjs');
const root=path.resolve(__dirname,'../..');
const out=path.join(root,'Tests/Reports/sss/0000/ambience');
const sha=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
function sample(png,x=7,y=80){
 const {data,width}=PNG.sync.read(png);
 const i=4*(y*width+x);
 return [...data.subarray(i,i+3)]
}
async function run(){
 fs.mkdirSync(out,{recursive:true});
 const music=JSON.parse(fs.readFileSync(path.join(root,'SSS/abdata/source/manifests/music-0000.json')));
 const r={webpage:preview.fingerprint(),track:music.id,asset:music.asset,errors:[],images:{},backdrops:{}};
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio','--autoplay-policy=no-user-gesture-required']});
 try{
  const p=await browser.newPage({viewport:{width:1600,height:1000},reducedMotion:'reduce'});
  p.setDefaultTimeout(65000);
  p.on('pageerror',e=>r.errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error'||/GL_INVALID|WebGL:/i.test(m.text()))r.errors.push(m.text().slice(0,300))});
  p.on('dialog',d=>d.accept());
  await p.addInitScript(()=>{
   window.sounds=[];
   window.Audio=class extends Audio{
    constructor(...args){
     super(...args);window.track=this;
     this.addEventListener('play',()=>sounds.push({type:'music',ready:document.body.dataset.ready,voicePaused:document.querySelector('#guide-audio').paused}))
    }
   };
   document.addEventListener('play',e=>{
    if(e.target.id==='guide-audio')sounds.push({type:'voice',ready:document.body.dataset.ready??'loading'})
   },true)
  });
  async function ready(){
   await p.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.querySelector('#app').inert);
   await p.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))));
   assert.deepEqual(r.errors,[])
  }
  const click=async s=>{await p.locator(s).first().click();await ready()};
  const save=(name,bytes)=>{r.images[name]=sha(bytes);fs.writeFileSync(path.join(out,name+'.png'),bytes)};
  const mode=async m=>{await p.selectOption('#maker-shading',m);await ready()};
  async function capture(){
   const [file]=await Promise.all([p.waitForEvent('download'),p.locator('[data-act=capture]').first().evaluate(b=>b.click())]);
   const bytes=fs.readFileSync(await file.path());await file.delete();await ready();return bytes
  }
  await p.goto((await preview.url(browser)));await ready();
  assert.equal(await p.getAttribute('#viewport','data-background'),'google');
  assert.equal(await p.inputValue('#maker-shading'),'svs');
  const undo=await p.isDisabled('#undo');
  await p.waitForFunction(()=>!track.paused&&track.currentTime>.1&&track.readyState>=2);
  assert.deepEqual(await p.evaluate(()=>sounds),[{type:'voice',ready:'loading'},{type:'music',ready:'yes',voicePaused:true}]);
  r.music=await p.evaluate(()=>({duration:track.duration,loop:track.loop,volume:track.volume,embedded:track.src.startsWith('data:audio/mpeg;base64,')}));
  assert.ok(r.music.loop&&Math.abs(r.music.duration-86.4)<.1&&r.music.volume===.12);
  assert.equal(r.music.embedded,process.argv.includes('--release'));
  const src=await p.evaluate(()=>track.src);
  if(!r.music.embedded)assert.equal(src,new URL('app/library/'+music.asset,p.url()).href);
  const audio=r.music.embedded?Buffer.from(src.split(',')[1],'base64'):await (await p.request.get(src)).body();
  assert.equal(sha(audio)+'.mp3',music.asset);
  await click('#pv-open');await click('[data-pv-tab=music]');
  await click('[data-pv-tab=theme]');
  assert.equal(await p.getAttribute('#theme-panel [data-act=background][data-ref=google]','aria-pressed'),'true');
  assert.equal(await p.locator('#theme-panel [data-act=background]').count(),21);
  await click('[data-pv-tab=music]');await p.locator('[data-volume]').fill('34');
  assert.equal(await p.evaluate(()=>track.volume),.34);
  await p.evaluate(()=>{track.currentTime=track.duration-.24});
  await p.waitForFunction(()=>track.currentTime<1&&!track.paused);
  r.music.wrap=true;
  await p.mouse.move(1,1);save('background',await p.screenshot());
  await click('[data-music]');assert.ok(await p.evaluate(()=>track.paused));
  assert.equal(await p.getAttribute('#maker-bgm','aria-pressed'),'false');
  assert.equal(await p.isDisabled('#undo'),undo);
  await click('#maker-bgm');await p.waitForFunction(()=>!track.paused);
  await p.reload();await ready();
  await p.waitForFunction(()=>!track.paused&&track.currentTime>0);
  assert.equal(await p.evaluate(()=>track.volume),.34);
  await click('#pv-open');
  await click('#maker-bgm');await click('[data-pv-tab=music]');
  assert.equal(await p.inputValue('[data-volume]'),'34');
  r.music.persistent=true;
  await click('[data-pv-tab=theme]');await click('#theme-panel [data-ref=oat][data-act=background]');
  assert.equal(await p.getAttribute('#viewport','data-background'),'oat');
  await click('#undo');assert.equal(await p.getAttribute('#viewport','data-background'),'google');
  await click('#pv-open');await preview.showCamera(p);await click('#maker-controls [data-camera=bust]');
  // Include the dark and off-centre gradients. End on the default for the ink test.
  const samples=['night','gemini','google'];
  for(const style of ['svs','mtoon']){
   await mode(style);await click('#pv-open');
   await click('[data-pv-tab=theme]');
   for(const id of samples){
    await click('#theme-panel [data-act=background][data-ref='+id+']');
    const bytes=await capture();
    const swatch=[[10,30],[123,301],[1100,105],[8,899],[1155,902]].map(([x,y])=>sample(bytes,x,y));
    assert.ok(new Set(swatch.map(c=>c.join())).size>=4,id+' '+style+' '+JSON.stringify(swatch));
    r.backdrops[id+'-'+style]=swatch;
    if(style==='svs')save('studio-'+id,bytes)
   }
   await click('[data-pv-tab=display]');
   const width=p.locator('#pv-panel [data-edit="light:outline"]');
   let zero;
   for(const n of [0,3,0]){
    await width.fill(String(n));await ready();
    const b=await capture();
    if(n===0&&zero){assert.equal(sha(b),zero);continue}
    if(!n)zero=sha(b);
    save(style+'-'+n,b);
    if(n){
     assert.notEqual(sha(b),zero);
     const bg=r.backdrops[style]=sample(b);
     console.log(style,bg);
     await p.mouse.move(2,2);save('editor-'+style,await p.screenshot());
     r.backdrops[style+'Viewport']=sample(await p.locator('#viewport').screenshot(),12,186)
    }
   }
   await click('#pv-open')
  }
  for(const key of [...samples.map(id=>id+'-'),'Viewport','']){
   const colors=s=>r.backdrops[key.endsWith('-')?key+s:s+key].flat();
   const a=colors('svs'),b=colors('mtoon');
   assert.ok(a.every((x,i)=>Math.abs(x-b[i])<=5),key+' '+a+' vs '+b)
  }
  await p.reload();await ready();await p.keyboard.press('a');
  assert.ok(await p.evaluate(()=>track.paused&&track.volume===.34&&sounds.every(e=>e.type!=='music')),
   'An explicit music pause must survive reload and ordinary gestures');
  for(const width of [900,390,320]){
   await p.setViewportSize({width,height:820});await ready();
   if(await p.locator('#maker-dock').isVisible()&&width<780)await p.keyboard.press('Escape');
   assert.ok(await p.evaluate(()=>['#maker-bgm','#maker-shading','#pv-open'].every(s=>{
    const b=document.querySelector(s).getBoundingClientRect();
    return b.left>=0&&b.right<=innerWidth&&b.width>25
   })),String(width))
  }
  assert.deepEqual(r.errors,[]);
  fs.writeFileSync(path.join(out,'verification.json'),JSON.stringify(r,null,2)+'\n');
  console.log('PASS editor ambience',r.music,r.backdrops)
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
