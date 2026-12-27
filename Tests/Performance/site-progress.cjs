// Run after build:site. The real release loads under a Pages-style prefix.
const {chromium}=require('../Shared/deps.cjs')('playwright');
const {site,outputPath}=require('../../Packaging/paths.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const http=require('node:http'),{setTimeout:delay}=require('node:timers/promises');
const prefix='/SSStudio/',file=name=>outputPath(path.join(path.dirname(site),name));

async function serve(){
 const editor='app/charaAuto.js',script=fs.readFileSync(file(editor),'utf8');
 const start=JSON.parse(script.split('/*CA_FOUNDATION*/')[1].split('/*CA_END*/')[0]);
 const bundles=[start.startupRuntime.url,start.svsShaders.portrait.imagePack.url,editor];
 const types={html:'text/html',css:'text/css',js:'text/javascript',png:'image/png',mp3:'audio/mpeg'};
 const state={mode:'cold',requests:bundles.map(()=>0),bundles};
 const server=http.createServer(async(req,res)=>{
  const pathname=new URL(req.url,'http://localhost').pathname,name=pathname.slice(prefix.length)||'index.html';
  // Eliminate HTTP cache hits so a warm visit must actually use CacheStorage.
  res.setHeader('Cache-Control','no-store');
  if(!pathname.startsWith(prefix)||!/^(index\.html|app\/charaAuto\.(js|css)|app\/library\/[a-f0-9]{64}\.(bin|png|mp3))$/.test(name)||
     !fs.existsSync(file(name))){res.writeHead(404).end();return}
  const index=bundles.indexOf(name);
  if(index>=0)state.requests[index]++;
  if(index===0&&(state.requests[0]===1||state.mode==='down')){res.writeHead(503).end();return}
  const size=fs.statSync(file(name)).size;
  res.writeHead(200,{'Content-Length':size,'Content-Type':types[name.split('.').pop()]??'application/octet-stream'});
  if(state.mode==='cold'&&index>=0){
   // Spread the large downloads across several ETA updates, independently of CPU speed.
   for await(const chunk of fs.createReadStream(file(name),{highWaterMark:Math.ceil(size/40)})){
    if(res.destroyed)return;
    res.write(chunk);
    await delay(120)
   }
   res.end()
  }else fs.createReadStream(file(name)).pipe(res)
 });
 await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
 return Object.assign(state,{url:'http://127.0.0.1:'+server.address().port+prefix,
  close(){server.close();server.closeAllConnections()}})
}

// Observe the actual GPU fence used by Stage.firstFrame and the visible meter,
// including short-lived percentages that Playwright polling could miss.
function observe(){
 const samples=window.samples=[];
 const proto=WebGL2RenderingContext.prototype,wait=proto.clientWaitSync;
 let frame=false;
 proto.clientWaitSync=function(...args){
  const result=wait.apply(this,args);
  if(this.canvas.closest?.('#stage')&&(result===this.ALREADY_SIGNALED||result===this.CONDITION_SATISFIED))frame=true;
  return result
 };
 const get=id=>document.getElementById('guide-'+id);
 const text=id=>get(id)?.textContent.trim()??'';
 const observer=new MutationObserver(()=>{
  const bar=get('progress');
  if(!bar||!bar.hasAttribute('aria-valuenow'))return;
  const sample={value:Number(bar.getAttribute('aria-valuenow')),percent:text('percent'),
   size:text('size'),eta:text('eta'),stage:text('status'),hint:text('hint'),frame};
  if(Object.keys(sample).some(key=>sample[key]!==samples.at(-1)?.[key])){
   sample.visible=bar.getClientRects().length>0;
   // With reduced motion the painted bar must track the stated percentage.
   if(sample.visible)sample.scale=new DOMMatrixReadOnly(getComputedStyle(bar,'::after').transform).a;
   samples.push(sample)
  }
  if(document.body.dataset.ready==='yes')observer.disconnect()
 });
 observer.observe(document,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['aria-valuenow','data-ready']})
}

async function ready(page){
 await page.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.getElementById('app').inert||
  document.querySelector('#guide-retry')?.getClientRects().length);
 assert.equal(await page.getAttribute('body','data-ready'),'yes',await page.textContent('#guide-status'));
 assert.equal(await page.inputValue('#maker-shading'),'svs');
 assert.ok(await page.isHidden('#maker-missing'));
 assert.ok(await page.isHidden('#notice.bad'));
 const samples=await page.evaluate(()=>window.samples);
 assert.ok(samples.length,'Missing progress bar');
 assert.equal(samples[0].value,0);
 assert.equal(samples.at(-1).value,100);
 assert.ok(samples.some(s=>s.visible&&s.value===100),'Completion was never shown');
 for(const [i,s] of samples.entries()){
  assert.equal(s.percent,s.value+'%');
  assert.ok(s.value>=0&&s.value<=100&&(!i||s.value>=samples[i-1].value),'Progress reversed or out of range');
  if(s.value===100)assert.ok(s.frame,'100% before first frame completed')
 }
 return samples
}

async function test(){
 const server=await serve();
 let browser;
 try{
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
  const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  const page=await context.newPage(),errors=[];
  page.setDefaultTimeout(90000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(observe);
  await page.goto(server.url,{waitUntil:'domcontentloaded'});
  const cold=await ready(page);
  assert.deepEqual(server.requests,[2,1,1],'Only the 503 bundle should retry');
  assert.ok(cold.some(s=>s.visible&&s.hint.includes('重试')),'Missing retry feedback');
  const partial=cold.filter(s=>s.visible&&s.value>0&&s.value<100);
  const stages=new Set(partial.map(s=>s.stage)),percent=new Set(partial.map(s=>s.value));
  const sizes=partial.map(s=>s.size.match(/([\d.]+)\s*\/\s*([\d.]+)\s*MB/)).filter(Boolean);
  const amounts=new Set(sizes.map(m=>m[1]));
  const etas=new Set(partial.map(s=>s.eta).filter(t=>/预计还需.*\d/.test(t)));
  assert.ok(stages.size>=3&&[...stages].some(t=>t.includes('绘制')),'Missing startup stages');
  assert.ok(percent.size>5&&amounts.size>5,'Missing incremental percent or MB readings');
  assert.ok(partial.every(s=>Math.abs(s.scale*100-s.value)<.01),'Bar width and percentage disagree');
  assert.ok(sizes.every(([,loaded,total],i)=>total===sizes[0][2]&&Number(loaded)<=Number(total)&&
    (!i||Number(loaded)>=Number(sizes[i-1][1]))),'Inconsistent resource sizes');
  assert.equal(sizes.at(-1)[1],sizes.at(-1)[2],'Not all measured bytes arrived');
  assert.ok(etas.size>=2,'Missing changing ETA: '+[...new Set(partial.map(s=>s.eta))]);
  console.log('PASS cold, one 503 retried, first frame before 100%',{percent:percent.size,MB:sizes.at(-1)[2],eta:[...etas],stages:[...stages]});

  await page.waitForFunction(async urls=>(await Promise.all(urls.map(url=>caches.match(url)))).every(Boolean),
   server.bundles,{timeout:10000});
  server.mode='warm';
  await page.reload({waitUntil:'domcontentloaded'});
  const warm=await ready(page);
  assert.ok(warm.some(s=>s.visible&&s.hint.includes('缓存')),'Missing cache feedback');
  assert.deepEqual(server.requests,[2,1,1],'Warm visit re-downloaded cached bundles');
  console.log('PASS warm, editor and both startup bundles reused without HTTP cache');

  // Damage the cached runtime without changing its length, then simulate an outage.
  await page.evaluate(async url=>{
   for(const key of await caches.keys()){
    const cache=await caches.open(key),hit=await cache.match(url);
    if(!hit)continue;
    const bytes=new Uint8Array(await hit.arrayBuffer());
    bytes[0]^=1;
    await cache.put(url,new Response(bytes))
   }
  },server.bundles[0]);
  server.mode='down';
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('#guide-retry').waitFor();
  assert.ok(server.requests[0]>3,'Expected automatic retry before giving up');
  assert.ok(await page.evaluate(()=>document.body.dataset.ready!=='yes'&&window.samples.every(s=>s.value<100)));
  server.mode='recovered';
  await Promise.all([page.waitForEvent('domcontentloaded'),page.click('#guide-retry')]);
  await ready(page);
  assert.deepEqual(errors,[]);
  console.log('PASS damaged cache and persistent 503, no false completion, manual reload recovered')
 }finally{server.close();await browser?.close()}
}
test().catch(error=>{console.error(error);process.exitCode=1});
