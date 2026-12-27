const assert=require('node:assert/strict');
const {Vector3}=require('../Shared/deps.cjs')('three');
const {piece,empty,checked}=require('../../SSS/Core/Shared/document.mjs');
const {Assembly}=require('../../SSS/Core/Engine/Assembly/assembly.mjs');
const {selectedFoundation}=require('../../SSS/editor-inputs.cjs');
const {looks,runtime}=selectedFoundation();
const {physics,base,files}=looks;
const pack=require('../Shared/deps.cjs')('three/addons/libs/fflate.module.js')
 .unzipSync(Buffer.from(runtime,'base64'));
const body=pack['models/'+base];
const assembly=new Assembly({check(){},file(id){
 if(id===base)return new File([body],id);
 const f=files[id];return new File([f.readBytes?f.readBytes():Buffer.from(f.content,'base64')],id)
}},looks);
const documentFor=(rows,motion={})=>checked({...empty(),parts:[piece('base',base),
 ...rows.map(({slot,p})=>({...piece(slot,p.asset),mode:'skin'}))],clip:'Default_Loop_001',motion});
const choose=(slot,id)=>looks.catalog.find(r=>r.slot===slot&&r.selection===id);
function matrices(){
 const bag=[];
 for(const unit of assembly.units.values())if(unit.cloth)
  for(const b of unit.cloth.bones)bag.push(...b.matrixWorld.elements);
 assert.ok(bag.every(Number.isFinite));return bag
}
function close(a,b){
 assert.equal(a.length,b.length);
 return a.every((x,i)=>Math.abs(x-b[i])<1e-7)
}
async function run(){
 const counts={groups:{MagicaBoneCloth:0,DynamicBone:0},patches:0,rigs:0,vertices:0};
 assert.equal(physics.colliders.length,61);
 const findCollider=(hit,type)=>physics.colliders.find(c=>c.hit===hit&&(!type||c.type===type));
 for(const hit of ['cf_hit_siri_L','cf_hit_siri_R']){
  const c=findCollider(hit,'MagicaSphereCollider');
  assert.ok(c&&c.radii[0]<.095&&c.a[2]>.04,hit+' unscaled or unshifted '+JSON.stringify(c))
 }
 assert.ok(findCollider('cf_hit_leg02_L','MagicaCapsuleCollider').radii[0]<.045);
 assert.ok(findCollider('cf_hit_shoulder_L','MagicaCapsuleCollider').radii[0]<.055);
 assert.ok(findCollider('cf_hit_thigh02_L','DynamicBoneCollider').radii[0]<.070);
 const v=new Vector3();
 let old=[];
 for(const [id,rig] of Object.entries(physics.rigs)){
  const row=looks.catalog.find(r=>r.p.asset===id);
  const doc=documentFor([row]);
  await assembly.sync(doc);
  for(const {bone} of old)assert.equal(bone.parent,null);
  const unit=assembly.units.get(row.slot);
  old=unit.cloth.roots;
  counts.rigs++;
  for(const group of rig.groups)counts.groups[group.type]++;
  const origin=matrices();
  for(let frame=1;frame<=48;frame++){
   const {cloth}=assembly.sample(frame/60);
   if(!cloth)continue;
   assert.equal(cloth.steps,1);
   assert.ok(Number.isFinite(cloth.maxOffset)&&cloth.maxOffset<.65,rig.root+' '+cloth.maxOffset);
  }
  for(const patch of rig.patches){
   const mesh=unit.meshes[patch.mesh],{skinIndex,skinWeight}=mesh.geometry.attributes;
   assert.equal(mesh.skeleton.bones.length,103+rig.nodes.length);
   let n=0;
   for(let i=0;i<skinIndex.count;i++){
    let dynamic=false,total=0;
    for(let k=0;k<4;k++){
     const j=skinIndex.getComponent(i,k),w=skinWeight.getComponent(i,k);
     total+=w;dynamic||=j>=103&&w>0
    }
    assert.ok(Math.abs(total-1)<1e-5);
    if(!dynamic)continue;
    n++;
    assert.ok(mesh.getVertexPosition(i,v).length()<3,rig.root+' invalid vertex')
   }
   assert.equal(n,patch.count);counts.vertices+=n;counts.patches++
  }
  matrices();
  assembly.sample(0);
  assert.ok(close(origin,matrices()),'rewind '+rig.root);
  await assembly.sync(doc);
  assert.ok(close(origin,matrices()),'sync '+rig.root)
 }
 assert.equal(counts.rigs,35);assert.equal(counts.vertices,71045);
 assert.deepEqual(counts.groups,{MagicaBoneCloth:105,DynamicBone:23});
 console.log('Verified all auxiliary rigs',counts);
 for(const pair of [[choose('bottom',1)],[choose('top',27)],[choose('bottom',20),choose('top',1)]]){
  const doc=documentFor(pair);
  await assembly.sync(doc);
  const costs=[];
  let contacts=0;
  for(let frame=1;frame<=540;frame++){
   const begin=performance.now();
   const {cloth}=assembly.sample(frame/60);
   if(frame>60)costs.push(performance.now()-begin);
   contacts+=cloth.contacts
  }
  costs.sort((a,b)=>a-b);
  const p95=costs[Math.floor(costs.length*.95)];
  const label=pair.map(r=>r.slot+'/'+r.selection).join('+');
  console.log(label,{assemblyP95ms:+p95.toFixed(3),contacts,...assembly.cloth.stats});
  assert.ok(contacts>0,label+' missing contacts');
  if(label==='bottom/1')assert.ok(assembly.cloth.stats.maxOffset<.1,label+' skirt collision offset '+assembly.cloth.stats.maxOffset);
  assert.ok(p95<8,label+' exceeded 8 ms assembly budget');
  const atRate=hz=>{
   assembly.apply(doc);
   for(let i=1;i<=hz;i++)assembly.sample(i/hz);
   return matrices()
  };
  const full=atRate(60),high=atRate(120),low=atRate(30);
  assert.ok(close(full,high),label+' high refresh drift');
  const drift=Math.max(...full.map((x,i)=>Math.abs(x-low[i])));
  assert.ok(drift<.04,label+' low refresh drift '+drift);
  const end=assembly.motionLayer.period;
  const before=assembly.sample(end-1/120).cloth,after=assembly.sample(1/120,true).cloth;
  assert.equal(before.resets,after.resets,'continuous playback reset');
  assert.equal(after.steps,1,'loop tick');
  const seek=assembly.sample(10).cloth;
  assert.equal(seek.steps,1);
  assert.ok(assembly.sample(10.1).cloth.steps<=6);
  const first=matrices();
  assembly.sample(10.1);
  assert.ok(close(first,matrices()),'frozen frame drift');
  assembly.apply({...doc,motion:{physics:false}});
  const off=assembly.sample(10.1).cloth;
  assert.equal(off.enabled,false);assert.equal(off.steps,0);
  assert.ok(off.contacts>0,label+' expected pose correction');
  assert.ok(!close(first,matrices()),label+' expected deformation');
  const frozen=matrices();
  assembly.sample(.15);assembly.sample(10.1);
  assert.ok(close(frozen,matrices()),'static pose drift');
  assembly.apply({...doc,motion:{physics:false,clearance:false}});
  assert.equal(assembly.sample(10.1).cloth.maxOffset,0);
  assembly.apply({...doc,motion:{clearance:false}});
  assert.equal(assembly.sample(.01).cloth.colliders,0);
  assembly.apply({...doc,parts:doc.parts.map((p,i)=>({...p,visible:!i}))});
  assert.equal(assembly.cloth,null);
  for(const row of pair)for(const {bone} of assembly.units.get(row.slot).cloth.roots)
   assert.equal(bone.visible,false,'hidden garment exported its bones')
 }
 {
  const skirtDoc=checked({...empty(),parts:[piece('base',base),{...piece('bottom',choose('bottom',1).p.asset),mode:'skin'}],
   clip:'Default_Loop_000',motion:{physics:true,clearance:true}});
  await assembly.sync(skirtDoc);
  for(let frame=1;frame<=60;frame++)assembly.sample(frame/60);
  for(const p of assembly.cloth.inspect().points){
   if(p.fixed||!/^cf_j_sk_04_/.test(p.bone.userData.svsBone))continue;
   const offset=p.pos.distanceTo(p.target),lift=p.pos.y-p.target.y;
   assert.ok(offset<.015,p.bone.userData.svsBone+' back skirt offset '+offset);
   assert.ok(lift<.005,p.bone.userData.svsBone+' back skirt lift '+lift)
  }
 }
 // The middle front panel should stay ahead of the legs through a
 // forward lean, after a direct seek and during continuous playback.
 for(const id of [11,14,21]){
  const doc=documentFor([choose('bottom',id)]);
  await assembly.sync(doc);
  const tip=assembly.units.get('bottom').cloth.bones.find(b=>b.userData.svsBone==='cf_j_sk_00_05');
  const frontZ=()=>v.setFromMatrixPosition(tip.matrixWorld).z;
  assembly.sample(2/3);
  assert.ok(frontZ()>.025,'bottom/'+id+' folded behind the legs on seek');
  for(let i=0;i<=80;i++){
   assembly.sample(i/60);
   assert.ok(frontZ()>.025,'bottom/'+id+' folded behind the legs at '+i)
  }
  assembly.apply({...doc,motion:{clearance:false}});
  assembly.sample(2/3);
  assert.ok(frontZ()<0,'bottom/'+id+' clearance switch ignored')
 }
 // P01 has both tails and the blouse in a single mesh. Check the right
 // fold just below the knot and the point that grazes a bent waist.
 {
  const profile=JSON.parse(Buffer.from(pack['assembly.json']));
  const doc=documentFor([choose('top',1),choose('bottom',1)]);
  doc.bindings=profile.bindings.filter(b=>b.slot==='base');
  doc.values=profile.values;
  doc.clip='f_pose_00_01';
  await assembly.sync(doc);
  const shirt=assembly.units.get('top').meshes[0];
  const vertex=i=>shirt.getVertexPosition(i,new Vector3());
  const gap=(i,a,b,c)=>{
   const origin=vertex(a),normal=vertex(b).sub(origin).cross(vertex(c).sub(origin)).normalize();
   return vertex(i).sub(origin).dot(normal)
  };
  for(const clip of ['f_pose_00_01','f_pose_00_02'])for(const physics of [true,false]){
   assembly.apply({...doc,clip,motion:{physics,clearance:true}});
   for(let i=0;i<=80;i++){
    assembly.sample(i/60);
    assert.ok(gap(219,2034,2042,2036)>.0004,'P01 scarf fold clipped at '+clip+' '+i);
    if(clip==='f_pose_00_02')assert.ok(gap(268,27,28,29)>.0004,'P01 scarf tip clipped at '+i)
   }
  }
  assembly.apply({...doc,motion:{physics:true,clearance:false}});
  for(let i=0;i<=80;i++)assembly.sample(i/60);
  assert.ok(gap(219,2034,2042,2036)<0,'P01 clearance switch ignored')
 }
 // P18's panel roots are sewn to the arm. Before clearance the free
 // links on each side went straight through the waist to the opposite hip.
 {
  const doc=documentFor([choose('top',29),choose('bottom',21),choose('gloves',7)]);
  doc.clip='f_pose_00_01';
  await assembly.sync(doc);
  const panels=()=>assembly.cloth.inspect().points.filter(p=>p.parent?.fixed&&!p.fixed&&
   p.root.bone.parent.userData.svsBone?.startsWith('cf_d_armsk_'));
  const clearance=()=>panels().map(p=>{
   const sign=p.root.bone.parent.userData.svsBone.includes('_L_')?1:-1;
   return sign*(v.setFromMatrixPosition(p.bone.matrixWorld).x-p.root.to.x)
  });
  assert.equal(panels().length,6);
  for(let i=0;i<=80;i++){
   assembly.sample(i/60);
   assert.ok(clearance().every(d=>d>.02),'P18 sleeve crossed the sash at '+i)
  }
  assembly.apply({...doc,motion:{physics:false}});
  assembly.sample(.5);
  assert.ok(clearance().every(d=>d>.02),'P18 static sleeve clearance');
  assembly.apply({...doc,motion:{clearance:false}});
  assembly.sample(.5);
  assert.ok(clearance().every(d=>d<-.1),'P18 clearance switch ignored')
 }
 await assembly.sync(documentFor([]));
 let attached=0;
 assembly.group.traverse(n=>{if(n.userData.svsBone)attached++});
 assert.equal(attached,0)
}
run().finally(()=>assembly.dispose()).catch(e=>{console.error(e);process.exitCode=1})
