// Build the small runtime correction table without changing an existing
// content-addressed body, its profile or any previously saved card.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {unzipSync}=require('three/addons/libs/fflate.module.js');
const root=path.resolve(__dirname,'../..');
const dir=path.join(root,'DefaultData/Character/0000');
const {sha256}=require(path.join(dir,'runtime.json'));
const zip=fs.readFileSync(path.join(root,'abdata/bundles',sha256+'.sss.zip'));
const doc=JSON.parse(Buffer.from(unzipSync(zip,{filter:file=>file.name==='assembly.json'})['assembly.json']));
const {tracks}=require(path.join(root,'abdata/source/manifests/body-0000.json'));
const base=doc.parts.find(p=>p.slot==='base').asset;
const curves=[],rules={},delta={};
// Retain only those control groups that receive a correction. Match every
// sample of a group before applying it, so even a one-point edit opts out.
const keys=new Set([-4,-3,-2,-1,3,4,5,6,7,8,9,10,11,15,17,21,25,26,28,34].map(i=>'body'+i));
for(const {slot,key,kind,target,axis,curve} of doc.bindings){
 if(slot!=='base'||!keys.has(key))continue;
 const y=curve.map(([t,v],i)=>{assert.equal(t,i/(curve.length-1));return v});
 let n=curves.findIndex(c=>c.length===y.length&&c.every((v,i)=>v===y[i]));
 if(n<0)n=curves.push(y)-1;
 (rules[key]??={})[target+'/'+kind+'/'+axis]=n
}
assert.equal(Object.keys(rules).length,keys.size);
for(const [name,axes] of Object.entries({
 bust01_size:'Py Pz Rx Ry Sx Sy Sz',bust02_size:'Pz Sx Sy Sz',bust03_size:'Pz Sx Sy',
 bust00_C_size:'Pz Sx Sy Sz',bust_tz_size:'Sx Sy Sz',bust_tz:'Pz Sx Sy Sz',
 bust00_C_shape1:'Pz Sx Sy',bust01_shape1:'Pz Rx Ry Sx Sy',
 bust02_shape1:'Pz Ry Sx Sy Sz',bust03_shape1:'Pz Rx Sx Sy Sz',
 bust01_shape2:'Py Pz Rx',bust01_shape3:'Rx',
 bust_ty:'Py Pz',bust_rx:'Py Pz Rx',bust_L_ry:'Pz Ry',bust_R_ry:'Ry',
 bust_L_tx:'Px',bust_R_tx:'Px',bust00_C_ty:'Py Pz',bust00_C_ry:'Pz',bust00_C_rx:'Py Pz Rx',
 bust00_aid03:'Pz',bust00_aid02:'Pz',bust00_C_aid03:'Pz',
 ...Object.fromEntries(['L','R'].flatMap(side=>[
  ['bnip01_bustsize_'+side,'Pz Sx Sy Sz'],['bnip02_root_bustsize_'+side,'Pz Sx Sy'],
  ['bnip02_tip_bustsize_'+side,'Pz']
 ])),
 bnip01:'Sx Sy',arm_L_aid03:'Sz',arm_R_aid03:'Sz',berry:'Py Rx Sx Sz',
 siri_aid_thigh:'Pz',shoulder:'Sz'
})){
 for(const axis of axes.split(' ')){
  const y=tracks['cf_a_'+name][axis];
  assert.equal(y.length,25);
  delta[name+'/'+axis]=y.map(v=>{
   // The YXZ bind yaw of t_bust01 is ±22.2 degrees. The opening
   // controller at 50% is ±21.04 degrees, not the bind rotation.
   const origin=axis==='Ry'&&name==='bust_L_ry'?-22.2:
    axis==='Ry'&&name==='bust_R_ry'?22.2:y[12];
   let d=v-origin;
   if(axis[0]==='R')d=(d+540)%360-180;
   return +d.toFixed(8)
  })
 }
}
const text=JSON.stringify({base,rules,curves,delta})+'\n';
const output=path.join(dir,'body-curves.json');
if(process.argv.includes('--check'))assert.equal(fs.readFileSync(output,'utf8').replace(/\r\n/g,'\n'),text);
else fs.writeFileSync(output,text);
console.log('Body curves',curves.length,'unique controls,',Object.keys(delta).length,'correction channels');
