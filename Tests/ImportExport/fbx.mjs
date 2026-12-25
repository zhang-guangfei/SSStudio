import fs from 'node:fs'
import assert from 'node:assert/strict'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {publish} from '../../SSS/Tools/AssetPipeline/release.mjs'
import {fbxProject} from '../../SSS/Tools/AssetPipeline/unity-fixture.mjs'

const source=fileURLToPath(new URL('../../SSS',import.meta.url))
const report=path.resolve(source,'../Tests/Reports/sss/offline')
fs.mkdirSync(report,{recursive:true})
function blender(script,...args){
 return execFileSync(process.env.SSS_BLENDER||'blender',['--background','--factory-startup','--disable-autoexec',
   '--python-exit-code','1','--python',path.join(source,'../Tests/Blender',script),'--',...args],
   {encoding:'utf8',windowsHide:true,timeout:150000,maxBuffer:8*1024*1024})
}
async function run(){
 const folder=fs.realpathSync(report),tmp=fs.mkdtempSync(path.join(folder,'fbx-'))
 try{
  const {root,planFile}=fbxProject(tmp,file=>blender('blender_fixture.py',file))
  const library=path.join(tmp,'lib')
  const {revision,qa}=await publish({project:root,planFile,library})
  const read=f=>JSON.parse(fs.readFileSync(path.join(library,f),'utf8'))
  const validation=read('reports/conversion/'+revision+'.json').modelChecks[0]
  const [mapping]=read('registry/releases/'+revision+'/mappings.json')
  const {meshes:[model]}=validation.conversion
  assert.equal(validation.errors+validation.warnings,0)
  assert.ok(validation.maxWeightError<.0001&&validation.maximumSourceErrorMeters<.00001)
  assert.equal(validation.maxInfluences,2);assert.equal(validation.joints,2)
  assert.ok(model.extraRows>0&&model.vertices===model.mappedSourceVertices)
  assert.equal(model.uv,2);assert.equal(model.colors,1)
  assert.equal(mapping.meshes.length,2)
  assert.ok(mapping.meshes.every(m=>m.sourceVertex.attribute==='_SSS_VERTEX'&&m.attributes.COLOR_0!=null&&m.attributes.TANGENT!=null))
  assert.equal(new Set(mapping.renderers[0].materials.map(m=>m.id)).size,2)
  assert.equal(qa.exchange.sourceVertexPrimitives,2)
  assert.equal(qa.bindings,2);assert.equal(qa.expressions,1);assert.ok(qa.clips>0)
  assert.equal(qa.maxResetErrorMeters,0)
  assert.ok(qa.maxAnimationResetErrorMeters<1e-5)
  const glb=path.join(tmp,'Prism.glb'),id=mapping.model
  fs.copyFileSync(path.join(library,'standard/meshes',id.slice(0,2),id),glb)
  const scripts=process.env.SSS_BLENDER_QA
  const logs=blender('blender_review.py',glb,folder,...(scripts?[scripts]:[]))
  const imported=JSON.parse(logs.match(/^REVIEW (.+)/m)[1])
  assert.equal(imported.faces,model.triangles)
  if(scripts)for(const file of ['fbx-solid.png','fbx-wire.png'])fs.copyFileSync(path.join(tmp,file),path.join(report,file))
  const findings={fixture:'segmented calibration prism',validation,imported,qa,verified:true}
  fs.writeFileSync(path.join(report,'fbx.json'),JSON.stringify(findings,null,2)+'\n')
  console.log('PASS FBX → Blender → GLB → WebGL 2 → Blender',model.mappedSourceVertices,'source vertices,',
   validation.vertices,'rows,',model.maxPositionErrorMeters,'m')
 }finally{
  const verified=fs.realpathSync(tmp)
  assert.ok(verified===tmp&&path.dirname(verified)===folder&&/^fbx-[a-z0-9]{6}$/i.test(path.basename(verified)))
  fs.rmSync(verified,{recursive:true,force:false,maxRetries:3,retryDelay:200})
 }
}
if(process.env.SSS_BLENDER)await run()
else console.log('SKIP FBX · set SSS_BLENDER to the Blender executable')
