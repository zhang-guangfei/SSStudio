const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require('../Shared/deps.cjs')('playwright');
const preview=require('../Shared/preview.cjs');
const {readCard}=require('../../SSS/Core/IO/Cards/cards.mjs');
const {eyePresets}=require('../../SSS/abdata/source/manifests/maker-previews-0000.json');
const colors=require('../../SSS/DefaultData/Character/0000/svs-swatches.json');

async function run(){
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
 try{
  const page=await browser.newPage({viewport:{width:1450,height:920},reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url())});
  page.on('dialog',d=>d.accept());
  const ready=async()=>{
   await page.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.querySelector('#app').inert);
   assert.deepEqual(errors,[]);
   assert.equal(await page.locator('#notice.bad:visible').count(),0,await page.textContent('#notice'));
   assert.equal(await page.locator('#maker-content input[type=color]').count(),0)
  };
  const click=async s=>{await page.locator(s).first().click();await ready()};
  const tab=k=>click('[data-maker-tab='+k+']'),group=k=>click('[data-maker-group="'+k+'"]');
  const grid=k=>'[data-style-grid="'+k+'"]';
  const pick=(k,id)=>click(grid(k)+' [data-style-id="'+id+'"]');
  const check=async(k,n)=>{
   const images=page.locator(grid(k)+' button img');
   assert.equal(await images.count(),n);
   await images.evaluateAll(nodes=>Promise.all(nodes.map(node=>node.decode())));
   assert.ok(await images.evaluateAll(nodes=>nodes.every(img=>img.naturalWidth&&img.clientWidth>20)));
   assert.ok(await page.locator('#maker-content').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  };
  async function file(action){
   await click('#header [data-act=export]');
   const [dl]=await Promise.all([page.waitForEvent('download'),click('#popover [data-act='+action+']')]);
   const bytes=fs.readFileSync(await dl.path());await dl.delete();return bytes
  }
  const documentData=async()=>JSON.parse(await file('save-project'));
  const project=async()=>(await documentData()).sv;
  const tint=(key,color)=>click('.maker-colors:has([data-edit="'+key+'"]) > .garment-swatches [data-choice="'+color+'"]');
  await page.goto(process.argv.includes('--local')?'http://127.0.0.1:8888/':await preview.url(browser));
  await ready();
  await tab('face');await group('眼睛');await click('.eye-preset summary');
  await check('eyePreset',13);await check('cardEyes',8);
  for(const [id,fields] of Object.entries(eyePresets)){
   await pick('eyePreset',id);
   const {face}=await project();
   for(const [key,value] of Object.entries(fields)){
    assert.equal(face[key],value,id+' '+key);
    if(key.startsWith('left'))assert.equal(face['right'+key.slice(4)],value)
   }
  }
  await click('[data-eye-side=right]');await click('[data-inc-color]');
  const before=(await project()).face;
  await pick('eyePreset',5);
  const after=(await project()).face;
  assert.equal(after.rightId,5);assert.equal(after.pupilEditType,1);
  for(const [key,value] of Object.entries(before)){
   if(key!=='pupilEditType'&&(!key.startsWith('right')||key.includes('Color')))assert.equal(after[key],value,key)
  }
  await click('[data-eye-side=both]');
  await tint('sv:face:leftEye01Color:both',colors[26]);
  await click('[data-eye-side=right]');
  await tint('sv:face:rightEye01Color:right',colors[69]);
  assert.equal((await project()).face.rightEye01Color,colors[69]);
  await click('[data-eye-side=both]');
  await tint('sv:face:leftEye01Color:both',colors[26]);
  assert.equal((await project()).face.rightEye01Color,colors[26]);
  console.log('PASS 13 SVS eye presets, separate card combinations, single eye and color lock');
  await tab('items');await group('item1');
  await click('[data-act=wear][data-ref="item1:0"]');
  await tint('wear:item1:color',colors[50]);
  assert.equal((await project()).slots.item1.color,colors[50]);
  await tab('hair');await click('.eye-preset summary');await check('gloss',28);
  await pick('gloss',27);assert.equal((await project()).hair.glossId,27);
  await tint('wear:front:color',colors[21]);
  assert.equal((await project()).slots.front.color,colors[21]);
  await tab('body');
  assert.equal(await page.locator('[data-maker-group="肉感"]').count(),0);
  await click('[data-isolate]');await group('肉感');await check('skin',5);
  await pick('skin',4);assert.equal((await project()).body.detailId,4);
  await click('[data-isolate]');
  assert.equal(await page.locator('[data-maker-group="肉感"],[data-act=skin-detail]').count(),0);
  assert.equal(await page.getAttribute('[data-maker-group][aria-pressed=true]','data-maker-group'),'全身');
  const sample='[data-colors="sv:body:skinMainColor"]';
  await click(sample+' summary');
  assert.deepEqual(await page.locator(sample+' button').evaluateAll(nodes=>nodes.map(b=>b.dataset.choice)),colors);
  await click(sample+' [data-choice="'+colors[6]+'"]');
  assert.equal((await project()).body.skinMainColor,colors[6]);
  const hex=page.locator(sample+' [data-custom-hex]');
  await hex.fill('#c58163');await hex.press('Enter');await ready();
  assert.equal((await project()).body.skinMainColor,'#c58163');
  await click('#undo');assert.equal((await project()).body.skinMainColor,colors[6]);
  await click('#redo');
  const card=await readCard(new File([await file('save-original')],'sample.png'));
  assert.equal(card.sv.body.skinMainColor,'#c58163');
  assert.equal(card.sv.body.detailId,4);assert.equal(card.sv.hair.glossId,27);
  assert.equal(card.sv.face.leftId,12);assert.equal(card.sv.face.rightId,5);
  const native=await file('save-card'),expected=await documentData();
  console.log('PASS gloss, skin, 75 swatches, custom HEX, undo/redo and SVChara export');
  await tab('body');await group('变形');await click('[data-isolate]');
  await group('乳头');await check('nipId',7);
  await group('阴毛');await check('underhairId',14);
  await click('[data-isolate]');
  assert.equal(await page.locator('[data-maker-group="乳头"],[data-maker-group="阴毛"]').count(),0);
  await group('变形');
  const prev=(await documentData()).values;
  await click('[data-act=limit-area][data-ref="body:0"]');
  const next=(await documentData()).values;
  assert.equal(next.body0,0);
  for(const key of ['body11','body12','body13','body-4'])assert.equal(next[key],prev[key]);
  console.log('PASS isolated style grids and return to dressed mode');
  const url=page.url();
  await page.close();
  const fresh=await browser.newPage({viewport:{width:1450,height:920},reducedMotion:'reduce'});
  fresh.on('dialog',d=>d.accept());
  fresh.on('pageerror',e=>errors.push(e.message));
  await fresh.goto(url);
  const idle=()=>fresh.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.querySelector('#app').inert);
  await idle();await fresh.click('#header [data-act=import]');
  const [picker]=await Promise.all([fresh.waitForEvent('filechooser'),fresh.click('#popover [data-act=card]')]);
  await picker.setFiles({name:'edited.chara.png',mimeType:'image/png',buffer:native});
  await idle();
  assert.equal(await fresh.locator('#notice.bad:visible').count(),0,await fresh.textContent('#notice'));
  await fresh.click('#header [data-act=export]');
  const [download]=await Promise.all([fresh.waitForEvent('download'),fresh.click('#popover [data-act=save-project]')]);
  assert.deepEqual(JSON.parse(fs.readFileSync(await download.path())),expected);
  assert.deepEqual(errors,[]);
  console.log('PASS native card in a new browser profile, including generated texture hashes')
 }finally{await browser.close()}
}
run().catch(error=>{console.error(error);process.exitCode=1});
