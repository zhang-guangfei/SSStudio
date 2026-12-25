const deps=require('../Shared/deps.cjs');
// Exercise the actual uploaded skins and offline recipe without a renderer.
// Run with node ../Tests/Parameters/body-retarget.cjs from SSS.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {createHash}=require('node:crypto');
const {Vector3,Ray}=deps('three');
const {unzipSync}=deps('three/addons/libs/fflate.module.js');
const {piece,empty,checked}=require('../../SSS/Core/Shared/document.mjs');
const {Assembly}=require('../../SSS/Core/Engine/Assembly/assembly.mjs');
const {preflight}=require('../../SSS/Core/IO/Models/models.mjs');
const lib=path.resolve(__dirname,'../../SSS/abdata');
const read=file=>fs.readFileSync(path.join(lib,file));
const manifest=name=>JSON.parse(read('source/manifests/'+name+'-0000.json'));
const digest=b=>createHash('sha256').update(b).digest('hex');
const entries=unzipSync(read('source/models/0000/edited/samples.zip'));
const parts=new Map([['base',{g:preflight(entries['body.glb']),verified:manifest('rig').parts.body}]]);
const preset=require('../../SSS/Core/IO/Cards/Codec/codec.js').default.parse(new Uint8Array(
 read('source/configurations/0000/ill_Default_Female__33947696230833374.bytes')));
const shapeValues=Object.fromEntries([...preset.shapes].map(([key,item])=>[key,item.v]));
const {bindings,report}=require('../../SSS/Tools/Builtin/body-bindings.cjs')({lib,entries,parts,shapeValues});
const clothes=manifest('wardrobe').parts.filter(p=>p.mode==='skin').map(p=>({
 slot:p.slot,asset:p.glb,bytes:read('standard/meshes/'+p.glb),default:p.default,
 mask:p.textures.bodyMask&&read('standard/textures/'+p.textures.bodyMask.id)
}));
const body=require('../../SSS/Tools/Builtin/coverage.cjs')({body:entries['body.glb'],clothes});
const base=digest(body)+'.glb',files=new Map([[base,body]]);
for(const c of clothes){
 assert.equal(digest(c.bytes)+'.glb',c.asset);files.set(c.asset,c.bytes)
}
const pose=['L','R'].map((side,i)=>({key:'body.pose',slot:'base',target:'cf_j_arm00_'+side,
 axis:'z',kind:'rotation',curve:[[0,0],[1,i?65:-65]]}));
const doc=checked({...empty(),parts:[piece('base',base),...clothes.filter(c=>c.default)
 .map(c=>({...piece(c.slot,c.asset),mode:'skin'}))],bindings:[...bindings,...pose],values:{...shapeValues,'body.pose':1}});
const assembly=new Assembly({check(){},file:id=>new File([files.get(id)],id)});
const mesh=slot=>assembly.units.get(slot).meshes[0];

function snapshot(slot){
 const m=mesh(slot),index=m.geometry.index;
 const vertices=Array.from({length:m.geometry.attributes.position.count},(_,i)=>
  m.getVertexPosition(i,new Vector3()).applyMatrix4(m.matrixWorld));
 assert.ok(vertices.every(v=>Number.isFinite(v.lengthSq())),slot+' nonfinite vertices');
 const triangles=[];
 for(let i=0;i<index.count;i+=3)triangles.push([
  vertices[index.getX(i)],vertices[index.getX(i+1)],vertices[index.getX(i+2)]
 ]);
 return {vertices,triangles}
}

// Broad phase on an ~18 mm spatial grid, then a bidirectional finite
// edge/triangle test. Do not conflate an inward folded hem with an outer
// surface crossing. This checks tested meshes, not self-collision, all
// possible parameter combinations, or every possible camera angle.
function contacts(a,b){
 const grid=new Map(),ray=new Ray(),temp=new Vector3(),hit=new Vector3(),na=new Vector3(),nb=new Vector3();
 function cells([a,b,c],visit){
  const x0=Math.floor(Math.min(a.x,b.x,c.x)*55),x1=Math.floor(Math.max(a.x,b.x,c.x)*55);
  const y0=Math.floor(Math.min(a.y,b.y,c.y)*55),y1=Math.floor(Math.max(a.y,b.y,c.y)*55);
  const z0=Math.floor(Math.min(a.z,b.z,c.z)*55),z1=Math.floor(Math.max(a.z,b.z,c.z)*55);
  for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++)for(let z=z0;z<=z1;z++)
   if(visit((x*1024+y)*1024+z))return
 }
 function edge(a,b,p,q,r){
  ray.origin.copy(a);ray.direction.subVectors(b,a);
  if(!ray.intersectTriangle(p,q,r,false,hit))return false;
  const t=temp.subVectors(hit,a).dot(ray.direction)/ray.direction.lengthSq();
  return t>1e-7&&t<1-1e-7
 }
 function crossing([a,b,c],[p,q,r]){
  return edge(a,b,p,q,r)||edge(b,c,p,q,r)||edge(c,a,p,q,r)||
   edge(p,q,a,b,c)||edge(q,r,a,b,c)||edge(r,p,a,b,c)
 }
 const normal=(v,[a,b,c])=>v.subVectors(b,a).cross(temp.subVectors(c,a)).normalize();
 const seen=new Int32Array(b.triangles.length).fill(-1);
 b.triangles.forEach((tri,i)=>cells(tri,key=>{
  if(!grid.has(key))grid.set(key,[]);
  grid.get(key).push(i)
 }));
 let total=0,aligned=0;
 a.triangles.forEach((tri,i)=>{
  let contact=false;
  cells(tri,key=>{
   for(const j of grid.get(key)||[]){
    if(seen[j]===i)continue;
    seen[j]=i;
    const other=b.triangles[j];
    if(!crossing(tri,other))continue;
    contact=true;
    if(normal(na,tri).dot(normal(nb,other))>.15){aligned++;return true}
   }
  });
  if(contact)total++
 });
 return {total,aligned}
}

async function test(){
 await assembly.sync(doc);
 const keys=Object.keys(shapeValues).filter(k=>k.startsWith('body'));
 assert.equal(keys.length,44);
 assert.equal(report.retargeted,40);
 assert.equal(report.staticProxies.length,4);
 const initial={...doc.values},geometry=mesh('base').geometry;
 const dressed=geometry.index.array.slice(),removed=assembly.covered;
 const original=preflight(entries['body.glb']);
 const rawCount=original.accessors[original.meshes[0].primitives[0].indices].count;
 assert.ok(removed>0&&dressed.length+removed*3===rawCount);
 const baseline=snapshot('base').vertices;
 assert.equal(baseline.length,10597);
 const shoes=mesh('shoes').geometry.attributes.position.array.slice();
 for(const p of doc.parts)if(p.slot!=='base')p.visible=false;
 assembly.apply(doc);
 assert.equal(assembly.covered,0);
 assert.equal(geometry.index.count,rawCount);
 assert.notDeepEqual(mesh('shoes').geometry.attributes.position.array,shoes);
 for(const p of doc.parts)p.visible=true;
 assembly.apply(doc);
 assert.deepEqual(geometry.index.array,dressed);
 assert.deepEqual(mesh('shoes').geometry.attributes.position.array,shoes);

 let samples=0,maxTurnback=0,minTravel=Infinity,maxReset=0;
 function check(label){
  assembly.apply(doc);samples++;
  assert.deepEqual(assembly.warnings,[]);
  assert.equal(assembly.covered,removed);
  const body=snapshot('base'),top=snapshot('top'),bottom=snapshot('bottom'),socks=snapshot('socks'),shoes=snapshot('shoes');
  const shirt=contacts(body,top);
  maxTurnback=Math.max(maxTurnback,shirt.total);
  assert.equal(shirt.aligned,0,label+' outer top');
  for(const [a,b,name] of [[body,bottom,'pants'],[body,socks,'socks'],[socks,shoes,'shoes'],
   [socks,bottom,'cuff'],[top,bottom,'waist']]){
   assert.equal(contacts(a,b).total,0,label+' '+name)
  }
  return body.vertices
 }
 check('preset');
 const distance=(a,b)=>a.reduce((max,v,i)=>Math.max(max,v.distanceTo(b[i])),0);
 for(const key of keys){
  doc.values[key]=0;const low=check(key+'=0');
  doc.values[key]=1;const high=check(key+'=1');
  const travel=distance(low,high);
  assert.ok(travel>1e-5,key+' failed to deform');
  minTravel=Math.min(minTravel,travel);
  doc.values[key]=initial[key];assembly.apply(doc);
  maxReset=Math.max(maxReset,distance(baseline,snapshot('base').vertices))
 }
 let seed=37;
 const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 for(let i=0;i<34;i++){
  for(const key of keys)doc.values[key]=i<2?i:i<18?random():Math.round(random());
  check('combination '+i)
 }
 if(process.argv.includes('--stress')){
  for(let i=0;i<180;i++){
   doc.values['body.pose']=[0,.25,.5,.75,1][i%5];
   for(const key of keys)doc.values[key]=i<90?random():Math.round(random());
   check('arm and body '+i)
  }
 }
 doc.values=initial;assembly.apply(doc);
 maxReset=Math.max(maxReset,distance(baseline,snapshot('base').vertices));
 assert.equal(maxReset,0);
 assert.deepEqual(geometry.index.array,dressed);
 console.log(JSON.stringify({parameters:keys.length,samples,removed,minTravelMm:minTravel*1000,
  maxResetMm:maxReset*1000,maxInwardOrTransverseContacts:maxTurnback,alignedIntersections:0}))
}
test().finally(()=>assembly.dispose()).catch(e=>{console.error(e);process.exitCode=1});
