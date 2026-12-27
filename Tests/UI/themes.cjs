const deps=require('../Shared/deps.cjs');
const preview=require('../Shared/preview.cjs');
const {chromium}=deps('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {PNG}=deps('pngjs');
const root=path.resolve(__dirname,'../..'),out=path.join(root,'Tests/Reports/sss/0000/themes');
const {readCard}=require('../../SSS/Core/IO/Cards/cards.mjs');
const {studioChoices}=require('../../SSS/Core/Renderer/Lighting/studios.mjs');
const ids=studioChoices.map(([id])=>id);
const palette=['glacier','lavender','sage','oat','mint-berry','sunset','apple','gemini','aurora-dark','midnight-teal'];
async function run(){
 fs.mkdirSync(out,{recursive:true});
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1500,height:940},reducedMotion:'reduce'});
  const errors=[],report={};
  page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)});
  page.on('console',m=>{if(m.type()==='error'||/GL_INVALID/.test(m.text()))errors.push(m.text().slice(0,400))});
  page.on('dialog',d=>d.accept());
  const ready=async()=>{
   await page.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.querySelector('#app').inert);
   await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
   assert.deepEqual(errors,[])
  };
  const click=async s=>{await page.locator(s).first().click();await ready()};
  const shot=async n=>{await page.mouse.move(1,1);await page.screenshot({path:path.join(out,n+'.png')})};
  const bg=()=>page.getAttribute('#viewport','data-background'),theme=()=>page.getAttribute('html','data-theme');
  const expected={google:'glacier',apple:'apple',bytedance:'mint-berry',microsoft:'glacier',openai:'sage',
   tencent:'glacier',gemini:'gemini',meta:'apple',haze:'glacier',almond:'lavender',sage:'sage',oat:'oat',
   caramel:'sunset',teal:'midnight-teal',night:'aurora-dark'};
  assert.deepEqual(ids,Object.keys(expected));
  const openTheme=async()=>{
   if(await page.isHidden('#pv-panel'))await click('#pv-open');
   if(await page.isHidden('#theme-panel'))await click('[data-pv-tab=theme]')
  };
  const choose=id=>click('#theme-panel [data-act=background][data-ref="'+id+'"]');
  const setSize=async(width,height)=>{await page.setViewportSize({width,height});await ready()};
  await page.goto((await preview.url(browser)));await ready();
  await shot('maker');
  await preview.showCamera(page);await click('[data-camera=front]');
  // The studio must stay out of the portrait bloom pass. The two shoes
  // overlap the pale base here and should keep their opaque dark soles.
  const checkFeet=async mode=>{
   const frame=PNG.sync.read(await page.screenshot());
   const pixel=(x,y)=>frame.data.subarray((y*frame.width+x)*4,(y*frame.width+x)*4+3);
   let dark=0;
   for(let y=670;y<720;y++)for(let x=890;x<1010;x++)if(Math.max(...pixel(x,y))<150)dark++;
   assert.ok(dark>120,mode+' missing shoes: '+dark);
   assert.ok(Math.max(...pixel(950,740))<253,mode+' clipped studio whites');
   report[mode+'Base']={shoes:dark,surface:[...pixel(950,740)]}
  };
  await checkFeet('svs');
  await click('[data-camera=angle]');await shot('pedestal-angle');await click('[data-camera=front]');
  assert.equal(await bg(),'google');assert.equal(await theme(),'glacier');
  assert.equal(await page.locator('#theme-open,#studio-open,[data-set-theme],[data-pv-tab=back],[data-edit="light:background"]').count(),0);
  await openTheme();await shot('palettes');
  assert.equal(ids.length,15);assert.ok(await page.isVisible('#pv-panel #theme-panel'));
  assert.equal(await page.textContent('#studio-name'),'Google · 晴朗晨光');
  assert.deepEqual(await page.locator('.pv-studios button').evaluateAll(bs=>bs.map(b=>b.querySelector('small').textContent+' · '+b.querySelector('span').textContent)),studioChoices.map(([,name])=>name));
  assert.deepEqual(await page.locator('.pv-studios button').evaluateAll(bs=>bs.map(b=>b.dataset.ref)),ids);
  assert.equal(await page.locator('.pv-scenes button').count(),6);
  assert.equal(await page.locator('#theme-panel [data-act=background]').count(),21);
  await choose('night');await shot('night');
  await page.keyboard.press('Escape');assert.ok(await page.isHidden('#theme-panel'));
  await click('#undo');assert.equal(await bg(),'google');assert.equal(await theme(),'glacier');
  await click('#redo');assert.equal(await bg(),'night');assert.equal(await theme(),'aurora-dark');
  await openTheme();await choose('teal');await shot('teal');await click('[data-theme-reset]');
  assert.equal(await bg(),'google');assert.equal(await theme(),'glacier');await shot('studio');
  const colors=new Set();
  for(const mode of ['svs','mtoon']){
   if(mode==='mtoon'){await page.selectOption('#maker-shading','mtoon');await ready();await choose('google');await click('#pv-open');await shot('pedestal-mtoon');await checkFeet('mtoon');await openTheme()}
   const samples=report[mode]={};
   for(const id of ids){
    if(await page.isHidden('#theme-panel'))await openTheme();
    await choose(id);assert.equal(await bg(),id);assert.equal(await theme(),expected[id]);
    colors.add(await page.locator('#maker-nav [aria-pressed=true]').evaluate(e=>getComputedStyle(e).backgroundColor));
    assert.equal(await page.getAttribute('#theme-panel .theme-grid [aria-pressed=true]','data-ref'),id);
    const actual=await page.locator('#stage canvas').evaluate(canvas=>{
     const r=canvas.getBoundingClientRect();return [Math.round(r.x),Math.round(r.y),r.width,r.height]
    });
    const [x,y]=actual;
    const png=PNG.sync.read(await page.screenshot({clip:{x:x+8,y:y+Math.floor(actual[3]*.51),width:3,height:3}}));
    samples[id]=[...png.data.subarray(0,3)];
   }
   assert.equal(new Set(Object.values(samples).map(String)).size,15);assert.equal(colors.size,10);
  }
  await page.selectOption('#maker-shading','svs');await ready();
  if(await page.isHidden('#theme-panel'))await openTheme();
  for(const [i,pair] of ['lavender','glacier','sunset','mint-berry','oat','sage'].entries()){
   await choose('svs0'+i);assert.equal(await bg(),'svs0'+i);assert.equal(await theme(),pair)
  }
  await page.locator('[data-edit="light:backgroundColor"]').first().evaluate(e=>{e.value='#b8c0cb';e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))});
  await ready();assert.equal(await bg(),'custom');
  await choose('oat');await click('[data-custom-bg]');assert.equal(await bg(),'custom');
  await choose('gemini');await click('#pv-open');
  await click('#header [data-act=export]');
  const [file]=await Promise.all([page.waitForEvent('download'),click('#popover [data-act=save-card]')]);
  const card=fs.readFileSync(await file.path()),image=PNG.sync.read(card);
  const restored=await readCard(new File([card],'theme.png'));
  assert.equal(restored.light.background,'gemini');
  assert.deepEqual([image.width,image.height],[640,800]);
  const plate=[...image.data.subarray(0,3)];
  assert.ok(plate[2]>plate[0]&&plate[2]>233,plate.toString());
  report.card={background:restored.light.background,corner:plate};
  await shot('gemini');
  for(const [width,height] of [[1280,720],[2560,1080],[820,680],[390,844],[320,650]]){
   await setSize(width,height);await click('[data-camera=front]');await shot('full-'+width);await openTheme();await shot('studio-'+width);
   const clipped=await page.locator('.pv-studios button :is(small,span)').evaluateAll(nodes=>nodes.filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.textContent));
   assert.deepEqual(clipped,[],width+' clipped '+clipped);
   const overflow=await page.evaluate(()=>['#header','.maker-top','#pv-panel','.pv-tabs','#theme-panel','.theme-list','#maker-controls'].filter(s=>{
     const el=document.querySelector(s),r=el.getBoundingClientRect();return el.scrollWidth>el.clientWidth+1||r.x<0||r.right>innerWidth+1
   }));assert.deepEqual(overflow,[],width+' overflow '+overflow);
   await page.keyboard.press('Escape');
  }
  await page.emulateMedia({reducedMotion:'no-preference'});await setSize(1500,940);
  await page.reload();await ready();assert.equal(await theme(),'gemini');assert.equal(await bg(),'gemini');
  await openTheme();await click('[data-theme-reset]');await click('#pv-open');await shot('default');
  await openTheme();await shot('backgrounds');
  await choose('night');await shot('dark');
  report.maxDifference=Math.max(...ids.flatMap(id=>report.svs[id].map((v,i)=>Math.abs(v-report.mtoon[id][i]))));
  report.unified=expected;report.themes=palette;report.errors=errors;
  fs.writeFileSync(path.join(out,'verification.json'),JSON.stringify(report,null,2));
  assert.ok(report.maxDifference<9,JSON.stringify(report));
  console.log('PASS unified control, 10 palettes, 15 studios, photos, custom, undo, redo, reload, responsive layouts',report.maxDifference)
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
