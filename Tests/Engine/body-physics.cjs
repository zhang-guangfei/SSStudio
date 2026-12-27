const assert=require('node:assert/strict');
const deps=require('../Shared/deps.cjs');
const {Box3,Euler,Ray,Triangle,Vector3}=deps('three');
const {unzipSync}=deps('three/addons/libs/fflate.module.js');
const {Assembly}=require('../../SSS/Core/Engine/Assembly/assembly.mjs');
const {empty,piece}=require('../../SSS/Core/Shared/document.mjs');
const {clothesSlots,recipeFor}=require('../../SSS/Core/Engine/Clothes/wardrobe.mjs');
const {defaultSV}=require('../../SSS/Core/IO/Cards/cards.mjs');
const {svsPoses}=require('../../SSS/Core/Engine/Motion/svs-poses.mjs');
const {fittedTop}=require('../../SSS/Core/Engine/Parameters/coverage.mjs');
const start=require('../../SSS/editor-inputs.cjs').selectedFoundation(),{base,files}=start.looks;
const pack=unzipSync(Buffer.from(start.runtime,'base64')),source=JSON.parse(Buffer.from(pack['assembly.json']));
const rig=new Assembly({check(){},file(id){
 const asset=files[id];
 return new File([pack['models/'+id]??asset.readBytes?.()??Buffer.from(asset.content,'base64')],id)
}},start.looks);
const jump='action_f_00_22';
function outfit(index){
 const sv=defaultSV(start,index),parts=[{...piece('base',base),prefab:'samples.base'}];
 for(const slot of clothesSlots){
  const row=recipeFor(start,slot,sv.slots[slot]);
  if(row&&sv.slots[slot].id)parts.push({...piece(slot,row.p.asset),mode:'skin'})
 }
 return {...empty(),parts,library:source.library,values:{...source.values},sv,
  bindings:source.bindings.filter(b=>b.slot==='base')}
}
const names=['L','R'].flatMap(side=>['bust01','bust02','siri'].map(part=>'cf_j_'+part+'_'+side));
const near=(a,b,context)=>assert.ok(a.every((v,i)=>Math.abs(v-b[i])<1e-7),context);
const position=(row,i)=>row.slice(i*7,i*7+3);
const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
const travel=(frames,i)=>Math.max(...frames.map(a=>distance(position(frames[0],i),position(a,i))));

// Read the resulting Euler angles independently of the spring response.
function checkChestRoot(doc,unit){
 const spine=unit.names.get('cf_j_spine03'),pivot=unit.names.get('cf_d_bust00');
 const angles=(bone,order)=>new Euler().setFromQuaternion(bone.quaternion,order)
  .toArray().slice(0,3).map(v=>v*180/Math.PI);
 const read=()=>[...pivot.position.toArray(),...angles(pivot,'YXZ')];
 const expected=(x,y=0,z=0)=>[0,.01-.0003*x,Math.abs(x)*(x>0?.0005:.0003),-.3*x,-.3*y,-.3*z];
 for(const torsoPitch of [-12,24]){
  rig.apply({...doc,pose:{torsoPitch},motion:{physics:false}});
  near(read(),expected(.45*torsoPitch),'shared pivot pitch '+torsoPitch)
 }
 const clip='Default_Loop_003';
 rig.apply({...doc,clip});
 rig.sample(.23);
 const rotation=angles(spine,'YZX');
 assert.ok(rotation.every(v=>Math.abs(v)>.5),'fixture must exercise all three local axes');
 const paused=expected(...rotation);
 near(read(),paused,'native YZX to YXZ pivot correction');
 rig.sample(.23);near(read(),paused,'paused pivot accumulated correction');
 rig.motionLayer.restore();near(read(),expected(0),'pivot restore');
 rig.sample(.23);near(read(),paused,'pivot after resume');
 rig.apply(doc);near(read(),expected(0),'switch to still pose');

 const binding={key:'body0',slot:'base',target:pivot.name,kind:'position',axis:'y',curve:[[0,.007],[1,.007]]};
 rig.apply({...doc,clip,bindings:[...doc.bindings,binding]});
 assert.ok(rig.bodyValues,'custom pivot disabled unrelated springs');
 for(const t of [0,.23]){
  rig.sample(t);near(read(),[0,.017,0,0,0,0],'custom pivot received pose correction')
 }
 rig.apply({...doc,clip});rig.sample(.23);
 near(read(),paused,'pivot correction after removing custom binding');
 rig.apply(doc)
}

// Probe the two close-fitting edges in bind space, then test visible,
// skinned triangles using the same-facing criterion from outfit-motion.
function checkSwimSeams(){
 function faces(slot,inside){
  const out=[];
  for(const m of rig.units.get(slot).meshes){
   if(!m.visible)continue;
   const {index,attributes:{position:p}}=m.geometry,vertices=[];
   const vertex=i=>vertices[i]??=m.getVertexPosition(i,new Vector3()).applyMatrix4(m.matrixWorld);
   for(let k=0;k<index.count;k+=3){
    const i=index.getX(k);
    if(!inside(Math.abs(p.getX(i)),p.getY(i),p.getZ(i)))continue;
    const points=[vertex(i),vertex(index.getX(k+1)),vertex(index.getX(k+2))];
    const triangle=new Triangle(...points);
    out.push({points,box:new Box3().setFromPoints(points),normal:triangle.getNormal(new Vector3())})
   }
  }
  assert.ok(out.length,slot+' seam region missing');
  return out
 }
 const ray=new Ray(),hit=new Vector3();
 function intersects(points,other){
  for(let k=0;k<3;k++){
   ray.origin.copy(points[k]);
   ray.direction.subVectors(points[(k+1)%3],ray.origin);
   if(!ray.intersectTriangle(...other,false,hit))continue;
   const t=hit.sub(ray.origin).dot(ray.direction)/ray.direction.lengthSq();
   if(t>1e-7&&t<1-1e-7)return true
  }
  return false
 }
 const skin=faces('base',(x,y,z)=>x<.15&&(z>0&&y>1.10&&y<1.39||z<0&&y>.71&&y<1.02));
 for(const [slot,inside] of [
  ['innerTop',(x,y,z)=>x<.065&&z>.04&&y<1.25],
  ['innerBottom',(x,y,z)=>x<.04&&z<-.06&&y>.88]
 ])for(const a of faces(slot,inside))for(const b of skin){
  if(!a.box.intersectsBox(b.box)||a.normal.dot(b.normal)<=.15)continue;
  assert.ok(!intersects(a.points,b.points)&&!intersects(b.points,a.points),slot+' seam crossed visible skin')
 }
}
const results=[];
async function run(){
 for(const outfitId of [0,1,2]){
  const doc=outfit(outfitId);
  await rig.sync(doc);
  assert.deepEqual(rig.warnings,[]);
  assert.equal(fittedTop(rig.units)==='swimTop',outfitId===2);
  const unit=rig.units.get('base'),points=names.map(k=>unit.names.get(k));
  if(outfitId===0)checkChestRoot(doc,unit);
  const inert=points.flatMap(b=>{
   const rest=unit.rest.get(b);
   return [...rest.position.toArray(),...rest.quaternion.toArray()]
  });
  const read=()=>points.flatMap(b=>[...b.position.toArray(),...b.quaternion.toArray()]);
  function snap(time){
   rig.sample(time);
   const values=read();
   assert.ok(values.every(Number.isFinite));
   return values
  }
  function use(clip,motion={},shape={}){
   const values={...doc.values,...shape};
   rig.apply({...doc,clip,motion,values});
   assert.ok(rig.bodyValues,'00 body solver must be active');
   assert.deepEqual(values,{...doc.values,...shape},'spring results leaked into the shape');
   return rig.motionLayer.period
  }
  const series=(period,n=32)=>Array.from({length:n},(_,i)=>snap(i/n*period));
  function loop(period,n){
   const frames=series(period,n);
   near(frames[0],snap(period),'loop');
   near(frames[3],snap(3/n*period),'seek');
   near(frames[3],snap((1+3/n)*period),'second cycle');
   return frames
  }
  use(undefined,{physics:false});
  const standing=snap(0);
  near(standing,snap(30),'static pose');
  use(undefined);
  near(standing,snap(0),'static gravity with no inertia');
  const shape={body3:.65,'body-1':.5,'body-2':.5,'body-3':.5};
  function sag(overrides){
   use(undefined,{physics:false},{...shape,...overrides});
   return snap(0)
  }
  const light=sag({'body-3':0}),heavy=sag({'body-3':1});
  assert.ok(heavy[1]<light[1]-.001,'greater weight should increase gravity');
  for(const [key,i] of [['body-1',0],['body-2',1]]){
   const hard=sag({[key]:0}),soft=sag({[key]:1});
   assert.ok(soft[i*7+1]<hard[i*7+1]-.001,'static softness '+key);
   near(position(hard,1-i),position(soft,1-i),'independent local softness '+key)
  }
  const profile={...shape,'body-3':0};
  for(const speed of [.5,1,2]){
   const lightJump=loop(use(jump,{speed},profile),24);
   const heavyJump=loop(use(jump,{speed},{...profile,'body-3':1}),24);
   for(const i of [0,1,3,4])assert.ok(heavyJump.some((f,k)=>
    f[7*i+1]<lightJump[k][7*i+1]-.0005),'gravity while moving '+names[i]+' '+speed);
   for(const i of [2,5])for(const [k,f] of heavyJump.entries())
    near(position(f,i),position(lightJump[k],i),'weight affected hip spring')
  }
  const period=use(jump,{speed:1.25},profile),frames=loop(period,48);
  const peak=points.map((b,i)=>Math.max(...frames.map(f=>distance(position(f,i),position(inert,i)))));
  for(const [i,mm] of peak.entries()){
   const cap=i%3===2?.022:outfitId===2?.01:.1;
   assert.ok(mm>.0001&&mm<=cap+1e-7,names[i]+' travel '+mm);
   assert.ok(travel(frames,i)>.001,'missing inertial response '+names[i])
  }
  for(const i of [1,4]){
   const q=i*7+3;
   assert.ok(frames.some(f=>distance(f.slice(q,q+4),inert.slice(q,q+4))>1e-4),'XY tilt');
   assert.ok(frames.every(f=>Math.abs(Math.hypot(...f.slice(q,q+4))-1)<1e-6),'unit rotations')
  }
  use(jump,{speed:1.25,physics:false},profile);
  for(const f of series(period,8))near(f,inert,'disabled inertia');
  use(jump,{speed:1.25,strength:0},profile);
  near(snap(.42*period),inert,'strength zero');
  use(undefined);
  near(snap(0),standing,'switch restores still pose');
  results.push({coordinate:outfitId,peakMm:peak.map(x=>+(x*1000).toFixed(3))});
  if(outfitId===2)for(const body9 of [0,.5,1]){
   const edge={body3:1,body9,body26:1};
   use(undefined,{},edge);checkSwimSeams();
   use(jump,{speed:2},edge);
   for(const t of [.027,.145,.209]){snap(t);checkSwimSeams()}
  }
  if(outfitId!==0)continue;
  const small=series(use(jump,{}, {...profile,body3:0}));
  const large=series(use(jump,{}, {...profile,body3:.7}));
  assert.ok(travel(large,0)>travel(small,0)*10,'size weight');
  for(const [key,i] of [['body-1',0],['body-2',1]]){
   const hard=series(use(jump,{}, {...profile,[key]:0}));
   const soft=series(use(jump,{}, {...profile,[key]:.85}));
   assert.ok(hard.some((f,j)=>distance(position(f,i),position(soft[j],i))>.001),'dynamic softness '+key)
  }
  // Fixed hand and blinking poses should not create a pulse. Rotational
  // motion should load the two sides differently, even with fixed hips.
  for(const id of ['idle','wave','nod','look','blink']){
   const frames=loop(use(undefined,{id},profile),24);
   if(id==='blink')near(frames[0],frames[5],'blink impulse');
   else assert.ok(travel(frames,0)>1e-6,'procedural '+id);
   if(id==='look')assert.ok(frames.some(f=>Math.abs(f[2]-f[23])>1e-6),'rotating anchors')
  }
  for(const {id} of svsPoses){
   const frames=loop(use(id,{},profile),16);
   assert.ok(travel(frames,0)>1e-6,id+' chest');
   assert.ok(travel(frames,2)>1e-6,id+' hip')
  }
  rig.motionLayer.restore();
  near(read(),inert,'restored all local transforms');
  // A user-authored rule must keep its own output, including on a source
  // clip where the skeleton is otherwise compatible with the new solver.
  const custom=structuredClone(doc);
  custom.bindings.find(r=>r.key==='body-3').curve[0][1]-=.001;
  rig.apply({...custom,clip:jump});
  assert.equal(rig.bodyValues,null);
  near(snap(0),snap(.23),'custom spring rule received a second response')
  custom.bindings=custom.bindings.filter(r=>!['body-1','body-2','body-3'].includes(r.key));
  rig.apply({...custom,clip:jump});
  assert.equal(rig.bodyValues,null);
  near(snap(0),snap(.23),'deleted spring rules were reactivated')
 }
 console.log('PASS body springs, 18 native and 5 procedural clips, 3 outfits, XYZ travel in mm',results)
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>rig.dispose());
