const deps=require('../Shared/deps.cjs');
// Exercise the actual preset, skinned buffers and both export paths without WebGL.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {Vector3}=deps('three');
const {unzipSync}=deps('three/addons/libs/fflate.module.js');
const {Assembly}=require('../../SSS/Core/Engine/Assembly/assembly.mjs');
const {piece}=require('../../SSS/Core/Shared/document.mjs');
const {readModel}=require('../../SSS/Core/IO/Models/models.mjs');
const {svsPoses}=require('../../SSS/Core/Engine/Motion/svs-poses.mjs');
const {sha256,optionId}=require('../../SSS/DefaultData/Character/0000/runtime.json');
const root=path.resolve(__dirname,'../..'),lib=path.join(root,'SSS/abdata');
const register=require(lib+'/source/manifests/shirt-hems-0000.json');
const {catalog}=require(lib+'/standard/presets/'+optionId+'.json');
const bundle=fs.readFileSync(lib+'/bundles/'+sha256+'.sss.zip');
const preset=JSON.parse(new TextDecoder().decode(unzipSync(bundle,{filter:f=>f.name==='assembly.json'})['assembly.json']));
const file=id=>new File([fs.readFileSync(lib+'/standard/meshes/'+id)],id);
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const garment=(slot,id)=>({...piece(slot,catalog.find(c=>c.slot===slot&&c.selection===id).p.asset),mode:'skin'});
globalThis.FileReader??=class{async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}};

// Front orthographic depth, 1 mm grid. Restrict candidate faces in bind
// coordinates, then evaluate actual visible triangles in posed world space.
function depth(mesh){
 const {index,attributes:{position:p}}=mesh.geometry,grid=new Map();
 const verts=Array.from({length:p.count},(_,i)=>mesh.getVertexPosition(i,new Vector3()).applyMatrix4(mesh.matrixWorld).multiplyScalar(1000));
 const abdomen=i=>p.getY(i)>.99&&p.getY(i)<1.118&&p.getZ(i)>.015&&Math.abs(p.getX(i))<.105;
 for(let i=0;i<index.count;i+=3){
  const tri=index.array.subarray(i,i+3);
  if(!tri.some(abdomen))continue;
  const [a,b,c]=[...tri].map(j=>verts[j]);
  const u=b.clone().sub(a),v=c.clone().sub(a),det=u.x*v.y-u.y*v.x;
  if(Math.abs(det)<1e-8)continue;
  for(let x=Math.ceil(Math.min(a.x,b.x,c.x));x<=Math.max(a.x,b.x,c.x);x++){
   for(let y=Math.ceil(Math.min(a.y,b.y,c.y));y<=Math.max(a.y,b.y,c.y);y++){
    const s=((x-a.x)*v.y-(y-a.y)*v.x)/det,t=(u.x*(y-a.y)-u.y*(x-a.x))/det;
    if(s<0||t<0||s+t>1)continue;
    const k=y*10000+x;
    grid.set(k,Math.max(a.z+s*u.z+t*v.z,grid.get(k)??-Infinity))
   }
  }
 }
 return grid
}
function clearance(base,hem){
 const skin=depth(base),cloth=depth(hem);
 let samples=0,min=Infinity;
 for(const [k,z] of skin)if(cloth.has(k)){
  min=Math.min(min,cloth.get(k)-z);samples++
 }
 assert.ok(samples>1000,'waist must still have visible body triangles under the shirt');
 assert.ok(min>0,'shirt penetration, minimum separation '+min+' mm');
 return {samples,min}
}
const body=(start,n,v)=>Object.fromEntries(Array.from({length:n},(_,i)=>['body'+(start+i),v]));
const shapes=[{},...Array.from({length:7},(_,i)=>[0,1].map(v=>body(20+i,1,v))).flat(),
 ...[0,.5,1].map(v=>body(20,7,v)),body(0,40,0),body(0,40,1)];

const results=[];
async function verify(a,spec){
 const top=garment('top',spec.selection),bottom=garment('bottom',spec.selection===52?33:18);
 const base={...piece('base',preset.parts[0].asset),position:preset.parts[0].position};
 const doc={...preset,parts:[base,top,bottom,garment('innerBottom',4)],
  bindings:preset.bindings.filter(b=>b.slot==='base'),expressions:[]};
 delete doc.expression;delete doc.resources;
 assert.equal(top.asset,spec.parent);
 await a.sync(doc);
 const mesh=a.units.get('top').node.getObjectByName(spec.replaces),g=mesh.geometry;
 const bodyMesh=a.units.get('base').meshes[0],before=g.attributes.position.array.slice(),index=g.index;
 let releases=0;
 g.addEventListener('dispose',()=>releases++);
 bottom.visible=false;a.apply(doc);
 assert.equal(mesh.userData.hemRenderer,spec.renderer);
 assert.equal(mesh.userData.sourceMeshID,spec.pathID);
 assert.equal(mesh.skeleton.bones.length,spec.bindSlots);
 const loose=g.attributes.position;
 assert.equal(loose.count,spec.vertices);
 assert.equal(g.index.count,spec.triangles*3);
 const glb=file(spec.glb);
 assert.equal(digest(new Uint8Array(await glb.arrayBuffer()))+'.glb',spec.glb);
 const source=await readModel(glb);
 try{
  const other=source.root.getObjectByName(spec.renderer).geometry;
  assert.deepEqual(g.index.array,other.index.array);
  for(const [name,attr] of Object.entries(other.attributes)){
   const actual=g.attributes[name];
   assert.equal(actual.count,attr.count);
   assert.equal(actual.normalized,attr.normalized);
   assert.ok(attr.array.every((v,i)=>Math.abs(v-actual.array[i])<1e-6),name)
  }
 }finally{source.dispose()}
 const baseline=clearance(bodyMesh,mesh);
 let min=baseline.min;
 const cached=releases;
 for(const shape of shapes){
  doc.values={...preset.values,...shape};a.apply(doc);
  min=Math.min(min,clearance(bodyMesh,mesh).min)
 }
 doc.values=preset.values;
 for(const clip of svsPoses){
  doc.clip=clip.id;a.apply(doc);a.sample(clip.duration/2);
  assert.deepEqual(a.warnings,[]);
  min=Math.min(min,clearance(bodyMesh,mesh).min)
 }
 delete doc.clip;
 assert.equal(releases,cached,'parameter and pose edits must not reallocate the hem');
 const bodyIndex=bodyMesh.geometry.index;
 for(let i=0;i<3;i++){
  bottom.visible=true;bottom.hidden=[];a.apply(doc);
  assert.equal(mesh.geometry,g);
  assert.equal(g.index,index);
  assert.deepEqual(g.attributes.position.array,before);
  assert.equal(mesh.userData.hemRenderer,undefined);
  bottom.hidden=[0];a.apply(doc);
  assert.equal(g.attributes.position,loose);
  assert.deepEqual(bodyMesh.geometry.index.array,bodyIndex.array)
 }
 doc.parts=doc.parts.filter(p=>p!==bottom);await a.sync(doc);
 assert.equal(g.attributes.position,loose);
 const exported=await readModel(new File([await a.export('glb')],'roundtrip.glb'));
 try{
  const hem=exported.root.getObjectByName(mesh.name);
  assert.equal(hem.userData.hemRenderer,spec.renderer);
  assert.equal(hem.geometry.index.count,spec.triangles*3);
  assert.equal(hem.skeleton.bones.length,spec.bindSlots)
 }finally{exported.dispose()}
 const obj=await (await a.export('obj')).text();
 const section=obj.split('\no ').find(s=>s.startsWith(mesh.name+'_'));
 assert.equal(section.match(/^f /gm).length,spec.triangles);
 const row={slot:spec.selection,renderer:spec.renderer,samples:baseline.samples,defaultMM:baseline.min,shapes:shapes.length,clips:svsPoses.length,minMM:min};
 results.push(row);console.log(row);
 return ()=>releases
}
(async()=>{
 assert.equal(digest(fs.readFileSync(path.join(root,register.module))),register.sha256);
 const assembly=new Assembly({check(){},file});
 let last,previous;
 try{
  for(const spec of register.parts){
   const released=await verify(assembly,spec);
   if(last)assert.ok(last()>previous,'previous shirt geometry must be disposed');
   last=released;previous=last()
  }
 }finally{assembly.dispose()}
 assert.ok(last()>previous,'last shirt geometry must be disposed');
 if(process.argv.includes('--report')){
  const dir=path.join(root,'Tests/Reports/sss/0000/editor-performance');
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(dir,'shirt-fit.json'),JSON.stringify({module:register.sha256,source:sha256,results},null,2)+'\n')
 }
})().catch(e=>{console.error(e);process.exitCode=1});
