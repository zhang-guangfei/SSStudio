const deps=require('../Shared/deps.cjs');
// Reproduce the phase 18 Transparent two-layer experiment using the real
// WebGL2 adapter. Eight source alpha bands each span a full 4x4 dither tile.
// An opaque second plane probes the depth buffer after the first draw.
const assert=require('node:assert/strict'),path=require('node:path');
const {buildSync}=deps('esbuild'),{chromium}=deps('playwright');
const code=buildSync({bundle:true,write:false,stdin:{resolveDir:path.resolve(__dirname,'../../SSS'),contents:`
 import * as T from 'three';
 import {ClothPass} from './Shaders/SVS/Vendor/svs.mjs';
 import {installTransparent} from './Shaders/SVS/Clothes/transparent.mjs';
 Object.assign(globalThis,{T,ClothPass,installTransparent});
`}}).outputFiles[0].text;

function probe(){
 const alpha=[0,.1,.25,.499,.5,.501,.75,1],bg=[.025,.06,.13,.375];
 const w=alpha.length*4,h=4;
 const renderer=new T.WebGLRenderer({alpha:true,premultipliedAlpha:false});
 const gl=renderer.getContext(),float=!!gl.getExtension('EXT_float_blend');
 const target=new T.WebGLRenderTarget(w,h,{type:float?T.FloatType:T.HalfFloatType});
 const map=data=>{
  const t=new T.DataTexture(new Float32Array(data),data.length/4,1,T.RGBAFormat,T.FloatType);
  t.needsUpdate=true;return t
 };
 const black=map([0,0,0,1]);
 const maps={baseMap:map(alpha.flatMap(a=>[.86,.24,.035,a])),zoneMask:black,
  clothNormal:map([.5,.5,1,1]),detail1:black,ramp:black,capMask:black};
 const control={probe:[0,0,0,1],camera:[0,0,1],center:[0,0,0],sun:[0,0,1],energy:[1,1,1],
  sh:Array(28).fill(0),shadow:{size:8,cb:Array(124).fill(0),axis:[0,0,1]},names:['sample']};
 const pass=new ClothPass(renderer,maps,control),geo=new T.PlaneGeometry(2,2);
 geo.setAttribute('uv1',geo.getAttribute('uv'));geo.computeTangents();
 const mesh=new T.Mesh(geo);mesh.name='sample';pass.bind(mesh,{skin:false});
 const transparent=Array(96).fill(0),c=Array(88).fill(0),m=Array(88).fill(0);
 for(const i of [0,4,6,7,12,14,15,16])transparent.splice(4*i,2,1,1);
 transparent[74]=transparent[83]=transparent[84]=1;
 c[0]=c[1]=m[69]=m[72]=1;c.fill(1,48,52);
 installTransparent(pass,{transparent,m,threshold:.75});
 const mat=pass.materials.surface,regs=pass.uniforms.legwear.value;
 const item={c,m,angle:0,ink:false,layers:[true],shadow:false};
 const camera=new T.OrthographicCamera(-1,1,1,-1,0,4);camera.position.z=1;
 const behind=new T.Mesh(geo,new T.MeshBasicMaterial({color:0x00ff00,toneMapped:false}));
 const scene=new T.Scene();scene.add(behind);
 const blend=mat.blending,write=mat.depthWrite,checks={};
 const ranks=[1,9,3,11,13,5,15,7,4,12,2,10,16,8,14,6];
 renderer.setRenderTarget(target);renderer.autoClear=false;
 renderer.setClearColor(new T.Color(...bg.slice(0,3)),bg[3]);
 function read(){
  const buf=float?new Float32Array(w*h*4):new Uint16Array(w*h*4);
  renderer.readRenderTargetPixels(target,0,0,w,h,buf);
  if(gl.getError()!==gl.NO_ERROR)throw Error('WebGL error');
  return float?buf:Float32Array.from(buf,T.DataUtils.fromHalfFloat)
 }
 function first(){
  renderer.clear();pass.render(item,{target,camera,clear:false});
  return read()
 }
 function near(a,b,msg){
  if(!(Math.abs(a-b)<(float ? .0001 : .0015)))throw Error(msg+' '+a+' vs '+b)
 }
 try{
  if(!write||mat.premultipliedAlpha||mat.side!==T.FrontSide||mat.depthFunc!==T.LessEqualDepth)
   throw Error('legwear state');
  mat.blending=T.NoBlending;
  const source=first();
  for(let i=0;i<w*h;i++)near(source[4*i+3],alpha[Math.floor((i%w)/4)],'source alpha');
  regs[79]=1;
  for(const line of [0,1]){
   regs[70]=line;
   const data=first();
   for(let i=0;i<w*h;i++){
    const a=alpha[Math.floor((i%w)/4)];
    near(data[i*4+3],a<=.5?0:line===1?1:a,'roundEven, line '+line)
   }
  }
  regs[79]=regs[70]=0;
  mat.blending=blend;
  function check(name,clip,{z=.75,zWrite=true,dither=1,reverse=false}={}){
   regs[69]=clip;m[72]=dither;mat.depthWrite=zWrite;mesh.rotation.y=reverse?Math.PI:0;
   const before=first();
   behind.position.z=1-4*z;renderer.render(scene,camera);
   const after=read();
   let second=0,nonzero=0;
   for(let i=0;i<w*h;i++){
    const j=i*4,band=Math.floor((i%w)/4),a=alpha[band];
    // Dither zeroes source alpha without discarding it unless clip > 0.
    const on=dither*16>=ranks[i%4+4*(h-1-Math.floor(i/w))];
    const coverage=on?a:0;
    const discarded=reverse||coverage<clip;
    const visible=discarded||!zWrite||z<=.25;
    if(visible)second++;
    if(!discarded&&coverage>0)nonzero++;
    for(let k=0;k<4;k++){
     const expected=discarded?bg[k]:source[j+k]*coverage+bg[k]*(1-coverage);
     near(before[j+k],expected,name+' blended band '+band+' channel '+k);
     near(after[j+k],visible?Number(k===1||k===3):expected,name+' depth band '+band+' channel '+k)
    }
   }
   checks[name]=[second,nonzero]
  }
  check('normal',0);check('clipHalf',.5);check('noZWrite',0,{zWrite:false});
  check('equal',0,{z:.25});check('near',0,{z:.125});check('clipTenth',.1);
  check('backFace',0,{reverse:true});
  check('dither',0,{dither:.625});check('ditherClip',.001,{dither:.625});
  return {checks,float}
 }finally{
  pass.dispose();target.dispose();geo.dispose();mesh.material.dispose();behind.material.dispose();
  for(const tex of new Set(Object.values(maps)))tex.dispose();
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
  const result=await p.evaluate(probe).catch(e=>{if(errors.length)throw Error(errors.join('\n'));throw e});
  assert.deepEqual(errors,[]);
  assert.deepEqual(result.checks,{normal:[0,112],clipHalf:[64,64],noZWrite:[128,112],
   equal:[128,112],near:[128,112],clipTenth:[16,112],backFace:[128,0],dither:[0,70],ditherClip:[58,70]});
  console.log('PASS 0483/97 blend, ZWrite, LEqual, culling, clip and dither',result)
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
