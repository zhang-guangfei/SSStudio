// Browser side of the test. All inputs are generated color strips and plain geometry.
import * as T from 'three'
import {Stage} from '../../SSS/Core/Renderer/Scene/stage.mjs'
import {applyAppearance,textureFor,textureKey} from '../../SSS/Core/Renderer/Materials/appearance.mjs'
import {inspectView} from '../../SSS/Shaders/Debug/inspection-views.mjs'
import {bakedTexture,checkLayers} from '../../SSS/Core/Renderer/Materials/compositor.mjs'
import {checkLighting,standardLight} from '../../SSS/Core/Shared/document.mjs'
import {decodeTexture} from '../../SSS/Core/Automation/Validation/inspection.mjs'
import {unzlibSync} from 'three/addons/libs/fflate.module.js'

const size=176
const groups=[
 ['skin','皮肤','#d59981','暗部暖色与柔和过渡'],
 ['eyes','眼睛','#594493','保留眼部底色和冷色阴影'],
 ['hair','头发','#663b2b','由第二套 UV 采样高光遮罩']
]
function panel(){
 const canvas=document.createElement('canvas')
 canvas.width=1000;canvas.height=756
 const ctx=canvas.getContext('2d')
 function text(value,x,y,font=16,color='#173447',weight=500){
  ctx.font=weight+' '+font+'px "Segoe UI","Microsoft YaHei",sans-serif'
  ctx.fillStyle=color;ctx.fillText(value,x,y)
 }
 ctx.fillStyle='#f5f8fa';ctx.fillRect(0,0,canvas.width,canvas.height)
 text('charaAuto   /   材质验证',38,46,26,'#103446',700)
 text('WebGL 2    ·    通用测试球    ·    每行保持相同的颜色、灯光和相机',39,79,16,'#566a7e')
 ;['原件物理光照','SVS 通用基础材质','SVS 分部位基础材质'].forEach((label,i)=>text(label,318+229*i,125,16,'#056759',600))
 groups.forEach(([,label,,desc],i)=>{
  const y=141+i*184
  ctx.fillStyle='#fff';ctx.fillRect(30,y,940,177)
  text(label,54,y+74,23,'#103446',700);text(desc,54,y+107,15,'#566a7e')
 })
 text('使用合成色块和程序几何，仅测量渲染功能。未使用原作贴图，未进行角色画面对照。',38,730,15,'#566a7e')
 return {canvas,add:(src,row,col)=>ctx.drawImage(src,278+229*col,141+184*row,size,size)}
}
function texture(channel,bytes){
 const c=document.createElement('canvas')
 c.width=bytes.length/4;c.height=1
 c.getContext('2d').putImageData(new ImageData(Uint8ClampedArray.from(bytes),c.width,1),0,0)
 return textureFor(new T.Source(c),null,channel,false,{uv:0,offset:[0,0],scale:[1,1],wrap:['clamp','clamp'],mipmaps:false,filter:'nearest',anisotropy:1})
}
function compare(a,b){
 let changedPixels=0,maxError=0
 for(let i=0;i<a.length;i+=4){
  let delta=0
  for(let j=i;j<i+4;j++)delta=Math.max(delta,Math.abs(a[j]-b[j]))
  if(delta>2)changedPixels++
  maxError=Math.max(maxError,delta)
 }
 return {changedPixels,maxError}
}

function inspectOriginals(scene,originals,draw){
 const active=new Map([...originals.keys()].map(mesh=>[mesh,mesh.material]))
 try{
  return inspectView(scene,{units:new Map([['base',{originals}]])},{mode:'pbr'},()=>{
   for(const [mesh,source] of originals)if(mesh.material!==source)throw Error('PBR inspection did not select the original material')
   return draw()
  })
 }finally{
  for(const [mesh,material] of active)if(mesh.material!==material)throw Error('Inspection did not restore the edited material')
 }
}

// Compare each patch against its single-role control, then rotate edits
// across the three meshes. The unedited PBR reference stays fixed.
function concurrent(stage,camera){
 const {scene,renderer}=stage,gl=renderer.getContext()
 const names=['skin','eyes','standard'],xs=[-.22,0,.22]
 const colors={skin:'#d59981',eyes:'#594493',standard:'#966456'}
 const geometry=new T.PlaneGeometry(.21,1)
 const part={slot:'head',materials:{}},originals=new Map()
 const settings=xs.map((x,id)=>{
  const source=new T.MeshStandardMaterial({color:'#866961',roughness:.7})
  const patch=new T.Mesh(geometry,source)
  patch.position.x=x;originals.set(patch,source);scene.add(patch)
  return {id,source,active:source}
 })
 const light=checkLighting({style:'svs',tone:'none',azimuth:0,elevation:0,stylize:1,key:2,environment:.1,fill:0,rim:0})
 stage.light(light)
 function sample(){
  renderer.render(scene,camera)
  return xs.map(x=>{
   const rgba=new Uint8Array(4)
   gl.readPixels(Math.round((x+1)*size/2),size/2,1,1,gl.RGBA,gl.UNSIGNED_BYTE,rgba)
   return rgba[0]
  })
 }
 function edit(assignment){
  part.materials=assignment.map(role=>({role,color:colors[role],unlit:role==='eyes'}))
  applyAppearance({settings,originals},part,new Map(),false,light,stage.assembly.compositor)
  return sample()
 }
 const initial=sample()
 const controls=Object.fromEntries(names.map(name=>[name,edit(names.map(()=>name))]))
 const sets=[names,[...names.slice(1),names[0]],names]
 const rounds=sets.map(order=>({
  order,expected:order.map((name,i)=>controls[name][i]),observed:edit(order),pbr:inspectOriginals(scene,originals,sample),restored:sample()
 }))
 const failure=new Error('intentional interrupted inspection')
 try{inspectOriginals(scene,originals,()=>{throw failure})}catch(e){if(e!==failure)throw e}
 const afterFailure=sample()
 for(const mesh of originals.keys())mesh.removeFromParent()
 for(const m of settings){m.active.dispose();m.source.dispose()}
 geometry.dispose()
 return {initial,rounds,afterFailure}
}

async function doubleMask(compositor,{fixture,mismatches}){
 const bytes=s=>Uint8Array.from(atob(s),ch=>ch.charCodeAt(0))
 const expected=unzlibSync(bytes(fixture.expected))
 const [base,mask]=await Promise.all(fixture.images.map(async(s,i)=>{
  const source=await decodeTexture(new File([bytes(s)],'strip.png',{type:'image/png'}))
  return textureFor(new T.Source(source),null,i?'layerMask':'map',false,
   {uv:0,offset:[0,0],scale:[1,1],wrap:['clamp','clamp'],mipmaps:false,filter:'nearest',anisotropy:1})
 }))
 const key={},deviceCap=[1024,1024,2048,2048,1024]
 let rejected=0
 for(const [width,height,w,h,limit] of [...mismatches,deviceCap]){
  try{checkLayers({image:{width,height}},{image:{width:w,height:h}},limit)}
  catch(e){if(!e.message.includes('遮罩'))throw e;rejected++}
 }
 compositor.compose(key,base,mask,fixture.tints)
 const {target}=compositor.targets.get(key),{width,height}=target
 const data=new Uint8Array(width*height*4)
 compositor.renderer.readRenderTargetPixels(target,0,0,width,height,data)
 let maxByteError=0,alphaError=0
 for(let i=0;i<data.length;i++){
  const err=Math.abs(data[i]-expected[i])
  if(i%4===3)alphaError=Math.max(alphaError,err)
  else maxByteError=Math.max(maxByteError,err)
 }
 compositor.release(key);base.dispose();mask.dispose()
 return {mask:[mask.image.width,mask.image.height],dimensions:[width,height],pixels:width*height,filter:'nearest',maxByteError,alphaError,rejected,
  weighting:mask.image.width<width?'在基础色像素中心双线性插值，边界夹紧。':'四个线性遮罩样点各占四分之一，混合后再处理重叠权重。'}
}

window.checkMaterials=async data=>{
 const mount=document.createElement('div')
 mount.style.cssText='width:'+size+'px;height:'+size+'px'
 document.body.append(mount)
 const stage=new Stage(mount,null,()=>{},issue=>{throw Error(issue)})
 const {renderer,scene}=stage,gl=renderer.getContext(),compositor=stage.assembly.compositor
 const ext=gl.getExtension('WEBGL_debug_renderer_info')
 const result={
  renderer:gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER),
  scope:'合成测试片与球体，核对 SVS 基础材质与原件物理光照检查。未加载角色或原作贴图。',
  svsVerified:false,three:T.REVISION,webgl2:gl instanceof WebGL2RenderingContext,roles:{},
  metrics:'光照响应按红色通道的 8 位值记录。changedPixels 统计 SVS 分部位与通用基础材质间任一通道差超过 2 的像素。'
 }
 const board=panel()
 const camera=new T.OrthographicCamera(-1,1,1,-1,.1,10)
 camera.position.z=3
 const source=new T.MeshStandardMaterial({roughness:.7})
 const flat=new T.PlaneGeometry(2,2),sphere=new T.SphereGeometry(.90,128,96)
 const mesh=new T.Mesh(flat,source)
 scene.add(mesh)
 const setting={id:0,source,active:source},part={slot:'head',materials:{}}
 const unit={settings:[setting],originals:new Map([[mesh,source]])}
 const textures=new Map()
 function set(key,bytes){
  const id=textureKey(part,0,key)
  textures.get(id)?.texture.dispose()
  const t=texture(key,bytes)
  textures.set(id,{texture:t})
  return t
 }
 function apply(edit,settings){
  const light=checkLighting(settings)
  part.materials[0]=edit
  stage.light(light)
  applyAppearance(unit,part,textures,false,light,compositor)
 }
 function read(){
  renderer.render(scene,camera)
  const bytes=new Uint8Array(size*size*4)
  gl.readPixels(0,0,size,size,gl.RGBA,gl.UNSIGNED_BYTE,bytes)
  return bytes
 }
 function draw(edit,light){
  apply(edit,light)
  return read()
 }
 // Zero, single-color, overlapping and fractional masks, plus a translucent texel.
 const tints=['#e6a087','#57318c','#8b5231']
 const mask=[[0,0,0],[255,0,0],[0,255,0],[0,0,255],[255,255,0],[128,0,0],[64,128,63],[0,0,255]].flatMap(rgb=>[...rgb,255])
 const base=Array.from({length:8},(_,i)=>i===7?[255,255,255,128]:[219,191,156,255]).flat()
 const color=set('map',base),maskMap=set('layerMask',mask)
 const normal=set('normalMap',[128,128,255,255]),emission=set('emissiveMap',[0,0,0,255])
 const input=[0,127,128,255]
 const alpha=set('alphaMap',input.flatMap(g=>[255,g,0,255]))
 checkLayers(color,maskMap)
 const edit={role:'skin',map:true,layerMask:true,tints}
 apply(edit,standardLight);apply(edit,standardLight)
 const baked=bakedTexture(mesh.material.map)
 const actual=[...baked.image.getContext('2d').getImageData(0,0,8,1).data]
 baked.dispose()
 result.composite={base,mask,tints,actual,draws:compositor.draws,
  colors:[color,maskMap,normal,alpha,emission].map(x=>x.colorSpace)}
 // Non-green channels are constants. Only correct, linear use of G passes both tests.
 result.alpha={input}
 for(const mode of ['mask','blend']){
  const bytes=draw({role:'hair',alphaMap:true,alphaMode:mode,alphaTest:mode==='mask'?.5:0},standardLight)
  result.alpha[mode]=input.map((_,i)=>bytes[(size*size/2+size*(i+.5)/input.length)*4+3])
  result.alpha[mode+'DepthWrite']=mesh.material.depthWrite
 }
 set('map',[255,255,255,255])
 // A narrow highlight at u=.75 should land across the upper half of the sphere.
 set('hairGloss',Array.from({length:64},(_,i)=>[Math.round(255*Math.exp(-Math.pow((i-47.5)/3,2))),0,0,255]).flat())
 set('hairCap',[156,112,88,255])
 set('hairRamp',[0,0,0,255])
 for(const geometry of [flat,sphere]){
  geometry.setAttribute('uv1',geometry.attributes.uv.clone())
  geometry.computeTangents()
 }
 const strands=sphere.attributes.uv1
 for(let i=0;i<strands.count;i++)strands.setXY(i,strands.getY(i)+.15,strands.getX(i))
 // Match the unlit iris and the second UV set used by SVS hair highlights.
 const surface=(role,color)=>({role,color,map:true,unlit:role==='eyes',
  ...(role==='hair'?{hairGloss:true,hairCap:true,hairRamp:true}:{})})
 function red(role,azimuth){
  const bytes=draw(surface(role,'#866961'),{style:'svs',tone:'none',keyColor:'#ffffff',key:2,fill:0,rim:0,
   elevation:0,azimuth,environment:.1,stylize:1,shade:'#535469'})
  return bytes[(size*size/2+size/2)*4]
 }
 result.roles.skin={shadowRedGain:red('skin',120)-red('standard',120),transition:red('skin',84),shadow:red('skin',120)}
 result.roles.eyes={front:red('eyes',0),oblique:red('eyes',60),shadow:red('eyes',120)}
 function gloss(u){
  const uv=flat.attributes.uv1
  for(let i=0;i<uv.count;i++)uv.setX(i,u)
  uv.needsUpdate=true
  return red('hair',0)
 }
 result.roles.hair={masked:gloss(.25),highlight:gloss(.75)}
 result.sourceIntact=source.map===null&&source.color.getHex()===0xffffff&&source.alphaTest===0&&!source.transparent
 mesh.geometry=sphere
 const light=checkLighting({style:'svs',elevation:22,azimuth:33,stylize:1,shade:'#877ba0'})
 stage.light(light)
 for(const [row,[role,,color]] of groups.entries()){
  source.color.set(color)
  const pbr=inspectOriginals(scene,unit.originals,read)
  board.add(renderer.domElement,row,0)
  const generic=draw(surface('standard',color),light)
  board.add(renderer.domElement,row,1)
  const special=draw(surface(role,color),light)
  board.add(renderer.domElement,row,2)
  result.roles[role].svsBase=!!mesh.material.isSVSBaseMaterial
  result.roles[role].changedPixels=compare(generic,special).changedPixels
  result.roles[role].pbrResetMaxError=compare(pbr,inspectOriginals(scene,unit.originals,read)).maxError
  result.roles[role].svsResetMaxError=compare(special,read()).maxError
  result.sourceIntact&&=source.map===null&&'#'+source.color.getHexString()===color&&!source.isSVSBaseMaterial
 }
 mesh.removeFromParent()
 result.concurrent=concurrent(stage,camera)
 result.doubleMask=await doubleMask(compositor,data)
 result.smallMasks=[]
 for(const fixture of data.smallMasks)result.smallMasks.push(await doubleMask(compositor,{fixture,mismatches:[]}))
 result.glError=gl.getError()
 for(const {texture:t} of textures.values())t.dispose()
 mesh.material.dispose();source.dispose();flat.dispose();sphere.dispose();stage.dispose();mount.remove()
 return {result,image:board.canvas.toDataURL('image/png')}
}
