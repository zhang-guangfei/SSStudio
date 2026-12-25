const deps=require('../Shared/deps.cjs');
// Optional QA against the user's render-calibration directory. No source
// files, reference images or validator scripts are needed at runtime.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {PNG}=deps('pngjs'),{createHash}=require('node:crypto');
const dir=path.resolve(__dirname,'../../Tests/Reports/sss/0000');
const ref=path.join(process.argv[2],'15_RenderCalibration','front.png');
const read=file=>fs.readFileSync(path.join(dir,file));
const check=JSON.parse(read('verification.json'));
const frame=read('mtoon-face.png'),photo=fs.readFileSync(ref);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
assert.equal(sha(frame),check.screenshots['mtoon-face.png']);
assert.equal(check.offline.mtoon.light.style,'mtoon');
const a=PNG.sync.read(photo),b=PNG.sync.read(frame);
const left=980,top=162,windowSize=600;
assert.ok(a.width>=left+windowSize&&a.height>=top+windowSize);
// Fixed central rectangle inside the hair and face on both views.
// Only isotropic scale and x/y translation are adjustable.
const roi={x:200,y:140,width:200,height:300};
function error(height,x,y,stride){
 let sum=0,count=0;
 for(let j=roi.y;j<roi.y+roi.height;j+=stride){
  const v=Math.floor((j+.5-y)*b.height/height);
  assert.ok(v>=0&&v<b.height);
  for(let i=roi.x;i<roi.x+roi.width;i+=stride){
   const u=Math.floor((i+.5-300-x)*b.height/height+b.width/2);
   assert.ok(u>=0&&u<b.width);
   const p=4*((j+top)*a.width+i+left),q=4*(v*b.width+u);
   for(let k=0;k<3;k++)sum+=Math.abs(a.data[p+k]-b.data[q+k]);
   count++
  }
 }
 return {height,x,y,mae:sum/(3*count),count}
}
let best=error(600,0,0,3);
for(let h=520;h<=632;h+=4)for(let x=-12;x<=12;x+=2)for(let y=-6;y<=54;y+=2){
 const fit=error(h,x,y,3);if(fit.mae<best.mae)best=fit
}
const result={format:'charaAuto.MToonReference',time:new Date().toISOString(),
 frame:sha(frame),reference:sha(photo),source:'15_RenderCalibration/front.png',
 referenceWindow:{left,top,windowSize},roi,initial:error(600,0,0,1),aligned:error(best.height,best.x,best.y,1),
 method:'Nearest sRGB8 RGB MAE. Height is scaled frame height. x is horizontal center offset, y is top offset. Coarse search every third pixel, final measurement on all ROI pixels.',
 scope:'限正面固定矩形内的贴图和明暗差异。与 V2 全轮廓口径不同，不能换算成还原率。'};
fs.writeFileSync(path.join(dir,'calibration.json'),JSON.stringify(result,null,2)+'\n');
console.log(result);
