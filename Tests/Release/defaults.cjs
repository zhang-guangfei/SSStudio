const deps=require('../Shared/deps.cjs');
const outputs=require('../../Packaging/paths.cjs');
// Exercise a fresh, isolated release and a separate offline browser profile.
// All meshes and cards come from the synthetic calibration solid in fixtures.cjs.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawn}=require('node:child_process'),{once}=require('node:events');
const {pathToFileURL}=require('node:url');
const {createHash}=require('node:crypto');
const {chromium}=deps('playwright');
const {PNG}=deps('pngjs');
const {fixture}=require('../Fixtures/fixtures.cjs');
const root=path.resolve(__dirname,'../..'),base=fs.realpathSync(os.tmpdir());
const checks=[],errors=[],input=fixture(),release=fs.readFileSync(outputs.emptyZip);
const tmp=fs.mkdtempSync(path.join(base,'sss-defaults-'));
const folder=path.join(tmp,'UserData/library/characters/0000');
const glb=path.join(folder,'default.glb'),bundle=path.join(folder,'default.sss.zip');
const pass=label=>{checks.push(label);console.log('PASS '+label)};
let server,browser,page,url;

async function start(){
 const {unzipSync}=deps('three/addons/libs/fflate.module.js');
 const entries=unzipSync(new Uint8Array(release));
 // Copy only program files, never an existing installation or any user data.
 for(const file of ['charaAuto.exe','app/index.html','app/charaAuto.js','app/charaAuto.css',
   'assets/manifest.json','assets/THIRD_PARTY.txt']){
  const target=path.join(tmp,file);
  fs.mkdirSync(path.dirname(target),{recursive:true});
  fs.writeFileSync(target,entries['SSS/'+file],{flag:'wx'})
 }
 assert.ok(entries['SSS/UserData/library/characters/0000/']);
 fs.mkdirSync(folder,{recursive:true});
 server=spawn(path.join(tmp,'charaAuto.exe'),['--headless','--port','0'],{cwd:tmp,windowsHide:true});
 url=await new Promise((resolve,reject)=>{
  const timeout=setTimeout(()=>reject(Error('Launcher timeout')),12000);
  const fail=error=>{clearTimeout(timeout);reject(error)};
  server.once('error',fail);
  server.once('exit',code=>fail(Error('Launcher exited '+code)));
  server.stderr.on('data',chunk=>console.error(String(chunk)));
  let text='';
  server.stdout.on('data',chunk=>{
   text+=chunk;
   const match=text.match(/READY (http:\/\/127\.0\.0\.1:\d+\/)/);
   if(match){clearTimeout(timeout);resolve(match[1])}
  })
 });
 browser=await chromium.launch({channel:'chrome',headless:true,
  args:process.env.SSS_GPU==='1'?[]:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
}
async function context(offline){
 const ctx=await browser.newContext({offline,acceptDownloads:true,viewport:{width:1360,height:860}});
 await ctx.route('**/*',route=>{
  const address=route.request().url();
  if(/^https?:/.test(address)&&(offline||!address.startsWith(url))){
   errors.push('Unexpected network request '+address);return route.abort()
  }
  return route.continue()
 });
 return ctx
}
async function idle(){
 await page.waitForFunction(()=>!document.querySelector('#app').inert);
 await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
}
async function open(ctx,address=url){
 if(page&&!page.isClosed())await page.close();
 page=await ctx.newPage();
 page.setDefaultTimeout(12000);
 page.on('pageerror',e=>errors.push(e.message));
 page.on('dialog',d=>d.accept());
 await page.goto(address);
 await page.waitForSelector('[data-ready="yes"]');await idle();
 assert.ok(await page.locator('#app.maker').isVisible())
}
const el=selector=>page.locator(selector).first();
const action=name=>'[data-act="'+name+'"]';
const text=async selector=>(await el(selector).innerText()).trim();
const stat=async key=>Number(await text('[data-stat="'+key+'"]'));
async function click(name,scope=''){
 await el(scope+action(name)).click();await idle()
}
async function setting(name){
 await click('import');await click('default-settings','#popover ');
 await click(name,'#modal ');
 assert.equal(await el('dialog').isVisible(),false,await text('#notice'))
}
async function rename(name){
 await click('rename');await el('#new-name').fill(name);await click('apply-name')
}
async function download(name){
 await click('export');
 const wait=page.waitForEvent('download');
 await click(name,'#popover ');
 const file=await wait;
 assert.equal(await file.failure(),null);
 return fs.readFileSync(await file.path())
}
async function expectModel(){
 assert.equal(await stat('meshes'),1,await text('#notice'));
 assert.equal(await stat('bones'),2);
 assert.equal(await stat('morphs'),1);
 assert.equal(await stat('triangles'),12);
 assert.equal(await el('#maker-controls [data-camera=front]').getAttribute('aria-pressed'),'true');
 assert.ok(await el('#dirty').isHidden());
 assert.ok(await el('#welcome').isHidden())
}
async function checkSheet(){
 // The wireframe toggle is in advanced model editing.
 await el('#settings-open').click();await el('#popover [data-act=advanced][data-ref=assets]').click();await idle();
 const canvas=()=>el('#stage canvas').evaluate(c=>[c.width,c.height]);
 const size=await canvas(),before=await download('capture');
 await click('wire');
 await click('export');await click('showcase','#popover ');
 await el('#modal img').evaluate(img=>img.decode());
 assert.equal(await el('#modal img').evaluate(img=>img.naturalWidth),3072);
 const pending=page.waitForEvent('download');
 await click('save-sheet','#modal ');
 const image=PNG.sync.read(fs.readFileSync(await (await pending).path()));
 assert.deepEqual([image.width,image.height],[3072,1664]);
 const extents=[];
 for(let i=0;i<3;i++){
  let n=0,minX=1024,minY=1536,maxX=0,maxY=0;
  for(let y=0;y<1530;y++)for(let x=0;x<1024;x++){
   const a=4*(y*3072+1024*i+x);
   if(image.data[a+1]-image.data[a]<45)continue;
   n++;minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y)
  }
  assert.ok(n>160000&&minX>20&&maxX<1004&&minY>20&&maxY<1516,'Missing or clipped view '+i);
  extents.push([maxX-minX,maxY-minY])
 }
 assert.deepEqual(extents[0],extents[2]);
 assert.ok(extents[1][0]<extents[0][0]&&Math.abs(extents[1][1]-extents[0][1])<2);
 await page.locator('#dialog [data-act=close]').first().click();await idle();
 assert.deepEqual(await canvas(),size);
 assert.equal(await el('#tools [data-act=wire]').getAttribute('aria-pressed'),'true');
 await click('wire');assert.ok((await download('capture')).equals(before));
 await el('#maker-shortcut').click();await idle();
 pass('三视图三个机位同尺度且无裁切，PNG 可下载，原视口、线框与截图恢复一致')
}
async function desktop(){
 const ctx=await context(false);
 const get=async key=>{
  const result=await ctx.request.get(url+'api/'+key);
  assert.equal(result.status(),200,await result.text());
  return result.json()
 };
 const catalog=()=>get('catalog'),defaults=()=>get('default');
 await open(ctx);
 assert.deepEqual(await defaults(),{file:'',bytes:0,revision:''});
 assert.equal(await stat('meshes'),0);
 assert.equal((await catalog()).head,'');
 await click('import');await click('default-settings','#popover ');
 const modal=page.locator('#dialog');
 await modal.screenshot({path:path.join(root,'Tests/Reports/sss/default-import.png')});
 for(const width of [1360,390,320]){
  await page.setViewportSize({width,height:width===1360?860:620});
  await idle();
  assert.ok(await modal.evaluate(d=>d.scrollWidth<=d.clientWidth&&d.querySelector('#modal').scrollWidth<=d.querySelector('#modal').clientWidth));
  assert.ok(await el('#modal [data-act=choose-default]').isVisible())
 }
 await page.setViewportSize({width:1360,height:860});
 await click('close','#dialog ');
 pass('空库没有默认文件或已固定版本时保留空场景');

 fs.writeFileSync(glb,input);
 fs.writeFileSync(bundle,Buffer.alloc(48));
 assert.equal((await ctx.request.get(url+'api/default')).status(),409);
 await open(ctx);
 assert.equal(await stat('meshes'),0);
 assert.equal((await catalog()).assets.length,0);
 fs.renameSync(bundle,path.join(tmp,'unused.zip'));
 fs.writeFileSync(glb,input.subarray(0,28));
 await open(ctx);
 assert.equal(await stat('meshes'),0);
 assert.equal((await catalog()).assets.length,0);
 pass('文件冲突或 GLB 截断时不选取其它模型，不登记损坏数据');

 fs.writeFileSync(glb,input);
 assert.deepEqual(await defaults(),{file:'default.glb',bytes:input.length,revision:''});
 await open(ctx);await expectModel();
 assert.equal((await catalog()).head,'');
 const shot=PNG.sync.read(await download('capture'));
 const center=4*(Math.floor(shot.height/2)*shot.width+Math.floor(shot.width/2));
 assert.ok([0,1,2].some(i=>Math.abs(shot.data[i]-shot.data[center+i])>30),'Empty center in front view');
 pass('首次启动自动装入 GLB，正面有可见像素、骨架和形态键，未生成编辑历史');
 await checkSheet();

 await rename('校准移交包');
 const transfer=await download('save-pack');
 fs.renameSync(glb,path.join(tmp,'source.glb'));
 fs.writeFileSync(bundle,transfer);
 assert.deepEqual(await defaults(),{file:'default.sss.zip',bytes:transfer.length,revision:''});
 await open(ctx);await expectModel();
 assert.equal(await text('#title'),'校准移交包');
 assert.equal((await catalog()).versions.length,0);
 pass('从完整移交包启动并恢复装配名称，保留空版本历史');

 await rename('起始版本 A');await click('save');
 const a=(await catalog()).head;
 assert.match(a,/^[a-f0-9]{32}$/);
 await setting('set-default');
 assert.deepEqual(await defaults(),{file:'',bytes:0,revision:a});
 assert.equal((await catalog()).versions.length,1);
 const update=(id,expected)=>ctx.request.post(url+'api/default',{data:id,headers:{
  'Origin':new URL(url).origin,'X-CharaAuto':'1','X-Default-Revision':expected,'Content-Type':'text/plain'
 }});
 assert.equal((await update('clear','none')).status(),409);
 assert.equal((await update('0'.repeat(32),a)).status(),404);
 assert.equal((await defaults()).revision,a);
 pass('拒绝并发覆盖和不存在的保存版本，固定起点保持不变');
 await rename('后续版本 B');await click('save');
 const b=(await catalog()).head;
 assert.notEqual(a,b);
 await open(ctx);await expectModel();
 assert.equal(await text('#title'),'后续版本 B');
 await click('new');await expectModel();
 assert.equal(await text('#title'),'起始版本 A');
 assert.equal((await catalog()).head,b);
 pass('已保存版本优先恢复，按默认新建使用固定版本，当前存档指针不变');

 await setting('blank');assert.equal(await stat('meshes'),0);
 await setting('use-default');await expectModel();
 assert.equal(await text('#title'),'起始版本 A');
 await setting('clear-default');
 assert.equal((await defaults()).file,'default.sss.zip');
 await click('new');await expectModel();
 assert.equal(await text('#title'),'校准移交包');
 assert.equal((await catalog()).versions.length,2);
 assert.ok(fs.readFileSync(bundle).equals(transfer));
 pass('可以显式新建空白、恢复起点和取消固定，文件与保存版本完整保留');

 fs.writeFileSync(bundle,transfer.subarray(0,35));
 await rename('保留现场');await click('new');
 assert.equal(await text('#title'),'保留现场');
 assert.equal(await stat('meshes'),1);
 assert.ok(await el('#dirty').isVisible());
 assert.equal((await catalog()).head,b);
 pass('损坏的默认包不会替换编辑中的场景或当前存档');
 await ctx.close()
}
async function standalone(){
 const ctx=await context(true),file=pathToFileURL(outputs.web).href;
 await open(ctx,file);
 assert.equal(await stat('meshes'),0);
 await click('import');
 const choose=page.waitForEvent('filechooser');
 await el('#popover [data-act=whole-model]').click();
 await (await choose).setFiles({name:'gauge.glb',mimeType:'model/gltf-binary',buffer:input});
 await idle();await rename('离线起点');await setting('set-default');
 await expectModel();
 await rename('离线编辑');await click('save');
 await open(ctx,file);assert.equal(await text('#title'),'离线编辑');
 await click('new');await expectModel();
 assert.equal(await text('#title'),'离线起点');
 await setting('clear-default');await click('new');
 assert.equal(await stat('meshes'),0);
 await open(ctx,file);assert.equal(await text('#title'),'离线编辑');
 pass('单文件版可固定未保存的装配，跨页面按默认新建，取消固定保留最新版本');
 await setting('blank');await click('import');await click('default-settings','#popover ');
 const chooser=page.waitForEvent('filechooser');
 await el('#modal [data-act=choose-default]').click();
 await (await chooser).setFiles({name:'source.glb',mimeType:'model/gltf-binary',buffer:input});
 await idle();await expectModel();
 await setting('blank');await click('new');await expectModel();
 await open(ctx,file);await expectModel();
 pass('单文件版一次导入即可保存并指定起点，重新打开后仍可显示');
 await ctx.close()
}
async function run(){
 try{
  await start();await desktop();await standalone();
  assert.deepEqual(errors,[])
 }finally{
  await browser?.close();
  if(server?.pid&&server.exitCode===null&&server.signalCode===null){
   const stopped=once(server,'exit');server.kill();await stopped
  }
  const actual=fs.realpathSync(tmp);
  assert.ok(actual===tmp&&path.dirname(actual)===base&&/^sss-defaults-[a-z0-9]{6}$/i.test(path.basename(actual)));
  fs.rmSync(actual,{recursive:true,force:false,maxRetries:4,retryDelay:200})
 }
 const report={verified:true,date:new Date().toISOString(),checks,
  package:createHash('sha256').update(release).digest('hex'),
  webpage:createHash('sha256').update(fs.readFileSync(outputs.web)).digest('hex'),
  fixture:'synthetic skinned calibration solid'};
 const out=path.join(root,'Tests/Reports/sss');
 fs.mkdirSync(out,{recursive:true});
 fs.writeFileSync(path.join(out,'defaults.json'),JSON.stringify(report,null,2)+'\n')
}
run().catch(error=>{console.error(error);process.exitCode=1});
