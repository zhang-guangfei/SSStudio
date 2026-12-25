const deps=require('../Shared/deps.cjs');
// Verify local-space playback on the 00 bind skeleton in Node, without a
// renderer or UIs. No clips are evaluated on an unrelated imported model.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {Vector3}=deps('three'),{unzipSync}=deps('three/addons/libs/fflate.module.js');
const {Assembly}=require('../../SSS/Core/Engine/Assembly/assembly.mjs'),{empty,piece}=require('../../SSS/Core/Shared/document.mjs');
const {svsPoses,applySvsPose}=require('../../SSS/Core/Engine/Motion/svs-poses.mjs');
const clips=require('../../SSS/Core/Engine/Motion/svs-pose-data.mjs').default;
const lib=path.resolve(__dirname,'../../SSS/abdata');
const read=name=>fs.readFileSync(path.join(lib,name));
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');

async function run(){
 const raw=unzipSync(read('source/models/0000/edited/samples.zip'))['body.glb'];
 const manifest=JSON.parse(read('source/manifests/poses-0000.json'));
 assert.equal(digest(raw),manifest.sources['body.glb']);
 const data=read('standard/presets/'+manifest.digest+'.json');
 assert.equal(digest(data),manifest.digest);assert.deepEqual(JSON.parse(data),clips);
 assert.deepEqual(svsPoses.map(p=>p.sourceId),[0,1,3,4,5,13,15,16,17]);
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
  let floorError=0,maxEdge=0;
  assert.equal(applySvsPose(unit,'missing'),false);
  assert.equal(applySvsPose(unit,svsPoses[0].id,NaN),false);
  for(const {id,duration} of svsPoses){
   const info=clips.find(c=>c.id===id);
   assert.ok(info.joints.every(name=>unit.rest.has(unit.names.get(name))),id+' joint mapping');
   const apply=(time,weight=1,arms=1)=>{
    assert.ok(applySvsPose(unit,id,time,weight,arms));rig.group.updateMatrixWorld(true)
   };
   apply(0);const first=at('cf_j_hand_L');
   apply(duration);assert.ok(at('cf_j_hand_L').distanceTo(first)<1e-8,id+' loop discontinuity');
   apply(0,1,0);assert.ok(at('cf_j_hand_L').distanceTo(first)<1e-8,id+' double arm control');
   apply(.5,0);assert.ok(arm.quaternion.angleTo(armDown)<1e-6,id+' arm reset');
   let movement=0;
   for(let frame=0;frame<20;frame++){
    apply(frame*duration/20);
    const lift=Math.abs(floor()-ground);
    floorError=Math.max(floorError,lift);
    assert.ok(lift<.0005,id+' floor error '+lift);
    const head=at('cf_s_headlink');
    assert.ok(head.y>1.3&&head.y<1.6&&Math.abs(head.x)<.2,id+' head');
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
   assert.ok(movement>.0005&&movement<.035,id+' movement');
   report.push({id,joints:info.joints.length,leftHandMotionMm:+(movement*1000).toFixed(3)})
  }
  return {frames:report.length*20,maxSoleErrorMm:+(floorError*1000).toFixed(4),
   maxEdgeMmAtStart:+(maxEdge*1000).toFixed(3),clips:report}
 }finally{rig.dispose()}
}
run().then(result=>console.log(JSON.stringify(result))).catch(error=>{console.error(error);process.exitCode=1});
