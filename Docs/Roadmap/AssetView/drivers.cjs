'use strict';

// The prototype reads the same selected package as the editor. Only the two
// GLB JSON headers and the assembly are needed, never texture or vertex data.
const {createRequire}=require('node:module');
const sss=createRequire(require.resolve('../../../SSS/editor-inputs.cjs'));
const {unzipSync}=sss('three/addons/libs/fflate.module.js');
const {Matrix4,Quaternion,Vector3}=sss('three');

function readScene(bytes){
 const glb=Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(glb.toString('ascii',0,4)!=='glTF'||glb.toString('ascii',16,20)!=='JSON')
  throw Error('内置角色模型缺少 GLB 描述');
 return JSON.parse(glb.toString('utf8',20,20+glb.readUInt32LE(12)));
}

function walk(scene,visit){
 function node(id,parent){
  const n=scene.nodes[id];
  visit(n,id,parent);
  for(const child of n.children??[])node(child,id);
 }
 for(const root of scene.scenes[scene.scene??0].nodes)node(root,null);
}

function headMorphs(scene){
 // Same traversal order as IO/Models/models.mjs. Indices span all head meshes.
 const rows=[];
 walk(scene,n=>{
  if(n.mesh===undefined)return;
  const mesh=scene.meshes[n.mesh];
  for(const primitive of mesh.primitives){
   for(let i=0;i<(primitive.targets?.length??0);i++){
    rows.push({index:rows.length,name:mesh.extras?.targetNames?.[i]??'形态 '+(i+1),mesh:mesh.name??n.name});
   }
  }
 });
 return rows;
}

function bodySkeleton(scene){
 // Assembly.makeUnit also exposes unweighted control pivots above skin joints.
 const joints=new Set(scene.skins.flatMap(s=>s.joints));
 const names=new Set([...joints].map(id=>scene.nodes[id].name));
 const parents=new Map(),world=new Map();
 walk(scene,(n,id,parent)=>{
  parents.set(id,parent);
  const m=new Matrix4();
  if(n.matrix)m.fromArray(n.matrix);
  else m.compose(new Vector3(...(n.translation??[0,0,0])),new Quaternion(...(n.rotation??[0,0,0,1])),
   new Vector3(...(n.scale??[1,1,1])));
  if(parent!=null)m.premultiply(world.get(parent));
  world.set(id,m);
 });
 const controls=new Set(joints);
 for(const joint of joints){
  for(let id=parents.get(joint);id!=null;id=parents.get(id)){
   const {name,extras}=scene.nodes[id];
   if(!names.has(name)&&(extras?.charaAutoJoint===true||/^-?\d{1,19}$/.test(extras?.transformPathID)))
    controls.add(id);
  }
 }
 const rows=[];
 for(const [id,p] of parents){
  if(!controls.has(id))continue;
  let parent=p;
  while(parent!=null&&!controls.has(parent))parent=parents.get(parent);
  rows.push({name:scene.nodes[id].name,parent:scene.nodes[parent]?.name??null,joint:joints.has(id),
   position:new Vector3().setFromMatrixPosition(world.get(id)).toArray()});
 }
 return rows;
}

// Maximum local rotation from sample zero, over the clip's stored samples.
// Quaternion signs are equivalent. Do not treat this as world-space travel.
function rotationPeaks(clip){
 const bytes=require('node:zlib').inflateSync(Buffer.from(clip.rotationsZ,'base64'));
 const stride=clip.joints.length*8;
 const quat=offset=>[0,2,4,6].map(k=>bytes.readInt16LE(offset+k));
 return clip.joints.map((_,i)=>{
  const first=quat(i*8),length=Math.hypot(...first);
  let peak=0;
  for(let k=i*8+stride;k<bytes.length;k+=stride){
   const q=quat(k),dot=first.reduce((sum,v,j)=>sum+v*q[j],0);
   const cosine=Math.abs(dot)/(length*Math.hypot(...q));
   peak=Math.max(peak,Math.acos(Math.min(1,cosine))*360/Math.PI);
  }
  return Number(peak.toFixed(4));
 });
}

// Garment chains are local to each garment. Only a string parent in the
// source rig names a body node. One group can use multiple body anchors.
function physicsIndex(physics){
 const rigs={};
 for(const [asset,rig] of Object.entries(physics?.rigs??{})){
  if(!rig.groups.length)continue;
  const anchors=[];
  for(const [,parent] of rig.nodes)anchors.push(typeof parent==='string'?parent:anchors[parent]);
  rigs[asset]=rig.groups.map(g=>({
   type:g.type,collision:g.collision!==false,parents:g.parents,
   anchors:[...new Set(g.nodes.map(n=>anchors[n]))],
   fixed:g.nodes.map((_,i)=>g.parents[i]<0||g.selection?.[i]===2)
  }));
 }
 const colliders=(physics?.colliders??[]).map(({anchor,hit,type,radii})=>({anchor,hit,type,radii}));
 return {rigs,colliders};
}

module.exports=async function(source){
 if(!source?.runtime)throw Error('需要包含内置 00 号的 selectedFoundation()');
 const bytes=Buffer.from(source.runtime,'base64');
 const file=name=>unzipSync(bytes,{filter:entry=>entry.name===name})[name];
 const doc=JSON.parse(Buffer.from(file('assembly.json')).toString('utf8'));
 const scene=slot=>readScene(file('models/'+doc.parts.find(p=>p.slot===slot).asset));
 const morphs=headMorphs(scene('head'));
 const skeleton=['base','head'].flatMap(slot=>bodySkeleton(scene(slot)).map(row=>({...row,slot})));
 const expressions=doc.expressions.map(({id,name,targets})=>({
  id,name,targets:targets.map(({slot,target:index,value})=>({
   slot,index,value,name:slot==='head'?morphs[index]?.name??'#'+index:'#'+index
  }))
 }));

 const {params}=sss('./Core/Engine/Parameters/parameters.mjs');
 const labels=new Map(params.map(p=>[p.key,p.name]));
 const byKey=new Map();
 for(const rule of doc.bindings){
  const {key:id,slot,target,kind,axis,curve,low,center,high}=rule;
  if(!byKey.has(id))byKey.set(id,{
   id,name:doc.labels?.[id]??labels.get(id)??id,value:doc.values[id]??.5,bindings:[]
  });
  byKey.get(id).bindings.push({slot,target,kind,axis:axis??null,points:curve??[[0,low],[.5,center],[1,high]]});
 }
 const parameters=[...byKey.values()];
 // Count rotation tracks, consistent with tracksFor in svs-poses.mjs.
 // The separate hip translation samples are not joint rotation tracks.
 const clips=sss('./Core/Engine/Motion/svs-pose-data.mjs').default;
 const actions=clips.map(clip=>{
  const {id,name,duration,joints,hips}=clip;
  return {id,name,duration,tracks:joints.length,joints,hips,peakDegrees:rotationPeaks(clip)};
 });

 // Run the starter's light calibration on an isolated draft. Omitting the
 // card/wardrobe inputs avoids any asset registration or costume changes.
 const {initializeMaker}=sss('./Core/Engine/Character/starter.mjs');
 const {checkLighting,svsDefaults}=sss('./Core/Shared/document.mjs');
 const draft=await initializeMaker({library:doc.library,light:{...doc.light}},{svsShaders:source.svsShaders});
 const lights={...svsDefaults,...checkLighting(draft.light),
  source:source.svsShaders?.portrait?'内置 00 号 · 新建角色 · SVS 校准光':'内置 00 号 · 新建角色 · 运行包光照'};
 return {expressions,morphs,parameters,actions,lights,skeleton,rigPhysics:physicsIndex(source.looks?.physics)};
};
