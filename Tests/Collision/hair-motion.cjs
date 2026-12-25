const deps=require('../Shared/deps.cjs');
// Independently count skinned hair vertices in a shoulder capsule before/after correction.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {createHash}=require('node:crypto');
const {Vector3,MathUtils}=deps('three');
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
const {svsPoses}=require('../../SSS/Core/Engine/Motion/svs-poses.mjs');
const {motions,posePresets}=require('../../SSS/Core/Engine/Motion/motion-data.mjs');
const hSlots=['back','side','front','otherHair'];
const hairs=[...Object.entries(manifest('hair').parts).map(([slot,p])=>({...p,slot})),...manifest('wardrobe').parts.filter(p=>hSlots.includes(p.slot))];
for(const h of hairs)files.set(h.glb,read('standard/meshes/'+h.glb));
const socket=h=>({...piece(h.slot,h.glb),mode:'socket',anchor:'cf_s_headlink',position:h.position});
const upper=c=>({...piece(c.slot,c.asset),mode:'skin'});
const basePart=piece('base',base);
const full=process.argv.includes('--all-tops');
const allTops=clothes.filter(c=>c.slot==='top'||full&&c.slot==='innerTop');
const batches=[];
for(const h of hairs){
 let batch=batches.find(row=>row.every(p=>p.slot!==h.slot));
 if(!batch){batch=[];batches.push(batch)}
 batch.push(h)
}
const extreme=[
 {headRoll:24},{headRoll:-24},{headPitch:32,headYaw:-52,headRoll:-24},{headPitch:-26,headYaw:52,headRoll:24}
];
const frames=[...svsPoses.map(({id,duration})=>({label:id,clip:id,t:duration*.5})),
 ...motions.map(({id,duration})=>({label:id,id,t:duration*(id==='look'?.25:.5)})),
 ...posePresets.map(({id,pose})=>({label:id,pose})),...extreme.map((pose,i)=>({label:'extreme'+i,pose}))];
const shapes={default:{},narrow:{body0:.12,body14:.10,body16:.10,body18:.12,body22:.08},wide:{body0:.94,body14:.93,body16:.9,body18:.94,body22:.96}};
function measure(batch){
 const rig=assembly.units.get('base').names;
 const inv=rig.get('cf_j_spine03').matrixWorld.clone().invert(),v=new Vector3();
 const at=k=>rig.get('cf_j_arm00_'+k).getWorldPosition(new Vector3()).applyMatrix4(inv);
 const l=at('L'),r=at('R');
 return batch.map(h=>{
  const mesh=assembly.units.get(h.slot).meshes[0];
  let hits=0,vertices=mesh.geometry.attributes.position.count;
  const xform=inv.clone().multiply(mesh.matrixWorld);
  for(let i=0;i<vertices;i++){
   mesh.getVertexPosition(i,v).applyMatrix4(xform);
   const t=MathUtils.clamp((v.x-r.x)/(l.x-r.x),0,1);
   const dx=v.x-MathUtils.lerp(r.x,l.x,t),dy=v.y-MathUtils.lerp(r.y,l.y,t),dz=v.z-MathUtils.lerp(r.z,l.z,t);
   const dist=(dx/.032)**2+(dy/.030)**2+(dz/.041)**2;
   if(!Number.isFinite(dist))throw Error('non-finite hair');
   if(dist<1)hits++
  }
  return hits
 })
}
async function run(){
 const total=()=>({cases:0,before:0,after:0,improved:0,worse:0,unchanged:0});
 const report={scope:'每个发件取主网格的全部顶点。统计进入 32 × 30 × 41 mm 半径的肩部椭圆胶囊的顶点次数。仍需另测可见穿插和实际衣物相交。'+(full?'每种发件轮流装配所有上装和内搭上装。':'各批次按轮换选择上装。'),samples:frames.map(({label,t=0})=>[label,t]),extreme,shapes,counts:total(),tops:{},byHair:{},byPose:{},byShape:{},regressions:[]};
 function add(r,b,a){r.cases++;r.before+=b;r.after+=a;r[b>a?'improved':b<a?'worse':'unchanged']++}
 for(const [i,batch] of batches.entries())for(const [j,[shape,values]] of Object.entries(shapes).entries())
 for(const wear of full?allTops:[allTops[(i*3+j)%allTops.length]]){
  const top=wear.slot+'/'+wear.selection;
  doc.parts=[basePart,upper(wear),...batch.map(socket)];
  doc.values={...shapeValues,'body.pose':1,...values};
  delete doc.clip;doc.motion={};doc.pose={};
  await assembly.sync(doc);
  assert.deepEqual(assembly.warnings,[]);
  for(const {label,clip,pose={},id='',t=0} of frames){
   doc.pose=pose;if(clip)doc.clip=clip;else delete doc.clip;
   const [before,after]=[false,true].map(physics=>{
    doc.motion={physics,id};assembly.apply(doc);assembly.sample(t);
    return measure(batch)
   });
   batch.forEach(({slot,selection},k)=>{
    if(before[k]<after[k])report.regressions.push({slot,selection,top,shape,label,before:before[k],after:after[k]});
    for(const row of [report.counts,report.byHair[slot+'/'+selection]??=total(),report.byPose[label]??=total(),report.tops[top]??=total(),report.byShape[shape]??=total()])add(row,before[k],after[k])
   })
  }
 }
 assert.equal(Object.keys(report.byHair).length,hairs.length);
 assert.ok(report.counts.after<report.counts.before);
 assert.equal(report.counts.cases,hairs.length*frames.length*Object.keys(shapes).length*(full?allTops.length:1));
 fs.writeFileSync(path.join(__dirname,'../../Tests/Reports/sss/0000/',full?'hair-motion-all.json':'hair-motion.json'),JSON.stringify(report,null,2)+'\n');
 console.log('PASS',Object.keys(report.byHair).length,'hair parts',Object.keys(report.tops).length,'tops',report.counts)
}
run().finally(()=>assembly.dispose()).catch(e=>{console.error(e);process.exitCode=1});
