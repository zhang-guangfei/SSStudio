const path=require('node:path'),{pathToFileURL}=require('node:url'),{chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const base=path.resolve(__dirname,'..','engine-flow');
  const p=await browser.newPage({viewport:{width:1600,height:1030},offline:true});
  await p.goto(pathToFileURL(base+'.svg').href);
  const errors=await p.evaluate(()=>[...document.querySelectorAll('svg text')].filter(t=>{
   const x=t.getBBox().x,y=t.getBBox().y,w=t.getBBox().width;
   return x+w>1580||y>140&&y<834&&x>=208&&w>277
  }).map(t=>t.textContent));
  if(errors.length)throw Error(errors.join(' / '));
  await p.screenshot({path:base+'.png'});
 }finally{await browser.close()}
})();
