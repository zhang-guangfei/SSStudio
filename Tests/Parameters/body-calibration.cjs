const deps=require('../Shared/deps.cjs');
// Exercise the actual uploaded skins and offline recipe without a renderer.
// Run with node ../Tests/Parameters/body-calibration.cjs <sources> from SSS.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {createHash}=require('node:crypto');
const {Vector3}=deps('three');
const {unzipSync}=deps('three/addons/libs/fflate.module.js');
const {piece,empty,checked}=require('../../SSS/Core/Shared/document.mjs');
const {Assembly}=require('../../SSS/Core/Engine/Assembly/assembly.mjs');
const {preflight}=require('../../SSS/Core/IO/Models/models.mjs');
const lib=path.resolve(__dirname,'../../SSS/abdata');
const read=file=>fs.readFileSync(path.join(lib,file));
const manifest=name=>JSON.parse(read('source/manifests/'+name+'-0000.json'));
const digest=b=>createHash('sha256').update(b).digest('hex');
const entries=unzipSync(read('source/models/0000/edited/samples.zip'));
const parts=new Map([['base',{g:preflight(entries['body.glb']),verified:manifest('rig').parts.body}]]);
const preset=require('../../SSS/Core/IO/Cards/Codec/codec.js').default.parse(new Uint8Array(
 read('source/configurations/0000/ill_Default_Female__33947696230833374.bytes')));
const shapeValues=Object.fromEntries([...preset.shapes].map(([key,item])=>[key,item.v]));
const {bindings,report,channelsUsed}=require('../../SSS/Tools/Builtin/body-bindings.cjs')({lib,entries,parts,shapeValues});
const {params,lerpRule}=require('../../SSS/Core/Engine/Parameters/parameters.mjs');
const {checkBindings}=require('../../SSS/Core/Shared/document.mjs');
const source=manifest('body'),external=process.argv[2];
const channels=new Map(channelsUsed.map(r=>[[r.key,r.target,r.axis].join('/'),r]));
const pathFile=path.resolve(__dirname,'../../Tests/Fixtures/Engine/influence.csv');
const paths=new Set(fs.readFileSync(pathFile,'utf8').trim().split(/\r?\n/).slice(1).map(row=>{
 const [id,,,name,axis,target,to]=row.split(',');
 return ['body'+id,name,axis,target,to].join('/')
}));
const same=bindings.find(b=>b.mix);
assert.throws(()=>checkBindings([same,same]));
assert.throws(()=>checkBindings([same,{...same,key:'body-1',mix:undefined}]));
assert.throws(()=>checkBindings([{...same,kind:'morph',target:0,mix:true}]));
let springs=null;
if(external){
 const probe=String.raw`
from pathlib import Path
import sys,runpy,json,hashlib
root=Path(sys.argv[1])
s=runpy.run_path('source-body.py')
assert json.loads(json.dumps(s['load'](root)))==json.loads(s['OUTPUT'].read_bytes())
f=root/'08_Structure/abdata/chara/body/bone/000.unity3d.jsonl'
items=list(map(json.loads,f.open(encoding='utf-8-sig')))
data={k:o for _,_,k,o in items}
def name(ref):return data[ref['m_PathID']]['m_Name']
cfg,=[o for _,typ,k,o in items if typ=='MonoBehaviour' and 'm_GameObject' in o and name(o['m_Script'])=='HumanMagicaSpringSetting' and name(o['m_GameObject'])=='p_cf_sv_body_bone_00']
out=[]
for side in 'LR':
 for i,entry in enumerate(cfg['_magicaBust'+side+'Bones'],1):
  spring=data[entry['_spring']['m_PathID']]
  assert name(spring['m_Script'])=='MagicaBoneSpring'
  node,=spring['useTransformList']
  bone=name(data[node['m_PathID']]['m_GameObject'])
  assert bone=='cf_j_bust0'+str(i)+'_'+side
  props=spring['clothParams']
  out.append(dict(target=bone,rate=entry['_rate'],gravity=props['gravity']['startValue'],springPower=props['springPower']))
assert len(out)==4
print(json.dumps(dict(sha256=hashlib.sha256(f.read_bytes()).hexdigest(),springs=out)))
`;
 springs=JSON.parse(require('node:child_process').execFileSync('python',['-X','utf8','-B','-c',probe,path.resolve(external)],
  {cwd:path.resolve(__dirname,'../../SSS/Tools/Builtin'),encoding:'utf8',windowsHide:true}));
 for(const [key,filter] of [['body-1',s=>s.target.includes('01_')],['body-2',s=>s.target.includes('02_')],['body-3',s=>s.gravity!==0]]){
  assert.deepEqual(bindings.filter(b=>b.key===key).map(b=>b.target),springs.springs.filter(filter).map(s=>s.target))
 }
}
const asset=digest(entries['body.glb'])+'.glb';
const doc=checked({...empty(),parts:[piece('base',asset)],bindings,values:{...shapeValues}});
const rig=new Assembly({check(){},file:id=>new File([entries['body.glb']],id)});
const wrap=x=>Math.atan2(Math.sin(x*Math.PI/180),Math.cos(x*Math.PI/180))*180/Math.PI;
function verify(b){
 const axis=b.kind[0].toUpperCase()+b.axis;
 const meta=channels.get([b.key,b.target,axis].join('/'));
 assert.ok(meta,b.key+' '+b.target+' '+axis);
 const {name,strength,reference}=meta,s=source.tracks[name][axis];
 const sign=['Px','Ry','Rz'].includes(axis)?-1:1,neutral=b.kind==='scale'?1:0;
 let residual=0;
 for(let i=0;i<=48;i++){
  const ix=i>>1,j=Math.min(ix+1,24);
  const value=i%2?(s[ix]+s[j])/2:s[ix];
  const delta=b.kind==='rotation'?wrap(s[ix]-s[reference])+(i%2?.5*wrap(s[j]-s[ix]):0):value-(reference===null?neutral:s[reference]);
  const recovered=(lerpRule(b,i/48)-neutral)/(sign*strength);
  residual=Math.max(residual,Math.abs(recovered-delta))
 }
 assert.ok(residual<1e-8);
 return {name,axis,target:b.target,strength,reference,mix:!!b.mix,residual,
  traced:paths.has([b.key,name,axis,b.target,axis].join('/'))}
}
async function run(){
 await rig.sync(doc);
 const mesh=rig.units.get('base').meshes[0],n=mesh.geometry.attributes.position.count;
 const point=new Vector3(),rest=Array.from({length:n},(_,i)=>mesh.getVertexPosition(i,new Vector3()));
 function measure(){
  rig.apply(doc);assert.deepEqual(rig.warnings,[]);
  let max=0,sum=0,moved=0;
  for(let i=0;i<n;i++){
   const d=mesh.getVertexPosition(i,point).distanceTo(rest[i])*1000;
   assert.ok(Number.isFinite(d));max=Math.max(max,d);sum+=d*d;
   if(d>.001)moved++
  }
  return {maxMm:max,rmsMm:Math.sqrt(sum/n),moved}
 }
 const rows=[];
 for(const {key,id,name} of params.filter(p=>p.area==='body')){
  const drives=bindings.filter(b=>b.key===key);
  const checks=id>=0?drives.map(verify):[];
  const samples=[0,.25,.5,.75,1].map(value=>{doc.values[key]=value;return {value,...measure()}});
  doc.values[key]=shapeValues[key];
  const resetMm=measure().maxMm;
  assert.equal(resetMm,0);assert.ok(samples.some(x=>x.maxMm>.01),key);
  rows.push({key,name,initial:shapeValues[key],resetMm,samples,drives:drives.length,
   traced:checks.filter(c=>c.traced).length,curves:checks,
   staticApproximation:id<0?drives.map(({target,axis,kind,curve})=>({target,axis,kind,curve})):undefined})
 }
 const curves=rows.flatMap(r=>r.curves);
 const result={scope:'44 个身体字段的离线基础绑定。原文件比对覆盖 40 项轨道与 4 个胸部弹簧点。此检查保留 4 项附加滑块的兼容绑定，运行时形变、物理与材质另见 test:body。未取得 SVS 实机逐帧骨架或渲染数据。',
  method:'每条曲线去除重定向增益、轴向反射及中值偏移，按 25 个原采样点和 24 个中间点还原源增量。residual 为该反算过程的数值误差。traced 表示源与目标轴在静态依赖表对应，不证明原作最终公式。五档顶点距离为 SSS 身体 T 姿势相对 00 起点的几何响应，单位为毫米。',
  sourceReparsed:!!external,sourceHashes:source.sources,influenceSha256:digest(fs.readFileSync(pathFile)),
  springs,summary:{...report,curveChecks:curves.length,matchedDependency:curves.filter(c=>c.traced).length,
   maxReverseError:Math.max(...curves.map(c=>c.residual)),maxResetMm:Math.max(...rows.map(c=>c.resetMm)),vertices:n},rows};
 assert.equal(rows.length,44);
 if(external)fs.writeFileSync(path.resolve(__dirname,'../../Tests/Reports/sss/0000/body-calibration.json'),JSON.stringify(result,null,2)+'\n');
 console.log('PASS calibration',result.summary)
}
run().finally(()=>rig.dispose()).catch(error=>{console.error(error);process.exitCode=1});
