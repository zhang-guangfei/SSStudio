import {loadDependency} from '../../SSS/Tools/Dependencies.mjs';
import assert from 'node:assert/strict';
const {Group,Bone,Mesh,BufferGeometry,Float32BufferAttribute,Uint16BufferAttribute,SkinnedMesh,Skeleton}=await loadDependency('three');
import {getLandmarks,getMeasurements} from '../../SSS/Core/Engine/Measurement/geometry.mjs';

const scene=new Group(),group=new Group();
scene.add(group);
const unit=()=>({names:new Map(),meshes:[],linked:[]});
const base=unit(),head=unit(),hair=unit();
const assembly={group,units:new Map([['base',base],['head',head],['front',hair]])};
function joint(u,name,x,y){
 const node=new Bone();node.position.set(x,y,0);group.add(node);u.names.set(name,node);return node
}
const left=joint(head,'cf_J_Eye_rz_L',.1,1.5);
joint(head,'cf_J_Eye_rz_R',-.1,1.5);
joint(base,'cf_j_arm00_L',.25,1);
joint(base,'cf_j_arm00_R',-.25,1);
function geometry(values){
 return new BufferGeometry().setAttribute('position',new Float32BufferAttribute(values,3))
}
const body=new Mesh(geometry([0,0,0,.25,1,0,-.25,1,0]));
body.name='o_body';base.meshes.push(body);
const g=geometry([-.25,1,0,.25,1,0,0,2,.25]);
g.setAttribute('skinIndex',new Uint16BufferAttribute(new Array(12).fill(0),4));
g.setAttribute('skinWeight',new Float32BufferAttribute([1,0,0,0,1,0,0,0,1,0,0,0],4));
g.morphTargetsRelative=true;
g.morphAttributes.position=[new Float32BufferAttribute([0,0,0,.5,0,0,0,0,0],3)];
const face=new SkinnedMesh(g);face.name='cf_O_face';head.meshes.push(face);
const pivot=new Bone();face.add(pivot);face.bind(new Skeleton([pivot]));
const extra=new Mesh(geometry([0,50,0,0,-10,0,0,0,2]));
extra.name='decoration';head.meshes.push(extra);
const front=extra.clone();front.name='cf_O_face';hair.meshes.push(front);
group.add(body,face,extra,front);
const initial=getMeasurements(assembly);
assert.equal(initial.height,2);assert.equal(initial.headWidth,.5);assert.equal(initial.headDepth,.25);
assert.equal(initial.eyeSpacing,.2);assert.equal(initial.shoulderSpan,.5);
assert.deepEqual(initial.missing,[]);
face.visible=false;
face.morphTargetInfluences[0]=.5;pivot.position.y=.25;
scene.position.set(2,3,4);group.scale.setScalar(2);
const result=getMeasurements(assembly);
assert.equal(result.height,4.5);assert.equal(result.headWidth,1.5);
assert.equal(result.headHeight,2);assert.equal(result.shoulderSpan,1);
assert.deepEqual(result.bounds.head.min,[1.5,5.5,4]);
assert.deepEqual(JSON.parse(JSON.stringify(result)),result);
const markers=getLandmarks(assembly);
assert.deepEqual(markers.points.eyeLeft,[2.2,6,4]);
assert.deepEqual(JSON.parse(JSON.stringify(markers)),markers);
left.position.y=0;assert.deepEqual(markers.points.eyeLeft,[2.2,6,4]);
head.names.set('cf_J_Eye_rz_L',null);
assert.equal(getMeasurements(assembly).eyeSpacing,null);
assert.ok(getLandmarks(assembly).missing.some(m=>m.key==='eyeLeft'&&m.reason==='ambiguous-joint'));
assembly.units.delete('head');
const partial=getMeasurements(assembly);
assert.equal(partial.height,null);assert.equal(partial.headWidth,null);
assert.equal(partial.shoulderSpan,1);
assert.ok(partial.missing.some(m=>m.key==='bounds.head'&&m.reason==='missing-part'));
console.log('PASS world landmarks, skin + morph bounds, accessory exclusion, missing and ambiguous sources');
