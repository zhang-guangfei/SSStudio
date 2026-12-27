const deps=require('../Shared/deps.cjs');
const preview=require('../Shared/preview.cjs');
const {chromium}=deps('playwright'),fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const {readCard,defaultSV}=require('../../SSS/Core/IO/Cards/cards.mjs');
const {writeSV}=require('../../SSS/Core/IO/Cards/Codec/sv.mjs');
const {default:codec}=require('../../SSS/Core/IO/Cards/Codec/codec.js');
const {entries:presets}=require('../../SSS/DefaultData/Character/0000/wardrobe-presets.json');
const source02=path.resolve(__dirname,'../../SSS/abdata/source/configurations/0000/ill_Default_Female__-8049414255271642089.bytes');
const template={svCard:fs.readFileSync(source02,'base64')};
const garmentSlots=['top','bottom','innerTop','innerBottom','gloves','legwear','socks','shoes'];
const wardrobe=[0,1,2].map(i=>defaultSV(template,i).slots);
// New drafts use the garment's registered palette on the casual coordinate.
// Office and swim keep the source card's own colors.
for(const slot of garmentSlots){
 const entry=wardrobe[0][slot];
 if(!entry.id)continue;
 const {palette}=presets[slot+'/'+entry.id];
 for(const [i,key] of ['color','color2','color3','color4'].entries()){
  entry[key]=palette.colors[i];entry[key+'Alpha']=palette.alpha[i]
 }
}
const root=path.resolve(__dirname,'../..'),out=path.join(root,'Tests/Reports/sss/0000');
const input=n=>path.join(out,n);

async function run(){
 const b=await chromium.launch({channel:'chrome',headless:true});
 const page=await b.newPage({viewport:{width:1500,height:934},acceptDownloads:true});
 const errors=[];
 page.on('dialog',d=>d.accept());
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',e=>{if(e.type()==='error')errors.push(e.text().slice(-400))});
 page.setDefaultTimeout(16000);
 const idle=async()=>{
  await page.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.querySelector('#app').inert);
  assert.deepEqual(errors,[]);
  const notice=page.locator('#notice.bad:visible');
  if(await notice.count()){
   const msg=await notice.innerText();
   if(!msg.startsWith('原卡已保留。'))throw Error(msg)
  }
 };
 const click=async sel=>{await page.locator(sel).first().click();await idle()};
 const tab=k=>click('[data-maker-tab="'+k+'"]'),group=k=>click('[data-maker-group="'+k+'"]');
 const dl=async key=>{
  await click('[data-act=export]');
  const pending=page.waitForEvent('download');
  await click('#popover [data-act="'+key+'"]');
  return fs.readFileSync(await (await pending).path())
 };
 const project=async()=>JSON.parse(await dl('save-project'));
 const load=async(action,file)=>{
  await click('[data-act=import]');
  const pending=page.waitForEvent('filechooser');
  await click('#popover [data-act="'+action+'"]');
  await (await pending).setFiles(file);await idle();
  assert.ok(await page.locator('#app.maker:not(.maker-debug)').isVisible())
 };
 const shot=async file=>{
  await page.mouse.move(1,1);await page.waitForTimeout(220);
  await page.screenshot({path:input(file+'.png')})
 };
 const style=async(k,n,side='both')=>click('.tile[data-ref="'+k+':'+n+':'+side+'"]');
 const field=async(path,value)=>{
  await page.locator('[data-edit="'+path+'"]').first().evaluate((el,v)=>{
   el.value=v;
   for(const type of ['input','change'])el.dispatchEvent(new Event(type,{bubbles:true}))
  },value);await idle()
 };
 try{
  await page.goto((await preview.url(b)));
  await idle();
  const base=await project(),keys=[];
  assert.equal(base.sv.coordinate,0);
  assert.equal(base.light.style,'svs');
  assert.ok(Math.abs(base.light.azimuth-11.85978)<.00001&&Math.abs(base.light.elevation-25.16196)<.00001);
  for(const slot of garmentSlots)assert.deepEqual(base.sv.slots[slot],wardrobe[0][slot],'initial '+slot);
  for(const section of ['face','body']){
   await tab(section);
   if(section==='body')await click('[data-isolate]');
   await group('变形');
   const list=await page.locator('#maker-content input[type=range]:enabled').evaluateAll(nodes=>nodes.map(el=>el.dataset.edit.slice(6)));
   keys.push(...list);
   const checks=await page.evaluate(async names=>{
    for(const key of names){
     const el=document.querySelector('#maker-content [data-edit="value:'+key+'"]');
     const before=el.value;
     el.value=el.valueAsNumber>.5?'0':'1';
     for(const e of ['input','change'])el.dispatchEvent(new Event(e,{bubbles:true}));
     if(before===el.value)throw Error(key);
     document.querySelector('[data-act="reset-one"][data-ref="'+key+'"]').click();
     while(document.querySelector('#app').inert)await new Promise(r=>setTimeout(r,5));
     if(document.querySelector('#maker-content [data-edit="value:'+key+'"]').value!==before)throw Error('reset '+key)
    }
    return names.length
   },list);
   console.log('reset',section,checks)
  }
  assert.equal(new Set(keys).size,97);assert.deepEqual((await project()).values,base.values);
  await tab('face');await group('眉');assert.equal(await page.locator('.tiles .tile').count(),22);
  await style('eyebrowId',5);await shot('eyebrow-picker');
  await group('眼周围');await style('eyelineUpId',3);
  await group('化妆');await style('eyeshadowId',4);
  await field('sv:face:eyeshadowColorAlpha:both',.73);
  await group('眼睛');assert.equal(await page.locator('.tiles .tile').count(),15);
  await click('.eye-preset summary');await click('[data-style-grid=cardEyes] [data-style-id="3"]');
  assert.equal((await project()).sv.face.leftId,3);
  await click('[data-act=auto-eye]');
  await style('leftId',5);await shot('eye-picker');
  await click('[data-eye-side=right]');await style('rightId',3,'right');
  await click('[data-style-layer=rightHighlight2Id]');await style('rightHighlight2Id',8,'right');
  const edited=await project(),f=edited.sv.face;
  assert.equal(f.eyebrowId,5);assert.equal(f.eyeshadowId,4);assert.equal(f.eyeshadowColorAlpha,.73);
  assert.equal(f.rightId,3);assert.equal(f.leftId,5);assert.equal(f.rightHighlight2Id,8);
  for(const i of [0,1,2,4,5])assert.notEqual(edited.parts[1].materials[i].map,base.parts[1].materials[i].map);
  console.log('PASS eyebrow, makeup, lashes and eyes');
  await tab('hair');await click('[data-act=wear][data-ref="front:1"]');
  await field('wear:front:color','#8a4979');await click('[data-act=sync-hair][data-ref=front]');
  for(const k of ['back','side','otherHair']){
   await group(k);await click('[data-act=wear][data-ref="'+k+':'+(k==='back'?1:0)+'"]')
  }
  await tab('items');await group('item1');await click('[data-act=wear][data-ref="item1:0"]');
  await shot('accessories');
  await preview.showCamera(page);
  await tab('clothes');await click('[data-camera=front]');
  assert.deepEqual(await page.locator('.maker-groups [data-maker-group]').evaluateAll(nodes=>nodes.map(n=>n.dataset.makerGroup)),[...garmentSlots,'outfit']);
  await field('wear:top:color','#a376a8');await group('gloves');await click('[data-act=wear][data-ref="gloves:0"]');
  await shot('wardrobe');
  const before=await project();
  assert.equal(before.sv.slots.item1.type,123);assert.equal(before.sv.slots.top.color,'#a376a8');
  assert.equal(before.sv.slots.back.color,'#8a4979');
  const copy=await dl('save-original'),game=await readCard(new File([copy],'sv.png'));
  assert.equal(game.sv.coordinate,0);
  assert.equal(game.sv.face.rightId,3);assert.equal(game.sv.slots.item1.type,123);
  assert.equal(game.sv.slots.top.color,before.sv.slots.top.color);
  await load('card',{name:'game.png',mimeType:'image/png',buffer:copy});
  const again=await project();
  assert.equal(again.sv.face.rightId,3);
  assert.equal(again.sv.slots.top.color,before.sv.slots.top.color);
  assert.equal(again.sv.slots.item1.type,123);
  console.log('PASS in-app SVChara and wardrobe');
  for(const n of [1,2,0]){
   await click('[data-coordinate="'+n+'"]');
   const doc=await project();
   assert.equal(doc.sv.coordinate,n);
   // Gloves were deliberately edited above. Every other slot should keep
   // the selection from the corresponding original SVChara coordinate.
   for(const k of garmentSlots)if(n!==0||k!=='gloves')assert.equal(doc.sv.slots[k].id,wardrobe[n][k].id,n+'/'+k);
   if(n!==0)assert.equal(doc.sv.slots.top.color,wardrobe[n].top.color,'casual tint leaked to '+n);
   assert.equal(await page.locator('#notice.bad:visible').count(),0);
  }
  assert.equal((await project()).sv.slots.top.color,'#a376a8');
  await click('#header [data-act=new]');
  const fresh=await project();
  assert.deepEqual(fresh.sv,base.sv);
  assert.deepEqual(fresh.light,base.light);
  await click('#settings-open');await click('#popover [data-act=debug-tools]');
  for(const mode of ['solid','wireframe','skeleton','weights','preview']){
   await page.selectOption('[data-inspection]',mode);await idle();
   await page.waitForTimeout(120);assert.equal(await page.inputValue('[data-inspection]'),mode);
   if(mode==='weights')await shot('inspection')
  }
  await click('#maker-debug-back');
  const card=await dl('save-original');fs.writeFileSync(input('charaAuto-0000-SVChara.png'),card);
  const original=await readCard(new File([card],'original.png'));assert.equal(original.sv.slots.front.id,3);
  const source=await readCard(new File([Buffer.from(template.svCard,'base64')],'template.png'));
  assert.equal(source.sv.coordinate,1);assert.equal(original.sv.coordinate,0);
  const expected=codec.parse(writeSV(source.source.card,base.sv));
  for(const n of [1,2,3]){
   const key='搭配 '+n+' · 衣物';
   assert.deepEqual(original.source.card.groups.get(key),expected.groups.get(key),key)
  }
  await load('card',input('charaAuto-0000-SVChara.png'));
  const after=await project();
  assert.deepEqual(after.sv,base.sv);
  for(const [k,v] of Object.entries(base.values))assert.equal(after.values[k],v,k);
  await shot('sv-roundtrip');
  if(fs.existsSync(input('blender-return.glb'))){
   await load('whole-model',input('blender-return.glb'));
   const restored=await project();
   assert.equal(restored.parts.length,1);assert.equal(restored.parts[0].slot,'base');
   console.log('PASS Blender round trip')
  }
  assert.deepEqual(errors,[]);
  fs.writeFileSync(input('editor-p3.json'),JSON.stringify({parameters:keys,styles:true,wardrobe:true,outfits:3,diagnostics:true,sv:true,errors},null,2));
  console.log('PASS P3 editor')
 }catch(e){
  if(!await page.locator('[data-isolate][aria-pressed=true]').count())await shot('p3-failure');
  throw e
 }finally{await b.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
