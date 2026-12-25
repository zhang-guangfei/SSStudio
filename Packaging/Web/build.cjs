const path=require('node:path');
const {fromApp,web,site,writeOutput}=require('../paths.cjs');
const esbuild=fromApp('esbuild');
const {read,sha,selectedFoundation,editorOptions,editorStyles,editorTemplate}=fromApp('./editor-inputs.cjs');

async function compile({empty=false,deploy=false,check=false}={}){
 const foundation=empty?null:selectedFoundation();
 if(!empty&&!foundation)throw Error('缺少内置人物，个人版构建已停止。');
 const options=editorOptions(foundation);
 // A static web host has no launcher API. Use browser storage as in development.
 // The single-file build and the launcher share one script, selected by protocol.
 if(deploy)options.define={...options.define,__CA_DEV__:'true'};
 const result=await esbuild.build({...options,minify:true,write:false});
 const css=esbuild.transformSync(editorStyles(),{loader:'css',minify:true,charset:'utf8'}).code.trim();
 const template=editorTemplate();
 for(const token of ['__SCRIPT_HASH__','<!--STYLES-->','<!--SCRIPT-->']){
  if(template.split(token).length!==2)throw Error('Invalid template placeholder '+token);
 }
 const licenses=read('THIRD_PARTY.txt')+'\n\n@pixiv/three-vrm-materials-mtoon, @pixiv/types-vrm-0.0, @pixiv/types-vrmc-materials-mtoon-1.0\n'+
  read('node_modules/@pixiv/three-vrm-materials-mtoon/LICENSE')+'\n';
 if(check)return;
 const embedded=JSON.stringify(foundation).replaceAll('<','\\u003c');
 const js='const __CA_START__=/*CA_FOUNDATION*/'+embedded+'/*CA_END*/;\n'+result.outputFiles[0].text.trim().replace(/<\/script/gi,'<\\/script');
 return {js,css,licenses,html:template.replace('__SCRIPT_HASH__',sha(js,'base64'))};
}

function splitFiles({js,css,licenses,html},base){
 const index=html.replace('<!--STYLES-->','<link rel="stylesheet" href="'+base+'charaAuto.css">')
  .replace('<!--SCRIPT-->','<script src="'+base+'charaAuto.js"></script>');
 return {'index.html':index,'app/charaAuto.css':css,'app/charaAuto.js':js,'assets/THIRD_PARTY.txt':licenses};
}

function standalone({js,css,licenses,html}){
 const page=html.replace('<!--STYLES-->',()=>'<style>'+css+'</style>')
  .replace('<!--SCRIPT-->',()=>'<script>'+js+'</script>\n<!--\n'+licenses.trimEnd().replaceAll('--','- -')+'\n-->');
 writeOutput(web,page);
 console.log('单文件版 · '+web);
}

function deploySite(editor){
 for(const [name,data] of Object.entries(splitFiles(editor,'./app/'))){
  writeOutput(path.join(path.dirname(site),name),data);
 }
 console.log('网页部署版 · '+site);
}

module.exports={compile,splitFiles,standalone,deploySite};
