// One-time registration of the ShaderDelivery inputs. A web rebuild never reads the source drive.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../../abdata');
const source=path.resolve(process.argv[2]||'.');
const read=f=>fs.readFileSync(path.join(source,f));
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const runtime=read('30_ShaderDelivery/runtime/svs.mjs');
if(!runtime.equals(fs.readFileSync(path.join(__dirname,'../../Shaders/SVS/Vendor/svs.mjs'))))throw Error('Unexpected ShaderDelivery version');
const portrait=require('./svs-portrait.cjs')(source);
const cloth=require('./svs-cloth.cjs')(source);
const bytes=Buffer.from(JSON.stringify({version:1,portrait,cloth}));
const hash=sha(bytes);
const location=path.join(root,'material','shaders');
fs.mkdirSync(location,{recursive:true});
const output=path.join(location,hash+'.json');
if(!fs.existsSync(output))fs.writeFileSync(output,bytes,{flag:'wx'});
if(sha(fs.readFileSync(output))!==hash)throw Error('Shader input digest mismatch');
const files=[...['sources.json','routes.json','547/96.json','547/97.json','524/138.json','483/97.json'].map(f=>'18_ShaderValidation/Cloth/'+f),
 '25_PortraitForward/samples/assets.js','25_PortraitForward/samples/frames.js',
 ...['scene.json','aa.json','skin.json','controls.json','top.json','svs.mjs'].map(name=>'30_ShaderDelivery/runtime/'+name)];
const manifest={format:'charaAuto.SVS.Shaders',version:1,source:'30_ShaderDelivery',character:'0000',
 sha256:hash,bytes:bytes.length,module:sha(runtime),inputs:Object.fromEntries(files.map(f=>[f,sha(read(f))])),
 preset:portrait.material,images:Object.keys(portrait.images).length,parts:['base','head','front','back',...new Set(Object.values(cloth.garments).map(t=>t.slot))],
 garments:Object.fromEntries(Object.entries(cloth.garments).map(([glb,{key,shader,program,reference,programHash,family,material,aux,linear,rampFallback}])=>
  [key,{glb,shader,program,reference,programHash,family,material,aux,linear,rampFallback}]))};
fs.writeFileSync(path.join(root,'source/manifests','svs-shaders-0000.json'),JSON.stringify(manifest,null,2)+'\n');
console.log(manifest.sha256,manifest.bytes,manifest.images)
