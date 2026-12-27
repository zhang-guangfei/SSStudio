const deps=require('../Shared/deps.cjs');
const preview=require('../Shared/preview.cjs');
// In-memory development preview by default, or an offline page with --release.
// Inject only counters, no app hooks.
// One motion event per display callback. No readPixels or gl.finish() in timed frames.
const {chromium}=deps('playwright'),fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const target=path.join(root,'Tests/Reports/sss/0000/camera');
const label=process.argv[2]||'current';
assert.match(label,/^[a-z0-9-]+$/);
const width=Number(process.env.CAMERA_WIDTH||1920),height=Math.round(width*9/16);
const runs=Number(process.env.CAMERA_RUNS||3),frames=Number(process.env.CAMERA_FRAMES||60);
function stats(data){
 const a=data.slice().sort((a,b)=>a-b);
 const round=n=>+n.toFixed(2),pct=n=>a[Math.ceil(a.length*n)-1];
 return {mean:round(a.reduce((x,y)=>x+y,0)/a.length),median:round(pct(.5)),p95:round(pct(.95)),max:round(pct(1))}
}
function monitor(){
 // Restrict WebGL counters to the live viewport.
 const gl=WebGL2RenderingContext.prototype;
 const counters=window.counters={draws:0,blits:0,uploads:0,targets:0,cpu:0,submitted:0};
 for(const [name,field] of Object.entries({drawElements:'draws',drawArrays:'draws',blitFramebuffer:'blits',texSubImage2D:'uploads',bindFramebuffer:'targets'})){
  const fn=gl[name];
  gl[name]=function(...args){
   if(this.canvas===window.view)counters[field]++;
   return fn.apply(this,args)
  }
 }
 const raf=window.requestAnimationFrame.bind(window);
 window.raf=raf;
 window.requestAnimationFrame=fn=>raf(t=>{
  const before=counters.draws,t0=performance.now();fn(t);
  if(counters.draws>before){counters.cpu+=performance.now()-t0;counters.submitted++}
 });
}
async function main(){
 fs.mkdirSync(target,{recursive:true});
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',msg=>{if(msg.type()==='error'||/GL_INVALID/.test(msg.text()))errors.push(msg.text().slice(0,200))});
  await page.addInitScript(monitor);
  const ready=async()=>{
   await page.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.querySelector('#app').inert);
   await page.evaluate(()=>new Promise(ok=>raf(()=>raf(()=>raf(ok)))));
   assert.deepEqual(errors,[])
  };
  await page.goto((await preview.url(browser)));await ready();
  await preview.showCamera(page);
  const info=await page.evaluate(()=>{
   const canvas=window.view=document.querySelector('#stage canvas');
   const gl=canvas.getContext('webgl2');
   const gpu=gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
   const {x,y,width:w,height:h}=canvas.getBoundingClientRect();
   canvas.addEventListener('pointerdown',e=>window.pid=e.pointerId);
   return {gpu,width:canvas.width,height:canvas.height,x:Math.round(x+.5*w),y:Math.round(y+.52*h)}
  });
  const report={webpage:preview.fingerprint(),browser:browser.version(),window:[width,height],...info,runs,frames,measurements:{},errors};
  console.log(report.browser,info);
  const home=async()=>{
   await page.click('#maker-controls [data-camera=front]');await ready();
   await page.mouse.move(info.x,info.y)
  };
  async function measure(mode,button='left'){
   const rows=[],tests=[];
   for(let i=0;i<runs;i++){
    await home();await page.mouse.down({button});
    const result=await page.evaluate(async({x,y,frames,button})=>{
     const tick=()=>new Promise(ok=>raf(ok));
     const send=dx=>view.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,buttons:button==='left'?1:2,clientX:x+dx,clientY:y,pointerId:pid,pointerType:'mouse',isPrimary:true}));
     const hint=()=>document.querySelector('#maker-camera-info').textContent;
     const first=hint();
     await tick();send(60);await tick();const step=hint();
     for(let k=1;k<=18;k++){send(60+3*k);await tick()}
     const rows=[];
     for(let k=0;k<frames;k++){
      const start=performance.now(),prev={...counters};
      send(114-4*(k+1));await tick();
      rows.push({dt:performance.now()-start,...Object.fromEntries(Object.keys(counters).map(key=>[key,counters[key]-prev[key]]))})
     }
     return {first,step,rows,last:hint()}
    },{...info,frames,button});
    await page.mouse.up({button});
    const tail=await page.evaluate(async()=>{
     const start=performance.now(),before=counters.submitted;
     let mark=start,draw=before;
     while(performance.now()-start<1800&&performance.now()-mark<240){
      await new Promise(ok=>raf(ok));
      if(draw!==counters.submitted){draw=counters.submitted;mark=performance.now()}
     }
     return {extra:draw-before,lastDrawMs:Math.round(mark-start),final:document.querySelector('#maker-camera-info').textContent}
    });
    const samples=result.rows;delete result.rows;
    assert.ok(samples.filter(r=>r.submitted).length>=frames*.9,'Camera frames missing');
    rows.push(...samples);
    const run={...result,...tail,dt:stats(samples.map(r=>r.dt))};tests.push(run);
    console.log(mode,i+1,run.dt,tail.extra,tail.lastDrawMs,run.step)
   }
   const statsByKey=Object.fromEntries(Object.keys(rows[0]).map(k=>[k,stats(rows.map(r=>r[k]))]));
   report.measurements[mode]={...statsByKey,tests};
   console.log(mode,statsByKey);
   // Budget work rather than wall time, which depends on the display and GPU.
   // Full-body 00 uses 97 draws, including the pedestal depth pass. Drawing
   // the shadow proxies again in the colour pass raises that count to 115.
   if(mode==='svs'&&width===1920){
    assert.ok(statsByKey.draws.max<=100,'Unexpected extra draws in the default SVS orbit');
    assert.equal(statsByKey.uploads.max,0,'Camera-only movement reuploaded textures')
   }
  }
  await measure('svs');
  if(process.env.CAMERA_MATRIX){
   const change=async(k,v)=>{
    const s='#pv-panel [data-edit="light:'+k+'"]';
    if(v==null)await page.click(s);else await page.selectOption(s,v);
    await ready()
   };
   const panel=async()=>{await page.click('#pv-open');await page.click('[data-pv-tab=display]');await ready()};
   const hide=async()=>{await page.keyboard.press('Escape');await ready()};
   await panel();await change('svsSamples','1');await hide();await measure('single');
   await panel();await change('svsPost');await hide();await measure('singleRaw');
   await panel();await change('svsSamples','4');await hide();await measure('noPost')
  }
  if(!process.env.CAMERA_ONLY){
   await page.selectOption('#maker-shading','mtoon');await ready();await measure('mtoon')
  }
  assert.deepEqual(errors,[]);
  assert.equal(preview.fingerprint(),report.webpage);
  fs.writeFileSync(path.join(target,label+'.json'),JSON.stringify(report,null,2)+'\n')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
