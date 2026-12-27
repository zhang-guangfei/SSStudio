'use strict';
// Index only the signed runtime inputs and its resolved catalog. Do not
// depend on a local file layout or include vertex arrays in the UI payload.
const assert=require('node:assert/strict');
const {unzipSync}=require('three/addons/libs/fflate.module.js');
const {Matrix4,Quaternion,Vector3}=require('three');
const {resourceChannels}=require('../../Core/Shared/document.mjs');
// This reader targets the selected foundation's GLB layout, not arbitrary
// user imports. Refuse unsupported accessors instead of reporting bad counts.
function weights(gl, bin, index, type, ArrayType) {
  const accessor = gl.accessors[index], view = gl.bufferViews[accessor.bufferView];
  assert.equal(accessor.type, 'VEC4');
  assert.equal(accessor.componentType, type);
  assert.ok(!accessor.sparse && !view.byteStride && view.buffer === 0);
  const offset = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  return new ArrayType(bin.buffer, bin.byteOffset + offset, accessor.count * 4);
}

function geometry(gl, bin) {
  const meshes = [], counts = new Map();
  let morphs = 0;
  for (const node of gl.nodes) {
    if (node.mesh == null) continue;
    const mesh = gl.meshes[node.mesh], joints = gl.skins?.[node.skin]?.joints;
    if (joints) for (const joint of joints) if (!counts.has(joint)) counts.set(joint, 0);
    for (const prim of mesh.primitives) {
      assert.equal(prim.mode ?? 4, 4);
      const attr = prim.attributes;
      const vertices = gl.accessors[attr.POSITION].count;
      const triangles = (gl.accessors[prim.indices]?.count ?? vertices) / 3;
      meshes.push({name: mesh.name || node.name, vertices, triangles, material: prim.material});
      morphs += prim.targets?.length ?? 0;
      if (!joints) continue;
      const indices = weights(gl, bin, attr.JOINTS_0, 5123, Uint16Array);
      const values = weights(gl, bin, attr.WEIGHTS_0, 5126, Float32Array);
      assert.ok(indices.length === vertices * 4 && values.length === indices.length && attr.JOINTS_1 == null);
      for (let i = 0; i < values.length; i += 4) {
        for (let k = i; k < i + 4; k++) {
          if (values[k] <= 0) continue;
          // A repeated influence on a vertex still counts as one vertex.
          let prev = i;
          while (prev < k && (indices[prev] !== indices[k] || values[prev] <= 0)) prev++;
          if (prev < k) continue;
          const joint = joints[indices[k]];
          assert.ok(counts.has(joint));
          counts.set(joint, counts.get(joint) + 1);
        }
      }
    }
  }
  const bones = [...counts].filter(([,count]) => count > 0)
    .map(([joint,count]) => ({name: gl.nodes[joint].name, count})).sort((a,b) => b.count - a.count);
  return {meshes, joints: counts.size, bones, morphs};
}

function walk(scene,visit){
 function node(id,parent){
  const n=scene.nodes[id];
  visit(n,id,parent);
  for(const child of n.children??[])node(child,id);
 }
 for(const root of scene.scenes[scene.scene??0].nodes)node(root,null);
}

function headMorphs(scene){
 // Same traversal order as IO/Models/models.mjs. Indices span all head meshes.
 const rows=[];
 walk(scene,n=>{
  if(n.mesh===undefined)return;
  const mesh=scene.meshes[n.mesh];
  for(const primitive of mesh.primitives){
   for(let i=0;i<(primitive.targets?.length??0);i++){
    rows.push({index:rows.length,name:mesh.extras?.targetNames?.[i]??'形态 '+(i+1),mesh:mesh.name??n.name});
   }
  }
 });
 return rows;
}

function bodySkeleton(scene){
 // Assembly.makeUnit also exposes unweighted control pivots above skin joints.
 const joints=new Set(scene.skins.flatMap(s=>s.joints));
 const names=new Set([...joints].map(id=>scene.nodes[id].name));
 const parents=new Map(),world=new Map();
 walk(scene,(n,id,parent)=>{
  parents.set(id,parent);
  const m=new Matrix4();
  if(n.matrix)m.fromArray(n.matrix);
  else m.compose(new Vector3(...(n.translation??[0,0,0])),new Quaternion(...(n.rotation??[0,0,0,1])),
   new Vector3(...(n.scale??[1,1,1])));
  if(parent!=null)m.premultiply(world.get(parent));
  world.set(id,m);
 });
 const controls=new Set(joints);
 for(const joint of joints){
  for(let id=parents.get(joint);id!=null;id=parents.get(id)){
   const {name,extras}=scene.nodes[id];
   if(!names.has(name)&&(extras?.charaAutoJoint===true||/^-?\d{1,19}$/.test(extras?.transformPathID)))
    controls.add(id);
  }
 }
 const rows=[];
 for(const [id,p] of parents){
  if(!controls.has(id))continue;
  let parent=p;
  while(parent!=null&&!controls.has(parent))parent=parents.get(parent);
  rows.push({name:scene.nodes[id].name,parent:scene.nodes[parent]?.name??null,joint:joints.has(id),
   position:new Vector3().setFromMatrixPosition(world.get(id)).toArray()});
 }
 return rows;
}

// Garment chains are local to each garment. Only a string parent in the
// source rig names a body node. One group can use multiple body anchors.
function physicsIndex(physics){
 const rigs={};
 for(const [asset,rig] of Object.entries(physics?.rigs??{})){
  if(!rig.groups.length)continue;
  const anchors=[];
  for(const [,parent] of rig.nodes)anchors.push(typeof parent==='string'?parent:anchors[parent]);
  rigs[asset]=rig.groups.map(g=>({
   type:g.type,collision:g.collision!==false,parents:g.parents,
   anchors:[...new Set(g.nodes.map(n=>anchors[n]))],
   fixed:g.nodes.map((_,i)=>g.parents[i]<0||g.selection?.[i]===2)
  }));
 }
 const colliders=(physics?.colliders??[]).map(({anchor,hit,type,radii})=>({anchor,hit,type,radii}));
 return {rigs,colliders};
}

module.exports=function assetIndex(runtime,looks,wardrobe){
 const files=unzipSync(Buffer.from(runtime,'base64'));
 const doc=JSON.parse(Buffer.from(files['assembly.json']).toString('utf8'));
 const names=new Map(JSON.parse(Buffer.from(files['manifest.json']).toString('utf8')).records.map(r=>[r.id,r.name]));
 // Keep the source filename in the inspector even where the delivery entry
 // uses its content digest as the download name.
 for(const part of wardrobe?.parts??[])for(const material of part.materials)
  for(const {id,source} of Object.values(material.textures))if(source&&!names.has(id))names.set(id,source.split('/').pop());
 function read(id,folder){
  const entry=looks.files[id];
  if(entry)return entry.readBytes?entry.readBytes():Buffer.from(entry.content,'base64');
  return Buffer.from(files[folder+'/'+id])
 }
 const textures={},models={},skeleton=[],morphs=[];
 const coverage=Object.fromEntries((looks.coverage?.rules??[]).map(r=>[r.asset,r.removed]));
 const runtimeParts=doc.parts.filter(p=>['base','head'].includes(p.slot));
 const catalog=[...looks.catalog,...runtimeParts.map(p=>({p}))];
 for(const {p} of catalog){
  const {asset:id}=p;
  for(const material of Object.values(p.materials)){
   for(const key of resourceChannels){
    const tex=material[key];
    if(!tex||textures[tex])continue;
    const png=read(tex,'textures');
    assert.equal(png.toString('hex',0,8),'89504e470d0a1a0a');
    textures[tex]={name:names.get(tex)||looks.files[tex].name,width:png.readUInt32BE(16),height:png.readUInt32BE(20),
     bytes:png.length,hasAlpha:[4,6].includes(png[25])}
   }
  }
  if(models[id])continue;
  const bytes=read(id,'models'),end=20+bytes.readUInt32LE(12);
  const gl=JSON.parse(bytes.toString('utf8',20,end)),bin=bytes.subarray(end+8);
  if(runtimeParts.includes(p)){
   skeleton.push(...bodySkeleton(gl).map(row=>({...row,slot:p.slot})));
   if(p.slot==='head')morphs.push(...headMorphs(gl));
   for(const rule of gl.asset.extras?.charaAutoCoverage?.rules??[])coverage[rule.asset]=rule.removed;
  }
  models[id]={file:names.get(id)||looks.files[id].name,...geometry(gl,bin),
   materials:gl.materials.map(m=>({
    name:m.name,metalness:m.pbrMetallicRoughness?.metallicFactor,roughness:m.pbrMetallicRoughness?.roughnessFactor,
    opacity:m.pbrMetallicRoughness?.baseColorFactor?.[3],alphaMode:m.alphaMode?.toLowerCase(),
    alphaTest:m.alphaCutoff,normalScale:m.normalTexture?.scale,side:m.doubleSided?2:0
   }))}
 }
 const rigPhysics=physicsIndex(looks.physics);
 for(const [id,groups] of Object.entries(rigPhysics.rigs)){
  const rig=looks.physics.rigs[id];
  for(const [i,g] of groups.entries())g.names=rig.groups[i].nodes.map(n=>rig.nodes[n][0])
 }
 return {models,textures,skeleton,morphs,coverage,rigPhysics}
}
