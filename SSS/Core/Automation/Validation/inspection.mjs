// Stable references point into the unchanged source instead of copying its raw arrays.
import {demand} from '../../Shared/document.mjs';
import {imageSize,readModel} from '../../IO/Models/models.mjs';
import {readCard} from '../../IO/Cards/cards.mjs';
import {parseProfile} from '../../Shared/document.mjs';

export const extension=name=>String(name).split('.').pop().toLowerCase();
export const mimeFor=ext=>({jpeg:'image/jpeg',jpg:'image/jpeg',png:'image/png',webp:'image/webp',json:'application/json',glb:'model/gltf-binary',gltf:'model/gltf+json',obj:'text/plain'}[ext]||'application/octet-stream');
export const shortName=(s,n=200)=>String(s??'').replace(/[\p{Cc}\p{Cf}]/gu,'').slice(0,n);
export const indexed=(s,p,i)=>shortName(s)||p+' '+(i+1);
export const asHex=c=>c?'#'+c.getHexString():'#ffffff';
export const visibleSize=n=>n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KB':(n/1048576).toFixed(2)+' MB';

export function indexScene(model){
 const meshes=[],materials=[],bones=[],lights=[],cameras=[],textures=[],nodes=[];
 const mats=new Set(),tex=new Set();
 model.root.traverse(n=>{
  nodes.push(n);
  if(n.isBone)bones.push(n);
  if(n.isLight)lights.push(n);
  if(n.isCamera)cameras.push(n);
  if(!n.isMesh)return;
  meshes.push(n);
  for(const m of [n.material].flat()){
   if(mats.has(m))continue;
   mats.add(m);materials.push(m);
   for(const v of Object.values(m))if(v?.isTexture&&!tex.has(v)){tex.add(v);textures.push(v)}
  }
 });
 return {meshes,materials,bones,lights,cameras,textures,nodes}
}

function weightInfo(node){
 const g=node.geometry,weights=g.attributes.skinWeight,joints=g.attributes.skinIndex;
 if(!node.skeleton||!weights||!joints)return null;
 let maximum=0,missing=0,offUnit=0;
 const used=new Set(),histogram=[0,0,0,0,0];
 for(let i=0;i<weights.count;i++){
  let sum=0,n=0;
  for(let k=0;k<4;k++){
   const w=weights.getComponent(i,k);
   if(w!==0){used.add(joints.getComponent(i,k));n++}
   sum+=w
  }
  histogram[n]++;maximum=Math.max(n,maximum);
  if(n===0)missing++;
  if(Math.abs(sum-1)>.0001)offUnit++
 }
 return {vertices:weights.count,maxInfluences:maximum,influences:histogram,jointsUsed:used.size,unweighted:missing,nonUnitSums:offUnit}
}

export function describeModel(model){
 const {meshes,materials,bones,lights,cameras,textures,nodes}=indexScene(model);
 const gl=model.sourceJSON||{},ref=o=>model.associations?.get(o)??{},indices=new Map(nodes.map((n,i)=>[n,i]));
 const stats={...model.stats,skinned:meshes.filter(o=>o.isSkinnedMesh).length,morphs:model.morphs.length,
  materials:materials.length,textures:textures.length,lights:lights.length,cameras:cameras.length,animations:model.clips.length};
 let morphIndex=0;
 const info={
  scene:gl.scene??0,extensions:gl.extensionsUsed||[],sourceFormat:gl.asset?.version?'glTF '+gl.asset.version:'OBJ',
  measurements:'active scene, decoded attributes, skin weights after loader normalization',
  meshes:meshes.map((o,id)=>{
   const g=o.geometry,{meshes:mesh,primitives:primitive}=ref(o);
   const prim=gl.meshes?.[mesh]?.primitives?.[primitive];
   const targets=(o.morphTargetInfluences??[]).map((value,i)=>{
    const k=morphIndex++;return {id:k,name:shortName(model.morphs[k].name),value,accessors:prim?.targets?.[i]}
   });
   return {id,node:indices.get(o),mesh,primitive,name:indexed(o.name,'网格',id),vertices:g.attributes.position.count,
    triangles:Math.floor((g.index?.count??g.attributes.position.count)/3),instances:o.count??1,
    attributes:Object.keys(g.attributes),accessors:prim?.attributes,indices:prim?.indices,
    materials:[o.material].flat().map(m=>materials.indexOf(m)),targets,
    skin:o.skeleton?{weights:weightInfo(o),jointNodes:o.skeleton.bones.map(b=>indices.get(b)),bindMatrix:o.bindMatrix.toArray()}:null}
  }),
  nodes:nodes.map((n,id)=>({id,source:ref(n).nodes,name:shortName(n.name),parent:indices.get(n.parent)??null,
   kind:n.type,position:n.position.toArray(),rotation:n.quaternion.toArray(),scale:n.scale.toArray()})),
  boneNodes:bones.map(b=>indices.get(b)),
  skins:(gl.skins??[]).map(({name,joints,skeleton,inverseBindMatrices},i)=>({
   name:indexed(name,'蒙皮',i),joints,skeleton,inverseBindMatrices,indices:'source glTF nodes and accessor'
  })),
  materials:materials.map((m,id)=>({
   id,source:ref(m).materials,name:indexed(m.name,'材质',id),type:m.type,color:asHex(m.color),opacity:m.opacity,
   transparent:m.transparent,alphaTest:m.alphaTest,side:m.side,roughness:m.roughness,metalness:m.metalness,
   emissive:m.emissive&&asHex(m.emissive),emissiveIntensity:m.emissiveIntensity,
   maps:Object.fromEntries(Object.entries(m).filter(([,v])=>v?.isTexture).map(([key,t])=>[key,textures.indexOf(t)]))
  })),
  textures:textures.map((t,id)=>{
   const src=ref(t).textures,image=gl.textures?.[src]?.source??gl.textures?.[src]?.extensions?.EXT_texture_webp?.source;
   return {id,name:indexed(t.name,'贴图',id),source:src,sourceImage:image,mimeType:gl.images?.[image]?.mimeType,
    width:t.image?.width,height:t.image?.height,colorSpace:t.colorSpace||'data',uv:t.channel,flipY:t.flipY,
    wrap:[t.wrapS,t.wrapT],repeat:t.repeat.toArray(),offset:t.offset.toArray(),rotation:t.rotation}
  }),
  lights:lights.map(o=>({node:indices.get(o),type:o.type,color:asHex(o.color),intensity:o.intensity,distance:o.distance,angle:o.angle})),
  cameras:cameras.map(o=>({node:indices.get(o),type:o.type,fov:o.fov,near:o.near,far:o.far})),
  animations:model.clips.map((c,i)=>({name:indexed(c.name,'动作',i),duration:c.duration,tracks:c.tracks.length})),
  limitations:[...(gl.asset?[]:['OBJ 仅登记几何体与 UV，不解析外部 MTL。']),
   ...(gl.meshes?.some(m=>m.primitives.some(p=>p.attributes?.JOINTS_1!=null))?['有额外骨骼影响，预览仅使用前四项。']:[])]
 };
 return {stats,info}
}

export async function decodeTexture(file){
 const ext=extension(file.name),type=mimeFor(ext);
 demand(file.size>0&&file.size<=32*1024*1024,'贴图需要在 32 MiB 以内。');
 const [w,h]=imageSize(new Uint8Array(await file.arrayBuffer()),type);
 demand(w>0&&h>0&&w<=8192&&h<=8192&&w*h<=33554432,'图片尺寸过大，最长边 8192 像素，最多 3200 万像素。');
 const image=new Image(),url=URL.createObjectURL(file);
 try{
  image.src=url;await image.decode();
  demand(image.naturalWidth===w&&image.naturalHeight===h,'图片方向或尺寸有误，请先导出为正向图片。');
  return image
 }finally{URL.revokeObjectURL(url)}
}

export async function inspectFile(file,kind){
 const ext=extension(file.name);
 if(kind==='model'){
  const model=await readModel(file);
  try{return describeModel(model)}finally{model.dispose()}
 }
 if(kind==='profile'){
  demand(ext==='json'&&file.size<=1024*1024,'配置须为 1 MiB 以内的 JSON。');
  const data=parseProfile(await file.text());
  return {stats:{rules:data.bindings?.length||0,parameters:Object.keys(data.values||{}).length},info:{version:data.version,format:data.format,hasLight:!!data.light},data}
 }
 if(kind==='card'){
  demand(ext==='png','请选择 PNG 人物卡。');
  const data=await readCard(file);
  demand(data.format==='SVChara','请从导入菜单打开 charaAuto 卡片。');
  return {stats:{parameters:Object.keys(data.values).length},info:{format:data.format},data}
 }
 demand(kind==='texture'&&['png','webp','jpg','jpeg'].includes(ext),'请选择 PNG、WebP 或 JPEG 图片。');
 const img=await decodeTexture(file);
 return {stats:{width:img.naturalWidth,height:img.naturalHeight},info:{mime:mimeFor(ext),colorSpace:'per material channel'}}
}
