// Adapter from editable card fields to the same RGBA painters as the build.
import {unzlibSync} from 'three/addons/libs/fflate.module.js';
import {eyeMap} from '../Face/eye-layers.mjs';
import {faceMap} from '../Face/face-layers.mjs';
import {demand} from '../../Shared/document.mjs';
import {readModel} from '../../IO/Models/models.mjs';
import {knownHead} from '../Face/heads.mjs';
import {bytesOf} from '../../App/embedded.mjs';

const rgb=(hex,a=1)=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).concat(a);
const cap=k=>k[0].toUpperCase()+k.slice(1);
const targets=['face','brow','lashes','lid','left','right'];
export function faceTargets(key){
 if(key==='headId')return ['face'];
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
export async function paintLook({lib,assembly},doc,start,reference,changed,missing=[]){
 const head=doc.parts.find(p=>p.slot==='head');
 if(!knownHead(start?.looks,head?.asset))return;
 const f=surfaceData(doc.sv,reference),masks=start.looks.masks;
 const cache=new Map();
 for(const key of new Set(changed?.flatMap(faceTargets)??targets)){
  const index=targets.indexOf(key);
  // A round trip through an untouched SVS layer must return to the
  // byte-identical compiled map, including its full-resolution sampling.
  const baked=start.looks.headMaps?.[index]?.map;
  if(baked&&lib.assets.has(baked)&&(key!=='face'||doc.sv.body.skinMainColor===reference.body.skinMainColor)&&
    Object.entries(doc.sv.face).every(([k,v])=>k==='headId'||!faceTargets(k).includes(key)||reference.face[k]===v)){
   (head.materials[index]??={}).map=baked;continue
  }
  const p=f.pupil[key==='right'?1:0];
  const ids={brow:f.eyebrowId,lash:f.eyelineUpId,lower:f.eyelineDownId,lid:f.eyelidId,eye:p.id,
   hiA:p.highlightInfos[0].id,hiB:p.highlightInfos[1].id,hiC:p.highlightInfos[2].id,
   grade:p.gradMaskId,pupil:p.overId,white:f.whiteId,nose:f.noseId,shadow:f.eyeshadowId,lip:f.lipId,cheek:f.cheekId,line:f.lipLineId};
  function read(k){
   const catalog=masks[k==='hiB'||k==='hiC'?'hiA':k],id=ids[k]??0;
   if(!catalog[id])missing.push(k+' #'+id);
   const [w,h,str]=(catalog[id]??catalog[0])[0],addr=k+id;
   if(!cache.has(addr))cache.set(addr,{width:w,height:h,data:unzlibSync(bytesOf(str))});
   return cache.get(addr)
  }
  const result=key==='face'?
   await projectFace(assembly,lib,head,read,rgb(doc.sv.body.skinMainColor),f):
   eyeMap(key,read,f);
  const canvas=document.createElement('canvas');
  canvas.width=result.width;canvas.height=result.height;
  canvas.getContext('2d').putImageData(new ImageData(result.data,result.width,result.height),0,0);
  const blob=await new Promise(ok=>canvas.toBlob(ok,'image/png'));
  demand(blob,'无法保存材质图层。');
  const {record}=await lib.add(new File([blob],'00-'+key+'.png',{type:'image/png'}),'texture');
  (head.materials[index]??={}).map=record.id
 }
}
