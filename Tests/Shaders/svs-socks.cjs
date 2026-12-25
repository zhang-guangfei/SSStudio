const deps=require('../Shared/deps.cjs');
// PS138 numeric smoke test, using the release ClothPass and synthetic RGBA32F
// samples. No external source directory, registered character or game required.
const assert=require('node:assert/strict'),path=require('node:path');
const {buildSync}=deps('esbuild'),{chromium}=deps('playwright');
const code=buildSync({bundle:true,write:false,stdin:{resolveDir:path.resolve(__dirname,'../../SSS'),contents:`
 import * as T from 'three';
 import {ClothPass} from './Shaders/SVS/Vendor/svs.mjs';
 import {installSocks} from './Shaders/SVS/Clothes/socks.mjs';
 Object.assign(globalThis,{T,ClothPass,installSocks});
`}}).outputFiles[0].text;

function probe(){
 const alpha=[0,.25,.499,.5,.625,.75,.91,.99,1];
 const renderer=new T.WebGLRenderer({alpha:true,premultipliedAlpha:false});
 const map=data=>{
  const t=new T.DataTexture(new Float32Array(data),data.length/4,1,T.RGBAFormat,T.FloatType);
  t.needsUpdate=true;return t
 };
 const maps={baseMap:map(alpha.flatMap(a=>[.6,.4,.2,a])),zoneMask:map([0,0,0,1]),
  clothNormal:map([.5,.5,1,1]),detail1:map([0,0,0,1]),ramp:map([0,0,0,1])};
 const control={probe:[0,0,0,1],camera:[0,0,1],center:[0,0,0],sun:[0,0,1],energy:[1,1,1],
  sh:Array(28).fill(0),shadow:{size:8,cb:Array(124).fill(0),axis:[0,0,1]},names:['sample']};
 const pass=new ClothPass(renderer,maps,control);
 const geometry=new T.PlaneGeometry(2,2);
 geometry.setAttribute('uv1',geometry.getAttribute('uv'));geometry.computeTangents();
 const mesh=new T.Mesh(geometry);mesh.name='sample';pass.bind(mesh,{skin:false});
 const socks=Array(88).fill(0),c=Array(88).fill(0),m=Array(88).fill(0);
 for(const i of [0,1,8,11,13])socks.splice(4*i,2,1,1);
 socks[66]=socks[70]=socks[71]=socks[75]=1;
 c[0]=c[1]=1;c.fill(1,48,52);m[69]=m[72]=1;
 installSocks(pass,{m,socks});
 const item={c,m,angle:0,ink:false,layers:[true],shadow:false};
 const target=new T.WebGLRenderTarget(alpha.length,1,{type:T.FloatType});
 const camera=new T.OrthographicCamera(-1,1,1,-1,.01,3);camera.position.z=1;
 function draw(){
  pass.render(item,{target,camera});
  const out=new Float32Array(4*alpha.length);
  renderer.readRenderTargetPixels(target,0,0,alpha.length,1,out);
  return Array.from(out)
 }
 try{
  const regular=draw();
  // Shift RGB sampling by one column. Coverage must continue sampling raw UV.
  pass.uniforms.sock.value[46]=1/alpha.length;
  const shifted=draw();
  pass.uniforms.sock.value[46]=0;m[64]=1;
  const wet=draw();
  m[64]=0;m[72]=0;
  const hidden=draw();
  return {regular,shifted,wet,hidden,alpha,glError:renderer.getContext().getError()}
 }finally{
  pass.dispose();target.dispose();geometry.dispose();mesh.material.dispose();
  for(const tex of Object.values(maps))tex.dispose();
  renderer.dispose()
 }
}

async function run(){
 const browser=await chromium.launch({channel:'chrome',headless:true,args:process.env.SSS_GPU==='1'?[]:
  ['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
 try{
  const p=await browser.newPage({offline:true}),errors=[];
  p.on('console',e=>{if(e.type()==='error')errors.push(e.text())});
  p.on('pageerror',e=>errors.push(e.message));
  await p.addScriptTag({content:code});
  const {regular,shifted,wet,hidden,alpha,glError}=await p.evaluate(probe);
  assert.deepEqual(errors,[]);assert.equal(glError,0);
  function near(a,b){assert.ok(Math.abs(a-b)<.0001,a+' vs '+b)}
  for(const [i,a] of alpha.entries()){
   // At zero width every neighbour is the centre. The original dilation
   // still rounds (2*a - 1.45) to 1 for alpha > 0.975.
   for(const data of [regular,shifted,wet])near(data[i*4+3],a<.5?0:a>.975?1:a);
   for(let c=0;c<3;c++){
    const input=[.6,.4,.2][c],j=i*4+c;
    near(regular[j],a<.5?0:input*a);
    near(shifted[j],a<.5?0:input*(alpha[i+1]??1));
    near(wet[j],.7*regular[j])
   }
  }
  assert.ok(hidden.every(x=>x===0));
  console.log('PASS 0524/138 forward, coverage, separate RGB UV, wetness and dither')
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
