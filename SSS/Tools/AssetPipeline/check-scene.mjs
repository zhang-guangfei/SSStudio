// Compiled solely for isolated release QA. Does not connect to user storage.
import * as T from 'three'
import {Stage} from '../../Core/Renderer/Scene/stage.mjs'
import {readRuntime} from '../../Core/IO/Packages/runtime-package.mjs'
import {demand,lerpRule,serializeProject} from '../../Core/Shared/document.mjs'
import {saveCard,readCard} from '../../Core/IO/Cards/cards.mjs'
import {seamProbe} from './seams.mjs'
import {bakedTexture} from '../../Core/Renderer/Materials/compositor.mjs'

function points(a){
 const total=a.stats.vertices
 const step=Math.max(1,Math.ceil(total/250000)),v=new T.Vector3(),p=[]
 for(const unit of a.units.values())for(const mesh of unit.meshes){
  const count=mesh.geometry.attributes.position.count
  for(let i=0;i<count;i+=step){
   mesh.getVertexPosition(i,v);v.applyMatrix4(mesh.matrixWorld)
   demand([...v].every(Number.isFinite),'出现非有限顶点。')
   p.push(v.x,v.y,v.z)
  }
 }
 return p
}
function resetError(a,b){
 demand(a.length===b.length,'调节后顶点数量发生变化。')
 let max=0
 for(let i=0;i<a.length;i+=3)max=Math.max(max,Math.hypot(a[i]-b[i],a[i+1]-b[i+1],a[i+2]-b[i+2]))
 return max
}
function testBinding(a,b,x){
 const u=a.units.get(b.slot)
 let value
 if(b.kind==='morph')value=u.source.morphs[b.target].value
 else{
  const bone=u.names.get(b.target),rest=u.rest.get(bone)
  if(b.kind==='scale')value=bone.scale[b.axis]/rest.scale[b.axis]
  else if(b.kind==='position')value=bone.position[b.axis]-rest.position[b.axis]
  else value=T.MathUtils.radToDeg(bone.rotation[b.axis]-new T.Euler().setFromQuaternion(rest.quaternion,bone.rotation.order)[b.axis])
 }
 demand(Math.abs(value-lerpRule(b,x))<1e-5,'参数未驱动指定目标 · '+b.key+' / '+b.target)
}
// PBR shaders expose UV0 to UV3. Verify higher attributes with a dedicated draw
// using their actual loader names, including negative or tiled coordinates.
function probeUV(renderer,a){
 const results=[],done=new Set()
 const previous=renderer.getRenderTarget()
 for(const [slot,u] of a.units)for(const [index,m] of u.meshes.entries()){
  for(const [attr,data] of Object.entries(m.geometry.attributes)){
   if(!/^texcoord_\d+$/.test(attr)||done.has(data))continue
   done.add(data)
   const count=Math.min(64,data.count),rgba=new Uint8Array(count*4)
   const geom=new T.BufferGeometry(),target=new T.WebGLRenderTarget(count,1,{depthBuffer:false})
   geom.setAttribute('position',m.geometry.attributes.position)
   geom.setAttribute(attr,data);geom.setDrawRange(0,count)
   const shader=new T.RawShaderMaterial({glslVersion:T.GLSL3,
    vertexShader:'precision highp float; in vec2 '+attr+'; out vec2 coords; void main(){'+
     'coords=vec2(.5)+atan('+attr+')/3.14159265359; gl_PointSize=1.;'+
     'gl_Position=vec4((float(gl_VertexID)+.5)*2./'+count+'.-1.,0.,0.,1.);}',
    fragmentShader:'precision highp float; in vec2 coords; out vec4 result; void main(){result=vec4(coords,1.,1.);}',
    depthWrite:false,depthTest:false,blending:T.NoBlending})
   const dots=new T.Points(geom,shader);dots.frustumCulled=false
   const camera=new T.OrthographicCamera()
   try{
    renderer.setRenderTarget(target);renderer.render(dots,camera)
    renderer.readRenderTargetPixels(target,0,0,count,1,rgba)
    let delta=0
    for(let i=0;i<count;i++){
     demand(rgba[i*4+2]===255&&rgba[i*4+3]===255,'高序 UV 绘制未覆盖所有采样点。')
     for(let c=0;c<2;c++){
      const expected=Math.round((.5+Math.atan(data.getComponent(i,c))/Math.PI)*255)
      delta=Math.max(delta,Math.abs(rgba[i*4+c]-expected))
     }
    }
    demand(delta<=1,'高序 UV 着色测试不一致 · '+attr)
    results.push({slot,mesh:index,attribute:attr,count,maxByteDelta:delta})
   }finally{
    renderer.setRenderTarget(previous);target.dispose();shader.dispose()
    geom.deleteAttribute('position');geom.deleteAttribute(attr);geom.dispose()
   }
  }
 }
 return results
}
const encodeFile=blob=>new Promise((resolve,reject)=>{
 const reader=new FileReader()
 reader.onerror=()=>reject(reader.error)
 reader.onload=()=>resolve(reader.result.split(',')[1])
 reader.readAsDataURL(blob)
})
async function captureViews(stage,doc){
 const pictures=[],a=stage.assembly
 async function save(id,view,slot){
  stage.frame(view,slot)
  const camera=stage.camera,blob=await stage.capture()
  pictures.push({id,view,slot,position:camera.position.toArray(),target:stage.controls.target.toArray(),
   fov:camera.fov,near:camera.near,far:camera.far,background:stage.background,encoding:'sRGB',png:await encodeFile(blob)})
 }
 for(const view of ['front','right','back','angle'])await save(view,view)
 const head=a.units.get('head')?.meshes.some(m=>m.visible)?'head':undefined
 if(head)await save('head','front',head)
 for(const pose of (doc.expressions??[]).slice(0,8)){
  a.apply({...doc,expression:{id:pose.id,weight:1}})
  await save('expression-'+pose.id,'front',head)
 }
 a.apply(doc);stage.frame('front')
 return pictures
}
async function test({seams=[]}={}){
 const file=document.querySelector('input').files[0]
 const {doc,pending,manifest}=await readRuntime(new Uint8Array(await file.arrayBuffer()))
 const lib={check(){},async file(id,kind){
  const source=pending.get(id)
  demand(source?.kind===kind,'测试引用类型不一致。')
  return source.file
 }}
 const stage=new Stage(document.getElementById('preview'),lib,()=>{},message=>{throw Error(message)})
 const a=stage.assembly
 const gl=stage.renderer.getContext()
 const errors=[]
 stage.renderer.debug.onShaderError=(gl,program,vs,fs)=>errors.push(gl.getShaderInfoLog(vs)+' '+gl.getShaderInfoLog(fs))
 function draw(){
  stage.renderer.render(stage.scene,stage.camera)
  demand(!errors.length,errors.join('\n').slice(0,500))
  demand(!gl.isContextLost()&&gl.getError()===gl.NO_ERROR,'WebGL 场景校验出错。')
 }
 try{
  await stage.sync(doc,true)
  demand(a.visible,'预制体没有可见网格。')
  demand(!a.warnings.length,a.warnings.join(' / '))
  for(const p of manifest.prefabs){
   const u=a.units.get(p.slot),count=p.renderers.reduce((n,r)=>n+r.meshes.length,0)
   demand(count===u.meshes.length&&u.settings.length===p.materialCount&&u.source.morphs.length===p.morphCount,'运行时对象数不符。')
  }
  draw()
  const uvReads=probeUV(stage.renderer,a),probe=seamProbe(a,seams)
  const views=await captureViews(stage,doc)
  const start=points(a),base=structuredClone(doc),keys=[...new Set(base.bindings.map(b=>b.key))]
  delete base.expression
  const probes=[0,.25,.5,.75,1],initialDraws=a.compositor.draws
  for(const k of keys){
   const rules=base.bindings.filter(b=>b.key===k)
   const data=structuredClone(base)
   for(const x of probes){
    data.values[k]=x;a.apply(data)
    rules.forEach(b=>testBinding(a,b,x));probe.sample(k+'='+x)
   }
  }
  for(const x of probes){
   const data=structuredClone(base)
   keys.forEach(k=>data.values[k]=x);a.apply(data);draw()
   demand(!a.warnings.length,'组合参数存在未绑定目标。');probe.sample('all='+x)
  }
  for(const expr of doc.expressions??[]){
   const temp=structuredClone(base);temp.expression={id:expr.id,weight:1}
   a.apply(temp)
   for(const t of expr.targets)demand(Math.abs(a.units.get(t.slot)?.source.morphs[t.target]?.value-t.value)<1e-6,
    '表情绑定无效 · '+expr.id)
   draw();probe.sample('expression='+expr.id)
  }
  a.apply(doc);draw()
  demand(a.compositor.draws===initialDraws,'参数或表情变动不应触发纹理重绘。')
  const error=resetError(start,points(a))
  demand(error<.00001,'回到初始配置后顶点偏差超过 0.01 毫米。')
  const card=await saveCard(doc,await stage.capture(true)),back=await readCard(card)
  demand(serializeProject(back)===serializeProject(doc),'PNG 卡片往返不一致。')
  let clips=0,clipCount=0
  for(const [slot,u] of a.units)if(!u.linked.length){
   clipCount+=u.source.clips.length
   for(const [i,clip] of u.source.clips.slice(0,16).entries()){
    a.play(slot,i)
    for(const frac of [.25,.5,.75]){
     a.animate(clip.duration*.25);draw();probe.sample(slot+'.clip'+i+'@'+frac)
    }
    a.stop();clips++
   }
  }
  const afterAnimation=resetError(start,points(a))
  demand(afterAnimation<.00001,'动画停止后未恢复到原始姿态。')
  const compositeChecks=[]
  for(const [slot,u] of a.units)for(const m of u.settings){
   const baked=m.active.map?.isRenderTargetTexture&&bakedTexture(m.active.map)
   if(!baked)continue
   const canvas=baked.image,ctx=canvas.getContext('2d')
   const first=Array.from(ctx.getImageData(0,0,1,1).data)
   compositeChecks.push({slot,index:m.id,width:canvas.width,height:canvas.height,first})
   baked.dispose()
  }
  const glb=await a.export('glb')
  globalThis.exchangeSize=glb.size
  globalThis.exchangeChunk=(start,end)=>encodeFile(glb.slice(start,end))
  const obj=a.stats.vertices<=200000&&a.stats.triangles<=300000?await a.export('obj'):null
  const exchange={glbBytes:glb.size,objBytes:obj?.size??null,objSkipped:obj?null:'size guard'}
  return {views,exchange,seams:probe.results,engine:'Three.js r'+T.REVISION,webgl2:gl instanceof WebGL2RenderingContext,content:a.stats,
   uvReads,probes,parameters:keys.length,bindings:base.bindings.length,expressions:base.expressions?.length??0,clips,clipCount,
   sampleVertices:start.length/3,maxResetErrorMeters:error,maxAnimationResetErrorMeters:afterAnimation,
   pngRoundtrip:true,compositeChecks,compositorDraws:a.compositor.draws}
 }finally{stage.dispose()}
}
globalThis.checkRelease=test
