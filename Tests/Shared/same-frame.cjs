const assert=require('node:assert/strict');
const {PNG}=require('./deps.cjs')('pngjs');

// Repeated MSAA resolves can round isolated RGB samples by one level.
// Count decoded channels, not PNG byte differences. Alpha must match.
module.exports=function sameFrame(first,second){
 if(first.equals(second))return true;
 const [a,b]=[first,second].map(bytes=>PNG.sync.read(bytes));
 assert.deepEqual([a.width,a.height],[b.width,b.height]);
 const limit=a.width*a.height*3*.001;
 let differences=0;
 for(let i=0;i<a.data.length;i++){
  const delta=Math.abs(a.data[i]-b.data[i]);
  if(delta&&(i%4===3||delta>1||++differences>limit))return false
 }
 return true
};
