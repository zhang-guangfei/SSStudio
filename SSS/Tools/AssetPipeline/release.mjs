import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {zipSync} from 'three/addons/libs/fflate.module.js'
import {demand,references,strictJSON,parseProject} from '../../Core/Shared/document.mjs'
import {readRuntime,runtimePath} from '../../Core/IO/Packages/runtime-package.mjs'
import {analyze,hash,MiB,projectRoot} from './project.mjs'
import {compile,json,version} from './compile.mjs'
import {reviewHTML} from './review.mjs'
import {browserCheck} from './verify.mjs'

import layout from '../Library/layout.json' with {type:'json'}
export const folders=layout.offlineFolders
const format='SSS.LibraryVersions'
const revisionFormat=/^[a-f0-9]{64}$/
const indexFile='registry/versions.json'
const manifestFile=r=>'registry/releases/'+r+'/manifest.json'
const zipPath=r=>'bundles/'+r+'.sss.zip'
const fixedTime=new Date(2000,0,1,0,0,0)
function within(parent,p){
 const rel=path.relative(parent,p)
 return !path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep)
}
function at(root,file){
 demand(file&&!/[\\:\0]/.test(file)&&file.split('/').every(s=>s&&s!=='.'&&s!=='..'),'非法登记路径。')
 let current=root
 for(const s of file.split('/')){
  current=path.join(current,s)
  demand(!fs.lstatSync(current,{throwIfNoEntry:false})?.isSymbolicLink(),'资料库中存在链接 · '+file)
 }
 demand(within(root,current),'路径越界。')
 return current
}
function directory(root,relative){
 const full=at(root,relative);fs.mkdirSync(full,{recursive:true})
 demand(fs.realpathSync(full)===full,'库路径须为实际目录。')
 return full
}
function openLibrary(destination,project=null){
 const target=path.resolve(destination)
 demand(target!==path.parse(target).root,'资料库不可使用磁盘根目录。')
 let ancestor=target
 while(!fs.existsSync(ancestor))ancestor=path.dirname(ancestor)
 const canonical=path.join(fs.realpathSync(ancestor),path.relative(ancestor,target))
 if(project){
  const input=projectRoot(project)
  demand(!within(input,canonical)&&!within(canonical,input),'请把资料库与源工程分开放置。')
 }
 fs.mkdirSync(canonical,{recursive:true})
 for(const dir of folders)directory(canonical,dir)
 return canonical
}
function readIndex(root){
 const f=at(root,indexFile)
 if(!fs.existsSync(f))return {format,version:1,current:null,releases:[]}
 const v=JSON.parse(fs.readFileSync(f,'utf8'))
 demand(v.format===format&&v.version===1&&Array.isArray(v.releases)&&v.releases.every(r=>
  revisionFormat.test(r.revision)&&revisionFormat.test(r.manifestHash))&&
  v.releases.some(r=>r.revision===v.current),'资料库版本表有误。')
 return v
}
function commit(root,next){
 const temp=at(root,'registry/.next-'+randomUUID())
 fs.writeFileSync(temp,json(next),{flag:'wx',flush:true})
 fs.renameSync(temp,at(root,indexFile))
}
function inStage(root,callback){
 const parent=at(root,'registry')
 const temp=fs.mkdtempSync(path.join(parent,'.stage-'))
 return Promise.resolve().then(()=>callback(temp)).finally(()=>{
  const check=fs.realpathSync(temp)
  if(check===temp&&path.dirname(check)===parent&&/^\.stage-[a-z0-9]{6}$/i.test(path.basename(check)))
   fs.rmSync(check,{recursive:true,force:false,maxRetries:2})
 })
}
function snapshotHash(file,expected){
 const s=fs.statSync(file)
 demand(s.isFile()&&s.size===expected.bytes&&hash(fs.readFileSync(file))===expected.sha256,
  '资产摘要或长度不符 · '+path.basename(file))
}
function graph(c){
 const nodes=new Set(['assembly',...c.instances.map(p=>p.id),...c.assets.keys(),...c.materials.map(m=>m.id)])
 // Runtime dependencies and source object evidence are both searchable.
 // Evidence-only nodes do not imply a file is needed by the browser.
 const edges=c.edges.slice(),emitted=new Set()
 function source(from,to,relation,details={}){
  if(!to)return
  const edge={from,to,relation,evidence:'source',resolution:'resolved',scope:'audit',...details}
  const key=JSON.stringify(edge)
  if(emitted.has(key))return
  emitted.add(key);nodes.add(to);edges.push(edge)
 }
 function pointer(from,ref,field){
  if(!ref?.file||!ref.key||!['object','asset'].includes(ref.status))return
  source(from,ref.key,'pointer',{field,fileID:ref.fileID,guid:ref.guid})
  source(ref.key,ref.file,'defined-in')
 }
 for(const item of c.instances){
  for(const r of item.renderers){
   const key=item.entry+'#'+r.id
   source(item.id,key,'renderer',{path:r.path})
   source(key,item.entry,'defined-in')
   pointer(key,r.mesh,'m_Mesh')
   for(const m of r.materials)pointer(key,m.source,'m_Materials['+m.slot+']')
  }
 }
 for(const m of c.materials){
  source(m.id,m.source.key,'material-source')
  pointer(m.source.key,m.properties.shader,'m_Shader')
  for(const t of m.properties.slots)pointer(m.source.key,t.texture,'m_TexEnvs.'+t.slot)
 }
 for(const a of c.assets.values())for(const op of a.origins)for(const input of op.inputs){
  source(a.id,input.file,'source-file',{operation:op.operation,property:input.property})
 }
 const forward=new Map(),reverse=new Map()
 for(const [i,e] of edges.entries()){
  demand(nodes.has(e.from)&&nodes.has(e.to),'依赖未解决 · '+e.from+' → '+e.to)
  for(const [map,key] of [[forward,e.from],[reverse,e.to]]){
   if(!map.has(key))map.set(key,[])
   map.get(key).push(i)
  }
 }
 const seen=new Set(),todo=['assembly']
 while(todo.length){
  const key=todo.pop()
  if(seen.has(key))continue
  seen.add(key)
  for(const i of forward.get(key)||[])todo.push(edges[i].to)
 }
 demand(seen.size===nodes.size,'有标准化文件未进入装配闭包。')
 return {nodes:[...nodes],edges,forward:Object.fromEntries(forward),reverse:Object.fromEntries(reverse)}
}

export async function bundle(c){
 const payload={},records=[]
 for(const id of references(c.doc)){
  const a=c.assets.get(id)
  const sources=[...new Set(a.origins.flatMap(o=>o.inputs.map(x=>x.file)))].sort()
  records.push({id,kind:a.kind,name:a.name,bytes:a.bytes,sources})
  payload[runtimePath(a.kind,id)]=a.data
 }
 const manifest={format:'SSS.RuntimeBundle',version:1,library:c.library,revision:c.revision,assemblySHA256:hash(c.assembly),
  records,prefabs:c.instances.map(({id,slot,model,materialCount,morphCount,renderers})=>({
   id,slot,model,materialCount,morphCount,renderers:renderers.map(({id,meshes})=>({id,meshes}))}))}
 manifest.manifestSHA256=hash(JSON.stringify(manifest))
 const bytes=zipSync({'manifest.json':json(manifest),'assembly.json':Buffer.from(c.assembly),...payload},
  {level:0,mtime:fixedTime})
 const check=await readRuntime(bytes)
 demand(check.doc.library.revision===c.revision&&check.pending.size===records.length,'运行包回读失败。')
 return bytes
}
async function stage(temp,c,report){
 const files=[],rev=c.revision,reg='registry/releases/'+rev+'/'
 function put(file,content,kind,identity){
  const data=typeof content==='string'||content instanceof Uint8Array?content:json(content)
  const target=at(temp,file)
  fs.mkdirSync(path.dirname(target),{recursive:true})
  fs.writeFileSync(target,data,{flag:'wx'})
  const item={path:file,bytes:Buffer.byteLength(data),sha256:hash(data),kind,id:identity}
  snapshotHash(target,item)
  files.push(item)
  return item
 }
 const graphData=graph(c),artifacts=[],category=new Map(),mappings=[]
 put('source/manifests/'+rev+'.json',c.manifest,'sources')
 for(const a of c.assets.values()){
  const group={model:'meshes',texture:'textures',profile:'presets'}[a.kind]
  const stored='standard/'+group+'/'+a.id.slice(0,2)+'/'+a.id
  const record=put(stored,a.data,a.kind,a.id)
  artifacts.push({...record,layer:'standard',profile:'uncompressed-webgl2',converter:version,name:a.name,origins:a.origins})
 }
 const store=(folder,name,type,info)=>put('standard/'+folder+'/'+rev+'/'+name+'.json',info,type,name)
 for(const prefab of c.instances){
  const {id,category:key,slot}=prefab,{info}=c.models.get(slot)
  demand(typeof key==='string'&&key.length>0&&key.length<120,'资产分类无效。')
  const values=category.get(key)??[];values.push(id);category.set(key,values)
  store('prefabs',id,'prefab',prefab)
  store('skeletons',id,'skeleton',{format:'SSS.Skeleton',version:1,model:prefab.model,nodes:info.hierarchy,skins:info.skins})
  store('morphs',id,'morphs',{model:prefab.model,channels:info.morphs})
  store('animations',id,'animations',{model:prefab.model,clips:info.animation})
  mappings.push({prefab:id,slot,model:prefab.model,meshes:info.meshes,materials:info.materials,
   source:prefab.entry,renderers:prefab.renderers.map(({id,path,mesh,node,materials})=>({id,path,mesh,node,materials}))})
 }
 for(const mat of c.materials)store('materials',mat.id,'material',mat)
 store('lighting','scene','lighting',{settings:c.doc.light,embedded:[...c.models].map(([slot,{info}])=>({slot,cameras:info.cameras,lights:info.lights}))})
 store('expressions','presets','expressions',{parameters:c.manifest.plan.parameters??[],bindings:c.doc.bindings,expressions:c.doc.expressions??[]})
 store('presets','assembly','assembly',c.assembly)
 put(reg+'dependencies.json',graphData,'graph')
 put(reg+'sources.json',{version:1,projectVersion:c.manifest.projectVersion,files:c.manifest.files,
  sourceObjects:graphData.edges.filter(edge=>edge.scope==='audit')},'sources-index')
 put(reg+'categories.json',Object.fromEntries(category),'categories')
 put(reg+'mappings.json',mappings,'mapping')
 put(reg+'assets.json',{format:'SSS.Registry',version:1,revision:rev,
  catalog:c.instances.map(p=>({id:p.id,category:p.category,slot:p.slot,...p.catalog,model:p.model,status:'verified'})),artifacts},'registry')
 put('reports/conversion/'+rev+'.json',{summary:report.summary,warnings:c.warnings,problems:report.problems,
  converter:version,coordinates:{target:'right-handed Y up, metres',model:'glTF authored space',
  prefabTransform:'mirror X on both sides of the Unity local-to-world matrix',normal:'OpenGL',textureOrigin:'glTF UV, flipY=false'},
  modelChecks:[...c.models].map(([slot,m])=>({slot,...m.validation})),parameterSamples:c.samples},'conversion')
 const output=put(zipPath(rev),await bundle(c),'runtime')
 const {qa,views}=await browserCheck(at(temp,output.path),{seams:c.manifest.plan.seams})
 const angles=views.map(({png,id,...camera})=>{
  const shot=put('reports/comparison/'+rev+'/'+id+'.png',Buffer.from(png,'base64'),'view',id)
  return {id,path:shot.path,sha256:shot.sha256,...camera}
 })
 qa.views=angles.map(v=>v.id)
 if(qa.exchange.warnings)c.warnings.push('GLB 交换文件有 '+qa.exchange.warnings+' 条验证警告，见报告。')
 const validation={format:'SSS.Validation',version:1,revision:rev,verified:true,scope:'technical checks on selected sources',
  levels:{L0:'source hashes recorded',L1:'dependency closure verified',L2:'GLB and ZIP checked',
   L3:'joint, weight, UV and source position checks',L4:qa.seams.length?'specified seam pairs checked':'assembly checked, seams not specified',
   L5:'parameter samples and reset checked',L6:'fixed cameras captured, awaiting reference',L7:'assembly, card, GLB and standalone runtime load checked'},
  warnings:c.warnings,browser:qa}
 put('reports/validation/'+rev+'.json',validation,'validation')
 put('reports/comparison/'+rev+'.json',{revision:rev,visualComparison:'pending',sourceImage:null,characterMatch:null,
  views:angles,light:c.doc.light,resolution:[720,720],seams:qa.seams,
  restVertexComparison:[...c.models].map(([slot,m])=>({slot,method:m.validation.mapping,
   maximumSourceErrorMeters:m.validation.maximumSourceErrorMeters,
   reference:m.validation.conversion?'Blender imported basis in world space':'source glTF accessors'})),seamComparison:qa.seams.length?'specified pairs only':'pending'},'comparison')
 put('reports/validation/'+rev+'.html',reviewHTML(c,qa,angles,output.bytes),'review')
 return {files,output,qa}
}
async function locked(root,op){
 const lock=at(root,'registry/.publish.lock')
 let handle
 try{handle=fs.openSync(lock,'wx')}catch(e){
  if(e.code==='EEXIST')throw Error('已有任务正在发布，请等待完成。')
  throw e
 }
 try{fs.writeFileSync(handle,String(process.pid));return await op()}
 finally{fs.closeSync(handle);fs.unlinkSync(lock)}
}
function checkRevision(root,record,withoutRuntime=false){
 const file=at(root,manifestFile(record.revision)),data=fs.readFileSync(file)
 demand(hash(data)===record.manifestHash,'发行清单摘要不一致。')
 const m=JSON.parse(data)
 demand(m.format==='SSS.Release'&&m.version===1&&m.revision===record.revision&&Array.isArray(m.files)&&
  new Set(m.files.map(f=>f.path)).size===m.files.length&&m.files.some(item=>item.path===zipPath(record.revision)&&item.kind==='runtime'),
  '发行清单格式无效或丢失运行包。')
 for(const item of m.files)if(!withoutRuntime||item.path!==zipPath(record.revision))snapshotHash(at(root,item.path),item)
 if(withoutRuntime)return m
 return {revision:record.revision,verified:true,artifacts:m.files.length,runtime:at(root,zipPath(record.revision)),
  review:m.files.some(f=>f.kind==='review')?at(root,'reports/validation/'+record.revision+'.html'):undefined}
}
// Recreate the exact distribution from validated standard assets without the
// authoring project, Blender, or the original runtime ZIP. Never change the index.
export async function repack(destination,revision,out){
 const root=fs.realpathSync(destination),idx=readIndex(root)
 const record=idx.releases.find(item=>item.revision===(revision??idx.current))
 demand(record,'未找到可重建的发行版本。')
 const release=checkRevision(root,record,true)
 const filename=path.resolve(out)
 let parent=path.dirname(filename)
 while(!fs.existsSync(parent))parent=path.dirname(parent)
 const target=path.join(fs.realpathSync(parent),path.relative(parent,filename))
 demand(target.toLowerCase().endsWith('.zip')&&!within(root,target),'请输出到资料库外的新 ZIP 文件。')
 const read=(kind,id)=>{
  const item=release.files.find(item=>item.kind===kind&&(id===undefined||item.id===id))
  demand(item,'发行版本缺少 '+kind)
  const bytes=fs.readFileSync(at(root,item.path))
  demand(hash(bytes)===item.sha256,'重建期间数据发生变化。')
  return bytes
 }
 const assembly=read('assembly').toString('utf8'),doc=parseProject(assembly)
 const instances=doc.parts.map(part=>JSON.parse(read('prefab',part.prefab)))
 const registry=JSON.parse(read('registry'))
 demand(registry.revision===record.revision&&doc.library.revision===record.revision&&release.library===doc.library.id,'标准化资产版本不一致。')
 const assets=new Map(registry.artifacts.map(a=>[a.id,{...a,data:read(a.kind,a.id)}]))
 const bytes=await bundle({library:doc.library.id,revision:record.revision,instances,doc,assets,assembly})
 const original=release.files.find(item=>item.kind==='runtime')
 demand(bytes.length===original.bytes&&hash(bytes)===original.sha256,'重建运行包与发行记录不一致。')
 fs.mkdirSync(path.dirname(target),{recursive:true})
 fs.writeFileSync(target,bytes,{flag:'wx',flush:true});snapshotHash(target,original)
 return {revision:record.revision,runtime:target,bytes:bytes.length,sha256:original.sha256,verified:true}
}
export async function selectRevision(destination,revision,activate=false){
 const root=fs.realpathSync(destination)
 const inspect=async()=>{
  const idx=readIndex(root)
  const r=idx.releases.find(item=>item.revision===(revision??idx.current))
  demand(r,'未找到已发布的版本。')
  const result=checkRevision(root,r)
  const bytes=fs.readFileSync(result.runtime)
  const restored=await readRuntime(bytes)
  demand(restored.manifest.revision===r.revision,'运行包版本不匹配。')
  if(activate&&idx.current!==r.revision){
   idx.previous=idx.current;idx.current=r.revision;commit(root,idx)
  }
  return {...result,active:r.revision===idx.current}
 }
 return activate?locked(root,inspect):inspect()
}
export async function publish({project,planFile,library}){
 const root=openLibrary(library,project)
 return locked(root,async()=>{
  const idx=readIndex(root)
  let report
  try{
   const p=fs.realpathSync(planFile)
   demand(fs.statSync(p).size<=MiB,'计划文件过大。')
   const plan=strictJSON(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,''))
   const input=analyze(project)
   report=input.report
   const c=await compile(input,plan),rev=c.revision
   demand(!idx.library||idx.library===c.library,'同一资料库不能混用逻辑名称。')
   const prior=idx.releases.find(v=>v.revision===rev)
   if(prior){
    const result=checkRevision(root,prior)
    if(idx.current!==rev){idx.previous=idx.current;idx.current=rev;commit(root,idx)}
    return {...result,reused:true}
   }
   return await inStage(root,async temp=>{
    const {files,output,qa}=await stage(temp,c,report)
    const manifest=json({format:'SSS.Release',version:1,revision:rev,library:c.library,converter:version,files})
    const manifestHash=hash(manifest),stamp=new Date().toISOString()
    fs.writeFileSync(at(temp,manifestFile(rev)),manifest,{flag:'wx'})
    // Only unreferenced, immutable files are added here. The index switch is the commit point.
    for(const item of [...files,{path:manifestFile(rev),bytes:manifest.length,sha256:manifestHash}]){
     const to=at(root,item.path),from=at(temp,item.path)
     fs.mkdirSync(path.dirname(to),{recursive:true})
     if(!fs.existsSync(to))fs.copyFileSync(from,to,fs.constants.COPYFILE_EXCL)
     snapshotHash(to,item)
    }
    const release={revision:rev,manifestHash,createdAt:stamp,previous:idx.current,runtime:output.path}
    const result=checkRevision(root,release)
    commit(root,{...idx,library:c.library,current:rev,previous:idx.current,releases:[...idx.releases,release]})
    return {...result,reused:false,warnings:c.warnings,qa}
   })
  }catch(error){
   const problem=at(root,'reports/quarantine/'+randomUUID()+'.json')
   fs.writeFileSync(problem,json({format:'SSS.RejectedBuild',version:1,timestamp:new Date().toISOString(),
    converter:version,previous:idx.current,reason:error.message,problems:report?.problems,
    sourcePlan:path.basename(planFile)}),{flag:'wx'})
   throw Error(error.message+'\n隔离报告 '+problem,{cause:error})
  }
 })
}
