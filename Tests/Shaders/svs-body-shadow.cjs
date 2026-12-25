const deps=require('../Shared/deps.cjs');
// Isolate the body projection in WebGL2 with a known depth and cutout.
const assert=require('node:assert/strict'),path=require('node:path');
const {buildSync}=deps('esbuild'),{chromium}=deps('playwright');

async function check(){
 const r=new T.WebGLRenderer(),pass=createBodyShadow(r,null);
 const side=new T.Vector3(0,0,1),light={shadowMode:'sharp',stylize:.84};
 const base=new T.Group(),body=new T.Mesh(new T.PlaneGeometry(1,1));
 base.add(body);body.position.y=.81;base.updateMatrixWorld(true);
 const cloth=new T.Group(),g=new T.PlaneGeometry(.6,.6),bone=new T.Bone();
 g.setAttribute('skinIndex',new T.Uint16BufferAttribute(new Uint16Array(16),4));
 g.setAttribute('skinWeight',new T.Float32BufferAttribute([1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0],4));
 g.morphTargetsRelative=true;
 g.morphAttributes.position=[new T.Float32BufferAttribute([0,0,.1,0,0,.1,0,0,.1,0,0,.1],3)];
 const map=new T.DataTexture(Uint8Array.of(255,255,255,0,255,255,255,255),2,1);
 map.needsUpdate=true;
 const sleeve=new T.SkinnedMesh(g,new T.MeshBasicMaterial({map}));
 sleeve.add(bone);sleeve.bind(new T.Skeleton([bone]));sleeve.position.set(0,.81,.1);
 cloth.add(sleeve);cloth.updateMatrixWorld(true);
 const part={slot:'top',visible:true,hidden:[],materials:[{alphaMode:'mask'}]};
 const assembly={units:new Map([['base',{node:base,names:new Map()}],['top',{node:cloth,meshes:[sleeve]}]]),
  doc:{parts:[part]},poseRevision:0};
 const binding={rows:[{kind:'body'}],object:()=>body};
 const garments={visible:[{slot:'top',family:'opaque'}],meshes:new Set([sleeve])};
 const receiver={uniforms:Object.fromEntries(['shadowAtlas','shadowSize','spheres','sqrRadius','worldToShadow','shadowParams']
  .map(k=>[k,{value:[1,0]}]))};
 let depth,draws=0;
 const render=r.render;
 r.render=function(scene,...args){
  depth=r.getRenderTarget();
  if(scene.isScene)draws++;
  return render.call(this,scene,...args)
 };
 const sample=x=>{
  const buf=new Float32Array(4);
  r.readRenderTargetPixels(depth,Math.round(depth.width*x),depth.height/2,1,1,buf);
  return buf[0]
 };
 const draw=()=>{
  receiver.uniforms.shadowAtlas.value=null;
  pass.prepare(assembly,binding,side,light,garments);pass.apply(receiver);
  if(r.getRenderTarget()||!r.autoClear)throw Error('WebGL state leaked');
  return receiver.uniforms.shadowAtlas.value?[sample(.44),sample(.56)]:null
 };
 try{
  const first=draw();draw();
  const cached=draws;
  bone.position.z=.1;cloth.updateMatrixWorld(true);assembly.poseRevision++;
  const moved=draw();
  sleeve.morphTargetInfluences[0]=1;
  const morphed=draw();
  sleeve.visible=false;
  const hidden=draw();
  sleeve.visible=true;garments.visible[0].family='transparent';
  const blend=draw();
  light.shadowMode='none';
  const disabled=draw();
  light.shadowMode='sharp';garments.visible[0].family='opaque';
  pass.invalidate();
  const resumed=draw();
  return {first,moved,morphed,hidden,blend,cached,disabled,resumed,draws,error:r.getContext().getError()}
 }finally{
  pass.dispose();pass.dispose();
  for(const v of [body.geometry,body.material,g,sleeve.material,sleeve.skeleton,map])v.dispose();
  r.dispose()
 }
}
async function run(){
 const src=buildSync({write:false,bundle:true,stdin:{resolveDir:path.resolve(__dirname,'../../SSS'),contents:`
  import * as T from 'three';
  import {createBodyShadow} from './Shaders/SVS/Shadow/body-shadow.mjs';
  Object.assign(globalThis,{T,createBodyShadow});
 `}}).outputFiles[0].text;
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage({offline:true}),errors=[];
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,480))});
  await page.addScriptTag({content:src});
  const report=await page.evaluate(check);
  assert.deepEqual(errors,[]);
  const {first,moved,morphed,hidden,blend,cached,disabled,resumed,error}=report;
  assert.equal(error,0);assert.equal(cached,1);
  assert.ok(first[0]>.48&&first[0]<.5&&first[1]>first[0]+.04);
  assert.ok(moved[1]>first[1]+.04&&morphed[1]>moved[1]+.04);
  assert.deepEqual(hidden,[first[0],first[0]]);assert.deepEqual(blend,hidden);
  assert.equal(disabled,null);assert.deepEqual(resumed,morphed);
  console.log('PASS SVS body projection',report)
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
