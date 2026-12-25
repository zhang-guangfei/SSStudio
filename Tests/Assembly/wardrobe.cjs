const deps=require('../Shared/deps.cjs');
// Headless smoke test of the private catalog, without rendering or saving
// any card. All requests are fulfilled from the local, normalized library.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {chromium}=deps('playwright'),{build}=deps('esbuild');
const {unzipSync}=deps('three/addons/libs/fflate.module.js');
const {validateBytes}=deps('gltf-validator');
const {empty,piece}=require('../../SSS/Core/Shared/document.mjs');
const {readSV}=require('../../SSS/Core/IO/Cards/Codec/sv.mjs');
const codec=require('../../SSS/Core/IO/Cards/Codec/codec.js');
const hair=require('../../SSS/Tools/Builtin/hair.cjs');
const lib=path.resolve(__dirname,'../../SSS/abdata');
const digest=b=>createHash('sha256').update(b).digest('hex');
const read=name=>fs.readFileSync(path.join(lib,name));
const standard=(folder,id)=>{
 assert.match(id,/^[a-f0-9]{64}\.(png|glb)$/);
 const bytes=read('standard/'+folder+'/'+id);
 assert.equal(digest(bytes),id.slice(0,64));
 return bytes
};

async function checkParts({doc,expected,colors,original,sets,socketsToCheck}){
 const check=(ok,label)=>{if(!ok)throw Error(label)};
 const rig=new window.Assembly({check(){},file:async id=>new File([await (await fetch('/'+id)).arrayBuffer()],id)});
 try{
  await rig.sync(doc);
  const base=rig.units.get('base'),link=base.names.get('cf_s_headlink');
  let shared=0,sockets=0;
  for(const p of doc.parts){
   const u=rig.units.get(p.slot);
   if(p.mode==='skin'){
    check(u.linked.length===1&&u.meshes[0].skeleton.bones.length===103,p.slot+' joints');
    check(u.meshes[0].skeleton.bones.every(b=>base.bones.includes(b)),p.slot+' unshared skin');
    shared++
   }else if(p.mode==='socket'){
    check(u.node.parent===link,p.slot+' head socket');
    sockets++
   }
   const box=new Box3();
   for(const m of u.meshes)for(let i=0;i<m.geometry.attributes.position.count;i++)
    box.expandByPoint(m.getVertexPosition(i,new Vector3()).applyMatrix4(m.matrixWorld));
   check(box.min.y>-.05&&box.max.y<2.1&&box.min.x>-.9&&box.max.x<.9,p.slot+' bounds');
   if(p.mode==='socket')check(box.min.y>1.1&&box.max.y>1.4,p.slot+' attachment height')
  }
  check(shared===8&&sockets===5&&!rig.warnings.length,'Assembly: '+rig.warnings.join(','));
  const parts=doc.parts.filter(p=>p.materials[0]?.role==='hair');
  const mapOf=p=>rig.units.get(p.slot).settings[0].active.map;
  const originals=parts.map(mapOf);
  for(const p of parts)tintHair(p.materials[0],colors,original);
  const errors={};
  check(doc.light.style==='svs','Default shader');
  for(const style of ['mtoon','svs']){
   doc.light.style=style;rig.apply(doc);
   for(const p of parts){
    const tex=mapOf(p);
    check(tex.isCanvasTexture&&!tex.flipY,p.slot+' '+style+' tint');
    const material=rig.units.get(p.slot).settings[0].active;
    if(style==='svs'){
     check(material.isSVSBaseMaterial,p.slot+' SVS hair');
     continue
    }
    check(material.isMToonMaterial,p.slot+' MToon hair');
    check(material.shadeMultiplyTexture===tex,p.slot+' MToon shade');
    const canvas=document.createElement('canvas'),image=new Image();
    image.src='/'+expected[p.slot];await image.decode();
    canvas.width=image.width;canvas.height=image.height;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(image,0,0);
    const reference=ctx.getImageData(0,0,image.width,image.height).data;
    ctx.drawImage(tex.image,0,0);
    const live=ctx.getImageData(0,0,image.width,image.height).data;
    let total=0;
    for(let i=0;i<live.length;i++)if(i%4!==3)total+=Math.abs(reference[i]-live[i]);
    const error=total/(3*image.width*image.height);
    check(error<3,p.slot+' mean tint error '+error);
    errors[p.slot]=+error.toFixed(3)
   }
  }
  for(const p of parts)tintHair(p.materials[0],original,original);
  rig.apply(doc);
  check(parts.every((p,i)=>mapOf(p)===originals[i]),'Hair reset changed the original textures');
  const counts=[];
  for(const outfit of sets){
   const active={...doc,parts:[doc.parts[0],...outfit]};
   await rig.sync(active);
   check(rig.units.size===1+outfit.length&&!rig.warnings.length,'Outfit switch');
   for(const p of outfit){
    const u=rig.units.get(p.slot);
    check(u.id===p.asset&&u.linked.length===u.meshes.length,p.slot+' alternate rig');
    for(const m of u.meshes){
     check(m.skeleton.bones.every(b=>base.bones.includes(b)),p.slot+' alternate skin');
     const bounds=new Box3();
     for(let i=0;i<m.geometry.attributes.position.count;i++)
      bounds.expandByPoint(m.getVertexPosition(i,new Vector3()).applyMatrix4(m.matrixWorld));
     check(bounds.min.y>-.05&&bounds.max.y<1.5&&bounds.min.z>-.2&&bounds.max.z<.2,p.slot+' alternate bounds')
    }
   }
   counts.push(outfit.length)
  }
  let additionalSockets=0;
  for(const batch of socketsToCheck){
   const active={...doc,parts:[doc.parts[0],...sets[3],...batch]};
   await rig.sync(active);
   check(!rig.warnings.length,'Socket loading');
   for(const p of batch){
    const u=rig.units.get(p.slot);
    check(u.id===p.asset&&u.node.parent===link,p.slot+' attached to wrong anchor');
    const box=new Box3();
    for(const m of u.meshes)for(let i=0;i<m.geometry.attributes.position.count;i++)
     box.expandByPoint(m.getVertexPosition(i,new Vector3()).applyMatrix4(m.matrixWorld));
    check(box.min.y>1.05&&box.max.y<2&&box.max.y>1.4&&box.min.x>-.25&&box.max.x<.25,p.slot+' socket bounds');
    if(p.materials[0].role==='hair'){
     const source=mapOf(p);
     tintHair(p.materials[0],colors,original);
     rig.apply(active);
     check(mapOf(p).isCanvasTexture,p.slot+' tint');
     tintHair(p.materials[0],original,original);
     rig.apply(active);
     check(mapOf(p)===source,p.slot+' reset')
    }
    additionalSockets++
   }
  }
  return {shared,sockets,additionalSockets,outfits:counts,hairMeanAbsoluteError:errors}
 }finally{rig.dispose()}
}

async function run(){
 const files=new Map(),doc=empty(),expected={};
 const asset=(filename,kind,bytes)=>{
  const id=digest(bytes)+path.extname(filename);
  files.set(id,Buffer.from(bytes));return id
 };
 const preset=codec.default.parse(new Uint8Array(read('source/configurations/0000/ill_Default_Female__33947696230833374.bytes')));
 assert.deepEqual(preset.outfits.map(o=>o.clothes),[[3,12,7,4,0,0,4,5],[6,17,7,4,0,0,5,7],[0,0,3,2,0,0,0,26]]);
 const look=codec.presetLook(preset),original=readSV(preset).slots.front;
 const colors={...original,color:'#efe9c9',startColor:'#e89436',endColor:'#3344e3'};
 const rgba=hex=>[...hex.match(/[a-f0-9]{2}/gi).map(k=>parseInt(k,16)/255),1];
 const recipes=require('../../SSS/Tools/Builtin/wardrobe.cjs')({lib,standard,asset,look,preset});
 assert.equal(recipes.length,82);
 assert.deepEqual(recipes.slice(58).map(p=>p.selection),
  [47,30,18,4,1,6,6,2,21,9,7,8,2,5,7,11,48,49,52,55,33,34,36,31]);
 assert.deepEqual(recipes.slice(13,20).map(p=>[p.slot,p.selection]),
  [['top',3],['bottom',12],['socks',4],['shoes',5],['innerTop',3],['innerBottom',2],['shoes',26]]);
 assert.deepEqual(recipes.filter(p=>p.default).map(p=>[p.slot,p.selection]),[['top',6],['bottom',17],['socks',5],['shoes',7]]);
 const body=unzipSync(read('source/models/0000/edited/samples.zip'))['body.glb'];
 doc.parts=[piece('base',asset('body.glb','model',body))];
 const sets=preset.outfits.map(()=>[]);
 const previews=JSON.parse(read('source/manifests/previews-0000.json'));
 const all=new Map(),socketsToCheck=[];
 assert.equal(Object.keys(previews).length,recipes.length+2);
 for(const p of recipes){
  const {issues}=await validateBytes(new Uint8Array(p.bytes));
  assert.equal(issues.numErrors+issues.numWarnings,0,p.filename);
  const part={...piece(p.slot,asset(p.filename,'model',p.bytes)),...p.setup};
  const key=p.slot+'/'+p.selection;
  assert.ok(!all.has(key)&&previews[key]?.icon.startsWith('iVBOR'),key);
  all.set(key,part);
  if(p.setup.mode==='socket'&&doc.parts.some(q=>q.slot===p.slot)){
   let batch=socketsToCheck.find(s=>s.every(x=>x.slot!==p.slot));
   if(!batch){batch=[];socketsToCheck.push(batch)}
   batch.push(part)
  }
  if(!doc.parts.some(q=>q.slot===p.slot))doc.parts.push(part);
  for(const [i,outfit] of preset.outfits.entries())
   if(outfit.clothes[p.category-105]===p.selection)sets[i].push(part);
  if(p.setup.materials[0].role==='hair'&&!expected[p.slot]){
   const input=k=>p.source.textures[k]?standard('textures',p.source.textures[k].id):null;
   const texture=hair.albedo(input,rgba(colors.color),{skin:preset.palette.skin,start:rgba(colors.startColor),end:rgba(colors.endColor)});
   expected[p.slot]=asset('reference.png','texture',texture)
  }
 }
 assert.deepEqual(sets.map(s=>s.length),[6,6,3]);
 // These optional catalog looks include the suit. They must stay separate
 // from the three original coordinates above.
 for(const outfit of [[24,9,11,2],[34,9,11,2],[46,29,4,5],[19,18,4,2],[52,33,11,2],
  [47,30,6,1],[18,4,2,6]]){
  const selected=['top','bottom','socks','shoes'].map((s,i)=>all.get(s+'/'+outfit[i]));
  assert.ok(selected.every(Boolean),'Missing outfit');
  sets.push(selected)
 }
 assert.equal(socketsToCheck.flat().length,43);
 const script=await build({bundle:true,write:false,stdin:{resolveDir:path.resolve(__dirname,'../../SSS'),contents:
  "import {Assembly} from './Core/Engine/Assembly/assembly.mjs'; import {Box3,Vector3} from 'three'; import {tintHair} from './Core/Engine/Hair/hair-tint.mjs'; Object.assign(window,{Assembly,Box3,Vector3,tintHair})"}});
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage({offline:true});
  await page.route('**/*',route=>{
   const id=route.request().url().split('/').at(-1);
   if(!id)return route.fulfill({contentType:'text/html',body:'<!doctype html>'});
   if(!files.has(id))return route.abort();
   return route.fulfill({body:files.get(id),contentType:id.endsWith('.png')?'image/png':'model/gltf-binary'})
  });
  await page.goto('http://localhost/');
  await page.addScriptTag({content:script.outputFiles[0].text});
  console.log(JSON.stringify({models:recipes.length,errors:0,warnings:0,...await page.evaluate(checkParts,{doc,expected,colors,original,sets,socketsToCheck})}))
 }finally{await browser.close()}
}
run().catch(error=>{console.error(error);process.exitCode=1});
