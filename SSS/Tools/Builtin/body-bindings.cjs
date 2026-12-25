// Offline retargeting for the uploaded 0000 rig. cf_a_* names identify
// controller tracks, never skin joints. Keep all rig-specific decisions here
// so a card, UI or renderer never has to infer a transform from a field name.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {checkBindings}=require('../../Core/Shared/document.mjs');

module.exports=function bodyBindings({lib,entries,parts,shapeValues}){
 const src=JSON.parse(fs.readFileSync(path.join(lib,'source/manifests/body-0000.json'),'utf8'));
 assert.equal(src.format,'charaAuto.BodySource');assert.equal(src.version,1);
 assert.equal(src.sources['body.glb'],createHash('sha256').update(entries['body.glb']).digest('hex'));
 const {g,verified}=parts.get('base');
 const targets=new Set([...g.skins.flatMap(s=>s.joints),...verified.verifiedPivots].map(i=>g.nodes[i].name));
 const channelsUsed=[],bindings=[],sources=new Set(),used=new Set();
 const kinds={P:'position',R:'rotation',S:'scale'};
 function add(id,target,channel,values){
  const key='body'+id,kind=kinds[channel[0]],axis=channel[1];
  assert.ok(targets.has(target)&&g.nodes.filter(n=>n.name===target).length===1,target);
  assert.ok(Number.isFinite(shapeValues[key]),key);
  const curve=values.map((v,i)=>[i/(values.length-1),v]);
  assert.ok(Math.max(...values)-Math.min(...values)>1e-7,key+' constant '+target+' '+channel);
  bindings.push({key,slot:'base',target,axis,kind,curve})
 }
 // Use deltas from the source's neutral sample. Local rest offsets already
 // exist in the GLB (e.g. the pivots between the torso and the chest).
 // Gain limits are explicit approximations for missing Unity correctives.
 function drive(id,srcName,dst,channels,gain=1,reference=12){
  const name='cf_a_'+srcName;
  for(const axis of channels.split(' ')){
   assert.ok(src.rows.some(r=>r.key==='body'+id&&r.name===name&&r.axes.includes(axis)),name+' '+axis);
   const samples=src.tracks[name][axis];
   assert.equal(samples.length,25);
   const reflect=['Px','Ry','Rz'].includes(axis)?-1:1;
   const strength=typeof gain==='number'?gain:gain[axis];
   const center=axis[0]==='S'?1:0;
   const values=samples.map(value=>{
    let delta=value-(reference===null?center:samples[reference]);
    if(axis[0]==='R')delta=(delta+540)%360-180;
    return center+strength*reflect*delta
   });
   add(id,'cf_'+dst,axis,values);
   channelsUsed.push({key:'body'+id,name,axis,target:'cf_'+dst,strength,reference});
   sources.add(name);used.add(id)
  }
 }
 // Dynamics and texture fields have no 25-sample tracks. These mild
 // rest-pose proxies are neutral at the values in the original card.
 function proxy(id,dst,channel,range){
  const v=shapeValues['body'+id],neutral=channel[0]==='S'?1:0;
  add(id,'cf_'+dst,channel,[neutral-range*v,neutral+range*(1-v)])
 }

 // Both sides of the neck rim and both hair roots inherit this same frame.
 drive(0,'height','n_height','Sx Sy Sz',1,null);
 drive(1,'head','s_head','Sx Sy Sz');
 drive(2,'neck','s_neck','Sx Sz',.78);
 drive(3,'bust00_C_size','s_bust00_C','Pz Sx Sy Sz',.65);
 drive(4,'bust00_C_ty','s_bust00_C','Py Pz',.7);
 drive(5,'bust00_C_ry','s_bust00_C','Pz',.7);
 drive(7,'bust00_C_rx','s_bust00_C','Py Pz Rx',.55);
 drive(14,'spine03','s_spine03','Sx',.62);
 drive(15,'spine03','s_spine03','Sz',.7);
 drive(15,'bust00_C_aid03','s_bust00_C','Pz',.7);
 drive(16,'spine02','s_spine02','Sx',.7);
 drive(17,'spine02','s_spine02','Pz Sz',.65);
 drive(18,'spine01','s_spine01','Sx',.52);
 drive(19,'spine01','s_spine01','Pz Sz',.52);
 drive(20,'spine01','s_spine01','Py',.65);
 // The belly has no separate joint in body.glb. Pitching the lower spine
 // and shifting the abdomen avoids stretching the whole upper skeleton.
 drive(21,'berry','s_spine01','Rx Pz',.85);
 drive(21,'spine02_aid_berry','s_spine02','Pz Sz',.65);
 drive(21,'berry','s_waist01','Py Pz',.6);
 drive(22,'waist01','s_waist01','Sx',.75);
 drive(23,'waist01','s_waist01','Pz Sz',.68);
 drive(24,'waist02','s_waist02','Sx',.55);
 drive(25,'waist02','s_waist02','Pz Sz',.55);
 drive(26,'siri','s_siri_C','Pz Sx Sy Sz',.48);
 drive(27,'siri','s_siri_C','Py Rx',.5);

 for(const side of ['L','R']){
  const q='_'+side,mirror=side==='L'?1:-1;
  const pair=(id,source,dst,axes,gain,ref)=>drive(id,source,dst+q,axes,gain,ref);
  // Separate chain length from skin radius. Applying a size scale to
  // cf_t_* would multiply it down the entire chain and detach the garment.
  for(const [n,scale] of [['01',.55],['02',.13],['03',.5]]){
   pair(3,'bust'+n+'_size','t_bust'+n,'Py Pz Rx',.56);
   pair(3,'bust'+n+'_size','s_bust'+n,n==='03'?'Sx Sy':'Sx Sy Sz',scale)
  }
  for(const suffix of ['01','02_root','02_tip']){
   const stem='bnip'+suffix+'_bustsize';
   pair(3,stem+q,'s_'+stem,suffix==='01'?'Pz Sx Sy Sz':suffix==='02_root'?'Pz Sx Sy':'Pz',.5)
  }
  pair(4,'bust_ty','s_bust00','Py Pz',.67);
  pair(5,'bust'+q+'_ry','t_bust01','Ry',.7);
  pair(5,'bust'+q+'_ry','s_bust00','Pz',.7);
  pair(6,'bust'+q+'_tx','t_bust01','Px',.75);
  pair(7,'bust_rx','s_bust00','Py Pz Rx',.72);
  pair(8,'bust_tz','s_bust03','Pz Sz',.63);
  pair(9,'bust01_shape1','s_bust01','Pz Ry',{Pz:.75,Ry:.7*mirror});
  pair(9,'bust02_shape1','s_bust02','Pz Ry',{Pz:.78,Ry:.7*mirror});
  pair(9,'bust03_shape1','s_bust03','Rx',.65);
  pair(10,'bust01_shape2','t_bust01','Py Pz',.65);
  pair(10,'bust01_shape2','s_bust00','Rx',.65);
  pair(10,'bust01_shape3','t_bust01','Rx',.65);
  pair(11,'bnip01','s_bnip01','Sz',.55,0);
  for(const suffix of ['root','tip']){
   const stem='bnip02_'+suffix+'_nipblow';
   pair(11,stem+q,'s_'+stem,'Pz Sx Sy',.55,0)
  }
  pair(12,'bnip02_01_size','s_bnip02_root','Sx Sy',.5);
  pair(12,'bnip02_tip_nipsize'+q,'s_bnip02_tip_nipsize','Sx Sy',.5);
  pair(13,'bnip02_size','s_bnip02_tip','Pz Sx Sy',.6,0);
  // HumanMagicaSpringSetting on p_cf_sv_body_bone_00 assigns the first
  // and second springs to j_bust01 and j_bust02. Only the former has
  // nonzero gravity. These are conservative static response spans, not
  // a claim to reproduce the Unity dynamic integrator.
  proxy(-1,'j_bust01'+q,'Rx',3);
  proxy(-2,'j_bust02'+q,'Rx',5);
  proxy(-3,'j_bust01'+q,'Py',-.006);
  for(const axis of ['Sx','Sy'])proxy(-4,'s_bnip01'+q,axis,.32);

  pair(14,'shoulder'+q+'_aid03','j_shoulder','Px',.63);
  pair(14,'arm'+q+'_aid03','s_arm01','Px',.25);
  pair(15,'bust00_aid03','s_bust00','Pz',.7);
  pair(17,'bust00_aid02','s_bust00','Pz',.7);
  pair(15,'shoulder'+q+'_aid03','s_shoulder01','Sz',.75);
  pair(15,'shoulder'+q+'_aid03','s_shoulder02','Sz',.75);
  pair(24,'thigh01'+q+'_aid','d_thigh01','Px Sx',.6);
  pair(25,'thigh01'+q+'_aid','d_thigh01','Sz',.6);
  pair(26,'siri','s_siri','Pz Sx Sy Sz',.65);
  pair(27,'siri','s_siri','Py Rx',.65);
  pair(28,'thigh01'+q,'s_thigh01','Px Pz Sx Sz',.55);
  pair(28,'thigh02'+q+'_blend01','s_thigh02','Px Sx Sz',.55);
  pair(29,'thigh02'+q+'_blend03','d_thigh02','Sx Sz',.55);
  pair(29,'thigh03'+q,'s_thigh03','Px Pz Sx Sz',.57);
  pair(30,'leg01'+q,'s_leg01','Py Pz Sx Sy Sz',.65);
  pair(30,'leg02_leg1'+q,'s_leg02','Sx Sz',.7);
  pair(31,'leg_knee'+q,'s_knee','Sx Sz',{Sx:.34,Sz:.68});
  pair(32,'leg02_leg3'+q,'d_leg02','Sx Sz',.7);
  pair(32,'leg03','s_leg03','Sx Sz',.58);
  // With the arms lowered the bind distance is the minimum clearance
  // from the sleeveless top. Shortening it further folds the upper arm
  // through the armhole when arm radius and torso width are both high.
  pair(33,'shoulder','j_arm00','Px',.5*mirror,0);
  pair(33,'shoulder','s_shoulder02','Px',.3*mirror);
  pair(34,'shoulder','s_shoulder02','Sx Sy',.6);
  pair(34,'arm1','s_arm01','Sy Sz',.55);
  pair(35,'arm02','s_arm02','Py Pz Sy Sz',.57);
  pair(35,'arm03_blend01','s_arm03','Sy Sz',.6);
  pair(36,'elbo','s_elbo','Sy Sz',{Sy:.4,Sz:.7});
  pair(37,'arm03_blend02','d_arm03','Sy Sz',.55);
  pair(37,'farm01','s_forearm01','Sy Sz',.6);
  pair(37,'farm02_blend01','s_forearm02','Sy Sz',.6);
  pair(38,'farm02_blend03','d_forearm02','Sy Sz',.6);
  pair(38,'farm03','s_forearm03','Sy Sz',.7);
  // The source separates height compensation from the hand slider.
  // The aid sits above the palm, keeping the hand-to-body ratio stable.
  pair(0,'height_aid','s_hand_sub','Sx Sy Sz',1,null);
  pair(39,'hand','s_hand','Sx Sy Sz');
  for(const finger of ['thumb','index','middle','ring','little'])for(const n of ['01','02','03'])
   pair(39,'hand_finger','s_'+finger+n,n==='03'?'Sy Sz':'Sx Sy Sz',.6)
 }
 const axes=new Map();
 for(const rule of bindings){
  const axis=rule.target+'/'+rule.kind+'/'+rule.axis;
  const old=axes.get(axis);
  if(old)rule.mix=old.mix=true;
  else axes.set(axis,rule)
 }
 checkBindings(bindings);
 const params=new Set(bindings.map(b=>b.key));
 assert.equal(used.size,40);assert.equal(params.size,44);
 return {bindings,channelsUsed,report:{parameters:params.size,bindings:bindings.length,retargeted:used.size,
  sources:sources.size,targets:new Set(bindings.map(b=>b.target)).size,
  samplesPerCurve:25,staticProxies:['body-1','body-2','body-3','body-4']}}
}
