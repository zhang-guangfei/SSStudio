'use strict';
// Two isolated, fully dressed examples. Use the registered files, never a live save.
const fs=require('node:fs'),path=require('node:path');
const use=require('node:module').createRequire(path.resolve(__dirname,'../../../SSS/package.json'));
const {readRuntime}=use('./Core/IO/Packages/runtime-package.mjs');
const {initializeMaker}=use('./Core/Engine/Character/starter.mjs');
const {references,checked}=use('./Core/Shared/document.mjs');
const {wearOutfit}=use('./Core/Engine/Clothes/wardrobe.mjs');
const {sha}=use('./Core/Storage/library.mjs');
module.exports=async function sample(source,dist){
 const {doc,pending}=await readRuntime(Buffer.from(source.runtime,'base64'));
 const lib={
  assets:pending,
  async prepare(file,kind){return {file,kind,record:{id:await sha(file)+'.'+file.name.split('.').pop()}}},
  register(entry){pending.set(entry.record.id,entry)}
 };
 // Keep the baked face from the runtime instead of invoking a browser-only skin compositor in Node.
 const start={...source,looks:{...source.looks,masks:null}};
 await initializeMaker(doc,start,lib);
 const p01=structuredClone(doc);
 await wearOutfit(p01,source.looks.outfits.find(o=>o.code==='P01'),source,lib,doc.sv);
 const examples={P01:checked(p01),maker:checked(doc)};
 const files={};
 for(const id of new Set(Object.values(examples).flatMap(d=>references(d)))){
  const {file,kind}=pending.get(id);
  files[id]={name:file.name,kind,type:file.type,content:Buffer.from(await file.arrayBuffer()).toString('base64')};
 }
 const {coverage,physics,catalog,hems}=source.looks;
 const activeModels=new Set(Object.keys(files));
 const looks={coverage,physics:{...physics,rigs:Object.fromEntries(Object.entries(physics.rigs).filter(([id])=>activeModels.has(id)))},catalog:catalog.filter(r=>activeModels.has(r.p.asset)),hems};
 const file=path.join(dist,'example-data.js');
 fs.writeFileSync(file,'document.currentScript.snapshot='+JSON.stringify({examples,looks,files})+';');
 console.log('Sample character',Object.keys(files).length,'files',fs.statSync(file).size);
}
if(require.main===module)module.exports(use('./editor-inputs.cjs').selectedFoundation(),path.resolve(__dirname,'../../../Tests/Reports/sss/0000/asset-view')).catch(err=>{console.error(err);process.exitCode=1});
