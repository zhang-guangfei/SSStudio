import * as T from 'three'
import {costume} from './wardrobe.mjs'
import {bowl} from './kitchen.mjs'

const vec=(...v)=>new T.Vector3(...v)
const quat=()=>new T.Quaternion()
const up=vec(0,1,0)
const pos=b=>b.getWorldPosition(vec())
const turn=(bone,world)=>bone.quaternion.copy(bone.parent.getWorldQuaternion(quat()).invert().multiply(world))
function basis(x,z){
  x.normalize()
  const y=z.clone().cross(x).normalize()
  return quat().setFromRotationMatrix(new T.Matrix4().makeBasis(x,y,x.clone().cross(y)))
}

// Solve the two links in metres. Local X is mirrored on the right side of this rig.
// The elbow support and forearm twist joints are separate from the IK chain.
function arm(root,side) {
  const bone=name=>root.getObjectByName('cf_'+name+'_'+side)
  const sign=side==='R'?-1:1
  const upper=bone('j_arm00'), lower=bone('j_forearm01'), hand=bone('j_hand')
  const hinge=bone('s_elbo'), twist=bone('d_forearm03'),mid=bone('d_forearm02')
  const a=pos(upper).distanceTo(pos(lower)), b=pos(lower).distanceTo(pos(hand))
  const pole=vec(sign*.72,-.9,-.36)
  for(const [i,name] of ['index','middle','ring','little','thumb'].entries()){
    const curl=(side==='R'?[1.31,1.45,1.5,1.57,1.35]:[.375,.412,.46,.5,.66])[i]
    for(let j=0;j<3;j++){
      const joint=bone('j_'+name+'0'+(j+1))
      if(i===4) joint.rotateY(curl*.16)
      joint.rotateZ(-curl*(i===4?[.23,.4,.43]:[.79,1,.67])[j])
    }
  }
  return (contact,axis,forward)=>{
    const palm=basis(forward.multiplyScalar(sign),axis)
    const offset=vec(sign*.046,-.019,0).applyQuaternion(palm)
    const shoulder=pos(upper)
    const ray=contact.clone().sub(offset).sub(shoulder)
    const d=T.MathUtils.clamp(ray.length(),Math.abs(a-b)+.001,a+b-.001)
    ray.normalize()
    const reach=(d*d+a*a-b*b)/(2*d)
    const outward=pole.clone().addScaledVector(ray,-pole.dot(ray)).normalize()
    const u=outward.multiplyScalar(Math.sqrt(Math.max(0,a*a-reach*reach))).addScaledVector(ray,reach)
    const f=ray.multiplyScalar(d).sub(u)
    const top=basis(u.clone().multiplyScalar(sign),f)
    const elbow=basis(f.clone().multiplyScalar(sign),u.clone().negate())
    turn(upper,top)
    turn(lower,elbow)
    turn(hinge,top.clone().slerp(elbow,.46))
    const roll=elbow.clone().invert().multiply(palm)
    const angle=2*Math.atan2(roll.x*Math.sign(roll.w),Math.abs(roll.w))
    mid.rotation.x=angle*.33
    twist.rotation.x=angle*.78
    turn(hand,palm)
    return pos(hand).add(offset).distanceTo(contact)
  }
}
const ramp=(a,b,t)=>T.MathUtils.smoothstep(t,a,b)
const gate=(t,a,b,c,d)=>ramp(a,b,t)*(1-ramp(c,d,t))
const blink=(t,at)=>gate(t,at-.09,at,at+.034,at+.17)
const lift=t=>gate(t,2.51,3.37,5.37,6.25)
export function makeActor(root){
  root.updateMatrixWorld(true)
  costume(root)
  const right=arm(root,'R'),left=arm(root,'L')
  const spine=root.getObjectByName('cf_j_spine02'), chest=root.getObjectByName('cf_j_spine03')
  const neck=root.getObjectByName('cf_j_neck'),head=root.getObjectByName('cf_j_head')
  const chestY=chest.position.y
  const morphs=[],strands=[]
  root.traverse(o=>{
    if(o.isMesh){
      o.frustumCulled=false
      if(o.morphTargetDictionary)for(const [key,i] of Object.entries(o.morphTargetDictionary)){
        morphs.push({weights:o.morphTargetInfluences,i,key:key.split('.').at(-1)})
      }
    }
    if(/^cf_J_hair[FB]_(\d+|ins)_\d+$/.test(o.name)){
      strands.push({o,q:o.quaternion.clone(),k:1+Number(o.name.slice(-2)),front:o.name.includes('hairF')})
    }
  })
  const eyes=['L','R'].map(s=>root.getObjectByName('cf_O_hitomi_'+s))
  return seconds=>{
    const t=seconds%8, a=t*Math.PI/4, look=lift(t)
    const think=gate(t,2.27,2.65,3.1,3.63)
    const smile=gate(t,3.19,3.92,5.45,6.1)
    const nod=gate(t,4.27,4.63,4.67,5.15)
    const close=Math.max(blink(t,1.13),blink(t,2.69),gate(t,4.26,4.44,4.88,5.12),blink(t,5.79))
    const lips=smile*(.25+.34*nod)
    const weights={
      eye_f00_def_cl:close*(1-.45*nod), eye_f00_egao_cl:close*nod*.45,
      eye_f00_egao_s_op:smile*(1-close)*.52, eye_f00_gimon_op:.27*think*(1-close),
      kuti_f00_egao_s_cl:smile*(1-lips), kuti_f00_egao_op:lips,
      kuti_f00_vo_o:.22*think, f00_def_op:lips+.16*think,
      f00_egao:.68*smile, f00_gimon:think*.39
    }
    for(const {weights:w,key,i} of morphs) w[i]=weights[key]||0
    const gaze=gate(t,2.33,2.65,5.32,5.58)
    for(const eye of eyes) {
      eye.visible=close<.96
      eye.material.map.offset.y=-.112*(1-gaze)+.008*gaze
      eye.material.map.offset.x=.015*Math.sin(a)+.017*(1-gaze)*Math.sin(6*a+4.35*Math.sin(a))
    }
    const phase=6*a+4.35*Math.sin(a)+.14*Math.sin(6*a+4*Math.sin(a))
    const stir=1-.79*look
    const sw=Math.sin(phase), cw=Math.cos(phase)
    const lean=.213-.147*look+.012*Math.sin(2*a)+.009*stir*cw
    spine.rotation.set(lean*.58,.036*Math.sin(a)-.04,.018*sw*stir)
    chest.rotation.set(lean*.42,.04+.027*stir*cw,.014*Math.cos(a))
    chest.position.y=chestY+.003*Math.sin(2*a)
    const pitch=.202-.406*look+.106*nod+.017*stir*sw
    const yaw=.088+.043*Math.sin(a)+.066*look-.052*stir*cw
    const roll=.035*Math.sin(2*a)+.112*smile-.063*think
    neck.rotation.set(.38*pitch,.36*yaw,roll*.32,'YXZ')
    head.rotation.set(.62*pitch,.64*yaw,roll*.68,'YXZ')
    for(const {o,q,k,front} of strands){
      const lag=lift(t-.054*k)-look
      o.quaternion.copy(q)
      o.rotateX((front?.35:1)*(-.023*(1-look)+.095*lag+.008*Math.sin(phase-.27*k)))
      o.rotateZ((.011*Math.sin(2*a-.3*k)-.024*smile+.035*lag)*(front?.45:1))
    }
    const tip=vec(bowl.x+.055*stir*cw-.018*look,bowl.y+.049+.008*sw+.022*look,bowl.z+.048*stir*sw)
    const axis=vec(-.36-.08*sw,1,-.09-.12*cw).normalize()
    const grip=tip.clone().addScaledVector(axis,.191)
    const errorR=right(grip,axis,vec(.68,.13+.06*sw,.78))
    const errorL=left(vec(bowl.x+.14,bowl.y+.121,bowl.z-.025),up,vec(.18,-.47,1))
    root.updateMatrixWorld(true)
    return {t,phase,stir,axis,tip,look,errorR,errorL}
  }
}
