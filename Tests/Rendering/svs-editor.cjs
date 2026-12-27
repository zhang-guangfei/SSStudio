const deps=require('../Shared/deps.cjs');
const preview=require('../Shared/preview.cjs');
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium}=deps('playwright');
const root=path.resolve(__dirname,'../..'),out=path.join(root,'Tests/Reports/sss/0000/svs');
const sha=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
async function main(){
 fs.mkdirSync(out,{recursive:true});
 const gpu=process.env.SSS_GPU==='1';
 const browser=await chromium.launch({channel:'chrome',headless:true,args:gpu?[]:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
 try{
  const p=await browser.newPage({viewport:{width:1600,height:1000},reducedMotion:'reduce'});
  const errors=[],screenshots={};
  const save=(name,buf)=>{fs.writeFileSync(path.join(out,name+'.png'),buf);screenshots[name]=sha(buf);console.log(name,buf.length,screenshots[name].slice(0,12))};
  p.on('pageerror',e=>{console.error(e.message);errors.push(e.message)});
  p.on('console',m=>{if(m.type()==='error'||/GL_INVALID|WebGL:|SVS|texture units|incomplete/i.test(m.text())){
   console.log(m.type(),m.text().slice(0,430));if(m.type()==='error'||/GL_INVALID|WebGL:|texture units/.test(m.text()))errors.push(m.text().slice(0,400))
  }});
  p.on('dialog',d=>d.accept());
  p.setDefaultTimeout(45000);
  const ready=async()=>{
   await p.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.querySelector('#app').inert);
   await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  };
  const click=async s=>{await p.locator(s).first().click();await ready()};
  const esc=async()=>{await p.keyboard.press('Escape');await ready()};
  const select=async(s,v)=>{await p.selectOption(s,String(v));await ready()};
  const set=async(s,v)=>{await p.locator(s).first().fill(String(v));await ready()};
  const shot=async name=>{await p.mouse.move(0,0);save(name,await p.screenshot())};
  const download=async action=>{
   const wait=p.waitForEvent('download');
   await action();
   return fs.readFileSync(await (await wait).path())
  };
  const capture=async name=>save(name,await download(()=>p.locator('[data-act=capture]').first().evaluate(b=>b.click())));
  const panel=async tab=>{await click('#pv-open');await click('[data-pv-tab='+tab+']')};
  const mode=v=>select('#maker-shading',v);
  await p.goto((await preview.url(browser)));await ready();
  const gpuName=await p.evaluate(()=>{const g=document.querySelector('#stage canvas').getContext('webgl2');return g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)});
  console.log(gpuName);
  assert.deepEqual(await p.locator('#maker-shading option').evaluateAll(rows=>rows.map(o=>o.value)),['svs','mtoon']);
  assert.equal(await p.inputValue('#maker-shading'),'svs');
  console.log('SVS startup',await p.textContent('#notice'));
  await shot('editor-full');
  await preview.showCamera(p);
  await click('#maker-controls [data-camera=head]');await shot('editor-head');
  await panel('display');await shot('display');
  assert.equal(await p.inputValue('[data-edit="shadow:mode"]'),'blur');
  assert.ok(Number(await p.inputValue('[data-edit="light:outline"]'))>0,'SVS default outline must be visible');
  assert.deepEqual(await p.locator('[data-edit="shadow:mode"] option').evaluateAll(rows=>rows.map(o=>o.value)),['sharp','blur','soft','none']);
  const actual=await p.textContent('[data-svs-info]');console.log(actual);
  assert.match(actual,/实际 .*12 层.*SVS 上衣、下装、袜子、鞋/);
  await click('[data-pv-tab=clothes]');
  assert.equal(await p.getAttribute('#pv-panel [data-coordinate="0"]','aria-pressed'),'true');
  await click('[data-pv-tab=light]');
  assert.equal(await p.locator('[data-act=svs-calibrate]').count(),0);
  for(const [key,angle] of [['azimuth',11.85978],['elevation',25.16196]]){
   const value=Number(await p.inputValue('#pv-panel [data-edit="light:'+key+'"]'));
   assert.ok(Math.abs(value-angle)<.00001,'startup light '+key)
  }
  await esc();
  await capture('head');
  if(process.argv.includes('--quick')){assert.deepEqual(errors,[]);return}
  const change=async(s,v)=>{
   await p.locator(s).first().evaluate((el,value)=>{
    el.value=value;for(const type of ['input','change'])el.dispatchEvent(new Event(type,{bubbles:true}))
   },v);await ready()
  };
  const differs=(a,b)=>assert.notEqual(screenshots[a],screenshots[b],a+' = '+b);
  const undo=()=>click('#undo');
  const exportTo=async s=>{
   await click('#header [data-act=export]');
   return download(()=>click('#popover '+s))
  };
  const testParam='#maker-content [data-edit="value:face0"]';
  await change(testParam,.8);await capture('reshaped');differs('head','reshaped');
  await undo();await capture('undo');assert.equal(screenshots.head,screenshots.undo,'Shape undo');
  await panel('display');
  for(const key of ['sharp','soft','blur','none']){
   await select('[data-edit="shadow:mode"]',key);
   await capture('shadow-'+key);assert.equal(await p.inputValue('#maker-shading'),'svs')
  }
  assert.equal(new Set(['sharp','soft','blur','none'].map(k=>screenshots['shadow-'+k])).size,4);
  for(let i=0;i<4;i++)await undo();
  assert.equal(await p.inputValue('[data-edit="shadow:mode"]'),'blur');
  await select('[data-edit="light:svsSamples"]',1);await capture('single');
  await select('[data-edit="light:svsSamples"]',8);await capture('msaa');
  const maxAA=await p.textContent('[data-svs-info]');console.log(maxAA);
  if(!maxAA.includes('实际 1×'))differs('single','msaa');
  await change('[data-edit="light:svsSweat"]',.85);await capture('sweat');differs('sweat','msaa');
  await change('[data-edit="light:svsSweat"]',0);
  await change('[data-edit="light:svsWet"]',.76);await capture('wet');differs('wet','msaa');differs('sweat','wet');
  await click('[data-edit="light:svsPost"]');await capture('raw');differs('raw','wet');
  await click('[data-edit="light:svsPost"]');
  await change('[data-edit="light:svsWet"]',0);
  await click('[data-pv-tab=light]');await change('#pv-panel [data-edit="light:azimuth"]',-57);
  await capture('relit');differs('relit','msaa');
  await click('#pv-panel [data-act=reset-light]');await capture('calibrated');
  assert.equal(screenshots.calibrated,screenshots.msaa,'reset-light must restore the calibrated startup frame');
  await shot('lighting');
  await click('[data-pv-tab=display]');await change('[data-edit="light:svsSweat"]',.31);
  await click('[data-pv-tab=theme]');await click('button[data-act=background][data-ref=svs02]');
  await esc();await click('#maker-controls [data-camera=bust]');await shot('editor-bust');await capture('bust');
  const assembled=JSON.parse(await exportTo('[data-act=save-project]'));
  assert.equal(assembled.sv.coordinate,0);
  assert.equal(assembled.light.style,'svs');assert.equal(assembled.light.svsSamples,8);
  assert.equal(assembled.light.svsSweat,.31);assert.equal(assembled.light.svsWet,0);
  assert.ok(Math.abs(assembled.light.azimuth-11.85978)<.001&&Math.abs(assembled.light.elevation-25.16196)<.001);
  const card=await exportTo('[data-act=save-card]');
  const glb=await exportTo('[data-act=save-model][data-ref=glb]');
  const {issues}=await deps('gltf-validator').validateBytes(glb,{maxIssues:100});
  assert.equal(issues.numErrors,0);assert.equal(issues.numWarnings,0);
  const model=JSON.parse(glb.toString('utf8',20,20+glb.readUInt32LE(12)));
  const exported={bytes:glb.length,errors:issues.numErrors,warnings:issues.numWarnings,skins:model.skins.length,images:model.images.length};
  assert.ok(exported.skins>0&&exported.images>0);
  console.log('model',exported);
  await mode('mtoon');await click('#header [data-act=import]');
  const chooser=p.waitForEvent('filechooser');
  await p.click('#popover [data-act=card]');
  await (await chooser).setFiles({name:'svs.chara.png',mimeType:'image/png',buffer:card});
  await ready();await p.waitForFunction(()=>document.querySelector('#maker-shading').value==='svs');
  const roundtrip=JSON.parse(await exportTo('[data-act=save-project]'));
  assert.deepEqual(roundtrip.light,assembled.light);assert.deepEqual(roundtrip.values,assembled.values);
  assert.deepEqual(roundtrip.sv,assembled.sv);
  console.log('PASS card reload and model export',exported);
  await click('#maker-controls [data-camera=front]');await capture('casual');
  await panel('clothes');
  for(const [coordinate,key] of [[1,'office'],[2,'swim'],[0,'casual-return']]){
   await click('#pv-panel [data-coordinate="'+coordinate+'"]');await capture(key)
  }
  assert.equal(new Set([screenshots.casual,screenshots.office,screenshots.swim]).size,3);
  assert.equal(screenshots.casual,screenshots['casual-return'],'restore casual');
  await esc();
  for(const k of ['left','back','angle']){
   await click('#maker-controls [data-camera='+k+']');await capture(k)
  }
  await mode('mtoon');
  assert.deepEqual(errors,[]);
  const auto=await p.evaluate(async()=>{
   const a=await charaAuto.createCharacter('0000');
   try{
    const {light,sv}=a.getState(),initialStyle=light.style,initialCoordinate=sv.coordinate;
    const initialLight={azimuth:light.azimuth,elevation:light.elevation};
    const snap=async()=>{const b=await a.capture('front');return [b.size,Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await b.arrayBuffer()))).join('-')]};
    const orig=await snap();
    // Start from MToon to ensure a retired name changes the active renderer.
    const checkLegacy=async name=>{
     a.setRenderStyle('mtoon');await a.update();
     a.setRenderStyle(name);await a.update();
     return a.getState().light.style==='svs'&&(await snap())[1]===orig[1]
    };
    const legacy=await checkLegacy('studio'),legacyCel=await checkLegacy('cel');
    a.setRenderStyle('svs',{svsSweat:.71});await a.update();
    const perspiration=await snap();
    a.setRenderStyle('svs',{svsSweat:0});await a.update();
    a.setParameter('body.height',.72);await a.update();const tall=await snap();
    a.reset();await a.update();const restored=await snap();
    return {bytes:orig[0],initialStyle,initialCoordinate,initialLight,legacy,legacyCel,
     sweat:orig[1]!==perspiration[1],changed:orig[1]!==tall[1],restored:orig[1]===restored[1]}
   }finally{a.dispose()}
  });
  assert.equal(auto.initialStyle,'svs');
  assert.equal(auto.initialCoordinate,0);
  assert.deepEqual(auto.initialLight,{azimuth:assembled.light.azimuth,elevation:assembled.light.elevation});
  assert.ok(auto.legacy&&auto.legacyCel&&auto.sweat&&auto.changed&&auto.restored&&auto.bytes>15000,JSON.stringify(auto));
  assert.deepEqual(errors,[]);
  const report={webpage:preview.fingerprint(),browser:browser.version(),gpu:gpuName,actual,maxAA,
   screenshots,exported,card:true,auto,errors};
  fs.writeFileSync(path.join(out,'verification.json'),JSON.stringify(report,null,2)+'\n');
  console.log('PASS 00 SVS editor and headless API',auto)
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
