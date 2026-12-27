const deps=require('../Shared/deps.cjs');
// Geometry regression for the three built-in coordinates and the legacy suit.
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
const {bindings}=require('../../SSS/Tools/Builtin/body-bindings.cjs')({lib,entries,parts,shapeValues});
const clothes=manifest('wardrobe').parts.filter(p=>p.mode==='skin').map(p=>({
 selection:p.selection,slot:p.slot,asset:p.glb,bytes:read('standard/meshes/'+p.glb),default:p.default,
 mask:p.textures.bodyMask&&read('standard/textures/'+p.textures.bodyMask.id)
}));
// --calibrated uses the registered 0000 skin and the bindings actually
// shipped in its bundle. The historical fixture remains available without
// this switch, so it can still test the offline conversion in isolation.
function registeredBody(){
 const {sha256}=require('../../SSS/DefaultData/Character/0000/runtime.json');
 const bytes=read('bundles/'+sha256+'.sss.zip');
 assert.equal(digest(bytes),sha256);
 const pack=unzipSync(bytes),source=JSON.parse(Buffer.from(pack['assembly.json']));
 const base=source.parts.find(p=>p.slot==='base'),body=pack['models/'+base.asset];
 assert.equal(digest(body)+'.glb',base.asset);
 assert.equal(source.library.id,'samples-0000');
 return {body,base,source}
}
const calibrated=process.argv.includes('--calibrated')?registeredBody():null;
const body=calibrated?.body??require('../../SSS/Tools/Builtin/coverage.cjs')({body:entries['body.glb'],clothes});
const base=digest(body)+'.glb',files=new Map([[base,body]]);
for(const c of clothes){
 assert.equal(digest(c.bytes)+'.glb',c.asset);files.set(c.asset,c.bytes)
}
const pose=['L','R'].map((side,i)=>({key:'body.pose',slot:'base',target:'cf_j_arm00_'+side,
 axis:'z',kind:'rotation',curve:[[0,0],[1,i?65:-65]]}));
const basePart=()=>calibrated?{...piece('base',base),prefab:calibrated.base.prefab,
 position:[...calibrated.base.position]}:piece('base',base);
const initial=calibrated?.source.values??{...shapeValues,'body.pose':1};
const doc=checked({...empty(),parts:[basePart(),...clothes.filter(c=>c.default)
 .map(c=>({...piece(c.slot,c.asset),mode:'skin'}))],values:{...initial},
 ...(calibrated?{library:calibrated.source.library,bindings:calibrated.source.bindings.filter(r=>r.slot==='base')}:
  {bindings:[...bindings,...pose]})});
const assembly=new Assembly({check(){},file:id=>new File([files.get(id)],id)});
const {svsPoses}=require('../../SSS/Core/Engine/Motion/svs-poses.mjs');
const {motions,posePresets}=require('../../SSS/Core/Engine/Motion/motion-data.mjs');
const {withBodyGeometry}=require('../../SSS/Core/Engine/Parameters/coverage.mjs');
const outfits={
 casual:{top:3,bottom:12,socks:4,shoes:5},
 knit:{top:6,bottom:17,socks:5,shoes:7},
 uniform:{top:24,bottom:9,socks:11,shoes:2},
 swim:{innerTop:3,innerBottom:2,shoes:26}
};
const catalog=process.argv.includes('--catalog');
if(catalog){
 Object.assign(outfits,{
  vest:{top:34,bottom:9,socks:11,shoes:2},
  sport:{top:46,bottom:29,socks:4,shoes:5},
  blouse:{top:19,bottom:18,socks:4,shoes:2},
  security:{top:52,bottom:33,socks:11,shoes:2},
  gloves:{top:6,bottom:17,gloves:1,socks:5,shoes:7},
  legwear:{top:34,legwear:1,shoes:2},
  layers:{innerTop:7,innerBottom:4,socks:5,shoes:7}
 });
 if(clothes.some(p=>p.slot==='top'&&p.selection===47))Object.assign(outfits,{
  sportSlim:{top:47,bottom:30,socks:6,shoes:1},
  hoodie:{top:18,bottom:4,socks:2,shoes:6}
 });
 // Cover every new registration at least once, without attempting the
 // Cartesian product of arbitrary layers and mutually exclusive parts.
 const unused={};
 for(const {slot,selection} of clothes)if(!Object.values(outfits).some(look=>look[slot]===selection))
  (unused[slot]??=[]).push(selection);
 for(let i=0;i<Math.max(0,...Object.values(unused).map(a=>a.length));i++){
  const chosen=Object.fromEntries(Object.entries(unused).filter(([,v])=>i<v.length).map(([k,v])=>[k,v[i]]));
  const set={...outfits.casual,...chosen};
  if(chosen.innerTop)delete set.top;
  if(chosen.innerBottom||chosen.legwear)delete set.bottom;
  if(chosen.legwear)delete set.socks;
  outfits['additional'+(i+1)]=set
 }
 for(const c of clothes)assert.ok(Object.values(outfits).some(o=>o[c.slot]===c.selection),'uncovered item '+c.asset)
}
const shapes={
 default:{},
 slim:{body0:.42,body3:.35,body14:.35,body16:.35,body18:.3,body22:.32,body28:.38,body35:.36},
 tall:{body0:.75,body3:.62,body14:.68,body16:.64,body18:.56,body22:.6,body28:.64,body35:.62}
};
if(catalog){
 const extremes=Object.keys(shapeValues).filter(k=>/^body-?\d+$/.test(k));
 for(const v of [0,1])shapes['extreme'+v]=Object.fromEntries(extremes.map(k=>[k,v]))
}
function snapshot(slot){
 const triangles=[],source=[];
 for(const m of assembly.units.get(slot).meshes){
  if(!m.visible)continue;
  const index=m.geometry.index,positions=m.geometry.attributes.position;
  const vertices=Array.from({length:positions.count},(_,i)=>m.getVertexPosition(i,new Vector3()).applyMatrix4(m.matrixWorld));
  assert.ok(vertices.every(v=>Number.isFinite(v.lengthSq())),slot+' nonfinite vertices');
  for(let i=0;i<index.count;i+=3){
   triangles.push([vertices[index.getX(i)],vertices[index.getX(i+1)],vertices[index.getX(i+2)]]);
   source.push([positions,index.getX(i)])
  }
 }
 return {triangles,source}
}

// Broad phase on an ~18 mm spatial grid, then a bidirectional finite
// edge/triangle test. Do not conflate an inward folded hem with an outer
// surface crossing. This checks tested meshes, not self-collision, all
// possible parameter combinations, or every possible camera angle.
const alignedDot=.15;
function contacts(a,b,debug,onAligned){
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
    if(normal(na,tri).dot(normal(nb,other))>alignedDot){
     aligned++;
     onAligned?.(i,j);
     return true
    }
   }
  });
  if(contact){total++;if(debug)debug(i,tri)}
 });
 return {total,aligned}
}


// Distinguish an arm touching a jacket from a hand touching the torso.
// Select disjoint sections of the full mesh in bind space, then test them
// after skinning. Count all orientations for these body self-contacts.
function selfContacts(){
 const body=withBodyGeometry(assembly.units,()=>snapshot('base'));
 const region=predicate=>({triangles:body.triangles.filter((_,i)=>{
  const [p,k]=body.source[i],x=p.getX(k);
  return predicate(Math.abs(x),p.getY(k),Math.sign(x))
 })});
 const arm=region((x,y)=>x>.365&&y>1.18);
 const torso=region((x,y)=>x<.139&&y>.90&&y<1.4);
 const upper=region((x,y)=>x>.17&&x<.295&&y>1.20);
 const leg=side=>region((x,y,s)=>s===side&&y<.70);
 return {armTorso:contacts(arm,torso).total,armUpper:contacts(arm,upper).total,lowerLegs:contacts(leg(-1),leg(1)).total}
}

// Use the same bind-space vertex as --details. A touched hand can lie at
// waist height in the posed mesh and must not be classified as the waist.
const limits={legY:.75,hipY:1.10,upperArmX:.17,forearmX:.365,handX:.57};
function regionOf([p,i]){
 const x=Math.abs(p.getX(i)),y=p.getY(i);
 if(y<limits.legY)return 'leg';
 if(y<limits.hipY)return 'hip';
 if(x>limits.handX)return 'hand';
 if(x>limits.forearmX)return 'forearm';
 if(x>limits.upperArmX)return 'upperArm';
 return 'torso'
}
const quick=process.argv.includes('--quick'),details=process.argv.includes('--details');
const self=process.argv.includes('--self-contact'),regions=process.argv.includes('--regions');
const additions=process.argv.includes('--added-clips');
const dense=additions||process.argv.includes('--cycles'),raw=process.argv.includes('--no-clearance');
const addedClips=new Set(svsPoses.filter(({sourceId})=>sourceId===2||
 (sourceId>=6&&sourceId<=12)||sourceId===14).map(c=>c.id));
const phases=additions?[0,.2,.4,.5,.6,.8]:dense?[0,.2,.4,.6,.8]:[.5];
const clips=additions?svsPoses.filter(c=>addedClips.has(c.id)):svsPoses;
if(additions)assert.equal(clips.length,9);
const trace=regions?console.error:console.log;
async function run(){
 const out={};
 if(catalog)out.catalog={parts:clothes.length,shapes,poses:posePresets.map(c=>c.id),motions:motions.map(c=>c.id),clips:svsPoses.map(c=>c.id)};
 if(regions)out.regionAudit={
  scope:'一次取样为一个搭配、体型、动作和时刻。原片段取样位置见 phases。接触数不表示穿透深度或可见破洞数。',
  units:'time 为秒，静置位置以米为单位。搭配 knit 指当前职业装，uniform 为旧西装。',
  intersection:'蒙皮后的可见网格双向边与面相交。total 按配对左侧三角形去重，aligned 仅计至少一次两面单位法线点积大于阈值的左侧三角形。',
  alignedDot,limits,phases,clearance:!raw,
  byRegion:'仅统计 aligned。每个左侧三角形取首次符合条件的右侧三角形。两侧各用蒙皮前首顶点按 y 从低到高分 leg、hip、上身，上身按 |x| 从内到外分 torso、upperArm、forearm、hand。服装使用同一近似分区。',
  bodySelf:'只对原片段单独测完整身体，不限法向。armTorso 为远端手臂与躯干，armUpper 为远端手臂与上臂，lowerLegs 为左右小腿。区域边界有留白，不能据此认定某次衣物接触的原因。'
 };
 for(const [name,spec] of Object.entries(outfits)){
  if(additions&&!['casual','knit','swim'].includes(name))continue;
  if(process.env.SSS_LOOK&&!process.env.SSS_LOOK.split(',').includes(name))continue;
  doc.parts=[basePart(),...Object.entries(spec).map(([slot,n])=>{
   const c=clothes.find(item=>item.slot===slot&&item.selection===n);assert.ok(c,slot+' '+n);
   return {...piece(slot,c.asset),mode:'skin'}
  })];
  doc.motion={};doc.pose={};delete doc.clip;
  await assembly.sync(doc);
  const bodyGeometry=assembly.units.get('base').meshes[0].geometry;
  const originalIndex=bodyGeometry.index;
  const attrs=()=>[...assembly.units.values()].flatMap(u=>u.meshes.map(m=>m.geometry.attributes.position.array));
  const rest=attrs().map(a=>a.slice());
  assert.throws(()=>withBodyGeometry(assembly.units,()=>{
   assert.equal(bodyGeometry.index.count,19382*3);
   for(const slot of Object.keys(spec))assert.equal(assembly.units.get(slot).node.visible,false);
   throw Error('draw interrupted')
  }),/draw interrupted/);
  assert.equal(bodyGeometry.index,originalIndex);
  for(const slot of Object.keys(spec))assert.equal(assembly.units.get(slot).node.visible,true);
  for(const p of doc.parts)if(p.slot!=='base')p.visible=false;
  assembly.apply(doc);
  assert.equal(bodyGeometry.index.count,19382*3);
  if(!catalog)assert.ok(attrs().some((a,i)=>a.some((x,j)=>x!==rest[i][j])),'garment fitting inactive');
  for(const p of doc.parts)p.visible=true;
  assembly.apply(doc);assert.deepEqual(attrs(),rest);
  const target=out[name]={samples:0,alignedSamples:0,nativeSamples:0,pairs:{}};
  if(regions)target.regions=[];
  const pairs=Object.keys(spec).map(key=>['base',key]);
  if(catalog)target.selection=spec;
  if(spec.socks&&spec.shoes)pairs.push(['socks','shoes']);
  if(spec.top&&spec.bottom)pairs.push(['top','bottom']);
  if(spec.legwear&&spec.shoes)pairs.push(['legwear','shoes']);
  if(spec.gloves&&spec.top)pairs.push(['top','gloves']);
  const otherFrames=additions?[]:[
   ...posePresets.map(({id,pose})=>({label:id,pose})),
   ...motions.map(({id,duration})=>({label:id,motion:{id},time:duration*(id==='look'?.25:.5)}))
  ];
  const frames=otherFrames.concat(clips.flatMap(({id,duration})=>
   phases.map(t=>({label:id,svs:id,time:duration*t}))));
  for(const [shape,values] of Object.entries(shapes)){
   if(quick&&shape!=='default')continue;
   doc.values={...initial,...values};
   for(const {label,pose,motion,svs,time=0} of frames){
    doc.pose=pose??{};doc.motion=motion??(raw?{clearance:false}:{});
    if(svs)doc.clip=svs;else delete doc.clip;
    assembly.apply(doc);
    assert.deepEqual(assembly.warnings,[]);
    if(calibrated)assert.ok(assembly.bodyValues,'calibrated body rules and springs inactive');
    assembly.sample(time);
    if(svs&&shape==='default'&&time>0){
     // Cross-check exact seeking after touching an unrelated sample.
     const state=()=>['L','R'].flatMap(s=>assembly.units.get('base').names.get('cf_j_hand_'+s).matrixWorld.toArray());
     const first=state();
     assembly.sample(0);
     assembly.sample(time);
     assert.deepEqual(state(),first,'non-deterministic arm clearance')
    }
    const bodySelf=svs&&(regions||self&&name==='casual')?selfContacts():undefined;
    if(self&&svs&&name==='casual')trace(shape,label,JSON.stringify(bodySelf));
    const row=regions?{shape,clip:label,time,bodySelf,pairs:{}}:null;
    if(row)target.regions.push(row);
    target.samples++;if(svs)target.nativeSamples++;
    let anyAligned=false;
    const snapshotMap=Object.fromEntries(doc.parts.map(p=>[p.slot,snapshot(p.slot)]));
    for(const [a,b] of pairs){
     const key=a+'/'+b;
     const rec=target.pairs[key]??={frames:0,alignedFrames:0,max:0,maxAligned:0,worst:''};
     let xs=[],ys=[],zs=[];
     const byRegion={};
     const {total,aligned}=contacts(snapshotMap[a],snapshotMap[b],details?i=>{
      const [pos,id]=snapshotMap[a].source[i];
      xs.push(Math.abs(pos.getX(id)));ys.push(pos.getY(id));zs.push(pos.getZ(id))
     }:null,regions?(i,j)=>{
      const region=regionOf(snapshotMap[a].source[i])+'/'+regionOf(snapshotMap[b].source[j]);
      byRegion[region]=(byRegion[region]??0)+1
     }:null);
     if(row){
      assert.equal(Object.values(byRegion).reduce((sum,n)=>sum+n,0),aligned);
      row.pairs[key]={total,aligned,byRegion}
     }
     // Enforce no same-facing crossings on the standard editor poses and
     // motion samples. Imported clips include self-contact, e.g. crossed arms.
     const added=addedClips.has(svs)&&(!dense||name!=='uniform');
     const fittedPair=key==='base/bottom'||key==='base/shoes'||key==='socks/shoes';
     if(!catalog&&(!svs||!raw&&(added||!dense&&fittedPair)))
      assert.equal(aligned,0,[name,shape,label,key].join(' '));
     if(aligned)anyAligned=true;
     if(total){
      rec.frames++;if(aligned)rec.alignedFrames++;
      if(total>rec.max){rec.max=total;rec.worst=shape+'/'+label}
      rec.maxAligned=Math.max(rec.maxAligned,aligned);
      if(details)trace(name,shape,label,key,total,aligned,[xs,ys,zs].map(v=>Math.round(1000*Math.min(...v))+'..'+Math.round(1000*Math.max(...v))).join(' '))
     }
    }
    if(anyAligned)target.alignedSamples++;
   }
   // The downward response peaks before mid-loop. Check the fitted band
   // separately, including the fastest supported playback.
   if(name==='swim'&&shape==='tall'&&!raw){
    doc.clip='action_f_00_22';doc.pose={};
    for(const speed of [.5,1,2]){
     doc.motion={speed};assembly.apply(doc);
     assembly.sample(assembly.motionLayer.period*.2);
     assert.equal(contacts(snapshot('base'),snapshot('innerTop')).aligned,0,'swim jump at '+speed+'x')
    }
   }
  }
  delete doc.clip;doc.motion={};doc.pose={};
  assembly.apply(doc);
  assert.deepEqual(attrs(),rest,'a pose must not permanently modify garment geometry');
  assert.equal(target.samples,frames.length*(quick?1:Object.keys(shapes).length));
  assert.equal(target.nativeSamples,clips.length*phases.length*(quick?1:Object.keys(shapes).length));
  assert.ok(target.nativeSamples>0&&(additions||target.samples>target.nativeSamples));
  if(regions){
   assert.equal(target.regions.length,target.samples);
   assert.equal(target.regions.filter(r=>Object.values(r.pairs).some(p=>p.aligned)).length,target.alignedSamples)
  }
 }
 console.log(JSON.stringify(out))
}
run().finally(()=>assembly.dispose()).catch(e=>{console.error(e);process.exitCode=1});
