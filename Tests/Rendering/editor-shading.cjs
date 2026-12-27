const deps=require('../Shared/deps.cjs');
const preview=require('../Shared/preview.cjs');
// Exercise the released offline editor and the capture path without any
// renderer hooks. Store only the upper body and the shirt hem in the report.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=deps('playwright'),{PNG}=deps('pngjs');
const root=path.resolve(__dirname,'../..');
const out=path.join(root,'Tests/Reports/sss/0000/editor-performance');
const sha=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
// Offsets from the front view's horizontal centre, in units of frame height.
// Keep both forearms separate from the sleeves; exclude the head and hair.
const regions={forearms:[.096,.15,.34,.397],shirtEdges:[.034,.069,.313,.359],
 shirtInterior:[0,.031,.269,.353],abdomen:[0,.047,.349,.4]};
// Interior of the dark V-shaped lining, away from the expanding lapels.
// The calibrated SVS palette includes blue-violet fabric and a skin edge in
// this small projection, so the check intentionally measures a dark majority
// and rejects the old all-white regression instead of assuming every pixel is
// black.
const lining=[-.008,.008,.269,.277];
function liningPixels({width:w,height:h,data}){
 const [left,right,top,bottom]=lining;
 let total=0,dark=0,white=0;
 for(let y=Math.round(h*top);y<Math.round(h*bottom);y++){
  for(let x=Math.round(w/2+h*left);x<Math.round(w/2+h*right);x++){
   const k=4*(y*w+x);
   if(Math.max(data[k],data[k+1],data[k+2])<90)dark++;
   if(Math.min(data[k],data[k+1],data[k+2])>250)white++;
   total++
  }
 }
 return {total,dark,white}
}
function difference(a,b,[left,right,top,bottom]){
 const {height:h,width:w}=a;
 assert.equal(b.width,w);assert.equal(b.height,h);
 let total=0,changed=0,sum=0,peak=0;
 for(let y=Math.round(h*top);y<Math.round(h*bottom);y++){
  for(let x=Math.floor(w/2-h*right);x<Math.ceil(w/2+h*right);x++){
   if(Math.abs(x-w/2)<left*h)continue;
   let max=0;
   for(let k=4*(y*w+x),i=k;i<k+3;i++)max=Math.max(max,Math.abs(a.data[i]-b.data[i]));
   peak=Math.max(peak,max);sum+=max;total++;if(max>=2)changed++
  }
 }
 return {total,changed,meanMaxRGB:+(sum/total).toFixed(4),peak}
}
// The reported failure was a raised, flat rectangle of skin in the centre
// of a white shirt. Check the median first continuous skin row on either
// side of the placket versus the left and right hem of this preset.
function hem(img){
 const {height:h,width:w,data}=img;
 function sample(from,to){
  const rows=[];
  for(let x=Math.round(w/2+h*from);x<Math.round(w/2+h*to);x++){
   let run=0;
   for(let y=Math.round(h*.338);y<Math.round(h*.425);y++){
    const k=4*(y*w+x);
    run=data[k]-data[k+2]>16&&data[k]-data[k+1]>10?run+1:0;
    if(run===3){rows.push(y-2);break}
   }
  }
  assert.ok(rows.length>.6*(to-from)*h,'cannot locate shirt hem '+from+' '+rows.length);
  return rows.sort((a,b)=>a-b)[Math.floor(rows.length/2)]
 }
 const left=sample(-.04,-.03),right=sample(.03,.04),middle=sample(-.016,.016);
 return {left,middle,right,raisedPixels:(left+right)/2-middle}
}
function crop(img,halfWidth,top,bottom){
 const {height:h,width:w}=img;
 const x=Math.round(w/2-h*halfWidth),y=Math.round(h*top);
 const png=new PNG({width:Math.round(h*halfWidth*2),height:Math.round(h*bottom)-y});
 PNG.bitblt(img,png,x,y,png.width,png.height,0,0);
 return PNG.sync.write(png)
}
async function run(){
 const report={webpage:preview.fingerprint(),viewport:{width:1600,height:1000},scale:2,
  regions,lining:{region:lining},shadow:{},outline:{},images:{},errors:[]};
 const browser=await chromium.launch({channel:'chrome',headless:true,args:process.env.SSS_GPU==='1'?[]:
  ['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
  report.browser=browser.version();
  const p=await browser.newPage({viewport:report.viewport,deviceScaleFactor:report.scale,reducedMotion:'reduce'});
  p.setDefaultTimeout(90000);
  p.on('dialog',d=>d.accept());
  p.on('pageerror',e=>report.errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error'||/GL_INVALID|WebGL:|texture units/i.test(m.text()))report.errors.push(m.text().slice(0,500))});
  async function ready(){
   await p.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.querySelector('#app').inert);
   await p.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))));
   assert.deepEqual(report.errors,[]);
   const error=p.locator('#notice.bad:visible');
   if(await error.count())throw Error(await error.textContent())
  }
  async function click(s){await p.locator(s).first().click();await ready()}
  async function capture(){
   const [file]=await Promise.all([p.waitForEvent('download'),p.locator('[data-act=capture]').first().evaluate(el=>el.click())]);
   try{await ready();return PNG.sync.read(fs.readFileSync(await file.path()))}finally{await file.delete()}
  }
  function save(label,png){
   const name='shirt-52-'+label+'.png';
   fs.writeFileSync(path.join(out,name),png);report.images[name]=sha(png)
  }
  const slider='#pv-panel [data-edit="light:outline"]',shadow='#pv-panel [data-edit="shadow:mode"]';
  async function width(n){
   await p.locator(slider).fill(String(n));await ready();
   assert.equal(await p.inputValue(slider),String(n))
  }
  await p.goto((await preview.url(browser)));await ready();
  report.gpu=await p.evaluate(()=>{
   const g=document.querySelector('#stage canvas').getContext('webgl2');
   return g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
  });
  assert.equal(await p.inputValue('#maker-shading'),'svs');
  await click('#maker-nav [data-maker-tab=clothes]');await click('[data-maker-group=top]');
  const shirt=p.locator('#maker-content [data-act=wear][data-number="52"]');
  await shirt.click();await ready();assert.equal(await shirt.getAttribute('aria-pressed'),'true');
  report.shirt=await shirt.textContent();
  await preview.showCamera(p);
  await click('#maker-controls [data-camera=front]');
  await click('#pv-open');await click('[data-pv-tab=clothes]');
  for(const [slot,shown] of [['top',true],['innerBottom',true],['bottom',false]]){
   const selector='#pv-panel [data-act=visible][data-ref='+slot+']';
   if(await p.getAttribute(selector,'aria-pressed')!==String(shown))await click(selector);
   assert.equal(await p.getAttribute(selector,'aria-pressed'),String(shown))
  }
  await click('[data-pv-tab=theme]');await click('#theme-panel [data-act=background][data-ref=apple]');
  await click('[data-pv-tab=display]');
  report.status=await p.textContent('[data-svs-info]');
  assert.match(report.status,/实际 .*12 层.*SVS 上衣、内搭下装/);
  assert.equal(await p.inputValue(slider),'0');
  fs.mkdirSync(out,{recursive:true});
  const modes=['sharp','soft','blur','none'],frames={};
  for(const mode of modes){
   await p.selectOption(shadow,mode);await ready();
   assert.equal(await p.inputValue(shadow),mode);
   const frame=frames[mode]=await capture();
   save(mode,crop(frame,.156,.184,.398));
   for(const other of Object.keys(frames))if(other!==mode)
    report.shadow[other+'-'+mode]=difference(frame,frames[other],regions.shirtInterior)
  }
  const base=frames.sharp;
  report.dimensions=[base.width,base.height];
  report.lining.initial=liningPixels(base);
  save('hem',crop(base,.069,.316,.406));
  report.hem=hem(base);
  await p.selectOption(shadow,'sharp');await ready();
  for(const n of [1,3,0]){
   await width(n);
   const frame=await capture();
   if(n)save('outline-'+n,crop(frame,.156,.184,.398));
   report.lining[n]=liningPixels(frame);
   report.outline[n]=Object.fromEntries(Object.entries(regions).map(([key,r])=>[key,difference(base,frame,r)]))
  }
  assert.equal(report.webpage,preview.fingerprint(),'page changed during test');
  fs.writeFileSync(path.join(out,'editor-shading.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({status:report.status,shadow:report.shadow,outline:report.outline,hem:report.hem,lining:report.lining}));
  for(const [pair,diff] of Object.entries(report.shadow))assert.ok(diff.changed>20,'indistinguishable shirt shadows '+pair);
  for(const key of ['forearms','shirtEdges']){
   const d=report.outline;
   assert.equal(d[0][key].peak,0,'reset drift '+key);
   assert.ok(d[1][key].changed>20&&d[3][key].changed>d[1][key].changed,'outline width '+key)
  }
  assert.ok(report.hem.raisedPixels<base.height*.003,'shirt hem clipped by abdomen');
  for(const n of ['initial',0,1,3]){
   const {dark,total,white}=report.lining[n];
   assert.ok(dark>.35*total&&white<.05*total,'shirt lining lost at outline '+n)
  }
  console.log('PASS editor SVS shirt 52, shadow modes, body and clothing outlines, hem')
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
