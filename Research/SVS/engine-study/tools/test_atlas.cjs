// Node.js + Playwright + 本机 Chrome。测试按 file:// 运行，隔离上下文禁用网络。
const {chromium}=require('playwright'),path=require('node:path'),fs=require('node:fs'),url=require('node:url'),assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true}),base=path.resolve(__dirname,'..');
 const site=url.pathToFileURL(path.join(base,'index.html')).href,p=await b.newPage({viewport:{width:1440,height:1000},offline:true});
 const errors=[],links=new Set();
 p.setDefaultTimeout(6000);
 p.on('pageerror',e=>errors.push(e.message));p.on('requestfailed',r=>errors.push(r.url()));
 async function jump(k){
  await p.goto(site+'#'+k);
  await p.waitForFunction(k=>current===k.split('/')[0]&&(!k.includes('/')||selected===k.split('/')[1]),k);
 }
 const text=q=>p.locator(q).innerText();
 try{
  await jump('overview');
  const checked=await p.evaluate(()=>{
   const counts={},problems=[],all=new Set(),temp=document.createElement('div');
   function validatePage(label,html){
    if(!html.includes('<h2>')||html.includes('undefined')||html.includes('NaN'))problems.push(label);
    temp.innerHTML=html;
    for(const a of temp.querySelectorAll('a'))all.add(a.getAttribute('href'))
   }
   for(const [kind,render] of [['param',parameter],['target',target],['call',call]]){
    counts[kind]=0;
    for(const row of db[kind]){validatePage(kind+'/'+row.k,render(row.k));counts[kind]++}
   }
   for(const link of all){
    if(!link.startsWith('#'))continue;
    const [type,id]=link.slice(1).split('/');
    if(type==='param'&&!P[id]||type==='target'&&!T[id]||type==='call'&&!N[id])problems.push(link);
    if(type==='matrix'){
     const [a,b]=id.split('-').map(Number);
     if(a<0||a>39||b<0||b>39||a===b)problems.push(link)
    }
   }
   return {counts,uniqueLinks:all.size,problems:problems.slice(0,12),external:[...all].filter(x=>!x.startsWith('#'))}
  });
  assert.deepEqual(checked.problems,[]);assert.deepEqual(checked.counts,{param:97,target:140,call:6119});
  checked.external.forEach(x=>links.add(x));
  await jump('param/body0');assert((await text('#detail')).includes('10,597'));
  await p.locator('#q').fill('腰上部');assert.equal(await p.locator('#list .item').count(),2);
  await p.locator('#q').press('Enter');await p.waitForFunction(()=>selected==='body22');
  assert((await text('#detail')).includes('cf_a_hit_waist1_kosi1_s'));
  await p.locator('#clear').click();await p.selectOption('#filter','独立项');assert.equal(await p.locator('#list .item').count(),6);
  await p.locator('#clear').click();await jump('param/face19');assert((await text('#detail')).includes('cf_O_mayuge'));
  await jump('param/face33');await p.locator('#detail a[href="#call/6784"]').first().click();await p.waitForFunction(()=>selected==='6784');
  assert((await text('#detail')).includes('ApplyRotation'));
  await p.locator('#q').fill('UpdateCorrect');assert(await p.locator('#list .item').count()>=1);await p.locator('#clear').click();
  await jump('target/3');assert((await text('#detail')).includes('cf_s_Faceneck'));
  await p.selectOption('#filter','BUST_L');assert.equal(await p.locator('#list .item').count(),17);
  await p.locator('#clear').click();
  await jump('matrix/22-23');assert((await text('#compare')).includes('852'));
  await p.locator('[data-pair="0-39"]').click();await p.waitForFunction(()=>selected==='0-39');
  assert((await text('#compare')).includes('1,800'));
  await p.selectOption('#a','31');await p.waitForFunction(()=>selected==='31-39');
  await p.selectOption('#b','36');await p.waitForFunction(()=>selected==='31-36');
  const bounds=await p.evaluate(()=>{
   const svg=document.getElementById('matrix'),positions=svg.querySelectorAll('rect[data-pair]');
   const box=svg.viewBox.baseVal;
   return {cells:positions.length,ok:[...positions].every(r=>{const b=r.getBBox();return b.x>=0&&b.y>=0&&b.x+b.width<=box.width&&b.y+b.height<=box.height})}
  });
  assert.deepEqual(bounds,{cells:1560,ok:true});
  const pages=['overview','param/body39','param/face-1','target/3','call/5695','matrix/22-23','evidence'];
  const widths=[1440,1000,820,390,320];
  for(const w of widths){
   await p.setViewportSize({width:w,height:900});
   for(const k of pages){
    await jump(k);
    const vals=await p.evaluate(()=>({width:document.documentElement.scrollWidth,links:[...document.querySelectorAll('main a, header a, footer a')].map(x=>x.getAttribute('href')).filter(x=>!x.startsWith('#'))}));
    assert(vals.width<=w,w+' '+k+' overflows to '+vals.width);vals.links.forEach(x=>links.add(x));
   }
  }
  if(!process.argv.includes('--no-report')){
   await p.goto(new URL('report.html',site).href);
   for(const w of widths){
    await p.setViewportSize({width:w,height:890});
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'report overflow '+w);
   }
   const report=await p.evaluate(()=>({refs:[...document.links].map(x=>x.getAttribute('href')),ids:[...document.querySelectorAll('[id]')].map(x=>x.id)}));
   report.refs.forEach(k=>{if(k.startsWith('#'))assert(report.ids.includes(k.slice(1)),'missing '+k);else links.add(k)});
   assert(report.ids.includes('lab'));
  }
  for(const name of links){
   if(name.startsWith('report.html')&&process.argv.includes('--no-report'))continue;
   const dest=new URL(name,site);
   assert.equal(dest.protocol,'file:');
   assert(fs.statSync(url.fileURLToPath(dest)).isFile(),name);
  }
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({browser:b.version(),...checked.counts,validatedDetailLinks:checked.uniqueLinks,bounds,widths,pagesPerWidth:pages.length,report:!process.argv.includes('--no-report'),files:links.size,errors},null,1));
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
