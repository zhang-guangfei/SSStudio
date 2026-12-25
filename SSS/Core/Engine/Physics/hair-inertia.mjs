import {MathUtils,Quaternion,Vector3} from 'three';
import clips from '../Motion/svs-pose-data.mjs';

// The five front and five back BoneCloth components of p_cf_hair_f_03_00
// and p_cf_hair_b_12_00 share these values. Approximate each segment as a
// damped pendulum. Keep rest lengths by applying rotations only. Other
// compatible styles use the same profile with their own bone lengths.
const gravity=1,influence=.5,velocityInfluence=.2,limit=MathUtils.degToRad(15);
const hz=60;
function response({positions,axes,depth},period,steps,strength){
 const count=positions.length,dt=period/steps;
 const length=axes[0].length();
 const stiffness=MathUtils.lerp(.1,.004,depth)*hz*hz;
 const drag=MathUtils.lerp(.1,.01,depth)*hz;
 const k=gravity/length+stiffness,damping=drag+2*velocityInfluence*Math.sqrt(stiffness);
 const forces=positions.map((p,i)=>{
  // Native movement includes both root translation and rotation. Estimate
  // acceleration at the actual child joint, wrapping across the last key.
  const a=p.clone().multiplyScalar(2).sub(positions[(i+1)%count]).sub(positions[(i+count-1)%count]);
  a.multiplyScalar(influence*(count/period)**2);
  a.y-=gravity*strength;
  return axes[i].cross(a).multiplyScalar(1/(length*length))
 });
 const tilt=new Vector3(),speed=new Vector3(),drive=new Vector3();
 const result=new Float32Array(steps*3);
 // Settle before recording one cycle. Playback and arbitrary seeks never
 // advance a mutable simulation or use wall-clock time.
 for(let i=-steps*Math.ceil(6/period);i<steps;i++){
  const t=(i%steps+steps)%steps/steps*count,j=Math.floor(t);
  drive.lerpVectors(forces[j],forces[(j+1)%count],t-j);
  if(i>=0)tilt.toArray(result,3*i);
  speed.multiplyScalar(Math.exp(-dt*damping)).addScaledVector(drive,dt).addScaledVector(tilt,-k*dt);
  tilt.addScaledVector(speed,dt).clampLength(0,limit*depth)
 }
 return result
}

export function nativeHair({period,pose},clip,strands,strength){
 const count=clips.find(c=>c.id===clip)?.hips.length;
 if(!count)return null;
 const segments=strands.filter(s=>s.child?.parent===s.bone&&s.child.position.lengthSq()>1e-6)
  .map(({bone,child,depth})=>({bone,child,depth,positions:[],axes:[],local:new Vector3()}));
 if(!segments.length)return null;
 for(let i=0;i<count;i++){
  pose(period*i/count);
  for(const {bone,child,positions,axes} of segments){
   const end=child.getWorldPosition(new Vector3());
   positions.push(end);
   axes.push(end.clone().sub(new Vector3().setFromMatrixPosition(bone.matrixWorld)))
  }
 }
 pose(0);
 const steps=Math.max(2*count,Math.ceil(period*hz));
 const byBone=new Map(segments.map(s=>[s.bone,s]));
 for(const segment of segments){
  segment.table=response(segment,period,steps,strength);
  segment.parent=byBone.get(segment.bone.parent)
 }
 const delta=new Vector3(),next=new Vector3(),q=new Quaternion();
 return seconds=>{
  const t=seconds%period/period*steps,i=Math.floor(t)%steps,j=(i+1)%steps;
  for(const {table,local} of segments)
   local.fromArray(table,i*3).lerp(next.fromArray(table,j*3),t-Math.floor(t));
  for(const {bone,local,parent} of segments){
   // The solver outputs absolute angular displacement in world space.
   // Remove the inherited swing before composing a local bone rotation.
   delta.copy(local);
   if(parent)delta.sub(parent.local);
   const angle=delta.length();
   if(angle<1e-9)continue;
   delta.divideScalar(angle).applyQuaternion(bone.getWorldQuaternion(q).invert());
   bone.quaternion.multiply(q.setFromAxisAngle(delta,angle))
  }
 }
}
