const deps=require('../Shared/deps.cjs');
// Verify local-space playback on the 00 bind skeleton in Node, without a
// renderer or UIs. No clips are evaluated on an unrelated imported model.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {Bone,Vector3}=deps('three'),{unzipSync}=deps('three/addons/libs/fflate.module.js');
const {Assembly}=require('../../SSS/Core/Engine/Assembly/assembly.mjs'),{empty,piece}=require('../../SSS/Core/Shared/document.mjs');
const {svsPoses,applySvsPose}=require('../../SSS/Core/Engine/Motion/svs-poses.mjs');
const {nativeHair}=require('../../SSS/Core/Engine/Physics/hair-inertia.mjs');
const clips=require('../../SSS/Core/Engine/Motion/svs-pose-data.mjs').default;
const lib=path.resolve(__dirname,'../../SSS/abdata');
const read=name=>fs.readFileSync(path.join(lib,name));
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');

function checkHairCache(rig,unit){
 const {id:clip,duration}=svsPoses[0];
 const bone=new Bone(),child=new Bone();
 child.position.set(.01,-.09,.02);
 unit.names.get('cf_s_headlink').add(bone);bone.add(child);
 const doc={clip,values:{},motion:{speed:.5}};
 const strand=[{bone,child,depth:1}];
 function build(hit,strength=1){
  let samples=0;
  const {speed}=doc.motion,period=duration/speed;
  const pose=t=>{samples++;applySvsPose(unit,clip,t*speed,strength)};
  bone.quaternion.identity();pose(0);samples=0;
  const sway=nativeHair({period,pose},{doc,units:rig.units},strand,strength);
  assert.equal(samples===0,hit,'unexpected trajectory reuse');
  pose(.23);sway(.23);
  return bone.quaternion.toArray()
 }
 try{
  const first=build(false);
  doc.values.face0=.61;
  assert.deepEqual(build(true),first,'face edit changed hair swing');
  bone.position.y+=.05;
  const moved=build(false);
  assert.deepEqual(build(true),moved);
  child.position.x+=.02;
  build(false);
  doc.motion.speed=1;
  build(false);
  build(false,.7);
  bone.removeFromParent();
  unit.names.get('cf_j_neck').add(bone);
  build(false,.7)
 }finally{bone.removeFromParent()}
}

async function run(){
 const raw=unzipSync(read('source/models/0000/edited/samples.zip'))['body.glb'];
 const manifest=JSON.parse(read('source/manifests/poses-0000.json'));
 assert.equal(digest(raw),manifest.sources['body.glb']);
 const data=read('standard/presets/'+manifest.digest+'.json');
 assert.equal(digest(data),manifest.digest);assert.deepEqual(JSON.parse(data),clips);
 assert.equal(manifest.menuSize,18);
 assert.deepEqual(svsPoses.map(p=>p.sourceId),Array.from({length:manifest.menuSize},(_,i)=>i));
 assert.deepEqual(manifest.clips.map(p=>p.id),svsPoses.map(p=>p.id));
 assert.equal(new Set(svsPoses.map(p=>p.id)).size,manifest.menuSize);
 const rig=new Assembly({check(){},file:id=>new File([raw],id)});
 try{
  const doc=empty();doc.parts=[piece('base',digest(raw)+'.glb')];
  doc.values['body.pose']=1;
  for(const [side,angle] of [['L',-65],['R',65]])doc.bindings.push({
   key:'body.pose',slot:'base',target:'cf_j_arm00_'+side,axis:'z',kind:'rotation',curve:[[0,0],[1,angle]]
  });
  await rig.sync(doc);
  const unit=rig.units.get('base'),m=unit.meshes[0],positions=m.geometry.attributes.position;
  const at=k=>unit.names.get(k).getWorldPosition(new Vector3());
  const arm=unit.names.get('cf_j_arm00_L'),armDown=arm.quaternion.clone();
  const point=new Vector3(),other=new Vector3(),feet=[];
  for(let i=0;i<positions.count;i++)if(positions.getY(i)<.08)feet.push(i);
  const floor=()=>feet.reduce((y,i)=>Math.min(y,m.getVertexPosition(i,point).y),Infinity);
  const ground=floor(),report=[];
  let floorError=0,maxEdge=0,frames=0;
  assert.equal(applySvsPose(unit,'missing'),false);
  assert.equal(applySvsPose(unit,svsPoses[0].id,NaN),false);
  for(const {id,duration} of svsPoses){
   const info=clips.find(c=>c.id===id);
   const jump=id==='action_f_00_22',count=jump?15:40;
   assert.equal(info.hips.length,count);
   assert.equal(info.joints.length,100);
   assert.equal(duration,count/30);
   assert.equal(!!info.lift,jump);
   assert.ok(info.joints.every(name=>unit.rest.has(unit.names.get(name))),id+' joint mapping');
   const apply=(time,weight=1,arms=1)=>{
    assert.ok(applySvsPose(unit,id,time,weight,arms));rig.group.updateMatrixWorld(true)
   };
   apply(0);const first=at('cf_j_hand_L');
   apply(duration);assert.ok(at('cf_j_hand_L').distanceTo(first)<1e-8,id+' loop discontinuity');
   apply(0,1,0);assert.ok(at('cf_j_hand_L').distanceTo(first)<1e-8,id+' double arm control');
   apply(.5,0);assert.ok(arm.quaternion.angleTo(armDown)<1e-6,id+' arm reset');
   let movement=0,peak=0;
   for(let frame=0;frame<count*2;frame++){
    apply(frame*duration/(count*2));frames++;
    const lift=floor()-ground;
    peak=Math.max(peak,lift);
    const error=Math.abs(lift-unit.groundLift);
    floorError=Math.max(floorError,error);
    const tolerance=jump&&frame%2 ? .001 : .0005;
    assert.ok(error<tolerance,id+' floor error '+error);
    const head=at('cf_s_headlink');
    assert.ok(head.y>1.3&&head.y<(jump?1.72:1.6)&&Math.abs(head.x)<.2,id+' head '+head.toArray());
    movement=Math.max(movement,at('cf_j_hand_L').distanceTo(first));
    for(const b of unit.rest.keys())assert.ok(Math.abs(b.quaternion.lengthSq()-1)<1e-6,id+' quaternion');
    if(frame===0){
     const vertices=Array.from({length:positions.count},(_,i)=>m.getVertexPosition(i,new Vector3()));
     const idx=m.geometry.index.array;
     for(let i=0;i<idx.length;i+=3)for(let k=0;k<3;k++){
      other.copy(vertices[idx[i+k]]).sub(vertices[idx[i+(k+1)%3]]);
      maxEdge=Math.max(maxEdge,other.length())
     }
     assert.ok(maxEdge<.05,id+' stretched mesh')
    }
   }
   assert.ok(jump?movement>.18&&movement<.25:movement>.0005&&movement<.035,id+' movement '+movement);
   assert.ok(jump?peak>.08&&peak<.09:peak<.0005,id+' lift '+peak);
   apply(duration*.4,0);assert.equal(unit.groundLift,0);
   report.push({id,joints:info.joints.length,leftHandMotionMm:+(movement*1000).toFixed(3),peakLiftMm:+(peak*1000).toFixed(3)})
  }
  // Test local offsets independently of the jump's larger hip motion.
  const springs=['L','R'].flatMap(side=>['01','02'].map(k=>unit.names.get('cf_j_bust'+k+'_'+side)));
  const snapshot=t=>{rig.sample(t);return springs.map(b=>b.position.clone())};
  const displacement=(a,b)=>a.map((p,i)=>p.distanceTo(b[i]));
  let springPeak=0;
  for(const speed of [.25,.5,1,2]){
   const jump=(physics,strength=1)=>rig.apply({...doc,clip:'action_f_00_22',motion:{physics,strength,speed}});
   jump(false);
   const rest=snapshot(0);
   assert.ok(displacement(snapshot(.1),rest).every(v=>v===0));
   jump(true);
   const period=rig.motionLayer.period;
   const atStart=snapshot(0),upper=snapshot(period*.42);
   const values=displacement(upper,atStart);
   assert.ok(values.every(v=>v>1e-6&&v<.11),'jump response at speed '+speed+' '+values);
   springPeak=Math.max(springPeak,...values);
   assert.ok(displacement(snapshot(period),atStart).every(v=>v<1e-7),'spring loop');
   assert.ok(displacement(snapshot(period*.42),upper).every(v=>v<1e-7),'spring seek');
   jump(true,0);
   assert.ok(displacement(snapshot(.1),rest).every(v=>v===0),'zero strength');
   rig.apply(doc);
   assert.ok(displacement(snapshot(0),rest).every(v=>v===0),'stale jump offset')
  }
  checkHairCache(rig,unit);
  return {frames,springTravelMm:+(springPeak*1000).toFixed(3),maxSoleErrorMm:+(floorError*1000).toFixed(4),
   maxEdgeMmAtStart:+(maxEdge*1000).toFixed(3),clips:report}
 }finally{rig.dispose()}
}
run().then(result=>console.log(JSON.stringify(result))).catch(error=>{console.error(error);process.exitCode=1});
