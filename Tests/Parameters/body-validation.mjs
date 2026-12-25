import {loadDependency} from '../../SSS/Tools/Dependencies.mjs';
// In-memory numerical gauge for the 40 ordinary body controls. No character files.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
const {Vector3}=await loadDependency('three');
const {default:validator}=await loadDependency('gltf-validator');
import {Assembly} from '../../SSS/Core/Engine/Assembly/assembly.mjs';
import {params,defaults} from '../../SSS/Core/IO/Cards/cards.mjs';
import {checked,empty,piece} from '../../SSS/Core/Shared/document.mjs';
import {drivenKeys,resetFoundation} from '../../SSS/Core/Engine/Assembly/foundation.mjs';

const keys=Array.from({length:40},(_,i)=>'body'+i);
assert.deepEqual(new Set(params.map(p=>p.key).filter(k=>/^body\d+$/.test(k))),new Set(keys));
const levels=[0,.25,.5,.75,1], tolerance=1e-7; // metres
const corners=[[-.5,0],[.5,0],[.5,1],[-.5,1]];
const influences=[[1,0,0,0],[.5,.5,0,0],[.25,.25,.5,0],[.125,.25,.25,.375]];

// Ten independent panels with four serial joints each. The four corners have
// one, two, three and four positive influences. A second copy follows the rig.
function panelStrip(){
 const nodes=[{name:'Root',children:[]}],position=[],indices=[],joints=[],weights=[];
 const inverse=(x,y)=>[1,0,0,0,0,1,0,0,0,0,1,0,-x,-y,0,1];
 const matrices=inverse(0,0);
 for(let i=0;i<10;i++){
  const x=i*2,k=i*4,start=nodes.length;
  nodes[0].children.push(start);
  nodes.push(
   {name:'Slide'+i,translation:[x,0,0],children:[start+1]},
   {name:'Turn'+i,translation:[.125,.125,0],children:[start+2]},
   {name:'Stretch'+i,translation:[0,.25,0],children:[start+3]},
   {name:'Tip'+i,translation:[0,.25,0]}
  );
  matrices.push(...inverse(x,0),...inverse(x+.125,.125),...inverse(x+.125,.375),...inverse(x+.125,.625));
  for(const [c,[cx,cy]] of corners.entries()){
   position.push(x+cx,cy,0);
   weights.push(...influences[c]);
   joints.push(...influences[c].map((w,j)=>w?start+j:0));
  }
  indices.push(k,k+1,k+2,k,k+2,k+3);
 }
 const buffers=[],bufferViews=[],accessors=[];
 let length=0;
 function attr(array,type,size,extra={}){
  const bufferView=bufferViews.length;
  bufferViews.push({buffer:0,byteOffset:length,byteLength:array.byteLength});
  buffers.push(Buffer.from(array.buffer));length+=array.byteLength;
  return accessors.push({bufferView,componentType:array instanceof Uint16Array?5123:5126,
   count:array.length/size,type,...extra})-1
 }
 const attributes={
  POSITION:attr(Float32Array.from(position),'VEC3',3,{min:[-.5,0,0],max:[18.5,1,0]}),
  JOINTS_0:attr(Uint16Array.from(joints),'VEC4',4),
  WEIGHTS_0:attr(Float32Array.from(weights),'VEC4',4)
 };
 const primitive={attributes,indices:attr(Uint16Array.from(indices),'SCALAR',1)};
 const skin={skeleton:0,joints:nodes.map((_,i)=>i),inverseBindMatrices:attr(Float32Array.from(matrices),'MAT4',16)};
 const mesh=nodes.push({name:'Panels',mesh:0,skin:0})-1;
 return Buffer.from(JSON.stringify({asset:{version:'2.0'},scene:0,scenes:[{nodes:[0,mesh]}],nodes,
  skins:[skin],meshes:[{primitives:[primitive]}],accessors,bufferViews,
  buffers:[{byteLength:length,uri:'data:application/octet-stream;base64,'+Buffer.concat(buffers).toString('base64')}]}))
}

const data=panelStrip(),id='a'.repeat(64)+'.gltf';
const {issues}=await validator.validateBytes(data,{format:'gltf'});
assert.equal(issues.numErrors+issues.numWarnings,0,JSON.stringify(issues.messages));
const assembly=new Assembly({check(){},async file(asset){assert.equal(asset,id);return new File([data],id)}});
const doc={...empty(),values:defaults(),parts:[piece('base',id),{...piece('top',id),mode:'skin'}]};
for(let i=0;i<10;i++){
 const k=i*4;
 doc.bindings.push(
  {key:keys[k],slot:'base',target:'Slide'+i,kind:'position',axis:'x',low:-.125,center:0,high:.25},
  {key:keys[k+1],slot:'base',target:'Turn'+i,kind:'rotation',axis:'z',
   curve:Array.from({length:25},(_,n)=>[n/24,48*((n/24)**2-.25)])},
  {key:keys[k+2],slot:'base',target:'Stretch'+i,kind:'scale',axis:'y',low:.75,center:1,high:1.25},
  {key:keys[k+3],slot:'base',target:'Tip'+i,kind:'position',axis:'z',low:-.125,center:0,high:.125},
  {key:keys[k+3],slot:'base',target:'Tip'+i,kind:'position',axis:'y',low:-.0625,center:0,high:.0625}
 )
}

// Scalar oracle independent of Three.js transforms and the application's curve
// evaluator. A sampled quadratic's chord exceeds x² by f(1-f) / intervals².
function expected(i,c){
 const [u,v,w,t]=keys.slice(i*4,i*4+4).map(key=>doc.values[key]);
 const dx=(u-.5)*(u<.5?.25:.5),scale=.75+.5*w,dz=(t-.5)*.25;
 const f=(v*24)%1,angle=(v*v+f*(1-f)/576-.25)*48*Math.PI/180;
 const [x,y]=corners[c],[p,r,s,e]=influences[c];
 const a=(r+s+e)*(x-.125);
 const b=(r+s+e)*(y-.125)+(s+e)*(scale-1)*(y-.375)+e*dz*.5*scale;
 return [i*2+dx+p*x+(1-p)*.125+Math.cos(angle)*a-Math.sin(angle)*b,
  p*y+(1-p)*.125+Math.sin(angle)*a+Math.cos(angle)*b,e*dz]
}

const report={
 scope:'通用形变通道数值校验。使用独立几何校准片和合成联动规则，未做实际 SVS 人物对照，未验证人体部位或原作曲线。',
 svsVerified:false,channels:keys.length,levels,singleCases:0,combinationCases:0,resetCases:0,
 rig:{panels:10,joints:41,influences:[1,2,3,4],bindings:doc.bindings.length,sharedSkin:true},
 toleranceM:tolerance,maxErrorM:0,maxResetErrorM:0,maxWeightSumError:0,maxSharedGapM:0,vertexChecks:0,
 samples:[]
};
try{
 await assembly.sync(doc);
 assert.deepEqual(drivenKeys(doc,assembly),new Set(keys));
 const [base,linked]=['base','top'].map(slot=>assembly.units.get(slot).meshes[0]);
 assert.equal(base.skeleton.bones.length,41);
 assert.notEqual(base,linked);
 for(const [j,bone] of linked.skeleton.bones.entries())assert.equal(bone,base.skeleton.bones[j]);
 for(const mesh of [base,linked]){
  const {skinWeight,position}=mesh.geometry.attributes;
  assert.equal(position.count,40);
  for(let j=0;j<40;j++){
   const weights=[0,1,2,3].map(k=>skinWeight.getComponent(j,k));
   assert.deepEqual(weights,influences[j%4]);
   report.maxWeightSumError=Math.max(report.maxWeightSumError,Math.abs(weights.reduce((a,b)=>a+b)-1))
  }
 }
 function checkPose(label){
  assembly.apply(checked(doc));
  assert.deepEqual(assembly.warnings,[]);
  let peak=0,error=0;
  for(let j=0;j<40;j++){
   const target=new Vector3(...expected(Math.floor(j/4),j%4));
   const a=base.getVertexPosition(j,new Vector3()),b=linked.getVertexPosition(j,new Vector3());
   const rest=new Vector3().fromBufferAttribute(base.geometry.attributes.position,j);
   error=Math.max(error,a.distanceTo(target),b.distanceTo(target));
   peak=Math.max(peak,a.distanceTo(rest));
   report.maxSharedGapM=Math.max(report.maxSharedGapM,a.distanceTo(b));
   report.vertexChecks+=2
  }
  assert.ok(error<=tolerance,label+' error '+error+' m');
  report.maxErrorM=Math.max(report.maxErrorM,error);
  return peak
 }
 function reset(){
  resetFoundation(doc);
  assert.deepEqual(doc.values,defaults());
  const drift=checkPose('reset');
  assert.ok(drift<=tolerance);
  report.maxResetErrorM=Math.max(report.maxResetErrorM,drift);
  report.resetCases++
 }
 for(const key of keys){
  const peakMotionM=levels.map(level=>{
   doc.values[key]=level;
   const peak=checkPose(key+' @ '+level);
   assert.equal(peak>tolerance,level!==.5);
   report.singleCases++;
   return peak
  });
  report.samples.push({key,peakMotionM});
  reset()
 }
 for(const value of [()=>0,()=>1,i=>i%2,i=>((37*i+13)%101)/100]){
  keys.forEach((key,i)=>{doc.values[key]=value(i)});
  assert.ok(checkPose('combined')>tolerance);
  report.combinationCases++;
  reset()
 }
 assert.ok(report.maxSharedGapM<=tolerance);
 report.passed=true
}finally{assembly.dispose()}
const dir=new URL('../../Tests/Reports/sss/validation/',import.meta.url);
await mkdir(dir,{recursive:true});
await writeFile(new URL('body.json',dir),JSON.stringify(report,null,2)+'\n');
console.log('PASS',report.singleCases,'individual,',report.combinationCases,'combined,',report.resetCases,
 'resets,',report.vertexChecks,'vertex checks, max error',report.maxErrorM,'m')
