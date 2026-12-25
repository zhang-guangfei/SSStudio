const deps=require('../Shared/deps.cjs');
const outputs=require('../../Packaging/paths.cjs');
// Run after building the uploaded foundation. Both libraries are disposable.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawn,execFileSync}=require('node:child_process'),{once}=require('node:events');
const {pathToFileURL}=require('node:url');
const {createHash}=require('node:crypto');
const {chromium}=deps('playwright');
const {PNG}=deps('pngjs');
const {unzipSync}=deps('three/addons/libs/fflate.module.js');
const {defaultSV}=require('../../SSS/Core/IO/Cards/cards.mjs');
const {parseProject,serializeProject,references}=require('../../SSS/Core/Shared/document.mjs');
const root=path.resolve(__dirname,'../..'),entry=outputs.web;
const out=path.join(root,'Tests/Reports/sss/0000');
// assembly.json is the unchanged runtime bundle, whose original card selects
// office wear. Derive the expected startup independently from the 00 catalog.
function expectedStartup(){
 const raw=parseProject(fs.readFileSync(path.join(out,'assembly.json'),'utf8'));
 assert.equal(raw.sv.coordinate,1);
 const {optionId}=require('../../SSS/DefaultData/Character/0000/runtime.json');
 const {catalog}=JSON.parse(fs.readFileSync(path.join(root,'SSS/abdata/standard/presets',optionId+'.json')));
 raw.sv=defaultSV({svCard:require('../../SSS/Tools/Builtin/sv-card.cjs')()},0);
 assert.equal(raw.sv.face.cheekId,3);
 raw.sv.face.cheekId=1;
 for(const slot of ['top','bottom','shoes','innerTop','innerBottom','socks']){
  const field=raw.sv.slots[slot],recipe=catalog.find(r=>r.slot===slot&&r.selection===field.id);
  assert.ok(recipe,'Unregistered casual garment '+slot);
  assert.deepEqual(recipe.p.materials[0].tints,[field.color,field.color2,field.color3]);
  const i=raw.parts.findIndex(p=>p.slot===slot);
  assert.ok(i>=0,'Missing garment slot '+slot);
  raw.parts[i]=recipe.p
 }
 const {svsNeutral}=require('../../SSS/Core/Renderer/Lighting/light.mjs');
 Object.assign(raw.light,svsNeutral,{background:'google',azimuth:11.85977871476356,elevation:25.161963244091197,
  shadowMode:'sharp',softness:.01,threshold:-.04,stylize:.84});
 return JSON.parse(serializeProject(raw))
}
const initialDoc=expectedStartup();
function assertStartup(doc){
 // Browser PNG encoders can legitimately assign different digests to the
 // freshly baked casual makeup. It must differ from the source card's map.
 const expected=structuredClone(initialDoc);
 const skin=d=>d.parts.find(p=>p.slot==='head').materials[0];
 assert.match(skin(doc).map,/^[a-f0-9]{64}\.png$/);
 assert.notEqual(skin(doc).map,skin(expected).map);
 skin(expected).map=skin(doc).map;
 // Regenerate the sorted resources list after the dynamic diffuse digest.
 expected.resources=references(expected);
 assert.deepEqual(doc,expected)
}
const initial=initialDoc.values;
const rangeValue=k=>String(Math.round(initial[k]*1000)/1000);
const desktop={width:1600,height:1000},phone={width:390,height:844};
const sha=data=>createHash('sha256').update(data).digest('hex');
const errors=[],screenshots={};
const windowsZip=outputs.personalZip;
let packaged=null;
let server;

async function serve(dir){
 // No existing catalog, registered files, user saves or default overrides.
 const app=outputs.windows;
 const manifest=JSON.parse(fs.readFileSync(path.join(app,'assets/manifest.json')));
 const zip=fs.existsSync(windowsZip)?fs.readFileSync(windowsZip):null;
 const archive=zip&&unzipSync(zip);
 if(archive)packaged=sha(zip);
 const copy=name=>{
  const dest=path.join(dir,name);
  fs.mkdirSync(path.dirname(dest),{recursive:true});
  if(archive){
   const bytes=archive['SSS/'+name];
   assert.ok(bytes&&sha(bytes)===sha(fs.readFileSync(path.join(app,name))),'Run release:personal to update '+name);
   fs.writeFileSync(dest,bytes,{flag:'wx'})
  }else fs.copyFileSync(path.join(app,name),dest,fs.constants.COPYFILE_EXCL)
 };
 copy('charaAuto.exe');copy('assets/manifest.json');
 for(const name of ['app/index.html','app/charaAuto.js','app/charaAuto.css','assets/THIRD_PARTY.txt']){
  copy(name);
  const data=fs.readFileSync(path.join(dir,name));
  assert.equal(sha(data),manifest.files.find(x=>x.path===name).sha256,name);
  if(name==='app/charaAuto.js')assert.ok(fs.readFileSync(entry).includes(data),'Local and standalone scripts differ')
 }
 server=spawn(path.join(dir,'charaAuto.exe'),['--headless','--port','0'],{cwd:dir,windowsHide:true});
 server.stderr.on('data',d=>process.stderr.write(d));
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('Local launcher timed out')),20000);
  const fail=e=>{clearTimeout(timer);reject(e)};
  server.once('error',fail);
  server.once('exit',code=>fail(Error('Local launcher exited '+code)));
  let response='';
  server.stdout.on('data',bytes=>{
   response+=bytes;
   const match=response.match(/READY (http:\/\/127\.0\.0\.1:\d+\/)/);
   if(match){clearTimeout(timer);resolve(match[1])}
  })
 })
}

async function idle(page){
 await page.waitForFunction(()=>document.body.dataset.ready&&!document.querySelector('#app').inert);
 assert.equal(await page.getAttribute('body','data-ready'),'yes',await page.locator('#modal').textContent());
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
}
async function click(page,selector){await page.click(selector);await idle(page)}
async function shading(page,style){
 await page.selectOption('#maker-shading',style);await idle(page);
 assert.equal(await page.inputValue('#maker-shading'),style)
}
async function download(page,action){
 const pending=page.waitForEvent('download');
 await click(page,'[data-act='+action+']');
 const file=await pending;
 assert.equal(await file.failure(),null);
 return JSON.parse(fs.readFileSync(await file.path(),'utf8'))
}
async function shoot(page,name){
 await page.locator('#notice').waitFor({state:'hidden'});
 await page.mouse.move(1,1);
 const image=await page.screenshot({animations:'disabled'});
 screenshots[name]=sha(image);
 fs.writeFileSync(path.join(out,name),image)
}
async function maker(page){
 await idle(page);
 const notice=await page.locator('#notice').textContent();
 assert.ok(['','#maker'].includes(new URL(page.url()).hash),notice||'Maker did not open');
 assert.ok(await page.locator('#app.maker').isVisible());
 assert.equal(await page.locator('#study,#maker-study,[data-act="study"]').count(),0);
 assert.equal(await page.locator('#pv-open').getAttribute('aria-label'),'预览设置');
 assert.ok(await page.locator('#settings-open').isVisible());
 assert.equal(await page.locator('#maker-leave,[data-act=maker-close],[data-maker-tab=layers]').count(),0);
 assert.ok(await page.locator('#statistics').isHidden());
 assert.equal(await page.locator('#stage canvas').count(),1);
 assert.deepEqual(await page.locator('#maker-shading option').evaluateAll(rows=>rows.map(o=>o.value)),['svs','mtoon']);
 assert.equal(await page.inputValue('#maker-shading'),'svs');
 assert.ok(await page.locator('#maker-missing').isHidden(),notice||'No visible model')
}
const tab=(page,key)=>click(page,'#maker-dock [data-maker-tab='+key+']');
const camera=(page,key)=>click(page,'#maker-controls [data-camera='+key+']');
async function debugTools(page){
 if(await page.locator('#maker-debug-back').isVisible())return;
 await click(page,'#settings-open');
 await click(page,'#popover [data-act=debug-tools]')
}
async function verifyFrame(page,save,style='svs'){
 await debugTools(page);
 await click(page,'[data-act=validate-scene]');
 const scene=await download(page,'save-validation');
 if(save){
  const src=await page.locator('#validation-frame canvas').evaluate(c=>c.toDataURL());
  const bytes=Buffer.from(src.split(',')[1],'base64');
  fs.writeFileSync(path.join(out,save),bytes);screenshots[save]=sha(bytes)
 }
 await page.keyboard.press('Escape');await idle(page);
 assert.equal(scene.format,'charaAuto.SceneValidation');
 assert.equal(scene.target,'0000');
 assert.equal(scene.isDefault,style==='svs');
 assert.equal(scene.foundation.ready,true);
 assert.equal(scene.foundation.values,97);
 assert.equal(scene.light.fov,23);
 assert.equal(scene.light.style,style);
 if(style==='svs')assert.deepEqual(scene.light,initialDoc.light);
 assert.equal(scene.foundation.linked,97);
 assert.deepEqual(scene.warnings,[]);
 assert.deepEqual(scene.materials.issues,[]);
 assert.equal(scene.face.responding,53);
 assert.equal(scene.face.resetError,0);
 assert.equal(scene.body.responding,44);
 assert.equal(scene.body.resetError,0);
 for(const slot of ['base','head','front','back','top','bottom','shoes','socks']){
  const asset=initialDoc.parts.find(p=>p.slot===slot).asset;
  assert.ok(scene.parts.some(p=>p.slot===slot&&p.id===asset&&p.visible),'Missing visible '+slot);
  const flag=style==='svs'?'svsBase':'mtoon';
  assert.ok(scene.materials.items.some(p=>p.slot===slot&&p[flag]),'Missing '+flag+' material on '+slot)
 }
 const {webgl,width,height,triangles,pixels,calls,svs}=scene.render;
 assert.match(webgl,/WebGL 2/);
 if(style==='svs'){
  // The last SVS draw is a full-screen opaque composite including the backdrop.
  assert.equal(svs.layers,12);assert.ok(svs.hair>0&&svs.top&&svs.garments.length>=4);
  assert.deepEqual(svs.dimensions,[width,height]);assert.equal(pixels,width*height)
 }else{
  assert.ok(triangles>10000&&calls>=3,'Expected a complete 3D scene');
  assert.ok(pixels>width*height*.01&&pixels<width*height,'Unexpected canvas coverage: '+pixels)
 }
 await tab(page,'face');
 return scene
}
function checkSheet(bytes){
 const {data,width,height}=PNG.sync.read(bytes);
 assert.equal(width,3072);assert.equal(height,1664);
 // Compare the three views without captions. Sample against the left
 // margin at the same height so the background gradient cannot pass alone.
 const views=new Set();
 for(let i=0;i<3;i++){
  const samples=[];
  let changed=0;
  for(let y=0;y<1536;y+=8){
   const start=4*(y*width+i*1024);
   for(let x=0;x<1024;x+=8){
    const offset=start+4*x;
    const value=data[offset]+data[offset+1]+data[offset+2];
    samples.push(value);
    if(Math.abs(value-data[start]-data[start+1]-data[start+2])>60)changed++
   }
  }
  assert.ok(changed>samples.length*.01,'Empty preview panel '+i);
  views.add(sha(new Uint16Array(samples)))
 }
 assert.equal(views.size,3,'Expected distinct front, side and back views')
}
async function checkExports(page,stats,save){
 const report={};
 await click(page,'[data-act=export]');
 await click(page,'#popover [data-act=showcase]');
 const pendingSheet=page.waitForEvent('download');
 await click(page,'[data-act=save-sheet]');
 const sheet=fs.readFileSync(await (await pendingSheet).path());
 checkSheet(sheet);
 if(save){
  fs.writeFileSync(path.join(out,'preview.png'),sheet);
  fs.writeFileSync(path.join(out,'svs-views.png'),sheet);screenshots['svs-views.png']=sha(sheet)
 }
 await page.keyboard.press('Escape');await idle(page);
 for(const [suffix,selector] of [['glb','[data-act=save-model][data-ref=glb]'],['obj','[data-act=save-model][data-ref=obj]'],
   ['chara.png','[data-act=save-card]'],['sss.zip','[data-act=save-pack]']]){
  await click(page,'[data-act=export]');
  const pending=page.waitForEvent('download');
  await click(page,'#popover '+selector);
  const file=await pending;
  assert.equal(await file.failure(),null);
  const bytes=fs.readFileSync(await file.path());
  const row=report[suffix]={bytes:bytes.length,sha256:sha(bytes)};
  if(suffix==='glb'){
   const {issues}=await deps('gltf-validator').validateBytes(bytes,{maxIssues:1000});
   row.errors=issues.numErrors;row.warnings=issues.numWarnings;
   assert.equal(row.errors,0,JSON.stringify(issues.messages.filter(m=>!m.severity).slice(0,5)));
   const doc=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)));
   row.meshes=doc.meshes.length;row.skins=doc.skins.length;row.images=doc.images.length;
   assert.equal(row.meshes,stats.meshes);assert.ok(row.skins&&row.images);
   for(const name of ['o_cf_top_tshirt00_a_out','o_cf_bot_denim00','o_cm_socks_00','o_shoes_01']){
    const node=doc.nodes.find(n=>n.name===name&&n.mesh!=null);
    assert.ok(node&&doc.skins[node.skin]?.joints.length,'Missing skinned '+name);
    for(const p of doc.meshes[node.mesh].primitives)
     assert.ok(doc.materials[p.material].pbrMetallicRoughness.baseColorTexture,'Missing texture on '+name)
   }
  }else if(suffix==='obj'){
   row.triangles=bytes.toString().split('\nf ').length-1;
   assert.equal(row.triangles,stats.triangles);
  }else if(suffix==='chara.png'){
   const doc=await require('../../SSS/Core/IO/Cards/cards.mjs').readCard(new File([bytes],'0000.chara.png'));
   assert.equal(doc.parts.length,10);
   assert.equal(doc.light.style,'svs');
   assert.deepEqual(doc.light,initialDoc.light);
   assert.deepEqual(doc.sv,initialDoc.sv);
   assert.deepEqual(doc.parts.map(p=>p.slot),['base','head','front','back','top','bottom','shoes','innerTop','innerBottom','socks']);
   assert.deepEqual({...doc.values},initial);
   assert.equal(doc.values['body.pose'],1);
   assert.equal(doc.expression.id,'smile')
  }else if(suffix==='sss.zip'){
   const pack=unzipSync(bytes,{filter:e=>e.name==='assembly.json'||e.name==='card.png'});
   const assembly=new TextDecoder().decode(pack['assembly.json']);
   assertStartup(JSON.parse(assembly));
   const card=await require('../../SSS/Core/IO/Cards/cards.mjs').readCard(new File([pack['card.png']],'card.png'));
   assert.deepEqual(card,parseProject(assembly))
  }
  if(!save)continue;
  const target=path.join(out,'charaAuto-0000.'+suffix);
  fs.writeFileSync(target,bytes);
  if(suffix==='glb'&&process.env.SSS_BLENDER){
   const log=execFileSync(process.env.SSS_BLENDER,['--background','--factory-startup','--disable-autoexec','--python-exit-code','1',
     '--python',path.join(__dirname,'../Blender/uploaded-blender.py'),'--',target],{windowsHide:true,timeout:90000,encoding:'utf8'});
   const data=JSON.parse(log.split(/\r?\n/).find(s=>s.startsWith('CHECK ')).slice(6));
   for(const k of ['meshes','morphs','triangles'])assert.equal(data[k],stats[k]);
   assert.equal(data.images,row.images);
   row.blender=data
  }
 }
 return report
}
async function exercise(page){
 const imageHash=async()=>{
  // Exclude camera labels, controls, notices and hover effects from pixel comparisons.
  await page.locator('#notice').waitFor({state:'hidden'});
  const {x,y,width:w,height:h}=await page.locator('#stage canvas').boundingBox();
  await page.mouse.move(1,1);
  // WebGL presentation can lag the DOM change. Compare only settled frames,
  // still requiring exact pixel equality when a control is restored.
  const clip={x:x+.24*w,y:y+.2*h,width:.52*w,height:.60*h};
  let previous;
  for(let i=0;i<8;i++){
   const current=sha(await page.screenshot({clip,animations:'disabled'}));
   if(current===previous)return current;
   previous=current
  }
  assert.fail('Static preview did not stabilize')
 };
 const range=k=>page.locator('#maker-content [data-edit="value:'+k+'"]');
 const set=async(k,value)=>{await range(k).fill(String(value));await idle(page)};
 const cameraState=async()=>{
  const info=await page.textContent('#maker-camera-info');
  const [h,v,d,x,y,z]=info.match(/-?\d+(?:\.\d+)?/g).map(Number);
  return {h,v,d,x,y,z}
 };
 await camera(page,'head');
 await tab(page,'hair');
 const styled=await imageHash();
 const project=async()=>{
  await click(page,'[data-act=export]');
  return download(page,'save-project')
 };
 const original=await project();
 assertStartup(original);
 for(const [area,slot] of [['hair','front'],['clothes','top']]){
  await tab(page,area);
  await click(page,'#maker-content [data-act=remove][data-ref='+slot+']');
  assert.ok(!(await project()).parts.some(p=>p.slot===slot));
  await click(page,'#maker-content [data-slot-library='+slot+']');
  const asset=original.parts.find(p=>p.slot===slot).asset;
  const pick='#asset-rows [data-act=use][data-ref="'+asset+'"]';
  assert.equal(await page.locator(pick).count(),1);
  await click(page,pick);
  assert.deepEqual(await project(),original,slot+' lost assembly information');
  await click(page,'#undo');
  assert.ok(!(await project()).parts.some(p=>p.slot===slot));
  await click(page,'#redo');
  assert.deepEqual(await project(),original)
 }
 await tab(page,'hair');await camera(page,'head');
 await click(page,'[data-act=export]');
 const shape=await download(page,'save-shape');
 assert.equal(shape.format,'SSStudio.Shape');assert.equal(shape.mode,'all');
 assert.equal(Object.keys(shape.values).length,97);
 assert.ok(!('body.pose' in shape.values));
 for(const [k,v] of Object.entries(shape.values))assert.equal(v,initial[k]);
 fs.writeFileSync(path.join(out,'0000.shape.json'),JSON.stringify(shape,null,2)+'\n');
 const patch={format:shape.format,version:1,mode:'changes',values:{face0:.81,body0:.42}};
 await click(page,'[data-act=import]');
 const choose=page.waitForEvent('filechooser');
 await page.click('#popover [data-act=card]');
 await (await choose).setFiles({name:'adjust.shape.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(patch))});
 await idle(page);
 assert.deepEqual(await project(),{...original,values:{...original.values,...patch.values}});
 await click(page,'[data-act=maker-reset]');
 assert.deepEqual(await project(),original,'Importing a shape must not change the reset profile');
 await page.locator('#notice').waitFor({state:'hidden'});
 assert.equal(await imageHash(),styled,'Preset did not restore the same portrait');
 const appearances=new Set([styled]);
 for(const mode of ['mtoon','svs']){
  await shading(page,mode);
  const result=await imageHash();
  if(mode==='svs')assert.equal(result,styled,'SVS restore drift');
  appearances.add(result)
 }
 assert.equal(appearances.size,2,'Expected distinct SVS and MToon views');
 await shoot(page,'hairstyle.png');
 for(const slot of ['front','back']){
  const toggle='#maker-content [data-act=visible][data-ref='+slot+']';
  await click(page,toggle);
  assert.notEqual(await imageHash(),styled,slot+' did not affect rendered hair');
  await click(page,toggle);
  assert.equal(await imageHash(),styled,slot+' changed after visibility toggle')
 }
 await tab(page,'face');
 await click(page,'#maker-content [data-maker-group="眼睑"]');
 assert.equal(await page.locator('#maker-content input[type=range]:enabled').count(),6);
 const open=await imageHash();
 const box=page.locator('#maker-content .maker-param:has([data-edit="value:face25"]) [data-maker-number]');
 await box.fill('20.5');await box.press('Enter');await idle(page);
 assert.equal(await range('face25').inputValue(),'0.205');
 assert.notEqual(await imageHash(),open);
 await click(page,'#undo');assert.equal(await box.inputValue(),String(Math.round(initial.face25*1000)/10));
 await click(page,'#redo');assert.equal(await box.inputValue(),'20.5');
 await box.fill('61');await box.press('Escape');await idle(page);
 assert.equal(await box.inputValue(),'20.5');
 await set('face28',.78);await shoot(page,'eyelids.png');
 await click(page,'#undo');await click(page,'#undo');
 assert.equal(await range('face25').inputValue(),rangeValue('face25'));
 assert.equal(await range('face28').inputValue(),rangeValue('face28'));
 assert.equal(await imageHash(),open,'Eyelid reset drift');
 await tab(page,'body');
 for(const key of ['bust','head','front']){
  await camera(page,key);
  const base=await cameraState();
  await set('body0',1);
  const tall=await cameraState();
  if(key==='front')assert.deepEqual(tall,base);
  else{
   // The actual height controller scales 0.84–1.0, the portrait tracks the neck socket.
   const rule=initialDoc.bindings.find(b=>b.key==='body0'&&b.axis==='y');
   const factor=require('../../SSS/Core/Shared/document.mjs').lerpRule(rule,initial.body0);
   const expected=1.30*(1/factor-1);
   assert.ok(Math.abs(tall.y-base.y-expected)<.015,'Unexpected '+key+' shift '+(tall.y-base.y));
   assert.equal(tall.d,base.d);
   assert.equal(tall.h,base.h);assert.equal(tall.v,base.v)
  }
  await click(page,'#undo');assert.deepEqual(await cameraState(),base);
  assert.equal(await range('body0').inputValue(),rangeValue('body0'))
 }
 await camera(page,'head');
 const small=await imageHash();
 await set('body1',1);assert.notEqual(await imageHash(),small);
 await click(page,'#undo');await tab(page,'face');
 const start=await imageHash();
 await click(page,'#maker-content [data-maker-group="表情"]');
 const selector=page.locator('#maker-content select[data-edit="expression:id"]');
 assert.equal(await selector.locator('option').count(),6);
 await selector.selectOption('wink');
 await page.locator('#maker-content [data-edit="expression:weight"]').fill('1');await idle(page);
 assert.notEqual(await imageHash(),start);
 await shoot(page,'wink.png');
 await tab(page,'body');
 await camera(page,'front');
 const pose=page.locator('#maker-content [data-edit="value:body.pose"]');
 const relaxed=await imageHash();
 await pose.fill('0');await idle(page);
 assert.notEqual(await imageHash(),relaxed);
 await tab(page,'face');
 await camera(page,'head');
 await click(page,'#maker-content [data-maker-group="脸部轮廓"]');
 const before=await imageHash();
 await page.locator('#maker-content [data-edit="value:face0"]').fill('1');await idle(page);
 assert.notEqual(await imageHash(),before);
 // Reopen the transferred assembly via the real importer and verify both
 // morph and pose controls, without saving to the user's catalog.
 for(const [suffix,action] of [['sss.zip','open-pack'],['chara.png','card']]){
  await shading(page,'mtoon');
  await click(page,'[data-act=import]');
  const choose=page.waitForEvent('filechooser');
  await page.click('#popover [data-act='+action+']');
  await (await choose).setFiles(path.join(out,'charaAuto-0000.'+suffix));
  await idle(page);
  assert.equal(await page.inputValue('#maker-shading'),'svs');
  const imported=await project();
  assert.deepEqual(imported.light,original.light);
  assert.deepEqual(imported.sv,original.sv);
  assert.equal(await range('face0').inputValue(),rangeValue('face0'));
  await click(page,'#maker-content [data-maker-group="表情"]');
  assert.equal(await selector.inputValue(),'smile');
  await tab(page,'body');
  assert.equal(await pose.inputValue(),'1');
  await pose.fill('0.5');await idle(page);
  await tab(page,'face');await click(page,'#maker-content [data-maker-group="脸部轮廓"]')
 }
 return {reinstall:['front','top'],shapeReset:true,shadingModes:appearances.size,hairVisibility:true,eyelids:true,decimalInput:true,portraitTracking:true,heightUndo:true,headSize:true,
  wink:true,pose:true,face0:true,transfer:true,card:true}
}
async function check(browser,address,platform){
 const offline=address.startsWith('file:');
 const context=await browser.newContext({offline,viewport:desktop,reducedMotion:'reduce',acceptDownloads:true});
 await context.route('**/*',route=>{
  const url=route.request().url();
  if(/^https?:/.test(url)&&(offline||!url.startsWith(address))){
   errors.push('Unexpected external request: '+url);return route.abort()
  }
  return route.continue()
 });
 const page=await context.newPage();
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,400))});
 page.on('dialog',d=>d.accept());
 page.setDefaultTimeout(45000);
 await page.goto(address);
 await maker(page);
 const name=await page.textContent('#title');
 await debugTools(page);
 const review=await download(page,'maker-report');
 assert.equal(review.format,'charaAuto.FoundationReview');
 if(offline)fs.writeFileSync(path.join(out,'foundation.json'),JSON.stringify(review,null,2)+'\n');
 const {L0,L2,L3}=review.layers;
 assert.ok(L0.head&&L0.body&&L3.ready&&L3.visible);
 assert.equal(L2.values,97);
 assert.equal(L3.style,'svs');
 assert.ok(L3.stats.vertices>16000&&L3.stats.bones>0&&L3.stats.morphs>0);
 const scene=await verifyFrame(page,offline?'svs-full.png':null);
 const initial=await page.textContent('#maker-camera-info');
 // Capture the actual startup, including its selected camera.
 const {world,projection}=scene.render.camera;
 const upper=world[13]>1.1&&world[13]-(Math.abs(world[14])+.16)/projection[5]>.88;
 if(offline){
  assert.ok(!upper&&await page.locator('[data-camera=front][aria-pressed=true]').count());
  await shoot(page,'desktop.png')
 }
 const exports=await checkExports(page,L3.stats,offline),views={};
 for(const key of ['front','right','angle','head']){
  await camera(page,key);
  if(offline&&key==='front')await shoot(page,'front.png');
  views[key]=await page.textContent('#maker-camera-info')
 }
 assert.equal(new Set(Object.values(views)).size,4,'Camera selection did not change the view');
 const head=await verifyFrame(page,offline?'svs-face.png':null);
 assert.notDeepEqual(head.render.camera.world.slice(12,15),[0,0,0]);
 await shading(page,'mtoon');
 const comparison=await verifyFrame(page,offline?'mtoon-face.png':null,'mtoon');
 for(const key of ['world','projection']){
  assert.ok(head.render.camera[key].every((v,i)=>Math.abs(v-comparison.render.camera[key][i])<1e-8),'MToon camera changed')
 }
 const mtoon={light:comparison.light,render:comparison.render};
 await click(page,'#undo');
 assert.equal(await page.inputValue('#maker-shading'),'svs');
 if(offline){
  assert.notEqual(screenshots['svs-face.png'],screenshots['mtoon-face.png']);
  await shoot(page,'head.png');
  await page.setViewportSize(phone);await idle(page);
  if(await page.locator('#maker-dock').isVisible())await click(page,'#maker-panel-hide');
  await camera(page,'head');
  assert.ok(await page.locator('#maker-view').isVisible());
  await shoot(page,'mobile.png');
  await page.setViewportSize(desktop);await idle(page)
 }
 const interaction=offline?await exercise(page):null;
 await page.reload();await maker(page);
 assert.equal(await page.textContent('#title'),name);
 await shading(page,'mtoon');
 await click(page,'#header [data-act=rename]');
 await page.fill('#new-name','QA-0000');
 await click(page,'[data-act=apply-name]');
 assert.equal(await page.textContent('#title'),'QA-0000');
 await click(page,'#header [data-act=new]');
 await maker(page);
 assert.equal(await page.textContent('#title'),name);
 assert.ok(await page.locator('#dirty').isHidden());
 const restored=await verifyFrame(page);
 assert.deepEqual(restored.parts,scene.parts);
 // The advanced tools and the default character dialog share the current document.
 await click(page,'#settings-open');
 await click(page,'#popover [data-act=advanced][data-ref=assets]');
 assert.ok(await page.locator('#maker-shortcut').isVisible());
 await click(page,'#header [data-act=import]');
 await click(page,'#popover [data-act=default-settings]');
 assert.equal(await page.locator('#modal [data-act=study]').count(),0);
 await click(page,'#modal [data-act=maker-open]');
 await maker(page);
 assert.equal(await page.textContent('#title'),name);
 if(!offline){
  const catalog=await (await page.request.get(address+'api/catalog')).json();
  assert.equal(catalog.versions.length,0);
  for(const part of scene.parts)assert.ok(catalog.assets.some(a=>a.id===part.id));
  await click(page,'#pv-open');await click(page,'[data-pv-tab=display]');
  const svs=await page.textContent('[data-svs-info]');
  assert.match(svs,/实际 .*12 层.*SVS 上衣、下装、袜子、鞋/);
  await click(page,'[data-pv-tab=light]');
  assert.equal(await page.locator('[data-act=svs-calibrate]').count(),0);
  const azimuth=page.locator('#pv-panel [data-edit="light:azimuth"]');
  assert.ok(Math.abs(Number(await azimuth.inputValue())-initialDoc.light.azimuth)<1e-8);
  await azimuth.fill('-45');await idle(page);
  assert.equal(Number(await azimuth.inputValue()),-45);
  await click(page,'#pv-panel [data-act=reset-light]');
  assert.ok(Math.abs(Number(await azimuth.inputValue())-initialDoc.light.azimuth)<1e-8);
  await page.keyboard.press('Escape');await idle(page);
  await shoot(page,'windows-svs.png');
  console.log('PASS Windows SVS',svs)
 }
 await context.close();
 console.log('PASS '+platform,name,L3.stats,scene.parts.map(p=>p.slot),scene.render.svs.layers+' SVS layers');
 return {name,review,scene,initial,views,exports,interaction,headFrame:head.render,mtoon,reload:true,newRestored:true,
  desktopCapture:offline?'startup':null}
}

async function run(){
 fs.mkdirSync(out,{recursive:true});
 const base=fs.realpathSync(os.tmpdir()),dir=fs.mkdtempSync(path.join(base,'sss-upload-'));
 let browser;
 try{
  browser=await chromium.launch({channel:'chrome',headless:true,
   args:process.env.SSS_GPU==='1'?[]:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
  const offline=await check(browser,pathToFileURL(entry).href,'standalone');
  const local=await check(browser,await serve(dir),'Windows');
  assert.deepEqual(local.scene.parts,offline.scene.parts);
  assert.deepEqual(local.review.layers.L3.stats,offline.review.layers.L3.stats);
  assert.deepEqual(errors,[]);
  const result={verified:true,time:new Date().toISOString(),chrome:browser.version(),webpage:sha(fs.readFileSync(entry)),
   scope:'用户上传的 0 号人物。离线网页与临时 Windows 空库实测。未比对原游戏实机画面。',
   packaged,screenshots,offline,local,errors};
  fs.writeFileSync(path.join(out,'verification.json'),JSON.stringify(result,null,2)+'\n')
 }finally{
  await browser?.close();
  if(server?.pid&&server.exitCode===null&&server.signalCode===null){
   const done=once(server,'exit');server.kill();await done
  }
  const real=fs.realpathSync(dir);
  assert.ok(real===dir&&path.dirname(real)===base&&/^sss-upload-[a-z0-9]{6}$/i.test(path.basename(real)));
  fs.rmSync(real,{recursive:true,maxRetries:4,retryDelay:200})
 }
}
run().catch(e=>{console.error(e,errors);process.exitCode=1});
