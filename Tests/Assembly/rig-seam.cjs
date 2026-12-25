const deps=require('../Shared/deps.cjs');
// Exercise the built 0000 bundle in memory, including morphs and skinning.
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const {build}=deps('esbuild'),{chromium}=deps('playwright');

async function measure(){
 const {doc,pending}=await readRuntime(new Uint8Array(await (await fetch('/0000.zip')).arrayBuffer()));
 const rig=new Assembly({check(){},file:id=>pending.get(id).file});
 const check=(v,msg)=>{if(!v)throw Error(msg)};
 const world=(mesh,i)=>mesh.getVertexPosition(i,new Vector3()).applyMatrix4(mesh.matrixWorld);
 // Weld coincident UV splits in bind space, then keep singly incident edges.
 function rim(mesh,name){
  const {index,attributes:{position,skinIndex,skinWeight}}=mesh.geometry;
  const joint=mesh.skeleton.bones.findIndex(b=>b.name===name);
  const weld=new Map(),edges=new Map();
  const ids=Array.from({length:position.count},(_,i)=>{
   const key=[0,1,2].map(k=>Math.round(position.getComponent(i,k)*1e6)).join(',');
   if(!weld.has(key))weld.set(key,i);
   return weld.get(key)
  });
  for(let i=0;i<index.count;i+=3)for(let k=0;k<3;k++){
   const a=ids[index.getX(i+k)],b=ids[index.getX(i+(k+1)%3)];
   const key=Math.min(a,b)*position.count+Math.max(a,b);
   if(a!==b)edges.set(key,edges.has(key)?null:[a,b])
  }
  const rim=[...new Set([...edges.values()].filter(Boolean).flat())].filter(i=>
   [0,1,2,3].some(k=>skinIndex.getComponent(i,k)===joint&&skinWeight.getComponent(i,k)>.99999));
  check(rim.length===24,name+' rim: '+rim.length);
  return rim
 }
 try{
  // Isolate rigid socket inheritance before measuring intentional strand
  // motion separately. Contact correction also runs on an idle character.
  doc.motion={...doc.motion,physics:false};
  await rig.sync(doc);
  const base=rig.units.get('base'),body=base.meshes[0],face=rig.units.get('head').meshes[0],top=rig.units.get('top').meshes;
  check(doc.expression?.id==='smile'&&doc.expression.weight>0&&doc.values['body.pose']===1&&
   rig.expressionRestore.length&&face.morphTargetInfluences.some(v=>v>0),'Unexpected preset');
  for(const [side,sign] of [['L',-1],['R',1]]){
   const arm=base.names.get('cf_j_arm00_'+side);
   check(Math.abs(arm.rotation.z-sign*65*Math.PI/180)<.001,'Arm pose '+side)
  }
  check(top.length===1&&top.every(m=>m.skeleton.bones.every(b=>base.bones.includes(b))),'Unshared top rig');
  const a=rim(body,'cf_s_headlink'),b=rim(face,'cf_s_Faceneck');
  // Freeze a one-to-one pairing before deforming either side.
  const pairs=a.map(i=>{
   const p=world(body,i),d=j=>p.distanceToSquared(world(face,j));
   return [i,b.reduce((x,y)=>d(x)<d(y)?x:y)]
  });
  check(new Set(pairs.map(p=>p[1])).size===24,'Ambiguous neck match');
  const keys=[...[0,1,2,14,15,24,25,31,36,38,39].map(n=>'body'+n),
   ...[4,14,15,44,24,25,26,27,28,29].map(n=>'face'+n)];
  const link=base.names.get('cf_s_headlink');
  check(link&&rig.units.get('head').node.parent===link,'Head socket');
  const hair=['front','back'].flatMap(slot=>{
   const u=rig.units.get(slot);
   check(u?.node.parent===link&&[1,2].includes(u.meshes.length),slot+' socket or mesh count');
   for(const m of u.meshes){
    const {position,skinIndex,skinWeight}=m.geometry.attributes;
    check(m.isSkinnedMesh&&m.skeleton.bones.length&&position.count>0&&
     skinIndex?.count===position.count&&skinWeight?.count===position.count,slot+' skin');
    for(let i=0;i<position.count;i++){
     let sum=0;
     for(let k=0;k<4;k++){
      const w=skinWeight.getComponent(i,k);
      check(w>=0&&(!w||m.skeleton.bones[skinIndex.getComponent(i,k)]),slot+' invalid influence');
      sum+=w
     }
     check(Math.abs(sum-1)<.001,slot+' invalid weight sum')
    }
   }
   return u.meshes
  });
  const initial={...doc.values};
  const snapshot=m=>Array.from({length:m.geometry.attributes.position.count},(_,i)=>world(m,i));
  const rest=new Map([body,face,...top,...hair].map(m=>[m,snapshot(m)]));
  const moved=m=>rest.get(m).some((p,i)=>world(m,i).distanceTo(p)>1e-6);
  const inverseRest=link.matrixWorld.clone().invert();
  let maxFollow=0,maxReset=0;
  function checkHair(reset){
   // Transform each skinned rest point through socket space. On reset use
   // the original world points so a drifting socket cannot hide a bad reset.
   const delta=link.matrixWorld.clone().multiply(inverseRest);
   for(const m of [face,...hair]){
    if(!reset)check(moved(m),m.name+' did not follow head');
    rest.get(m).forEach((p,i)=>{
     const v=world(m,i);
     if(reset)maxReset=Math.max(maxReset,v.distanceTo(p));
     else maxFollow=Math.max(maxFollow,v.distanceTo(p.clone().applyMatrix4(delta)))
    })
   }
  }
  // Source rounding leaves ~0.030 mm between rims. A 0.05 mm ceiling allows
  // the preview scale range while catching a displaced socket or a loose neck.
  let maxGap=0,samples=0,topFollows=true;
  const inactive=new Set();
  for(const active of [keys,...keys.map(k=>[k])])for(const value of [0,.5,1]){
   for(const k of keys)doc.values[k]=active.includes(k)?value:initial[k];
   rig.apply(doc);samples++;
   check(!rig.warnings.length,rig.warnings.join(', '));
   for(const [i,j] of pairs)maxGap=Math.max(maxGap,world(body,i).distanceTo(world(face,j)));
   if(active.length===1&&['body0','body1'].includes(active[0]))checkHair(value===initial[active[0]]);
   if(active.length===1&&Math.abs(value-initial[active[0]])>.01){
    const k=active[0];
    if(!moved(k.startsWith('body')?body:face))inactive.add(k);
    if(['body0','body14'].includes(k)&&!top.every(moved))topFollows=false
    if(value===1&&['body0','body1'].includes(k)){
     doc.values[k]=initial[k];rig.apply(doc);checkHair(true)
    }
   }
  }
  Object.assign(doc.values,initial);
  doc.motion.physics=true;rig.apply(doc);
  const dynamicRest=new Map(hair.map(m=>[m,snapshot(m)]));
  const local=new Map(['front','back'].map(slot=>[slot,rig.units.get(slot).node.matrix.clone()]));
  let maxStrandTravel=0,maxDynamicReset=0;
  for(const k of ['body0','body1'])for(const v of [0,.5,1]){
   doc.values[k]=v;rig.apply(doc);
   const inv=link.matrixWorld.clone().invert();
   const roots=new Map([...local.keys()].map(slot=>[slot,rig.units.get(slot).node]));
   for(const [slot,node] of roots)check(node.parent===link&&node.matrix.equals(local.get(slot)),'dynamic socket drift');
   for(const mesh of hair)dynamicRest.get(mesh).forEach((p,i)=>{
    maxStrandTravel=Math.max(maxStrandTravel,
     world(mesh,i).applyMatrix4(inv).distanceTo(p.clone().applyMatrix4(inverseRest)))
   });
   doc.values[k]=initial[k];rig.apply(doc);
   for(const mesh of hair)dynamicRest.get(mesh).forEach((p,i)=>{
    maxDynamicReset=Math.max(maxDynamicReset,world(mesh,i).distanceTo(p))
   })
  }
  check(Number.isFinite(maxStrandTravel)&&maxDynamicReset<1e-6,'nonfinite strands or reset drift');
  return {dynamic:{socketsFollow:true,samples:6,maxStrandTravelMm:maxStrandTravel*1000,maxResetMm:maxDynamicReset*1000},
   ok:maxGap<=.00005&&topFollows&&!inactive.size&&maxFollow<1e-6&&maxReset<1e-6,
   pairs:pairs.length,samples,maxGapMm:+(maxGap*1000).toFixed(5),topFollows,inactive:[...inactive],
   hairMeshes:hair.length,maxFollowMm:+(maxFollow*1000).toFixed(6),maxResetMm:+(maxReset*1000).toFixed(6)}
 }finally{rig.dispose()}
}

async function run(){
 const {sha256}=require('../../SSS/DefaultData/Character/0000/runtime.json');
 if(!/^[0-9a-f]{64}$/.test(sha256))throw Error('Invalid runtime digest');
 const zip=fs.readFileSync(path.resolve(__dirname,'../../SSS/abdata/bundles',sha256+'.sss.zip'));
 if(createHash('sha256').update(zip).digest('hex')!==sha256)throw Error('Runtime digest mismatch');
 const bundle=await build({bundle:true,write:false,stdin:{resolveDir:path.resolve(__dirname,'../../SSS'),contents:
  "import {Vector3} from 'three';import {Assembly} from './Core/Engine/Assembly/assembly.mjs';import {readRuntime} from './Core/IO/Packages/runtime-package.mjs';Object.assign(window,{Vector3,Assembly,readRuntime})"}});
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage({offline:true});
  await page.route('**/*',r=>r.fulfill(r.request().url()==='http://localhost/0000.zip'?{body:zip}:{contentType:'text/html',body:'<!doctype html>'}));
  await page.goto('http://localhost/');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  return await page.evaluate(measure)
 }finally{await browser.close()}
}
run().catch(e=>({ok:false,error:e.message.split('\n')[0]})).then(result=>{
 console.log(JSON.stringify(result));if(!result.ok)process.exitCode=1
});
