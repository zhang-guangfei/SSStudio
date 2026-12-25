const deps=require('../Shared/deps.cjs');
// No game installation, editor or full build required. Pass --runtime to
// verify published recipes and --sources <folder> for independent pixel checks.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto'),{PNG}=deps('pngjs');
const {unzipSync}=deps('three/addons/libs/fflate.module.js');
const {empty,piece,checked,references,clothChannels}=require('../../SSS/Core/Shared/document.mjs');
const {textureFor}=require('../../SSS/Core/Renderer/Materials/appearance.mjs');
const {NoColorSpace,SRGBColorSpace,Source}=deps('three');
const codec=require('../../SSS/Core/IO/Cards/Codec/codec.js');
const lib=path.resolve(__dirname,'../../SSS/abdata');
const read=file=>fs.readFileSync(path.join(lib,file));
const digest=b=>createHash('sha256').update(b).digest('hex');
function standard(folder,id){
 const b=read('standard/'+folder+'/'+id);
 assert.equal(digest(b),id.split('.')[0]);
 return b
}
const sourceIndex=process.argv.indexOf('--sources');
const from=sourceIndex>0?path.resolve(process.argv[sourceIndex+1]):null;
const manifest=JSON.parse(read('source/manifests/cloth-materials-0000.json'));
const preset=codec.default.parse(new Uint8Array(read('source/configurations/0000/ill_Default_Female__33947696230833374.bytes')));
const recipes=require('../../SSS/Tools/Builtin/wardrobe.cjs')({lib,standard,preset,look:codec.presetLook(preset),
 asset:(name,kind,bytes)=>digest(bytes)+path.extname(name)});
const registered=Object.entries(manifest.parts);
assert.equal(registered.length,34);
assert.deepEqual(registered.map(([key])=>key).sort(),recipes.filter(p=>p.setup.mode==='skin')
 .map(p=>p.slot+'/'+p.selection).sort());
const channels=['normalMap',...clothChannels],counts=Object.fromEntries(channels.map(k=>[k,0]));
let constants=0,pixels=0,bytes=0;
const expected=new Map();
for(const [key,entry] of registered){
 const {setup,slot}=recipes.find(p=>p.slot+'/'+p.selection===key);
 const part={...piece(slot,entry.glb),...setup},m=part.materials[0];
 expected.set(key,m);
 const ids=references(checked({...empty(),parts:[part]}));
 const f=entry.floats;
 assert.equal(m.alphaTest,f._AlphaCutoff);assert.equal(m.role,'clothes');
 if(entry.textures.normalMap)assert.equal(m.normalScale,f._BumpMapScale??1);
 else{
  assert.equal(key,'shoes/1');assert.equal(m.normalScale,undefined);
  assert.ok(m.clothCap&&m.clothCapMask)
 }
 if(!f._Matcaponoff)assert.ok(!m.clothCap&&!m.clothCap2&&!m.clothCapMask);
 assert.deepEqual(m.clothParams,{lineWidth:f._Line_width,shadow:f._Shadow_power,rim:f._RimScale,
  cap:m.clothCap?f._Matcap_power_01:0,cap2:m.clothCap2?f._Matcap_power_02:0});
 for(const [channel,t] of Object.entries(entry.textures)){
  assert.ok(channels.includes(channel));assert.equal(m[channel],t.id);
  if(!t.id){
   assert.equal(channel,'clothExtra');assert.deepEqual(t.ranges[2],[t.constantBlue,t.constantBlue]);constants++;
   continue
  }
  const b=standard('textures',t.id);
  bytes+=b.length;counts[channel]++;
  assert.ok(ids.includes(t.id),channel+' missing from dependencies');
  assert.deepEqual([b.readUInt32BE(16),b.readUInt32BE(20)],[t.width,t.height]);
  const tex=textureFor(new Source(),null,channel,true,m.sampling[channel]);
  assert.equal(tex.channel,0);assert.equal(tex.flipY,false);
  assert.equal(tex.colorSpace,channel==='normalMap'?NoColorSpace:SRGBColorSpace);
  tex.dispose();
  if(t.conversion==='unchanged')assert.equal(t.id,t.sha256+'.png');
  if(!from)continue;
  const source=fs.readFileSync(path.join(from,t.source));
  assert.equal(digest(source),t.sha256);
  if(t.conversion==='unchanged')continue;
  const src=PNG.sync.read(source).data,dst=PNG.sync.read(b).data;
  assert.equal(src.length,dst.length);
  for(let i=0;i<src.length;i+=4){
   if(channel==='normalMap'){
    const packedX=Math.round(src[i]*src[i+3]/255);
    const x=packedX/127.5-1,y=1-src[i+1]/127.5;
    const z=Math.sqrt(Math.max(0,1-x*x-y*y));
    if(dst[i]!==packedX||dst[i+1]!==255-src[i+1]||Math.abs(dst[i+2]-(1+z)*127.5)>.51)
     throw Error(key+' wrong tangent normal at '+i/4)
   }else{
    for(let k=0;k<3;k++){
     const c=dst[i+k]/255,linear=c<=.04045?c/12.92:((c+.055)/1.055)**2.4;
     if(Math.abs(src[i+k]-linear*255)>1.2)throw Error(key+' wrong matcap transfer')
    }
    assert.equal(src[i+3],dst[i+3])
   }
   pixels++
  }
 }
}
assert.deepEqual(counts,{normalMap:33,clothDetail:31,clothExtra:13,clothCap:4,clothCap2:5,clothCapMask:9});
assert.equal(constants,9);
if(process.argv.includes('--runtime')){
 const {sha256,optionId}=require('../../SSS/DefaultData/Character/0000/runtime.json');
 const options=JSON.parse(standard('presets',optionId+'.json'));
 const bundle=read('bundles/'+sha256+'.sss.zip');
 assert.equal(digest(bundle),sha256);
 const files=unzipSync(bundle),doc=JSON.parse(new TextDecoder().decode(files['assembly.json']));
 for(const [key,m] of expected){
  const row=options.catalog.find(r=>r.slot+'/'+r.selection===key);
  assert.deepEqual(row.p.materials[0],m);
  if(row.default)assert.deepEqual(doc.parts.find(p=>p.slot===row.slot).materials[0],m);
  for(const ch of channels)if(m[ch])assert.ok(files['textures/'+m[ch]]||options.files[m[ch]],key+' '+ch)
 }
}
console.log('PASS wardrobe materials',{counts,bytes,constants,pixels,runtime:process.argv.includes('--runtime')});
