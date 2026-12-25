// 仅使用 Chrome 的隔离测试上下文。只读取本地实验页面，网络断开。
const {chromium}=require('playwright'),path=require('node:path'),fs=require('node:fs'),url=require('node:url'),assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader']});
 const root=path.resolve(__dirname,'..'),base=url.pathToFileURL(path.join(root,'lab/index.html')).href,errors=[],result=[];
 try{
  for(const [w,h,sw] of [[1440,1000,false],[1280,960,true],[390,844,true],[320,667,true]]){
   const page=await b.newPage({viewport:{width:w,height:h},offline:true});
   page.setDefaultTimeout(5000);
   page.on('pageerror',e=>errors.push(e.message));page.on('requestfailed',r=>errors.push(r.url()));
   await page.goto(base+(sw?'?cpu=1':''));
   await page.waitForFunction(()=>document.documentElement.dataset.ready==='true');
   const sel=q=>page.locator(q),text=q=>sel(q).innerText(),press=q=>sel(q).click();
   const mode=await text('#mode');
   assert(['WebGL 2','CPU 3D'].includes(mode));if(sw)assert.equal(mode,'CPU 3D');
   const viewport=await page.evaluate(()=>document.documentElement.scrollWidth);
   assert(viewport<=w);
   const twice=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   async function capture(){await twice();return page.evaluate(()=>document.querySelector('#unit').toDataURL())}
   const first=await capture();
   assert(first.length>4800);
   await press('#skeleton');
   await twice();
   assert(await page.evaluate(()=>document.querySelector('.overlay').getContext('2d').getImageData(0,0,document.querySelector('.overlay').width,document.querySelector('.overlay').height).data.some(n=>n>0)));
   await press('[data-view="0"]');assert.notEqual(first,await capture());
   await sel('#viewport').press('ArrowRight');await press('#skeleton');
   const set=async(q,n)=>sel(q).evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))},n);
   if(w>1000){
    const box=await sel('#base-height').boundingBox(),before=await capture();
    await page.mouse.move(box.x+box.width*.50,box.y+box.height*.5);await page.mouse.down();
    await page.mouse.move(box.x+box.width*.76,box.y+box.height*.5,{steps:12});await page.mouse.up();
    assert((await text('#revision')).includes('可撤销 1 步'));assert.notEqual(before,await capture());
    await press('#undo');assert.equal(await text('#out-height'),'50');
   }
   await set('#base-width',12);
   assert.equal(await text('#out-width'),'74');await press('[data-equip="plain"]');assert.equal(await text('#out-width'),'12');
   await press('#undo');assert.equal(await text('#out-width'),'74');await press('#redo');assert.equal(await text('#out-width'),'12');
   await press('[data-equip="light"]');assert.equal(await text('#out-width'),'26');
   await press('[data-clear="width"]');assert.equal(await text('#out-width'),'12');
   await press('[data-add="width"]');await set('#cover-width',96);assert.equal(await text('#out-width'),'96');
   await set('#base-tilt',50);await sel('#count').selectOption("2");await sel('#angle').selectOption('raw');assert((await text('#numeric')).includes('180.0°'));
   await sel('#angle').selectOption('short');assert((await text('#numeric')).includes('相差 0.0°'));
   await press('#save');assert((await text('#alert')).includes('复读'));
   await press('#reset');assert.equal(await text('#out-width'),'74');
   await press('#load');assert.equal(await text('#out-width'),'96');
   const waiting=page.waitForEvent('download');await press('#download');const file=await waiting;
   const s=JSON.parse(fs.readFileSync(await file.path(),'utf8'));
   assert.equal(s.covers.light.width,.96);assert.equal(s.base.width,.12);
   async function upload(state){
    await sel('#file').setInputFiles({name:'check.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(state))});
   }
   await upload({...s,version:99});await page.waitForFunction(()=>document.getElementById('alert').textContent.includes('版本'));
   assert.equal(await text('#out-width'),'96');
   await upload({...s,active:'plain'});await page.waitForFunction(()=>document.getElementById('alert').textContent.includes('已打开'));assert.equal(await text('#out-width'),'12');
   await page.keyboard.press('Control+z');assert.equal(await text('#out-width'),'96');
   result.push({width:w,height:h,mode,dragTest:w>1000,ok:true});await page.close()
  }
  assert.deepEqual(errors,[]);console.log(JSON.stringify({browser:b.version(),result,errors},null,1));
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
