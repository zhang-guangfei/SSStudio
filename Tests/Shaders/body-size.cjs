const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const deps=require('../Shared/deps.cjs');
const {unzipSync}=deps('three/addons/libs/fflate.module.js');
const {Vector3}=deps('three');
const runtime=require('../../SSS/DefaultData/Character/0000/runtime.json');
const shader=require('../../SSS/abdata/source/manifests/svs-shaders-0000.json');
const base=path.resolve(__dirname,'../../SSS/abdata');

async function run(){
 const {createPortraitInputs}=await import('../../SSS/Shaders/SVS/Portrait/portrait-inputs.mjs');
 const {sources}=await import('../../SSS/Shaders/SVS/Vendor/svs.mjs');
 const {solveParameters}=await import('../../SSS/Core/Engine/Parameters/parameters.mjs');
 const bytes=fs.readFileSync(path.join(base,'bundles',runtime.sha256+'.sss.zip'));
 const zip=unzipSync(bytes,{filter:f=>f.name==='assembly.json'});
 const doc=JSON.parse(new TextDecoder().decode(zip['assembly.json']));
 const {portrait}=JSON.parse(fs.readFileSync(path.join(base,'material/shaders',shader.sha256+'.json'),'utf8'));
 const key='body-4',original=doc.values[key],slot=portrait.controls.stages.bf.slots._Nip_size;
 assert.equal(slot.at,'cb4[26].x');
 const fragment=sources.body.fragment;
 assert.ok(fragment.includes('float offset=.04+.27*mat[26].x;'));
 assert.ok(fragment.includes('vec2 address=mix(second,second*(1.-2.*offset)+offset,enabled);'));
 assert.ok(fragment.includes('texture(localA,address)'));
 assert.equal(original,portrait.skin.body.areolaSize);
 assert.notEqual(original,slot.static);
 // Exercise the actual card adapter and its cache without a GPU or texture decoding.
 const rows=portrait.frame.rows.filter(r=>['face','body'].includes(r.kind)).map(r=>({...r,textures:[]}));
 const inputs=await createPortraitInputs({isWebGLRenderer:true},{
  ...portrait,images:{},inputs:{body:[],face:[]},frame:{...portrait.frame,rows}
 });
 const dir=new Vector3(...portrait.frame.environment.mainDir);
 const update=(d,assembly)=>{
  inputs.update(d,dir,inputs.frame.rows,assembly);
  const [body,face]=['body','face'].map(k=>inputs.frame.rows.find(r=>r.kind===k).mat.slice());
  const size=body[104];
  body[104]=slot.static;
  return {size,other:{body,face,create:structuredClone(inputs.frame.create)}}
 };
 const basePart=doc.parts.find(p=>p.slot==='base');
 const rig={base:{asset:basePart.asset,jointIndex:new Set(doc.bindings.map(b=>b.target))}};
 const scales=d=>solveParameters(d,rig).drives.filter(b=>b.key===key&&b.kind==='scale');
 try{
  const initial=update(doc);
  assert.equal(initial.size,slot.static);
  const plan=solveParameters(doc,rig);
  assert.ok(plan.materialSize&&plan.linked.includes(key));
  assert.deepEqual(scales(doc),[],'SVS must not also scale the joints');
  const samples=[0,.25,.5,.75,1].map(value=>{
   doc.values[key]=value;
   const {size,other}=update(doc);
   assert.deepEqual(other,initial.other,'size changed an unrelated constant');
   return size
  });
  assert.equal(samples[0],0);assert.equal(samples.at(-1),1);
  // At a fixed, fully enabled UV1 radius, the sample moves toward the centre.
  const radii=samples.map(x=>.25*(1-2*(.04+.27*x)));
  assert.ok(radii.every((r,i)=>r>0&&(!i||r<radii[i-1])));
  for(const [v,expected] of [[-1,0],[2,1]]){
   doc.values[key]=v;assert.equal(update(doc).size,expected);assert.equal(doc.values[key],v)
  }
  doc.values[key]=1;
  const fallback={...doc,light:{...doc.light,style:'mtoon'}};
  assert.equal(update(fallback).size,slot.static);
  assert.equal(scales(fallback).length,4);
  assert.equal(update(doc).size,1);
  const foreign={...doc,library:{id:'other'}};
  assert.equal(update(foreign).size,slot.static);
  assert.equal(scales(foreign).length,4);
  const custom=structuredClone(doc);
  custom.bindings.find(b=>b.key===key).curve[0][1]+=.01;
  assert.equal(update(custom).size,slot.static);
  assert.equal(scales(custom).length,4);
  assert.equal(update(doc).size,1);
  const top=doc.parts.find(p=>p.slot==='top');
  const cover={id:doc.sv.slots.top.id,asset:top.asset,values:{[key]:.25}};
  const dressed={...doc,sv:{...doc.sv,bodyCovers:{top:cover}}};
  assert.equal(update(dressed).size,samples[1]);
  assert.equal(update({...dressed,bodyCoverPreview:false}).size,1);
  assert.equal(update(dressed,{plan,bodyValues:{[key]:.25}}).size,samples[1]);
  assert.equal(dressed.values[key],1);
  doc.values[key]=original;
  assert.deepEqual(update(doc),initial,'reset changed the reference material');
  console.log('PASS SVS body-4 material size, isolation and reset',samples)
 }finally{inputs.dispose()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
