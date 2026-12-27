// Inlined with a build-specific CSP hash. Measure bytes after HTTP decoding,
// before the editor inflates the packed models and textures.
async function startSite({script,bundles,sizes}){
 const welcome=globalThis.charaWelcome;
 const files=new Map(Object.entries({...sizes,[script.url]:script.bytes}).map(([url,bytes])=>
  [url,{bytes,loaded:0,cached:false,verified:false}]));
 const cacheReady=(async()=>{
  try{return await caches.open('charaAuto-start-'+new URL('.',location.href).pathname)}catch{return null}
 })();
 let starting=true,failure,network=0,retries=0,active=0,lastData=performance.now(),update;
 function report(stage){
  if(!starting)return;
  clearTimeout(update);update=null;
  let loaded=0,total=0,cache=0;
  for(const file of files.values()){
   total+=file.bytes;loaded+=file.loaded;
   if(file.cached)cache+=file.bytes
  }
  welcome.progress({loaded,total,cache,network,stage,retrying:retries>0,stalled:active>0&&performance.now()-lastData>=10000})
 }
 function changed(){
  if(starting&&!update)update=setTimeout(report,80)
 }
 const tick=setInterval(()=>report(),1000);
 function stop(){
  starting=false;clearInterval(tick);clearTimeout(update);
  files.clear()
 }
 function fail(){
  stop();
  document.body.dataset.ready='failed';
  welcome.fail('资源加载失败，请检查网络后重试')
 }
 async function verify(data,entry){
  const digest=await crypto.subtle.digest('SHA-256',data);
  if('sha256-'+btoa(String.fromCharCode(...new Uint8Array(digest)))!==entry.integrity)
   throw Error('启动资源校验失败')
 }
 async function download(entry,file,attempt){
  const controller=new AbortController();
  let timeout;
  function reset(){
   clearTimeout(timeout);
   timeout=setTimeout(()=>controller.abort(),60000)
  }
  if(!active)lastData=performance.now();
  active++;
  reset();
  try{
   // fetch with SRI may buffer the entire response. Verify before using any
   // of the bytes, including on a cache hit, but expose incremental progress.
   const url=entry===script?entry.url+'?v='+encodeURIComponent(entry.integrity.slice(7,23)):entry.url;
   const response=await fetch(url,{mode:'same-origin',redirect:'error',signal:controller.signal,
    cache:attempt?'reload':'default'});
   if(!response.ok||!response.body)throw Error('HTTP '+response.status);
   const reader=response.body.getReader(),data=new Uint8Array(file.bytes);
   let offset=0;
   for(;;){
    const {done,value}=await reader.read();
    if(done)break;
    lastData=performance.now();reset();
    if(offset+value.length>data.length)throw Error('资源大小超出预期');
    data.set(value,offset);offset+=value.length;
    // Keep the highest byte offset per file across interrupted attempts.
    // Reserve the last byte until the content has passed validation.
    file.loaded=Math.max(file.loaded,Math.min(offset,data.length-1));
    network+=value.length;changed()
   }
   if(offset!==data.length)throw Error('资源传输不完整');
   await verify(data,entry);
   return data
  }finally{clearTimeout(timeout);controller.abort();active--}
 }
 async function read(entry,file){
  const cache=await cacheReady;
  if(cache){
   try{
    const hit=await cache.match(entry.url);
    if(hit){
     const data=new Uint8Array(await hit.arrayBuffer());
     if(data.length===file.bytes){
      await verify(data,entry);
      file.cached=true;
      return data
     }
    }
   }catch{} // A stale script or damaged cache is a normal cache miss.
  }
  for(let attempt=0;;attempt++){
   try{
    const data=await download(entry,file,attempt);
    // Keep one script per installation. Its expected digest changes with
    // the release, while identical library URLs remain valid across builds.
    if(cache)cache.put(entry.url,new Response(data)).catch(()=>{});
    return data
   }catch(error){
    if(attempt>=2||!starting)throw error;
    retries++;report();
    await new Promise(resolve=>setTimeout(resolve,700*(attempt+1)));
    retries--;changed()
   }
  }
 }
 function request(entry){
  const file=files.get(entry.url);
  if(!file.pending){
   file.pending=read(entry,file).then(data=>{
    file.verified=true;file.loaded=file.bytes;changed();
    return data
   });
   // Speculative bundles need not be consumed when a local project opens.
   file.pending.catch(()=>{})
  }
  return file.pending
 }
 globalThis.charaSite={
  tracks:url=>files.has(url),
  async load(entry){
   try{return await request(entry)}
   catch(error){if(starting)failure=error;throw error}
  },
  finishDownloads(){
   // SVS can catch an asset error and fall back. A missing required bundle
   // still needs to reach the retry UI, never a false 100% completion.
   if(failure)throw failure;
   for(const [url,file] of files)if(!file.verified)files.delete(url);
   report();stop()
  },
  get failed(){return !!failure},fail
 };
 report('正在加载编辑器和角色资源');
 try{
  const program=request(script);
  for(const bundle of bundles)request(bundle);
  const source=await program;
  const node=document.createElement('script');
  node.textContent=new TextDecoder('utf-8',{fatal:true}).decode(source);
  document.body.append(node);
  node.remove();
  if(!globalThis.charaAuto)throw Error('编辑器启动失败')
 }catch(error){console.error(error);fail()}
}
