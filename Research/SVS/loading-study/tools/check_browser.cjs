/* Read only the research pages, in an offline browser context. */
const {chromium}=require('playwright'),path=require('node:path'),fs=require('node:fs');
const assert=require('node:assert/strict'),{pathToFileURL,fileURLToPath}=require('node:url');
(async()=>{
 const root=path.resolve(__dirname,'..'),base=pathToFileURL(path.join(root,'index.html')).href;
 const b=await chromium.launch({channel:'chrome',headless:true});
 try{
  const p=await b.newPage({offline:true,viewport:{width:1440,height:1000}}),errors=[],links=new Set();
  p.setDefaultTimeout(5000);
  p.on('pageerror',x=>errors.push(x.message));
  p.on('requestfailed',r=>errors.push('failed '+r.url()));
  p.on('request',r=>{if(!r.url().startsWith('file:'))errors.push('web request')});
  async function go(key){
   await p.goto(base+'#'+key);
   await p.waitForFunction(k=>document.body.dataset.panel===k,key.split('/')[0]);
  }
  const viewport=[1440,1024,768,390,320];
  const sites=['overview','package','package/chara%2Fmt_ramp_000_00.unity3d','item','item/105%2F37','item/123%2F4','swap','budget','budget/C001-1~C001-3','tests','data'];
  await go('overview');
  for(const w of viewport){
   await p.setViewportSize({width:w,height:970});
   for(const site of sites){
    await go(site);
    const check=await p.evaluate(()=>{
     const main=document.getElementById('view');
     return {ok:document.documentElement.scrollWidth<=innerWidth&&main.querySelector('h2')&&!/NaN|undefined|null\s+MiB/.test(main.innerText),
             refs:[...document.links].map(a=>a.href),width:document.documentElement.scrollWidth}
    });
    assert(check.ok,site+' '+w+' scroll width '+check.width);
    check.refs.forEach(url=>links.add(url));
    if(process.env.SSSTUDIO_QA_DIR&&[1440,390].includes(w)&&['overview','package','swap','budget','tests','item/105%2F37'].includes(site)){
     await p.screenshot({path:path.join(process.env.SSSTUDIO_QA_DIR,'load-'+site.split('/')[0]+w+'.png'),fullPage:true})
    }
   }
  }
  await p.setViewportSize({width:1280,height:950});
  await go('package');
  await p.locator('#filter').selectOption('cycle');
  assert.equal(await p.locator('.choice').count(),2);
  await p.locator('#query').fill('co_bot');
  assert.equal(await p.locator('.choice').count(),1);assert((await p.locator('#detail').innerText()).includes('co_bot'));
  await p.locator('#query').fill('never-matches');
  assert((await p.locator('#detail').innerText()).includes('没有匹配'));
  await go('item');await p.locator('#filter').selectOption('zero');
  assert.equal(await p.locator('.choice').count(),11);
  await p.locator('#filter').selectOption('bigger');assert.equal(await p.locator('.choice').count(),8);
  await p.locator('#filter').selectOption('double');assert.equal(await p.locator('.choice').count(),1);
  assert((await p.locator('#detail').innerText()).includes('两个同名对象'));
  await go('swap');
  await p.locator('#direction').selectOption('13');
  await p.waitForFunction(()=>document.querySelector('#view').innerText.includes('C001-1 → C001-3'));
  await p.getByText('估算这次换装的图像存储',{exact:false}).click();
  await p.waitForFunction(()=>document.body.dataset.panel==='budget');
  assert.equal(await p.locator('#scope').inputValue(),'specific');
  await p.locator('#limit').fill('-100');assert((await p.locator('#summary').innerText()).includes('须为'));
  await p.locator('#limit').fill('256');
  await p.locator('#scope').selectOption('set');await p.locator('#pixel').selectOption('block');
  assert((await p.locator('#summary .numbers').innerText()).includes('98.3'));
  const checks=await p.evaluate(()=>{
   const broken=[];
   for(const x of DB.budgets){
    const src=({all:DB.outfits,set:sets,switch:pairs})[x.scope];
    const key=(x.root==='low'?'lo':'hi')+x.choice;
    const nums=src.map(r=>gpuBytes(DB.dimensions[r[key]],x.cap,x.format!=='RGBA8',!!x.mip)).sort((a,b)=>a-b);
    if(nums.length!==x.n||nums[0]!==x.min||nums.at(-1)!==x.max||nums[Math.ceil(nums.length*.95)-1]!==x.p95||nums[Math.ceil(nums.length*.5)-1]!==x.p50)broken.push(x);
   }
   let pages=0;
   for(const [source,fn]of [[packs,packagePage],[types,itemPage]]){
    for(const [k]of source){
     let s=fn(k);
     if(/undefined|NaN|null\s+MiB/.test(s)||!s.includes('<h2'))broken.push(k);
     pages++;
    }
   }
   return {budgets:DB.budgets.length,details:pages,broken}
  });
  assert.deepEqual(checks.broken,[]);
  await go('tests');assert.equal(await p.locator('.testrow').count(),8);
  await p.locator('#group').selectOption('extended');assert.equal(await p.locator('.testrow').count(),14);
  await p.locator('#group').selectOption('all');assert.equal(await p.locator('.testrow').count(),165);
  await p.locator('#findcase').fill('C010');assert.equal(await p.locator('.testrow').count(),1);
  await p.locator('#findcase').fill('101/0');assert.equal(await p.locator('.testrow').count(),12);
  await p.goto(new URL('report.html',base).href);
  for(const w of viewport){
   await p.setViewportSize({width:w,height:970});
   assert(await p.evaluate(()=>document.querySelectorAll('article h2').length===6&&document.querySelectorAll('article table').length===4&&document.documentElement.scrollWidth<=innerWidth));
   if(process.env.SSSTUDIO_QA_DIR&&w===1440)await p.screenshot({path:path.join(process.env.SSSTUDIO_QA_DIR,'load-report.png')});
  }
  (await p.evaluate(()=>[...document.links].map(x=>x.href))).forEach(url=>links.add(url));
  const files=new Set();
  for(const url of links){
   if(url.startsWith(base))continue;
   const f=fileURLToPath(url);
   files.add(f);assert(fs.existsSync(f)&&fs.statSync(f).isFile(),'missing '+url)
  }
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({browser:b.version(),offline:true,viewport,routes:sites.length,layouts:viewport.length*sites.length,
                              reportLayouts:viewport.length,files:files.size,fixtures:[8,14,165],...checks,errors},null,1))
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
