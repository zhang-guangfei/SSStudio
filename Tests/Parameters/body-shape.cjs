// Numeric measurements on the actual packaged skin, without a canvas.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {Vector3}=require('../Shared/deps.cjs')('three');
const {readRuntime}=require('../../SSS/Core/IO/Packages/runtime-package.mjs');
const {params}=require('../../SSS/Core/Engine/Parameters/parameters.mjs');
const {Assembly}=require('../../SSS/Core/Engine/Assembly/assembly.mjs');
const {sha256}=require('../../SSS/DefaultData/Character/0000/runtime.json');
const rounded=x=>Math.round(x*1000)/1000;
const maxDistance=(a,b)=>{
 let max=0;
 for(let i=0;i<a.length;i+=3)max=Math.max(max,(a[i]-b[i])**2+(a[i+1]-b[i+1])**2+(a[i+2]-b[i+2])**2);
 return Math.sqrt(max)
};
async function test(){
 const file=path.resolve(__dirname,'../../SSS/abdata/bundles',sha256+'.sss.zip');
 const {doc,pending}=await readRuntime(new Uint8Array(fs.readFileSync(file)));
 doc.parts=doc.parts.filter(p=>p.slot==='base');
 doc.parts[0].materials={};
 doc.bindings=doc.bindings.filter(r=>r.slot==='base');
 delete doc.expression;
 const original=structuredClone(doc),baseline=doc.values;
 const rig=new Assembly({check(){},file:id=>pending.get(id).file});
 try{
  await rig.sync(doc);
  const unit=rig.units.get('base'),m=unit.meshes.find(x=>x.name==='o_body');
  const {position,skinWeight,skinIndex}=m.geometry.attributes,point=new Vector3();
  const region=re=>{
   const indices=[];
   for(let i=0;i<position.count;i++){
    let w=0;
    for(let j=0;j<4;j++)if(re.test(m.skeleton.bones[skinIndex.getComponent(i,j)].name))w+=skinWeight.getComponent(i,j);
    if(w>.05)indices.push(i)
   }
   assert.ok(indices.length);
   return indices
  };
  const chest=region(/_bust|_bnip/),hips=region(/siri/),left=region(/_bust0[123]_L/);
  const snapshot=(values,subject=doc)=>{
   rig.apply({...subject,values:{...baseline,...values}},undefined,true);
   assert.deepEqual(rig.warnings,[]);
   const v=new Float64Array(position.count*3);
   for(let i=0;i<position.count;i++)
    m.getVertexPosition(i,point).applyMatrix4(m.matrixWorld).multiplyScalar(1000).toArray(v,i*3);
   assert.ok(v.every(Number.isFinite));
   return v
  };
  const fields=params.filter(p=>p.area==='body'),levels=[0,.25,.5,.75,1];
  assert.equal(fields.length,44);
  // Check the actual skinned vertices, independently of the chosen parent
  // or helper bones. The target region must contain a substantial response.
  const regions=new Map();
  for(const [ids,re] of [
   [[0,1],/headlink/],[[2],/_neck/],[[3,4,5,6,7,8,9,10,-1,-2,-3],/_bust|_bnip/],
   [[11,12,13],/_bnip/],[[14,15],/shoulder|spine03/],[[16,17],/spine02/],
   [[18,19,20,21],/spine01/],[[22,23],/waist01/],[[24,25],/waist02/],
   [[26,27],/_siri/],[[28],/_thigh01/],[[29],/_thigh02|_thigh03/],[[30],/_leg01|_leg02/],
   [[31],/_knee/],[[32],/_leg03/],[[33,34],/shoulder02|_arm01/],[[35],/_arm02|_arm03/],
   [[36],/_elbo/],[[37],/_forearm01/],[[38],/_forearm03/],[[39],/_hand|_thumb|_index/]
  ]){
   const vertices=region(re);
   for(const id of ids)regions.set('body'+id,vertices)
  }
  assert.equal(regions.size,43);
  const initial=snapshot({}),travel={};
  assert.ok(rig.plan.bodySprings&&rig.plan.materialSize);
  assert.equal(rig.plan.drives.filter(d=>d.key==='body9').length,33);
  require('./chest-profile.cjs')(unit,m,chest,snapshot);
  for(const {key} of fields){
   const samples=levels.map(value=>snapshot({[key]:value}));
   const steps=samples.slice(1).map((v,i)=>maxDistance(v,samples[i]));
   if(key==='body-4')assert.ok(steps.every(x=>x===0),'SVS size must use only UVs');
   else{
    assert.ok(steps.every(x=>x>.001),key+' has an inactive interval');
    const a=samples[0],b=samples.at(-1);
    const moved=regions.get(key).map(i=>Math.hypot(...[0,1,2].map(k=>b[3*i+k]-a[3*i+k])));
    assert.ok(Math.max(...moved)>.5*maxDistance(a,b),key+' missed its target region')
   }
   assert.equal(maxDistance(initial,snapshot({})),0,key+' did not reset');
   travel[key]=steps.map(rounded)
  }
  const coord=(v,indices,k)=>indices.map(i=>v[i*3+k]);
  const span=(v,indices)=>Math.max(...coord(v,indices,0))-Math.min(...coord(v,indices,0));
  const extremum=(v,indices,sign)=>Math.max(...coord(v,indices,2).map(z=>z*sign));
  const series=(key,f)=>Array.from({length:25},(_,i)=>f(snapshot({[key]:i/24})));
  const increasing=a=>a.every((v,i)=>!i||v>a[i-1]);
  const depth=series('body3',v=>extremum(v,chest,1));
  const width=series('body26',v=>span(v,hips)),rear=series('body26',v=>extremum(v,hips,-1));
  assert.ok(increasing(depth)&&increasing(width)&&increasing(rear),'backwards size response');
  assert.ok(depth[12]-depth[0]>10&&width[24]-width[0]>5&&rear[24]-rear[0]>11);
  assert.ok(span(snapshot({body9:0}),left)-span(snapshot({body9:1}),left)>2);
  const centre=(v,ids,k)=>coord(v,ids,k).reduce((sum,x)=>sum+x,0)/ids.length;
  const tips=['L','R'].map(s=>region(new RegExp('_bnip.*_'+s+'$')));
  for(const ids of tips){
   assert.ok(increasing(series('body4',v=>centre(v,ids,1))),'height');
   assert.ok(increasing(series('body6',v=>Math.abs(centre(v,ids,0)))),'spacing');
   assert.ok(increasing(series('body-3',v=>-centre(v,ids,1))),'weight')
  }
  for(const key of ['body5','body7','body10']){
   const start=snapshot({[key]:0}),end=snapshot({[key]:1});
   const delta=tips.map(ids=>[0,1,2].map(k=>centre(end,ids,k)-centre(start,ids,k)));
   assert.ok(Math.hypot(...delta[0])>.5,key+' tilt');
   assert.ok(Math.abs(delta[0][0]+delta[1][0])<.15&&Math.abs(delta[0][1]-delta[1][1])<.15,key+' symmetry')
  }
  for(const body25 of [0,1])for(const body27 of [0,1])for(const body28 of [0,1]){
   const samples=levels.map(body26=>snapshot({body25,body26,body27,body28}));
   assert.ok(increasing(samples.map(v=>span(v,hips)))&&increasing(samples.map(v=>extremum(v,hips,-1))),
    'waist / hip / thigh coupling')
  }
  for(const size of levels)for(const form of levels){
   const a=snapshot({body3:size,body9:form,body8:0}),b=snapshot({body3:size,body9:form,body8:1});
   assert.ok(extremum(b,chest,1)>extremum(a,chest,1),'sharpness direction');
   assert.deepEqual(coord(a,hips,2),coord(initial,hips,2),'unrelated region changed');
  }
  const mtoon={...doc,light:{...doc.light,style:'mtoon'}};
  assert.ok(maxDistance(snapshot({'body-4':0},mtoon),snapshot({'body-4':1},mtoon))>.1);
  // A saved custom curve opts only that control out of the new mapping.
  const custom=structuredClone(doc);
  custom.bindings.find(b=>b.key==='body9').curve[3][1]+=.001;
  snapshot({body9:.125},custom);
  assert.equal(rig.plan.drives.filter(d=>d.key==='body9').length,10);
  const hipDrives=rig.plan.drives.filter(d=>d.key==='body26');
  assert.equal(hipDrives.length,11);
  assert.deepEqual(hipDrives.filter(d=>d.target==='cf_s_siri_C').map(d=>d.kind+'/'+d.axis),['position/z']);
  assert.equal(rig.plan.drives.filter(d=>d.key==='body8'&&d.kind==='position'&&d.target.startsWith('cf_t_bust')).length,4);
  assert.ok(rig.plan.bodySprings);
  const exclusive=structuredClone(doc),middle='cf_s_bust02_L';
  exclusive.bindings.find(b=>b.key==='body3'&&b.target===middle&&b.axis==='x').curve[0][1]=.2;
  exclusive.bindings.push({slot:'base',key:'body20',target:'cf_s_bust01_L',kind:'rotation',axis:'x',low:0,center:0,high:0});
  snapshot({body3:0,body8:1,body9:0},exclusive);
  assert.ok(Math.abs(unit.names.get(middle).scale.x-.2)<1e-6,'custom radius overridden');
  assert.deepEqual(rig.plan.drives.filter(d=>d.target==='cf_s_bust01_L'&&d.kind==='rotation'&&d.axis==='x')
   .map(d=>d.key),['body20'],'custom rotation overridden');
  assert.ok(rig.plan.drives.some(d=>d.key==='body9'&&d.target==='cf_s_bust01_L'&&d.axis==='y'),'other axes disabled');
  assert.deepEqual(doc,original);
  console.log('PASS 44 fields, 220 samples, exact resets and 25-step shape sweeps (mm)',{
   chestSteps:travel.body3,formSteps:travel.body9,formRange:rounded(maxDistance(snapshot({body9:0}),snapshot({body9:1}))),
   hipWidth:rounded(width[24]-width[0]),hipDepth:rounded(rear[24]-rear[0])})
 }finally{rig.dispose()}
}
test().catch(e=>{console.error(e);process.exitCode=1});
