// Run with node Tests/Assets/female-library.cjs. All asset and card writes stay in memory.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const s=require('../../SSS/editor-inputs.cjs').selectedFoundation(),l=s.looks;
globalThis.__CA_START__=s;
const {defaultSV,readCard,saveGameCard}=require('../../SSS/Core/IO/Cards/cards.mjs')
const {empty,references}=require('../../SSS/Core/Shared/document.mjs')
const {readModel}=require('../../SSS/Core/IO/Models/models.mjs')
const {syncNails,bodyStamps}=require('../../SSS/Core/Engine/Body/makeup.mjs')
const doc={...empty(),sv:defaultSV(s)};
assert.equal(Object.keys(l.female.paint).length,71);
assert.equal(Object.keys(l.female.layouts).length,18);
assert.equal(Object.keys(l.eyePresets).length,13);
const source=id=>l.files[id]?.readBytes?.()??fs.readFileSync(path.join(__dirname,'../../SSS/abdata/standard',id.endsWith('glb')?'meshes':'textures',id))
const model=async id=>readModel(new File([source(id)],id))
;(async()=>{
const hair=l.catalog.filter(r=>['front','back','side','otherHair'].includes(r.slot));
console.log('hair',hair.length,'id pairs',new Set(hair.map(r=>r.slot+'/'+r.selection)).size)

for(const [slot,n] of Object.entries({front:45,back:44,side:11,otherHair:15})){
 const rows=hair.filter(r=>r.slot===slot);
 assert.equal(rows.length,n);assert.equal(new Set(rows.map(r=>r.selection)).size,n)
}
// Use PNG decoding in place of the browser Image class. This checks the
// actual Three.js graph and bindings, without opening a WebGL context.
const {PNG}=require('../../SSS/node_modules/pngjs')
const {Assembly}=require('../../SSS/Core/Engine/Assembly/assembly.mjs')
const {piece}=require('../../SSS/Core/Shared/document.mjs')
const {dress}=require('../../SSS/Core/Engine/Clothes/wardrobe.mjs')
const {createHash}=require('crypto');
const checkedImages=new Map();
globalThis.Image=class{async decode(){
 const response=await fetch(this.src),data=Buffer.from(await response.arrayBuffer());
 const id=createHash('sha256').update(data).digest('hex')
 if(!checkedImages.has(id)){
  let {width,height}=PNG.sync.read(data);checkedImages.set(id,{width,height})
 }
 const {width,height}=checkedImages.get(id);this.naturalWidth=this.width=width;this.naturalHeight=this.height=height
}}
const store={assets:new Map(),file:id=>new File([source(id)],id),check:d=>{for(let id of references(d))assert(store.assets.has(id),id)},
 async prepare(file,kind){const id=createHash('sha256').update(Buffer.from(await file.arrayBuffer())).digest('hex')+(kind==='model'?'.glb':'.png');return {record:{id}}},
 async register({record}){store.assets.set(record.id,record);return {record}},
 async add(file,kind){return this.register(await this.prepare(file,kind))}}
const a=new Assembly(store,l);
for(let id of references({parts:hair.filter(r=>r.default).map(r=>r.p)}))if(!l.files[id])store.assets.set(id,{id})
store.assets.set(l.base,{id:l.base});
const base=piece('base',l.base);doc.parts.push(base);
const reference=defaultSV(s);
let passed=0;
for(const r of hair){
 doc.parts=[base];await dress(doc,r.slot,r,s,store,reference)
 await a.sync(doc);a.apply(doc)
 a.group.updateMatrixWorld(true);
 const u=a.units.get(r.slot)
 assert(u.meshes.length>=2);
 for(let m of u.meshes){
  assert(m.matrixWorld.elements.every(Number.isFinite));if(m.isSkinnedMesh){m.skeleton.update();assert(m.skeleton.boneMatrices.every(Number.isFinite))}
 }
 passed++
}
console.log('assembly passed',passed,checkedImages.size);
const {applySvsPose,svsPoses}=require('../../SSS/Core/Engine/Motion/svs-poses.mjs')
const {motions,posePresets}=require('../../SSS/Core/Engine/Motion/motion-data.mjs')
const {applyFacials,facialGroups,facialSourceIds,facialBlink}=require('../../SSS/Core/Engine/Expression/face-pose.mjs')
const {updateGagEyes}=require('../../SSS/Core/Engine/Expression/gag-eyes.mjs')
console.log('poses loaded',svsPoses.map(c=>c.sourceId),'custom',motions.length,posePresets.length)
const body=a.units.get('base')
for(const track of svsPoses){
 for(const t of [0,.25,.85]){
  assert(applySvsPose(body,track.id,track.duration*t));assert([...body.rest.keys()].every(b=>b.quaternion.toArray().every(Number.isFinite)))
 }
}
for(const {asset} of s.looks.heads){
 const head=await model(asset);
 const meshes=[];
 head.root.traverse(n=>{if(n.isMesh)meshes.push(n)});
 const unit={id:asset,source:head,meshes};
 const fake={units:new Map([['head',unit]]),doc:{},expressionRestore:[]};
 for(const [group,list] of Object.entries(facialGroups)){
  assert.equal(list.length,{brow:11,eyes:25,mouth:28}[group]);
  assert.deepEqual([...facialSourceIds[group]].sort((a,b)=>a-b),list.map((_,i)=>i));
  const selections=new Set()
  for(const [n,name] of list.entries()){
   fake.doc.facials={[group]:n,eyeOpen:.83,mouthOpen:.5};fake.expressionRestore.length=0;
   const eye=facialSourceIds.eyes[fake.doc.facials.eyes??0];
   for(const mesh of meshes)mesh.visible=true;
   updateGagEyes(unit,l.gagEyes,eye,false);
   applyFacials(fake);
   assert.equal(unit.gagActive,eye>=12);
   let effect='';
   if(unit.gagActive){
    const {mesh,normal,animate}=unit.gag;
    assert(normal.length>=4&&normal.every(m=>m.visible===(eye===22)));
    assert.equal(facialBlink(unit,fake.doc.facials).length,0);
    effect=mesh.material.map.name;
    assert.equal(!!animate,[18,21,22].includes(eye));
    if(animate){
     const uv=mesh.geometry.attributes.uv.array,start=uv.slice();
     animate(.25);assert.notDeepEqual(uv,start);
     animate(0);assert.deepEqual(uv,start)
    }
   }
   const targets=head.morphs.filter(t=>t.value>0).map(t=>t.name+'='+t.value).join('/');
   selections.add(targets+effect);
   if(eye===2||eye===3||eye===10||eye===11)
    assert(facialBlink(unit,fake.doc.facials).some(({m,closed})=>m.name==='face.eye_f00_egao_cl'&&closed===1))
  }
  assert.equal(selections.size,list.length,group+' channel collision')
 }
 unit.gag.dispose();
 head.dispose()
}
for(let i=0;i<4;i++){
 doc.sv.body.handNailId=i;syncNails(a,doc);
 assert.equal(body.nails.size,2)
 for(const {mesh} of body.nails.values()){
  const {position,skinIndex,skinWeight}=mesh.geometry.attributes;
  assert.equal(position.count,skinIndex.count);assert.equal(position.count,skinWeight.count);
  for(let v=0;v<skinWeight.count;v++){
   const sum=skinWeight.getX(v)+skinWeight.getY(v)+skinWeight.getZ(v)+skinWeight.getW(v);
   assert(Math.abs(sum-1)<.0001)
  }
 }
}
a.dispose();doc.parts=[];

for(let i=0;i<3;i++){
 const sv=defaultSV(s,i);
 Object.assign(sv.body,{paint1Id:78,paint1Color:'#9a109b',paint1LayoutId:17,paint2Id:1,paint3Id:3,handNailId:2,footNailGloss:.25});
 Object.assign(sv.face,{detailId:1,foregroundEyes:0});Object.assign(sv.slots.front,{id:44,useInner:true,accessoryColor1:'#534eef'});
 let current=await readCard(await saveGameCard({...doc,sv},null,s));
 assert.equal(current.sv.body.paint1Id,78);assert.equal(current.sv.body.paint1LayoutId,17)
 assert.equal(current.sv.slots.front.id,44);assert.equal(current.sv.slots.front.accessoryColor1,'#534eef');
 assert.equal(current.sv.body.handNailId,2);assert.equal(current.sv.body.footNailGloss,.25);
 assert.equal(current.sv.face.detailId,1);assert.equal(bodyStamps(current.sv.body,l.female).length,3)
 assert.equal(current.sv.face.foregroundEyes,0);assert.equal(current.sv.slots.front.useInner,true)
}
console.log('cards ok')

})().catch(e=>{console.error(e);process.exitCode=1})
