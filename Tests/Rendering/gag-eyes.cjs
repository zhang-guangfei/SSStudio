const deps=require('../Shared/deps.cjs');
const preview=require('../Shared/preview.cjs');
const matching=require('../Shared/same-frame.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=deps('playwright');
const root=path.resolve(__dirname,'../..'),dir=path.join(root,'Tests/Reports/sss/0000/eyes');
const sha=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
async function run(){
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const errors=[],frames={};
 try{
  const p=await browser.newPage({viewport:{width:1600,height:940},reducedMotion:'reduce'});
  p.setDefaultTimeout(60000);
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error'||/GL_INVALID|WebGL:|texture units/.test(m.text()))errors.push(m.text().slice(0,270))});
  p.on('dialog',d=>d.accept());
  async function ready(){
   await p.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.querySelector('#app').inert);
   await p.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))));
   assert.deepEqual(errors,[]);
   if(await p.locator('#notice.bad:visible').count())throw Error(await p.textContent('#notice'))
  }
  async function click(q){await p.locator(q).first().click();await ready()}
  const change=async(k,v)=>{
   const el=p.locator('#pv-panel [data-edit="facials:'+k+'"]');
   if(k==='eyes')await el.selectOption(String(v));else await el.fill(String(v));
   await ready()
  };
  const capture=async name=>{
   const box=await p.locator('#stage canvas').boundingBox();
   const clip={x:Math.round(box.x+box.width/2-240),y:Math.round(box.y+box.height/2-250),width:480,height:500};
   await p.mouse.move(0,0);
   const image=await p.screenshot({clip});
   fs.writeFileSync(path.join(dir,name+'.png'),image);frames[name]=sha(image);
   return image
  };
  fs.mkdirSync(dir,{recursive:true});
  await p.goto((await preview.url(browser)));await ready();
  await click('[data-maker-tab=face]');await click('[data-maker-group="脸部轮廓"]');
  await preview.showCamera(p);
  await click('#maker-controls [data-camera=head]');await click('#pv-open');await click('[data-pv-tab=face]');
  const png=deps('pngjs').PNG;
  function sameFrame(first,second){
   if(frames[first]===frames[second])return;
   const [a,b]=[first,second].map(name=>fs.readFileSync(path.join(dir,name+'.png')));
   assert.ok(matching(a,b),first+' and '+second+' differ')
  }
  function assertEyes(buffer){
   const {data,width}=png.sync.read(buffer);
   // The inward-facing tips are near the nose, the two arms near the temples.
   for(const side of [-1,1]){
    const stroke=(a,b,c,d)=>{
     let n=0;
     for(let x=a;x<b;x++)for(let y=c;y<d;y++){
      const i=4*(y*width+240+side*x);
      if(data[i]<125&&data[i+1]<95&&data[i+2]<95)n++
     }
     return n
    };
    assert.ok(stroke(68,106,305,326)>230,'missing inner tip');
    assert.ok(stroke(120,154,280,307)>225&&stroke(120,154,327,359)>150,'incomplete eye');
    assert.ok(stroke(120,152,310,322)<48,'unexpected iris')
   }
  }
  const save=async sel=>{
   await click('#header [data-act=export]');
   const [dl]=await Promise.all([p.waitForEvent('download'),click('#popover '+sel)]);
   const body=fs.readFileSync(await dl.path());await dl.delete();return body
  };
  // Startup uses a partial smile. Compare the explicit natural pose to itself.
  await capture('preset');await change('eyes',0);await capture('natural');
  await change('eyes',10);assertEyes(await capture('gag'));
  assert.equal(await p.locator('#pv-panel [data-edit="facials:eyeOpen"]').count(),0);
  await click('#undo');await capture('undo');sameFrame('natural','undo');
  await click('#redo');assertEyes(await capture('redo'));sameFrame('gag','redo');
  await change('eyes',0);await capture('restored');sameFrame('natural','restored');
  await change('eyeOpen',.33);await change('eyes',10);assertEyes(await capture('reduced'));
  await change('eyes',0);assert.equal(await p.inputValue('#pv-panel [data-edit="facials:eyeOpen"]'),'0.33');
  await change('eyeOpen',1);await change('eyes',10);
  await click('[data-act=head-kind][data-ref="1"]');assertEyes(await capture('gag-2'));
  await p.selectOption('#maker-shading','mtoon');await ready();assertEyes(await capture('gag-mtoon'));
  await p.selectOption('#maker-shading','svs');await ready();
  await p.keyboard.press('Escape');await ready();
  const doc=JSON.parse(await save('[data-act=save-project]'));
  assert.equal(doc.facials.eyes,10);
  const glb=await save('[data-act=save-model][data-ref=glb]');
  const json=JSON.parse(glb.subarray(20,20+glb.readUInt32LE(12)));
  const eye=json.nodes.find(n=>n.name==='cf_O_gag_eye_00');
  assert.ok(eye&&json.skins[eye.skin]);
  assert.ok(!json.nodes.some(n=>/^cf_O_(?:hitomi_[LR]|eyelid|eyelash_up)$/.test(n.name)));
  const prim=json.meshes[eye.mesh].primitives[0];
  assert.equal(json.accessors[prim.indices].count,416*3);
  assert.ok(json.materials[prim.material].pbrMetallicRoughness.baseColorTexture);
  // Round-trip a charaAuto PNG through the actual picker after switching away.
  const card=await save('[data-act=save-card]');
  await click('#pv-open');await click('[data-pv-tab=face]');await change('eyes',0);
  await p.keyboard.press('Escape');await ready();
  await click('#header [data-act=import]');
  const [picker]=await Promise.all([p.waitForEvent('filechooser'),p.click('#popover [data-act=card]')]);
  await picker.setFiles({name:'eye.chara.png',mimeType:'image/png',buffer:card});await ready();
  const restored=JSON.parse(await save('[data-act=save-project]'));
  assert.equal(restored.facials.eyes,10);assert.equal(restored.sv.face.headId,1);
  await click('#maker-controls [data-camera=head]');
  assertEyes(await capture('card-reload'));
  const box=await p.locator('#stage canvas').boundingBox();
  await p.mouse.move(box.x+box.width/2,box.y+box.height/2);await p.mouse.down();
  await p.mouse.move(box.x+box.width/2+box.height/12,box.y+box.height/2,{steps:12});
  await p.mouse.up();await ready();await capture('oblique');
  assert.notEqual(frames['card-reload'],frames.oblique);
  const blink=await p.evaluate(async()=>{
   const c=await charaAuto.createCharacter('0000');
   const shot=async t=>{
    c.sample(t);
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256',await (await c.capture('front')).arrayBuffer()))].join()
   };
   try{
    c.setMotion({id:'blink'});c.setFacials({eyes:10});await c.update();
    const a=await shot(0),b=await shot(1);
    c.setFacials({eyes:0});await c.update();
    const d=await shot(0),e=await shot(1);
    return {fixed:a===b,blinkRestored:d!==e,distinct:a!==d&&a!==e}
   }finally{c.dispose()}
  });
  assert.ok(Object.values(blink).every(Boolean));assert.deepEqual(errors,[]);
  const result={webpage:preview.fingerprint(),frames,errors,blink,roundtrip:true,triangles:416};
  fs.writeFileSync(path.join(dir,'verification.json'),JSON.stringify(result,null,2)+'\n');
  console.log('PASS eye 10, both heads, SVS/MToon, undo, reopening, blink isolation, textured GLB');
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
