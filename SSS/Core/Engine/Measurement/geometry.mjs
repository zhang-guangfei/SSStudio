import {Box3,Vector3} from 'three';

// SVS 0000 rig pivots, not fitted surface points or image-space features.
// Left and right always refer to the character's own L/R joints.
const targets=[
 ['chin','head','cf_J_ChinTip_Base'],['noseTip','head','cf_J_Nose_tip'],
 ['mouth','head','cf_J_MouthMove'],['headSocket','base','cf_s_headlink'],
 ['neck','base','cf_j_neck'],['hips','base','cf_j_hips']
];
for(const [side,suffix] of [['Left','L'],['Right','R']]){
 targets.push(
  ['eye'+side,'head','cf_J_Eye_rz_'+suffix],
  ['shoulder'+side,'base','cf_j_arm00_'+suffix],
  ['elbow'+side,'base','cf_j_forearm01_'+suffix],
  ['hand'+side,'base','cf_j_hand_'+suffix],
  ['knee'+side,'base','cf_j_leg01_'+suffix],
  ['foot'+side,'base','cf_j_foot_'+suffix]
 )
}
function refresh(assembly){
 // Include transforms above the assembly and refresh attached skins'
 // bindMatrixInverse even when the renderer has not run yet.
 assembly.group.updateWorldMatrix(true,false);
 assembly.group.updateMatrixWorld(true)
}
const finite=v=>Number.isFinite(v.x)&&Number.isFinite(v.y)&&Number.isFinite(v.z);

export function getLandmarks(assembly){
 refresh(assembly);
 const points={},sources={},missing=[],v=new Vector3();
 for(const [key,slot,joint] of targets){
  const u=assembly.units.get(slot),node=u?.names.get(joint);
  sources[key]={slot,joint};
  const reason=!u?'missing-part':u.linked?.length?'shared-rig':
   node===null?'ambiguous-joint':!node?'missing-joint':
   !finite(v.setFromMatrixPosition(node.matrixWorld))?'non-finite':null;
  points[key]=reason?null:v.toArray();
  if(reason)missing.push({key,slot,joint,reason})
 }
 return {unit:'m',space:'world',kind:'rig-pivots',points,sources,missing}
}

// Use only the known skin surfaces. A slot may also contain eye geometry,
// decorations or children attached to a socket. Visibility is a UI setting.
function surfaceBounds(assembly,slot,name,missing){
 const u=assembly.units.get(slot);
 const matches=u?.meshes.filter(m=>(m.userData.name||m.name)===name);
 const fail=reason=>{missing.push({key:'bounds.'+slot,slot,mesh:name,reason});return null};
 if(!u)return fail('missing-part');
 if(!matches.length)return fail('missing-mesh');
 if(matches.length!==1)return fail('ambiguous-mesh');
 const [mesh]=matches,vertices=mesh.geometry.attributes.position?.count;
 if(!vertices)return fail('empty-mesh');
 if(mesh.isInstancedMesh)return fail('instanced-mesh');
 const box=new Box3(),v=new Vector3();
 for(let i=0;i<vertices;i++){
  mesh.getVertexPosition(i,v).applyMatrix4(mesh.matrixWorld);
  if(!finite(v))return fail('non-finite');
  box.expandByPoint(v)
 }
 return {mesh:name,vertices,min:box.min.toArray(),max:box.max.toArray()}
}

export function getMeasurements(assembly){
 const landmarks=getLandmarks(assembly);
 const missing=[];
 const base=surfaceBounds(assembly,'base','o_body',missing);
 const head=surfaceBounds(assembly,'head','cf_O_face',missing);
 const absent=(key,requires)=>{
  missing.push({key,reason:'missing-input',requires});return null
 };
 function span(key,pair){
  const keys=[pair+'Left',pair+'Right'];
  const lost=keys.filter(k=>!landmarks.points[k]);
  if(lost.length){
   missing.push(...landmarks.missing.filter(m=>lost.includes(m.key)));
   return absent(key,lost)
  }
  const [a,b]=keys.map(k=>landmarks.points[k]);
  return Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])
 }
 const size=(key,axis)=>head?head.max[axis]-head.min[axis]:absent(key,['bounds.head']);
 return {unit:'m',space:'world',bounds:{base,head},
  height:base&&head?Math.max(base.max[1],head.max[1])-Math.min(base.min[1],head.min[1]):
   absent('height',[...(!base?['bounds.base']:[]),...(!head?['bounds.head']:[])]),
  headWidth:size('headWidth',0),headHeight:size('headHeight',1),headDepth:size('headDepth',2),
  eyeSpacing:span('eyeSpacing','eye'),shoulderSpan:span('shoulderSpan','shoulder'),
  scope:'当前姿势的世界轴包围盒。身高取身体与面部网格的 Y 跨度，头宽、高、深取面部网格的 X、Y、Z 跨度。眼距与肩距取左右眼旋转支点及上臂根关节的三维距离。',
  missing}
}

// Measure the current pose. A geometry's cached box may include unused morphs
// or miss the combined displacement of several expressions.
export function poseBounds(group){
 const box=new Box3(),point=new Vector3();
 group.updateMatrixWorld(true);
 group.traverseVisible(mesh=>{
  if(!mesh.isMesh)return;
  if(mesh.isInstancedMesh){
   mesh.computeBoundingBox();box.union(mesh.boundingBox.clone().applyMatrix4(mesh.matrixWorld));return
  }
  const count=mesh.geometry.attributes.position.count;
  for(let i=0;i<count;i++)box.expandByPoint(mesh.getVertexPosition(i,point).applyMatrix4(mesh.matrixWorld))
 });
 return box
}

