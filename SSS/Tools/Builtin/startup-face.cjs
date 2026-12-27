// Bake only the startup appearance. Keep the runtime's reference maps intact.
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {PNG}=require('pngjs');
const {archive}=require('../../Core/IO/Packages/runtime-package.mjs');
const {preflight}=require('../../Core/IO/Models/models.mjs');
const {defaultSV}=require('../../Core/IO/Cards/cards.mjs');
const {faceLayers,facePainter}=require('../../Core/Engine/Character/styles.mjs');
const {faceMap}=require('../../Core/Engine/Face/face-layers.mjs');
const defaults=require('../../DefaultData/Character/0000/character.json');

function projection(bytes){
 const model=preflight(bytes);
 const face=model.meshes.find(m=>m.name==='cf_O_face').primitives[0];
 const bin=bytes.byteOffset+28+new DataView(bytes.buffer,bytes.byteOffset).getUint32(12,true);
 function values(index,Type,width,component){
  const a=model.accessors[index],v=model.bufferViews[a.bufferView];
  assert.ok(!v.byteStride&&a.componentType===component&&a.count*width*Type.BYTES_PER_ELEMENT===v.byteLength);
  return new Type(bytes.buffer,bin+(v.byteOffset||0)+(a.byteOffset||0),a.count*width)
 }
 const tri=values(face.indices,Uint16Array,1,5123);
 const [uv,cheek,nose,lip]=[0,1,2,3].map(i=>values(face.attributes['TEXCOORD_'+i],Float32Array,2,5126));
 return {tri,uv,cheek,nose,lip}
}

function encode(image){
 const png=PNG.sync.write(image,{filterType:1,deflateStrategy:0,deflateLevel:6});
 return {content:png.toString('base64'),id:createHash('sha256').update(png).digest('hex')+'.png'}
}

module.exports=function startupFace(start){
 const masks=start?.looks?.masks,cheek=defaults.cheekId??1;
 if(!start?.runtime||!start.svCard||!masks||!start.maker&&!masks.cheek?.[cheek])return;
 const files=archive(Buffer.from(start.runtime,'base64'),true);
 const doc=JSON.parse(new TextDecoder().decode(files['assembly.json']));
 if(doc.library?.id!=='samples-0000'||doc.parts.find(p=>p.slot==='head')?.asset!==start.looks.head)return;
 const geometry=projection(files['models/'+start.looks.head]);
 const project=(...args)=>faceMap(geometry,...args);
 const reference={...doc.sv,width:start.looks.values['face-1'],height:start.looks.values['face-2']};
 // Earlier native projects reference this exact PNG by content hash.
 let previous;
 if(masks.cheek?.[cheek]){
  const sv=defaultSV(start,defaults.coordinate);
  sv.face.cheekId=cheek;
  previous=encode(facePainter(start,sv,reference)('face',project))
 }
 if(!start.maker)return previous;
 const missing=[];
 const sv=defaultSV(start.maker,defaults.coordinate);
 const render=facePainter(start,sv,reference,missing);
 const [face,...layers]=faceLayers.map(key=>encode(render(key,project)));
 assert.deepEqual(missing,[],'Missing masks in the startup appearance');
 const appearance={face:sv.face,body:{skinMainColor:sv.body.skinMainColor}};
 return {...face,layers,previous,appearance}
};
