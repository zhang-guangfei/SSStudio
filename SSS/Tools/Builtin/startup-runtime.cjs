// The original 00 bundle wears its office outfit. The maker immediately
// replaces it with 02's casual outfit. Keep the original revision and
// recipes, but let the regular garment loader fetch those files on demand.
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {zipSync}=require('three/addons/libs/fflate.module.js');
const {archive,runtimePath}=require('../../Core/IO/Packages/runtime-package.mjs');
const {parseProject,references,serializeProject,strictJSON}=require('../../Core/Shared/document.mjs');
const {clothesSlots}=require('../../Core/Engine/Clothes/wardrobe.mjs');
const digest=data=>createHash('sha256').update(data).digest('hex');
const decode=bytes=>new TextDecoder('utf8',{fatal:true}).decode(bytes);

module.exports=function startupRuntime(source){
 const looks=source?.looks;
 if(!source?.runtime||!source.svCard||!source.maker||!looks?.catalog||!looks.files)return null;
 const original=archive(Buffer.from(source.runtime,'base64'),true);
 const doc=parseProject(decode(original['assembly.json']));
 if(doc.library?.id!=='samples-0000'||doc.profile!==source.maker.baseProfile||
    !doc.sv?.slots||doc.parts[0]?.asset!==looks.base||doc.parts[1]?.asset!==looks.head)return null;
 const parts=doc.parts.slice(0,4),clothes=doc.parts.slice(4);
 const garment=p=>clothesSlots.includes(p.slot);
 // Restoring the original catalog must only require appending the recipes.
 if(parts.map(p=>p.slot).join('/')!=='base/head/front/back'||!clothes.length||
    !clothes.every(garment)||doc.bindings.some(garment)||
    doc.expressions?.some(e=>e.targets.some(garment)))return null;

 const {manifestSHA256,...manifest}=strictJSON(decode(original['manifest.json']));
 assert.equal(digest(JSON.stringify(manifest)),manifestSHA256,'Invalid builtin manifest');
 assert.equal(digest(original['assembly.json']),manifest.assemblySHA256,'Invalid builtin assembly');
 assert.equal(manifest.library,doc.library.id);
 assert.equal(manifest.revision,doc.library.revision);
 assert.deepEqual(manifest.records.map(r=>r.id),references(doc));
 assert.deepEqual(manifest.prefabs.map(p=>p.model),doc.parts.map(p=>p.asset));
 const seed={...doc,parts},keep=new Set(references(seed)),files={},bundle={};
 for(const {id,kind,name,bytes} of manifest.records){
  const path=runtimePath(kind,id),data=original[path];
  assert.equal(data?.byteLength,bytes,id);
  assert.equal(digest(data),id.slice(0,64),id);
  if(keep.has(id))bundle[path]=data;
  else{
   if(!['model','texture'].includes(kind)||Object.hasOwn(looks.files,id))return null;
   files[id]={kind,name,content:Buffer.from(data).toString('base64')}
  }
 }
 const assembly=Buffer.from(serializeProject(seed));
 manifest.assemblySHA256=digest(assembly);
 manifest.records=manifest.records.filter(r=>keep.has(r.id));
 manifest.prefabs=manifest.prefabs.slice(0,parts.length);
 manifest.manifestSHA256=digest(JSON.stringify(manifest));
 const zip=zipSync({'manifest.json':Buffer.from(JSON.stringify(manifest)),'assembly.json':assembly,...bundle},
  {level:0,mtime:new Date(2024,0,1)});
 return {bytes:Buffer.from(zip),files,clothes}
};
