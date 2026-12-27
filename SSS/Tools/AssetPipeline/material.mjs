// Source-project texture conversions. The browser sees only standard channels.
import {PNG} from 'pngjs'
import {Color,SRGBColorSpace} from 'three'
import {imageSize} from '../../Core/IO/Models/models.mjs'
import {demand} from '../../Core/Shared/document.mjs'
import {maskScale} from '../../Core/Renderer/Materials/compositor.mjs'
import {MiB,ext,hash} from './project.mjs'

const mime={jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',png:'image/png'}
const clamp=n=>Math.min(1,Math.max(0,n))
const encode=image=>PNG.sync.write(image,{colorType:6})
const linear=v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4
const srgb=v=>v<=.0031308?v*12.92:1.055*v**(1/2.4)-.055
const rgb=s=>{
 demand(/^#[0-9a-f]{6}$/i.test(s),'颜色需要 #RRGGBB。')
 return [1,3,5].map(i=>linear(parseInt(s.slice(i,i+2),16)/255))
}
const unit=(x,name)=>{
 demand(Number.isFinite(x)&&x>=0&&x<=1,name+' 必须在 0 到 1 之间。')
 return x
}
function png(src){
 demand(src.type==='png','逐像素转换要求使用 PNG · '+src.file)
 demand(src.bytes[24]===8,'逐像素转换仅处理 8 位 PNG，避免高位深静默降级 · '+src.file)
 return PNG.sync.read(src.bytes,{checkCRC:true})
}
export function tintPixels(base,mask,colors){
 const scale=maskScale(base.width,base.height,mask.width,mask.height)
 demand(Array.isArray(colors)&&colors.length===3,'遮罩需要对应 R、G、B 的三个颜色。')
 const tints=colors.map(rgb)
 const out=new PNG({width:base.width,height:base.height})
 const stride=mask.width*4,m=mask.data
 // Average linear RGB before normalizing overlapping mask weights, without rounding to bytes.
 const sample=scale===1?i=>m[i]/255:i=>(m[i]+m[i+4]+m[i+stride]+m[i+stride+4])/1020
 // Match the shader's bilinear lookup at texel centres. Mask channels are
 // linear data in the generic offline tint path. Keep alpha from the base.
 function small(x,y,ch){
  const u=Math.max(0,(x+.5)*scale-.5),v=Math.max(0,(y+.5)*scale-.5)
  const left=Math.floor(u),top=Math.floor(v),fx=u-left,fy=v-top
  const right=Math.min(left+1,mask.width-1),bottom=Math.min(top+1,mask.height-1)
  const row=n=>m[n*stride+left*4+ch]*(1-fx)+m[n*stride+right*4+ch]*fx
  return (row(top)*(1-fy)+row(bottom)*fy)/255
 }
 for(let y=0;y<base.height;y++)for(let x=0;x<base.width;x++){
  const i=4*(y*base.width+x),j=scale*(stride*y+4*x)
  const r=scale<1?small(x,y,0):sample(j),g=scale<1?small(x,y,1):sample(j+1),b=scale<1?small(x,y,2):sample(j+2)
  const total=r+g+b
  for(let c=0;c<3;c++){
   const gain=Math.max(0,1-total)+(tints[0][c]*r+tints[1][c]*g+tints[2][c]*b)/Math.max(total,1)
   out.data[i+c]=Math.round(clamp(srgb(linear(base.data[i+c]/255)*gain))*255)
  }
  out.data[i+3]=base.data[i+3]
 }
 return out
}
export function metalRoughPixels(image,smoothness){
 unit(smoothness,'平滑度')
 const out=new PNG({width:image.width,height:image.height})
 for(let i=0;i<image.data.length;i+=4){
  out.data[i]=255
  out.data[i+1]=Math.round(255-image.data[i+3]*smoothness)
  out.data[i+2]=image.data[i]
  out.data[i+3]=255
 }
 return out
}
function load(project,p){
 demand(p?.status==='asset'&&p.file,'材质贴图引用未解析 · '+(p?.key||p?.guid||'空引用'))
 const file=p.file,type=ext(file),bytes=project.read(file,32*MiB)
 demand(mime[type],'不支持该贴图格式，请在源工程提供 PNG、JPEG 或 WebP · '+file)
 const [w,h]=imageSize(bytes,mime[type])
 demand(w>0&&h>0&&w<=8192&&h<=8192&&w*h<=33554432,'贴图尺寸超限 · '+file)
 return {file,type,bytes,texture:project.meta.get(file)?.texture,
   source:{file,guid:p.guid,fileID:p.fileID,sha256:hash(bytes),width:w,height:h,format:type,bytes:bytes.length,importer:project.meta.get(file)?.texture}}
}
export function materialConfig(project,mat,options,add,warnings){
 const {floats:f,colors,ints}=mat
 const slots=new Map(mat.slots.filter(s=>s.texture.status!=='null').map(s=>[s.slot,s]))
 demand(slots.size===mat.slots.filter(s=>s.texture.status!=='null').length,'材质存在重复的贴图属性 · '+mat.name)
 const assigned=new Set(),origins=[],sampling={}
 const warn=message=>warnings.push(mat.name+' · '+message)
 const identify=(field,defaults)=>{
  if(options.maps&&Object.hasOwn(options.maps,field)){
   const key=options.maps[field]
   if(key===null)return null
   demand(typeof key==='string'&&slots.has(key),'没有指定的材质属性 · '+key)
   return key
  }
  return defaults.find(k=>slots.has(k))
 }
 const read=(key,semantic,...outputs)=>{
  const entry=slots.get(key)
  demand(entry,'找不到纹理属性 · '+key)
  assigned.add(key)
  const v=load(project,entry.texture)
  const t=v.texture||{},srgb=semantic==='base'||semantic==='emission'
  const wrap=(t.wrap??[0,0]).map(w=>{
   demand([-1,0,1,2].includes(w),'当前不支持 MirrorOnce 或未知纹理寻址模式 · '+key)
   return ['repeat','clamp','mirror'][Math.max(0,w)]
  })
  const uv=options.uv?.[semantic]??0
  demand(Number.isInteger(uv)&&uv>=0&&uv<=3,'标准材质只支持 UV0 到 UV3 · '+key)
  const [sx,sy]=entry.scale,[ox,oy]=entry.offset
  demand([sx,sy,ox,oy].every(Number.isFinite),'无效 UV 变换 · '+key)
  // The source origin is bottom-left. glTF uses top-left with flipY=false.
  const sampler={uv,scale:[sx,sy],offset:[ox,1-sy-oy],wrap,mipmaps:t.mipmaps??true,
   filter:['nearest','bilinear','trilinear'][t.filter]??'bilinear',anisotropy:Math.max(1,Math.min(t.anisotropy??1,16))}
  for(const output of outputs)sampling[output]=sampler
  if(semantic==='normal')demand(!t.normalFromGray,'请先提供 RGB 切线空间法线图 · '+key)
  if(t.srgb!=null&&t.srgb!==srgb)warn(key+' 依据用途读取为 '+(srgb?'sRGB 颜色':'线性数据')+'，与导入设置不同。')
  return {...v,source:{...v.source,property:key,semantic,colorSpace:srgb?'srgb':'data',sampler,flipY:false}}
 }
 const save=(inputs,op,bytes,type='png')=>{
  demand(bytes.length<=32*MiB,'转换后纹理超出单件限制。')
  const record={operation:op,inputs:inputs.map(s=>s.source)}
  const id=add(bytes,type,inputs[0].file,record)
  origins.push({id,...record})
  return id
 }
 const copy=s=>save([s],'original',s.bytes,s.type)
 const {role='standard'}=options
 const c=colors._BaseColor??colors._Color??[1,1,1,1]
 const tint=new Color().fromArray(c.map(clamp))
 if(options.colorSpace!=='linear')tint.convertSRGBToLinear()
 const alphaClip=f._AlphaClip===1||f._Mode===1
 const transparent=f._Surface===1||f._Mode===2||f._Mode===3
 const cull=f._Cull??ints._Cull
 const edit={role,sampling,color:'#'+tint.getHexString(SRGBColorSpace),opacity:alphaClip||transparent?clamp(c[3]):1,
  alphaTest:alphaClip?clamp(f._Cutoff??.5):0,alphaMode:alphaClip?'mask':transparent?'blend':'opaque',
  roughness:1-clamp(f._Smoothness??f._Glossiness??.5),metalness:clamp(f._Metallic??0),side:cull===0?2:cull===1?1:0,
  map:null,normalMap:null,roughnessMap:null,metalnessMap:null,aoMap:null,emissiveMap:null,alphaMap:null,unlit:false}
 const key=identify('base',['_BaseMap','_MainTex','_BaseColorMap'])
 const palette=options.palette
 demand(!palette||key,'遮罩调色需要基础色贴图。')
 if(key){
  const albedo=read(key,'base','map')
  if(palette){
   const mask=read(palette.slot,'mask')
   const a=albedo.source.sampler,b=mask.source.sampler
   demand(a.scale.join()===b.scale.join()&&a.offset.join()===b.offset.join(),'基础色和遮罩的 UV 变换不一致 · '+mat.name)
   b.uv=a.uv
   demand(Array.isArray(palette.colors)&&palette.colors.length===3,'分区染色必须给出三个 RGB 颜色。')
   palette.colors.forEach(rgb)
   if(palette.dynamic===true){
    maskScale(albedo.source.width,albedo.source.height,mask.source.width,mask.source.height)
    sampling.layerMask=b;edit.map=copy(albedo);edit.layerMask=copy(mask);edit.tints=palette.colors
   }else edit.map=save([albedo,mask],'linear-rgb-tint',encode(tintPixels(png(albedo),png(mask),palette.colors)))
  }else edit.map=copy(albedo)
 }
 const normal=identify('normal',['_BumpMap','_NormalMap'])
 if(normal){
  const src=read(normal,'normal','normalMap')
  const flip=options.flipGreen??src.texture?.flipGreen??false
  if(flip){
   const value=png(src)
   for(let i=1;i<value.data.length;i+=4)value.data[i]=255-value.data[i]
   edit.normalMap=save([src],'normal-invert-green',encode(value))
  }else edit.normalMap=copy(src)
  edit.normalScale=clamp((f._BumpScale??1)/4)*4
 }
 const metal=identify('metallic',['_MetallicGlossMap'])
 if(metal){
  demand(f._SmoothnessTextureChannel!==1,'当前不支持从基础色 Alpha 读取平滑度 · '+mat.name)
  const src=read(metal,'metallic','metalnessMap','roughnessMap'),smooth=f._GlossMapScale??f._Smoothness??1
  const id=save([src],'red-alpha-to-metallic-roughness',encode(metalRoughPixels(png(src),smooth)))
  edit.metalnessMap=edit.roughnessMap=id
  edit.roughness=edit.metalness=1
 }
 const ao=identify('occlusion',['_OcclusionMap'])
 if(ao){
  const s=read(ao,'occlusion','aoMap'),p=png(s),amount=clamp(f._OcclusionStrength??1)
  for(let i=0;i<p.data.length;i+=4){
   p.data[i]=Math.round(255-(255-p.data[i+1])*amount)
   p.data[i+1]=p.data[i+2]=p.data[i+3]=255
  }
  edit.aoMap=save([s],'occlusion-green-to-red',encode(p))
 }
 const emission=identify('emission',['_EmissionMap'])
 if(emission)edit.emissiveMap=copy(read(emission,'emission','emissiveMap'))
 if(colors._EmissionColor){
  const e=colors._EmissionColor,peak=Math.max(1,...e.slice(0,3))
  const rgb=e.slice(0,3).map(v=>clamp(v/peak))
  const color=new Color().fromArray(rgb)
  if(options.colorSpace!=='linear')color.convertSRGBToLinear()
  edit.emissive='#'+color.getHexString()
  edit.emissiveIntensity=Math.min(peak,16)
  if(peak>16)warn('自发光强度已限制为 16。')
 }
 for(const k of slots.keys())if(!assigned.has(k))warn('未映射贴图属性 '+k)
 if(mat.shader.status!=='builtin')warn('仅映射已知或显式指定的材质属性，未执行自定义着色器。')
 return {edit,origins}
}
