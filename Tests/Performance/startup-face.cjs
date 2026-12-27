// Compare startup PNGs against the actual paintLook + Three.js UV path,
// observing the RGBA bytes just before Canvas encodes the dynamic texture.
const assert=require('node:assert/strict');
const {PNG}=require('../Shared/deps.cjs')('pngjs');
const {selectedFoundation,sha}=require('../../SSS/editor-inputs.cjs');
const {readRuntime}=require('../../SSS/Core/IO/Packages/runtime-package.mjs');
const {initializeMaker,restoreMakerSources}=require('../../SSS/Core/Engine/Character/starter.mjs');
const {defaultSV}=require('../../SSS/Core/IO/Cards/cards.mjs');
const {parseProfile}=require('../../SSS/Core/Shared/document.mjs');
const {PartCatalog}=require('../../SSS/Core/Engine/Assembly/parts.mjs');
const {faceLayers,applyStartupFace,missingFaceLayers,paintLook}=require('../../SSS/Core/Engine/Character/styles.mjs');
const bake=require('../../SSS/Tools/Builtin/startup-face.cjs');

async function test(){
 const start=selectedFoundation();
 assert.ok(start.maker?.svCard,'The personal build needs the maker preset');
 const {doc,pending}=await readRuntime(Buffer.from(start.runtime,'base64'));
 const t=performance.now(),face=bake(start),elapsed=performance.now()-t;
 const layers=[face,...face.layers];
 assert.equal(layers.length,6);
 const legacy=bake({...start,maker:undefined});
 assert.equal(legacy.id,face.previous.id);
 assert.equal(sha(Buffer.from(legacy.content,'base64'))+'.png',legacy.id);
 const reference={...doc.sv,width:start.looks.values['face-1'],height:start.looks.values['face-2']};
 const head=d=>d.parts.find(p=>p.slot==='head');
 function library(){
  const assets=new Map(pending);
  return {
   assets,file:async id=>assets.get(id).file,
   async prepare(file,kind){
    const id=sha(Buffer.from(await file.arrayBuffer()))+'.'+file.name.split('.').pop();
    return {file,kind,record:{id}}
   },
   register(entry){assets.set(entry.record.id,entry);return entry},
   async add(file,kind){return this.register(await this.prepare(file,kind))}
  };
 }
 const draft=source=>initializeMaker(structuredClone(doc),source,library());
 const packed={...start,startupFace:face};
 const fast=await draft(packed);
 const empty=library();
 empty.assets.clear();
 await restoreMakerSources(empty,fast,packed);
 assert.deepEqual([...empty.assets.keys()].sort(),[fast.profile,fast.card].sort());
 const cfg=parseProfile(await (await empty.file(fast.profile)).text());
 assert.deepEqual(cfg.values,fast.values);
 assert.deepEqual(cfg.bindings,doc.bindings);
 const parts=new PartCatalog(),reinstalled=structuredClone(fast);
 parts.register(doc);
 parts.install(reinstalled,'head',head(doc).asset,start.maker);
 assert.deepEqual(reinstalled.bindings.filter(r=>r.slot==='head'),fast.bindings.filter(r=>r.slot==='head'));
 assert.deepEqual(reinstalled.expressions,fast.expressions);
 const reduced=await draft({...packed,looks:{...packed.looks,catalog:packed.looks.catalog.filter(r=>!r.extended)}});
 assert.deepEqual(reduced.values,fast.values);
 assert.deepEqual(reduced.sv.body,fast.sv.body);
 assert.deepEqual(reduced.sv.face,fast.sv.face);
 assert.deepEqual([reduced.sv.slots.innerTop.id,reduced.sv.slots.innerBottom.id],[7,4]);
 for(const [i,layer] of layers.entries())assert.equal(head(fast).materials[i].map,layer.id,faceLayers[i]);
 await assert.rejects(draft({...start,startupFace:{...face,id:head(doc).materials[0].map}}),/摘要/);
 const bad=structuredClone(face);
 bad.layers[4].id=face.id;
 const unchanged=structuredClone(head(doc));
 await assert.rejects(applyStartupFace(library(),unchanged,{...face,layers:[]}),/数量/);
 await assert.rejects(applyStartupFace(library(),unchanged,bad),/摘要/);
 assert.deepEqual(unchanged,head(doc));

 // Native cards can refer to either generation of PNGs. Resolve their
 // exact hashes in a fresh library without a canvas or a loaded model.
 const old=structuredClone(doc);
 await applyStartupFace(library(),head(old),legacy);
 assert.equal(head(old).materials[0].map,legacy.id);
 assert.deepEqual(head(old).materials[1],head(doc).materials[1]);
 for(const item of [old,fast]){
  const lib=library(),view=structuredClone(item);
  const missing=missingFaceLayers(head(view),lib);
  assert.equal(missing.length,item===old?1:6);
  await paintLook({lib},view,packed,reference,missing,[],true);
  assert.deepEqual(missingFaceLayers(head(view),lib),[]);
  assert.deepEqual(view,item)
 }

 // Restoring the current presets after an edit should leave the same file
 // references as a fresh draft. Check both directions without a canvas.
 const edited=structuredClone(fast),lib=library();
 edited.sv=structuredClone(doc.sv);
 await paintLook({lib},edited,packed,reference);
 for(const [i,name] of faceLayers.entries())assert.equal(head(edited).materials[i].map,start.looks.headMaps[i].map,name);
 edited.sv=structuredClone(fast.sv);
 await paintLook({lib},edited,packed,reference);
 assert.deepEqual(edited,fast);

 const pixels=[];
 global.ImageData=class{constructor(data,width,height){Object.assign(this,{data,width,height})}};
 global.document={createElement(type){
  assert.equal(type,'canvas');
  return {
   getContext:()=>({putImageData(data){pixels.push(data)}}),
   toBlob(cb){cb(new Blob(['dynamic']))}
  }
 }};
 const dynamic=await draft(start);
 assert.equal(pixels.length,layers.length);
 for(const [i,layer] of layers.entries()){
  const png=Buffer.from(layer.content,'base64'),image=PNG.sync.read(png);
  assert.equal(layer.id,sha(png)+'.png');
  assert.equal(pixels[i].width,image.width);
  assert.equal(pixels[i].height,image.height);
  assert.ok(image.data.equals(Buffer.from(pixels[i].data)),faceLayers[i]);
  head(dynamic).materials[i].map=layer.id
 }
 assert.deepEqual(fast,dynamic);

 // Old dynamic textures can have the same appearance and different PNG
 // bytes. Recover the original encoding on import, then test a real edit.
 const canvasId=sha(Buffer.from('dynamic'))+'.png';
 const stale=structuredClone(fast),cold=library();
 head(stale).materials[1].map=canvasId;
 await paintLook({lib:cold},stale,packed,reference,['eyebrowColor'],[],true);
 assert.ok(cold.assets.has(canvasId));
 assert.equal(head(stale).materials[1].map,canvasId);
 edited.sv.face.eyebrowColor='#123456';
 await paintLook({lib},edited,packed,reference,['eyebrowColor']);
 assert.equal(head(edited).materials[1].map,canvasId);
 edited.sv.face.eyebrowColor=fast.sv.face.eyebrowColor;
 await paintLook({lib},edited,packed,reference,['eyebrowColor']);
 assert.deepEqual(edited,fast);
 assert.equal(pixels.length,8);
 // Office and swim share one non-startup makeup layer. Count Canvas writes
 // to ensure hits refer to registered images rather than the active head.
 const look=structuredClone(fast),state={lib,assembly:{units:new Map()}};
 const change=async coordinate=>{
  look.sv=defaultSV(start.maker,coordinate);
  await paintLook(state,look,packed,reference)
 };
 await change(1);
 assert.equal(pixels.length,9);
 assert.equal(head(look).materials[0].map,canvasId);
 await change(0);
 assert.equal(head(look).materials[0].map,face.id);
 await change(2);
 assert.equal(head(look).materials[0].map,canvasId);
 assert.equal(pixels.length,9);
 lib.assets.delete(canvasId);
 await change(2);
 assert.equal(pixels.length,10,'missing registered PNG must be painted again');
 look.sv.body.skinMainColor='#734923';
 await paintLook(state,look,packed,reference,['skinMainColor']);
 assert.equal(pixels.length,11,'skin colour must invalidate face');
 look.sv.face.lipColor='#e64934';
 await paintLook(state,look,packed,reference,['lipColor']);
 assert.equal(pixels.length,12,'makeup must invalidate face');
 const bytes=pixels.slice(0,6).reduce((n,p)=>n+p.data.length,0);
 console.log('Startup face RGBA verified',bytes,'bytes, bake',Math.round(elapsed),'ms')
}
test().catch(err=>{console.error(err);process.exitCode=1});
