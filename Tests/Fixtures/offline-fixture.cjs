// Large catalogs exceed the per-message size of the Chrome test transport.
// Transfer only the fixture, in bounded chunks, before starting the exercise.
module.exports=async function sendFixture(page,source){
 const json=JSON.stringify(source),size=4*1024*1024;
 await page.evaluate(()=>{globalThis.fixtureChunks=[]});
 for(let i=0;i<json.length;i+=size){
  await page.evaluate(part=>{globalThis.fixtureChunks.push(part)},json.slice(i,i+size))
 }
 await page.evaluate(()=>{
  globalThis.offlineFixture=JSON.parse(globalThis.fixtureChunks.join(''));
  delete globalThis.fixtureChunks
 })
}
