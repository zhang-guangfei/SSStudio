import {loadDependency} from '../../SSS/Tools/Dependencies.mjs';
import outputs from '../../Packaging/paths.cjs';
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
const {unzipSync}=await loadDependency('three/addons/libs/fflate.module.js');
import {hash} from '../../SSS/Tools/AssetPipeline/project.mjs'
import {selftest} from '../../SSS/Tools/AssetPipeline/selftest.mjs'
import {makeProject} from '../../SSS/Tools/AssetPipeline/unity-fixture.mjs'

const root=fileURLToPath(new URL('../..',import.meta.url)),zip=fs.readFileSync(outputs.toolsZip)
const base=fs.realpathSync(os.tmpdir()),tmp=fs.mkdtempSync(path.join(base,'sss-tool-'))
try{
 const files=unzipSync(new Uint8Array(zip))
 const portable=path.join(tmp,'离线工具 测试')
 for(const [name,bytes] of Object.entries(files)){
  assert.ok(name.startsWith('SSS-Offline/')&&!name.includes('..')&&!name.includes('\\')&&!name.includes(':'))
  const target=path.join(portable,name)
  fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,bytes,{flag:'wx'})
 }
 const cwd=path.join(portable,'SSS-Offline')
 const rows=fs.readFileSync(path.join(cwd,'SHA256SUMS.txt'),'utf8').trim().split('\n')
 assert.equal(rows.length+1,Object.keys(files).length)
 for(const row of rows){
  const [digest,file]=row.split('  ')
  assert.equal(hash(fs.readFileSync(path.join(cwd,file))),digest)
 }
 const env={...process.env,NODE_PATH:'',NODE_OPTIONS:''}
 const call=(...args)=>{
  try{return execFileSync(process.execPath,['sss.mjs',...args],{cwd,encoding:'utf8',windowsHide:true,env,timeout:180000})}
  catch(e){throw Error(String(e.stderr||e.stdout||e.message).slice(-1400))}
 }
 assert.match(call('--help'),/node sss\.mjs build/)
 const cli=(...args)=>JSON.parse(call(...args))
 const bare=cli('selftest')
 assert.ok(bare.verified&&bare.temporary&&bare.rebuilt)
 const local=await selftest()
 assert.equal(bare.revision,local.revision)
 const fixture=makeProject(tmp,{blender:!!env.SSS_BLENDER})
 const {root:project,planFile}=fixture
 const library=path.join(tmp,'独立库')
 const analysis=cli('analyze','--project',project,'--out',path.join(tmp,'analysis.json'))
 assert.equal(analysis.errors,0)
 const draft=cli('plan','--project',project,'--source-version','probe','--out',path.join(tmp,'plan-draft.json'))
 assert.equal(draft.review.length,fixture.plan.parts.length)
 const release=cli('build','--project',project,'--plan',planFile,'--library',library)
 assert.ok(release.verified&&release.qa.exchange.errors===0)
 const review=fs.readFileSync(release.review,'utf8')
 const targets=[...review.matchAll(/(?:href|src|data-image)="([^"]+)"/g)].map(m=>m[1])
 assert.ok(targets.length>=10&&targets.every(s=>fs.existsSync(path.resolve(path.dirname(release.review),s))))
 assert.equal(cli('verify','--library',library).revision,release.revision)
 assert.ok(cli('refs','--library',library,'--id','Assets/Test.mat').reverse.length)
 assert.ok(cli('activate','--library',library,'--revision',release.revision).active)
 const rebuilt=cli('repack','--library',library,'--out',path.join(tmp,'repacked.sss.zip'))
 assert.equal(rebuilt.sha256,hash(fs.readFileSync(release.runtime)))
 const compare=cli('compare','--library',library,'--reference',path.join(library,'reports/comparison',release.revision),'--out',path.join(tmp,'visual'))
 assert.ok(compare.compared>=4&&compare.results.every(r=>r.changed===0))
 const report={verified:true,entries:Object.keys(files).length,bytes:zip.length,sha256:hash(zip),node:process.versions.node,
  isolated:true,identicalBuildId:bare.revision,blenderOBJ:!!env.SSS_BLENDER,views:compare.compared,
  commands:['selftest','analyze','plan','build','verify','refs','activate','repack','compare']}
 const dest=path.join(root,'Tests/Reports/sss/offline')
 fs.mkdirSync(dest,{recursive:true})
 fs.writeFileSync(path.join(dest,'portable.json'),JSON.stringify(report,null,2)+'\n')
 console.log('PASS portable converter, separate directory, no dependency install',report)
}finally{
 const target=fs.realpathSync(tmp)
 assert.ok(target===tmp&&path.dirname(target)===base&&/^sss-tool-[a-z0-9]{6}$/i.test(path.basename(target)))
 fs.rmSync(target,{recursive:true,force:false,maxRetries:3,retryDelay:120})
}
