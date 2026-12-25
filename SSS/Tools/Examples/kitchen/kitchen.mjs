import {group,obj,m,hoop,sphere,lathe,steel,ivory,maple,random,tau} from './props.mjs'
import {decorate} from './room.mjs'
import * as T from 'three'
export const bowl = new T.Vector3(.01,.885,.277)
export function makeKitchen(scene) {
  decorate(scene,bowl)
  const bowlGroup=group(scene,...bowl)
  const ceramic=m(0x457377,.23)
  lathe(bowlGroup,[[0,.004],[.06,.001],[.069,.005],[.086,.014],[.104,.033],[.12,.066],[.131,.116],[.132,.125],[.129,.128],[.126,.126],[.114,.065],[.08,.024],[0,.011]],ceramic)
  for(const y of [.105,.111])hoop(bowlGroup,ivory,0,y,0,.131+(y-.111)*.21,.0015)
  hoop(bowlGroup,ivory,0,.126,0,.129,.0034)
  const batter=makeBatter(bowlGroup)
  const whisk=new T.Group()
  scene.add(whisk)
  lathe(whisk,[[0,.133],[.011,.133],[.011,.16],[.01,.194],[.012,.232],[.013,.245],[.012,.25],[.009,.253],[0,.254]],maple)
  hoop(whisk,steel,0,.24,0,.0127,.0016)
  obj(whisk,new T.CylinderGeometry(.0118,.0118,.021,32),steel,0,.134,0)
  for(let i=0;i<6;i++){
    const path=[[0,0],[.018,.007],[.03,.034],[.022,.073],[.002,.13]]
    const curve=new T.CatmullRomCurve3([...path.map(([x,y])=>new T.Vector3(-x,y,0)).reverse(),...path.slice(1).map(([x,y])=>new T.Vector3(x,y,0))])
    obj(whisk,new T.TubeGeometry(curve,40,.00145,6),steel).rotation.y=i*Math.PI/6
  }
  return ({tip,axis,phase,stir})=>{
    batter(tip,phase,stir)
    whisk.position.copy(tip)
    whisk.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),axis)
  }
}


function makeBatter(parent){
  const mat=m(0xffd282,.24)
  const geometry=new T.RingGeometry(.00001,.125,96,26)
  geometry.rotateX(-Math.PI/2)
  const o=obj(parent,geometry,mat,0,.089,0)
  const points=geometry.attributes.position
  const dots=[]
  for(let i=0;i<41;i++){
    const theta=random()*tau,r=.02+.094*random()
    const dot=sphere(parent,mat,0,0,0,.0007+random()**2*.0026)
    dots.push({theta,r,dot})
  }
  const data=[]
  for(let i=0;i<points.count;i++){
    const x=points.getX(i),z=points.getZ(i)
    data.push([x,z,Math.hypot(x,z),Math.atan2(z,x)])
  }
  return (tip,phase,stir)=>{
    const dx=tip.x-bowl.x-.013,dz=tip.z-bowl.z
    function height(x,z,r,t){
      const d=Math.hypot(x-dx,z-dz)
      const swirl=Math.sin(3*t-1*phase+r*98)+.46*Math.cos(5*t-phase*2+136*r)
      return .005*(r/.125)**12 + stir*(.003*swirl*Math.min(1,r*32)-.017*Math.exp(-d*d/.00097)+.005*Math.exp(-((d-.034)**2)/.00022))
    }
    for(let i=0;i<data.length;i++)points.setY(i,height(...data[i]))
    points.needsUpdate=true
    geometry.computeVertexNormals()
    for(const {theta,r,dot} of dots){
      const a=theta+phase/3,x=r*Math.cos(a),z=r*Math.sin(a)
      dot.position.set(x,.0885+height(x,z,r,a),z)
    }
  }
}
