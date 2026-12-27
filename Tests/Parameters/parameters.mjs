// The optional 0000 check loads the registered rig without a browser or renderer.
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {empty,piece,serializeProject,parseProfile,checked,changePart,snapshotHistory} from '../../SSS/Core/Shared/document.mjs';
import {exportShape,defaults,shapeFile,mergeShape,solveParameters,blendExpression} from '../../SSS/Core/Engine/Parameters/parameters.mjs';
import {PartCatalog} from '../../SSS/Core/Engine/Assembly/parts.mjs';

const source={...defaults(),'body.pose':1};
assert.equal(Object.keys(exportShape(source).values).length,97);
const patch=shapeFile({face0:.75},'changes');
assert.deepEqual(mergeShape(source,patch),{...source,face0:.75});
assert.equal(source.face0,.5);
for(const bad of [{},{face0:-1},{face0:1.1},{face0:'0.25'},{face0:NaN},{'body.pose':1},{unknown:1}]){
 assert.throws(()=>shapeFile(bad,'changes'))
}
assert.throws(()=>parseProfile(JSON.stringify({...patch,mode:'all'})));
assert.throws(()=>parseProfile(JSON.stringify({...patch,light:{}})));
assert.throws(()=>mergeShape(source,{...patch,version:2}));
const asset='a'.repeat(64)+'.glb',part=piece('base',asset);
const rig={base:{asset,morphCount:1,joints:['Head'],shared:false}};
const binding={slot:'base',target:'Head',kind:'position',axis:'x',key:'face0',curve:[[0,-1],[.5,0],[1,2]]};
const morph={slot:'base',target:0,kind:'morph',key:'face0',low:0,center:.2,high:.6};
const doc=checked({...empty(),parts:[part],values:mergeShape(source,patch),bindings:[binding,morph],
 expressions:[{id:'blink',name:'闭眼',targets:[{slot:'base',target:0,value:1}]}],
 expression:{id:'blink',weight:.5}});
const copy=structuredClone(doc),plan=solveParameters(doc,rig);
assert.deepEqual(plan.drives.map(d=>d.value),[1,.4]);
assert.equal(blendExpression(.4,plan.blend[0]),.7);
assert.deepEqual(plan.linked,['face0']);assert.equal(plan.unlinked.length,96);
assert.deepEqual(plan,solveParameters({...doc,light:null,name:'other view'},rig));
assert.deepEqual(doc,copy);
assert.deepEqual(solveParameters(doc,{}).issues.map(p=>p.reason),['missing-part','missing-part','missing-expression']);
assert.equal(solveParameters(doc,{base:{...rig.base,shared:true}}).issues[0].reason,'shared-joint');
const saturated=solveParameters({...doc,values:{face0:2}},rig);
assert.deepEqual(saturated.clamped,['face0']);assert.equal(saturated.drives[0].value,2);
console.log('PASS normalized inputs, interpolation, missing targets, clamping, expressions and renderer independence');

if(process.argv.includes('--0000')){
 const {runtimeRig}=await import('./runtime-rig.mjs');
 const {foundationReview}=await import('../../SSS/Core/Engine/Assembly/foundation.mjs');
 const {doc:original,assembly,lib}=await runtimeRig();
 const profile=parseProfile(await lib.file(original.profile).text());
 let report;
 try{
  report=foundationReview(original,assembly,lib);
  assert.ok(report.layers.L3.ready);
  assert.deepEqual(report.layers.L1.warnings,[])
 }finally{assembly.dispose()}
 const expected=solveParameters(original,report.rig);
 assert.equal(expected.issues.length,0);
 assert.deepEqual(new Set(expected.linked),new Set(original.bindings.map(b=>b.key)));
 assert.equal(expected.drives.filter(d=>d.slot!=='base').length,original.bindings.filter(b=>b.slot!=='base').length);
 assert.ok(expected.bodySprings&&expected.drives.filter(d=>d.key==='body9').length===33);
 assert.equal(expected.unlinked.length,0);
 assert.equal(expected.linked.filter(k=>Object.hasOwn(source,k)&&k!=='body.pose').length,97);
 assert.deepEqual(expected.unlinked,report.layers.L1.unlinked);
 const temp=fileURLToPath(new URL('../Temp',import.meta.url));
 await mkdir(temp,{recursive:true});
 const dir=await mkdtemp(join(temp,'parameters-0000-'));
 assert.equal(dirname(dir),temp);
 try{
  const path=name=>join(dir,name);
  await writeFile(path('assembly.json'),serializeProject(original));
  await writeFile(path('foundation.json'),JSON.stringify(report));
  await writeFile(path('0000.shape.json'),JSON.stringify(exportShape(profile.values)));
  const solve=file=>JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL('../../SSS/Core/Automation/solve.mjs',import.meta.url)),
   path('assembly.json'),path('foundation.json'),...file?[path(file)]:[]],{encoding:'utf8',stdio:'pipe'}));
  assert.deepEqual(solve().drives,expected.drives);
  assert.deepEqual(solve(),solve('0000.shape.json'));
  // A report from a different outfit must fail before emitting any drives.
  const mismatch=structuredClone(report);
  mismatch.rig.top.asset=report.rig.bottom.asset;
  await writeFile(path('foundation.json'),JSON.stringify(mismatch));
  assert.throws(()=>solve(),e=>e.status===1&&e.stdout===''&&e.stderr.trim()==='目标清单与装配不一致 · top');
  console.log('PASS CLI rejected mismatched top asset before producing a plan')
 }finally{await rm(dir,{recursive:true,force:true})}
 const catalog=new PartCatalog();catalog.register(original);
 const h=snapshotHistory(original);
 for(const slot of ['head','front','back','top']){
  const p=original.parts.find(x=>x.slot===slot);
  assert.ok(catalog.accepts(original,slot,p.asset));
  assert.equal(catalog.accepts(original,'shoes',p.asset),false);
  const draft=structuredClone(original);changePart(draft,slot,null);h.replace(draft);
  if(slot==='head')assert.ok(!h.value.expression);
  catalog.install(draft,slot,p.asset);h.replace(draft);
  assert.deepEqual(h.value,original);
  assert.ok(h.travel(true));assert.ok(!h.value.parts.some(x=>x.slot===slot));
  assert.ok(h.travel(false));assert.deepEqual(h.value,original)
 }
 const other=structuredClone(original);other.library.revision='0'.repeat(64);
 assert.equal(catalog.has(other),false);
 console.log('PASS 0000 web/CLI inputs, all drives, 97/97 shape parameters, reinstall and undo for head, front, back and top')
}
