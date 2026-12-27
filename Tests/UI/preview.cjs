const deps=require('../Shared/deps.cjs');
const preview=require('../Shared/preview.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=deps('playwright');
const output=path.resolve(__dirname,'../../Tests/Reports/sss');
const empty=process.argv.includes('--empty');
(async()=>{
 fs.mkdirSync(output,{recursive:true});
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  page.on('console',c=>{if(c.type()==='error')errors.push(c.text().slice(0,260))});
  // This suite covers the two side panels, wireframe tools and empty slot editor.
  // The default character editor is exercised separately by maker.cjs.
  await page.goto((await preview.url(browser))+'#advanced');
  // Cold software rendering also compiles the portrait shaders in the filled library.
  await page.waitForSelector('body[data-ready]',{timeout:45000});
  assert.equal(await page.getAttribute('body','data-ready'),'yes',await page.textContent('#modal'));
  assert.equal(await page.isVisible('#welcome'),empty);
  assert.ok(await page.locator('#maker-shortcut').isVisible());
  console.log(await page.evaluate(()=>({ready:document.body.dataset.ready,title:document.title,dlg:document.querySelector('dialog').innerText,stats:document.querySelector('#statistics').innerText})));
  const checks=[];
  for(const [name,width,height] of [['home',1440,900],['compact',1280,720],['mobile',390,844],['tablet',900,680],['',1920,1080],['',1536,864],['',1024,768],['',861,655],['',860,655],['',768,1024],['',691,800],['',650,370],['',420,700],['',360,720],['',320,568]]){
   await page.setViewportSize({width,height});
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   if(name)await page.screenshot({path:path.join(output,(empty?'empty-':'')+name+'.png')});
   const issues=await page.evaluate(()=>{
    const violations=[];
    for(const el of document.querySelectorAll('#header button,#bottom button,#tools button,#welcome button,#mobile-nav button,footer button')){
     const r=el.getBoundingClientRect();if(!r.width||!r.height)continue;
     if(r.x<-.5||r.y<-.5||r.right>innerWidth+.5||r.bottom>innerHeight+.5)violations.push('outside: '+el.dataset.act);
     if(!el.disabled&&!el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))violations.push('covered: '+el.dataset.act)
    }
    const view=document.querySelector('#viewport').getBoundingClientRect();
    const content=document.querySelector('#welcome').hidden?'#stage canvas':'#welcome';
    const rect=document.querySelector(content).getBoundingClientRect();
    if(!rect.width||!rect.height||rect.x<view.x-1||rect.right>view.right+1||rect.top<view.top||rect.bottom>view.bottom+1)violations.push(content+' outside');
    const tools=document.querySelector('#tools');
    if(tools.scrollWidth>tools.clientWidth+1)violations.push('toolbar overflow');
    if(document.querySelector('footer').scrollWidth>innerWidth)violations.push('footer overflow');
    return violations
   });
   checks.push({width,height,issues});if(issues.length)console.log(width,height,issues);
   if(width<=860){
    await page.locator('[data-act=mobile-left]').click();
    assert.ok(await page.locator('#left').isVisible());
    assert.ok(await page.locator('#left .panel-heading').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await page.locator('#left [data-act=mobile-close]').click();
    await page.locator('[data-act=mobile-right]').click();
    assert.ok(await page.locator('#right').isVisible());
    await page.locator('#right [data-act=mobile-close]').click();
    assert.ok(await page.locator('#shade').isHidden());
    if(!empty)for(const pressed of ['true','false']){
     const wire=page.locator('#tools [data-act=wire]');
     await wire.click();assert.equal(await wire.getAttribute('aria-pressed'),pressed)
    }
   }
  }
  fs.writeFileSync(path.join(output,empty?'responsive-empty.json':'responsive.json'),JSON.stringify({checks,errors},null,2)+'\n');
  assert.deepEqual(errors,[]);assert.equal(checks.flatMap(c=>c.issues).length,0);console.log('PASS',checks.length,'responsive sizes');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
