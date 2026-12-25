// Node.js。只读 DefaultData 的人物和服装样本，全部变化在临时字节数组中完成。
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {parse,compare}=require('../compare/reader.js');
const game=path.resolve(process.argv[2]||'E:/ILLGAMES/SamabakeScramble');
const tally={files:0,unchanged:0,shapes:0,covers:0,negativeKeys:0,trailing:0,flags:0,rejected:0};
let short,long,suit,person;
function changed(a,node,flags=false){
 const copy=Uint8Array.from(a.bytes),p=node.raw.byteOffset-a.bytes.byteOffset;
 if(flags){assert([194,195].includes(copy[p]));copy[p]^=1}
 else{assert.equal(copy[p],202);new DataView(copy.buffer).setFloat32(p+1,node.v===.375?.625:.375)}
 return compare(a,parse(copy));
}
for(const category of ['chara','coordinate'])for(let i=0;i<4;i++){
 const dir=path.join(game,'DefaultData',String(i),category,'female');
 for(const name of fs.readdirSync(dir).sort().filter(s=>s.toLowerCase().endsWith('.png'))){
  const file=path.join(dir,name),info=fs.statSync(file);
  assert(info.size<8*1024*1024);
  assert(fs.realpathSync(file).toLowerCase().startsWith((fs.realpathSync(path.join(game,'DefaultData'))+path.sep).toLowerCase()));
  const bytes=new Uint8Array(fs.readFileSync(file)),a=parse(bytes);
  tally.files++;
  const identical=compare(a,parse(bytes.slice()));
  assert(identical.identical);assert.equal(identical.changed.length+identical.shapes.length+identical.covers.length+identical.switches.length,0);
  tally.unchanged++;
  if(category==='chara'){
   person=a;
   if(a.faceCount===51)short=a;else long=a;
   for(const [k,n] of a.shapes){
    const diff=changed(a,n);
    assert(!diff.identical);assert.deepEqual(diff.shapes,[{key:k,kind:'变化'}]);
    assert.deepEqual(diff.changed,['Custom',k.startsWith('face')?'Custom · 面部':'Custom · 身体']);
    assert(!diff.unknownFaceSlot&&!diff.covers.length&&!diff.switches.length);
    tally.shapes++;
   }
   if(a.trailing){
    const diff=changed(a,a.trailing);
    assert(diff.unknownFaceSlot&&!diff.shapes.length);tally.trailing++
   }
  }else suit=a;
  for(const [key,item]of a.covers){
   const diff=changed(a,item);
   assert.deepEqual(diff.covers,[{key,kind:'变化'}]);assert(!diff.shapes.length);
   assert(diff.changed.includes('Coordinate'));tally.covers++;
   if(key.split('/')[2]<0)tally.negativeKeys++
  }
  const [key,item]=a.flags.entries().next().value;
  assert.deepEqual(changed(a,item,true).switches,[{key,kind:'变化'}]);tally.flags++;
  assert.throws(()=>parse(bytes.subarray(0,bytes.length-1)));tally.rejected++;
  const corrupt=bytes.slice();corrupt[29]^=1;
  assert.throws(()=>parse(corrupt),/PNG/);tally.rejected++;
  const future=bytes.slice();const start=a.groups.get('卡片前缀').byteOffset-bytes.byteOffset;
  future[start+4+1+future[start+4]+1]=57;
  assert.throws(()=>parse(future),/版本/);tally.rejected++;
 }
}
assert.deepEqual(compare(short,long).faceLengths,[51,52]);assert(compare(short,long).unknownFaceSlot);
assert.throws(()=>compare(person,suit),/同一类型/);
assert.deepEqual(tally,{files:165,unchanged:165,shapes:3880,covers:68,negativeKeys:12,trailing:36,flags:165,rejected:495});
console.log(JSON.stringify({...tally,matchedMixedLengths:true,rejectedDifferentKinds:true},null,1));
