// Run the P01 outfit through the actual runtime and both self-contained GLBs.
const deps=require('../Shared/deps.cjs');
const {chromium}=deps('playwright'),{build}=deps('esbuild'),{validateBytes}=deps('gltf-validator');
const preview=require('../Shared/preview.cjs'),fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');

async function prepare(){
 const start=__CA_START__,{doc,pending}=await readRuntime(await assetBytes(start.runtime));
 const lib={
  assets:pending,check(){},async file(id){return pending.get(id).file},
  async prepare(file,kind){return {file,kind,record:{id:await sha(file)+'.'+file.name.split('.').pop()}}},
  register(entry){pending.set(entry.record.id,entry)}
 };
 const original=doc.sv;
 await initializeMaker(doc,start,lib);
 await wearOutfit(doc,start.looks.outfits.find(o=>o.code==='P01'),start,lib,original);
 doc.values.body0=.69;
 doc.clip='f_pose_00_01';doc.motion={speed:.5,physics:true};
 const actor=new Assembly(lib,start.looks);
 actor.compositor=new Compositor(new WebGLRenderer());
 await actor.sync(doc);
 for(let i=0;i<=13;i++)actor.sample(i/30);
 actor.setWire(true);
 window.actor=actor
}

async function inspect(preset){
 const visible=root=>{
  const result=[];
  root.traverseVisible(n=>{if(n.isMesh)result.push(n)});
  return result
 };
 function sample(root){
  return visible(root).flatMap(mesh=>{
   const result=[];
   for(let i=0;i<mesh.geometry.attributes.position.count;i+=97){
    result.push(...mesh.getVertexPosition(i,new Vector3()).applyMatrix4(mesh.matrixWorld).toArray())
   }
   return result
  }).sort((a,b)=>a-b)
 }
 const before=sample(actor.group),revision=actor.poseRevision;
 const nails=[...actor.units.get('base').nails.values()].filter(({mesh})=>mesh.visible)
  .map(({mesh})=>({mesh,parent:mesh.parent}));
 if(!nails.length||!nails.every(({parent})=>parent.isSkinnedMesh))throw Error('Expected visible nails on the body');
 const blob=await exportSharedGLB(actor,preset);
 if(nails.some(({mesh,parent})=>mesh.parent!==parent))throw Error('Export reparented live nails');
 if(actor.poseRevision!==revision||JSON.stringify(before)!==JSON.stringify(sample(actor.group))||!actor.wireframe)
  throw Error('Export changed the live pose or view');
 const model=await readModel(new File([blob],'roundtrip.glb'));
 try{
  const {sourceJSON:json,stats}=model,after=sample(model.root);
  if(before.length!==after.length||stats.triangles!==actor.stats.triangles)throw Error('Mesh count changed');
  const delta=before.reduce((max,v,i)=>Math.max(max,Math.abs(v-after[i])),0);
  const result={size:blob.size,delta,...stats,images:json.images.length,
   morphs:model.morphs.length,clips:model.clips.map(c=>c.name),
   cloth:json.nodes.find(n=>n.extras?.charaAutoCloth)?.extras.charaAutoCloth.rigs.length??0};
  if(json.images.some(image=>image.bufferView==null))throw Error('Texture not embedded in GLB');
  if(preset==='lite')for(const mesh of visible(model.root))for(const material of [mesh.material].flat()){
   const image=material.map?.image;
   if(image&&Math.max(image.width,image.height)>512)throw Error('Lite texture too large')
  }
  if(preset==='full'){
   const roots=json.scenes[json.scene??0].nodes.map(i=>json.nodes[i]);
   for(const {mesh,parent} of nails)for(const name of [mesh.name,parent.name]){
    if(!roots.some(n=>n.name===name&&n.mesh!=null&&n.skin!=null))throw Error('Missing root skin: '+name)
   }
   const clip=model.clips[0],mixer=new AnimationMixer(model.root);
   mixer.clipAction(clip).play();
   mixer.setTime(.25);model.root.updateMatrixWorld(true);
   const next=sample(model.root);
   result.motion=next.some((x,i)=>Math.abs(after[i]-x)>1e-5);
   result.clothTracks=clip.tracks.filter(t=>t.name.startsWith('top_')||t.name.startsWith('bottom_')).length;
   mixer.stopAllAction();
   const blink=model.clips.find(c=>c.name.startsWith('expr_blink'));
   mixer.clipAction(blink).play();mixer.setTime(.5);
   result.blink=model.morphs.some(m=>m.name.includes('eye_f00_def_cl')&&m.value>.99)
  }
  const link=document.createElement('a');
  link.download=preset+'.glb';link.href=URL.createObjectURL(blob);link.click();
  return result
 }finally{model.dispose()}
}

async function run(){
 const bundle=await build({bundle:true,write:false,stdin:{resolveDir:path.resolve(__dirname,'../../SSS'),contents:`
  import {Assembly} from './Core/Engine/Assembly/assembly.mjs';
  import {wearOutfit} from './Core/Engine/Clothes/wardrobe.mjs';
  import {initializeMaker} from './Core/Engine/Character/starter.mjs';
  import {assetBytes} from './Core/IO/Packages/assets.mjs';
  import {readRuntime} from './Core/IO/Packages/runtime-package.mjs';
  import {readModel} from './Core/IO/Models/models.mjs';
  import {exportSharedGLB} from './Core/IO/Models/share.mjs';
  import {sha} from './Core/Storage/library.mjs';
  import {Compositor} from './Core/Renderer/Materials/compositor.mjs';
  import {AnimationMixer,WebGLRenderer,Vector3} from 'three';
  Object.assign(window,{Assembly,wearOutfit,initializeMaker,assetBytes,readRuntime,readModel,
   exportSharedGLB,sha,Compositor,AnimationMixer,WebGLRenderer,Vector3})`}});
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio','--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage();
  await page.route('**/app/charaAuto.js',route=>route.fulfill({contentType:'text/javascript',body:bundle.outputFiles[0].text}));
  await page.goto(await preview.url(browser));
  await page.evaluate(prepare);
  const results={};
  for(const preset of ['full','lite']){
   const [download,result]=await Promise.all([page.waitForEvent('download',{timeout:120000}),page.evaluate(inspect,preset)]);
   const bytes=fs.readFileSync(await download.path());
   if(process.argv.includes('--samples')){
    const out=path.resolve(__dirname,'../Reports/sss/0000/advanced');
    fs.mkdirSync(out,{recursive:true});
    fs.writeFileSync(path.join(out,'P01-'+preset+'.glb'),bytes)
   }
   const {issues}=await validateBytes(bytes,{maxIssues:100});
   Object.assign(result,{errors:issues.numErrors,warnings:issues.numWarnings});
   console.log(preset,JSON.stringify(result));
   assert.equal(issues.numErrors+issues.numWarnings,0,JSON.stringify(issues.messages.filter(m=>m.severity<2).slice(0,4)));
   assert.ok(result.delta<1e-5&&result.images>0);
   results[preset]=result
  }
  const {full,lite}=results;
  assert.ok(full.clips.includes('f_pose_00_01')&&full.bones&&full.morphs&&full.motion&&full.clothTracks&&full.cloth);
  assert.ok(full.blink&&full.clips.filter(c=>c.startsWith('expr_')).length===5);
  assert.ok(!lite.bones&&!lite.morphs&&!lite.clips.length&&!lite.cloth&&lite.size<full.size)
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
