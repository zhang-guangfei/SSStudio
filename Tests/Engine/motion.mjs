import {loadDependency} from '../../SSS/Tools/Dependencies.mjs';
// Verify the actual 0000 pose and spring layer without a project build, a
// browser profile or a running editor. No files are written.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import serveModule from '../Shared/serve-module.cjs';
const {chromium}=await loadDependency('playwright');
import {checkPose,checkMotion,checkLook,poseControls,posePresets} from '../../SSS/Core/Engine/Motion/motion-data.mjs';
import {HeadFollow} from '../../SSS/Core/Engine/Motion/head-follow.mjs';

// The viewport clock is independent of clip FPS, playback speed and seeking.
const {Quaternion,Vector3,MathUtils}=await loadDependency('three');
const turn=degrees=>new Quaternion().setFromAxisAngle(new Vector3(0,1,0),MathUtils.degToRad(degrees/2));
const near=(a,b)=>assert.ok(a.angleTo(b)<1e-6,'incorrect head follow angle');
for(const fps of [30,60,120]){
 const follow=new HeadFollow();
 const step=(goal,tracking,n)=>{
  for(let i=0;i<n;i++)follow.solve(goal,tracking,1/fps);
  return follow.swing.clone()
 };
 near(step(turn(40),true,fps/2),turn(30));
 near(step(turn(40),true,fps/2),turn(40));
 assert.ok(!follow.active);
 const middle=step(turn(-40),true,fps/2);
 near(middle,turn(-40+80*Math.exp(-1)));
 // An edit or a seek without a clock tick cannot move the head.
 near(follow.solve(turn(40),true),middle);
 const changed=step(turn(40),true,1);
 assert.ok(changed.y>middle.y&&changed.angleTo(middle)<.1);
 near(step(turn(0),false,fps/2),changed.clone().slerp(turn(0),.75));
 near(step(turn(0),false,fps/2),turn(0));
 assert.ok(!follow.active);
 step(turn(40),true,fps/2);follow.reset();
 near(follow.swing,turn(0));assert.ok(!follow.active&&!follow.tracking)
}

for(const {pose} of posePresets)checkPose(pose);
for(const c of poseControls){
 checkPose({[c.key]:c.min});checkPose({[c.key]:c.max});
 assert.throws(()=>checkPose({[c.key]:c.max+1}))
}
for(const p of [null,[],{headYaw:NaN},{headPitch:'1'},{wrong:0}])assert.throws(()=>checkPose(p));
for(const bad of [null,[],{head:'front'},{eyes:'pose'},{look:1},{eyes:0}])assert.throws(()=>checkLook(bad));
for(const m of [null,[],{id:'unknown'},{speed:0},{strength:2},{physics:1},{clearance:'true'},{noBlink:'true'},{wrong:true}])
 assert.throws(()=>checkMotion(m));

async function run(){
 const [{readRuntime},{Assembly},{getLandmarks},{createMotion,posePresets,motions},T]=await Promise.all([
  import('/Core/IO/Packages/runtime-package.mjs'),import('/Core/Engine/Assembly/assembly.mjs'),import('/Core/Engine/Measurement/geometry.mjs'),
  import('/Core/Engine/Motion/motion.mjs'),import('three')]);
 const {doc,pending}=await readRuntime(new Uint8Array(await (await fetch('/runtime')).arrayBuffer()));
 const model=new Assembly({check(){},file:id=>pending.get(id).file});
 const expect=(ok,msg)=>{if(!ok)throw Error(msg)};
 const d=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
 const close=(a,b)=>d(a,b)<1e-7;
 const points=()=>getLandmarks(model).points;
 const position=b=>b.getWorldPosition(new T.Vector3()).toArray();
 const vertex=(mesh,i)=>mesh.getVertexPosition(i,new T.Vector3()).applyMatrix4(mesh.matrixWorld).toArray();
 try{
  await model.sync(doc);
  const base=model.units.get('base'),head=model.units.get('head');
  const top=model.units.get('top').meshes[0],back=model.units.get('back');
  const joint=name=>base.names.get('cf_j_'+name);
  const tip=back.names.get('cf_J_hairB_01_02');
  const neutral=points(),standing=position(tip),current=[];
  const layer=(pose={},motion={})=>{
   model.apply(doc);
   model.motionLayer?.restore();
   model.doc={...doc,pose,motion};
   return createMotion(model)
  };
  const stable=()=>[...points().handRight,...points().noseTip,...position(tip),...vertex(top,0)];
  const original=stable();
  for(const p of posePresets){
   const l=layer(p.pose),v=points();
   expect(close(v.footRight,neutral.footRight),'foot moved');
   if(p.id==='greet')expect(v.handRight[1]>v.shoulderRight[1]+.1,'hand too low');
   if(p.id==='bow')expect(v.noseTip[2]>neutral.noseTip[2]+.06,'bow');
   l.restore();model.group.updateMatrixWorld(true);
   expect(close(original,stable()),'pose restore '+p.id);
   current.push(p.id)
  }
  const fingers=()=>['L','R'].map(s=>position(joint('middle03_'+s)));
  const straight=fingers();
  for(const [i,side] of ['Left','Right'].entries()){
   layer({['fingers'+side]:80});
   expect(d(straight[i],fingers()[i])>.025&&close(straight[1-i],fingers()[1-i]),'hand '+side)
  }
  const blink=doc.expressions.find(e=>e.id==='blink').targets;
  const closed=()=>blink.every(t=>head.source.morphs[t.target].value===t.value);
  const weights=()=>head.source.morphs.map(m=>m.value);
  const open=weights();
  layer({},{noBlink:false}).sample(2.15);
  expect(closed(),'auto blink');
  layer({},{id:'idle',noBlink:true}).sample(2.15);
  expect(close(open,weights()),'noBlink');
  const explicit=layer({},{id:'blink',noBlink:true});
  explicit.sample(1);expect(closed(),'explicit blink');
  explicit.sample(1.5);expect(close(open,weights()),'expression drift');
  let sampleCount=0;
  for(const {id,duration} of motions){
   const l=layer({headRoll:4},{id,speed:1.25});
   const t=duration/1.25*.33;
   l.sample(t);const saved=stable();
   for(let i=0;i<60;i++){
    l.sample(i/60*duration);sampleCount++;
    expect(stable().every(Number.isFinite),'non-finite motion');
    expect(close(neutral.footLeft,points().footLeft),'foot drift')
   }
   l.sample(t+duration/1.25);expect(close(saved,stable()),'loop drift '+id);
   l.sample(t);expect(close(saved,stable()),'seek drift '+id)
  }
  layer({},{id:'look',physics:false}).sample(.3);const rigid=position(tip);
  layer({},{id:'look',physics:true}).sample(.3);const lag=d(rigid,position(tip));
  expect(lag>1e-5,'spring inactive');
  // Count *all* back hair vertices in the shoulder capsule, independently
  // of the sparse probes used to drive the solver.
  const penetrations=()=>{
   const inv=joint('spine03').matrixWorld.clone().invert(),p=new T.Vector3();
   const arm=s=>joint('arm00_'+s).getWorldPosition(new T.Vector3()).applyMatrix4(inv);
   const l=arm('L'),r=arm('R'),mesh=back.meshes[0];
   let count=0;
   for(let i=0;i<mesh.geometry.attributes.position.count;i++){
    mesh.getVertexPosition(i,p).applyMatrix4(mesh.matrixWorld).applyMatrix4(inv);
    const t=T.MathUtils.clamp((p.x-r.x)/(l.x-r.x),0,1);
    const dx=p.x-T.MathUtils.lerp(r.x,l.x,t),dy=p.y-T.MathUtils.lerp(r.y,l.y,t),dz=p.z-T.MathUtils.lerp(r.z,l.z,t);
    const dist=(dx/.032)**2+(dy/.030)**2+(dz/.041)**2;
    expect(Number.isFinite(dist),'non-finite hair');
    if(dist<1)count++
   }
   return count
  };
  const shoulders=[{headRoll:20},{headYaw:45,headRoll:18,headPitch:-14}].map(pose=>{
   layer(pose,{physics:false});const before=penetrations();
   const l=layer(pose,{physics:true}),{contacts}=l.sample(0),after=penetrations();
   expect(contacts>0&&after<before,'shoulder collision '+JSON.stringify({pose,before,after,contacts}));
   expect(l.sample(0).contacts===contacts&&after===penetrations(),'contact drift');
   return {before,after,contacts}
  });
  layer();expect(close(standing,position(tip))&&close(original,stable()),'reset');
  const topBefore=vertex(top,0);
  layer({torsoPitch:17});
  expect(d(topBefore,vertex(top,0))>.002,'clothing missed shared rig');
  // Native idle has an empty procedural motion id. Compare the same skin
  // vertices against the rigid rig so the head's own motion cannot pass.
  const idle=physics=>model.apply({...doc,clip:'f_pose_00_01',pose:{},motion:{id:'',physics,noBlink:true}});
  const capture=t=>{
   model.sample(t);
   const hair=['front','back'].map(slot=>{
    const mesh=model.units.get(slot).meshes[0];
    return Array.from({length:Math.ceil(mesh.geometry.attributes.position.count/8)},(_,i)=>vertex(mesh,8*i))
   });
   return {hair,body:[...position(joint('head')),...position(joint('hand_R')),...vertex(top,0)]}
  };
  const identical=(a,b)=>close(a.body,b.body)&&a.hair.every((surface,s)=>surface.every((v,i)=>close(v,b.hair[s][i])));
  idle(false);
  const period=model.motionLayer.period;
  const times=Array.from({length:20},(_,i)=>period*i/20);
  const rigidFrames=times.map(capture);
  idle(true);
  const frames=times.map(capture);
  const swingMm=[0,0];
  for(const [j,{body,hair}] of frames.entries()){
   expect(close(body,rigidFrames[j].body),'hair physics moved native body');
   for(const [s,surface] of hair.entries())for(const [i,v] of surface.entries()){
    const offset=v.map((x,k)=>x-rigidFrames[j].hair[s][i][k]);
    const first=frames[0].hair[s][i].map((x,k)=>x-rigidFrames[0].hair[s][i][k]);
    swingMm[s]=Math.max(swingMm[s],d(offset,first)*1000)
   }
  }
  expect(swingMm.every(mm=>mm>.1&&mm<15),'idle hair swing '+swingMm);
  for(const i of [7,7,0,18,3]){
   expect(identical(frames[i],capture(times[i])),'native seek drift');
   expect(identical(frames[i],capture(times[i]+period)),'native loop drift')
  }
  idle(false);expect(identical(rigidFrames[7],capture(times[7])),'disable hair physics');
  layer();expect(close(original,stable()),'native reset');
  const iris=['L','R'].map(side=>head.meshes.find(m=>m.name==='cf_O_hitomi_'+side).geometry.attributes.uv);
  const uv=()=>iris.flatMap(a=>[a.getX(0),a.getY(0)]),initial=uv();
  const camera=new T.Vector3(1,2,2);
  model.apply({...doc,look:{eyes:'camera'}});
  const revision=model.poseRevision;
  model.setViewpoint(camera);
  const shifted=uv();
  for(const i of [0,2])expect(shifted[i]<initial[i]&&shifted[i+1]>initial[i+1],'gaze points away from camera');
  expect(model.poseRevision===revision&&close(original,stable()),'iris movement altered the skeleton');
  model.apply({...doc,look:{head:'camera'}});
  const forward=()=>new T.Vector3(0,0,1).transformDirection(joint('head').matrixWorld);
  expect(forward().x>.33&&forward().y>.1&&close(uv(),initial),'head missed the target or changed the iris');
  const turned=stable();
  model.setViewpoint(new T.Vector3(0,1.5,-2));
  expect(close(original,stable()),'turned toward a camera behind the body');
  model.setViewpoint(camera);
  expect(close(turned,stable()),'camera motion accumulated on a still pose');
  model.apply({...doc,clip:'Default_Loop_003',look:{eyes:'camera',head:'camera'}});
  model.sample(.36);const paused=[...stable(),...uv()];
  model.setViewpoint(new T.Vector3(-1,1.2,2));
  expect(forward().x<-.25,'camera move ignored while paused');
  model.setViewpoint(camera);
  expect(close(paused,[...stable(),...uv()]),'changed playhead while following');
  model.setViewpoint(null);model.apply(doc);
  expect(close(original,stable())&&close(initial,uv()),'stale look offsets');
  // Exercise the live viewport clock on the actual iris UVs. A stationary
  // camera still gets frames until the eyes settle, without resampling bones.
  const {HeadFollow}=await import('/Core/Engine/Motion/head-follow.mjs');
  model.headFollow=new HeadFollow();
  for(const fps of [30,60,120]){
   model.apply({...doc,look:{eyes:'camera'}});
   const before=model.poseRevision;
   const tick=()=>model.setViewpoint(camera,false,1/fps);
   model.setViewpoint(camera);
   expect(model.lookActive&&close(uv(),initial),'zero-time gaze advanced');
   for(let i=0;i<fps/10;i++)tick();
   const at100=initial.map((v,i)=>shifted[i]+(v-shifted[i])*Math.exp(-3.8));
   expect(close(uv(),at100),'gaze rate at '+fps+' FPS');
   for(let i=0;i<fps/4;i++)tick();
   expect(!model.lookActive&&close(uv(),shifted),'gaze did not settle');
   expect(model.poseRevision===before&&close(original,stable()),'eye easing changed pose');
   model.apply({...doc,look:{eyes:'front'}});
   expect(model.lookActive&&close(uv(),shifted),'front gaze snapped');
   tick();
   expect(d(uv(),initial)>0&&d(uv(),initial)<d(shifted,initial),'return direction');
   for(let i=0;i<fps/3;i++)tick();
   expect(!model.lookActive&&close(initial,uv()),'front gaze did not settle')
  }
  model.apply({...doc,look:{eyes:'camera'}});
  model.sample(0,false,1/60);
  const first=uv();
  expect(d(first,initial)>0&&d(first,initial)<d(shifted,initial),'playing gaze snapped');
  model.sample(0);
  expect(close(first,uv()),'seek advanced eye smoothing');
  model.setViewpoint(null);
  expect(!model.lookActive&&close(uv(),initial),'detached camera left gaze offsets');
  return {presets:current,controls:'independent hands',blink:true,look:true,sampleCount,lagMm:lag*1000,shoulders,swingMm}
 }finally{model.dispose()}
}

const read=file=>readFileSync(new URL(file,import.meta.url));
const {sha256}=JSON.parse(read('../../SSS/DefaultData/Character/0000/runtime.json'));
const imports={'three':'/node_modules/three/build/three.module.js','three/addons/':'/node_modules/three/examples/jsm/',
 '@pixiv/three-vrm-materials-mtoon':'/node_modules/@pixiv/three-vrm-materials-mtoon/lib/three-vrm-materials-mtoon.module.js'};
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
 const page=await browser.newPage();
 await page.route('**/*',r=>{
  const u=new URL(r.request().url()),file=u.pathname;
  if(u.origin!=='https://sss.test')return r.abort();
  if(file==='/')return r.fulfill({contentType:'text/html',body:'<!doctype html><script type="importmap">'+JSON.stringify({imports})+'</script>'});
  if(file==='/runtime')return r.fulfill({body:read('../../SSS/abdata/bundles/'+sha256+'.sss.zip')});
  return serveModule(r,file)
 });
 await page.goto('https://sss.test/');await page.context().setOffline(true);
 console.log('PASS 0000 motion',await page.evaluate(run))
}finally{await browser.close()}
