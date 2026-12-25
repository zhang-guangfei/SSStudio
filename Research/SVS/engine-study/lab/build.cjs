const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const modules=process.env.SSSTUDIO_NODE_MODULES||path.join(__dirname,'node_modules');
const esbuild=require(path.join(modules,'esbuild'));
function bundle(file,outfile,platform){
 esbuild.buildSync({entryPoints:[path.join(__dirname,file)],nodePaths:[modules],outfile,bundle:true,minify:true,platform,target:'es2021',
  legalComments:'inline',banner:{js:'/*! Original SSStudio lab. Includes Three.js, MIT, see THREE-LICENSE.txt. */'}});
}
if(process.argv.includes('--test')){
 const out=fs.mkdtempSync(path.join(os.tmpdir(),'ssstudio-lab-'));
 const testFile=path.join(out,'test.cjs');
 try{bundle('tests.mjs',testFile,'node');require(testFile)}
 finally{if(fs.existsSync(testFile))fs.unlinkSync(testFile);fs.rmdirSync(out)}
}else bundle('main.mjs',path.join(__dirname,'app.js'),'browser');
