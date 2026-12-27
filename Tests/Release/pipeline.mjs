import {loadDependency} from '../../SSS/Tools/Dependencies.mjs';
import outputs from '../../Packaging/paths.cjs';
import fs from 'node:fs'
import assert from 'node:assert/strict'
import path from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {execFileSync,spawn} from 'node:child_process'
import {once} from 'node:events'
const {chromium}=await loadDependency('playwright');
const {unzipSync,zipSync}=await loadDependency('three/addons/libs/fflate.module.js');
const {default:validator}=await loadDependency('gltf-validator');
const {PNG}=await loadDependency('pngjs');
import {analyze,hash,unityObjects} from '../../SSS/Tools/AssetPipeline/project.mjs'
import {publish,selectRevision} from '../../SSS/Tools/AssetPipeline/release.mjs'
import {compile} from '../../SSS/Tools/AssetPipeline/compile.mjs'
import {copyReview,testReview} from './review.mjs'
import orbit from './orbit.cjs'
import {makeProject,ids} from '../../SSS/Tools/AssetPipeline/unity-fixture.mjs'
import {parseProject,serializeProject,checked,lerpRule} from '../../SSS/Core/Shared/document.mjs'
import {tintPixels} from '../../SSS/Tools/AssetPipeline/material.mjs'
import {readRuntime} from '../../SSS/Core/IO/Packages/runtime-package.mjs'
import {readCard} from '../../SSS/Core/IO/Cards/cards.mjs'

const source=fileURLToPath(new URL('../../SSS',import.meta.url)),root=path.dirname(source)
const report=path.resolve(root,'Tests/Reports/sss/offline')
fs.mkdirSync(report,{recursive:true})
const parent=fs.realpathSync(report),temp=fs.mkdtempSync(path.join(parent,'build-'))
const {plan,planFile,assets,root:project}=makeProject(temp,{blender:!!process.env.SSS_BLENDER})
const app=path.join(temp,'SSS'),library=path.join(app,'abdata'),exe=path.join(app,'charaAuto.exe')
const cfg={project,library,planFile}
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'))
const entry=(file)=>path.join(/^(characters|records|assemblies|sources)\//.test(file)?path.join(app,'UserData/library'):library,...file.split('/'))
const index=()=>read(entry('registry/versions.json'))
const tests=[],errors=[],facts={},checks={tests,facts,errors}
const pass=s=>{tests.push(s);console.log('PASS',s)}
function cli(...args){
 return JSON.parse(execFileSync(process.execPath,[path.resolve(source,'Tools/AssetPipeline/cli.mjs'),...args],{encoding:'utf8',windowsHide:true}))
}
function init(){
 const zip=fs.readFileSync(outputs.emptyZip)
 facts.package=hash(zip)
 const content=unzipSync(new Uint8Array(zip))
 for(const [name,bytes] of Object.entries(content)){
  assert.match(name,/^SSS\//);assert.ok(!name.includes('..')&&!name.includes('\\'))
  const target=path.join(temp,name)
  if(name.endsWith('/'))fs.mkdirSync(target,{recursive:true})
  else{fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,bytes,{flag:'wx'})}
 }
}
async function technical(){
 const analysis=path.join(temp,'analysis.json')
 const summary=cli('analyze','--project',project,'--out',analysis)
 const input=analyze(project),doc=read(analysis)
 facts.project=input.report.summary
 assert.equal(summary.errors,0);assert.equal(doc.materials[0].slots.at(-1).texture.status,'null')
 assert.equal(doc.materials[0].shader.status,'builtin')
 assert.equal(doc.scenes[0].renderers[0].id,ids.base)
 assert.equal(doc.scenes[0].renderers[0].mesh.fileID,'-7733112211008877330')
 assert.equal(doc.scenes[0].renderers[0].mesh.guid,'0'.repeat(31)+'1')
 assert.equal(doc.scenes[0].renderers[0].bones.length,2)
 assert.throws(()=>unityObjects('--- !u!1 &1\nGameObject: {m_Name: A}\n--- !u!1 &1\nGameObject: {m_Name: B}'))
 assert.throws(()=>unityObjects('--- !u!1 &9223372036854775808\nGameObject: {m_Name: A}'))
 pass('Unity 文本工程、64 位标识、层级、空槽与内置资源分开记录')
 const draft=path.join(temp,'suggested.json')
 const reviewed=cli('plan','--project',project,'--entry','Assets/Studio.prefab','--source-version','draft1','--out',draft)
 assert.equal(reviewed.review.length,plan.parts.length)
 assert.equal(read(draft).parts[0].renderers[0].id,ids.base)
 const proposed=await compile(input,read(draft))
 assert.equal(proposed.instances.length,plan.parts.length)
 assert.ok(proposed.instances.every(v=>/^part\.[0-9a-f]{24}$/.test(v.id)))
 pass('由预制体生成可编译计划，保留精确组件编号和 GLB 节点')
 const badRig=async(edit,expected)=>{
  const copy=structuredClone(input.report)
  edit(copy.scenes[0].renderers[0])
  await assert.rejects(compile({...input,report:copy},plan),expected)
 }
 await badRig(r=>{r.bones[1].name='PivotWrong'},/顺序或名称/)
 await badRig(r=>{r.bones.reverse()},/顺序或名称/)
 await badRig(r=>{r.bones[1].chain[0].transform='777'},/根骨骼/)
 await badRig(r=>{r.bones[1].chain.at(-1).position[1]+=.01},/静置变换/)
 pass('有序骨骼名称、根节点、静置变换和错误匹配拦截')
 const planB=structuredClone(plan)
 planB.materials['Assets/Test.mat'].palette.dynamic=false
 const baked=await compile(input,planB)
 const offline=baked.doc.parts[0].materials[0]
 const pixel=id=>Array.from(PNG.sync.read(baked.assets.get(id).data).data.subarray(0,4))
 assert.deepEqual(pixel(offline.metalnessMap),[255,159,70,255])
 assert.equal(offline.roughnessMap,offline.metalnessMap)
 assert.deepEqual(pixel(offline.normalMap),[128,128,255,255])
 assert.deepEqual(pixel(offline.aoMap),[144,255,255,255])
 const base=PNG.sync.read(fs.readFileSync(path.join(assets,'Grid.png')))
 const mask=PNG.sync.read(fs.readFileSync(path.join(assets,'Mask.png')))
 const palette=plan.materials['Assets/Test.mat'].palette.colors
 const painted=tintPixels(base,mask,palette)
 assert.deepEqual(pixel(offline.map),Array.from(painted.data.slice(0,4)))
 base.data[3]=77;assert.equal(tintPixels(base,mask,palette).data[3],77);base.data[3]=255
 facts.channels={metalRough:pixel(offline.metalnessMap),normal:pixel(offline.normalMap),ao:pixel(offline.aoMap),tint:pixel(offline.map)}
 pass('金属度 R、平滑度 A、遮蔽 G、法线翻转与线性空间遮罩烘焙')
 const first=await publish(cfg)
 assert.equal(index().current,first.revision)
 assert.equal(first.qa.maxResetErrorMeters,0);assert.equal(first.qa.maxAnimationResetErrorMeters,0)
 assert.equal(first.qa.pngRoundtrip,true)
 assert.ok(first.qa.compositeChecks[0].first.every((v,i)=>Math.abs(v-painted.data[i])<=1))
 assert.equal(first.qa.compositorDraws,1,'相同来源和配色应复用一个渲染目标')
 assert.equal(first.qa.uvReads.length,2);assert.ok(first.qa.uvReads.every(x=>x.attribute==='texcoord_4'&&x.count===24&&x.maxByteDelta<=1))
 facts.first=first.revision;facts.technical=first.qa
 const rel='registry/releases/'+first.revision+'/'
 const mapping=read(entry(rel+'mappings.json')),registry=read(entry(rel+'assets.json'))
 assert.equal(mapping.length,plan.parts.length)
 assert.equal(mapping[0].model,mapping[1].model)
 assert.equal(registry.artifacts.filter(v=>v.kind==='model').length,plan.parts.length-1)
 const model=registry.artifacts.find(v=>v.id===mapping[0].model)
 assert.equal(model.origins.length,2);assert.ok(fs.readFileSync(entry(model.path)).equals(fs.readFileSync(path.join(assets,'Gauge.glb'))))
 const deps=cli('refs','--library',library,'--id',model.id)
 assert.equal(deps.reverse.filter(v=>v.relation==='model').length,2)
 assert.equal(deps.reverse.filter(v=>v.relation==='slot').length,2)
 const origin=cli('refs','--library',library,'--id','Assets/Grid.png')
 assert.ok(origin.reverse.some(v=>v.field==='m_TexEnvs._BaseMap'))
 assert.ok(origin.reverse.some(v=>v.from==='test.gauge'&&v.relation==='renderer'))
 assert.ok(origin.reverse.some(v=>v.from==='test.layer'&&v.relation==='renderer'))
 assert.equal(cli('verify','--library',library).artifacts,first.artifacts)
 const again=await publish(cfg)
 assert.equal(again.revision,first.revision);assert.ok(again.reused)
 assert.equal(index().releases.length,1)
 pass('GLB 与自包含 glTF 共享内容，保留双来源，正反向依赖及重复发布校验')
 assert.ok(first.qa.seams[0].checks>=15&&first.qa.seams[0].maximumIncreaseMeters===0)
 const reference=path.join(temp,'views'),viewRoot=entry('reports/comparison/'+first.revision)
 fs.mkdirSync(reference)
 for(const view of first.qa.views){
  const file=view+'.png'
  fs.copyFileSync(path.join(viewRoot,file),path.join(report,'view-'+file))
 }
 fs.copyFileSync(path.join(viewRoot,'front.png'),path.join(reference,'front.png'))
 copyReview(first,entry,report)
 const known=PNG.sync.read(fs.readFileSync(path.join(viewRoot,'right.png')))
 const at=(known.width*100+350)*4
 known.data[at]=known.data[at]>127?known.data[at]-91:known.data[at]+91
 fs.writeFileSync(path.join(reference,'right.png'),PNG.sync.write(known))
 const visual=cli('compare','--library',library,'--reference',reference,'--out',path.join(temp,'diff'))
 assert.equal(visual.compared,2);assert.equal(visual.results[0].changed,0)
 assert.equal(visual.results[1].changed,1);assert.equal(visual.results[1].peak,91)
 assert.deepEqual(visual.results[1].bounds,{left:350,right:350,top:100,bottom:100})
 assert.ok(visual.missing.includes('back')&&visual.characterMatch===null)
 facts.visual={scope:'controlled single-pixel change',changed:visual.results[1].changed,bounds:visual.results[1].bounds}
 pass('接缝增量、固定机位、单像素色差定位和未提供参考图的状态')
 const raw=fs.readFileSync(first.runtime)
 const {doc:assembly}=await readRuntime(raw)
 assert.equal(assembly.library.revision,first.revision)
 assert.deepEqual([0,.25,.5,.75,1].map(v=>lerpRule(assembly.bindings[0],v)),[0,.05,.25,.6,.95])
 for(const curve of [[[0,1],[0,2],[1,2]],[[0,0],[.5,1]],[[0,0],[1,NaN]]]){
  const x=structuredClone(assembly);x.bindings[0].curve=curve;assert.throws(()=>checked(x))
 }
 const corrupt=unzipSync(raw)
 const altered=unzipSync(raw)
 const info=JSON.parse(Buffer.from(altered['manifest.json']).toString())
 info.records[0].name='another.glb'
 altered['manifest.json']=Buffer.from(JSON.stringify(info))
 await assert.rejects(readRuntime(zipSync(altered,{level:0})),/登记表摘要/)
 const image=Object.keys(corrupt).find(k=>k.startsWith('textures/'))
 corrupt[image][5]^=1
 const broken=zipSync(corrupt,{level:0})
 await assert.rejects(readRuntime(broken),/摘要/)
 const badPath=zipSync({...corrupt,'..//other':Buffer.from('bad')},{level:0})
 await assert.rejects(readRuntime(badPath),/路径/)
 pass('曲线端点、重复采样、非有限值、损坏运行包和额外条目拒绝')
 const initial=JSON.stringify(index()),file=path.join(assets,'Mask.png.meta'),original=fs.readFileSync(file)
 fs.writeFileSync(file,fs.readFileSync(path.join(assets,'Grid.png.meta')))
 await assert.rejects(publish(cfg),/重复.*GUID/)
 fs.renameSync(file,path.join(temp,'mask-meta'))
 await assert.rejects(publish(cfg),/missing-guid/)
 fs.writeFileSync(file,original)
 const conflict=structuredClone(plan)
 conflict.parts[0].renderer='-9999';fs.writeFileSync(planFile,JSON.stringify(conflict))
 await assert.rejects(publish(cfg),/找不到渲染器/)
 assert.equal(JSON.stringify(index()),initial)
 const separated=structuredClone(plan)
 separated.seams[0].pairs=[[0,0,0]]
 fs.writeFileSync(planFile,JSON.stringify(separated))
 await assert.rejects(publish(cfg),/接缝距离增长超限/)
 assert.equal(JSON.stringify(index()),initial)
 assert.equal(fs.readdirSync(entry('reports/quarantine')).length,4)
 assert.equal((await selectRevision(library)).revision,first.revision)
 pass('重复 GUID、缺失贴图来源和失效渲染器写入隔离报告，当前版本未改变')
 fs.writeFileSync(planFile,JSON.stringify(planB))
 const second=await publish(cfg)
 assert.notEqual(first.revision,second.revision)
 assert.equal(index().current,second.revision);assert.equal(index().previous,first.revision)
 const rollback=cli('activate','--library',library,'--revision',first.revision)
 assert.ok(rollback.active);assert.equal(index().previous,second.revision)
 assert.equal(index().releases.length,2)
 assert.equal((await selectRevision(library,second.revision)).active,false)
 const runtime=fs.readFileSync(second.runtime)
 fs.writeFileSync(second.runtime,runtime.subarray(0,80))
 await assert.rejects(selectRevision(library,second.revision,true),/摘要或长度/)
 assert.equal(index().current,first.revision);fs.writeFileSync(second.runtime,runtime)
 assert.equal((await selectRevision(library,second.revision)).verified,true)
 pass('双版本发布、回滚、旧版可读和损坏版本切换拒绝')
 return {runtime:raw,broken:Buffer.from(broken),assembly,base,mask}
}
let service,browser
function checkExe(){
 return execFileSync(exe,['--verify'],{cwd:app,windowsHide:true,encoding:'utf8'}).trim()
}
async function start(){
 service=spawn(exe,['--headless','--port','0'],{cwd:app,windowsHide:true})
 let data=''
 return new Promise((resolve,reject)=>{
  const timeout=setTimeout(()=>reject(Error('local service timeout')),17000)
  service.once('error',reject);service.once('exit',code=>{clearTimeout(timeout);reject(Error('service exit '+code))})
  service.stdout.on('data',bytes=>{
   data+=bytes.toString()
   const url=data.match(/READY (http:\/\/127.0.0.1:\d+\/)/)
   if(url){clearTimeout(timeout);resolve(url[1])}
  })
 })
}
async function stop(){
 if(service&&service.exitCode===null&&service.signalCode===null){
  const exit=once(service,'exit');service.kill();await exit
 }
 service=null
}
async function pageFor(url){
 const local=url.startsWith('file:')
 const page=await browser.newPage({offline:local,viewport:{width:1360,height:860},acceptDownloads:true})
 page.setDefaultTimeout(12000)
 page.on('pageerror',e=>errors.push(e.message))
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,250))})
 page.on('dialog',d=>d.accept())
 await page.route('**/*',route=>{
  const path=route.request().url()
  if(!/^https?:/.test(path)||!local&&path.startsWith(url))return route.continue()
  errors.push(path);return route.abort()
 })
 await page.goto(url)
 await page.waitForSelector('[data-ready="yes"]')
 const el=selector=>page.locator(selector).first()
 const idle=async()=>{
  await page.waitForFunction(()=>!document.querySelector('#app').inert)
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
 }
 await idle()
 const selector=(a,ref)=>'[data-act="'+a+'"]'+(ref===undefined?'':'[data-ref="'+ref+'"]')
 const act=async(a,ref)=>{await el(selector(a,ref)).click();await idle()}
 const change=async(k,value)=>{
  const item=el('[data-edit="'+k+'"]:not([type=range])')
  await item.evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}))},String(value));await idle()
 }
 const exportFile=async(a,ref)=>{
  await act('export')
  const wait=page.waitForEvent('download')
  await el('#popover '+selector(a,ref)).click()
  const dl=await wait;await idle()
  assert.equal(await dl.failure(),null);return fs.readFileSync(await dl.path())
 }
 const open=async data=>{
  await act('import')
  const choosing=page.waitForEvent('filechooser')
  await el('#popover '+selector('open-pack')).click()
  await (await choosing).setFiles({name:'test.sss.zip',mimeType:'application/zip',buffer:data})
  await idle()
 }
 return {page,el,idle,act,change,exportFile,open}
}
function glbImage(bytes,gltf,idx){
 const texture=gltf.textures[idx],image=gltf.images[texture.source],v=gltf.bufferViews[image.bufferView]
 const offset=28+bytes.readUInt32LE(12)+(v.byteOffset||0)
 return PNG.sync.read(bytes.subarray(offset,offset+v.byteLength))
}
async function integration({runtime,broken,assembly,base,mask}){
 // Remove all access to the source project by relocating it within the isolated test area.
 const original=fs.realpathSync(project),isolated=path.join(temp,'disconnected-source')
 assert.equal(path.dirname(original),temp);assert.equal(path.dirname(isolated),temp)
 fs.renameSync(original,isolated)
 const current=entry(index().releases.find(r=>r.revision===facts.first).runtime)
 const zip=path.join(temp,'rebuilt.sss.zip')
 fs.renameSync(current,path.join(temp,'source-runtime.sss.zip'))
 const result=cli('repack','--library',library,'--out',zip)
 assert.ok(result.verified&&result.sha256===hash(runtime)&&fs.readFileSync(zip).equals(runtime))
 fs.copyFileSync(zip,current,fs.constants.COPYFILE_EXCL)
 pass('隔离源工程和原运行包，仅用标准化层重建相同 SHA-256 的运行包')
 assert.match(checkExe(),/ASSETS 0 \/ REVISIONS 0 \/ ISSUES 0/)
 const url=await start()
 browser=await chromium.launch({headless:true,channel:'chrome',args:process.env.SSS_GPU==='1'?[]:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
 facts.review=await testReview(browser,report)
 pass('离线 HTML 检查页的机位、贴图和模型反查、64 位 ID、登记链接及七种窗口宽度')
 const {page,el,act,idle,change,exportFile,open}=await pageFor(url)
 const catalog=()=>page.evaluate(()=>fetch('/api/catalog').then(r=>r.json()))
 const meshCount=async()=>Number(await el('[data-stat=meshes]').innerText())
 // The fixture contains one mesh per part. Its shared top starts hidden,
 // so model registration and visible geometry have different totals.
 const visible=plan.parts.filter(p=>p.visible!==false).length
 const checkParts=async()=>{
  assert.equal(Number(await el('#part-count').textContent()),plan.parts.length)
  assert.equal(await meshCount(),visible,await el('#notice').innerText())
 }
 try{
  await open(broken)
  assert.match(await el('#notice').innerText(),/摘要/)
  assert.equal((await catalog()).assets.length,0);assert.equal(await meshCount(),0)
  fs.writeFileSync(entry('characters/0000/default.sss.zip'),runtime,{flag:'wx'})
  await page.reload();await page.waitForSelector('[data-ready="yes"]');await idle()
  await checkParts()
  assert.equal((await catalog()).versions.length,0)
  assert.ok(await el('#dirty').isHidden())
  assert.equal(serializeProject(parseProject((await exportFile('save-project')).toString())),serializeProject(assembly))
  pass('多部件运行包作为默认人物起点，自动装配并保留参数、材质与骨架绑定')
  await act('import');await act('open-release')
  await checkParts()
  assert.equal((await catalog()).assets.length,JSON.parse(serializeProject(assembly)).resources.length)
  const rec=read(entry('records/'+assembly.parts[0].asset+'.json'))
  assert.equal(rec.origin,'sss-runtime')
  assert.deepEqual(rec.info.provenance.sources,['Assets/Gauge.glb','Assets/Second.gltf'])
  pass('隔离原工程，空库拒绝破损包，Windows 当前发布版校验并登记来源')
  await el('#settings-open').click()
  await el('#popover [data-act=advanced][data-ref=shape]').click();await idle()
  assert.equal(await el('#slots [data-slot=top]').getAttribute('data-status'),'off')
  await act('visible','top')
  assert.equal(await meshCount(),plan.parts.length)
  await act('undo')
  await checkParts()
  assert.ok((await page.locator('body').innerText()).includes('宽度校准'))
  await change('value:face.width',.75)
  assert.equal(await el('input[type=range][data-edit="morph:0"]').inputValue(),'0.6')
  await change('expression:id','rise');await change('expression:weight',.5)
  assert.equal(await el('input[type=range][data-edit="morph:0"]').inputValue(),'0.8')
  await orbit(page);await idle()
  await page.screenshot({path:path.join(report,'expressions.png')})
  await act('tab','drivers')
  await act('edit-rule','0')
  assert.equal((await el('#rule-curve').inputValue()),JSON.stringify(assembly.bindings[0].curve))
  await act('apply-rule')
  await act('tab','materials');await change('material:0:role','hair')
  await change('tint:0:0','#ed8073')
  await el('input[data-edit="tint:0:1"]').scrollIntoViewIfNeeded()
  await page.screenshot({path:path.join(report,'materials.png')})
  await act('save')
  const stored=await catalog()
  assert.equal(stored.versions.length,1)
  const current=read(entry('assemblies/0000/'+stored.head+'.json'))
  assert.equal(current.labels['face.width'],'宽度校准')
  assert.equal(current.parts[0].materials[0].label,'Coated')
  assert.equal(current.expression.id,'rise');assert.equal(current.expression.weight,.5)
  assert.equal(current.parts[0].materials[0].tints[0],'#ed8073')
  assert.equal(current.library.revision,facts.first)
  pass('参数曲线编辑、表情混合、分区颜色与角色版本保存')
  const card=await exportFile('save-card')
  const doc=await readCard(new File([card],'qa.png'))
  assert.equal(serializeProject(doc),JSON.stringify(current))
  const mesh=await exportFile('save-model','glb')
  const result=await validator.validateBytes(mesh,{maxIssues:60})
  assert.equal(result.issues.numErrors+result.issues.numWarnings,0,JSON.stringify(result.issues.messages))
  const gltf=JSON.parse(mesh.toString('utf8',20,20+mesh.readUInt32LE(12)))
  const original=fs.readFileSync(path.join(isolated,'Assets/Gauge.glb'))
  const initial=JSON.parse(original.toString('utf8',20,20+original.readUInt32LE(12)))
  const attribute=(bytes,file,name)=>{
   const p=file.meshes.find(m=>m.primitives[0].attributes.JOINTS_0!==undefined).primitives[0]
   const accessor=file.accessors[p.attributes[name]]
   assert.ok(accessor,name)
   const view=file.bufferViews[accessor.bufferView]
   const start=28+bytes.readUInt32LE(12)+(view.byteOffset||0)+(accessor.byteOffset||0)
   assert.equal(view.byteStride||8,8)
   return bytes.subarray(start,start+accessor.count*8)
  }
  for(let i=0;i<5;i++){
   const key='TEXCOORD_'+i
   assert.deepEqual(attribute(mesh,gltf,key),attribute(original,initial,key))
  }
  pass('五套 UV 保留，WebGL 2 读取第五套采样，GLB 逐值往返一致')
  const mat=gltf.materials.find(m=>m.name==='Glaze')
  const baseInfo=mat.pbrMetallicRoughness.baseColorTexture
  assert.deepEqual(baseInfo.extensions.KHR_texture_transform.scale,[1.25,.5])
  assert.deepEqual(baseInfo.extensions.KHR_texture_transform.offset,[-.125,.375])
  const sampler=gltf.samplers[gltf.textures[baseInfo.index].sampler]
  assert.deepEqual([sampler.wrapS,sampler.wrapT,sampler.minFilter],[33648,33071,9987])
  pass('Unity 纹理纵向偏移转换、平铺、镜像与钳位、三线性过滤和合成共享')
  const image=glbImage(mesh,gltf,baseInfo.index)
  const expected=tintPixels(base,mask,current.parts[0].materials[0].tints)
  assert.equal(image.data.length,expected.data.length)
  const diff=Math.max(...image.data.map((n,i)=>Math.abs(n-expected.data[i])))
  assert.ok(diff<=2,'GPU / CPU color delta '+diff)
  const packed=glbImage(mesh,gltf,mat.pbrMetallicRoughness.metallicRoughnessTexture.index)
  assert.equal(packed.data[1],159);assert.equal(packed.data[2],70)
  facts.exchange={glb:mesh.length,errors:result.issues.numErrors,warnings:result.issues.numWarnings,
   checkedChannels:image.data.length,maxChannelDelta:diff,card:card.length}
  pass('PNG 角色卡回读、GLB 着色烘焙与金属度和粗糙度逐通道检查')
  const transfer=await exportFile('save-pack')
  await page.close();await stop()
  assert.match(checkExe(),/REVISIONS 1 \/ ISSUES 0/)
  const offline=pathToFileURL(outputs.web).href
  for(const [name,bytes] of [['运行包',runtime],['移交包',transfer]]){
   const s=await pageFor(offline)
   try{
    await s.open(bytes)
    const back=parseProject((await s.exportFile('save-project')).toString())
    assert.equal(serializeProject(back),serializeProject(name==='运行包'?assembly:doc))
    const before=await s.exportFile('save-model','obj')
    await s.open(broken)
    assert.match(await s.el('#notice').innerText(),/摘要/)
    const after=await s.exportFile('save-model','obj')
    assert.ok(before.equals(after))
    if(name==='移交包'){
     await s.act('save')
     await s.page.reload();await s.page.waitForSelector('[data-ready="yes"]');await s.idle()
     assert.equal(serializeProject(parseProject((await s.exportFile('save-project')).toString())),serializeProject(doc))
    }
    pass('断网单文件空库恢复'+name+'，损坏包不替换已有场景')
   }finally{await s.page.close()}
  }
  assert.deepEqual(errors,[])
 }catch(error){
  if(!page.isClosed())console.log('last notice',await el('#notice').textContent().catch(()=>''));throw error
 }
}
try{
 init()
 const result=await technical()
 await integration(result)
 fs.writeFileSync(path.join(report,'validation.json'),JSON.stringify({...checks,verified:true,date:new Date().toISOString()},null,2)+'\n')
 console.log('Pipeline passed',tests.length)
}finally{
 await browser?.close();await stop()
 const canonical=fs.realpathSync(temp)
 assert.ok(canonical===temp&&path.dirname(canonical)===parent&&/^build-[a-z0-9]{6}$/i.test(path.basename(canonical)))
 fs.rmSync(canonical,{recursive:true,force:false,maxRetries:3,retryDelay:200})
}
