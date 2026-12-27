// Exercises the actual maker UI in Tests/Release/maker.cjs. No user assets or saves.
const assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs');
const profile={format:'charaAuto.Profile',version:1,values:{body0:.5,body1:.5,body2:.5},bindings:[
 {slot:'base',key:'body0',kind:'position',axis:'y',target:'Pivot',low:-.1,center:0,high:.2},
 {slot:'base',key:'body1',kind:'morph',target:0,curve:[[0,0],[.125,.8],[.25,0],[.5,0],[1,0]]},
 {slot:'base',key:'body2',kind:'scale',axis:'x',target:'Pivot',low:1,center:1,high:1}
]};
async function idle(page){
 await page.waitForFunction(()=>!document.querySelector('#app').inert);
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
}
async function debugTools(page){
 await page.click('#settings-open');
 await page.click('#popover [data-act=debug-tools]');
 await page.waitForSelector('#maker-dock [data-layer=L0]');
 await idle(page)
}
async function validate(page){
 await page.click('[data-act=validate-scene]');
 await page.waitForSelector('#dialog .scene-validation');
 await idle(page);
 assert.ok(await page.locator('#modal').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
}
async function download(page,action){
 const pending=page.waitForEvent('download');
 await page.click('[data-act='+action+']');
 const file=await pending;
 assert.equal(await file.failure(),null);
 await idle(page);
 return fs.readFileSync(await file.path())
}
const report=async page=>JSON.parse(await download(page,'save-validation'));
async function reference(page,buffer){
 await page.setInputFiles('#validation-file',{name:'frame.png',mimeType:'image/png',buffer});
 await idle(page)
}
async function empty(page,out){
 await validate(page);
 const info=await report(page);
 assert.equal(info.format,'charaAuto.SceneValidation');
 assert.equal(info.parts.length,0);
 assert.equal(info.render.pixels,0);
 assert.equal(info.render.triangles,0);
 assert.equal(info.body.channels.length,44);
 assert.equal(info.isDefault,false);
 assert.equal(info.comparison,null);
 assert.equal(await page.locator('#validation-frame').count(),0);
 fs.mkdirSync(path.join(out,'validation'),{recursive:true});
 fs.writeFileSync(path.join(out,'validation/empty.json'),JSON.stringify(info,null,2)+'\n');
 await page.keyboard.press('Escape')
}
async function exercise(page,out){
 await debugTools(page);
 const unchanged=await page.locator('#maker-camera-info').textContent();
 await validate(page);
 const info=await report(page);
 const {body,render,materials}=info;
 assert.equal(info.isDefault,true);
 assert.equal(info.foundation.ready,true);
 assert.equal(body.linked,3);
 assert.equal(body.responding,2);
 assert.equal(body.samples,24);
 assert.equal(body.resetError,0);
 const [bone,key,flat]=['body0','body1','body2'].map(k=>body.channels.find(c=>c.key===k));
 assert.ok(Math.abs(bone.max-.2)<1e-5);
 assert.equal(bone.probes.length,5);
 assert.equal(key.probes.length,6);
 assert.ok(key.probes.find(p=>p.value===.125).max>.25);
 assert.equal(key.probes.filter(p=>p.moved).length,1);
 assert.equal(flat.max,0);
 assert.equal(materials.items.length,2);
 assert.deepEqual(materials.issues,[]);
 assert.ok(materials.items.every(m=>m.maps.some(t=>t.channel==='map')));
 assert.ok(render.webgl.includes('WebGL 2'));
 assert.equal(render.triangles,24);
 assert.ok(render.pixels>1000&&render.pixels<render.width*render.height);
 assert.equal(info.comparison,null);
 const initial=await download(page,'save-frame');
 await reference(page,initial);
 const same=(await report(page)).comparison;
 assert.equal(same.changed,0);assert.equal(same.mae,0);assert.equal(same.rmse,0);
 await page.keyboard.press('Escape');await idle(page);
 assert.equal(await page.locator('#maker-camera-info').textContent(),unchanged);
 await validate(page);
 assert.deepEqual(await download(page,'save-frame'),initial,'Validation changed the rendered frame');
 await page.keyboard.press('Escape');
 await require('../Shared/preview.cjs').showCamera(page);
 await page.click('[data-camera=angle]');await idle(page);
 await validate(page);await reference(page,initial);
 const other=(await report(page)).comparison;
 assert.ok(other.changed>1000&&other.rmse>=other.mae&&other.mae>0);
 await page.locator('#modal').evaluate(el=>el.scrollTop=0);
 await page.locator('#dialog').screenshot({path:path.join(out,'validation/scene.png'),animations:'disabled'});
 await page.keyboard.press('Escape');
 await page.setViewportSize({width:390,height:844});await idle(page);
 if(!await page.locator('#maker-debug-back').isVisible())await debugTools(page);
 await validate(page);await reference(page,initial);
 assert.match(await page.locator('#notice').innerText(),/同尺寸/);
 assert.equal((await report(page)).comparison,null);
 await page.keyboard.press('Escape');
 assert.ok(await page.locator('#dirty').isHidden());
 fs.writeFileSync(path.join(out,'validation/scene.json'),JSON.stringify({
  passed:true,svsVerified:false,scope:'临时校准几何体，未使用人物。相同帧和不同机位只验证比对工具。',
  probe:info,sameFrame:same,changedCamera:other,wrongSizeRejected:true,repeatFrameIdentical:true
 },null,2)+'\n');
 await page.context().close()
}
module.exports={profile,debugTools,empty,exercise};
