import path from 'node:path'
import * as T from 'three'
import {demand,empty,piece,checked,checkLighting,serializeProject,references,parseProfile,slotKeys,
 lerpRule,isObject} from '../../Core/Shared/document.mjs'
import {converterDigest} from './version.mjs'
import {normalizeModel} from './model.mjs'
import {materialConfig} from './material.mjs'
import validator from 'gltf-validator'
import {hash,MiB} from './project.mjs'

export const version='sss-offline/1.1.0'
export const json=v=>Buffer.from(JSON.stringify(v,null,2)+'\n')
const logical=/^[a-z0-9][a-z0-9._-]{0,95}$/
const props=(value,keys,name)=>{
 demand(isObject(value)&&Object.keys(value).every(k=>keys.split(' ').includes(k)),name+' 有未知字段或不是对象。')
}
const problemsFor=(report,file)=>report.problems.filter(p=>p.file===file&&p.severity==='error')
function needClean(report,file){
 const errors=problemsFor(report,file)
 demand(!errors.length,'源文件依赖未解决 · '+file+' · '+errors.slice(0,3).map(e=>e.message).join(' / '))
}
function world(chain){
 const result=new T.Matrix4(),mirror=new T.Matrix4().makeScale(-1,1,1)
 for(const item of chain){
  const q=new T.Quaternion().fromArray(item.rotation)
  demand(Math.abs(q.length()-1)<.001&&[...item.position,...item.scale].every(Number.isFinite),'预制体变换无效。')
  result.multiply(new T.Matrix4().compose(new T.Vector3(...item.position),q.normalize(),new T.Vector3(...item.scale)))
 }
 return result.premultiply(mirror).multiply(mirror)
}
function placement(part,r){
 const m=world(r.chain),p=new T.Vector3(),q=new T.Quaternion(),s=new T.Vector3()
 m.decompose(p,q,s)
 demand(s.x>0&&Math.abs(s.x-s.y)<1e-6&&Math.abs(s.x-s.z)<1e-6&&
  new T.Matrix4().compose(p,q,s).elements.every((v,i)=>Math.abs(v-m.elements[i])<1e-5),
  '场景变换有镜像、非均匀缩放或剪切。请在源模型保留该变换，选择 model 坐标。')
 part.position=p.toArray();part.scale=s.x
 part.rotation=new T.Euler().setFromQuaternion(q,'XYZ').toArray().slice(0,3).map(T.MathUtils.radToDeg)
}
function getLighting(plan,scene,warnings){
 const values={}
 if(plan.lightId!==undefined){
  const l=scene.lights.find(x=>x.id===plan.lightId)
  demand(l&&l.type===1&&l.active&&l.enabled,'选择的主光必须是已启用的方向光。')
  const towardLight=new T.Vector3(0,0,-1).transformDirection(world(l.chain))
  values.azimuth=T.MathUtils.radToDeg(Math.atan2(-towardLight.x,towardLight.z))
  values.elevation=T.MathUtils.radToDeg(Math.asin(T.MathUtils.clamp(towardLight.y,-1,1)))
  values.key=T.MathUtils.clamp(l.intensity,0,8)
  values.keyColor='#'+new T.Color().fromArray(l.color).convertSRGBToLinear().getHexString()
  warnings.push('方向光使用变换与数值近似，Unity 与 Three.js 的强度单位和后处理仍需视觉校准。')
 }
 return checkLighting({...values,...plan.light})
}
function matchNode(source,render,info){
 let nodes=[...new Set(info.meshes.map(m=>m.node))]
 if(source.node!==undefined)nodes=nodes.filter(n=>n===source.node)
 else if(render.mesh.name){
  const exact=info.meshes.filter(m=>m.meshName===render.mesh.name||m.nodeName===render.mesh.name)
  nodes=[...new Set(exact.map(m=>m.node))]
 }
 demand(nodes.length===1,'需要用 node 明确指定唯一的 GLB 节点 · '+render.path)
 return info.meshes.filter(m=>m.node===nodes[0])
}
// Match the ordered bind table, including intermediate non-joint nodes.
// Root placement belongs to the prefab. Compare the transforms between joints.
function boneBindings(r,info,mesh){
 const skin=info.skins[mesh.skin]
 if(r.kind!=='SkinnedMeshRenderer')return null
 if(!skin){
  demand(!r.bones.length&&mesh.morphs.length,'未蒙皮的 SkinnedMeshRenderer 需要有形态键且没有骨骼 · '+r.path)
  return {kind:'morphOnly',joints:[]}
 }
 demand(r.bones.length===skin.joints.length&&r.bones.every(b=>b.kind==='Transform'&&b.chain?.length),
  '骨骼数量不匹配或指针缺失 · '+r.path)
 const unity=new Map(r.bones.map((b,i)=>[b.fileID,i])),gltf=new Map(skin.joints.map((j,i)=>[j,i]))
 demand(unity.size===r.bones.length&&gltf.size===skin.joints.length,'关节列表含重复指针 · '+r.path)
 if(r.rootBone.status!=='null'){
  demand(r.rootBone.chain&&r.bones.every(b=>b.chain.some(x=>x.transform===r.rootBone.fileID)),
   '根骨骼不包含所有关节 · '+r.path)
 }
 const bindings=r.bones.map((b,i)=>{
  const node=skin.joints[i],j=info.hierarchy[node]
  demand(j?.name&&j.name===b.name,'关节顺序或名称不符 · '+r.path+' ['+i+'] '+b.name+' / '+j?.name)
  let k=b.chain.length-2
  while(k>=0&&!unity.has(b.chain[k].transform))k--
  const parent=k<0?null:unity.get(b.chain[k].transform)
  let cursor=j.parent
  const local=[j]
  while(cursor!==null&&!gltf.has(cursor)){
   const h=info.hierarchy[cursor];local.unshift(h);cursor=h.parent
  }
  demand((cursor===null?null:gltf.get(cursor))===parent,'关节父链不符 · '+b.path)
  let restError=null
  if(parent!==null){
   const src=world(b.chain.slice(k+1)),dst=new T.Matrix4()
   for(const h of local)dst.multiply(h.matrix?new T.Matrix4().fromArray(h.matrix):new T.Matrix4().compose(
    new T.Vector3(...h.translation),new T.Quaternion(...h.rotation),new T.Vector3(...h.scale)))
   restError=Math.max(...src.elements.map((v,k)=>Math.abs(v-dst.elements[k])))
   demand(restError<1e-5,'关节局部静置变换偏差过大 · '+b.path+' · '+restError)
  }
  return {index:i,transform:b.fileID,node,name:b.name,parent,restError}
 })
 return {kind:'skinned',skin:skin.id,rootPlacement:'model',joints:bindings}
}
function resolveMorphs(target,info){
 if(Number.isInteger(target)){
  demand(info.morphs[target],'找不到形态键序号 '+target)
  return [target]
 }
 const hits=info.morphs.filter(v=>v.name===target)
 // One glTF mesh can be split over several material primitives by GLTFLoader.
 // One authored channel must still drive every primitive of that node.
 demand(hits.length&&hits.every(h=>h.node===hits[0].node&&h.channel===hits[0].channel),
  '形态键缺失或跨节点重名，请指定图元展开后的序号 · '+target)
 return hits.map(h=>h.id)
}
function controls(doc,plan,models){
 const slotInfo=slot=>{
  const model=models.get(slot)
  demand(model,'联动配置引用了未装配的槽位 · '+slot)
  return model.info
 }
 doc.values={...(plan.values??{})}
 doc.bindings=[...(plan.bindings??[])]
 const defined=new Set()
 for(const input of plan.parameters??[]){
  props(input,'id label min max default bindings','参数')
  demand((input.min??0)===0&&(input.max??1)===1&&Array.isArray(input.bindings),'参数需归一化到 0 至 1。')
  demand(typeof input.id==='string'&&!defined.has(input.id)&&Number.isFinite(input.default??.5)&&(input.default??.5)>=0&&(input.default??.5)<=1,
   '重复的参数或无效的默认值 · '+input.id)
  defined.add(input.id)
  if(input.label!==undefined)(doc.labels??={})[input.id]=input.label
  doc.values[input.id]??=input.default??.5
  for(const spec of input.bindings){
   const {type,...rest}=spec
   const kind=({boneScale:'scale',boneRotation:'rotation',bonePosition:'position',morph:'morph'})[type]
   demand(kind,'未知联动类型。')
   doc.bindings.push({...rest,kind,key:input.id})
  }
 }
 doc.bindings=doc.bindings.flatMap(binding=>{
  const info=slotInfo(binding.slot)
  if(binding.kind==='morph')return resolveMorphs(binding.target,info).map(target=>({...binding,target}))
  demand(doc.parts.find(p=>p.slot===binding.slot).mode!=='skin'&&info.jointNames.filter(s=>s===binding.target).length===1,
   '联动目标缺失、重名或由共享骨架控制 · '+binding.target)
  return binding
 })
 if(plan.expressions){
  doc.expressions=plan.expressions.map(e=>({...e,targets:e.targets.flatMap(t=>resolveMorphs(t.target,slotInfo(t.slot)).map(target=>({...t,target})))}))
  doc.expression=plan.expression??{id:'',weight:1}
 }
 checked(doc)
 return doc.bindings.map(b=>({slot:b.slot,target:b.target,kind:b.kind,key:b.key,axis:b.axis,
  samples:[0,.25,.5,.75,1].map(x=>[x,lerpRule(b,x)])}))
}
function selectRenderers(scene,spec){
 const specs=spec.renderers??(spec.renderer!==undefined?[spec.renderer]:scene.renderers.map(v=>v.id))
 demand(Array.isArray(specs)&&specs.length>0&&specs.length<=8192,'请指定需要的渲染器。')
 return specs.map(raw=>{
  const item=typeof raw==='string'?{id:raw}:raw
  props(item,'id node visible','渲染器映射')
  const renderer=scene.renderers.find(x=>x.id===item.id)
  demand(renderer,'找不到渲染器，请以字符串填写 fileID · '+item.id)
  demand(renderer.mesh.status==='asset','网格需要明确的源模型文件 · '+renderer.path)
  return {item,renderer}
 })
}

export async function compile(project,plan){
 const {report}=project
 props(plan,'format version projectVersion library name entry light lightId parts parameters values bindings expressions expression materials seams','转换计划')
 demand(plan.format==='SSS.UnityPlan'&&plan.version===1&&typeof plan.projectVersion==='string'&&plan.projectVersion.trim()&&plan.projectVersion.length<=100,'需要 SSS.UnityPlan v1 和明确的来源版本。')
 demand(Array.isArray(plan.parts)&&plan.parts.length&&plan.parts.length<=slotKeys.length,'无有效部件。')
 if(plan.seams!==undefined){
  demand(Array.isArray(plan.seams),'接缝检测需要配置数组。')
  for(const s of plan.seams){
   props(s,'id a b pairs maxIncreaseMeters','接缝')
   for(const item of [s.a,s.b])props(item,'slot mesh','接缝网格')
  }
 }
 const library=plan.library??'samabaka'
 demand(typeof library==='string'&&logical.test(library),'资产库名称无效。')
 demand(!report.problems.some(p=>p.message.startsWith('重复 GUID')),'存在重复的 .meta GUID，请先消除歧义。')
 const sceneFor=file=>{
  const scene=report.scenes.find(s=>s.file===file)
  demand(scene&&!scene.nested.length,'找不到独立的文本预制体或场景 · '+file)
  needClean(report,file)
  return scene
 }
 const doc=empty(),warnings=[],instances=[],assets=new Map(),sources=new Map(),models=new Map()
 const cache=new Map(),edges=[],materials=new Map(),usedSpecs=new Set()
 const fromProject=file=>{
  if(!sources.has(file)){
   const bytes=project.read(file,128*MiB),meta=project.meta.get(file)
   const original=report.scenes.find(o=>o.file===file)??report.materials.find(o=>o.file===file)
   if(original)demand(original.sha256===hash(bytes),'分析后源文件发生变化 · '+file)
   sources.set(file,{file,sha256:hash(bytes),bytes:bytes.length,guid:meta?.guid,metaSHA256:meta?.metaSHA256})
  }
  return sources.get(file)
 }
 function register(bytes,type,file,origin){
  const id=hash(bytes)+'.'+type
  if(!assets.has(id)){
   const kind=type==='glb'?'model':type==='json'?'profile':'texture'
   const name=path.basename(file,path.extname(file)).slice(0,155)+'.'+type
   assets.set(id,{id,kind,name,bytes:bytes.length,data:bytes,origins:[]})
  }
  const v=assets.get(id)
  if(!v.origins.some(o=>JSON.stringify(o)===JSON.stringify(origin)))v.origins.push(origin)
  return id
 }
 function modelFor(file){
  if(!cache.has(file))cache.set(file,normalizeModel(project,file))
  return cache.get(file)
 }
 function addMaterial(ref){
  demand(ref.status==='object'&&ref.kind==='Material','需要有明确 .mat 来源的材质，或选择 materialMode 为 model · '+(ref.key??ref.status))
  if(materials.has(ref.key))return materials.get(ref.key)
  const mat=report.materials.find(m=>m.key===ref.key)
  demand(mat,'未找到材质对象 · '+ref.key);needClean(report,mat.file)
  const optKey=[mat.key,mat.file].find(k=>Object.hasOwn(plan.materials??{},k))
  if(optKey)usedSpecs.add(optKey)
  const opts=plan.materials?.[optKey]??{}
  props(opts,'role colorSpace maps palette flipGreen uv','材质映射')
  if(opts.maps)props(opts.maps,'base normal metallic occlusion emission','贴图通道')
  if(opts.uv)props(opts.uv,'base normal metallic occlusion emission','UV 映射')
  if(opts.palette)props(opts.palette,'slot colors dynamic','遮罩')
  if(opts.colorSpace!==undefined)demand(['linear','srgb'].includes(opts.colorSpace),'未知颜色空间。')
  const result=materialConfig(project,mat,opts,register,warnings)
  for(const origin of result.origins)for(const input of origin.inputs){
   demand(input.sha256===fromProject(input.file).sha256,'纹理文件在处理期间发生变化 · '+input.file)
  }
  const source=fromProject(ref.file)
  const materialId='material.'+hash(Buffer.from((source.guid??source.file)+'#'+mat.id)).slice(0,24)
  result.edit.definition=materialId
  if(mat.name)result.edit.label=mat.name.slice(0,240)
  const entry={format:'SSS.Material',version:1,id:materialId,name:mat.name,source:ref,properties:mat,options:opts,...result}
  materials.set(ref.key,entry)
  for(const item of mat.slots)if(item.texture.status==='asset')fromProject(item.texture.file)
  if(mat.shader.status==='asset')fromProject(mat.shader.file)
  for(const {id,operation,inputs} of result.origins){
   for(const input of inputs)edges.push({from:entry.id,to:id,relation:'texture',slot:input.property,evidence:'m_TexEnvs',resolution:'resolved',operation})
  }
  return entry
 }
 const home=sceneFor(plan.entry);fromProject(home.file)
 doc.name=plan.name??'角色 0'
 doc.light=getLighting(plan,home,warnings)
 let total=0
 for(const spec of plan.parts){
  props(spec,'id slot entry model renderer renderers mode anchor placement position rotation scale visible materialMode category itemId variant quality','部件计划')
  demand(typeof spec.id==='string'&&logical.test(spec.id)&&spec.id!=='assembly'&&!spec.id.startsWith('material.')&&!instances.some(p=>p.id===spec.id)&&slotKeys.includes(spec.slot)&&!models.has(spec.slot),'重复或无效的部件编号或槽位。')
  demand(!(spec.renderer!==undefined&&spec.renderers!==undefined),'请只填写 renderer 或 renderers。')
  demand(['model','prefab'].includes(spec.placement??'model')&&['unity','model'].includes(spec.materialMode??'unity'),'不支持此位置来源或材质来源。')
  const scene=sceneFor(spec.entry??plan.entry),selection=selectRenderers(scene,spec)
  const files=new Set(selection.map(s=>s.renderer.mesh.file))
  demand(files.size===1||spec.model,'来自多个模型的部件请按槽位拆开或提供等价的多节点 GLB 并指定 node。')
  const input=spec.model??[...files][0]
  const {bytes,info,source,validation}=await modelFor(input)
  if(spec.model&&[...files].some(file=>file!==input)){
   demand(selection.every(s=>Number.isInteger(s.item.node)),'使用替代模型时请逐项指定 node。')
   warnings.push(spec.id+' 使用指定的替代模型。几何误差只相对于该模型测量。')
  }
  for(const {renderer:r} of selection)if(r.mesh.evidence==='file-only')warnings.push(r.path+' 的来源未提供 Mesh 标识表，请复核节点映射。')
  if(['obj','fbx'].includes(validation.format)){
   demand(spec.materialMode!=='model','OBJ 和 FBX 仅提供几何及材质槽，请提供 Unity 材质或使用已内嵌材质的 GLB。')
  }
  for(const file of files)fromProject(file)
  sources.set(input,source);fromProject(scene.file)
  const mid=register(bytes,'glb',input,{operation:validation.mapping,inputs:[source]})
  const p=piece(spec.slot,mid)
  p.prefab=spec.id
  for(const k of ['mode','anchor','visible','scale','rotation','position'])if(spec[k]!==undefined)p[k]=spec[k]
  if(spec.placement==='prefab'){
   demand(selection.length===1&&!['scale','rotation','position'].some(k=>k in spec),'预制体坐标只适用于单渲染器，且不能叠加手工变换。')
   placement(p,selection[0].renderer)
  }
  const used=new Set(),renderers=[],assigned=new Map()
  for(const {item,renderer:r} of selection){
   const list=matchNode(item,r,info),mesh=list[0],enabled=item.visible??(r.active&&r.enabled)
   demand(typeof enabled==='boolean','渲染器显隐必须是布尔值。')
   demand(r.kind==='SkinnedMeshRenderer'||list.every(m=>m.skin===undefined),'渲染器类型和 GLB 蒙皮不一致 · '+r.path)
   const binding=boneBindings(r,info,mesh)
   const entry={id:r.id,kind:r.kind,path:r.path,node:mesh.node,mesh:r.mesh,meshes:list.map(a=>a.id),
    binding,boneRefs:r.bones.map(({chain,...b})=>b),rootBone:r.rootBone,chain:r.chain,enabled,initiallyEnabled:r.enabled,initiallyActive:r.active,materials:[]}
   if(spec.materialMode!=='model')demand(!r.materials.length||r.materials.length===list.length&&list.every((m,i)=>(m.sourceSlot??i)<r.materials.length),
    '材质槽与图元数量不同 · '+r.path)
   for(const [i,m] of list.entries()){
    demand(!used.has(m.id),'多个渲染器指向同一 GLB 图元 · '+r.path)
    used.add(m.id)
    if(!enabled)p.hidden.push(m.id)
    if(r.blendShapeWeights.length){
     demand(r.blendShapeWeights.length===m.morphs.length,'形态键数量与预制体权重数量不一致。')
     m.morphs.forEach((v,j)=>p.morphs[v]=r.blendShapeWeights[j]/100)
    }
    const slot=m.sourceSlot??i,ref=r.materials[slot]
    if(spec.materialMode==='model'||!ref||ref.status==='null'){
     if(spec.materialMode!=='model')warnings.push(r.path+' · 材质槽为空，沿用模型材质。')
     demand(!assigned.has(m.material)||assigned.get(m.material)===null,'共享材质不能同时使用模型与预制体配置。')
     assigned.set(m.material,null)
     entry.materials.push({slot,primitive:i,index:m.material,mode:'model',source:ref});continue
    }
    const material=addMaterial(ref)
    demand(!assigned.has(m.material)||assigned.get(m.material)===material.id,'共享的 GLB 材质被映射到不同 Unity 材质。请先分离材质槽。')
    assigned.set(m.material,material.id)
    for(const [key,config] of Object.entries(material.edit.sampling??{})){
     demand(m.uv.includes('TEXCOORD_'+config.uv),r.path+' 缺少 '+key+' 的 UV 通道 '+config.uv)
    }
    p.materials[m.material]=material.edit
    entry.materials.push({slot,primitive:i,index:m.material,id:material.id,source:ref})
    edges.push({from:spec.id,to:material.id,relation:'material',renderer:r.id,slot,evidence:'m_Materials',resolution:'resolved'})
   }
   renderers.push(entry)
  }
  demand(used.size===info.meshes.length,'所选渲染器未覆盖整个模型，请提供完整映射或独立的模型文件 · '+input)
  models.set(spec.slot,{info,validation,mid})
  doc.parts.push(p)
  const prefab={format:'SSS.Prefab',version:1,id:spec.id,slot:spec.slot,category:spec.category??spec.slot,
   catalog:{itemId:spec.itemId,variant:spec.variant,quality:spec.quality??'standard'},entry:scene.file,source:fromProject(scene.file),
   attachment:{type:p.mode,anchor:p.anchor,placement:spec.placement??'model'},model:mid,modelSource:source,
   materialCount:info.materials.length,morphCount:info.morphs.length,renderers}
  instances.push(prefab)
  edges.push({from:spec.id,to:mid,relation:'model',evidence:spec.model?'explicit-equivalent':'m_Mesh',resolution:'resolved'})
  if(p.mode!=='world')edges.push({from:spec.id,to:plan.parts.find(v=>v.slot==='base')?.id,relation:p.mode,slot:p.anchor,resolution:'resolved',evidence:'plan'})
  if(validation.warnings)warnings.push(input+' · glTF Validator 有 '+validation.warnings+' 条警告，见校验报告。')
 }
 for(const id of Object.keys(plan.materials??{}))demand(usedSpecs.has(id),'存在没有匹配材质的配置 · '+id)
 demand(doc.parts.every(p=>p.mode==='world'||models.has('base')),'挂接和蒙皮共享需要基础模型。')
 const samples=controls(doc,plan,models)
 if(plan.light||plan.lightId||plan.values||plan.bindings||plan.parameters||plan.expressions){
  const profile={format:'charaAuto.Profile',version:1,values:doc.values,labels:doc.labels,bindings:doc.bindings,expressions:doc.expressions,
   expression:doc.expression,light:plan.light||plan.lightId?doc.light:undefined}
  const bytes=json(profile)
  parseProfile(bytes.toString())
  doc.profile=register(bytes,'json','appearance.json',{operation:'appearance-profile',inputs:[fromProject(home.file)]})
  edges.push({from:'assembly',to:doc.profile,relation:'profile',resolution:'resolved',evidence:'plan'})
 }
 for(const p of doc.parts)edges.push({from:'assembly',to:p.prefab,relation:'slot',slot:p.slot,evidence:'plan',resolution:'resolved'})
 for(const [name,entry] of sources){
  if(project.meta.has(name))entry.metaSHA256=project.meta.get(name).metaSHA256
  demand(hash(project.read(name,128*MiB))===entry.sha256,'转换期间源文件发生变化 · '+name)
  if(entry.metaSHA256)demand(hash(project.read(name+'.meta',8*MiB))===entry.metaSHA256,'转换期间来源标识发生变化 · '+name)
 }
 const ids=references(doc)
 demand(ids.length===assets.size&&ids.every(id=>assets.has(id)),'依赖闭包与标准化文件集合不一致。')
 for(const a of assets.values())total+=a.bytes
 demand(total<254*MiB,'运行包原件过大，请分批构建。')
 const manifest={format:'SSS.SourceManifest',version:1,converter:version,projectVersion:plan.projectVersion,
  tools:{converterSHA256:converterDigest,three:T.REVISION,validator:validator.version(),node:process.versions.node,
   blender:[...new Set([...models.values()].flatMap(m=>m.validation.conversion?[m.validation.conversion.blender]:[]))]},
  plan,files:[...sources.values()].sort((a,b)=>a.file<b.file?-1:a.file>b.file?1:0)}
 const revision=hash(json({manifest,assets:ids,assembly:doc,instances}))
 doc.library={id:library,revision}
 const assembly=serializeProject(doc)
 return {revision,library,manifest,assembly,doc,assets,instances,models,materials:[...materials.values()],edges,
  warnings:[...new Set(warnings)],samples}
}
