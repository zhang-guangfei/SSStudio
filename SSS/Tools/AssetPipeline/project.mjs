// Only authoring files from a text-serialized Unity project's Assets directory.
// All GUIDs and local object identifiers remain strings, even above 2^53.
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {parseDocument} from 'yaml'
import {demand} from '../../Core/Shared/document.mjs'

export const MiB=1024*1024
export const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
export const ext=file=>path.extname(file).slice(1).toLowerCase()
const list=x=>Array.isArray(x)?x:[]
const number=(v,d=0)=>v==null||v===''?d:Number(v)
const vector=(v,keys,d=0)=>[...keys].map(k=>number(v?.[k],d))
const guidFormat=/^[0-9a-f]{32}$/
const zero='0'.repeat(32)
const builtin=/^0{16}[ef]0{15}$/
const local=v=>String(v?.fileID??'0')
const allowed=new Set(['prefab','unity','mat','meta','glb','gltf','fbx','obj','png','jpg','jpeg','webp','tga','psd','tif','tiff','shader','shadergraph','asset','anim','controller'])
const assetTypes=new Set(['prefab','unity','mat'])
const textDecoder=new TextDecoder('utf-8',{fatal:true})
const byId=(file,id)=>file+'#'+id
const dataPath=f=>f.startsWith('Assets/')&&!/[\\:\0]/.test(f)&&!f.split('/').some(t=>['','.','..'].includes(t))
const goodId=s=>/^-?(?:0|[1-9]\d{0,18})$/.test(s)&&BigInt(s)>=-(2n**63n)&&BigInt(s)<2n**63n
const modelFiles=new Set(['glb','gltf','fbx','obj'])
function yamlBlock(text){
 const y=parseDocument(text,{schema:'failsafe',logLevel:'silent',prettyErrors:false,strict:true,uniqueKeys:true})
 if(y.errors.length||y.warnings.length)throw Error((y.errors[0]||y.warnings[0]).message.slice(0,200))
 return y.toJS({maxAliasCount:0})
}
export function unityObjects(text){
 const chunks=[...text.matchAll(/^--- !u!(\d+) &(-?\d+)( stripped)?[ \t]*\r?$/gm)]
 demand(chunks.length&&chunks.length<=100000,'需要 Unity 文本序列化文件。请在源工程启用 Force Text 并重新保存。')
 const result=[],seen=new Set()
 for(const [i,c] of chunks.entries()){
  const id=c[2],block=text.slice(c.index+c[0].length,chunks[i+1]?.index)
  demand(goodId(id)&&id!=='0'&&!seen.has(id),'重复或无效的本地 fileID '+id)
  seen.add(id)
  const obj=yamlBlock(block)
  const entries=Object.entries(obj??{})
  demand(entries.length===1&&typeof entries[0][1]==='object'&&entries[0][1],'无效对象 '+id)
  const [[kind,data]]=entries
  result.push({kind,classId:Number(c[1]),id,stripped:!!c[3],data})
 }
 return result
}
function numericProperties(rows,asColor=false){
 const out=Object.create(null)
 for(const pair of list(rows))for(const [k,value] of Object.entries(pair)){
  const v=asColor?vector(value,'rgba',1):number(value)
  demand((asColor?v:[v]).every(Number.isFinite),'无效材质参数 '+k)
  out[k]=v
 }
 return out
}
function* enumerate(root,folder='Assets',level=0){
 demand(level<96,'Assets 层级过深。')
 const here=path.join(root,folder)
 for(const item of fs.readdirSync(here,{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)){
  const file=folder+'/'+item.name
  if(item.isSymbolicLink()||item.name.startsWith('.')||item.name.endsWith('~'))continue
  if(item.isDirectory())yield* enumerate(root,file,level+1)
  else if(item.isFile()&&allowed.has(ext(file)))yield file
 }
}
function meshNames(meta){
 const importer=meta.ModelImporter
 if(!importer)return []
 const names=new Set(Object.keys(importer.fileIDToRecycleName||{}).filter(k=>/^43\d{5}$/.test(k)))
 for(const row of list(importer.internalIDToNameTable)){
  if(row.first?.['43']!=null)names.add(String(row.first['43']))
 }
 return [...names]
}
function textureImporter(imp){
 const mip=imp.mipmaps??{},settings=imp.textureSettings??{}
 const wrap=key=>number(settings[key]??settings.wrapMode,0)
 return {srgb:(mip.sRGBTexture??imp.sRGBTexture)!=='0',type:imp.textureType,
  flipGreen:(imp.bumpmap?.flipGreenChannel??imp.flipGreenChannel)==='1',
  alphaIsTransparency:imp.alphaIsTransparency==='1',normalFromGray:imp.bumpmap?.convertToNormalMap==='1',
  mipmaps:(mip.enableMipMap??imp.enableMipMap)!=='0',filter:number(settings.filterMode,1),
  wrap:[wrap('wrapU'),wrap('wrapV')],anisotropy:number(settings.aniso,1)}
}
function importerNames(meta){
 const importer=meta.ModelImporter||meta.ScriptedImporter||{}
 const names=new Map(Object.entries(importer.fileIDToRecycleName||{}))
 for(const row of list(importer.internalIDToNameTable)){
  const n=Object.values(row.first||{})
  if(n.length===1&&typeof row.second==='string')names.set(String(n[0]),row.second)
 }
 return Object.fromEntries([...names].filter(([id,v])=>goodId(id)&&typeof v==='string'))
}
export function projectRoot(directory){
 const root=fs.realpathSync(directory)
 return path.basename(root)==='Assets'?path.dirname(root):root
}
export function analyze(directory){
 const root=projectRoot(directory)
 const base=path.join(root,'Assets')
 demand(fs.existsSync(base)&&fs.lstatSync(base).isDirectory()&&!fs.lstatSync(base).isSymbolicLink(),'请选择含 Assets 的 Unity 源工程。')
 const files=new Set(enumerate(root))
 demand(files.size<=200000,'源工程文件过多，请只提供所用部件及依赖。')
 function read(file,maxBytes=32*MiB){
  demand(dataPath(file)&&files.has(file),'文件不在 Assets 清单内 · '+file)
  const target=path.join(root,file),s=fs.lstatSync(target)
  demand(s.isFile()&&!s.isSymbolicLink()&&fs.realpathSync(target)===target&&s.size>0&&s.size<=maxBytes,'文件缺失、过大或为链接 · '+file)
  return fs.readFileSync(target)
 }
 const docs=new Map(),meta=new Map(),guids=new Map(),problems=[],links=[],materials=[],scenes=[]
 const problem=(severity,file,message,object='')=>problems.push({severity,file,object,message})
 for(const name of files){
  if(ext(name)!=='meta')continue
  const file=name.slice(0,-5)
  if(!files.has(file))continue
  try{
   const bytes=read(name,8*MiB)
   const doc=yamlBlock(textDecoder.decode(bytes)),guid=String(doc?.guid??'').toLowerCase()
   demand(guidFormat.test(guid)&&guid!==zero&&!builtin.test(guid),'无效 GUID')
   const entries=guids.get(guid)??[]
   entries.push(file);guids.set(guid,entries)
   const imp=doc.TextureImporter
   meta.set(file,{guid,metaSHA256:hash(bytes),names:importerNames(doc),meshIds:meshNames(doc),
    ...(imp?{texture:textureImporter(imp)}:{})})
  }catch(e){problem('error',name,e.message)}
 }
 for(const [guid,entries] of guids)if(entries.length>1)problem('error',entries[0],'重复 GUID '+guid+' · '+entries.join(' / '))
 for(const file of files){
  if(!assetTypes.has(ext(file)))continue
  try{
   const bytes=read(file)
   const objects=unityObjects(textDecoder.decode(bytes))
   docs.set(file,{sha256:hash(bytes),objects:new Map(objects.map(o=>[o.id,o]))})
   if(!meta.has(file))problem('warning',file,'缺失有效 .meta，其他文件无法通过 GUID 引用它。')
  }catch(e){problem('error',file,e.message)}
 }
 function resolve(from,ptr){
  const id=local(ptr),guid=String(ptr?.guid||zero).toLowerCase()
  const p={fileID:id,guid}
  if(!goodId(id)||!guidFormat.test(guid))return {...p,status:'invalid-id'}
  if(id==='0')return {...p,status:'null'}
  if(builtin.test(guid))return {...p,status:'builtin'}
  const entries=guid===zero?[from]:guids.get(guid)
  if(!entries?.length)return {...p,status:'missing-guid'}
  if(entries.length>1)return {...p,status:'duplicate-guid'}
  const [file]=entries,item={...p,file,key:byId(file,id)},doc=docs.get(file)
  if(doc){
   const object=doc.objects.get(id)
   return {...item,status:object?'object':'missing-fileID',kind:object?.kind,name:object?.data?.m_Name}
  }
  if(assetTypes.has(ext(file)))return {...item,status:'invalid-document'}
  const name=meta.get(file)?.names?.[id]
  return {...item,status:'asset',...(name?{name}:{})}
 }
 function edge(file,o,field,ptr){
  const to=resolve(file,ptr)
  if(field==='m_Mesh'&&to.status==='asset'){
   const known=meta.get(to.file)?.meshIds
   if(known?.length&&!known.includes(to.fileID))to.status='missing-fileID'
   else to.evidence=known?.length?'mesh-table':'file-only'
  }
  if(to.status!=='null')links.push({from:byId(file,o.id),field,to})
  if(!['object','asset','null','builtin'].includes(to.status))problem('error',file,field+' · '+to.status+' · '+to.fileID,o.id)
  return to
 }
 for(const [file,doc] of docs){
  const objects=[...doc.objects.values()],get=id=>doc.objects.get(id)
  const transforms=new Map(),filters=new Map(),renderers=[],lights=[],nested=[]
  for(const o of objects){
   const d=o.data,g=local(d.m_GameObject)
   if(o.stripped||o.kind==='PrefabInstance'){
    if(o.kind==='PrefabInstance')nested.push(edge(file,o,'m_SourcePrefab',d.m_SourcePrefab))
    continue
   }
   if(['Transform','RectTransform','MeshFilter'].includes(o.kind)){
    const target=o.kind==='MeshFilter'?filters:transforms
    if(target.has(g))problem('error',file,'同一节点重复组件 '+o.kind,g)
    target.set(g,o)
   }
   if(o.kind==='Material'){
    const saved=d.m_SavedProperties??{},slots=[]
    for(const pair of list(saved.m_TexEnvs)){
     for(const [slot,v] of Object.entries(pair)){
      const texture=edge(file,o,'m_TexEnvs.'+slot,v?.m_Texture)
      slots.push({slot,texture,scale:vector(v?.m_Scale,'xy',1),offset:vector(v?.m_Offset,'xy')})
     }
    }
    materials.push({file,id:o.id,key:byId(file,o.id),name:d.m_Name??'',sha256:doc.sha256,
     shader:edge(file,o,'m_Shader',d.m_Shader),slots,floats:numericProperties(saved.m_Floats),
     ints:numericProperties(saved.m_Ints),colors:numericProperties(saved.m_Colors,true)})
   }
  }
  function hierarchy(go){
   const stack=[],visited=new Set()
   let current=go,active=true
   while(current!=='0'){
    const node=get(current),t=transforms.get(current)
    if(node?.kind!=='GameObject'||!t||visited.has(current)||visited.size>=160){
     problem('error',file,'层级不完整、循环或过深。',current);return null
    }
    visited.add(current);active&&=node.data.m_IsActive!=='0'
    const d=t.data,rot=d.m_LocalRotation
    stack.unshift({gameObject:current,transform:t.id,name:node.data.m_Name||'('+current+')',
     position:vector(d.m_LocalPosition,'xyz'),rotation:[...vector(rot,'xyz'),number(rot?.w,1)],scale:vector(d.m_LocalScale,'xyz',1)})
    const parent=local(d.m_Father)
    current=parent==='0'?'0':local(get(parent)?.data.m_GameObject)
    if(parent!=='0'&&(current==='0'||transforms.get(current)?.id!==parent)){
     problem('error',file,'缺少父 Transform。',parent);return null
    }
   }
   return {active,chain:stack,path:stack.map(n=>n.name).join('/')}
  }
  for(const o of objects){
   if(o.stripped||!['MeshRenderer','SkinnedMeshRenderer','Light'].includes(o.kind))continue
   const d=o.data,go=local(d.m_GameObject),tree=hierarchy(go)
   if(!tree)continue
   const base={id:o.id,kind:o.kind,gameObject:go,enabled:d.m_Enabled!=='0',...tree}
   if(o.kind==='Light'){
    lights.push({...base,type:number(d.m_Type),color:vector(d.m_Color,'rgba',1),intensity:number(d.m_Intensity,1)})
    continue
   }
   const owner=o.kind==='MeshRenderer'?filters.get(go):o
   const mesh=edge(file,owner??o,'m_Mesh',owner?.data.m_Mesh)
   if(mesh.status==='null')problem('error',file,'缺少 MeshFilter 或 m_Mesh。',o.id)
   const mats=list(d.m_Materials).map((p,i)=>edge(file,o,'m_Materials['+i+']',p))
   function bone(ptr,field){
    const b=edge(file,o,field,ptr)
    if(b.status==='null')return b
    if(b.file!==file||b.kind!=='Transform'){
     problem('error',file,field+' 未指向本文件内的 Transform。',o.id)
     return b
    }
    const tree=hierarchy(local(get(b.fileID).data.m_GameObject))
    if(!tree?.chain.length)return b
    const leaf=tree.chain.at(-1)
    return {...b,name:leaf.name,path:tree.path,chain:tree.chain}
   }
   const bones=list(d.m_Bones).map((p,i)=>bone(p,'m_Bones['+i+']'))
   renderers.push({...base,mesh,materials:mats,bones,rootBone:bone(d.m_RootBone,'m_RootBone'),
    blendShapeWeights:list(d.m_BlendShapeWeights).map(Number),filterId:o.kind==='MeshRenderer'?owner?.id:undefined})
  }
  if(nested.length)problem('warning',file,'嵌套预制体尚未展开。请将目标分件另存为独立文本预制体。')
  if(ext(file)!=='mat')scenes.push({file,sha256:doc.sha256,renderers,lights,nested})
 }
 const sources=[...meta].map(([file,v])=>({file,...v}))
 const report={format:'charaAuto.UnityAnalysis',version:1,
  summary:{files:files.size,guidCount:guids.size,documents:docs.size,renderers:scenes.reduce((s,c)=>s+c.renderers.length,0),
   materials:materials.length,models:[...files].filter(f=>modelFiles.has(ext(f))).length,
   references:links.length,errors:problems.filter(p=>p.severity==='error').length,warnings:problems.filter(p=>p.severity==='warning').length},
  scenes,materials,links,problems,sources}
 return {report,read,meta}
}
