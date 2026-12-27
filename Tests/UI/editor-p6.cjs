const deps=require('../Shared/deps.cjs');
const preview=require('../Shared/preview.cjs');
const {chromium}=deps('playwright');
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const {readCard,svForCoordinate}=require('../../SSS/Core/IO/Cards/cards.mjs');
const {posePresets,poseControls,motions}=require('../../SSS/Core/Engine/Motion/motion-data.mjs');
const {svsPoses}=require('../../SSS/Core/Engine/Motion/svs-poses.mjs');
const {facialGroups}=require('../../SSS/Core/Engine/Expression/face-pose.mjs');
const root=path.resolve(__dirname,'../..'),out=path.join(root,'Tests/Reports/sss/0000');
const part=(doc,k)=>doc.parts.find(p=>p.slot===k);
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-5,a+' differs from '+b);
const glbLayout=bytes=>{
 assert.equal(bytes.toString('utf8',0,4),'glTF');
 const obj=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)));
 return obj.meshes.map(m=>[m.name,m.primitives.map(p=>obj.accessors[p.attributes.POSITION].count)])
};
async function run(){
 fs.mkdirSync(out,{recursive:true});
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const page=await browser.newPage({viewport:{width:1500,height:934},acceptDownloads:true});
 const errors=[],result={shots:[],errors};
 page.on('dialog',d=>d.accept());
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(-400))});
 page.setDefaultTimeout(30000);
 const idle=async()=>{
  await page.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.querySelector('#app').inert);
  assert.deepEqual(errors,[]);
  const notice=page.locator('#notice.bad:visible');
  if(await notice.count())throw Error(await notice.innerText())
 };
 const click=async s=>{await page.locator(s).first().click();await idle()};
 const tab=k=>click('[data-maker-tab="'+k+'"]');
 const group=k=>click('#maker-content [data-maker-group="'+k+'"]');
 const camera=k=>click('#maker-controls [data-camera="'+k+'"]');
 const pv=k=>click('#pv-panel [data-pv-tab="'+k+'"]');
 const coordinate=n=>click('#maker-content [data-coordinate="'+n+'"]');
 const selector=(k,scope='#pv-panel')=>scope+' [data-edit="'+k+'"]';
 const set=async(k,v,scope)=>{
  const field=page.locator(selector(k,scope)).first();
  if(typeof v==='boolean')await field.setChecked(v);
  else if(await field.evaluate(el=>el.tagName)==='SELECT')await field.selectOption(String(v));
  else await field.evaluate((el,val)=>{
   el.value=val;
   if(el.type==='range'||el.type==='color')el.dispatchEvent(new Event('input',{bubbles:true}));
   el.dispatchEvent(new Event('change',{bubbles:true}))
  },v);
  await idle()
 };
 const edit=(k,v)=>set(k,v,'#maker-content');
 const dl=async key=>{
  await click('[data-act=export]');
  const [download]=await Promise.all([page.waitForEvent('download'),click('#popover [data-act="'+key+'"]'+(key==='save-model'?'[data-ref=glb]':''))]);
  return fs.readFileSync(await download.path())
 };
 const project=async()=>JSON.parse(await dl('save-project'));
 const gameCard=async()=>readCard(new File([await dl('save-original')],'test.png'));
 const shot=async file=>{
  assert.equal(await page.locator('[data-isolate][aria-pressed=true]').count(),0);
  await page.mouse.move(1,1);await page.waitForTimeout(350);await idle();
  await page.locator('#notice').waitFor({state:'hidden'});
  await page.screenshot({path:path.join(out,file+'.png')});result.shots.push(file+'.png')
 };
 try{
  await page.goto((await preview.url(browser)));
  await idle();
  assert.deepEqual(await page.locator('#maker-nav [data-maker-tab]').evaluateAll(nodes=>nodes.map(n=>n.dataset.makerTab)),
   ['face','body','hair','clothes','items']);
  assert.ok(await page.locator('#statistics').isHidden());
  const initial=await project();
  await preview.showCamera(page);
  await tab('clothes');await camera('front');
  const outfits=[
   {id:0,name:'casual',ids:{top:3,bottom:12,innerTop:8,innerBottom:5,gloves:0,legwear:0,socks:4,shoes:5},slot:'top',color:'#987358'},
   {id:1,name:'job',ids:{top:6,bottom:17,innerTop:8,innerBottom:5,gloves:0,legwear:0,socks:6,shoes:7},slot:'top',color:'#757392'},
   {id:2,name:'swim',ids:{top:0,bottom:0,innerTop:3,innerBottom:2,gloves:0,legwear:0,socks:0,shoes:26},slot:'innerTop',color:'#4f82c3'}
  ];
  const source02=path.join(root,'SSS/abdata/source/configurations/0000/ill_Default_Female__-8049414255271642089.bytes');
  const {sv:source,source:template}=await readCard(new Blob([fs.readFileSync(source02)]));
  assert.equal(source.coordinate,1);assert.equal(initial.sv.coordinate,0);
  for(const [key,val] of Object.entries(outfits[1].ids))assert.equal(source.slots[key].id,val,'original/'+key);
  for(const [key,val] of Object.entries(outfits[0].ids))assert.equal(initial.sv.slots[key].id,val,'initial/'+key);
  const cycle=[outfits[1],outfits[2],outfits[0]];
  for(const {id,name,ids,slot,color} of cycle){
   await coordinate(id);await group(slot);await camera('front');
   const d=await project();assert.equal(d.sv.coordinate,id);
   const expected=svForCoordinate(template,id);
   assert.deepEqual(d.sv.face,expected.face,name+' makeup');
   assert.deepEqual(d.sv.body,expected.body,name+' body');
   for(const [key,val] of Object.entries(ids))assert.equal(d.sv.slots[key].id,val,name+'/'+key);
   for(const k of [slot,id===2?'innerBottom':'bottom'])assert.ok(part(d,k)?.visible,k);
   await shot('outfit-'+name);
   await edit('wear:'+slot+':color',color);
   assert.equal((await project()).sv.slots[slot].color,color);
   console.log('PASS outfit',name)
  }
  const original=await gameCard();
  assert.equal(original.sv.coordinate,0);
  for(const {id,name,ids,slot,color} of cycle){
   const {slots}=svForCoordinate(original.source,id);
   for(const [key,val] of Object.entries(ids))assert.equal(slots[key].id,val,'exported '+name+'/'+key);
   assert.equal(slots[slot].color,color);
   await coordinate(id);
   const selected=await project();
   assert.equal(selected.sv.coordinate,id);
   assert.equal(selected.sv.slots[slot].color,color)
  }
  result.outfits=outfits;result.svOutfitRoundtrip=true;
  console.log('PASS three separate outfit edits in SVChara');
  await click('#header [data-act=new]');
  assert.deepEqual((await project()).sv,initial.sv);
  await tab('body');await click('[data-isolate]');await group('肉感');
  const skin=page.locator('#maker-content [data-act="skin-detail"]');
  const entries=await skin.evaluateAll(list=>list.map(b=>Number(b.dataset.ref)));
  assert.deepEqual(entries,[0,1,2,3,4]);
  const maps=new Set();
  for(const id of entries){
   await click('[data-act="skin-detail"][data-ref="'+id+'"]');
   const doc=await project(),material=part(doc,'base').materials[0];
   assert.equal(doc.sv.body.detailId,id);
   assert.equal(await page.locator('#maker-content input[type=range][data-edit="sv:body:detailPower"]').isDisabled(),id===0);
   maps.add(JSON.stringify([material.map,material.normalMap]))
  }
  assert.equal(maps.size,5);
  await edit('sv:body:detailPower',.63);
  let d=await project();
  const material=doc=>part(doc,'base').materials[0];
  assert.equal(d.sv.body.detailPower,.63);close(material(d).normalScale,.63*.72);
  for(const k of ['drawAddLine','drawBustShadow']){
   const next=!d.sv.body[k];
   await edit('sv:body:'+k,next);
   const changed=await project();assert.equal(changed.sv.body[k],next);
   assert.notEqual(material(changed).map,material(d).map);d=changed
  }
  result.skin={styles:entries,distinctMaterials:maps.size,strength:.63,lines:true,bustShadow:true};
  console.log('PASS five skin detail presets and both shading channels');
  await click('[data-isolate]');
  const layout=glbLayout(await dl('save-model'));
  assert.ok(layout.length>5);await click('[data-isolate]');
  assert.equal(await page.getAttribute('[data-isolate]','aria-pressed'),'true');
  assert.deepEqual(await project(),d);
  assert.deepEqual(glbLayout(await dl('save-model')),layout);
  await tab('clothes');await tab('body');
  assert.equal(await page.getAttribute('[data-isolate]','aria-pressed'),'false');
  assert.deepEqual(await project(),d);
  result.inspection={preservesAssembly:true,preservesGlbMeshes:layout.length,restoresOnTab:true};
  console.log('PASS temporary inspection, GLB mesh layout and automatic restore');
  await tab('items');await group('item0');await click('[data-act=wear][data-ref="item0:0"]');
  const attach=(key,v)=>edit('attachment:item0:'+key,v);
  const parents=await page.locator('#maker-content select[data-edit="attachment:item0:parentKeyType"] option').count();
  assert.equal(parents,56);
  await attach('parentKeyType',40);assert.equal(part(await project(),'item0').anchor,'cf_s_forearm03_L');
  await attach('parentKeyType',13);
  const before=part(await project(),'item0');
  const transforms={positionX:.4,positionY:.1,positionZ:.2,rotationX:2,rotationY:3,rotationZ:1,scaleX:1.05,scaleY:.98,scaleZ:1.02};
  for(const [key,value] of Object.entries(transforms))await attach(key,value);
  const item=await project(),glasses=part(item,'item0'),card=await gameCard();
  assert.equal(glasses.anchor,'cf_s_headlink');assert.deepEqual(glasses.axisScale,[1.05,.98,1.02]);
  close(glasses.position[0]-before.position[0],-.004);
  assert.notDeepEqual(glasses.rotation,before.rotation);
  for(const [key,value] of Object.entries({...transforms,parentKeyType:13})){
   close(item.sv.slots.item0[key],value);close(card.sv.slots.item0[key],value)
  }
  await camera('head');await shot('preview-accessory');
  await page.locator('[data-item-destination]').selectOption('item0:item1');await idle();
  const duplicated=await project();
  assert.deepEqual(duplicated.sv.slots.item1,duplicated.sv.slots.item0);
  await click('[data-act=item-clear]');
  assert.equal((await project()).parts.filter(p=>p.slot.startsWith('item')).length,0);
  await click('#undo');await click('#undo');
  assert.equal((await project()).parts.filter(p=>p.slot.startsWith('item')).length,1);
  result.accessory={parents,axes:9,svRoundtrip:true,copy:true,clearAll:true};
  console.log('PASS accessory position, rotation, scale, reparenting and SVChara');
  assert.equal(await page.locator('#pv-open').getAttribute('aria-label'),'预览设置');
  await click('#pv-open');await pv('clothes');
  assert.equal(await page.locator('#pv-panel .pv-heading b').innerText(),'预览设置');
  assert.equal(await page.locator('[data-pv-close]').getAttribute('aria-label'),'关闭预览设置');
  const shown=async k=>part(await project(),k).visible;
  await click('#pv-panel [data-act=visible][data-ref=shoes]');assert.equal(await shown('shoes'),false);
  await click('#pv-panel [data-act=wear-state][data-ref=all]');assert.equal(await shown('shoes'),true);
  await click('#pv-panel [data-act=wear-state][data-ref=items]');assert.equal(await shown('item0'),false);
  result.visibility=true;
  await tab('face');await group('表情');await camera('head');await pv('face');
  for(const [k,values] of Object.entries(facialGroups))assert.equal(await page.locator(selector('facials:'+k)+' option').count(),values.length);
  const facial={brow:2,eyes:1,mouth:2,eyeOpen:.94,mouthOpen:.55};
  for(const [k,v] of Object.entries(facial))await set('facials:'+k,v);
  await set('motion:noBlink',false);assert.equal((await project()).motion.noBlink,false);
  await set('motion:noBlink',true);
  d=await project();assert.deepEqual(d.facials,facial);assert.equal(d.motion.noBlink,true);
  await shot('preview-expression');await click('#pv-panel [data-act=reset-facial]');
  assert.equal((await project()).facials,undefined);await set('motion:noBlink',false);
  result.facials={...facial,noBlink:true,reset:true};
  console.log('PASS brow, eyes, mouth, blink and reset');
  await tab('clothes');await group('top');await camera('front');await pv('motion');
  const groups=await page.locator(selector('track:id')+' optgroup').evaluateAll(list=>list.map(g=>[...g.children].map(c=>c.value)));
  assert.deepEqual(groups,[svsPoses.map(c=>c.id),motions.map(c=>c.id)]);
  assert.deepEqual(groups.map(g=>g.length),[18,5]);
  assert.equal(await page.inputValue(selector('motion:speed')),'0.5');
  for(const [index,list] of groups.entries())for(const id of list){
   await set('track:id',id);
   const doc=await project();assert.equal(doc.clip,index?undefined:id);
   assert.equal(doc.motion.id,index?id:'');
   assert.equal(doc.motion.speed,.5);
   assert.ok(await page.locator('#pv-panel [data-seek]').isEnabled(),id)
  }
  await set('track:id','Default_Loop_002');
  await set('motion:clearance',false);assert.equal((await project()).motion.clearance,false);
  await set('motion:clearance',true);assert.equal((await project()).motion.clearance,true);
  await set('track:id','wave');await set('motion:speed',1.25);await set('motion:strength',.8);
  await set('motion:physics',false);assert.equal((await project()).motion.physics,false);
  await set('motion:physics',true);d=await project();assert.equal(d.motion.physics,true);
  assert.equal(d.motion.speed,1.25);assert.equal(d.motion.strength,.8);
  const slider=page.locator('#pv-panel [data-seek]'),toggle=page.locator('#pv-panel [data-player=toggle]');
  await slider.scrollIntoViewIfNeeded();
  const box=await slider.boundingBox(),y=box.y+box.height/2;
  await page.mouse.move(box.x+box.width*.2,y);await page.mouse.down();
  await page.mouse.move(box.x+box.width*.57,y,{steps:5});await page.mouse.up();
  const t=Number(await slider.inputValue());assert.ok(Math.abs(t-.57)<.04,'seek to 57% got '+t);
  assert.equal(await toggle.getAttribute('aria-label'),'播放');
  const time=()=>page.locator('#pv-panel [data-current]').innerText();
  const paused=await time();await page.waitForTimeout(400);assert.equal(await time(),paused);
  await toggle.click();await page.waitForFunction(s=>document.querySelector('#pv-panel [data-current]').textContent!==s,paused);
  await toggle.click();const stopped=await time();await page.waitForTimeout(400);assert.equal(await time(),stopped);
  await shot('preview-motion');
  result.tracks={svs:groups[0],loops:groups[1],seek:t,pause:true,resume:true,speed:1.25,strength:.8,physicsToggle:true,clearanceToggle:true};
  console.log('PASS 18 + 5 tracks, scrub and pause');
  await set('track:id','');
  // Automatic blinking keeps the clock active even without a body track.
  assert.ok(await slider.isEnabled());
  await pv('face');await set('motion:noBlink',true);await pv('motion');
  assert.ok(await slider.isDisabled());
  assert.ok(await page.locator('#pv-panel .pv-poses').isHidden());
  await click('#pv-panel .pv-posture summary');
  for(const {id,pose} of posePresets){
   await click('#pv-panel [data-act=set-pose][data-ref="'+id+'"]');
   assert.deepEqual((await project()).pose,pose)
  }
  await click('#pv-panel [data-act=set-pose][data-ref=neutral]');
  const angles={};
  for(const {key} of poseControls){
   const value=key.startsWith('fingers')?47:6;
   await set('pose:'+key,value);angles[key]=value
  }
  assert.deepEqual((await project()).pose,angles);
  await click('#pv-panel [data-act=set-pose][data-ref=portrait]');
  result.poses={presets:posePresets.length,angles:Object.keys(angles).length};
  console.log('PASS posture presets and joint sliders');
  await pv('light');
  assert.equal(await page.locator('[data-act=svs-calibrate]').count(),0);
  const light={keyColor:'#fff1db',azimuth:-27,elevation:53,key:2.45,environment:1.6,fill:1.4,rim:1.75,exposure:1.06};
  for(const [key,v] of Object.entries(light))await set('light:'+key,v);
  d=await project();for(const [key,v] of Object.entries(light))assert.equal(d.light[key],v);
  await shot('preview-light');await click('#pv-panel [data-act=reset-light]');
  d=await project();for(const k in light)assert.equal(d.light[k],initial.light[k]);
  await pv('theme');
  const backs=await page.locator('#theme-panel [data-act=background]').evaluateAll(nodes=>nodes.map(n=>n.dataset.ref));
  const studios=require('../../SSS/Core/Renderer/Lighting/studios.mjs').studioChoices.map(([id])=>id);
  const scenes=['svs00','svs01','svs02','svs03','svs04','svs05'];
  assert.deepEqual(backs,[...studios,...scenes]);
  const sceneFrames=new Set();
  const checkImage=bytes=>{
   const img=deps('pngjs').PNG.sync.read(Buffer.from(bytes));
   const colors=new Set();
   for(let y=0;y<img.height;y+=4)for(let x=0;x<Math.floor(img.width*.1);x+=2)
    colors.add(img.data.readUInt32BE((y*img.width+x)*4));
   assert.ok(colors.size>75,'background missing from image');
   return [img.width,img.height]
  };
  for(const id of backs){
   if(await page.isHidden('#theme-panel'))await pv('theme');
   await click('#theme-panel [data-act=background][data-ref="'+id+'"]');
   assert.equal((await project()).light.background,id);
   const scene=scenes.includes(id);
   assert.equal(await page.locator('#viewport.with-scene').count(),+(scene||studios.includes(id)));
   if(scene){
    const tile=page.locator('#theme-panel .pv-scenes [data-ref="'+id+'"] .theme-sample');
    assert.deepEqual(await tile.evaluate(async n=>{
     const img=new Image();img.src=n.style.backgroundImage.slice(5,-2);await img.decode();return [img.naturalWidth,img.naturalHeight]
    }),[1920,1080]);
    const box=await page.locator('#stage canvas').first().boundingBox();
    const pixels=await page.screenshot({clip:{x:box.x+20,y:box.y+120,width:80,height:200}});
    sceneFrames.add(require('node:crypto').createHash('sha256').update(pixels).digest('hex'));
    if(id==='svs03'){
     await shot('preview-scenes');
     const native=await dl('save-card');
     assert.equal((await readCard(new File([native],'sample.png'))).light.background,id);
     assert.deepEqual(checkImage(native),[640,800]);
     const game=(await gameCard()).source.card;
     assert.deepEqual(checkImage(game.groups.get('外层 PNG')),[252,352]);
     assert.deepEqual(checkImage(game.groups.get('内层 PNG')),[160,360]);
     await click('#undo');assert.equal((await project()).light.background,'svs02');
     await click('#redo');assert.equal((await project()).light.background,'svs03')
    }
   }
  }
  assert.equal(sceneFrames.size,6);
  result.sceneImages={count:scenes.length,distinct:sceneFrames.size,undo:true,native:true,svs:true};
  console.log('PASS six SVS scenes and both game PNG previews');
  await pv('theme');await set('light:backgroundColor','#e2dff3','#theme-panel');d=await project();
  assert.equal(d.light.background,'custom');assert.equal(d.light.backgroundColor,'#e2dff3');
  await pv('theme');await shot('preview-background');await pv('display');
  const shadows=['sharp','blur','soft','none'],shadowFrames=new Set();
  const viewportBox=await page.locator('#stage canvas').first().boundingBox();
  const sampleFrame=async()=>{
   await page.waitForTimeout(260);
   return require('node:crypto').createHash('sha256').update(await page.screenshot({
    clip:{x:viewportBox.x+viewportBox.width*.36,y:viewportBox.y+viewportBox.height*.18,width:viewportBox.width*.28,height:viewportBox.height*.57}
   })).digest('hex')
  };
  for(const mode of shadows){
   await set('shadow:mode',mode);assert.equal((await project()).light.shadowMode,mode);
   shadowFrames.add(await sampleFrame())
  }
  assert.equal(shadowFrames.size,4,'expected four visually different shadow modes');
  await set('shadow:mode','soft');await set('light:stylize',.7);await set('light:outline',.85);await set('light:shade','#c6a2b6');
  d=await project();assert.equal(d.light.stylize,.7);assert.equal(d.light.outline,.85);assert.equal(d.light.shade,'#c6a2b6');
  await shot('preview-display');await click('#pv-panel [data-act=reset-display]');
  d=await project();
  for(const k of ['outline','shade','stylize','shadowMode'])assert.equal(d.light[k],initial.light[k]);
  await click('#pv-panel [data-pv-close]');
  await tab('hair');await click('#maker-content .eye-preset summary');
  const glossOptions=page.locator('[data-style-grid=gloss] button');
  assert.equal(await glossOptions.count(),28);
  const glossMaps=new Set();
  for(const id of [0,1,6,20,27]){
   await click('[data-style-grid=gloss] [data-choice="'+id+'"]');const draft=await project();
   const map=part(draft,'front').materials[0].hairGloss;
   assert.equal(part(draft,'back').materials[0].hairGloss,map);
   glossMaps.add(map)
  }
  assert.equal(glossMaps.size,5);
  await edit('sv:hair:glossSize',.74);
  await click('#maker-content [data-act=copy-outfits][data-ref=hair]');
  const copied=await gameCard();
  for(const index of [0,1,2]){
   const hair=svForCoordinate(copied.source,index).hair;
   assert.equal(hair.glossId,27);assert.equal(hair.glossSize,Math.fround(.74))
  }
  result.hairGloss={glossOptions:28,checked:glossMaps.size,copiedTo:3};
  await shot('hair-gloss');
  assert.equal(await page.locator('#pv-panel').isVisible(),false);
  result.display={shadows,distinct:shadowFrames.size,outline:.85,backgrounds:backs,customBackground:true,lighting:Object.keys(light),reset:true};
  // An explicitly selected office outfit on an imported card takes priority
  // over the casual preset used to bootstrap a blank workspace.
  await tab('clothes');await coordinate(1);
  const exported=await dl('save-original');
  await click('[data-act=import]');await click('#popover [data-act=default-settings]');await click('#modal [data-act=blank]');
  assert.equal((await project()).parts.length,0);
  await click('[data-act=import]');
  const chooser=page.waitForEvent('filechooser');await click('#popover [data-act=card]');
  await (await chooser).setFiles({name:'external.png',mimeType:'image/png',buffer:exported});await idle();
  assert.ok(await page.locator('#app.maker:not(.maker-debug)').isVisible());
  const revived=await project();
  assert.equal(revived.sv.coordinate,1);
  for(const [key,val] of Object.entries(outfits[1].ids))assert.equal(revived.sv.slots[key].id,val,'imported/'+key);
  assert.ok(part(revived,'head')&&part(revived,'base'));assert.equal(revived.sv.hair.glossId,27);
  result.blankGameCardImport=true;
  assert.deepEqual(errors,[]);
  fs.writeFileSync(path.join(out,'editor-p6.json'),JSON.stringify(result,null,2)+'\n');
  console.log('PASS lighting, backgrounds, shadows, outlines and preview panel')
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
