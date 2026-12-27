const deps=require('../Shared/deps.cjs');
const preview=require('../Shared/preview.cjs');
// Offline, disposable Chrome profile. Only clothed head previews are written.
// Local material checks read back numeric pixel deltas in the browser.
const {chromium}=deps('playwright'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {readCard,svForCoordinate}=require('../../SSS/Core/IO/Cards/cards.mjs');
const sha=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
const root=path.resolve(__dirname,'../..');
const out=path.join(root,'Tests/Reports/sss/0000'),webpage=preview.fingerprint();

async function main(){
 const browser=await chromium.launch({channel:'chrome',headless:true,args:process.env.SSS_GPU==='1'?[]:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
 try{
  const p=await browser.newPage({viewport:{width:1480,height:960},reducedMotion:'reduce'});
  p.setDefaultTimeout(60000);
  const errors=[];
  p.on('dialog',d=>d.accept());
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error'||/GL_INVALID|WebGL:/.test(m.text()))errors.push(m.text().slice(0,260))});
  await p.addInitScript(()=>{
   const context=HTMLCanvasElement.prototype.getContext;
   HTMLCanvasElement.prototype.getContext=function(k,options){
    return context.call(this,k,k==='webgl2'?{...options,preserveDrawingBuffer:true}:options)
   }
  });
  async function ready(){
   await p.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.querySelector('#app').inert);
   await p.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))));
   assert.deepEqual(errors,[]);
   const bad=p.locator('#notice.bad:visible');if(await bad.count())throw Error(await bad.textContent())
  }
  async function click(s){await p.locator(s).first().click();await ready()}
  const tab=id=>click('[data-maker-tab='+id+']'),group=id=>click('[data-maker-group="'+id+'"]');
  const kind=id=>click('[data-act=head-kind][data-ref="'+id+'"]');
  const edit=async(k,v)=>{
   await p.locator('#maker-content [data-edit="'+k+'"]').first().evaluate((e,v)=>{
    e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}))
   },v);
   await ready()
  };
  async function file(id){
   await click('#header [data-act=export]');
   const [dl]=await Promise.all([p.waitForEvent('download'),click('#popover [data-act='+id+']'+(id==='save-model'?'[data-ref=glb]':''))]);
   const b=fs.readFileSync(await dl.path());await dl.delete();return b
  }
  async function load(buffer){
   await click('#header [data-act=import]');
   const [picker]=await Promise.all([p.waitForEvent('filechooser'),p.click('#popover [data-act=card]')]);
   await picker.setFiles({name:'test.png',mimeType:'image/png',buffer});await ready()
  }
  // Compare the live preview with one reference buffer. No body capture,
  // serialization or screenshots in the temporary hide-clothes state.
  const delta=(reset,key='local')=>p.evaluate(([reset,key])=>{
   const gl=document.querySelector('#stage canvas').getContext('webgl2');
   const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight,px=new Uint8Array(w*h*4);
   gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,px);
   if(gl.getError())throw Error('GPU readback failed');
   const refs=window.presetCheck??={};
   if(reset){refs[key]=px;return 0}
   const prev=refs[key];
   if(px.length!==prev.length)throw Error('Viewport changed');
   let n=0;
   for(let i=0;i<px.length;i+=4)if(px[i]!==prev[i]||px[i+1]!==prev[i+1]||px[i+2]!==prev[i+2])n++;
   return n
  },[!!reset,key]);
  const project=async()=>JSON.parse(await file('save-project'));
  const head=d=>d.parts.find(x=>x.slot==='head');
  await p.goto((await preview.url(browser)));await ready();
  const initial=await project();
  // Compare the editor with the source card independently of maker defaults.
  // The casual coordinate has its own makeup. The card opens on another one.
  const path02=path.join(root,'SSS/abdata/source/configurations/0000/ill_Default_Female__-8049414255271642089.bytes');
  const bytes=fs.readFileSync(path02),preset=await readCard(new Blob([bytes]));
  const casual=svForCoordinate(preset.source,0);
  assert.equal(initial.card,sha(bytes)+'.png');
  assert.equal(initial.sv.coordinate,0);
  assert.equal(Object.keys(preset.values).length,97);
  for(const [key,value] of Object.entries(preset.values))assert.equal(initial.values[key],value,key);
  assert.deepEqual(initial.sv.face,casual.face);
  assert.deepEqual(initial.sv.body,casual.body);
  await tab('face');await group('脸部轮廓');
  assert.equal(initial.sv.face.headId,0);
  const choices=p.locator('[data-act=head-kind]');
  assert.deepEqual(await choices.evaluateAll(buttons=>buttons.map(b=>[b.dataset.ref,b.textContent.trim()])),
   [['0','种类01'],['1','种类02']]);
  const selected=()=>p.locator('[data-act=head-kind][aria-pressed=true]').getAttribute('data-ref');
  assert.equal(await selected(),'0');
  assert.ok(await p.locator('.head-kinds button').evaluateAll(buttons=>buttons.every(b=>{
   const box=b.getBoundingClientRect();
   return Array.from(b.children).every(e=>{
    const rect=e.getBoundingClientRect();return rect.top>=box.top&&rect.bottom<=box.bottom
   })
  })),'head choices overflow their buttons');
  const shot=async n=>{
   await p.mouse.move(0,0);
   return sha(await p.screenshot({path:path.join(out,'head-'+n+'.png')}))
  };
  const heads=[await shot(1)];
  await delta(true);await kind(1);
  const second=await project(),diff=await delta();
  const plainCard=await file('save-card'),originalCard=await file('save-original');
  heads.push(await shot(2));
  assert.equal(second.sv.face.headId,1);
  assert.equal(await selected(),'1');
  assert.notEqual(head(second).asset,head(initial).asset);
  for(const key of ['expressions','values','bindings'])assert.deepEqual(second[key],initial[key],key);
  assert.ok(diff>500,'head pixels did not change');
  await click('#undo');assert.equal(await delta(),0,'head reset');
  assert.equal(await selected(),'0');
  await click('#redo');assert.deepEqual(await project(),second);
  for(const card of [originalCard,plainCard]){
   await kind(0);await load(card);
   const restored=await project();
   assert.equal(await selected(),'1');
   assert.equal(restored.sv.face.headId,1);assert.equal(restored.headVariant,undefined);
   assert.equal(head(restored).asset,head(second).asset);
   for(const [key,v] of Object.entries(second.values))if(/^face\d+$/.test(key))
    assert.ok(Math.abs(restored.values[key]-v)<1e-6,key)
  }
  await kind(0);assert.deepEqual((await project()).values,initial.values);
  const check=await p.evaluate(async()=>{
   const c=await charaAuto.createCharacter('0000');
   try{
    const original=c.getSurfaceLandmarks().points,{card,profile,values}=c.getState();
    await c.setHead(1);await c.update();
    const before=JSON.stringify(c.getState());
    const rejected=await c.setHead(2).then(()=>'',error=>error.message);
    await c.update();
    const unchanged=JSON.stringify(c.getState())===before;
    await c.setHead(1);await c.update();
    await c.setCoordinate(1);await c.update();
    const kept=c.getState().sv.face.headId;
    await c.setHead(0);await c.update();
    return {card,profile,values,original,rejected,unchanged,kept,restored:c.getSurfaceLandmarks().points}
   }finally{c.dispose()}
  });
  assert.equal(check.card,initial.card);assert.equal(check.profile,initial.profile);
  assert.deepEqual(check.values,initial.values);
  assert.match(check.rejected,/头型/);assert.ok(check.unchanged,'invalid head changed the character');
  assert.equal(check.kept,1);
  for(const key of ['eyeInnerLeft','eyeInnerRight','noseTip','mouth','chin'])
   assert.ok(check.original[key].every((v,i)=>Math.abs(check.restored[key][i]-v)<1e-6),key);
  console.log('PASS only heads 01 and 02, native and SVChara round trip, invalid head rejected');
  if(process.argv.includes('--heads-only'))return;
  await edit('value:face0',.71);await kind(1);
  await group('化妆');await edit('sv:face:eyeshadowColor:both','#936572');
  await group('脸部轮廓');await kind(0);await kind(1);
  const custom=await project();assert.equal(custom.values.face0,.71);
  console.log('PASS two head meshes, undo, live makeup reprojection',diff);
  await tab('body');await group('全身');
  const groupNames=()=>p.locator('#maker-content [data-maker-group]').evaluateAll(nodes=>nodes.map(n=>n.dataset.makerGroup));
  const dressed=['全身','快速操作','上半身','下半身','身体化妆','变形'];
  assert.deepEqual(await groupNames(),dressed);
  await group('变形');
  assert.equal(await p.locator('#maker-content [data-edit^="value:body"]').count(),40);
  const exportMesh=async()=>{
   const bytes=await file('save-model');
   const {issues}=await deps('gltf-validator').validateBytes(bytes,{maxIssues:8});
   assert.equal(issues.numErrors+issues.numWarnings,0,JSON.stringify(issues.messages));
   const gltf=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)));
   const layout=gltf.meshes.map(m=>[m.name,m.primitives.map(p=>[gltf.accessors[p.attributes.POSITION].count,gltf.accessors[p.indices].count,p.targets?.length??0])]);
   assert.ok(layout.some(([,ps])=>ps.some(([n])=>n===3264)),'second head missing from GLB');
   return layout
  };
  const layout=await exportMesh();
  await group('全身');await delta(true,'clothed');
  await click('[data-isolate]');
  assert.deepEqual(await groupNames(),[...dressed,'乳头','阴毛','肉感']);
  const isolated=await delta(false,'clothed');
  assert.ok(isolated>2000,'outfit stayed visible');
  assert.deepEqual(await project(),custom,'temporary view modified the project');
  assert.deepEqual(await exportMesh(),layout,'temporary view changed the exported meshes');
  const body={};
  for(const [field,label,ids,base] of [['nipId','乳头',7,6],['underhairId','阴毛',14,12]]){
   // Each subpanel explicitly focuses the full body. Compare at that camera.
   assert.equal(custom.sv.body[field],base);
   await group(label);await delta(true);
   const grid='[data-style-grid="'+field+'"]';
   assert.equal(await p.locator(grid+' button').count(),ids);
   await p.locator(grid+' img').evaluateAll(nodes=>Promise.all(nodes.map(n=>n.decode())));
   const pick=id=>click(grid+' [data-choice="'+id+'"]');
   const values=[];
   for(let i=0;i<ids;i++){
    if(i===base)continue;
    await pick(i);
    assert.equal(await p.getAttribute(grid+' [aria-pressed=true]','data-style-id'),String(i));
    values.push(await delta())
   }
   console.log(field,values);
   assert.ok(values.every(v=>v>0),'no local texture change · '+field);
   await pick(base);
   // Match the reference camera and settled pedestal pass after a material change.
   assert.equal(await p.getAttribute(grid+' [aria-pressed=true]','data-style-id'),String(base));
   await group(label);
   assert.equal(await delta(),0,'local texture failed to reset');
   const color=field==='nipId'?'nipColor':'underhairColor';
   await edit('sv:body:'+color,'#664433');
   const tint=await delta();assert.ok(tint>0,'no tint change · '+color);
   await edit('sv:body:'+color,custom.sv.body[color]);await group(label);assert.equal(await delta(),0);
   body[field]={options:ids,pixelChanges:values,tint,reset:true}
  }
  await click('[data-isolate]');
  assert.deepEqual(await groupNames(),dressed);
  assert.equal(await p.getAttribute('[data-maker-group][aria-pressed=true]','data-maker-group'),'全身');
  assert.equal(await p.locator('[data-style-grid]').count(),0);
  await group('全身');
  // Subpixel edge coverage can vary after rebuilding GPU buffers for GLB export.
  // Compare against the original dressed pixels, not just a count of changes.
  const restoreDiff=await delta(false,'clothed');
  console.log('restored outfit pixel differences',restoreDiff);
  assert.ok(restoreDiff<=4,'outfit not restored');
  await click('[data-isolate]');await group('乳头');await tab('face');await tab('body');
  assert.equal(await p.getAttribute('[data-isolate]','aria-pressed'),'false');
  assert.deepEqual(await groupNames(),dressed);
  await click('[data-isolate]');
  await group('阴毛');await click('[data-style-grid=underhairId] [data-choice="3"]');
  await group('乳头');await click('[data-style-grid=nipId] [data-choice="5"]');
  await click('[data-isolate]');
  const expected=await project();
  const native=await file('save-card'),sv=await file('save-original');
  for(const card of [native,sv]){
   await tab('face');await group('脸部轮廓');await kind(0);await load(card);
   const d=await project();assert.equal(head(d).asset,head(second).asset);
   assert.equal(d.sv.face.headId,1);assert.equal(d.sv.body.underhairId,3);assert.equal(d.sv.body.nipId,5);
   assert.equal(d.sv.face.eyeshadowColor,expected.sv.face.eyeshadowColor);
   assert.ok(Math.abs(d.values.face0-.71)<1e-5);
   assert.equal(d.sv.coordinate,0)
  }
  const api=await p.evaluate(async()=>{
   const c=await charaAuto.createCharacter('0000');
   try{
    const id=()=>c.getState().parts.find(p=>p.slot==='head').asset;
    const orig=id();await c.setHead(1);await c.update();const second=id();
    c.setParameter('face0',.76);await c.update();
    await c.setCoordinate(2);await c.update();const stable=id()===second;
    const {sv}=c.getState();c.reset();await c.update();
    return stable&&sv.face.headId===1&&second!==orig&&orig===id()
   }finally{c.dispose()}
  });
  assert.ok(api);assert.deepEqual(errors,[]);
  await p.close();
  const fresh=await browser.newPage({viewport:{width:1480,height:960}});
  fresh.on('dialog',d=>d.accept());
  fresh.on('pageerror',e=>errors.push(e.message));
  await fresh.goto((await preview.url(browser)));
  await fresh.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.querySelector('#app').inert);
  await fresh.click('#header [data-act=import]');
  const [picker]=await Promise.all([fresh.waitForEvent('filechooser'),fresh.click('#popover [data-act=card]')]);
  await picker.setFiles({name:'kind2.chara.png',mimeType:'image/png',buffer:plainCard});
  await fresh.waitForFunction(()=>!document.querySelector('#app').inert);
  assert.equal(await fresh.locator('#notice.bad:visible').count(),0,await fresh.textContent('#notice'));
  await fresh.waitForSelector('[data-act=head-kind][data-ref="1"][aria-pressed=true]');
  assert.deepEqual(errors,[]);
  assert.equal(webpage,preview.fingerprint());
  fs.writeFileSync(path.join(out,'maker-presets.json'),JSON.stringify({webpage,heads,diff,isolated,restoreDiff,body,api,sv:true,native:true,freshHead:true,exportMeshes:layout.length,errors},null,2)+'\n');
  console.log('PASS temporary view, local textures, two card formats and head API')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
