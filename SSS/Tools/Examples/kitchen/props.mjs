import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
const {sin,cos,PI}=Math
export const tau=PI*2
let seed=9012
export function random(){
  seed=(1664525*seed+1013904223)>>>0
  return seed/4294967296
}
export const m=(color,roughness=.59,metalness=0)=>new T.MeshStandardMaterial({color,roughness,metalness})
export function obj(parent,geo,mat,x=0,y=0,z=0) {
  const o=new T.Mesh(geo,mat)
  o.position.set(x,y,z)
  o.castShadow=o.receiveShadow=true
  parent.add(o)
  return o
}
export function group(parent,x,y,z,yaw=0){
  const o=new T.Group()
  parent.add(o)
  o.rotation.y=yaw
  o.position.set(x,y,z)
  return o
}
export function box(p,mat,x,y,z,w,h,d,r=0){
  return obj(p,r?new RoundedBoxGeometry(w,h,d,2,r):new T.BoxGeometry(w,h,d),mat,x,y,z)
}
export function sphere(p,mat,x,y,z,w,h=w,d=w){
  const o=obj(p,new T.SphereGeometry(1,24,16),mat,x,y,z)
  o.scale.set(w,h,d)
  return o
}
export function lathe(p,points,mat,x=0,y=0,z=0,n=56){
  return obj(p,new T.LatheGeometry(points.map(a=>new T.Vector2(...a)),n),mat,x,y,z)
}
export function cyl(p,mat,x,y,z,r,h,b=r,n=32){
  return obj(p,new T.CylinderGeometry(r,b,h,n),mat,x,y,z)
}
export function hoop(p,mat,x,y,z,r,t=.002){
  const o=obj(p,new T.TorusGeometry(r,t,8,64),mat,x,y,z)
  o.rotation.x=PI/2
  return o
}
export function tube(p,mat,points,r=.004,n=24){
  const path=new T.CatmullRomCurve3(points.map(a=>new T.Vector3(...a)))
  return obj(p,new T.TubeGeometry(path,n,r,8),mat)
}
export function paint(size,draw,repeatX=1,repeatY=1){
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=size
  draw(canvas.getContext('2d'),size)
  const tex=new T.CanvasTexture(canvas)
  tex.wrapS=tex.wrapT=T.RepeatWrapping
  tex.repeat.set(repeatX,repeatY)
  tex.colorSpace=T.SRGBColorSpace
  tex.anisotropy=8
  return tex
}
const shadowMap=paint(128,c=>{
  const g=c.createRadialGradient(64,64,0,64,64,63)
  for(const [t,a] of [[0,1],[.3,.79],[.53,.35],[.76,.08],[1,0]])g.addColorStop(t,'rgba(44,23,19,'+a+')')
  c.fillStyle=g
  c.fillRect(0,0,128,128)
})
const shadows=new Map()
export function contact(p,x,y,z,r,d,opacity=.53){
  if(!shadows.has(opacity))shadows.set(opacity,new T.MeshBasicMaterial({map:shadowMap,transparent:true,opacity,depthWrite:false}))
  const o=obj(p,new T.PlaneGeometry(2*r,2*d),shadows.get(opacity),x,y+.0004,z)
  o.rotation.x=-PI/2
  o.receiveShadow=o.castShadow=false
  return o
}
export function timber(tint=0xffffff,rx=1,ry=1){
  const mat=m(tint,.52)
  mat.map=paint(512,(c,n)=>{
    c.fillStyle='#cb9763'
    c.fillRect(0,0,n,n)
    for(let j=0;j<n*2;j++){
      const y=random()*n
      const s=random()*tau
      c.strokeStyle=random()<.5?'rgba(78,34,12,.097)':'rgba(255,222,161,.192)'
      c.beginPath()
      c.lineWidth=.35+random()*1.8
      for(let i=0;i<=n;i+=4){
        const x=i*tau/n
        c.lineTo(i,y+1.7*sin(x*2+y*.05)+2.1*sin(x+s)+random()*.45)
      }
      c.stroke()
    }
    for(let i=0;i<4800;i++){
      c.fillStyle='rgba(101,51,28,.085)'
      c.fillRect(random()*n,random()*n,1+random()*6,.6)
    }
  },rx,ry)
  mat.bumpMap=mat.map
  mat.bumpScale=.00035
  return mat
}
// Bake the static decor once so the cost of small parts is bounded by material count.
export function batch(p){
  p.updateWorldMatrix(true,true)
  const inverse=p.matrixWorld.clone().invert()
  const buckets=new Map()
  p.traverse(o=>{
    if(!o.isMesh)return
    const mat=o.material
    let list=buckets.get(mat)
    if(!list)buckets.set(mat,list=[])
    const geo=o.geometry.index?o.geometry.toNonIndexed():o.geometry.clone()
    geo.applyMatrix4(new T.Matrix4().multiplyMatrices(inverse,o.matrixWorld))
    list.push(geo)
  })
  p.clear()
  for(const [mat,list] of buckets){
    const o=obj(p,mergeGeometries(list),mat)
    if(mat.transparent||mat.isMeshBasicMaterial)o.castShadow=o.receiveShadow=false
    for(const geo of list)geo.dispose()
  }
}
export const ivory=m(0xf8f2e5,.24),gold=m(0xc49a64,.29,.83),steel=m(0xadaeab,.25,.87)
export const black=m(0x272827,.43),red=m(0xb34f39,.27)
export const maple=timber(0xffeee2,1,1.7)
