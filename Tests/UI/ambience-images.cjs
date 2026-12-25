const deps=require('../Shared/deps.cjs');
// Keep the original pre-ambience baseline immutable, even when re-running tests.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {PNG}=deps('pngjs'),sha=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
const out=path.resolve(__dirname,'../../Tests/Reports/sss/0000');
const read=f=>fs.readFileSync(path.join(out,f)),report=k=>JSON.parse(read(k+'.json'));
const previous=report('editor-performance/svs-verification-before-ambience'),svs=report('svs/verification'),scene=report('ambience/verification');
assert.equal(previous.webpage,'2717659c972b81daf6c45000ebab21bafcc2baa9781e0eda7c082cfb80344605');
assert.equal(svs.webpage,scene.webpage);
function image(dir,name,expected){
 const b=read(dir+'/'+name+'.png');assert.equal(sha(b),expected);return PNG.sync.read(b)
}
const edges={},views={};
for(const mode of ['svs','mtoon']){
 const [off,on]=[0,3].map(n=>image('ambience',mode+'-'+n,scene.images[mode+'-'+n]));
 assert.deepEqual([on.width,on.height],[1168,909]);
 edges[mode]={};
 // Left sleeve, forearm and chin in the fixed half-body view. Count dark,
 // newly covered pixels. Keep antialiasing samples out of the colour check.
 for(const [area,x0,x1,y0,y1] of [['arm',208,329,812,904],['shirt',244,420,562,694],['chin',519,649,451,492]]){
  let pixels=0;
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
   const i=4*(on.width*y+x),p=on.data;
   if(off.data[i+1]-p[i+1]<20)continue;
   const [r,g,b]=p.subarray(i,i+3);
   const ink=mode==='mtoon'?Math.abs(r-70)+Math.abs(g-54)+Math.abs(b-71)<10:
    area==='shirt'?r<65&&g<65&&b<65:r>90&&r<170&&g>=55&&g<94&&Math.abs(g-b)<6;
   if(ink)pixels++
  }
  assert.ok(pixels>50,mode+' '+area+' ink '+pixels);edges[mode][area]=pixels
 }
}
const photo=new Set(['bust','casual','office','swim','casual-return','left','back','angle']);
for(const [name,digest] of Object.entries(svs.screenshots)){
 if(name.startsWith('editor-')||['lighting','display'].includes(name))continue;
 const a=image('editor-performance/svs-before-ambience',name,previous.screenshots[name]);
 const b=image('svs',name,digest);
 assert.deepEqual([a.width,a.height],[b.width,b.height]);
 const sceneImage=photo.has(name);
 if(sceneImage)assert.equal(b.data.toString('hex',0,3),a.data.toString('hex',0,3));
 else {
  // Google is a centred radial sweep. The two bottom corners both reach
  // #e2eaf6, and the left margin opposite the key light is brighter.
  const corner=4*b.width*(b.height-1),middle=4*b.width*Math.floor(.45*b.height);
  for(const i of [corner,b.data.length-4]){
   assert.ok([226,234,246].every((v,k)=>Math.abs(v-b.data[i+k])<=6),name+' google corner '+b.data.subarray(i,i+3));
   assert.ok(b.data[middle]-b.data[i]>7,name+' missing radial gradient');
  }
 }
 let tested=0,changed=0;
 const delta=(p,i,q,j)=>Math.max(Math.abs(p[i]-q[j]),Math.abs(p[i+1]-q[j+1]),Math.abs(p[i+2]-q[j+2]));
 for(let i=0;i<a.data.length;i+=4){
  if(!sceneImage&&delta(a.data,i,a.data,0)<10)continue;
  tested++;
  if(delta(a.data,i,b.data,i)>10)changed++
 }
 assert.ok(tested>300000&&changed/tested<(sceneImage ? .002 : .015),name+' '+changed+'/'+tested);
 views[name]={sceneImage,changed,tested}
}
assert.equal(Object.keys(views).length,22);
assert.equal(svs.screenshots.back,previous.screenshots.back);
fs.writeFileSync(path.join(out,'ambience/pixels.json'),JSON.stringify({webpage:scene.webpage,baseline:previous.webpage,edges,views},null,2)+'\n');
console.log('PASS 22 SVS views and shirt/skin colours',edges)
