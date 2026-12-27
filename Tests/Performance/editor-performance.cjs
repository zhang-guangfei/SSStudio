const deps=require('../Shared/deps.cjs');
const preview=require('../Shared/preview.cjs');
// Exercise the dev server or --release in a clean browser context.
// No app internals or renderer readbacks in the timed path.
const {chromium}=deps('playwright'),fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),out=path.join(root,'Tests/Reports/sss/0000/editor-performance');
const sha=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
const label=process.argv[2]||'current';
assert.match(label,/^[a-z0-9-]+$/);
function stats(arr){
 const a=arr.slice().sort((a,b)=>a-b),round=n=>+n.toFixed(2);
 return {mean:round(a.reduce((x,y)=>x+y)/a.length),median:round(a[Math.floor(a.length/2)]),p95:round(a[Math.ceil(.95*a.length)-1]),n:a.length}
}
function instrument(){
 const q=window.measure={clone:0,json:0,draws:0,cpu:0,frames:0};
 const raf=window.tick=requestAnimationFrame.bind(window);
 window.requestAnimationFrame=fn=>raf(t=>{
  const start=performance.now(),before=q.draws;
  fn(t);
  if(q.draws!==before){q.frames++;q.cpu+=performance.now()-start}
 });
 for(const [obj,k,field] of [[window,'structuredClone','clone'],[JSON,'stringify','json']]){
  const fn=obj[k];
  obj[k]=function(...args){
   if(!args[0]?.bindings?.length)return fn.apply(this,args);
   const start=performance.now();try{return fn.apply(this,args)}finally{q[field]+=performance.now()-start}
  }
 }
 for(const k of ['drawElements','drawArrays']){
  const proto=WebGL2RenderingContext.prototype,fn=proto[k];
  proto[k]=function(...args){q.draws++;return fn.apply(this,args)}
 }
}
async function main(){
 const reducedMotion=process.argv.includes('--motion')?'no-preference':'reduce';
 const report={webpage:preview.fingerprint(),reducedMotion,viewport:{width:1600,height:1000},errors:[],tests:{}};
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  report.browser=browser.version();
  const p=await browser.newPage({viewport:report.viewport,reducedMotion});
  p.setDefaultTimeout(60000);
  p.on('pageerror',e=>report.errors.push(e.message));
  p.on('console',e=>{if(e.type()==='error'||/GL_INVALID/.test(e.text()))report.errors.push(e.text().slice(0,200))});
  p.on('dialog',d=>d.accept());
  await p.addInitScript(instrument);
  const ready=async()=>{
   await p.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.querySelector('#app').inert);
   await p.evaluate(()=>new Promise(ok=>tick(()=>tick(ok))));
   assert.deepEqual(report.errors,[]);
   const bad=p.locator('#notice.bad:visible');if(await bad.count())throw Error(await bad.textContent())
  };
  await p.goto((await preview.url(browser)));await ready();
  report.startup=await p.evaluate(()=>{
   const g=document.querySelector('#stage canvas').getContext('webgl2');
   return {gpu:g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),ms:Math.round(performance.now())}
  });
  console.log(report.startup);
  await preview.showCamera(p);await p.click('[data-camera=front]');await ready();
  const click=async s=>{await p.locator(s).first().click();await ready()};
  function summarize(name,samples){
   const result=report.tests[name]=Object.fromEntries(Object.keys(samples[0]).map(k=>[k,stats(samples.map(s=>s[k]))]));
   console.log(name,JSON.stringify(result))
  }
  async function drag(name,key,from,to){
   const rows=await p.evaluate(async({key,from,to})=>{
    const input=document.querySelector('input[type=range][data-edit="'+key+'"]');
    if(!input||input.disabled)throw Error('missing slider '+key);
    const next=()=>new Promise(ok=>tick(ok)),rows=[];
    await next();
    for(let i=0;i<51;i++){
     input.value=String(from+(to-from)*((i%17)/16));
     const q={...measure},t=performance.now();
     input.dispatchEvent(new Event('input',{bubbles:true}));
     const inputMs=performance.now()-t;
     await next();
     const dt=performance.now()-t;
     if(i%17>=2)rows.push({dt,inputMs,...Object.fromEntries(Object.keys(q).map(k=>[k,measure[k]-q[k]]))})
    }
    input.dispatchEvent(new Event('change',{bubbles:true}));
    return rows
   },{key,from,to});
   await ready();
   assert.ok(rows.filter(r=>r.frames>0).length>=42,'slider did not draw '+key);
   summarize(name,rows);
   await click('#undo')
  }
  await click('#maker-controls [data-camera=head]');
  await drag('face','value:face0',.25,.57);
  await click('[data-maker-tab=body]');await click('[data-maker-group="全身"]');
  await drag('body','value:body0',.32,.68);
  await click('#pv-open');await click('[data-pv-tab=light]');
  await drag('light','light:azimuth',-42,42);
  await p.keyboard.press('Escape');await ready();
  await click('[data-maker-tab=clothes]');
  const changes=[];
  for(const i of [1,2,0,1,2,0,1,2,0]){
   const row=await p.evaluate(async i=>{
    const b=document.querySelector('#maker-content [data-coordinate="'+i+'"]');
    const q={...measure},t=performance.now();b.click();
    do{await new Promise(ok=>tick(ok))}while(document.querySelector('#app').inert&&performance.now()-t<20000);
    await new Promise(ok=>tick(ok));
    return {dt:performance.now()-t,...Object.fromEntries(Object.keys(q).map(k=>[k,measure[k]-q[k]]))}
   },i);
   await ready();
   assert.equal(await p.getAttribute('#maker-content [data-coordinate="'+i+'"]','aria-pressed'),'true');
   changes.push(row)
  }
  summarize('outfitFirst',changes.slice(0,3));summarize('outfitWarm',changes.slice(3));
  report.outfitMs=changes.map(r=>+r.dt.toFixed(2));
  assert.equal(preview.fingerprint(),report.webpage);
  fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,label+'.json'),JSON.stringify(report,null,2)+'\n')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
