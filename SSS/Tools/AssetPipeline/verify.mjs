import {chromium} from 'playwright-core'
import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
import validator from 'gltf-validator'
import {demand} from '../../Core/Shared/document.mjs'
let source
export async function browserCheck(file,optionsForScene={}){
 source??=typeof __SSS_PACKAGED__!=='undefined'&&__SSS_PACKAGED__?
  fs.readFileSync(new URL('check-scene.js',import.meta.url),'utf8'):(await import('esbuild')).buildSync({entryPoints:[fileURLToPath(new URL('check-scene.mjs',import.meta.url))],
  write:false,bundle:true,platform:'browser',charset:'utf8',format:'iife',target:'chrome109'}).outputFiles[0].text
 const options={headless:true,channel:'chrome',args:process.env.SSS_GPU==='1'?[]:['--enable-unsafe-swiftshader','--use-angle=swiftshader']}
 let browser
 try{browser=await chromium.launch(options)}
 catch{delete options.channel;browser=await chromium.launch(options)}
 try{
  const page=await browser.newPage({offline:true,viewport:{width:800,height:800}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>{if(/^https?:/i.test(r.url()))errors.push('意外网络请求。')})
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text().slice(0,280))})
  await page.goto(new URL('verification.html',import.meta.url).href)
  await page.addScriptTag({content:source})
  await page.setInputFiles('input',file)
  const {views,...qa}=await page.evaluate(opts=>globalThis.checkRelease(opts),optionsForScene)
  demand(!errors.length,errors.join(' / '))
  const out=Buffer.alloc(qa.exchange.glbBytes),chunk=2*1024*1024
  for(let i=0;i<out.length;i+=chunk){
   const encoded=await page.evaluate(([a,b])=>globalThis.exchangeChunk(a,b),[i,i+chunk])
   Buffer.from(encoded,'base64').copy(out,i)
  }
  const gltf=JSON.parse(out.toString('utf8',20,20+out.readUInt32LE(12)))
  const primitives=gltf.meshes.flatMap(m=>m.primitives)
  const sourceVertexPrimitives=primitives.filter(p=>p.attributes._SSS_VERTEX!==undefined).length
  const check=await validator.validateBytes(new Uint8Array(out),{maxIssues:100,writeTimestamp:false})
  const {numErrors,numWarnings,messages}=check.issues
  demand(numErrors===0,'GLB 交换验证失败 · '+messages.filter(m=>m.severity===0).slice(0,3).map(m=>m.code+' '+m.message).join(' / '))
  qa.exchange={...qa.exchange,sourceVertexPrimitives,errors:numErrors,warnings:numWarnings,messages:messages.filter(m=>m.severity<=1)}
  return {qa,views}
 }finally{await browser.close()}
}
