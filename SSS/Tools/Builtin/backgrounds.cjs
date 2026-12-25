// Register the six supplied PNGs byte-for-byte. Rebuilds read only the local library.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const root=path.resolve(__dirname,'../../abdata');
const names=['粉色卧室','蓝色卧室','商店街','海滨沙滩','咖啡馆','林间神社'];
const source=path.resolve(process.argv[2]);
const images=names.map((name,i)=>{
 const file='sv_mapsample0'+i+'.png',raw=fs.readFileSync(path.join(source,file));
 assert.equal(raw.toString('hex',0,8),'89504e470d0a1a0a');
 const width=raw.readUInt32BE(16),height=raw.readUInt32BE(20);
 assert.equal(width,1920);assert.equal(height,1080);
 const asset=createHash('sha256').update(raw).digest('hex')+'.png';
 const output=path.join(root,'standard/textures',asset);
 if(!fs.existsSync(output))fs.writeFileSync(output,raw,{flag:'wx'});
 assert.ok(fs.readFileSync(output).equals(raw));
 return {id:'svs0'+i,name,source:'DefaultData/common/bg/'+file,asset,width,height}
});
fs.writeFileSync(path.join(root,'source/manifests/backgrounds-0000.json'),
 JSON.stringify({format:'charaAuto.Backgrounds',version:1,images},null,2)+'\n');
console.log('Registered original backgrounds:',images.length);
