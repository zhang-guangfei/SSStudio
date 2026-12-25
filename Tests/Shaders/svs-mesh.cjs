const deps=require('../Shared/deps.cjs');
// Geometry-only regression. The GLBs come from the actual offline preset,
// never the reference renderer's bind-pose fixtures.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {build}=deps('esbuild'),{chromium}=deps('playwright');

async function test({frame,samples}){
 const {doc,pending}=await readRuntime(new Uint8Array(await (await fetch('/preset')).arrayBuffer()));
 const rig=new Assembly({check(){},file:id=>pending.get(id).file});
 const check=(value,key)=>{if(!value)throw Error(key)};
 let pass;
 try{
  await rig.sync(doc);
  const base=rig.units.get('base').meshes[0],head=rig.units.get('head'),front=rig.units.get('front');
  const lid=head.meshes.find(m=>m.name==='cf_O_eyelid');
  const original=new Map([...rig.units.values()].flatMap(u=>u.meshes.map(m=>[m,[m.parent,m.geometry,m.material,m.skeleton]])));
  pass=bindPortrait(rig,frame);
  const labels=pass.rows.map(r=>r.label);
  check(labels.join(',')==='neck,faceLine,face,brow,eyeL,eyeR,lid,lash,b_12,line_b_12,f_03,line_f_03',labels);
  check(pass.meshes.size===11,'expected 11 managed meshes');
  check(pass.rows[4].mat!==pass.rows[5].mat&&pass.rows[4].textures!==pass.rows[5].textures,'iris controls shared');
  const get=name=>pass.object({name});
  check(get('neck')===base&&get('neck').geometry.index===base.geometry.index,'body coverage index');
  const hair=['f_03','line_f_03','b_12','line_b_12'];
  let maxHairError=0,matched=0;
  for(const [k,key] of hair.entries()){
   const source=rig.units.get(k<2?'front':'back').meshes[k%2],mesh=get(key);
   const src=source.geometry,dst=mesh.geometry;
   check(src!==dst&&mesh.skeleton===source.skeleton&&mesh.matrixWorld.equals(source.matrixWorld),'live hair '+key);
   const a=dst.attributes;
   check(a.tangent.getW(0)===-src.attributes.tangent.getW(0),'tangent sign');
   check(dst.index.getX(1)===src.index.getX(k%2?2:1),'triangle winding');
   if(!samples)continue;
   // Stage 25 stores triangle corners before the Unity to glTF UV and winding conversions.
   const ref=new Float32Array(await (await fetch('/'+key)).arrayBuffer());
   check(ref.length===dst.index.count*18,'reference corner count');
   for(let j=0;j<dst.index.count;j++){
    const i=dst.index.getX(j+(j%3===1?1:j%3===2?-1:0));
    let offset=18*j;
    for(const attr of [a.position,a.normal,a.tangent,a.uv,a.uv1])for(let q=0;q<attr.itemSize;q++){
     const value=attr.getComponent(i,q);
     const converted=attr.itemSize===2&&q===1?1-value:value;
     maxHairError=Math.max(maxHairError,Math.abs(converted-ref[offset++]))
    }
    matched++
   }
  }
  if(samples)check(matched===97872&&maxHairError<2e-7,'source hair mismatch '+maxHairError);
  check(get('lid')!==lid&&!lid.geometry.hasAttribute('uv1')&&get('lid').geometry.hasAttribute('uv1'),'UV isolation');
  const point=(mesh,i)=>mesh.getVertexPosition(i,new Vector3()).applyMatrix4(mesh.matrixWorld);
  const snapshot=()=>[point(get('face'),1602),point(get('eyeL'),62),point(get('f_03'),321)];
  const before=snapshot();
  const changed=structuredClone(doc);Object.assign(changed.values,{body0:.84,face31:.64,face35:.32});
  changed.facials={eyeOpen:0};
  rig.apply(changed);pass.sync();
  check(snapshot().every((p,i)=>p.distanceTo(before[i])>1e-5),'host shape did not reach live meshes');
  check(get('lid').morphTargetInfluences===lid.morphTargetInfluences&&lid.morphTargetInfluences.some(x=>x>0),'lid morphs');
  let maxError=0;
  for(let i=0;i<lid.geometry.attributes.position.count;i++)
   maxError=Math.max(maxError,point(get('lid'),i).distanceTo(point(lid,i)));
  check(maxError<1e-7,'lid world point offset '+maxError);
  rig.apply(doc);pass.sync();
  check(snapshot().every((p,i)=>p.distanceTo(before[i])<1e-7),'drift');
  front.node.visible=false;pass.sync();
  check(pass.rows.length===10&&pass.shadow.source==='face'&&!pass.rows.some(r=>r.name.endsWith('f_03')),'hidden front shadow');
  front.node.visible=true;pass.sync();
  check(pass.rows.length===12&&pass.shadow.source==='f_03','failed to restore');
  const units=new Map(rig.units);
  units.set('front',{...front,id:'custom.glb'});
  const other=bindPortrait({units},frame);
  check(other.rows.length===10&&!other.meshes.has(front.meshes[0]),'unsupported hair must be left to host');
  other.dispose();
  let disposed=0;
  for(const key of ['lid',...hair])get(key).geometry.addEventListener('dispose',()=>disposed++);
  pass.dispose();pass.dispose();
  check(disposed===5,'owned resources');
  for(const [m,[p,g,a,s]] of original)check(m.parent===p&&m.geometry===g&&m.material===a&&m.skeleton===s,'host mutated '+m.name);
  return {labels,meshes:original.size,lidVertices:lid.geometry.attributes.position.count,maxError,
   hairComparison:samples?{matched,maxHairError}:null,disposed}
 }finally{pass?.dispose();rig.dispose()}
}
async function run(){
 const root=path.resolve(__dirname,'../..'),{sha256}=require('../../SSS/DefaultData/Character/0000/runtime.json');
 const zip=fs.readFileSync(path.join(root,'SSS/abdata/bundles',sha256+'.sss.zip'));
 assert.equal(createHash('sha256').update(zip).digest('hex'),sha256);
 const rows=['body:neck','faceLine:face','face','brow','eye','lid','lash','hairTangent:b_12',
  'hairLine:line_b_12','hairTangent:f_03','hairLine:line_f_03'].map(s=>{
   const [kind,name=kind]=s.split(':');
   return {kind,name,label:kind==='faceLine'?kind:name,mat:[0],textures:['unused']}
  });
 const frame=process.argv[2]?JSON.parse(fs.readFileSync(process.argv[2],'utf8')).tri:{rows,shadow:{source:'f_03'}};
 const files={'/preset':zip};
 if(process.argv[3]){
  const read=file=>{
   const src=fs.readFileSync(path.join(process.argv[3],file),'utf8');
   return JSON.parse(src.slice(src.indexOf('{'),src.lastIndexOf('}')+1))
  };
  const {meshes}=read('frames.js'),{mesh}=read('assets.js');
  for(const name of ['f_03','line_f_03','b_12','line_b_12'])
   files['/'+name]=require('node:zlib').inflateSync(Buffer.from(mesh[meshes[name]].data,'base64'))
 }
 const bundle=await build({bundle:true,write:false,stdin:{resolveDir:path.join(root,'SSS'),contents:
  "import {Vector3} from 'three';import {Assembly} from './Core/Engine/Assembly/assembly.mjs';import {readRuntime} from './Core/IO/Packages/runtime-package.mjs';import {bindPortrait} from './Shaders/SVS/Shared/mesh.mjs';Object.assign(window,{Assembly,Vector3,readRuntime,bindPortrait})"}});
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const p=await browser.newPage({offline:true});
  await p.route('**/*',r=>{
   const body=files[new URL(r.request().url()).pathname];
   return r.fulfill(body?{body}:{contentType:'text/html',body:'<!doctype html>'})
  });
  await p.goto('http://localhost/');
  await p.addScriptTag({content:bundle.outputFiles[0].text});
  console.log('PASS SVS live mesh binding',await p.evaluate(test,{frame,samples:!!process.argv[3]}))
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
