import * as T from 'three'
import {ParametricGeometry} from 'three/addons/geometries/ParametricGeometry.js'
const {sin,cos,PI}=Math, TAU=2*PI

function model(parent,geometry,material,x=0,y=0,z=0) {
  const mesh=new T.Mesh(geometry,material)
  mesh.position.set(x,y,z)
  mesh.castShadow=mesh.receiveShadow=true
  parent.add(mesh)
  return mesh
}
function line(parent,points,mat,r=.0013,closed=false){
  const c=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)),closed)
  return model(parent,new T.TubeGeometry(c,Math.max(24,points.length*2),r,6,closed),mat)
}
function lathe(group,contour,mat){
  const o=model(group,new T.LatheGeometry(contour.map(p=>new T.Vector2(...p)),96),mat)
  o.scale.z=1.029
  return o
}
function cap(head,fabric,trim){
  const hat=new T.Group()
  hat.position.set(0,1.452,-.042)
  hat.scale.set(1.035,1,1.083)
  hat.rotation.set(-.06,0,-.042)
  const crown=new T.CatmullRomCurve3([[.111,.028],[.127,.036],[.142,.055],[.139,.08],[.121,.1],[.081,.12],[.03,.13],[0,.132]].map(p=>new T.Vector3(...p,0)))
  const folds=new ParametricGeometry((u,v,p)=>{
    const a=u*TAU, q=crown.getPoint(v)
    const b=sin(14*a+.54*sin(9*a)+2*v+.26*sin(4*a))
    const c=cos(9*a-.5+2.2*v)
    const r=Math.max(.0001,q.x)*(1+(.037*c-.11*((1+b)*.5)**4)*(1-v)**2+.016*sin(6*a+1.8*v))
    p.set(r*cos(a)+.008*v,q.y+.006*c*(1-v)+.003*b*(1-v)-v**24*.003,r*sin(a)*1.029)
  },176,30)
  model(hat,folds,fabric)
  const button=model(hat,new T.SphereGeometry(.008,24,12),fabric,.008,.131,0)
  button.scale.y=.5
  lathe(hat,[[.101,0],[.114,0],[.116,.003],[.118,.038],[.117,.046],[.109,.048]],fabric)
  lathe(hat,[[.116,.004],[.1165,.005],[.1164,.006]],trim)
  lathe(hat,[[.1177,.033],[.1184,.034],[.1184,.035]],trim)
  head.attach(hat)
}
function apron(spine,fabric,trim,brass) {
  const bib=new T.Group()
  // Coordinates measured on the dressed model before posing. Carry the apron with the ribcage.
  const shape=new T.CatmullRomCurve3([
    [.162,.735,.132],[.15,.89,.119],[.142,.95,.111],[.13,1.02,.1],[.113,1.055,.091],
    [.1,1.106,.097],[.087,1.161,.093],[.078,1.188,.076]
  ].map(p=>new T.Vector3(...p)))
  function point(u,v){
    const {x:w,y,z}=shape.getPoint(v)
    const s=(2*u-1),a=s*(1.46-.56*v**5)
    const fold=.005*sin(s*13+v*4)*sin(PI*v)+.007*sin(s*9-v*2)*Math.max(0,1-v*1.4)
    return new T.Vector3(w*sin(a),y+.008*s*s*v**3,z-w*(1-cos(a))*(.69-.23*v**5)+fold+.004)
  }
  model(bib,new ParametricGeometry((u,v,p)=>p.copy(point(u,v)),56,40),fabric)
  const edge=(f,mat,r)=>line(bib,Array.from({length:51},(_,i)=>f(i/50).toArray()),mat,r)
  edge(u=>point(u,1),trim,.0018)
  for(const s of [-1,1]){
    edge(v=>point((s+1)/2,v),trim,.0016)
    const path=new T.CatmullRomCurve3([[.05,1.19,.054],[.053,1.202,.056],[.059,1.232,.029],[.061,1.26,-.004],[.064,1.265,-.04],[.068,1.239,-.079],[.066,1.153,-.055],[.068,1.046,-.03]].map(([x,y,z])=>new T.Vector3(x*s,y,z)))
    const strap=(v,u)=>path.getPoint(v).add(new T.Vector3(.018*(u-.5),0,.001*sin(u*PI)))
    model(bib,new ParametricGeometry((u,v,p)=>p.copy(strap(v,u)),6,48),fabric)
    for(const u of [0,1])edge(v=>strap(v,u),trim,.0011)
    const buckle=model(bib,new T.TorusGeometry(.0084,.0017,8,28),brass,s*.051,1.196,.066)
    buckle.rotation.x=-.7
    const snap=model(bib,new T.SphereGeometry(.0046,20,12),brass,s*.05,1.177,.083)
    snap.scale.z=.48
  }
  const pocket=(u,v)=>{
    const p=point(.345+.31*u,.54+.165*v)
    p.z+=.002+v*.0025
    return p
  }
  model(bib,new ParametricGeometry((u,v,p)=>p.copy(pocket(u,v)),24,12),fabric)
  edge(u=>pocket(u,1),trim,.0014)
  // A little embroidered fried egg.
  const patch=new T.Group()
  patch.position.set(0,1.147,.1035)
  patch.rotation.x=-.11
  bib.add(patch)
  const egg=new T.Shape()
  for(let i=0;i<=64;i++){
    const a=i*TAU/64,r=.022+.0021*sin(4*a+.5)+.0011*sin(5*a)
    egg[i?'lineTo':'moveTo'](r*cos(a)*1.12,r*sin(a))
  }
  const thread=color=>new T.MeshStandardMaterial({color,roughness:.96})
  const dark=thread(0x553221)
  model(patch,new T.ExtrudeGeometry(egg,{depth:.0004,bevelThickness:.0006,bevelSize:.0007,bevelSegments:2}),thread(0xfff7ed))
  const yolk=model(patch,new T.SphereGeometry(.012,32,16),thread(0xf6a12b),0,.0007,.001)
  yolk.scale.z=.25
  for(const s of [-1,1])model(patch,new T.SphereGeometry(.00122,12,8),dark,s*.005,.001,.0039)
  line(patch,[[-.002,0,.004],[0,-.0015,.0042],[.002,0,.004]],dark,.00062)
  spine.attach(bib)
}
export function dress(root){
  const linen=(color,sheen=.21)=>new T.MeshPhysicalMaterial({color,roughness:.88,side:T.DoubleSide,sheen,sheenColor:0xffefe0,sheenRoughness:.84})
  const fabric=linen(0xfffaf7)
  const trim=linen(0xc3b5a9)
  const brass=new T.MeshStandardMaterial({color:0xe1aa54,roughness:.3,metalness:.8})
  cap(root.getObjectByName('cf_j_head'),fabric,trim)
  apron(root.getObjectByName('cf_j_spine03'),linen(0xe4d9c7),linen(0x9f8164),brass)
}
