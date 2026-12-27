// Adapter from editable card fields to the same RGBA painters as the build.
import {bytesOf,maskPixels,preparePixels} from '../../IO/Packages/assets.mjs';
import {eyeMap} from '../Face/eye-layers.mjs';
import {faceMap} from '../Face/face-layers.mjs';
import {demand} from '../../Shared/document.mjs';
import {readModel} from '../../IO/Models/models.mjs';
import {knownHead} from '../Face/heads.mjs';

const rgb=(hex,a=1)=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).concat(a);
const cap=k=>k[0].toUpperCase()+k.slice(1);
export const faceLayers=Object.freeze(['face','brow','lashes','lid','left','right']);

async function registerLayer(lib,{content,id},index){
 const file=new File([bytesOf(content)],'00-'+faceLayers[index]+'.png',{type:'image/png'});
 const entry=await lib.prepare(file,'texture');
 demand(entry.record.id===id,'默认脸部贴图摘要不匹配。');
 await lib.register(entry)
}
// Older builds baked just the diffuse map. Only replace maps supplied by
// this build, after every layer has passed the library's digest check.
export async function applyStartupFace(lib,head,face){
 demand(face.layers===undefined||Array.isArray(face.layers)&&face.layers.length===faceLayers.length-1,'默认脸部贴图数量不符。');
 const layers=[face,...(face.layers??[])];
 for(const [i,layer] of layers.entries())await registerLayer(lib,layer,i);
 for(const [i,layer] of layers.entries())(head.materials[i]??={}).map=layer.id
}

// Resolve only the maps referenced by a native project but absent locally.
// Pick one field per painter so paintLook uses the same target routing as an edit.
export function missingFaceLayers(head,lib){
 const fields=['headId','eyebrowId','eyelineUpId','eyelidId','leftId','rightId'];
 return fields.filter(key=>{
  const index=faceLayers.indexOf(faceTargets(key)[0]),id=head?.materials[index]?.map;
  return id&&!lib.assets.has(id)
 })
}
export function faceTargets(key){
 if(key==='headId'||key.startsWith('detail'))return ['face'];
 if(key.startsWith('foreground'))return [];
 if(key.startsWith('eyebrow'))return ['brow'];
 if(key.startsWith('eyeline'))return ['lashes'];
 if(key.startsWith('eyelid'))return ['lid'];
 if(key.startsWith('left'))return ['left'];
 if(key.startsWith('right'))return ['right'];
 if(/^(eyeshadow|lip|cheek|nose|skin)/.test(key))return ['face'];
 return ['left','right']
}
export function surfaceData(sv,reference){
 const f=sv.face;
 const get=k=>typeof f[k]==='string'?rgb(f[k],f[k+'Alpha']):f[k];
 const layer=(prefix,keys)=>Object.fromEntries(keys.map(k=>[k,get(prefix+cap(k))]));
 const pupil=['left','right'].map(side=>({
  ...layer(side,['id','overId','gradMaskId','gradOffsetY','gradScale','gradBlend','eyeGradColor','eye01Color','eye02Color','eye03Color','pupil01Color','pupil02Color','pupil03Color']),
  highlightInfos:[1,2,3].map(n=>layer(side+'Highlight'+n,['id','x','y','width','height','rotation','color']))
 }));
 const shift=k=>(f[k]??.5)-(reference.face[k]??.5);
 return {...Object.fromEntries(Object.keys(f).map(k=>[k,get(k)])),pupil,
  shift:{x:shift('cheekX')*.32,y:shift('cheekY')*.32,angle:shift('cheekRotation')*Math.PI,size:Math.max(.1,1+shift('cheekSize'))},
  eyebrowWidth:reference.width,eyebrowHeight:reference.height,eyelidPos:[f.eyelidX,f.eyelidY]}
}

// When importing a different head with makeup, the on-screen assembly
// still belongs to the previous draft. Project onto the incoming UVs.
async function projectFace(assembly,lib,head,read,skin,f){
 const live=assembly.units.get('head');
 const model=live?.id===head.asset?null:await readModel(await lib.file(head.asset,'model'));
 try{
  const geom=model?model.root.getObjectByName('cf_O_face')?.geometry:live.meshes[0]?.geometry;
  demand(geom,'找不到头部贴图坐标。');
  const {uv,uv1:cheek,uv2:nose,uv3:lip}=geom.attributes;
  return faceMap({tri:geom.index.array,uv:uv.array,cheek:cheek.array,nose:nose.array,lip:lip.array},read,skin,f)
 }finally{model?.dispose()}
}
// The packer, live canvas painter and restored SVS scenes must agree on
// which rows a card selects, including independently styled eyes.
function maskIds(f,side){
 return {brow:f.eyebrowId,lash:f.eyelineUpId,lower:f.eyelineDownId,lid:f.eyelidId,eye:f[side+'Id'],
  hiA:f[side+'Highlight1Id'],hiB:f[side+'Highlight2Id'],hiC:f[side+'Highlight3Id'],
  grade:f[side+'GradMaskId'],pupil:f[side+'OverId'],white:f.whiteId,nose:f.noseId,
  shadow:f.eyeshadowId,lip:f.lipId,cheek:f.cheekId,line:f.lipLineId}
}
const catalogKey=k=>k==='hiB'||k==='hiC'?'hiA':k;
export function selectedStyleMasks(looks,{face,body}){
 const selected=new Set();
 if(face){
  for(const side of ['left','right'])for(const [k,id] of Object.entries(maskIds(face,side))){
   const rows=looks.masks?.[catalogKey(k)];
   selected.add((rows?.[id]??rows?.[0])?.[0][2])
  }
  if(face.detailId===1)selected.add(looks.female?.eyeShade?.pixels);
  selected.add(looks.heads?.find(h=>h.id===face.headId)?.detailMap?.pixels)
 }
 if(body)for(const field of ['nipId','underhairId'])selected.add(looks.bodyLayers?.[field]?.[body[field]]?.pixels);
 selected.delete(undefined);
 return selected
}
export async function prepareStyleMasks(looks,sv){
 if(!looks?.deferredStyles||!sv)return;
 await Promise.all([...selectedStyleMasks(looks,sv)].filter(m=>m?.url).map(preparePixels))
}

// Both the offline bake and live edits resolve the same card masks. Only
// the source of the projection geometry differs between the two paths.
export function facePainter(start,sv,reference,missing=[]){
 const f=surfaceData(sv,reference),masks=start.looks.masks;
 const shade=start.looks.female?.eyeShade;
 if(f.detailId===1&&shade)f.eyeShade={width:shade.width,height:shade.height,data:maskPixels(shade.pixels)};
 const cache=new Map();
 return (key,project)=>{
  const ids=maskIds(sv.face,key==='right'?'right':'left');
  function read(k){
   const catalog=masks[catalogKey(k)],id=ids[k]??0;
   if(!catalog[id])missing.push(k+' #'+id);
   const [w,h,str]=(catalog[id]??catalog[0])[0],addr=k+id;
   if(!cache.has(addr))cache.set(addr,{width:w,height:h,data:maskPixels(str)});
   return cache.get(addr)
  }
  return key==='face'?project(read,rgb(sv.body.skinMainColor),f):eyeMap(key,read,f)
 }
}
function sameLayer(sv,reference,key){
 if(key==='face'&&sv.body.skinMainColor!==reference.body.skinMainColor)return false;
 const fields=new Set([...Object.keys(sv.face),...Object.keys(reference.face)]);
 for(const name of fields){
  if(name!=='headId'&&sv.face[name]!==reference.face[name]&&faceTargets(name).includes(key))return false
 }
 return true
}

// Index successful Canvas results, not pixels or user-supplied material
// bindings. The library owns the PNGs and can be refreshed independently.
const painted=new WeakMap();
function paintCache(lib,looks,head,sv,reference){
 let cache=painted.get(lib);
 if(cache?.looks!==looks){
  cache={looks,entries:new Map()};
  painted.set(lib,cache)
 }
 const {entries}=cache;
 const inputs=JSON.stringify([head.asset,sv.face,sv.body.skinMainColor,reference.face,reference.width,reference.height]);
 return {
  get(layer){
   const key=layer+inputs,id=entries.get(key);
   if(!id)return;
   entries.delete(key);
   if(!lib.assets.has(id))return;
   entries.set(key,id);
   return id
  },
  add(layer,id){
   entries.set(layer+inputs,id);
   if(entries.size>24)entries.delete(entries.keys().next().value)
  }
 }
}
export async function paintLook({lib,assembly},doc,start,reference,changed,missing=[],restoring=false){
 const head=doc.parts.find(p=>p.slot==='head');
 if(!knownHead(start?.looks,head?.asset))return;
 const project=(...args)=>projectFace(assembly,lib,head,...args);
 let render,cache;
 for(const key of new Set(changed?.flatMap(faceTargets)??faceLayers)){
  const index=faceLayers.indexOf(key);
  const face=start.startupFace,layer=index?face?.layers?.[index-1]:face;
  if(restoring){
   // A native project names the exact PNG it needs. Unrecognized hashes
   // still go through Canvas, as in projects made before pre-baking.
   const id=head.materials[index]?.map;
   const source=index===0&&id===face?.previous?.id?face?.previous:layer;
   if(source&&source.id===id){
    if(!lib.assets.has(id))await registerLayer(lib,source,index);
    continue
   }
  }else{
   // Editing a layer back to either preset must also restore its hash.
   if(layer&&face.appearance&&head.asset===start.looks.head&&
      doc.sv.face.headId===face.appearance.face.headId&&sameLayer(doc.sv,face.appearance,key)){
    if(!lib.assets.has(layer.id))await registerLayer(lib,layer,index);
    (head.materials[index]??={}).map=layer.id;continue
   }
   const baked=start.looks.headMaps?.[index]?.map;
   if(baked&&lib.assets.has(baked)&&sameLayer(doc.sv,reference,key)){
    (head.materials[index]??={}).map=baked;continue
   }
   cache??=paintCache(lib,start.looks,head,doc.sv,reference);
   const saved=cache.get(key);
   if(saved){(head.materials[index]??={}).map=saved;continue}
  }
  const before=missing.length;
  if(!render){
   await prepareStyleMasks(start.looks,doc.sv);
   render=facePainter(start,doc.sv,reference,missing)
  }
  const result=await render(key,project);
  const canvas=document.createElement('canvas');
  canvas.width=result.width;canvas.height=result.height;
  canvas.getContext('2d').putImageData(new ImageData(result.data,result.width,result.height),0,0);
  const blob=await new Promise(ok=>canvas.toBlob(ok,'image/png'));
  demand(blob,'无法保存材质图层。');
  const {record}=await lib.add(new File([blob],'00-'+key+'.png',{type:'image/png'}),'texture');
  // Re-evaluate missing masks so the warning is preserved on every import.
  if(missing.length===before)cache?.add(key,record.id);
  (head.materials[index]??={}).map=record.id
 }
}
