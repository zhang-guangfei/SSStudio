// Geometry-only checks on the original registered glTF. No material or camera.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const id='f08733fcd406451f068a3f9a57b657d26029c4ffc7859def428a543307f3b378.glb';
const row={name:'neck',kind:'body'},frame={rows:[row],shadow:{}};

function edgesOf(geometry){
 const idx=geometry.index.array,edges=new Map();
 for(let i=0;i<idx.length;i++){
  const a=idx[i],b=idx[i%3===2?i-2:i+1],k=Math.min(a,b)*65536+Math.max(a,b);
  edges.set(k,(edges.get(k)??0)+1)
 }
 return edges
}
function validate(src,dst,V){
 const a=src.attributes,b=dst.attributes,n=a.position.count,count=b.position.count;
 assert.ok(count>n);
 assert.equal(dst.index.count-src.index.count,(count-n)*6);
 for(const [k,v] of Object.entries(a)){
  assert.equal(b[k].count,count);
  assert.equal(b[k].normalized,v.normalized);
  assert.deepEqual(b[k].array.subarray(0,v.array.length),v.array,k)
 }
 const oldEdges=edgesOf(src),newEdges=edgesOf(dst);
 const boundary=edges=>[...edges].filter(([,v])=>v===1).map(([k])=>k).sort((a,b)=>a-b);
 assert.deepEqual(boundary(newEdges),boundary(oldEdges),'seams and clothing cuts');
 const halves=Array.from({length:count-n},()=>[]);
 for(const [key,uses] of newEdges){
  const i=Math.floor(key/65536),j=key%65536;
  assert.ok(uses<=2&&j<count);
  if(i<n&&j>=n)halves[j-n].push(i)
 }
 const get=(attr,i)=>new V().fromBufferAttribute(attr,i);
 function face(g,i){
  const x=g.index.array,p=g.attributes.position,o=get(p,x[i]);
  return get(p,x[i+1]).sub(o).cross(get(p,x[i+2]).sub(o))
 }
 let cursor=0;
 for(let i=0;i<src.index.count;i+=3){
  const normal=face(src,i);
  let faces=1;
  for(let t=0;t<3;t++){
   const x=src.index.array[i+t],y=src.index.array[i+(t+1)%3];
   if(!newEdges.has(Math.min(x,y)*65536+Math.max(x,y)))faces++
  }
  for(let j=0;j<faces;j++,cursor+=3)assert.ok(normal.dot(face(dst,cursor))>0,'winding at '+i)
 }
 assert.equal(cursor,dst.index.count);
 let max=0;
 for(let k=n;k<count;k++){
  const orig=halves[k-n];
  // The two endpoints share the midpoint UV. A third adjacent original
  // vertex may come from the diagonal of a partially subdivided triangle.
  const i=orig.find(i=>orig.some(j=>i!==j&&midpoint(i,j)));
  const j=orig.find(j=>i!==j&&midpoint(i,j));
  function midpoint(i,j){
   return oldEdges.has(Math.min(i,j)*65536+Math.max(i,j))&&
    Math.abs(.5*(a.uv.getX(i)+a.uv.getX(j))-b.uv.getX(k))<1e-7&&
    Math.abs(.5*(a.uv.getY(i)+a.uv.getY(j))-b.uv.getY(k))<1e-7
  }
  assert.ok(i!=null&&j!=null,'UV interpolation');
  const p=get(a.position,i).lerp(get(a.position,j),.5);
  max=Math.max(max,p.distanceTo(get(b.position,k)));
  assert.ok(Math.abs(get(b.normal,k).length()-1)<1e-6);
  assert.ok(Math.abs(get(b.tangent,k).length()-1)<1e-6);
  const boneWeights=new Map();
  function add(attrs,v,scale){
   for(let t=0;t<4;t++){
    const bone=attrs.skinIndex.getComponent(v,t),w=attrs.skinWeight.getComponent(v,t);
    boneWeights.set(bone,(boneWeights.get(bone)||0)+scale*w)
   }
  }
  add(a,i,.5);add(a,j,.5);add(b,k,-1);
  assert.ok([...boneWeights.values()].every(w=>Math.abs(w)<1e-6),'skinning');
  if(src.morphAttributes.position){
   const delta=src.morphAttributes.position[0];
   assert.ok(get(delta,i).lerp(get(delta,j),.5).distanceTo(get(dst.morphAttributes.position[0],k))<1e-7)
  }
 }
 assert.ok(max<=.001201&&max>.0005);
 return {triangles:dst.index.count/3,added:count-n,maximumMm:max*1000}
}
async function run(){
 const {loadDependency}=await import('../../SSS/Tools/Dependencies.mjs');
 const {GLTFLoader}=await loadDependency('three/addons/loaders/GLTFLoader.js');
 const {Vector3,BufferAttribute}=await loadDependency('three');
 const {bindPortrait}=await import('../../SSS/Shaders/SVS/Shared/mesh.mjs');
 const data=fs.readFileSync(path.resolve(__dirname,'../../SSS/abdata/standard/meshes',id));
 const {scene}=await new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),'');
 const body=scene.getObjectByName('o_body'),src=body.geometry,index=src.index;
 const pass=bindPortrait({units:new Map([['base',{id,meshes:[body]}]])},frame);
 const get=()=>pass.object(row);
 assert.equal(get(),body);
 pass.sync(true);
 const proxy=get(),surface=proxy.geometry;
 assert.notEqual(proxy,body);
 const full=validate(src,surface,Vector3);
 scene.position.set(1,2,3);
 body.skeleton.bones[0].position.y+=.02;
 scene.updateMatrixWorld(true);
 pass.sync(true);
 assert.equal(get().geometry,surface);
 assert.equal(proxy.skeleton,body.skeleton);
 assert.ok(proxy.matrixWorld.equals(body.matrixWorld));
 assert.ok(proxy.getVertexPosition(5,new Vector3()).equals(body.getVertexPosition(5,new Vector3())));
 pass.sync(false);assert.equal(get(),body);
 pass.sync(true);assert.equal(get().geometry,surface);
 let disposed=0;
 surface.addEventListener('dispose',()=>disposed++);
 // Simulate the host coverage pass replacing only its index buffer.
 src.setIndex(new BufferAttribute(index.array.slice(0,18000),1));
 src.morphAttributes.position=[src.attributes.position.clone()];
 src.morphTargetsRelative=true;
 body.updateMorphTargets();body.morphTargetInfluences[0]=.15;
 pass.sync(true);
 assert.equal(disposed,1);
 assert.equal(proxy.morphTargetInfluences,body.morphTargetInfluences);
 assert.equal(proxy.geometry.morphTargetsRelative,true);
 const cut=validate(src,proxy.geometry,Vector3);
 const before=proxy.geometry;
 src.attributes.position.needsUpdate=true;
 pass.sync(true);assert.notEqual(proxy.geometry,before);
 src.setIndex(index);
 pass.sync(true);assert.equal(proxy.geometry.index.count,surface.index.count);
 proxy.geometry.addEventListener('dispose',()=>disposed++);
 pass.dispose();pass.dispose();
 assert.equal(disposed,2);
 assert.equal(body.geometry,src);assert.equal(body.geometry.index,index);
 console.log('PASS SVS close body surface',{full,cut})
}
run().catch(e=>{console.error(e);process.exitCode=1})
