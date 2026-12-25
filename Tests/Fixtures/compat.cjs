// Synthetic, non-image-character interoperability fixture. Created only in RAM.
const {png}=require('./fixtures.cjs');
const join=parts=>Buffer.concat(parts);
const byte=v=>Buffer.from([v]);
function n32(n){const b=Buffer.alloc(4);b.writeUInt32LE(n);return b}
function m16(n){const b=Buffer.alloc(2);b.writeUInt16BE(n);return b}
function float(n){const b=Buffer.alloc(5);b[0]=0xca;b.writeFloatBE(n,1);return b}
const block=data=>join([n32(data.length),data]);
const str=s=>join([byte(Buffer.byteLength(s)),Buffer.from(s)]);
function encode(v){
 if(v===true||v===false)return byte(v?0xc3:0xc2);
 if(typeof v==='number'){
  if(v<128)return byte(v);
  return join([byte(0xcd),m16(v)])
 }
 if(typeof v==='string'){
  const b=Buffer.from(v);
  return join([byte(0xa0+b.length),b])
 }
 if(Buffer.isBuffer(v))return join([byte(0xc5),m16(v.length),v]);
 if(Array.isArray(v))return join([v.length<16?byte(0x90+v.length):join([byte(0xdc),m16(v.length)]),...v.map(encode)]);
 if(v.float!==undefined)return float(v.float);
 const fields=Object.entries(v);
 return join([byte(0x80+fields.length),...fields.flatMap(([key,val])=>[encode(key),encode(val)])])
}
const repeat=(n,f)=>Array.from({length:n},(_,i)=>f(i));
function compatibleFixture(faceCount=52){
 const data=(v={},version='0.0.0')=>encode({version,...v});
 const unit={float:.5},rgba=[{float:.125},unit,{float:.875},{float:1}];
 const face=data({eyebrowWidth:unit,eyebrowHeight:unit,shapeValueFace:repeat(faceCount,i=>i===51?{float:.1375}:unit),pupil:[{eye01Color:rgba}]},'0.0.2');
 const body=data({shapeValueBody:repeat(40,()=>unit),bustSoftness:unit,bustSoftness2:unit,bustWeight:unit,areolaSize:unit,skinMainColor:rgba},'0.0.5');
 const clothes=data({parts:repeat(8,i=>({id:i})),coverInfos:repeat(8,()=>({use:false,infoTable:{}}))});
 const items=data({parts:repeat(20,i=>({id:i,type:0}))},'0.0.1');
 const coord=repeat(3,i=>join([clothes,items,data({lipColor:rgba}),data({parts:repeat(4,j=>({id:i*4+j,baseColor:rgba}))},'0.0.1'),data({},'0.0.1')].map(block)));
 const groups={
  Custom:join([block(face),block(body)]),Coordinate:encode(coord),Parameter:data({firstname:'Case',lastname:'QA',sex:1}),
  Status:data({coordinateType:0,showAccessory:repeat(20,()=>true),clothesState:Buffer.alloc(8)}),Graphic:data(),
  About:data(),GameParameter_SV:data({imageData:png}),GameInfo_SV:data()
 };
 let pos=0;
 const index=encode({lstInfo:Object.entries(groups).map(([name,value])=>{
  const row={name,pos,size:value.length,version:'0.0.0'};pos+=value.length;return row
 })});
 const len=Buffer.alloc(8);len.writeBigUInt64LE(BigInt(pos));
 return join([png,n32(100),str('【SVChara】'),str('0.0.0'),Buffer.alloc(4),block(index),len,...Object.values(groups)])
}
module.exports={compatibleFixture}
