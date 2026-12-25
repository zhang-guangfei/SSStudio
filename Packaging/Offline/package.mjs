import fs from 'node:fs'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import paths from '../paths.cjs'
import {converterDigest} from '../../SSS/Tools/AssetPipeline/version.mjs'
import {hash} from '../../SSS/Tools/AssetPipeline/project.mjs'
import assert from 'node:assert/strict'

const {app:here,fromApp,toolsZip:zip,outputPath,writeOutput}=paths
const {buildSync}=fromApp('esbuild')
const {zipSync,unzipSync}=await import(pathToFileURL(fromApp.resolve('three/addons/libs/fflate.module.js')))
const pipeline='Tools/AssetPipeline/'
const check=process.argv.includes('--check')
outputPath(zip)
const files={}
const add=(file,bytes)=>{
 assert.ok(!file.includes('\\')&&!file.includes('..')&&!file.startsWith('/')&&bytes.length&&!files[file])
 files[file]=bytes
}
function copy(from,to=from){
 const full=path.join(here,from)
 assert.ok(fs.lstatSync(full).isFile()&&fs.realpathSync(full)===full)
 add(to,fs.readFileSync(full))
}
const compile=(entry,settings)=>buildSync({absWorkingDir:here,entryPoints:[entry],write:false,
 bundle:true,charset:'utf8',minify:true,legalComments:'inline',...settings}).outputFiles[0].contents
add('sss.mjs',compile(pipeline+'cli.mjs',{platform:'node',format:'esm',target:'node22',
 banner:{js:"import {createRequire as sssCreateRequire} from 'node:module';const require=sssCreateRequire(import.meta.url);"},
 external:['gltf-validator','playwright-core','esbuild'],
 define:{__SSS_PACKAGED__:'true',__SSS_CONVERTER_DIGEST__:JSON.stringify(converterDigest)}}))
add('check-scene.js',compile(pipeline+'check-scene.mjs',{platform:'browser',format:'iife',target:'chrome109'}))
for(const file of ['convert_blender.py','verification.html','README.md','plan.example.json'])copy(pipeline+file,file)
copy('THIRD_PARTY.txt')
for(const name of ['three','pngjs','yaml'])copy('node_modules/'+name+'/LICENSE','licenses/'+name+'.txt')
for(const file of ['LICENSE','NOTICES','gltf_validator.dart.js','index.js','package.json'])copy('node_modules/gltf-validator/'+file)
const base='node_modules/playwright-core/'
for(const file of ['index.js','index.mjs','package.json','browsers.json','LICENSE','NOTICE','ThirdPartyNotices.txt'])copy(base+file)
for(const file of fs.readdirSync(path.join(here,base,'lib'),{recursive:true}).sort()){
 const relative=base+'lib/'+file.replaceAll('\\','/')
 if(fs.lstatSync(path.join(here,relative)).isFile())copy(relative)
}
if(check){
 console.log('OK · 离线转换工具依赖与内存编译',Object.keys(files).length,'项')
}else{
 const records=Object.entries(files).map(([file,data])=>hash(data)+'  '+file)
 add('SHA256SUMS.txt',Buffer.from(records.join('\n')+'\n'))
 const content=Object.fromEntries(Object.entries(files).map(([name,data])=>['SSS-Offline/'+name,data]))
 const data=zipSync(content,{mtime:new Date(2000,0,1,0,0,0),level:6})
 const back=unzipSync(data)
 assert.equal(Object.keys(content).length,Object.keys(back).length)
 for(const [name,original] of Object.entries(content))assert.equal(hash(back[name]),hash(original))
 writeOutput(zip,data)
 console.log('OFFLINE',zip,records.length+1,'files',data.byteLength,'bytes',hash(data))
}
