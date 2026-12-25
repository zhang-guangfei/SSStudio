// Development previews are served entirely from memory. Only the selected
// foundation is loaded once per start. Refresh to pick up source changes.
const fs=require('node:fs'),http=require('node:http');
const esbuild=require('esbuild');
const {selectedFoundation,editorOptions,editorStyles,editorTemplate,welcome,welcomePath,sha}=require('./editor-inputs.cjs');
const host='127.0.0.1';

function inputs(){
 const foundation=selectedFoundation();
 const payload=Buffer.from('const __CA_START__='+JSON.stringify(foundation)+';\n');
 return {payload,etag:'"'+sha(payload)+'"',options:editorOptions(foundation)}
}
function html(){
 return editorTemplate(true)
  .replace(" 'sha256-__SCRIPT_HASH__'",'').replace('media-src data:',"media-src 'self' data:")
  .replace('<!--STYLES-->','<link rel="stylesheet" href="/app/charaAuto.css">')
  .replace('<!--SCRIPT-->','<script defer src="/app/foundation.js"></script>\n<script defer src="/app/charaAuto.js"></script>')
}
function listen(server,port){
 return new Promise((resolve,reject)=>{
  function fail(error){server.off('listening',ready);reject(error)}
  function ready(){server.off('error',fail);resolve()}
  server.once('error',fail);server.once('listening',ready);
  server.listen(port,host)
 })
}
async function start(port=5173){
 if(!Number.isInteger(port)||port<0||port>65535)throw Error('Invalid development port');
 const {payload,etag,options}=inputs();
 const project=await esbuild.context({...options,define:{__CA_DEV__:'true'}});
 const server=http.createServer(async (req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-SSS-Preview','charaAuto');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  function send(type,data,status=200){
   res.writeHead(status,{'Content-Type':type,'Content-Length':Buffer.byteLength(data)});
   res.end(req.method==='HEAD'?undefined:data)
  }
  const text='text/plain; charset=utf-8',js='text/javascript; charset=utf-8';
  const port=server.address().port;
  if(![host+':'+port,'localhost:'+port].includes(req.headers.host))return send(text,'Invalid Host',403);
  if(!['GET','HEAD'].includes(req.method))return send(text,'Method not allowed',405);
  const url=req.url.split('?')[0];
  try{
   if(url==='/'||url==='/index.html')return send('text/html; charset=utf-8',html());
   if(url==='/app/charaAuto.css')return send('text/css; charset=utf-8',editorStyles());
   if(url==='/app/charaAuto.js'){
    const result=await project.rebuild();
    return send(js,result.outputFiles[0].contents)
   }
   if(url==='/app/foundation.js'){
    res.setHeader('Cache-Control','private, no-cache');
    res.setHeader('ETag',etag);
    if(req.headers['if-none-match']===etag){res.writeHead(304);res.end();return}
    return send(js,payload)
   }
   const asset=Object.values(welcome).find(a=>a.url===url);
   if(asset){
    const file=welcomePath(asset);
    if(fs.statSync(file,{throwIfNoEntry:false})?.isFile())return send(asset.type,fs.readFileSync(file))
   }
   send(text,'Not found',404)
  }catch(error){
   console.error(error);
   send(text,error.message,500)
  }
 });
 try{
  await project.rebuild();
  try{await listen(server,port)}
  catch(error){
   if(!['EADDRINUSE','EACCES'].includes(error.code)||!port)throw error;
   await listen(server,0)
  }
 }catch(error){await project.dispose();throw error}
 return {url:'http://'+host+':'+server.address().port+'/',async close(){
  server.close();server.closeAllConnections();await project.dispose()
 }}
}
module.exports={start};
function openPreview(url){
 const child=require('node:child_process').spawn('rundll32.exe',['url.dll,FileProtocolHandler',url],
  {stdio:'ignore',windowsHide:true,detached:true});
 child.on('error',()=>console.log('请在浏览器打开 '+url));
 child.unref()
}
async function launch(){
 const port=Number(process.env.PORT??5173);
 const open=process.platform==='win32'&&process.argv.includes('--open');
 if(open&&Number.isInteger(port)&&port>0&&port<=65535){
  // Reuse the existing origin so double-clicking again keeps the same IndexedDB.
  const existing='http://'+host+':'+port+'/';
  try{
   const response=await fetch(existing,{redirect:'error',signal:AbortSignal.timeout(1200)});
   if(response.ok&&response.headers.get('x-sss-preview')==='charaAuto'){
    openPreview(existing);return
   }
  }catch{/* Start a new preview when nothing is listening. */}
 }
 const {url,close}=await start(port);
  console.log('charaAuto 开发预览  '+url);
  if(open)openPreview(url);
  console.log('修改源码后刷新页面。更换内置资产后重启服务。按 Ctrl+C 停止。');
  process.once('SIGINT',close);process.once('SIGTERM',close)
}
if(require.main===module)launch().catch(error=>{console.error(error);process.exitCode=1});
