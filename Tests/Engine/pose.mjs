import {loadDependency} from '../../SSS/Tools/Dependencies.mjs';
import assert from 'node:assert/strict'
const T=await loadDependency('three');
import {Assembly} from '../../SSS/Core/Engine/Assembly/assembly.mjs'
import {empty,piece} from '../../SSS/Core/Shared/document.mjs'

const scene=new Assembly({}),root=new T.Group(),bone=new T.Bone(),mesh=new T.Mesh()
bone.name='Pivot';root.add(bone);mesh.name='Surface';mesh.morphTargetInfluences=[0];root.add(mesh)
const animated=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),.3)
const q=animated.toArray()
const clip=new T.AnimationClip('constant',1,[
 new T.VectorKeyframeTrack('Pivot.scale',[0,1],[2,1,1,2,1,1]),
 new T.VectorKeyframeTrack('Pivot.position',[0,1],[.5,0,0,.5,0,0]),
 new T.QuaternionKeyframeTrack('Pivot.quaternion',[0,1],[...q,...q]),
 new T.NumberKeyframeTrack('Surface.morphTargetInfluences',[0,1],[.2,.2])
])
const shape=empty();shape.parts=[piece('base','a'.repeat(64)+'.glb')]
const m={get value(){return mesh.morphTargetInfluences[0]},set(v){mesh.morphTargetInfluences[0]=v}}
const u={source:{root,morphs:[m],clips:[clip]},node:root,meshes:[mesh],lights:[],names:new Map([['Pivot',bone]]),
 rest:new Map([[bone,{position:bone.position.clone(),scale:bone.scale.clone(),quaternion:bone.quaternion.clone()}]]),
 settings:[],originals:new Map(),defaults:[0],linked:[]}
u.id=shape.parts[0].asset
scene.group.add(root);scene.units.set('base',u);scene.indexRig()
shape.bindings=[['rotation',20],['scale',1.25],['position',.15],['morph',.4]].map(([kind,n])=>({
 key:'face.shape',slot:'base',kind,target:kind==='morph'?0:'Pivot',axis:'x',low:n,center:n,high:n
}))
shape.values={'face.shape':.5}
shape.expressions=[{id:'test',name:'Test',targets:[{slot:'base',target:0,value:1}]}]
shape.expression={id:'test',weight:.5}
scene.apply(shape)
const desired=animated.clone().multiply(bone.quaternion)
const near=(v,expected)=>assert.ok(Math.abs(v-expected)<1e-6,v+' vs '+expected)
for(let i=0;i<4;i++){
 near(bone.scale.x,1.25);near(bone.position.x,.15);near(m.value,.7)
 scene.play('base',0)
 for(let j=0;j<100;j++){
  scene.animate(.025)
  near(bone.scale.x,2.5);near(bone.position.x,.65);near(m.value,.8)
  near(Math.abs(bone.quaternion.dot(desired)),1)
 }
 scene.stop()
}
near(bone.scale.x,1.25);near(bone.position.x,.15);near(m.value,.7)
console.log('PASS 400 shape / animation / expression samples, constant tracks, four resets')
