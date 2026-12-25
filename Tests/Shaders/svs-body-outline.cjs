const deps=require('../Shared/deps.cjs');
// Compare the registered 00 body hull against depth from the dressed, live
// assembly. The existing head and garment outlines cannot affect this count.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {buildSync}=deps('esbuild'),{chromium}=deps('playwright');

async function test(){
 const check=(v,msg)=>{if(!v)throw Error(msg)};
 const r=new T.WebGLRenderer(),target=new T.WebGLRenderTarget(864,864);
 const rig=new Assembly({check(){},file:id=>pending.get(id).file});
 const {doc,pending}=await readRuntime(new Uint8Array(await (await fetch('/preset')).arrayBuffer()));
 const inputs=await createPortraitInputs(r,(await (await fetch('/shaders')).json()).portrait);
 const scene=new T.Scene(),host=new T.Scene(),opaque=new T.MeshBasicMaterial();
 const camera=new T.OrthographicCamera(-.84,.84,.84,-.84,.01,10);
 camera.position.set(0,.86,2);camera.lookAt(0,.86,0);
 const outline=createBodyOutline();
 let binding,proxy;
 try{
  await rig.sync(doc);scene.add(rig.group);scene.overrideMaterial=opaque;
  binding=bindPortrait(rig,inputs.frame);
  const body=binding.object({name:'neck'});
  const pixels=new Uint8Array(4*target.width*target.height);
  r.setRenderTarget(target);r.setClearColor(0xffffff);r.autoClear=false;
  function draw(width,blocked=false){
   binding.sync();inputs.update(rig.doc,new T.Vector3(0,1,1).normalize(),binding.allRows,rig);
   r.clear();r.render(scene,camera);
   if(blocked){
    const gl=r.getContext();gl.clearDepth(0);gl.clear(gl.DEPTH_BUFFER_BIT);gl.clearDepth(1)
   }
   body.layers.mask=0;
   try{
    outline.attach(host,binding,inputs.resources,width);
    const enabled=width>0&&body.visible;
    check(host.children.length===Number(enabled),'unexpected hull count');
    r.render(host,camera);
    check(r.info.render.calls===Number(enabled),'unexpected draw count');
    if(enabled){
     proxy??=host.children[0];
     check(proxy===host.children[0]&&proxy.geometry===body.geometry,'live geometry');
     check(proxy.morphTargetInfluences===body.morphTargetInfluences&&proxy.skeleton===body.skeleton,'live pose');
     check(proxy.matrixWorld.equals(body.matrixWorld)&&proxy.bindMatrixInverse.equals(body.bindMatrixInverse),'bind drift');
     const {expressionMap,detailMap,dentMap}=proxy.material.uniforms;
     check([expressionMap,detailMap,dentMap].every(u=>u.value?.isTexture),'missing original masks')
    }
   }finally{outline.detach();body.layers.set(0)}
   check(host.children.length===0,'leftover proxy');
   r.readRenderTargetPixels(target,0,0,target.width,target.height,pixels);
   check(r.getContext().getError()===0,'WebGL error');
   let count=0;
   for(let i=0;i<pixels.length;i+=4)if(pixels[i]<250)count++;
   return count
  }
  const off=draw(0),thin=draw(1),thick=draw(3),blocked=draw(3,true);
  check(!off&&thin>30&&thick>thin&&!blocked,JSON.stringify({off,thin,thick,blocked}));
  body.visible=false;check(!draw(3),'hidden body');body.visible=true;
  const changed=structuredClone(doc);changed.values.body0=.84;rig.apply(changed);
  const posed=draw(3);check(posed>30,'empty reshaped outline');
  rig.apply(doc);check(draw(3)===thick&&!draw(0),'outline reset');
  let released=0;body.geometry.addEventListener('dispose',()=>released++);
  proxy.material.addEventListener('dispose',()=>released+=10);
  outline.dispose();check(released===10,'resource ownership');
  return {off,thin,thick,blocked,posed}
 }finally{binding?.dispose();opaque.dispose();rig.dispose();inputs.dispose();target.dispose();r.dispose()}
}

async function run(){
 const root=path.resolve(__dirname,'../../SSS/abdata');
 const shader=JSON.parse(fs.readFileSync(path.join(root,'source/manifests/svs-shaders-0000.json')));
 const files={'/preset':'bundles/'+require('../../SSS/DefaultData/Character/0000/runtime.json').sha256+'.sss.zip','/shaders':'material/shaders/'+shader.sha256+'.json'};
 const code=buildSync({bundle:true,write:false,stdin:{resolveDir:path.resolve(__dirname,'../../SSS'),contents:`
  import * as T from 'three';
  import {Assembly} from './Core/Engine/Assembly/assembly.mjs';
  import {readRuntime} from './Core/IO/Packages/runtime-package.mjs';
  import {bindPortrait} from './Shaders/SVS/Shared/mesh.mjs';
  import {createPortraitInputs} from './Shaders/SVS/Portrait/portrait-inputs.mjs';
  import {createBodyOutline} from './Shaders/SVS/Outline/body-outline.mjs';
  Object.assign(window,{T,Assembly,readRuntime,bindPortrait,createPortraitInputs,createBodyOutline});
 `}}).outputFiles[0].text;
 const browser=await chromium.launch({headless:true,channel:'chrome',
  args:process.env.SSS_GPU==='1'?[]:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
  const p=await browser.newPage({offline:true}),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error'||/GL_INVALID|WebGL:/i.test(m.text()))errors.push(m.text())});
  await p.route('**/*',route=>{
   const file=files[new URL(route.request().url()).pathname];
   return route.fulfill(file?{path:path.join(root,file)}:{contentType:'text/html',body:'<!doctype html>'})
  });
  await p.goto('https://sss.test/');await p.addScriptTag({content:code});
  const result=await p.evaluate(test).finally(()=>assert.deepEqual(errors,[]));
  console.log('PASS SVS body outline',result)
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
