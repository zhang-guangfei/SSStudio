const deps=require('../Shared/deps.cjs');
// Controlled-input check. No test mesh, reference output or screenshot is bundled in charaAuto.
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium}=deps('playwright'),{buildSync}=deps('esbuild');
const base=path.resolve(__dirname,'../../SSS'),root=process.argv[2];
if(!root)throw Error('Pass the SVS sources directory');
const archive=f=>{
 const text=fs.readFileSync(path.join(root,f),'utf8').trim();
 return JSON.parse(text.slice(text.indexOf('=')+1,-1))
};
const profile=require('../../Tests/Reports/sss/0000/assembly.json');
const packed=require('../../SSS/Tools/Builtin/svs-portrait.cjs')(root);
assert.equal(packed.schema,1);
assert.equal(Object.keys(packed.images).length,47);
assert.ok(!packed.mesh&&!packed.frame.reference&&!packed.shots);
const {mesh}=archive('25_PortraitForward/samples/assets.js');
const {meshes}=archive('25_PortraitForward/samples/frames.js');
const {tuned_0_1:ref}=archive('28_Antialias/samples.js').shots;
const lookup=path.join(base,'../SSS/abdata');
const styles=require(path.join(lookup,'source/manifests/styles-0000.json'));
const catalog=require(path.join(lookup,'standard/presets/'+styles.digest+'.json'));
const options=require(path.join(lookup,'standard/presets/'+require('../../SSS/DefaultData/Character/0000/runtime.json').optionId+'.json'));
const looks={masks:{eye:{1:catalog.eye[1]},shadow:{1:catalog.shadow[1]},cheek:{1:catalog.cheek[1]}},skin:{styles:options.skin.styles},gloss:options.gloss};
const png=id=>fs.readFileSync(path.join(lookup,'standard/textures',id)).toString('base64');
const normalId=looks.skin.styles[2].normal,glossId=looks.gloss[2].id;
const files={'base|0|normalMap':[normalId,png(normalId)],'front|0|hairGloss':[glossId,png(glossId)]};
async function pageTest({packed,meshes,mesh,profile,ref,looks,files}){
 const r=new T.WebGLRenderer({alpha:true,stencil:true,antialias:false});
 const {AAPipeline,AAOutput,Store,pixels,unpack,cameraFrom,compare8,toRGBA,splitEyes}=S;
 const lib=new Store({mesh}),loaded=await createPortraitInputs(r,packed,looks);
 const {resources,frame,cells,effect}=loaded,pipe=new AAPipeline(r,{width:512,height:512,samples:1,cells});
 const output=new AAOutput(r),objects={};
 for(const row of frame.rows){
  const k=row.name;
  if(objects[k])continue;
  const geometry=await lib.geometry(meshes[k],k==='neck'?'body':'face',true);
  objects[k]=new T.Mesh(geometry,new T.MeshBasicMaterial())
 }
 resources.object=row=>objects[row.name];
 const camera=cameraFrom(frame.environment),draw=()=>{
  pipe.render(frame,resources,camera);
  return toRGBA(pixels(r,output.finish(pipe,effect),true))
 };
 const native=compare8(await unpack(ref,Uint8ClampedArray),draw());
 const dir=new T.Vector3(...frame.environment.mainDir);
 const assembly={textures:new Map()};
 for(const [k,[id,bytes]] of Object.entries(files)){
  let image=new Image();image.src='data:image/png;base64,'+bytes;await image.decode();
  assembly.textures.set(k,{id,texture:{image}})
 }
 const update=doc=>{
  loaded.update(doc,dir,frame.rows,assembly);
  for(const r of frame.rows)if(!r.mat.every(Number.isFinite))throw Error('Non-finite '+r.name);
  return draw()
 };
 const first=update(profile),edited=structuredClone(profile);
 const bodyRow=frame.rows.find(r=>r.kind==='body'),faceRow=frame.rows.find(r=>r.kind==='face');
 const highlight=bodyRow.mat.slice(48,52),dry=bodyRow.mat.slice(97,99);
 const matte=structuredClone(profile);matte.sv.body.skinHighlightColorAlpha=0;
 const specular=compare8(first,update(matte));
 if(bodyRow.mat[51]!==0||bodyRow.mat.slice(97,99).some((v,i)=>v!==dry[i]))throw Error('Incorrect dry highlight');
 if(resources.resolve('neck0',true).image.width!==2048)throw Error('Missing body normal');
 const strokes=structuredClone(profile);strokes.sv.face.cheekId=1;
 const blush=compare8(first,update(strokes));
 if(!resources.resolve('face9',false,faceRow).name.startsWith('cheek/1/'))throw Error('Missing blush mask');
 if(compare8(first,update(profile)).peak!==0)throw Error('Makeup or highlight drift');
 edited.sv.body.skinMainColor='#d99150';edited.sv.slots.front.color='#009912';
 edited.sv.face.leftEye01Color='#223388';edited.sv.face.leftId=1;edited.sv.face.eyeshadowId=1;
 edited.light.svsWet=.7;
 const changed=compare8(first,update(edited)),recovered=compare8(first,update(profile));
 const tint=structuredClone(profile);tint.light.shade='#3050a4';
 const shade=compare8(first,update(tint));
 const body=structuredClone(profile);body.sv.body.detailId=2;
 const detail=compare8(first,update(body));
 if(resources.resolve('neck1',true).image.width!==2048)throw Error('Body variant missing');
 const gloss=structuredClone(profile);gloss.sv.hair.glossId=2;
 const hair=compare8(first,update(gloss));
 const reset=compare8(first,update(profile));
 const eye=frame.rows.find(r=>r.kind==='eye'),eyes=splitEyes([eye]);
 loaded.update(edited,dir,eyes);
 const color=eyes.map(r=>r.mat.slice(44,47));
 const eyeTexture=eyes.map(r=>resources.resolve('eye',false,r).name);
 const error=r.getContext().getError(),counts=[pipe.create.face.count,pipe.create.body.count];
 for(const m of Object.values(objects))m.material.dispose();
 output.dispose();pipe.dispose();loaded.dispose();lib.dispose();
 const memory={...r.info.memory,programs:r.info.programs.length};
 r.dispose();
 return {native,changed,recovered,highlight,specular:specular.mae,blush:blush.mae,shade:shade.mae,detail:detail.mae,hair:hair.mae,reset:reset.peak,color,eyeTexture,error,counts,memory}
}
(async()=>{
 const bundle=buildSync({bundle:true,write:false,stdin:{resolveDir:base,contents:`
  import * as T from 'three';
  import * as S from './Shaders/SVS/Vendor/svs.mjs';
  import {createPortraitInputs} from './Shaders/SVS/Portrait/portrait-inputs.mjs';
  Object.assign(globalThis,{T,S,createPortraitInputs});
 `}});
 const browser=await chromium.launch({channel:'chrome',headless:true,args:process.env.SSS_GPU!=='0'?[]:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
 try{
  const p=await browser.newPage({offline:true}),errors=[];
  p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,400))});
  await p.addScriptTag({content:bundle.outputFiles[0].text});
  const report=await p.evaluate(pageTest,{packed,meshes,mesh,profile,ref,looks,files});
  console.log(report);
  assert.deepEqual(errors,[]);
  assert.equal(report.error,0);
  assert.deepEqual(report.highlight,packed.skin.body.skinHighlightColor);
  assert.ok(report.specular>0&&report.blush>0);
  // SwiftShader and WARP rasterize different subpixel locations.
  assert.ok(report.native.mae<.5&&report.native.count>=139700&&report.native.coverage<100);
  if(process.env.SSS_GPU!=='0')assert.equal(report.native.coverage,0);
  assert.ok(report.shade>0&&report.detail>0&&report.hair>0);assert.equal(report.reset,0);
  assert.ok(report.changed.mae>1);assert.equal(report.recovered.peak,0);
  assert.notDeepEqual(report.color[0],report.color[1]);assert.notEqual(...report.eyeTexture);
  assert.equal(report.memory.textures,0);assert.equal(report.memory.programs,0);
  if(process.argv.includes('--report')){
   const registry=JSON.parse(fs.readFileSync(path.join(base,'../SSS/abdata/source/manifests/svs-shaders-0000.json')));
   const pkg=JSON.parse(fs.readFileSync(path.join(base,'../SSS/abdata/material/shaders/'+registry.sha256+'.json')));
   assert.ok(JSON.stringify(pkg.portrait)===JSON.stringify(packed));
   const dest=path.join(base,'../Tests/Reports/sss/0000/svs');
   fs.mkdirSync(dest,{recursive:true});
   fs.writeFileSync(path.join(dest,'controlled.json'),JSON.stringify({shaders:registry.sha256,scope:'Stage 28 tuned_0_1, 512x512, research meshes, controlled input. No game client.',browser:browser.version(),...report},null,2)+'\n')
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})

