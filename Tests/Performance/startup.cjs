// Each visit gets an empty IndexedDB and HTTP cache. Start the server before timing.
const {chromium}=require('../Shared/deps.cjs')('playwright');
const {web,site,personalZip,outputPath}=require('../../Packaging/paths.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const {start}=require('../../SSS/dev.cjs');
const label=process.argv[2]??'current';
assert.match(label,/^[a-z0-9-]+$/);
const output=path.resolve(__dirname,'../Reports/sss/0000/performance');
// Mount the static build below a prefix to catch accidental root-relative URLs.
async function serveSite(){
 const types={html:'text/html',css:'text/css',js:'text/javascript',png:'image/png',mp3:'audio/mpeg'};
 const server=require('node:http').createServer((req,res)=>{
  const name=req.url.slice('/SSS/'.length)||'index.html';
  if(!req.url.startsWith('/SSS/')||!/^((index\.html)|(app\/charaAuto\.(css|js))|(app\/library\/[a-f0-9]{64}\.(bin|png|mp3)))$/.test(name)){
   res.writeHead(404).end();return
  }
  const file=outputPath(path.join(path.dirname(site),name));
  if(!fs.existsSync(file)){res.writeHead(404).end();return}
  res.writeHead(200,{'Content-Length':fs.statSync(file).size,'Content-Type':types[name.split('.').pop()]??'application/octet-stream'});
  fs.createReadStream(file).pipe(res)
 });
 await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
 return {url:'http://127.0.0.1:'+server.address().port+'/SSS/',close(){server.close();server.closeAllConnections()}}
}
async function visit(browser,url){
 const context=await browser.newContext({viewport:{width:1920,height:1080},deviceScaleFactor:1,reducedMotion:'reduce'});
 try{
  const page=await context.newPage(),errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.on('response',r=>{if(r.status()>=400)errors.push(r.url()+' '+r.status())});
  await page.addInitScript(()=>{
   const observer=new MutationObserver(()=>{
    if(document.body?.dataset.ready==='yes'&&!document.getElementById('app').inert){
     window.startupMs=performance.now();observer.disconnect()
    }
   });
   observer.observe(document,{subtree:true,attributes:true,attributeFilter:['data-ready','inert']})
  });
  await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForFunction(()=>window.startupMs,{},{timeout:60000});
  assert.deepEqual(errors,[]);
  assert.equal(await page.inputValue('#maker-shading'),'svs');
  assert.ok(await page.isHidden('#maker-missing'));
  return await page.evaluate(()=>{
   const nav=performance.getEntriesByType('navigation')[0];
   const requests=performance.getEntriesByType('resource').filter(r=>r.name.startsWith('http'));
   return {readyMs:Math.round(window.startupMs),domMs:Math.round(nav.domContentLoadedEventEnd),
    bytes:requests.reduce((s,r)=>s+r.encodedBodySize,nav.encodedBodySize),requests:requests.length+1,
    heap:performance.memory?.usedJSHeapSize,title:document.querySelector('#title').textContent}
  })
 }finally{await context.close()}
}
async function benchmark(){
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-precise-memory-info']});
 let dev,staticHost;
 try{
  dev=await start(0);
  const result={chrome:browser.version(),html:fs.statSync(web).size,windows:fs.statSync(personalZip).size};
  const urls={dev:dev.url,offline:pathToFileURL(web).href};
  if(fs.existsSync(site)){staticHost=await serveSite();urls.site=staticHost.url}
  for(const [name,url] of Object.entries(urls)){
   const runs=[];
   for(let i=0;i<3;i++){
    const sample=await visit(browser,url);
    assert.match(sample.title,/00/);
    runs.push(sample);
   }
   result[name]={runs,medianMs:runs.map(r=>r.readyMs).sort((a,b)=>a-b)[1]};
   console.log(name,result[name]);
  }
  fs.mkdirSync(output,{recursive:true});
  fs.writeFileSync(path.join(output,'startup-'+label+'.json'),JSON.stringify(result,null,2)+'\n')
 }finally{staticHost?.close();await browser.close();await dev?.close()}
}
benchmark().catch(e=>{console.error(e);process.exitCode=1});
