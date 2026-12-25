import {Vector3} from 'three';
import {demand,isObject,num} from '../../Shared/document.mjs';
import {resolveParameter} from '../Parameters/definitions.mjs';
import {getMeasurements,poseBounds} from './geometry.mjs';

// The indices refer to the immutable, standardized 0000 skin topology.
// These are material points on the deformed mesh, not current extrema.
const topology={
 head:['cf_O_face','e0832d90dc3db12c801848396787ba65c673c66b772f688d242e466dfd9b3f0c.glb',3446],
 base:['o_body','f08733fcd406451f068a3f9a57b657d26029c4ffc7859def428a543307f3b378.glb',10597]
};
const landmarks={
 crown:['head',105],chin:['head',840],noseTip:['head',1602],noseBridge:['head',1577],
 mouth:['head',1392],forehead:['head',192],nape:['base',3065],navel:['base',8867]
};
for(const [key,slot,l,r] of [
 ['eyeInner','head',1863,248],['eyeOuter','head',1949,328],['eyeUpper','head',1924,303],
 ['eyeLower','head',1983,369],['mouth','head',3051,1458],['temple','head',2177,542],
 ['ear','head',2709,1123],['cheek','head',2422,882],['jaw','head',2492,894],
 ['chin','head',2475,818],['shoulder','base',2348,4854],['waist','base',1884,1171],
 ['hip','base',41,682],['knee','base',4308,6662],['heel','base',4036,6431],
 ['wrist','base',7931,7305],['elbow','base',2398,4904]
]){
 landmarks[key+'Left']=[slot,l];landmarks[key+'Right']=[slot,r]
}
export const surfaceKeys=Object.freeze(Object.keys(landmarks));
export const fitDefaults=Object.freeze(['face0','face9','face16','face30','face31','face35','face37','face39','face40']);
const lengths=['height','headWidth','headHeight','headDepth','eyeSpacing','shoulderSpan'];
const axis={front:[0,1],side:[2,-1],right:[2,-1],left:[2,1],back:[0,-1]};
const validPair=v=>Array.isArray(v)&&v.length===2&&v.every(Number.isFinite);
const clamp=x=>Math.min(1,Math.max(0,x));
function surfaces(assembly){
 const meshes={};
 for(const [slot,[name,id,count]] of Object.entries(topology)){
  const unit=assembly.units.get(slot),mesh=unit?.meshes.find(m=>(m.userData.name||m.name)===name);
  demand(unit?.id===id&&mesh?.geometry.attributes.position.count===count,'参考图拟合仅支持内置 00 号身体及种类01头型 · '+slot);
  meshes[slot]=mesh
 }
 return meshes
}
function readPoints(assembly,meshes,keys){
 const points={},v=new Vector3();
 assembly.group.updateWorldMatrix(true,false);assembly.group.updateMatrixWorld(true);
 for(const key of keys){
  const [slot,index]=landmarks[key],mesh=meshes[slot];
  mesh.getVertexPosition(index,v).applyMatrix4(mesh.matrixWorld);
  points[key]=v.toArray();
  demand(points[key].every(Number.isFinite),'特征点坐标无效 · '+key)
 }
 return points
}
export function getSurfaceLandmarks(assembly){
 const points=readPoints(assembly,surfaces(assembly),surfaceKeys),sources={};
 for(const [key,[slot,index]] of Object.entries(landmarks))sources[key]={slot,mesh:topology[slot][0],index};
 return {unit:'m',space:'world',kind:'surface-0000-v1',points,sources}
}
function direction(view){
 demand(Object.hasOwn(axis,view),'未知的正交视图 · '+view);
 return axis[view]
}
function camera({scale,origin}){
 demand(num(scale,1e-3,1e8)&&validPair(origin),'请设置像素/米和图像原点');
 return {scale,origin:[...origin]}
}
// Use the same orthographic lens and fixed framing as capture().
export function referenceCamera(bounds,view){
 const [i,sign]=direction(view),c=bounds.getCenter(new Vector3()).toArray(),s=bounds.getSize(new Vector3());
 const half=Math.max(s.y,Math.max(s.x,s.z)*4/3)*.61,scale=512/half;
 return {scale,origin:[384-sign*c[i]*scale,512+c[1]*scale]}
}
export function projectLandmarks(assembly,view,calibration){
 const [i,sign]=direction(view),{scale,origin}=camera(calibration??referenceCamera(poseBounds(assembly.group),view));
 const points=getSurfaceLandmarks(assembly).points;
 for(const [key,p] of Object.entries(points))points[key]=[origin[0]+sign*p[i]*scale,origin[1]-p[1]*scale];
 return {scale,origin,points}
}
function entries(points){
 demand(isObject(points)&&Object.keys(points).length,'未选择图像特征点。');
 return Object.entries(points).map(([key,p])=>{
  demand(Object.hasOwn(landmarks,key)&&validPair(p),'未知锚点或图像坐标无效 · '+key);
  return [key,p]
 })
}
// Pixel origin is top left. Correspondences calibrate translation and a
// positive uniform scale only. A mirrored or tilted reference needs editing.
export function calibrateView(assembly,view,points){
 const [i,sign]=direction(view),src=getSurfaceLandmarks(assembly).points;
 const pairs=entries(points).map(([k,[u,v]])=>[sign*src[k][i],-src[k][1],u,v]);
 demand(pairs.length>=2,'至少需要两个相隔的校准点。');
 const means=[0,1,2,3].map(j=>pairs.reduce((s,p)=>s+p[j],0)/pairs.length);
 const [x,y,u,v]=means;
 let numerator=0,denominator=0;
 for(const [a,b,c,d] of pairs){
  numerator+=(a-x)*(c-u)+(b-y)*(d-v);
  denominator+=(a-x)**2+(b-y)**2
 }
 const scale=numerator/denominator;
 demand(denominator>1e-8&&scale>0,'校准点过近或左右方向不一致。');
 return camera({scale,origin:[u-x*scale,v-y*scale]})
}
function observations(assembly,target){
 demand(isObject(target),'目标格式无效。');
 const {views={},measurements={}}=target;
 demand(isObject(views)&&isObject(measurements),'需要按视图或名称提供锚点和尺寸。');
 const points=[],keys=new Set(),dimensions=Object.entries(measurements);
 for(const [key,value] of dimensions)demand(lengths.includes(key)&&num(value,1e-5,10),'测量值应以米为单位 · '+key);
 for(const [view,p] of Object.entries(views)){
  const [i,sign]=direction(view);
  demand(isObject(p),'视图配置无效。');
  const {scale,origin}=p.scale===undefined&&p.origin===undefined?
   calibrateView(assembly,view,p.anchors??p.points):camera(p);
  for(const [key,[u,v]] of entries(p.points)){
   keys.add(key);
   points.push([key,i,sign*(u-origin[0])/scale,(origin[1]-v)/scale])
  }
 }
 demand(points.length||dimensions.length,'至少需要一个特征点或测量值。');
 const meshes=keys.size?surfaces(assembly):null;
 return ()=>{
  const actual=keys.size?readPoints(assembly,meshes,keys):null;
  const residual=[];
  for(const [key,i,x,y] of points)residual.push((actual[key][i]-x)*1000,(actual[key][1]-y)*1000);
  if(dimensions.length){
   const m=getMeasurements(assembly);
   for(const [key,value] of dimensions){
    demand(Number.isFinite(m[key]),'缺少测量所需的网格或骨骼 · '+key);
    residual.push((m[key]-value)*1000)
   }
  }
  demand(residual.every(v=>Number.isFinite(v)&&Math.abs(v)<1e6),'目标尺寸或坐标超出有效范围。');
  return residual
 }
}
const dot=(a,b)=>a.reduce((sum,v,i)=>sum+v*b[i],0);
// Damped normal equations, solved by Cholesky. Zero-sensitivity columns
// remain at their starting values. All residuals are in millimetres.
function directionStep(columns,r,lambda){
 const l=columns.map(()=>[]),x=[];
 for(let i=0;i<columns.length;i++){
  for(let j=0;j<=i;j++){
   let d=dot(columns[i],columns[j]);
   if(i===j)d+=lambda*Math.max(1,d);
   for(let k=0;k<j;k++)d-=l[i][k]*l[j][k];
   l[i][j]=i===j?Math.sqrt(d):d/l[j][j]
  }
  let b=-dot(columns[i],r);
  for(let j=0;j<i;j++)b-=l[i][j]*x[j];
  x.push(b/l[i][i])
 }
 for(let i=x.length-1;i>=0;i--){
  for(let j=i+1;j<x.length;j++)x[i]-=l[j][i]*x[j];
  x[i]/=l[i][i]
 }
 return x
}
function solve(evaluate,keys,x,limit,tolerance){
 let r=evaluate(x),loss=dot(r,r),lambda=.001,iterations=0;
 const rms=()=>Math.sqrt(loss/r.length);
 const initialErrorMm=rms(),trace=[initialErrorMm],responsive=new Set();
 while(iterations<limit&&rms()>tolerance){
  const columns=keys.map((k,i)=>{
   const h=x[i]<.995?.005:-.005,probe=x.slice();probe[i]+=h;
   const col=evaluate(probe).map((v,j)=>(v-r[j])/h);
   if(dot(col,col)>1e-8)responsive.add(k);
   return col
  });
  let accepted=false;
  for(let attempt=0;attempt<6;attempt++){
   const step=directionStep(columns,r,lambda);
   const next=x.map((v,i)=>clamp(v+step[i]));
   const candidate=evaluate(next),cost=dot(candidate,candidate);
   if(cost<loss-1e-12){
    x=next;r=candidate;loss=cost;lambda=Math.max(1e-6,lambda*.25);accepted=true;break
   }
   lambda*=10
  }
  if(!accepted)break;
  trace.push(rms());iterations++
 }
 return {values:Object.fromEntries(keys.map((k,i)=>[k,x[i]])),initialErrorMm,errorMm:rms(),iterations,
  dimensions:r.length,trace,converged:rms()<=tolerance,unresponsive:trace.length===1&&initialErrorMm<=tolerance?[]:keys.filter(k=>!responsive.has(k))}
}
// The UI commits the returned values in its own undo transaction. No trial
// writes to the character card, history, asset registry, or on-screen canvas.
export function fitReference(assembly,target,{parameters=fitDefaults,iterations=8,toleranceMm=.01}={}){
 demand(Array.isArray(parameters)&&parameters.length>=1&&parameters.length<=97,'请选择 1 到 97 个形态参数。');
 demand(Number.isInteger(iterations)&&num(iterations,1,24)&&num(toleranceMm,0,100),'拟合次数或容差无效。');
 const keys=parameters.map(resolveParameter),doc=assembly.doc,plan=assembly.plan;
 demand(new Set(keys).size===keys.length&&keys.every(k=>plan.linked.includes(k)),'拟合参数重复或未绑定。');
 demand(!assembly.mixer&&!assembly.motionLayer?.period,'请切到静止状态并关闭自动眨眼后再拟合。');
 const residual=observations(assembly,target);
 const evaluate=x=>{
  const values={...doc.values};
  keys.forEach((k,i)=>values[k]=x[i]);
  assembly.apply({...doc,values});
  return residual()
 };
 try{
  return solve(evaluate,keys,keys.map(k=>clamp(doc.values[k]??.5)),iterations,toleranceMm)
 }finally{assembly.apply(doc,plan)}
}
