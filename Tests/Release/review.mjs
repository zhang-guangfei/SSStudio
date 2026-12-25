import {loadDependency} from '../../SSS/Tools/Dependencies.mjs';
import fs from 'node:fs'
import path from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
const {chromium}=await loadDependency('playwright');

const example='review.html'
export function copyReview(first,entry,folder){
 const {revision:id,review}=first
 let text=fs.readFileSync(review,'utf8')
 const evidence=path.join(folder,'example')
 fs.mkdirSync(evidence,{recursive:true})
 const links=[
  ['source/manifests/'+id+'.json','source-manifest.json'],
  ...['assets','mappings','dependencies'].map(k=>['registry/releases/'+id+'/'+k+'.json',k+'.json']),
  ['reports/validation/'+id+'.json','validation.json'],['reports/comparison/'+id+'.json','comparison.json']
 ]
 for(const [src,name] of links){
  const base=path.relative(path.dirname(review),entry(src)).replaceAll('\\','/')
  assert.ok(text.includes('href="'+base+'"'))
  text=text.replace('href="'+base+'"','href="example/'+name+'"')
  fs.copyFileSync(entry(src),path.join(evidence,name))
 }
 text=text.replaceAll('../comparison/'+id+'/','view-')
 text=text.replace('资产转换检查</span>','资产转换检查 · 校准件</span>')
 fs.writeFileSync(path.join(folder,example),text)
}
export async function testReview(browser,folder){
 const page=await browser.newPage({offline:true,viewport:{width:1440,height:900}})
 const errors=[],views=[],sizes=[]
 page.on('request',r=>{if(!r.url().startsWith('file:'))errors.push(r.url())})
 page.on('pageerror',e=>errors.push(e.message))
 page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text().slice(0,200))})
 try{
  await page.goto(pathToFileURL(path.join(folder,example)).href)
  const preview=page.locator('#preview')
  for(const b of await page.locator('[data-image]').all()){
   await b.click()
   assert.equal(await b.getAttribute('aria-pressed'),'true')
   const expected=await b.getAttribute('data-image')
   const current=await preview.evaluate(async img=>{
    await img.decode()
    return {src:img.getAttribute('src'),size:[img.naturalWidth,img.naturalHeight]}
   })
   assert.equal(current.src,expected);assert.deepEqual(current.size,[720,720]);views.push(expected)
  }
  await page.locator('.views button').first().click()
  const q=page.locator('#query'),rows=page.locator('details.part:visible')
  await q.fill('Grid.png')
  assert.ok(await rows.count()>=2)
  await q.fill('Second.gltf')
  assert.equal(await rows.count(),1)
  await q.fill('-1122334455667788001')
  assert.equal(await rows.count(),1)
  await q.fill('nonexistent_257')
  assert.ok(await page.locator('#empty').isVisible())
  await page.locator('#clear').click()
  await page.locator('#expand').click()
  assert.equal(await page.locator('details.part[open]').count(),await rows.count())
  const urls=await page.locator('.links a').evaluateAll(links=>links.map(l=>l.href))
  assert.equal(urls.length,6)
  for(const url of urls)assert.ok(JSON.parse(fs.readFileSync(fileURLToPath(url),'utf8')))
  await page.locator('#clear').click()
  for(const width of [1440,1024,865,800,540,390,320]){
   await page.setViewportSize({width,height:900})
   const extra=await page.evaluate(()=>Math.max(document.documentElement.scrollWidth-innerWidth,
    ...[...document.querySelectorAll('details[open] .scroll')].map(item=>item.scrollWidth-item.clientWidth)))
   assert.ok(extra<=1,'page overflow '+width+' / '+extra)
   sizes.push(width)
   if(width===1440||width===390)await page.screenshot({path:path.join(folder,'review-'+width+'.png'),fullPage:true})
  }
  assert.deepEqual(errors,[])
  return {views,sizes,links:urls.length,errors}
 }finally{await page.close()}
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const browser=await chromium.launch({channel:'chrome',headless:true})
 try{console.log(await testReview(browser,fileURLToPath(new URL('../../Tests/Reports/sss/offline/',import.meta.url))))}
 finally{await browser.close()}
}
