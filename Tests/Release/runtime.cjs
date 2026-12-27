const deps=require('../Shared/deps.cjs');
const outputs=require('../../Packaging/paths.cjs');
// Runs only on a unique workspace copy of the application core. No existing library is copied.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync,spawn}=require('node:child_process');
const {pathToFileURL}=require('node:url');
const {once}=require('node:events');
const {chromium}=deps('playwright');
const {fixture,png,triangle}=require('../Fixtures/fixtures.cjs');
const orbit=require('./orbit.cjs');
const {validateBytes}=deps('gltf-validator');
const root=path.resolve(__dirname,'../..'),production=outputs.empty;
fs.mkdirSync(path.join(root,'Tests/Reports/sss'),{recursive:true});
const out=fs.realpathSync(path.join(root,'Tests/Reports/sss'));
const tmp=fs.mkdtempSync(path.join(out,'run-'));
const exe=path.join(tmp,'charaAuto.exe'),library=path.join(tmp,'UserData/library');
const checks=[],failures=[],unexpected=[],details={};
let chrome,proc,page,url;
const pass=msg=>{checks.push(msg);console.log('PASS '+msg)};
async function copyCore(){
 if(process.env.SSS_RELEASE==='1'){
  const {unzipSync}=deps('three/addons/libs/fflate.module.js');
  const bytes=fs.readFileSync(outputs.emptyZip);
  const entries=unzipSync(new Uint8Array(bytes));
  const required=['charaAuto.exe','README.md','app/index.html','app/charaAuto.js','app/charaAuto.css','assets/manifest.json',
   'assets/THIRD_PARTY.txt','abdata/README.md','abdata/plans/layout.json','abdata/plans/requirements-0000.json',
   'UserData/library/assemblies/0000/','UserData/library/records/','UserData/library/sources/','UserData/library/characters/0000/','UserData/chara/female/',
   ...require('../../SSS/Tools/Library/layout.json').offlineFolders.map(d=>'abdata/'+d+'/')];
  assert.deepEqual(Object.keys(entries).sort(),required.map(v=>'SSS/'+v).sort());
  for(const key of required){
   const file=path.join(tmp,key);
   if(key.endsWith('/')){fs.mkdirSync(file,{recursive:true});continue}
   const source=entries['SSS/'+key];
   assert.ok(fs.readFileSync(path.join(production,key)).equals(source));
   fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,source,{flag:'wx'})
  }
  details.zip={bytes:bytes.length,sha256:require('node:crypto').createHash('sha256').update(bytes).digest('hex'),entries:required.length};
  pass('白名单解压发行包并验证目录名、原始字节和空库结构');return
 }
 const manifest=JSON.parse(fs.readFileSync(path.join(production,'assets/manifest.json')));
 for(const name of ['charaAuto.exe','assets/manifest.json',...manifest.files.map(f=>f.path)]){
  assert.ok(!name.includes('..')&&!path.isAbsolute(name));
  const to=path.join(tmp,name);fs.mkdirSync(path.dirname(to),{recursive:true});
  fs.copyFileSync(path.join(production,name),to,fs.constants.COPYFILE_EXCL)
 }
}
function clean(){
 const dir=fs.realpathSync(tmp);
 if(path.dirname(dir)!==out||dir!==tmp||!/^run-[a-z0-9]{6}$/i.test(path.basename(dir)))throw Error('Unexpected test directory');
 fs.rmSync(dir,{recursive:true,force:false,maxRetries:3,retryDelay:200})
}
function verify(){return execFileSync(exe,['--verify'],{cwd:tmp,windowsHide:true,encoding:'utf8'}).trim()}
async function start(){
 proc=spawn(exe,['--headless','--port','0'],{cwd:tmp,windowsHide:true});
 url=await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('server timeout')),10000);
  proc.once('error',reject);
  proc.on('exit',code=>{clearTimeout(timer);reject(Error('Server exited '+code))});
  proc.stderr.on('data',b=>console.error(String(b)));
  let s='';
  proc.stdout.on('data',b=>{
   s+=b.toString();const m=s.match(/READY (http:\/\/127\.0\.0\.1:\d+\/)/);
   if(m){clearTimeout(timer);resolve(m[1])}
  })
 });
}
async function stop(){
 if(proc&&proc.exitCode===null&&proc.signalCode===null){const exit=once(proc,'exit');proc.kill();await exit}
 proc=null
}
async function open(target,ctx){
 const p=await ctx.newPage();p.setDefaultTimeout(7000);
 p.on('pageerror',e=>{console.error('PAGE',e.message);failures.push(e.message)});
 p.on('console',m=>{if(m.type()==='error'&&!m.text().includes('409 (Conflict)')){console.error('CONSOLE',m.text().slice(0,160));failures.push(m.text().slice(0,120))}});
 p.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))unexpected.push(r.url())});
 p.on('dialog',d=>d.accept());
 await p.goto(target);await p.waitForSelector('[data-ready="yes"]');
 await idle(p);return p
}
const find=(a,ref)=>'[data-act="'+a+'"]'+(ref===undefined?'':'[data-ref="'+ref+'"]');
const get=(s,p=page)=>p.locator(s).first();
async function idle(p=page){
 await p.waitForFunction(()=>!document.querySelector('#app').inert);
 await p.evaluate(()=>new Promise(res=>requestAnimationFrame(()=>requestAnimationFrame(res))))
}
async function click(s,p=page){await get(s,p).click();await idle(p)}
async function act(a,ref,p=page){await click(find(a,ref),p)}
async function advanced(p=page,tab='assets'){
 await click('#settings-open',p);
 await click('#popover '+find('advanced',tab),p);
 assert.ok(await get('#maker-shortcut',p).isVisible())
}
async function tab(k){await act('tab',k)}
async function file(action,buffer,name,p=page,selector=null){
 const choose=p.waitForEvent('filechooser');
 const node=get(selector||find(action),p);
 await node.click();
 const chooser=await choose;
 await chooser.setFiles(Array.isArray(buffer)?buffer:{name,mimeType:'application/octet-stream',buffer});await idle(p)
}
async function exportFile(a,ref,p=page){
 await act('export',undefined,p);
 const pending=p.waitForEvent('download');
 await get('#popover '+find(a,ref),p).click();const result=await pending;await idle(p);
 assert.equal(await result.failure(),null);return fs.readFileSync(await result.path())
}
async function number(k,v,p=page){
 const el=get('input[type=number][data-edit="'+k+'"]',p);
 await el.fill(String(v));await el.press('Tab');await idle(p)
}
async function choose(k,v,p=page){
 await get('select[data-edit="'+k+'"]:visible',p).selectOption(String(v));await idle(p)
}
async function text(s,p=page){return (await get(s,p).innerText()).trim()}
const count=async(k,p=page)=>Number((await text('[data-stat="'+k+'"]',p)).replaceAll(',',''));
const catalog=()=>page.evaluate(()=>fetch('/api/catalog').then(r=>r.json()));
const screenshot=async(name,p=page)=>{await idle(p);await p.screenshot({path:path.join(out,name+'.png')})};
const logError=async(e,p)=>{if(p&&!p.isClosed()){console.error('NOTICE',await text('#notice',p).catch(()=>''));await screenshot('failure',p).catch(()=>{})}throw e};
async function assertGLB(buffer,label){
 const v=await validateBytes(new Uint8Array(buffer),{maxIssues:30});
 details[label]={size:buffer.length,errors:v.issues.numErrors,warnings:v.issues.numWarnings,info:v.issues.messages.map(m=>m.code)};
 assert.equal(v.issues.numErrors+v.issues.numWarnings,0,JSON.stringify(v.issues.messages));
 return JSON.parse(buffer.toString('utf8',20,20+buffer.readUInt32LE(12)))
}
(async()=>{
 await copyCore();
 assert.match(verify(),/ASSETS 0 \/ REVISIONS 0 \/ ISSUES 0/);
 await start();
 chrome=await chromium.launch({channel:'chrome',headless:true,args:process.env.SSS_GPU==='1'?[]:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
 const ctx=await chrome.newContext({viewport:{width:1440,height:900},acceptDownloads:true});
 await ctx.route('**/*',r=>/^https?:/.test(r.request().url())&&!r.request().url().startsWith(url)?r.abort():r.continue());
 page=await open(url,ctx);
 assert.ok(await get('#app.maker').isVisible());
 assert.deepEqual(await get('#maker-shading').evaluate(s=>Array.from(s.options,o=>o.value)),['svs','mtoon']);
 assert.equal(await get('#maker-shading').inputValue(),'svs');
 assert.ok(await get('#statistics').isHidden());
 assert.ok(await page.evaluate(()=>{const ids=[...document.querySelectorAll('[id]')].map(e=>e.id);return new Set(ids).size===ids.length}));
 assert.equal(await count('meshes'),0);assert.equal(await text('#asset-count'),'0 项');
 assert.ok(await get('#save').isDisabled());assert.equal((await catalog()).head,'');
 details.gpu=await page.evaluate(()=>{
  const gl=document.querySelector('#stage canvas').getContext('webgl2');
  const ext=gl.getExtension('WEBGL_debug_renderer_info');return ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)
 });
 await screenshot('desktop');pass('独立本机服务启动与空库首屏');
 await act('export');await click('#popover '+find('audit'));assert.match(await text('#modal'),/0 \/ 11/);
 const draftEvent=page.waitForEvent('download');await act('save-audit');
 const draft=JSON.parse(fs.readFileSync(await (await draftEvent).path()));
 assert.equal(draft.files.length,0);assert.equal(draft.groups.length,11);assert.equal(draft.sourceIdentityVerified,false);
 if(process.env.SSS_RELEASE==='1')fs.writeFileSync(path.join(out,'0000.audit.json'),JSON.stringify(draft,null,2)+'\n');
 await act('close');pass('正式空装配检查 11 类来源，原件数量为零，无人物身份断言');
 const main=fixture();
 await assertGLB(main,'input');
 await advanced();
 await file('model',main,'test-solid.glb');
 assert.equal(await count('meshes'),1);assert.equal(await count('bones'),2);assert.equal(await count('morphs'),1);
 assert.equal(await count('triangles'),12);assert.equal(await text('#asset-count'),'1 项');
 const first=(await catalog()).assets[0];
 const rec=JSON.parse(fs.readFileSync(path.join(library,'records',first.id+'.json')));
 assert.equal(rec.info.meshes[0].skin.weights.maxInfluences,1);assert.equal(rec.info.meshes[0].targets[0].name,'Taper');
 assert.equal(rec.info.materials[0].maps.map,0);assert.equal(rec.info.skins[0].joints.length,2);
 assert.equal(rec.info.lights.length,1);assert.equal(rec.info.animations.length,1);
 assert.ok(fs.readFileSync(path.join(library,'sources','glb',first.id.slice(0,2),first.id)).equals(main));
 assert.deepEqual(await page.locator('#tools button:visible').evaluateAll(buttons=>buttons.map(b=>b.dataset.caLayer||b.id)),
  ['clear','wire','texture','rig','weights','mask','bodies','ca-playback']);
 assert.equal(await get('#ca-playback').getAttribute('aria-expanded'),'false');
 await orbit(page);await screenshot('test-solid');
 await act('export');await click('#popover '+find('audit'));
 const auditEvent=page.waitForEvent('download');await act('save-audit');
 const fileAudit=JSON.parse(fs.readFileSync(await (await auditEvent).path()));
 assert.ok(fileAudit.evidenceCount>0&&fileAudit.evidenceCount<11);
 assert.equal(fileAudit.files[0].integrity,'ok');assert.ok(fileAudit.groups.find(g=>g.key==='skin').assets.includes(first.id));
 assert.equal(fileAudit.groups.find(g=>g.key==='identity').status,'missing');
 await act('close');pass('GLB 原件、贴图、权重、骨骼、灯光、形态键与动画登记');
 await act('play','0');assert.match(await text('#inspector'),/停止/);await act('play','0');
 await act('record');assert.match(await text('#modal'),/蒙皮网格/);await act('close');
 await tab('shape');
 const gesture=await get('input[type=range][data-edit="morph:0"]').evaluate(el=>{
  const start=performance.now();
  for(let i=1;i<=100;i++){
   el.value=(i/100).toString();
   el.dispatchEvent(new Event('input',{bubbles:true}))
  }
  el.dispatchEvent(new Event('change',{bubbles:true}));
  return {count:100,elapsedMs:Math.round((performance.now()-start)*10)/10,finalValue:el.value}
 });
 assert.equal(gesture.finalValue,'1');await idle();
 await page.keyboard.press('Control+z');await idle();
 assert.equal(await get('input[type=range][data-edit="morph:0"]').inputValue(),'0');
 await page.keyboard.press('Control+Shift+z');await idle();
 assert.equal(await get('input[type=range][data-edit="morph:0"]').inputValue(),'1');
 await act('undo');details.gesture=gesture;
 pass('连续 100 次滑杆输入合并成一次撤销，键盘重做可以恢复');
 const baseObj=await exportFile('save-model','obj');
 await choose('sculpt',0);await number('value:face0',.87);
 const sculpted=await exportFile('save-model','obj');
 assert.ok(!sculpted.equals(baseObj));await choose('sculpt',-1);
 assert.ok((await exportFile('save-model','obj')).equals(baseObj));
 pass('选择网格后手动调形，关闭后恢复相同的 OBJ 顶点及法线');
 await number('morph:0',.76);
 assert.equal(await get('input[type=range][data-edit="morph:0"]').inputValue(),'0.76');
 await act('undo');assert.equal(await get('input[type=range][data-edit="morph:0"]').inputValue(),'0');
 await act('redo');assert.equal(await get('input[type=range][data-edit="morph:0"]').inputValue(),'0.76');
 await act('add-rule');await get('#rule-key').selectOption('face0');await act('apply-rule');
 await number('value:face0',.68);
 assert.equal(await get('input[type=range][data-edit="morph:0"]').inputValue(),'0.68');
 await act('add-rule');await get('#rule-key').selectOption('body0');await get('#rule-kind').selectOption('rotation');
 await get('#rule-target').selectOption('Pivot');await get('#rule-axis').selectOption('z');await act('apply-rule');
 await number('value:body0',.9);
 await click('#stage canvas');await page.keyboard.press('f');await screenshot('test-links');
 pass('动作预览、手动形态、撤销重做、参数驱动形态与局部骨骼轴');
 await tab('materials');await number('material:0:roughness',.36);
 await act('pick-map','0:map');
 await file('texture',png,'paint.png',page,'dialog '+find('texture'));
 assert.ok(!await uiDialog());assert.equal(await text('#asset-count'),'2 项');
 const alphaRow=get('#inspector .tc-row[data-channel=alphaMap][data-empty=true]');
 assert.equal(await alphaRow.count(),1);
 assert.ok(await alphaRow.isHidden());
 await click('#inspector .tc-table [data-empty-count][aria-expanded=false]');
 assert.ok(await alphaRow.isVisible());
 await act('pick-map','0:alphaMap');await click('dialog '+find('use'));
 const masked=await exportFile('save-model','glb');
 const alpha=await assertGLB(masked,'alpha');
 assert.equal(alpha.materials[0].alphaMode,'BLEND');
 const albedo=alpha.textures[alpha.materials[0].pbrMetallicRoughness.baseColorTexture.index];
 const view=alpha.bufferViews[alpha.images[albedo.source].bufferView];
 const offset=28+masked.readUInt32LE(12)+(view.byteOffset||0);
 const values=await page.evaluate(async bytes=>{
  const bitmap=await createImageBitmap(new Blob([new Uint8Array(bytes)],{type:'image/png'}));
  const ctx=document.createElement('canvas').getContext('2d');
  ctx.drawImage(bitmap,0,0);const result=[...ctx.getImageData(0,0,16,16).data].filter((_,i)=>i%4===3);
  bitmap.close();return [...new Set(result)].sort()
 },Array.from(masked.subarray(offset,offset+view.byteLength)));
 assert.deepEqual(values,[200,218,255]);await act('clear-map','0:alphaMap');
 pass('透明贴图合并至 GLB 基础色，回读核对全部 256 个像素的透明度层级');
 await tab('light');await number('light:key',3.15);await choose('light:tone','aces');
 const style=()=>get('#inspector select[data-edit="light:style"]');
 assert.deepEqual(await style().evaluate(s=>Array.from(s.options,o=>o.value)),['svs','mtoon']);
 assert.equal(await style().inputValue(),'svs');
 await number('light:threshold',.2);
 const svs=await exportFile('capture');
 await choose('light:style','mtoon');assert.equal(await style().inputValue(),'mtoon');
 const mtoon=await exportFile('capture');
 assert.ok(!svs.equals(mtoon),'expected MToon and SVS to differ');
 await screenshot('test-mtoon');await choose('light:style','svs');
 assert.ok(svs.equals(await exportFile('capture')),'restored SVS image differs');
 pass('外部模型默认使用 SVS，切换到 MToon 后截图变化，切回 SVS 后像素一致');
 const pbrCheck=()=>get('#inspector button[data-act="pbr-check"]');
 const modelView=()=>get('#stage canvas').screenshot();
 const assemblyBefore=JSON.parse(await exportFile('save-project'));
 assert.equal(await pbrCheck().getAttribute('aria-pressed'),'false');
 const beforeCheck=await modelView();
 await act('pbr-check');
 assert.equal(await pbrCheck().getAttribute('aria-pressed'),'true');
 assert.ok(!beforeCheck.equals(await modelView()),'PBR inspection did not change the external model');
 assert.deepEqual(JSON.parse(await exportFile('save-project')),assemblyBefore);
 await tab('materials');assert.equal(await pbrCheck().getAttribute('aria-pressed'),'true');
 await act('pbr-check');assert.equal(await pbrCheck().getAttribute('aria-pressed'),'false');
 await act('pbr-check');await tab('shape');await tab('light');
 assert.equal(await pbrCheck().getAttribute('aria-pressed'),'false');
 assert.equal(await style().inputValue(),'svs');
 assert.ok(svs.equals(await exportFile('capture')),'SVS did not recover after inspection');
 pass('高级物理光照检查只改变视口，离开材质和灯光页自动恢复，装配单保持不变');
 await screenshot('test-lights');pass('独立图片绑定、材质和灯光设置');
 const glb=await exportFile('save-model','glb'),gl=await assertGLB(glb,'single');
 assert.ok(gl.skins.length===1&&gl.animations.length===1&&gl.meshes.length===1);
 assert.ok(Math.abs(gl.meshes[0].weights[0]-.68)<1e-5);assert.ok(Math.abs(gl.materials[0].pbrMetallicRoughness.roughnessFactor-.36)<1e-5);
 const obj=await exportFile('save-model','obj');
 assert.equal((String(obj).match(/^f /gm)||[]).length,12);assert.ok(String(obj).includes('vt '));
 const shot=await exportFile('capture');assert.equal(shot.toString('latin1',1,4),'PNG');
 pass('单件 GLB 通过 Khronos 校验，OBJ 和无辅助线截图下载');
 await act('rename');await get('#new-name').fill('QA 立方体');await act('apply-name');
 const older=await open(url,ctx);
 await act('import',undefined,older);await file('model',triangle,'control.obj',older,'#popover '+find('model'));
 assert.equal(await count('triangles',older),1);
 await act('save');let cat=await catalog();
 assert.equal(cat.versions.length,1);assert.equal(cat.versions[0].name,'QA 立方体');
 const oldHead=cat.head;
 await act('save',undefined,older);assert.match(await text('#notice',older),/其他窗口/);
 assert.equal((await catalog()).head,oldHead);await older.close();
 await act('save');cat=await catalog();assert.equal(cat.versions.length,2);assert.equal(cat.versions[0].parent,oldHead);
 assert.match(verify(),/ASSETS 3 \/ REVISIONS 2 \/ ISSUES 0/);
 pass('原子存档、卡片回读、版本链与并发覆盖保护');
 await page.close();await stop();await start();page=await open(url,ctx);
 assert.ok(await get('#app.maker').isVisible());
 assert.equal(await text('#title'),'QA 立方体');assert.equal(await count('bones'),2);
 const resumed=JSON.parse(await exportFile('save-project'));
 assert.equal(resumed.light.style,'svs');
 assert.equal(resumed.values.face0,.68);assert.equal(resumed.parts[0].materials[0].roughness,.36);assert.equal(resumed.light.key,3.15);
 assert.equal(resumed.resources.length,2);
 await act('history');assert.equal(await page.locator('#modal .asset-row').count(),2);
 await act('revision',oldHead);assert.equal(await text('#title'),'QA 立方体');
 assert.ok(await get('#app.maker').isVisible());
 await advanced();
 await click('#left [data-ca-action=empty]');
 assert.ok(await get('#slots [data-slot=top][data-status=empty]').isVisible());
 await act('select','top');
 await act('slot-add','top');await file('model',main,'duplicate.glb',page,'#popover '+find('model'));
 assert.equal(await count('meshes'),2);assert.equal((await catalog()).assets.length,3);
 await choose('mode','skin');assert.equal(await count('bones'),2);
 const multiFile=await exportFile('save-model','glb');
 const multi=await assertGLB(multiFile,'shared');
 const posed=await exportFile('save-model','obj');
 if(process.env.SSS_BLENDER){
  const solids=['single.glb','shared.glb','single.obj'].map(f=>path.join(tmp,f));
  [glb,multiFile,obj].forEach((buffer,i)=>fs.writeFileSync(solids[i],buffer));
  const check=execFileSync(process.env.SSS_BLENDER,['--background','--factory-startup','--disable-autoexec','--python-exit-code','1','--python',path.join(__dirname,'../Blender/blender_import.py'),'--',...solids],
    {windowsHide:true,timeout:100000,encoding:'utf8'});
  details.blender=JSON.parse(check.split(/\r?\n/).find(s=>s.startsWith('CHARAAUTO_CHECK ')).slice(16));
  pass('Blender 独立导入单件、共享骨架与 OBJ，核对骨骼、形态键、材质及动作')
 }
 assert.equal(multi.skins.length,1);assert.equal(multi.meshes.length,2);assert.ok(!multi.animations?.length);
 await choose('mode','world');
 await act('slot-add','top');
 await file('model',fixture({height:.6,binary:false}),'different.gltf',page,'#popover '+find('model'));
 await choose('mode','skin');assert.match(await text('#notice'),/初始姿态|逆绑定/);
 assert.equal(await get('[data-edit="mode"]').inputValue(),'world');
 await choose('mode','socket');await choose('anchor','Pivot');await number('position:0',1.3);
 await orbit(page);await screenshot('test-parts');
 pass('重启恢复、历史版本、模型复用、共享蒙皮、错误绑定拒绝与挂点跟随');
 await act('save');const transfer=await exportFile('save-pack'),card=await exportFile('save-card'),project=await exportFile('save-project');
 assert.deepEqual(JSON.parse(project).parts.map(p=>p.mode),['world','socket']);
 const cardBytes=fs.readFileSync(path.join(tmp,'UserData/chara/female',(await catalog()).head+'.png'));
 assert.equal(cardBytes.readUInt32BE(16),640);assert.equal(cardBytes.readUInt32BE(20),800);
 await act('new');assert.equal(await count('meshes'),0);
 assert.ok(await get('#app.maker').isVisible());
 await act('import');await file('card',card,'assembly.png',page,'#popover '+find('card'));assert.equal(await count('meshes'),2);
 const beforeProfile=JSON.parse(await exportFile('save-profile'));
 assert.equal(beforeProfile.values.face0,.68);assert.equal(beforeProfile.bindings.length,2);
 const adjustedProfile=JSON.stringify({...beforeProfile,light:{...beforeProfile.light,style:'pbr',fov:54}});
 await act('import');await file('profile',Buffer.from(adjustedProfile),'lens.json',page,'#popover '+find('profile'));
 await advanced();
 await tab('light');assert.equal(await get('input[type=range][data-edit="light:fov"]').inputValue(),'54');
 assert.equal(await style().inputValue(),'svs');assert.equal(await pbrCheck().getAttribute('aria-pressed'),'false');
 await act('undo');const restored=JSON.parse(await exportFile('save-project'));assert.equal(restored.light.fov,32);
 pass('配置文件可独立调整镜头并撤销，模型和规则保持完整');
 await act('import');await file('model',fixture({external:true,binary:false}),'external.gltf',page,'#popover '+find('model'));
 assert.match(await text('#notice'),/内嵌/);assert.equal(await count('meshes'),2);
 await act('import');await file('model',main.subarray(0,31),'broken.glb',page,'#popover '+find('model'));
 assert.equal(await count('meshes'),2);
 const invalid=JSON.parse(project);invalid.parts[0].asset='0'.repeat(64)+'.glb';invalid.resources[0]=invalid.parts[0].asset;
 await act('import');await file('card',Buffer.from(JSON.stringify(invalid)),'absent.json',page,'#popover '+find('card'));
 assert.match(await text('#notice'),/缺少|不一致/);assert.equal(await count('meshes'),2);
 pass('原生 PNG 卡重装，外部资源、不完整模型和错误依赖不会替换场景');
 const localCtx=await chrome.newContext({viewport:{width:1280,height:800},offline:true,acceptDownloads:true});
 const local=await open(pathToFileURL(outputs.web).href,localCtx);
 assert.equal(await count('meshes',local),0);
 await act('import',undefined,local);await file('model',multiFile,'roundtrip.glb',local,'#popover '+find('model'));
 const posedAgain=await exportFile('save-model','obj',local);
 const coords=bytes=>String(bytes).split('\n').filter(s=>s.startsWith('v ')).map(s=>s.slice(2).split(' ').map(Number)).flat();
 const before=coords(posed),after=coords(posedAgain);
 assert.equal(before.length,144);assert.equal(after.length,before.length);
 const maxError=Math.max(...before.map((v,i)=>Math.abs(v-after[i])));
 assert.ok(maxError<1e-5,'max skinned vertex drift = '+maxError);details.roundTripDrift=maxError;
 await act('new',undefined,local);
 pass('共享骨架 GLB 回读后对比每个顶点坐标');
 await act('import',undefined,local);await file('card',card,'missing.png',local,'#popover '+find('card'));
 assert.match(await text('#notice',local),/缺少/);assert.equal(await count('meshes',local),0);
 await act('import',undefined,local);await file('open-pack',transfer,'move.zip',local,'#popover '+find('open-pack'));
 assert.equal(await count('meshes',local),2);
 assert.deepEqual(JSON.parse(await exportFile('save-project',undefined,local)),JSON.parse(project));
 await act('save',undefined,local);await local.reload();await local.waitForSelector('[data-ready="yes"]');
 assert.equal(await count('meshes',local),2);assert.match(await text('#revision',local),/已保存/);
 const compatibility=require('../Fixtures/compat.cjs').compatibleFixture();
 await act('import',undefined,local);await file('card',compatibility,'parameters.png',local,'#popover '+find('card'));
 assert.equal(await text('#title',local),'QA Case');
 assert.ok(await get('#app.maker',local).isVisible());
 await advanced(local,'shape');
 await act('tab','drivers',local);
 assert.equal(await local.locator('[data-param]').count(),97);
 await get('#param-search',local).fill('face31');await idle(local);
 assert.equal(await local.locator('[data-param]:visible').count(),1);
 await number('value:face31',.375,local);
 const copy=await exportFile('save-original',undefined,local);
 const {readCard}=await import('../../SSS/Core/IO/Cards/cards.mjs');const reloaded=await readCard(new File([copy],'c.png'));
 assert.equal(reloaded.values.face31,.375);assert.equal(reloaded.values.body0,.5);
 pass('合成兼容卡导入、97 项按组检索和保留底卡的单项修改');
 const preset=Buffer.from(JSON.stringify({format:'SSStudio.Shape',version:1,mode:'changes',values:{face0:.33}}));
 await act('import',undefined,local);await file('profile',preset,'subset.json',local,'#popover '+find('profile'));
 const afterPreset=JSON.parse(await exportFile('save-project',undefined,local));
 assert.equal(afterPreset.values.face0,.33);assert.equal(afterPreset.values.face31,.375);
 pass('显式导入旧版形状参数差量 JSON，保留其他字段');
 await local.setViewportSize({width:390,height:844});await act('mobile-right',undefined,local);
 assert.ok(await get('#right',local).isVisible());await act('tab','light',local);
 await click('#right [data-act="mobile-close"]',local);
 assert.ok(!await get('#right',local).isVisible());await localCtx.close();
 pass('脱网单页版 ZIP 移交、IndexedDB 持久化及移动端属性面板');
 const final=verify();assert.match(final,/ISSUES 0/);details.localVerify=final;
 const stored=path.join(library,'sources','glb',first.id.slice(0,2),first.id);
 const broken=Buffer.from(main);broken[broken.length-1]^=1;fs.writeFileSync(stored,broken);
 assert.throws(()=>verify(),e=>e.status===2&&e.stdout.includes('ISSUES'));
 fs.writeFileSync(stored,main);assert.match(verify(),/ISSUES 0/);
 pass('损坏原件深度检测及恢复后复核');
 assert.deepEqual(unexpected,[]);assert.deepEqual(failures,[]);
 pass('无外部网络请求或未捕获的页面异常');
 const report={date:new Date().toISOString(),engine:chrome.version(),mode:'headless Chrome / WebGL2',data:'temporary non-character test solids only',checks,details,unexpected,failures};
 fs.writeFileSync(path.join(out,'tests.json'),JSON.stringify(report,null,2)+'\n');
 console.log('ALL PASS',details)
})().catch(e=>logError(e,page)).finally(async()=>{if(chrome)await chrome.close();await stop();clean()}).catch(e=>{console.error(e);process.exitCode=1});
async function uiDialog(){return get('dialog').isVisible()}
