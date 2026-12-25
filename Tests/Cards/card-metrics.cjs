const deps=require('../Shared/deps.cjs');
// Read only the existing study board. Coordinates are hand-picked inside each
// portrait. They measure the final displayed colors, not texture or lighting data.
const {PNG}=deps('pngjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const root=path.resolve(__dirname,'../..');
const source='Docs/UserGuide/default-study/01-presets.png';
const data=fs.readFileSync(path.join(root,source));
const sha256=createHash('sha256').update(data).digest('hex');
assert.equal(sha256,require('../../Docs/UserGuide/default-study/checks.json').files['01-presets.png']);
const image=PNG.sync.read(data);
assert.deepEqual([image.width,image.height],[1360,956]);
const points={
 '00':{left:93,top:235,skin:[114,136],cheek:[81,138],irisTop:[85,110],irisBottom:[85,117],hair:[112,24],hairLight:[126,40],shirt:[126,280]},
 '00_02':{left:727,top:235,skin:[114,153],cheek:[86,162],irisTop:[90,130],irisBottom:[89,142],hair:[112,46],hairLight:[129,67],shirt:[126,280]}
};
function sample(x,y,r){
 const rgb=[[],[],[]];
 for(let j=y-r;j<=y+r;j++)for(let i=x-r;i<=x+r;i++){
  const offset=(j*image.width+i)*4;
  assert.equal(image.data[offset+3],255);
  for(let k=0;k<3;k++)rgb[k].push(image.data[offset+k])
 }
 const median=rgb.map(c=>c.sort((a,b)=>a-b)[c.length>>1]);
 return {x,y,side:r*2+1,median,hex:'#'+Buffer.from(median).toString('hex')}
}
const cards={};
for(const [id,{left,top,...swatches}] of Object.entries(points)){
 const card=cards[id]={};
 for(const [name,[x,y]] of Object.entries(swatches)){
  card[name]=sample(x+left,y+top,name.startsWith('iris')?1:2)
 }
 assert.ok(card.irisBottom.median[0]>card.irisTop.median[0]);
 assert.ok(card.hairLight.median[0]>card.hair.median[0]);
 assert.ok(card.skin.median[1]>card.cheek.median[1]);
 console.log(id,Object.entries(card).map(([key,v])=>key+' '+v.hex).join(', '))
}
const result={source,sha256,cards,comparison:null,
 scope:'近景卡面上手工选定的小区域。坐标原点位于整张图板左上角，取各 sRGB 8 位通道中位数。卡面含光照和后期，不能反推原始贴图。未与三维人物帧比对。'};
const dest=path.join(root,'Tests/Reports/sss/validation');
fs.mkdirSync(dest,{recursive:true});
fs.writeFileSync(path.join(dest,'card-colors.json'),JSON.stringify(result,null,2)+'\n');
