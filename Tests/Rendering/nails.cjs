// Sample the actual shaded nail bed through the editor's renderer. The camera
// covers 16 mm around one nail. No screenshots or user data are written.
const deps=require('../Shared/deps.cjs'),preview=require('../Shared/preview.cjs');
const {chromium}=deps('playwright'),{build}=deps('esbuild');
const path=require('node:path'),assert=require('node:assert/strict');

async function render(){
 const start=__CA_START__,{doc,pending}=await readRuntime(await assetBytes(start.runtime));
 const lib={
  assets:pending,check(){},async file(id){return pending.get(id).file},
  async prepare(file,kind){return {file,kind,record:{id:await sha(file)+'.'+file.name.split('.').pop()}}},
  register(entry){pending.set(entry.record.id,entry)}
 };
 await initializeMaker(doc,start,lib);
 const stage=new Stage(document.querySelector('#stage'),lib,()=>{},message=>{throw Error(message)},start);
 stage.suspended=true;stage.resizeObserver.disconnect();stage.renderer.setSize(160,160,false);
 const camera=new OrthographicCamera(-.008,.008,.008,-.008,.001,.05);
 const b=doc.sv.body,original={...b},result=[];
 // Keep the outfit, exposing only hands and feet.
 for(const p of doc.parts)if(['gloves','shoes','socks','legwear'].includes(p.slot))p.visible=false;
 try{
  for(const style of ['svs','mtoon']){
   doc.light.style=style;await stage.sync(doc);
   for(const [key,joint] of [['hand','cf_s_middle03_R'],['foot','cf_j_toes_R']]){
    const prefix=key+'Nail';
    const {mesh,part}=stage.assembly.units.get('base').nails.get(key);
    if(!mesh.visible)throw Error('Nail hidden');
    const vertex=i=>mesh.getVertexPosition(i,new Vector3()).applyMatrix4(mesh.matrixWorld);
    // Aim down the normal of the largest triangle on this fingertip.
    let center,normal,area=0;
    for(let i=0;i<part.index.length;i+=3){
     if(part.joints[part.skinIndex[part.index[i]*4]]!==joint)continue;
     const [a,b,c]=part.index.slice(i,i+3).map(vertex);
     const n=b.clone().sub(a).cross(c.clone().sub(a));
     if(n.lengthSq()<=area)continue;
     area=n.lengthSq();normal=n.normalize();center=a.add(b).add(c).divideScalar(3)
    }
    camera.position.copy(center).addScaledVector(normal,.03);camera.lookAt(center);
    function sample(color,alpha){
     b[prefix+'Color1']=color;b[prefix+'Color1Alpha']=alpha;
     syncNails(stage.assembly,doc);stage.draw(camera,center);
     if(style==='svs'&&!stage.svs.info)throw Error('SVS fallback');
     const gl=stage.renderer.getContext(),pixels=new Uint8Array(8*8*4);
     gl.readPixels(76,76,8,8,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
     return [0,1,2].map(c=>Math.round(pixels.reduce((sum,v,i)=>sum+(i%4===c?v:0),0)/64))
    }
    result.push({style,key,base:sample(b[prefix+'Color1'],b[prefix+'Color1Alpha']),
     blue:sample('#2040ff',1),black:sample('#000000',1),clear:sample('#000000',0)});
    Object.assign(b,original);syncNails(stage.assembly,doc)
   }
  }
  return result
 }finally{stage.dispose()}
}

async function run(){
 const bundle=await build({bundle:true,write:false,stdin:{resolveDir:path.resolve(__dirname,'../../SSS'),contents:`
  import {Stage} from './Core/Renderer/Scene/stage.mjs';
  import {syncNails} from './Core/Engine/Body/makeup.mjs';
  import {initializeMaker} from './Core/Engine/Character/starter.mjs';
  import {assetBytes} from './Core/IO/Packages/assets.mjs';
  import {readRuntime} from './Core/IO/Packages/runtime-package.mjs';
  import {sha} from './Core/Storage/library.mjs';
  import {OrthographicCamera,Vector3} from 'three';
  Object.assign(window,{Stage,syncNails,initializeMaker,assetBytes,readRuntime,sha,OrthographicCamera,Vector3})`}});
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio','--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage({reducedMotion:'reduce'});
  await page.route('**/app/charaAuto.js',route=>route.fulfill({contentType:'text/javascript',body:bundle.outputFiles[0].text}));
  await page.goto(await preview.url(browser));
  const result=await page.evaluate(render);
  console.log(result);
  for(const {base,clear,blue,black} of result){
   assert.ok(Math.min(...base)>90&&base[0]>base[2],'natural nail');
   assert.ok(blue[2]>blue[0]+70,'custom blue');
   assert.ok(black[0]<base[0]-90,'explicit black');
   assert.ok(clear[0]>=base[0]-2&&clear[1]>=base[1]-2,'clear polish')
  }
  console.log('PASS SVS and MToon: natural, tinted, black and clear nail beds')
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
