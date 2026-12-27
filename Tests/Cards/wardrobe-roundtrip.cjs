// Exchange a non-default outfit between fresh libraries, never reusing the
// browser context that selected the style or downloaded its textures.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const deps=require('../Shared/deps.cjs'),preview=require('../Shared/preview.cjs');
const {chromium}=deps('playwright');
const {readCard}=require('../../SSS/Core/IO/Cards/cards.mjs');
const {parts}=require('../../SSS/abdata/standard/wardrobe/manifest.json');
const {entries:outfits}=require('../../SSS/DefaultData/Character/0000/wardrobe-outfits.json');
const garment=parts.find(p=>p.slot==='top'&&p.selection===1);
const output=path.join(__dirname,'../Reports/sss/0000/wardrobe');
async function run(){
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
 try{
  fs.mkdirSync(output,{recursive:true});
  const url=await preview.url(browser),errors=[];
  async function open(){
   const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'no-preference'});
   page.on('pageerror',e=>errors.push(e.message));
   page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url())});
   page.on('dialog',d=>d.accept());
   page.setDefaultTimeout(60000);
   await page.goto(url);
   async function ready(){
    await page.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.querySelector('#app').inert);
    await page.evaluate(()=>new Promise(res=>requestAnimationFrame(()=>requestAnimationFrame(res))));
    assert.deepEqual(errors,[]);
    assert.equal(await page.locator('#notice.bad:visible').count(),0,await page.textContent('#notice'))
   }
   const click=async selector=>{await page.click(selector);await ready()};
   async function save(key){
    await click('#header [data-act=export]');
    const pending=page.waitForEvent('download');
    await click('#popover [data-act="'+key+'"]'+(key==='save-model'?'[data-ref=glb]':''));
    return fs.readFileSync(await (await pending).path())
   }
   await ready();
   return {page,ready,click,save}
  }
  const {page,click,save}=await open();
  assert.equal(await page.getAttribute('[data-camera=bust]','aria-pressed'),'true');
  assert.ok(await page.isHidden('#maker-controls'));
  await page.locator('#notice').waitFor({state:'hidden'});
  await page.screenshot({path:path.join(output,'startup.png')});
  await click('#pv-open');await click('[data-pv-tab=motion]');
  assert.equal(await page.inputValue('#pv-panel [data-edit="track:id"]'),'f_pose_00_01');
  assert.equal(await page.inputValue('#pv-panel [data-edit="motion:speed"]'),'0.5');
  await page.keyboard.press('Escape');
  await click('#maker-nav [data-maker-tab=clothes]');
  await click('.garment-grid [data-number="1"]');
  await page.locator('#notice').waitFor({state:'hidden'});
  await page.screenshot({path:path.join(output,'sailor.png')});
  const native=await save('save-card'),game=await save('save-original');
  const glb=await save('save-model');
  const {issues}=await deps('gltf-validator').validateBytes(glb);
  assert.equal(issues.numErrors,0,JSON.stringify(issues.messages.slice(0,3)));
  const gltf=JSON.parse(glb.toString('utf8',20,20+glb.readUInt32LE(12)));
  for(const m of garment.meshes)assert.ok(gltf.nodes.some(n=>n.name===m.renderer&&gltf.skins[n.skin]?.joints.length),m.renderer);
  await click('#maker-content [data-maker-group=outfit]');
  const outfitIndex=outfits.findIndex(o=>o.code==='F07');
  assert.notEqual(outfitIndex,-1);
  await click('.outfit-grid [data-ref="'+outfitIndex+'"]');
  const ribbonNative=await save('save-card'),ribbonGame=await save('save-original');
  await page.close();
  async function reload(name,buffer,style){
   const card=await readCard(new File([buffer],name,{type:'image/png'}));
   assert.equal(card.sv.slots.top.id,style);
   const fresh=await open();
   await fresh.click('#header [data-act=import]');
   const chooser=fresh.page.waitForEvent('filechooser');
   await fresh.click('#popover [data-act=card]');
   await (await chooser).setFiles({name,mimeType:'image/png',buffer});await fresh.ready();
   const doc=JSON.parse(await fresh.save('save-project'));
   assert.equal(doc.sv.slots.top.id,style);
   const top=doc.parts.find(p=>p.slot==='top');
   assert.equal(top.asset,parts.find(p=>p.slot==='top'&&p.selection===style).glb);
   assert.ok(top.visible);
   if(card.parts)assert.deepEqual(top,card.parts.find(p=>p.slot==='top'));
   if(style===12){
    const items=doc.parts.filter(p=>p.slot.startsWith('item'));
    assert.equal(items.length,1);
    const [ribbon]=items;
    assert.equal(ribbon.anchor,'cf_s_headlink');
    assert.ok(ribbon.visible);
    for(const {sv} of [card,doc]){
     const s=sv.slots[ribbon.slot];
     assert.deepEqual([s.type,s.id,s.parentKeyType,s.rotationX],[122,6,10,358]);
     assert.equal(sv.slots.bottom.id,1);
     assert.equal(sv.slots.top.shirtType,1)
    }
    // Native projects know who fitted the accessory. Imported SVChara
    // data carries only an ordinary accessory, which the user owns.
    await fresh.click('#maker-nav [data-maker-tab=clothes]');
    assert.equal(doc.sv.coordinate,0);
    await fresh.click('#maker-content [data-coordinate="1"]');
    const work=JSON.parse(await fresh.save('save-project'));
    assert.equal(work.sv.coordinate,1);
    assert.equal(work.sv.slots.top.id,6);
    assert.equal(work.sv.slots[ribbon.slot].type,120);
    await fresh.click('#maker-content [data-coordinate="0"]');
    const back=JSON.parse(await fresh.save('save-project'));
    assert.equal(back.sv.coordinate,0);
    assert.equal(back.sv.slots.top.id,12);
    assert.deepEqual(back.sv.slots[ribbon.slot],doc.sv.slots[ribbon.slot]);
    assert.ok(back.parts.some(p=>p.slot===ribbon.slot&&p.asset===ribbon.asset&&p.visible));
    await fresh.click('#maker-content [data-maker-group=outfit]');
    await fresh.click('.outfit-grid [data-ref="0"]');
    const next=JSON.parse(await fresh.save('save-project'));
    assert.equal(next.sv.slots.top.id,1);
    assert.equal(next.parts.filter(p=>p.slot.startsWith('item')).length,card.parts?0:1);
    if(!card.parts)assert.deepEqual(next.sv.slots[ribbon.slot],doc.sv.slots[ribbon.slot])
   }
   await fresh.page.close();
   console.log('PASS fresh library',name,top.asset)
  }
  await reload('fresh.chara.png',native,1);
  await reload('fresh-SVChara.png',game,1);
  await reload('F07.chara.png',ribbonNative,12);
  await reload('F07-SVChara.png',ribbonGame,12);
  console.log('PASS half-speed idle, skinned GLB, both card formats')
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
