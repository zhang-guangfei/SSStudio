const deps=require('../Shared/deps.cjs');
// Run with node Tests/Rendering/material-validation.cjs. This never opens a user workspace.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {chromium}=deps('playwright')
const {buildSync}=deps('esbuild')
const {PNG}=deps('pngjs')
const {deflateSync}=require('node:zlib')
const output=path.join(__dirname,'../../Tests/Reports/sss/validation')

// Each row and column changes the pattern. The four one-hot blocks must all
// produce the same 25% mask, even if the texture sampler uses nearest filtering.
function largeMask({tintPixels,materialConfig}){
 const tints=['#000000','#000000','#7732d1']
 const base=new PNG({width:1024,height:1024}),mask=new PNG({width:2048,height:2048})
 const cases=[
  [255,0,0,0],[0,255,0,0],[0,0,255,0],[0,0,0,255],
  [255,255,255,254],[0,0,0,0],[0,128,0,255],[0,0,0,0]
 ]
 for(let y=0;y<base.height;y++)for(let x=0;x<base.width;x++){
  const n=(x+3*y)%cases.length,i=4*(x+y*base.width)
  base.data.fill(255,i,i+3);base.data[i+3]=[255,128,255,64][y%4]
  for(let k=0;k<4;k++){
   const j=4*(2*x+(k%2)+mask.width*(2*y+(k>>1)))
   mask.data[j]=cases[n][k];mask.data[j+1]=n===5&&k===0?255:0
   if(n===5&&k===0)mask.data[j]=255 // overlapping R and G, normalized after averaging
   mask.data[j+2]=n===7?128:0;mask.data[j+3]=255
  }
 }
 const out=tintPixels(base,mask,tints)
 assert.deepEqual([out.width,out.height],[1024,1024])
 assert.deepEqual([0,1,2,3,4,5].map(i=>out.data[i*4]),[225,225,225,225,3,188])
 const png=[base,mask].map(image=>PNG.sync.write(image))
 const project={meta:new Map(),read:file=>png[file==='base.png'?0:1]}
 const mat={floats:{},colors:{},ints:{},shader:{status:'builtin'},slots:['_MainTex','Mask'].map((slot,i)=>({
  slot,scale:[1,1],offset:[0,0],texture:{status:'asset',file:i?'mask.png':'base.png'}
 }))}
 const options={palette:{slot:'Mask',colors:tints,dynamic:true}}
 const {edit}=materialConfig(project,mat,options,(_,type,filename)=>filename,[])
 assert.equal(edit.layerMask,'mask.png')
 assert.equal(edit.map,'base.png')
 return {tints,images:png.map(buffer=>buffer.toString('base64')),expected:deflateSync(out.data).toString('base64')}
}

function smallMask(tintPixels,divisor){
 const tints=['#000000','#bb22dd','#22ffff']
 const mask=new PNG({width:2,height:2}),base=new PNG({width:2*divisor,height:2*divisor})
 mask.data.set([255,0,0,255,0,0,0,255,0,255,0,255,0,0,255,255])
 base.data.fill(255)
 const out=tintPixels(base,mask,tints)
 assert.equal(out.data[0],0)
 assert.equal(out.data[4*base.width-4],255)
 assert.ok(out.data[4*divisor]>0&&out.data[4*divisor]<255)
 return {tints,images:[base,mask].map(i=>PNG.sync.write(i).toString('base64')),expected:deflateSync(out.data).toString('base64')}
}

async function run(){
 const offline=await import('../../SSS/Tools/AssetPipeline/material.mjs')
 const {tintPixels}=offline
 const mismatches=[[2,2,4,2],[2,2,2,4],[2,2,3,3],[3,3,1,1],[4,4,2,1],[2,1,6,3],[4097,1,8194,2],[4096,4096,8192,8192]]
 for(const [width,height,w,h] of mismatches)
  assert.throws(()=>tintPixels({width,height},{width:w,height:h},['#ffffff','#ffffff','#ffffff']),/遮罩/)
 const fixture=largeMask(offline)
 const code=buildSync({nodePaths:[path.resolve(__dirname,'../../SSS/node_modules')],entryPoints:[path.join(__dirname,'material-validation.mjs')],bundle:true,write:false,platform:'browser'}).outputFiles[0].text
 const auto=process.env.SSS_GPU==='1'
 const browser=await chromium.launch({headless:true,channel:'chrome',args:auto?[]:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
 const errors=[]
 try{
  const page=await browser.newPage({offline:true,viewport:{width:1100,height:800}})
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',e=>{if(e.type()==='error')errors.push(e.text().slice(0,400))})
  await page.addScriptTag({content:code})
  const smallMasks=[2,8,512].map(divisor=>smallMask(tintPixels,divisor))
  const {image,result}=await page.evaluate(data=>window.checkMaterials(data),{fixture,mismatches,smallMasks})
  result.requestedBackend=auto?'auto':'swiftshader'
  assert.deepEqual(errors,[])
  assert.equal(result.webgl2,true)
  assert.equal(result.glError,0)
  assert.equal(result.sourceIntact,true)
  assert.deepEqual(result.doubleMask.dimensions,[1024,1024])
  assert.equal(result.doubleMask.maxByteError<=2,true,JSON.stringify(result.doubleMask))
  assert.equal(result.doubleMask.alphaError,0)
  assert.equal(result.doubleMask.rejected,mismatches.length+1)
  for(const row of result.smallMasks){
   assert.ok(row.maxByteError<=2,JSON.stringify(row))
   assert.equal(row.alphaError,0)
  }
  const {colors,mask,base,tints,actual,draws}=result.composite
  assert.deepEqual(colors,['srgb','','','','srgb'])
  assert.equal(draws,1,'Repeated compositing must reuse the same target')
  const strip=data=>({width:data.length/4,height:1,data})
  const expected=tintPixels(strip(base),strip(mask),tints).data
  assert.equal(actual.length,expected.length)
  result.composite.maxByteError=Math.max(...actual.map((v,i)=>Math.abs(v-expected[i])))
  assert.ok(result.composite.maxByteError<=2,'CPU/GPU tint mismatch '+result.composite.maxByteError)
  assert.deepEqual(result.alpha.mask,[0,0,255,255])
  assert.deepEqual(result.alpha.blend,result.alpha.input)
  assert.equal(result.alpha.blendDepthWrite,false)
  assert.equal(result.alpha.maskDepthWrite,true)
  const {skin,eyes,hair}=result.roles
  assert.ok(skin.shadowRedGain>8 && skin.transition>skin.shadow+5,'Skin shadow or transition missing '+JSON.stringify(skin))
  assert.ok(eyes.front>eyes.oblique+2 && eyes.oblique>eyes.shadow+2,'Iris shading must respond to the light angle '+JSON.stringify(eyes))
  assert.ok(hair.highlight>hair.masked+12,'Hair highlights must follow the second UV set '+JSON.stringify(hair))
  for(const role of Object.values(result.roles)){
   assert.equal(role.svsBase,true,'Expected an SVS base material')
   assert.ok(role.changedPixels>100,'Specialized shading did not affect enough pixels')
   assert.equal(role.pbrResetMaxError,0,'Inspection must preserve the original PBR image')
   assert.equal(role.svsResetMaxError,0,'Leaving inspection must restore the exact SVS image')
  }
  const {rounds,initial,afterFailure}=result.concurrent
  for(const {expected,observed,pbr,restored} of rounds){
   assert.deepEqual(observed,expected,'Material uniforms leaked or stopped updating')
   assert.deepEqual(pbr,initial,'PBR inspection must omit color and role edits')
   assert.deepEqual(restored,observed,'Exiting inspection must restore edited materials')
  }
  assert.deepEqual(afterFailure,rounds.at(-1).observed,'Interrupted inspection must also restore edited materials')
  assert.ok(rounds[0].observed.every((v,i)=>Math.abs(v-rounds[1].observed[i])>5),'Role rotation must change all three samples')
  result.passed=true
  fs.mkdirSync(output,{recursive:true})
  fs.writeFileSync(path.join(output,'materials.png'),Buffer.from(image.split(',')[1],'base64'))
  fs.writeFileSync(path.join(output,'materials.json'),JSON.stringify(result,null,2)+'\n')
  console.log('PASS materials',result.renderer,result.doubleMask,result.composite.maxByteError,result.alpha,result.roles)
 }catch(e){if(errors.length)console.error(errors);throw e}
 finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
