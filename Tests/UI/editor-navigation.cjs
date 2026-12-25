const deps=require('../Shared/deps.cjs');
const preview=require('../Shared/preview.cjs');
// Use an isolated offline browser store. Never read the installed user's catalog.
const {chromium}=deps('playwright');
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const root=path.resolve(__dirname,'../..'),out=path.join(root,'Tests/Reports/sss/0000');
async function check(){
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const p=await browser.newPage({viewport:{width:1500,height:934},reducedMotion:'reduce'});
  const errors=[];
  p.setDefaultTimeout(30000);
  p.on('dialog',d=>d.accept());
  p.on('pageerror',e=>errors.push(e.message));
  const idle=async()=>{
   await p.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.querySelector('#app').inert);
   assert.deepEqual(errors,[]);
   assert.equal(await p.locator('#notice.bad:visible').count(),0,await p.textContent('#notice'))
  };
  const click=async key=>{await p.locator(key).first().click();await idle()};
  const visible=s=>p.locator(s).isVisible();
  const normal=async()=>assert.ok(await visible('#app.maker:not(.maker-debug)'));
  const esc=async()=>{await p.keyboard.press('Escape');await idle()};
  const choose=async s=>{await click('#settings-open');await click('#popover '+s)};
  const advanced=async tab=>{
   await choose('[data-act=advanced][data-ref='+tab+']');
   assert.ok(await visible('#maker-shortcut'));
   assert.equal(await p.locator('#tabs [aria-selected=true]').getAttribute('data-ref'),tab)
  };
  const shot=async name=>{
   await p.mouse.move(1,1);await p.locator('#notice').waitFor({state:'hidden'});
   await p.screenshot({path:path.join(out,name+'.png')})
  };
  const base=(await preview.url(browser));
  await p.goto(base);await idle();await normal();
  const styles=await p.locator('#maker-shading option').evaluateAll(rows=>rows.map(o=>o.value));
  assert.deepEqual(styles,['svs','mtoon']);
  assert.equal(await p.inputValue('#maker-shading'),'svs');
  const check='button[data-act="pbr-check"]',pressed=()=>p.getAttribute(check,'aria-pressed');
  const categories=await p.locator('[data-maker-tab]').allTextContents();
  assert.deepEqual(categories,['面部','身体','发型','服装','饰物']);
  assert.ok(!await visible('#statistics')&&!await visible('#maker-camera-info'));
  assert.equal(await p.locator('#maker-leave,[data-act=maker-close],[data-maker-tab=layers],#study').count(),0);
  await click('[data-maker-tab=clothes]');await click('#settings-open');
  const menu=await p.locator('#popover').boundingBox(),view=await p.locator('#stage canvas').boundingBox();
  assert.ok(menu.x>view.x+view.width*.6,'Settings must leave the portrait visible at desktop width');
  await shot('advanced-tools');
  await esc();await normal();assert.ok(await visible('#maker-dock'));
  await click('#pv-open');await esc();assert.ok(!await visible('#pv-panel'));
  await esc();await esc();await normal();assert.ok(!await visible('#maker-dock'));
  await click('#maker-panel-toggle');
  await choose('[data-act=library]');assert.equal(await p.inputValue('#filter'),'');
  await esc();await normal();
  await choose('[data-act=debug-tools]');
  assert.equal(await p.locator('[data-layer]').count(),4);
  assert.ok(!await visible('#statistics'));
  await p.selectOption('[data-inspection]','wireframe');await esc();await normal();
  assert.equal(await p.locator('[data-maker-tab][aria-pressed=true]').getAttribute('data-maker-tab'),'clothes');
  await choose('[data-act=debug-tools]');
  assert.equal(await p.inputValue('[data-inspection]'),'preview');
  await click('#maker-debug-back');
  const canvas=await p.locator('#stage canvas').elementHandle();
  for(const tab of ['assets','shape','materials','light']){
   await advanced(tab);
   if(tab==='light'){
    const styles=await p.locator('select[data-edit="light:style"]:visible option').evaluateAll(rows=>rows.map(o=>o.value));
    assert.deepEqual(styles,['svs','mtoon']);
    assert.equal(await pressed(),'false');
    await click(check);assert.equal(await pressed(),'true')
   }
   await esc();await normal();
   assert.ok(await canvas.evaluate(c=>c===document.querySelector('#stage canvas')))
  }
  await click('#project [data-act=rename]');await p.fill('#new-name','UI-check');await click('[data-act=apply-name]');
  await advanced('materials');await click('#maker-shortcut');await normal();
  assert.equal(await p.textContent('#title'),'UI-check');await click('#undo');assert.notEqual(await p.textContent('#title'),'UI-check');
  await click('#redo');await click('#save');
  await choose('[data-act=developer]');assert.ok(await visible('#statistics')&&await visible('#maker-camera-info'));
  await esc();await p.goto(base);await p.reload();await idle();await normal();
  assert.equal(await p.textContent('#title'),'UI-check');assert.ok(await visible('#statistics'));
  await choose('[data-act=developer]');await esc();assert.ok(!await visible('#statistics'));
  await advanced('assets');await click('#edit-tools [data-act=new]');await normal();
  await advanced('assets');await click('[data-act=history]');await click('#modal [data-act=revision]');await normal();
  assert.equal(await p.textContent('#title'),'UI-check');
  console.log('PASS advanced tools, history, developer preference, escape and undo');
  for(const [action,file] of [['card','charaAuto-0000-SVChara.png'],['card','charaAuto-0000.chara.png'],['whole-model','charaAuto-0000.glb']]){
   await advanced('materials');await click('#header [data-act=import]');
   const chooser=p.waitForEvent('filechooser');
   await click('#popover [data-act='+action+']');await (await chooser).setFiles(path.join(out,file));
   await idle();await normal()
  }
  // The last import is an external GLB. Exercise both exits and keep the
  // choice of shader independent of the temporary raw-material check.
  assert.equal(await p.inputValue('#maker-shading'),'svs');
  await advanced('materials');assert.equal(await pressed(),'false');
  await click(check);assert.equal(await pressed(),'true');
  await shot('physical-materials');
  await click('#tabs [data-ref=light]');assert.equal(await pressed(),'true');
  await p.selectOption('#inspector [data-edit="light:style"]','mtoon');await idle();
  assert.equal(await pressed(),'false');
  await click(check);await click('#maker-shortcut');await normal();
  assert.equal(await p.inputValue('#maker-shading'),'mtoon');
  assert.ok(!await visible(check));
  await advanced('materials');assert.equal(await pressed(),'false');
  await click('#maker-shortcut');
  const oldProfile='7a5d2ad94b275ce666bf800dd59b3861b2443da2d9b1d76020ac9b40ab176062.json';
  const previous=JSON.parse(fs.readFileSync(path.join(out,'assembly.json')));
  previous.resources=previous.resources.map(id=>id===previous.profile?oldProfile:id).sort();
  previous.profile=oldProfile;
  for(const style of ['mtoon','cel','pbr','studio']){
   previous.light.style=style;
   await click('#header [data-act=import]');
   const chooser=p.waitForEvent('filechooser');
   await click('#popover [data-act=card]');
   await (await chooser).setFiles({name:'old-00.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(previous))});
   await idle();await normal();
   assert.equal(await p.inputValue('#maker-shading'),style==='mtoon'?'mtoon':'svs');
   assert.equal(await p.textContent('#title'),previous.name)
  }
  await click('#header [data-act=new]');
  assert.equal(await p.inputValue('#maker-shading'),'svs');
  const sizes=[[1280,720],[1024,768],[844,390],[390,844],[320,568]];
  for(const [width,height] of sizes){
   await p.setViewportSize({width,height});await idle();
   for(const mode of ['maker','advanced']){
    if(mode==='advanced')await advanced('assets');
    const clipped=await p.locator('#header button:visible').evaluateAll(buttons=>buttons.filter(n=>{
     const r=n.getBoundingClientRect();return r.width<12||r.left<0||r.right>innerWidth+1
    }).map(n=>n.id||n.dataset.act));
    assert.deepEqual(clipped,[],mode+' '+width);
    await click('#settings-open');const box=await p.locator('#popover').boundingBox();
    assert.ok(box.x>=0&&box.x+box.width<=width&&box.y>=0&&box.y+box.height<=height);
    await esc();
    if(mode==='advanced')await click('#maker-shortcut');
    await normal()
   }
  }
  assert.deepEqual(errors,[]);
  fs.writeFileSync(path.join(out,'editor-navigation.json'),JSON.stringify({categories,sizes,styles,physicalInspection:true,previousProfile:true,advanced:true,developer:true,history:true,imports:true,errors},null,2)+'\n');
  console.log('PASS both card types, full GLB and responsive layout')
 }finally{await browser.close()}
}
check().catch(e=>{console.error(e);process.exitCode=1})

