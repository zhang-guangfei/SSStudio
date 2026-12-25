import {MathUtils,Quaternion,Vector3} from 'three';

// Additive clearance poses for fitted, explicitly identified SVS garments.
// In degrees: shoulder abduction in model space, forward reach, then elbow
// extension along the current bend plane. No change to clip or skin data.
const crossed={L:[1,6],R:[1,1,7]};
const waist={L:[2,-1]};
const hip={R:[5,-1.2]};
const closeFit={
 f_pose_00_01:{L:[4],R:[4]},Default_Loop_001:{L:[4,-1]},
 Default_Loop_002:{L:[3],R:[5,-1]},f_pose_00_02:{R:[4]},
 f_pose_00_04:{L:[6.5,2],R:[5,2]}
};
const shortSleeve={
 ...closeFit, Default_Loop_000:{R:[1,1.5]},f_pose_00_02:{L:[0,0,4],R:[4]},
 f_pose_00_03:crossed,f_pose_00_04:{L:[4,2,4],R:[4,2,4]},
 f_pose_00_05:{L:[0,0,4],R:[0,0,4]}
};
const ease={
 knit:closeFit,inner:closeFit,vest:shortSleeve,security:shortSleeve,
 sport:shortSleeve,hoodie:shortSleeve,blouse:shortSleeve,
 suit:{
  Default_Loop_000:{R:[1,1.5]},Default_Loop_001:waist,Default_Loop_002:hip,
  f_pose_00_02:{L:[0,0,6]},f_pose_00_03:{L:[1,9.5],R:[1,1,15]},
  f_pose_00_04:{L:[5,3],R:[5,3]},f_pose_00_05:{L:[0,0,6],R:[0,0,6]}
 },
 tshirt:{Default_Loop_001:waist,Default_Loop_002:hip,f_pose_00_03:{R:[0,0,9]}},
 swimTop:{f_pose_00_04:{L:[6.5,2],R:[5,2]}}
};

export function garmentContact(group,base,fit,clip,strength){
 const correction=ease[fit]?.[clip];
 const amount=MathUtils.smoothstep(strength,.60,1);
 if(!correction||!amount)return;
 const q=new Quaternion(),axis=new Vector3(),a=new Vector3(),b=new Vector3(),c=new Vector3();
 const model=group.getWorldQuaternion(new Quaternion());
 function rotate(joint,angle){
  joint.parent.getWorldQuaternion(q).invert();
  axis.normalize().applyQuaternion(q);
  joint.quaternion.premultiply(q.setFromAxisAngle(axis,amount*MathUtils.degToRad(angle)))
 }
 // On the crossed-leg clip the shins graze through the high socks. Open
 // the depth of the crossing, compensating at the knee to hold the ankle.
 if(clip==='f_pose_00_03'&&['suit','vest','security'].includes(fit)){
  for(const [joint,angle] of [['thigh00',2.2],['leg01',-3.75]]){
   const bone=base.names.get('cf_j_'+joint+'_L');
   if(bone){
    axis.set(1,0,0).applyQuaternion(model);
    rotate(bone,angle)
   }
  }
 }
 for(const [side,[out=0,forward=0,open=0]] of Object.entries(correction)){
  const get=k=>base.names.get('cf_j_'+k+'_'+side);
  const arm=get('arm00'),elbow=get('forearm01'),hand=get('hand');
  if(!arm||!elbow||!hand)continue;
  // Derive the bend axis anew after retargeting. Seeking any sample must
  // produce the same pose as playing forward from the start of the clip.
  if(open){
   hand.getWorldPosition(c);
   b.setFromMatrixPosition(elbow.matrixWorld);
   a.setFromMatrixPosition(arm.matrixWorld);
   axis.crossVectors(c.sub(b),b.sub(a));
   if(axis.lengthSq()>1e-10)rotate(elbow,open)
  }
  if(out||forward){
   axis.set(-forward,0,side==='L'?out:-out).applyQuaternion(model);
   rotate(arm,Math.hypot(out,forward))
  }
 }
}
