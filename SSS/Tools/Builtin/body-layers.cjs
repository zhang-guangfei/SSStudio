// One-time import. The editor build only needs the manifest and content-addressed PNGs.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {PNG}=require('pngjs');
if(!process.argv[2])throw Error('Usage: node builtin/body-layers.cjs <sources>');
const source=path.resolve(process.argv[2]);
const root=path.resolve(__dirname,'../../abdata');
const manifests=path.join(root,'source/manifests'),textures=path.join(root,'standard/textures');
const sha=b=>createHash('sha256').update(b).digest('hex');
const index='30_ShaderDelivery/runtime/controls.json';
const bytes=fs.readFileSync(path.join(source,index));
const registration=JSON.parse(fs.readFileSync(path.join(manifests,'svs-shaders-0000.json')));
assert.equal(sha(bytes),registration.inputs[index],'Use the registered ShaderDelivery catalogue');
const {slots}=JSON.parse(bytes).catalogue;
const manifest={format:'charaAuto.BodyLayers',version:1,source:index,sha256:sha(bytes),slots:{}};
const files=new Map();

// Match Unity card IDs through the catalogue, never by a numeric filename suffix.
// Texture2D.m_ColorSpace was 1 for mt_nip and 0 for mt_underhair in 000_01.
for(const [field,ref,table,column,count,encoding] of [
 ['nipId','bf._Nip','mt_nip',43,7,'srgb'],
 ['underhairId','bf._Under_hair_texture','mt_underhair',64,14,'unorm']
]){
 const rows=slots[ref],output=manifest.slots[field]={};
 assert.equal(Object.keys(rows).length,count,ref);
 for(let id=0;id<count;id++){
  assert.equal(rows[id]?.length,1,ref+' #'+id);
  const [entry]=rows[id];
  assert.equal(entry.id,id);assert.equal(entry.list,table+'[000_01]');assert.equal(entry.column,column);
  if(field==='underhairId'&&id===0){
   assert.equal(entry.name,'0');assert.equal(entry.path,undefined);
   output[id]={asset:null,name:'无'};continue
  }
  assert.match(entry.name,/^[a-z0-9_]+$/);assert.match(entry.pathID,/^-?\d+$/);
  const file='02_Images/Texture2D/abdata/chara/'+table+'_000_01.unity3d/'+entry.name+'__'+entry.pathID+'.png';
  assert.equal(entry.path,file);
  const raw=fs.readFileSync(path.join(source,file)),hash=sha(raw);
  assert.equal(hash,entry.hash,file);
  const {width,height,colorType,depth}=PNG.sync.read(raw);
  assert.deepEqual([width,height,colorType,depth],[512,512,6,8],file);
  const asset=hash+'.png';
  files.set(asset,raw);
  output[id]={asset,encoding,name:entry.name,width,height,source:file,pathID:entry.pathID}
 }
}
// Validate every source and existing destination before adding any new files.
assert.equal(files.size,20);
const targets=Array.from(files,([id,raw])=>[path.join(textures,id),raw]);
targets.push([path.join(manifests,'body-layers-0000.json'),Buffer.from(JSON.stringify(manifest,null,2)+'\n')]);
for(const [file,raw] of targets)if(fs.existsSync(file)){
 assert.ok(fs.lstatSync(file).isFile()&&fs.readFileSync(file).equals(raw),'Conflicting registration: '+file)
}
for(const [file,raw] of targets)if(!fs.existsSync(file))fs.writeFileSync(file,raw,{flag:'wx'});
for(const [file,raw] of targets)assert.ok(fs.readFileSync(file).equals(raw),file);
console.log('Verified 20 original 512 × 512 PNGs and 21 card entries for body layers.');
