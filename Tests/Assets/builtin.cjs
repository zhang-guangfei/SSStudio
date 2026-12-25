const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {fixture}=require('../Fixtures/fixtures.cjs');
const compile=require('../../SSS/Tools/Builtin/compile.cjs');
const base=fs.realpathSync.native(os.tmpdir()),root=fs.mkdtempSync(path.join(base,'sss-builtin-'));
const dir=path.join(root,'female'),file=name=>path.join(dir,name);
const write=(name,data)=>fs.writeFileSync(file(name),data);
const head=fixture({offset:1}),body=fixture();
function variant(change){
 const end=20+head.readUInt32LE(12),doc=JSON.parse(head.toString('utf8',20,end));
 change(doc);
 const json=Buffer.from(JSON.stringify(doc)),padding=Buffer.alloc((-json.length)&3,32);
 const output=Buffer.concat([head.subarray(0,20),json,padding,head.subarray(end)]);
 output.writeUInt32LE(output.length,8);output.writeUInt32LE(json.length+padding.length,12);
 return output
}
try{
 assert.equal(compile(dir),null);
 fs.mkdirSync(dir);assert.equal(compile(dir),null);
 write('head.glb',head);assert.throws(()=>compile(dir),/body\.glb/);
 write('body.glb',head);assert.throws(()=>compile(dir),/头部模型/);
 write('body.glb',body);
 const pack=JSON.parse(JSON.stringify(compile(dir)));
 assert.equal(pack.mode,'world');assert.equal(pack.profile,null);
 assert.deepEqual(Buffer.from(pack.head,'base64'),head);
 assert.deepEqual(Buffer.from(pack.body,'base64'),body);
 write('config.json','{"mode":"socket"}');assert.throws(()=>compile(dir),/config\.json/);
 write('config.json','{"mode":"skin"}');
 const profile=JSON.stringify({format:'charaAuto.Profile',version:1,values:{face0:.4}});
 write('profile.json',profile);
 assert.deepEqual(compile(dir),{...pack,profile,mode:'skin'});
 write('profile.json',JSON.stringify({format:'charaAuto.Profile',version:1,values:{body0:1.2}}));
 assert.throws(()=>compile(dir),/起始参数/);
 for(const slot of ['top','head']){
  write('profile.json',JSON.stringify({format:'charaAuto.Profile',version:1,bindings:[
   {slot,key:'body0',kind:'position',target:'Pivot',axis:'x',low:-1,center:0,high:1}]}));
  assert.throws(()=>compile(dir),/profile\.json/)
 }
 for(const text of ['{','{}','{"format":"charaAuto.Profile","version":1,"version":2}',
  '{"format":"charaAuto.Profile","version":1,"bindings":[{}]}'])
  {write('profile.json',text);assert.throws(()=>compile(dir),/profile\.json/)}
 write('profile.json',profile);
 for(const raw of [head.subarray(0,70),variant(x=>{x.images[0]={uri:'texture.png'}}),
   variant(x=>{x.scenes[0].nodes=[]}),variant(x=>{delete x.nodes[2].skin})]){
  write('head.glb',raw);assert.throws(()=>compile(dir),/head\.glb/)
 }
 write('head.glb',head);assert.equal(compile(dir).mode,'skin');
 console.log('PASS builtin source checks, GLB round-trip, profile, skin, missing and invalid inputs')
}finally{
 const actual=fs.realpathSync.native(root);
 assert.ok(actual===root&&path.dirname(actual)===base&&/^sss-builtin-[a-z0-9]{6}$/i.test(path.basename(actual)));
 fs.rmSync(actual,{recursive:true,force:false,maxRetries:3,retryDelay:200})
}
