import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {makeProject} from './unity-fixture.mjs'
import {publish,selectRevision,repack} from './release.mjs'
import {demand} from '../../Core/Shared/document.mjs'
import {hash} from './project.mjs'

// No persistent demo project or workstation library. This is solely a
// diagnostics path for a fresh installation of the offline converter.
export async function selftest(){
 const base=fs.realpathSync(os.tmpdir())
 const tmp=fs.mkdtempSync(path.join(base,'sss-check-'))
 try{
  const {root,planFile}=makeProject(tmp)
  const library=path.join(tmp,'temp-library')
  const result=await publish({project:root,planFile,library})
  const valid=await selectRevision(library)
  const rebuilt=await repack(library,result.revision,path.join(tmp,'repacked.sss.zip'))
  demand(valid.verified&&result.qa.uvReads.length===2&&result.qa.seams[0]?.maximumIncreaseMeters===0&&
    hash(fs.readFileSync(result.runtime))===rebuilt.sha256,'自检失败。')
  return {verified:true,temporary:true,revision:result.revision,files:valid.artifacts,
   rebuilt:rebuilt.verified,validation:result.qa}
 }finally{
  const resolved=fs.realpathSync(tmp)
  if(resolved===tmp&&path.dirname(resolved)===base&&/^sss-check-[a-z0-9]{6}$/i.test(path.basename(resolved)))
   fs.rmSync(resolved,{recursive:true,force:false,maxRetries:3,retryDelay:100})
 }
}
