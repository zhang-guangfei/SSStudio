const fs=require('node:fs'),path=require('node:path');
const {fromApp,web,site,outputPath,writeOutput}=require('../paths.cjs');
const esbuild=fromApp('esbuild');
const {read,sha,selectedFoundation,editorOptions,editorStyles,editorTemplate}=fromApp('./editor-inputs.cjs');
const {packFoundation,serializeFoundation}=fromApp('./Tools/Builtin/payload.cjs');
const {startupOutfit}=fromApp('./Core/App/embedded.mjs');

function siteBootstrap({foundation:start,files},js){
 const script={url:'app/charaAuto.js',bytes:Buffer.byteLength(js),integrity:'sha256-'+sha(js,'base64')};
 const sizes={};
 function measure({url}){
  if(!files.has(url)||!/^app\/library\/[0-9a-f]{64}\.(bin|png)$/.test(url))throw Error('Invalid startup asset');
  sizes[url]=files.get(url).length
 }
 const bundles=[start?.startupRuntime,start?.svsShaders?.portrait?.imagePack].filter(Boolean);
 for(const entry of bundles)measure(entry);
 if(start?.startupRuntime)for(const entry of startupOutfit(start))measure(entry);
 const manifest={script,bundles,sizes};
 return '('+read('Core/UI/Welcome/site-loader.js')+')('+JSON.stringify(manifest)+');'
}

async function compile({empty=false,deploy=false,check=false}={}){
 const foundation=empty?null:selectedFoundation();
 if(!empty&&!foundation)throw Error('缺少内置人物，个人版构建已停止。');
 const options=editorOptions(foundation);
 // A static web host has no launcher API. Use browser storage as in development.
 // The single-file build and the launcher share one script, selected by protocol.
 if(deploy)options.define={...options.define,__CA_DEV__:'true'};
 const result=await esbuild.build({...options,minify:true,charset:'ascii',write:false});
 const css=esbuild.transformSync(editorStyles(),{loader:'css',minify:true,charset:'utf8'}).code.trim();
 const art=new Map();
 // Keep the status text and voice in the initial HTML. The high-resolution
 // illustration can arrive after the editor has begun fetching the character.
 let template=deploy?editorTemplate(false,bytes=>{
  const url='app/library/'+sha(bytes)+'.png';
  art.set(url,bytes);return url
 }).replace('media-src data:',"media-src 'self' data:").replace('fetchpriority="high"','fetchpriority="low"'):editorTemplate();
 for(const token of ['__SCRIPT_HASH__','<!--STYLES-->','<!--SCRIPT-->']){
  if(template.split(token).length!==2)throw Error('Invalid template placeholder '+token);
 }
 const licenses=read('THIRD_PARTY.txt')+'\n\n@pixiv/three-vrm-materials-mtoon, @pixiv/types-vrm-0.0, @pixiv/types-vrmc-materials-mtoon-1.0\n'+
  read('node_modules/@pixiv/three-vrm-materials-mtoon/LICENSE')+'\n';
 if(check)return;
 // Keep launcher's API/storage mode independent of asset placement. The
 // single-file page resolves the same hashes from inert HTML blocks.
 const packed=packFoundation(foundation,{external:true,portable:!deploy});
 for(const [name,bytes] of art)packed.files.set(name,bytes);
 const embedded=serializeFoundation(packed.foundation);
 const js='const __CA_START__=/*CA_FOUNDATION*/'+embedded+'/*CA_END*/;\n'+result.outputFiles[0].text.trim().replace(/<\/script/gi,'<\\/script');
 const bootstrap=deploy?siteBootstrap(packed,js):null;
 if(bootstrap)template=template.replace("script-src 'self'", "script-src 'self' 'sha256-"+sha(bootstrap,'base64')+"'");
 return {js,css,licenses,bootstrap,files:packed.files,html:template.replace('__SCRIPT_HASH__',sha(js,'base64'))};
}

function splitFiles({js,css,licenses,html,bootstrap},base){
 const style=base+'charaAuto.css'+(bootstrap?'?v='+sha(css).slice(0,16):'');
 const index=html.replace('<!--STYLES-->','<link rel="stylesheet" href="'+style+'">')
  .replace('<!--SCRIPT-->',()=>bootstrap?'<script id="site-start">'+bootstrap+'</script>':'<script src="'+base+'charaAuto.js"></script>');
 return {'index.html':index,'app/charaAuto.css':css,'app/charaAuto.js':js,'assets/THIRD_PARTY.txt':licenses};
}

// These optional objects are separate from the shared editor script. Never
// derive their names from user folders, local paths or imported characters.
function* libraryEntries(files){
 for(const [name,data] of files){
  const id=/^app\/library\/([a-f0-9]{64})\.(?:bin|png)$/.exec(name)?.[1];
  if(!id||!Buffer.isBuffer(data)||!data.length||sha(data)!==id)throw Error('Invalid packaged asset '+name);
  yield {name,data,id}
 }
}

function standalone({js,css,licenses,html,files}){
 const [before,after]=html.replace('<!--STYLES-->',()=>'<style>'+css+'</style>').split('<!--SCRIPT-->');
 const target=outputPath(web);
 fs.mkdirSync(path.dirname(target),{recursive:true});
 const staging=outputPath(target+'.'+require('node:crypto').randomUUID()+'.building');
 const fd=fs.openSync(staging,'wx');
 const write=text=>fs.writeFileSync(fd,text);
 try{
  try{
   write(before);
   const seen=new Set();
   for(const {id,data} of libraryEntries(files)){
    if(seen.has(id))continue;
    seen.add(id);
    write('<script type="application/octet-stream" id="sss-'+id+'">');
    // End each non-final chunk on a three-byte boundary to avoid padding.
    const chunk=3*256*1024;
    for(let i=0;i<data.length;i+=chunk)write(data.toString('base64',i,i+chunk));
    write('</script>\n')
   }
   write('<script>');write(js);
   write('</script>\n<!--\n'+licenses.trimEnd().replaceAll('--','- -')+'\n-->');
   write(after)
  }finally{fs.closeSync(fd)}
  fs.renameSync(staging,target)
 }catch(error){fs.unlinkSync(staging);throw error}
 console.log('单文件版 · '+web);
}

function deploySite(editor){
 // Reject mixed outputs (notably --empty over a previous personal build).
 // Only retire an old generated object if both its name and digest match.
 const library=outputPath(path.join(path.dirname(site),'app/library'));
 const stale=[];
 if(fs.existsSync(library))for(const name of fs.readdirSync(library)){
  const target=outputPath(path.join(library,name));
  if(!/^[a-f0-9]{64}\.(bin|png|mp3)$/.test(name)||!fs.statSync(target).isFile()||
     sha(fs.readFileSync(target))!==name.slice(0,64))throw Error('站点资源目录含未登记文件，请另存后重试 · '+name);
  if(!editor.files.has('app/library/'+name))stale.push(target)
 }
 for(const [name,bytes] of editor.files)writeOutput(path.join(path.dirname(site),name),bytes);
 for(const [name,data] of Object.entries(splitFiles(editor,'./app/'))){
  writeOutput(path.join(path.dirname(site),name),data);
 }
 for(const target of stale)fs.unlinkSync(target);
 console.log('网页部署版 · '+site);
}

module.exports={compile,splitFiles,standalone,deploySite,libraryEntries};
