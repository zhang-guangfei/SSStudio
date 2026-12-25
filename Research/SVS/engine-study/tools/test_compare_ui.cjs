// 只读两类原厂文件。所有临时变化仅在内存里交给隔离的离线 Chrome 检查。
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),url=require('node:url'),assert=require('node:assert/strict');
const lib=require('../compare/reader.js');
const game=path.resolve(process.argv[2]||'E:/ILLGAMES/SamabakeScramble');
const load=category=>{
 const folder=path.join(game,'DefaultData','0',category,'female');
 const file=path.join(folder,fs.readdirSync(folder).sort().find(n=>n.toLowerCase().endsWith('.png')));
 assert(fs.realpathSync(file).toLowerCase().startsWith((fs.realpathSync(path.join(game,'DefaultData'))+path.sep).toLowerCase()));
 return fs.readFileSync(file);
};
(async()=>{
 const orig=load('chara'),suit=load('coordinate'),copy=Buffer.from(orig),a=lib.parse(orig);
 const slot=a.shapes.get('body0'),at=slot.raw.byteOffset+1-orig.byteOffset;
 copy.writeFloatBE(slot.v===.375?.625:.375,at);
 const b=await chromium.launch({channel:'chrome',headless:true}),errors=[],widths=[1366,390,320];
 try{
  const p=await b.newPage({offline:true});p.setDefaultTimeout(5000);
  p.on('pageerror',e=>errors.push(e.message));p.on('requestfailed',r=>errors.push(r.url()));
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('network request')});
  await p.goto(url.pathToFileURL(path.resolve(__dirname,'../compare/index.html')).href);
  await p.waitForFunction(()=>document.documentElement.dataset.ready==='true');
  const set=(q,buf)=>p.locator(q).setInputFiles({name:'test-private-file.png',mimeType:'image/png',buffer:buf});
  const wait=t=>p.waitForFunction(s=>document.body.innerText.includes(s),t);
  await set('#a',orig);await wait('已检查');await set('#b',orig);await wait('逐字节相同');
  await set('#b',copy);await wait('身高');
  for(const w of widths){
   await p.setViewportSize({width:w,height:864});assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  if(process.env.SSSTUDIO_QA_DIR){
   await p.setViewportSize({width:1280,height:950});
   await p.screenshot({path:path.join(process.env.SSSTUDIO_QA_DIR,'compare.png'),fullPage:true});
  }
  await p.locator('#swap').click();
  const [down]=await Promise.all([p.waitForEvent('download'),p.locator('#export').click()]);
  const out=fs.readFileSync(await down.path(),'utf8'),summary=JSON.parse(out);
  assert.equal(summary.shapes[0].key,'body0');assert.equal(summary.shapes.length,1);
  assert(!out.includes('test-private-file')&&!out.includes('imageData'));
  await set('#b',suit);await wait('同一类型');
  await set('#a',suit);await wait('逐字节相同');
  const damaged=Buffer.from(suit);damaged[29]^=1;await set('#a',damaged);await wait('PNG 校验失败');
  assert(await p.locator('#export').isDisabled());await p.locator('#clear').click();assert.equal(await p.locator('#output').innerText(),'');
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({browser:b.version(),widths,labeledSingleChange:true,rejectedMixed:true,rejectedBadCRC:true,exportChecked:true,errors},null,1))
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
