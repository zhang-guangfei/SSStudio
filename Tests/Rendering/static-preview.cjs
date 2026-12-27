const deps=require('../Shared/deps.cjs');
const preview=require('../Shared/preview.cjs');
// End-to-end check against the actual development server with a fresh profile.
const {chromium}=deps('playwright');
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const root=path.resolve(__dirname,'../..'),out=path.join(root,'Tests/Reports/sss/0000/studio');
const sha=f=>createHash('sha256').update(fs.readFileSync(f)).digest('hex');
async function main(){
 fs.mkdirSync(out,{recursive:true});
 const browser=await chromium.launch({channel:'chrome',headless:true,args:process.env.SSS_GPU==='1'?[]:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
 try{
  const p=await browser.newPage({viewport:{width:1500,height:934},reducedMotion:'reduce'});
  const errors=[],shots={};
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error'&&/shader|WebGL/i.test(m.text()))errors.push(m.text())});
  p.setDefaultTimeout(35000);
  async function ready(){
   await p.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.querySelector('#app').inert);
   await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))))
  }
  async function click(s){await p.locator(s).first().click();await ready()}
  async function shot(name){
   await p.mouse.move(1,1);await p.locator('#notice').waitFor({state:'hidden'});
   const f=path.join(out,name+'.png');await p.screenshot({path:f});shots[name]=sha(f)
  }
  async function download(s){
   const [d]=await Promise.all([p.waitForEvent('download'),click(s)]);
   return JSON.parse(fs.readFileSync(await d.path(),'utf8'))
  }
  async function project(){
   await click('#header [data-act=export]');
   return download('#popover [data-act=save-project]')
  }
  await p.goto((await preview.url(browser)));await ready();
  assert.equal(await p.inputValue('#maker-shading'),'svs');
  assert.deepEqual(await p.locator('#maker-shading option').evaluateAll(options=>
   options.map(o=>[o.value,o.textContent.trim(),o.hidden,o.disabled])),
   [['svs','SVS',false,false],['mtoon','MToon',false,false]]);
  await preview.showCamera(p);
  await click('#maker-controls [data-camera=head]');
  await click('#pv-open');await click('[data-pv-tab=display]');
  assert.ok(Number(await p.inputValue('[data-edit="light:outline"]'))>0,'SVS default outline must be visible');
  await p.selectOption('select[data-edit="shadow:mode"]','soft');await ready();
  assert.match(await p.textContent('[data-svs-info]'),/实际 [1248]×/);
  await p.keyboard.press('Escape');await ready();
  assert.equal(await p.inputValue('#maker-shading'),'svs');
  await shot('editor');
  const original=await project();
   assert.equal(original.light.style,'svs');assert.equal(original.light.shadowMode,'soft');
  console.log('PASS SVS UI and shadow persistence');
  const hidden={face35:.75,face31:.60};
  const {views,png}=await p.evaluate(async values=>{
   const c=await charaAuto.createCharacter('0000');
   try{
    c.setParameters(values);c.setRenderStyle('svs');await c.update();
    const front=c.projectLandmarks('front'),side=c.projectLandmarks('side');
    const png={};
    for(const v of ['front','side']){
     const image=await c.capture(v);
     png[v]=await new Promise((resolve,reject)=>{
      const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);
      r.onerror=reject;r.readAsDataURL(image)
     })
    }
    return {views:{front,side},png}
   }finally{c.dispose()}
  },hidden);
  await click('#header [data-act=import]');await click('#popover [data-act=fit-reference]');
  await p.locator('#fit-canvas').waitFor();
  for(const v of ['side','front']){
   await p.setInputFiles('#fit-'+v,{name:v+'.png',mimeType:'image/png',buffer:Buffer.from(png[v],'base64')});
   await p.waitForFunction(v=>document.querySelector('#fit-view').value===v,v)
  }
  const canvas=p.locator('#fit-canvas'),b=await canvas.boundingBox();
  for(const key of ['crown','chin','noseTip']){
   const [u,v]=views.front.points[key];
   assert.equal(await p.inputValue('#fit-key'),key);
   await canvas.click({position:{x:b.width*(.5+(u-384)/921.6),y:b.height*v/1024}})
  }
  assert.match(await p.textContent('#fit-count'),/正面 3/);
  await click('#fit-undo');assert.equal(await p.inputValue('#fit-key'),'noseTip');
  await click('#fit-run');assert.match(await p.textContent('#fit-status'),/三个标点/);
  assert.ok(await p.isDisabled('#fit-apply'));
  const data={views,parameters:Object.keys(hidden)};
  await p.setInputFiles('#fit-import',{name:'markers.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
  await p.waitForFunction(()=>document.querySelector('#fit-count').textContent.includes('正面 42 · 侧面 42'));
  const exported=await download('#fit-export');
  for(const v of ['front','side'])assert.deepEqual(exported.views[v].points,views[v].points);
  await click('#fit-zoom');await click('#fit-run');
  const status=await p.textContent('#fit-status');console.log(status);
  assert.ok(await p.isEnabled('#fit-apply'),status);await shot('fit');
  await click('#fit-apply');await p.locator('#fit-panel,.fit-panel').waitFor({state:'hidden'});
  const applied=await project();
  for(const [k,v] of Object.entries(hidden))assert.ok(Math.abs(applied.values[k]-v)<.001,k+' = '+applied.values[k]);
  await click('#undo');const undone=await project();
  assert.deepEqual(undone.values,original.values);assert.deepEqual(undone.light,original.light);
  assert.equal(applied.light.style,'svs');
   assert.equal(applied.light.shadowMode,'soft');
  assert.deepEqual(errors,[]);
  const report={webpage:preview.fingerprint(),shots,style:applied.light.style,shadow:applied.light.shadowMode,status,hidden,
   result:Object.fromEntries(Object.keys(hidden).map(k=>[k,applied.values[k]])),undo:true,markerRoundTrip:true,errors};
  fs.writeFileSync(path.join(out,'editor.json'),JSON.stringify(report,null,2)+'\n');
  console.log('PASS offline editor, front/side input, manual markers, marker undo and validation, JSON, fit, apply, assembly export and full undo')
 }finally{await browser.close()}
}
main().catch(err=>{console.error(err);process.exitCode=1})

