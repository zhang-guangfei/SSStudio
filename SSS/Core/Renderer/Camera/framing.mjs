import preset from '../../../DefaultData/Camera/default.json' with {type:'json'};
import {Vector3 as V,MathUtils} from 'three';
const deg=MathUtils.degToRad;
export const {directions,fov}=preset;

export function fullBodyFront(dir){
 const pitch=deg(preset.frontPitch);
 return dir.set(0,Math.sin(pitch),Math.cos(pitch))
}
// A fixed face-view near plane cannot separate sub-millimetre clothing
// layers after dollying back. Ease it in for very close inspection.
export function portraitNear(distance,scale=1){
 return Math.max(.001*scale,.04*distance*Math.min(1,distance/(2*scale)))
}
export function fitDistance(camera,size,dir,aspect){
  const right=new V().crossVectors(camera.up,dir).normalize();
  const up=new V().crossVectors(dir,right).normalize();
  const extent=v=>Math.abs(v.x)*size.x+Math.abs(v.y)*size.y+Math.abs(v.z)*size.z;
  return Math.max(extent(up),extent(right)/aspect)*.62/Math.tan(deg(camera.fov/2))+extent(dir)*.5
 }
