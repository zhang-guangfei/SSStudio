import {demand,slotKeys} from '../../Core/Shared/document.mjs'
import {hash,ext} from './project.mjs'
import {normalizeModel} from './model.mjs'

// Generate a conservative draft. Only the author can decide category, bind
// policy, neutral pose, shading semantics and instance placement.
export async function draftPlan(project,{entry,projectVersion}){
 const {scenes,problems,materials}=project.report
 const options=scenes.filter(scene=>scene.renderers.length)
 if(!entry&&options.length===1)entry=options[0].file
 const scene=options.find(s=>s.file===entry)
 demand(scene,'请用 --entry 指定目标。可选预制体或场景为 '+options.slice(0,20).map(s=>s.file).join('、'))
 demand(typeof projectVersion==='string'&&projectVersion.trim()&&projectVersion.length<=100,'请用 --source-version 填写来源版本。')
 demand(!scene.nested.length,'不支持直接展开嵌套预制体。请先另存所选部件。')
 const errors=problems.filter(p=>p.severity==='error'&&(p.file===entry||p.message.startsWith('重复 GUID')))
 demand(!errors.length,'请先解决分析中报告的错误。'+errors.slice(0,3).map(p=>p.message).join(' / '))
 const groups=new Map(),notes=[],review=[],configuration={}
 const guid=project.meta.get(entry)?.guid
 demand(guid,'请提供入口文件的 .meta，以便生成稳定的逻辑编号。')
 for(const renderer of scene.renderers){
  const mesh=renderer.mesh
  demand(mesh.status==='asset','缺少独立模型来源 · '+renderer.path)
  if(!groups.has(mesh.file))groups.set(mesh.file,[])
  groups.get(mesh.file).push(renderer)
 }
 const parts=[]
 for(const [file,renderers] of groups){
  const {info}=await normalizeModel(project,file)
  const nodes=new Map(info.meshes.map(m=>[m.node,{node:m.node,name:m.nodeName,mesh:m.meshName}]))
  const candidates=[...nodes.values()]
  const buckets=new Map(candidates.map(n=>[n.node,[]]))
  for(const r of renderers){
   const exact=r.mesh.name?candidates.filter(n=>[n.name,n.mesh].includes(r.mesh.name)):candidates
   const hits=exact.length===1?exact:exact.filter(n=>n.name===r.chain.at(-1)?.name)
   demand(hits.length===1,'无法唯一选择节点 · '+r.path+' · '+file+' · '+JSON.stringify(candidates.slice(0,24)))
   buckets.get(hits[0].node).push(r)
  }
  const count=buckets.values().next().value.length
  demand([...buckets.values()].every(v=>v.length===count)&&count&&!(count>1&&buckets.size>1),
   '模型含未选节点或多个重复实例，请手工确认分件和节点映射 · '+file)
  for(let i=0;i<count;i++){
   const rows=[...buckets].map(([node,items])=>({node,r:items[i]}))
   const signature=[guid,...rows.map(({r})=>r.id).sort()].join('#')
   const id='part.'+hash(Buffer.from(signature)).slice(0,24)
   const slot=parts.length===0?'base':'item'+(parts.length-1)
   demand(slotKeys.includes(slot),'草稿的自动分件槽位已满，请手工指定分类。')
   const part={id,slot,renderers:rows.map(({node,r})=>({id:r.id,node})),mode:'world',placement:'model'}
   const refs=rows.flatMap(({r})=>r.materials).filter(x=>x.status!=='null')
   if(refs.some(ref=>ref.kind!=='Material')){
    demand(['glb','gltf'].includes(ext(file))&&!refs.some(ref=>ref.kind==='Material'),
     '存在外部或混合材质引用。请在工程中指定独立 .mat 文件 · '+file)
    part.materialMode='model';notes.push(id+' 使用 GLB 内嵌材质，需复核表面效果。')
   }else{
    for(const ref of refs){
     const m=materials.find(m=>m.key===ref.key)
     demand(m,'缺失材质文件 · '+ref.key)
     configuration[m.key]={role:'standard'}
    }
    if(!refs.length)notes.push(id+' 没有指向外部材质，需核对模型表面。')
   }
   if(slot!=='base'&&info.skins.length)notes.push(id+' 保留独立骨架。确认关节结构和逆绑定一致后可改为 skin。')
   parts.push(part)
   review.push({id,slot,file,mappings:rows.map(({node,r})=>({node,renderer:r.id,path:r.path,active:r.active&&r.enabled}))})
  }
 }
 const plan={format:'SSS.UnityPlan',version:1,projectVersion,entry,parts,materials:configuration}
 const lights=scene.lights.filter(l=>l.type===1&&l.active&&l.enabled)
 if(lights.length===1)plan.lightId=lights[0].id
 else if(lights.length>1)notes.push('存在多盏方向光，暂用工作室布光。请手工设置 lightId。')
 notes.unshift('请复核部件槽位、坐标、骨架挂接和材质用途。草稿保留模型自身坐标。')
 return {plan,review,notes}
}
