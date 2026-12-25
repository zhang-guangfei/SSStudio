// Non-character test solids, built in memory and never written to the production library.
const T=require('three');
const {deflateSync,crc32}=require('node:zlib');
function chunk(id,data){
 const b=Buffer.alloc(12+data.length);b.writeUInt32BE(data.length);b.write(id,4);data.copy(b,8);
 b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b
}
function swatch(alt=240){
 const header=Buffer.alloc(13);header.writeUInt32BE(16,0);header.writeUInt32BE(16,4);header[8]=8;header[9]=2;
 const rows=[];
 for(let y=0;y<16;y++){
  rows.push(0);
  for(let x=0;x<16;x++){
   const v=x===0||y===0||x===15||y===15?200:((x>>2)+(y>>2))%2?255:alt;
   rows.push(v,v,v)
  }
 }
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(Buffer.from(rows))),chunk('IEND',Buffer.alloc(0))])
}
const png=swatch(218);
function fixture({height=.4,binary=true,color=[.05,.55,.5,1],offset=0,external=false,light=true,uvSets=1}={}){
 const bin=[],bufferViews=[],accessors=[];
 let length=0;
 function add(data,target){
  const bytes=Buffer.from(data.buffer,data.byteOffset,data.byteLength);
  const i=bufferViews.push({buffer:0,byteOffset:length,byteLength:bytes.byteLength,target})-1;
  const pad=(-bytes.byteLength)&3;
  bin.push(bytes,Buffer.alloc(pad));length+=bytes.length+pad;return i
 }
 function attr(data,type,n,bounds={},target=34962){
  return accessors.push({bufferView:add(data,target||undefined),componentType:data instanceof Uint16Array?5123:5126,count:data.length/n,type,...bounds})-1
 }
 const g=new T.BoxGeometry(1.15,.95,.82);
 g.translate(0,.475+offset,0);g.computeBoundingBox();
 const {position,normal,uv}=g.attributes;
 const w=[],j=[],key=[];
 for(let i=0;i<position.count;i++){
  const high=position.getY(i)>.45+offset;
  w.push(1,0,0,0);j.push(high?1:0,0,0,0);
  key.push(high?position.getX(i)*-.25:0,high?.32:0,0)
 }
 const attributes={
  POSITION:attr(position.array,'VEC3',3,{min:g.boundingBox.min.toArray(),max:g.boundingBox.max.toArray()}),
  NORMAL:attr(normal.array,'VEC3',3),TEXCOORD_0:attr(uv.array,'VEC2',2),
  JOINTS_0:attr(new Uint16Array(j),'VEC4',4),WEIGHTS_0:attr(new Float32Array(w),'VEC4',4)
 };
 for(let i=1;i<uvSets;i++){
  const layer=Float32Array.from(uv.array,(v,j)=>(v*3+i+(j%2))/10)
  attributes['TEXCOORD_'+i]=attr(layer,'VEC2',2)
 }
 const indices=attr(g.index.array,'SCALAR',1,{},34963);
 const morph=attr(new Float32Array(key),'VEC3',3,{min:[-.14375,0,0],max:[.14375,.32,0]});
 const ib=attr(new Float32Array([...new T.Matrix4().elements,...new T.Matrix4().makeTranslation(0,-height,0).elements]),'MAT4',16,{},null);
 const time=attr(new Float32Array([0,.5,1]),'SCALAR',1,{min:[0],max:[1]},null);
 const output=attr(new Float32Array([0,.95,0]),'SCALAR',1,{},null);
 const data={
  asset:{version:'2.0',generator:'charaAuto QA'},scene:0,scenes:[{nodes:[0,2,...(light?[3]:[])]}],
  nodes:[{name:'Origin',children:[1]},{name:'Pivot',translation:[0,height,0]},{name:'Gauge',mesh:0,skin:0}],
  meshes:[{name:'Gauge',weights:[0],extras:{targetNames:['Taper']},primitives:[{attributes,indices,material:0,targets:[{POSITION:morph}]}]}],
  skins:[{name:'TestBinding',joints:[0,1],skeleton:0,inverseBindMatrices:ib}],
  materials:[{name:'Glaze',pbrMetallicRoughness:{baseColorFactor:color,baseColorTexture:{index:0},metallicFactor:0,roughnessFactor:.5}}],
  animations:[{name:'Pulse',channels:[{sampler:0,target:{node:2,path:'weights'}}],samplers:[{input:time,output,interpolation:'LINEAR'}]}],
  images:[{mimeType:'image/png',bufferView:add(swatch())}],textures:[{source:0}],accessors,bufferViews,buffers:[{byteLength:length}]
 };
 if(light){
  data.nodes.push({name:'Bulb',translation:[1,2,1.5],extensions:{KHR_lights_punctual:{light:0}}});
  data.extensionsUsed=['KHR_lights_punctual'];
  data.extensions={KHR_lights_punctual:{lights:[{type:'point',intensity:1.1,color:[1,1,1]}]}}
 }
 const body=Buffer.concat(bin);
 if(!binary){
  data.buffers[0].uri=external?'https://example.invalid/data.bin':'data:application/octet-stream;base64,'+body.toString('base64');
  return Buffer.from(JSON.stringify(data))
 }
 const json=Buffer.from(JSON.stringify(data)),n=(json.length+3)&~3,glb=Buffer.alloc(28+n+body.length,32);
 for(const [i,v] of [[0,0x46546c67],[4,2],[8,glb.length],[12,n],[16,0x4e4f534a],[20+n,body.length],[24+n,0x004e4942]])glb.writeUInt32LE(v,i);
 json.copy(glb,20);body.copy(glb,28+n);
 return glb
}
const triangle=Buffer.from('o Marker\nv -.25 .55 0\nv .25 .55 0\nv 0 .92 .05\nvt 0 0\nvt 1 0\nvt .5 1\nf 1/1 2/2 3/3\n');
module.exports={fixture,png,triangle}
