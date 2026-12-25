import {Euler,MathUtils,Matrix4,Quaternion,Vector3} from 'three';
import {accessoryParents,accessoryPose} from '../../IO/Cards/Codec/sv.mjs';
import {accessoryAnchors} from './accessory-anchors.mjs';

// Card values remain unchanged. Preview translations use centimetres,
// consistent with the observed -1.7 to 1.5 necklace offsets and the 00
// metre-scale rig. Rotate in Unity Z-X-Y order and mirror the X axis as
// in the GLB importer. Assembly consumes intrinsic XYZ angles in degrees.
export function accessoryTransform(slot,fallback=13){
 const pose=accessoryPose(slot);
 const defaultName=typeof fallback==='string'?fallback.trim():accessoryParents[fallback];
 const name=pose.anchor&&pose.anchor!=='none'?pose.anchor:defaultName;
 const basis=new Matrix4();
 let anchor='cf_j_root';
 if(name!=='RootBone'){
  if(!Object.hasOwn(accessoryAnchors,name))throw Error('找不到 00 号饰物挂点 · '+name);
  const [bone,...coefficients]=accessoryAnchors[name];
  anchor=bone;
  basis.set(...coefficients,0,0,0,1)
 }
 const [x,y,z]=pose.position;
 const position=new Vector3(-x/100,y/100,z/100).applyMatrix4(basis).toArray();
 const [rx,ry,rz]=pose.rotation.map(MathUtils.degToRad);
 const local=new Quaternion().setFromEuler(new Euler(rx,-ry,-rz,'YXZ'));
 const world=new Quaternion().setFromRotationMatrix(basis).multiply(local).normalize();
 const euler=new Euler().setFromQuaternion(world,'XYZ');
 const rotation=[euler.x,euler.y,euler.z].map(r=>Math.abs(r)<1e-12?0:MathUtils.radToDeg(r));
 return {anchor,position,rotation,scale:pose.scale}
}
