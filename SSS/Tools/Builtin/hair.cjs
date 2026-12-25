// Material preparation for the two supplied, skinned hair pieces.
const assert=require('node:assert/strict');
const {PNG}=require('pngjs');
const {preflight}=require('../../Core/IO/Models/models.mjs');

// Keep the unmodified skinned surface. The second, almost coincident surface
// is an outline pass. Bake its thin inverted hull for standard glTF viewers.
function outline(input,amount){
 const glb=Buffer.from(input),g=preflight(glb);
 const mesh=g.meshes[1];
 assert.ok(mesh.name.endsWith('_line')&&mesh.primitives.length===1);
 const primitive=mesh.primitives[0],attrs=primitive.attributes;
 const data=28+glb.readUInt32LE(12);
 function accessor(index,Type){
  const a=g.accessors[index],v=g.bufferViews[a.bufferView];
  assert.ok(!v.byteStride&&v.byteLength===a.count*Type.BYTES_PER_ELEMENT*(a.type==='VEC3'?3:1));
  return new Type(glb.buffer,glb.byteOffset+data+(a.byteOffset||0)+(v.byteOffset||0),v.byteLength/Type.BYTES_PER_ELEMENT)
 }
 const pos=accessor(attrs.POSITION,Float32Array),n=accessor(attrs.NORMAL,Float32Array);
 const tri=accessor(primitive.indices,Uint16Array);
 const a=g.accessors[attrs.POSITION];
 a.min=[Infinity,Infinity,Infinity];a.max=[-Infinity,-Infinity,-Infinity];
 for(let i=0;i<pos.length;i++){
  pos[i]+=n[i]*amount;n[i]*=-1;
  const k=i%3;a.min[k]=Math.min(a.min[k],pos[i]);a.max[k]=Math.max(a.max[k],pos[i])
 }
 for(let i=0;i<tri.length;i+=3){const k=tri[i+1];tri[i+1]=tri[i+2];tri[i+2]=k}
 const json=Buffer.from(JSON.stringify(g)),padded=(json.length+3)&~3;
 const header=Buffer.alloc(20+padded,32);
 glb.copy(header,0,0,20);json.copy(header,20);
 header.writeUInt32LE(padded,12);
 const bytes=Buffer.concat([header,glb.subarray(data-8)]);
 bytes.writeUInt32LE(bytes.length,8);
 return bytes
}

// Packed masks are data. Sample their texel centres in the same UV0 space,
// averaging four neighbours when reducing a 2048px source to 1024px.
function sample(t,u,v,channel){
 const x=Math.max(0,t.width*u-.5),y=Math.max(0,t.height*v-.5);
 const a=Math.floor(x),b=Math.floor(y),p=(a+t.width*b)*4+channel;
 const dx=a+1<t.width?4:0,dy=b+1<t.height?t.width*4:0;
 const s=x-a,f=y-b,d=t.data;
 return ((d[p]*(1-s)+d[p+dx]*s)*(1-f)+(d[p+dy]*(1-s)+d[p+dy+dx]*s)*f)/255
}
const linear=x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
const srgb=x=>Math.round(255*(x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055));

// lif_main_hair, tangent forward variant 113, lines 161–187. The G mask
// peaks at the tips of both meshes, so map end to Sub02 and start to Sub01.
// Preset 0000 disables mesh and inner colour overlays (mask R and A).
// The optional gloss colour belongs to the view-dependent UV1 pass.
function albedo(read,base,{skin,start=base,end=base}={}){
 const mask=PNG.sync.read(read('_Hair_color_mask')),detail=PNG.sync.read(read('_md_01'));
 const bytes=skin&&read('_md_02'),weights=bytes&&PNG.sync.read(bytes);
 const main=base.slice(0,3).map(linear),sub01=start.slice(0,3).map(linear);
 const sub02=end.slice(0,3).map(linear),skinRGB=skin?skin.slice(0,3).map(linear):main;
 const size=1024,image=new PNG({width:size,height:size});
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const u=(x+.5)/size,v=(y+.5)/size,i=(x+size*y)*4;
  // Reduce the inferred root/tip colours to keep the preset's main hue.
  const g=.32*sample(mask,u,v,1)*(end[3]??1),b=.32*sample(mask,u,v,2)*(start[3]??1);
  const tint=weights?.19*sample(weights,u,v,2)*(skin[3]??1):0;
  // Static approximation from FaceValidatorV2 for the md1.G shadow term.
  const shade=1-.26*sample(detail,u,v,1);
  for(let k=0;k<3;k++){
   let c=main[k]+g*(sub02[k]-main[k]);
   c+=b*(sub01[k]-c);
   c+=tint*(skinRGB[k]-c);
   image.data[i+k]=srgb(c*shade)
  }
  image.data[i+3]=255
 }
 return PNG.sync.write(image)
}
module.exports={albedo,outline};
