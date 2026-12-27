import assert from 'node:assert/strict';
import {loadDependency} from '../../SSS/Tools/Dependencies.mjs';
import {createLookDirection} from '../../SSS/Core/Engine/Motion/look-direction.mjs';
import {HeadFollow} from '../../SSS/Core/Engine/Motion/head-follow.mjs';

const {Bone,Float32BufferAttribute,MathUtils,Vector3}=await loadDependency('three');
const {degToRad,radToDeg}=MathUtils;
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-5,`${a} differs from ${b}`);
// Put the rig away from the world origin and turn its torso. A camera in
// front of the torso should give zero offsets regardless of world axes.
const spine=new Bone(),neck=new Bone(),head=new Bone();
spine.position.set(2,1,-.4);spine.rotation.y=.64;
spine.add(neck);neck.add(head);
const unit={names:new Map(),meshes:[]};
for(const side of ['L','R']){
 const eye=new Bone();
 eye.position.set(side==='L'?.03:-.03,.0701,0);
 head.add(eye);unit.names.set('cf_J_Eye_rz_'+side,eye);
 const uv=new Float32BufferAttribute([.25,.5,.75,.5],2);
 unit.meshes.push({name:'cf_O_hitomi_'+side,geometry:{attributes:{uv}}})
}
const assembly={units:new Map([['head',unit]]),doc:{}};
function setup(eyes,orientation){
 assembly.doc.look={eyes,head:orientation};
 return createLookDirection(assembly,neck,head)
}
const centre=new Vector3(0,.0701,0);
function camera(yaw,pitch=0){
 const a=degToRad(yaw),b=degToRad(pitch);
 return spine.localToWorld(new Vector3(Math.sin(a)*Math.cos(b),Math.sin(b),Math.cos(a)*Math.cos(b)).add(centre))
}
function sample(layer,target,dt){
 neck.quaternion.identity();head.quaternion.identity();
 layer?.turn(target,dt);
 spine.updateMatrixWorld(true);
 layer?.gaze(target);
 const forward=new Vector3(0,0,1).applyQuaternion(head.quaternion).applyQuaternion(neck.quaternion);
 return [radToDeg(Math.atan2(forward.x,forward.z)),radToDeg(Math.asin(forward.y))]
}
const uv=()=>unit.meshes.flatMap(m=>Array.from(m.geometry.attributes.uv.array));
const rest=uv(),turn=setup('front','camera');
for(const sign of [-1,1]){
 near(sample(turn,camera(sign*88))[0],sign*80);
 near(sample(turn,camera(0,sign*75))[1],sign*50);
 near(sample(turn,camera(sign*95))[0],sign*40);
 for(const target of [camera(sign*110),camera(sign*179),camera(0,sign*90),spine.localToWorld(centre.clone())]){
  const [yaw,pitch]=sample(turn,target);near(yaw,0);near(pitch,0)
 }
}
assert.deepEqual(uv(),rest);

const gaze=setup('camera','pose');
sample(gaze,camera(90));near(gaze.surfaces.eyeL.x,.18);near(gaze.surfaces.eyeR.x,.05);
sample(gaze,camera(-90));near(gaze.surfaces.eyeL.x,-.05);near(gaze.surfaces.eyeR.x,-.18);
for(const target of [camera(-120),camera(120),camera(0,85),null]){
 sample(gaze,target);assert.deepEqual(uv(),rest)
}
sample(gaze,camera(35,15));assert.notDeepEqual(uv(),rest);
unit.gagActive=true;
const [yaw]=sample(setup('camera','camera'),camera(-25));
near(yaw,-25);assert.deepEqual(uv(),rest,'special eyes must keep their original UVs');
unit.gagActive=false;

// A live camera leaving the front cone should release smoothly to the pose.
// Reversing mid-turn should continue from the previous correction.
assembly.headFollow=new HeadFollow();
const live=setup('front','camera'),step=angle=>sample(live,camera(angle),1/60)[0];
for(let i=0;i<60;i++)step(45);
const released=step(180);
assert.ok(released>0&&released<45);
const reversed=step(-45);
assert.ok(reversed>0&&reversed<released);
for(let i=0;i<300;i++)step(180);
near(step(180),0);assert.equal(assembly.headFollow.active,false);
console.log('PASS local camera axes, travel limits, rear release, reversal and special eyes');
