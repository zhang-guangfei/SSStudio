// Extract only the inputs for the tuned 00 portrait. The research archives
// are window assignments to JSON. Never evaluate the scripts in the build.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');

module.exports=function packSVSPortrait(sourceRoot){
 const read=file=>fs.readFileSync(path.join(sourceRoot,file),'utf8');
 const config=name=>JSON.parse(read('30_ShaderDelivery/runtime/'+name+'.json'));
 function sample(file,name){
  const text=read(file).trim(),prefix='window.'+name+'=';
  assert.ok(text.startsWith(prefix)&&text.endsWith(';'),'Unexpected archive '+file);
  return JSON.parse(text.slice(prefix.length,-1))
 }
 const assets=sample('25_PortraitForward/samples/assets.js','SVS25Assets');
 const {inputs,cells}=sample('25_PortraitForward/samples/frames.js','SVS25Frames');
 const {material,effect}=config('aa').tuned;
 const frame=config('scene')[material];
 assert.equal(frame.options.hair,113);
 assert.equal(frame.shadow.source,'f_03');
 assert.ok(frame.rows.some(r=>r.name==='b_12'));
 assert.ok(!frame.reference&&!frame.stencil);
 assert.equal(inputs.face.length,8);
 assert.equal(inputs.body.length,5);
 const ids=new Set(Object.values(inputs).flat().map(d=>d.key));
 for(const row of frame.rows)for(const k of row.textures)if(!k.startsWith('@'))ids.add(k);
 const textures={},images={};
 for(const key of ids){
  const meta=assets.textures[key],image=assets.images[meta.id];
  const [h,w,c]=image.shape;
  assert.ok(['unorm','srgb','f32'].includes(image.encoding)&&c===4,key);
  assert.equal(image.bytes,h*w*c*(image.encoding==='f32'?4:1),key);
  textures[key]=meta;
  images[meta.id]=image
 }
 const {face,slots:{front,back}}=require('../../Core/IO/Cards/cards.mjs').defaultSV({svCard:require('./coordinates.cjs')()});
 return {schema:1,material,frame,inputs,cells,textures,images,effect,
  skin:config('skin'),controls:config('controls'),reference:{face,front,back}}
}
