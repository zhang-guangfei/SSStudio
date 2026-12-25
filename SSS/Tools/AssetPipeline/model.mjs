import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import validator from 'gltf-validator'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {preflight,packText} from '../../Core/IO/Models/models.mjs'
import {moveLeafSkinsToScene} from '../../Core/Engine/Skeleton/shared-skin.mjs'
import {demand} from '../../Core/Shared/document.mjs'
import {ext,hash,MiB} from './project.mjs'

// Blender may parent skinned leaves to an armature object. glTF ignores the
// parent transform on those leaves. Keep the joints, animations and BIN intact.
function normalizeBlenderNodes(bytes,conversion){
 const doc=preflight(bytes)
 const selected=new Set(doc.nodes.filter(n=>n.skin!==undefined&&n.mesh!==undefined))
 const parents=new Set(doc.nodes.flatMap(n=>n.children??[]))
 conversion.detachedSkinNodes=[]
 if(!selected.size||doc.scenes.length!==1)return bytes
 moveLeafSkinsToScene(doc,selected)
 conversion.detachedSkinNodes=doc.scenes[0].nodes.filter(i=>parents.has(i)&&selected.has(doc.nodes[i]))
 if(!conversion.detachedSkinNodes.length)return bytes
 const json=Buffer.from(JSON.stringify(doc)),n=(json.length+3)&~3
 const bin=bytes.subarray(20+bytes.readUInt32LE(12)),head=Buffer.alloc(20+n,32)
 bytes.copy(head,0,0,20);head.writeUInt32LE(n,12);head.writeUInt32LE(head.length+bin.length,8)
 json.copy(head,20)
 return Buffer.concat([head,bin])
}
function convert(source,type){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'sss-source-'))
 const input=path.join(tmp,'source.'+type),output=path.join(tmp,'converted.glb')
 try{
  if(type==='obj')source=Buffer.from(source.toString('utf8').replace(/^\s*mtllib\s+.*$/gim,''))
  fs.writeFileSync(input,source,{flag:'wx'})
  const args=['--background','--factory-startup','--disable-autoexec','--python-exit-code','1','--python',
    fileURLToPath(new URL('convert_blender.py',import.meta.url)),'--',input,output]
  try{
   execFileSync(process.env.SSS_BLENDER||'blender',args,{windowsHide:true,cwd:tmp,timeout:240000,
    stdio:['ignore','pipe','pipe'],maxBuffer:16*MiB})
  }catch(e){
   throw Error('Blender 转换失败。请检查 SSS_BLENDER 及输入。'+String(e.stdout??'').slice(-850)+String(e.stderr??'').slice(-550))
  }
  demand(fs.statSync(output).size<=128*MiB,'Blender 输出超过 128 MiB。')
  const conversion=JSON.parse(fs.readFileSync(path.join(tmp,'converted.json'),'utf8'))
  const vertexFile=path.join(tmp,'converted.verts')
  demand(fs.statSync(vertexFile).size<=192*MiB,'校验用顶点数据过大。')
  const rest=fs.readFileSync(vertexFile)
  const bytes=normalizeBlenderNodes(fs.readFileSync(output),conversion)
  return {bytes,conversion,rest}
 }finally{
  const resolved=fs.realpathSync(tmp)
  if(path.dirname(resolved)===fs.realpathSync(os.tmpdir())&&/^sss-source-[a-z0-9]{6}$/i.test(path.basename(resolved)))
   fs.rmSync(resolved,{recursive:true,force:false,maxRetries:2})
 }
}
function transform(node){
 const {translation=[0,0,0],rotation=[0,0,0,1],scale=[1,1,1],matrix}=node
 return matrix?{matrix}:{translation,rotation,scale}
}
function inspectDefinitions(doc){
 const parents=new Map()
 doc.nodes.forEach((n,i)=>{for(const c of n.children??[])parents.set(c,i)})
 const bones=new Set((doc.skins??[]).flatMap(s=>s.joints))
 const hierarchy=doc.nodes.map((n,index)=>({index,name:n.name??'',parent:parents.get(index)??null,
   kind:bones.has(index)?'joint':'node',...transform(n)}))
 const skins=(doc.skins??[]).map((s,i)=>({id:i,name:s.name||'',root:s.skeleton,joints:s.joints,inverseBindMatrices:s.inverseBindMatrices}))
 const animation=(doc.animations??[]).map((a,i)=>({index:i,name:a.name||'',targets:a.channels.map(ch=>ch.target)}))
 return {hierarchy,skins,animation,cameras:doc.cameras||[],lights:doc.extensions?.KHR_lights_punctual?.lights||[]}
}

// Three's own loader determines the runtime traversal order, including groups and split primitives.
// Only the metadata pass stubs images. The import gate also runs the real browser decoder.
async function inspectGLB(bytes,doc,conversion,rest){
 const manager=new T.LoadingManager()
 manager.setURLModifier(()=>{throw Error('离线检查不允许外部依赖。')})
 const loader=new GLTFLoader(manager)
 loader.register(parser=>({name:'SSS_metadata_images',loadTexture(index){
  const tex=new T.Texture()
  tex.flipY=false;parser.associations.set(tex,{textures:index})
  return Promise.resolve(tex)
 }}))
 // GLTFLoader normalizes the cached attributes in place. Measure the source first.
 const originalWeights=new Map()
 loader.register(parser=>({name:'SSS_original_weights',async beforeRoot(){
  for(const m of doc.meshes)for(const primitive of m.primitives){
   const id=primitive.attributes.WEIGHTS_0
   if(id===undefined||originalWeights.has(id))continue
   const attribute=await parser.getDependency('accessor',id)
   const values=new Float32Array(4*attribute.count)
   for(let i=0;i<attribute.count;i++)for(let j=0;j<4;j++)values[i*4+j]=attribute.getComponent(i,j)
   originalWeights.set(id,values)
  }
 }}))
 const gltf=await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'')
 const {scene,parser}=gltf,refs=parser.associations
 scene.updateMatrixWorld(true)
 const matched=new Map()
 const meshes=[],materials=[],names=[],jointNames=[],morphs=[],objects=[]
 scene.traverse(n=>{
  if(n.isBone)jointNames.push(n.userData?.name||n.name||'')
  if(n.isMesh)objects.push(n)
 })
 let maxWeightError=0,vertices=0,triangles=0,maxInfluences=0
 for(const obj of objects){
  const {meshes:index,primitives:sub}=refs.get(obj)||{}
  const source=doc.meshes[index],prim=source?.primitives[sub??0]
  demand(prim&&[4,undefined].includes(prim.mode),'只支持可定位的三角形图元。')
  let node=obj
  while(node&&refs.get(node)?.nodes==null)node=node.parent
  const nodeIndex=refs.get(node)?.nodes
  demand(nodeIndex!=null,'无法定位 GLB 的源节点。')
  const glNode=doc.nodes[nodeIndex],geometry=obj.geometry,attrs=prim.attributes
  const pos=geometry.attributes.position, count=geometry.index?.count??pos.count
  demand(count%3===0&&count>0,'三角形索引数量无效。')
  demand(attrs.JOINTS_1===undefined&&attrs.WEIGHTS_1===undefined,'存在第二组骨骼影响，拒绝静默丢弃权重。')
  const skinned=obj.isSkinnedMesh===true
  if(skinned){
   const skin=doc.skins[glNode.skin],size=skin?.joints.length
   demand(size>0&&obj.skeleton.bones.length===size,'蒙皮和关节数量不匹配。')
   const indices=await parser.getDependency('accessor',attrs.JOINTS_0)
   const weights=await parser.getDependency('accessor',attrs.WEIGHTS_0)
   demand(weights.itemSize===4&&indices.itemSize===4,'蒙皮属性缺失。')
   for(let i=0;i<weights.count;i++){
    let sum=0,n=0
    for(let j=0;j<4;j++){
     const w=originalWeights.get(attrs.WEIGHTS_0)[i*4+j],idx=indices.getComponent(i,j)
     demand(Number.isInteger(idx)&&idx>=0&&idx<size&&Number.isFinite(w)&&w>=0,'蒙皮索引或权重越界。')
     sum+=w;if(w>0)n++
    }
    maxInfluences=Math.max(n,maxInfluences)
    maxWeightError=Math.max(maxWeightError,Math.abs(sum-1))
   }
   demand(maxWeightError<1e-4,'源模型存在未归一化或未加权顶点。')
  }
  if(!materials.includes(obj.material)){
   materials.push(obj.material)
   names.push(obj.material.name??'')
  }
  const uv=Object.keys(attrs).filter(k=>/^TEXCOORD_\d+$/.test(k))
  for(const k of uv){
   const ch=Number(k.slice(9)),attr=geometry.attributes[ch>3?k.toLowerCase():ch?'uv'+ch:'uv']
   demand(attr?.count===pos.count&&attr.itemSize===2,'UV 通道未被 Three.js 完整读取 · '+k)
  }
  const shapeIds=(obj.morphTargetInfluences||[]).map((weight,j)=>{
   const name=source.extras?.targetNames?.[j]??Object.keys(obj.morphTargetDictionary||{}).find(k=>obj.morphTargetDictionary[k]===j)??String(j)
   const id=morphs.length
   morphs.push({id,name,channel:j,node:nodeIndex,primitive:sub??0,weight,accessors:prim.targets?.[j]})
   return id
  })
  const provenance={}
  if(conversion){
   const model=conversion.meshes.find(m=>m.name===glNode.name)
   demand(model,'Blender 节点没有对应的源模型 · '+glNode.name)
   const key=geometry.attributes._sss_vertex
   demand(key?.itemSize===1&&key.count===pos.count,'缺少原顶点映射 · '+glNode.name)
   let seen=matched.get(model)
   if(!seen){
    seen=new Uint8Array(model.vertices);matched.set(model,seen)
    model.maxPositionErrorMeters=0;model.standardVertices=0
   }
   const xyz=new T.Vector3(),ref=new T.Vector3()
   for(let i=0;i<key.count;i++){
    const id=key.getX(i)
    demand(Number.isInteger(id)&&id>=0&&id<model.vertices,'无效原顶点序号 · '+glNode.name)
    seen[id]=1
    const start=model.offset+id*12
    ref.set(rest.readFloatLE(start),rest.readFloatLE(start+4),rest.readFloatLE(start+8))
    xyz.fromBufferAttribute(pos,i)
    if(skinned)obj.applyBoneTransform(i,xyz)
    xyz.applyMatrix4(obj.matrixWorld)
    model.maxPositionErrorMeters=Math.max(model.maxPositionErrorMeters,xyz.distanceTo(ref))
   }
   model.standardVertices+=key.count
   const slot=model.identifiers.indexOf(doc.materials?.[prim.material]?.name)
   demand(slot>=0&&model.usedSlots.includes(slot),'缺失 Blender 原材质槽 · '+glNode.name)
   demand(Object.keys(attrs).filter(k=>/^COLOR_\d+$/.test(k)).length===model.colors,'顶点颜色通道丢失 · '+glNode.name)
   provenance.sourceVertex={attribute:'_SSS_VERTEX',accessor:attrs._SSS_VERTEX,count:model.vertices}
   provenance.sourceSlot=slot
  }
  meshes.push({...provenance,id:meshes.length,node:nodeIndex,nodeName:glNode.name||'',mesh:index,meshName:source.name||'',
   primitive:sub??0,uv,material:materials.indexOf(obj.material),sourceMaterial:prim.material,
   attributes:attrs,indices:prim.indices,vertices:pos.count,triangles:count/3,skin:glNode.skin,morphs:shapeIds})
  vertices+=pos.count;triangles+=count/3
 }
 for(const [model,seen] of matched){
  model.mappedSourceVertices=seen.reduce((n,x)=>n+x,0)
  model.extraRows=model.standardVertices-model.mappedSourceVertices
  demand(model.mappedSourceVertices===model.vertices,'有未被图元引用的原顶点，请先清理源文件 · '+model.name)
  demand(model.maxPositionErrorMeters<1e-5,'静置顶点偏差达到 0.01 毫米 · '+model.name+' · '+model.maxPositionErrorMeters+' m')
  delete model.offset
 }
 demand(meshes.length>0,'活动场景没有网格。')
 return {meshes,materials:names,jointNames,morphs,vertices,triangles,maxWeightError,maxInfluences,
  ...inspectDefinitions(doc)}
}

export async function normalizeModel(project,file){
 const type=ext(file)
 demand(['glb','gltf','obj','fbx'].includes(type),'无法标准化此模型，请提供 GLB、自包含 glTF、OBJ 或 FBX · '+file)
 const source=project.read(file,(type==='obj'?48:128)*MiB)
 const {bytes,conversion,rest}=type==='glb'?{bytes:source}:type==='gltf'?{bytes:Buffer.from(packText(source))}:convert(source,type)
 const doc=preflight(bytes)
 const result=await validator.validateBytes(new Uint8Array(bytes),{maxIssues:100,writeTimestamp:false})
 const {numErrors,numWarnings,messages}=result.issues
 demand(numErrors===0,'glTF Validator 拒绝 '+file+' · '+messages.filter(v=>v.severity===0).slice(0,3).map(v=>v.message).join(' / '))
 const info=await inspectGLB(bytes,doc,conversion,rest)
 if(conversion){
  const total=k=>conversion.meshes.reduce((n,v)=>n+v[k],0)
  demand(total('triangles')===info.triangles,'Blender 转换改变了三角形数量。')
  for(const obj of conversion.meshes){
   const dest=info.meshes.filter(m=>m.nodeName===obj.name)
   demand(dest.length===obj.usedSlots.length&&obj.usedSlots.every(k=>dest.some(m=>m.sourceSlot===k)),'子网格材质槽未完整对应 · '+obj.name)
   demand(dest.length&&dest.every(m=>m.uv.length===obj.uv&&m.morphs.length===obj.morphs&&
    m.morphs.every((id,i)=>info.morphs[id].name===obj.targets[i].name)&&
    !(!Number.isInteger(m.skin)&&obj.skinned)),'转换后节点、UV、形态键或蒙皮不完整 · '+obj.name)
  }
 }
 return {bytes,info,source:{file,sha256:hash(source),bytes:source.length,guid:project.meta.get(file)?.guid},
  validation:{format:type,errors:numErrors,warnings:numWarnings,messages:messages.filter(i=>i.severity<=1),
   vertices:info.vertices,triangles:info.triangles,primitives:info.meshes.length,materials:info.materials.length,
   uvSets:info.meshes.map(m=>m.uv),morphs:info.morphs.length,joints:info.jointNames.length,maxWeightError:info.maxWeightError,maxInfluences:info.maxInfluences,
   mapping:type==='glb'?'byte-identical':type==='gltf'?'preserved-accessors':'Blender FBX/OBJ import and GLB export',
   maximumSourceErrorMeters:conversion?Math.max(...conversion.meshes.map(m=>m.maxPositionErrorMeters)):0,
   conversion}}
}
