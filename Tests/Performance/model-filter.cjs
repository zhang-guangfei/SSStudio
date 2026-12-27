const assert=require('node:assert/strict');
const {deflateSync}=require('node:zlib');
const {unzlibSync}=require('../Shared/deps.cjs')('three/addons/libs/fflate.module.js');
const {sha,selectedFoundation}=require('../../SSS/editor-inputs.cjs');
const {filterModel,restoreModel}=require('../../SSS/Core/IO/Packages/model-filter.mjs');
const compress=bytes=>deflateSync(bytes,{level:9});
const stats={files:0,raw:0,deflated:0,filtered:0,inflateMs:0,restoreMs:0};
for(const [id,file] of Object.entries(selectedFoundation().looks.files)){
 if(file.kind!=='model')continue;
 const original=Buffer.from(file.content,'base64');
 const filtered=Buffer.from(original);
 assert.equal(filterModel(filtered),filtered);
 const packed=compress(filtered);
 const start=performance.now();
 const decoded=unzlibSync(packed);
 const inflated=performance.now();
 assert.equal(restoreModel(decoded),decoded);
 stats.restoreMs+=performance.now()-inflated;
 stats.inflateMs+=inflated-start;
 assert.equal(sha(decoded)+'.glb',id);
 assert.ok(original.equals(decoded),file.name);
 stats.files++;
 stats.raw+=original.length;
 stats.deflated+=compress(original).length;
 stats.filtered+=packed.length
}
assert.ok(stats.files>0&&stats.filtered<stats.deflated);
console.log('GLB lossless round trip',stats);
