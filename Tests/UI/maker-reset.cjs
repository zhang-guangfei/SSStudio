// Exercise the real drawer. Only compare project data, never capture the stage.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require('../Shared/deps.cjs')('playwright');
const preview=require('../Shared/preview.cjs');
const {clothesSlots}=require('../../SSS/Core/Engine/Clothes/wardrobe.mjs');
const part=(d,key)=>d.parts.find(p=>p.slot===key);

async function main(){
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
 try{
  const p=await browser.newPage({viewport:{width:1500,height:960},reducedMotion:'reduce'});
  const errors=[];
  p.on('dialog',d=>d.accept());p.on('pageerror',e=>errors.push(e.message));
  async function ready(){
   await p.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.querySelector('#app').inert);
   assert.deepEqual(errors,[]);
   assert.equal(await p.locator('#notice.bad:visible').count(),0,await p.textContent('#notice'))
  }
  const click=async sel=>{await p.locator(sel).first().click();await ready()};
  const tab=k=>click('[data-maker-tab="'+k+'"]'),group=k=>click('[data-maker-group="'+k+'"]');
  const layer=k=>click('[data-style-layer="'+k+'"]');
  const act=(action,ref)=>click('[data-act="'+action+'"][data-ref="'+ref+'"]');
  const reset=()=>click('[data-act=maker-reset]');
  const edit=async(key,value)=>{
   await p.locator('#maker-content [data-edit="'+key+'"]').first().evaluate((el,v)=>{
    if(el.type==='checkbox')el.checked=v;else el.value=v;
    el.dispatchEvent(new Event('change',{bubbles:true}))
   },value);
   await ready()
  };
  async function project(){
   await click('#header [data-act=export]');
   const [file]=await Promise.all([p.waitForEvent('download'),click('#popover [data-act=save-project]')]);
   const doc=JSON.parse(fs.readFileSync(await file.path()));await file.delete();return doc
  }
  await p.goto(process.argv.includes('--local')?'http://127.0.0.1:8888/':await preview.url(browser));await ready();
  const base=await project();
  await tab('body');await group('身体化妆');
  await click('.body-stamps summary');
  const stamp=p.locator('[data-style-grid=paint1Id] [data-choice]:not([data-choice="0"])').first();
  const id=Number(await stamp.getAttribute('data-choice'));
  await stamp.locator('img').evaluate(img=>img.decode());await stamp.click();await ready();
  const painted=await project();
  assert.equal(painted.sv.body.paint1Id,id);
  assert.notEqual(part(painted,'base').materials[0].map,part(base,'base').materials[0].map);
  await click('#undo');assert.deepEqual(await project(),base);
  console.log('PASS body stamp and undo',id);
  await tab('body');await group('全身');
  await edit('value:body0',.71);await edit('sv:body:skinMainColor','#cfa68d');
  await tab('face');await group('脸部轮廓');await act('head-kind',1);await edit('value:face0',.23);
  await group('眉');await edit('value:face19',.14);await act('face-style','eyebrowId:5:both');
  await edit('sv:face:eyebrowColor:both','#205577');await edit('sv:face:eyebrowColor2:both','#867220');
  const before=await project();
  await reset();
  const brow=await project();
  assert.deepEqual(brow.sv.face,{...base.sv.face,headId:1});assert.deepEqual(brow.sv.body,before.sv.body);
  assert.deepEqual(brow.values,{...before.values,face19:base.values.face19});
  assert.equal(part(brow,'head').asset,part(before,'head').asset);assert.equal(brow.values.face0,.23);
  assert.notEqual(part(brow,'head').asset,part(base,'head').asset);
  await click('#undo');assert.deepEqual(await project(),before);
  await click('#redo');assert.deepEqual(await project(),brow);
  await group('脸部轮廓');await reset();
  const head=await project();
  assert.equal(head.sv.face.headId,0);assert.equal(part(head,'head').asset,part(base,'head').asset);
  assert.equal(head.values.face0,base.values.face0);
  assert.equal(head.values.body0,.71);
  console.log('PASS brow style, both colors, shape, one undo/redo and head 02 reset to 01');

  await group('化妆');await layer('lipId');await edit('sv:face:lipColor:both','#c83254');
  await layer('cheekId');await act('face-style','cheekId:0:both');
  await edit('sv:face:cheekColor:both','#ee4567');await edit('sv:face:cheekSize:both',.93);await reset();
  const makeup=await project();
  assert.deepEqual(makeup.sv.face,{...base.sv.face,lipColor:'#c83254'});
  await group('眼睛');await click('[data-eye-side=right]');await layer('rightHighlight1Id');
  await edit('sv:face:rightHighlight1Color:right','#8d9dea');
  await click('[data-eye-side=left]');await layer('leftHighlight2Id');
  await edit('sv:face:leftHighlight2X:left',.99);await act('face-style','leftHighlight2Id:8:left');
  await edit('sv:face:leftHighlight2Color:left','#654321');await reset();
  const eyes=await project();
  assert.deepEqual(eyes.sv.face,{...makeup.sv.face,rightHighlight1Color:'#8d9dea',pupilEditType:1});
  await click('.eye-preset summary');await click('[data-style-grid=eyePreset] [data-style-id="5"]');
  await reset();assert.deepEqual((await project()).sv.face,eyes.sv.face);
  await group('表情');
  const expression=p.locator('#maker-content [data-edit="expression:id"]');
  if(await expression.count()){
   await expression.selectOption({index:1});await ready();
   await edit('expression:weight',.46);await reset();
   assert.deepEqual((await project()).expression,base.expression)
  }
  console.log('PASS makeup subpage, eye highlight, single-eye preset and expression');

  await tab('body');await group('下半身');await edit('value:body20',.21);
  const bodyMenu=()=>p.locator('#maker-content [data-maker-group]').evaluateAll(nodes=>nodes.map(n=>n.dataset.makerGroup));
  const dressedMenu=await bodyMenu();
  await click('[data-isolate]');
  assert.deepEqual(await bodyMenu(),[...dressedMenu,'乳头','阴毛','肉感']);
  await group('乳头');
  await click('[data-style-grid=nipId] [data-choice="5"]');await edit('value:body11',.22);
  await group('肉感');await act('skin-detail',4);await edit('sv:body:detailPower',.63);
  await edit('sv:body:drawAddLine',!base.sv.body.drawAddLine);await click('[data-isolate]');
  assert.deepEqual(await bodyMenu(),dressedMenu);
  assert.equal(await p.getAttribute('[data-maker-group][aria-pressed=true]','data-maker-group'),'全身');
  await reset();
  const body=await project();
  assert.equal(body.sv.body.detailId,4);assert.equal(body.sv.body.detailPower,.63);
  assert.equal(body.sv.body.skinMainColor,base.sv.body.skinMainColor);
  assert.equal(body.values.body0,base.values.body0);assert.equal(body.values.body20,.21);
  assert.deepEqual(body.sv.face,eyes.sv.face);
  await click('[data-isolate]');await group('肉感');await reset();
  const detail=await project();
  assert.deepEqual(detail.sv.body,{...base.sv.body,nipId:5});
  assert.equal(detail.values.body11,.22);
  await click('[data-isolate]');await group('快速操作');await edit('value:body0',.31);
  await click('[data-act=reset-area]');
  assert.deepEqual((await project()).values,detail.values);
  await group('变形');await reset();
  assert.deepEqual((await project()).values,{...base.values,body11:.22});
  console.log('PASS conditional skin menu, skin style and toggles, hidden sliders retained');

  await tab('hair');await group('back');await edit('wear:back:color','#456123');
  await group('front');await act('wear','front:1');await edit('wear:front:color','#b15522');
  await click('.eye-preset summary');await click('[data-style-grid=gloss] [data-choice="20"]');
  await edit('sv:hair:glossSize',.36);await click('.eye-preset summary');await reset();
  const hair=await project();
  assert.deepEqual(hair.sv.slots.front,base.sv.slots.front);
  assert.equal(hair.sv.slots.back.color,'#456123');assert.equal(hair.sv.hair.glossId,20);
  await click('.eye-preset summary');await reset();
  const shine=await project();
  assert.deepEqual(shine.sv.hair,base.sv.hair);assert.equal(shine.sv.slots.back.color,'#456123');
  await tab('items');await group('item0');await act('wear','item0:0');
  await group('item1');await act('wear','item1:1');await edit('wear:item1:color','#334455');
  await reset();const items=await project();
  assert.deepEqual(items.sv.slots.item1,base.sv.slots.item1);
  assert.ok(!part(items,'item1')&&part(items,'item0'));
  console.log('PASS individual hair, shared gloss and accessory slots');

  await tab('clothes');await group('bottom');await act('wear-scheme','bottom:2');
  await group('top');await click('.garment-grid [data-number="6"]');await act('wear-scheme','top:1');
  const worn=await project();await reset();
  const dressed=await project();
  assert.deepEqual(dressed.sv.slots,{...worn.sv.slots,top:base.sv.slots.top});
  assert.deepEqual(part(dressed,'top'),part(base,'top'));
  assert.deepEqual(dressed.parts.filter(r=>r.slot!=='top'),worn.parts.filter(r=>r.slot!=='top'));
  await group('outfit');await reset();
  const outfit=await project();
  for(const key of clothesSlots)assert.deepEqual(outfit.sv.slots[key],base.sv.slots[key],key);
  assert.deepEqual(part(outfit,'item0'),part(items,'item0'));
  await click('[data-coordinate="1"]');await group('top');
  const office=await project();await act('wear-scheme','top:3');await reset();
  const restored=await project();assert.equal(restored.sv.coordinate,1);
  assert.deepEqual(restored.sv.slots,office.sv.slots);
  console.log('PASS current garment, outfit, manual accessory and office coordinate')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1});
