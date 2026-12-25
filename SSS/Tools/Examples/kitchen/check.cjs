const { chromium } = require('playwright')
const path = require('node:path')
const {pathToFileURL} = require('node:url')
const {spawn} = require('node:child_process')
const fs = require('node:fs')
const assert = require('node:assert/strict')
const {once} = require('node:events')
const out = path.resolve(__dirname,'../../../../Tests/Reports/sss/kitchen')
const shots = path.resolve(__dirname,'../../../../Tests/Reports/playwright/kitchen')
fs.mkdirSync(shots,{recursive:true})

async function check(){
  const args = process.argv.slice(2)
  const video = args.includes('--video')
  const width = +(process.env.WIDTH || (video?1080:900))
  const height = +(process.env.HEIGHT || (video?1920:1000))
  const browser = await chromium.launch({channel:'chrome',headless:true})
  try {
    const page = await browser.newPage({viewport:{width,height}})
    const errors=[]
    page.on('pageerror',e=>{errors.push(e.message); console.error(e)})
    page.on('console',m=>{
      if (m.type()==='error') errors.push(m.text())
      console.log(m.text().slice(0,3000))
    })
    await page.goto(pathToFileURL(path.join(out,'index.html')).href+'?capture=1')
    await page.waitForFunction(()=>window.kitchen || window.failed, null,{timeout:20000})
    assert.deepEqual(errors,[])
    const capture = async (t,view=0,format='png')=>{
      const img=await page.evaluate(([t,view,format])=>{
        window.kitchen.draw(t,view)
        return document.querySelector('canvas').toDataURL('image/'+format,.97).split(',')[1]
      },[t,view,format])
      return Buffer.from(img,'base64')
    }
    const times = args.filter(a=>!a.startsWith('--'))
    for(const spec of times.length?times:['0','2.75','4.5','6.2']){
      const [time,v=0]=spec.split(',')
      const png=await capture(+time,+v)
      fs.writeFileSync(path.join(shots,spec+'.png'),png)
      if (args.includes('--cover')&&spec===times[0]) fs.writeFileSync(path.join(out,'cover.png'),png)
    }
    const report=await page.evaluate(()=>window.kitchen.stats())
    console.log(report)
    assert.ok(report.maxR<.001 && report.maxL<.001,'wrist target unreachable')
    assert.ok(report.maxStep<.5 && report.loopDelta<.001,'discontinuity in animation')
    assert.ok(report.triangles>60000)
    if(args.includes('--ui')){
      await page.setViewportSize({width:1280,height:720})
      await page.goto(pathToFileURL(path.join(out,'index.html')).href)
      await page.waitForFunction(()=>+document.querySelector('#track').value>.25)
      await page.keyboard.press('Space')
      await page.locator('#track').fill('4')
      assert.equal(await page.locator('#play').getAttribute('aria-label'),'播放')
      await page.screenshot({path:path.join(shots,'desktop.png')})
      await page.locator('#mode').click()
      assert.equal(await page.locator('#mode').textContent(),'基础')
      await page.screenshot({path:path.join(shots,'base.png')})
      await page.keyboard.press('b')
      for(const label of ['近景','侧面','运镜']){
        await page.locator('#view').click()
        assert.equal(await page.locator('#view span').textContent(),label)
      }
      await page.setViewportSize({width:375,height:710})
      await page.screenshot({path:path.join(shots,'phone.png')})
      assert.equal(await page.locator('#track').inputValue(),'4')
      const download=page.waitForEvent('download')
      await page.locator('#save').click()
      assert.ok((await download).suggestedFilename().endsWith('.png'))
      await page.locator('#play').click()
      await page.waitForFunction(()=>+document.querySelector('#track').value>4.3)
      console.log('Playback, seeking, look switch, all cameras, resizing and still download OK')
      if(video)throw Error('Run --ui separately from --video.')
    }
    if(video){
      const fps=30
      const pipe=spawn('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','image2pipe','-vcodec','mjpeg','-r',String(fps),'-i','-','-an','-vf','scale=out_color_matrix=bt709:out_range=tv,format=yuv420p','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-c:v','libx264','-crf','15','-preset','fast','-movflags','+faststart',path.join(out,'morning.mp4')],{windowsHide:true,stdio:['pipe','ignore','inherit']})
      const done=once(pipe,'exit')
      try {
        for(let i=0;i<fps*8;i++){
          if(!pipe.stdin.write(await capture(i/fps,0,'jpeg'))) await once(pipe.stdin,'drain')
          if(i%fps===0)console.log('second',i/fps)
        }
      } finally {pipe.stdin.end()}
      assert.equal((await done)[0],0)
    }
    assert.deepEqual(errors,[])
  } finally { await browser.close() }
}
check().catch(e=>{console.error(e);process.exitCode=1})
