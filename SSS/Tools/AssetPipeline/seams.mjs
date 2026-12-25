import {Vector3} from 'three'
import {demand} from '../../Core/Shared/document.mjs'

// Vertex pairs are chosen by the asset author. Zero distance is never assumed.
// A pair can include a measured source separation in metres as its third value.
export function seamProbe(assembly,specs=[]){
 demand(Array.isArray(specs)&&specs.length<=128,'接缝检测配置无效。')
 let total=0
 const ids=new Set()
 const target=ref=>{
  const mesh=assembly.units.get(ref?.slot)?.meshes[ref?.mesh]
  demand(mesh&&!mesh.isInstancedMesh&&Number.isInteger(ref.mesh),'未找到接缝检测网格。')
  return mesh
 }
 const v=new Vector3(),w=new Vector3()
 const world=(mesh,id,dst)=>{
  demand(Number.isInteger(id)&&id>=0&&id<mesh.geometry.attributes.position.count,'接缝顶点序号无效。')
  mesh.getVertexPosition(id,dst)
  return dst.applyMatrix4(mesh.matrixWorld)
 }
 const gap=(a,b,p)=>world(a,p[0],v).distanceTo(world(b,p[1],w))
 const probes=specs.map(s=>{
  demand(typeof s?.id==='string'&&/^[a-z0-9][a-z0-9._-]{0,95}$/.test(s.id)&&!ids.has(s.id),'接缝编号重复或无效。')
  ids.add(s.id)
  const a=target(s.a),b=target(s.b)
  demand(a!==b&&Array.isArray(s.pairs)&&s.pairs.length&&(total+=s.pairs.length)<=100000&&
   Number.isFinite(s.maxIncreaseMeters)&&s.maxIncreaseMeters>=0,'接缝需要成对顶点和允许的间距增量。')
  const baseline=s.pairs.map(p=>{
   demand(Array.isArray(p)&&[2,3].includes(p.length)&&
    (p.length===2||Number.isFinite(p[2])&&p[2]>=0),'每对顶点可附带非负的源间距。')
   return p[2]??gap(a,b,p)
  })
  const record={id:s.id,vertices:s.pairs.length,sourceMeasurements:s.pairs.filter(p=>p.length===3).length,
   maximumBaselineMeters:baseline.reduce((m,n)=>Math.max(m,n),0),maxAllowedIncreaseMeters:s.maxIncreaseMeters,
   maximumGapMeters:0,maximumIncreaseMeters:0,worstSample:null,checks:0}
  return {a,b,s,baseline,record}
 })
 function sample(label){
  for(const {a,b,s,baseline,record} of probes){
   for(const [i,pair] of s.pairs.entries()){
    const actual=gap(a,b,pair),increase=actual-baseline[i]
    record.maximumGapMeters=Math.max(record.maximumGapMeters,actual)
    if(increase>record.maximumIncreaseMeters){
     record.maximumIncreaseMeters=increase
     record.worstSample={label,index:i}
    }
    demand(Number.isFinite(increase)&&increase<=s.maxIncreaseMeters,'接缝距离增长超限 · '+s.id+' · '+label+' · pair '+i+' · '+increase+' m')
   }
   record.checks++
  }
 }
 sample('initial')
 return {sample,results:probes.map(p=>p.record)}
}
