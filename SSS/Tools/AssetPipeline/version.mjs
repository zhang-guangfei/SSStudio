import {createHash} from 'node:crypto'
import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
import path from 'node:path'

function sourceDigest(){
 const root=fileURLToPath(new URL('../../',import.meta.url))
 const list=['package-lock.json','Tools/Library/layout.json']
 for(const base of ['Core','Shaders','Tools/AssetPipeline']){
  const folder=path.join(root,base)
  for(const name of fs.readdirSync(folder,{recursive:true})){
   if(!/\.([cm]?js|py|html)$/.test(name))continue
   list.push(base+'/'+name.replaceAll('\\','/'))
  }
 }
 const digest=createHash('sha256')
 for(const file of list.sort()){
  const bytes=fs.readFileSync(path.join(root,file))
  digest.update(file+'\0'+bytes.length+'\0');digest.update(bytes)
 }
 return digest.digest('hex')
}
export const converterDigest=typeof __SSS_CONVERTER_DIGEST__==='string'?__SSS_CONVERTER_DIGEST__:sourceDigest()
