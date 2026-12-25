// Compile the static layers of preset 00 into the head's UV0 atlas so the
// same surface is available in Three.js and in a portable, editable GLB.
const {PNG}=require('pngjs');
const assert=require('node:assert/strict');
const {preflight}=require('../../Core/IO/Models/models.mjs');
const {faceMap}=require('../../Core/Engine/Face/face-layers.mjs');
module.exports=function compile(glb,read,skin,makeup){
 const g=preflight(glb),m=g.meshes[0].primitives[0];
 assert.equal(g.meshes[0].name,'cf_O_face');
 function values(id,Type,width){
  const a=g.accessors[id],v=g.bufferViews[a.bufferView];
  assert.ok(!v.byteStride&&a.count*width*Type.BYTES_PER_ELEMENT===v.byteLength);
  return new Type(glb.buffer,glb.byteOffset+28+glb.readUInt32LE(12)+(v.byteOffset||0)+(a.byteOffset||0),a.count*width)
 }
 const tri=values(m.indices,Uint16Array,1);
 const [uv,cheek,nose,lip]=[0,1,2,3].map(i=>values(m.attributes['TEXCOORD_'+i],Float32Array,2));
 return PNG.sync.write(faceMap({tri,uv,cheek,nose,lip},k=>PNG.sync.read(read(k)),skin,makeup))
}
