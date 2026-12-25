import assert from 'node:assert/strict';
import {params,solveParameters} from '../../SSS/Core/Engine/Parameters/parameters.mjs';
import {getParameterDefinitions,resolveParameter} from '../../SSS/Core/Engine/Parameters/definitions.mjs';

const doc={
 parts:[{slot:'head',asset:'head.glb'}],
 values:{face35:0,face9:1,body0:1.1,'body.pose':1},
 labels:{body0:'身高（等比）'},
 bindings:['face35','face9'].map((key,target)=>({
  key,target,slot:'head',kind:'morph',low:0,center:.5,high:1
 }))
};
const plan=solveParameters(doc,{head:{asset:'head.glb',morphCount:1}});
const defs=getParameterDefinitions(doc,plan);
assert.equal(defs.length,97);
assert.equal(new Set(defs.map(x=>x.id)).size,97);
assert.deepEqual(JSON.parse(JSON.stringify(defs)),defs);
for(const [i,{key,id,sourceId,code,min,max,area,group,path}] of defs.entries()){
 assert.equal(resolveParameter(key),key);
 assert.equal(resolveParameter(id),key);
 assert.deepEqual([key,sourceId,code,area,group,path],[params[i].key,params[i].id,params[i].code,params[i].area,params[i].group,params[i].path]);
 assert.deepEqual([min,max],[0,1])
}
for(const [name,key] of Object.entries({
 'body.height':'body0','face.eyeWidth':'face35','face.eyeW':'face35','face.eyeHeight':'face34',
 'face.chinWidth':'face9','face.chinTipWidth':'face13','face.eyebrowWidth':'face-1',
 'body.bodyShoulderWidth':'body14','body.shoulderWidth':'body33'
}))assert.equal(resolveParameter(name),key);
for(const invalid of ['face.eyeDistance','face51','body.pose','__proto__','',null])
 assert.throws(()=>resolveParameter(invalid),/未知/);
assert.deepEqual(defs.filter(p=>p.linked).map(p=>p.key),['face35']);
assert.equal(defs.find(p=>p.id==='face.eyeWidth').value,0);
assert.equal(defs.find(p=>p.id==='face.chinWidth').value,1);
assert.equal(defs.find(p=>p.id==='face.eyeHeight').value,.5);
assert.equal(defs.find(p=>p.id==='body.height').name,doc.labels.body0);
assert.equal(defs.find(p=>p.id==='body.height').value,1.1);
defs[0].value=0;
assert.equal(getParameterDefinitions(doc,plan)[0].value,1.1);
console.log('PASS 97 semantic parameter IDs, source metadata and resolved target status');
